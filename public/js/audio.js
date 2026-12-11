// All sound is synthesised with WebAudio: no audio files needed.

const lerp = (a, b, t) => a + (b - a) * t;

export class Sound {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.hb = 0;
    this.t = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      b[i] = last * 3.5;
    }
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = ((3 + 40) * x * 20 * (Math.PI / 180)) / (Math.PI + 40 * Math.abs(x));
    }
    this.shaper.curve = curve;

    this.setupWind();
    this.setupDrone();
    this.setupFire();
    this.setupCreatureBreath();
  }

  // A wet, rasping breath that loops wherever the creature is standing.
  setupCreatureBreath() {
    const ctx = this.ctx;
    const am = ctx.createGain();
    am.gain.value = 0.5;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.38;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.5;
    lfo.connect(lfoG).connect(am.gain);
    lfo.start();
    const src = this.loop(this.noise);
    for (const [f, q] of [[700, 1.4], [1900, 4], [3100, 6]]) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      src.connect(bp).connect(am);
    }
    const growl = ctx.createOscillator();
    growl.type = 'sawtooth'; growl.frequency.value = 52;
    const glp = ctx.createBiquadFilter(); glp.type = 'lowpass'; glp.frequency.value = 160;
    const gg = ctx.createGain(); gg.gain.value = 0.35;
    growl.connect(glp).connect(gg).connect(am);
    growl.start();
    this.cbGain = ctx.createGain();
    this.cbGain.gain.value = 0;
    this.cbPan = this.panner(0, 0, 0, false);
    this.cbPan.refDistance = 1.5;
    am.connect(this.cbGain).connect(this.cbPan);
  }

  setCreatureBreath(x, y, z, level) {
    if (!this.ctx) return;
    const p = this.cbPan;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    this.cbGain.gain.setTargetAtTime(level * 0.55, this.ctx.currentTime, 0.25);
  }

  whisper(x, y, z) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = this.panner(x, y, z);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.15);
    for (let i = 0; i < 26; i++) {
      bp.frequency.setValueAtTime(900 + Math.random() * 2600, t + i * 0.065);
      g.gain.setValueAtTime(0.15 + Math.random() * 0.45, t + 0.15 + i * 0.06);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.connect(bp).connect(g).connect(p);
    src.start(t, Math.random(), 2);
  }

  knock(x, y, z) {
    if (!this.ctx) return;
    const p = this.panner(x, y, z, false);
    p.refDistance = 5;
    setTimeout(() => p.disconnect(), 3000);
    const n = 3 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        if (!this.ctx) return;
        this.tone(p, { freq: 110, to: 55, vol: 1.1, attack: 0.003, decay: 0.16 });
        this.burst(p, { vol: 0.8, freq: 420, q: 1.5, attack: 0.002, decay: 0.09 });
      }, i * (300 + Math.random() * 120));
    }
  }

  playerBreath(vol) {
    if (!this.ctx) return;
    this.burst(this.master, { vol: vol * 0.5, freq: 900, q: 0.7, attack: 0.12, decay: 0.3, buffer: this.brown });
    setTimeout(() => this.ctx && this.burst(this.master, { vol: vol * 0.35, freq: 1400, q: 0.8, attack: 0.05, decay: 0.45 }), 420);
  }

  distantScream(x, y, z) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = this.panner(x, y, z);
    p.refDistance = 30;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.35, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    bp.connect(g).connect(p);
    for (const f of [520, 547, 780]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.6, t + 2.3);
      o.connect(bp);
      o.start(t); o.stop(t + 2.5);
    }
  }

  snap(x, y, z) {
    if (!this.ctx) return;
    const p = this.panner(x, y, z);
    p.refDistance = 12;
    this.click(p, 1.2, 2800);
    setTimeout(() => this.ctx && this.click(p, 0.7, 2000), 60);
  }

  jumpscare() {
    if (!this.ctx) return;
    this.scream();
    this.tone(this.master, { freq: 55, to: 25, vol: 1.2, attack: 0.005, decay: 1.4 });
    this.burst(this.master, { vol: 0.9, freq: 1500, q: 0.4, attack: 0.002, decay: 0.5 });
  }

  // you hit the frozen ground
  thud() {
    if (!this.ctx) return;
    this.tone(this.master, { freq: 95, to: 30, vol: 1.1, attack: 0.004, decay: 0.5 });
    this.burst(this.master, { vol: 0.9, freq: 240, q: 0.7, type: 'lowpass', attack: 0.003, decay: 0.4 });
  }

  // a wet, rattling breath out of something very large, right above you
  growl() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const g = ctx.createGain();
    this.env(g, t, 0.55, 0.2, 1.5);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 650;
    lp.connect(g).connect(this.master);
    for (const f of [57, 60.5, 86]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 0.78, t + 1.7);
      o.connect(lp); o.start(t); o.stop(t + 1.75);
    }
    this.burst(lp, { vol: 0.4, freq: 320, q: 0.8, attack: 0.25, decay: 1.3 });
  }

  // being hauled through the snow
  drag() {
    if (!this.ctx) return;
    this.burst(this.master, { vol: 0.6, freq: 420, q: 0.6, type: 'lowpass', attack: 0.02, decay: 0.34 });
    this.burst(this.master, { vol: 0.16, freq: 2600, q: 1.2, attack: 0.01, decay: 0.22 });
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  loop(buffer) {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    s.start(0, Math.random() * 1.5);
    return s;
  }

  setupWind() {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 450; f.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    this.loop(this.brown).connect(f).connect(g).connect(this.master);
    const hf = ctx.createBiquadFilter();
    hf.type = 'highpass'; hf.frequency.value = 3500;
    const hg = ctx.createGain();
    hg.gain.value = 0.012;
    this.loop(this.noise).connect(hf).connect(hg).connect(this.master);
    this.wind = { f, g, hg };
  }

  setupDrone() {
    const ctx = this.ctx;
    const g = ctx.createGain(); g.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200;
    for (const [type, fr] of [['sawtooth', 41], ['sawtooth', 43.6], ['triangle', 61.7]]) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = fr;
      o.connect(lp);
      o.start();
    }
    lp.connect(g).connect(this.master);
    const wg = ctx.createGain(); wg.gain.value = 0;
    const w = ctx.createOscillator(); w.type = 'sine'; w.frequency.value = 2300;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
    const lg = ctx.createGain(); lg.gain.value = 18;
    lfo.connect(lg).connect(w.frequency);
    w.connect(wg).connect(this.master);
    w.start(); lfo.start();
    this.drone = { g, lp };
    this.whine = wg;
  }

  setupFire() {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const g = ctx.createGain(); g.gain.value = 0;
    this.firePan = this.panner(0, 0.5, 0, false);
    this.loop(this.brown).connect(lp).connect(g).connect(this.firePan);
    this.fireGain = g;
  }

  panner(x, y, z, temp = true) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 2.5;
    p.maxDistance = 90;
    p.rolloffFactor = 1.2;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    p.connect(this.master);
    if (temp) setTimeout(() => p.disconnect(), 4000);
    return p;
  }

  setFirePos(x, y, z) {
    if (!this.ctx) return;
    const p = this.firePan;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
    this.fireX = x; this.fireY = y; this.fireZ = z;
  }

  setListener(pos, fwd) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
  }

  // s = { fear, stare, fire, active }
  update(dt, s) {
    if (!this.ctx) return;
    this.t += dt;
    const now = this.ctx.currentTime;
    const t = this.t;
    const gust = 0.16 + 0.1 * (Math.sin(t * 0.13) * Math.sin(t * 0.31 + 1) + 1) * 0.5 + 0.06 * Math.max(0, Math.sin(t * 0.05));
    this.wind.g.gain.setTargetAtTime((s.active ? gust : 0.1) * (s.indoor ? 0.35 : 1), now, 0.5);
    this.wind.hg.gain.setTargetAtTime(s.indoor ? 0.003 : 0.012, now, 0.5);
    this.wind.f.frequency.setTargetAtTime(350 + 300 * (Math.sin(t * 0.21) * 0.5 + 0.5), now, 0.8);
    this.drone.g.gain.setTargetAtTime(s.fear * 0.3, now, 0.4);
    this.drone.lp.frequency.setTargetAtTime(150 + s.fear * 350, now, 0.4);
    this.whine.gain.setTargetAtTime(s.stare * 0.025, now, 0.2);
    this.fireGain.gain.setTargetAtTime(s.fire * 0.5, now, 0.5);

    if (s.fear > 0.22) {
      this.hb -= dt;
      if (this.hb <= 0) {
        this.heartbeat(0.15 + s.fear * 0.35);
        this.hb = lerp(1.15, 0.36, s.fear);
      }
    }
    if (s.fire > 0 && this.firePan && Math.random() < dt * 9 * s.fire) {
      this.click(this.firePan, 0.12 + Math.random() * 0.2, 1800 + Math.random() * 2500);
    }
  }

  env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  burst(dest, { vol = 0.2, freq = 1000, q = 1, type = 'bandpass', attack = 0.005, decay = 0.15, buffer } = {}) {
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer || this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, vol, attack, decay);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5, attack + decay + 0.05);
  }

  tone(dest, { type = 'sine', freq = 440, to, vol = 0.2, attack = 0.01, decay = 0.5, delay = 0 }) {
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
    const g = ctx.createGain();
    this.env(g, t, vol, attack, decay);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  click(dest, vol, freq) {
    this.burst(dest, { vol, freq, q: 2, type: 'bandpass', attack: 0.001, decay: 0.03 });
  }

  // snow crunch outside, hollow floorboards inside the cabin
  step(dest, vol, wood) {
    if (wood) {
      this.tone(dest, { freq: 95 + Math.random() * 30, to: 60, vol: vol * 1.4, attack: 0.004, decay: 0.12 });
      this.burst(dest, { vol: vol * 0.5, freq: 500 + Math.random() * 300, q: 3, decay: 0.06 });
      if (Math.random() < 0.12) this.tone(dest, { type: 'triangle', freq: 300 + Math.random() * 200, to: 220, vol: vol * 0.25, attack: 0.05, decay: 0.35 });
    } else {
      this.burst(dest, { vol, freq: 700 + Math.random() * 900, q: 0.9, decay: 0.14 });
    }
  }

  footstep(sprint, wood = false) {
    if (!this.ctx) return;
    this.step(this.master, sprint ? 0.2 : 0.13, wood);
  }

  remoteStep(x, y, z, wood = false) {
    if (!this.ctx) return;
    this.step(this.panner(x, y, z), 0.3, wood);
  }

  monsterStep(x, y, z) {
    if (!this.ctx) return;
    const p = this.panner(x, y, z);
    this.burst(p, { vol: 0.7, freq: 380 + Math.random() * 300, q: 0.8, decay: 0.28 });
    this.tone(p, { freq: 70, to: 40, vol: 0.35, attack: 0.005, decay: 0.25 });
    if (Math.random() < 0.35) setTimeout(() => this.ctx && this.click(p, 0.8, 2600 + Math.random() * 1500), 90);
  }

  heartbeat(vol) {
    this.tone(this.master, { freq: 58, to: 38, vol, attack: 0.01, decay: 0.16 });
    this.tone(this.master, { freq: 52, to: 36, vol: vol * 0.75, attack: 0.01, decay: 0.2, delay: 0.24 });
  }

  stinger() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
    const g = ctx.createGain();
    this.env(g, t, 0.16, 0.03, 2.6);
    hp.connect(g).connect(this.master);
    for (const f of [1170, 1244, 1318, 1397, 1661]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 0.94, t + 2.6);
      o.connect(hp);
      o.start(t); o.stop(t + 2.7);
    }
    this.tone(this.master, { freq: 48, to: 30, vol: 0.6, attack: 0.01, decay: 1.6 });
  }

  scream() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.03);
    g.gain.setValueAtTime(0.55, t + 1.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
    this.shaper.connect(g).connect(this.master);
    setTimeout(() => { try { this.shaper.disconnect(); } catch {} }, 2100);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(2800, t);
    bp.frequency.exponentialRampToValueAtTime(600, t + 1.8);
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    src.connect(bp).connect(this.shaper);
    src.start(t, 0, 1.9);
    for (const f of [430, 452, 618, 897]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.35, t + 1.8);
      const og = ctx.createGain(); og.gain.value = 0.25;
      o.connect(og).connect(this.shaper);
      o.start(t); o.stop(t + 1.9);
    }
  }

  wail(x, y, z) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = this.panner(x, y, z);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.9, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);
    bp.connect(g).connect(p);
    for (const [f, d] of [[330, 0], [349, 7]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = d;
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 1.55, t + 1.2);
      o.frequency.linearRampToValueAtTime(f * 0.7, t + 3.5);
      const vib = ctx.createOscillator(); vib.frequency.value = 6;
      const vg = ctx.createGain(); vg.gain.value = 9;
      vib.connect(vg).connect(o.frequency);
      o.connect(bp);
      o.start(t); o.stop(t + 3.7); vib.start(t); vib.stop(t + 3.7);
    }
  }

  blink() {
    if (!this.ctx) return;
    this.tone(this.master, { freq: 45, to: 30, vol: 0.4, attack: 0.005, decay: 0.3 });
  }

  chime() {
    if (!this.ctx) return;
    this.tone(this.master, { freq: 660, vol: 0.12, decay: 0.9 });
    this.tone(this.master, { freq: 990, vol: 0.08, decay: 0.9, delay: 0.08 });
  }

  clank(x, y, z) {
    if (!this.ctx) return;
    const p = this.panner(x, y, z);
    this.tone(p, { type: 'square', freq: 220, vol: 0.12, decay: 0.25 });
    this.tone(p, { type: 'square', freq: 331, vol: 0.08, decay: 0.35 });
    this.burst(p, { vol: 0.4, freq: 2500, q: 3, decay: 0.12 });
  }

  engine(x, y, z, dur) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = this.panner(x, y, z, false);
    setTimeout(() => p.disconnect(), (dur + 4) * 1000);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const g = ctx.createGain(); g.gain.value = 0;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(48, t);
    o.frequency.linearRampToValueAtTime(70, t + dur);
    o.frequency.linearRampToValueAtTime(120, t + dur + 0.6);
    const am = ctx.createOscillator(); am.type = 'square'; am.frequency.value = 7;
    const amg = ctx.createGain(); amg.gain.value = 0.25;
    am.connect(amg).connect(g.gain);
    g.gain.setValueAtTime(0.3, t);
    o.connect(lp).connect(g).connect(p);
    o.start(t); am.start(t);
    o.stop(t + dur + 2.5); am.stop(t + dur);
  }
}
