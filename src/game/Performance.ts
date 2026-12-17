import * as THREE from 'three';
import { World, SECRET_HOME, POCKET, SERVANTE, SPOTS, StageObject } from './World';
import { TrickDef, SecretKey, Beat } from './Tricks';
import { ORIENT } from '../render/Magician';
import { CATCH_AT } from '../sim/Gaze';
import { sfx } from '../audio/Sfx';
import { smooth, clamp } from '../util';
import { TABLE_TOP } from '../render/Theatre';
import { PATTER, WHISPERS } from '../audio/voiceLines';
export { PATTER };

const DUR: Record<SecretKey, number> = { A: 0.6, S: 0.9, D: 0.5 };
const CONTAINERS = new Set(['cup', 'wallet', 'lemon']);
/** how far above the table the show hand may be and still slam (the lower half of its reach) */
const SLAM_REACH = 0.36;

export interface SecretAction {
  key: SecretKey;
  fill: number;
  dur: number;
  obj: string;
  /** where the hand goes */
  dest: () => THREE.Vector3;
  into?: string;
  /** take (default), pass to the show hand, switch the two hands, hook a thread, fetch a load, load, ditch */
  mode?: 'take' | 'pass' | 'switch' | 'hook' | 'fetch' | 'load' | 'ditch';
  other?: string;
}

export type PerfResult = {
  landed: boolean;
  amazed: number;
  size: number;
  share: number;
  caught: number;
  reason: 'landed' | 'flat' | 'fumble' | 'heckled';
  /** how many saw the set-up, and how many saw the reveal (only counted when judged) */
  setupN?: number;
  revealN?: number;
  pay: number;
};

/** A trick in progress: input, the secret hand, scoring and the reveal. */
export class Performance {
  t = 0;
  moved = 0;
  flashes = 0;
  talks = 0;
  revealed = false;
  state: 'setup' | 'revealing' | 'done' = 'setup';
  beat = 0;
  action: SecretAction | null = null;
  /** the hand returns home after an action */
  private returnT = 0;
  patterCool = 0;
  patterPower = 1;
  presentT = 0;
  flourishT = 0;
  revealT = 0;
  revealTarget = '';
  private revealSeen: Float32Array;
  hitstop = 0;
  result: PerfResult | null = null;
  /** someone nearly caught you this trick and said so */
  private whispered = false;
  private murmurAt = -1;
  onWhisper: (line: string, pan: number, who: number) => void = () => {};
  heckler = -1;
  /** a secret move has been completed: set-up watching stops counting */
  secretDone = false;
  /** the secret hand has been sent out at least once this trick: nobody can catch a hand that never left home */
  secretTouched = false;
  /** levitation: the thread is on, and whether it broke */
  hooked = false;
  threadBroken = false;
  tears = 0;
  private revealDur = 0.9;
  private lastShow = new THREE.Vector3();
  private thumpT = 0;
  private faceHoldT = 0;
  /** where the slam lands: the show hand is held flat on the table through the reveal */
  private slamAt = new THREE.Vector3();
  /** events for the HUD: toasts, subtitles */
  onToast: (msg: string, kind?: 'warn' | 'good' | 'bad') => void = () => {};
  onSub: (who: string, line: string, dur?: number) => void = () => {};
  /** the big centre beat */
  onMoment: (head: string, sub: string, kind: 'good' | 'bad', dur?: number) => void = () => {};
  onBeat: (b: Beat | null, i: number) => void = () => {};
  log: { t: number; ev: string; data?: unknown }[] = [];

  constructor(public w: World, public def: TrickDef) {
    this.revealSeen = new Float32Array(w.sim.size);
    w.clearObjects();
    w.sim.resetTrick();
    w.audience.hecklers.clear();
    for (const p of w.sim.people) p.type = p.seat.type;
    def.crowd?.(w);
    w.audience.refreshColors();
    def.setup(w);
    w.magician.show.glove.setPose('display');
    w.magician.secret.target.copy(SECRET_HOME);
    w.magician.secret.orientTarget.copy(ORIENT.rest);
    w.magician.secret.glove.setPose('relax');
    w.pushTarget = 0;
    w.sim.onCatch = (p, i) => this.caught(i);
    this.lastShow.copy(w.magician.show.gripWorld());
    this.onBeat(this.currentBeat, 0);
  }

  get currentBeat(): Beat | null {
    return this.def.beats?.[this.beat] ?? null;
  }

  /** share of the house that has watched the set-up long enough */
  setupShare() {
    let n = 0;
    for (const p of this.w.sim.people) if (p.setupT >= 0.35) n++;
    return n / this.w.sim.size;
  }

  /** share of the house looking at the show hand right now */
  watchingShow() {
    return this.w.sim.popularity.get('show') ?? 0;
  }

  // ---------------- input ----------------

  click() {
    if (this.state !== 'setup') return;
    const w = this.w;
    const held = w.held('show');
    const tear = this.def.tear;
    if (held && tear && held.id === tear.obj && this.tears < tear.count) {
      // tearing is loud and big: every eye comes to it
      this.tears++;
      held.flashAge = 0;
      w.flashAge.show = 0;
      w.soundAge.show = 0;
      this.flourishT = 0.3;
      this.flashes++;
      sfx.tear();
      w.shake = 0.15;
      held.mesh.scale.setScalar(1 - this.tears * 0.18);
      if (this.tears >= tear.count) {
        held.holder = { type: 'hidden' };
        const into = w.objects.get(tear.into);
        if (into) into.holder = { type: 'show' };
      }
      this.log.push({ t: this.t, ev: 'tear' });
      return;
    }
    if (held) {
      // flash it: a turn of the wrist that catches the light
      held.flashAge = 0;
      w.flashAge.show = 0;
      this.flashes++;
      this.flourishT = 0.35;
      sfx.ting(held.kind === 'coin' ? 1 : 0.6);
      sfx.whoosh(0.6);
      this.log.push({ t: this.t, ev: 'flash' });
      return;
    }
    // empty hand: pick up what it is over, or flourish
    const grip = w.magician.show.gripWorld();
    const near = this.nearestObject(grip, 0.13, (o) => o.holder.type === 'spot' && !CONTAINERS.has(o.kind) && !this.def.fixed?.includes(o.id));
    if (near) {
      near.holder = { type: 'show' };
      sfx.whoosh(0.3);
      return;
    }
    this.flourishT = 0.45;
    w.flashAge.show = 0;
    this.flashes++;
    sfx.whoosh(1);
  }

  rightClick() {
    if (this.state !== 'setup') return;
    const w = this.w;
    const grip = w.magician.show.gripWorld();
    const held = w.held('show');
    const rev = this.def.reveal;
    if (rev.kind === 'open') {
      const c = w.objects.get(rev.obj);
      if (c && c.mesh.position.distanceTo(grip) < 0.2 && !held) {
        c.openTarget = 1;
        this.startReveal(c.id);
        return;
      }
    } else if (rev.kind === 'display' && held && held.id === rev.obj) {
      this.presentT = 1.6;
      if (held.kind === 'ringKey') sfx.clang();
      this.startReveal('show');
      return;
    } else if (rev.kind === 'float' && !held) {
      const o = w.objects.get(rev.obj);
      if (o && o.mesh.position.distanceTo(grip) < 0.24) {
        this.revealDur = 1.5;
        this.presentT = 1.6;
        this.startReveal(o.id);
        return;
      }
      if (o) return this.onToast('Hold your hand over it to raise it.');
    } else if (rev.kind === 'face' && !held) {
      // the shot: a bang, a flash at the face, something between the teeth
      sfx.bang();
      w.shake = 0.9;
      w.mouthShow = true;
      w.soundAge.face = 0;
      this.presentT = 1.4;
      this.startReveal('face');
      // a gunshot holds the room longer than a flourish
      this.revealDur = 1.0;
      return;
    } else if (rev.kind === 'slap' && !held) {
      // any hand in the lower half of its reach counts: it slams straight down onto the table
      if (w.showAim.y > TABLE_TOP + SLAM_REACH && grip.y > TABLE_TOP + SLAM_REACH) return this.onToast('Too high. Lower your hand to the table, then press R.', 'warn');
      this.slamAt.set(clamp(grip.x, -0.4, 0.5), TABLE_TOP + 0.05, clamp(grip.z, -0.6, -0.1));
      w.showAim.copy(this.slamAt);
      sfx.slap();
      w.shake = 0.7;
      this.presentT = 1.4;
      this.revealDur = 0.9;
      this.startReveal('secret');
      return;
    }
    if (held) {
      // set it down on the nearest spot
      let best = '';
      let bd = 0.25;
      for (const [k, v] of Object.entries(SPOTS)) {
        const d = v.distanceTo(grip);
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      if (best) {
        held.holder = { type: 'spot', ref: best };
        sfx.whoosh(0.25);
        return;
      }
      this.onToast('Move over the table to set it down.');
      return;
    }
    // an open, empty hand
    this.presentT = 1.4;
    if (rev.kind === 'present') this.startReveal(rev.target ?? 'show');
  }

  patter() {
    if (this.state === 'done') return;
    if (this.patterCool > 0) {
      this.onToast('Still catching your breath.');
      return;
    }
    const w = this.w;
    // a line of patter holds the room for a couple of seconds: long enough to do one move in
    w.talking = 2.6;
    w.talkPower = this.patterPower;
    this.patterPower *= 0.75;
    this.patterCool = 4;
    this.talks++;
    this.onSub('You', PATTER[(Math.random() * PATTER.length) | 0], 1.6);
    this.log.push({ t: this.t, ev: 'patter' });
  }

  /** a tap starts a secret move and it runs on its own; the same key again pulls the hand back */
  keyDown(k: SecretKey) {
    if (this.state !== 'setup') return;
    // the first trick is a lesson: the hidden hand waits for its step, so an early press is a hint, not a heckle
    const lesson = this.def.beats?.some((b) => b.holdFace);
    const steal = this.def.beats?.findIndex((b) => b.holdFace) ?? -1;
    if (lesson && !this.action && this.beat < steal) {
      this.onToast(this.beat === steal - 1 ? 'Talk first. Press Space so every eye goes to your face.' : 'Not yet. Do this step first.');
      return;
    }
    if (this.action) {
      if (this.action.key === k && this.action.fill < 1) {
        this.action = null;
        this.returnT = 0.25;
        this.onToast('Pulled back.');
        this.log.push({ t: this.t, ev: 'secret-abort', data: k });
      }
      return;
    }
    const w = this.w;
    const secretHeld = w.held('secret');
    if (k === 'A') {
      const showHeld = w.held('show');
      if (secretHeld) {
        // the hands meet: pass the load up, or swap what each hand holds
        const other = showHeld?.id;
        this.action = {
          key: 'A',
          fill: 0,
          dur: DUR.A,
          obj: secretHeld.id,
          other,
          mode: showHeld ? 'switch' : 'pass',
          dest: () => w.magician.show.gripWorld().add(new THREE.Vector3(-0.04, -0.03, 0.03)),
        };
        sfx.rustle(true);
        this.log.push({ t: this.t, ev: 'secret-start', data: k });
        return;
      }
      if (this.def.hook && !this.hooked) {
        const id = this.def.hook;
        const o = w.objects.get(id);
        if (o) {
          this.action = { key: 'A', fill: 0, dur: DUR.A, obj: id, mode: 'hook', dest: () => w.objects.get(id)!.mesh.position.clone().add(new THREE.Vector3(-0.03, 0.03, 0.05)) };
          sfx.rustle(true);
          this.log.push({ t: this.t, ev: 'secret-start', data: k });
          return;
        }
      }
      let src: StageObject | null = w.held('show');
      const loose = (o: StageObject) => o.holder.type === 'spot' && !CONTAINERS.has(o.kind) && !this.def.fixed?.includes(o.id);
      if (!src) src = this.nearestObject(w.magician.show.gripWorld(), 0.16, loose);
      // or the other hand reaches for whatever lies on the mat
      if (!src) src = this.nearestObject(SECRET_HOME, 0.75, loose);
      if (!src) return this.onToast('Nothing to take.');
      const id = src.id;
      this.action = {
        key: 'A',
        fill: 0,
        dur: DUR.A,
        obj: id,
        dest: () => {
          const o = w.objects.get(id)!;
          return (o.holder.type === 'show' ? w.magician.show.gripWorld() : o.mesh.position.clone()).add(new THREE.Vector3(-0.045, -0.02, 0.03));
        },
      };
    } else if (k === 'S') {
      if (!secretHeld) {
        const lf = this.def.loadFrom ? w.objects.get(this.def.loadFrom) : null;
        if (lf && lf.holder.type === 'hidden') {
          // fetch the load from the servante behind the table
          this.action = { key: 'S', fill: 0, dur: DUR.S, obj: lf.id, mode: 'fetch', dest: () => SERVANTE.clone() };
          sfx.rustle(true);
          this.log.push({ t: this.t, ev: 'secret-start', data: k });
          return;
        }
        return this.onToast('Nothing palmed to load.');
      }
      if (this.def.loadInto === 'mouth') {
        this.action = { key: 'S', fill: 0, dur: DUR.S, obj: secretHeld.id, into: 'mouth', mode: 'load', dest: () => w.magician.facePos(new THREE.Vector3()).add(new THREE.Vector3(0.0, -0.08, -0.06)) };
        sfx.rustle(true);
        this.log.push({ t: this.t, ev: 'secret-start', data: k });
        return;
      }
      const into = this.def.loadInto && w.objects.get(this.def.loadInto) ? this.def.loadInto : this.nearestContainer();
      if (!into) return this.onToast('Nowhere to load it.');
      this.action = {
        key: 'S',
        fill: 0,
        dur: DUR.S,
        obj: secretHeld.id,
        into,
        dest: () => w.objects.get(into)!.mesh.position.clone().add(new THREE.Vector3(-0.02, 0.05, 0.07)),
      };
    } else {
      if (!secretHeld) return this.onToast('Nothing to ditch.');
      const to = this.def.ditchTo === 'servante' ? SERVANTE : POCKET;
      this.action = { key: 'D', fill: 0, dur: DUR.D, obj: secretHeld.id, dest: () => to.clone() };
    }
    sfx.rustle(true);
    this.log.push({ t: this.t, ev: 'secret-start', data: k });
  }

  /** moves no longer need a held key (trackpads, one hand on the pad) */
  keyUp(_k: SecretKey) {}

  /** world time runs slow for a beat at the reveal */
  timeScale() {
    return this.hitstop > 0 ? 0.05 : 1;
  }

  // ---------------- per frame ----------------

  update(dt: number) {
    const w = this.w;
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      dt *= 0.05;
    }
    this.t += dt;
    this.patterCool = Math.max(0, this.patterCool - dt);
    // the room warms back up to your voice between lines
    this.patterPower = Math.min(1, this.patterPower + dt * 0.06);
    // the first take is taught, not tested: the house waits on your face until it is done
    // and keeps holding a moment after, while the hand carries the coin home
    if (this.currentBeat?.holdFace && this.talks > 0) this.faceHoldT = 1.2;
    this.faceHoldT = Math.max(0, this.faceHoldT - dt);
    if (this.faceHoldT > 0) {
      w.talking = Math.max(w.talking, 0.4);
      w.talkPower = Math.max(w.talkPower, 1);
    }
    this.presentT = Math.max(0, this.presentT - dt);
    this.flourishT = Math.max(0, this.flourishT - dt);
    const showGrip = w.magician.show.gripWorld();
    this.moved += showGrip.distanceTo(this.lastShow);
    this.lastShow.copy(showGrip);

    // ---- the show hand's attitude ----
    const held = w.held('show');
    if (this.presentT > 0) {
      w.showOrient = 'present';
      w.showPose = 'open';
    } else if (this.flourishT > 0) {
      w.showOrient = held ? 'showOff' : 'present';
      w.showPose = held ? (held.kind === 'card' ? 'pinch' : 'display') : 'flourish';
    } else if (held) {
      w.showOrient = 'showOff';
      w.showPose = held.kind === 'card' || held.kind === 'paper' ? 'pinch' : held.kind === 'cup' ? 'claw' : 'display';
    } else {
      w.showOrient = 'rest';
      w.showPose = 'relax';
    }

    // ---- the secret hand ----
    const sec = w.magician.secret;
    const gripOff = sec.gripWorld().sub(sec.glove.root.position);
    const a = this.action;
    if (a) {
      a.fill = Math.min(1, a.fill + dt / a.dur);
      const travel = smooth(clamp(a.fill / 0.3, 0, 1));
      const dest = a.dest().sub(gripOff);
      sec.target.copy(SECRET_HOME).lerp(dest, travel);
      sec.orientTarget.copy(a.key === 'D' ? ORIENT.pocket : ORIENT.steal);
      sec.glove.setPose(a.fill > 0.8 ? 'cup' : 'claw', 20);
      w.sim.secretPoint = sec.gripWorld();
      if (a.fill >= 1) this.complete(a);
    } else {
      if (this.returnT > 0) this.returnT -= dt;
      sec.target.lerp(SECRET_HOME, 1 - Math.exp(-16 * dt));
      sec.orientTarget.copy(ORIENT.rest);
      sec.glove.setPose(w.held('secret') ? 'cup' : 'relax');
      // the hand is a secret move until it's home again
      w.sim.secretPoint = sec.gripWorld().distanceTo(SECRET_HOME) > 0.06 + gripOff.length() ? sec.gripWorld() : null;
    }

    // the lesson steal is taught, not tested: while the house is held on your face nobody can spot it
    if (this.action) this.secretTouched = true;
    w.sim.secretLive = this.secretTouched && this.state === 'setup' && !(this.faceHoldT > 0 && (this.currentBeat?.holdFace || !!this.def.beats?.some((b) => b.holdFace)));
    // ---- what counts as the set-up ----
    w.sim.setupActive = this.state === 'setup' && !this.secretDone;
    w.sim.setupIds.clear();
    for (const id of Array.isArray(this.def.setupObj) ? this.def.setupObj : [this.def.setupObj]) {
      if (id === 'show' || id === 'face') {
        w.sim.setupIds.add(id);
        continue;
      }
      const so = w.objects.get(id);
      if (so && so.mesh.visible) w.sim.setupIds.add(so.holder.type === 'show' ? 'show' : so.holder.type === 'secret' ? 'secret' : so.id);
      // pointing at it counts: eyes on a hand that rests on the object are on the object
      if (so && so.holder.type === 'spot' && so.mesh.position.distanceTo(w.magician.show.gripWorld()) < 0.16) w.sim.setupIds.add('show');
    }

    // ---- suspicion heartbeat ----
    let maxS = 0;
    for (const p of w.sim.people) if (!p.caught) maxS = Math.max(maxS, p.suspicion / CATCH_AT);
    this.thumpT -= dt;
    if (maxS > 0.25 && this.thumpT <= 0) {
      sfx.thump(maxS);
      this.thumpT = 0.75 - maxS * 0.35;
    }
    // the house hears it before you do: the murmur rises with the closest catch
    const mur = Math.round((0.12 + 0.4 * Math.min(1, maxS)) * 20) / 20;
    if (mur !== this.murmurAt) {
      this.murmurAt = mur;
      sfx.murmurLevel(mur);
    }
    // and the one who nearly has you says so, under their breath, once a trick
    if (!this.whispered && this.state !== 'done') {
      const people = w.sim.people;
      for (let i = 0; i < people.length; i++) {
        const p = people[i];
        if (p.caught || p.suspicion / CATCH_AT < 0.62) continue;
        const pool = WHISPERS[p.type] ?? WHISPERS.casual;
        this.whispered = true;
        this.onWhisper(pool[(Math.random() * pool.length) | 0], p.eye.x / 6, i);
        break;
      }
    }

    // ---- the reveal window ----
    if (this.state === 'revealing') {
      this.revealT += dt;
      const rev = this.def.reveal;
      if (rev.kind === 'float') {
        const o = w.objects.get(rev.obj);
        // the thread runs from your still hand: move it and the card falls
        if (this.hooked && w.secretSpeed > 0.35 && !this.threadBroken) {
          this.threadBroken = true;
          sfx.thump(0.6);
          this.onToast('The thread snapped. Keep your other hand still.', 'bad');
        }
        if (o) {
          const up = this.hooked && !this.threadBroken ? smooth(clamp(this.revealT / 0.9, 0, 1)) * 0.2 : 0;
          o.restOffset.y = up + (up > 0 ? Math.sin(this.revealT * 3.1) * 0.008 : 0);
          o.restRot.z = up > 0 ? Math.sin(this.revealT * 1.7) * 0.25 : o.restRot.z;
          if (up > 0) o.flashAge = Math.min(o.flashAge, 0.2);
        }
      } else if (rev.kind === 'slap') {
        // the show hand stays slammed flat on the table, wherever the mouse drifts
        w.showAim.copy(this.slamAt);
        // the secret hand comes up from under the table with the coin
        const sec = w.magician.secret;
        sec.target.copy(new THREE.Vector3(-0.2, TABLE_TOP + 0.2, -0.5));
        sec.orientTarget.copy(ORIENT.showOff);
        sec.glove.setPose('display');
        if (this.revealT > 0.15) w.flashAge.secret = Math.min(w.flashAge.secret, 0.1);
      }
      const people = w.sim.people;
      for (let i = 0; i < people.length; i++) if (people[i].target === this.revealTarget) this.revealSeen[i] += dt;
      if (this.revealT >= this.revealDur) this.judge();
    }

    // ---- guidance ----
    const b = this.currentBeat;
    if (b && b.done(this)) {
      this.beat++;
      this.onBeat(this.currentBeat, this.beat);
    }
  }

  private complete(a: SecretAction) {
    const w = this.w;
    const o = w.objects.get(a.obj);
    this.action = null;
    this.returnT = 0.3;
    if (!o) return;
    if (a.mode === 'hook') {
      this.hooked = true;
      w.threadObj = a.obj;
      this.secretDone = true;
    } else if (a.mode === 'pass') {
      o.holder = { type: 'show' };
      this.secretDone = true;
    } else if (a.mode === 'switch') {
      o.holder = { type: 'show' };
      const other = a.other ? w.objects.get(a.other) : null;
      if (other) other.holder = { type: 'secret' };
      this.secretDone = true;
    } else if (a.mode === 'fetch') {
      o.holder = { type: 'secret' };
    } else if (a.key === 'A') {
      o.holder = { type: 'secret' };
      this.secretDone = true;
    } else if (a.key === 'S') {
      o.holder = { type: 'inside', ref: a.into };
    } else {
      o.holder = { type: this.def.ditchTo === 'servante' ? 'hidden' : 'pocket' };
    }
    this.log.push({ t: this.t, ev: 'secret-done', data: a.key });
    if (w.sim.seeing === 0) {
      sfx.ting(1.5);
      this.onToast(a.key === 'A' ? 'Clean. Nobody saw the steal.' : a.key === 'S' ? 'Loaded. Nobody saw.' : 'Gone. Nobody saw.', 'good');
    }
  }

  private startReveal(target: string) {
    if (this.state !== 'setup') return;
    this.state = 'revealing';
    this.revealed = true;
    this.revealTarget = target;
    this.revealT = 0;
    this.revealSeen.fill(0);
    // the reveal is the moment: talk stops and every eye goes where the magic is
    this.faceHoldT = 0;
    this.w.talking = 0;
    // the room holds its breath: near stillness, then the gasp
    this.hitstop = 0.3;
    this.w.pushTarget = 1;
    // the reveal is a gesture: a snap of the hand that pulls the eye
    if (target === 'show') this.w.flashAge.show = 0;
    else {
      const o = this.w.objects.get(target);
      if (o) o.flashAge = 0;
    }
    if (target === 'face') this.w.flashAge.face = 0;
    if (target === 'secret') this.w.flashAge.secret = 0;
    this.def.onReveal?.(this.w, this);
    sfx.shimmer();
    this.log.push({ t: this.t, ev: 'reveal', data: target });
  }

  private judge() {
    const w = this.w;
    this.state = 'done';
    const people = w.sim.people;
    const valid = this.def.success(w, this);
    let amazed = 0;
    let setupN = 0;
    let revealN = 0;
    for (let i = 0; i < people.length; i++) {
      const p = people[i];
      const sawSetup = p.setupT >= 0.35;
      const sawReveal = this.revealSeen[i] >= 0.2;
      if (sawSetup) setupN++;
      if (sawReveal) revealN++;
      p.amazed = valid && sawSetup && sawReveal && !p.caught && p.suspicion < 0.35 && p.type !== 'camera';
      if (p.amazed) amazed++;
    }
    const size = people.filter((p) => p.type !== 'camera').length;
    const share = amazed / Math.max(1, size);
    const landed = valid && share >= 0.6;
    const reason: PerfResult['reason'] = !valid ? 'fumble' : landed ? 'landed' : 'flat';
    if (!valid) {
      sfx.laugh();
      this.onToast(this.def.fumble, 'bad');
    } else if (landed) {
      sfx.gasp(0.6 + share);
      w.audience.applause = 0.3 + share;
      w.audience.gasp = Math.min(1, 0.5 + share * 0.6);
    } else {
      sfx.groan();
      w.audience.applause = 0.15;
    }
    this.result = {
      landed,
      amazed,
      size,
      share,
      caught: w.sim.caughtThisTrick,
      reason,
      pay: landed ? Math.round(this.def.pay * (0.6 + share)) : 0,
      setupN,
      revealN,
    };
    this.log.push({ t: this.t, ev: 'judge', data: this.result });
  }

  private caught(i: number) {
    const w = this.w;
    if (this.state === 'done') return;
    sfx.caught();
    const row = w.sim.people[i].seat.row;
    const left = 3 - w.sim.caughtThisTrick;
    this.onMoment(row !== undefined ? `Row ${row + 1} saw that` : 'Someone saw that', left > 0 ? `${left} more and they heckle` : '', 'bad', 1.3);
    w.shake = 0.6;
    this.log.push({ t: this.t, ev: 'catch', data: i });
    if (w.sim.caughtThisTrick >= 3) this.heckle();
  }

  private heckle() {
    const w = this.w;
    let best = 0;
    let bs = -1;
    w.sim.people.forEach((p, i) => {
      if (p.caught && p.suspicion > bs) {
        bs = p.suspicion;
        best = i;
      }
    });
    this.heckler = best;
    w.sim.secretLive = false;
    w.audience.hecklers.add(best);
    this.action = null;
    this.state = 'done';
    sfx.laugh();
    this.onSub('Heckler', this.def.heckle, 3.2);
    const size = w.sim.people.filter((p) => p.type !== 'camera').length;
    this.result = { landed: false, amazed: 0, size, share: 0, caught: w.sim.caughtThisTrick, reason: 'heckled', pay: 0 };
    this.log.push({ t: this.t, ev: 'heckle', data: best });
  }

  private nearestObject(p: THREE.Vector3, r: number, ok: (o: StageObject) => boolean) {
    let best: StageObject | null = null;
    let bd = r;
    for (const o of this.w.objects.values()) {
      if (!ok(o)) continue;
      const d = o.mesh.position.distanceTo(p);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  private nearestContainer() {
    const sec = this.w.magician.secret.gripWorld();
    return this.nearestObject(sec, 2, (o) => CONTAINERS.has(o.kind))?.id ?? null;
  }
}

