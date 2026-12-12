import * as THREE from 'three';
import { loadArtImage } from './art';

/**
 * Painted faces for the house. One atlas: 4 expressions across, 8 faces down.
 * The procedural atlas is a multiply layer (brows, lids, lips, shading) over the skin;
 * a baked atlas (scripts/bake-art.mjs, painted by fal) replaces the whole face.
 */
export const FACE_COLS = 4;
export const FACE_ROWS = 8;
export const EXPR = { neutral: 0, smile: 1, gasp: 2, frown: 3 } as const;
const CELL = 128;

/** in head space: the face is painted onto the front of the skull with a flat projection */
export const FACE_W = 0.2;
export const FACE_H = 0.24;

interface Look {
  brow: number; // thickness
  browCol: string;
  lip: number; // fullness
  lipCol: string;
  beard: 0 | 1 | 2; // none, stubble, full
  lines: boolean; // age lines
  freckles: boolean;
  lash: boolean;
}

const LOOKS: Look[] = [
  { brow: 3.2, browCol: 'rgba(40,24,14,0.85)', lip: 4.2, lipCol: 'rgba(150,60,60,0.85)', beard: 0, lines: false, freckles: false, lash: true },
  { brow: 4.2, browCol: 'rgba(24,14,8,0.9)', lip: 3.2, lipCol: 'rgba(120,60,50,0.75)', beard: 1, lines: false, freckles: false, lash: false },
  { brow: 2.6, browCol: 'rgba(80,50,30,0.75)', lip: 3.6, lipCol: 'rgba(170,70,70,0.80)', beard: 0, lines: false, freckles: true, lash: true },
  { brow: 4.6, browCol: 'rgba(20,12,8,0.9)', lip: 3.0, lipCol: 'rgba(110,55,45,0.75)', beard: 2, lines: false, freckles: false, lash: false },
  { brow: 3.4, browCol: 'rgba(110,100,95,0.8)', lip: 2.8, lipCol: 'rgba(120,60,55,0.70)', beard: 0, lines: true, freckles: false, lash: false },
  { brow: 3.0, browCol: 'rgba(30,18,10,0.85)', lip: 4.6, lipCol: 'rgba(160,40,60,0.90)', beard: 0, lines: false, freckles: false, lash: true },
  { brow: 4.0, browCol: 'rgba(120,110,100,0.8)', lip: 2.8, lipCol: 'rgba(110,60,50,0.70)', beard: 2, lines: true, freckles: false, lash: false },
  { brow: 3.6, browCol: 'rgba(50,30,16,0.85)', lip: 3.4, lipCol: 'rgba(140,60,55,0.80)', beard: 1, lines: false, freckles: true, lash: false },
];
/** which faces suit whom */
export const LOOK_FEMININE = [0, 2, 5];
export const LOOK_OLD = [4, 6];
export const LOOK_BEARD = [1, 3, 6, 7];

function paintFace(c: CanvasRenderingContext2D, look: Look, expr: number) {
  const S = CELL / 256; // paint in 256 units, the cell is 128 px
  c.save();
  c.scale(S, S);
  // head space to cell: u = x/FACE_W + .5, v = y/FACE_H + .5 ; canvas y = (1-v)*256
  const X = (x: number) => (x / FACE_W + 0.5) * 256;
  const Y = (y: number) => (1 - (y / FACE_H + 0.5)) * 256;
  const soft = (x: number, y: number, rx: number, ry: number, col: string, a = 1) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save();
    c.globalAlpha = a;
    c.translate(x, y);
    c.scale(rx, ry);
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, 1, 0, Math.PI * 2);
    c.fill();
    c.restore();
  };
  const ex = 0.034;
  const ey = 0.014;
  // sockets: shade around the eyes so they sit in the face
  for (const s of [-1, 1]) soft(X(s * ex), Y(ey + 0.004), 32, 24, 'rgba(50,24,20,0.75)');
  // cheekbones and blush
  for (const s of [-1, 1]) soft(X(s * 0.05), Y(-0.022), 26, 18, 'rgba(200,70,60,0.35)', expr === EXPR.smile ? 1 : 0.7);
  // under the nose, the philtrum and the jaw shadow
  soft(X(0), Y(-0.03), 16, 9, 'rgba(70,30,25,0.6)');
  soft(X(0), Y(-0.105), 70, 22, 'rgba(60,30,25,0.35)');
  if (look.freckles) {
    c.fillStyle = 'rgba(120,60,30,0.5)';
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39;
      const r = 6 + (i % 7) * 3.2;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(X(s * 0.042) + Math.cos(a) * r, Y(-0.012) + Math.sin(a) * r * 0.55, 1.4, 0, 7);
        c.fill();
      }
    }
  }
  if (look.beard) {
    const a = look.beard === 1 ? 0.45 : 0.85;
    c.save();
    c.globalAlpha = a;
    c.fillStyle = 'rgba(30,20,14,1)';
    c.beginPath();
    c.moveTo(X(-0.088), Y(-0.02));
    c.quadraticCurveTo(X(-0.08), Y(-0.11), X(0), Y(-0.122));
    c.quadraticCurveTo(X(0.08), Y(-0.11), X(0.088), Y(-0.02));
    c.lineTo(X(0.05), Y(-0.04));
    c.quadraticCurveTo(X(0), Y(-0.03), X(-0.05), Y(-0.04));
    c.closePath();
    c.fill();
    if (look.beard === 2) {
      // moustache
      c.beginPath();
      c.ellipse(X(0), Y(-0.04), 26, 7, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
  }
  if (look.lines) {
    c.strokeStyle = 'rgba(80,40,30,0.45)';
    c.lineWidth = 1.6;
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(X(s * 0.022), Y(-0.03));
      c.quadraticCurveTo(X(s * 0.036), Y(-0.055), X(s * 0.03), Y(-0.07));
      c.stroke();
      for (let k = 0; k < 2; k++) {
        c.beginPath();
        c.moveTo(X(s * 0.058), Y(ey + 0.004 - k * 0.008));
        c.lineTo(X(s * 0.07), Y(ey + 0.008 - k * 0.012));
        c.stroke();
      }
    }
  }
  // lids: a dark crease above each eye, and lashes for some
  c.strokeStyle = 'rgba(30,14,10,0.95)';
  c.lineCap = 'round';
  for (const s of [-1, 1]) {
    const open = expr === EXPR.gasp ? 0.019 : expr === EXPR.frown ? 0.009 : expr === EXPR.smile ? 0.011 : 0.014;
    c.lineWidth = look.lash ? 6 : 4.5;
    c.beginPath();
    c.ellipse(X(s * ex), Y(ey), 17, open * 1000 * 0.75, 0, Math.PI * 1.05, Math.PI * 1.95);
    c.stroke();
    if (expr === EXPR.smile) {
      // cheeks push the lower lid up
      c.lineWidth = 1.6;
      c.beginPath();
      c.ellipse(X(s * ex), Y(ey - 0.004), 15, 6, 0, Math.PI * 0.15, Math.PI * 0.85);
      c.stroke();
    }
  }
  // brows
  c.strokeStyle = look.browCol;
  c.lineWidth = look.brow * 3;
  for (const s of [-1, 1]) {
    const raise = expr === EXPR.gasp ? 0.012 : expr === EXPR.smile ? 0.003 : 0;
    const inner = expr === EXPR.frown ? -0.008 : expr === EXPR.gasp ? 0.006 : 0;
    const by = ey + 0.024 + raise;
    c.beginPath();
    c.moveTo(X(s * 0.014), Y(by - 0.002 + inner));
    c.quadraticCurveTo(X(s * 0.036), Y(by + 0.008), X(s * 0.058), Y(by - 0.004 + (expr === EXPR.frown ? 0.003 : 0)));
    c.stroke();
  }
  // mouth
  const my = -0.055;
  c.fillStyle = look.lipCol;
  c.strokeStyle = 'rgba(60,20,20,0.9)';
  c.lineWidth = 4;
  if (expr === EXPR.gasp) {
    c.fillStyle = 'rgba(40,10,10,0.95)';
    c.beginPath();
    c.ellipse(X(0), Y(my - 0.004), 14, 19, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = look.lipCol;
    c.lineWidth = look.lip;
    c.stroke();
  } else if (expr === EXPR.smile) {
    c.fillStyle = 'rgba(50,12,12,0.95)';
    c.beginPath();
    c.moveTo(X(-0.032), Y(my + 0.01));
    c.quadraticCurveTo(X(0), Y(my - 0.002), X(0.032), Y(my + 0.01));
    c.quadraticCurveTo(X(0), Y(my - 0.036), X(-0.032), Y(my + 0.01));
    c.fill();
    // teeth
    c.fillStyle = 'rgba(255,250,240,0.95)';
    c.beginPath();
    c.moveTo(X(-0.025), Y(my + 0.007));
    c.quadraticCurveTo(X(0), Y(my - 0.003), X(0.025), Y(my + 0.007));
    c.quadraticCurveTo(X(0), Y(my - 0.01), X(-0.025), Y(my + 0.007));
    c.fill();
    c.strokeStyle = look.lipCol;
    c.lineWidth = look.lip;
    c.stroke();
  } else {
    const down = expr === EXPR.frown ? -0.006 : 0.0;
    // upper and lower lip
    c.beginPath();
    c.moveTo(X(-0.027), Y(my + down));
    c.quadraticCurveTo(X(0), Y(my + 0.008), X(0.027), Y(my + down));
    c.quadraticCurveTo(X(0), Y(my - 0.01 - look.lip * 0.002), X(-0.027), Y(my + down));
    c.fill();
    c.beginPath();
    c.moveTo(X(-0.024), Y(my + down));
    c.quadraticCurveTo(X(0), Y(my + 0.001 + (expr === EXPR.frown ? 0.004 : -0.001)), X(0.024), Y(my + down));
    c.stroke();
  }
  c.restore();
}

export function proceduralFaceAtlas(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = CELL * FACE_COLS;
  cv.height = CELL * FACE_ROWS;
  const c = cv.getContext('2d')!;
  for (let r = 0; r < FACE_ROWS; r++)
    for (let e = 0; e < FACE_COLS; e++) {
      c.save();
      c.translate(e * CELL, r * CELL);
      c.beginPath();
      c.rect(2, 2, CELL - 4, CELL - 4);
      c.clip();
      paintFace(c, LOOKS[r], e);
      c.restore();
    }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Faces painted by the fal bake: art/faces/f{row}-{expr}.webp, square portraits cropped to the face.
 * Resolves to an atlas only when every cell is present; otherwise null and the painted layer stays.
 */
export async function bakedFaceAtlas(base = 'art/faces/'): Promise<{ tex: THREE.CanvasTexture; skin: THREE.Vector3 } | null> {
  const load = (src: string) => loadArtImage(src);
  const first = await load(`${base}f0-0`);
  if (!first) return null;
  const cv = document.createElement('canvas');
  cv.width = CELL * FACE_COLS * 2;
  cv.height = CELL * FACE_ROWS * 2;
  const c = cv.getContext('2d')!;
  const C = CELL * 2;
  const jobs: Promise<boolean>[] = [];
  for (let r = 0; r < FACE_ROWS; r++)
    for (let e = 0; e < FACE_COLS; e++)
      jobs.push(
        (r === 0 && e === 0 ? Promise.resolve(first) : load(`${base}f${r}-${e}`)).then((im) => {
          if (!im) return false;
          c.drawImage(im, e * C, r * C, C, C);
          return true;
        }),
      );
  const ok = await Promise.all(jobs);
  if (ok.some((x) => !x)) return null;
  // the bake paints every face on one pale clay skin; measure it on the cheeks so the
  // shader can keep each person's own skin tone and take only the features from the picture
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let r = 0; r < FACE_ROWS; r++)
    for (let e = 0; e < FACE_COLS; e++)
      for (const fx of [0.3, 0.7]) {
        const d = c.getImageData(Math.round((e + fx) * C) - 4, Math.round((r + 0.6) * C) - 4, 8, 8).data;
        for (let i = 0; i < d.length; i += 4) { sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
      }
  const lin = (v: number) => Math.pow(v / n / 255, 2.2);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, skin: new THREE.Vector3(lin(sr), lin(sg), lin(sb)) };
}

/**
 * Adds the face to a skin material on the heads: needs the instanced attribute `faceCell` (column, row).
 * mode 0 multiplies the painted layer over the skin; mode 1 lays a baked portrait over the face oval.
 */
export function faceMaterial(m: THREE.MeshPhysicalMaterial, atlas: THREE.Texture, lift: number) {
  const uniforms = { uFace: { value: atlas }, uFaceMode: { value: 0 }, uFaceSkin: { value: new THREE.Vector3(0.6, 0.5, 0.45) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 faceCell;
varying vec2 vFaceUv;
varying vec2 vFaceCell;
varying float vFaceW;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vFaceUv = vec2(position.x / ${FACE_W.toFixed(3)} + 0.5, position.y / ${FACE_H.toFixed(3)} + 0.5);
vFaceCell = faceCell;
vFaceW = smoothstep(0.02, 0.07, position.z);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uFace;
uniform float uFaceMode;
uniform vec3 uFaceSkin;
varying vec2 vFaceUv;
varying vec2 vFaceCell;
varying float vFaceW;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec2 fu = clamp(vFaceUv, 0.02, 0.98);
  vec2 tuv = vec2((vFaceCell.x + fu.x) / ${FACE_COLS.toFixed(1)}, (${(FACE_ROWS - 1).toFixed(1)} - vFaceCell.y + fu.y) / ${FACE_ROWS.toFixed(1)});
  vec4 fp = texture2D(uFace, tuv);
  if (uFaceMode < 0.5) {
    diffuseColor.rgb *= mix(vec3(1.0), fp.rgb, fp.a * vFaceW);
  } else {
    vec2 d = (vFaceUv - vec2(0.5, 0.46)) / vec2(0.46, 0.52);
    float oval = 1.0 - smoothstep(0.75, 1.0, length(d));
    vec3 detail = clamp(fp.rgb / max(uFaceSkin, vec3(0.02)), 0.0, 1.35);
    diffuseColor.rgb *= mix(vec3(1.0), detail, oval * vFaceW);
  }
}`,
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${lift.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'face' + lift;
  return uniforms;
}
