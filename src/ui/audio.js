// Procedural Web Audio: layered SFX + a small looping BGM bed. No asset files.
// Works with the browser AudioContext and WeChat's wx.createWebAudioContext (base lib >= 2.19).
/* global wx */

export function createAudio(isWx) {
  let ac = null, master = null, sfx = null, music = null, noiseBuf = null;
  let muted = false, started = false, bgmTimer = null, nextBar = 0, bar = 0, mood = 'calm';
  let lastHitAt = 0;

  function init() {
    if (ac) return true;
    try {
      if (isWx) ac = wx.createWebAudioContext && wx.createWebAudioContext();
      else {
        const AC = window.AudioContext || window.webkitAudioContext;
        ac = AC ? new AC() : null;
      }
    } catch (e) { ac = null; }
    if (!ac) return false;
    master = ac.createGain(); master.gain.value = muted ? 0 : 0.9;
    let out = master;
    try {
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      master.connect(comp); out = comp;
    } catch (e) { /* compressor optional */ }
    out.connect(ac.destination);
    sfx = ac.createGain(); sfx.gain.value = 0.32; sfx.connect(master);
    music = ac.createGain(); music.gain.value = 0.075; music.connect(master);
    const len = Math.floor(ac.sampleRate * 1.2);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  const vary = (v) => v * (0.95 + Math.random() * 0.1); // ±5% pitch variation

  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  function tone(type, f0, f1, dur, peak, dest, at) {
    const t = at || ac.currentTime;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(vary(f0), t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, 0.005, peak, dur);
    o.connect(g); g.connect(dest || sfx);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dur, peak, fType, f0, f1, at) {
    const t = at || ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = fType; f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); env(g, t, 0.004, peak, dur);
    s.connect(f); f.connect(g); g.connect(sfx);
    s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.05);
  }

  const SFX = {
    click() { tone('triangle', 880, 660, 0.06, 0.25); },
    key() { tone('sine', 1250, 1000, 0.035, 0.12); },
    tick() { tone('sine', 1600, 1400, 0.025, 0.05); },
    fire(heavy) {
      noise(0.25, heavy ? 0.9 : 0.7, 'lowpass', 2400, 300);
      tone('sine', heavy ? 120 : 160, 45, 0.28, 0.8);
    },
    zap() { tone('sawtooth', 300, 1400, 0.18, 0.18); noise(0.1, 0.25, 'highpass', 3000); },
    boom(size) { // size 0..1
      const s = Math.max(0.2, Math.min(1, size));
      noise(0.35 + 0.45 * s, 0.5 + 0.5 * s, 'lowpass', 1800, 140);
      tone('sine', 90, 35, 0.3 + 0.4 * s, 0.6 + 0.4 * s);
    },
    hit() {
      const now = ac.currentTime;
      if (now - lastHitAt < 0.06) return; // rate-limit stacked impacts
      lastHitAt = now;
      tone('square', 520, 380, 0.09, 0.12); tone('triangle', 1040, 700, 0.12, 0.18);
    },
    pop() { tone('sine', 700, 1300, 0.09, 0.3); noise(0.08, 0.25, 'bandpass', 2500); },
    spark() { noise(0.18, 0.35, 'highpass', 4000); tone('square', 1800, 600, 0.12, 0.06); },
    turn() { const t = ac.currentTime; tone('triangle', 660, 0, 0.12, 0.2, sfx, t); tone('triangle', 990, 0, 0.18, 0.2, sfx, t + 0.09); },
    thud() { tone('sine', 85, 38, 0.22, 0.7); noise(0.18, 0.4, 'lowpass', 500, 120); },
    clank() { tone('square', 190, 120, 0.08, 0.1); noise(0.05, 0.2, 'bandpass', 1800); },
    whistle(dur) { // falling-shell whistle: pitch drops as it comes down
      const t = ac.currentTime, d = Math.max(0.3, Math.min(2.5, dur || 1));
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(vary(1500), t); o.frequency.exponentialRampToValueAtTime(620, t + d);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + d * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(sfx); o.start(t); o.stop(t + d + 0.05);
    },
    win() { const t = ac.currentTime; [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, 0, 0.28, 0.28, sfx, t + i * 0.11)); },
    lose() { const t = ac.currentTime; [392, 330, 262].forEach((f, i) => tone('triangle', f, 0, 0.35, 0.25, sfx, t + i * 0.16)); },
  };

  // ---- BGM: 8-bar loop, look-ahead scheduled against ac.currentTime ----
  const BPM = 96, BEAT = 60 / BPM;
  const PROG = [[45, 57, 60, 64], [41, 53, 57, 60], [36, 48, 52, 55], [43, 55, 59, 62]]; // Am F C G (midi)
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function scheduleBar(t, i) {
    const ch = PROG[i % 4];
    const tense = mood === 'tense';
    for (let b = 0; b < 4; b++) { // bass
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'triangle'; o.frequency.value = mtof(ch[0] - 12 + (b === 2 ? 7 : 0));
      env(g, t + b * BEAT, 0.01, 0.9, BEAT * 0.8);
      o.connect(g); g.connect(music); o.start(t + b * BEAT); o.stop(t + (b + 1) * BEAT);
    }
    const steps = tense ? 8 : 4; // pluck arpeggio
    for (let s = 0; s < steps; s++) {
      const n = ch[1 + (s % 3)];
      const at = t + s * (4 * BEAT / steps);
      const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
      o.type = 'sawtooth'; o.frequency.value = mtof(n);
      f.type = 'lowpass'; f.frequency.value = tense ? 1600 : 900;
      env(g, at, 0.01, 0.35, 0.35);
      o.connect(f); f.connect(g); g.connect(music); o.start(at); o.stop(at + 0.45);
    }
  }
  function pump() {
    if (!ac || muted) return;
    if (nextBar < ac.currentTime) nextBar = ac.currentTime + 0.05; // after mute / background: don't stack missed bars
    while (nextBar < ac.currentTime + 0.6) { scheduleBar(nextBar, bar++); nextBar += 4 * BEAT; }
  }
  function startBgm() {
    if (bgmTimer || !ac) return;
    nextBar = ac.currentTime + 0.1;
    bgmTimer = setInterval(pump, 120); // only wakes the scheduler; timing comes from ac.currentTime
    pump();
  }

  // Continuous engine while a tank drives: low sawtooth rumble + filtered track rattle.
  let eng = null;
  function engineNodes() {
    const o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; o.frequency.value = 46; o2.type = 'square'; o2.frequency.value = 23;
    f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g); g.connect(sfx);
    const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const nf = ac.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1100; nf.Q.value = 1.5;
    const ng = ac.createGain(); ng.gain.value = 0;
    n.connect(nf); nf.connect(ng); ng.connect(sfx);
    o.start(); o2.start(); n.start();
    return { o, o2, g, ng };
  }

  const api = {
    engine(level) {
      if (!ac) return;
      try {
        if (!eng) { if (level <= 0) return; eng = engineNodes(); }
        const t = ac.currentTime, lv = muted ? 0 : Math.max(0, Math.min(1, level));
        eng.g.gain.setTargetAtTime(lv * 0.45, t, 0.07);
        eng.ng.gain.setTargetAtTime(lv * 0.1, t, 0.07);
        eng.o.frequency.setTargetAtTime(46 + 26 * lv, t, 0.12);
        eng.o2.frequency.setTargetAtTime(23 + 13 * lv, t, 0.12);
      } catch (e) { /* never block gameplay on audio */ }
    },
    unlock() {
      if (!init()) return;
      try { if (ac.state === 'suspended') ac.resume(); } catch (e) { /* ignore */ }
      if (!started) { started = true; startBgm(); }
    },
    play(name, arg) {
      if (muted || !ac) return;
      try { SFX[name] && SFX[name](arg); } catch (e) { /* never block gameplay on audio */ }
    },
    setMood(m) { mood = m; },
    get muted() { return muted; },
    setMuted(m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : 0.9;
      if (!muted && ac) nextBar = Math.max(nextBar, ac.currentTime + 0.1);
    },
    suspend() { try { ac && ac.suspend(); } catch (e) { /* ignore */ } },
    resume() { try { ac && ac.resume(); } catch (e) { /* ignore */ } },
  };
  return api;
}
