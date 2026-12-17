/** DOM overlay: title, trick card, prompts, subtitles, the house meters and the result card. */
import * as THREE from 'three';

export interface Tag {
  id: string;
  text: string;
  sub?: string;
  pos: THREE.Vector3;
  /** which way the label leans from its point */
  side?: 'left' | 'right' | 'up';
  kind?: '' | 'warn' | 'good';
}
const h = (tag: string, cls = '', html = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export class Hud {
  root: HTMLElement;
  black = h('div', 'black');
  letterbox = h('div', 'letterbox');
  title = h('div', 'title');
  trick = h('div', 'trick');
  house = h('div', 'house');
  prompt = h('div', 'prompt');
  subs = h('div', 'subs');
  secret = h('div', 'secret');
  toasts = h('div', 'toasts');
  result = h('div', 'result');
  cursor = h('div', 'cursor');
  gimmicks = h('div', 'gimmicks');
  tags = h('div', 'tags');
  intro = h('div', 'intro');
  moment = h('div', 'moment');
  private tagEls = new Map<string, HTMLElement>();
  private watchBar!: HTMLElement;
  private setupBar!: HTMLElement;
  private setupRow!: HTMLElement;
  private pips: HTMLElement[] = [];
  private patterRing!: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    root.append(this.letterbox, this.tags, this.trick, this.house, this.gimmicks, this.prompt, this.subs, this.secret, this.toasts, this.moment, this.result, this.intro, this.black, this.title, this.cursor);
    this.house.innerHTML = `
      <div class="hd">The house</div>
      <div class="row"><span>Watching your show hand</span><span class="w">0%</span></div>
      <div class="bar"><i></i></div>
      <div class="row setupRow"><span>Saw the set-up</span><span class="s">0%</span></div>
      <div class="bar setup"><i></i></div>
      <div class="row spot"><span>Spotted you</span><span class="pips"></span></div>
      <div class="fine">Three spot you and someone heckles</div>
      <div class="row"><span>Patter (Space)</span><span class="patter"><span class="ring" style="--p:100"></span></span></div>`;
    this.watchBar = this.house.querySelector('.bar i')!;
    this.setupBar = this.house.querySelector('.bar.setup i')!;
    this.setupRow = this.house.querySelector('.setupRow')!;
    const pipsEl = this.house.querySelector('.pips')!;
    for (let i = 0; i < 3; i++) {
      const p = h('span', 'pip', '<svg viewBox="0 0 24 14"><path d="M1 7C5 1.5 19 1.5 23 7 19 12.5 5 12.5 1 7Z"/><circle cx="12" cy="7" r="3.2"/></svg>');
      pipsEl.append(p);
      this.pips.push(p);
    }
    this.patterRing = this.house.querySelector('.ring')!;
    this.secret.innerHTML = `<div class="dial" style="--p:0">A</div><div class="txt"><div class="lbl">Taking</div><div class="seen"></div></div>`;
  }

  showTitle(onGo: () => void, onContinue?: () => void) {
    this.title.innerHTML = `
      <h1>Under Their Noses</h1>
      <div class="sub">Every eye in the house is a beam of light. Work in the dark between them.</div>
      ${onContinue ? '<button class="go click cont">Back to the green room</button><button class="again click">Start from the first night</button>' : '<button class="go click">Take the stage</button>'}
      <div class="fine">Mouse or trackpad · click or F · R · Space · A S D · Q E · best with sound<span class="made">Faces, walls and props made with fal · Voices by ElevenLabs</span></div>`;
    this.title.classList.remove('hide');
    const hide = () => this.title.classList.add('hide');
    if (onContinue) {
      this.title.querySelector('.cont')!.addEventListener('click', () => {
        hide();
        onContinue();
      });
      this.title.querySelector('.again')!.addEventListener('click', () => {
        hide();
        onGo();
      });
    } else
      this.title.querySelector('.go')!.addEventListener('click', () => {
        hide();
        onGo();
      });
  }

  fadeFromBlack(on = true) {
    this.black.classList.toggle('off', on);
  }

  setTrick(venue: string, name: string, effect: string) {
    this.trick.innerHTML = `<div class="venue">${esc(venue)}</div><div class="name">${esc(name)}</div><div class="effect">${esc(effect)}</div>`;
    this.trick.classList.add('on');
  }

  hideTrick() {
    this.trick.classList.remove('on');
  }

  /** the Q and E slots, bottom right; null hides them */
  setGimmicks(slots: { key: string; name: string; used: boolean; id: string | null }[] | null) {
    if (!slots) {
      this.gimmicks.classList.remove('on');
      return;
    }
    this.gimmicks.innerHTML = slots
      .map((g) => `<div class="g ${g.id ? 'g-' + g.id : 'empty'}${g.used ? ' used' : ''}"><span class="k">${g.key}</span><span class="n">${g.id ? esc(g.name) : 'Empty'}</span></div>`)
      .join('');
    this.gimmicks.classList.add('on');
  }

  setHouse(on: boolean) {
    this.house.classList.toggle('on', on);
  }

  updateHouse(watch: number, setup: number, setupOn: boolean, caught: number, patter: number) {
    this.watchBar.style.width = `${Math.round(watch * 100)}%`;
    (this.house.querySelector('.w') as HTMLElement).textContent = `${Math.round(watch * 100)}%`;
    this.setupBar.style.width = `${Math.round(setup * 100)}%`;
    (this.house.querySelector('.s') as HTMLElement).textContent = `${Math.round(setup * 100)}%`;
    this.setupRow.style.opacity = setupOn ? '1' : '0.45';
    this.pips.forEach((p, i) => p.classList.toggle('on', i < caught));
    this.patterRing.style.setProperty('--p', String(Math.round(patter * 100)));
  }

  setPrompt(text: string | null, keys: string[] = [], step?: { i: number; of: number }) {
    if (!text) {
      this.prompt.classList.remove('on');
      return;
    }
    const steps = step
      ? `<div class="step"><span>Step ${step.i + 1} of ${step.of}</span><span class="dots">${Array.from({ length: step.of }, (_, k) => `<i class="${k < step.i ? 'done' : k === step.i ? 'now' : ''}"></i>`).join('')}</span></div>`
      : '';
    this.prompt.innerHTML = `${steps}<div class="text">${esc(text)}</div>${keys.length ? `<div class="keys">${keys.map((k) => `<span class="key">${esc(k)}</span>`).join('')}</div>` : ''}`;
    // restart the fade so a new beat reads as new
    this.prompt.classList.remove('on');
    void this.prompt.offsetWidth;
    this.prompt.classList.add('on');
  }

  setSecret(key: string | null, fill: number, seeing = 0) {
    if (!key) {
      this.secret.classList.remove('on');
      return;
    }
    const dial = this.secret.firstElementChild as HTMLElement;
    dial.textContent = key;
    dial.style.setProperty('--p', String(Math.round(fill * 100)));
    (this.secret.querySelector('.lbl') as HTMLElement).textContent = key === 'A' ? 'Taking' : key === 'S' ? 'Loading' : 'Ditching';
    (this.secret.querySelector('.seen') as HTMLElement).textContent = seeing ? `${seeing} ${seeing === 1 ? 'person sees' : 'people see'} it` : 'Nobody sees it';
    this.secret.classList.toggle('seen-warn', seeing > 0);
    this.secret.classList.add('on');
  }

  /** labels pinned to things in the world: what is what, while you learn */
  setTags(list: Tag[], camera: THREE.Camera) {
    const keep = new Set<string>();
    const v = new THREE.Vector3();
    // the step box at the top: labels slide below it, never behind it
    const avoid = this.prompt.classList.contains('on') ? this.prompt.getBoundingClientRect() : null;
    for (const t of list) {
      v.copy(t.pos).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue;
      keep.add(t.id);
      let el = this.tagEls.get(t.id);
      if (!el) {
        el = h('div', 'tag');
        el.innerHTML = '<i class="pt"></i><i class="ln"></i><div class="lb"><b></b><span></span></div>';
        this.tags.append(el);
        this.tagEls.set(t.id, el);
        requestAnimationFrame(() => el!.classList.add('on'));
      }
      el.className = `tag on ${t.side ?? 'right'} ${t.kind ?? ''}`;
      el.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
      el.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
      const b = el.querySelector('b')!;
      if (b.textContent !== t.text) b.textContent = t.text;
      const sp = el.querySelector('span')!;
      if (sp.textContent !== (t.sub ?? '')) sp.textContent = t.sub ?? '';
      this.keepInView(el, avoid);
    }
    for (const [id, el] of this.tagEls)
      if (!keep.has(id)) {
        el.remove();
        this.tagEls.delete(id);
      }
  }

  /** nudge a label so it sits fully on screen, with a margin, and clear of the step box */
  private keepInView(el: HTMLElement, avoid: DOMRect | null) {
    const lb = el.querySelector('.lb') as HTMLElement;
    const ox = Number(lb.dataset.dx ?? 0),
      oy = Number(lb.dataset.dy ?? 0);
    const r = lb.getBoundingClientRect();
    // where it would sit with no nudge
    const L = r.left - ox,
      R = r.right - ox,
      T = r.top - oy,
      B = r.bottom - oy;
    const m = 14;
    let dx = 0,
      dy = 0;
    if (L < m) dx = m - L;
    else if (R > innerWidth - m) dx = innerWidth - m - R;
    if (T < m) dy = m - T;
    else if (B > innerHeight - m) dy = innerHeight - m - B;
    if (avoid && avoid.width > 0) {
      const l = L + dx,
        rr = R + dx,
        t = T + dy,
        b = B + dy;
      if (rr > avoid.left - 8 && l < avoid.right + 8 && b > avoid.top - 8 && t < avoid.bottom + 8) dy += avoid.bottom + 10 - t;
    }
    dx = Math.round(dx);
    dy = Math.round(dy);
    if (dx !== ox || dy !== oy) {
      lb.dataset.dx = String(dx);
      lb.dataset.dy = String(dy);
      lb.style.translate = dx || dy ? `${dx}px ${dy}px` : '';
    }
    // a label pushed off its line drops the line rather than point at nothing
    (el.querySelector('.ln') as HTMLElement).style.opacity = Math.abs(dx) + Math.abs(dy) > 24 ? '0' : '';
  }

  /** before the very first trick: the whole game on one programme page */
  hideIntro() {
    this.intro.classList.remove('on');
  }

  showIntro(onReady: () => void) {
    this.intro.innerHTML = `
      <div class="page">
        <div class="kicker">Tonight's programme</div>
        <h2>How a trick works</h2>
        <div class="cols">
          <div class="col">
            <svg viewBox="0 0 120 70"><g class="ink"><path d="M8 35C22 18 46 18 60 35 46 52 22 52 8 35Z"/><circle cx="34" cy="35" r="7"/></g><path class="beam" d="M60 35 L116 22 M60 35 L116 35 M60 35 L116 48"/></svg>
            <b>Every glowing pair of eyes shows where someone looks.</b>
            <p>Each person in the house looks at one thing. Their line shows you what.</p>
          </div>
          <div class="col">
            <svg viewBox="0 0 120 70"><g class="ink"><path d="M44 58V30c0-4 6-4 6 0v-14c0-4 6-4 6 0v12c0-4 6-4 6 0v4c0-4 6-4 6 0v14c0 8-4 12-12 12h-6c-4 0-6-2-6-6Z"/></g><path class="beam" d="M4 10 L50 26 M4 36 L46 34 M10 66 L46 44 M116 10 L66 26 M116 60 L70 44"/></svg>
            <b>Your right hand performs.</b>
            <p>Move the mouse, click to flash, Space to talk. The lines follow what moves, shines and speaks.</p>
          </div>
          <div class="col">
            <svg viewBox="0 0 120 70"><g class="ink dim"><path d="M76 58V30c0-4-6-4-6 0v-14c0-4-6-4-6 0v12c0-4-6-4-6 0v4c0-4-6-4-6 0v14c0 8 4 12 12 12h6c4 0 6-2 6-6Z"/></g><circle class="coin" cx="62" cy="40" r="6"/><path class="beam" d="M4 8 L30 16 M116 8 L100 16"/></svg>
            <b>Your left hand works in secret.</b>
            <p>Press A, S or D for the sneaky part. Do it where no line lands. If three people see it, someone heckles.</p>
          </div>
        </div>
        <div class="goal"><span>To land a trick</span>Six in ten of them must see the set-up, then see the reveal, and never see the secret.</div>
        <button class="btn primary click go">I'm ready</button>
      </div>`;
    this.intro.classList.add('on');
    document.body.style.cursor = 'auto';
    this.intro.querySelector('.go')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.intro.classList.remove('on');
      onReady();
    });
  }

  /** plays the baked voice for a line, if there is one; returns its length */
  voiceHook: (who: string, line: string, pan: number) => number = () => 0;

  /** face: a portrait of whoever speaks (their own sculpted face); left out when it is not there */
  sub(who: string, line: string, dur = 2.4, heckle = false, pan = 0, face?: { src: string; mood: number }) {
    const spoken = this.voiceHook(who, line, pan);
    if (spoken > 0) dur = Math.max(dur, spoken + 0.5);
    const e = h('div', 'sub-line' + (heckle ? ' heckle' : ''), `<b>${esc(who)}</b>${esc(line)}`);
    if (face) {
      const img = new Image();
      img.className = 'sub-face';
      img.alt = '';
      img.onerror = () => img.remove();
      img.src = face.src;
      e.dataset.mood = String(face.mood);
      e.prepend(img);
      e.classList.add('with-face');
    }
    const wrap = h('div');
    wrap.append(e);
    this.subs.append(wrap);
    requestAnimationFrame(() => e.classList.add('on'));
    setTimeout(() => {
      e.classList.remove('on');
      setTimeout(() => wrap.remove(), 300);
    }, dur * 1000);
  }

  /** a finished step: the prompt flashes a tick before the next one */
  stepDone() {
    const e = h('div', 'tick', '✓');
    this.root.append(e);
    requestAnimationFrame(() => e.classList.add('on'));
    setTimeout(() => e.remove(), 900);
  }

  /** the big beat in the middle of the screen: a gasp, a catch */
  bigMoment(head: string, sub: string, kind: 'good' | 'bad', dur = 1.8) {
    this.moment.className = 'moment ' + kind;
    this.moment.innerHTML = `<div class="hd">${esc(head)}</div>${sub ? `<div class="sb">${esc(sub)}</div>` : ''}`;
    void this.moment.offsetWidth;
    this.moment.classList.add('on');
    clearTimeout(this.momentT);
    this.momentT = window.setTimeout(() => this.moment.classList.remove('on'), dur * 1000);
  }
  private momentT = 0;

  toast(msg: string, kind: '' | 'warn' | 'good' | 'bad' = '') {
    // the same message pressed again stays one message
    if ([...this.toasts.children].some((c) => c.textContent === msg && c.classList.contains('on'))) return;
    const e = h('div', 'toast ' + kind, esc(msg));
    this.toasts.append(e);
    requestAnimationFrame(() => e.classList.add('on'));
    setTimeout(() => {
      e.classList.remove('on');
      setTimeout(() => e.remove(), 300);
    }, 2200);
  }

  showResult(opts: { good: boolean; verdict: string; why: string; stats: [string, string][]; buttons: { label: string; primary?: boolean; on: () => void }[] }) {
    this.result.innerHTML = `
      <div class="verdict ${opts.good ? 'good' : 'bad'}">${esc(opts.verdict)}</div>
      <div class="why">${esc(opts.why)}</div>
      <div class="stats">${opts.stats.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>
      <div class="btns"></div>`;
    const btns = this.result.querySelector('.btns')!;
    for (const b of opts.buttons) {
      const e = h('button', 'btn' + (b.primary ? ' primary' : ''), esc(b.label));
      e.addEventListener('click', (ev) => {
        ev.stopPropagation();
        b.on();
      });
      btns.append(e);
    }
    this.result.classList.add('on');
    document.body.style.cursor = 'auto';
  }

  hideResult() {
    this.result.classList.remove('on');
  }

  moveCursor(x: number, y: number, free: boolean) {
    this.cursor.style.left = x + 'px';
    this.cursor.style.top = y + 'px';
    this.cursor.classList.toggle('free', free);
  }
}
