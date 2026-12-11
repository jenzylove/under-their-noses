import * as THREE from 'three';
import { Glove } from './Hand';
import { SpringVec3, damp, noise1 } from '../util';
import { MAGICIAN_POS } from './Theatre';

export const BODY_LAYER = 1;

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();

/** Orientation that sends local +Y to `fingers` and local +Z to `palm`. */
export function orient(fingers: THREE.Vector3, palm: THREE.Vector3, out = new THREE.Quaternion()) {
  _y.copy(fingers).normalize();
  _z.copy(palm).addScaledVector(_y, -palm.dot(_y)).normalize();
  _x.crossVectors(_y, _z).normalize();
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

export const ORIENT = {
  // fingers up, palm to the audience: the "look, nothing here" display
  present: orient(new THREE.Vector3(0.05, 1, -0.25), new THREE.Vector3(0, 0, -1)),
  // fingers toward the audience, palm down, relaxed over the table
  rest: orient(new THREE.Vector3(0.1, -0.15, -1), new THREE.Vector3(0, -1, 0.1)),
  // fingers up and slightly forward, palm to the side: holding something up to see
  showOff: orient(new THREE.Vector3(0.15, 1, -0.4), new THREE.Vector3(-0.6, 0, -0.8)),
  // palm up, offering (cupped)
  offer: orient(new THREE.Vector3(0, 0.15, -1), new THREE.Vector3(0, 1, 0)),
  // palm toward the body, the secret hand's working angle
  steal: orient(new THREE.Vector3(0.6, 0.2, -1), new THREE.Vector3(0.7, 0.3, 0.3)),
  // reaching down into the pocket / servante
  pocket: orient(new THREE.Vector3(0.1, -1, -0.2), new THREE.Vector3(1, 0, 0)),
} as const;
export type OrientName = keyof typeof ORIENT;

interface Arm {
  shoulder: THREE.Vector3;
  upper: THREE.Mesh;
  fore: THREE.Mesh;
  elbow: THREE.Mesh;
  shirt: THREE.Mesh;
  pole: THREE.Vector3;
}

export class HandRig {
  glove: Glove;
  spring = new SpringVec3(140, 2 * Math.sqrt(140) * 1.0);
  target = new THREE.Vector3();
  orientTarget = new THREE.Quaternion();
  quat = new THREE.Quaternion();
  orientSpeed = 12;
  velocity = new THREE.Vector3();
  private lastPos = new THREE.Vector3();
  /** extra roll from movement, gives weight */
  private lean = new THREE.Vector3();
  constructor(public side: 1 | -1, glove: Glove) {
    this.glove = glove;
    if (side < 0) glove.root.scale.x = -1;
  }
  get pos() {
    return this.spring.pos;
  }
  gripWorld(out = new THREE.Vector3()) {
    return this.glove.grip.getWorldPosition(out);
  }
}

export class Magician {
  group = new THREE.Group();
  body = new THREE.Group();
  show: HandRig;
  secret: HandRig;
  private arms: Arm[] = [];
  head = new THREE.Group();
  t = 0;
  breathing = 0;
  /** where the audience reads "his face" */
  faceAnchor = new THREE.Object3D();
  mouthOpen = 0;
  jaw: THREE.Mesh;

  constructor() {
    const glove = new THREE.MeshPhysicalMaterial({ color: 0xf3efe6, roughness: 0.78, sheen: 0.7, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.6 });
    const seam = new THREE.MeshStandardMaterial({ color: 0x9a9286, roughness: 0.9 });
    const tux = new THREE.MeshPhysicalMaterial({ color: 0x040406, roughness: 0.8, sheen: 0.12, sheenColor: new THREE.Color(0x202036), sheenRoughness: 0.7 });
    const satin = new THREE.MeshPhysicalMaterial({ color: 0x07070a, roughness: 0.25, clearcoat: 0.6 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xece8e0, roughness: 0.6 });
    const skin = new THREE.MeshPhysicalMaterial({ color: 0x8a5a40, roughness: 0.55, sheen: 0.3, sheenColor: new THREE.Color(0xff9a7a) });

    this.group.position.copy(MAGICIAN_POS);

    this.show = new HandRig(1, new Glove(glove, seam));
    this.secret = new HandRig(-1, new Glove(glove, seam));

    // arms
    const mkArm = (side: 1 | -1): Arm => {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 1, 18), tux);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.043, 0.051, 1, 18), tux);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 12), tux);
      const shirtCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.043, 0.045, 18), shirt);
      for (const m of [upper, fore, elbow, shirtCuff]) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      return { shoulder: new THREE.Vector3(side * 0.2, 1.46, 0.3), upper, fore, elbow, shirt: shirtCuff, pole: new THREE.Vector3(side * 0.7, -1, 0.5) };
    };
    this.arms = [mkArm(1), mkArm(-1)];

    // body: only seen from the audience seats (replay cameras)
    const b = this.body;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.42, 8, 20), tux);
    torso.scale.set(1.12, 1, 0.62);
    torso.position.set(0, 1.17, 0.32);
    b.add(torso);
    const shirtFront = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.32), shirt);
    shirtFront.position.set(0, 1.3, 0.2);
    shirtFront.rotation.y = Math.PI;
    shirtFront.rotation.x = 0.08;
    b.add(shirtFront);
    for (const s of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.34), satin);
      lapel.position.set(s * 0.085, 1.3, 0.195);
      lapel.rotation.set(0.08, Math.PI, s * 0.25);
      b.add(lapel);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.55, 0.02), tux);
      tail.position.set(s * 0.09, 0.72, 0.47);
      tail.rotation.x = -0.12;
      b.add(tail);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.7, 6, 12), tux);
      leg.position.set(s * 0.1, 0.43, 0.32);
      b.add(leg);
      const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.14, 6, 10), satin);
      shoe.rotation.x = Math.PI / 2;
      shoe.position.set(s * 0.1, 0.04, 0.26);
      b.add(shoe);
    }
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.012, 8, 16), satin);
    bow.scale.set(1.6, 0.8, 0.6);
    bow.position.set(0, 1.5, 0.2);
    b.add(bow);
    // head
    const h = this.head;
    h.position.set(0, 1.66, 0.3);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 24), skin);
    skull.scale.set(0.92, 1.12, 1.0);
    h.add(skull);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.05, 12), skin);
    nose.rotation.x = -Math.PI / 2 - 0.3;
    nose.position.set(0, 0.0, -0.105);
    h.add(nose);
    // domino mask
    const mask = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.022, 10, 32, Math.PI * 0.85), satin);
    mask.rotation.set(Math.PI / 2, 0, Math.PI * 1.075 + Math.PI / 2);
    mask.position.set(0, 0.03, 0.0);
    mask.scale.set(1, 1, 0.9);
    h.add(mask);
    // waxed moustache
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.0055, 6, 16, Math.PI * 0.9), satin);
      m.position.set(s * 0.024, -0.038, -0.098);
      m.rotation.set(0, 0, s > 0 ? Math.PI * 1.05 : -0.05 * Math.PI);
      h.add(m);
    }
    this.jaw = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1a0606 }));
    this.jaw.scale.set(1.6, 0.4, 0.5);
    this.jaw.position.set(0, -0.062, -0.094);
    h.add(this.jaw);
    // top hat
    const hatMat = new THREE.MeshPhysicalMaterial({ color: 0x08080a, roughness: 0.35, sheen: 0.6, sheenColor: new THREE.Color(0x30304a) });
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.092, 0.17, 32), hatMat);
    crown.position.y = 0.17;
    h.add(crown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 40), hatMat);
    brim.position.y = 0.088;
    brim.scale.z = 0.88;
    h.add(brim);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0935, 0.0935, 0.03, 32), new THREE.MeshStandardMaterial({ color: 0x5a0a14, roughness: 0.5 }));
    band.position.y = 0.11;
    h.add(band);
    b.add(h);
    this.faceAnchor.position.set(0, 0, -0.08);
    h.add(this.faceAnchor);

    b.position.z = -MAGICIAN_POS.z;
    b.traverse((o) => {
      o.layers.set(BODY_LAYER);
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
    });
    this.group.add(b);
    // arms are drawn in world space
    for (const a of this.arms) for (const m of [a.upper, a.fore, a.elbow, a.shirt]) this.armGroup.add(m);
  }

  /** world-space container for hands and arms (no parent transform) */
  armGroup = new THREE.Group();

  attach(scene: THREE.Scene) {
    scene.add(this.group, this.armGroup, this.show.glove.root, this.secret.glove.root);
  }

  facePos(out = new THREE.Vector3()) {
    return this.faceAnchor.getWorldPosition(out);
  }

  /** snap both hands to their targets (used when a scene starts or a replay frame applies) */
  snap() {
    for (const r of [this.show, this.secret]) {
      r.spring.snap(r.target);
      r.quat.copy(r.orientTarget);
    }
    this.update(0);
  }

  update(dt: number, talking = false) {
    this.t += dt;
    const t = this.t;
    this.mouthOpen = damp(this.mouthOpen, talking ? 0.5 + 0.5 * Math.abs(Math.sin(t * 13)) : 0, 18, dt);
    this.jaw.scale.y = 0.3 + this.mouthOpen * 1.4;
    this.head.rotation.y = noise1(t * 0.2, 4) * 0.12;
    this.head.rotation.x = noise1(t * 0.17, 9) * 0.05;
    for (const rig of [this.show, this.secret]) {
      const p = rig.spring.update(rig.target, dt);
      if (dt > 0) {
        rig.velocity.copy(p).sub(rigLast(rig)).divideScalar(dt);
        rigLast(rig).copy(p);
      }
      // a touch of life: breathing and micro tremor
      const idle = new THREE.Vector3(noise1(t * 0.6, rig.side) * 0.003, Math.sin(t * 1.4) * 0.0025, noise1(t * 0.5, rig.side + 5) * 0.002);
      rig.glove.root.position.copy(p).add(idle);
      // orientation: approach target, plus lean with velocity so motion has weight
      rig.quat.slerp(rig.orientTarget, 1 - Math.exp(-rig.orientSpeed * dt));
      const v = rig.velocity;
      const lean = _q.setFromEuler(new THREE.Euler(THREE.MathUtils.clamp(v.y * 0.25, -0.35, 0.35), 0, THREE.MathUtils.clamp(-v.x * 0.28, -0.4, 0.4)));
      rig.glove.root.quaternion.copy(rig.quat).premultiply(lean);
      rig.glove.update(dt, 1, t + rig.side);
    }
    this.solveArms();
  }

  /** arms: two-bone IK from shoulder to the wrist (also used by replays) */
  solveArms() {
    const t = this.t;
    const rigs = [this.show, this.secret];
    this.arms.forEach((arm, i) => {
      const rig = rigs[i];
      const shoulder = arm.shoulder.clone().add(MAGICIAN_POS).add(new THREE.Vector3(0, Math.sin(t * 1.4) * 0.004, -0.3));
      // wrist sits a little behind the glove's root along the hand's -Y
      const wrist = new THREE.Vector3(0, -0.055, 0).applyQuaternion(rig.glove.root.quaternion).add(rig.glove.root.position);
      const elbow = solveIK(shoulder, wrist, 0.3, 0.28, arm.pole);
      placeLimb(arm.upper, shoulder, elbow);
      placeLimb(arm.fore, elbow, wrist);
      arm.elbow.position.copy(elbow);
      arm.shirt.position.copy(wrist).add(new THREE.Vector3(0, -0.012, 0).applyQuaternion(rig.glove.root.quaternion));
      arm.shirt.quaternion.copy(rig.glove.root.quaternion);
    });
  }
}

const lastMap = new WeakMap<HandRig, THREE.Vector3>();
function rigLast(r: HandRig) {
  let v = lastMap.get(r);
  if (!v) {
    v = r.spring.pos.clone();
    lastMap.set(r, v);
  }
  return v;
}

function solveIK(s: THREE.Vector3, t: THREE.Vector3, a: number, b: number, pole: THREE.Vector3) {
  const dir = t.clone().sub(s);
  let d = dir.length();
  d = THREE.MathUtils.clamp(d, Math.abs(a - b) + 0.01, a + b - 0.005);
  dir.normalize();
  const cosA = (a * a + d * d - b * b) / (2 * a * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return s.clone().addScaledVector(dir, a * cosA).addScaledVector(perp, a * sinA);
}

const UP = new THREE.Vector3(0, 1, 0);
function placeLimb(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  const len = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(UP, d.normalize());
  m.scale.set(1, len, 1);
}
