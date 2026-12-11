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
import { ReplayPlayer, type ReplayEvent } from './game/Replay';
import { ReplayUi } from './ui/ReplayUi';
import { Clip } from './ui/Clip';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const r = new Renderer(canvas);
const venues = makeVenues();
let venue = venues.find((x) => x.id === (params.get('venue') ?? 'palace')) ?? venues[0];
let w = new World(venue);
const hud = new Hud(document.getElementById('ui')!);
let show = new Show(w, hud, venue);

let replay: ReplayPlayer | null = null;
const rui = new ReplayUi(document.getElementById('ui')!);
const clip = new Clip();

function fit() {
  r.resize();
  w.camera.aspect = innerWidth / innerHeight;
  w.camera.updateProjectionMatrix();
  if (replay) {
    replay.camera.aspect = innerWidth / innerHeight;
    replay.camera.updateProjectionMatrix();
  }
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
  if (replay || show.state !== 'trick' || !show.perf) return;
  if (e.button === 0) show.perf.click();
  else if (e.button === 2) show.perf.rightClick();
});
const KEYS: Record<string, SecretKey> = { KeyA: 'A', KeyS: 'S', KeyD: 'D' };
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (replay || show.state !== 'trick' || !show.perf) return;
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
  show.onReplay = startReplay;
}

// ---------------- the replay booth ----------------
function replaySound(e: ReplayEvent) {
  if (e.kind === 'catch') sfx.caught();
  else if (e.kind === 'reveal') sfx.shimmer();
  else if (e.kind === 'judge') {
    if (e.who) sfx.gasp(1);
    else sfx.groan();
  } else if (e.kind === 'heckle') sfx.laugh();
}
function startReplay() {
  if (!show.perf) return;
  show.recorder.stop(show.perf);
  if (!show.recorder.frames.length) return;
  hud.hideResult();
  document.body.classList.add('replaying');
  replay = new ReplayPlayer(w, show.recorder);
  fit();
  replay.onEvent = replaySound;
  replay.onEnd = () => {
    if (clip.active) finishClip();
  };
  // the first look is from row 3, the way the design teaches it
  const seats = replay.seatChoices();
  const r3 = seats.find((s) => s.label === 'Row 3');
  replay.begin(r3 ? { kind: 'seat', idx: r3.idx } : { kind: 'cut' });
  rui.open(replay);
  (window as any).__replay = replay;
}
function endReplay() {
  if (!replay) return;
  if (clip.active) return;
  replay.end();
  replay.dispose();
  replay = null;
  rui.close();
  document.body.classList.remove('replaying');
  show.reshowResult();
}
rui.onDone = endReplay;
rui.onSave = () => {
  if (!replay || clip.active) return;
  if (!Clip.supported()) {
    hud.toast("This browser can't save video clips.", 'warn');
    return;
  }
  const seatLabel = () => {
    const v = replay!.view;
    if (v.kind === 'cut') return "The magician's cut";
    return `From row ${w.sim.people[v.idx].seat.row + 1}`;
  };
  if (!clip.start(show.perf?.def.id ?? 'trick', sfx.tap())) {
    hud.toast("Couldn't start the recording.", 'warn');
    return;
  }
  clipLabel = seatLabel;
  replay.seek(0);
  replay.playing = true;
  rui.setRecording(true);
};
let clipLabel = () => '';
function finishClip() {
  clip.stop().then(() => {
    rui.setRecording(false);
    hud.toast('Clip saved.', '');
  });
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
  if (replay) {
    replay.update(raw);
    sfx.applause(w.audience.applause);
    sfx.update(raw);
    rui.update();
    return;
  }
  const scale = show.perf?.timeScale() ?? 1;
  const dt = raw * scale;
  simT += dt;
  aim();
  show.update(raw);
  w.sim.update(dt, w.buildTargets(), simT);
  w.update(dt);
  if (show.perf) show.recorder.capture(w, show.perf, raw);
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
  r.render(w.scene, replay ? replay.camera : w.camera, raw);
  if (replay && clip.active) clip.frame(canvas, clipLabel(), replay.circled, replay.circledAge);
  hud.moveCursor(px.x, px.y, show.state !== 'trick' || !!replay);
  frames++;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
