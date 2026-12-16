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
        ? `${sm.landed} of ${sm.of} landed at ${esc(v.name)}. No fee, $${sm.tips} in tips. ${s.reach > 0 ? "They won't book you again until you've worked somewhere else." : 'The stage manager gives you one more matinee.'}`
        : `${sm.landed} of ${sm.of} landed at ${esc(v.name)}. The fee was $${sm.fee}, and the tips came to $${sm.tips}.`;
      const up = sm.movedUp ? `<div class="up">The booker has a new room for you: <b>${esc(this.venue(sm.movedUp).name)}</b>.</div>` : '';
      night = `<div class="night ${sm.dropped ? 'bad' : ''}"><div class="h">${head} <span class="st">${sm.dropped ? '' : stars(sm.stars)}</span></div><div class="l">${line}</div>${up}</div>`;
    }
    const topped = s.topped ? `<div class="topped">You played the Starfall Room. Every room is yours now; go back for three stars.</div>` : '';

    const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
    const open = CAREER.filter((_, i) => i <= s.reach);
    const ahead = CAREER.length - open.length;
    const rooms =
      open
        .map((id, i) => {
          const v = this.venue(id);
          const cold = !this.career.canBook(id);
          const best = s.best[id];
          const act = cold
            ? `<span class="cold">Not after last time</span>`
            : `<button class="click book ${id === sug ? 'primary' : ''}" data-book="${id}">${best ? 'Play it again' : 'Book it'}</button>`;
          return `<div class="row ${id === sug && !cold ? 'sug' : ''} ${cold ? 'dim' : ''}">
            <div class="no">${ROMAN[i]}</div>
            <div class="nm">${esc(v.name)}${best ? `<small>${stars(best.stars)}</small>` : ''}</div>
            <div>${act}</div>
            <div class="ds">${esc(v.blurb)}</div>
            <div class="mt">${v.seats.length} in the house · ${v.setList.length} tricks · fee $${v.pay}</div>
          </div>`;
        })
        .join('') +
      (ahead > 0
        ? `<div class="ahead">${'<i></i>'.repeat(ahead)} ${ahead === 1 ? 'One more room' : `${ahead} more rooms`} open as the booker comes to trust you.</div>`
        : '');

    const trunk = GIMMICK_ORDER.map((id) => {
      const g = GIMMICKS[id];
      const owned = s.owned.includes(id);
      const slot = s.slots[0] === id ? 0 : s.slots[1] === id ? 1 : -1;
      const short = g.price - s.money;
      const act = owned
        ? `<button class="click slot ${slot === 0 ? 'on' : ''}" data-slot="0" data-g="${id}">Q</button><button class="click slot ${slot === 1 ? 'on' : ''}" data-slot="1" data-g="${id}">E</button>`
        : short > 0
          ? `<span class="price">$${g.price}</span>`
          : `<button class="click buy" data-buy="${id}">Pay $${g.price} from the tin</button>`;
      const meta = owned ? 'In your trunk. Put it on Q or E' : short > 0 ? `$${short} more in tips` : 'You can afford it';
      return `<div class="row ${short > 0 && !owned ? 'dim' : ''}">
        <div class="no">✦</div>
        <div class="nm">${esc(g.name)}</div>
        <div>${act}</div>
        <div class="ds">${esc(g.pitch)}</div>
        <div class="mt">${meta}</div>
      </div>`;
    }).join('');

    this.el.innerHTML = `
      <div class="wrap">
        <header>
          <div class="mirror"><div class="kicker">Between shows</div><h2>The green room</h2></div>
          <div class="tin"><b>$${s.money}</b><span>in the tin · ${s.shows} ${s.shows === 1 ? 'show' : 'shows'}</span></div>
        </header>
        ${night}${topped}
        <div class="cols">
          <section><h3>The booker</h3>${rooms}</section>
          <section><h3>The trunk</h3><div class="hint">Paid from your tips. Each one fires once a trick with Q or E and pulls every eye somewhere loud.</div>${trunk}</section>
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
