# «ДВОРЫ» — 3-lane endless runner, 1990s post-Soviet courtyards (original game)

Hero (tattooed guy: black balaclava, white tank top, black baggy jeans, black sneakers, sleeve tattoos) runs from a soldier
(multicam pants, olive hoodie, plate carrier, helmet with night-vision mount, black balaclava/gloves) through khrushchevka yards,
garages, markets, railway. Swipe left/right = lane, up = jump, down = roll. Collect coins (old rouble coins), power-ups. Single offline
HTML file. Three.js r149 global `THREE` (vendor/three.min.js). NO external assets/network/fonts: all textures generated with
<canvas> (CanvasTexture), all audio Web Audio synthesized. Must run 60fps on a mid phone: low-poly, MeshLambert/MeshStandard
sparingly, merge geometries / share materials, few lights (1 hemi + 1 directional, shadows only if cheap), fog hides spawn.
UI language: Russian. Reference images: ref-hero.jpg, ref-soldier.jpg (look at them with the Read tool). Vibe doc: VIBE.md
(written by a research agent; may appear a few minutes after you start — re-check it before finalizing visuals).
Do not reproduce real brand logos (no "Supreme" etc.) — use generic/fake text.

## Global namespace
Every module is a plain script: `window.G = window.G || {}; G.X = {...}`. Load order: three, audio, ui, chars, world, obstacles, core.

## Units & coordinates
- Meters. Ground y = 0. +Y up. Player stays at z = 0; the WORLD MOVES toward +Z (toward camera) at `speed` m/s.
  Forward (where the player looks/runs) is −Z. Things spawn far away at z ≈ −160 and are removed when z > +15.
- Lanes x = −2.4, 0, +2.4 (`G.LANES`). Road/track surface spans x ∈ [−4.2, 4.2]. Scenery lives at |x| > 5.
- Camera: behind and above player: (0, 3.2, 6.5) looking at (0, 1.2, −8) roughly; it follows lane x smoothly.
- Player capsule: width 0.8, height 1.8 (rolling: 0.9). Chaser runs ~2.5–6 m behind the player in the same lane (closer after stumbles).

## Module contracts
### G.Chars  (src/chars.js)
- `G.Chars.createPlayer()` → `{ root: THREE.Object3D, update(dt, state, info) }`
- `G.Chars.createChaser()` → same shape.
- Models face −Z, feet at y=0, origin at feet centre, height ≈1.8. Low-poly built from primitives with canvas textures (tattoo sleeves!).
- `state` for player: 'idle' | 'run' | 'jump' | 'roll' | 'fall' (crash) | 'caught' | 'board' (riding skateboard power-up). `info = {speed, t, airT}`.
- `state` for chaser: 'idle' | 'run' | 'grab' (lunging/catching) | 'stop' (panting).
- Procedural animation (limb swings, bob, lean on lane change: `info.lean` in −1..1).

### G.World  (src/world.js)
- `G.World.init(scene, renderer)`; `G.World.update(dt, speed, dist)` scrolls/recycles scenery chunks on both sides (|x|>5) plus the
  ground/road strip under lanes (asphalt with cracks, potholes decals, curbs, rail sleepers in "railway" zones…).
- Zones that change every ~400–600 m: 'yards' (khrushchevkas, playgrounds, benches), 'garages', 'market' (kiosks, stalls),
  'railway' (embankment, overhead wires, platform). `G.World.zone` exposes current zone name (obstacles may use it).
- Sky/fog/lights also owned here (`G.World.setupLights(scene)` called inside init). Late-autumn overcast dusk mood.

### G.Obstacles  (src/obstacles.js)
- `G.Obstacles.init(scene)`
- `G.Obstacles.create(type)` → `{ object: THREE.Object3D, colliders: [ {min:[x,y,z], max:[x,y,z], kind} ], length, moveSpeed? , update?(dt) }`
  Coordinates local to the object; object origin is placed at (laneX, 0, z) by core. `length` = extent along z (for spacing).
  Collider kinds:
   - 'solid'  : frontal hit = crash. Its TOP surface is walkable (player can land/run on it, e.g. car roof, kiosk roof, train wagon).
   - 'ramp'   : walkable slope rising from y=min[1] at max z (near end) to y=max[1] at min z (far end) — lets player run up onto solids.
   - 'overhead': only hits if player is NOT rolling (it spans from y≈1.0 upward).
   - 'low'    : low thing (<=1.0m): hit while on ground = crash; clear it by jumping.
   - 'stumble': soft hit (puddle-like, side-graze): no crash, player stumbles and chaser closes in.
  `moveSpeed` (m/s toward +Z, additional to world speed) for movers (train, babushka with cart, car driving at you).
- Collectibles: `G.Obstacles.createCoin()` → Object3D (spinning handled by `G.Obstacles.update(dt)` via shared rotation or own),
  `G.Obstacles.createPowerup(kind)` kinds: 'magnet','jump','board','x2'.
- Level patterns: `G.Obstacles.nextPattern(difficulty01, zone)` → `{ length, items: [ {type, lane:-1|0|1, z, y?} , {coin:true, lane, z, y?} , {power:'magnet', lane, z} ] }`
  z values are negative offsets from the pattern start (0 … −length). Patterns must ALWAYS leave a survivable path.
- `G.Obstacles.TYPES` list of type names.

### G.Audio  (src/audio.js)
- `G.Audio.init()`; `G.Audio.unlock()` (call on first gesture); `G.Audio.setMusic(on)`, `G.Audio.setSfx(on)`;
  `G.Audio.music(state)` 'menu'|'run'|'off'; `G.Audio.sfx(name, opts)` names: coin, jump, land, roll, lane, crash, stumble, power,
  powerEnd, whistle (chaser), caught, click, highscore, train (horn), dog (bark), boardOn.
- Original synthesized music: 90s post-Soviet vibe (dark synth-pop / post-punk bass + 8-bit lead), loops, tempo rises with speed
  (`G.Audio.setIntensity(0..1)`).

### G.UI  (src/ui.js)
- DOM overlay (absolutely positioned over the canvas, styled inline in JS; no external fonts — use system fonts but stylise:
  e.g. stencil/spray look via text-shadow, "ВХОД" sign style). Mobile first, safe-area insets.
- `G.UI.init({onStart, onRestart, onPause, onResume, onToggleMusic, onToggleSfx})`
- `G.UI.showMenu({best, coins, music, sfx})`, `G.UI.showHUD()`, `G.UI.hud({score, coins, mult, dist})`,
  `G.UI.power(kind, frac0to1 | null)`, `G.UI.toast(text)`, `G.UI.showGameOver({score, coins, dist, best, isRecord, reason})`,
  `G.UI.showPause()`, `G.UI.hideAll()`.
- Title: «ДВОРЫ» with subtitle like «беги, не оглядывайся». Tutorial hint first run: «Свайп ← → — полосы, ↑ — прыжок, ↓ — подкат».

### Core (src/core.js) — owned by the lead
Renderer, loop, state machine, input (swipes + arrow keys/WASD/space), spawning patterns, collisions, chase logic, scoring,
localStorage (best, coins), power-up timers. Falls back to placeholder boxes if a module is missing.
URL flags: `?auto=1` autopilot (dodges by itself) for testing; `?seed=N`.

## Testing
`node test.js "<query>" /tmp/claude-0/s/969270771502/scratchpad/<name>` → builds dist/dvory.html, opens it in headless Chromium at
phone size, starts the game (with ?auto=1 by default), takes screenshots at several moments (<name>-1.png …), prints console
errors. Look at the PNGs with Read and iterate. For module-only previews you may write your own scratch HTML in the scratchpad
that loads ../vendor/three.min.js + your module.
Only edit your own file(s). Do not git commit.
