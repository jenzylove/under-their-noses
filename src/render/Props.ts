import * as THREE from 'three';
import { fittedModel } from './PropModels';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { cardFace, newsprint, brushedNoise } from './textures';

export type PropKind = 'coin' | 'ball' | 'cup' | 'card' | 'wallet' | 'lemon' | 'ring' | 'ringKey' | 'paper' | 'paperBall' | 'wand' | 'silk' | 'zombie' | 'bullet' | 'knife';

const mats: Record<string, THREE.Material> = {};
function mat(key: string, make: () => THREE.Material) {
  return (mats[key] ??= make());
}

export const gold = () =>
  mat('gold', () => new THREE.MeshPhysicalMaterial({ color: 0xd9a54a, metalness: 1, roughness: 0.28, clearcoat: 0.4, roughnessMap: brushedNoise(256, 4) }));

function coin() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.0028, 40), gold());
  body.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.0185, 0.0014, 8, 40), gold());
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.012, 32), mat('goldDeep', () => new THREE.MeshPhysicalMaterial({ color: 0xb07a2a, metalness: 1, roughness: 0.4 })));
  face.position.z = 0.00145;
  const back = face.clone();
  back.position.z = -0.00145;
  back.rotation.y = Math.PI;
  g.add(body, rim, face, back);
  return g;
}

function ball(color = 0xc4182a) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.021, 24, 18), mat('ball' + color, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.95, sheen: 1, sheenColor: new THREE.Color(0xff8080), sheenRoughness: 0.5 })));
  return m;
}

function cup() {
  const pts: THREE.Vector2[] = [];
  // a spun copper cup, mouth down: profile from rim (y=0) to the top
  const prof = [
    [0.043, 0.0],
    [0.045, 0.004],
    [0.042, 0.012],
    [0.036, 0.06],
    [0.033, 0.072],
    [0.036, 0.076],
    [0.034, 0.08],
    [0.022, 0.086],
    [0.0, 0.087],
  ];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 48);
  const m = new THREE.Mesh(geo, mat('copper', () => new THREE.MeshPhysicalMaterial({ color: 0xc27a4a, metalness: 1, roughness: 0.22, clearcoat: 0.5, side: THREE.DoubleSide, roughnessMap: brushedNoise(256, 9) })));
  return m;
}

function card(rank = 'Q', suit: '♠' | '♥' | '♦' | '♣' = '♥') {
  const g = new THREE.Group();
  const geo = new RoundedBoxGeometry(0.063, 0.088, 0.0008, 2, 0.0004);
  const front = new THREE.MeshStandardMaterial({ map: cardFace(rank, suit), roughness: 0.45 });
  const back = mat('cardBack', () => new THREE.MeshStandardMaterial({ map: cardFace('', '♠', true), roughness: 0.45 }));
  const a = new THREE.Mesh(new THREE.PlaneGeometry(0.063, 0.088), front);
  a.position.z = -0.0005;
  a.rotation.y = Math.PI;
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.063, 0.088), back);
  b.position.z = 0.0005;
  const edge = new THREE.Mesh(geo, mat('cardEdge', () => new THREE.MeshStandardMaterial({ color: 0xf0ead8 })));
  g.add(edge, a, b);
  return g;
}

function wallet() {
  const g = new THREE.Group();
  const leather = mat('leather', () => new THREE.MeshPhysicalMaterial({ color: 0x3a1c10, roughness: 0.55, clearcoat: 0.3 }));
  const half = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.008, 0.085, 2, 0.003), leather);
  const lid = new THREE.Group();
  const lidMesh = half.clone();
  lidMesh.position.set(0, 0.004, -0.0425);
  lid.add(lidMesh);
  lid.position.set(0, 0.008, 0.0425);
  lid.name = 'lid';
  const stitch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.0005, 0.075), mat('stitch', () => new THREE.MeshStandardMaterial({ color: 0xc8a060, wireframe: true })));
  stitch.position.y = 0.0045;
  half.add(stitch);
  g.add(half, lid);
  return g;
}

function lemon() {
  const geo = new THREE.SphereGeometry(0.038, 32, 24);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const tip = Math.pow(Math.abs(x) / 0.038, 6) * 0.012 * Math.sign(x);
    p.setXYZ(i, x * 1.3 + tip, y, z);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat('lemon', () => new THREE.MeshPhysicalMaterial({ color: 0xf2c62a, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.4 })));
  return m;
}

function ring(linked = false) {
  const g = new THREE.Group();
  const geo = new THREE.TorusGeometry(0.075, 0.0045, 12, 64);
  const chrome = mat('chrome', () => new THREE.MeshPhysicalMaterial({ color: 0xe8e8f0, metalness: 1, roughness: 0.12 }));
  g.add(new THREE.Mesh(geo, chrome));
  if (linked) {
    const r2 = new THREE.Mesh(geo, chrome);
    r2.position.set(0, -0.12, 0);
    r2.rotation.y = Math.PI / 2;
    r2.name = 'linked';
    g.add(r2);
  }
  return g;
}

function paper(torn = false) {
  const m = new THREE.Mesh(
    torn ? new THREE.PlaneGeometry(0.14, 0.1, 6, 4) : new THREE.PlaneGeometry(0.36, 0.26, 12, 8),
    mat('paper', () => {
      // the player sees the back of the sheet, away from the house lights: newsprint lets the spot through, so give it a soft glow of its own print
      const map = newsprint();
      return new THREE.MeshStandardMaterial({ map, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.28 });
    }),
  );
  const pos = m.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 30) * 0.004 + Math.cos(pos.getY(i) * 24) * 0.003);
  m.geometry.computeVertexNormals();
  return m;
}

function paperBall() {
  const geo = new THREE.IcosahedronGeometry(0.03, 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const s = 0.8 + Math.random() * 0.35;
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat('paperFlat', () => new THREE.MeshStandardMaterial({ color: 0xd8d0be, roughness: 0.95, flatShading: true })));
}

function wand() {
  const g = new THREE.Group();
  const black = mat('ebony', () => new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.2, clearcoat: 1 }));
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 16), black);
  const tipMat = mat('ivory', () => new THREE.MeshPhysicalMaterial({ color: 0xf6f0e0, roughness: 0.3, clearcoat: 0.6 }));
  for (const s of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.035, 16), tipMat);
    tip.position.y = s * 0.1675;
    g.add(tip);
  }
  g.add(shaft);
  return g;
}

/** A silk square pinched at the middle: soft pleats, a billow that breathes, a sheen that rolls over the folds. */
function silk(color = 0xb0102a) {
  const geo = new THREE.PlaneGeometry(0.26, 0.26, 24, 24);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    // gathered towards the pinch, so the cloth falls into radial pleats
    const pull = 1 - 0.35 * Math.exp(-r * 18);
    p.setX(i, x * pull);
    p.setY(i, y * pull);
    p.setZ(i, Math.sin(a * 7 + r * 9) * 0.028 * Math.min(1, r * 8) - r * r * 0.9);
  }
  geo.computeVertexNormals();
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, sheen: 1, sheenRoughness: 0.3, sheenColor: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55), clearcoat: 0.3, clearcoatRoughness: 0.4, side: THREE.DoubleSide });
  const time = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSilkT = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSilkT;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float rr = length(position.xy);
        transformed.z += sin(uSilkT * 5.0 + rr * 40.0 + position.x * 25.0) * 0.012 * rr * 6.0;
        transformed.xy *= 1.0 + sin(uSilkT * 3.1 + rr * 30.0) * 0.03 * rr * 6.0;`,
      );
  };
  m.customProgramCacheKey = () => 'silk';
  const mesh = new THREE.Mesh(geo, m);
  mesh.onBeforeRender = () => {
    time.value = performance.now() / 1000;
  };
  return mesh;
}

function bullet() {
  const g = new THREE.Group();
  const brass = mat('brass', () => new THREE.MeshPhysicalMaterial({ color: 0xd8b060, metalness: 1, roughness: 0.25 }));
  const lead = mat('lead', () => new THREE.MeshPhysicalMaterial({ color: 0x8a8a90, metalness: 0.8, roughness: 0.35 }));
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.025, 16), brass);
  const t = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), lead);
  t.scale.y = 2.2;
  t.position.y = 0.0125;
  g.add(c, t);
  return g;
}

export function makeProp(kind: PropKind, opts: { rank?: string; suit?: '♠' | '♥' | '♦' | '♣'; color?: number } = {}): THREE.Object3D {
  let o: THREE.Object3D;
  switch (kind) {
    case 'coin':
      o = coin();
      break;
    case 'ball':
      o = ball(opts.color);
      break;
    case 'zombie':
      o = new THREE.Mesh(new THREE.SphereGeometry(0.045, 32, 24), mat('zombie', () => new THREE.MeshPhysicalMaterial({ color: 0xe0d8c8, metalness: 1, roughness: 0.18 })));
      break;
    case 'cup':
      o = cup();
      break;
    case 'card':
      o = card(opts.rank, opts.suit);
      break;
    case 'wallet':
      o = wallet();
      break;
    case 'lemon':
      o = lemon();
      break;
    case 'ring':
      o = ring(false);
      break;
    case 'ringKey':
      o = ring(true);
      break;
    case 'paper':
      o = paper(false);
      break;
    case 'paperBall':
      o = paperBall();
      break;
    case 'wand':
      o = wand();
      break;
    case 'silk':
      o = silk(opts.color);
      break;
    case 'bullet':
      o = bullet();
      break;
    case 'knife':
      o = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.002, 0.12), mat('chrome2', () => new THREE.MeshPhysicalMaterial({ color: 0xdadada, metalness: 1, roughness: 0.15 })));
      break;
  }
  o = fittedModel(kind, o) ?? o;
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) {
      c.castShadow = true;
      c.receiveShadow = true;
    }
  });
  return o;
}
