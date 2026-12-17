import * as THREE from 'three';
import { CAST, peopleModels, type PersonModel } from './People';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { weave, phoneScreen } from './textures';
import { MAGICIAN_FACE } from './Magician';
import { SPOT_MAX, CONE_HALF, GazeSim, Person } from '../sim/Gaze';
import { CrowdType } from '../game/venues';
import { rng, clamp } from '../util';
import { optionalArtTexture, meanLinear } from './art';
import { outfitAtlas, outfitMaterial, OUTFITS } from './Outfits';
import { proceduralFaceAtlas, faceMaterial, EXPR, LOOK_FEMININE, LOOK_OLD, LOOK_BEARD } from './Faces';

export const TYPE_COLOR: Record<CrowdType, THREE.Color> = {
  casual: new THREE.Color(1.0, 0.84, 0.58),
  kid: new THREE.Color(0.62, 0.95, 1.0),
  sceptic: new THREE.Color(1.0, 0.18, 0.16),
  drunk: new THREE.Color(1.0, 0.66, 0.3),
  filmer: new THREE.Color(0.5, 0.72, 1.0),
  rival: new THREE.Color(0.78, 0.4, 1.0),
  camera: new THREE.Color(1.0, 0.1, 0.1),
};
export const HOT = new THREE.Color(1.0, 0.12, 0.05);
const HEAD_SCALE = 1.22;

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

/** soft light of their own: the stage spills onto the front of the house, so lift what the instance color says */
function lift<T extends THREE.Material>(m: T, k: number): T {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${k.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'lift' + k;
  return m;
}

const HAIR_STYLES = ['short', 'long', 'afro', 'bun', 'hat', 'bald'] as const;
type HairStyle = (typeof HAIR_STYLES)[number];

// segment count for the crowd: a big house is mostly far away, so its people get fewer facets
let DETAIL = 1;
const d = (x: number) => Math.max(3, Math.round(x * DETAIL));

function hairGeometry(style: HairStyle): THREE.BufferGeometry | null {
  const cap = () => {
    const g = new THREE.SphereGeometry(0.108, d(20), d(10), 0, Math.PI * 2, 0, Math.PI * 0.55);
    g.scale(0.93, 1.12, 1.03);
    g.translate(0, 0.006, -0.008);
    return g;
  };
  switch (style) {
    case 'short':
      return cap();
    case 'long': {
      const back = new THREE.CylinderGeometry(0.098, 0.12, 0.27, d(18), 1, true, Math.PI * 0.42, Math.PI * 1.16);
      back.translate(0, -0.07, -0.012);
      return mergeGeometries([cap(), back])!;
    }
    case 'afro': {
      const g = new THREE.SphereGeometry(0.14, d(20), d(14));
      g.scale(1.02, 0.92, 1);
      g.translate(0, 0.05, -0.03);
      return g;
    }
    case 'bun': {
      const bun = new THREE.SphereGeometry(0.045, d(12), d(10));
      bun.translate(0, 0.1, -0.085);
      return mergeGeometries([cap(), bun])!;
    }
    case 'hat': {
      const crown = new THREE.CylinderGeometry(0.088, 0.1, 0.085, d(20));
      crown.translate(0, 0.115, -0.005);
      const brim = new THREE.CylinderGeometry(0.165, 0.165, 0.01, d(24));
      brim.translate(0, 0.075, 0);
      const band = new THREE.CylinderGeometry(0.101, 0.101, 0.02, d(20));
      band.translate(0, 0.088, -0.005);
      return mergeGeometries([crown, brim, band])!;
    }
    default:
      return null;
  }
}

export class AudienceView {
  group = new THREE.Group();
  heads: THREE.InstancedMesh;
  bodies: THREE.InstancedMesh;
  /** a lighter shirt or blouse at the neck */
  collars: THREE.InstancedMesh;
  /** forearms and hands hinge at the elbow so people can clap and gasp */
  forearms: THREE.InstancedMesh;
  hands: THREE.InstancedMesh;
  hair: { style: HairStyle; mesh: THREE.InstancedMesh }[] = [];
  private hairOf: Int8Array;
  /** which of the 8 faces each person wears (a row of the face atlas) */
  look: Int8Array;
  private expr: Float32Array;
  faceCell: THREE.InstancedBufferAttribute;
  outfitUniforms: ReturnType<typeof outfitMaterial>;
  faceUniforms: ReturnType<typeof faceMaterial>;
  /** a baked atlas paints its own eyes: the modelled ones are hidden */
  paintedEyes = false;
  eyes: THREE.InstancedMesh;
  pupils: THREE.InstancedMesh;
  glasses: THREE.InstancedMesh;
  phones: THREE.InstancedMesh;
  cams: THREE.InstancedMesh;
  seats: THREE.InstancedMesh | null = null;
  private frameN = 0;
  beams: THREE.Mesh;
  flares!: THREE.Mesh;
  private fPos!: THREE.InstancedBufferAttribute;
  private fCol!: THREE.InstancedBufferAttribute;
  private fPar!: THREE.InstancedBufferAttribute;
  /** where each gaze lands: a soft pool of light, so attention reads at a glance */
  pools: THREE.Mesh;
  private bStart: THREE.InstancedBufferAttribute;
  private bEnd: THREE.InstancedBufferAttribute;
  private bColor: THREE.InstancedBufferAttribute;
  private bParams: THREE.InstancedBufferAttribute;
  private pPos: THREE.InstancedBufferAttribute;
  private pCol: THREE.InstancedBufferAttribute;
  private pPar: THREE.InstancedBufferAttribute;
  private headYaw: Float32Array;
  private headPitch: Float32Array;
  private lean: Float32Array;
  private arm: Float32Array;
  private bob: Float32Array;
  private width: Float32Array;
  showAll = false;
  /** a person not drawn (the replay camera sits in their seat) */
  hidden = -1;
  /** heads cleared out of a replay seat's line of sight */
  cleared = new Set<number>();
  /** each person's eye position after the last update */
  eyePos: Float32Array = new Float32Array(0);
  /** beam colors follow each person's type (call after a type changes) */
  refreshColors() {
    // types live on the beams and on a few props (glasses, a velvet jacket); nothing to recolor per frame
  }
  /** 0..1, hands clap and heads bounce */
  applause = 0;
  /** 0..1, a sharp intake of breath: hands fly up, heads go back */
  gasp = 0;
  /** 0..1, how far into the trick the house is: people lean in */
  engage = 0;
  private t = 0;
  /** where the hands are, so beams near them are shown */
  focus: THREE.Vector3[] = [];
  beamMaster = 1;
  hecklers = new Set<number>();
  mat: THREE.ShaderMaterial;
  poolMat: THREE.ShaderMaterial;

  constructor(public sim: GazeSim, showSeats: boolean, private cabaret = false, seatColor = 0x5a0c18) {
    const n = sim.size;
    DETAIL = n > 120 ? 0.6 : n > 80 ? 0.8 : 1;
    const R = rng(5);
    // faces: a head with a nose and ears
    const skull = new THREE.SphereGeometry(0.105, d(20), d(16));
    skull.scale(0.9, 1.12, 1.0);
    const nose = new THREE.SphereGeometry(0.02, d(10), d(8));
    nose.scale(0.75, 1.1, 1.05);
    nose.translate(0, -0.012, 0.1);
    const ears: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const e = new THREE.SphereGeometry(0.022, d(10), d(8));
      e.scale(0.45, 1.2, 0.8);
      e.translate(sx * 0.094, -0.005, 0.0);
      ears.push(e);
    }
    const head = mergeGeometries([skull, nose, ...ears])!;
    // shoulders, chest and upper arms; the forearms are their own pieces
    const shoulders = new THREE.CapsuleGeometry(0.115, 0.25, d(6), d(16));
    shoulders.rotateZ(Math.PI / 2);
    shoulders.scale(1, 1, 0.6);
    shoulders.translate(0, -0.27, 0);
    const neck = new THREE.CylinderGeometry(0.045, 0.055, 0.14, d(12));
    neck.translate(0, -0.15, 0);
    const chest = new THREE.CapsuleGeometry(0.17, 0.36, d(6), d(16));
    chest.scale(1.05, 1, 0.6);
    chest.translate(0, -0.55, 0);
    const uppers: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const u = new THREE.CapsuleGeometry(0.052, 0.22, d(4), d(10));
      u.rotateZ(sx * 0.12);
      u.translate(sx * 0.222, -0.46, 0.0);
      uppers.push(u);
    }
    const body = mergeGeometries([shoulders, neck, chest, ...uppers])!;
    const fore = new THREE.CapsuleGeometry(0.044, 0.2, d(4), d(10));
    fore.rotateX(Math.PI / 2);
    fore.translate(0, 0, 0.12);
    const hand = new THREE.SphereGeometry(0.042, d(12), d(8));
    hand.scale(0.82, 0.5, 1.15);
    hand.translate(0, 0, 0.27);
    const v = new THREE.Shape();
    // an open shirt neck: wide at the throat, closing to a point on the chest
    v.moveTo(-0.058, 0);
    v.quadraticCurveTo(0, 0.018, 0.058, 0);
    v.lineTo(0.012, -0.09);
    v.lineTo(0, -0.11);
    v.lineTo(-0.012, -0.09);
    v.closePath();
    const collarGeo = new THREE.ShapeGeometry(v, 6);
    collarGeo.rotateX(-0.5);
    collarGeo.translate(0, -0.19, 0.072);

    const cloth = lift(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }), 0.035);
    const skinMat = lift(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.55, sheen: 0.4, sheenColor: new THREE.Color(0xffb090) }), 0.06);
    const hairMat = lift(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }), 0.03);
    // each head carries a painted face: which face, and which expression right now
    this.faceCell = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    this.faceCell;
    head.setAttribute('faceCell', this.faceCell);
    const faceMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(0xffb090) });
    this.faceUniforms = faceMaterial(faceMat, proceduralFaceAtlas(), 0.07);
    // the fal portraits read as smudges on a head this small, so the heads keep the painted
    // faces and the portraits are shown full size beside whoever whispers or heckles (Hud.sub)
    this.heads = new THREE.InstancedMesh(head, faceMat, n);
    // what they wear: a suit, a sweater, a dress... painted over the front of the body
    const outfitAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    const skinAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    body.setAttribute('outfit', outfitAttr);
    body.setAttribute('skinTone', skinAttr);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78 });
    this.outfitUniforms = outfitMaterial(bodyMat, outfitAtlas(), 0.05);
    // the baked wool weave tiled into a quilted look at this scale; plain cloth reads as suits
    this.bodies = new THREE.InstancedMesh(body, bodyMat, n);
    this.collars = new THREE.InstancedMesh(collarGeo, cloth, n);
    this.forearms = new THREE.InstancedMesh(fore, cloth, n * 2);
    this.hands = new THREE.InstancedMesh(hand, skinMat, n * 2);
    const skinTones = [0x3b2216, 0x5c3522, 0x7d4b31, 0x9a6a4c, 0xc4906c, 0xe0b496, 0x2b170e, 0x6e4128];
    const clothes = [0x16303e, 0x4a1620, 0x22382a, 0x54421e, 0x22222e, 0x5e2e1c, 0x2e2238, 0x141418, 0x3a3229, 0x1c2c3a, 0x52202e, 0x262626];
    const shirtsLight = [0xf2eee6, 0xe8e0d0, 0xc8d6e6, 0xe6cccc, 0xf0e6cc, 0xd2dece, 0xffffff];
    const shirts = [0x6a645c, 0x60584e, 0x585f64, 0x665c50, 0x4c4438, 0x404b54];
    const hairCols = [0x0c0806, 0x1e130c, 0x3a2414, 0x5a3418, 0x6a5a48, 0x9a9088, 0x8a5a2a, 0xb08850];
    const hatCols = [0x1a1a1e, 0x3a2a1c, 0x5a4a38, 0x2a3440];
    this.hairOf = new Int8Array(n);
    this.look = new Int8Array(n);
    this.expr = new Float32Array(n);
    this.width = new Float32Array(n);
    const c = new THREE.Color();
    const skinOf: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = sim.people[i];
      const sk = skinTones[Math.floor(R() * skinTones.length)];
      skinOf.push(sk);
      c.setHex(sk);
      this.heads.setColorAt(i, c);
      let cl = clothes[Math.floor(R() * clothes.length)];
      if (p.type === 'kid') cl = new THREE.Color().setHSL(R(), 0.5, 0.32).getHex();
      if (p.type === 'rival') cl = 0x3c1452; // the velvet jacket
      c.setHex(cl);
      this.bodies.setColorAt(i, c);
      this.forearms.setColorAt(i * 2, c);
      this.forearms.setColorAt(i * 2 + 1, c);
      c.setHex(shirts[Math.floor(R() * shirts.length)]);
      this.collars.setColorAt(i, c);
      c.setHex(sk);
      this.hands.setColorAt(i * 2, c);
      this.hands.setColorAt(i * 2 + 1, c);
      const r = R();
      let st: HairStyle = r < 0.3 ? 'short' : r < 0.5 ? 'long' : r < 0.62 ? 'afro' : r < 0.74 ? 'bun' : r < 0.86 ? 'hat' : 'bald';
      if (p.type === 'kid' && st === 'hat') st = 'short';
      if (p.type === 'camera') st = 'hat';
      this.hairOf[i] = HAIR_STYLES.indexOf(st);
      this.width[i] = 0.9 + R() * 0.22;
      const pick = (a: number[]) => a[Math.floor(R() * a.length)];
      const fem = st === 'long' || st === 'bun';
      let lk = fem ? pick(LOOK_FEMININE) : st === 'bald' ? pick([...LOOK_OLD, ...LOOK_BEARD]) : pick([1, 3, 7, 4, 6, 2]);
      if (p.type === 'kid') lk = pick([0, 2]);
      if (p.type === 'sceptic') lk = 4;
      this.look[i] = lk;
      this.faceCell.setXY(i, 0, lk);
      const pickO = (a: number[]) => a[Math.floor(R() * a.length)];
      let o: number = fem ? pickO([OUTFITS.dress, OUTFITS.dress, OUTFITS.cardigan, OUTFITS.sweater, OUTFITS.turtleneck, OUTFITS.suitOpen]) : pickO([OUTFITS.suitTie, OUTFITS.suitOpen, OUTFITS.suitOpen, OUTFITS.sweater, OUTFITS.cardigan, OUTFITS.turtleneck]);
      if (p.type === 'kid') o = pickO([OUTFITS.sweater, OUTFITS.turtleneck]);
      if (p.type === 'sceptic' || p.type === 'rival') o = OUTFITS.suitTie;
      if (p.type === 'camera') o = OUTFITS.sweater;
      c.setHex(shirtsLight[Math.floor(R() * shirtsLight.length)]);
      outfitAttr.setXYZW(i, o, c.r, c.g, c.b);
      c.setHex(sk);
      skinAttr.setXYZ(i, c.r, c.g, c.b);
    }
    for (const st of HAIR_STYLES) {
      const g = hairGeometry(st);
      if (!g) continue;
      const mesh = new THREE.InstancedMesh(g, hairMat, n);
      for (let i = 0; i < n; i++) {
        const grey = LOOK_OLD.includes(this.look[i]);
        c.setHex(st === 'hat' ? hatCols[i % hatCols.length] : grey ? [0x9a9088, 0xb8b0a8, 0x6a5a48][i % 3] : hairCols[Math.floor(R() * 6)]);
        mesh.setColorAt(i, c);
      }
      mesh.instanceColor!.needsUpdate = true;
      this.hair.push({ style: st, mesh });
    }
    for (const m of [this.heads, this.bodies, this.collars, this.forearms, this.hands]) m.instanceColor!.needsUpdate = true;

    // eyes: whites with a dark pupil that turns with the head
    this.eyes = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0125, d(10), d(8)), new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.25, emissive: 0x2a2620 }), n * 2);
    const pupil = new THREE.SphereGeometry(0.0068, d(8), d(6));
    this.pupils = new THREE.InstancedMesh(pupil, new THREE.MeshBasicMaterial({ color: 0x120a06 }), n * 2);
    // reading glasses: the sceptics and the rival
    const lens: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      const r = new THREE.TorusGeometry(0.022, 0.0035, 6, 16);
      r.translate(sx * 0.034, 0.012, 0.106);
      lens.push(r);
    }
    const bridge = new THREE.CylinderGeometry(0.003, 0.003, 0.024, 6);
    bridge.rotateZ(Math.PI / 2);
    bridge.translate(0, 0.016, 0.108);
    this.glasses = new THREE.InstancedMesh(mergeGeometries([...lens, bridge])!, new THREE.MeshStandardMaterial({ color: 0xc8a050, metalness: 0.9, roughness: 0.3 }), n);

    // phones held up by filmers
    const filmers = sim.people.filter((p) => p.type === 'filmer').length;
    this.phones = new THREE.InstancedMesh(new THREE.BoxGeometry(0.075, 0.14, 0.008), new THREE.MeshBasicMaterial({ map: phoneScreen(), toneMapped: false }), Math.max(1, filmers));
    this.phones.count = filmers;
    // crew cameras: a dark body with a lens barrel, shoulder height
    const crew = sim.people.filter((p) => p.type === 'camera').length;
    const camBody = new THREE.BoxGeometry(0.13, 0.15, 0.3);
    const camLens = new THREE.CylinderGeometry(0.045, 0.05, 0.12, 12).rotateX(Math.PI / 2).translate(0, 0, 0.2);
    const camGeo = mergeGeometries([camBody.toNonIndexed(), camLens.toNonIndexed()])!;
    this.cams = new THREE.InstancedMesh(camGeo, new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45, metalness: 0.5 }), Math.max(1, crew));
    this.cams.count = crew;

    this.headYaw = new Float32Array(n);
    this.headPitch = new Float32Array(n);
    this.lean = new Float32Array(n);
    this.arm = new Float32Array(n);
    this.bob = new Float32Array(n).map(() => R() * 10);

    if (showSeats) {
      // tufted velvet stalls: a padded back curved to the sitter, a deep cushion and rolled arms
      const back = new RoundedBoxGeometry(0.5, 0.64, 0.1, 2, 0.045);
      const bp = back.attributes.position;
      for (let k = 0; k < bp.count; k++) bp.setZ(k, bp.getZ(k) + 0.05 * (bp.getX(k) / 0.25) ** 2);
      back.computeVertexNormals();
      const seatGeo = mergeGeometries([
        back.translate(0, 0.0, -0.13),
        new RoundedBoxGeometry(0.48, 0.12, 0.46, 2, 0.05).translate(0, -0.33, 0.06),
        new RoundedBoxGeometry(0.06, 0.07, 0.42, 2, 0.028).translate(0.262, -0.13, 0.03),
        new RoundedBoxGeometry(0.06, 0.07, 0.42, 2, 0.028).translate(-0.262, -0.13, 0.03),
      ])!;
      const plush = weave(128, 40, 5, 0.55);
      plush.repeat.set(2, 2);
      this.seats = new THREE.InstancedMesh(seatGeo, new THREE.MeshStandardMaterial({ color: seatColor, roughness: 0.95, normalMap: plush, normalScale: new THREE.Vector2(0.6, 0.6) }), n);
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

    if (cabaret) {
      // a bar crowd sits at little round tables, cloths to the floor, a leather chair behind each
      // a cloth that falls in folds from the rim to the floor, under a wooden top with a lip
      const drape = new THREE.CylinderGeometry(0.17, 0.21, 0.7, 64, 6, true);
      const dp = drape.attributes.position;
      for (let k = 0; k < dp.count; k++) {
        const x = dp.getX(k), z = dp.getZ(k), y = dp.getY(k);
        const a = Math.atan2(z, x), fold = 1 + 0.07 * Math.sin(a * 14) * (0.5 - y / 0.7 + 0.15);
        dp.setX(k, x * fold); dp.setZ(k, z * fold);
      }
      drape.computeVertexNormals();
      const tables = new THREE.InstancedMesh(drape.translate(0, 0.35, 0), new THREE.MeshStandardMaterial({ color: 0x5a1a1e, roughness: 0.92, side: THREE.DoubleSide }), n);
      const tops = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.21, 0.035, 32).translate(0, 0.715, 0), new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.4, metalness: 0.05 }), n);
      const back = new RoundedBoxGeometry(0.46, 0.9, 0.1, 2, 0.04).translate(0, 0.45, 0);
      const chairs = new THREE.InstancedMesh(back, new THREE.MeshStandardMaterial({ color: 0x24140c, roughness: 0.55 }), n);
      const candles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffa040, toneMapped: false }), n);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        const s = sim.people[i].seat;
        const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        q.setFromEuler(new THREE.Euler(0, s.yaw, 0));
        m.compose(p.set(s.head.x + fx * 0.33, 0, s.head.z + fz * 0.33), q, one); tables.setMatrixAt(i, m); tops.setMatrixAt(i, m);
        m.compose(p.set(s.head.x + fx * 0.33, 0.75, s.head.z + fz * 0.33), q, one); candles.setMatrixAt(i, m);
        m.compose(p.set(s.head.x - fx * 0.2, 0.05, s.head.z - fz * 0.2), q, one); chairs.setMatrixAt(i, m);
      }
      this.group.add(tables, tops, chairs, candles);
    }

    // the stage spills warm light onto the front of the house (aimed away from the magician)
    const spill = new THREE.SpotLight(0xffc48a, 7, 0, 1.05, 1, 2);
    spill.position.set(0, 0.9, -1.05);
    spill.target.position.set(0, 1.2, -9);
    this.group.add(spill, spill.target);

    // ---- beams ----
    const g = beamGeometry();
    this.bStart = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bEnd = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.bParams = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // intensity, endRadius, seed, heat
    for (const a of [this.bStart, this.bEnd, this.bColor, this.bParams]) a;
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
          float r = mix(0.006, iParams.y * 0.7, along * along);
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
          vec3 D = normalize(vW - cameraPosition);
          vec3 c = cross(D, vF);
          float cl = length(c);
          float dist = cl > 0.03 ? abs(dot(vS - cameraPosition, c)) / cl : length(cross(vW - vS, vF));
          float x = clamp(dist / max(vR, 1e-4), 0.0, 1.0);
          float core = pow(1.0 - x, 7.0);
          float halo = (1.0 - x) * 0.1;
          // a beam is born at the eye and fades before it lands: the pool marks where
          float fade = smoothstep(0.0, 0.05, vAlong) * (1.0 - smoothstep(0.6, 0.97, vAlong));
          float dust = 0.78 + 0.22 * sin(vAlong * 30.0 - uTime * (1.6 + vSeed) + vSeed * 20.0);
          float pulse = 1.0 + vHeat * 0.7 * sin(uTime * 12.0 + vSeed * 6.0);
          float a = (core + halo) * fade * dust * vI * pulse * (0.55 + 0.5 * vHeat);
          gl_FragColor = vec4(vColor * a, a);
        }`,
    });
    this.beams = new THREE.Mesh(g, this.mat);
    this.beams.frustumCulled = false;
    this.beams.renderOrder = 10;
    const R2 = rng(77);
    for (let i = 0; i < n; i++) this.bParams.setZ(i, R2());

    // ---- gaze pools ----
    const pg = new THREE.InstancedBufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    pg.setIndex([0, 1, 2, 0, 2, 3]);
    this.pPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.pCol = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.pPar = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    for (const a of [this.pPos, this.pCol, this.pPar]) a;
    pg.setAttribute('iPos', this.pPos);
    pg.setAttribute('iCol', this.pCol);
    pg.setAttribute('iPar', this.pPar);
    pg.instanceCount = n;
    this.poolMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute vec3 iCol; attribute vec2 iPar;
        varying vec2 vUv; varying vec3 vCol; varying float vA;
        void main(){
          vec4 mv = viewMatrix * modelMatrix * vec4(iPos, 1.);
          mv.xy += position.xy * iPar.x;
          vUv = position.xy; vCol = iCol;
            // a face right by the lens shows its eyes, not a glow
            vA = iPar.y * smoothstep(1.1, 2.6, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vCol; varying float vA;
        void main(){
          float r = length(vUv);
          if (r > 1.0 || vA < 0.002) discard;
          float a = exp(-r * r * 3.2) * vA;
          // a faint rim: each gaze is a little circle of attention
          a += smoothstep(0.08, 0.0, abs(r - 0.62)) * vA * 0.35;
          gl_FragColor = vec4(vCol * a, a);
        }`,
    });
    // ---- eye glows: from the stage every gaze points at you, so a beam is a dot; the eyes carry it ----
    const fg = new THREE.InstancedBufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    fg.setIndex([0, 1, 2, 0, 2, 3]);
    this.fPos = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.fCol = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.fPar = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    for (const a of [this.fPos, this.fCol, this.fPar]) a;
    fg.setAttribute('iPos', this.fPos);
    fg.setAttribute('iCol', this.fCol);
    fg.setAttribute('iPar', this.fPar);
    fg.instanceCount = n;
    this.flares = new THREE.Mesh(
      fg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute vec3 iPos; attribute vec3 iCol; attribute vec2 iPar;
          varying vec2 vUv; varying vec3 vCol; varying float vA;
          void main(){
            vec4 mv = viewMatrix * modelMatrix * vec4(iPos, 1.);
            mv.z += 0.06; // sit just in front of the face
            mv.xy += position.xy * vec2(iPar.x * 1.6, iPar.x * 0.75);
            vUv = position.xy; vCol = iCol;
            // a face right by the lens shows its eyes, not a glow
            vA = iPar.y * smoothstep(1.1, 2.6, -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; varying vec3 vCol; varying float vA;
          void main(){
            float r = length(vUv);
            if (r > 1.0 || vA < 0.01) discard;
            float a = (exp(-r * r * 10.0) * 1.5 + exp(-r * r * 2.5) * 0.25) * vA;
            gl_FragColor = vec4(vCol * a, a);
          }`,
      }),
    );
    this.flares.frustumCulled = false;
    this.flares.renderOrder = 12;
    this.group.add(this.flares);

    this.pools = new THREE.Mesh(pg, this.poolMat);
    this.pools.frustumCulled = false;
    this.pools.renderOrder = 11;
    this.beams.add(this.pools);

    this.group.add(this.bodies, this.forearms, this.hands, this.heads, ...this.hair.map((h) => h.mesh), this.eyes, this.pupils, this.glasses, this.phones, this.cams, this.beams);
    // instanced bounds are measured once, from wherever the people stand on the first frame;
    // if that frame comes before anyone is seated the whole crowd is culled. The house is always in view.
    for (const m of [this.bodies, this.collars, this.forearms, this.hands, this.heads, this.eyes, this.pupils, this.glasses, this.phones, this.cams, ...this.hair.map((h) => h.mesh)]) m.frustumCulled = false;
  }

  /** the sculpted crowd, one instanced batch per person model and distance, once the files are in */
  private pv: { model: PersonModel; body: THREE.InstancedMesh; head: THREE.InstancedMesh; loBody: THREE.InstancedMesh; loHead: THREE.InstancedMesh; kid: boolean }[] | null = null;
  private pVar: Int32Array = new Int32Array(0);
  private pSlot: Int32Array = new Int32Array(0);
  private pLo: Uint8Array = new Uint8Array(0);
  /** legs for the ones on their feet */
  private legs: THREE.InstancedMesh | null = null;
  /** who person i is in the cast, once the sculpted house is in */
  castOf(i: number) {
    return this.pv && i >= 0 && i < this.pVar.length ? CAST[this.pv[this.pVar[i]].model.id] ?? {} : null;
  }

  /** the portrait of person i, matching who they are in the seats */
  face(i: number, mood: number) {
    if (this.pv && i >= 0 && i < this.pVar.length) return { src: `people/faces/${this.pv[this.pVar[i]].model.id}.webp`, mood };
    return { src: `art/faces/f${this.look[i]}-${mood}.webp`, mood };
  }

  private buildPeople(models: PersonModel[]) {
    const KIDS = new Set(Object.keys(CAST).filter((k) => CAST[k].kid));
    const n = this.sim.size;
    this.pVar = new Int32Array(n);
    this.pSlot = new Int32Array(n);
    this.pLo = new Uint8Array(n);
    const near = models.map(() => 0);
    const far = models.map(() => 0);
    // children sit in the kids' seats, grown ups everywhere else
    const kids = models.map((m, k) => (KIDS.has(m.id) ? k : -1)).filter((k) => k >= 0);
    // the magician wears one of the faces; nobody in the house shares it
    // the sceptic and the rival are someone in particular: their faces are theirs alone, or a
    // seat picked before theirs can take the face and sit beside them as a twin
    const OWN = new Set(['sceptic', 'linen']);
    const grown = models.map((m, k) => (KIDS.has(m.id) || m.id === MAGICIAN_FACE || OWN.has(m.id) || (this.cabaret && m.id === 'mustard') ? -1 : k)).filter((k) => k >= 0);
    let standing = 0;
    const used = models.map(() => 0);
    const ownTaken = new Set<string>();
    let kidTurn = 0;
    for (let i = 0; i < n; i++) {
      const person = this.sim.people[i];
      // neighbours differ: a scrambled pick per seat
      // some seats are someone in particular: the sceptic is always the sceptic
      const named = (ids: string[]) => models.map((m, k) => (ids.includes(m.id) ? k : -1)).filter((k) => k >= 0);
      const women = grown.filter((k) => CAST[models[k].id]?.woman);
      const men = grown.filter((k) => !CAST[models[k].id]?.woman);
      // the first sceptic and the first rival wear their own faces; any more in the house wear the crowd's
      const own = person.type === 'sceptic' ? 'sceptic' : person.type === 'rival' ? 'linen' : '';
      const ownFirst = own && !ownTaken.has(own);
      if (ownFirst) ownTaken.add(own);
      const byType = ownFirst ? named([own]) : person.type === 'filmer' ? women : person.type === 'camera' ? men : [];
      const pool = byType.length ? byType : person.type === 'kid' && kids.length ? kids : grown.length ? grown : kids;
      // nobody sits next to their twin: the face whose nearest copy is furthest away, then the least used
      const h0 = person.seat.head;
      const gap = new Map<number, number>(pool.map((k) => [k, 1e9]));
      for (let j = 0; j < i; j++) {
        const k = this.pVar[j];
        if (!gap.has(k)) continue;
        const hj = this.sim.people[j].seat.head;
        gap.set(k, Math.min(gap.get(k)!, Math.hypot(hj.x - h0.x, hj.y - h0.y, hj.z - h0.z)));
      }
      let v = pool[((i * 2654435761) >>> 0) % pool.length];
      if (person.type === 'kid' && pool === kids) { v = kids[kidTurn++ % kids.length]; used[v]++; this.pVar[i] = v; }
      for (const k of person.type === 'kid' && pool === kids ? [] : pool) {
        const dk = Math.min(gap.get(k)!, 4);
        const dv = Math.min(gap.get(v)!, 4);
        if (dk > dv + 0.01 || (Math.abs(dk - dv) <= 0.01 && used[k] < used[v])) v = k;
      }
      if (!(person.type === 'kid' && pool === kids)) { used[v]++; this.pVar[i] = v; }
      // past the first rows nobody sees the fine detail
      const h = person.seat.head;
      const lo = !ownFirst && models[v].id !== 'linen' && Math.hypot(h.x, h.z - 0.6) > (this.sim.size > 150 ? 3.4 : 5.2) ? 1 : 0;
      this.pLo[i] = lo;
      this.pSlot[i] = lo ? far[v]++ : near[v]++;
      if (person.seat.standing) standing++;
    }
    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, c: number) => {
      const m = new THREE.InstancedMesh(g, mat, Math.max(1, c));
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.count = c;
      this.group.add(m);
      return m;
    };
    this.pv = models.map((model, k) => ({
      model,
      kid: KIDS.has(model.id),
      body: inst(model.body, model.bodyMat, near[k]),
      head: inst(model.head, model.headMat, near[k]),
      loBody: inst(model.loBody, model.bodyMat, far[k]),
      loHead: inst(model.loHead, model.headMat, far[k]),
    }));
    if (standing) {
      // trousers and shoes, one metre tall, hung from the hips
      const parts: THREE.BufferGeometry[] = [];
      for (const x of [-0.1, 0.1]) {
        // full trousers that break over the shoe, and a rounded shoe
        parts.push(new THREE.CylinderGeometry(0.085, 0.07, 0.52, 10).translate(x * 0.9, -0.26, 0));
        parts.push(new THREE.CylinderGeometry(0.07, 0.06, 0.46, 10).translate(x * 0.9, -0.73, 0));
        parts.push(new THREE.SphereGeometry(1, 10, 8).scale(0.055, 0.04, 0.13).translate(x * 0.9, -0.975, 0.05));
      }
      // a seat for the hips, so the legs meet the coat
      parts.push(new THREE.CylinderGeometry(0.17, 0.16, 0.12, 10).scale(1, 1, 0.7).translate(0, -0.04, 0));
      const g = mergeGeometries(parts.map((q) => q.toNonIndexed()))!;
      this.legs = inst(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }), n);
      // a soft shadow under each pair of feet, so nobody hovers over a dark floor
      const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; const gr = x.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
      const feet = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.62, 0.46).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }), n);
      const fm = new THREE.Matrix4(), fq = new THREE.Quaternion(), f1 = new THREE.Vector3(1, 1, 1), fp = new THREE.Vector3(), fz = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < n; i++) {
        const st = this.sim.people[i].seat;
        if (!st.standing) { feet.setMatrixAt(i, fz); continue; }
        fq.setFromEuler(new THREE.Euler(0, st.yaw, 0));
        feet.setMatrixAt(i, fm.compose(fp.set(st.head.x, 0.006, st.head.z), fq, f1));
      }
      feet.frustumCulled = false;
      this.group.add(feet);
      const tones = [0x1d1917, 0x2a2018, 0x1a1e28, 0x34302c, 0x241612];
      const tc = new THREE.Color();
      for (let i = 0; i < n; i++) this.legs.setColorAt(i, tc.setHex(tones[(i * 7 + 3) % tones.length]));
    }
    // the built crowd steps aside
    for (const m of [this.bodies, this.collars, this.forearms, this.hands, this.heads, this.eyes, this.pupils, this.glasses, ...this.hair.map((h) => h.mesh)]) m.visible = false;
  }

  update(dt: number) {
    this.t += dt;
    if (!this.pv) {
      const pm = peopleModels();
      if (pm) this.buildPeople(pm);
    }
    const PM = new THREE.Matrix4();
    const PS = new THREE.Vector3();
    const PN = new THREE.Vector3();
    const PT = new THREE.Vector3();
    const PQ = new THREE.Quaternion();
    const PHONE_TILT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.45, 0, 0));
    this.mat.uniforms.uTime.value = this.t;
    this.gasp = Math.max(0, this.gasp - dt * 0.7);
    const sim = this.sim;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    const qa = new THREE.Quaternion();
    const e = new THREE.Euler();
    const s = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const bpos = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const col = new THREE.Color();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    let phone = 0;
    let cam = 0;
    const clap = this.applause > 0.05;
    for (let i = 0; i < sim.size; i++) {
      const p = sim.people[i];
      const seat = p.seat;
      const sc = i === this.hidden || this.cleared.has(i) ? 0.0001 : seat.scale;
      // head turns toward the gaze; body stays put
      const yawT = Math.atan2(p.dir.x, p.dir.z);
      const pitchT = -Math.asin(clamp(p.dir.y, -1, 1));
      let dy = yawT - seat.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      dy = clamp(dy, -1.2, 1.2);
      const k = 1 - Math.exp(-10 * dt);
      this.headYaw[i] += (dy - this.headYaw[i]) * k;
      this.headPitch[i] += (clamp(pitchT, -0.6, 0.5) - this.gasp * 0.22 - this.headPitch[i]) * k;
      const heckle = this.hecklers.has(i) ? 1 : 0;
      p.standing += (heckle - p.standing) * (1 - Math.exp(-4 * dt));
      // lean in when the trick is on and they're hooked; sit back with a gasp
      const leanT = this.engage * (0.1 + 0.22 * p.heat + (p.type === 'kid' ? 0.08 : 0)) - this.gasp * 0.14;
      this.lean[i] += (leanT - this.lean[i]) * (1 - Math.exp(-3 * dt));
      const bob = this.applause * 0.022 * Math.max(0, Math.sin(this.t * 9 + this.bob[i])) + Math.sin(this.t * 1.3 + this.bob[i]) * 0.003;
      const lift = p.standing * (seat.standing ? 0.05 : 0.42);
      fwd.set(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
      pos.copy(seat.head).add(tmp.set(0, bob + lift - Math.abs(this.lean[i]) * 0.05, 0)).addScaledVector(fwd, this.lean[i] * 0.16 * seat.scale);
      bpos.copy(pos);
      qb.setFromEuler(e.set(this.lean[i] * 0.45, seat.yaw, 0, 'YXZ'));
      s.set(sc * this.width[i], sc, sc);
      m.compose(bpos, qb, s);
      this.bodies.setMatrixAt(i, m);
      this.collars.setMatrixAt(i, m);
      // arms: rest in the lap, rise to clap, fly up with a gasp
      const target = clap ? 1 : 0;
      this.arm[i] += (target - this.arm[i]) * (1 - Math.exp(-6 * dt));
      const a = this.arm[i];
      const g = this.gasp;
      const clapPhase = Math.max(0, Math.sin(this.t * 13 + this.bob[i] * 3));
      for (let k2 = 0; k2 < 2; k2++) {
        const side = k2 ? 1 : -1;
        let pitch = 0.42 * (1 - a) + -0.6 * a;
        let yawIn = 0.3 * (1 - a) + a * (0.86 + 0.24 * clapPhase);
        pitch = pitch * (1 - g) + -1.05 * g;
        yawIn = yawIn * (1 - g) + 0.92 * g;
        tmp.set(side * 0.215 * this.width[i], -0.6, 0.03).multiply(s).applyQuaternion(qb).add(bpos);
        qa.setFromEuler(e.set(pitch, -side * yawIn, 0, 'YXZ'));
        qa.premultiply(qb);
        m.compose(tmp, qa, s.set(sc, sc, sc));
        this.forearms.setMatrixAt(i * 2 + k2, m);
        this.hands.setMatrixAt(i * 2 + k2, m);
        s.set(sc * this.width[i], sc, sc);
      }
      q.setFromEuler(e.set(this.headPitch[i] + this.lean[i] * 0.2, seat.yaw + this.headYaw[i], 0, 'YXZ'));
      // stylised: heads a size up, so faces read from the stage
      const hsc = sc * HEAD_SCALE;
      pos.y += 0.03 * sc;
      s.setScalar(hsc);
      m.compose(pos, q, s);
      this.heads.setMatrixAt(i, m);
      // the face follows the moment: a gasp, a laugh, a narrowed look, or calm
      let ex: number = EXPR.neutral;
      if (this.gasp > 0.28 && p.heat > 0.1) ex = EXPR.gasp;
      else if (this.applause > 0.2 || (p.amazed && this.gasp > 0.05)) ex = EXPR.smile;
      else if (p.suspicion > 0.2 || p.type === 'sceptic' || p.type === 'rival' || heckle) ex = EXPR.frown;
      else if (p.type === 'kid' || (this.engage > 0 && p.heat > 0.6)) ex = EXPR.smile;
      if (this.faceCell.getX(i) !== ex) {
        this.faceCell.setX(i, ex);
        this.faceCell.needsUpdate = true;
      }
      const hs = this.hairOf[i];
      for (const h of this.hair) h.mesh.setMatrixAt(i, HAIR_STYLES[hs] === h.style ? m : zero);
      this.glasses.setMatrixAt(i, p.type === 'sceptic' || p.type === 'rival' ? m : zero);
      // eyes ride the head
      for (let k2 = 0; k2 < 2; k2++) {
        tmp.set(k2 ? 0.034 : -0.034, 0.014, 0.09).multiplyScalar(hsc).applyQuaternion(q).add(pos);
        m.compose(tmp, q, s);
        this.eyes.setMatrixAt(i * 2 + k2, this.paintedEyes ? zero : m);
        tmp.set(k2 ? 0.034 : -0.034, 0.014, 0.0985).multiplyScalar(hsc).applyQuaternion(q).add(pos);
        m.compose(tmp, q, s);
        this.pupils.setMatrixAt(i * 2 + k2, this.paintedEyes ? zero : m);
      }
      if (p.type === 'filmer' && phone < this.phones.count) {
        tmp.set(0.03, seat.standing ? -0.5 : -0.44, 0.2).applyQuaternion(qb).add(pos);
        PQ.copy(qb).multiply(PHONE_TILT);
        m.compose(tmp, PQ, s.set(1, 1, 1));
        this.phones.setMatrixAt(phone++, m);
      } else if (p.type === 'camera' && cam < this.cams.count) {
        tmp.set(0.17, 0.0, 0.12).applyQuaternion(q).add(pos);
        m.compose(tmp, q, s.set(1, 1, 1));
        this.cams.setMatrixAt(cam++, m);
      }
      // ---- the sculpted person, when there is one ----
      let eye: THREE.Vector3;
      if (this.pv) {
        const v = this.pv[this.pVar[i]];
        const md = v.model;
        const lo = this.pLo[i] === 1;
        // cartoon children carry big heads: a smaller child under them
        const sm = (0.125 / md.eyeUp) * sc * (v.kid ? 0.8 : 1);
        // the neck sits under where the built head was, so the eyes land where they did
        PN.set(pos.x, pos.y + 0.017 * sc - 0.125 * sc, pos.z);
        // on their feet: a longer coat under the same head
        PS.setScalar(sm).multiply(s.set(1, seat.standing ? 1.15 : 1, 1));
        m.compose(PN, qb, PS);
        PM.makeTranslation(-md.neck.x, -md.neck.y, -md.neck.z);
        m.multiply(PM);
        (lo ? v.loBody : v.body).setMatrixAt(this.pSlot[i], m);
        if (this.legs) {
          if (seat.standing && sc > 0.01) {
            // from the hips to the floor
            PT.copy(md.hip).sub(md.neck).multiplyScalar(sm);
            PT.y *= 1.15;
            PT.applyQuaternion(qb).add(PN);
            const tall = Math.max(0.05, PT.y);
            m.compose(PT, qb, s.set(sm, tall, sm));
          } else m.copy(zero);
          this.legs.setMatrixAt(i, m);
        }
        PS.setScalar(sm);
        m.compose(PN, q, PS);
        (lo ? v.loHead : v.head).setMatrixAt(this.pSlot[i], m);
        eye = PT.copy(md.eye).multiplyScalar(sm).applyQuaternion(q).add(PN);
      } else eye = tmp.set(0, 0.014, 0.1).multiplyScalar(hsc).applyQuaternion(q).add(pos);
      // ---- beam ----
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
      const base = this.showAll ? 0.42 : 0.05 + 0.32 * near;
      const special = p.type === 'sceptic' || p.type === 'rival' || p.type === 'camera' ? 0.3 : 0;
      const inten = i === this.hidden || this.cleared.has(i) ? 0 : (base + special + p.heat * 0.8) * this.beamMaster;
      col.copy(TYPE_COLOR[p.type]).lerp(HOT, p.heat);
      this.bColor.setXYZ(i, col.r, col.g, col.b);
      const endR = Math.min(Math.tan(CONE_HALF) * distToStage, SPOT_MAX) * 0.5;
      this.bParams.setX(i, inten);
      this.bParams.setY(i, endR);
      this.bParams.setW(i, p.heat);
      // the pool sits where the gaze lands
      this.pPos.setXYZ(i, end.x, end.y, end.z);
      this.pCol.setXYZ(i, col.r, col.g, col.b);
      this.pPar.setXY(i, endR * 1.25 + 0.02, i === this.hidden || this.cleared.has(i) ? 0 : (0.01 + 0.018 * near + p.heat * 0.16 + special * 0.08) * this.beamMaster);
      // the eyes say what they watch: gold your hands, blue your face, red your secret
      const off = i === this.hidden || this.cleared.has(i);
      let fa = 0.1;
      if (p.target === 'face') {
        col.setRGB(0.35, 0.7, 1.0);
        fa = 0.55;
      } else if (near > 0.45) {
        col.setRGB(1.0, 0.7, 0.25);
        fa = 0.5 + 0.35 * near;
      } else col.setRGB(0.5, 0.5, 0.55);
      if (p.target === 'secret' || p.heat > 0.15) {
        col.lerp(HOT, Math.min(1, 0.5 + p.heat));
        fa = 1.1;
      }
      this.fPos.setXYZ(i, eye.x, eye.y, eye.z);
      this.fCol.setXYZ(i, col.r, col.g, col.b);
      // on a sculpted face the glow is a glint between the eyes, so the face still reads
      this.fPar.setXY(i, (this.pv ? 0.026 : 0.05) * hsc * (p.target === 'secret' || p.heat > 0.15 ? 1.4 : 1), off ? 0 : fa * this.beamMaster * (this.pv ? 0.8 : 1));
    }
    // every upload to the card can stall it (D3D on Windows): send only what is drawn, and the far rows every other frame
    this.frameN++;
    const send = (mm: THREE.InstancedMesh) => {
      if (mm.count > 0 && mm.visible) mm.instanceMatrix.needsUpdate = true;
    };
    if (!this.pv) for (const mm of [this.bodies, this.collars, this.forearms, this.hands, this.heads, this.eyes, this.pupils, this.glasses, ...this.hair.map((h) => h.mesh)]) send(mm);
    send(this.phones);
    send(this.cams);
    if (this.pv)
      for (const v of this.pv) {
        send(v.body);
        send(v.head);
        if (this.frameN % 2 === 0) {
          send(v.loBody);
          send(v.loHead);
        }
      }
    if (this.legs && this.frameN % 2 === 1) send(this.legs);
    for (const a of [this.bStart, this.bEnd, this.bColor, this.bParams, this.pPos, this.pCol, this.pPar, this.fPos, this.fCol, this.fPar]) a.needsUpdate = true;
  }
}

const STAGE_CENTER = new THREE.Vector3(0, 1.15, -0.25);

export type { Person };
