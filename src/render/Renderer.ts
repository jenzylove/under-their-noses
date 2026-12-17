import * as THREE from 'three';
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  BloomEffect,
  VignetteEffect,
  NoiseEffect,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  BlendFunction,
} from 'postprocessing';

export type Quality = 'high' | 'medium' | 'low';

export class Renderer {
  renderer: THREE.WebGLRenderer;
  composer: EffectComposer;
  renderPass: RenderPass;
  bloom: BloomEffect;
  vignette: VignetteEffect;
  private quality: Quality = 'high';
  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.UnsignedByteType });
    this.renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    this.composer.addPass(this.renderPass);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.74, luminanceSmoothing: 0.2, intensity: 1.35, radius: 0.72 });
    this.vignette = new VignetteEffect({ offset: 0.28, darkness: 0.78 });
    const noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    noise.blendMode.opacity.value = 0.11;
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const smaa = new SMAAEffect();
    // two full screen passes, 8 bit buffers: the post stack was half the frame at 1080p on a laptop GPU
    this.composer.addPass(new EffectPass(undefined as unknown as THREE.Camera, this.bloom, tone, this.vignette));
    this.composer.addPass(new EffectPass(undefined as unknown as THREE.Camera, smaa, noise));
    this.setQuality(pickQuality());
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.renderer.setPixelRatio(this.ratioFor(q));
    // shadows stay on at every quality: switching them off rebuilds every shader, and the crowd's
    // custom shaders did not survive that mid-show. Low quality refreshes them rarely instead.
    this.renderer.shadowMap.enabled = true;
    this.bloom.resolution.scale = q === 'low' ? 0.5 : 1;
    this.resize();
  }
  /** a pixel budget per quality, so a big window costs the same as a laptop one */
  private ratioFor(q: Quality) {
    // ?film: the trailer recorder draws every pixel, whatever it costs
    if (location.search.includes('film')) return window.devicePixelRatio || 1;
    const budget = q === 'high' ? 1.6e6 : q === 'medium' ? 1.1e6 : 0.7e6;
    const px = Math.max(1, window.innerWidth * window.innerHeight);
    return Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.5 : 1, Math.sqrt(budget / px));
  }
  get q() {
    return this.quality;
  }

  resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.renderer.setPixelRatio(this.ratioFor(this.quality));
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h, false);
  }

  /** a live picture for an in-world screen: no post, no shadow refresh */
  renderTo(target: THREE.WebGLRenderTarget, scene: THREE.Scene, camera: THREE.Camera, hide: THREE.Object3D[]) {
    const r = this.renderer;
    const auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    for (const h of hide) h.visible = false;
    r.setRenderTarget(target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    for (const h of hide) h.visible = true;
    r.shadowMap.autoUpdate = auto;
  }

  /** a second, plain view drawn into a box on top of the frame (CSS pixels) */
  renderInset(scene: THREE.Scene, camera: THREE.PerspectiveCamera, box: { left: number; top: number; width: number; height: number }) {
    const r = this.renderer;
    const H = window.innerHeight;
    const aspect = camera.aspect;
    camera.aspect = box.width / box.height;
    camera.updateProjectionMatrix();
    const auto = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setScissorTest(true);
    r.setScissor(box.left, H - box.top - box.height, box.width, box.height);
    r.setViewport(box.left, H - box.top - box.height, box.width, box.height);
    r.autoClear = false;
    r.clearDepth();
    r.render(scene, camera);
    r.autoClear = true;
    r.setScissorTest(false);
    r.setViewport(0, 0, window.innerWidth, H);
    r.shadowMap.autoUpdate = auto;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  private tick = 0;
  render(scene: THREE.Scene, camera: THREE.Camera, dt: number) {
    // shadows move slowly on a stage: refresh them every other frame
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = this.tick++ % (this.quality === 'low' ? 20 : 2) === 0;
    this.renderPass.mainScene = scene;
    this.renderPass.mainCamera = camera;
    for (const p of this.composer.passes) p.mainCamera = camera;
    this.composer.render(dt);
  }
}

function pickQuality(): Quality {
  const q = new URLSearchParams(location.search).get('q');
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  return 'high';
}
