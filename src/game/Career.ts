import type { GimmickId } from './Gimmicks';

/** the order the booker offers rooms in */
export const CAREER = ['palace', 'street', 'bar', 'party', 'cruise', 'theatre', 'vegas'] as const;

export interface Best {
  landed: number;
  of: number;
  /** 1 = finished, 2 = every trick landed, 3 = every trick landed and nobody caught a thing */
  stars: number;
}

export interface Save {
  v: 1;
  money: number;
  /** how far up the list the booker will book you (index into CAREER) */
  reach: number;
  owned: GimmickId[];
  slots: [GimmickId | null, GimmickId | null];
  best: Record<string, Best>;
  shows: number;
  /** the room that dropped you: the booker won't put you back in it until you've played elsewhere */
  cold: string | null;
  /** the Starfall Room was played to the end */
  topped: boolean;
}

const KEY = 'under-their-noses.career.v1';

export function freshSave(): Save {
  return { v: 1, money: 0, reach: 0, owned: [], slots: [null, null], best: {}, shows: 0, cold: null, topped: false };
}

export class Career {
  s: Save;
  constructor() {
    this.s = Career.load() ?? freshSave();
  }

  static load(): Save | null {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw) as Save;
      if (s.v !== 1) return null;
      return { ...freshSave(), ...s };
    } catch {
      return null;
    }
  }

  static exists() {
    return !!Career.load();
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.s));
    } catch {
      /* private mode: the career lasts the session */
    }
  }

  reset() {
    this.s = freshSave();
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }

  canBook(id: string) {
    const i = CAREER.indexOf(id as (typeof CAREER)[number]);
    // a room goes cold after a dropped show, but never the only room you have
    return i >= 0 && i <= this.s.reach && (this.s.cold !== id || this.s.reach === 0);
  }

  /** the room the booker suggests next */
  suggested(): string {
    const top = CAREER[Math.min(this.s.reach, CAREER.length - 1)];
    if (this.canBook(top)) return top;
    for (let i = this.s.reach; i >= 0; i--) if (this.canBook(CAREER[i])) return CAREER[i];
    return CAREER[0];
  }

  /** a night is over: bank it, move up, remember the best */
  finishShow(venueId: string, r: { dropped: boolean; landed: number; of: number; caught: number; tips: number; fee: number }) {
    const s = this.s;
    s.shows++;
    s.money += r.tips + (r.dropped ? 0 : r.fee);
    const i = CAREER.indexOf(venueId as (typeof CAREER)[number]);
    let movedUp = false;
    if (r.dropped) s.cold = s.reach > 0 ? venueId : null;
    else {
      if (s.cold && s.cold !== venueId) s.cold = null;
      if (i === s.reach && i < CAREER.length - 1) {
        s.reach++;
        movedUp = true;
      }
      if (venueId === 'vegas') s.topped = true;
    }
    const stars = r.dropped ? 0 : r.landed === r.of ? (r.caught === 0 ? 3 : 2) : 1;
    const prev = s.best[venueId];
    if (!prev || stars > prev.stars || (stars === prev.stars && r.landed > prev.landed)) s.best[venueId] = { landed: r.landed, of: r.of, stars };
    this.save();
    return { movedUp, stars };
  }

  buy(id: GimmickId, price: number) {
    const s = this.s;
    if (s.owned.includes(id) || s.money < price) return false;
    s.money -= price;
    s.owned.push(id);
    // fill an empty slot so it's ready on stage
    if (!s.slots[0]) s.slots[0] = id;
    else if (!s.slots[1]) s.slots[1] = id;
    this.save();
    return true;
  }

  equip(slot: 0 | 1, id: GimmickId | null) {
    const s = this.s;
    if (id && !s.owned.includes(id)) return;
    const other = (1 - slot) as 0 | 1;
    if (id && s.slots[other] === id) s.slots[other] = s.slots[slot];
    s.slots[slot] = id;
    this.save();
  }
}
