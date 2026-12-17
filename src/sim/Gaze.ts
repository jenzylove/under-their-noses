import * as THREE from 'three';
import { CrowdType, Seat } from '../game/venues';
import { rng, DEG, clamp } from '../util';

/**
 * Something on stage that can catch an eye. Rebuilt each frame by the game.
 * Scores follow the design's hidden rules:
 *   motion up to 1.0 (angular speed seen from each seat), flash in the last 0.5s +0.8,
 *   sound in the last 0.4s +1.2, the face while talking +0.6, current target +0.5.
 */
export interface Target {
  id: string;
  pos: THREE.Vector3;
  /** world speed in m/s; each viewer turns it into angular speed */
  speed: number;
  /** multiplier on motion score (the secret hand is subtle) */
  motionGain?: number;
  flashAge: number;
  soundAge: number;
  face?: boolean;
  /** 0..1 pull of the face while talking (halves on reuse) */
  talk?: number;
  bright?: boolean;
  /** the hand that isn't moving: sceptics watch it */
  stillHand?: boolean;
  /** the secret hand: the rival always watches it */
  secretHand?: boolean;
  base?: number;
  /** cameras aim here */
  hands?: boolean;
  /** a gimmick's pull: spectacle draws most eyes, sceptics and the rival least */
  lure?: number;
}

/** something standing between the house and the stage (the assistant) */
export interface Occluder {
  x: number;
  z: number;
  r: number;
  top: number;
}

export const CATCH_AT = 0.85;
export const CONE_HALF = 4 * DEG; // an 8 degree cone of attention

export interface Person {
  seat: Seat;
  type: CrowdType;
  eye: THREE.Vector3;
  dir: THREE.Vector3;
  target: string;
  pending: string;
  pendingT: number;
  delay: number;
  suspicion: number;
  caught: boolean;
  /** time spent looking at the current setup object this trick */
  setupT: number;
  /** filmers: recent gaze directions (3 seconds at 10 Hz) */
  history: THREE.Vector3[];
  histT: number;
  wanderT: number;
  wanderPoint: THREE.Vector3 | null;
  /** 0..1 visual heat for the beam */
  heat: number;
  amazed: boolean;
  standing: number;
  lastScore: number;
}

const _d = new THREE.Vector3();
/** the most a distant gaze resolves, in metres across its focus */
export const SPOT_MAX = 0.3;
/** suspicion gained per second with a secret move inside the gaze */
export const SUSPICION_RATE = 1.5;
/** a hand that moves in plain sight is spotted almost at once: about a tenth of a second in the gaze */
export const SPOT_RATE = 7.5;
const _r = new THREE.Vector3();
// the table with its skirt: solid from the front and sides, open only at the back (your side)
const TB_MIN = new THREE.Vector3(-0.59, 0, -0.68);
const TB_MAX = new THREE.Vector3(0.59, 0.96, -0.05);
/** moving things in the way, set by the sim each frame */
const OCC: Occluder[] = [];
function blocks(o: Occluder, eye: THREE.Vector3, pt: THREE.Vector3) {
  const dx = pt.x - eye.x,
    dz = pt.z - eye.z;
  const L = dx * dx + dz * dz;
  if (L < 1e-9) return false;
  const t = clamp(((o.x - eye.x) * dx + (o.z - eye.z) * dz) / L, 0, 1);
  if (t <= 0.02 || t >= 0.98) return false;
  const cx = eye.x + dx * t - o.x,
    cz = eye.z + dz * t - o.z;
  if (cx * cx + cz * cz > o.r * o.r) return false;
  return eye.y + (pt.y - eye.y) * t < o.top;
}
/** does the line of sight from the eye to the point pass through the draped table? */
export function behindTable(eye: THREE.Vector3, pt: THREE.Vector3) {
  let t0 = 0,
    t1 = 1;
  for (const ax of ['x', 'y', 'z'] as const) {
    const d = pt[ax] - eye[ax];
    const lo = TB_MIN[ax],
      hi = TB_MAX[ax];
    if (Math.abs(d) < 1e-9) {
      if (eye[ax] < lo || eye[ax] > hi) return false;
      continue;
    }
    let a = (lo - eye[ax]) / d,
      b = (hi - eye[ax]) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  // entering through the open back face doesn't hide anything
  const enterZ = eye.z + (pt.z - eye.z) * t0;
  return t0 < 0.999 && !(Math.abs(enterZ - TB_MAX.z) < 1e-4 && eye.z > TB_MAX.z);
}

function seesPoint(eye: THREE.Vector3, dir: THREE.Vector3, pt: THREE.Vector3, half: number, cap: number) {
  _r.copy(pt).sub(eye);
  const along = _r.dot(dir);
  if (along <= 0) return false;
  if (behindTable(eye, pt)) return false;
  for (const o of OCC) if (blocks(o, eye, pt)) return false;
  const off = Math.sqrt(Math.max(0, _r.lengthSq() - along * along));
  return off < Math.min(Math.tan(half) * along, cap);
}
const _q = new THREE.Quaternion();

export class GazeSim {
  /** how many would see a hand at any of these points right now: the live "is it safe" read */
  wouldSee(points: THREE.Vector3[]) {
    let n = 0;
    for (const p of this.people) {
      // someone listening to you, eyes on your face, takes in a much tighter spot around it
      const listen = p.target === 'face' && p.type !== 'camera' ? 0.5 : 1;
      const half = (p.type === 'camera' || p.type === 'filmer' ? 6 * DEG : CONE_HALF) * listen;
      const cap = (p.type === 'camera' ? 0.28 : p.type === 'filmer' ? 0.36 : SPOT_MAX) * (p.type === 'camera' ? 1 : this.dim) * listen;
      if (points.some((pt) => seesPoint(p.eye, p.dir, pt, half, cap))) n++;
    }
    return n;
  }
  people: Person[] = [];
  private R: () => number;
  /** set during a secret move: the point that must not be seen */
  secretPoint: THREE.Vector3 | null = null;
  /** rises with each catch in a show: everyone watches harder */
  watchfulness = 1;
  /** visible beam state for rendering: which target is popular */
  popularity = new Map<string, number>();
  /** ids considered the current trick's setup object */
  setupIds = new Set<string>();
  setupActive = false;
  caughtThisTrick = 0;
  /** how many pairs of eyes are on the secret move right now */
  seeing = 0;
  /** catches only count while a trick is live */
  secretLive = true;
  /** the spotlight darkens the rest of the stage: far eyes resolve less */
  dim = 1;
  occluders: Occluder[] = [];
  onCatch: ((p: Person, i: number) => void) | null = null;

  constructor(seats: Seat[], seed = 1) {
    this.R = rng(seed);
    for (const seat of seats) {
      const fwd = new THREE.Vector3(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
      const eye = seat.head.clone().addScaledVector(fwd, 0.085).add(new THREE.Vector3(0, 0.01, 0));
      this.people.push({
        seat,
        type: seat.type,
        eye,
        dir: new THREE.Vector3(0, 1.1, 0.3).sub(eye).normalize(),
        target: '',
        pending: '',
        pendingT: 0,
        delay: 0.12 + this.R() * 0.13,
        suspicion: 0,
        caught: false,
        setupT: 0,
        history: [],
        histT: 0,
        wanderT: 0,
        wanderPoint: null,
        heat: 0,
        amazed: false,
        standing: 0,
        lastScore: 0,
      });
    }
  }

  get size() {
    return this.people.length;
  }

  resetTrick() {
    for (const p of this.people) {
      p.suspicion = 0;
      p.caught = false;
      p.setupT = 0;
      p.amazed = false;
      p.history.length = 0;
    }
    this.caughtThisTrick = 0;
    this.setupIds.clear();
    this.setupActive = false;
  }

  score(p: Person, t: Target): number {
    const ty = p.type;
    // a camera operator follows the show hand and frames it tight
    if (ty === 'camera') return t.id === 'show' ? 10 : 0;
    let s = t.base ?? 0;
    const dist = Math.max(1, p.eye.distanceTo(t.pos));
    // angular speed in degrees per second; ~5.5 deg/s reads as "400 px/s" on a laptop screen
    const ang = (t.speed / dist) / DEG;
    s += Math.min(1, ang / 5.5) * (t.motionGain ?? 1);
    if (t.flashAge < 0.5) s += 0.8;
    if (t.soundAge < 0.4) s += 1.2;
    if (t.face && t.talk) s += ty === 'rival' ? 0 : ty === 'sceptic' ? 0.2 * t.talk : 0.6 * t.talk;
    if (p.target === t.id) s += 0.5 * this.watchfulness;
    if (ty === 'kid' && t.bright) s += 0.4;
    if (ty === 'sceptic' && t.stillHand) s += 0.9;
    if (ty === 'rival' && t.secretHand) s += 0.8;
    if (t.lure) s += t.lure * (ty === 'sceptic' ? 0.45 : ty === 'rival' ? 0.55 : ty === 'kid' ? 1.3 : ty === 'drunk' ? 1.2 : 1);
    // people behind the magician see his back: the still hand is plainer to them
    if (t.stillHand && p.seat.head.z > 0.0) s += 0.3;
    return s;
  }

  update(dt: number, targets: Target[], now: number) {
    const byId = new Map<string, Target>();
    for (const t of targets) byId.set(t.id, t);
    this.popularity.clear();
    const secret = this.secretPoint;
    let caughtNow = 0;
    let seeing = 0;
    // a gimmick going off right now: even a sceptic's habits wait a beat
    let spectacle = false;
    for (const t of targets) if (t.lure && (t.flashAge < 0.9 || t.soundAge < 0.9)) spectacle = true;
    OCC.length = 0;
    OCC.push(...this.occluders);
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i];
      // ---- choose what to look at ----
      let best = '';
      let bestS = -1;
      for (const t of targets) {
        const s = this.score(p, t);
        if (s > bestS) {
          bestS = s;
          best = t.id;
        }
      }
      p.lastScore = bestS;
      // drunks: 40% chance each second to look somewhere random for a moment
      if (p.type === 'drunk') {
        p.wanderT -= dt;
        if (p.wanderT <= 0 && this.R() < 0.4 * dt) {
          p.wanderT = 0.6 + this.R() * 0.9;
          p.wanderPoint = new THREE.Vector3((this.R() - 0.5) * 8, this.R() * 3, -2 - this.R() * 6);
        }
        if (p.wanderT > 0 && p.wanderPoint) best = '@wander';
      }
      // reaction delay: a new stimulus starts a reaction window; when it closes the
      // eyes go to whatever is most interesting at that moment
      // sceptics check your face every few seconds: that's the window
      if (p.type === 'sceptic') {
        p.wanderT -= dt;
        if (p.wanderT < -(2.2 + this.R() * 1.6)) p.wanderT = 1.4 + this.R() * 0.6;
        if (spectacle && p.wanderT > 0) p.wanderT = Math.min(p.wanderT, 0) - 0.4;
        if (p.wanderT > 0 && byId.has('face')) best = 'face';
      }
      if (best !== p.target) {
        if (p.pending === '') {
          p.pending = best;
          p.pendingT = p.delay * (p.type === 'kid' ? 0.8 : 1);
        } else {
          p.pendingT -= dt;
          if (p.pendingT <= 0) {
            p.target = best;
            p.pending = '';
          }
        }
      } else p.pending = '';

      // ---- move the eyes ----
      let aim: THREE.Vector3 | null = null;
      if (p.target === '@wander') aim = p.wanderPoint;
      else aim = byId.get(p.target)?.pos ?? null;
      if (aim) {
        _d.copy(aim).sub(p.eye).normalize();
        // saccade quickly, then pursue with slight lag
        const k = 1 - Math.exp(-(p.type === 'drunk' ? 9 : p.type === 'camera' ? 5 : 22) * dt);
        p.dir.lerp(_d, k).normalize();
      }
      if (p.type === 'filmer') {
        p.histT += dt;
        if (p.histT > 0.1) {
          p.histT = 0;
          p.history.push(p.dir.clone());
          if (p.history.length > 12) p.history.shift();
        }
      }
      if (p.target && p.target !== '@wander') this.popularity.set(p.target, (this.popularity.get(p.target) ?? 0) + 1);

      // ---- setup witnessing ----
      if (this.setupActive && this.setupIds.has(p.target)) p.setupT += dt;

      // ---- the secret move ----
      let inCone = false;
      /** seen only on a phone's trailing footage, not by live eyes: that builds slowly */
      let onTape = false;
      if (secret && this.secretLive) {
        const listen = p.target === 'face' && p.type !== 'camera' ? 0.5 : 1;
        const half = (p.type === 'camera' ? 6 * DEG : p.type === 'filmer' ? 6 * DEG : CONE_HALF) * listen;
        // the cone widens with distance, but a far-off eye only resolves a spot so big
        const cap = (p.type === 'camera' ? 0.28 : p.type === 'filmer' ? 0.36 : SPOT_MAX) * (p.type === 'camera' ? 1 : this.dim) * listen;
        inCone = seesPoint(p.eye, p.dir, secret, half, cap);
        if (!inCone && p.type === 'filmer' && p.history.length) {
          // the phone trails the eyes by about a second: it films where they were looking
          const h = p.history[Math.max(0, p.history.length - 12)];
          if (seesPoint(p.eye, h, secret, half, cap)) inCone = onTape = true;
        }
      }
      const wasCaught = p.caught;
      if (inCone) seeing++;
      if (inCone) {
        // the secret hand out of its rest, inside someone's gaze: they see it, near enough at once
        const rate = (onTape ? SUSPICION_RATE : SPOT_RATE) * (p.type === 'kid' ? 1.3 : 1) * this.watchfulness;
        p.suspicion += rate * dt;
      } else {
        p.suspicion = Math.max(0, p.suspicion - (p.type === 'kid' ? 0.9 : 0.3) * dt);
      }
      if (!wasCaught && p.suspicion >= CATCH_AT && this.secretLive) {
        p.caught = true;
        caughtNow++;
        this.caughtThisTrick++;
        this.onCatch?.(p, i);
      }
      const targetHeat = p.caught ? 1 : Math.min(1, p.suspicion / CATCH_AT);
      p.heat += (targetHeat - p.heat) * (1 - Math.exp(-10 * dt));
    }
    this.seeing = seeing;
    void now;
    void _q;
    return caughtNow;
  }

  /** who is looking at a point right now (within ~8 degrees) */
  watching(id: string, pos: THREE.Vector3 | null) {
    let n = 0;
    for (const p of this.people) {
      if (p.target === id) n++;
      else if (pos) {
        _d.copy(pos).sub(p.eye).normalize();
        if (_d.dot(p.dir) > Math.cos(8 * DEG)) n++;
      }
    }
    return n;
  }
}
