/* ДВОРЫ — core v2: renderer, loop, input, physics, collisions, chase, spawning, scoring,
   skate / grind / spring / flight hooks, letters, continues, event bus emission. */
(function () {
'use strict';
const G = window.G = window.G || {};
const LANES = G.LANES = [-2.4, 0, 2.4];
const Q = new URLSearchParams(location.search);
const AUTO = Q.get('auto') === '1';
const E = (n, d) => { if (G.emit) G.emit(n, d || {}); };

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('dvory:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('dvory:' + k, JSON.stringify(v)); } catch (e) {} }
};
const save = { best: store.get('best', 0), coins: store.get('coins', 0), music: store.get('music', true), sfx: store.get('sfx', true), tut: store.get('tut', false) };

/* ---------- safe module calls ---------- */
function call(obj, fn, ...a) { try { return obj && typeof obj[fn] === 'function' ? obj[fn](...a) : undefined; } catch (e) { console.error(fn, e); } }
const sfx = (n, o) => call(G.Audio, 'sfx', n, o);
const loop = (n, on, o) => call(G.Audio, 'loop', n, on, o);
const M = () => G.Meta;
function walletCoins() { const v = call(M(), 'coins'); return typeof v === 'number' ? v : save.coins; }

/* ---------- renderer ---------- */
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: (window.devicePixelRatio || 1) < 2, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
camera.position.set(0, 3.2, 6.5);
G.scene = scene; G.camera = camera; G.renderer = renderer;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  G.baseFov = camera.fov = w / h < 0.75 ? 70 : 60; // keep all 3 lanes visible in portrait
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

/* ---------- world ---------- */
let worldOK = false;
if (G.World && G.World.init) { try { G.World.init(scene, renderer); worldOK = true; } catch (e) { console.error('World.init', e); } }
if (!worldOK) {
  scene.background = new THREE.Color(0x5a6470); scene.fog = new THREE.Fog(0x5a6470, 20, 140);
  scene.add(new THREE.HemisphereLight(0xb7bcbf, 0x4a4640, 1));
  const d = new THREE.DirectionalLight(0xffe0b0, 0.6); d.position.set(5, 10, 4); scene.add(d);
  const g = new THREE.Mesh(new THREE.PlaneGeometry(10, 400), new THREE.MeshLambertMaterial({ color: 0x4a4640 }));
  g.rotation.x = -Math.PI / 2; g.position.z = -150; scene.add(g);
}

/* ---------- characters ---------- */
function fallbackChar(color, h) {
  const root = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.7, h, 0.5), new THREE.MeshLambertMaterial({ color }));
  m.position.y = h / 2; root.add(m);
  return { root, update(dt, st) { m.scale.y = /roll|crouch/.test(st) ? 0.5 : 1; m.position.y = h * m.scale.y / 2; } };
}
function mkChar(fn, color, h) {
  try { const c = G.Chars && G.Chars[fn] && G.Chars[fn](); if (c && c.root) return c; } catch (e) { console.error(fn, e); }
  return fallbackChar(color, h);
}
const hero = mkChar('createPlayer', 0xeeeeee, 1.8);
const chaser = mkChar('createChaser', 0x556644, 1.9);
scene.add(hero.root); scene.add(chaser.root);
hero.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
chaser.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
G.hero = hero; G.chaser = chaser;
const SK = () => (G.Skate && G.Skate.update ? G.Skate : null);
call(G.Skate, 'init', { scene, hero, chaser, camera });

/* ---------- obstacles fallback ---------- */
const OB = G.Obstacles && G.Obstacles.create ? G.Obstacles : null;
if (OB) call(OB, 'init', scene);
call(G.FX, 'init', { scene, camera, renderer });
const fbMat = new THREE.MeshLambertMaterial({ color: 0x9c5a43 }), coinMat = new THREE.MeshLambertMaterial({ color: 0xe0b33a, emissive: 0x553300 });
function fbCreate() {
  const o = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 1.0), fbMat); o.position.y = 0.5;
  const g = new THREE.Group(); g.add(o);
  return { object: g, colliders: [{ min: [-0.9, 0, -0.5], max: [0.9, 1.0, 0.5], kind: 'low' }], length: 1 };
}
function fbPattern() {
  const items = []; const lane = Math.floor(Math.random() * 3) - 1;
  items.push({ type: 'block', lane, z: -20 });
  for (let i = 0; i < 6; i++) items.push({ coin: true, lane: lane === 0 ? 1 : 0, z: -8 - i * 3 });
  return { length: 40, items };
}

/* ---------- game state ---------- */
const S = {
  mode: 'menu', // menu | play | paused | over | continue
  t: 0, dist: 0, speed: 0, score: 0, coins: 0,
  lane: 0, x: 0, y: 0, vy: 0, onGround: true, rolling: 0, airT: 0, stateT: 0, heroState: 'idle',
  lean: 0, prevX: 0,
  stumbleT: -99, chaseDist: 2.2, chaseTarget: 9, invuln: 0,
  power: { magnet: 0, jump: 0, x2: 0, board: 0 },
  shake: 0, overT: 0, reason: '', queuedJump: 0, combo: 0,
  skating: false, grinding: false, grindLen: 0, fly: 0, flyDur: 5, surface: 'ground',
  continues: 0, nextLetterAt: 400, lastZone: null
};
G.state = S;
const BASE_DUR = { magnet: 10, jump: 10, x2: 15, board: 15, fly: 5 };
const dur = k => { const v = call(M(), 'duration', k); return typeof v === 'number' && v > 0 ? v : BASE_DUR[k] || 10; };
const GRAV = 26, JUMP_V = 9.4, SUPER_V = 13.4, SPRING_V = 15, ROLL_T = 0.62, FLY_Y = 8;
const P_HALF_W = 0.32, P_HALF_D = 0.28;

const items = []; // {kind:'ob'|'coin'|'power'|'letter', obj, z, lane, x, y, data, hit}
G.items = items;
let spawnZ = 0;   // world z where the next pattern starts (negative)

function clearItems() { for (const it of items) despawn(it); items.length = 0; }
function despawn(it) {
  scene.remove(it.obj);
  if (it.kind === 'ob' && OB) call(OB, 'release', it.data);
  else if ((it.kind === 'coin' || it.kind === 'power') && OB && OB.release) call(OB, 'release', it.obj);
}

function makeCoin() {
  if (OB && OB.createCoin) { const c = call(OB, 'createCoin'); if (c) return c; }
  const m = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 12), coinMat); m.rotation.x = Math.PI / 2;
  const g = new THREE.Group(); g.add(m); g.userData.spin = true; return g;
}
function makePower(kind) {
  if (OB && OB.createPowerup) { const c = call(OB, 'createPowerup', kind); if (c) return c; }
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshLambertMaterial({ color: 0x66ccff, emissive: 0x113355 }));
  const g = new THREE.Group(); g.add(m); g.userData.spin = true; return g;
}
function makeLetter(ch) {
  const o = call(M(), 'createLetter', ch); if (o) return o;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#ffd27a'; x.font = 'bold 110px Impact, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 64, 70);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true })); sp.scale.set(1.2, 1.2, 1);
  return sp;
}

function laneFree(lane, z, margin) {
  for (const it of items) {
    if (it.kind !== 'ob' || it.lane !== lane) continue;
    for (const c of it.cols) {
      if (c.kind === 'trigger') continue;
      if (it.z + c.min[2] - margin < z && it.z + c.max[2] + margin > z) return false;
    }
  }
  return true;
}

function spawnPattern() {
  const diff = Math.min(1, S.dist / 6000);
  const zone = (G.World && G.World.zone) || 'yards';
  let pat = null;
  if (OB && OB.nextPattern) pat = call(OB, 'nextPattern', diff, zone);
  if (!pat || !pat.items) pat = fbPattern(diff);
  for (const p of pat.items) {
    const lane = Math.max(-1, Math.min(1, p.lane | 0));
    const x = LANES[lane + 1], z = spawnZ + (p.z || 0);
    if (p.coin) {
      const obj = makeCoin(); const y = (p.y != null ? p.y : 0) + 0.8;
      obj.position.set(x, y, z); scene.add(obj);
      items.push({ kind: 'coin', obj, z, x, y, lane });
    } else if (p.power) {
      const obj = makePower(p.power); const y = (p.y != null ? p.y : 0) + 1.0;
      obj.position.set(x, y, z); scene.add(obj);
      items.push({ kind: 'power', obj, z, x, y, lane, power: p.power });
    } else if (p.type) {
      let d = null;
      if (OB) d = call(OB, 'create', p.type);
      if (!d || !d.object) d = fbCreate(p.type);
      d.object.position.set(x, p.y || 0, z); scene.add(d.object);
      items.push({ kind: 'ob', obj: d.object, data: d, z, x, y: p.y || 0, lane, type: p.type, moveSpeed: d.moveSpeed || 0,
        cols: d.colliders || [], len: d.length || 2, hit: false, warned: false, passed: false, bell: d.bell });
    }
  }
  spawnZ -= Math.max(10, pat.length || 30);
  // collectible letters (word hunt): Meta decides when (non-null = spawn now)
  if (S.mode === 'play' && M() && M().nextLetter) {
    const ch = call(M(), 'nextLetter');
    if (ch) {
      const z = spawnZ + 6;
      const lanes = [-1, 0, 1].sort(() => Math.random() - 0.5);
      let l = lanes.find(l => laneFree(l, z, 4)); if (l === undefined) l = lanes[0];
      const obj = makeLetter(ch); const y = 1.1; obj.position.set(LANES[l + 1], y, z); scene.add(obj);
      items.push({ kind: 'letter', obj, z, x: LANES[l + 1], y, lane: l, ch });
    }
  }
}

/* ---------- reset / start ---------- */
function resetRun() {
  clearItems();
  const startDist = +Q.get('dist') || 0;
  Object.assign(S, { t: 0, dist: startDist, speed: 13, score: 0, coins: 0, lane: 0, x: 0, y: 0, vy: 0, onGround: true, rolling: 0, airT: 0,
    stateT: 0, heroState: 'run', lean: 0, prevX: 0, stumbleT: -99, chaseDist: 3.4, chaseTarget: 9, invuln: 0, shake: 0, overT: 0,
    reason: '', queuedJump: 0, combo: 0, lastZone: null, skating: false, grinding: false, grindLen: 0, fly: 0, surface: 'ground',
    continues: 0, nextLetterAt: startDist + 350 + Math.random() * 200, overShown: false, finished: false });
  for (const k in S.power) S.power[k] = 0;
  call(G.Skate, 'reset');
  spawnZ = -45; // safe lead-in
  while (spawnZ > -170) spawnPattern();
}

function startRun() {
  call(G.Audio, 'unlock');
  resetRun();
  S.mode = 'play';
  call(G.UI, 'showHUD');
  call(G.Audio, 'music', 'run');
  sfx('whistle');
  E('run:start');
  if (!save.tut) { const r = call(G.UI, 'tutorial', true); if (r === undefined && !(G.UI && G.UI.tutorial)) call(G.UI, 'toast', 'Свайп ← → — полосы, ↑ — прыжок, ↓ — подкат'); }
  if (Q.get('skate') === '1') setTimeout(() => deploySkate(true), 600);
}
function toMenu() {
  S.mode = 'menu'; clearItems(); call(G.Skate, 'reset'); stopLoops();
  S.heroState = 'idle'; S.x = 0; S.y = 0; S.lane = 0; S.fly = 0;
  call(G.UI, 'showMenu', { best: save.best, coins: walletCoins(), music: save.music, sfx: save.sfx });
  call(G.Audio, 'music', 'menu');
  E('menu');
}
function stopLoops() { loop('skateRoll', false); loop('grind', false); loop('wind', false); }

function crash(reason, type) {
  if (S.mode !== 'play') return;
  G.deaths = (G.deaths || []).concat([{ reason, dist: Math.round(S.dist), zone: G.World && G.World.zoneHere, type,
    near: items.filter(i => i.kind === 'ob' && i.z > -4 && i.z < 4).map(i => i.type + '@' + i.lane).join(',') }]);
  S.mode = 'over'; S.overT = 0; S.reason = reason; S.heroState = reason === 'caught' ? 'caught' : 'fall'; S.stateT = 0;
  S.shake = 0.35; sfx('crash'); setTimeout(() => S.mode === 'over' && sfx('caught'), 350);
  if (S.skating) { call(G.Skate, 'absorb'); }
  S.skating = false; S.grinding = false; stopLoops();
  call(G.Audio, 'music', 'off');
  try { navigator.vibrate && navigator.vibrate([40, 30, 60]); } catch (e) {}
  E('crash', { x: S.x, y: S.y, type: type || reason });
}
function offerContinueOrEnd() {
  const can = call(M(), 'canContinue');
  if (can && !AUTO) {
    S.mode = 'continue';
    const info = call(M(), 'continueInfo') || {};
    if (G.UI && G.UI.showContinue) { G.UI.showContinue(Object.assign({ count: info.count, cost: info.cost, seconds: 5 }, info)); return; }
  }
  finishRun();
}
function doContinue() {
  if (S.mode !== 'continue' && S.mode !== 'over') return;
  const ok = call(M(), 'useContinue');
  if (ok === false) { finishRun(); return; }
  // clear nearby danger and resume
  for (let i = items.length - 1; i >= 0; i--) { const it = items[i]; if (it.kind === 'ob' && it.z > -40) { despawn(it); items.splice(i, 1); } }
  S.mode = 'play'; S.invuln = 2.5; S.chaseDist = 9; S.chaseTarget = 9; S.stumbleT = -99; S.y = 0; S.vy = 0; S.onGround = true;
  S.rolling = 0; S.heroState = 'run'; S.stateT = 0; S.continues++; S.overShown = false;
  sfx('continue'); call(G.UI, 'showHUD'); call(G.Audio, 'music', 'run');
  E('run:continue');
}
function finishRun() {
  if (S.finished) return;
  S.finished = true; S.mode = 'over';
  const mult = call(M(), 'scoreMult') || 1;
  const score = Math.floor(S.score);
  const isRecord = score > save.best;
  if (isRecord) { save.best = score; store.set('best', score); }
  if (M() && M().addCoins) call(M(), 'addCoins', S.coins); else { save.coins += S.coins; store.set('coins', save.coins); }
  E('run:end', { score, coins: S.coins, dist: Math.floor(S.dist), reason: S.reason, mult });
  if (isRecord) sfx('highscore');
  call(G.UI, 'showGameOver', { score, coins: S.coins, dist: Math.floor(S.dist), best: save.best, isRecord, reason: 'ПОЙМАЛИ!', mult });
  if (AUTO) setTimeout(startRun, 2500);
}

/* ---------- skate ---------- */
function deploySkate(free) {
  if (S.mode !== 'play' || S.fly > 0) return false;
  if (SK()) {
    const ok = call(G.Skate, 'deploy', { free: !!free, duration: dur('board') });
    if (ok) { S.skating = true; sfx('boardOn'); E('skate:start'); call(G.UI, 'toast', 'СКЕЙТ!'); }
    return !!ok;
  }
  // fallback: legacy board power-up
  S.power.board = dur('board'); sfx('boardOn'); call(G.UI, 'toast', 'СКЕЙТ!'); return true;
}

/* ---------- input ---------- */
const act = { left() { move(-1); }, right() { move(1); }, up() { jump(); }, down() { roll(); } };
function firstAction() { if (!save.tut) { save.tut = true; store.set('tut', true); call(G.UI, 'tutorial', false); } }
function move(d) {
  if (S.mode !== 'play') return;
  firstAction();
  const nl = Math.max(-1, Math.min(1, S.lane + d));
  if (nl === S.lane) { S.shake = Math.max(S.shake, 0.08); return; }
  S.lane = nl; sfx('lane'); E('lane', { dir: d, x: LANES[nl + 1] });
}
function jump(auto) {
  if (S.mode !== 'play' || S.fly > 0) return;
  if (!auto) firstAction();
  if (S.onGround) {
    const sup = S.power.jump > 0;
    S.vy = sup ? SUPER_V : JUMP_V; S.onGround = false; S.rolling = 0; S.airT = 0;
    sfx(S.skating ? 'ollie' : 'jump'); E('jump', { x: S.x, y: S.y, super: sup, auto: !!auto });
    endGrind();
  } else S.queuedJump = 0.15; // buffer
}
function roll() {
  if (S.mode !== 'play') return;
  firstAction();
  if (S.fly > 0) return;
  if (!S.onGround) { S.vy = Math.min(S.vy, -18); } // slam down
  S.rolling = ROLL_T; sfx('roll'); E('roll');
}

let touch = null, lastTap = 0;
canvas.addEventListener('pointerdown', e => {
  call(G.Audio, 'unlock');
  touch = { x: e.clientX, y: e.clientY, done: false, t: performance.now() };
}, { passive: true });
canvas.addEventListener('pointermove', e => {
  if (!touch || touch.done) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y, th = Math.max(24, Math.min(window.innerWidth, window.innerHeight) * 0.05);
  if (Math.abs(dx) < th && Math.abs(dy) < th) return;
  touch.done = true;
  if (Math.abs(dx) > Math.abs(dy)) (dx < 0 ? act.left : act.right)(); else (dy < 0 ? act.up : act.down)();
}, { passive: true });
const endTouch = () => {
  if (touch && !touch.done && performance.now() - touch.t < 250) {
    const now = performance.now();
    if (now - lastTap < 320) { lastTap = 0; if (S.mode === 'play' && !S.skating) deploySkate(false); }
    else lastTap = now;
  }
  touch = null;
};
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', () => { touch = null; });
window.addEventListener('keydown', e => {
  call(G.Audio, 'unlock');
  const k = e.key;
  if (S.mode === 'menu' && (k === ' ' || k === 'Enter')) { startRun(); return; }
  if (S.mode === 'over' && S.finished && S.overT > 1.5 && (k === ' ' || k === 'Enter')) { startRun(); return; }
  if (k === 'Escape' || k === 'p') { S.mode === 'play' ? pause() : S.mode === 'paused' && resume(); return; }
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') act.left();
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') act.right();
  else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') act.up();
  else if (k === 'ArrowDown' || k === 's' || k === 'S') act.down();
  else if (k === 'e' || k === 'E' || k === 'Shift') { if (!S.skating) deploySkate(false); }
  else return;
  e.preventDefault();
});
function pause() { if (S.mode !== 'play') return; S.mode = 'paused'; stopLoops(); call(G.UI, 'showPause'); call(G.Audio, 'music', 'off'); }
function resume() { if (S.mode !== 'paused') return; S.mode = 'play'; call(G.UI, 'showHUD'); call(G.Audio, 'music', 'run'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

/* ---------- autopilot (testing) ---------- */
function isGrindable(c) { return S.skating && c.grind; }
function autopilot() {
  if (S.mode !== 'play' || S.fly > 0) return;
  if (Q.get('skate') === '1' && !S.skating && S.t > 2 && Math.random() < 0.01) deploySkate(true);
  const look = S.speed * 0.55 + 3;
  const threat = (lane, z0, z1) => {
    let best = null;
    for (const it of items) {
      if (it.kind !== 'ob' || it.lane !== lane) continue;
      for (const c of it.cols) {
        const zf = it.z + c.max[2], zn = it.z + c.min[2];
        if (zf < -z1 || zn > -z0 + 1) continue;
        if (c.kind === 'ramp' || c.kind === 'trigger' || c.kind === 'spring' || c.kind === 'launch' || isGrindable(c)) continue;
        if (c.kind === 'solid' && S.y >= it.y + c.max[1] - 0.3) continue;
        if (c.kind === 'low' && S.y >= it.y + c.max[1] - 0.1) continue;
        const d = -zf; if (!best || d < best.d) best = { d, c, it };
      }
    }
    return best;
  };
  const cur = threat(S.lane, 0, look);
  if (!cur) return;
  const k = cur.c.kind;
  if (k === 'overhead') { if (!S.rolling) roll(); return; }
  if ((k === 'low' || k === 'stumble') && cur.d < S.speed * 0.32 + 1.5) { if (S.onGround) jump(true); return; }
  if (k === 'solid' || (k === 'low' && cur.d > 4)) {
    const opts = [S.lane - 1, S.lane + 1].filter(l => l >= -1 && l <= 1).sort(() => Math.random() - 0.5);
    for (const l of opts) if (!threat(l, 0, look + 6)) { move(l - S.lane); return; }
    if (k === 'solid' && cur.d < S.speed * 0.3 && S.onGround) jump(true);
  }
}

/* ---------- physics & collisions ---------- */
let supportKind = 'ground', supportType = null;
function supportHeight(px, py) {
  // highest walkable surface under the player footprint that is <= py + step
  let h = 0; supportKind = 'ground'; supportType = null;
  for (const it of items) {
    if (it.kind !== 'ob' || it.z > 30 || it.z < -40) continue;
    for (const c of it.cols) {
      const walk = c.kind === 'solid' || c.kind === 'ramp' || isGrindable(c);
      if (!walk) continue;
      const x0 = it.x + c.min[0], x1 = it.x + c.max[0];
      if (px + P_HALF_W < x0 || px - P_HALF_W > x1) continue;
      const z0 = it.z + c.min[2], z1 = it.z + c.max[2];
      if (P_HALF_D < z0 || -P_HALF_D > z1) continue;
      let top;
      if (c.kind === 'ramp') {
        const f = Math.max(0, Math.min(1, (z1 - 0) / Math.max(0.01, z1 - z0)));
        top = it.y + c.min[1] + (c.max[1] - c.min[1]) * f;
        if (top <= py + 0.9 && top > h) { h = top; supportKind = 'roof'; supportType = it.type; }
      } else {
        top = it.y + c.max[1];
        if (top <= py + 0.35 && top > h - 0.001) { h = top; supportKind = isGrindable(c) ? 'grind' : 'roof'; supportType = it.type; }
      }
    }
  }
  return h;
}

function collide() {
  if (S.fly > 0) { pickups(); return; }
  const ph = S.rolling > 0 ? 0.9 : 1.8;
  const px0 = S.x - P_HALF_W, px1 = S.x + P_HALF_W, py0 = S.y + 0.05, py1 = S.y + ph;
  for (const it of items) {
    if (it.kind !== 'ob') continue;
    if (it.z > 25 || it.z < -30) continue;
    for (const c of it.cols) {
      if (c.kind === 'ramp') continue;
      const x0 = it.x + c.min[0], x1 = it.x + c.max[0];
      const y0 = it.y + c.min[1], y1 = it.y + c.max[1];
      const z0 = it.z + c.min[2], z1 = it.z + c.max[2];
      if (px1 < x0 || px0 > x1 || py1 < y0 || py0 > y1 || P_HALF_D < z0 || -P_HALF_D > z1) continue;
      if (c.kind === 'trigger') { if (!it.touched) { it.touched = true; E('touch', { type: it.type, lane: it.lane }); } continue; }
      if (c.kind === 'spring') {
        if (!it.sprung) { it.sprung = true; S.vy = SPRING_V; S.onGround = false; S.rolling = 0; S.airT = 0; sfx('spring'); E('spring', { x: S.x, y: S.y }); endGrind(); }
        continue;
      }
      if (c.kind === 'launch') { startFly(); return; }
      if ((c.kind === 'solid' || isGrindable(c)) && S.y >= y1 - 0.35) continue; // standing on it
      if (c.kind === 'stumble') { if (!it.hit) { it.hit = true; stumble(false); } continue; }
      // side hit? player was outside this box horizontally last frame
      const prevOut = (S.prevX + P_HALF_W < x0) || (S.prevX - P_HALF_W > x1);
      const frontDepth = z1 - (-P_HALF_D);
      if (prevOut && frontDepth > 0.6) {
        S.lane = S.prevX < it.x + (c.min[0] + c.max[0]) / 2 ? Math.max(-1, S.lane - 1) : Math.min(1, S.lane + 1);
        S.x = S.prevX; if (!it.hit) { it.hit = true; stumble(true); }
        return;
      }
      if (S.invuln > 0 || it.hit) continue;
      if (S.skating) {
        const ab = call(G.Skate, 'absorb');
        if (ab !== false) { endSkate('crash'); S.invuln = 1.6; S.shake = 0.25; it.hit = true; sfx('skateBreak'); continue; }
      }
      if (S.power.board > 0) { S.power.board = 0; S.invuln = 1.6; call(G.UI, 'power', 'board', null); sfx('powerEnd'); S.shake = 0.2; it.hit = true; continue; }
      crash('crash', it.type); return;
    }
  }
  pickups();
}
function pickups() {
  for (const it of items) {
    if (it.kind === 'ob' || it.taken) continue;
    const dz = it.z, dx = it.x - S.x, dy = it.y - (S.y + 0.9);
    if (Math.abs(dz) < 0.9 && Math.abs(dx) < 1.0 && Math.abs(dy) < 1.3) collect(it);
  }
}
function collect(it) {
  if (it.taken) return; it.taken = true;
  if (it.kind === 'coin') {
    S.coins++; S.combo++; S._lastCoinT = S.t; sfx('coin', { combo: S.combo });
    E('coin', { x: it.x, y: it.y, z: it.z, combo: S.combo });
  } else if (it.kind === 'power') {
    const k = it.power;
    if (k === 'board') { if (!S.skating) deploySkate(true); else call(G.Skate, 'extend', dur('board')); }
    else {
      S.power[k] = dur(k); sfx('power');
      const names = { magnet: 'МАГНИТ!', jump: 'СУПЕРПРЫЖОК!', x2: 'ОЧКИ ×2!' };
      call(G.UI, 'toast', names[k] || k);
    }
    E('power', { kind: k });
  } else if (it.kind === 'letter') {
    sfx('letter'); E('letter', { ch: it.ch });
  }
  it.obj.visible = false;
}
function stumble(side) {
  const recent = S.t - S.stumbleT < 7;
  S.stumbleT = S.t; S.shake = 0.18; sfx('stumble');
  E('stumble', { x: S.x, y: S.y, side });
  try { navigator.vibrate && navigator.vibrate(30); } catch (e) {}
  if (recent && S.power.board <= 0 && S.invuln <= 0 && !S.skating) { crash('caught'); return; }
  S.chaseTarget = 3.0; sfx('whistle');
}

function startFly() {
  if (S.fly > 0) return;
  S.flyDur = dur('fly'); S.fly = S.flyDur; S.vy = 0; S.onGround = false; S.rolling = 0;
  endGrind();
  sfx('firework'); loop('wind', true, { speed: S.speed }); E('fly:start');
  call(G.UI, 'toast', 'САЛЮТ!');
}
function endGrind() {
  if (!S.grinding) return;
  S.grinding = false; loop('grind', false); E('grind:end', { len: S.grindLen });
}
function endSkate(reason) {
  if (!S.skating) return;
  S.skating = false; endGrind(); loop('skateRoll', false);
  E('skate:end', { reason });
}

/* ---------- update ---------- */
let coinSpin = 0;
const ZONE_NAMES = { yards: 'ДВОРЫ', garages: 'ГАРАЖИ', market: 'РЫНОК', railway: 'ЖЕЛЕЗКА', prospekt: 'ПРОСПЕКТ' };
function update(dt) {
  S.t += dt; S.stateT += dt;
  call(OB, 'update', dt);
  coinSpin += dt * 3.5;
  let skR = null;

  if (S.mode === 'play') {
    if (AUTO) autopilot();
    S.speed = 13 + 17 * (1 - Math.exp(-S.dist / 2600));
    call(G.Audio, 'setIntensity', Math.min(1, (S.speed - 13) / 17));
    // power timers
    for (const k in S.power) if (S.power[k] > 0) {
      S.power[k] -= dt;
      if (S.power[k] <= 0) { S.power[k] = 0; sfx('powerEnd'); call(G.UI, 'power', k, null); E('powerEnd', { kind: k }); }
      else call(G.UI, 'power', k, S.power[k] / dur(k));
    }
    if (S.fly > 0) call(G.UI, 'power', 'fly', S.fly / S.flyDur);
    S.invuln = Math.max(0, S.invuln - dt);

    // skate: auto-ollie onto grindable things ahead
    if (S.skating && S.onGround && !S.grinding) {
      for (const it of items) {
        if (it.kind !== 'ob' || it.lane !== S.lane) continue;
        for (const c of it.cols) {
          if (!c.grind) continue;
          const zf = it.z + c.max[2];
          if (zf > -S.speed * 0.22 && zf < 0.2 && S.y < it.y + c.max[1] - 0.2) { jump(true); break; }
        }
      }
    }

    // substeps
    const total = S.speed * dt; const n = Math.max(1, Math.ceil(total / 0.3)); const h = dt / n;
    for (let i = 0; i < n && S.mode === 'play'; i++) step(h);
    if (S.mode !== 'play') { /* crashed during step */ }

    S.dist += S.speed * dt;
    const mult = (S.power.x2 > 0 ? 2 : 1) * (call(M(), 'scoreMult') || 1);
    S.score += S.speed * dt * mult * 0.5;
    if (S.combo && S.t - (S._lastCoinT || 0) > 0.7) S.combo = 0;
    // chase
    if (S.t - S.stumbleT > 6) S.chaseTarget = 9;
    if (S.t < 2.5) S.chaseTarget = 3.4; else if (S.t < 4) S.chaseTarget = 9;
    S.chaseDist += (S.chaseTarget - S.chaseDist) * Math.min(1, dt * 1.2);

    // spawn & despawn, pass events
    while (spawnZ > -170) spawnPattern();
    const zh = G.World && (G.World.zoneHere || G.World.zone);
    if (zh && zh !== S.lastZone) {
      if (S.lastZone && S.t > 3) call(G.UI, 'toast', ZONE_NAMES[zh] || zh);
      S.lastZone = zh; E('zone', { zone: zh });
    }
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.kind === 'ob' && !it.passed && !it.hit && it.z + Math.min(0, ...it.cols.map(c => c.min[2])) > 1.2) {
        it.passed = true;
        const how = it.lane !== S.lane ? 'lane' : S.fly > 0 ? 'fly' : S.skating ? 'skate' : S.rolling > 0 ? 'roll' : S.y > 0.3 ? (S.onGround ? 'roof' : 'jump') : 'lane';
        E('pass', { type: it.type, lane: it.lane, how });
      }
      if (it.z > 14) { despawn(it); items.splice(i, 1); }
    }
    call(G.UI, 'hud', { score: Math.floor(S.score), coins: S.coins, mult, dist: Math.floor(S.dist) });
    E('tick', { dt, speed: S.speed, dist: S.dist, x: S.x, y: S.y, lane: S.lane, mode: S.mode });
  } else if (S.mode === 'over' || S.mode === 'continue') {
    S.overT += dt;
    S.chaseDist += (0.7 - S.chaseDist) * Math.min(1, dt * 3);
    const slow = Math.max(0, S.speed * (1 - S.overT * 2));
    for (const it of items) { it.z += slow * dt; it.obj.position.z = it.z; }
    if (S.y > 0) { S.vy -= GRAV * dt; S.y = Math.max(supportHeight(S.x, S.y), S.y + S.vy * dt); }
    if (S.heroState === 'fall' && S.overT > 0.6) { S.heroState = 'caught'; S.stateT = 0; }
    if (S.mode === 'over' && !S.overShown && S.overT > 1.1) { S.overShown = true; offerContinueOrEnd(); }
  }

  // world scroll
  const ws = S.mode === 'play' ? S.speed : (S.mode === 'over' || S.mode === 'continue') ? Math.max(0, S.speed * (1 - S.overT * 2)) : 0;
  call(G.World, 'update', dt, ws, S.dist);
  call(G.FX, 'update', dt);

  // pickups visuals
  for (const it of items) if (it.kind !== 'ob' && it.obj.userData.spin) it.obj.rotation.y = coinSpin + it.z * 0.15;

  // skate update
  const lean = (LANES[S.lane + 1] - S.x) / 2.4;
  S.lean += (lean - S.lean) * Math.min(1, dt * 10);
  if (SK() && (S.mode === 'play' || S.skating)) {
    skR = call(G.Skate, 'update', dt, { S, dt, speed: S.speed, onGround: S.onGround, vy: S.vy, rolling: S.rolling > 0, lean: -S.lean, grinding: S.grinding, airT: S.airT, fly: S.fly > 0 });
    if (S.skating && !call(G.Skate, 'active')) endSkate('time');
  }
  if (S.skating && S.onGround) loop('skateRoll', true, { speed: S.speed, surface: S.surface === 'roof' ? 'roof' : 'asphalt' });
  else loop('skateRoll', false);

  // hero
  hero.root.position.set(S.x, S.y + (skR && skR.lift ? skR.lift : 0), 0);
  let hs = S.heroState, ht = S.stateT;
  if (S.mode === 'play') {
    hs = S.fly > 0 ? 'fly' : S.power.board > 0 && S.onGround && !S.rolling ? 'board' : !S.onGround ? 'jump' : S.rolling > 0 ? 'roll' : 'run';
    if (hs !== S.heroState) { S.heroState = hs; S.stateT = 0; }
    ht = S.stateT;
    if (skR && skR.pose) { hs = skR.pose; ht = skR.t; }
  }
  if (S.mode === 'menu') hs = 'idle';
  call(hero, 'update', dt, hs, { speed: S.speed / 13, t: ht, airT: S.airT, lean: -S.lean, vy: S.vy, skate: skR });
  hero.root.visible = !(S.invuln > 0 && S.mode === 'play' && Math.floor(S.t * 12) % 2);

  // chaser
  let cs = 'run';
  if (S.mode === 'menu') cs = 'idle';
  if (S.mode === 'over' || S.mode === 'continue') cs = S.overT < 1.2 ? 'grab' : 'stop';
  const cz = S.mode === 'menu' ? 3.2 : S.chaseDist;
  chaser.root.position.set(chaser.root.position.x + (S.x - chaser.root.position.x) * Math.min(1, dt * 4), 0, cz);
  chaser.root.visible = S.mode === 'menu' || (cz < 7.5 && S.fly <= 0);
  if (S.mode === 'menu') chaser.root.position.set(-3.2, 0, -2.2);
  call(chaser, 'update', dt, cs, { speed: S.speed / 13, t: S.overT, lean: 0 });

  // camera
  const tx = S.x * 0.75, ty = 3.7 + S.y * (S.fly > 0 ? 0.8 : 0.55), tz = 7.2 + (S.fly > 0 ? 1.5 : 0);
  camera.position.x += (tx - camera.position.x) * Math.min(1, dt * 6);
  camera.position.y += (ty - camera.position.y) * Math.min(1, dt * 4);
  camera.position.z += (tz - camera.position.z) * Math.min(1, dt * 3);
  if (S.mode === 'menu') { camera.position.set(2.8 + Math.sin(S.t * 0.2) * 0.3, 1.8, 5.2); camera.lookAt(0, 1.2, 0.8); }
  else camera.lookAt(S.x * 0.6, 1.0 + S.y * 0.4, -10);
  if (S.shake > 0) {
    S.shake = Math.max(0, S.shake - dt);
    const a = S.shake * 0.5; camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a;
  }
}

function step(h) {
  // move world items toward player
  spawnZ += S.speed * h;
  for (const it of items) {
    it.z += (S.speed + (it.moveSpeed || 0)) * h;
    it.obj.position.z = it.z;
    if (it.kind === 'ob' && it.moveSpeed && !it.warned && it.z > -75) {
      it.warned = true;
      const t = it.type || '';
      sfx(it.bell || /tram/.test(t) ? 'tramBell' : /train|elektr/.test(t) ? 'train' : /trolley/.test(t) ? 'trolley' : 'click');
    }
    if (it.kind === 'ob' && it.type === 'dogs' && !it.barked && it.z > -25) { it.barked = true; sfx('dog'); }
    // magnet (also during flight)
    if ((S.power.magnet > 0 || S.fly > 0) && it.kind === 'coin' && !it.taken && it.z > -14 && it.z < 2) {
      const k = Math.min(1, h * 10);
      it.x += (S.x - it.x) * k; it.y += (S.y + 0.9 - it.y) * k; it.z += (0 - it.z) * k * 0.6;
      it.obj.position.set(it.x, it.y, it.z);
    }
  }
  // lateral
  S.prevX = S.x;
  const target = LANES[S.lane + 1];
  const dx = target - S.x, maxStep = 15 * h;
  S.x += Math.abs(dx) < maxStep ? dx : Math.sign(dx) * maxStep;

  // flight
  if (S.fly > 0) {
    S.fly -= h;
    const ty = S.fly > 0.6 ? FLY_Y : FLY_Y * Math.max(0, S.fly / 0.6);
    S.y += (ty - S.y) * Math.min(1, h * 3);
    S.vy = 0; S.onGround = false;
    if (S.fly <= 0) { S.fly = 0; S.invuln = Math.max(S.invuln, 1.5); loop('wind', false); E('fly:end'); call(G.UI, 'power', 'fly', null); }
    collide();
    return;
  }

  // vertical
  const sup = supportHeight(S.x, S.y);
  const supKind = supportKind;
  if (S.onGround) {
    if (S.y - sup > 0.05) { S.onGround = false; S.vy = 0; endGrind(); }
    else { S.y = sup; setSurface(supKind); }
  }
  if (!S.onGround) {
    S.airT += h;
    S.vy -= GRAV * h * (S.vy < 0 ? 1.25 : 1);
    S.y += S.vy * h;
    const sup2 = supportHeight(S.x, Math.max(S.y, S.y - S.vy * h));
    if (S.y <= sup2 && S.vy <= 0) {
      const vy = S.vy;
      S.y = sup2; S.vy = 0; S.onGround = true;
      sfx(S.skating ? 'skateLand' : 'land');
      setSurface(supportKind);
      E('land', { x: S.x, y: S.y, surface: supportKind, vy });
      if (S.queuedJump > 0) { S.queuedJump = 0; jump(); }
    }
  }
  if (S.grinding) S.grindLen += S.speed * h;
  S.queuedJump = Math.max(0, S.queuedJump - h);
  if (S.rolling > 0) S.rolling = Math.max(0, S.rolling - h);
  collide();
}
function setSurface(kind) {
  S.surface = kind;
  if (kind === 'grind' && S.skating && !S.grinding) {
    S.grinding = true; S.grindLen = 0; loop('grind', true, { speed: S.speed }); E('grind:start', { x: S.x, y: S.y });
  } else if (kind !== 'grind' && S.grinding) endGrind();
}

/* ---------- loop ---------- */
let last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 1 / 20) dt = 1 / 20;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  if (S.mode !== 'paused') { try { update(dt); } catch (e) { console.error('update', e); } }
  renderer.render(scene, camera);
}
G.debug = () => ({ fps: Math.round(fps), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, items: items.length,
  deaths: G.deaths || [], mode: S.mode, dist: Math.round(S.dist), score: Math.floor(S.score), coins: S.coins, speed: +S.speed.toFixed(1),
  zone: G.World && G.World.zone, skating: S.skating, grinding: S.grinding, fly: +S.fly.toFixed(1), reason: S.reason });
G.Core = { startRun, toMenu, deploySkate, startFly, pause, resume };

/* ---------- UI wiring ---------- */
const handlers = {
  onStart: startRun, onRestart: startRun, onPause: pause, onResume: resume, onMenu: toMenu,
  onSkate() { if (!S.skating) deploySkate(false); },
  onContinue: doContinue, onDecline() { finishRun(); },
  onToggleMusic(v) { save.music = v == null ? !save.music : !!v; store.set('music', save.music); call(G.Audio, 'setMusic', save.music); return save.music; },
  onToggleSfx(v) { save.sfx = v == null ? !save.sfx : !!v; store.set('sfx', save.sfx); call(G.Audio, 'setSfx', save.sfx); return save.sfx; }
};
let uiOK = false;
if (G.UI && G.UI.init) { try { G.UI.init(handlers); uiOK = true; } catch (e) { console.error('UI.init', e); } }
if (!uiOK) canvas.addEventListener('click', () => { if (S.mode === 'menu' || (S.mode === 'over' && S.finished)) startRun(); });
call(G.Audio, 'init');
call(G.Audio, 'setMusic', save.music); call(G.Audio, 'setSfx', save.sfx);
toMenu();
if (AUTO) setTimeout(startRun, 300);
requestAnimationFrame(frame);
})();
