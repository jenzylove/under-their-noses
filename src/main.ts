import * as THREE from 'three';
import '@fontsource-variable/bodoni-moda/opsz.css';
import '@fontsource-variable/bodoni-moda/opsz-italic.css';
import '@fontsource-variable/manrope/index.css';
import './ui/style.css';
import { Renderer } from './render/Renderer';
import { World } from './game/World';
import { makeVenues } from './game/venues';
import { Hud } from './ui/Hud';
import { Show } from './game/Show';
import { sfx } from './audio/Sfx';
import { platform } from './platform/opengame';
import { voiceId, voiceRole } from './audio/voiceLines';
import { loadPropModels } from './render/PropModels';
import { loadPeople } from './render/People';
import { TABLE_TOP } from './render/Theatre';
import type { SecretKey } from './game/Tricks';
import { ReplayPlayer, type ReplayEvent } from './game/Replay';
import { ReplayUi } from './ui/ReplayUi';
import { Clip } from './ui/Clip';
import { Career, CAREER } from './game/Career';
import { GreenRoom } from './ui/GreenRoom';
import { GIMMICKS, type GimmickId } from './game/Gimmicks';
import { Intro } from './game/Intro';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const r = new Renderer(canvas);
(window as any).__r = r;
const venues = makeVenues();
let venue = venues.find((x) => x.id === (params.get('venue') ?? 'palace')) ?? venues[0];
// OpenGame: started first, never waited on
platform.start(
  (p) => {
    const ctx = sfx.ctx;
    if (ctx) void (p ? ctx.suspend() : ctx.resume()).catch(() => {});
  },
  (m) => sfx.setMuted(m),
);
let w = new World(venue);
const hud = new Hud(document.getElementById('ui')!);
const propsIn = loadPropModels('props/');
// a curtain of black until the sculpted house is in, so the old crowd never pops
const cover = document.createElement('div');
cover.className = 'cover';
cover.innerHTML = '<span>The house is filling up</span>';
document.body.appendChild(cover);
const lift = () => cover.classList.add('off');
// Shaders compile in the background behind the curtain. Drawing a material for the first time
// otherwise compiles it on the spot, and on Windows the page froze for many seconds doing so.
let warming = true;
const nextFrame = () => new Promise((res) => requestAnimationFrame(() => res(null)));
async function warmShaders() {
  const R = r.renderer;
  // everything the post stack owns, drawn once on a tiny quad set
  const mats = new Set<THREE.Material>();
  const seen = new Set<object>();
  const walk = (o: unknown, d: number) => {
    if (!o || typeof o !== 'object' || seen.has(o) || d > 6) return;
    seen.add(o);
    const a = o as Record<string, unknown> & { isMaterial?: boolean; isTexture?: boolean; isWebGLRenderer?: boolean; isWebGLRenderTarget?: boolean };
    if (a.isMaterial) return void mats.add(a as unknown as THREE.Material);
    if (a.isTexture || a.isWebGLRenderer || a.isWebGLRenderTarget || o instanceof THREE.Scene || o instanceof THREE.Camera) return;
    for (const k of Object.keys(a)) walk(a[k], d + 1);
  };
  // the effect passes build their shaders from the camera and the effects they hold
  for (const pass of r.composer.passes) {
    pass.mainCamera = w.camera;
    (pass as unknown as { recompile?: () => void }).recompile?.();
  }
  for (const pass of r.composer.passes) walk(pass, 0);
  const quad = new THREE.Scene();
  // the passes' own full screen shape: its attributes are part of each shader's key
  const geo = (r.composer.passes[1] as unknown as { screen?: THREE.Mesh }).screen?.geometry ?? new THREE.PlaneGeometry(2, 2);
  for (const m of mats) quad.add(new THREE.Mesh(geo, m));
  try {
    // the scene is drawn into the post stack's buffer, not the screen: compile for that target,
    // or every shader is built a second time on the first real frame
    const prev = R.getRenderTarget();
    R.setRenderTarget((r.composer as unknown as { inputBuffer: THREE.WebGLRenderTarget }).inputBuffer);
    const sceneDone = R.compileAsync(w.scene, w.camera);
    R.setRenderTarget(prev);
    await sceneDone;
    // textures go up a few per frame, not all on the first one
    const texs = new Set<THREE.Texture>();
    w.scene.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (!mm) return;
      for (const m of Array.isArray(mm) ? mm : [mm]) for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) texs.add(v as THREE.Texture);
    });
    let k = 0;
    for (const t of texs) {
      R.initTexture(t);
      if (++k % 4 === 0) await nextFrame();
    }
    performance.mark('warm:scene');
    // post passes draw into buffers and the last one onto the screen: compile for both
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    R.setRenderTarget((r.composer as unknown as { inputBuffer: THREE.WebGLRenderTarget }).inputBuffer);
    const intoBuffer = R.compileAsync(quad, ortho);
    R.setRenderTarget(prev);
    await Promise.all([intoBuffer, R.compileAsync(quad, ortho)]);
  } catch {
    /* a failed warm up only means the first frames compile as they draw */
  }
}
(async () => {
  const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));
  performance.mark('warm:load');
  await Promise.race([Promise.all([loadPeople('people/'), propsIn]), wait(12000)]);
  performance.mark('warm:loaded');
  // let the world dress the house with what just arrived, then compile it all
  await nextFrame();
  await nextFrame();
  await Promise.race([warmShaders(), wait(20000)]);
  warming = false;
  performance.mark('warm:done');
  (window as unknown as { __warmIds: number[] }).__warmIds = (r.renderer.info.programs ?? []).map((p) => p.id);
  setTimeout(lift, 250);
})();
// baked voices (scripts/bake-audio.mjs) play under their subtitles, if they exist
hud.voiceHook = (who, line, pan) => {
  const role = voiceRole(who, line);
  // a grown voice, sped a touch, passes for a child at the back of a party
  return sfx.voice(voiceId(who, line), role === 'stage' ? 0.85 : 1, role === 'stage' ? -0.35 : pan, role === 'kid' ? 1.14 : 1);
};
let show = new Show(w, hud, venue);

let replay: ReplayPlayer | null = null;
let intro: Intro | null = null;
const rui = new ReplayUi(document.getElementById('ui')!);
const clip = new Clip();

function fit() {
  r.resize();
  w.camera.aspect = innerWidth / innerHeight;
  w.camera.updateProjectionMatrix();
  intro?.resize();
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
  if (intro?.active) {
    intro.click(e.button);
    return;
  }
  if (replay || show.state !== 'trick' || !show.perf) return;
  if (e.button === 0) show.perf.click();
  else if (e.button === 2) show.perf.rightClick();
});
const KEYS: Record<string, SecretKey> = { KeyA: 'A', KeyS: 'S', KeyD: 'D' };
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (intro?.active) {
    if (intro.key(e.code)) e.preventDefault();
    return;
  }
  if (replay || show.state !== 'trick' || !show.perf) return;
  if (e.code === 'Space') {
    e.preventDefault();
    show.perf.patter();
  } else if (e.code === 'KeyQ') show.useGimmick(0);
  else if (e.code === 'KeyE') show.useGimmick(1);
  // a trackpad has no easy right click: F flashes, R reveals
  else if (e.code === 'KeyF') show.perf.click();
  else if (e.code === 'KeyR') show.perf.rightClick();
  else if (KEYS[e.code]) show.perf.keyDown(KEYS[e.code]);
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
function aim(cam: THREE.Camera = w.camera) {
  ray.setFromCamera(mouse, cam);
  if (ray.ray.intersectPlane(wall, hit) && hit.y > TABLE_TOP + 0.07) {
    w.showAim.copy(hit);
  } else if (ray.ray.intersectPlane(table, hit)) {
    w.showAim.copy(hit);
  }
  w.showAim.clamp(lo, hi);
}

// ---------------- start, the career ----------------
const career = new Career();
const green = new GreenRoom(document.getElementById('ui')!, career, venues);

function testSlots(): [GimmickId | null, GimmickId | null] {
  const g = (params.get('gimmicks') ?? '').split(',').filter((x) => x in GIMMICKS) as GimmickId[];
  return [g[0] ?? null, g[1] ?? null];
}

function disposeWorld(old: World) {
  old.feed?.rt.dispose();
  old.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}

/** put a fresh room on stage and start the night */
function playVenue(id: string, mode: 'tutorial' | 'venue') {
  const old = w;
  venue = venues.find((x) => x.id === id) ?? venues[0];
  w = new World(venue);
  disposeWorld(old);
  fit();
  show = new Show(w, hud, venue);
  show.slots = [...career.s.slots];
  wire();
  hud.hideResult();
  show.open(mode);
}

function begin() {
  sfx.start();
  if (!sfx.voices.size) sfx.loadVoices('audio/voice/');
  if (params.has('skip')) {
    show.slots = params.has('gimmicks') ? testSlots() : [...career.s.slots];
    show.open('skip');
  } else {
    show.slots = [...career.s.slots];
    show.open('tutorial');
  }
}
function toGreenRoom() {
  sfx.start();
  sfx.loadVoices('audio/voice/');
  hud.setPrompt(null);
  green.open(null);
}
green.onBook = (id) => playVenue(id, 'venue');
(window as any).__green = green;
green.onNewCareer = () => {
  career.reset();
  playVenue('palace', 'tutorial');
};
function onShowEnd(s: Show) {
  const v = s.venue;
  const reachBefore = career.s.reach;
  const res = career.finishShow(v.id, { dropped: s.dropped, landed: s.landed, of: v.setList.length, caught: s.caughtTotal, tips: s.money, fee: v.pay });
  if (!s.dropped) {
    platform.takings(s.money + v.pay, v.name);
    if (s.caughtTotal === 0) platform.unlock('clean_show');
    if (v.id === 'vegas') platform.unlock('starfall');
  }
  platform.track('show_end', { board: v.id, result: s.dropped ? 'dropped' : 'curtain', score: s.landed });
  hud.hideResult();
  hud.setPrompt(null);
  green.open({
    venue: v.id,
    dropped: s.dropped,
    landed: s.landed,
    of: v.setList.length,
    tips: s.money,
    fee: v.pay,
    stars: res.stars,
    movedUp: career.s.reach > reachBefore ? CAREER[career.s.reach] : null,
  });
}
function wire() {
  (window as any).__w = w;
  (window as any).__show = show;
  (window as any).__career = career;
  show.onReplay = startReplay;
  show.onEnd = onShowEnd;
}

// ---------------- the replay booth ----------------
function replaySound(e: ReplayEvent) {
  if (e.kind === 'catch') sfx.caught();
  else if (e.kind === 'reveal') sfx.shimmer();
  else if (e.kind === 'judge') {
    if (e.who) sfx.gasp(1);
    else sfx.groan();
  } else if (e.kind === 'heckle') sfx.laugh();
  else if (e.kind === 'gimmick') {
    const id = e.name;
    if (id === 'flash') sfx.flashPaper();
    else if (id === 'bang') sfx.bang(0.7);
    else if (id === 'dove') sfx.flutter();
    else if (id === 'spotlight') sfx.clunk();
    else if (id === 'assistant') sfx.sting();
  }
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
hud.title.classList.add('hide');
if (params.has('skip')) begin();
else {
  // the opening: the house, the magician, the dares, the title, then he shows you how
  const returning = Career.exists() && career.s.shows > 0;
  intro = new Intro(w, document.getElementById('ui')!, hud, returning);
  intro.resize();
  if (returning) intro.onContinue = toGreenRoom;
  intro.onPlay = () => {
    intro = null;
    if (returning) {
      career.reset();
      playVenue('palace', 'tutorial');
    } else begin();
  };
  (window as any).__intro = intro;
}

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
  if (intro?.active) intro.update(raw, mouse);
  else aim();
  show.update(raw);
  w.sim.update(dt, w.buildTargets(), simT);
  show.syncSecret();
  w.update(dt);
  if (show.perf) show.recorder.capture(w, show.perf, raw);
  sfx.update(raw);
}
// test hook: advance the simulation without rendering
// the trailer recorder logs every sound with its frame, then plays them back in time
(window as any).__sfx = sfx;
(window as any).__step = (sec: number) => {
  for (let t = 0; t < sec; t += 1 / 60) step(1 / 60);
};
// keep the show smooth on an ordinary laptop: if the frame rate sags, drop the
// pixel ratio, then shadows and half the bloom. ?q=high|medium|low pins it.
const gov = { acc: 0, n: 0, settle: 3, locked: params.has('q') };
const fpsEl = params.has('fps') ? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'fps' })) : null;
function govern(dt: number) {
  if (dt > 1) return; // a hidden tab, not the steady rate
  gov.acc += dt;
  gov.n++;
  if (gov.n < 90) return;
  const fps = gov.n / gov.acc;
  gov.acc = 0;
  gov.n = 0;
  if (fpsEl) fpsEl.textContent = `${fps.toFixed(0)} fps · ${r.q}`;
  if (gov.locked || replay) return;
  if (gov.settle > 0) return;
  if (fps < 50 && r.q !== 'low') {
    const next = r.q === 'high' ? 'medium' : 'low';
    r.setQuality(next);
    fit();
    gov.settle = 2;
  }
}
function frame(now: number) {
  const dtRaw = (now - last) / 1000;
  const raw = Math.min(0.075, dtRaw); // below ~13 fps the show slows rather than jumps
  last = now;
  gov.settle -= raw;
  govern(dtRaw);
  // rested by the page (poster, hidden tab): keep drawing, stop the clock, no backlog on return
  if (!platform.paused) step(raw);
  if (warming) {
    frames++;
    if (frames === 2) platform.ready();
    requestAnimationFrame(frame);
    return;
  }
  if (w.feed && frames % (r.q === 'low' ? 3 : 2) === 0) r.renderTo(w.feed.rt, w.scene, w.feed.cam, w.feed.screens);
  // the trailer recorder may place the camera itself (off unless it sets this)
  const filmCam = (window as any).__filmCam;
  if (filmCam) filmCam(w.camera, w);
  r.render(w.scene, replay ? replay.camera : intro?.active ? intro.camera : w.camera, raw);
  if (intro?.inset) r.renderInset(w.scene, intro.insetCam, intro.inset);
  if (replay && clip.active) clip.frame(canvas, clipLabel(), replay.circled, replay.circledAge);
  hud.setTags(replay ? [] : show.guide(), w.camera);
  hud.moveCursor(px.x, px.y, show.state !== 'trick' || !!replay);
  hud.cursor.style.display = intro?.active ? 'none' : '';
  frames++;
  if (frames === 2) platform.ready();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
