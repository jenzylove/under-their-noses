import * as THREE from 'three';
import type { PropKind } from './Props';

/**
 * Optional sculpted props, baked offline by scripts/bake-props.mjs (Meshy).
 * The game ships with hand-built props; when public/props/manifest.json lists
 * a model for a kind, that model is fitted over the hand-built one's size.
 * Only rigid props are swapped, so nothing that opens or tears changes.
 */
export const MODEL_KINDS: PropKind[] = ['cup', 'lemon', 'wand', 'knife', 'bullet'];

const models = new Map<PropKind, THREE.Object3D>();

export async function loadPropModels(base: string) {
  try {
    const res = await fetch(base + 'manifest.json');
    if (!res.ok) return;
    const list: { kind: PropKind; file: string }[] = await res.json();
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    await Promise.all(
      list
        .filter((e) => MODEL_KINDS.includes(e.kind))
        .map(async (e) => {
          try {
            const gltf = await loader.loadAsync(base + e.file);
            models.set(e.kind, gltf.scene);
          } catch {
            /* a bad file just keeps the hand-built prop */
          }
        }),
    );
  } catch {
    /* no baked props */
  }
}

const AX = ['x', 'y', 'z'] as const;
function longest(v: THREE.Vector3) {
  return v.x >= v.y && v.x >= v.z ? 0 : v.y >= v.z ? 1 : 2;
}

/** the baked model for a kind, sized and centred to sit where the built prop sits */
export function fittedModel(kind: PropKind, built: THREE.Object3D): THREE.Object3D | null {
  const src = models.get(kind);
  if (!src) return null;
  const want = new THREE.Box3().setFromObject(built);
  const wantSize = want.getSize(new THREE.Vector3());
  const wantMid = want.getCenter(new THREE.Vector3());
  const m = src.clone(true);
  // turn the model's long axis onto the built prop's long axis
  const have = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
  const a = longest(have);
  const b = longest(wantSize);
  if (a !== b) {
    const from = new THREE.Vector3();
    from[AX[a]] = 1;
    const to = new THREE.Vector3();
    to[AX[b]] = 1;
    m.quaternion.setFromUnitVectors(from, to);
  }
  m.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m);
  const size = box.getSize(new THREE.Vector3());
  const s = Math.max(wantSize.x, wantSize.y, wantSize.z) / Math.max(size.x, size.y, size.z, 1e-6);
  m.scale.setScalar(s);
  m.updateMatrixWorld(true);
  const mid = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
  m.position.add(wantMid.sub(mid));
  const g = new THREE.Group();
  g.add(m);
  return g;
}

/** for the bake script's check and tests: set a kind's model directly */
export function setPropModel(kind: PropKind, model: THREE.Object3D) {
  models.set(kind, model);
}
