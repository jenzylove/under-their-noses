import type { Venue } from '../game/venues';
import { CAREER, type Career } from '../game/Career';
import { GIMMICKS, GIMMICK_ORDER, type GimmickId } from '../game/Gimmicks';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(3 - n);

export interface NightSummary {
  venue: string;
  dropped: boolean;
  landed: number;
  of: number;
  tips: number;
  fee: number;
  stars: number;
  movedUp: string | null;
}

/** Between shows: the booker, the money tin and the gimmick trunk. */
export class GreenRoom {
  el = document.createElement('div');
  onBook: (venueId: string) => void = () => {};
  onNewCareer: () => void = () => {};
  private summary: NightSummary | null = null;
  private confirmReset = false;

  constructor(
    root: HTMLElement,
    private career: Career,
    private venues: Venue[],
  ) {
    this.el.className = 'green';
    root.append(this.el);
    this.el.addEventListener('click', (e) => this.click(e));
  }

  open(summary: NightSummary | null = null) {
    this.summary = summary;
    this.confirmReset = false;
    this.render();
    document.body.style.cursor = 'auto';
    requestAnimationFrame(() => this.el.classList.add('on'));
  }

  close() {
    this.el.classList.remove('on');
  }

  get isOpen() {
    return this.el.classList.contains('on');
  }

  private venue(id: string) {
    return this.venues.find((v) => v.id === id)!;
  }

  private render() {
    const s = this.career.s;
    const sug = this.career.suggested();
    const sm = this.summary;
    let night = '';
    if (sm) {
      const v = this.venue(sm.venue);
      const head = sm.dropped ? 'Dropped.' : sm.landed === sm.of ? 'A clean night.' : 'Curtain.';
      const line = sm.dropped
        ? `${sm.landed} of ${sm.of} landed at ${esc(v.name)}. No fee, $${sm.tips} in tips. They won't book you again until you've worked somewhere else.`
        : `${sm.landed} of ${sm.of} landed at ${esc(v.name)}. The fee was $${sm.fee}, and the tips came to $${sm.tips}.`;
      const up = sm.movedUp ? `<div class="up">The booker has a new room for you: <b>${esc(this.venue(sm.movedUp).name)}</b>.</div>` : '';
      night = `<div class="night ${sm.dropped ? 'bad' : ''}"><div class="h">${head} <span class="st">${sm.dropped ? '' : stars(sm.stars)}</span></div><div class="l">${line}</div>${up}</div>`;
    }
    const topped = s.topped ? `<div class="topped">You played the Starfall Room. Every room is yours now; go back for three stars.</div>` : '';

    const rooms = CAREER.map((id, i) => {
      const v = this.venue(id);
      const locked = i > s.reach;
      const cold = s.cold === id;
      const best = s.best[id];
      const meta = `${v.seats.length} in the house · ${v.setList.length} tricks · fee $${v.pay}`;
      if (locked) return `<div class="room locked"><div class="rn">${i === s.reach + 1 ? 'Next on the list' : 'Further up'}</div><div class="rb">The booker hasn't put you in front of this crowd yet.</div></div>`;
      const btn = cold
        ? `<span class="cold">Not after last time</span>`
        : `<button class="click book ${id === sug ? 'primary' : ''}" data-book="${id}">${best ? 'Play it again' : 'Book it'}</button>`;
      return `<div class="room ${id === sug && !cold ? 'sug' : ''}">
        <div class="rtop"><div class="rn">${esc(v.name)}</div><div class="rs">${best ? stars(best.stars) : ''}</div></div>
        <div class="rb">${esc(v.blurb)}</div>
        <div class="rm">${meta}</div>
        <div class="ra">${btn}</div>
      </div>`;
    }).join('');

    const trunk = GIMMICK_ORDER.map((id) => {
      const g = GIMMICKS[id];
      const owned = s.owned.includes(id);
      const slot = s.slots[0] === id ? 0 : s.slots[1] === id ? 1 : -1;
      const act = owned
        ? `<button class="click slot ${slot === 0 ? 'on' : ''}" data-slot="0" data-g="${id}">Q</button><button class="click slot ${slot === 1 ? 'on' : ''}" data-slot="1" data-g="${id}">E</button>`
        : `<button class="click buy" data-buy="${id}" ${s.money < g.price ? 'disabled' : ''}>Buy · $${g.price}</button>`;
      return `<div class="gim ${owned ? 'owned' : ''}"><div class="gtop"><div class="gn">${esc(g.name)}</div><div class="ga">${act}</div></div><div class="gp">${esc(g.pitch)}</div></div>`;
    }).join('');

    this.el.innerHTML = `
      <div class="wrap">
        <header>
          <div class="mirror"><div class="kicker">Between shows</div>
          <h2>The green room</h2></div>
          <div class="tin"><b>$${s.money}</b> in the tin <span>·</span> ${s.shows} ${s.shows === 1 ? 'show' : 'shows'} played</div>
        </header>
        ${night}${topped}
        <div class="cols">
          <section><h3>The booker</h3><div class="rooms">${rooms}</div></section>
          <section><h3>The trunk</h3><div class="hint">Gimmicks fire with Q and E, once a trick. Each one pulls the eyes somewhere loud for a moment.</div><div class="trunk">${trunk}</div></section>
        </div>
        <footer><button class="click reset">${this.confirmReset ? 'Click again to wipe your career' : 'Start a new career'}</button></footer>
      </div>`;
  }

  private click(e: MouseEvent) {
    const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!t || t.disabled) return;
    if (t.dataset.book) {
      this.close();
      this.onBook(t.dataset.book);
      return;
    }
    if (t.dataset.buy) {
      const id = t.dataset.buy as GimmickId;
      this.career.buy(id, GIMMICKS[id].price);
    } else if (t.dataset.slot) {
      const slot = Number(t.dataset.slot) as 0 | 1;
      const id = t.dataset.g as GimmickId;
      this.career.equip(slot, this.career.s.slots[slot] === id ? null : id);
    } else if (t.classList.contains('reset')) {
      if (!this.confirmReset) {
        this.confirmReset = true;
        this.render();
        return;
      }
      this.close();
      this.onNewCareer();
      return;
    }
    const keepNight = this.summary;
    this.render();
    this.summary = keepNight;
  }
}
