/** DOM overlay: title, trick card, prompts, subtitles, the house meters and the result card. */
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
  private watchBar!: HTMLElement;
  private setupBar!: HTMLElement;
  private setupRow!: HTMLElement;
  private pips: HTMLElement[] = [];
  private patterRing!: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    root.append(this.letterbox, this.trick, this.house, this.gimmicks, this.prompt, this.subs, this.secret, this.toasts, this.result, this.black, this.title, this.cursor);
    this.house.innerHTML = `
      <div class="row"><span>Eyes on your hand</span><span class="w">0%</span></div>
      <div class="bar"><i></i></div>
      <div class="row setupRow"><span>Saw the set-up</span><span class="s">0%</span></div>
      <div class="bar setup"><i></i></div>
      <div class="row"><span>Caught</span><span class="pips"></span></div>
      <div class="row"><span>Patter</span><span class="patter"><span class="ring" style="--p:100"></span></span></div>`;
    this.watchBar = this.house.querySelector('.bar i')!;
    this.setupBar = this.house.querySelector('.bar.setup i')!;
    this.setupRow = this.house.querySelector('.setupRow')!;
    const pipsEl = this.house.querySelector('.pips')!;
    for (let i = 0; i < 3; i++) {
      const p = h('span', 'pip');
      pipsEl.append(p);
      this.pips.push(p);
    }
    this.patterRing = this.house.querySelector('.ring')!;
    this.secret.innerHTML = `<div class="dial" style="--p:0">A</div><div class="lbl">Taking</div>`;
  }

  showTitle(onGo: () => void, onContinue?: () => void) {
    this.title.innerHTML = `
      <h1>Under Their Noses</h1>
      <div class="sub">Every eye in the house is a beam of light. Work in the dark between them.</div>
      ${onContinue ? '<button class="go click cont">Back to the green room</button><button class="again click">Start from the first night</button>' : '<button class="go click">Take the stage</button>'}
      <div class="fine">Mouse · click · right-click · Space · hold A S D · Q E · best with sound</div>`;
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
      .map((g) => `<div class="g ${g.id ? 'g-' + g.id : 'empty'}${g.used ? ' used' : ''}"><span class="k">${g.key}</span><span class="n">${g.id ? esc(g.name) : '—'}</span></div>`)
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

  setPrompt(text: string | null, keys: string[] = []) {
    if (!text) {
      this.prompt.classList.remove('on');
      return;
    }
    this.prompt.innerHTML = `<div class="text">${esc(text)}</div>${keys.length ? `<div class="keys">${keys.map((k) => `<span class="key">${esc(k)}</span>`).join('')}</div>` : ''}`;
    // restart the fade so a new beat reads as new
    this.prompt.classList.remove('on');
    void this.prompt.offsetWidth;
    this.prompt.classList.add('on');
  }

  setSecret(key: string | null, fill: number) {
    if (!key) {
      this.secret.classList.remove('on');
      return;
    }
    const dial = this.secret.firstElementChild as HTMLElement;
    dial.textContent = key;
    dial.style.setProperty('--p', String(Math.round(fill * 100)));
    (this.secret.lastElementChild as HTMLElement).textContent = key === 'A' ? 'Taking' : key === 'S' ? 'Loading' : 'Ditching';
    this.secret.classList.add('on');
  }

  /** plays the baked voice for a line, if there is one; returns its length */
  voiceHook: (who: string, line: string, pan: number) => number = () => 0;

  sub(who: string, line: string, dur = 2.4, heckle = false, pan = 0) {
    const spoken = this.voiceHook(who, line, pan);
    if (spoken > 0) dur = Math.max(dur, spoken + 0.5);
    const e = h('div', 'sub-line' + (heckle ? ' heckle' : ''), `<b>${esc(who)}</b>${esc(line)}`);
    const wrap = h('div');
    wrap.append(e);
    this.subs.append(wrap);
    requestAnimationFrame(() => e.classList.add('on'));
    setTimeout(() => {
      e.classList.remove('on');
      setTimeout(() => wrap.remove(), 300);
    }, dur * 1000);
  }

  toast(msg: string, kind: '' | 'warn' | 'good' | 'bad' = '') {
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
