import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DEG, damp, lerp } from '../util';

/** A hand pose: curls are 0 (straight) to 1 (closed). */
export interface Pose {
  curl: [number, number, number, number]; // index, middle, ring, pinky
  thumbCurl: number;
  thumbOpp: number; // 0 out to the side, 1 across the palm
  spread: number;
  /** where a held object sits, in hand space */
  grip: [number, number, number];
}

export const POSES = {
  relax: { curl: [0.28, 0.32, 0.36, 0.42], thumbCurl: 0.25, thumbOpp: 0.35, spread: 0.15, grip: [0.0, 0.11, 0.04] },
  open: { curl: [0.04, 0.03, 0.05, 0.08], thumbCurl: 0.05, thumbOpp: 0.1, spread: 0.75, grip: [0.0, 0.07, 0.035] },
  display: { curl: [0.5, 0.82, 0.9, 0.95], thumbCurl: 0.35, thumbOpp: 0.75, spread: 0.0, grip: [0.026, 0.16, 0.03] },
  fist: { curl: [0.95, 0.97, 0.98, 1.0], thumbCurl: 0.7, thumbOpp: 0.9, spread: 0.0, grip: [0.0, 0.085, 0.04] },
  cup: { curl: [0.55, 0.6, 0.62, 0.66], thumbCurl: 0.45, thumbOpp: 0.6, spread: 0.1, grip: [0.0, 0.08, 0.045] },
  claw: { curl: [0.62, 0.6, 0.6, 0.62], thumbCurl: 0.3, thumbOpp: 0.45, spread: 0.45, grip: [0.0, 0.12, 0.05] },
  point: { curl: [0.0, 0.92, 0.96, 1.0], thumbCurl: 0.6, thumbOpp: 0.85, spread: 0.0, grip: [0.0, 0.1, 0.04] },
  flourish: { curl: [0.02, 0.12, 0.25, 0.4], thumbCurl: 0.1, thumbOpp: 0.15, spread: 1.0, grip: [0.0, 0.09, 0.035] },
  pinch: { curl: [0.45, 0.5, 0.55, 0.6], thumbCurl: 0.4, thumbOpp: 0.7, spread: 0.05, grip: [0.022, 0.15, 0.03] },
} satisfies Record<string, Pose>;
export type PoseName = keyof typeof POSES;

const FINGERS = [
  { x: 0.031, y: 0.098, len: [0.046, 0.029, 0.023], r: 0.0098, splay: 0.06 },
  { x: 0.0105, y: 0.103, len: [0.051, 0.032, 0.024], r: 0.0102, splay: 0.0 },
  { x: -0.0105, y: 0.1, len: [0.048, 0.03, 0.023], r: 0.0098, splay: -0.05 },
  { x: -0.0305, y: 0.092, len: [0.037, 0.023, 0.02], r: 0.0088, splay: -0.12 },
];

/**
 * A white stage glove built from capsules on a joint hierarchy. Fingers extend along
 * local +Y, the palm faces local +Z, the thumb sits on +X (a right hand). Mirror with
 * scale.x = -1 for a left hand.
 */
export class Glove {
  root = new THREE.Group();
  grip = new THREE.Object3D();
  private joints: THREE.Object3D[][] = [];
  private bases: THREE.Object3D[] = [];
  private thumb: THREE.Object3D[] = [];
  private thumbBase = new THREE.Object3D();
  cur: Pose = structuredClone(POSES.relax) as Pose;
  target: Pose = POSES.relax as Pose;
  /** pose blend speed */
  speed = 16;

  constructor(material: THREE.Material, seamMat: THREE.Material) {
    const palm = new THREE.Mesh(new RoundedBoxGeometry(0.086, 0.1, 0.032, 4, 0.013), material);
    palm.position.set(0, 0.052, 0.002);
    palm.castShadow = true;
    this.root.add(palm);
    // padding on the heel of the palm
    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), material);
    heel.scale.set(1.35, 0.8, 0.5);
    heel.position.set(0, 0.022, 0.008);
    this.root.add(heel);
    // the three classic stitched points on the back of the glove
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.0022, 0.05, 0.002), seamMat);
      s.position.set(-0.02 + i * 0.02, 0.055, -0.0145);
      this.root.add(s);
    }
    // gauntlet cuff
    const cuffGeo = new THREE.CylinderGeometry(0.05, 0.043, 0.06, 24, 1, true);
    const cuff = new THREE.Mesh(cuffGeo, material);
    cuff.scale.set(1, 1, 0.62);
    cuff.position.set(0, -0.022, 0.0);
    cuff.castShadow = true;
    this.root.add(cuff);
    const cuffRim = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.004, 8, 32), material);
    cuffRim.rotation.x = Math.PI / 2;
    cuffRim.scale.set(1, 0.62, 1);
    cuffRim.position.y = -0.052;
    this.root.add(cuffRim);

    for (const f of FINGERS) {
      const base = new THREE.Object3D();
      base.position.set(f.x, f.y, 0.0);
      this.root.add(base);
      this.bases.push(base);
      const chain: THREE.Object3D[] = [];
      let parent: THREE.Object3D = base;
      f.len.forEach((L, k) => {
        const j = new THREE.Object3D();
        if (k > 0) j.position.y = f.len[k - 1];
        parent.add(j);
        const rad = f.r * (1 - k * 0.07);
        const seg = new THREE.Mesh(new THREE.CapsuleGeometry(rad, Math.max(0.001, L - rad * 0.6), 6, 14), material);
        seg.position.y = L / 2;
        seg.scale.z = 0.92;
        seg.castShadow = true;
        j.add(seg);
        chain.push(j);
        parent = j;
      });
      this.joints.push(chain);
    }
    // thumb
    this.thumbBase.position.set(0.036, 0.026, 0.008);
    this.root.add(this.thumbBase);
    let parent: THREE.Object3D = this.thumbBase;
    const tl = [0.032, 0.028, 0.024];
    tl.forEach((L, k) => {
      const j = new THREE.Object3D();
      if (k > 0) j.position.y = tl[k - 1];
      parent.add(j);
      const rad = 0.0118 - k * 0.0008;
      const seg = new THREE.Mesh(new THREE.CapsuleGeometry(rad, L - rad * 0.5, 6, 14), material);
      seg.position.y = L / 2;
      seg.castShadow = true;
      j.add(seg);
      this.thumb.push(j);
      parent = j;
    });
    this.root.add(this.grip);
    this.apply();
  }

  setPose(p: PoseName | Pose, speed = 16) {
    this.target = typeof p === 'string' ? (POSES[p] as Pose) : p;
    this.speed = speed;
  }

  /** the blended pose as 10 numbers, for replays */
  getState(out: Float32Array, o: number) {
    const c = this.cur;
    for (let i = 0; i < 4; i++) out[o + i] = c.curl[i];
    out[o + 4] = c.thumbCurl;
    out[o + 5] = c.thumbOpp;
    out[o + 6] = c.spread;
    out[o + 7] = c.grip[0];
    out[o + 8] = c.grip[1];
    out[o + 9] = c.grip[2];
  }

  setState(a: Float32Array, o: number) {
    const c = this.cur;
    for (let i = 0; i < 4; i++) c.curl[i] = a[o + i];
    c.thumbCurl = a[o + 4];
    c.thumbOpp = a[o + 5];
    c.spread = a[o + 6];
    c.grip = [a[o + 7], a[o + 8], a[o + 9]];
    this.apply();
  }

  snapPose(p: PoseName) {
    this.cur = structuredClone(POSES[p]) as Pose;
    this.target = POSES[p] as Pose;
    this.apply();
  }

  update(dt: number, wiggle: number, t: number) {
    const c = this.cur,
      tg = this.target,
      s = this.speed;
    for (let i = 0; i < 4; i++) {
      // fingers lag a little from index to pinky: reads as a natural cascade
      c.curl[i] = damp(c.curl[i], tg.curl[i], s * (1 - i * 0.08), dt);
    }
    c.thumbCurl = damp(c.thumbCurl, tg.thumbCurl, s, dt);
    c.thumbOpp = damp(c.thumbOpp, tg.thumbOpp, s, dt);
    c.spread = damp(c.spread, tg.spread, s, dt);
    for (let k = 0; k < 3; k++) c.grip[k] = damp(c.grip[k], tg.grip[k], s, dt);
    this.apply(wiggle, t);
  }

  private apply(wiggle = 0, t = 0) {
    const c = this.cur;
    const dist = [0.95, 1.12, 0.82];
    this.joints.forEach((chain, i) => {
      const f = FINGERS[i];
      const w = wiggle * Math.sin(t * 2.1 + i * 1.3) * 0.04;
      const curl = Math.min(1, Math.max(0, c.curl[i] + w));
      chain.forEach((j, k) => {
        j.rotation.x = curl * dist[k] * 90 * DEG;
      });
      this.bases[i].rotation.z = -f.splay * (0.4 + c.spread * 2.2);
    });
    // thumb: swing out to the side and across the palm
    this.thumbBase.rotation.set(lerp(0.2, 0.95, c.thumbOpp), lerp(-0.2, 0.55, c.thumbOpp), lerp(-1.05, -0.55, c.thumbOpp));
    this.thumb[1].rotation.x = c.thumbCurl * 0.7;
    this.thumb[2].rotation.x = c.thumbCurl * 0.9;
    this.grip.position.set(c.grip[0], c.grip[1], c.grip[2]);
  }
}
