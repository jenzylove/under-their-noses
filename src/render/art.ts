import * as THREE from 'three';

/**
 * Optional baked art. `npm run bake:art` (scripts/bake-art.mjs) can paint files
 * into public/art/ with fal; the game draws everything itself without them and
 * only swaps a baked file in when it is there. Each name is tried as .webp,
 * .jpg then .png, so the bake can keep whatever format the model returns.
 */
const EXTS = ['webp', 'jpg', 'png'];

export function loadArtImage(name: string): Promise<HTMLImageElement | null> {
  const tryAt = (i: number): Promise<HTMLImageElement | null> =>
    i >= EXTS.length
      ? Promise.resolve(null)
      : new Promise((res) => {
          const im = new Image();
          im.onload = () => res(im);
          im.onerror = () => res(tryAt(i + 1));
          im.src = `${name}.${EXTS[i]}`;
        });
  return tryAt(0);
}

/** a tiling colour texture from public/art/, or null when it was never baked */
export async function optionalArtTexture(name: string, repeat?: [number, number]): Promise<THREE.Texture | null> {
  const im = await loadArtImage(name);
  if (!im) return null;
  const t = new THREE.Texture(im);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.needsUpdate = true;
  return t;
}

/** the average linear brightness of a baked picture, so a multiply keeps colours where they were */
export function meanLinear(t: THREE.Texture): number {
  const im = t.image as HTMLImageElement;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const c = cv.getContext('2d')!;
  c.drawImage(im, 0, 0, 32, 32);
  const d = c.getImageData(0, 0, 32, 32).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += Math.pow((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255, 2.2);
  return Math.max(0.02, sum / (d.length / 4));
}
