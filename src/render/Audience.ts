import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPOT_MAX, CONE_HALF, GazeSim, Person } from '../sim/Gaze';
import { CrowdType } from '../game/venues';
import { rng, clamp } from '../util';

const TYPE_COLOR: Record<CrowdType, THREE.Color> = {
  casual: new THREE.Color(1.0, 0.84, 0.58),
  kid: new THREE.Color(0.62, 0.95, 1.0),
  sceptic: new THREE.Color(1.0, 0.18, 0.16),
  drunk: new THREE.Color(1.0, 0.66, 0.3),
  filmer: new THREE.Color(0.5, 0.72, 1.0),
  rival: new THREE.Color(0.78, 0.4, 1.0),
  camera: new THREE.Color(1.0, 0.1, 0.1),
};
const HOT = new THREE.Color(1.0, 0.12, 0.05);

/** Beam geometry: a ring strip with (along, angle) attributes; the shader builds it per instance. */
function beamGeometry(seg = 10, len = 8) {
  const along: number[] = [];
  const ang: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= len; i++) {
    for (let j = 0; j <= seg; j++) {
      along.push(i / len);
      ang.push((j / seg) * Math.PI * 2);
    }
  }
  for (let i = 0; i < len; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      const b = a + seg + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(along.length * 3), 3));
  g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  g.setAttribute('ang', new THREE.Float32BufferAttribute(ang, 1));
  g.setIndex(idx);
  return g;
}

export class AudienceView {
  group = new THREE.Group();
  heads: THREE.InstancedMesh;
  bodies: THREE.InstancedMesh;
  eyes: THREE.InstancedMesh;
  phones: THREE.InstancedMesh;
  seats: THREE.InstancedMesh | null = null;
  beams: THREE.Mesh;
  private bStart: THREE.InstancedBufferAttribute;
  private bEnd: THREE.InstancedBufferAttribute;
  private bColor: THREE.InstancedBufferAttribute;
  private bParams: THREE.InstancedBufferAttribute;
  private headYaw: Float32Array;
  private headPitch: Float32Array;
  private bob: Float32Array;
  showAll = false;
  /** a person not drawn (the replay camera sits in their seat) */
  hidden = -1;
  /** each person's eye position after the last update */
  eyePos: Float32Array = new Float32Array(0);
  /** eye colors follow each person's type (call after a type changes) */
  refreshColors() {
    const n = this.sim.people.length;
    for (let i = 0; i < n * 2; i++) this.eyes.setColorAt(i, TYPE_COLOR[this.sim.people[i >> 1].type].clone().multiplyScalar(1.6));
    this.eyes.instanceColor!.needsUpdate = true;
  }
  /** 0..1, heads bounce when applauding */
  applause = 0;
  private t = 0;
  /** where the hands are, so beams near them are shown */
  focus: THREE.Vector3[] = [];
  beamMaster = 1;
  hecklers = new Set<number>();
  mat: THREE.ShaderMaterial;

  constructor(public sim: GazeSim, showSeats: boolean) {
    const n = sim.size;
    const R = rng(5);
    // a dark, soft silhouette: heads and shoulders
    const headGeo = new THREE.SphereGeometry(0.105, 18, 14);
    headGeo.scale(0.9, 1.12, 1.0);
    const hair = new THREE.SphereGeometry(0.108, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    hair.scale(0.93, 1.12, 1.03);
    hair.translate(0, 0.006, -0.008);
    const head = mergeGeometries([headGeo, hair])!;
    const shoulders = new THREE.CapsuleGeometry(0.16, 0.22, 6, 16);
    shoulders.rotateZ(Math.PI / 2);
    shoulders.scale(1, 1, 0.55);
    shoulders.translate(0, -0.27, 0);
    const neck = new THREE.CylinderGeometry(0.045, 0.055, 0.14, 12);
    neck.translate(0, -0.15, 0);
    const chest = new THREE.CapsuleGeometry(0.17, 0.4, 6, 14);
    chest.scale(1.05, 1, 0.58);
    chest.translate(0, -0.55, 0);
    const body = mergeGeometries([shoulders, neck, chest])!;

    const silhouette = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.0 });
    this.heads = new THREE.InstancedMesh(head, silhouette, n);
    this.bodies = new THREE.InstancedMesh(body, silhouette, n);
    const skinTones = [0x3a2418, 0x5a3624, 0x7a4c34, 0x8e6248, 0x2a1810, 0x6a4430];
    const clothes = [0x1a1c24, 0x281418, 0x161a16, 0x20202a, 0x2c2218, 0x101014, 0x3a1a22];
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const p = sim.people[i];
      c.setHex(skinTones[Math.floor(R() * skinTones.length)]).multiplyScalar(0.55);
      if (p.type === 'kid') c.multiplyScalar(1.3);
      this.heads.setColorAt(i, c);
      c.setHex(clothes[Math.floor(R() * clothes.length)]).multiplyScalar(0.6);
      if (p.type === 'kid') c.setHSL(R(), 0.55, 0.32);
      this.bodies.setColorAt(i, c);
    }
    this.heads.instanceColor!.needsUpdate = true;
    this.bodies.instanceColor!.needsUpdate = true;

    // eyes: two tiny points of light each
    this.eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.011, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n * 2);
    this.refreshColors();

    // phones held up by filmers
    const filmers = sim.people.filter((p) => p.type === 'filmer' || p.type === 'camera').length;
    this.phones = new THREE.InstancedMesh(new THREE.BoxGeometry(0.075, 0.14, 0.008), new THREE.MeshBasicMaterial({ color: 0xbfd8ff, toneMapped: false }), Math.max(1, filmers));
    this.phones.count = filmers;

    this.headYaw = new Float32Array(n);
    this.headPitch = new Float32Array(n);
    this.bob = new Float32Array(n).map(() => R() * 10);

    if (showSeats) {
      const seatGeo = mergeGeometries([new THREE.BoxGeometry(0.5, 0.62, 0.08).translate(0, 0.0, -0.12), new THREE.BoxGeometry(0.5, 0.1, 0.45).translate(0, -0.33, 0.06)])!;
      this.seats = new THREE.InstancedMesh(seatGeo, new THREE.MeshPhysicalMaterial({ color: 0x3a0610, roughness: 0.9, sheen: 1, sheenColor: new THREE.Color(0x8a2030) }), n);
      const m = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        const s = sim.people[i].seat;
        if (s.type === 'camera') {
          m.makeScale(0, 0, 0);
        } else {
          m.compose(new THREE.Vector3(s.head.x, s.head.y - 0.62, s.head.z - 0.16 * Math.cos(s.yaw)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s.yaw, 0)), new THREE.Vector3(1, 1, 1));
        }
        this.seats.setMatrixAt(i, m);
      }
      this.group.add(this.seats);
    }

    // ---- beams ----
    const g = beamGeometry();
    this.bStart = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bEnd = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bParams = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // intensity, endRadius, seed, heat
    for (const a of [this.bStart, this.bEnd, this.bColor, this.bParams]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iStart', this.bStart);
    g.setAttribute('iEnd', this.bEnd);
    g.setAttribute('iColor', this.bColor);
    g.setAttribute('iParams', this.bParams);
    g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute float along; attribute float ang;
        attribute vec3 iStart; attribute vec3 iEnd; attribute vec3 iColor; attribute vec4 iParams;
        varying float vAlong; varying vec3 vColor; varying float vI; varying float vSeed; varying float vHeat;
        varying vec3 vW; varying vec3 vS; varying vec3 vF; varying float vR;
        void main(){
          vec3 d = iEnd - iStart; float L = length(d); vec3 f = d / max(L, 1e-4);
          vec3 up = abs(f.y) < 0.95 ? vec3(0.,1.,0.) : vec3(1.,0.,0.);
          vec3 u = normalize(cross(f, up)); vec3 v = cross(f, u);
          float r = mix(0.012, iParams.y, along);
          vec3 n = cos(ang) * u + sin(ang) * v;
          vec3 p = iStart + f * (L * along) + n * r;
          vec4 w = modelMatrix * vec4(p, 1.);
          vW = w.xyz; vS = iStart; vF = f; vR = r;
          vAlong = along; vColor = iColor; vI = iParams.x; vSeed = iParams.z; vHeat = iParams.w;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying float vAlong; varying vec3 vColor; varying float vI; varying float vSeed; varying float vHeat;
        varying vec3 vW; varying vec3 vS; varying vec3 vF; varying float vR;
        void main(){
          if (vI < 0.002) discard;
          // distance from the camera ray to the beam's axis, relative to the beam radius:
          // a soft volumetric core whatever angle we see it from
          vec3 D = normalize(vW - cameraPosition);
          vec3 c = cross(D, vF);
          float cl = length(c);
          float dist = cl > 0.03 ? abs(dot(vS - cameraPosition, c)) / cl : length(cross(vW - vS, vF));
          float x = clamp(dist / max(vR, 1e-4), 0.0, 1.0);
          float core = pow(1.0 - x, 6.0);
          float halo = (1.0 - x) * 0.14;
          float fade = smoothstep(0.0, 0.06, vAlong) * (1.0 - smoothstep(0.88, 1.0, vAlong));
          float dust = 0.72 + 0.28 * sin(vAlong * 38.0 - uTime * (2.0 + vSeed) + vSeed * 20.0);
          float pulse = 1.0 + vHeat * 0.6 * sin(uTime * 14.0 + vSeed * 6.0);
          // end-on beams cover a lot of screen: thin them out
          float a = (core + halo) * fade * dust * vI * pulse * 0.5;
          gl_FragColor = vec4(vColor * a, a);
        }`,
    });
    this.beams = new THREE.Mesh(g, this.mat);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 10;
    const R2 = rng(77);
    for (let i = 0; i < n; i++) this.bParams.setZ(i, R2());

    this.group.add(this.bodies, this.heads, this.eyes, this.phones, this.beams);
  }

  update(dt: number) {
    this.t += dt;
    this.mat.uniforms.uTime.value = this.t;
    const sim = this.sim;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const col = new THREE.Color();
    let phone = 0;
    for (let i = 0; i < sim.size; i++) {
      const p = sim.people[i];
      const seat = p.seat;
      // head turns toward the gaze; body stays put
      const yawT = Math.atan2(p.dir.x, p.dir.z);
      const pitchT = -Math.asin(clamp(p.dir.y, -1, 1));
      let dy = yawT - seat.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      dy = clamp(dy, -1.2, 1.2);
      const k = 1 - Math.exp(-10 * dt);
      this.headYaw[i] += (dy - this.headYaw[i]) * k;
      this.headPitch[i] += (clamp(pitchT, -0.6, 0.5) - this.headPitch[i]) * k;
      const heckle = this.hecklers.has(i) ? 1 : 0;
      p.standing += (heckle - p.standing) * (1 - Math.exp(-4 * dt));
      const bob = this.applause * 0.025 * Math.max(0, Math.sin(this.t * 9 + this.bob[i]));
      const lift = p.standing * (seat.standing ? 0.05 : 0.42);
      s.setScalar(i === this.hidden ? 0.0001 : seat.scale);
      pos.copy(seat.head).add(tmp.set(0, bob + lift, 0));
      q.setFromEuler(e.set(0, seat.yaw, 0));
      m.compose(pos, q, s);
      this.bodies.setMatrixAt(i, m);
      q.setFromEuler(e.set(this.headPitch[i], seat.yaw + this.headYaw[i], 0, 'YXZ'));
      m.compose(pos, q, s);
      this.heads.setMatrixAt(i, m);
      // eyes ride the head
      for (let k2 = 0; k2 < 2; k2++) {
        tmp.set(k2 ? 0.034 : -0.034, 0.012, 0.094).multiplyScalar(seat.scale).applyQuaternion(q).add(pos);
        m.makeTranslation(tmp.x, tmp.y, tmp.z);
        if (i === this.hidden) m.scale(s);
        this.eyes.setMatrixAt(i * 2 + k2, m);
      }
      if ((p.type === 'filmer' || p.type === 'camera') && phone < this.phones.count) {
        tmp.set(0.02, -0.05, 0.3).applyQuaternion(q).add(pos);
        m.compose(tmp, q, s.set(p.type === 'camera' ? 3 : 1, p.type === 'camera' ? 1.6 : 1, p.type === 'camera' ? 8 : 1));
        this.phones.setMatrixAt(phone++, m);
      }
      // ---- beam ----
      const eye = tmp.set(0, 0.012, 0.09).multiplyScalar(seat.scale).applyQuaternion(q).add(pos);
      if (this.eyePos.length !== sim.size * 3) this.eyePos = new Float32Array(sim.size * 3);
      this.eyePos[i * 3] = eye.x;
      this.eyePos[i * 3 + 1] = eye.y;
      this.eyePos[i * 3 + 2] = eye.z;
      this.bStart.setXYZ(i, eye.x, eye.y, eye.z);
      // beam runs to where they look, roughly to the stage depth
      const distToStage = Math.max(1.0, eye.distanceTo(STAGE_CENTER));
      const end = eye.clone().addScaledVector(p.dir, distToStage);
      this.bEnd.setXYZ(i, end.x, end.y, end.z);
      // intensity: strong when the gaze lands near a hand, faint otherwise
      let near = 0;
      for (const f of this.focus) near = Math.max(near, 1 - clamp((f.distanceTo(end) - 0.15) / 0.55, 0, 1));
      const base = this.showAll ? 0.42 : 0.04 + 0.34 * near;
      const special = p.type === 'sceptic' || p.type === 'rival' || p.type === 'camera' ? 0.25 : 0;
      const inten = i === this.hidden ? 0 : (base + special + p.heat * 0.6) * this.beamMaster;
      col.copy(TYPE_COLOR[p.type]).lerp(HOT, p.heat);
      this.bColor.setXYZ(i, col.r, col.g, col.b);
      const endR = Math.min(Math.tan(CONE_HALF) * distToStage, SPOT_MAX) * 0.5;
      this.bParams.setX(i, inten);
      this.bParams.setY(i, endR);
      this.bParams.setW(i, p.heat);
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    this.eyes.instanceMatrix.needsUpdate = true;
    this.phones.instanceMatrix.needsUpdate = true;
    for (const a of [this.bStart, this.bEnd, this.bColor, this.bParams]) a.needsUpdate = true;
  }
}

const STAGE_CENTER = new THREE.Vector3(0, 1.15, -0.25);

export type { Person };
