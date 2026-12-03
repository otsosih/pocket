# How to write a mode for «Залипалка»

A calm, one-thumb fidget toy collection for zoning out during phone calls.
Single offline HTML file, Canvas 2D, NO external assets/fonts/network. All sound is Web Audio synthesized.
Each mode lives in `modes/<id>.js`. The file is inlined into the page wrapped in an IIFE, so top-level `const`s are private.

## Registration
```js
Z.register({
  id: 'bubbles',            // unique, latin
  name: 'Пупырка',          // short Russian name (<= 9 chars, shows under icon)
  icon: '🫧',                // one emoji
  hint: 'Лопай пузырьки — можно вести пальцем', // Russian, shown once ~2s at mode start
  init(api) {},             // called each time mode is opened (load saved state here)
  update(dt) {},            // dt seconds, clamped to 0.05
  render(ctx) {},           // draw full frame; ctx already scaled to CSS pixels (use api.W/api.H)
  pointerDown(x, y, id) {}, pointerMove(x, y, id) {}, pointerUp(x, y, id) {},
  resize(W, H) {},          // optional
  pause() {},               // optional: tab hidden — save state
  destroy() {},             // switching to another mode — save state, stop any looping sounds!
});
```
Coordinates are CSS pixels. Multiple pointer ids can occur but design for one thumb.

## api
- `api.W, api.H` (CSS px), `api.dpr`, `api.ctx`, `api.canvas`. For offscreen buffers, size them W*dpr if you need crispness, but prefer lower-res buffers for heavy sims (battery).
- `api.bottomInset` – height of the bottom menu bar when visible (it auto-hides while playing). Don't put important stuff in the bottom ~70px.
- `api.audio.tone({freq, type, dur, vol, attack, slide, detune, delay, dest})` – one-shot oscillator, exp envelope. `slide` = multiplier of freq reached at end.
- `api.audio.noise({dur, vol, freq, q, type:'bandpass'|'lowpass'|'highpass', slide, attack, delay, dest})` – one-shot filtered noise.
- `api.audio.gate(key, ms)` → true if at least `ms` passed since last true for that key. USE IT to throttle sounds during drags (e.g. 30–60ms).
- `api.audio.note(step, base=261.63)` → pentatonic frequency for integer step (0,1,2… ascending). Great for "can't play a wrong note".
- `api.audio.ctx` (AudioContext or null until first touch) and `api.audio.out` (master GainNode) for continuous sounds (e.g. looped noise with filter following drag speed). Check `api.audio.ok()` first; create lazily; stop/disconnect them in destroy() and pause().
- `api.vibrate(ms|pattern)` – throttled, no-op on iOS. Tap 8–15ms, pop 20ms, completion [30,40,30]. Optional bonus only.
- `api.toast(text)` – small Russian message at top (use rarely: unlocks).
- `api.save(key, value)` / `api.load(key, default)` – JSON localStorage, namespaced per mode. Save progress (unlocks, counters, maybe the scene) on destroy/pause and every ~10s at most.
- `api.rand(a,b)`, `api.randi(a,b)`, `api.clamp`, `api.lerp`.

## Design rules (from research)
1. Every touch answers within 50ms: visual + soft sound (+ tiny vibration).
2. No fail state, no timers, no score pressure, no text to read while playing.
3. One thumb: tap / hold / drag. Hit areas >= 44px.
4. Small random variance everywhere (pitch ±5–10%, size, angle).
5. Ambient life when idle (gentle drift, breathing, settling) — but keep it cheap.
6. Frequent quiet "completion" moments that refill/reset the field automatically.
7. Light cosmetic progression (palettes, shapes, timbres) unlocked by just playing; persisted. Announce unlocks with api.toast once.
8. Sounds: soft, low-mid, quick attack, quiet (vol 0.05–0.25). Never harsh/high/identical. Throttle during drags. Max ~10 voices.
9. Visuals: calm muted palette on a dark-ish background, no flashes/strobes, screen shake at most 3px only on big completions.
10. Juice: easeOutBack pops, squash 0.85→1.08→1.0 in ~120ms, particles 6–16 per action, cap ~300 live, pooled. Springs: `v=v*0.85+(target-x)*0.2`.
11. Performance/battery: 60fps on a mid phone. Typed arrays for grids. No full-screen shadowBlur/filters every frame. If scene is fully still, rendering can be cheap (cache to offscreen canvas).
12. Must handle resize/rotation gracefully (re-layout, don't crash).
13. No destructive action on a single accidental tap (any "clear all" needs long press or is automatic).

## Testing
`node test-mode.js modes/<id>.js /path/to/out-prefix` builds a page with just your mode, opens it in headless Chromium at phone (390x844) and desktop sizes, simulates taps/drags/holds, prints console errors and saves screenshots `<prefix>-phone.png`, `<prefix>-desk.png`. Look at the screenshots (Read tool) and iterate until it looks good and has zero errors.
Do NOT edit shell.html, build.py, test-mode.js or other modes.
