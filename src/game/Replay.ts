import * as THREE from 'three';
import type { World } from './World';
import type { Performance } from './Performance';
import { BODY_LAYER } from '../render/Magician';
import { clamp, damp, smooth, noise1 } from '../util';

const HAND = 7 + 10; // pos, quat, pose
const OBJ = 9; // pos, quat, visible, open
const PER = 5; // dir, heat, standing

export interface ReplayEvent {
  t: number;
  kind: 'catch' | 'steal' | 'load' | 'ditch' | 'reveal' | 'heckle' | 'judge' | 'gimmick';
  name?: string;
  who?: number;
  end?: number;
}

/** Records one trick, frame by frame: hands, props, every gaze. */
export class Recorder {
  frames: Float32Array[] = [];
  times: number[] = [];
  objIds: string[] = [];
  events: ReplayEvent[] = [];
  people = 0;
  private acc = 0;
  private t = 0;
  active = false;
  stopAt = Infinity;
  trickName = '';

  start(w: World, name: string) {
    this.frames = [];
    this.times = [];
    this.events = [];
    this.objIds = [...w.objects.keys()];
    this.people = w.sim.size;
    this.acc = 1;
    this.t = 0;
    this.active = true;
    this.stopAt = Infinity;
    this.trickName = name;
  }

  get duration() {
    return this.times.length ? this.times[this.times.length - 1] : 0;
  }

  capture(w: World, perf: Performance, dt: number) {
    if (!this.active) return;
    this.t += dt;
    if (this.t > this.stopAt) {
      this.active = false;
      this.collectEvents(perf);
      return;
    }
    this.acc += dt;
    if (this.acc < 1 / 30) return;
    this.acc = 0;
    // objects can appear mid-trick (rare): keep a stable list
    for (const id of w.objects.keys()) if (!this.objIds.includes(id)) this.objIds.push(id);
    const fx = w.fx.snapshot();
    const n = 2 * HAND + 2 + 4 + this.objIds.length * OBJ + this.people * PER + 1 + fx.length;
    const f = new Float32Array(n);
    let o = 0;
    for (const rig of [w.magician.show, w.magician.secret]) {
      const r = rig.glove.root;
      f[o++] = r.position.x;
      f[o++] = r.position.y;
      f[o++] = r.position.z;
      f[o++] = r.quaternion.x;
      f[o++] = r.quaternion.y;
      f[o++] = r.quaternion.z;
      f[o++] = r.quaternion.w;
      rig.glove.getState(f, o);
      o += 10;
    }
    f[o++] = w.magician.mouthOpen;
    f[o++] = w.audience.applause;
    const sp = w.sim.secretPoint;
    f[o++] = sp ? 1 : 0;
    f[o++] = sp?.x ?? 0;
    f[o++] = sp?.y ?? 0;
    f[o++] = sp?.z ?? 0;
    for (const id of this.objIds) {
      const ob = w.objects.get(id);
      if (!ob) {
        o += OBJ;
        continue;
      }
      const m = ob.mesh;
      f[o++] = m.position.x;
      f[o++] = m.position.y;
      f[o++] = m.position.z;
      f[o++] = m.quaternion.x;
      f[o++] = m.quaternion.y;
      f[o++] = m.quaternion.z;
      f[o++] = m.quaternion.w;
      f[o++] = m.visible ? 1 : 0;
      f[o++] = ob.open;
    }
    for (const p of w.sim.people) {
      f[o++] = p.dir.x;
      f[o++] = p.dir.y;
      f[o++] = p.dir.z;
      f[o++] = p.heat;
      f[o++] = p.standing;
    }
    f[o++] = fx.length / 5;
    for (const v of fx) f[o++] = v;
    this.frames.push(f);
    this.times.push(this.t);
  }

  /** stop now (the player asked for the replay before the tail was in) */
  stop(perf: Performance) {
    if (!this.active) return;
    this.active = false;
    this.collectEvents(perf);
  }

  /** stop a moment after the reveal so the reaction is in the clip */
  finishSoon(after = 1.8) {
    this.stopAt = this.t + after;
  }

  collectEvents(perf: Performance) {
    const ev: ReplayEvent[] = [];
    let open: ReplayEvent | null = null;
    for (const e of perf.log) {
      if (e.ev === 'secret-start') {
        const k = e.data as string;
        open = { t: e.t, kind: k === 'A' ? 'steal' : k === 'S' ? 'load' : 'ditch' };
      } else if (e.ev === 'secret-done' && open) {
        open.end = e.t;
        ev.push(open);
        open = null;
      } else if (e.ev === 'secret-abort' && open) {
        // a move that was let go still happened, and is worth circling
        open.end = e.t;
        ev.push(open);
        open = null;
      }
      else if (e.ev === 'catch') ev.push({ t: e.t, kind: 'catch', who: e.data as number });
      else if (e.ev === 'reveal') ev.push({ t: e.t, kind: 'reveal' });
      else if (e.ev === 'gimmick') ev.push({ t: e.t, kind: 'gimmick', name: e.data as string });
      else if (e.ev === 'heckle') ev.push({ t: e.t, kind: 'heckle', who: e.data as number });
      else if (e.ev === 'judge') ev.push({ t: e.t, kind: 'judge', who: (e.data as { landed: boolean })?.landed ? 1 : 0 });
    }
    // a move cut short by the heckle
    if (open) {
      open.end = ev.find((x) => x.kind === 'heckle')?.t ?? this.duration;
      ev.push(open);
    }
    ev.sort((a, b) => a.t - b.t);
    // the perf clock and the recorder clock start together
    this.events = ev;
  }
}

export type ReplayView = { kind: 'seat'; idx: number } | { kind: 'cut' };

/** Plays a recording back from any seat, or as the magician's cut. */
export class ReplayPlayer {
  t = 0;
  playing = true;
  speed = 1;
  view: ReplayView = { kind: 'cut' };
  camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.03, 80);
  private lookDir = new THREE.Vector3(0, 0, 1);
  private ring: THREE.Mesh;
  private ringLabel = '';
  /** the label for the move being circled, for the HUD */
  circled = '';
  circledAge = 0;
  private tmpQ = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  private saved: { beam: number; hidden: number } | null = null;
  onEnd: () => void = () => {};
  /** fires as the playhead passes a recorded event, for sound */
  onEvent: (e: ReplayEvent) => void = () => {};

  constructor(public w: World, public rec: Recorder) {
    this.camera.layers.enable(BODY_LAYER);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.056, 0.0625, 64),
      new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, depthTest: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    this.ring.renderOrder = 10;
    w.scene.add(this.ring);
  }

  seek(t: number) {
    this.t = clamp(t, 0, this.rec.duration);
    this.snapCamera = true;
  }

  begin(view: ReplayView) {
    this.view = view;
    this.t = 0;
    this.playing = true;
    this.saved = { beam: this.w.audience.beamMaster, hidden: this.w.audience.hidden };
    this.applyView();
    this.snapCamera = true;
  }

  private snapCamera = true;

  setView(v: ReplayView) {
    this.view = v;
    this.applyView();
    this.snapCamera = true;
  }

  private applyView() {
    const a = this.w.audience;
    if (this.view.kind === 'seat') {
      a.hidden = this.view.idx;
      a.cleared = this.blockers(this.view.idx);
      this.camera.fov = 44;
    } else {
      a.hidden = -1;
      a.cleared = new Set();
      this.camera.fov = 34;
    }
    this.camera.updateProjectionMatrix();
  }

  end() {
    const a = this.w.audience;
    if (this.saved) {
      a.hidden = this.saved.hidden;
    }
    a.hidden = -1;
    a.cleared = new Set();
    this.ring.visible = false;
    // leave the world on the last frame
    this.apply(this.rec.duration);
  }

  dispose() {
    this.w.scene.remove(this.ring);
  }

  /** the move under way at time t, if any */
  moveAt(t: number) {
    for (const e of this.rec.events) if ((e.kind === 'steal' || e.kind === 'load' || e.kind === 'ditch') && t >= e.t - 0.25 && t <= (e.end ?? e.t) + 0.35) return e;
    return null;
  }

  update(dt: number) {
    const rec = this.rec;
    const mv = this.moveAt(this.t);
    // the magician's cut slows down for the secret move
    const slow = this.view.kind === 'cut' && mv ? 0.3 : 1;
    const before = this.t;
    if (this.playing) this.t += dt * this.speed * slow;
    for (const e of rec.events) if (e.t > before && e.t <= this.t) this.onEvent(e);
    if (this.t >= rec.duration) {
      this.t = rec.duration;
      if (this.playing) {
        this.playing = false;
        this.onEnd();
      }
    }
    this.apply(this.t);
    this.updateCamera(dt, mv);
    this.w.audience.beamMaster = this.view.kind === 'cut' ? 0.9 : 0.25;
    this.w.audience.update(dt * (this.playing ? this.speed : 0) + 1e-4);
  }

  /** set the world to time t */
  apply(t: number) {
    const rec = this.rec;
    const n = rec.frames.length;
    if (!n) return;
    let i = 0;
    // binary search the frame
    let lo = 0,
      hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (rec.times[mid] <= t) lo = mid;
      else hi = mid - 1;
    }
    i = lo;
    const j = Math.min(n - 1, i + 1);
    const span = rec.times[j] - rec.times[i];
    const k = span > 0 ? clamp((t - rec.times[i]) / span, 0, 1) : 0;
    const A = rec.frames[i],
      B = rec.frames[j];
    const L = (o: number) => A[o] + (B[o] - A[o]) * k;
    const w = this.w;
    let o = 0;
    for (const rig of [w.magician.show, w.magician.secret]) {
      const r = rig.glove.root;
      r.position.set(L(o), L(o + 1), L(o + 2));
      this.tmpQ.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]);
      this.tmpQ2.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]);
      r.quaternion.copy(this.tmpQ).slerp(this.tmpQ2, k);
      o += 7;
      const pose = new Float32Array(10);
      for (let q = 0; q < 10; q++) pose[q] = L(o + q);
      rig.glove.setState(pose, 0);
      o += 10;
    }
    w.magician.mouthOpen = L(o++);
    w.magician.jaw.scale.y = 0.3 + w.magician.mouthOpen * 1.4;
    w.magician.solveArms();
    w.audience.applause = L(o++);
    const hasSecret = A[o] > 0.5;
    o++;
    const sp = new THREE.Vector3(L(o), L(o + 1), L(o + 2));
    o += 3;
    for (const id of rec.objIds) {
      const ob = w.objects.get(id);
      if (ob) {
        const m = ob.mesh;
        m.position.set(L(o), L(o + 1), L(o + 2));
        this.tmpQ.set(A[o + 3], A[o + 4], A[o + 5], A[o + 6]);
        this.tmpQ2.set(B[o + 3], B[o + 4], B[o + 5], B[o + 6]);
        m.quaternion.copy(this.tmpQ).slerp(this.tmpQ2, k);
        m.visible = A[o + 7] > 0.5;
        ob.open = L(o + 8);
        if (ob.kind === 'wallet') {
          const lid = m.getObjectByName('lid');
          if (lid) lid.rotation.x = -smooth(ob.open) * 2.2;
        }
      }
      o += OBJ;
    }
    const people = w.sim.people;
    for (let p = 0; p < people.length; p++) {
      const pp = people[p];
      pp.dir.set(L(o), L(o + 1), L(o + 2)).normalize();
      pp.heat = L(o + 3);
      pp.standing = L(o + 4);
      o += PER;
    }
    w.fx.poseFrom(A, o + 1, A[o] | 0, t - rec.times[i]);
    // standing hecklers are driven by the audience view's set
    w.audience.hecklers.clear();
    people.forEach((pp, idx) => {
      if (pp.standing > 0.3) w.audience.hecklers.add(idx);
    });
    // circle the secret move in the magician's cut
    const mv = this.moveAt(t);
    const ring = this.ring;
    if (this.view.kind === 'cut' && mv && hasSecret) {
      ring.visible = true;
      ring.position.copy(sp);
      ring.quaternion.copy(this.camera.quaternion);
      const age = t - mv.t;
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(1, age * 5) * 0.95;
      ring.scale.setScalar(1 + Math.max(0, 0.3 - age) * 3);
      this.circledAge = age;
      this.circled = mv.kind === 'steal' ? 'The steal' : mv.kind === 'load' ? 'The load' : 'The ditch';
    } else {
      ring.visible = false;
      this.circled = '';
    }
    void this.ringLabel;
  }

  private updateCamera(dt: number, mv: ReplayEvent | null) {
    const cam = this.camera;
    const w = this.w;
    if (this.view.kind === 'seat') {
      const i = this.view.idx;
      const ep = w.audience.eyePos;
      const eye = new THREE.Vector3(ep[i * 3], ep[i * 3 + 1], ep[i * 3 + 2]);
      const p = w.sim.people[i];
      if (this.snapCamera) this.lookDir.copy(p.dir);
      // human eyes overshoot a little, then settle
      this.lookDir.lerp(p.dir, 1 - Math.exp(-9 * dt)).normalize();
      cam.position.copy(eye).add(new THREE.Vector3(0, 0.01, 0));
      const tgt = eye.clone().addScaledVector(this.lookDir, 4);
      tgt.y += noise1(this.t * 0.7, i) * 0.02;
      cam.lookAt(tgt);
    } else {
      // a slow, low dolly from house left, closing in on the hands
      const tt = this.t;
      const base = new THREE.Vector3(-1.12 + tt * 0.018, 1.12 - tt * 0.004, -1.7 + tt * 0.022);
      const focus = mv ? new THREE.Vector3(-0.1, 1.0, -0.3) : new THREE.Vector3(0.0, 1.02, -0.3);
      if (mv) {
        const sp = this.ring.position;
        focus.copy(sp);
      }
      if (this.snapCamera) {
        cam.position.copy(base);
        this.camFocus.copy(focus);
      }
      cam.position.lerp(base, 1 - Math.exp(-2 * dt));
      this.camFocus.lerp(focus, 1 - Math.exp(-(mv ? 4 : 1.5) * dt));
      const fovT = mv ? 22 : 31;
      cam.fov = damp(cam.fov, fovT, 3, dt);
      cam.updateProjectionMatrix();
      cam.lookAt(this.camFocus);
    }
    this.snapCamera = false;
  }
  private camFocus = new THREE.Vector3();

  /** how far the nearest head in front sits from this seat's line to the table (metres, capped) */
  private clearance(idx: number) {
    const people = this.w.sim.people;
    const eye = people[idx].eye;
    let best = 0.6;
    for (let j = 0; j < people.length; j++) {
      if (j === idx) continue;
      best = Math.min(best, this.offLine(eye, people[j].seat.head));
    }
    return best;
  }

  /** distance of a head from the line eye to table, or a large number when it is not between them */
  private offLine(eye: THREE.Vector3, head: THREE.Vector3) {
    const seg = _tbl.clone().sub(eye);
    const L = seg.length();
    seg.divideScalar(L);
    const r = head.clone().add(_hat).sub(eye);
    const along = r.dot(seg);
    if (along < 0.2 || along > L - 0.3) return 9;
    return Math.sqrt(Math.max(0, r.lengthSq() - along * along));
  }

  /** heads (and hats) that would fill the frame from this seat */
  private blockers(idx: number) {
    const people = this.w.sim.people;
    const eye = people[idx].eye;
    const out = new Set<number>();
    for (let j = 0; j < people.length; j++) if (j !== idx && this.offLine(eye, people[j].seat.head) < 0.32) out.add(j);
    return out;
  }

  /** seats worth offering: row 3, the sceptic, someone who caught you, the back row */
  seatChoices(): { label: string; idx: number }[] {
    const people = this.w.sim.people;
    const out: { label: string; idx: number }[] = [];
    const mid = (row: number) => {
      const inRow = people.map((p, i) => [p, i] as const).filter(([p]) => p.seat.row === row);
      if (!inRow.length) return -1;
      // the clearest view of the table, then the most central
      inRow.sort((a, b) => this.clearance(b[1]) - Math.abs(b[0].seat.head.x) * 0.15 - (this.clearance(a[1]) - Math.abs(a[0].seat.head.x) * 0.15));
      return inRow[0][1];
    };
    const r3 = mid(2);
    if (r3 >= 0) out.push({ label: 'Row 3', idx: r3 });
    const sc = people.findIndex((p) => p.seat.type === 'sceptic' || p.seat.type === 'rival');
    if (sc >= 0) out.push({ label: people[sc].seat.type === 'rival' ? 'The rival' : 'The sceptic', idx: sc });
    const catcher = this.rec.events.find((e) => e.kind === 'catch');
    if (catcher?.who !== undefined) out.push({ label: 'Who caught you', idx: catcher.who });
    const rows = Math.max(...people.map((p) => p.seat.row ?? 0));
    const back = mid(rows);
    if (back >= 0 && rows > 2) out.push({ label: 'Back row', idx: back });
    if (!out.length) out.push({ label: 'A seat', idx: 0 });
    return out;
  }
}

const _tbl = new THREE.Vector3(0, 1.05, -0.36);
const _hat = new THREE.Vector3(0, 0.12, 0);
