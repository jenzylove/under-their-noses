import * as THREE from 'three';
import { GazeSim, CONE_HALF, SPOT_MAX } from '../sim/Gaze';
import { TABLE_POS, TABLE_TOP } from './Theatre';
import { TYPE_COLOR, HOT } from './Audience';
import { DEG } from '../util';

/**
 * Where the house is looking, painted on the table.
 * For every pixel of the table top the shader runs the same cone test the game uses to catch you:
 * inside someone's cone the cloth is lit in their colour, outside every cone it falls dark.
 * The dark is where the secret hand can work.
 */
const MAX = 512;
const W = 1.2;
const D = 0.66;

export class GazeLight {
  mesh: THREE.Mesh;
  private data: Float32Array;
  private tex: THREE.DataTexture;
  private mat: THREE.ShaderMaterial;
  private glow: THREE.Sprite;
  private glowMat: THREE.SpriteMaterial;
  private seenGlow = 0;
  /** 0..1, follows the audience beams (curtain, replays) */
  master = 1;
  /** a person to leave out (the seat a replay camera sits in) */
  hidden = -1;

  constructor(private sim: GazeSim) {
    this.data = new Float32Array(MAX * 3 * 4);
    this.tex = new THREE.DataTexture(this.data, MAX, 3, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.needsUpdate = true;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
      uniforms: { uData: { value: this.tex }, uCount: { value: 0 }, uMaster: { value: 1 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec3 vW; varying vec2 vUv;
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.);
          vW = w.xyz; vUv = uv;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uData; uniform int uCount; uniform float uMaster; uniform float uTime;
        varying vec3 vW; varying vec2 vUv;
        void main(){
          vec3 light = vec3(0.);
          float seen = 0.;
          float rim = 0.;
          float sum = 0.;
          for (int i = 0; i < ${MAX}; i++) {
            if (i >= uCount) break;
            vec4 a = texelFetch(uData, ivec2(i, 0), 0); // eye, tan(half)
            vec4 b = texelFetch(uData, ivec2(i, 1), 0); // dir, cap
            vec4 c = texelFetch(uData, ivec2(i, 2), 0); // colour, strength
            if (c.a < 0.001) continue;
            vec3 r = vW - a.xyz;
            float along = dot(r, b.xyz);
            if (along <= 0.) continue;
            float off = sqrt(max(0., dot(r, r) - along * along));
            float lim = min(a.w * along, b.w);
            float x = off / lim;
            if (x > 1.25) continue;
            float inside = 1. - smoothstep(0.82, 1.0, x);
            float wgt = c.a * inside * (0.35 + 0.65 * (1. - x * x));
            light += c.rgb * wgt;
            sum += wgt;
            seen = max(seen, inside * c.a);
            rim += smoothstep(0.06, 0.0, abs(x - 0.95)) * c.a;
          }
          // a crowd glows warmer and brighter, but never blows out
          vec3 hue = sum > 0.0001 ? light / sum : vec3(0.);
          float amt = 1. - exp(-sum * 0.55);
          // soft edges of the whole cloth
          vec2 e = smoothstep(vec2(0.0), vec2(0.06), vUv) * smoothstep(vec2(0.0), vec2(0.06), 1. - vUv);
          float edge = e.x * e.y;
          float dark = 0.72 * (1. - clamp(seen, 0., 1.)) * edge * uMaster;
          vec3 col = (hue * amt * 0.32 + hue * min(rim, 2.0) * 0.09) * edge * uMaster;
          gl_FragColor = vec4(col, dark);
        }`,
    });
    const geo = new THREE.PlaneGeometry(W, D);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(TABLE_POS.x, TABLE_TOP + 0.011, TABLE_POS.z);
    this.mesh.renderOrder = 9;
    this.mesh.frustumCulled = false;

    // the secret hand burns red while eyes are on it
    this.glowMat = new THREE.SpriteMaterial({ map: radial(), color: 0xff2a1a, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false });
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.scale.setScalar(0.22);
    this.glow.renderOrder = 12;
  }

  attach(parent: THREE.Object3D) {
    parent.add(this.mesh, this.glow);
  }

  update(dt: number, secretHand: THREE.Vector3 | null) {
    const sim = this.sim;
    const n = Math.min(sim.size ?? sim.people.length, MAX);
    const d = this.data;
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const p = sim.people[i];
      const half = p.type === 'camera' || p.type === 'filmer' ? 6 * DEG : CONE_HALF;
      const cap = (p.type === 'camera' ? 0.28 : p.type === 'filmer' ? 0.36 : SPOT_MAX) * (p.type === 'camera' ? 1 : sim.dim);
      const o0 = i * 4;
      const o1 = (MAX + i) * 4;
      const o2 = (MAX * 2 + i) * 4;
      d[o0] = p.eye.x;
      d[o0 + 1] = p.eye.y;
      d[o0 + 2] = p.eye.z;
      d[o0 + 3] = Math.tan(half);
      d[o1] = p.dir.x;
      d[o1 + 1] = p.dir.y;
      d[o1 + 2] = p.dir.z;
      d[o1 + 3] = cap;
      col.copy(TYPE_COLOR[p.type]).lerp(HOT, p.heat);
      d[o2] = col.r;
      d[o2 + 1] = col.g;
      d[o2 + 2] = col.b;
      d[o2 + 3] = i === this.hidden ? 0 : 1;
    }
    this.tex.needsUpdate = true;
    this.mat.uniforms.uCount.value = n;
    this.mat.uniforms.uMaster.value = this.master;
    this.mat.uniforms.uTime.value += dt;

    const target = secretHand && sim.seeing > 0 ? Math.min(1, 0.45 + sim.seeing * 0.2) : 0;
    this.seenGlow += (target - this.seenGlow) * (1 - Math.exp(-14 * dt));
    if (secretHand) this.glow.position.copy(secretHand);
    this.glowMat.opacity = this.seenGlow * this.master;
    this.glow.visible = this.seenGlow > 0.01;
  }
}

function radial() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
