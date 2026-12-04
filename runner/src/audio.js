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
      if (document.hidden) ctx.suspend();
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
    },
    music: function (state) {
      wantState = (state === 'run' || state === 'menu') ? state : 'off';
      try { applyMusic(); } catch (e) { }
    },
    setIntensity: function (x) { x = +x; intensity = isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; },
    sfx: function (name, opts) {
      try {
        var c = S(), f = SFX[name]; if (!c || !f) return;
        opts = opts || {}; var o = { vol: opts.vol != null ? opts.vol : 1, pitch: opts.pitch, dur: opts.dur };
        f(c, c.currentTime + 0.005, o);
      } catch (e) { }
    },
    get available() { return !!AC; },
    get state() { return ctx ? ctx.state : 'none'; },
    get playing() { return engine ? engine.kind + ':' + engine.step : 'off'; },
    // test helper: render music offline → Promise<AudioBuffer>
    _renderOffline: function (state, seconds, inten) {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return Promise.reject('no OAC');
      var sr = 44100, oc = new OAC(2, Math.ceil(sr * seconds), sr);
      var cp = oc.createDynamicsCompressor();
      cp.threshold.value = -14; cp.knee.value = 10; cp.ratio.value = 3.5; cp.attack.value = 0.004; cp.release.value = 0.2;
      var m = oc.createGain(); m.gain.value = 0.9; m.connect(cp); cp.connect(oc.destination);
      var bus = oc.createGain(); bus.gain.value = MUSIC_LVL; bus.connect(m);
      var tr = createTrack(oc, bus, state); tr.start(0.02); tr.scheduleUntil(0.5, inten || 0);
      // schedule progressively (like the live lookahead) so few nodes are alive at once
      for (var k = 0.25; k < seconds - 0.3; k += 0.25) (function (k) {
        oc.suspend(k).then(function () { tr.scheduleUntil(Math.min(seconds, k + 0.5), inten || 0); oc.resume(); });
      })(k);
      return oc.startRendering();
    }
  };
  return API;
})();
