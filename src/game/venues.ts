import * as THREE from 'three';
import { rng } from '../util';

export type CrowdType = 'casual' | 'kid' | 'sceptic' | 'drunk' | 'filmer' | 'rival' | 'camera';

export interface Seat {
  /** where the person's head sits */
  head: THREE.Vector3;
  /** body yaw (facing direction), radians around Y, 0 = facing +z (toward the stage) */
  yaw: number;
  type: CrowdType;
  standing: boolean;
  scale: number;
  row: number;
}

export type VenueKind = 'theatre' | 'street' | 'bar' | 'party' | 'cruise' | 'vegas';

export interface Venue {
  id: string;
  name: string;
  blurb: string;
  kind: VenueKind;
  pay: number;
  /** warm key light color and the house glow */
  key: number;
  fill: number;
  haze: number;
  curtain: boolean;
  seats: Seat[];
  /** tricks played here, by id, in order */
  setList: string[];
  /** fraction of the house that must be amazed for a good review */
  bar: number;
}

function theatreRows(rows: number, perRow: number, seed: number, mix: Partial<Record<CrowdType, number>>, opts: { startZ?: number; rowGap?: number; rake?: number; seatGap?: number } = {}) {
  const R = rng(seed);
  const seats: Seat[] = [];
  const startZ = opts.startZ ?? -3.2;
  const rowGap = opts.rowGap ?? 1.0;
  const rake = opts.rake ?? 0.24;
  const gap = opts.seatGap ?? 0.62;
  for (let r = 0; r < rows; r++) {
    const n = perRow + (r % 2 ? 0 : 0);
    const z = startZ - r * rowGap;
    // seats sit on a gentle arc facing the stage
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * gap + (r % 2 ? gap * 0.5 : 0) * 0.3;
      const arc = (x * x) * 0.025;
      const head = new THREE.Vector3(x, -1.0 + r * rake + 1.18 + (R() - 0.5) * 0.08, z + arc);
      const yaw = Math.atan2(-x, -(z + arc) + 0.3) * 0.9; // face the magician
      seats.push({ head, yaw, type: pickType(R, mix), standing: false, scale: 0.94 + R() * 0.12, row: r });
    }
  }
  return seats;
}

function pickType(R: () => number, mix: Partial<Record<CrowdType, number>>): CrowdType {
  let x = R();
  for (const [k, v] of Object.entries(mix)) {
    if (x < (v as number)) return k as CrowdType;
    x -= v as number;
  }
  return 'casual';
}

function ring(n: number, r0: number, r1: number, seed: number, mix: Partial<Record<CrowdType, number>>, arc = Math.PI * 2, standing = true) {
  const R = rng(seed);
  const seats: Seat[] = [];
  for (let i = 0; i < n; i++) {
    const a = -arc / 2 + (i + 0.5) * (arc / n) + (R() - 0.5) * 0.15;
    const rr = r0 + R() * (r1 - r0);
    // angle 0 = straight in front of the magician (toward -z)
    const x = Math.sin(a) * rr;
    const z = 0.3 - Math.cos(a) * rr;
    const h = standing ? 1.62 + (R() - 0.5) * 0.16 : 0.95;
    const head = new THREE.Vector3(x, h, z);
    const yaw = Math.atan2(-x, 0.3 - z);
    seats.push({ head, yaw, type: pickType(R, mix), standing, scale: 0.95 + R() * 0.1, row: Math.floor(rr) });
  }
  return seats;
}

/** a bar seated at little round tables: two clean rows, so no table or chair runs into another */
function cabaret(seed: number, mix: Partial<Record<CrowdType, number>>) {
  const R = rng(seed);
  const seats: Seat[] = [];
  const arc = Math.PI * 0.95;
  for (const [n, rr] of [[13, 3.1], [17, 4.4]] as const) {
    for (let i = 0; i < n; i++) {
      const a = -arc / 2 + (i + 0.5) * (arc / n) + (rr > 3 ? 0.5 * (arc / n) - 0.5 * (arc / n) : 0);
      const x = Math.sin(a) * rr;
      const z = 0.3 - Math.cos(a) * rr;
      const scale = 0.95 + R() * 0.1;
      seats.push({ head: new THREE.Vector3(x, 1.18 + (scale - 1) * 0.5, z), yaw: Math.atan2(-x, 0.3 - z), type: pickType(R, mix), standing: false, scale, row: rr > 3 ? 1 : 0 });
    }
  }
  return seats;
}

export function makeVenues(): Venue[] {
  const palace: Venue = {
    id: 'palace',
    name: 'The Palace, Tuesday matinee',
    blurb: 'Sixty seats, a velvet stage, and a stage manager who believes in you.',
    kind: 'theatre',
    pay: 40,
    key: 0xffc58a,
    fill: 0x223355,
    haze: 0.24,
    curtain: true,
    seats: theatreRows(6, 10, 11, { sceptic: 0.0 }),
    setList: ['coin-vanish', 'coin-vanish-sceptic', 'card-to-wallet'],
    bar: 0.6,
  };
  // the second trick of the first show plants one sceptic in the front row, centre
  palace.seats[4].type = 'sceptic';

  const street: Venue = {
    id: 'street',
    name: 'Street corner, Saturday night',
    blurb: 'Twenty people all around you. Someone can always see your back.',
    kind: 'street',
    pay: 25,
    key: 0xffb070,
    fill: 0x203048,
    haze: 0.12,
    curtain: false,
    // a street crowd stands; a little lower than a theatre's eye line so their faces sit in the picture
    seats: ring(20, 2.0, 3.0, 21, { sceptic: 0.15, drunk: 0.1, filmer: 0.1 }).map((s) => ({ ...s, head: s.head.setY(s.head.y - 0.1) })),
    setList: ['coin-through-table', 'cups-and-balls', 'card-in-lemon'],
    bar: 0.55,
  };
  const bar: Venue = {
    id: 'bar',
    name: 'The Lantern Bar, last orders',
    blurb: 'Thirty drinkers. Their eyes wander, which helps until it doesn\'t.',
    kind: 'bar',
    pay: 60,
    key: 0xffa860,
    fill: 0x401830,
    haze: 0.3,
    curtain: false,
    // seated at little cabaret tables: the cloth hides the lap, and a seated adult's head sits about 1.18 m up
    seats: cabaret(31, { drunk: 0.45, sceptic: 0.1, filmer: 0.05 }),
    setList: ['cups-and-balls', 'linking-rings', 'card-to-wallet', 'newspaper'],
    bar: 0.55,
  };
  const party: Venue = {
    id: 'party',
    name: 'Ada\'s seventh birthday',
    blurb: 'Kids watch anything bright, and they catch everything. Talk won\'t move them: bring a gimmick.',
    kind: 'party',
    pay: 80,
    key: 0xffe2c0,
    fill: 0x305070,
    haze: 0.05,
    curtain: false,
    seats: [
      ...ring(16, 1.7, 1.9, 41, { kid: 1 }, Math.PI * 0.8, false).map((s) => ({ ...s, head: s.head.setY(0.72), type: 'kid' as CrowdType, scale: 0.72 })),
      ...ring(9, 3.2, 3.6, 42, { casual: 0.7, filmer: 0.3 }, Math.PI * 0.7, true),
    ],
    setList: ['silk-change', 'zombie-ball', 'linking-rings', 'cups-and-balls'],
    bar: 0.6,
  };
  const cruise: Venue = {
    id: 'cruise',
    name: 'MS Aurelia, the Starlight Lounge',
    blurb: 'Eighty guests in a lounge that rolls a little with the sea.',
    kind: 'cruise',
    pay: 140,
    key: 0xffd2a0,
    fill: 0x203a60,
    haze: 0.18,
    curtain: true,
    seats: theatreRows(8, 10, 51, { sceptic: 0.12, drunk: 0.12, filmer: 0.1 }, { rake: 0.05, rowGap: 1.15 }),
    setList: ['card-in-lemon', 'newspaper', 'zombie-ball', 'silk-change'],
    bar: 0.6,
  };
  const theatre: Venue = {
    id: 'theatre',
    name: 'The Grand, opening night',
    blurb: 'A full house of 140, and a rival magician somewhere in row F.',
    kind: 'theatre',
    pay: 260,
    key: 0xffc48a,
    fill: 0x1d2a4a,
    haze: 0.26,
    curtain: true,
    seats: theatreRows(10, 14, 61, { sceptic: 0.14, filmer: 0.12, drunk: 0.03 }, { seatGap: 0.58 }),
    setList: ['coin-through-table', 'card-in-lemon', 'linking-rings', 'newspaper', 'levitation'],
    bar: 0.62,
  };
  theatre.seats[5 * 14 + 6].type = 'rival';
  const vegas: Venue = {
    id: 'vegas',
    name: 'Las Vegas, the Starfall Room',
    blurb: 'Two hundred people and a camera crew whose lens never blinks.',
    kind: 'vegas',
    pay: 600,
    key: 0xffe0c0,
    fill: 0x402060,
    haze: 0.3,
    curtain: true,
    seats: theatreRows(12, 16, 71, { sceptic: 0.15, filmer: 0.15, drunk: 0.06 }, { seatGap: 0.56, rowGap: 0.95 }).slice(0, 198),
    setList: ['newspaper', 'card-to-wallet', 'zombie-ball', 'levitation', 'bullet-catch'],
    bar: 0.65,
  };
  vegas.seats[5 * 16 + 7].type = 'rival';
  // two camera operators at the front corners
  vegas.seats.push(
    { head: new THREE.Vector3(-2.6, 0.9, -2.4), yaw: Math.atan2(2.6, 2.7), type: 'camera', standing: true, scale: 1, row: 0 },
    { head: new THREE.Vector3(2.6, 0.9, -2.4), yaw: Math.atan2(-2.6, 2.7), type: 'camera', standing: true, scale: 1, row: 0 },
  );
  const all = [palace, street, bar, party, cruise, theatre, vegas];
  // a room has a handful of sceptics at most: the rest are there to enjoy it
  for (const v of all) {
    let sc = 0;
    const cap = v.id === 'vegas' || v.id === 'theatre' ? 4 : 3;
    for (const seat of v.seats) {
      if (seat.type !== 'sceptic') continue;
      if (++sc > cap) seat.type = 'casual';
    }
  }
  return all;
}
