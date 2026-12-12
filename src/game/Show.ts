import { World } from './World';
import { Venue } from './venues';
import { Performance } from './Performance';
import { TRICKS } from './Tricks';
import { Hud } from '../ui/Hud';
import { sfx } from '../audio/Sfx';
import { Recorder } from './Replay';
import { GIMMICKS, type GimmickId } from './Gimmicks';

type ShowState = 'title' | 'intro' | 'trick' | 'result' | 'end';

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
  private lastCard: Parameters<Hud['showResult']>[0] | null = null;

  constructor(public w: World, public hud: Hud, public venue: Venue) {}

  /** schedule a callback in show time */
  private cue(delay: number, fn: () => void) {
    this.cues.push({ at: this.t + delay, fn });
  }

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
      });
      this.cue(4.2, () => {
        sfx.murmurLevel(0.12);
        this.hud.letterbox.classList.remove('on');
        this.startTrick(0);
      });
      return;
    }
    this.cue(1.2, () => this.hud.fadeFromBlack(true));
    this.cue(2.4, () => this.hud.sub('Stage manager', "Full house tonight. Breathe.", 2.4));
    this.cue(4.4, () => {
      sfx.curtain();
      if (c) c.target = 1;
      sfx.murmurLevel(0.35);
    });
    this.cue(5.4, () => {
      sfx.voice('sm_youre_on', 0.9, -0.3) || 0;
      this.hud.sub('Stage manager', "You're on.", 2.0);
    });
    this.cue(6.6, () => {
      sfx.murmurLevel(0.12);
      this.hud.letterbox.classList.remove('on');
      this.startTrick(0);
    });
  }

  startTrick(i: number) {
    const id = this.venue.setList[i];
    const def = TRICKS[id] ?? TRICKS['coin-vanish'];
    this.idx = i;
    this.state = 'trick';
    this.hud.hideResult();
    document.body.style.cursor = 'none';
    // a warm crowd starts a little more attentive
    this.w.sim.watchfulness = 1 + this.fails * 0.25;
    const p = new Performance(this.w, def);
    p.onToast = (m, k) => this.hud.toast(m, k === 'warn' ? 'warn' : k ?? '');
    p.onSub = (who, line, d) => this.hud.sub(who, line, d, who === 'Heckler');
    p.onBeat = (b) => {
      if (b) {
        this.hud.setPrompt(b.prompt, b.keys);
        if (b.whisper) this.hud.sub('Stage manager', b.whisper, 2.2);
      } else this.hud.setPrompt(null);
    };
    p.onBeat(p.currentBeat, 0);
    if (!def.beats) this.hud.setPrompt(def.goal);
    this.perf = p;
    if (i === 0 && this.w.sim.people.some((x) => x.type === 'rival'))
      this.cue(1.2, () => this.hud.sub('Stage manager', "Velvet jacket, sixth row. He's a magician. He'll watch your other hand all night.", 3.4));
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
    const lines = ['Do one with cards!', "I've seen this one!", 'Show us your sleeves!', 'Woooo!', 'Is it in your pocket?', 'My uncle does that!'];
    this.hud.sub('Someone in the crowd', lines[Math.floor(Math.random() * lines.length)], 1.6);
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
    const w = this.w;
    // applause swells then fades
    this.applause = Math.max(0, Math.max(this.applause - dt * 0.22, w.audience.applause));
    w.audience.applause = Math.max(0, w.audience.applause - dt * 0.4);
    sfx.applause(this.applause);

    const p = this.perf;
    if (!p) return;
    if (this.state === 'trick') {
      p.update(dt);
      if (p.state === 'setup') this.houseNoise(dt);
      const caughtN = w.sim.caughtThisTrick;
      this.hud.updateHouse(p.watchingShow() / w.sim.size, p.setupShare(), w.sim.setupActive, caughtN, 1 - p.patterCool / 6);
      this.hud.setSecret(p.action?.key ?? null, p.action?.fill ?? 0);
      if (p.state === 'done' && p.result) {
        this.state = 'result';
        this.hud.setSecret(null, 0);
        this.hud.setPrompt(null);
        const delay = p.result.reason === 'heckled' ? 3.4 : 1.6;
        this.recorder.finishSoon(delay + 0.4);
        this.cue(delay, () => this.showResult());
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
    r.pay = Math.round(r.pay * (0.75 + 0.5 * this.mood));
    this.money += r.pay;
    this.caughtTotal += r.caught;
    if (r.landed) {
      this.landed++;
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
        ? def.effect
        : r.reason === 'heckled'
          ? 'Three people caught the move. One of them explained it to everyone.'
          : r.reason === 'fumble'
            ? def.fumble
            : r.amazed === 0
              ? 'Nobody was watching both the set-up and the reveal.'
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

  /** a rehearsal retry (the tutorial) doesn't count against you */
  retry(free = false) {
    if (free && !this.perf?.result?.landed) this.fails = Math.max(0, this.fails - 1);
    this.startTrick(this.idx);
  }

  next() {
    this.startTrick(this.idx + 1);
  }

  end(dropped: boolean) {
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
