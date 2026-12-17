import * as THREE from 'three';
import { Theatre, TABLE_POS, TABLE_TOP } from '../render/Theatre';
import { Magician, ORIENT, OrientName, BODY_LAYER } from '../render/Magician';
import { AudienceView } from '../render/Audience';
import { GazeLight } from '../render/GazeLight';
import { GazeSim, Target } from '../sim/Gaze';
import { Venue } from './venues';
import { gold, makeProp, PropKind } from '../render/Props';
import { PoseName } from '../render/Hand';
import { clamp, damp, noise1, smooth } from '../util';
import { Gimmicks } from './Gimmicks';

export type HolderType = 'show' | 'secret' | 'spot' | 'pocket' | 'hidden' | 'inside' | 'free';
export interface Holder {
  type: HolderType;
  /** spot name, or the object id it is inside */
  ref?: string;
}

export interface StageObject {
  id: string;
  kind: PropKind;
  mesh: THREE.Object3D;
  holder: Holder;
  /** extra local offset/rotation when resting on a spot */
  restRot: THREE.Euler;
  restOffset: THREE.Vector3;
  heldRot: THREE.Euler;
  visible: boolean;
  bright: boolean;
  /** set by tricks: flash/sound events make it eye-catching */
  flashAge: number;
  soundAge: number;
  lastPos: THREE.Vector3;
  speed: number;
  /** containers (cup, wallet, lemon) can be lifted/opened */
  open: number;
  openTarget: number;
}

/** named places on the close-up mat */
export const SPOTS: Record<string, THREE.Vector3> = {
  left: new THREE.Vector3(-0.27, TABLE_TOP + 0.005, -0.42),
  mid: new THREE.Vector3(0.0, TABLE_TOP + 0.005, -0.44),
  right: new THREE.Vector3(0.27, TABLE_TOP + 0.005, -0.42),
  front: new THREE.Vector3(0.05, TABLE_TOP + 0.005, -0.56),
  back: new THREE.Vector3(-0.05, TABLE_TOP + 0.005, -0.24),
};
export const POCKET = new THREE.Vector3(-0.27, 0.98, 0.16);
export const SERVANTE = new THREE.Vector3(-0.36, 0.86, -0.1);

/** the secret hand's resting place: relaxed by the left hip, partly behind the table */
export const SECRET_HOME = new THREE.Vector3(-0.26, 1.03, -0.26);

/** each house has its own upholstery, so four theatres do not read as one */
const SEAT_COLOR: Record<string, number> = { palace: 0x6a1410, cruise: 0x13284a, theatre: 0x5a0c18, vegas: 0x3c0e4a };

export class World {
  private audDt = 0;
  private audN = 0;
  scene = new THREE.Scene();
  theatre: Theatre;
  magician: Magician;
  sim: GazeSim;
  audience: AudienceView;
  /** where the house is looking, painted on the table */
  gazeLight: GazeLight;
  objects = new Map<string, StageObject>();
  camera: THREE.PerspectiveCamera;
  /** an over-the-shoulder camera with a slow sway, pushes in on reveals */
  camBase = new THREE.Vector3(0.04, 1.98, 0.5);
  camLook = new THREE.Vector3(0.0, 0.66, -1.5);
  push = 0;
  pushTarget = 0;
  shake = 0;
  t = 0;
  talking = 0;
  /** smoothed hand speeds (m/s) the audience reacts to */
  showSpeed = 0;
  secretSpeed = 0;
  talkPower = 1;
  /** temporary attention magnets (dove, bang, spotlight, assistant) */
  extraTargets: Target[] = [];
  /** noise from the house itself: a drunk shouting, a phone going off */
  crowdTargets: Target[] = [];
  /** the spotlight's extra pull on the show hand */
  showBoost = 0;
  fx!: Gimmicks;
  /** Vegas: the crew's camera feeds the big screen and a monitor at your feet */
  feed: { rt: THREE.WebGLRenderTarget; cam: THREE.PerspectiveCamera; screens: THREE.Object3D[]; aim: THREE.Vector3 } | null = null;
  flashAge = { show: 9, secret: 9, face: 9 };
  soundAge = { show: 9, face: 9 };
  targets: Target[] = [];
  /** cursor-driven target for the show hand */
  showAim = new THREE.Vector3(0.18, 1.18, -0.3);
  showOrient: OrientName = 'rest';
  showPose: PoseName = 'relax';
  /** the bullet catch: something shows between your teeth */
  mouthShow = false;
  /** levitation: the object on the thread (the thread is seen only in replays) */
  threadObj: string | null = null;
  private thread: THREE.Line;
  constructor(public venue: Venue) {
    this.scene.background = new THREE.Color(0x020102);
    this.scene.fog = new THREE.FogExp2(0x030203, 0.018);
    this.theatre = new Theatre(venue, gold());
    this.scene.add(this.theatre.group);
    this.magician = new Magician();
    this.magician.attach(this.scene);
    this.sim = new GazeSim(venue.seats, venue.id.length * 13);
    this.audience = new AudienceView(this.sim, venue.curtain, venue.kind === 'bar', SEAT_COLOR[venue.id] ?? 0x5a0c18);
    this.scene.add(this.audience.group);
    this.gazeLight = new GazeLight(this.sim);
    this.gazeLight.attach(this.audience.beams);
    this.camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.05, 80);
    // a standing street crowd: look a little higher so their faces are in the picture
    if (venue.kind === 'street') this.camLook.y += 0.17;
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(this.camLook);

    this.magician.show.target.copy(this.showAim);
    this.magician.show.orientTarget.copy(ORIENT.rest);
    this.magician.secret.target.copy(SECRET_HOME);
    this.magician.secret.orientTarget.copy(ORIENT.rest);
    this.magician.snap();
    this.thread = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xfff2d0, transparent: true, opacity: 0.55, toneMapped: false }));
    this.thread.frustumCulled = false;
    this.thread.layers.set(BODY_LAYER);
    this.thread.visible = false;
    this.scene.add(this.thread);
    this.fx = new Gimmicks(this);
    this.scene.add(this.fx.group);
    if (venue.kind === 'vegas') this.buildFeed();
  }

  private buildFeed() {
    const rt = new THREE.WebGLRenderTarget(512, 288, { type: THREE.HalfFloatType });
    const cam = new THREE.PerspectiveCamera(15, 16 / 9, 0.05, 40);
    cam.layers.enable(BODY_LAYER);
    cam.position.set(2.5, 1.55, -2.35);
    const mat = new THREE.MeshBasicMaterial({ map: rt.texture, toneMapped: true });
    mat.color.setScalar(1.35);
    mat.side = THREE.DoubleSide;
    const screens: THREE.Object3D[] = [];
    const big = this.theatre.bigScreen;
    if (big) {
      big.material = mat;
      screens.push(big);
    }
    // a confidence monitor on the stage lip, angled up at you
    const wedge = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.26), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.5, metalness: 0.3 }));
    wedge.add(box);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.304), mat);
    face.position.z = 0.131;
    wedge.add(face);
    const tally = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false }));
    tally.position.set(0.25, 0.15, 0.132);
    wedge.add(tally);
    wedge.position.set(0.82, 0.2, -1.32);
    wedge.lookAt(this.camBase);
    this.scene.add(wedge);
    screens.push(face);
    // the crew's camera sees hands, not the gaze beams you see
    screens.push(this.audience.beams);
    this.feed = { rt, cam, screens, aim: this.magician.show.gripWorld(new THREE.Vector3()) };
  }

  addObject(id: string, kind: PropKind, holder: Holder, opts: { rank?: string; suit?: '♠' | '♥' | '♦' | '♣'; color?: number; bright?: boolean; restRot?: THREE.Euler; heldRot?: THREE.Euler; restOffset?: THREE.Vector3 } = {}) {
    const mesh = makeProp(kind, opts);
    this.scene.add(mesh);
    const o: StageObject = {
      id,
      kind,
      mesh,
      holder,
      restRot: opts.restRot ?? defaultRest(kind),
      restOffset: opts.restOffset ?? new THREE.Vector3(),
      heldRot: opts.heldRot ?? defaultHeld(kind),
      visible: true,
      bright: opts.bright ?? (kind === 'coin' || kind === 'ring' || kind === 'ringKey' || kind === 'zombie'),
      flashAge: 9,
      soundAge: 9,
      lastPos: new THREE.Vector3(),
      speed: 0,
      open: 0,
      openTarget: 0,
    };
    this.objects.set(id, o);
    this.placeObject(o, 1, 0);
    return o;
  }

  clearObjects() {
    for (const o of this.objects.values()) this.scene.remove(o.mesh);
    this.objects.clear();
    this.mouthShow = false;
    this.threadObj = null;
    this.fx?.reset();
  }

  anchorOf(h: Holder, out = new THREE.Vector3()): THREE.Vector3 {
    switch (h.type) {
      case 'show':
        return this.magician.show.gripWorld(out);
      case 'secret':
        return this.magician.secret.gripWorld(out);
      case 'pocket':
        return out.copy(POCKET);
      case 'spot':
        return out.copy(SPOTS[h.ref!] ?? TABLE_POS);
      case 'inside': {
        if (h.ref === 'mouth') return this.magician.jaw.getWorldPosition(out);
        const o = this.objects.get(h.ref!);
        return o ? out.copy(o.mesh.position) : out.copy(TABLE_POS);
      }
      default:
        return out.copy(POCKET);
    }
  }

  /** where a reference points: 'show', 'secret', 'face', 'pocket', 'servante', a spot, or an object id */
  locate(ref: string, out = new THREE.Vector3()): THREE.Vector3 {
    if (ref === 'show') return this.magician.show.gripWorld(out);
    if (ref === 'secret') return this.magician.secret.gripWorld(out);
    if (ref === 'face') return this.magician.facePos(out);
    if (ref === 'pocket') return out.copy(POCKET);
    if (ref === 'servante') return out.copy(SERVANTE);
    if (SPOTS[ref]) return out.copy(SPOTS[ref]);
    const o = this.objects.get(ref);
    if (o) return out.copy(o.mesh.position);
    return out.copy(TABLE_POS);
  }

  private placeObject(o: StageObject, k: number, dt: number) {
    const h = o.holder;
    const m = o.mesh;
    const target = this.anchorOf(h, new THREE.Vector3());
    let q = new THREE.Quaternion();
    if (h.type === 'show' || h.type === 'secret') {
      const rig = h.type === 'show' ? this.magician.show : this.magician.secret;
      q.copy(rig.glove.root.quaternion).multiply(new THREE.Quaternion().setFromEuler(o.heldRot));
    } else {
      q.setFromEuler(o.restRot);
      target.add(o.restOffset);
      // containers lift when opened (cups rise, wallets open their lid)
      if (o.kind === 'cup') target.y += smooth(o.open) * 0.13;
      // a cut lemon falls open on its side
      if (o.kind === 'lemon' && o.open > 0.01) {
        target.x -= smooth(o.open) * 0.05;
        q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, smooth(o.open) * 1.3)));
      }
      // something inside an opened container shows itself
      if (h.type === 'inside') {
        const c = this.objects.get(h.ref!);
        if (c) {
          target.copy(c.mesh.position);
          if (c.kind === 'cup') target.y = c.mesh.position.y - smooth(c.open) * 0.13 + 0.02;
          else if (c.kind === 'lemon') target.y += 0.02 + smooth(c.open) * 0.04;
          else target.y += 0.012 + smooth(c.open) * 0.05;
        }
      }
    }
    m.position.lerp(target, k);
    m.quaternion.slerp(q, k);
    if (h.type === 'inside' && h.ref === 'mouth') {
      // clenched across the teeth
      target.copy(this.magician.jaw.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, 0.004, -0.006));
      q.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
    }
    const inOpen = h.type === 'inside' && (h.ref === 'mouth' ? this.mouthShow : (this.objects.get(h.ref!)?.open ?? 0) > 0.35);
    const hidden = h.type === 'pocket' || h.type === 'hidden' || (h.type === 'inside' && !inOpen);
    m.visible = o.visible && !hidden;
    if (dt > 0) {
      const v = o.lastPos.lengthSq() === 0 ? 0 : m.position.distanceTo(o.lastPos) / dt;
      o.speed += (Math.min(v, 6) - o.speed) * (1 - Math.exp(-dt / 0.12));
      o.lastPos.copy(m.position);
    }
    if (o.kind === 'wallet') {
      const lid = m.getObjectByName('lid');
      if (lid) lid.rotation.x = -smooth(o.open) * 2.2;
    }
    if (o.kind === 'cup' && h.type === 'show') {
      // a cup in the hand is held mouth-down at the fingertips
      m.quaternion.copy(new THREE.Quaternion());
    }
  }

  flashObject(id: string) {
    const o = this.objects.get(id);
    if (o) o.flashAge = 0;
  }

  buildTargets(): Target[] {
    const T: Target[] = [];
    const show = this.magician.show;
    const secret = this.magician.secret;
    const showSpeed = this.showSpeed;
    const secretSpeed = this.secretSpeed;
    T.push({ id: 'show', pos: show.gripWorld(new THREE.Vector3()), speed: showSpeed, flashAge: this.flashAge.show, soundAge: this.soundAge.show, bright: this.heldBright('show'), hands: false, base: this.showBoost });
    T.push({
      id: 'secret',
      pos: secret.gripWorld(new THREE.Vector3()),
      speed: secretSpeed,
      motionGain: 0.35,
      flashAge: this.flashAge.secret,
      soundAge: 9,
      stillHand: secretSpeed < 0.12 || showSpeed > secretSpeed * 2,
      secretHand: true,
    });
    T.push({ id: 'face', pos: this.magician.facePos(new THREE.Vector3()), speed: 0, flashAge: this.flashAge.face, soundAge: this.soundAge.face, face: true, talk: this.talking > 0 ? this.talkPower : 0 });
    // cameras aim between the hands
    const mid = show.gripWorld(new THREE.Vector3()).add(secret.gripWorld(new THREE.Vector3())).multiplyScalar(0.5);
    T.push({ id: 'hands', pos: mid, speed: 0, flashAge: 9, soundAge: 9, hands: true, base: -5 });
    for (const o of this.objects.values()) {
      if (o.holder.type === 'show' || o.holder.type === 'secret' || !o.mesh.visible) continue;
      T.push({ id: o.id, pos: o.mesh.position.clone(), speed: o.speed, flashAge: o.flashAge, soundAge: o.soundAge, bright: o.bright, base: 0.12 });
    }
    T.push(...this.extraTargets, ...this.crowdTargets);
    this.targets = T;
    return T;
  }

  heldBright(h: 'show' | 'secret') {
    for (const o of this.objects.values()) if (o.holder.type === h && o.bright) return true;
    return false;
  }

  /** the object currently in a holder, if any */
  held(h: 'show' | 'secret'): StageObject | null {
    for (const o of this.objects.values()) if (o.holder.type === h) return o;
    return null;
  }

  update(dt: number) {
    this.t += dt;
    this.talking = Math.max(0, this.talking - dt);
    {
      const k = 1 - Math.exp(-dt / 0.12);
      this.showSpeed += (Math.min(6, this.magician.show.velocity.length()) - this.showSpeed) * k;
      this.secretSpeed += (Math.min(6, this.magician.secret.velocity.length()) - this.secretSpeed) * k;
    }
    this.flashAge.show += dt;
    this.flashAge.secret += dt;
    this.flashAge.face += dt;
    this.soundAge.show += dt;
    this.soundAge.face += dt;
    for (const e of this.crowdTargets) {
      e.flashAge += dt;
      e.soundAge += dt;
    }
    this.crowdTargets = this.crowdTargets.filter((e) => e.soundAge < 1.3);
    for (const e of this.extraTargets) {
      e.flashAge += dt;
      e.soundAge += dt;
    }
    const m = this.magician;
    m.show.target.copy(this.showAim);
    m.show.orientTarget.copy(ORIENT[this.showOrient]);
    m.show.glove.setPose(this.showPose);
    m.update(dt, this.talking > 0);
    for (const o of this.objects.values()) {
      o.flashAge += dt;
      o.soundAge += dt;
      o.open = damp(o.open, o.openTarget, 7, dt);
      this.placeObject(o, 1 - Math.exp(-26 * dt), dt);
    }
    // ---- camera: weighted sway, push in on reveals ----
    this.push = damp(this.push, this.pushTarget, 2.2, dt);
    this.shake = Math.max(0, this.shake - dt * 2);
    const sway = new THREE.Vector3(noise1(this.t * 0.16, 1) * 0.035, noise1(this.t * 0.13, 2) * 0.02, 0);
    const pushVec = new THREE.Vector3().subVectors(m.show.gripWorld(new THREE.Vector3()), this.camBase).multiplyScalar(0.22 * this.push);
    this.camera.position.copy(this.camBase).add(sway).add(pushVec);
    const look = this.camLook.clone().lerp(m.show.gripWorld(new THREE.Vector3()).add(new THREE.Vector3(0, 0.15, -1.5)), 0.25 + 0.2 * this.push);
    look.x += noise1(this.t * 0.9, 7) * this.shake * 0.05;
    look.y += noise1(this.t * 1.1, 8) * this.shake * 0.05;
    this.camera.lookAt(look);
    // the thread: only the replay cameras can see it
    const th = this.threadObj ? this.objects.get(this.threadObj) : null;
    this.thread.visible = !!th;
    if (th) {
      const pos = this.thread.geometry.attributes.position as THREE.BufferAttribute;
      const a = m.secret.gripWorld(new THREE.Vector3());
      pos.setXYZ(0, a.x, a.y, a.z);
      pos.setXYZ(1, th.mesh.position.x, th.mesh.position.y + 0.004, th.mesh.position.z);
      pos.needsUpdate = true;
    }
    this.theatre.update(dt);
    this.fx.update(dt);
    if (this.feed) {
      // the operator follows the show hand, a little behind it
      const f = this.feed;
      f.aim.lerp(m.show.gripWorld(new THREE.Vector3()), 1 - Math.exp(-4 * dt));
      f.cam.lookAt(f.aim);
    }
    // no gaze through a closed curtain
    const c = this.theatre.curtain;
    this.audience.beamMaster = c ? smooth(clamp((c.open - 0.55) / 0.45, 0, 1)) : 1;
    // where the hands are, so the beams that matter are shown
    this.audience.focus = [m.show.gripWorld(new THREE.Vector3()), m.secret.gripWorld(new THREE.Vector3()), m.facePos(new THREE.Vector3())];
    // the crowd moves at half rate, which halves the GPU uploads
    this.audDt += dt;
    this.audN++;
    if (this.audN % 2 === 0) { this.audience.update(this.audDt); this.audDt = 0; }
    this.gazeLight.master = this.audience.beamMaster;
    this.gazeLight.hidden = this.audience.hidden;
    this.gazeLight.update(dt, this.sim.secretPoint);
    void clamp;
  }
}

function defaultRest(kind: PropKind) {
  switch (kind) {
    case 'coin':
      return new THREE.Euler(-Math.PI / 2, 0, 0);
    case 'card':
      return new THREE.Euler(-Math.PI / 2, 0, 0.1);
    case 'paper':
      return new THREE.Euler(-Math.PI / 2, 0, 0.05);
    case 'ring':
    case 'ringKey':
      return new THREE.Euler(-Math.PI / 2, 0, 0);
    case 'wand':
      return new THREE.Euler(0, 0.4, Math.PI / 2);
    default:
      return new THREE.Euler(0, 0, 0);
  }
}
function defaultHeld(kind: PropKind) {
  switch (kind) {
    case 'coin':
      return new THREE.Euler(0, 0.3, 0);
    case 'card':
      return new THREE.Euler(0, 0, 0);
    case 'ring':
    case 'ringKey':
      return new THREE.Euler(0, 0, 0);
    default:
      return new THREE.Euler(0, 0, 0);
  }
}
