import * as THREE from 'three';
import { Renderer } from './render/Renderer';
import { World } from './game/World';
import { makeVenues } from './game/venues';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const r = new Renderer(canvas);
const venues = makeVenues();
const v = venues.find((x) => x.id === (new URLSearchParams(location.search).get('venue') ?? 'palace'))!;
const w = new World(v);
w.theatre.curtain && (w.theatre.curtain.open = 1, w.theatre.curtain.target = 1);
w.addObject('coin', 'coin', { type: 'show' });
w.addObject('cup1', 'cup', { type: 'spot', ref: 'left' });
w.addObject('wallet', 'wallet', { type: 'spot', ref: 'right' });
w.showOrient = 'present';
w.showPose = 'display';
const mouse = new THREE.Vector2(0.3, -0.2);
addEventListener('pointermove', (e) => { mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); });
addEventListener('resize', () => { r.resize(); w.camera.aspect = innerWidth / innerHeight; w.camera.updateProjectionMatrix(); });
w.camera.aspect = innerWidth / innerHeight; w.camera.updateProjectionMatrix();
const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.3);
let last = performance.now();
let frames = 0; (window as any).__fps = 0; setInterval(() => { (window as any).__fps = frames; frames = 0; }, 1000);
(window as any).__w = w;
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  ray.setFromCamera(mouse, w.camera);
  const hit = new THREE.Vector3();
  if (ray.ray.intersectPlane(plane, hit)) w.showAim.copy(hit).clamp(new THREE.Vector3(-0.1, 1.0, -0.6), new THREE.Vector3(0.5, 1.6, 0.0));
  w.sim.update(dt, w.buildTargets(), now / 1000);
  w.update(dt);
  r.render(w.scene, w.camera, dt);
  frames++;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
