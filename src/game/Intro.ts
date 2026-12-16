import * as THREE from 'three';
import { BODY_LAYER, ORIENT } from '../render/Magician';
import { SECRET_HOME, type World } from './World';
import { sfx } from '../audio/Sfx';
import { BRIEF, HOUSE_DARES, PATTER, SM, voiceId, voiceRole } from '../audio/voiceLines';

/**
 * The opening, before any trick: the full house, the magician, the house daring
 * him, the title, then the magician himself walks you through the rules with a
 * live look at the house over his shoulder. Everything runs in the real room.
 */
type Phase = 'gate' | 'story' | 'title' | 'brief' | 'off';
type Shot = { from: THREE.Vector3; to: THREE.Vector3; look0: THREE.Vector3; look1: THREE.Vector3; fov: number };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SHOTS: Record<string, Shot> = {
  // over the magician's shoulder, the whole house laid out in front of him
  house: { from: V(0.55, 2.55, 2.1), to: V(0.18, 2.25, 1.35), look0: V(0, 0.75, -4.6), look1: V(0, 0.85, -4.4), fov: 50 },
  // the front row's view: the magician, his top hat, his hands
  magician: { from: V(-1.05, 1.3, -1.85), to: V(-0.62, 1.4, -1.45), look0: V(0.05, 1.42, 0.2), look1: V(0.05, 1.48, 0.25), fov: 34 },
  // from the stage, along the faces
  faces: { from: V(1.1, 1.45, -0.55), to: V(-1.1, 1.45, -0.55), look0: V(1.7, 0.55, -4.6), look1: V(-1.7, 0.55, -4.6), fov: 40 },
  // the title: high and wide, slowly turning
  title: { from: V(-0.9, 2.9, 2.4), to: V(0.9, 2.9, 2.4), look0: V(0, 0.8, -3.6), look1: V(0, 0.8, -3.6), fov: 48 },
  // the briefing: the magician stands on the left, presenting to the right
  brief: { from: V(0.3, 1.45, -2.45), to: V(0.26, 1.45, -2.3), look0: V(-0.95, 1.32, 0.3), look1: V(-0.95, 1.32, 0.3), fov: 36 },
};

const STORY: { at: number; shot: keyof typeof SHOTS; dur: number }[] = [
  { at: 0, shot: 'house', dur: 5.6 },
  { at: 5.6, shot: 'magician', dur: 6 },
  { at: 11.6, shot: 'faces', dur: 8.4 },
];
const STORY_END = 20;

interface Step {
  key: string;
  title: string;
  text: string;
  tryIt: string;
  chips: string[];
}
const STEPS: Step[] = [
  {
    key: 'move',
    title: 'Your hand is the show',
    text: 'Move your pointer and your right hand follows. Every eye in the house follows your hand. A gold glow means someone is watching it.',
    tryIt: 'Move your hand around',
    chips: ['Mouse', 'Trackpad'],
  },
  {
    key: 'talk',
    title: 'Talk to pull their eyes',
    text: 'Press Space and you talk. Every eye jumps up to your face and the glows turn blue. It wears off, so time it.',
    tryIt: 'Press Space',
    chips: ['Space'],
  },
  {
    key: 'secret',
    title: 'The other hand does the trick',
    text: 'A, S and D are secret moves: steal, load, ditch. Do them only while nobody watches your hands. A red glow means you were seen.',
    tryIt: 'Press A',
    chips: ['A', 'S', 'D'],
  },
  {
    key: 'show',
    title: 'Flash it, then reveal',
    text: 'Click (or F) to flash your hand so the whole house looks at it. R (or right click) opens your hand for the reveal.',
    tryIt: 'Click or press F',
    chips: ['Click', 'F', 'R'],
  },
  {
    key: 'win',
    title: 'How you win',
    text: 'Finish the trick and nobody saw the secret move: they gasp, and you get paid. Three people spot you and someone heckles: the trick is ruined.',
    tryIt: '',
    chips: [],
  },
];

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export class Intro {
  camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.03, 90);
  /** the live window in the briefing: the house, from the lip of the stage */
  insetCam = new THREE.PerspectiveCamera(52, 16 / 9, 0.05, 90);
  phase: Phase = 'gate';
  /** where the live house view goes during the briefing, in CSS pixels; null when there is none */
  inset: DOMRect | null = null;
  onPlay: () => void = () => {};
  onContinue: (() => void) | null = null;
  private t = 0;
  private storyT = 0;
  private shot: Shot = SHOTS.house;
  private shotT = 0;
  private shotDur = 6;
  private look = new THREE.Vector3();
  private root = document.createElement('div');
  private caption = document.createElement('div');
  private bubbles = document.createElement('div');
  private panel = document.createElement('div');
  private cues: { at: number; fn: () => void; done?: boolean }[] = [];
  private step = 0;
  private stepDone = false;
  private travel = 0;
  private lastAim = new THREE.Vector3();
  private presentT = 0;
  private secretT = 0;
  private live: { el: HTMLElement; idx: number; until: number }[] = [];
  private flashed = false;

  constructor(
    private w: World,
    host: HTMLElement,
    private hud: { sub: (who: string, line: string, dur?: number) => void; fadeFromBlack: (on?: boolean) => void },
    private returning: boolean,
  ) {
    this.camera.layers.enable(BODY_LAYER);
    this.insetCam.position.set(0, 1.55, -0.45);
    this.insetCam.lookAt(0, 0.55, -5);
    this.root.className = 'opening';
    this.caption.className = 'op-cap';
    this.bubbles.className = 'op-bubbles';
    this.panel.className = 'op-panel';
    this.root.append(this.bubbles, this.caption, this.panel);
    host.append(this.root);
    document.body.classList.add('opening');
    this.useShot('house', 30);
    const c = w.theatre.curtain;
    if (c) c.open = c.target = 1;
    this.gate();
  }

  get active() {
    return this.phase !== 'off';
  }

  setWorld(w: World) {
    this.w = w;
  }

  private useShot(id: keyof typeof SHOTS, dur: number) {
    this.shot = SHOTS[id];
    this.shotT = 0;
    this.shotDur = dur;
    this.camera.position.copy(this.shot.from);
    this.look.copy(this.shot.look0);
    this.camera.fov = this.shot.fov;
    this.camera.updateProjectionMatrix();
  }

  // ---------------- the gate: one click so the sound can start ----------------
  private gate() {
    this.phase = 'gate';
    this.root.dataset.phase = 'gate';
    this.panel.innerHTML = `
      <div class="op-gate">
        <div class="op-kicker">Tonight, at the Palace</div>
        <button class="op-btn click">Enter the theatre</button>
        <div class="op-fine">Turn your sound on: the crowd talks back</div>
      </div>`;
    this.panel.querySelector('button')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.enter();
    });
    setTimeout(() => this.hud.fadeFromBlack(true), 100);
  }

  private entering = false;
  private async enter() {
    if (this.entering) return;
    this.entering = true;
    sfx.start();
    this.panel.innerHTML = '';
    sfx.murmurLevel(0.55);
    // the voices are small; give them a moment so the first line is heard
    await Promise.race([sfx.loadVoices('audio/voice/'), new Promise((r) => setTimeout(r, 2500))]);
    if (this.returning) this.toTitle();
    else this.story();
  }

  private say(who: string, line: string, dur = 2.4) {
    this.hud.sub(who, line, dur);
  }

  private voice(who: string, line: string, gain = 1, pan = 0) {
    return sfx.voice(voiceId(who, line), gain, pan);
  }

  // ---------------- the story: house, magician, the dares ----------------
  private story() {
    this.phase = 'story';
    this.root.dataset.phase = 'story';
    this.storyT = 0;
    this.cues = [];
    const n = this.w.sim.size;
    const cue = (at: number, fn: () => void) => this.cues.push({ at, fn });
    cue(0, () => this.useShot('house', 5.6));
    cue(0.5, () => this.setCaption('Tonight', `${n} people came to see a magic show.`));
    cue(1.4, () => this.say('Stage manager', SM.fullHouse, 2.4));
    cue(5.6, () => {
      this.useShot('magician', 6);
      this.setCaption('You', 'are the magician.');
    });
    cue(7.2, () => this.say('You', PATTER[3], 2.2));
    cue(11.6, () => {
      this.useShot('faces', 8.4);
      this.setCaption('They', 'came to catch you.');
    });
    HOUSE_DARES.forEach((d, i) => cue(12.4 + i * 1.85, () => this.dare(d.who, d.line, i)));
    cue(STORY_END, () => this.toTitle());
    this.panel.innerHTML = `<button class="op-skip click">Skip</button>`;
    this.panel.querySelector('button')!.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toTitle();
    });
  }

  private setCaption(big: string, small: string) {
    this.caption.innerHTML = `<b>${esc(big)}</b> <span>${esc(small)}</span>`;
    this.caption.classList.remove('on');
    void this.caption.offsetWidth;
    this.caption.classList.add('on');
  }

  /** a voice from the house, pinned over the head that said it */
  private dare(who: string, line: string, i: number) {
    const idx = this.pickFace(i, voiceRole(who, line));
    const el = document.createElement('div');
    el.className = 'op-bub' + (who === 'Heckler' ? ' hot' : '');
    el.textContent = line;
    this.bubbles.append(el);
    requestAnimationFrame(() => el.classList.add('on'));
    const head = this.w.sim.people[idx].seat.head;
    const spoken = this.voice(who, line, 1, Math.max(-0.8, Math.min(0.8, head.x / 3)));
    this.live.push({ el, idx, until: this.storyT + Math.max(2.6, spoken + 0.5) });
    // whoever spoke burns a little hotter
    this.w.sim.people[idx].heat = Math.max(this.w.sim.people[idx].heat, 0.5);
  }

  /** someone in the front rows, near where the camera is looking */
  private pickFace(i: number, role = 'crowd') {
    const fits = (k: number) => {
      const c = this.w.audience.castOf(k);
      if (!c) return true;
      if (c.kid) return false;
      if (role === 'woman') return !!c.woman;
      if (role === 'elder') return !c.woman && !!c.old;
      return !c.woman;
    };
    const people = this.w.sim.people;
    const x = this.look.x * 0.75;
    const row = [1, 0, 2, 1][i % 4];
    let best = 0;
    let bd = Infinity;
    people.forEach((p, k) => {
      if (p.seat.row !== row || this.live.some((l) => l.idx === k) || !fits(k)) return;
      const d = Math.abs(p.seat.head.x - x);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    if (bd === Infinity) people.forEach((p, k) => (bd === Infinity && fits(k) && !this.live.some((l) => l.idx === k) ? ((best = k), (bd = 0)) : 0));
    return best;
  }

  // ---------------- the title ----------------
  private toTitle() {
    this.phase = 'title';
    this.root.dataset.phase = 'title';
    this.cues = [];
    this.caption.classList.remove('on');
    for (const l of this.live) l.el.remove();
    this.live = [];
    this.useShot('title', 40);
    this.panel.innerHTML = `
      <div class="op-title">
        <h1>Under Their Noses</h1>
        <p>You are a magician. Every glowing eye is someone watching your hands.<br>Do the secret move where nobody is looking.</p>
        ${
          this.onContinue
            ? '<button class="op-btn click go">Back to the green room</button><button class="op-link click again">Start from the first night</button>'
            : '<button class="op-btn click go">Play</button>'
        }
        <div class="op-fine">Faces, walls and props made with fal · Voices by ElevenLabs</div>
      </div>`;
    this.panel.querySelector('.go')!.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.onContinue) {
        this.close();
        this.onContinue();
      } else this.brief();
    });
    this.panel.querySelector('.again')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.brief();
    });
  }

  // ---------------- the briefing: the magician shows you how ----------------
  private brief() {
    this.phase = 'brief';
    this.root.dataset.phase = 'brief';
    this.useShot('brief', 60);
    this.step = 0;
    this.renderStep();
    this.say('You', BRIEF.hello, 2.6);
  }

  private renderStep() {
    const s = STEPS[this.step];
    this.stepDone = false;
    this.travel = 0;
    this.flashed = false;
    this.presentT = 0.9;
    const dots = STEPS.map((_, i) => `<i class="${i < this.step ? 'done' : i === this.step ? 'now' : ''}"></i>`).join('');
    const last = this.step === STEPS.length - 1;
    this.panel.innerHTML = `
      <div class="op-brief"><div class="op-a">
        <div class="op-dots">${dots}<span>${this.step + 1} of ${STEPS.length}</span></div>
        <h2>${esc(s.title)}</h2>
        <p>${esc(s.text)}</p>
        ${s.chips.length ? `<div class="op-chips">${s.chips.map((c) => `<kbd>${esc(c)}</kbd>`).join('')}</div>` : ''}
        ${
          last
            ? `<div class="op-pips"><span></span><span></span><span></span><em>Three spots and they heckle</em></div></div>`
            : `</div><div class="op-view"><div class="op-view-label">The house, live</div></div>`
        }
        <div class="op-b">
        ${s.tryIt ? `<div class="op-try"><span class="dot"></span>Try it: ${esc(s.tryIt)}</div>` : ''}
        <div class="op-nav">
          ${last ? '<button class="op-btn click start">Start the show</button>' : '<button class="op-link click next">Next</button>'}
          ${last ? '' : '<button class="op-link click skipall">Skip to the show</button>'}
        </div>
      </div></div>`;
    const shownAt = performance.now();
    this.panel.querySelector('.next')?.addEventListener('click', (e) => {
      e.stopPropagation();
      // a click meant for the card that just moved on by itself must not skip this one
      if (performance.now() - shownAt < 700) return;
      this.nextStep();
    });
    this.panel.querySelector('.skipall')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.start();
    });
    this.panel.querySelector('.start')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.start();
    });
    if (last) this.say('You', BRIEF.done, 2.4);
  }

  private markDone() {
    if (this.stepDone) return;
    this.stepDone = true;
    sfx.ting(1.2);
    const t = this.panel.querySelector('.op-try');
    t?.classList.add('ok');
    if (t) t.lastChild!.textContent = ' Nice. That is it.';
    const at = this.step;
    setTimeout(() => {
      if (this.phase === 'brief' && this.step === at && this.stepDone && STEPS[this.step].key !== 'win') this.nextStep();
    }, 1500);
  }

  private nextStep() {
    if (this.step < STEPS.length - 1) {
      this.step++;
      this.renderStep();
    }
  }

  private start() {
    this.hud.fadeFromBlack(false);
    this.panel.innerHTML = '';
    this.inset = null;
    this.phase = 'off';
    setTimeout(() => {
      this.close();
      this.onPlay();
    }, 900);
  }

  close() {
    this.phase = 'off';
    this.inset = null;
    this.root.remove();
    document.body.classList.remove('opening');
  }

  // ---------------- input ----------------
  /** returns true when the intro used the key */
  key(code: string) {
    if (this.phase === 'gate' && (code === 'Enter' || code === 'Space')) {
      this.enter();
      return true;
    }
    if (this.phase === 'story' && (code === 'Enter' || code === 'Escape')) {
      this.toTitle();
      return true;
    }
    if (this.phase === 'title' && code === 'Enter') {
      (this.panel.querySelector('.go') as HTMLButtonElement | null)?.click();
      return true;
    }
    if (this.phase !== 'brief') return this.active;
    const s = STEPS[this.step].key;
    if (code === 'Space') this.talk(s === 'talk');
    else if (code === 'KeyA' || code === 'KeyS' || code === 'KeyD') this.secretMove(s === 'secret');
    else if (code === 'KeyF') this.flash(s === 'show');
    else if (code === 'KeyR') this.reveal();
    else if (code === 'Enter') {
      if (s === 'win') this.start();
      else this.nextStep();
    }
    return true;
  }

  click(button: number) {
    if (this.phase !== 'brief') return;
    if (button === 2) this.reveal();
    else this.flash(STEPS[this.step].key === 'show');
  }

  private talk(counts: boolean) {
    const w = this.w;
    w.talking = 1.6;
    w.talkPower = 1;
    w.soundAge.face = 0;
    this.say('You', PATTER[(Math.random() * PATTER.length) | 0], 1.6);
    if (counts) this.markDone();
  }

  private secretMove(counts: boolean) {
    this.secretT = 1.1;
    sfx.rustle(true);
    setTimeout(() => sfx.rustle(false), 500);
    if (counts) this.markDone();
  }

  private flash(counts: boolean) {
    this.w.flashAge.show = 0;
    sfx.flashPaper();
    this.flashed = true;
    if (counts) {
      const t = this.panel.querySelector('.op-try');
      if (t && !this.stepDone) t.lastChild!.textContent = ' Try it: now press R to reveal';
    }
  }

  private reveal() {
    this.w.showOrient = 'present';
    this.w.showPose = 'open';
    this.revealT = 1.2;
    sfx.shimmer();
    if (STEPS[this.step].key === 'show' && this.flashed) this.markDone();
  }
  private revealT = 0;
  private lastNow = 0;

  // ---------------- every frame ----------------
  update(dt: number, mouse: THREE.Vector2) {
    if (!this.active) return;
    this.t += dt;
    // shots and lines keep the voices' clock, not the frame rate's
    const now = performance.now();
    const real = Math.min(0.25, (now - (this.lastNow || now)) / 1000);
    this.lastNow = now;
    const w = this.w;
    w.audience.engage = 1;
    const m = w.magician;

    // the camera glides along the current shot
    this.shotT += real;
    const k = Math.min(1, this.shotT / this.shotDur);
    const e = k * k * (3 - 2 * k);
    const s = this.shot;
    if (this.phase === 'title') {
      // a slow swing back and forth across the house
      const a = 0.5 + 0.5 * Math.sin(this.t * 0.12);
      this.camera.position.lerpVectors(s.from, s.to, a);
    } else this.camera.position.lerpVectors(s.from, s.to, e);
    this.look.lerpVectors(s.look0, s.look1, e);
    if (this.phase === 'brief') {
      // a touch of the pointer in the framing, so the room feels alive
      this.camera.position.x += mouse.x * -0.03;
      this.camera.position.y += mouse.y * 0.015;
    }
    this.camera.lookAt(this.look);

    // the story runs its cues
    if (this.phase === 'story') {
      this.storyT += real;
      for (const c of this.cues) {
        if (!c.done && this.storyT >= c.at) {
          c.done = true;
          c.fn();
        }
      }
    }

    // the hands
    if (this.phase === 'brief') {
      // the pointer moves his right hand, as you see it: left is left
      const u = Math.min(1, Math.max(0, (mouse.x + 1) / 1.25));
      const v = Math.min(1, Math.max(0, (mouse.y + 1) / 2));
      w.showAim.set(0.42 - u * 0.72, 1.0 + v * 0.6, -0.28);
      const moved = w.showAim.distanceTo(this.lastAim);
      if (moved < 0.5) this.travel += moved;
      this.lastAim.copy(w.showAim);
      if (STEPS[this.step].key === 'move' && this.travel > 1.0) this.markDone();
      this.revealT = Math.max(0, this.revealT - dt);
      if (this.revealT === 0) {
        w.showOrient = 'rest';
        w.showPose = 'relax';
      }
      // the other hand presents the card, then rests; a secret move dips it to the pocket
      this.presentT = Math.max(0, this.presentT - dt * 0.35);
      this.secretT = Math.max(0, this.secretT - dt);
      if (this.secretT > 0) {
        m.secret.target.set(-0.34, 0.95 + 0.1 * Math.cos(this.secretT * 5.7), -0.05);
        m.secret.orientTarget.copy(ORIENT.pocket);
      } else {
        const p = this.presentT;
        m.secret.target.set(-0.42 - 0.1 * p, 1.22 + 0.22 * p, -0.2 - 0.05 * p);
        m.secret.orientTarget.copy(p > 0.15 ? ORIENT.present : ORIENT.offer);
      }
    } else {
      // a slow flourish the whole house follows
      const tt = this.t;
      w.showAim.set(0.16 + 0.2 * Math.sin(tt * 1.1), 1.26 + 0.14 * Math.sin(tt * 2.2), -0.3 + 0.04 * Math.sin(tt * 0.7));
      w.showOrient = this.phase === 'story' && this.shot === SHOTS.magician ? 'present' : 'rest';
      w.showPose = this.shot === SHOTS.magician ? 'flourish' : 'relax';
      m.secret.target.copy(SECRET_HOME);
      m.secret.orientTarget.copy(ORIENT.rest);
    }

    // speech bubbles ride on the heads
    for (const l of this.live) {
      const head = w.sim.people[l.idx].seat.head;
      const p = head.clone().add(new THREE.Vector3(0, 0.32, 0)).project(this.camera);
      const behind = p.z > 1;
      l.el.style.transform = `translate(${((p.x + 1) / 2) * innerWidth}px, ${((1 - p.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
      l.el.style.visibility = behind ? 'hidden' : '';
      if (this.storyT > l.until) l.el.classList.remove('on');
    }
    this.live = this.live.filter((l) => {
      if (this.storyT > l.until + 0.5) {
        l.el.remove();
        return false;
      }
      return true;
    });

    // where the live view of the house goes
    const v = this.phase === 'brief' ? (this.panel.querySelector('.op-view') as HTMLElement | null) : null;
    this.inset = v ? v.getBoundingClientRect() : null;
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }
}
