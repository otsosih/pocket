/* «ДВОРЫ» — G.Audio: 100% Web Audio synthesis (no samples, no network).
   Music: original procedural tracks ('run' — dark 90s synth-pop/post-punk in A minor; 'menu' — lo-fi cassette in E minor).
   SFX: short synthesized one-shots. Everything no-ops silently if Web Audio is unavailable. */
window.G = window.G || {};
G.Audio = (function () {
  'use strict';
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, comp = null, musicBus = null, sfxBus = null;
  var musicOn = true, sfxOn = true, unlocked = false, inited = false;
  var wantState = 'off', engine = null, timer = null, intensity = 0;
  var lastCoinT = -10, coinCombo = 0;
  var MUSIC_LVL = 0.5, SFX_LVL = 0.85;

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function rnd(a) { return a[(Math.random() * a.length) | 0]; }

  // ---------------------------------------------------------------- shared synth resources per context
  function resources(c) {
    if (c.__dvRes) return c.__dvRes;
    var len = c.sampleRate | 0, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // brown-ish noise for rumbles/hiss
    var bbuf = c.createBuffer(1, len * 2, c.sampleRate), bd = bbuf.getChannelData(0), last = 0;
    for (i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
    // 25% pulse wave (classic 8-bit lead)
    var N = 32, re = new Float32Array(N + 1), im = new Float32Array(N + 1), duty = 0.25;
    for (var n = 1; n <= N; n++) {
      re[n] = Math.sin(2 * Math.PI * n * duty) / (n * Math.PI);
      im[n] = (1 - Math.cos(2 * Math.PI * n * duty)) / (n * Math.PI);
    }
    var pulse = c.createPeriodicWave(re, im);
    c.__dvRes = { noise: buf, brown: bbuf, pulse: pulse };
    return c.__dvRes;
  }

  function noiseSrc(c, t, dur, brown) {
    var r = resources(c), s = c.createBufferSource();
    s.buffer = brown ? r.brown : r.noise; s.loop = true;
    var off = Math.random() * 0.5;
    s.start(t, off); s.stop(t + dur + 0.05);
    return s;
  }
  function osc(c, type, f, t, dur) {
    var o = c.createOscillator();
    if (type === 'pulse') o.setPeriodicWave(resources(c).pulse); else o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function gainEnv(c, t, a, peak, dur, rel) {
    var g = c.createGain(), p = g.gain;
    p.setValueAtTime(0.0001, t);
    p.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + Math.max(a, 0.002));
    if (rel) { // sustain then release
      p.setValueAtTime(Math.max(peak, 0.0002), t + Math.max(dur - rel, a + 0.003));
    }
    p.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }
  function filt(c, type, f, q) { var b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q != null) b.Q.value = q; return b; }

  // ---------------------------------------------------------------- instruments (scheduled at time t)
  function Inst(c) {
    var I = {};
    I.kick = function (out, t, v, soft) {
      var o = osc(c, 'sine', soft ? 110 : 150, t, 0.45);
      o.frequency.exponentialRampToValueAtTime(soft ? 48 : 44, t + (soft ? 0.14 : 0.11));
      var g = gainEnv(c, t, 0.003, 0.95 * v, soft ? 0.32 : 0.42);
      o.connect(g); g.connect(out);
      if (!soft) { // beater click
        var n = noiseSrc(c, t, 0.02), f = filt(c, 'highpass', 2500), g2 = gainEnv(c, t, 0.001, 0.12 * v, 0.018);
        n.connect(f); f.connect(g2); g2.connect(out);
      }
    };
    I.snare = function (out, t, v, soft) {
      var n = noiseSrc(c, t, 0.25), f = filt(c, soft ? 'bandpass' : 'highpass', soft ? 2200 : 1400, soft ? 0.8 : 0.7);
      var g = gainEnv(c, t, 0.002, (soft ? 0.16 : 0.32) * v, soft ? 0.12 : 0.2);
      n.connect(f); f.connect(g); g.connect(out);
      var o = osc(c, 'triangle', 200, t, 0.12); o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
      var g2 = gainEnv(c, t, 0.002, (soft ? 0.12 : 0.28) * v, 0.09);
      o.connect(g2); g2.connect(out);
    };
    I.hat = function (out, t, v, open) {
      var d = open ? 0.22 : 0.045, n = noiseSrc(c, t, d), f = filt(c, 'highpass', 7200), f2 = filt(c, 'peaking', 10000, 1);
      f2.gain.value = 4;
      var g = gainEnv(c, t, 0.001, (open ? 0.07 : 0.085) * v, d);
      n.connect(f); f.connect(f2); f2.connect(g); g.connect(out);
    };
    I.bass = function (out, t, m, dur, v, bright) {
      var f0 = mtof(m), o1 = osc(c, 'sawtooth', f0, t, dur), o2 = osc(c, 'square', f0 * 0.5, t, dur);
      o1.detune.value = 6;
      var lp = filt(c, 'lowpass', 200, 6), top = 700 + 1500 * bright;
      lp.frequency.setValueAtTime(220, t);
      lp.frequency.exponentialRampToValueAtTime(top, t + 0.012);
      lp.frequency.exponentialRampToValueAtTime(260, t + Math.min(dur, 0.16));
      var mix = c.createGain(); mix.gain.value = 1;
      var s2 = c.createGain(); s2.gain.value = 0.45;
      var g = gainEnv(c, t, 0.004, 0.24 * v, dur * 0.95, dur * 0.3);
      o1.connect(lp); o2.connect(s2); s2.connect(lp); lp.connect(g); g.connect(out);
    };
    I.pad = function (out, t, notes, dur, v) {
      for (var i = 0; i < notes.length; i++) {
        for (var k = -1; k <= 1; k += 2) {
          var o = osc(c, 'sawtooth', mtof(notes[i]), t, dur + 0.4);
          o.detune.value = k * 9;
          var g = c.createGain(), p = g.gain;
          p.setValueAtTime(0.0001, t);
          p.linearRampToValueAtTime(0.03 * v, t + 0.12);
          p.setValueAtTime(0.03 * v, t + dur - 0.05);
          p.linearRampToValueAtTime(0.0001, t + dur + 0.35);
          o.connect(g); g.connect(out);
        }
      }
    };
    I.lead = function (out, t, m, dur, v, wave) {
      var f0 = mtof(m), o = osc(c, wave || 'pulse', f0, t, dur + 0.1), o2 = osc(c, 'square', f0, t, dur + 0.1);
      o2.detune.value = 7;
      var vib = osc(c, 'sine', 5.6, t, dur + 0.1), vg = c.createGain();
      vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(0, t + 0.12); vg.gain.linearRampToValueAtTime(14, t + 0.4);
      vib.connect(vg); vg.connect(o.detune); vg.connect(o2.detune);
      var lp = filt(c, 'lowpass', 3000, 0.7);
      var g = gainEnv(c, t, 0.006, 0.075 * v, dur + 0.08, Math.min(0.08, dur * 0.4));
      var s2 = c.createGain(); s2.gain.value = 0.35;
      o.connect(lp); o2.connect(s2); s2.connect(lp); lp.connect(g); g.connect(out);
    };
    I.arp = function (out, t, m, v) {
      var o = osc(c, 'triangle', mtof(m), t, 0.2), o2 = osc(c, 'square', mtof(m), t, 0.2);
      var s2 = c.createGain(); s2.gain.value = 0.15;
      var g = gainEnv(c, t, 0.003, 0.07 * v, 0.16);
      o.connect(g); o2.connect(s2); s2.connect(g); g.connect(out);
    };
    // electric-piano-ish FM voice (menu)
    I.ep = function (out, t, m, dur, v, wow) {
      var f0 = mtof(m), car = osc(c, 'sine', f0, t, dur + 0.6), mod = osc(c, 'sine', f0, t, dur + 0.6), mg = c.createGain();
      mg.gain.setValueAtTime(f0 * 1.6, t); mg.gain.exponentialRampToValueAtTime(f0 * 0.15, t + 0.5);
      mod.connect(mg); mg.connect(car.frequency);
      if (wow) { wow.connect(car.detune); wow.connect(mod.detune); }
      var g = c.createGain(), p = g.gain;
      p.setValueAtTime(0.0001, t); p.exponentialRampToValueAtTime(0.05 * v, t + 0.01);
      p.exponentialRampToValueAtTime(0.02 * v, t + 0.6);
      p.setValueAtTime(0.02 * v, t + Math.max(dur, 0.62));
      p.exponentialRampToValueAtTime(0.0001, t + dur + 0.55);
      car.connect(g); g.connect(out);
    };
    I.subBass = function (out, t, m, dur, v, wow) {
      var o = osc(c, 'triangle', mtof(m), t, dur + 0.2), o2 = osc(c, 'sine', mtof(m), t, dur + 0.2);
      if (wow) { wow.connect(o.detune); wow.connect(o2.detune); }
      var g = gainEnv(c, t, 0.02, 0.2 * v, dur + 0.15, dur * 0.4);
      var s = c.createGain(); s.gain.value = 0.5;
      o.connect(s); s.connect(g); o2.connect(g); g.connect(out);
    };
    I.bell = function (out, t, m, dur, v, wow) {
      var o = osc(c, 'triangle', mtof(m), t, dur + 0.3);
      if (wow) wow.connect(o.detune);
      var g = gainEnv(c, t, 0.01, 0.08 * v, dur + 0.25, dur * 0.5);
      o.connect(g); g.connect(out);
    };
    return I;
  }

  // ---------------------------------------------------------------- harmony
  var CH = { // [root pitch class, intervals]
    Am: [9, [0, 3, 7]], F: [5, [0, 4, 7]], C: [0, [0, 4, 7]], G: [7, [0, 4, 7]], E: [4, [0, 4, 7]], Dm: [2, [0, 3, 7]],
    Em: [4, [0, 3, 7]], Cmaj7: [0, [0, 4, 7, 11]], Am7: [9, [0, 3, 7, 10]], B7: [11, [0, 4, 7, 10]], D: [2, [0, 4, 7]], G6: [7, [0, 4, 7, 9]]
  };
  function voice(name, lo) { // chord tones inside [lo, lo+12)
    var ch = CH[name], out = [];
    for (var i = 0; i < ch[1].length; i++) { var pc = (ch[0] + ch[1][i]) % 12, m = lo + ((pc - lo) % 12 + 12) % 12; out.push(m); }
    return out.sort(function (a, b) { return a - b; });
  }
  function bassRoot(name) { var pc = CH[name][0]; return 40 + ((pc - 40) % 12 + 12) % 12; } // E2..D#3

  // Melodies: per bar list of [eighth-position, midi, length-in-eighths]. Original, A natural/harmonic minor.
  var MEL = {
    A: [
      [[0, 76, 2], [2, 72, 1], [3, 74, 1], [4, 76, 3], [7, 69, 1]],
      [[0, 77, 2], [2, 76, 1], [3, 72, 1], [4, 69, 4]],
      [[0, 79, 2], [2, 76, 1], [3, 72, 1], [4, 67, 2], [6, 72, 2]],
      [[0, 71, 3], [3, 74, 1], [4, 79, 2], [6, 74, 2]],
      [[0, 76, 2], [2, 72, 1], [3, 74, 1], [4, 76, 2], [6, 81, 2]],
      [[0, 81, 1], [1, 79, 1], [2, 77, 2], [4, 76, 2], [6, 72, 2]],
      [[0, 76, 2], [2, 74, 2], [4, 72, 2], [6, 67, 2]],
      [[0, 71, 2], [2, 72, 1], [3, 71, 1], [4, 67, 4]]
    ],
    B: [
      [[0, 81, 4], [4, 79, 2], [6, 77, 2]],
      [[0, 79, 4], [4, 74, 2], [6, 71, 2]],
      [[0, 72, 3], [3, 76, 3], [6, 81, 2]],
      [[0, 81, 6]],
      [[0, 81, 2], [2, 84, 2], [4, 81, 2], [6, 77, 2]],
      [[0, 79, 2], [2, 83, 2], [4, 79, 2], [6, 74, 2]],
      [[0, 80, 4], [4, 83, 2], [6, 76, 2]],
      [[0, 80, 2], [2, 76, 2], [4, 71, 2], [6, 68, 2]]
    ],
    C: [
      [[0, 74, 2], [2, 77, 2], [4, 81, 3], [7, 79, 1]],
      [[0, 76, 4], [4, 72, 2], [6, 69, 2]],
      [[0, 71, 2], [2, 68, 2], [4, 71, 2], [6, 74, 2]],
      [[0, 72, 6], [6, 69, 2]],
      [[0, 74, 2], [2, 77, 2], [4, 81, 2], [6, 86, 2]],
      [[0, 84, 3], [3, 81, 1], [4, 77, 4]],
      [[0, 79, 2], [2, 83, 2], [4, 86, 2], [6, 83, 2]],
      [[0, 80, 4], [4, 76, 2], [6, 71, 2]]
    ]
  };
  var SECTIONS = {
    intro: { chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G'], mel: null, drums: 'intro', bass: 'roots' },
    A: { chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'C', 'G'], mel: 'A', drums: 'main', bass: 'drive' },
    B: { chords: ['F', 'G', 'Am', 'Am', 'F', 'G', 'E', 'E'], mel: 'B', drums: 'main', bass: 'octave' },
    C: { chords: ['Dm', 'Am', 'E', 'Am', 'Dm', 'F', 'G', 'E'], mel: 'C', drums: 'main', bass: 'drive' },
    brk: { chords: ['Am', 'Am', 'F', 'F', 'C', 'C', 'G', 'E'], mel: null, drums: 'break', bass: 'held' }
  };
  var NEXT = { intro: ['A'], A: ['B', 'C', 'B'], B: ['A', 'C', 'A'], C: ['A', 'brk', 'B'], brk: ['A', 'C'] };
  var BASSPAT = { drive: [0, 0, 12, 0, 0, 0, 12, 7], octave: [0, 12, 0, 12, 0, 12, 0, 12], roots: [0, 0, 0, 0, 0, 0, 0, 0] };

  // ---------------------------------------------------------------- music engine (works on AudioContext or OfflineAudioContext)
  function createTrack(c, dest, kind) {
    var I = Inst(c), T = { kind: kind };
    var out = c.createGain(); out.gain.value = 1; out.connect(dest);
    T.out = out;
    var nodes = [out], sources = [];
    function keep(n) { nodes.push(n); return n; }

    if (kind === 'run') {
      var drums = keep(c.createGain()); drums.gain.value = 1; drums.connect(out);
      var bassB = keep(c.createGain()); bassB.gain.value = 1; bassB.connect(out);
      // pad: lowpass + chorus (modulated short delay)
      var padIn = keep(c.createGain()), padLp = keep(filt(c, 'lowpass', 1700, 0.5)), cho = keep(c.createDelay(0.05)),
        choG = keep(c.createGain()), lfo = keep(c.createOscillator()), lfoG = keep(c.createGain());
      padIn.connect(padLp); padLp.connect(out); padLp.connect(cho); cho.connect(choG); choG.connect(out);
      cho.delayTime.value = 0.018; choG.gain.value = 0.6; lfo.frequency.value = 0.35; lfoG.gain.value = 0.004;
      lfo.connect(lfoG); lfoG.connect(cho.delayTime); lfo.start(); sources.push(lfo);
      // lead + arp through tempo-synced echo
      var leadIn = keep(c.createGain()), echo = keep(c.createDelay(1.5)), fb = keep(c.createGain()), echoLp = keep(filt(c, 'lowpass', 2200)),
        wet = keep(c.createGain());
      leadIn.connect(out); leadIn.connect(echo); echo.connect(echoLp); echoLp.connect(fb); fb.connect(echo); echoLp.connect(wet); wet.connect(out);
      fb.gain.value = 0.32; wet.gain.value = 0.3;
      T.bpm = 136; T.step = 0; T.next = 0; T.sec = 'intro'; T.leadOn = true; T.wave = 'pulse'; T.secCount = 0;
      T.setTempo = function (bpm, t) { T.bpm = bpm; echo.delayTime.setTargetAtTime(0.75 * 60 / bpm, t, 0.1); };
      T.setTempo(136, c.currentTime);
      T.newSection = function () {
        var prev = T.sec, opts = NEXT[prev], nx = rnd(opts);
        if (T.secCount > 0 && T.secCount % 5 === 0 && prev !== 'brk') nx = 'brk';
        T.sec = nx; T.secCount++;
        T.leadOn = Math.random() < 0.8; T.wave = Math.random() < 0.5 ? 'pulse' : 'square';
      };
      T.playStep = function (t, s, sd, inten) {
        var sec = SECTIONS[T.sec], bar = (s >> 4) & 7, pos = s & 15, ch = sec.chords[bar], dr = sec.drums;
        // --- drums
        if (dr === 'main') {
          if (pos % 4 === 0) I.kick(drums, t, 1);
          if (inten > 0.7 && bar % 2 === 1 && pos === 14) I.kick(drums, t, 0.6);
          if (pos === 4 || pos === 12) I.snare(drums, t, 1);
          if (bar === 7 && pos >= 13) I.snare(drums, t, 0.5 + (pos - 12) * 0.12);
          if (pos % 4 === 2) I.hat(drums, t, 1, inten > 0.5 && pos === 14);
          else if (inten > 0.3 && pos % 2 === 1) I.hat(drums, t, 0.45);
          else if (inten > 0.3 && pos % 4 === 0) I.hat(drums, t, 0.6);
        } else if (dr === 'intro') {
          if (pos % 4 === 0) I.kick(drums, t, bar < 4 ? 0.7 : 1);
          if (bar >= 4 && (pos === 4 || pos === 12)) I.snare(drums, t, 0.8);
          if (pos % 4 === 2) I.hat(drums, t, 0.8);
          if (bar === 7 && pos >= 12) I.snare(drums, t, 0.4 + (pos - 11) * 0.12);
        } else { // breakdown: sparse, builds up in the last two bars
          if (bar < 6) { if (pos === 0 || (pos === 8 && bar % 2)) I.kick(drums, t, 0.7, true); if (pos === 12) I.snare(drums, t, 0.5, true); }
          else if (bar === 6) { if (pos % 4 === 0) I.kick(drums, t, 0.9); if (pos % 4 === 0) I.snare(drums, t, 0.35); }
          else { if (pos % 4 === 0) I.kick(drums, t, 1); if (pos % 2 === 0) I.snare(drums, t, 0.35 + pos * 0.03); }
        }
        // --- bass
        var root = bassRoot(ch);
        if (sec.bass === 'held') {
          if (pos === 0) I.bass(bassB, t, root, sd * 15, 0.85, 0);
          else if (pos === 8 && bar >= 6) I.bass(bassB, t, root + 12, sd * 7, 0.7, 0.3);
        } else if (pos % 2 === 0) {
          var off = BASSPAT[sec.bass][pos >> 1];
          I.bass(bassB, t, root + off, sd * 1.7, pos % 4 === 0 ? 1 : 0.8, 0.2 + inten * 0.5);
        } else if (inten > 0.85 && sec.bass !== 'roots' && (pos === 7 || pos === 15)) {
          I.bass(bassB, t, root, sd * 0.8, 0.55, 0.4);
        }
        // --- pad
        if (pos === 0) I.pad(padIn, t, voice(ch, 57), sd * 16, sec.drums === 'break' ? 1.3 : (sec.mel ? 0.8 : 1));
        // --- lead melody
        if (sec.mel && T.leadOn && pos % 2 === 0) {
          var notes = MEL[sec.mel][bar];
          for (var i = 0; i < notes.length; i++) if (notes[i][0] === pos >> 1) I.lead(leadIn, t, notes[i][1], notes[i][2] * sd * 2 - 0.02, 1, T.wave);
        }
        // --- arpeggio layer (intensity, breakdown, or when lead rests)
        var arpOn = sec.drums === 'break' || (sec.mel && !T.leadOn) || inten > 0.6 || T.sec === 'intro' && bar >= 4;
        if (arpOn) {
          var vv = voice(ch, 69), seq = [0, 1, 2, 1, 0, 2, 1, 2], m = vv[seq[pos & 7] % vv.length] + (pos >= 8 && sec.drums !== 'break' ? 0 : 0);
          var av = (sec.mel && T.leadOn) ? 0.45 : 0.9;
          if (sec.drums !== 'break' || pos % 2 === 0) I.arp(leadIn, t, m + (pos === 15 ? 12 : 0), av);
        }
        // --- dynamic layer (skate ride / flight)
        try { layerStep(c, I, T, drums, bassB, leadIn, t, s, sd, ch, sec); } catch (e) { }
      };
    } else { // menu: lo-fi cassette
      var menuLp = keep(filt(c, 'lowpass', 3800, 0.5)), menuHp = keep(filt(c, 'highpass', 45));
      menuLp.connect(menuHp); menuHp.connect(out);
      // wow & flutter: slow + fast LFO summed into a detune control bus
      var wow = keep(c.createGain()); wow.gain.value = 1;
      var l1 = keep(c.createOscillator()), g1 = keep(c.createGain()), l2 = keep(c.createOscillator()), g2 = keep(c.createGain());
      l1.frequency.value = 0.55; g1.gain.value = 9; l2.frequency.value = 6.3; g2.gain.value = 2.5;
      l1.connect(g1); g1.connect(wow); l2.connect(g2); g2.connect(wow); l1.start(); l2.start(); sources.push(l1, l2);
      // tape hiss
      var hs = c.createBufferSource(); hs.buffer = resources(c).noise; hs.loop = true;
      var hf = keep(filt(c, 'bandpass', 5000, 0.4)), hg = keep(c.createGain()); hg.gain.value = 0.012;
      hs.connect(hf); hf.connect(hg); hg.connect(out); hs.start(); sources.push(hs); keep(hs);
      var echoM = keep(c.createDelay(2)), fbM = keep(c.createGain()), wetM = keep(c.createGain()), mIn = keep(c.createGain());
      mIn.connect(menuLp); mIn.connect(echoM); echoM.connect(fbM); fbM.connect(echoM); echoM.connect(wetM); wetM.connect(menuLp);
      fbM.gain.value = 0.35; wetM.gain.value = 0.35;
      var MCH = ['Em', 'Cmaj7', 'Am7', 'B7', 'Em', 'Cmaj7', 'G6', 'B7'];
      var PENT = [64, 67, 69, 71, 74, 76, 79]; // E minor pentatonic
      T.bpm = 80; T.step = 0; T.next = 0; T.sec = 'menu'; T.phrase = [];
      echoM.delayTime.value = 0.75 * 60 / 80;
      T.setTempo = function () { };
      T.newSection = function () { T.secCount = (T.secCount || 0) + 1; };
      function makePhrase(ch) { // 1-3 notes per bar from chord tones + pentatonic
        var tones = voice(ch, 64).concat(voice(ch, 76)), ph = [], slots = rnd([[0, 6], [2, 8, 12], [4, 10], [0, 3, 8]]);
        for (var i = 0; i < slots.length; i++) {
          var n = Math.random() < 0.65 ? rnd(tones) : rnd(PENT);
          if (n > 79) n -= 12;
          ph.push([slots[i], n]);
        }
        return ph;
      }
      T.playStep = function (t, s, sd) {
        var bar = (s >> 4) & 7, pos = s & 15, ch = MCH[bar], quiet = (T.secCount || 0) % 4 === 0 && bar < 4;
        if (pos === 0 || pos === 10) I.kick(menuLp, t, pos === 0 ? 0.55 : 0.35, true);
        if (pos === 4 || pos === 12) I.snare(menuLp, t, 0.45, true);
        if (pos % 2 === 0 && !quiet) I.hat(menuLp, t, pos % 4 === 2 ? 0.45 : 0.25);
        if (pos === 0) I.subBass(menuLp, t, bassRoot(ch), sd * 9, 1, wow);
        if (pos === 10) I.subBass(menuLp, t, bassRoot(ch) + (bar % 2 ? 7 : 0), sd * 5, 0.8, wow);
        if (pos === 0 || pos === 7) {
          var v = voice(ch, 55);
          for (var i = 0; i < v.length; i++) I.ep(menuLp, t + i * 0.012, v[i], pos === 0 ? sd * 6 : sd * 8, pos === 0 ? 0.9 : 0.6, wow);
        }
        if (pos === 0) T.phrase = (bar % 2 === 0 || Math.random() < 0.3) ? makePhrase(ch) : [];
        for (var k = 0; k < T.phrase.length; k++) if (T.phrase[k][0] === pos) I.bell(mIn, t, T.phrase[k][1], sd * 3, 1, wow);
      };
    }

    T.scheduleUntil = function (until, inten) {
      while (T.next < until) {
        var bpm = T.kind === 'run' ? 136 * (1 + 0.12 * inten) : T.bpm;
        if (Math.abs(bpm - T.bpm) > 0.05) T.setTempo(bpm, T.next);
        var sd = 60 / T.bpm / 4;
        if ((T.step & 127) === 0 && T.step > 0) T.newSection();
        try { T.playStep(T.next, T.step, sd, inten); } catch (e) { }
        T.step++; T.next += sd;
      }
    };
    T.start = function (t) { T.next = t; T.step = 0; };
    T.stop = function (t) {
      try { out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value, t); out.gain.linearRampToValueAtTime(0, t + 0.35); } catch (e) { }
      setTimeout(function () {
        for (var i = 0; i < sources.length; i++) try { sources[i].stop(); } catch (e) { }
        for (i = 0; i < nodes.length; i++) try { nodes[i].disconnect(); } catch (e) { }
      }, 600);
    };
    return T;
  }

  // ---------------------------------------------------------------- live context
  function ensureCtx() {
    if (ctx) return ctx;
    if (!AC) return null;
    try {
      ctx = new AC({ latencyHint: 'interactive' });
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.2;
      master = ctx.createGain(); master.gain.value = 0.9;
      master.connect(comp); comp.connect(ctx.destination);
      musicBus = ctx.createGain(); musicBus.gain.value = musicOn ? MUSIC_LVL : 0; musicBus.connect(master);
      sfxBus = ctx.createGain(); sfxBus.gain.value = sfxOn ? SFX_LVL : 0; sfxBus.connect(master);
      resources(ctx);
    } catch (e) { ctx = null; }
    return ctx;
  }
  function running() { return ctx && ctx.state === 'running'; }

  function tick() {
    if (!engine || !running()) return;
    var now = ctx.currentTime;
    if (engine.next < now - 0.1) engine.next = now + 0.03; // fell behind (throttled timer) — skip, don't burst
    engine.scheduleUntil(now + 0.13, intensity);
  }
  function startTimer() { if (!timer) timer = setInterval(tick, 25); }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }

  function applyMusic() {
    if (!ctx) return;
    var want = musicOn ? wantState : 'off';
    if (engine && engine.kind === want) return;
    if (engine) { engine.stop(ctx.currentTime); engine = null; }
    if (want === 'run' || want === 'menu') {
      engine = createTrack(ctx, musicBus, want);
      engine.start(ctx.currentTime + 0.08);
      startTimer(); tick();
    } else stopTimer();
  }

  function onVis() {
    if (!ctx) return;
    try {
      if (document.hidden) { stopAllLoops(0); ctx.suspend(); }
      else if (unlocked) ctx.resume().then(function () { if (engine) engine.next = Math.max(engine.next, ctx.currentTime + 0.05); }).catch(function () { });
    } catch (e) { }
  }

  // ---------------------------------------------------------------- SFX
  function S() { return ctx && running() && sfxOn ? ctx : null; }
  var SFX = {};
  SFX.coin = function (c, t, o) {
    var LAD = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    if (t - lastCoinT < 0.6) coinCombo = Math.min(coinCombo + 1, LAD.length - 1); else coinCombo = 0;
    lastCoinT = t;
    var base = 83 + LAD[coinCombo]; // B5 upward
    [[0, base, 0.05], [0.05, base + 5, 0.14]].forEach(function (n) {
      var a = osc(c, 'square', mtof(n[1]), t + n[0], n[2]), b = osc(c, 'sine', mtof(n[1]) * 2, t + n[0], n[2]),
        lp = filt(c, 'lowpass', 4500), g = gainEnv(c, t + n[0], 0.002, 0.12 * o.vol, n[2]), gb = c.createGain();
      gb.gain.value = 0.25;
      a.connect(lp); b.connect(gb); gb.connect(lp); lp.connect(g); g.connect(sfxBus);
    });
  };
  function whoosh(c, t, f0, f1, dur, v, q) {
    var n = noiseSrc(c, t, dur), bp = filt(c, 'bandpass', f0, q || 1.2);
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + dur * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(bp); bp.connect(g); g.connect(sfxBus);
  }
  function thud(c, t, f0, f1, dur, v) {
    var o = osc(c, 'sine', f0, t, dur); o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.7);
    var g = gainEnv(c, t, 0.003, v, dur); o.connect(g); g.connect(sfxBus);
  }
  function tone(c, type, t, f, dur, v, f1, lpF) {
    var o = osc(c, type, f, t, dur); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    var g = gainEnv(c, t, 0.004, v, dur, dur * 0.3);
    if (lpF) { var lp = filt(c, 'lowpass', lpF); o.connect(lp); lp.connect(g); } else o.connect(g);
    g.connect(sfxBus); return o;
  }
  SFX.jump = function (c, t, o) {
    whoosh(c, t, 500, 2600, 0.24, 0.3 * o.vol, 1.5);
    tone(c, 'triangle', t, 280, 0.16, 0.12 * o.vol, 620);
  };
  SFX.land = function (c, t, o) {
    thud(c, t, 130, 50, 0.16, 0.45 * o.vol);
    var n = noiseSrc(c, t, 0.08), lp = filt(c, 'lowpass', 500), g = gainEnv(c, t, 0.002, 0.25 * o.vol, 0.08);
    n.connect(lp); lp.connect(g); g.connect(sfxBus);
  };
  SFX.roll = function (c, t, o) { whoosh(c, t, 2400, 300, 0.32, 0.32 * o.vol, 1.2); thud(c, t + 0.02, 90, 55, 0.12, 0.2 * o.vol); };
  SFX.lane = function (c, t, o) { whoosh(c, t, 1800, 3200, 0.09, 0.14 * o.vol, 2); tone(c, 'sine', t, 1300, 0.025, 0.05 * o.vol); };
  SFX.crash = function (c, t, o) {
    var parts = [1, 2.76, 5.4, 8.93, 13.3], f = 190;
    for (var i = 0; i < parts.length; i++) {
      var a = osc(c, i % 2 ? 'square' : 'sine', f * parts[i], t, 0.9), g = gainEnv(c, t, 0.002, (0.11 / (1 + i * 0.6)) * o.vol, 0.5 + 0.35 / (i + 1));
      var bp = filt(c, 'lowpass', 3500); a.connect(bp); bp.connect(g); g.connect(sfxBus);
    }
    thud(c, t, 120, 38, 0.4, 0.75 * o.vol);
    var n = noiseSrc(c, t, 0.3), nf = filt(c, 'bandpass', 1200, 0.6), ng = gainEnv(c, t, 0.002, 0.35 * o.vol, 0.25);
    n.connect(nf); nf.connect(ng); ng.connect(sfxBus);
  };
  SFX.stumble = function (c, t, o) {
    thud(c, t, 110, 55, 0.18, 0.4 * o.vol);
    tone(c, 'triangle', t + 0.02, 330, 0.16, 0.12 * o.vol, 160, 1500);
    whoosh(c, t, 900, 400, 0.15, 0.12 * o.vol);
  };
  SFX.power = function (c, t, o) {
    [69, 73, 76, 81, 85, 88].forEach(function (m, i) {
      tone(c, 'square', t + i * 0.055, mtof(m), 0.1, 0.08 * o.vol, 0, 4000);
      tone(c, 'triangle', t + i * 0.055, mtof(m + 12), 0.1, 0.06 * o.vol);
    });
  };
  SFX.powerEnd = function (c, t, o) {
    [81, 76, 72, 69].forEach(function (m, i) { tone(c, 'triangle', t + i * 0.07, mtof(m), 0.12, 0.13 * o.vol); tone(c, 'square', t + i * 0.07, mtof(m), 0.1, 0.03 * o.vol, 0, 2000); });
  };
  SFX.whistle = function (c, t, o) {
    // pea whistle: sine ~2.7kHz with fast pea-trill FM + breath noise; short blast then long blast
    [[0, 0.16], [0.24, 0.55]].forEach(function (b) {
      var st = t + b[0], d = b[1], f = 2650 * (o.pitch || 1);
      var s = osc(c, 'sine', f, st, d), tr = osc(c, 'square', 26, st, d), tg = c.createGain(); tg.gain.value = 140;
      tr.connect(tg); tg.connect(s.frequency);
      var lp = filt(c, 'lowpass', 4500), g = c.createGain();
      g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.1 * o.vol, st + 0.02);
      g.gain.setValueAtTime(0.1 * o.vol, st + d - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, st + d);
      s.connect(lp); lp.connect(g); g.connect(sfxBus);
      var n = noiseSrc(c, st, d), nb = filt(c, 'bandpass', f, 3), ng = c.createGain();
      ng.gain.setValueAtTime(0.0001, st); ng.gain.exponentialRampToValueAtTime(0.06 * o.vol, st + 0.02); ng.gain.exponentialRampToValueAtTime(0.0001, st + d);
      n.connect(nb); nb.connect(ng); ng.connect(sfxBus);
    });
  };
  SFX.caught = function (c, t, o) {
    thud(c, t, 90, 28, 0.9, 0.85 * o.vol);
    var n = noiseSrc(c, t, 0.5), nf = filt(c, 'lowpass', 900), ng = gainEnv(c, t, 0.003, 0.35 * o.vol, 0.45);
    n.connect(nf); nf.connect(ng); ng.connect(sfxBus);
    [45, 48, 52].forEach(function (m) { // A minor stab falling
      var a = osc(c, 'sawtooth', mtof(m + 12), t + 0.05, 1.3); a.frequency.exponentialRampToValueAtTime(mtof(m), t + 1.3);
      var lp = filt(c, 'lowpass', 1400, 2); lp.frequency.setValueAtTime(1800, t); lp.frequency.exponentialRampToValueAtTime(250, t + 1.3);
      var g = gainEnv(c, t + 0.05, 0.01, 0.09 * o.vol, 1.3, 0.4); a.connect(lp); lp.connect(g); g.connect(sfxBus);
    });
  };
  SFX.click = function (c, t, o) { tone(c, 'square', t, 1400, 0.03, 0.06 * o.vol, 900, 3000); };
  SFX.highscore = function (c, t, o) {
    var seq = [[0, 72, 0.12], [0.12, 76, 0.12], [0.24, 79, 0.12], [0.36, 84, 0.5]];
    seq.forEach(function (n) {
      tone(c, 'square', t + n[0], mtof(n[1]), n[2], 0.08 * o.vol, 0, 3500);
      tone(c, 'triangle', t + n[0], mtof(n[1] - 12), n[2], 0.1 * o.vol);
    });
    [72, 76, 79].forEach(function (m) { tone(c, 'sawtooth', t + 0.36, mtof(m), 0.8, 0.035 * o.vol, 0, 2500); });
  };
  SFX.train = function (c, t, o) {
    var d = o.dur || 1.8, freqs = [311, 370, 466];
    freqs.forEach(function (f) {
      var a = osc(c, 'sawtooth', f, t, d);
      a.frequency.setValueAtTime(f * 1.03, t); a.frequency.linearRampToValueAtTime(f * 1.03, t + d * 0.45);
      a.frequency.linearRampToValueAtTime(f * 0.93, t + d * 0.7); // doppler drop as it passes
      var lp = filt(c, 'lowpass', 1600, 1), g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06 * o.vol, t + 0.08);
      g.gain.linearRampToValueAtTime(0.08 * o.vol, t + d * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      a.connect(lp); lp.connect(g); g.connect(sfxBus);
    });
  };
  SFX.dog = function (c, t, o) {
    [0, 0.22].forEach(function (dt) {
      var st = t + dt, a = osc(c, 'sawtooth', 520, st, 0.14); a.frequency.exponentialRampToValueAtTime(240, st + 0.12);
      var bp = filt(c, 'bandpass', 900, 2), bp2 = filt(c, 'bandpass', 1900, 3), g = gainEnv(c, st, 0.006, 0.22 * o.vol, 0.13);
      a.connect(bp); a.connect(bp2); bp.connect(g); bp2.connect(g); g.connect(sfxBus);
      var n = noiseSrc(c, st, 0.08), nf = filt(c, 'bandpass', 1200, 1), ng = gainEnv(c, st, 0.002, 0.12 * o.vol, 0.07);
      n.connect(nf); nf.connect(ng); ng.connect(sfxBus);
    });
  };
  SFX.boardOn = function (c, t, o) {
    tone(c, 'square', t, 900, 0.03, 0.08 * o.vol, 500, 3000); // clack
    thud(c, t, 160, 70, 0.1, 0.3 * o.vol);
    var n = noiseSrc(c, t, 0.7, true), lp = filt(c, 'lowpass', 500, 1), am = c.createGain(), mod = osc(c, 'square', 18, t, 0.7), mg = c.createGain();
    am.gain.value = 0.6; mg.gain.value = 0.35; mod.connect(mg); mg.connect(am.gain);
    var g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * o.vol, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    n.connect(lp); lp.connect(am); am.connect(g); g.connect(sfxBus);
  };

  // ================================================================ v2 additions: skate / trams / interactive props / loops / music layer
  function P(o) { return o.pitch || 1; }
  function jit(a) { return 1 + (Math.random() * 2 - 1) * a; }
  // filtered noise burst: type, freq, Q, start, dur, peak, attack
  function nb(c, t, type, f, q, dur, v, a, brown, f1) {
    var n = noiseSrc(c, t, dur, brown), fl = filt(c, type, f, q);
    if (f1) { fl.frequency.setValueAtTime(f, t); fl.frequency.exponentialRampToValueAtTime(f1, t + dur); }
    var g = gainEnv(c, t, a || 0.002, v, dur); n.connect(fl); fl.connect(g); g.connect(sfxBus); return g;
  }
  // struck-metal partials (bell / tin / register): parts = [[freq, amp, decay], ...]
  function partials(c, t, parts, v, type) {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], o = osc(c, type || 'sine', p[0], t, p[2] + 0.05), g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * p[1]), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + p[2]);
      o.connect(g); g.connect(sfxBus);
    }
  }
  // board clack: hard wood-on-asphalt transient
  function clack(c, t, v, f) {
    f = f || 1;
    nb(c, t, 'bandpass', 2200 * f, 1.4, 0.035, 0.45 * v, 0.001);
    var o = osc(c, 'square', 700 * f, t, 0.05); o.frequency.exponentialRampToValueAtTime(260 * f, t + 0.04);
    var lp = filt(c, 'lowpass', 2600), g = gainEnv(c, t, 0.001, 0.09 * v, 0.05); o.connect(lp); lp.connect(g); g.connect(sfxBus);
    thud(c, t, 190 * f, 80, 0.09, 0.32 * v);
  }
  SFX.skateDrop = function (c, t, o) {
    var v = o.vol;
    clack(c, t, v, P(o));
    clack(c, t + 0.12, 0.45 * v, P(o) * 1.06); // small bounce
    clack(c, t + 0.19, 0.18 * v, P(o) * 1.1);
    nb(c, t + 0.05, 'lowpass', 600, 1, 0.45, 0.16 * v, 0.06, true); // wheels start rolling
  };
  SFX.skatePush = function (c, t, o) {
    nb(c, t, 'bandpass', 900 * P(o), 0.8, 0.2, 0.28 * o.vol, 0.03, false, 450 * P(o)); // sole scuff
    nb(c, t, 'lowpass', 300, 1, 0.22, 0.25 * o.vol, 0.04, true);
  };
  SFX.ollie = function (c, t, o) {
    var v = o.vol, p = P(o);
    nb(c, t, 'highpass', 1800 * p, 0.7, 0.03, 0.55 * v, 0.001); // tail pop crack
    nb(c, t, 'bandpass', 3200 * p, 2, 0.05, 0.3 * v, 0.001);
    var tr = osc(c, 'triangle', 650 * p, t, 0.07); tr.frequency.exponentialRampToValueAtTime(220, t + 0.06);
    var g = gainEnv(c, t, 0.001, 0.2 * v, 0.07); tr.connect(g); g.connect(sfxBus);
    thud(c, t, 220 * p, 90, 0.1, 0.35 * v);
    whoosh(c, t + 0.03, 700, 2200, 0.2, 0.12 * v, 1.3);
  };
  SFX.skateLand = function (c, t, o) {
    var v = o.vol;
    thud(c, t, 150 * P(o), 45, 0.22, 0.55 * v); // wooden thud
    nb(c, t, 'bandpass', 420 * P(o), 3, 0.09, 0.35 * v, 0.001);
    nb(c, t + 0.018, 'lowpass', 1600, 0.8, 0.07, 0.3 * v, 0.001); // wheel slap
    var sq = osc(c, 'square', 300, t + 0.018, 0.06); sq.frequency.exponentialRampToValueAtTime(140, t + 0.07);
    var lp = filt(c, 'lowpass', 1200), g = gainEnv(c, t + 0.018, 0.001, 0.07 * v, 0.06); sq.connect(lp); lp.connect(g); g.connect(sfxBus);
    nb(c, t + 0.04, 'lowpass', 500, 1, 0.3, 0.12 * v, 0.03, true);
  };
  SFX.kickflip = function (c, t, o) {
    var v = o.vol;
    whoosh(c, t, 900, 3400, 0.26, 0.22 * v, 1.6);
    for (var i = 0; i < 4; i++) nb(c, t + 0.035 + i * 0.045, 'bandpass', 2600 + i * 300, 2.5, 0.025, (0.22 - i * 0.03) * v, 0.001); // flick flutter
    clack(c, t + 0.26, 0.45 * v, 1.15); // catch
  };
  SFX.skateBreak = function (c, t, o) {
    var v = o.vol, tt = t, gap = 0.07;
    for (var i = 0; i < 7; i++) {
      clack(c, tt, v * (0.9 - i * 0.11), (0.85 + Math.random() * 0.4) * P(o));
      if (i % 2) partials(c, tt + 0.01, [[1150 * jit(0.1), 1, 0.09], [2900 * jit(0.1), 0.5, 0.06]], 0.05 * v); // truck rattle
      tt += gap; gap *= 1.25;
    }
    nb(c, t, 'lowpass', 700, 1, 0.9, 0.18 * v, 0.02, true);
  };
  // ---- trams
  SFX.tramBell = function (c, t, o) {
    var p = P(o), v = o.vol;
    [0, 0.19].forEach(function (dt, k) {
      var st = t + dt, vv = v * (k ? 0.85 : 1);
      partials(c, st, [[905 * p, 1, 0.62], [1412 * p, 0.62, 0.5], [2236 * p, 0.42, 0.38], [3170 * p, 0.2, 0.22], [452 * p, 0.25, 0.55]], 0.085 * vv);
      nb(c, st, 'highpass', 4000, 0.7, 0.012, 0.12 * vv, 0.001); // clapper strike
    });
  };
  SFX.tramPass = function (c, t, o) {
    var d = o.dur || 2.2, v = o.vol;
    var n = noiseSrc(c, t, d, true), lp = filt(c, 'lowpass', 160, 1.2), g = c.createGain();
    lp.frequency.setValueAtTime(120, t); lp.frequency.linearRampToValueAtTime(320, t + d * 0.5); lp.frequency.linearRampToValueAtTime(140, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 * v, t + d * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    n.connect(lp); lp.connect(g); g.connect(sfxBus);
    var hum = osc(c, 'sawtooth', 118, t, d); hum.frequency.linearRampToValueAtTime(124, t + d * 0.45); hum.frequency.linearRampToValueAtTime(108, t + d * 0.65);
    var hl = filt(c, 'lowpass', 400), hg = c.createGain();
    hg.gain.setValueAtTime(0.0001, t); hg.gain.exponentialRampToValueAtTime(0.05 * v, t + d * 0.45); hg.gain.exponentialRampToValueAtTime(0.0001, t + d);
    hum.connect(hl); hl.connect(hg); hg.connect(sfxBus);
    // rail joints «тук-тук … тук-тук» (two bogies)
    for (var k = 0; k < 4; k++) {
      var bt = t + d * (0.18 + k * 0.17), env = Math.sin(Math.PI * (bt - t) / d);
      [0, 0.09].forEach(function (dt) {
        thud(c, bt + dt, 95, 55, 0.08, 0.35 * v * env);
        nb(c, bt + dt, 'bandpass', 1500, 1.5, 0.03, 0.18 * v * env, 0.001);
      });
    }
  };
  SFX.trolley = function (c, t, o) {
    var d = o.dur || 1.4, v = o.vol, p = P(o);
    [[1, 'sawtooth', 0.05], [2, 'sine', 0.06]].forEach(function (h) {
      var a = osc(c, h[1], 260 * p * h[0], t, d); a.frequency.exponentialRampToValueAtTime(1050 * p * h[0], t + d * 0.8);
      var bp = filt(c, 'bandpass', 900, 1.5), g = c.createGain();
      bp.frequency.setValueAtTime(700, t); bp.frequency.exponentialRampToValueAtTime(2200, t + d);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(h[2] * v, t + 0.25);
      g.gain.setValueAtTime(h[2] * v, t + d * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      a.connect(bp); bp.connect(g); g.connect(sfxBus);
    });
    var hm = osc(c, 'sine', 100, t, d), hg = gainEnv(c, t, 0.1, 0.12 * v, d, d * 0.3); hm.connect(hg); hg.connect(sfxBus);
  };
  // ---- interactive props
  SFX.pigeons = function (c, t, o) {
    var v = o.vol, n = 26;
    for (var i = 0; i < n; i++) {
      var dt = Math.pow(Math.random(), 1.6) * 0.8, f = 700 + Math.random() * 1100;
      nb(c, t + dt, 'bandpass', f, 1.4, 0.03 + Math.random() * 0.03, (0.25 + Math.random() * 0.2) * v * (1 - dt), 0.003);
    }
    thud(c, t, 140, 80, 0.06, 0.12 * v);
  };
  SFX.splash = function (c, t, o) {
    var v = o.vol;
    nb(c, t, 'bandpass', 2400, 0.7, 0.4, 0.5 * v, 0.004, false, 500);
    nb(c, t, 'highpass', 4500, 0.7, 0.18, 0.15 * v, 0.002);
    thud(c, t, 110, 50, 0.12, 0.3 * v);
    for (var i = 0; i < 5; i++) { var st = t + 0.08 + Math.random() * 0.3; tone(c, 'sine', st, 500 + Math.random() * 700, 0.05, 0.05 * v, 1300 + Math.random() * 700); }
  };
  SFX.box = function (c, t, o) {
    var v = o.vol;
    thud(c, t, 125 * P(o), 60, 0.14, 0.5 * v);
    nb(c, t, 'bandpass', 320 * P(o), 1.2, 0.1, 0.35 * v, 0.002);
    nb(c, t + 0.01, 'highpass', 2200, 0.7, 0.09, 0.07 * v, 0.004); // paper rustle
  };
  SFX.can = function (c, t, o) {
    var v = o.vol, p = P(o) * jit(0.05);
    partials(c, t, [[1240 * p, 1, 0.18], [2870 * p, 0.7, 0.12], [4130 * p, 0.45, 0.08], [6020 * p, 0.25, 0.05]], 0.13 * v);
    nb(c, t, 'highpass', 3000, 0.7, 0.02, 0.2 * v, 0.001);
    for (var i = 0; i < 5; i++) { // rolling / bouncing ticks
      var st = t + 0.16 + i * (0.09 - i * 0.008);
      partials(c, st, [[1240 * p * jit(0.03), 1, 0.05], [2870 * p, 0.5, 0.04]], 0.04 * v * (1 - i * 0.15));
    }
    nb(c, t + 0.15, 'bandpass', 3200, 3, 0.4, 0.04 * v, 0.03);
  };
  SFX.bottle = function (c, t, o) {
    var v = o.vol, p = P(o);
    tone(c, 'sine', t, 430 * p, 0.12, 0.3 * v, 300 * p);
    tone(c, 'triangle', t, 860 * p, 0.06, 0.07 * v, 640 * p);
    nb(c, t, 'bandpass', 700 * p, 8, 0.1, 0.4 * v, 0.001); // hollow plastic
    nb(c, t + 0.14, 'bandpass', 760 * p, 8, 0.06, 0.15 * v, 0.001); // small bounce
  };
  SFX.ball = function (c, t, o) {
    var v = o.vol;
    thud(c, t, 190, 75, 0.13, 0.55 * v);
    nb(c, t, 'lowpass', 1300, 0.8, 0.04, 0.35 * v, 0.001);
    tone(c, 'sine', t + 0.005, 310 * P(o), 0.14, 0.12 * v, 260);
  };
  SFX.shout = function (c, t, o) {
    // formant "voice" blip: sawtooth glottal source → parallel vowel band-passes (а → о / э → ы); no words
    var v = o.vol, p = P(o) * jit(0.06), d = 0.32 + Math.random() * 0.12;
    var V = Math.random() < 0.5 ? [[820, 1250, 2650], [520, 880, 2500]] : [[560, 1900, 2600], [430, 1500, 2400]];
    var f0 = 285 * p, src = osc(c, 'sawtooth', f0, t, d);
    src.frequency.setValueAtTime(f0 * 0.92, t); src.frequency.linearRampToValueAtTime(f0 * 1.18, t + d * 0.3); src.frequency.linearRampToValueAtTime(f0 * 0.85, t + d);
    var vib = osc(c, 'sine', 7, t, d), vg = c.createGain(); vg.gain.value = 22; vib.connect(vg); vg.connect(src.detune);
    var g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * v, t + 0.03);
    g.gain.setValueAtTime(0.5 * v, t + d * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d); g.connect(sfxBus);
    var amps = [1, 0.55, 0.22];
    for (var i = 0; i < 3; i++) {
      var bp = filt(c, 'bandpass', V[0][i], 9 + i * 3), a = c.createGain(); a.gain.value = amps[i] * 1.2;
      bp.frequency.setValueAtTime(V[0][i], t); bp.frequency.linearRampToValueAtTime(V[1][i], t + d);
      src.connect(bp); bp.connect(a); a.connect(g);
    }
    nb(c, t, 'bandpass', 2500, 1, 0.05, 0.05 * v, 0.005); // breath onset
  };
  SFX.cat = function (c, t, o) {
    var v = o.vol, d = 0.55;
    var n = noiseSrc(c, t, d), hp = filt(c, 'highpass', 2600), bp = filt(c, 'bandpass', 5200, 0.8), g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22 * v, t + 0.06);
    g.gain.setValueAtTime(0.22 * v, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    var am = c.createGain(); am.gain.value = 0.75; var lfo = osc(c, 'sine', 23, t, d), lg = c.createGain(); lg.gain.value = 0.25; lfo.connect(lg); lg.connect(am.gain);
    n.connect(hp); hp.connect(bp); bp.connect(am); am.connect(g); g.connect(sfxBus);
    tone(c, 'sawtooth', t + 0.02, 520, 0.12, 0.03 * v, 380, 1500); // tiny snarl
  };
  SFX.alarm = function (c, t, o) {
    var d = o.dur || 1.0, v = o.vol, step = 0.11, n = Math.floor(d / step);
    var a = osc(c, 'square', 960, t, d), a2 = osc(c, 'sawtooth', 960, t, d);
    for (var i = 0; i < n; i++) { var f = i % 2 ? 760 : 960; a.frequency.setValueAtTime(f, t + i * step); a2.frequency.setValueAtTime(f * 1.005, t + i * step); }
    var lp = filt(c, 'lowpass', 2800, 0.8), pk = filt(c, 'peaking', 1900, 2); pk.gain.value = 6;
    var g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07 * v, t + 0.01);
    g.gain.setValueAtTime(0.07 * v, t + d - 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    var s2 = c.createGain(); s2.gain.value = 0.4;
    a.connect(lp); a2.connect(s2); s2.connect(lp); lp.connect(pk); pk.connect(g); g.connect(sfxBus);
  };
  SFX.firework = function (c, t, o) {
    var v = o.vol, L = 0.75;
    var w = osc(c, 'sine', 650, t, L); w.frequency.exponentialRampToValueAtTime(2600, t + L);
    var wg = c.createGain(); wg.gain.setValueAtTime(0.0001, t); wg.gain.exponentialRampToValueAtTime(0.07 * v, t + 0.08); wg.gain.exponentialRampToValueAtTime(0.004, t + L);
    w.connect(wg); wg.connect(sfxBus);
    nb(c, t, 'bandpass', 1200, 1, L, 0.22 * v, 0.05, false, 4000); // rocket hiss
    thud(c, t + L, 85, 30, 0.45, 0.4 * v); // bang
    nb(c, t + L, 'lowpass', 900, 0.8, 0.35, 0.25 * v, 0.002);
    for (var i = 0; i < 38; i++) { // crackle
      var st = t + L + 0.12 + Math.random() * 0.9;
      nb(c, st, 'highpass', 2500 + Math.random() * 4000, 0.8, 0.012, (0.12 + Math.random() * 0.15) * v, 0.0008);
    }
  };
  SFX.sparks = function (c, t, o) {
    var v = o.vol;
    for (var i = 0; i < 14; i++) {
      var st = t + Math.random() * 0.3;
      nb(c, st, 'highpass', 5000, 0.7, 0.01, 0.15 * v, 0.0008);
      if (i % 3 === 0) tone(c, 'sine', st, 3200 + Math.random() * 3000, 0.05, 0.03 * v);
    }
    nb(c, t, 'bandpass', 4200, 1.5, 0.25, 0.08 * v, 0.004);
  };
  SFX.spring = function (c, t, o) {
    var v = o.vol, d = 0.6, p = P(o);
    var a = osc(c, 'triangle', 140 * p, t, d), b = osc(c, 'sine', 280 * p, t, d);
    a.frequency.exponentialRampToValueAtTime(330 * p, t + 0.12); a.frequency.exponentialRampToValueAtTime(190 * p, t + d);
    b.frequency.exponentialRampToValueAtTime(660 * p, t + 0.12); b.frequency.exponentialRampToValueAtTime(380 * p, t + d);
    var lfo = osc(c, 'sine', 15, t, d), lg = c.createGain(); lg.gain.setValueAtTime(350, t); lg.gain.exponentialRampToValueAtTime(10, t + d);
    lfo.connect(lg); lg.connect(a.detune); lg.connect(b.detune);
    var g = gainEnv(c, t, 0.004, 0.3 * v, d), gb = c.createGain(); gb.gain.value = 0.35;
    a.connect(g); b.connect(gb); gb.connect(g); g.connect(sfxBus);
    thud(c, t, 120, 60, 0.1, 0.3 * v);
  };
  SFX.letter = function (c, t, o) {
    var v = o.vol;
    [84, 88, 91, 96, 100].forEach(function (m, i) {
      tone(c, 'sine', t + i * 0.05, mtof(m), 0.35, 0.07 * v);
      tone(c, 'triangle', t + i * 0.05, mtof(m) * 2.01, 0.15, 0.02 * v);
    });
    for (var i = 0; i < 8; i++) tone(c, 'sine', t + 0.2 + Math.random() * 0.4, 4000 + Math.random() * 3500, 0.06, 0.018 * v);
  };
  SFX.mission = function (c, t, o) {
    var v = o.vol, seq = [[0, 72, 0.09], [0.09, 76, 0.09], [0.18, 79, 0.09], [0.27, 84, 0.12], [0.42, 83, 0.08], [0.5, 84, 0.45]];
    seq.forEach(function (n) {
      tone(c, 'square', t + n[0], mtof(n[1]), n[2], 0.06 * v, 0, 3200);
      tone(c, 'triangle', t + n[0], mtof(n[1] - 12), n[2], 0.09 * v);
    });
    [60, 64, 67, 72].forEach(function (m) { tone(c, 'triangle', t + 0.5, mtof(m), 0.5, 0.05 * v); });
  };
  SFX.box_open = function (c, t, o) {
    var v = o.vol;
    for (var i = 0; i < 12; i++) nb(c, t + i * 0.05, 'bandpass', 1800, 0.9, 0.04, (0.06 + i * 0.012) * v, 0.001); // drum roll
    whoosh(c, t, 400, 3000, 0.6, 0.12 * v, 1);
    thud(c, t + 0.62, 160, 60, 0.15, 0.35 * v); // lid pops
    [76, 80, 83, 88].forEach(function (m, i) { tone(c, 'square', t + 0.64 + i * 0.03, mtof(m), 0.45, 0.035 * v, 0, 3500); tone(c, 'sine', t + 0.64, mtof(m + 12), 0.6, 0.03 * v); });
    for (var k = 0; k < 6; k++) tone(c, 'sine', t + 0.7 + Math.random() * 0.4, 3500 + Math.random() * 3500, 0.07, 0.02 * v);
  };
  SFX.buy = function (c, t, o) {
    var v = o.vol;
    nb(c, t, 'bandpass', 1800, 1.5, 0.04, 0.3 * v, 0.001); // drawer mechanism «ка-»
    thud(c, t + 0.03, 220, 90, 0.07, 0.25 * v);
    partials(c, t + 0.08, [[2093, 1, 0.75], [2640, 0.35, 0.5], [5230, 0.4, 0.35], [7100, 0.15, 0.2]], 0.07 * v); // «дзынь»
    [[0.26, 3520], [0.33, 4700]].forEach(function (n) { partials(c, t + n[0], [[n[1], 1, 0.15], [n[1] * 2.4, 0.4, 0.08]], 0.05 * v); }); // coin
  };
  SFX['continue'] = function (c, t, o) {
    var v = o.vol;
    [0, 0.15, 0.3].forEach(function (dt) { // munch
      nb(c, t + dt, 'lowpass', 1100, 1, 0.09, 0.35 * v, 0.004, true);
      nb(c, t + dt + 0.01, 'bandpass', 2600, 1.2, 0.05, 0.08 * v, 0.003);
    });
    [72, 76, 79, 84, 88].forEach(function (m, i) {
      tone(c, 'triangle', t + 0.48 + i * 0.07, mtof(m), 0.2 + (i === 4 ? 0.3 : 0), 0.1 * v);
      tone(c, 'sine', t + 0.48 + i * 0.07, mtof(m + 12), 0.15, 0.03 * v);
    });
  };

  // ---------------------------------------------------------------- continuous loops
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function spd(o) { var s = +((o && o.speed) || 0); if (!isFinite(s)) s = 0; return clamp01((s - 6) / 24); } // ~6..30 m/s → 0..1
  function loopSrc(c, brown) { var s = c.createBufferSource(); s.buffer = brown ? resources(c).brown : resources(c).noise; s.loop = true; s.start(c.currentTime, Math.random()); return s; }
  function loopOsc(c, type, f) { var o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; }
  function tgt(p, v, t, k) { try { p.setTargetAtTime(v, t, k || 0.08); } catch (e) { } }
  var LOOPS = {};
  LOOPS.skateRoll = function (c, out) {
    var srcs = [], L = { srcs: srcs };
    var br = loopSrc(c, true), wh = loopSrc(c, false); srcs.push(br, wh);
    var lp = filt(c, 'lowpass', 500, 0.9), rg = c.createGain(); br.connect(lp); lp.connect(rg); rg.connect(out);
    var bp = filt(c, 'bandpass', 1200, 4), mg = c.createGain(); mg.gain.value = 0; wh.connect(bp); bp.connect(mg); mg.connect(out); // metal ring (rail)
    var hp = filt(c, 'bandpass', 2500, 0.8), gg = c.createGain(); gg.gain.value = 0; wh.connect(hp); hp.connect(gg); gg.connect(out); // grit
    var hum = loopOsc(c, 'triangle', 90), hg = c.createGain(); hg.gain.value = 0; srcs.push(hum); hum.connect(hg); hg.connect(out); // wheel whirr
    L.next = c.currentTime + 0.1; L.s = 0; L.surf = 'asphalt';
    L.set = function (o, t) {
      var s = spd(o), sf = (o && o.surface) || 'asphalt'; L.s = s; L.surf = sf;
      var tin = sf === 'roof', rail = sf === 'rail';
      tgt(lp.frequency, (tin ? 260 : 380) + s * (tin ? 300 : 700), t);
      tgt(rg.gain, (0.18 + 0.3 * s) * (rail ? 0.35 : 1) * (tin ? 1.3 : 1), t);
      tgt(mg.gain, rail ? 0.05 + 0.08 * s : 0, t); tgt(bp.frequency, 1100 + 900 * s, t);
      tgt(gg.gain, sf === 'asphalt' ? 0.02 + 0.04 * s : 0.006, t);
      tgt(hum.frequency, 70 + 150 * s, t); tgt(hg.gain, 0.02 + 0.04 * s, t);
    };
    L.tick = function (until) { // pavement joints / roof seams
      while (L.next < until) {
        var gap = 0.55 - 0.35 * L.s;
        if (L.surf === 'roof') { var to = osc(c, 'sine', 110, L.next, 0.07), tg = gainEnv(c, L.next, 0.003, 0.18, 0.07); to.frequency.exponentialRampToValueAtTime(60, L.next + 0.05); to.connect(tg); tg.connect(out); }
        else if (L.surf === 'asphalt' && Math.random() < 0.6) { var n = noiseSrc(c, L.next, 0.03), f = filt(c, 'lowpass', 900), g = gainEnv(c, L.next, 0.002, 0.12, 0.03); n.connect(f); f.connect(g); g.connect(out); }
        L.next += gap * (0.8 + Math.random() * 0.4);
      }
    };
    return L;
  };
  LOOPS.grind = function (c, out) {
    var srcs = [], L = { srcs: srcs };
    var n = loopSrc(c, false); srcs.push(n);
    var bp = filt(c, 'bandpass', 2600, 2.5), g1 = c.createGain(); g1.gain.value = 0.22; n.connect(bp); bp.connect(g1); g1.connect(out);
    var hp = filt(c, 'highpass', 6000), g2 = c.createGain(); g2.gain.value = 0.06; n.connect(hp); hp.connect(g2); g2.connect(out);
    var saw = loopOsc(c, 'sawtooth', 170), wob = loopOsc(c, 'sine', 6.5), wg = c.createGain(); wg.gain.value = 40; srcs.push(saw, wob);
    wob.connect(wg); wg.connect(saw.detune);
    var mb = filt(c, 'bandpass', 1150, 7), g3 = c.createGain(); g3.gain.value = 0.18; saw.connect(mb); mb.connect(g3); g3.connect(out);
    var mb2 = filt(c, 'bandpass', 3400, 9); saw.connect(mb2); mb2.connect(g3);
    L.next = c.currentTime + 0.05;
    L.set = function (o, t) { var s = spd(o); tgt(bp.frequency, 2200 + 1400 * s, t); tgt(saw.frequency, 150 + 60 * s, t); tgt(g1.gain, 0.16 + 0.1 * s, t); };
    L.tick = function (until) { // sparkles
      while (L.next < until) {
        var st = L.next, sn = noiseSrc(c, st, 0.012), sf = filt(c, 'highpass', 5000), sg = gainEnv(c, st, 0.0008, 0.12 + Math.random() * 0.1, 0.012);
        sn.connect(sf); sf.connect(sg); sg.connect(out);
        if (Math.random() < 0.35) { var po = osc(c, 'sine', 3500 + Math.random() * 3500, st, 0.04), pg = gainEnv(c, st, 0.001, 0.025, 0.04); po.connect(pg); pg.connect(out); }
        L.next += 0.03 + Math.random() * 0.09;
      }
    };
    return L;
  };
  LOOPS.wind = function (c, out) {
    var srcs = [], L = { srcs: srcs };
    var n = loopSrc(c, false), b = loopSrc(c, true); srcs.push(n, b);
    var bp = filt(c, 'bandpass', 600, 0.9), g = c.createGain(); g.gain.value = 0.1; n.connect(bp); bp.connect(g); g.connect(out);
    var lp = filt(c, 'lowpass', 250), gl = c.createGain(); gl.gain.value = 0.2; b.connect(lp); lp.connect(gl); gl.connect(out);
    var gust = loopOsc(c, 'sine', 0.37), gg = c.createGain(); gg.gain.value = 250; srcs.push(gust); gust.connect(gg); gg.connect(bp.frequency);
    L.set = function (o, t) { var s = spd(o); tgt(bp.frequency, 450 + 1100 * s, t, 0.15); tgt(g.gain, 0.08 + 0.22 * s, t, 0.15); tgt(gl.gain, 0.15 + 0.3 * s, t, 0.15); };
    return L;
  };
  LOOPS.tramIdle = function (c, out) {
    var srcs = [], L = { srcs: srcs };
    var h1 = loopOsc(c, 'sine', 100), h2 = loopOsc(c, 'triangle', 200), n = loopSrc(c, true), am = loopOsc(c, 'sine', 2.2); srcs.push(h1, h2, n, am);
    var g = c.createGain(); g.gain.value = 0.08; h1.connect(g); var g2 = c.createGain(); g2.gain.value = 0.025; h2.connect(g2); g2.connect(g);
    var ag = c.createGain(); ag.gain.value = 0.03; am.connect(ag); ag.connect(g.gain); g.connect(out);
    var lp = filt(c, 'lowpass', 400), gn = c.createGain(); gn.gain.value = 0.15; n.connect(lp); lp.connect(gn); gn.connect(out);
    L.set = function (o, t) { tgt(g.gain, 0.08 * ((o && o.vol != null) ? o.vol : 1), t); };
    return L;
  };
  // build a loop instance on context c into dest; returns {name, gain, impl}
  var LOOP_LVL = { skateRoll: 0.45, grind: 0.7, wind: 0.5, tramIdle: 0.6 };
  function makeLoop(name, c, dest, o) {
    var gain = c.createGain(), t = c.currentTime;
    gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(LOOP_LVL[name] || 1, t + 0.08); gain.connect(dest);
    var impl = LOOPS[name](c, gain); impl.set(o || {}, t);
    return { name: name, gain: gain, impl: impl, lastSet: 0 };
  }
  function killLoop(c, Lp, fade) {
    var t = c.currentTime, g = Lp.gain.gain;
    try { g.cancelScheduledValues(t); g.setValueAtTime(Math.max(0.0001, g.value), t); g.exponentialRampToValueAtTime(0.0001, t + fade); } catch (e) { }
    var done = function () { var s = Lp.impl.srcs; for (var i = 0; i < s.length; i++) try { s[i].stop(); } catch (e) { } try { Lp.gain.disconnect(); } catch (e) { } };
    if (fade <= 0.01) done(); else setTimeout(done, fade * 1000 + 120);
  }
  var live = {}, loopTimer = null;
  function loopTick() {
    var any = false;
    for (var k in live) { any = true; if (live[k].impl.tick && running()) try { live[k].impl.tick(ctx.currentTime + 0.15); } catch (e) { } }
    if (!any && loopTimer) { clearInterval(loopTimer); loopTimer = null; }
  }
  function stopAllLoops(fade) {
    for (var k in live) { try { killLoop(ctx, live[k], fade == null ? 0.15 : fade); } catch (e) { } delete live[k]; }
  }

  // ---------------------------------------------------------------- dynamic music layer (skate / flight) for the 'run' track
  var layerMode = null;
  function slap(c, out, t, m, v) { // slap bass: bright pluck with a fast filter snap + thumb click
    var f0 = mtof(m), o1 = osc(c, 'sawtooth', f0, t, 0.2), o2 = osc(c, 'square', f0 * 2, t, 0.06);
    var lp = filt(c, 'lowpass', 300, 5); lp.frequency.setValueAtTime(3800, t); lp.frequency.exponentialRampToValueAtTime(380, t + 0.09);
    var g = gainEnv(c, t, 0.002, 0.16 * v, 0.17), g2 = gainEnv(c, t, 0.001, 0.05 * v, 0.04);
    o1.connect(lp); lp.connect(g); o2.connect(g2); g2.connect(g); g.connect(out);
    var n = noiseSrc(c, t, 0.015), nf = filt(c, 'bandpass', 2500, 1), ng = gainEnv(c, t, 0.001, 0.06 * v, 0.015); n.connect(nf); nf.connect(ng); ng.connect(out);
  }
  function layerStep(c, I, T, drums, bassB, leadIn, t, s, sd, ch, sec) {
    var L = T.layer !== undefined ? T.layer : layerMode; if (!L) return;
    var pos = s & 15, bar = (s >> 4) & 7, root = bassRoot(ch);
    if (L === 'skate') {
      I.hat(drums, t, pos % 4 === 2 ? 0.9 : (pos % 2 ? 0.55 : 0.7), pos === 14 && bar % 2 === 1); // punchy 16ths
      var SP = [0, -1, 12, -1, -1, 12, -1, 10, 0, -1, 12, -1, 7, -1, 12, 15], st = SP[pos];
      if (st >= 0 && sec.bass !== 'held') slap(c, bassB, t, root + st, (pos % 4 === 0 ? 1 : 0.75));
    } else if (L === 'fly') {
      var vv = voice(ch, 72), seq = [0, 1, 2, 3, 4, 5, 4, 3, 2, 3, 4, 5, 6, 5, 4, 3], k = seq[pos], m = vv[k % vv.length] + 12 * Math.floor(k / vv.length);
      I.arp(leadIn, t, m, 0.75);
      if (pos === 0) I.lead(leadIn, t, voice(ch, 81)[0], sd * 15, 0.5, 'triangle');
    }
  }
  function busHooks() {
    if (busHooks.done || !window.G || typeof G.on !== 'function') return; busHooks.done = true;
    try {
      G.on('skate:start', function () { if (layerMode !== 'fly') layerMode = 'skate'; });
      G.on('skate:end', function () { if (layerMode === 'skate') layerMode = null; });
      G.on('fly:start', function () { layerMode = 'fly'; });
      G.on('fly:end', function () { layerMode = (G.state && G.state.skating) ? 'skate' : null; if (live.wind) API.loop('wind', false); });
      var reset = function () { layerMode = null; if (ctx) stopAllLoops(); };
      G.on('run:end', reset); G.on('menu', reset); G.on('run:start', reset);
    } catch (e) { }
  }
  busHooks();

  // ---------------------------------------------------------------- public API
  var API = {
    init: function () {
      if (inited) return; inited = true;
      try {
        document.addEventListener('visibilitychange', onVis);
        var first = function () { API.unlock(); };
        ['pointerdown', 'touchend', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, first, { capture: true, passive: true }); });
      } catch (e) { }
    },
    unlock: function () {
      try {
        if (!ctx) { // avoid creating a context before any real user gesture (Chrome logs an autoplay warning)
          var ua = navigator.userActivation, ap = navigator.getAutoplayPolicy;
          var allowed = false; try { allowed = ap && ap.call(navigator, 'audiocontext') === 'allowed'; } catch (e) { }
          if (ua && !ua.hasBeenActive && !allowed) return;
        }
        if (!ensureCtx()) return;
        if (!unlocked) { // iOS: play a silent buffer inside the gesture
          var b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0);
        }
        unlocked = true;
        if (ctx.state !== 'running' && !document.hidden) {
          var p = ctx.resume(); if (p && p.then) p.then(applyMusic).catch(function () { });
        }
        applyMusic();
      } catch (e) { }
    },
    setMusic: function (on) {
      musicOn = !!on;
      try { if (musicBus) musicBus.gain.setTargetAtTime(musicOn ? MUSIC_LVL : 0, ctx.currentTime, 0.05); applyMusic(); } catch (e) { }
    },
    setSfx: function (on) {
      sfxOn = !!on;
      try { if (sfxBus) sfxBus.gain.setTargetAtTime(sfxOn ? SFX_LVL : 0, ctx.currentTime, 0.03); } catch (e) { }
      try { if (!sfxOn && ctx) stopAllLoops(0.05); } catch (e) { }
    },
    music: function (state) {
      wantState = (state === 'run' || state === 'menu') ? state : 'off';
      try { applyMusic(); } catch (e) { }
    },
    setIntensity: function (x) { x = +x; intensity = isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; },
    sfx: function (name, opts) {
      try {
        var c = S(), f = SFX[name]; if (!c || !f) return;
        opts = opts || {}; var o = { vol: opts.vol != null ? opts.vol : 1, pitch: opts.pitch, dur: opts.dur, opts: opts };
        f(c, c.currentTime + 0.005, o);
      } catch (e) { }
    },
    // continuous loops: 'skateRoll' {speed, surface:'asphalt'|'rail'|'roof'}, 'grind' {speed}, 'wind' {speed}, 'tramIdle' {vol}.
    // Call every frame with on=true to update params (cheap, throttled); on=false fades out ~0.15 s.
    loop: function (name, on, opts) {
      try {
        busHooks();
        if (!LOOPS[name]) return;
        var cur = live[name];
        if (!on) { if (cur && ctx) { killLoop(ctx, cur, 0.15); delete live[name]; } return; }
        var c = S(); if (!c || document.hidden) { if (cur) { killLoop(ctx, cur, 0.05); delete live[name]; } return; }
        var now = c.currentTime;
        if (!cur) {
          cur = live[name] = makeLoop(name, c, sfxBus, opts); cur.lastSet = now;
          if (cur.impl.tick && !loopTimer) loopTimer = setInterval(loopTick, 50);
          if (cur.impl.tick) cur.impl.tick(now + 0.15);
        } else if (now - cur.lastSet > 0.05) { cur.impl.set(opts || {}, now); cur.lastSet = now; }
      } catch (e) { }
    },
    stopLoops: function () { try { if (ctx) stopAllLoops(); } catch (e) { } },
    get loops() { return Object.keys(live); },
    // force the music layer: null | 'skate' | 'fly' (normally driven by bus events)
    setLayer: function (l) { layerMode = (l === 'skate' || l === 'fly') ? l : null; },
    get layer() { return layerMode; },
    get available() { return !!AC; },
    get state() { return ctx ? ctx.state : 'none'; },
    get playing() { return engine ? engine.kind + ':' + engine.step : 'off'; },
    // test helper: render music offline → Promise<AudioBuffer>
    _renderOffline: function (state, seconds, inten, layer) {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return Promise.reject('no OAC');
      var sr = 44100, oc = new OAC(2, Math.ceil(sr * seconds), sr);
      var cp = oc.createDynamicsCompressor();
      cp.threshold.value = -14; cp.knee.value = 10; cp.ratio.value = 3.5; cp.attack.value = 0.004; cp.release.value = 0.2;
      var m = oc.createGain(); m.gain.value = 0.9; m.connect(cp); cp.connect(oc.destination);
      var bus = oc.createGain(); bus.gain.value = MUSIC_LVL; bus.connect(m);
      var tr = createTrack(oc, bus, state); if (layer !== undefined) tr.layer = layer; tr.start(0.02); tr.scheduleUntil(0.5, inten || 0);
      // schedule progressively (like the live lookahead) so few nodes are alive at once
      for (var k = 0.25; k < seconds - 0.3; k += 0.25) (function (k) {
        oc.suspend(k).then(function () { tr.scheduleUntil(Math.min(seconds, k + 0.5), inten || 0); oc.resume(); });
      })(k);
      return oc.startRendering();
    },
    // test helpers: render one SFX / a loop (with param automation) offline through the live master chain → Promise<AudioBuffer>
    _renderSfx: function (name, seconds, opts) { return offline(seconds || 2, function (oc, t) { var o = opts || {}; SFX[name](oc, t, { vol: o.vol != null ? o.vol : 1, pitch: o.pitch, dur: o.dur, opts: o }); }); },
    _renderLoop: function (name, seconds, steps) { // steps: [[time, opts], ...]
      return offline(seconds || 3, function (oc, t, bus) {
        var Lp = makeLoop(name, oc, bus, (steps && steps[0] && steps[0][1]) || {});
        (steps || []).forEach(function (st) { try { Lp.impl.set(st[1], st[0]); } catch (e) { } });
        if (Lp.impl.tick) Lp.impl.tick(seconds - 0.4);
        var g = Lp.gain.gain; g.setValueAtTime(LOOP_LVL[name] || 1, seconds - 0.3); g.exponentialRampToValueAtTime(0.0001, seconds - 0.15);
      });
    }
  };
  function offline(seconds, fn) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return Promise.reject('no OAC');
    var sr = 44100, oc = new OAC(2, Math.ceil(sr * seconds), sr);
    var cp = oc.createDynamicsCompressor();
    cp.threshold.value = -14; cp.knee.value = 10; cp.ratio.value = 3.5; cp.attack.value = 0.004; cp.release.value = 0.2;
    var m = oc.createGain(); m.gain.value = 0.9; m.connect(cp); cp.connect(oc.destination);
    var bus = oc.createGain(); bus.gain.value = SFX_LVL; bus.connect(m);
    var keep = sfxBus; sfxBus = bus; // SFX helpers write to sfxBus
    try { fn(oc, 0.02, bus); } finally { sfxBus = keep; }
    return oc.startRendering();
  }
  return API;
})();
