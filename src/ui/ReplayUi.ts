import { GIMMICKS, type GimmickId } from '../game/Gimmicks';
import type { ReplayPlayer, ReplayView } from '../game/Replay';

const h = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

const SPEEDS = [1, 0.5, 0.25];

/** The replay booth: pick a seat, scrub, slow it down, save a clip. */
export class ReplayUi {
  el = h('div', 'replay');
  private vig = h('div', 'replay-vig');
  private head = h('div', 'replay-head');
  private circled = h('div', 'replay-circled');
  private bar = h('div', 'replay-bar');
  private seats = h('div', 'seats');
  private track = h('div', 'track');
  private fill = h('i');
  private play = h('button', 'rbtn', '❚❚');
  private speedBtn = h('button', 'rbtn', '1×');
  private saveBtn = h('button', 'rbtn', 'Save clip');
  private doneBtn = h('button', 'rbtn primary', 'Done');
  private rec = h('div', 'replay-rec', '<span></span>Recording');
  private speedIdx = 0;
  private chips: { el: HTMLElement; v: ReplayView }[] = [];
  private dragging = false;
  recording = false;
  onDone: () => void = () => {};
  onSave: () => void = () => {};
  player: ReplayPlayer | null = null;

  constructor(root: HTMLElement) {
    const left = h('div', 'ctl');
    left.append(this.play, this.speedBtn);
    const right = h('div', 'ctl');
    right.append(this.saveBtn, this.doneBtn);
    this.track.append(this.fill);
    const mid = h('div', 'mid');
    mid.append(this.seats, this.track);
    this.bar.append(left, mid, right);
    this.el.append(this.vig, this.head, this.circled, this.rec, this.bar);
    root.append(this.el);

    const stop = (fn: () => void) => (e: Event) => {
      e.stopPropagation();
      fn();
    };
    this.play.addEventListener(
      'click',
      stop(() => {
        const p = this.player;
        if (!p) return;
        if (!p.playing && p.t >= p.rec.duration - 0.01) p.seek(0);
        p.playing = !p.playing;
      }),
    );
    this.speedBtn.addEventListener(
      'click',
      stop(() => {
        this.speedIdx = (this.speedIdx + 1) % SPEEDS.length;
        if (this.player) this.player.speed = SPEEDS[this.speedIdx];
        this.speedBtn.textContent = SPEEDS[this.speedIdx] === 1 ? '1×' : SPEEDS[this.speedIdx] === 0.5 ? '½×' : '¼×';
      }),
    );
    this.saveBtn.addEventListener('click', stop(() => this.onSave()));
    this.doneBtn.addEventListener('click', stop(() => this.onDone()));
    const seek = (e: PointerEvent) => {
      const p = this.player;
      if (!p) return;
      const r = this.track.getBoundingClientRect();
      const k = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      p.seek(k * p.rec.duration);
    };
    this.track.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.dragging = true;
      this.track.setPointerCapture(e.pointerId);
      seek(e);
    });
    this.track.addEventListener('pointermove', (e) => this.dragging && seek(e));
    this.track.addEventListener('pointerup', () => (this.dragging = false));
    addEventListener('keydown', (e) => {
      if (!this.el.classList.contains('on') || this.recording) return;
      if (e.code === 'Space') {
        e.preventDefault();
        this.play.click();
      } else if (e.code === 'Escape') this.onDone();
      else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') this.cycle(e.code === 'ArrowRight' ? 1 : -1);
    });
  }

  open(p: ReplayPlayer) {
    this.player = p;
    this.speedIdx = 0;
    p.speed = 1;
    this.speedBtn.textContent = '1×';
    // seat choices, then the cut
    this.seats.innerHTML = '';
    this.chips = [];
    const views: { label: string; v: ReplayView }[] = [{ label: "Magician's cut", v: { kind: 'cut' } }, ...p.seatChoices().map((s) => ({ label: s.label, v: { kind: 'seat', idx: s.idx } as ReplayView }))];
    const prev = h('button', 'chip arrow', '‹');
    prev.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycle(-1);
    });
    this.seats.append(prev);
    for (const { label, v } of views) {
      const c = h('button', 'chip', label);
      c.addEventListener('click', (e) => {
        e.stopPropagation();
        this.choose(v);
      });
      this.seats.append(c);
      this.chips.push({ el: c, v });
    }
    const next = h('button', 'chip arrow', '›');
    next.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycle(1);
    });
    this.seats.append(next);
    // the event ticks along the scrubber
    this.track.querySelectorAll('.tick').forEach((t) => t.remove());
    const d = p.rec.duration || 1;
    for (const ev of p.rec.events) {
      if (ev.kind === 'judge') continue;
      const t = h('b', 'tick ' + ev.kind);
      t.style.left = (ev.t / d) * 100 + '%';
      if (ev.end !== undefined) t.style.width = ((ev.end - ev.t) / d) * 100 + '%';
      t.title = ev.kind === 'catch' ? 'Someone caught it' : ev.kind === 'reveal' ? 'The reveal' : ev.kind === 'heckle' ? 'The heckle' : ev.kind === 'gimmick' ? (GIMMICKS[ev.name as GimmickId]?.name ?? 'A gimmick') : 'The ' + ev.kind;
      this.track.append(t);
    }
    this.el.classList.add('on');
    document.body.style.cursor = 'auto';
    this.mark();
  }

  close() {
    this.el.classList.remove('on');
    this.player = null;
  }

  choose(v: ReplayView) {
    this.player?.setView(v);
    this.mark();
  }

  /** step to the next seat in the room (any seat, not only the offered ones) */
  cycle(dir: number) {
    const p = this.player;
    if (!p) return;
    const n = p.w.sim.size;
    const cur = p.view.kind === 'seat' ? p.view.idx : dir > 0 ? -1 : n;
    this.choose({ kind: 'seat', idx: (cur + dir + n) % n });
  }

  private mark() {
    const p = this.player;
    if (!p) return;
    for (const c of this.chips) {
      const on = c.v.kind === p.view.kind && (c.v.kind === 'cut' || (p.view.kind === 'seat' && c.v.idx === p.view.idx));
      c.el.classList.toggle('on', on);
    }
    const seat = p.view.kind === 'seat' ? p.w.sim.people[p.view.idx].seat : null;
    const label =
      p.view.kind === 'cut'
        ? "The magician's cut"
        : `From row ${seat!.row + 1}${seat!.type === 'casual' ? '' : ' · ' + ({ kid: 'a kid', sceptic: 'the sceptic', drunk: 'a drunk', filmer: 'someone filming', rival: 'the rival', camera: 'the camera', casual: '' } as Record<string, string>)[seat!.type]}`;
    this.head.innerHTML = `<span>Replay</span>${label}`;
    this.vig.classList.toggle('on', p.view.kind === 'seat');
    this.el.classList.toggle('filmer', seat?.type === 'filmer' || seat?.type === 'camera');
  }

  update() {
    const p = this.player;
    if (!p) return;
    const d = p.rec.duration || 1;
    this.fill.style.width = (p.t / d) * 100 + '%';
    const pl = p.playing ? '❚❚' : '▶';
    if (this.play.textContent !== pl) this.play.textContent = pl;
    const c = p.circled;
    if (c) {
      if (this.circled.textContent !== c) this.circled.textContent = c;
      this.circled.classList.add('on');
    } else this.circled.classList.remove('on');
    const key = p.view.kind === 'cut' ? 'cut' : 'seat' + p.view.idx;
    if (key !== this.viewKey) {
      this.viewKey = key;
      this.mark();
    }
  }
  private viewKey = '';

  setRecording(on: boolean) {
    this.recording = on;
    this.el.classList.toggle('recording', on);
    this.saveBtn.textContent = on ? 'Saving…' : 'Save clip';
  }
}
