import * as THREE from 'three';
import { clamp, smooth } from '../util';

export function velvet(color = 0x6a0a14, sheen = 0xff3b4c) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.92,
    metalness: 0,
    sheen: 1,
    sheenColor: new THREE.Color(sheen),
    sheenRoughness: 0.42,
    side: THREE.DoubleSide,
  });
}

/**
 * A pleated velvet drape. Vertices are rebuilt from a "gather" amount so the
 * folds bunch up as the drape opens, like a real traveller curtain.
 */
export class Drape {
  mesh: THREE.Mesh;
  private geo: THREE.PlaneGeometry;
  private base: Float32Array;
  constructor(
    public width: number,
    public height: number,
    public folds: number,
    public depth: number,
    material: THREE.Material,
    private anchor: 'left' | 'right' | 'center' = 'center',
  ) {
    this.geo = new THREE.PlaneGeometry(width, height, Math.max(24, folds * 10), 14);
    this.base = (this.geo.attributes.position.array as Float32Array).slice();
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.setGather(0, 0);
  }

  /** gather 0 = fully spread, 1 = bunched to its anchor. sway animates gently. */
  setGather(gather: number, t: number) {
    const pos = this.geo.attributes.position.array as Float32Array;
    const hw = this.width / 2;
    const g = clamp(gather, 0, 0.88);
    for (let i = 0; i < pos.length; i += 3) {
      const bx = this.base[i];
      const by = this.base[i + 1];
      const u = (bx + hw) / this.width; // 0..1 across
      const v = (by + this.height / 2) / this.height; // 0..1 bottom->top
      // pull toward anchor, more at the bottom edge (tie-back feel) and less at the top track
      let x = bx;
      const pull = g * (0.75 + 0.25 * (1 - v));
      if (this.anchor === 'left') x = -hw + (bx + hw) * (1 - pull);
      else if (this.anchor === 'right') x = hw - (hw - bx) * (1 - pull);
      // pleats get deeper as they gather
      const freq = this.folds * Math.PI * 2;
      const ph = u * freq;
      const amp = this.depth * (1 + g * 2.2) * (0.85 + 0.15 * Math.sin(u * 17.0));
      let z = Math.sin(ph) * amp + Math.sin(ph * 2.13 + 1.3) * amp * 0.18;
      // slight belly and sway near the bottom hem
      z += Math.sin(t * 0.7 + u * 6) * 0.012 * (1 - v) + (1 - v) * (1 - v) * 0.03 * g;
      pos[i] = x;
      pos[i + 1] = by;
      pos[i + 2] = z;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

/** The house curtain: two halves that part from the centre. */
export class HouseCurtain {
  group = new THREE.Group();
  left: Drape;
  right: Drape;
  open = 0;
  target = 0;
  constructor(width: number, height: number, mat: THREE.Material) {
    const hw = width / 2;
    this.left = new Drape(hw + 0.1, height, 11, 0.07, mat, 'left');
    this.right = new Drape(hw + 0.1, height, 11, 0.07, mat, 'right');
    this.left.mesh.position.set(-hw / 2, height / 2, 0);
    this.right.mesh.position.set(hw / 2, height / 2, 0.03);
    this.group.add(this.left.mesh, this.right.mesh);
  }
  update(dt: number, t: number) {
    const speed = this.target > this.open ? 0.32 : 0.6;
    this.open += clamp(this.target - this.open, -speed * dt, speed * dt);
    const e = smooth(this.open);
    this.left.setGather(e, t);
    this.right.setGather(e, t + 1.7);
    this.group.visible = e < 0.995;
  }
}
