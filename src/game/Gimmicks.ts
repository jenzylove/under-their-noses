import * as THREE from 'three';
import type { World } from './World';
import type { Target } from '../sim/Gaze';
import { sfx } from '../audio/Sfx';
import { clamp, smooth, TAU } from '../util';

export type GimmickId = 'dove' | 'flash' | 'bang' | 'spotlight' | 'assistant';

export interface GimmickDef {
  id: GimmickId;
  name: string;
  price: number;
  /** what it does, in a line the shop shows */
  pitch: string;
  /** how long it holds the room, seconds */
  dur: number;
}

export const GIMMICKS: Record<GimmickId, GimmickDef> = {
  flash: { id: 'flash', name: 'Flash paper', price: 120, pitch: 'A burst of flame from your show hand. Half a second when nobody looks anywhere else.', dur: 0.55 },
  dove: { id: 'dove', name: 'A dove', price: 260, pitch: 'Out of the sleeve and up into the lights. The whole room follows it for two seconds.', dur: 2.4 },
  bang: { id: 'bang', name: 'Snap banger', price: 180, pitch: 'A bang and a puff of smoke at the side of the stage. Even the rival turns his head.', dur: 0.9 },
  spotlight: { id: 'spotlight', name: 'The follow spot', price: 340, pitch: 'The booth hits your show hand with a hard white spot. The rest of the stage goes dark for three seconds.', dur: 3.2 },
  assistant: { id: 'assistant', name: 'An assistant', price: 520, pitch: 'She walks the front of the table in sequins. Eyes follow her, and she blocks the ones behind her.', dur: 4.4 },
};
export const GIMMICK_ORDER: GimmickId[] = ['flash', 'bang', 'dove', 'spotlight', 'assistant'];

/** one firing: everything after it is a pure function of age, so replays can pose it */
export interface Fire {
  id: GimmickId;
  t0: number;
  origin: THREE.Vector3;
}

const BANG_AT = new THREE.Vector3(1.05, 0.55, -0.85);

function glowTexture(inner: string, outer: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.35, outer);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function smokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const x = 64 + (Math.sin(i * 2.4) * 26) * (i / 26);
    const y = 64 + (Math.cos(i * 1.7) * 22) * (i / 26);
    const r = 18 + (i % 5) * 5;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(230,224,214,0.22)');
    gr.addColorStop(1, 'rgba(230,224,214,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** the dove: a soft white body, two wings that beat, a fan tail */
function makeDove() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.75, emissive: 0x2a2620, emissiveIntensity: 0.6 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), white);
  body.scale.set(0.8, 0.75, 1.5);
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 16, 12), white);
  head.position.set(0, 0.03, -0.065);
  g.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.007, 0.02, 8), new THREE.MeshStandardMaterial({ color: 0xd89a6a, roughness: 0.5 }));
  beak.rotation.x = -Math.PI / 2;
  beak.position.set(0, 0.027, -0.094);
  g.add(beak);
  const tail = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12, -0.5, 1.0), white);
  tail.rotation.x = -Math.PI / 2 - 0.25;
  tail.rotation.z = Math.PI / 2 + 0.5;
  tail.position.set(0, 0.005, 0.06);
  g.add(tail);
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, -0.03);
  wingShape.quadraticCurveTo(0.08, -0.05, 0.16, 0.0);
  wingShape.quadraticCurveTo(0.09, 0.03, 0, 0.035);
  const wingGeo = new THREE.ShapeGeometry(wingShape, 10);
  wingGeo.rotateX(-Math.PI / 2);
  const wingMat = white.clone();
  wingMat.side = THREE.DoubleSide;
  const wl = new THREE.Group();
  const wr = new THREE.Group();
  wl.add(new THREE.Mesh(wingGeo, wingMat));
  const mr = new THREE.Mesh(wingGeo, wingMat);
  mr.scale.x = -1;
  wr.add(mr);
  wl.position.set(0.02, 0.012, 0);
  wr.position.set(-0.02, 0.012, 0);
  g.add(wl, wr);
  g.userData.wings = [wl, wr];
  g.visible = false;
  return g;
}

/** a showgirl in sequins: a stylised figure, lit by the stage */
function makeAssistant() {
  const g = new THREE.Group();
  const sequin = new THREE.MeshStandardMaterial({ color: 0x8e1028, metalness: 0.65, roughness: 0.28, emissive: 0x3a0610, emissiveIntensity: 0.5 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc69274, roughness: 0.6, emissive: 0x3a2418, emissiveIntensity: 0.55 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x1a0f0a, roughness: 0.55 });
  const dressProfile = [
    new THREE.Vector2(0.0, 0.55),
    new THREE.Vector2(0.2, 0.56),
    new THREE.Vector2(0.15, 0.9),
    new THREE.Vector2(0.12, 1.05),
    new THREE.Vector2(0.15, 1.28),
    new THREE.Vector2(0.11, 1.38),
    new THREE.Vector2(0.0, 1.4),
  ];
  const dress = new THREE.Mesh(new THREE.LatheGeometry(dressProfile, 28), sequin);
  g.add(dress);
  const legs: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.5, 4, 10), skin);
    leg.geometry.translate(0, -0.27, 0);
    leg.position.set(0.06 * s, 0.6, 0);
    g.add(leg);
    legs.push(leg);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.46, 4, 8), skin);
    arm.geometry.translate(0, -0.25, 0);
    arm.position.set(0.17 * s, 1.34, 0);
    arm.rotation.z = 0.5 * s;
    g.add(arm);
  }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.1, 10), skin);
  neck.position.y = 1.44;
  g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), skin);
  head.scale.set(0.9, 1.08, 0.95);
  head.position.y = 1.58;
  g.add(head);
  // hair swept back off the face, with a chignon behind
  const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.103, 20, 14, 0, TAU, 0, Math.PI * 0.42), hair);
  hairM.position.set(0, 1.6, -0.012);
  hairM.rotation.x = -0.35;
  g.add(hairM);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 10), hair);
  bun.position.set(0, 1.675, -0.085);
  g.add(bun);
  // a face you can read from the back row: dark eyes, red lips
  const eyeM = new THREE.MeshStandardMaterial({ color: 0x120a08, roughness: 0.3 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), eyeM);
    eye.scale.set(1.4, 0.8, 0.6);
    eye.position.set(0.032 * s, 1.6, 0.084);
    g.add(eye);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), skin);
    hand.scale.set(0.8, 1.2, 0.6);
    hand.position.set(0.17 * s + Math.sin(0.5) * 0.5 * s, 1.34 - Math.cos(0.5) * 0.5, 0);
    g.add(hand);
  }
  const lips = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 6), new THREE.MeshStandardMaterial({ color: 0xa3122a, roughness: 0.35 }));
  lips.scale.set(1.4, 0.55, 0.6);
  lips.position.set(0, 1.535, 0.083);
  g.add(lips);
  // a fan of ostrich feathers on the headdress, each one a soft curved blade
  const feather = new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0x4a3a22, emissiveIntensity: 0.6, roughness: 0.95, side: THREE.DoubleSide });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.098, 0.012, 6, 24), sequin);
  band.position.set(0, 1.655, -0.01);
  band.scale.setScalar(0.93);
  band.rotation.x = Math.PI / 2 - 0.5;
  g.add(band);
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.24;
    const blade = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), feather);
    blade.scale.set(0.55, 3.6, 0.18);
    blade.position.set(Math.sin(a) * 0.16, 1.78 + Math.cos(a) * 0.12, -0.04);
    blade.rotation.z = -a;
    blade.rotation.x = -0.25;
    g.add(blade);
  }
  // her own soft key light, so she reads outside the follow spot
  // (lights stay in the scene at zero, so showing her never recompiles shaders)
  const key = new THREE.PointLight(0xffd6b0, 0, 2.4, 2);
  key.position.set(0.15, 1.85, 0.55);
  g.userData.key = key;
  g.userData.legs = legs;
  g.visible = false;
  return g;
}

/**
 * The Q/E gimmicks: each one is a short, loud thing that pulls the eyes for a
 * moment. Everything they do is posed from age, so a replay can show them.
 */
export class Gimmicks {
  group = new THREE.Group();
  /** newest firings, read by the recorder */
  fired: Fire[] = [];
  /** the live ones */
  live: Fire[] = [];
  private t = 0;
  private dove = makeDove();
  private assistant = makeAssistant();
  private flame: THREE.Sprite;
  private sparks: THREE.Points;
  private smoke: THREE.Sprite[] = [];
  private burst: THREE.PointLight;
  private spotCone: THREE.Mesh;
  private spotTarget = new THREE.Object3D();
  private spotBase = { follow: 0, top: 0, angle: 0 };

  constructor(private w: World) {
    const flameTex = glowTexture('rgba(255,250,230,1)', 'rgba(255,140,40,0.75)');
    this.flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
    this.flame.visible = false;
    this.group.add(this.flame);
    const n = 40;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.sparks = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffc070, size: 0.012, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    this.group.add(this.sparks);
    const smokeTex = smokeTexture();
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      this.smoke.push(s);
      this.group.add(s);
    }
    // always in the scene so lighting never recompiles mid-show
    this.burst = new THREE.PointLight(0xffb060, 0, 6, 2);
    this.group.add(this.burst);
    const cone = new THREE.ConeGeometry(0.42, 6, 32, 1, true);
    cone.translate(0, -3, 0);
    this.spotCone = new THREE.Mesh(
      cone,
      new THREE.MeshBasicMaterial({ color: 0xfff4e4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    this.spotCone.visible = false;
    this.group.add(this.spotCone, this.spotTarget, this.dove, this.assistant, this.assistant.userData.key);
    const th = w.theatre;
    this.spotBase = { follow: th.followSpot.intensity, top: th.topSpot.intensity, angle: th.followSpot.angle };
  }

  isLive(id: GimmickId) {
    return this.live.some((f) => f.id === id);
  }

  fire(id: GimmickId) {
    const w = this.w;
    const origin = id === 'bang' ? BANG_AT.clone() : w.magician.show.gripWorld(new THREE.Vector3());
    const f: Fire = { id, t0: this.t, origin };
    this.live.push(f);
    this.fired.push(f);
    if (id === 'flash') sfx.flashPaper();
    else if (id === 'bang') sfx.bang(0.7);
    else if (id === 'dove') sfx.flutter();
    else if (id === 'spotlight') sfx.clunk();
    else if (id === 'assistant') sfx.sting();
    if (id === 'flash' || id === 'bang') w.shake = Math.max(w.shake, id === 'bang' ? 0.45 : 0.2);
  }

  reset() {
    this.live.length = 0;
    this.fired.length = 0;
    this.pose([]);
  }

  update(dt: number) {
    this.t += dt;
    this.live = this.live.filter((f) => this.t - f.t0 < GIMMICKS[f.id].dur + 0.6);
    this.pose(this.live.map((f) => ({ f, age: this.t - f.t0 })));
  }

  /** set every effect from the firings and their ages; builds the gaze lures too */
  pose(list: { f: Fire; age: number }[]) {
    const w = this.w;
    const T: Target[] = [];
    const occ = [];
    let dim = 1;
    let showBoost = 0;
    let burst = 0;
    this.dove.visible = false;
    this.assistant.visible = false;
    this.flame.visible = false;
    this.sparks.visible = false;
    for (const s of this.smoke) s.visible = false;
    this.spotCone.visible = false;
    let spotOn = 0;
    let herKey = 0;
    const show = w.magician.show.gripWorld(new THREE.Vector3());
    for (const { f, age } of list) {
      const d = GIMMICKS[f.id];
      const k = clamp(age / d.dur, 0, 1);
      if (f.id === 'flash') {
        const a = age;
        const life = 1 - smooth(clamp(a / 0.55, 0, 1));
        if (a < 0.7) {
          this.flame.visible = true;
          this.flame.position.copy(f.origin).add(new THREE.Vector3(0, 0.05 + a * 0.25, 0));
          const sc = 0.12 + Math.sin(Math.min(1, a / 0.35) * Math.PI) * 0.32;
          this.flame.scale.setScalar(sc);
          (this.flame.material as THREE.SpriteMaterial).opacity = life;
          this.sparks.visible = true;
          const pos = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < pos.count; i++) {
            const ang = i * 2.39996;
            const sp = 0.4 + ((i * 37) % 11) / 11;
            pos.setXYZ(i, f.origin.x + Math.cos(ang) * sp * a * 0.6, f.origin.y + 0.05 + sp * a * 1.1 - 2.2 * a * a, f.origin.z + Math.sin(ang) * sp * a * 0.6);
          }
          pos.needsUpdate = true;
          (this.sparks.material as THREE.PointsMaterial).opacity = life;
          burst = Math.max(burst, life * 9);
          this.burst.position.copy(f.origin);
        }
        if (age < d.dur) T.push({ id: 'g:flash', pos: f.origin.clone().add(new THREE.Vector3(0, 0.08, 0)), speed: 0.6, flashAge: age, soundAge: age, bright: true, base: 0.3, lure: 1.0 });
      } else if (f.id === 'bang') {
        const life = 1 - smooth(clamp(age / 1.4, 0, 1));
        this.smoke.forEach((s, i) => {
          s.visible = age < 1.5;
          const r = 0.12 + age * (0.5 + i * 0.07);
          s.position.copy(f.origin).add(new THREE.Vector3(Math.sin(i * 2.1) * age * 0.25, age * (0.25 + i * 0.05), Math.cos(i * 1.3) * age * 0.18));
          s.scale.setScalar(r);
          (s.material as THREE.SpriteMaterial).opacity = life * 0.85;
          s.material.rotation = i + age * 0.4;
        });
        if (age < 0.12) {
          burst = Math.max(burst, 14 * (1 - age / 0.12));
          this.burst.position.copy(f.origin);
        }
        if (age < d.dur) T.push({ id: 'g:bang', pos: f.origin, speed: 0, flashAge: age, soundAge: age, base: 0.5, lure: 1.1 });
      } else if (f.id === 'dove') {
        // out of the sleeve, a beat in the light, then up and out over the house
        const p0 = f.origin;
        // it breaks away from your body and climbs into the lights, so every eye goes up
        const side = p0.x < -0.05 ? -1 : 1;
        const p1 = p0.clone().add(new THREE.Vector3(0.35 * side, 1.0, -0.2));
        const p2 = new THREE.Vector3(p0.x + 1.4 * side, 5.6, -1.4);
        const u = smooth(k);
        const pos = new THREE.Vector3().copy(p0).multiplyScalar((1 - u) * (1 - u)).addScaledVector(p1, 2 * u * (1 - u)).addScaledVector(p2, u * u);
        const ahead = clamp(k + 0.02, 0, 1);
        const ua = smooth(ahead);
        const pa = new THREE.Vector3().copy(p0).multiplyScalar((1 - ua) * (1 - ua)).addScaledVector(p1, 2 * ua * (1 - ua)).addScaledVector(p2, ua * ua);
        if (age < d.dur) {
          this.dove.visible = true;
          this.dove.position.copy(pos);
          if (pa.distanceToSquared(pos) > 1e-8) this.dove.lookAt(pos.clone().multiplyScalar(2).sub(pa));
          const beat = Math.sin(age * 34) * 0.9;
          const [wl, wr] = this.dove.userData.wings as THREE.Group[];
          wl.rotation.z = beat;
          wr.rotation.z = -beat;
          this.dove.scale.setScalar(0.4 + Math.min(1, age / 0.15) * 0.6);
          T.push({ id: 'g:dove', pos, speed: 1.6, flashAge: age, soundAge: age < 0.3 ? 0 : 9, bright: true, base: 0.6, lure: 1.1 });
        }
      } else if (f.id === 'spotlight') {
        const on = smooth(clamp(age / 0.18, 0, 1)) * (1 - smooth(clamp((age - d.dur) / 0.4, 0, 1)));
        spotOn = Math.max(spotOn, on);
        if (age < d.dur) {
          dim = Math.min(dim, 0.62);
          showBoost = Math.max(showBoost, 0.75);
        }
      } else if (f.id === 'assistant') {
        // she crosses the front of the table, stage right to stage left
        const x = 1.6 - 3.2 * smooth(k);
        const z = -0.98;
        if (age < d.dur) {
          this.assistant.visible = true;
          this.assistant.position.set(x, 0.0 + Math.abs(Math.sin(age * 6.2)) * 0.015, z);
          // she turns to the house for a beat in the middle, then walks on
          const look = smooth(clamp((k - 0.38) / 0.1, 0, 1)) * (1 - smooth(clamp((k - 0.6) / 0.1, 0, 1)));
          this.assistant.rotation.y = -Math.PI / 2 + Math.sin(age * 1.3) * 0.25 * (1 - look) + look * 1.05;
          herKey = smooth(clamp(age / 0.3, 0, 1)) * (1 - smooth(clamp((age - d.dur + 0.3) / 0.3, 0, 1)));
          const legs = this.assistant.userData.legs as THREE.Mesh[];
          legs[0].rotation.x = Math.sin(age * 6.2) * 0.32;
          legs[1].rotation.x = -Math.sin(age * 6.2) * 0.32;
          occ.push({ x, z, r: 0.2, top: 1.62 });
          T.push({ id: 'g:assistant', pos: new THREE.Vector3(x, 1.3, z), speed: 0.75, flashAge: age < 0.4 ? age : 9, soundAge: 9, bright: true, base: 0.45, lure: 0.9 });
        }
      }
    }
    // the follow spot snaps onto the show hand; the top light drops away
    const th = w.theatre;
    const key = this.assistant.userData.key as THREE.PointLight;
    key.intensity = 2.2 * herKey;
    if (herKey > 0) key.position.copy(this.assistant.position).add(new THREE.Vector3(0.15, 1.85, 0.55));
    if (spotOn > 0) {
      this.spotTarget.position.copy(show);
      th.followSpot.target = this.spotTarget;
      th.followSpot.intensity = this.spotBase.follow + spotOn * 900;
      th.followSpot.angle = this.spotBase.angle * (1 - spotOn) + 0.03 * spotOn;
      th.topSpot.intensity = this.spotBase.top * (1 - 0.75 * spotOn);
      this.spotCone.visible = true;
      const from = th.followSpot.position;
      this.spotCone.position.copy(show);
      this.spotCone.lookAt(from);
      this.spotCone.rotateX(-Math.PI / 2);
      const len = from.distanceTo(show);
      this.spotCone.scale.set(0.35, len / 6, 0.35);
      (this.spotCone.material as THREE.MeshBasicMaterial).opacity = 0.05 * spotOn;
    } else if (th.followSpot.target === this.spotTarget) {
      th.followSpot.target = th.spotTarget;
      th.followSpot.intensity = this.spotBase.follow;
      th.followSpot.angle = this.spotBase.angle;
      th.topSpot.intensity = this.spotBase.top;
    }
    this.burst.intensity = burst;
    w.sim.dim = dim;
    w.sim.occluders = occ;
    w.showBoost = showBoost;
    w.extraTargets = T;
  }

  /** recorded state for one replay frame: [code, age, ox, oy, oz] per live firing */
  snapshot(): number[] {
    const out: number[] = [];
    for (const f of this.live) out.push(GIMMICK_ORDER.indexOf(f.id), this.t - f.t0, f.origin.x, f.origin.y, f.origin.z);
    return out;
  }

  /** pose from a recorded snapshot (replays) */
  poseFrom(arr: ArrayLike<number>, from: number, count: number, ageOffset = 0) {
    const list: { f: Fire; age: number }[] = [];
    for (let i = 0; i < count; i++) {
      const o = from + i * 5;
      const id = GIMMICK_ORDER[arr[o]];
      if (!id) continue;
      list.push({ f: { id, t0: 0, origin: new THREE.Vector3(arr[o + 2], arr[o + 3], arr[o + 4]) }, age: arr[o + 1] + ageOffset });
    }
    this.pose(list);
  }
}
