import { World } from './World';
import { Venue } from './venues';
import { Performance } from './Performance';
import { TRICKS } from './Tricks';
import { Hud } from '../ui/Hud';
import { sfx } from '../audio/Sfx';
import { Recorder } from './Replay';

type ShowState = 'title' | 'intro' | 'trick' | 'result' | 'end';

interface Cue {
  at: number;
  fn: () => void;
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
  private lastCard: Parameters<Hud['showResult']>[0] | null = null;

  constructor(public w: World, public hud: Hud, public venue: Venue) {}

  /** schedule a callback in show time */
  private cue(delay: number, fn: () => void) {
    this.cues.push({ at: this.t + delay, fn });
  }

  /** the first minute: black, murmur, a whisper, the curtain parts */
  open(skipIntro = false) {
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
    this.recorder.start(this.w, def.id);
    this.hud.setTrick(`${this.venue.name} · trick ${i + 1} of ${this.venue.setList.length}`, def.name, def.effect);
    this.hud.setHouse(true);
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
    this.money += r.pay;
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
