/**
 * Procedural theatre sound. Everything here is synthesized in Web Audio, so the
 * game sounds right with no downloaded files at all. Baked voice lines (see
 * scripts/bake-audio.mjs) are layered on top when present.
 */
export class Sfx {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private outNode: AudioNode | null = null;
  private taps: MediaStreamAudioDestinationNode | null = null;
  room!: ConvolverNode;
  wet!: GainNode;
  private noiseBuf!: AudioBuffer;
  private brownBuf!: AudioBuffer;
  private murmur: { g: GainNode; f: BiquadFilterNode } | null = null;
  private clap: { g: GainNode } | null = null;
  private clapLevel = 0;
  private clapT = 0;
  muted = false;
  voices = new Map<string, AudioBuffer>();
  /** recorded house sounds (scripts/bake-sfx.mjs); the synth stands in when one is missing */
  samples = new Map<string, AudioBuffer>();
  private loops = new Map<string, { g: GainNode; s: AudioBufferSourceNode }>();

  /** a looping recorded bed at a level; false when there is no recording */
  private bed(id: string, level: number, dry = 0.9, wet = 0.35) {
    const buf = this.samples.get(id);
    if (!buf || !this.ctx) return false;
    let l = this.loops.get(id);
    if (!l) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.out(dry, wet));
      src.start(0, Math.random() * buf.duration);
      l = { g, s: src };
      this.loops.set(id, l);
    }
    l.g.gain.setTargetAtTime(level, this.ctx.currentTime, 0.25);
    return true;
  }

  /** a one shot recording, a touch faster or slower each time so repeats do not sound copied */
  private shot(id: string, gain = 1, wet = 0.3) {
    const buf = this.samples.get(id);
    if (!buf || !this.ctx) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.out(1, wet));
    src.start();
    return true;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.outNode = comp;
    // a warm hall: synthetic impulse with early reflections and a 1.8s tail
    this.room = ctx.createConvolver();
    this.room.buffer = this.impulse(1.9, 2.6);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.28;
    this.room.connect(this.wet).connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.brownBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      b[i] = last * 3.5;
    }
  }

  private impulse(sec: number, decay: number) {
    const ctx = this.ctx!;
    const n = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * (i < ctx.sampleRate * 0.012 ? 0.2 : 1);
      }
    }
    return buf;
  }

  private out(dry = 1, wet = 0.6) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    const d = ctx.createGain();
    d.gain.value = dry;
    const w = ctx.createGain();
    w.gain.value = wet;
    g.connect(d).connect(this.master);
    g.connect(w).connect(this.room);
    return g;
  }

  private noise(dur: number, brown = false) {
    const s = this.ctx!.createBufferSource();
    s.buffer = brown ? this.brownBuf : this.noiseBuf;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(this.ctx!.currentTime, Math.random() * 1.5, dur + 0.1);
    return s;
  }

  /** an audio stream of everything the theatre plays, for saving clips */
  tap(): MediaStream | null {
    if (!this.ctx || !this.outNode) return null;
    if (!this.taps) {
      this.taps = this.ctx.createMediaStreamDestination();
      this.outNode.connect(this.taps);
    }
    return this.taps.stream;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  /** the house: a low, shifting murmur that rises and falls with the crowd's mood */
  murmurLevel(level: number) {
    if (!this.ctx) return;
    if (this.bed('murmur', level * 0.8)) return;
    const ctx = this.ctx;
    if (!this.murmur) {
      const src = ctx.createBufferSource();
      src.buffer = this.brownBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 420;
      f.Q.value = 0.8;
      const f2 = ctx.createBiquadFilter();
      f2.type = 'peaking';
      f2.frequency.value = 1100;
      f2.gain.value = 6;
      const g = ctx.createGain();
      g.gain.value = 0;
      // syllable-like flutter
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.3;
      const lfoG = ctx.createGain();
      lfoG.gain.value = 0.25;
      const am = ctx.createGain();
      am.gain.value = 0.75;
      lfo.connect(lfoG).connect(am.gain);
      src.connect(f).connect(f2).connect(am).connect(g).connect(this.out(0.7, 0.9));
      src.start();
      lfo.start();
      this.murmur = { g, f };
    }
    this.murmur.g.gain.setTargetAtTime(level * 0.5, ctx.currentTime, 0.4);
  }

  /** sustained applause, 0..1; call every frame or when it changes */
  applause(level: number) {
    this.clapLevel = level;
    // recorded: a warm house under a roaring one, mixed by how big the moment is
    const big = Math.min(1, Math.max(0, (level - 0.45) / 0.5));
    const warm = Math.min(1, level * 2.2) * (1 - big * 0.6);
    if (this.samples.has('applause_big')) {
      this.bed('applause_warm', warm * 0.75);
      this.bed('applause_big', big * 0.9);
    }
  }

  update(dt: number) {
    if (!this.ctx) return;
    // applause as a cloud of individual claps
    if (this.clapLevel > 0.02 && !this.samples.has('applause_big')) {
      this.clapT -= dt;
      while (this.clapT <= 0) {
        this.clapT += 1 / (40 + 220 * this.clapLevel);
        this.oneClap(this.clapLevel);
      }
    }
  }

  private oneClap(level: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + Math.random() * 0.02;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900 + Math.random() * 1800;
    f.Q.value = 1.2 + Math.random();
    const g = ctx.createGain();
    const a = (0.05 + Math.random() * 0.08) * level;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(a, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.05 + Math.random() * 0.04);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    s.connect(f).connect(g).connect(pan).connect(this.out(0.8, 0.5));
    s.start(t, Math.random() * 1.8, 0.12);
  }

  /** a collective intake of breath */
  gasp(size = 1) {
    if (!this.ctx) return;
    if (this.shot(size >= 0.95 ? 'gasp_big' : 'gasp', 0.55 + 0.45 * Math.min(1, size))) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(1.4);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(1900, t + 0.35);
    f.frequency.linearRampToValueAtTime(1200, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.35 * size, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
    s.connect(f).connect(g).connect(this.out(0.8, 1));
    // a few "oh!"s
    for (let i = 0; i < 5 * size; i++) this.vowel(t + 0.15 + Math.random() * 0.35, 'oh', 0.08);
  }

  /** a disappointed groan, or laughter at a fumble */
  groan() {
    if (!this.ctx) return;
    if (this.shot('groan', 0.8)) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 7; i++) this.vowel(t + Math.random() * 0.3, 'aw', 0.07, true);
  }

  laugh() {
    if (!this.ctx) return;
    if (this.shot('laugh', 0.75)) return;
    const t = this.ctx.currentTime;
    for (let p = 0; p < 6; p++) {
      const t0 = t + Math.random() * 0.4;
      for (let i = 0; i < 4; i++) this.vowel(t0 + i * 0.13, 'ha', 0.05);
    }
  }

  /** a tiny formant voice: enough for crowd reactions without samples */
  private vowel(t: number, v: 'oh' | 'aw' | 'ha', amp: number, falling = false) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const f0 = 110 + Math.random() * 140;
    o.frequency.setValueAtTime(f0 * (falling ? 1.15 : 1), t);
    o.frequency.linearRampToValueAtTime(f0 * (falling ? 0.8 : 1.12), t + (v === 'ha' ? 0.1 : 0.45));
    const formants = v === 'oh' ? [450, 800] : v === 'aw' ? [600, 900] : [800, 1250];
    const g = ctx.createGain();
    const dur = v === 'ha' ? 0.11 : 0.5;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.4 - 0.7;
    const sum = ctx.createGain();
    for (const fq of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fq * (0.95 + Math.random() * 0.1);
      bp.Q.value = 6;
      o.connect(bp).connect(sum);
    }
    if (v === 'ha') {
      const n = this.noise(dur);
      const nf = ctx.createBiquadFilter();
      nf.type = 'highpass';
      nf.frequency.value = 1500;
      const ng = ctx.createGain();
      ng.gain.value = 0.25;
      n.connect(nf).connect(ng).connect(sum);
    }
    sum.connect(g).connect(pan).connect(this.out(0.7, 0.8));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** the curtain: rope creak and velvet swish */
  curtain() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (let i = 0; i < 9; i++) {
      const tt = t + i * 0.16 + Math.random() * 0.05;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70 + Math.random() * 40, tt);
      o.frequency.linearRampToValueAtTime(40 + Math.random() * 30, tt + 0.12);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 600 + Math.random() * 400;
      f.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.06, tt + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, tt + 0.14);
      o.connect(f).connect(g).connect(this.out(0.7, 0.6));
      o.start(tt);
      o.stop(tt + 0.2);
    }
    const s = this.noise(3.2);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(400, t);
    f.frequency.linearRampToValueAtTime(1600, t + 1.2);
    f.frequency.linearRampToValueAtTime(500, t + 3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.8);
    g.gain.linearRampToValueAtTime(0.001, t + 3.1);
    s.connect(f).connect(g).connect(this.out(0.8, 0.8));
  }

  /** coin ting / metal glint */
  ting(pitch = 1) {
    if (!this.ctx) return;
    if (pitch >= 0.9 && pitch <= 1.2 && this.shot('coin', 0.45, 0.5)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [m, a, d] of [[1, 0.12, 1.2], [2.76, 0.06, 0.7], [5.4, 0.03, 0.35], [8.9, 0.015, 0.2]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = 2100 * pitch * m;
      const g = ctx.createGain();
      g.gain.setValueAtTime(a, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(this.out(0.6, 0.7));
      o.start(t);
      o.stop(t + d);
    }
  }

  /** the flourish: a soft cloth whoosh */
  whoosh(amount = 1) {
    if (!this.ctx) return;
    if (this.shot('whoosh', 0.35 * amount, 0.25)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(0.5);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.16);
    f.frequency.exponentialRampToValueAtTime(700, t + 0.4);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12 * amount, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    s.connect(f).connect(g).connect(this.out(0.9, 0.3));
  }

  /** paper tearing: a ragged, crackling rip */
  tear() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(0.4);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(1800, t);
    f.frequency.linearRampToValueAtTime(3400, t + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    // crackle: a jagged envelope
    for (let i = 0; i < 14; i++) g.gain.setValueAtTime((0.05 + Math.random() * 0.13) * (1 - i / 16), t + i * 0.022);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    s.connect(f).connect(g).connect(this.out(0.7, 0.25));
  }

  /** chrome rings meeting: a bright clang with a long shimmer */
  clang() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const [fq, a] of [
      [1240, 0.05],
      [1873, 0.035],
      [2711, 0.025],
      [3920, 0.015],
    ]) {
      const o = ctx.createOscillator();
      o.frequency.value = fq * (1 + (Math.random() - 0.5) * 0.004);
      const g = ctx.createGain();
      g.gain.setValueAtTime(a, t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 1.6);
      o.connect(g).connect(this.out(0.8, 0.5));
      o.start(t);
      o.stop(t + 1.7);
    }
  }

  /** a palm slammed on the table top */
  slap() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(0.25);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    s.connect(f).connect(g).connect(this.out(0.9, 0.35));
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.15);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.35, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(og).connect(this.out(1, 0.2));
    o.start(t);
    o.stop(t + 0.25);
  }

  /** a quiet cloth rustle under the secret move (only you hear it) */
  rustle(on: boolean) {
    if (!this.ctx || !on) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(0.25);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.03, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    s.connect(f).connect(g).connect(this.out(1, 0));
  }

  /** a deep sting when someone catches the move */
  caught() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    for (const fq of [73.4, 77.8, 146.8]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = fq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
      o.connect(g).connect(this.out(0.8, 0.6));
      o.start(t);
      o.stop(t + 1.2);
    }
  }

  /** a low heartbeat thud while suspicion is high */
  thump(level: number) {
    if (!this.ctx || level <= 0.05) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25 * level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(this.out(1, 0.1));
    o.start(t);
    o.stop(t + 0.25);
  }

  /** a magic shimmer for the reveal */
  shimmer() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const notes = [1568, 1976, 2349, 2637, 3136];
    notes.forEach((fq, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = fq;
      const g = ctx.createGain();
      const tt = t + i * 0.045;
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.04, tt + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, tt + 1.4);
      o.connect(g).connect(this.out(0.5, 1));
      o.start(tt);
      o.stop(tt + 1.5);
    });
  }

  /** a short, physical bang (gimmick) */
  bang(gain = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(0.6);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(5000, t);
    f.frequency.exponentialRampToValueAtTime(200, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9 * gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    s.connect(f).connect(g).connect(this.out(1, 1));
  }

  /** a dove leaving the sleeve: quick soft wingbeats that fade upward */
  flutter() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 14; i++) {
      const t = t0 + i * 0.055 + (i > 6 ? (i - 6) * 0.02 : 0);
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900 + (i % 3) * 300;
      f.Q.value = 1.4;
      const g = ctx.createGain();
      const a = 0.1 * (1 - i / 16);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(a, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 0.06);
      s.connect(f).connect(g).connect(this.out(0.8, 0.6));
      s.start(t, Math.random() * 1.5, 0.08);
    }
  }

  /** someone in the house shouts: a rough, vowel-ish bark from one side */
  shout(pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(170, t);
    o.frequency.linearRampToValueAtTime(230, t + 0.12);
    o.frequency.linearRampToValueAtTime(150, t + 0.42);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.03);
    g.gain.setValueAtTime(0.09, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    for (const [fq, q] of [[650, 6], [1150, 7], [2400, 5]]) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = fq;
      f.Q.value = q;
      o.connect(f).connect(g);
    }
    g.connect(p).connect(this.out(0.7, 0.7));
    o.start(t);
    o.stop(t + 0.55);
  }

  /** the follow spot's shutter: a heavy mechanical clunk and a hum */
  clunk() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(this.out(0.9, 0.4));
    o.start(t);
    o.stop(t + 0.25);
    const h = ctx.createOscillator();
    h.frequency.value = 120;
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0, t);
    hg.gain.linearRampToValueAtTime(0.025, t + 0.2);
    hg.gain.linearRampToValueAtTime(0.0, t + 3.2);
    h.connect(hg).connect(this.out(0.5, 0.2));
    h.start(t);
    h.stop(t + 3.3);
  }

  /** the assistant's entrance: a bright brass-ish sting */
  sting() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [392, 494, 587, 784].forEach((fq, i) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = fq;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(600, t);
      f.frequency.linearRampToValueAtTime(2600, t + 0.12);
      const g = ctx.createGain();
      const st = t + i * 0.03;
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.05, st + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.9);
      o.connect(f).connect(g).connect(this.out(0.8, 0.9));
      o.start(st);
      o.stop(st + 1);
    });
  }

  /** flash paper: a bright crackling whump */
  flashPaper() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = this.noise(0.4);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1200;
    f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    s.connect(f).connect(g).connect(this.out(1, 0.8));
  }

  /** play a baked voice line if it exists; returns its length in seconds or 0 */
  voice(id: string, gain = 1, pan = 0, rate = 1) {
    if (!this.ctx) return 0;
    const buf = this.voices.get(id);
    if (!buf) return 0;
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    s.connect(g).connect(p).connect(this.out(1, 0.35));
    s.start();
    return buf.duration / rate;
  }

  /** load baked voice lines listed in a manifest; missing files are fine */
  async loadVoices(base: string) {
    if (!this.ctx) return;
    const house = this.loadSamples(base.replace(/voice\/$/, 'sfx/'));
    try {
      const res = await fetch(base + 'manifest.json');
      if (!res.ok) return;
      const list: { id: string; file: string }[] = await res.json();
      await Promise.all(
        list.map(async (e) => {
          try {
            const r = await fetch(base + e.file);
            if (!r.ok) return;
            const ab = await r.arrayBuffer();
            this.voices.set(e.id, await this.ctx!.decodeAudioData(ab));
          } catch {
            /* a missing line just stays silent */
          }
        }),
      );
    } catch {
      /* no baked audio yet */
    }
    await house;
  }

  /** load the recorded house sounds, each levelled to the same loudness */
  async loadSamples(base: string) {
    if (!this.ctx || this.samples.size) return;
    try {
      const res = await fetch(base + 'manifest.json');
      if (!res.ok) return;
      const list: { id: string; file: string }[] = await res.json();
      await Promise.all(
        list.map(async (e) => {
          try {
            const r = await fetch(base + e.file);
            if (!r.ok) return;
            const buf = await this.ctx!.decodeAudioData(await r.arrayBuffer());
            // one file per task, so levelling never holds a frame up
            await new Promise((res) => setTimeout(res, 0));
            // level by loudness, so a quiet take and a loud one sit together
            let sum = 0;
            let n = 0;
            for (let c = 0; c < buf.numberOfChannels; c++) {
              const d = buf.getChannelData(c);
              for (let i = 0; i < d.length; i += 4) {
                sum += d[i] * d[i];
                n++;
              }
            }
            const rms = Math.sqrt(sum / Math.max(1, n));
            const k = Math.min(6, 0.14 / Math.max(1e-4, rms));
            let peak = 0;
            for (let c = 0; c < buf.numberOfChannels; c++) {
              const d = buf.getChannelData(c);
              for (let i = 0; i < d.length; i++) {
                const a = d[i] < 0 ? -d[i] : d[i];
                if (a > peak) peak = a;
              }
            }
            const gain = Math.min(k, 0.98 / Math.max(1e-4, peak));
            for (let c = 0; c < buf.numberOfChannels; c++) {
              const d = buf.getChannelData(c);
              for (let i = 0; i < d.length; i++) d[i] *= gain;
            }
            this.samples.set(e.id, buf);
          } catch {
            /* that sound stays synthesized */
          }
        }),
      );
    } catch {
      /* no recordings: the synth plays */
    }
  }
}

export const sfx = new Sfx();
