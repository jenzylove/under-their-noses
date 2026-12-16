import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * The sculpted audience, baked offline (scripts/bake-people.mjs with fal, then
 * scripts/blender/prep.py): each person is a waist up bust whose head is its own
 * part, turning about the neck. The game draws them instanced, one batch per
 * person, and falls back to the built crowd when the files are missing.
 */
export interface PersonModel {
  id: string;
  body: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  bodyMat: THREE.Material;
  headMat: THREE.Material;
  /** the neck, in the bust's own space (metres, face toward +Z) */
  neck: THREE.Vector3;
  /** the eyes, relative to the neck */
  eye: THREE.Vector3;
  /** metres from the neck up to the eyes: how big this bust's head is */
  eyeUp: number;
  /** the far rows: the same person with fewer triangles, same texture */
  loBody: THREE.BufferGeometry;
  loHead: THREE.BufferGeometry;
  /** the bottom of the body and the middle of the hips, in bust space */
  hip: THREE.Vector3;
}

/** who each sculpted person is, so a voice lands on a face that fits it */
export const CAST: Record<string, { woman?: boolean; kid?: boolean; old?: boolean }> = {
  boy: { kid: true }, girl: { kid: true, woman: true }, redhead: { kid: true, woman: true },
  cloche: { woman: true }, dowager: { woman: true, old: true }, emerald: { woman: true }, flower: { woman: true }, mustard: { woman: true },
  elder: { old: true }, tweed: { old: true }, linen: {}, navy: {}, sceptic: {}, student: {},
};

let loaded: PersonModel[] | null = null;
export const peopleModels = () => loaded;

/** a little light of their own, so faces read in a dark house */
function lift(m: THREE.MeshStandardMaterial, k: number) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${k.toFixed(3)};`);
  };
  m.customProgramCacheKey = () => 'plift' + k;
  m.metalness = 0;
  m.roughness = 0.75;
  m.metalnessMap = null;
  m.roughnessMap = null;
  return m;
}

export async function loadPeople(base: string) {
  try {
    const res = await fetch(base + 'manifest.json');
    if (!res.ok) return;
    const list: { id: string; file: string; eye: number }[] = await res.json();
    const loader = new GLTFLoader();
    const out: PersonModel[] = [];
    await Promise.all(
      list.map(async (e) => {
        try {
          const g = await loader.loadAsync(base + e.file);
          g.scene.updateMatrixWorld(true);
          let body: THREE.Mesh | null = null;
          let head: THREE.Mesh | null = null;
          g.scene.traverse((o) => {
            if (!(o as THREE.Mesh).isMesh) return;
            // a node named body or head, or a mesh inside it
            const name = (o.name + ' ' + (o.parent?.name ?? '')).toLowerCase();
            if (name.includes('head')) head = o as THREE.Mesh;
            else if (name.includes('body')) body = o as THREE.Mesh;
          });
          if (!body || !head) return;
          const b = body as THREE.Mesh;
          const h = head as THREE.Mesh;
          // body in bust space; head in neck space
          const bg = b.geometry.clone().applyMatrix4(b.matrixWorld);
          const neck = new THREE.Vector3().setFromMatrixPosition(h.matrixWorld);
          const hg = h.geometry.clone().applyMatrix4(new THREE.Matrix4().extractRotation(h.matrixWorld));
          hg.computeBoundingBox();
          const front = hg.boundingBox!.max.z;
          const eye = new THREE.Vector3(0, e.eye, front - 0.02);
          bg.computeBoundingBox();
          const bb = bg.boundingBox!;
          const hip = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.min.y, bb.min.z + (bb.max.z - bb.min.z) * 0.35);
          // the far copy, moved into the near copy's neck space
          let loBody = bg;
          let loHead = hg;
          try {
            const lo = await loader.loadAsync(base + e.file.replace(/\.glb$/, '-lo.glb'));
            lo.scene.updateMatrixWorld(true);
            lo.scene.traverse((o) => {
              if (!(o as THREE.Mesh).isMesh) return;
              const name = (o.name + ' ' + (o.parent?.name ?? '')).toLowerCase();
              const g = (o as THREE.Mesh).geometry.clone().applyMatrix4(o.matrixWorld);
              if (name.includes('head')) loHead = g.translate(-neck.x, -neck.y, -neck.z);
              else if (name.includes('body')) loBody = g;
            });
          } catch {
            /* no far copy: the near one does both */
          }
          out.push({
            id: e.id,
            body: bg,
            head: hg,
            bodyMat: lift(b.material as THREE.MeshStandardMaterial, 0.07),
            headMat: lift(h.material as THREE.MeshStandardMaterial, 0.11),
            neck,
            eye,
            eyeUp: e.eye,
            loBody,
            loHead,
            hip,
          });
        } catch {
          /* one bad file just leaves that person out */
        }
      }),
    );
    out.sort((a, b) => a.id.localeCompare(b.id));
    if (out.length) loaded = out;
  } catch {
    /* no baked people: the built crowd stays */
  }
}
