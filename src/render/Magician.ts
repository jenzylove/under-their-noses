import * as THREE from 'three';
import { Glove } from './Hand';
import { SpringVec3, damp, noise1 } from '../util';
import { MAGICIAN_POS } from './Theatre';
import { weave } from './textures';
import { peopleModels } from './People';

/** the sculpted face the magician wears once the crowd has loaded (left out of the audience) */
export const MAGICIAN_FACE = 'navy';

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
  private hat = new THREE.Group();
  /** the drawn torso and face, swapped out when the sculpted magician arrives */
  private drawn: THREE.Object3D[] = [];
  private sculpted = false;

  constructor() {
    // cotton stage gloves: warm ivory, matte, with a fine twill that catches the key light
    const cotton = weave(256, 64, 7);
    cotton.repeat.set(3, 3);
    const glove = new THREE.MeshPhysicalMaterial({ color: 0xa39a88, roughness: 0.92, normalMap: cotton, normalScale: new THREE.Vector2(0.55, 0.55), sheen: 0.5, sheenColor: new THREE.Color(0xfff1da), sheenRoughness: 0.8, specularIntensity: 0.25 });
    const seam = new THREE.MeshStandardMaterial({ color: 0x7e7668, roughness: 0.95, normalMap: cotton, normalScale: new THREE.Vector2(0.8, 0.8) });
    const tux = new THREE.MeshPhysicalMaterial({ color: 0x040406, roughness: 0.8, sheen: 0.12, sheenColor: new THREE.Color(0x202036), sheenRoughness: 0.7 });
    const satin = new THREE.MeshPhysicalMaterial({ color: 0x07070a, roughness: 0.25, clearcoat: 0.6 });
    // the sleeves are always in your view: deep black wool with a cool sheen at the edges
    const wool = weave(256, 90, 11, 0.25);
    wool.repeat.set(4, 6);
    const sleeveMat = new THREE.MeshPhysicalMaterial({ color: 0x010102, roughness: 0.7, normalMap: wool, normalScale: new THREE.Vector2(0.7, 0.7), sheen: 0.45, sheenColor: new THREE.Color(0x24263a), sheenRoughness: 0.4, specularIntensity: 0.12 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0xece8e0, roughness: 0.6 });
    const skin = new THREE.MeshPhysicalMaterial({ color: 0x8a5a40, roughness: 0.55, sheen: 0.3, sheenColor: new THREE.Color(0xff9a7a), emissive: 0x2a160e, emissiveIntensity: 0.5 });

    this.group.position.copy(MAGICIAN_POS);

    this.show = new HandRig(1, new Glove(glove, seam));
    this.secret = new HandRig(-1, new Glove(glove, seam));

    // arms
    const mkArm = (side: 1 | -1): Arm => {
      const upper = new THREE.Mesh(sleeve(0.058, 0.05, 1), sleeveMat);
      const fore = new THREE.Mesh(sleeve(0.05, 0.042, 2), sleeveMat);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), sleeveMat);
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
    const waistcoat = new THREE.MeshStandardMaterial({ color: 0xb4ada2, roughness: 0.92 });
    const lapelMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0b10, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.5, side: THREE.DoubleSide });
    const tuxSide = tux.clone();
    tuxSide.side = THREE.DoubleSide;
    // tailored jacket: a turned profile, waist pinched, shoulders squared
    const prof = [
      [0.0, 0.8], [0.15, 0.81], [0.168, 0.9], [0.152, 1.03], [0.165, 1.14], [0.192, 1.28],
      [0.212, 1.39], [0.208, 1.45], [0.17, 1.49], [0.08, 1.515], [0.045, 1.52], [0.0, 1.52],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const torso = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), tux);
    torso.scale.set(1.05, 1, 0.6);
    torso.position.set(0, 0, 0.32);
    b.add(torso);
    // shoulder pads blend into the sleeves
    for (const s of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.068, 18, 12), tux);
      pad.scale.set(1, 0.72, 0.95);
      pad.position.set(s * 0.19, 1.445, 0.31);
      b.add(pad);
    }
    // front is -z; the jacket face sits about here
    const FZ = 0.198;
    // waistcoat V, matte so the follow spot doesn't blow it out
    const v = new THREE.Shape();
    v.moveTo(-0.07, 1.5);
    v.lineTo(0.07, 1.5);
    v.lineTo(0.0, 1.1);
    v.closePath();
    const vest = new THREE.Mesh(new THREE.ShapeGeometry(v), waistcoat);
    vest.position.z = FZ + 0.004;
    vest.rotation.y = Math.PI;
    b.add(vest);
    // shirt studs
    for (let i = 0; i < 3; i++) {
      const stud = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 8, 6), satin);
      stud.position.set(0, 1.42 - i * 0.07, FZ - 0.002);
      b.add(stud);
    }
    // peak lapels in grosgrain-ish satin
    for (const s of [-1, 1]) {
      const l = new THREE.Shape();
      l.moveTo(0.0, 1.1);
      l.lineTo(0.07, 1.5);
      l.lineTo(0.115, 1.47);
      l.lineTo(0.145, 1.43); // peak points up and out
      l.lineTo(0.112, 1.405);
      l.lineTo(0.098, 1.38);
      l.lineTo(0.03, 1.12);
      l.closePath();
      const lapel = new THREE.Mesh(new THREE.ShapeGeometry(l), lapelMat);
      lapel.scale.x = -s; // rotation.y flips x, so the right lapel lands on the right
      lapel.rotation.y = Math.PI;
      lapel.position.z = FZ - 0.002;
      b.add(lapel);
      // tails: tapered, a touch of swing
      const t = new THREE.Shape();
      t.moveTo(-0.08, 0);
      t.lineTo(0.08, 0);
      t.lineTo(0.06, -0.56);
      t.quadraticCurveTo(0.0, -0.6, -0.055, -0.54);
      t.closePath();
      const tail = new THREE.Mesh(new THREE.ExtrudeGeometry(t, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.003, bevelSegments: 1 }), tuxSide);
      tail.position.set(s * 0.085, 0.98, 0.42);
      tail.rotation.set(-0.12, 0, s * 0.04);
      b.add(tail);
      // trousers taper to the ankle, with a satin stripe down the side
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.058, 0.8, 18), tux);
      leg.position.set(s * 0.095, 0.47, 0.32);
      leg.rotation.z = s * 0.025;
      b.add(leg);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.78, 0.018), lapelMat);
      stripe.position.set(s * (0.095 + 0.072), 0.47, 0.32);
      stripe.rotation.z = s * 0.055;
      b.add(stripe);
      // patent shoes: a long toe and a low heel
      const shoe = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), satin);
      shoe.scale.set(0.052, 0.04, 0.13);
      shoe.position.set(s * 0.1, 0.045, 0.27);
      b.add(shoe);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.014, 0.25), new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.8 }));
      sole.position.set(s * 0.1, 0.007, 0.28);
      b.add(sole);
    }
    // seat of the trousers joins the legs to the jacket
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 14), tux);
    hips.scale.set(1.02, 0.55, 0.62);
    hips.position.set(0, 0.86, 0.32);
    b.add(hips);
    // neck, wing collar and bow tie
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.12, 16), skin);
    neck.position.set(0, 1.56, 0.3);
    b.add(neck);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.058, 0.04, 20, 1, true, Math.PI * 0.62, Math.PI * 1.76), waistcoat);
    collar.material = waistcoat.clone();
    (collar.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    collar.position.set(0, 1.535, 0.3);
    b.add(collar);
    for (const s of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.052, 4), satin);
      wing.rotation.z = (s * Math.PI) / 2;
      wing.scale.set(1, 1, 0.45);
      wing.position.set(s * 0.026, 1.515, FZ - 0.012);
      b.add(wing);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), satin);
    knot.position.set(0, 1.515, FZ - 0.016);
    b.add(knot);
    // head
    const h = this.head;
    h.position.set(0, 1.66, 0.3);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 32, 24), skin);
    skull.scale.set(0.92, 1.12, 1.0);
    h.add(skull);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 8), skin);
      ear.scale.set(0.45, 1.25, 0.8);
      ear.position.set(s * 0.094, 0.0, 0.005);
      h.add(ear);
    }
    // slicked hair under the hat, and sideburns
    const hairMat = new THREE.MeshPhysicalMaterial({ color: 0x0a0706, roughness: 0.35, clearcoat: 0.4 });
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.108, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
    hair.scale.set(0.95, 0.9, 1.04);
    hair.position.set(0, 0.035, 0.01);
    hair.rotation.x = 0.35;
    h.add(hair);
    for (const s of [-1, 1]) {
      const burn = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.03), hairMat);
      burn.position.set(s * 0.088, 0.015, -0.025);
      h.add(burn);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.05, 12), skin);
    nose.rotation.x = -Math.PI / 2 - 0.3;
    nose.position.set(0, 0.0, -0.105);
    h.add(nose);
    // eyes that look back at the house, arched brows, a waxed handlebar moustache
    const white = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.25, emissive: 0x2a2620, emissiveIntensity: 0.4 });
    const iris = new THREE.MeshStandardMaterial({ color: 0x1a0d06, roughness: 0.08 });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 16, 12), white);
      eye.scale.set(1.15, 0.8, 0.7);
      eye.position.set(s * 0.036, 0.022, -0.09);
      h.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 12, 10), iris);
      pupil.position.set(s * 0.035, 0.021, -0.1);
      h.add(pupil);
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0175, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), skin);
      lid.scale.set(1.18, 0.85, 0.75);
      lid.position.set(s * 0.036, 0.024, -0.089);
      lid.rotation.x = -0.35;
      h.add(lid);
      const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0055, 0.03, 4, 8), hairMat);
      brow.rotation.z = Math.PI / 2 + s * 0.28;
      brow.position.set(s * 0.038, 0.052, -0.094);
      h.add(brow);
      const stache = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, 0.034, 4, 10), satin);
      stache.rotation.z = Math.PI / 2 - s * 0.32;
      stache.position.set(s * 0.024, -0.034, -0.1);
      h.add(stache);
      const curl = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.003, 6, 14, Math.PI * 1.3), satin);
      curl.position.set(s * 0.05, -0.022, -0.092);
      curl.rotation.set(0, s * 0.5, s > 0 ? -0.6 : Math.PI + 0.6);
      h.add(curl);
    }
    // a knowing smile under the moustache
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0032, 6, 16, Math.PI * 0.8), new THREE.MeshBasicMaterial({ color: 0x3a1208 }));
    smile.position.set(0, -0.046, -0.096);
    smile.rotation.set(-0.2, 0, Math.PI * 1.1);
    h.add(smile);
    this.jaw = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1a0606 }));
    this.jaw.scale.set(1.6, 0.4, 0.5);
    this.jaw.position.set(0, -0.062, -0.094);
    h.add(this.jaw);
    // top hat
    const hatMat = new THREE.MeshPhysicalMaterial({ color: 0x08080a, roughness: 0.35, sheen: 0.6, sheenColor: new THREE.Color(0x30304a) });
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.092, 0.17, 32), hatMat);
    crown.position.y = 0.17;
    this.hat.add(crown);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 40), hatMat);
    brim.position.y = 0.088;
    brim.scale.z = 0.88;
    this.hat.add(brim);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0935, 0.0935, 0.03, 32), new THREE.MeshStandardMaterial({ color: 0x5a0a14, roughness: 0.5 }));
    band.position.y = 0.11;
    this.hat.add(band);
    h.add(this.hat);
    b.add(h);
    this.faceAnchor.position.set(0, 0, -0.08);
    h.add(this.faceAnchor);

    // everything above the hips and the drawn face give way to the sculpt
    for (const o of b.children) if (o !== h && o.position.y > 0.95 && !(o as THREE.Mesh).geometry?.type?.includes('Extrude')) this.drawn.push(o);
    for (const o of h.children) if (o !== this.hat && o !== this.faceAnchor) this.drawn.push(o);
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

  /** wear a sculpted head and torso from the crowd set: a dark suit, our hat on top */
  private wearSculpt() {
    const md = peopleModels()?.find((m) => m.id === MAGICIAN_FACE);
    if (!md) return;
    this.sculpted = true;
    for (const o of this.drawn) o.visible = false;
    const sc = (0.125 / md.eyeUp) * 1.04;
    const bodyMat = (md.bodyMat as THREE.MeshStandardMaterial).clone();
    // navy wool to evening black
    bodyMat.color = new THREE.Color(0x3a3a44);
    const torso = new THREE.Mesh(md.body, bodyMat);
    torso.scale.setScalar(sc);
    torso.scale.y *= 1.08;
    torso.rotation.y = Math.PI;
    // the neck sits where the drawn neck was
    torso.position.set(0, 1.56, 0.3).sub(md.neck.clone().multiplyScalar(sc).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    const head = new THREE.Mesh(md.head, md.headMat);
    head.scale.setScalar(sc);
    head.rotation.y = Math.PI;
    // in the head group (centred at 1.66), the neck is 0.1 below
    // head geometry is already centred on the neck
    head.position.set(0, -0.1, 0);
    for (const m of [torso, head]) {
      m.castShadow = true;
      m.layers.set(BODY_LAYER);
    }
    this.body.add(torso);
    this.head.add(head);
    // the hat sits on the crown of this head, tipped a touch
    head.geometry.computeBoundingBox();
    const top = head.geometry.boundingBox!.max.y;
    const crownY = head.position.y + top * sc;
    this.hat.scale.setScalar(1.22);
    this.hat.position.y = crownY - 0.15;
    this.hat.rotation.z = 0.06;
    this.faceAnchor.position.set(0, md.eye.y * sc - 0.1 + 0.0, -0.08);
  }

  update(dt: number, talking = false) {
    this.t += dt;
    if (!this.sculpted && peopleModels()) this.wearSculpt();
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

/** a sleeve of unit length along y (bottom -0.5 is the near joint), tapered, with folds at the bend */
function sleeve(r0: number, r1: number, folds: number) {
  const pts: THREE.Vector2[] = [];
  const N = 24;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const y = u - 0.5;
    let r = r0 + (r1 - r0) * u;
    // folds bunch near the elbow end (u = 1 for the upper arm, u = 0 for the forearm)
    const nearBend = folds === 1 ? u : 1 - u;
    r *= 1 + 0.07 * Math.max(0, Math.sin(u * Math.PI * 7)) * nearBend * nearBend;
    pts.push(new THREE.Vector2(r, y));
  }
  const g = new THREE.LatheGeometry(pts, 22);
  g.computeVertexNormals();
  return g;
}
