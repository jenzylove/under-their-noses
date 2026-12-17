import { World } from './World';
import { platform } from '../platform/opengame';
import { Venue } from './venues';
import { Performance } from './Performance';
import { TRICKS } from './Tricks';
import * as THREE from 'three';
import { Hud, type Tag } from '../ui/Hud';
import { sfx } from '../audio/Sfx';
import { SM, SHOUTS, whisperer } from '../audio/voiceLines';
import { Recorder } from './Replay';
import { GIMMICKS, type GimmickId } from './Gimmicks';

type ShowState = 'title' | 'intro' | 'trick' | 'result' | 'end';
/** seconds on one step before its key chips show */
const HINT_AFTER = 4;

interface Cue {
  at: number;
  fn: () => void;
}

function p_log(p: Performance | null, ev: string) {
  if (p) p.log.push({ t: p.t, ev });
}

/** One night at one venue: the intro, the set list, the result after each trick. */
export class Show {
  state: ShowState = 'title';
  idx = 0;
  perf: Performance | null = null;
  money = 0;
  fails = 0;
  landed = 0;
  /** carries from trick to trick: a hot crowd forgives more */
  mood = 0.5;
  t = 0;
  private cues: Cue[] = [];
  private applause = 0;
  onEnd: (s: Show) => void = () => {};
  onTrickDone: (s: Show) => void = () => {};
  onReplay: (s: Show) => void = () => {};
  recorder = new Recorder();
  /** Q and E */
  slots: [GimmickId | null, GimmickId | null] = [null, null];
  private used = new Set<number>();
  caughtTotal = 0;
  /** the next time someone in the house shouts something */
  private shoutT = 9 + Math.random() * 8;
  dropped = false;
  /** the first night: the first trick is taught step by step, with labels on the stage */
  teaching = false;
  /** past the Palace: the routine only, with step hints after a stall, and a bonus for a clean run */
  private recipe = false;
  hinted = false;
  private beatAt = 0;
  private pendingHint: { prompt: string; keys?: string[]; step?: { i: number; of: number } } | null = null;
  private risk = 0;
  private riskAt = -1;
  private lastCard: Parameters<Hud['showResult']>[0] | null = null;

  constructor(public w: World, public hud: Hud, public venue: Venue) {}

  /** schedule a callback in show time */
  private cue(delay: number, fn: () => void) {
    this.cues.push({ at: this.t + delay, fn });
  }

  /** schedule in real seconds: a slow frame rate must never hold back the result card */
  private wallCue(delay: number, fn: () => void) {
    this.wallCues.push({ at: performance.now() + delay * 1000, fn });
  }
  private wallCues: Cue[] = [];

  /** the first minute: black, murmur, a whisper, the curtain parts */
  open(mode: 'tutorial' | 'venue' | 'skip' = 'tutorial') {
    const skipIntro = mode === 'skip';
    const w = this.w;
    this.state = 'intro';
    const c = w.theatre.curtain;
    if (c) {
      c.open = 0;
      c.target = 0;
    }
    w.sim.resetTrick();
    sfx.murmurLevel(0.75);
    if (skipIntro) {
      if (c) c.open = c.target = 1;
      this.hud.fadeFromBlack(true);
      this.startTrick(0);
      return;
    }
    this.hud.letterbox.classList.add('on');
    if (mode === 'venue') {
      // a new room: its name, the booker's word on it, the lights come up
      this.hud.fadeFromBlack(false);
      this.cue(0.5, () => this.hud.fadeFromBlack(true));
      this.cue(0.9, () => this.hud.sub(this.venue.name, this.venue.blurb, 3.0));
      this.cue(2.6, () => {
        if (c) {
          sfx.curtain();
          c.target = 1;
        }
        sfx.murmurLevel(0.3);
        w.audience.applause = 1.1;
      });
      this.cue(4.2, () => {
        sfx.murmurLevel(0.12);
        this.hud.letterbox.classList.remove('on');
        this.startTrick(0);
      });
      return;
    }
    // straight in: the curtain goes up at once and the first trick teaches itself, one step at a time
    this.cue(0.2, () => this.hud.fadeFromBlack(true));
    this.cue(0.4, () => {
      sfx.curtain();
      if (c) c.target = 1;
      sfx.murmurLevel(0.35);
      this.hud.sub('Stage manager', SM.youreOn, 2.0);
    });
    // the house greets you as the curtain parts
    this.cue(0.9, () => (w.audience.applause = 1.1));
    this.cue(1.6, () => {
      sfx.murmurLevel(0.12);
      this.hud.letterbox.classList.remove('on');
      this.teaching = true;
      this.startTrick(0);
    });
  }

  startTrick(i: number) {
    this.hud.hideIntro();
    const id = this.venue.setList[i];
    const def = TRICKS[id] ?? TRICKS['coin-vanish'];
    this.idx = i;
    this.state = 'trick';
    this.wallCues.length = 0;
    this.hud.hideResult();
    document.body.style.cursor = 'none';
    // a warm crowd starts a little more attentive
    this.w.sim.watchfulness = 1 + Math.min(this.fails, 3) * 0.1;
    this.recipe = this.venue.id !== 'palace' && !!def.beats;
    this.hinted = false;
    this.pendingHint = null;
    const p = new Performance(this.w, def);
    p.onToast = (m, k) => this.hud.toast(m, k === 'warn' ? 'warn' : k ?? '');
    p.onMoment = (hd, sb, k, d) => this.hud.bigMoment(hd, sb, k, d);
    // the one who nearly saw it frowns at you; the heckler grins
    p.onWhisper = (line, pan, who) => this.hud.sub(whisperer(this.w.sim.people[who].type, !!this.w.audience.castOf(who)?.woman), line, 2.2, false, pan, this.w.audience.face(who, 3));
    p.onSub = (who, line, d) => {
      const h = who === 'Heckler' && p.heckler >= 0 ? p.heckler : -1;
      // a woman who catches you heckles in her own voice
      const label = h >= 0 && this.w.audience.castOf(h)?.woman ? 'A heckler' : who;
      this.hud.sub(label, line, d, h >= 0, h >= 0 ? this.w.sim.people[h].eye.x / 6 : 0, h >= 0 ? this.w.audience.face(h, 1) : undefined);
    };
    // kids never leave a shiny thing for a talking face: when they fill the house, a beat that
    // leans on talk points the player at the gimmicks instead (a dove or a banger pulls them)
    const people = this.w.sim.people;
    const kids = people.filter((x) => x.type === 'kid').length / Math.max(1, people.length);
    let kidHint = false;
    p.onBeat = (b, n) => {
      // every finished step says so
      if (n > 0 && p.state === 'setup') {
        sfx.ting(1.2);
        this.hud.stepDone();
      }
      if (b) {
        const secret = b.keys?.some((k) => /^[AS]$/.test(k));
        const forKids = kids >= 0.4 && !!secret;
        const has = this.slots.some(Boolean);
        const prompt = forKids
          ? b.prompt.replace(/ ?(Do it while they look at your face\.|Talk first\.)/, '') + (has ? ' Kids ignore talk: fire a gimmick (Q or E) and move while they chase it.' : ' Kids ignore talk and never leave a shiny hand. This one needs a gimmick: the green room sells them.')
          : b.prompt;
        const keys = forKids && has ? [...(b.keys ?? []).filter((k) => k !== 'Space'), 'Q / E'] : b.keys;
        const step = def.beats ? { i: p.beat, of: def.beats.length } : undefined;
        // past the Palace every step says what to do; the key chips only come if you stall
        if (this.recipe) {
          this.pendingHint = { prompt, keys, step };
          this.beatAt = performance.now();
          if (!this.hinted) this.hud.setPrompt(prompt, undefined, step);
          else this.hud.setPrompt(prompt, keys, step);
        } else this.hud.setPrompt(prompt, keys, step);
        if (b.whisper) this.hud.sub('Stage manager', b.whisper, 2.2);
        else if (forKids && !kidHint) {
          kidHint = true;
          this.hud.sub('Stage manager', has ? 'Kids. They watch the shiny thing, not you. Give them something brighter.' : 'Kids. They watch the shiny thing, not you. Next time bring a dove.', 3);
        }
      } else this.hud.setPrompt(null);
    };
    p.onBeat(p.currentBeat, 0);
    if (!def.beats) this.hud.setPrompt(def.goal);
    this.perf = p;
    if (i === 0 && this.w.sim.people.some((x) => x.type === 'rival'))
      this.cue(1.2, () => this.hud.sub('Stage manager', SM.rival, 3.4));
    this.used.clear();
    this.hudGimmicks();
    this.recorder.start(this.w, def.id);
    this.hud.setTrick(`${this.venue.name} · trick ${i + 1} of ${this.venue.setList.length}`, def.name, def.effect);
    this.hud.setHouse(true);
  }

  /** drunks shout. For a second every head turns toward them, and nobody is watching you */
  private houseNoise(dt: number) {
    const w = this.w;
    const drunks = w.sim.people.map((p, i) => [p, i] as const).filter(([p]) => p.type === 'drunk');
    if (!drunks.length) return;
    this.shoutT -= dt;
    if (this.shoutT > 0) return;
    this.shoutT = 11 + Math.random() * 10 - Math.min(5, drunks.length * 0.3);
    const [d] = drunks[Math.floor(Math.random() * drunks.length)];
    w.crowdTargets.push({ id: 'shout', pos: d.eye.clone(), speed: 0, flashAge: 9, soundAge: 0, base: 0.35, lure: 0.6 });
    sfx.shout(d.eye.x / 6);
    this.hud.sub('Someone in the crowd', SHOUTS[Math.floor(Math.random() * SHOUTS.length)], 1.6, false, d.eye.x / 6);
    p_log(this.perf, 'shout');
  }

  /** Q (0) or E (1): fire the gimmick in that slot, once a trick */
  useGimmick(i: 0 | 1) {
    const p = this.perf;
    const id = this.slots[i];
    if (!p || this.state !== 'trick' || p.state !== 'setup') return;
    if (!id) {
      this.hud.toast(this.slots[0] || this.slots[1] ? `Nothing on ${i ? 'E' : 'Q'}.` : 'No gimmicks yet. The green room sells them.', 'warn');
      return;
    }
    if (this.used.has(i)) {
      this.hud.toast(`${GIMMICKS[id].name}: once a trick.`, 'warn');
      return;
    }
    this.used.add(i);
    this.w.fx.fire(id);
    p.log.push({ t: p.t, ev: 'gimmick', data: id });
    this.hudGimmicks();
  }

  private hudGimmicks() {
    this.hud.setGimmicks(
      this.slots.some(Boolean)
        ? this.slots.map((id, i) => ({ key: i ? 'E' : 'Q', name: id ? GIMMICKS[id].name : '', used: this.used.has(i), id }))
        : null,
    );
  }

  update(dt: number) {
    this.t += dt;
    for (let i = this.cues.length - 1; i >= 0; i--) {
      if (this.t >= this.cues[i].at) {
        const c = this.cues[i];
        this.cues.splice(i, 1);
        c.fn();
      }
    }
    const now = performance.now();
    for (let i = this.wallCues.length - 1; i >= 0; i--) {
      if (now >= this.wallCues[i].at) {
        const c = this.wallCues[i];
        this.wallCues.splice(i, 1);
        c.fn();
      }
    }
    const w = this.w;
    // applause swells then fades
    this.applause = Math.max(0, Math.max(this.applause - dt * 0.22, w.audience.applause));
    w.audience.applause = Math.max(0, w.audience.applause - dt * 0.4);
    sfx.applause(this.applause);

    const p = this.perf;
    if (!p) return;
    w.audience.engage = this.state === 'trick' && p.state !== 'done' ? 1 : 0;
    if (this.state === 'trick') {
      p.update(dt);
      if (p.state === 'setup') this.houseNoise(dt);
      if (this.recipe && p.state === 'setup' && this.pendingHint && !this.hinted && performance.now() - this.beatAt > HINT_AFTER * 1000) {
        this.hinted = true;
        const h = this.pendingHint;
        this.hud.setPrompt(h.prompt, h.keys, h.step);
      }
      const caughtN = w.sim.caughtThisTrick;
      this.hud.updateHouse(p.watchingShow() / w.sim.size, p.setupShare(), w.sim.setupActive, caughtN, 1 - p.patterCool / 4);
      if (p.state === 'done' && p.result) {
        this.state = 'result';
        this.hud.setSecret(null, 0);
        this.hud.setPrompt(null);
        const r = p.result;
        // the beat, then the card: in real seconds, so it never waits on a slow frame rate
        const delay = r.reason === 'heckled' ? 1.0 : r.reason === 'landed' ? 1.5 : 1.3;
        if (r.reason === 'landed') this.hud.bigMoment(r.share > 0.85 ? 'They gasp!' : 'It lands!', `${r.amazed} of ${r.size} amazed`, 'good', delay);
        else if (r.reason === 'fumble') this.hud.bigMoment('Fumbled', p.def.fumble, 'bad', delay);
        else if (r.reason === 'flat') this.hud.bigMoment('It falls flat', `only ${r.amazed} of ${r.size} amazed`, 'bad', delay);
        else this.hud.bigMoment('Heckled!', 'They saw your other hand', 'bad', delay);
        this.recorder.finishSoon(delay + 0.4);
        this.wallCue(delay, () => this.showResult());
      }
    } else if (this.state === 'result') {
      // the world keeps breathing behind the card
      p.update(dt);
    }
  }

  private showResult() {
    const p = this.perf!;
    const r = p.result!;
    const def = p.def;
    // a warm house tips better
    r.pay = Math.round(r.pay * (0.75 + 0.5 * this.mood) * (this.recipe && !this.hinted && r.landed ? 1.25 : 1));
    this.money += r.pay;
    this.caughtTotal += r.caught;
    if (r.landed) {
      this.landed++;
      if (r.share > 0.85) platform.unlock('first_gasp');
      if (r.size > 0 && r.amazed >= r.size) platform.unlock('whole_house');
      if (def.id === 'bullet-catch') platform.unlock('bullet_catch');
      this.mood = Math.min(1, this.mood + 0.15 + r.share * 0.1);
    } else {
      this.fails++;
      this.mood = Math.max(0, this.mood - 0.2);
    }
    const tutorial = this.venue.id === 'palace' && this.idx === 0;
    const last = this.idx >= this.venue.setList.length - 1;
    const dropped = this.fails >= 3;
    const verdict = r.reason === 'landed' ? (r.share > 0.85 ? 'They gasp.' : 'It lands.') : r.reason === 'heckled' ? 'Heckled.' : r.reason === 'fumble' ? 'Fumbled.' : 'It falls flat.';
    const why =
      r.reason === 'landed'
        ? def.effect + (this.recipe && !this.hinted ? ' Clean routine, no hints: the tips go up a quarter.' : '')
        : r.reason === 'heckled'
          ? tutorial
            ? 'Three people saw your other hand take the coin. Press Space first so every eye turns blue, then press A while they look up.'
            : 'Three people caught the move. One of them explained it to everyone.'
          : r.reason === 'fumble'
            ? def.fumble
            : (r.setupN ?? 0) < r.size * 0.6
              ? `Only ${r.setupN ?? 0} of ${r.size} saw the set-up. Flash it (click) and hold it up until the gold bar fills before the secret move.`
              : (r.revealN ?? 0) < r.size * 0.6
                ? `${r.setupN} saw the set-up, but only ${r.revealN} saw the reveal. Reveal where they are looking: flash first, then reveal.`
                : 'Too few of them saw both the set-up and the reveal. You need six in ten.';
    const buttons: { label: string; primary?: boolean; on: () => void }[] = [];
    if (!r.landed && tutorial) {
      buttons.push({ label: 'Try again', primary: true, on: () => this.retry(true) });
    } else if (dropped) {
      buttons.push({ label: 'The booker calls…', primary: true, on: () => this.end(true) });
    } else if (last) {
      buttons.push({ label: 'Take a bow', primary: true, on: () => this.end(false) });
    } else {
      buttons.push({ label: 'Next trick', primary: true, on: () => this.next() });
    }
    if (!r.landed && !tutorial && !dropped) buttons.push({ label: 'Try it again', on: () => this.retry() });
    // the first trick teaches the replay: see it from where they sat
    if (tutorial && r.landed) buttons.unshift({ label: 'See it from row 3', primary: true, on: () => this.onReplay(this) });
    else buttons.push({ label: 'Watch the replay', on: () => this.onReplay(this) });
    if (tutorial && r.landed) buttons.forEach((b, i) => (b.primary = i === 0));
    this.lastCard = {
      good: r.landed,
      verdict,
      why,
      stats: [
        [`${r.amazed}/${r.size}`, 'amazed'],
        [String(r.caught), 'caught you'],
        [`$${r.pay}`, 'tips'],
      ],
      buttons,
    };
    this.hud.showResult(this.lastCard);
    this.onTrickDone(this);
  }

  /** back from the replay booth to the result card */
  reshowResult() {
    if (this.lastCard) this.hud.showResult(this.lastCard);
  }

  /** labels on the stage: on the first trick they name everything; later only the secret hand's danger */
  /** the secret hand dial, read after the house has looked, so it agrees with the label */
  syncSecret() {
    const p = this.perf;
    if (this.state !== 'trick' || !p || p.state === 'done') return;
    this.hud.setSecret(p.action?.key ?? null, p.action?.fill ?? 0, this.w.sim.seeing);
  }

  guide(): Tag[] {
    const p = this.perf;
    const w = this.w;
    if (!p || this.state !== 'trick' || p.state === 'done') return [];
    const out: Tag[] = [];
    const show = w.magician.show.gripWorld(new THREE.Vector3());
    const secret = w.magician.secret.gripWorld(new THREE.Vector3());
    const first = this.teaching && this.idx === 0;
    if (p.action) {
      const n = w.sim.seeing;
      out.push({ id: 'secret', text: n ? `${n} ${n === 1 ? 'person sees' : 'people see'} this` : 'Nobody sees this hand', sub: n ? 'Press it again to pull back' : 'Keep going', pos: secret, side: 'left', kind: n ? 'warn' : 'good' });
      return out;
    }
    // the first time a sceptic or a rival sits in, point at them until the steal
    if (!first && p.state === 'setup') {
      const people = w.sim.people;
      const i = people.findIndex((q) => q.type === 'sceptic' || q.type === 'rival');
      if (i >= 0) {
        const q = people[i];
        const sc = q.type === 'sceptic';
        const up = sc && q.target === 'face';
        out.push({ id: 'odd', text: up ? 'He looks up!' : sc ? 'The sceptic' : 'A rival magician', sub: up ? 'Talk now, then steal' : sc ? 'Watches the hand that keeps still' : 'Always watches your secret hand', pos: q.eye.clone(), side: 'up', kind: up ? 'good' : 'warn' });
      }
    }
    // every trick: how many eyes are on your hands right now, so you know when to move (only while a secret move is due)
    const due = !p.def.beats || !!p.currentBeat?.keys?.some((k) => k === 'A' || k === 'S' || k === 'D' || k === 'Space');
    if (!first && p.state === 'setup' && due) {
      // sample the path the secret hand would take: from where it rests up to the show hand
      // holding a load, the next move usually carries it to its container
      const into = w.held('secret') && p.def.loadInto && p.def.loadInto !== 'mouth' ? w.objects.get(p.def.loadInto) : null;
      const dest = into ? into.mesh.getWorldPosition(new THREE.Vector3()) : show;
      const path = [0, 0.33, 0.66, 1].map((k) => secret.clone().lerp(dest, k));
      // a label does not need every frame: re-count eight times a second
      if (this.t - this.riskAt > 0.12) {
        this.riskAt = this.t;
        this.risk = w.sim.wouldSee(path);
      }
      const risk = this.risk;
      const safe = risk === 0;
      const face = w.magician.facePos(new THREE.Vector3());
      // while you talk, a show hand held up near the face drags their eyes over the secret path
      const high = !safe && w.talking > 0 && (show.distanceTo(face) < 0.55 || show.y > secret.y + 0.16);
      out.push({ id: 'secret', text: safe ? 'Safe now' : risk === 1 ? '1 still watching your hands' : `${risk} watching your hands`, sub: safe ? 'Make your secret move' : high ? 'Bring your show hand down to the table' : 'Talk or flash to pull them away', pos: secret, side: 'left', kind: safe ? 'good' : 'warn' });
    }
    if (!first) return out;
    const b = p.beat;
    if (b <= 1) out.push({ id: 'show', text: 'Your show hand', sub: 'Move it and they watch it', pos: show, side: 'right' });
    if (b <= 3) out.push({ id: 'secret', text: 'Your secret hand', sub: 'Press A, S or D. Keep it out of the lines', pos: secret, side: 'left' });
    if (b === 1 || b === 3) {
      const coin = w.objects.get('coin');
      if (coin) out.push({ id: 'coin', text: 'The coin', sub: b === 1 ? 'Click: make them all see it' : 'Your secret hand takes it', pos: coin.mesh.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.03, 0)), side: 'up' });
    }
    if (b <= 2) {
      // one front-row gaze, labelled where it crosses the house
      const people = w.sim.people;
      let best = -1;
      let bx = 1e9;
      people.forEach((q, i) => {
        if (q.seat.row === 0 && Math.abs(q.eye.x + 1.2) < bx) {
          bx = Math.abs(q.eye.x + 1.2);
          best = i;
        }
      });
      if (best >= 0) {
        const q = people[best];
        out.push({ id: 'eyes', text: 'One person\'s eyes', sub: b === 2 ? 'Talk and it turns blue, on your face' : 'Gold: watching your hand', pos: q.eye.clone(), side: 'left' });
      }
    }
    return out;
  }

  /** a rehearsal retry (the tutorial) doesn't count against you */
  retry(free = false) {
    if (free && !this.perf?.result?.landed) this.fails = Math.max(0, this.fails - 1);
    this.startTrick(this.idx);
  }

  next() {
    this.startTrick(this.idx + 1);
  }

  end(dropped: boolean) {
    this.hud.hideIntro();
    this.state = 'end';
    this.dropped = dropped;
    this.hud.setGimmicks(null);
    this.hud.hideTrick();
    this.hud.setHouse(false);
    this.hud.showResult({
      good: !dropped,
      verdict: dropped ? 'Dropped.' : 'Curtain.',
      why: dropped ? 'Three tricks died tonight. The booker will not call again for a while.' : `${this.landed} of ${this.venue.setList.length} tricks landed at ${this.venue.name}.`,
      stats: [
        [`$${this.money}`, 'earned'],
        [`${Math.round(this.mood * 100)}%`, 'house mood'],
      ],
      buttons: [{ label: 'Continue', primary: true, on: () => this.onEnd(this) }],
    });
    if (!dropped) this.w.audience.applause = 1.2;
  }
}
