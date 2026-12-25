// Все звуки синтезируются на месте, файлов нет. На айфоне нет вибрации из браузера, поэтому звук важен.
let ac, noise, out;
export function unlock() {                     // iOS разрешает звук только из нажатия
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";   // слышно и в беззвучном режиме
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createDynamicsCompressor(); out.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    ac.resume();
  } catch {}
}
export const wake = () => ac?.resume().catch(() => {});

function env(vol, at, len) { const g = ac.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0008, at + len); g.connect(out); return g; }
function hiss(vol, len, type, from, to, after = 0, q = 0.8) {
  const t = ac.currentTime + after, s = ac.createBufferSource(), f = ac.createBiquadFilter();
  s.buffer = noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
  s.connect(f).connect(env(vol, t, len)); s.start(t, Math.random() * 0.5); s.stop(t + len);
}
function tone(vol, len, type, from, to, after = 0) {
  const t = ac.currentTime + after, o = ac.createOscillator();
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  o.connect(env(vol, t, len)); o.start(t); o.stop(t + len);
}
const click = (after, f = 2600, vol = 0.35) => { hiss(vol, 0.035, "bandpass", f, f * 0.6, after, 3); tone(vol * 0.3, 0.03, "square", f * 0.3, f * 0.15, after); };
const SOUNDS = {
  shot() { hiss(1.1, 0.05, "highpass", 1800, 900); hiss(1, 0.26, "lowpass", 5200, 260); tone(0.9, 0.16, "sine", 190, 42); click(0.09, 2200, 0.16); },
  far() { hiss(0.4, 0.22, "lowpass", 1600, 200); tone(0.3, 0.14, "sine", 130, 45); },
  shotS() { hiss(1.3, 0.06, "highpass", 1500, 700); hiss(1.2, 0.75, "lowpass", 3800, 120); tone(1.1, 0.3, "sine", 150, 30); hiss(0.25, 1.4, "lowpass", 900, 160, 0.12); },
  farS() { hiss(0.6, 0.6, "lowpass", 1300, 120); tone(0.5, 0.25, "sine", 110, 34); },
  bolt() { click(0.42, 1900, 0.4); hiss(0.14, 0.12, "bandpass", 1500, 900, 0.55); click(0.7, 1300, 0.45); click(0.86, 3600, 0.12); hiss(0.14, 0.12, "bandpass", 900, 1600, 0.95); click(1.12, 1500, 0.5); click(1.24, 2300, 0.4); },
  reloadS() { click(0.3, 1500, 0.4); hiss(0.12, 0.2, "bandpass", 800, 1800, 0.36); click(1.5, 1200, 0.55); click(1.56, 2300, 0.4); click(2.1, 1600, 0.5); },
  scope() { click(0, 4200, 0.14); hiss(0.06, 0.09, "bandpass", 2400, 3600, 0.02); },
  swap() { hiss(0.12, 0.12, "bandpass", 1200, 2600); click(0.14, 1700, 0.35); },
  empty() { click(0, 3200, 0.3); },
  reload() { click(0.12, 2000); hiss(0.12, 0.14, "bandpass", 900, 2400, 0.14); click(0.86, 1300, 0.5); click(0.9, 2400); click(1.2, 1700, 0.55); click(1.24, 3000, 0.4); },
  hit() { tone(0.35, 0.07, "square", 1500, 1900); },
  head() { tone(0.4, 0.09, "square", 1900, 2600); tone(0.3, 0.35, "triangle", 2600, 2500, 0.05); },
  kill() { tone(0.35, 0.1, "square", 900, 1000); tone(0.35, 0.1, "square", 1200, 1300, 0.09); tone(0.4, 0.3, "triangle", 1800, 1750, 0.18); },
  hurt() { tone(0.9, 0.2, "sawtooth", 170, 55); hiss(0.4, 0.12, "lowpass", 900, 200); },
  dead() { tone(0.7, 0.9, "sawtooth", 260, 40); },
  tick() { tone(0.4, 0.12, "square", 620, 600); },
  go() { tone(0.5, 0.45, "square", 1240, 1220); },
  win() { [660, 830, 990, 1320].forEach((f, i) => tone(0.4, 0.28, "triangle", f, f, i * 0.13)); },
  lose() { [440, 370, 290].forEach((f, i) => tone(0.4, 0.35, "triangle", f, f * 0.97, i * 0.2)); },
};
export function play(name) { if (ac?.state === "running") try { SOUNDS[name](); } catch {} }
