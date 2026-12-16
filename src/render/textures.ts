import * as THREE from 'three';
import { rng } from '../util';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return { c, g };
}

/** Dark stage boards: long planks, grain, scuffs and a little wax sheen in the roughness map. */
export function stageBoards() {
  const W = 1024,
    H = 1024;
  const { c, g } = canvas(W, H);
  const r = canvas(W, H);
  const R = rng(7);
  const planks = 8;
  const pw = W / planks;
  for (let p = 0; p < planks; p++) {
    const base = 28 + R() * 14;
    let y = -R() * 300;
    while (y < H) {
      const len = 260 + R() * 420;
      const hue = 18 + R() * 8;
      g.fillStyle = `hsl(${hue}, ${32 + R() * 10}%, ${base * 0.42 + R() * 3}%)`;
      g.fillRect(p * pw, y, pw, len);
      // grain lines
      for (let i = 0; i < 46; i++) {
        const x = p * pw + R() * pw;
        g.strokeStyle = `rgba(${10 + R() * 20},${6 + R() * 8},${4},${0.08 + R() * 0.14})`;
        g.lineWidth = 0.6 + R() * 1.6;
        g.beginPath();
        g.moveTo(x, y);
        let xx = x;
        for (let yy = y; yy < y + len; yy += 24) {
          xx += (R() - 0.5) * 2.2;
          g.lineTo(xx, yy);
        }
        g.stroke();
      }
      // butt joint
      g.fillStyle = 'rgba(0,0,0,0.75)';
      g.fillRect(p * pw, y + len - 2, pw, 3);
      // roughness: worn path is smoother
      r.g.fillStyle = `rgb(${150 + R() * 40},${150 + R() * 40},${150 + R() * 40})`;
      r.g.fillRect(p * pw, y, pw, len);
      y += len;
    }
    g.fillStyle = 'rgba(0,0,0,0.85)';
    g.fillRect(p * pw - 1, 0, 2.5, H);
  }
  // scuffs and tape marks
  for (let i = 0; i < 140; i++) {
    g.fillStyle = `rgba(${200 + R() * 55},${180 + R() * 50},${150},${R() * 0.035})`;
    g.beginPath();
    g.ellipse(R() * W, R() * H, 4 + R() * 40, 1 + R() * 6, R() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // a faded spike mark where the table stands
  g.fillStyle = 'rgba(220,210,180,0.18)';
  g.fillRect(W * 0.47, H * 0.48, 40, 6);
  g.fillRect(W * 0.53, H * 0.48, 40, 6);
  for (let i = 0; i < 4000; i++) {
    const v = 110 + R() * 90;
    r.g.fillStyle = `rgba(${v},${v},${v},0.25)`;
    r.g.fillRect(R() * W, R() * H, 2, 2 + R() * 6);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  const rough = new THREE.CanvasTexture(r.c);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  return { map, rough };
}

/** Soft radial gradient sprite used for glints, eye points, dust. */
export function radialSprite(size = 128, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const { c, g } = canvas(size, size);
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.25, inner.replace(/,\s*1\)$/, ',0.55)'));
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A playing card face. Suit and rank drawn crisp at 512px. */
export function cardFace(rank: string, suit: '♠' | '♥' | '♦' | '♣', back = false) {
  const { c, g } = canvas(360, 512);
  g.fillStyle = back ? '#7a1020' : '#f6f0e2';
  g.fillRect(0, 0, 360, 512);
  if (back) {
    g.strokeStyle = '#e8d6a8';
    g.lineWidth = 6;
    g.strokeRect(18, 18, 324, 476);
    g.lineWidth = 1.2;
    for (let i = -512; i < 512; i += 14) {
      g.beginPath();
      g.moveTo(30 + i, 30);
      g.lineTo(30 + i + 452, 482);
      g.stroke();
      g.beginPath();
      g.moveTo(330 - i, 30);
      g.lineTo(330 - i - 452, 482);
      g.stroke();
    }
  } else {
    const red = suit === '♥' || suit === '♦';
    g.fillStyle = red ? '#b0182a' : '#141414';
    g.font = '600 74px "Bodoni Moda Variable", Didot, serif';
    g.textAlign = 'center';
    g.fillText(rank, 52, 86);
    g.font = '64px Georgia, serif';
    g.fillText(suit, 52, 146);
    g.font = '220px Georgia, serif';
    g.fillText(suit, 180, 330);
    g.save();
    g.translate(360, 512);
    g.rotate(Math.PI);
    g.font = '600 74px "Bodoni Moda Variable", Didot, serif';
    g.fillText(rank, 52, 86);
    g.font = '64px Georgia, serif';
    g.fillText(suit, 52, 146);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Newsprint for the torn and restored paper. */
export function newsprint() {
  const { c, g } = canvas(512, 512);
  const R = rng(3);
  g.fillStyle = '#dcd4c2';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#1a1a1a';
  g.font = '700 44px Georgia, serif';
  g.fillText('THE EVENING STAR', 36, 64);
  g.fillRect(30, 78, 452, 3);
  g.font = '700 22px Georgia, serif';
  g.fillText('MYSTERY AT THE PALACE THEATRE', 36, 112);
  for (let col = 0; col < 3; col++) {
    for (let line = 0; line < 30; line++) {
      const w = 120 + R() * 25;
      g.fillStyle = `rgba(20,20,20,${0.45 + R() * 0.3})`;
      g.fillRect(36 + col * 152, 132 + line * 12, w, 5);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Gold leaf noise for trims and the coin rim. */
export function brushedNoise(size = 256, seed = 1) {
  const { c, g } = canvas(size, size);
  const R = rng(seed);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    let row = R() * 40;
    for (let x = 0; x < size; x++) {
      row += (R() - 0.5) * 18;
      row *= 0.96;
      const v = 160 + row + (R() - 0.5) * 30;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** theatre wallpaper: a damask lattice in two reds, tiling */
export function damask(base = '#3a0c10', ink = 'rgba(255,150,120,0.10)', gilt = 'rgba(230,180,100,0.16)') {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  c.fillStyle = base;
  c.fillRect(0, 0, S, S);
  const motif = (cx: number, cy: number) => {
    c.save();
    c.translate(cx, cy);
    c.fillStyle = ink;
    for (let k = 0; k < 2; k++) {
      c.save();
      c.scale(k ? -1 : 1, 1);
      c.beginPath();
      c.moveTo(0, -56);
      c.bezierCurveTo(30, -40, 34, -8, 10, 0);
      c.bezierCurveTo(34, 8, 30, 40, 0, 56);
      c.bezierCurveTo(14, 30, 12, 12, 0, 6);
      c.bezierCurveTo(12, -12, 14, -30, 0, -56);
      c.fill();
      c.beginPath();
      c.ellipse(22, -26, 6, 12, 0.6, 0, Math.PI * 2);
      c.ellipse(22, 26, 6, 12, -0.6, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.fillStyle = gilt;
    c.beginPath();
    c.arc(0, 0, 5, 0, Math.PI * 2);
    c.fill();
    c.restore();
  };
  for (const [x, y] of [[0, 0], [S, 0], [0, S], [S, S], [S / 2, S / 2]]) motif(x, y);
  c.strokeStyle = gilt;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(S / 2, 0);
  c.lineTo(S, S / 2);
  c.lineTo(S / 2, S);
  c.lineTo(0, S / 2);
  c.closePath();
  c.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * A tangent space normal map for woven cloth: a fine twill of over and under threads with a
 * little slub, so gloves, sleeves and velvet catch light like fabric instead of plastic.
 */
export function weave(size = 256, threads = 48, seed = 3, pile = 0) {
  const R = rng(seed);
  const h = new Float32Array(size * size);
  const slubX = Array.from({ length: threads }, () => 0.75 + R() * 0.5);
  const slubY = Array.from({ length: threads }, () => 0.75 + R() * 0.5);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * threads;
      const v = (y / size) * threads;
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      const fu = u - iu;
      const fv = v - iv;
      // twill: the warp floats over two wefts, stepping one each row
      const over = ((iu + iv) % 4) < 2;
      const warp = Math.sin(fu * Math.PI) * slubX[iu % threads];
      const weft = Math.sin(fv * Math.PI) * slubY[iv % threads];
      let hv = over ? 0.6 * warp + 0.25 * weft : 0.25 * warp + 0.6 * weft;
      if (pile) hv = hv * (1 - pile) + R() * pile;
      h[y * size + x] = hv;
    }
  }
  const { c, g } = canvas(size, size);
  const img = g.createImageData(size, size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** A phone held up to film, seen from the stage: its back, a camera bump, the torch on and a screen glow round the edge. */
export function phoneScreen() {
  const { c, g } = canvas(96, 180);
  const edge = g.createLinearGradient(0, 0, 96, 180);
  edge.addColorStop(0, '#9fb8ff');
  edge.addColorStop(1, '#6d86d8');
  g.fillStyle = edge;
  g.fillRect(0, 0, 96, 180);
  const back = g.createLinearGradient(0, 0, 96, 180);
  back.addColorStop(0, '#2a2b30');
  back.addColorStop(1, '#121216');
  g.fillStyle = back;
  g.beginPath();
  g.roundRect(4, 4, 88, 172, 12);
  g.fill();
  g.fillStyle = '#0a0a0c';
  g.beginPath();
  g.roundRect(10, 10, 40, 44, 10);
  g.fill();
  for (const [cx, cy] of [[22, 22], [22, 42], [38, 32]]) {
    g.fillStyle = '#1c1f2a';
    g.beginPath();
    g.arc(cx, cy, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#05060a';
    g.beginPath();
    g.arc(cx, cy, 4, 0, Math.PI * 2);
    g.fill();
  }
  const torch = g.createRadialGradient(40, 16, 0, 40, 16, 9);
  torch.addColorStop(0, '#ffffff');
  torch.addColorStop(0.4, '#fff4dc');
  torch.addColorStop(1, 'rgba(255,240,210,0)');
  g.fillStyle = torch;
  g.fillRect(28, 4, 24, 24);
  g.fillStyle = 'rgba(255,255,255,0.08)';
  g.beginPath();
  g.arc(48, 110, 12, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
