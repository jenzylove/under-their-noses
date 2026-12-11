import * as THREE from 'three';

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const smoother = (t: number) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
/** frame-rate independent exponential approach */
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));

/** Seeded PRNG (mulberry32) so crowds are stable between runs and replays. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Critically damped spring for vectors: smooth, never overshoots wildly, feels weighty. */
export class SpringVec3 {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  constructor(public stiffness = 120, public damping = 2 * Math.sqrt(120)) {}
  private tmp = new THREE.Vector3();
  update(target: THREE.Vector3, dt: number) {
    // semi-implicit euler, substepped for stability at low fps
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.tmp.copy(target).sub(this.pos).multiplyScalar(this.stiffness);
      this.tmp.addScaledVector(this.vel, -this.damping);
      this.vel.addScaledVector(this.tmp, h);
      this.pos.addScaledVector(this.vel, h);
    }
    return this.pos;
  }
  snap(p: THREE.Vector3) {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
  }
}

export class SpringNum {
  v = 0;
  vel = 0;
  constructor(public stiffness = 120, public damping = 2 * Math.sqrt(120)) {}
  update(target: number, dt: number) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = (target - this.v) * this.stiffness - this.vel * this.damping;
      this.vel += a * h;
      this.v += this.vel * h;
    }
    return this.v;
  }
}

/** Value noise, 1D, smooth — for idle sway and hand tremor. */
export function noise1(x: number, seed = 0) {
  const i = Math.floor(x);
  const f = x - i;
  const h = (n: number) => {
    const s = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453;
    return s - Math.floor(s);
  };
  const u = f * f * (3 - 2 * f);
  return lerp(h(i), h(i + 1), u) * 2 - 1;
}

export function pick<T>(r: () => number, arr: readonly T[]): T {
  return arr[Math.floor(r() * arr.length) % arr.length];
}

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
