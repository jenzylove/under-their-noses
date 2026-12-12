import * as THREE from 'three';

/**
 * What the house wears. One atlas, six outfits across, painted as masks over the body's front:
 * red = shirt or blouse, green = skin, blue = seams, lapels, buttons and knit (darkens).
 * The instance color is the garment; the shirt and skin colors ride on per-instance attributes.
 */
export const OUTFITS = { suitTie: 0, suitOpen: 1, sweater: 2, dress: 3, cardigan: 4, turtleneck: 5 } as const;
export const OUTFIT_COUNT = 6;
const CW = 128;
const CH = 256;
// body space covered by the atlas
const UX = 0.44;
const Y0 = -0.9;
const YH = 0.78;

export function outfitAtlas(): THREE.CanvasTexture {
  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = CW * OUTFIT_COUNT;
    cv.height = CH;
    const c = cv.getContext('2d')!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, cv.width, cv.height);
    c.fillStyle = '#fff';
    c.strokeStyle = '#fff';
    c.lineCap = 'round';
    c.lineJoin = 'round';
    return { cv, c };
  };
  const R = make();
  const G = make();
  const B = make();
  for (let k = 0; k < OUTFIT_COUNT; k++) {
    const ox = k * CW;
    const X = (x: number) => ox + (x / UX + 0.5) * CW;
    const Y = (y: number) => (1 - (y - Y0) / YH) * CH;
    const poly = (c: CanvasRenderingContext2D, pts: [number, number][], a = 1) => {
      c.globalAlpha = a;
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
      c.closePath();
      c.fill();
      c.globalAlpha = 1;
    };
    const line = (c: CanvasRenderingContext2D, pts: [number, number][], w: number, a = 1) => {
      c.globalAlpha = a;
      c.lineWidth = w;
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
      c.stroke();
      c.globalAlpha = 1;
    };
    const dot = (c: CanvasRenderingContext2D, x: number, y: number, r: number, a = 1) => {
      c.globalAlpha = a;
      c.beginPath();
      c.arc(X(x), Y(y), r, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = 1;
    };
    const neck = () => poly(G.c, [[-0.06, -0.1], [0.06, -0.1], [0.06, -0.168], [-0.06, -0.168]]);
    const lapels = (open: number) => {
      for (const s of [-1, 1]) {
        // lapel edge with a notch, then the roll line down to the button
        line(B.c, [[s * open, -0.15], [s * 0.095, -0.2], [s * 0.078, -0.235], [s * 0.1, -0.25], [s * 0.012, -0.5]], 2.4, 0.75);
        line(B.c, [[s * 0.13, -0.17], [s * 0.1, -0.25]], 1.6, 0.4);
      }
      line(B.c, [[0, -0.5], [0.006, -0.86]], 2, 0.5);
      dot(B.c, 0.012, -0.54, 2.6, 0.9);
      dot(B.c, 0.012, -0.64, 2.6, 0.9);
      // breast pocket
      line(B.c, [[-0.13, -0.36], [-0.07, -0.355]], 1.6, 0.5);
    };
    switch (k) {
      case OUTFITS.suitTie:
        neck();
        poly(R.c, [[-0.062, -0.15], [0.062, -0.15], [0.008, -0.5], [-0.008, -0.5]]);
        lapels(0.062);
        // collar points and the tie
        poly(B.c, [[-0.014, -0.17], [0.014, -0.17], [0.02, -0.44], [0, -0.48], [-0.02, -0.44]], 0.85);
        poly(B.c, [[-0.016, -0.155], [0.016, -0.155], [0.012, -0.18], [-0.012, -0.18]], 0.95);
        line(B.c, [[-0.05, -0.155], [-0.018, -0.2]], 1.4, 0.5);
        line(B.c, [[0.05, -0.155], [0.018, -0.2]], 1.4, 0.5);
        break;
      case OUTFITS.suitOpen:
        neck();
        poly(R.c, [[-0.072, -0.15], [0.072, -0.15], [0.008, -0.5], [-0.008, -0.5]]);
        poly(G.c, [[-0.032, -0.15], [0.032, -0.15], [0, -0.27]]);
        line(B.c, [[-0.032, -0.15], [0, -0.27], [0.032, -0.15]], 1.6, 0.5);
        lapels(0.072);
        break;
      case OUTFITS.sweater:
        neck();
        line(B.c, [[-0.075, -0.155], [-0.04, -0.19], [0, -0.198], [0.04, -0.19], [0.075, -0.155]], 5, 0.4);
        for (const x of [-0.13, -0.065, 0, 0.065, 0.13]) line(B.c, [[x, -0.24], [x, -0.84]], 1.4, 0.18);
        line(B.c, [[-0.2, -0.8], [0.2, -0.8]], 4, 0.35);
        break;
      case OUTFITS.dress: {
        neck();
        G.c.beginPath();
        G.c.ellipse(X(0), Y(-0.16), (0.085 / UX) * CW, (0.075 / YH) * CH, 0, 0, Math.PI);
        G.c.fill();
        B.c.globalAlpha = 0.5;
        B.c.lineWidth = 2;
        B.c.beginPath();
        B.c.ellipse(X(0), Y(-0.16), (0.085 / UX) * CW, (0.075 / YH) * CH, 0, 0, Math.PI);
        B.c.stroke();
        B.c.globalAlpha = 1;
        // gathered waist and soft folds
        line(B.c, [[-0.19, -0.6], [0, -0.62], [0.19, -0.6]], 2.4, 0.45);
        for (const x of [-0.1, -0.03, 0.04, 0.11]) line(B.c, [[x, -0.63], [x * 1.25, -0.86]], 1.4, 0.25);
        break;
      }
      case OUTFITS.cardigan:
        neck();
        poly(R.c, [[-0.06, -0.15], [0.06, -0.15], [0.042, -0.3], [0.042, -0.88], [-0.042, -0.88], [-0.042, -0.3]]);
        poly(G.c, [[-0.03, -0.15], [0.03, -0.15], [0, -0.22]]);
        for (const s of [-1, 1]) line(B.c, [[s * 0.06, -0.15], [s * 0.042, -0.3], [s * 0.042, -0.88]], 2.4, 0.65);
        for (let i = 0; i < 5; i++) dot(B.c, -0.05, -0.34 - i * 0.1, 2.2, 0.85);
        break;
      case OUTFITS.turtleneck:
        for (let i = 0; i < 4; i++) line(B.c, [[-0.06, -0.12 - i * 0.012], [0.06, -0.12 - i * 0.012]], 1, 0.35);
        line(B.c, [[-0.07, -0.17], [0, -0.18], [0.07, -0.17]], 2.5, 0.35);
        break;
    }
  }
  // pack the three masks into one RGB image
  const out = document.createElement('canvas');
  out.width = CW * OUTFIT_COUNT;
  out.height = CH;
  const oc = out.getContext('2d')!;
  const img = oc.createImageData(out.width, out.height);
  const r = R.c.getImageData(0, 0, out.width, out.height).data;
  const g = G.c.getImageData(0, 0, out.width, out.height).data;
  const b = B.c.getImageData(0, 0, out.width, out.height).data;
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = r[i];
    img.data[i + 1] = g[i];
    img.data[i + 2] = b[i];
    img.data[i + 3] = 255;
  }
  oc.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(out);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** cloth for the bodies: needs `outfit` (cell, shirt rgb) and `skinTone` (rgb) instanced attributes */
export function outfitMaterial(m: THREE.MeshStandardMaterial, atlas: THREE.Texture, lift: number, fabric?: THREE.Texture) {
  const uniforms = { uOutfit: { value: atlas }, uFabric: { value: fabric ?? null }, uUseFabric: { value: fabric ? 1 : 0 }, uFabricGain: { value: 1.6 } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 outfit;
attribute vec3 skinTone;
varying vec2 vOU;
varying float vOCell;
varying vec3 vShirt;
varying vec3 vSkin;
varying float vOW;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vOU = vec2(position.x / ${UX.toFixed(3)} + 0.5, (position.y - (${Y0.toFixed(3)})) / ${YH.toFixed(3)});
vOCell = outfit.x;
vShirt = outfit.yzw;
vSkin = skinTone;
vOW = max(smoothstep(0.0, 0.06, position.z), step(-0.17, position.y) * step(abs(position.x), 0.07));`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uOutfit;
uniform sampler2D uFabric;
uniform float uFabricGain;
uniform float uUseFabric;
varying vec2 vOU;
varying float vOCell;
varying vec3 vShirt;
varying vec3 vSkin;
varying float vOW;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 ou = vec2((vOCell + clamp(vOU.x, 0.01, 0.99)) / ${OUTFIT_COUNT.toFixed(1)}, clamp(vOU.y, 0.0, 1.0));
  vec3 o = texture2D(uOutfit, ou).rgb * vOW;
  if (uUseFabric > 0.5) diffuseColor.rgb *= texture2D(uFabric, vOU * vec2(2.0, 3.0)).rgb * uFabricGain;
  diffuseColor.rgb = mix(diffuseColor.rgb, vShirt, o.r);
  diffuseColor.rgb = mix(diffuseColor.rgb, vSkin, o.g);
  diffuseColor.rgb *= 1.0 - o.b * 0.7;
}`,
      )
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${lift.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'outfit' + lift;
  return uniforms;
}
