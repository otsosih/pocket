# «ДВОРЫ» v2 — additions (read CONTRACT.md + VIBE.md first; this file wins on conflicts)

Playtest findings (lead, 1.2 km autopilot run): trams/trains basically never seen (railway zone only after ~1.9 km); coins too sparse
(~5 per 100 m, genre norm ≈25–40); ~1 power-up per 1.2 km (want ≈1 per 250–300 m); almost never on roofs; no juice (particles, speed
feel, interactive props); no meta (missions, shop, collectibles, continue); user explicitly wants: a RIDEABLE skateboard with a
REALISTIC mount animation (skater jumping onto the board), TRAMS, and MANY MORE INTERACTIVE things.

Load order now: bus, audio, meta, ui, chars, skate, world, obstacles, fx, core. New files: src/bus.js (done), src/meta.js, src/skate.js, src/fx.js.
Every module must work if any other module is missing (guard every cross-module call).

## Event bus (src/bus.js): G.on(name, fn), G.off, G.emit(name, data)
Core emits:
- 'run:start' {} · 'run:end' {score, coins, dist, reason} · 'run:continue' {} · 'menu' {}
- 'tick' {dt, speed, dist, x, y, lane, mode} every frame while playing
- 'coin' {x, y, z, combo} · 'letter' {ch} · 'power' {kind} · 'powerEnd' {kind}
- 'jump' {x, y, super} · 'land' {x, y, surface:'ground'|'roof'|'grind', vy} · 'roll' {} · 'lane' {dir, x}
- 'stumble' {x, y} · 'crash' {x, y, type} · 'zone' {zone}
- 'pass' {type, lane, how:'jump'|'roll'|'lane'|'roof'|'skate'} when an obstacle passes behind the player untouched
- 'skate:start' {} · 'skate:end' {reason:'time'|'crash'} · 'grind:start' {x, y} · 'grind:end' {len} · 'trick' {name}
- 'fly:start' {} · 'fly:end' {} · 'spring' {x, y}
Read-only live state: `G.state` {mode, x, y, lane, speed, dist, onGround, rolling, vy, power:{magnet,jump,x2,board}, skating, grinding, fly}
Live items: `G.items` array of {kind:'ob'|'coin'|'power'|'letter', z, x, y, lane, type} (z: world z, player at 0, far = negative).
Camera: `G.camera`, base FOV `G.baseFov` (FX may modify camera.fov each frame relative to it; call updateProjectionMatrix).

## New collider kinds / flags (obstacles → core)
- `grind: true` on a 'low' or 'solid' collider (heating pipe, railings, fences, tram rails? no — rails are flat): while SKATING the top is
  walkable/grindable; riding into it frontally on skate auto-ollies onto it. Not skating = normal behaviour.
- 'launch': touching it starts FLIGHT (rocket-slide / firework «САЛЮТ»): player rises to y≈8 for ~5 s (G.state.fly>0), collisions off,
  coins placed by the pattern at y≈7.2 (item y is surface height; core adds +0.8 → use y:6.4). Ground below may hold anything.
- 'spring': touching from above/ground gives a big bounce (old bed mattress «БАТУТ», car bonnet?) vy=15 → ~4.3 m apex: can reach roofs.
- 'trigger': ignored by physics; core emits 'touch' {type} once.

## Skate (src/skate.js + chars.js) — owner: skate agent
- `G.Skate.init({scene, hero, chaser})` called by core after characters are created.
- `G.Skate.deploy(opts)` → true if a ride starts. Triggers: double-tap (core), HUD skate button (ui → handlers.onSkate → core),
  'board' power-up pickup (core calls deploy({free:true})). If not free, uses `G.Meta.useSkate()` (if Meta missing: allow).
  Ride length `G.Meta ? G.Meta.duration('board') : 15` s.
- `G.Skate.update(dt, ctx)` every frame; ctx = {S: G.state, dt, speed, onGround, vy, rolling, lean, grinding, airT}. Returns null when not
  active, else {pose, t, lift, speedMul} — pose names below, t = time in pose, lift = extra hero y (board thickness), speedMul (e.g. 1.0–1.08).
- `G.Skate.absorb()` → true if the skate absorbs a crash (board flies away with physics, hero continues, core gives invuln 1.6 s).
- `G.Skate.active()` → bool. Skate listens to bus events 'jump','land','roll','lane','grind:start','grind:end' for tricks/sounds.
- Hero poses (chars.js update(dt, state, info)): 'skate_mount' (≈0.55 s: hero drops the board ahead — board falls/rolls — runs 2 steps,
  jumps and lands with both feet on it, front foot over front truck), 'skate_push' (kick-push cycles with back foot), 'skate_ride'
  (sideways stance, knees bent, arms balancing, subtle body sway, carve-lean on lane change), 'skate_ollie' (back foot pops tail, board
  pivots nose-up then levels, knees tucked; randomly a kickflip/shove-it on bigger air), 'skate_grind' (50-50 on pipe, arms out, sparks via
  FX), 'skate_crouch' (low crouch when rolling), 'skate_dismount' (kick board up, catch it, run), 'fly' (holding a big «САЛЮТ» firework
  rocket, legs dangling), plus existing states. The board must be a separate, detailed mesh (deck with kicktails & concave feel, grip tape
  with a small graffiti print, trucks, 4 wheels that spin) animated in world/hero space so it truly stays under the feet.
- REALISM: weight shifts, anticipation & follow-through, easing; feet stay planted on the deck (no foot sliding), board follows ground.

## Meta (src/meta.js + ui.js) — owner: meta agent
`G.Meta`: missions (3 active, e.g. «Собери 300 монет за забег», «Перепрыгни 15 труб», «Проедь 1000 м на скейте», «Прокатись по 5 трубам»,
«Подкатись под 10 верёвок с бельём», «Сорвись на ракете 2 раза»), completing a set raises the score multiplier (×1…×30) — `G.Meta.scoreMult()`;
shop (coins): upgrades `duration(kind)` for magnet/jump/x2/board/fly, buy skates `skateCount()/useSkate()`, buy «пирожок» continues
`canContinue()/useContinue()`; word hunt: letters «Д-В-О-Р-Ы» collected one per run-section → reward; `G.Meta.nextLetter()` returns the
char core should spawn next (or null), `G.Meta.createLetter(ch)` → Object3D (glowing spray-painted 3D-ish letter); daily gift; stats.
Listens to bus events. Persists in localStorage (try/catch). UI additions in ui.js: menu tabs/screens «ЗАДАНИЯ», «ЛАРЁК» (shop),
continue dialog `G.UI.showContinue({count, seconds})` → handlers.onContinue / handlers.onDecline, mission-complete toasts, HUD skate button
(count badge) → handlers.onSkate, letters indicator.

## FX & interactive props (src/fx.js) — owner: fx agent
`G.FX.init({scene, camera, renderer})`, `G.FX.update(dt)`; reacts to bus events. Particles (pooled, 1–2 draw calls): coin sparkle, landing
dust, puddle splash, grind sparks, crash debris, firework trail during fly, leaves kicked up. Speed feel: FOV kick with speed/fly/skate,
subtle speed lines at high speed. Interactive ambient props it spawns itself in FREE lane spots (check G.items: no obstacle within ±5 m
in that lane) and on sidewalks, scrolled toward +Z by G.state.speed: pigeon/crow flocks that burst up when the hero comes near, kickable
cardboard boxes / tin cans / plastic bottles / newspapers (fly away with simple physics on contact), puddle splashes, babushka on a bench
shouting speech bubbles («Хулиган!», «Куда несёшься?!», «Вот я твоей матери скажу!»), stray dog that chases for a few seconds and barks,
cat on a garage roof, people on balconies, window lights flicking on, falling leaves gusts. All cheap, capped, pooled. Speech bubbles via
sprites with CanvasTexture.

## Trams & levels (obstacles.js + world.js) — owner: levels agent
- New zone 'prospekt' (wide street with tram tracks embedded in asphalt in lanes, overhead tram/trolleybus wires on poles, tram stop
  pavilion «ОСТАНОВКА», kiosks, Stalinka/khrushchevka fronts). Zone order should start: yards(≈350 m) → prospekt → garages → market →
  railway → prospekt … so trams appear within the first ~400 m and recur often.
- Trams: original generic Soviet-style tram (red-cream or red-yellow, rounded ends, big windows, route number board «7», trolley
  pole/pantograph on roof to the wire, bell «дзынь»): 'tram' moving toward player (horn/bell warning), 'tram_parked' (single or two
  coupled cars) walkable roof, reachable via 'ramp' (pallets, a stop pavilion roof, a parked Lada → tram roof step chain), tram roof
  route sequences with coin lines on top; 'trolleybus' with poles; 'tram_crossing' tram crossing laterally? (skip unless easy).
- More/better patterns: coins 25–40 per 100 m (lines on roofs, arcs over jumps, zigzags), power-ups ≈1 per 250–300 m, roof routes
  regularly, 'launch' rocket-slide/«САЛЮТ» firework stand with sky coin trail (~every 700–900 m), 'spring' mattress «БАТУТ» → roof,
  grind-friendly heating pipes/railings (`grind:true`), skate-friendly sections. Still ALWAYS survivable (update your checker for new kinds).
