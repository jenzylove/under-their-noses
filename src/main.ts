import * as THREE from 'three';
import '@fontsource/cormorant-garamond/latin-400-italic.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import './ui/style.css';
import { Renderer } from './render/Renderer';
import { World } from './game/World';
import { makeVenues } from './game/venues';
import { Hud } from './ui/Hud';
import { Show } from './game/Show';
import { sfx } from './audio/Sfx';
import { TABLE_TOP } from './render/Theatre';
import type { SecretKey } from './game/Tricks';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const r = new Renderer(canvas);
const venues = makeVenues();
let venue = venues.find((x) => x.id === (params.get('venue') ?? 'palace')) ?? venues[0];
let w = new World(venue);
const hud = new Hud(document.getElementById('ui')!);
let show = new Show(w, hud, venue);

function fit() {
  r.resize();
  w.camera.aspect = innerWidth / innerHeight;
  w.camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
fit();

// ---------------- input ----------------
const mouse = new THREE.Vector2(0.25, -0.35);
const px = { x: innerWidth * 0.62, y: innerHeight * 0.68 };
addEventListener('pointermove', (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  px.x = e.clientX;
  px.y = e.clientY;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  sfx.start();
  if (show.state !== 'trick' || !show.perf) return;
  if (e.button === 0) show.perf.click();
  else if (e.button === 2) show.perf.rightClick();
});
const KEYS: Record<string, SecretKey> = { KeyA: 'A', KeyS: 'S', KeyD: 'D' };
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (show.state !== 'trick' || !show.perf) return;
  if (e.code === 'Space') {
    e.preventDefault();
    show.perf.patter();
  } else if (KEYS[e.code]) show.perf.keyDown(KEYS[e.code]);
});
addEventListener('keyup', (e) => {
  if (KEYS[e.code]) show.perf?.keyUp(KEYS[e.code]);
});
addEventListener('blur', () => {
  for (const k of ['A', 'S', 'D'] as SecretKey[]) show.perf?.keyUp(k);
});

// the show hand moves over a working surface: the table top near you, a
// vertical plane above it
const ray = new THREE.Raycaster();
const wall = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.32);
const table = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TABLE_TOP + 0.07));
const hit = new THREE.Vector3();
const lo = new THREE.Vector3(-0.42, TABLE_TOP + 0.05, -0.62);
const hi = new THREE.Vector3(0.52, 1.62, -0.06);
function aim() {
  ray.setFromCamera(mouse, w.camera);
  if (ray.ray.intersectPlane(wall, hit) && hit.y > TABLE_TOP + 0.07) {
    w.showAim.copy(hit);
  } else if (ray.ray.intersectPlane(table, hit)) {
    w.showAim.copy(hit);
  }
  w.showAim.clamp(lo, hi);
}

// ---------------- start ----------------
function begin() {
  sfx.start();
  sfx.loadVoices('audio/voice/');
  show.open(params.has('skip'));
}
show.onEnd = () => {
  // next venue in the list (the career comes later)
  const i = venues.indexOf(venue);
  venue = venues[(i + 1) % venues.length];
  w = new World(venue);
  fit();
  show = new Show(w, hud, venue);
  wire();
  hud.hideResult();
  show.open(true);
};
function wire() {
  (window as any).__w = w;
  (window as any).__show = show;
}
wire();
if (params.has('skip')) {
  hud.title.classList.add('hide');
  begin();
} else hud.showTitle(begin);

// ---------------- loop ----------------
let last = performance.now();
let frames = 0;
(window as any).__fps = 0;
setInterval(() => {
  (window as any).__fps = frames;
  frames = 0;
}, 1000);
let simT = 0;
function step(raw: number) {
  const scale = show.perf?.timeScale() ?? 1;
  const dt = raw * scale;
  simT += dt;
  aim();
  show.update(raw);
  w.sim.update(dt, w.buildTargets(), simT);
  w.update(dt);
  sfx.update(raw);
}
// test hook: advance the simulation without rendering
(window as any).__step = (sec: number) => {
  for (let t = 0; t < sec; t += 1 / 60) step(1 / 60);
};
function frame(now: number) {
  const raw = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(raw);
  r.render(w.scene, w.camera, raw);
  hud.moveCursor(px.x, px.y, show.state !== 'trick');
  frames++;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
