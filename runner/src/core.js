/* ДВОРЫ — core: renderer, loop, input, physics, collisions, chase, spawning, scoring. */
(function () {
'use strict';
const G = window.G = window.G || {};
const LANES = G.LANES = [-2.4, 0, 2.4];
const Q = new URLSearchParams(location.search);
const AUTO = Q.get('auto') === '1';

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('dvory:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('dvory:' + k, JSON.stringify(v)); } catch (e) {} }
};
const save = { best: store.get('best', 0), coins: store.get('coins', 0), music: store.get('music', true), sfx: store.get('sfx', true), tut: store.get('tut', false) };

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
  // keep all 3 lanes visible in portrait
  camera.fov = w / h < 0.75 ? 70 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

/* ---------- safe module calls ---------- */
function call(obj, fn, ...a) { try { return obj && typeof obj[fn] === 'function' ? obj[fn](...a) : undefined; } catch (e) { console.error(fn, e); } }
const sfx = (n, o) => call(G.Audio, 'sfx', n, o);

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
  return { root, update(dt, st) { m.scale.y = st === 'roll' ? 0.5 : 1; m.position.y = h * m.scale.y / 2; } };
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

/* ---------- obstacles fallback ---------- */
const OB = G.Obstacles && G.Obstacles.create ? G.Obstacles : null;
if (OB) call(OB, 'init', scene);
const fbMat = new THREE.MeshLambertMaterial({ color: 0x9c5a43 }), coinMat = new THREE.MeshLambertMaterial({ color: 0xe0b33a, emissive: 0x553300 });
function fbCreate(type) {
  const o = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 1.0), fbMat); o.position.y = 0.5;
  const g = new THREE.Group(); g.add(o);
  return { object: g, colliders: [{ min: [-0.9, 0, -0.5], max: [0.9, 1.0, 0.5], kind: 'low' }], length: 1 };
}
function fbPattern(d) {
  const items = []; const len = 40;
  const lane = Math.floor(Math.random() * 3) - 1;
  items.push({ type: 'block', lane, z: -20 });
  for (let i = 0; i < 6; i++) items.push({ coin: true, lane: lane === 0 ? 1 : 0, z: -8 - i * 3 });
  return { length: len, items };
}

/* ---------- game state ---------- */
const S = {
  mode: 'menu', // menu | play | paused | over
  t: 0, dist: 0, speed: 0, score: 0, coins: 0,
  lane: 0, x: 0, y: 0, vy: 0, onGround: true, rolling: 0, airT: 0, stateT: 0, heroState: 'idle',
  lean: 0, prevX: 0,
  stumbleT: -99, chaseDist: 2.2, chaseTarget: 9, invuln: 0,
  power: { magnet: 0, jump: 0, x2: 0, board: 0 },
  shake: 0, overT: 0, reason: '', lastSupport: 0, queuedJump: 0, combo: 0
};
const POWER_DUR = { magnet: 10, jump: 10, x2: 15, board: 12 };
const GRAV = 26, JUMP_V = 9.4, SUPER_V = 13.4, ROLL_T = 0.62;
const P_HALF_W = 0.32, P_HALF_D = 0.28;

let items = []; // spawned: {kind:'ob'|'coin'|'power', obj, z, lane, x, y, data, hit}
let spawnZ = 0;  // world z where next pattern starts (negative)

function clearItems() {
  for (const it of items) despawn(it);
  items = [];
}
function despawn(it) {
  scene.remove(it.obj);
  if (it.kind === 'ob' && OB) call(OB, 'release', it.data);
  else if (it.kind !== 'ob' && OB && OB.release) call(OB, 'release', it.obj);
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
      d.object.traverse(o => { if (o.isMesh) { o.castShadow = o.castShadow || false; o.receiveShadow = true; } });
      items.push({ kind: 'ob', obj: d.object, data: d, z, x, y: p.y || 0, lane, type: p.type, moveSpeed: d.moveSpeed || 0, cols: d.colliders || [], len: d.length || 2, hit: false, warned: false });
    }
  }
  spawnZ -= Math.max(10, pat.length || 30);
}

/* ---------- reset / start ---------- */
function resetRun() {
  clearItems();
  Object.assign(S, { t: 0, dist: 0, speed: 13, score: 0, coins: 0, lane: 0, x: 0, y: 0, vy: 0, onGround: true, rolling: 0, airT: 0,
    stateT: 0, heroState: 'run', lean: 0, prevX: 0, stumbleT: -99, chaseDist: 3.4, chaseTarget: 9, invuln: 0, shake: 0, overT: 0,
    reason: '', lastSupport: 0, queuedJump: 0, combo: 0, lastZone: null });
  for (const k in S.power) S.power[k] = 0;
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
  if (!save.tut) { call(G.UI, 'tutorial', true) ?? call(G.UI, 'toast', 'Свайп ← → — полосы, ↑ — прыжок, ↓ — подкат'); }
}
function toMenu() {
  S.mode = 'menu'; clearItems();
  S.heroState = 'idle'; S.x = 0; S.y = 0; S.lane = 0;
  call(G.UI, 'showMenu', { best: save.best, coins: save.coins, music: save.music, sfx: save.sfx });
  call(G.Audio, 'music', 'menu');
}
function gameOver(reason) {
  if (S.mode !== 'play') return;
  G.deaths = (G.deaths || []).concat([{ reason, dist: Math.round(S.dist), zone: G.World && G.World.zoneHere, near: items.filter(i => i.kind === 'ob' && i.z > -4 && i.z < 4).map(i => i.type + '@' + i.lane).join(',') }]);
  S.mode = 'over'; S.overT = 0; S.reason = reason; S.heroState = reason === 'caught' ? 'caught' : 'fall'; S.stateT = 0;
  S.shake = 0.35; sfx('crash'); setTimeout(() => sfx('caught'), 350);
  call(G.Audio, 'music', 'off');
  try { navigator.vibrate && navigator.vibrate([40, 30, 60]); } catch (e) {}
  const score = Math.floor(S.score);
  const isRecord = score > save.best;
  if (isRecord) { save.best = score; store.set('best', score); }
  save.coins += S.coins; store.set('coins', save.coins);
  if (AUTO) setTimeout(startRun, 3500);
  setTimeout(() => {
    if (isRecord) sfx('highscore');
    call(G.UI, 'showGameOver', { score, coins: S.coins, dist: Math.floor(S.dist), best: save.best, isRecord,
      reason: reason === 'caught' ? 'ПОЙМАЛИ!' : 'ПОЙМАЛИ!' });
  }, 1300);
}

/* ---------- input ---------- */
const act = { left() { move(-1); }, right() { move(1); }, up() { jump(); }, down() { roll(); } };
function firstAction() { if (!save.tut) { save.tut = true; store.set('tut', true); call(G.UI, 'tutorial', false); } }
function move(d) {
  if (S.mode !== 'play') return;
  firstAction();
  const nl = Math.max(-1, Math.min(1, S.lane + d));
  if (nl === S.lane) { S.shake = Math.max(S.shake, 0.08); return; }
  S.lane = nl; sfx('lane');
}
function jump() {
  if (S.mode !== 'play') return;
  firstAction();
  if (S.onGround) {
    S.vy = S.power.jump > 0 ? SUPER_V : JUMP_V; S.onGround = false; S.rolling = 0; S.airT = 0; sfx('jump');
  } else S.queuedJump = 0.15; // buffer
}
function roll() {
  if (S.mode !== 'play') return;
  firstAction();
  if (!S.onGround) { S.vy = Math.min(S.vy, -18); } // slam down
  S.rolling = ROLL_T; sfx('roll');
}

let touch = null;
const isUI = (t) => !!(G.UI && G.UI.isOverUI && call(G.UI, 'isOverUI', t));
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
const endTouch = () => { touch = null; };
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', endTouch);
window.addEventListener('keydown', e => {
  call(G.Audio, 'unlock');
  const k = e.key;
  if (S.mode === 'menu' && (k === ' ' || k === 'Enter')) { startRun(); return; }
  if (S.mode === 'over' && S.overT > 1.5 && (k === ' ' || k === 'Enter')) { startRun(); return; }
  if (k === 'Escape' || k === 'p') { S.mode === 'play' ? pause() : S.mode === 'paused' && resume(); return; }
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') act.left();
  else if (k === 'ArrowRight' || k === 'd' || k === 'D') act.right();
  else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') act.up();
  else if (k === 'ArrowDown' || k === 's' || k === 'S') act.down();
  else return;
  e.preventDefault();
});
function pause() { if (S.mode !== 'play') return; S.mode = 'paused'; call(G.UI, 'showPause'); call(G.Audio, 'music', 'off'); }
function resume() { if (S.mode !== 'paused') return; S.mode = 'play'; call(G.UI, 'showHUD'); call(G.Audio, 'music', 'run'); }
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

/* ---------- autopilot (testing) ---------- */
function autopilot() {
  if (S.mode !== 'play') return;
  const look = S.speed * 0.55 + 3;
  const threat = (lane, z0, z1) => {
    let best = null;
    for (const it of items) {
      if (it.kind !== 'ob' || it.lane !== lane) continue;
      for (const c of it.cols) {
        const zf = it.z + c.max[2], zn = it.z + c.min[2];
        if (zf < -z1 || zn > -z0 + 1) continue;
        if (c.kind === 'ramp') continue;
        if (c.kind === 'solid' && S.y >= it.y + c.max[1] - 0.3) continue;
        const d = -zf; if (!best || d < best.d) best = { d, c, it };
      }
    }
    return best;
  };
  const cur = threat(S.lane, 0, look);
  if (!cur) return;
  const k = cur.c.kind;
  if (k === 'overhead') { if (!S.rolling) roll(); return; }
  if ((k === 'low' || k === 'stumble') && cur.d < S.speed * 0.32 + 1.5) { if (S.onGround) jump(); return; }
  if (k === 'solid' || (k === 'low' && cur.d > 4)) {
    // find free lane
    const opts = [S.lane - 1, S.lane + 1].filter(l => l >= -1 && l <= 1).sort(() => Math.random() - 0.5);
    for (const l of opts) if (!threat(l, 0, look + 6) && !threat(S.lane + (l - S.lane), 0, 2)) { move(l - S.lane); return; }
    if (k === 'solid' && cur.d < S.speed * 0.3 && S.onGround) jump();
  }
}

/* ---------- physics & collisions ---------- */
function supportHeight(px, py) {
  // highest walkable surface under player footprint that is <= py + step
  let h = 0;
  for (const it of items) {
    if (it.kind !== 'ob' || it.z > 30 || it.z < -40) continue;
    for (const c of it.cols) {
      if (c.kind !== 'solid' && c.kind !== 'ramp') continue;
      const x0 = it.x + c.min[0], x1 = it.x + c.max[0];
      if (px + P_HALF_W < x0 || px - P_HALF_W > x1) continue;
      const z0 = it.z + c.min[2], z1 = it.z + c.max[2];
      if (P_HALF_D < z0 || -P_HALF_D > z1) continue;
      let top;
      if (c.kind === 'ramp') {
        const f = Math.max(0, Math.min(1, (z1 - 0) / Math.max(0.01, z1 - z0)));
        top = it.y + c.min[1] + (c.max[1] - c.min[1]) * f;
        if (top <= py + 0.9) h = Math.max(h, top);
      } else {
        top = it.y + c.max[1];
        if (top <= py + 0.35) h = Math.max(h, top);
      }
    }
  }
  return h;
}

function collide() {
  const ph = S.rolling > 0 ? 0.9 : 1.8;
  const px0 = S.x - P_HALF_W, px1 = S.x + P_HALF_W, py0 = S.y + 0.05, py1 = S.y + ph;
  for (const it of items) {
    if (it.kind === 'ob') {
      if (it.z > 25 || it.z < -30) continue;
      for (const c of it.cols) {
        if (c.kind === 'ramp') continue;
        const x0 = it.x + c.min[0], x1 = it.x + c.max[0];
        const y0 = it.y + c.min[1], y1 = it.y + c.max[1];
        const z0 = it.z + c.min[2], z1 = it.z + c.max[2];
        if (px1 < x0 || px0 > x1 || py1 < y0 || py0 > y1 || P_HALF_D < z0 || -P_HALF_D > z1) continue;
        if (c.kind === 'solid' && S.y >= y1 - 0.35) continue; // standing on it
        if (c.kind === 'stumble') { if (!it.hit) { it.hit = true; stumble(false); } continue; }
        // side hit? player was outside this box horizontally last frame
        const prevOut = (S.prevX + P_HALF_W < x0) || (S.prevX - P_HALF_W > x1);
        const frontDepth = z1 - (-P_HALF_D);
        if (prevOut && frontDepth > 0.6) {
          // bounced back from side
          S.lane = S.prevX < it.x + (c.min[0] + c.max[0]) / 2 ? Math.max(-1, S.lane - 1) : Math.min(1, S.lane + 1);
          S.x = S.prevX; if (!it.hit) { it.hit = true; stumble(true); }
          return;
        }
        if (S.invuln > 0) continue;
        if (S.power.board > 0) { S.power.board = 0; S.invuln = 1.6; call(G.UI, 'power', 'board', null); sfx('powerEnd'); S.shake = 0.2; it.hit = true; continue; }
        gameOver('crash'); return;
      }
    } else {
      // pickups
      const dz = it.z, dx = it.x - S.x, dy = it.y - (S.y + 0.9);
      if (Math.abs(dz) < 0.9 && Math.abs(dx) < 1.0 && Math.abs(dy) < 1.3) collect(it);
    }
  }
}
function collect(it) {
  if (it.taken) return; it.taken = true;
  if (it.kind === 'coin') {
    S.coins++; S.combo++; S._lastCoinT = S.t; sfx('coin', { combo: S.combo });
  } else if (it.kind === 'power') {
    const k = it.power; S.power[k] = POWER_DUR[k] || 10; sfx('power'); if (k === 'board') sfx('boardOn');
    const names = { magnet: 'МАГНИТ!', jump: 'СУПЕРПРЫЖОК!', x2: 'ОЧКИ ×2!', board: 'СКЕЙТ!' };
    call(G.UI, 'toast', names[k] || k);
  }
  it.obj.visible = false;
}
function stumble(side) {
  const recent = S.t - S.stumbleT < 7;
  S.stumbleT = S.t; S.shake = 0.18; sfx('stumble');
  try { navigator.vibrate && navigator.vibrate(30); } catch (e) {}
  if (recent && S.power.board <= 0 && S.invuln <= 0) { gameOver('caught'); return; }
  S.chaseTarget = 3.0; sfx('whistle');
}

/* ---------- update ---------- */
let coinSpin = 0;
function update(dt) {
  S.t += dt; S.stateT += dt;
  call(OB, 'update', dt);
  coinSpin += dt * 3.5;

  if (S.mode === 'play') {
    if (AUTO) autopilot();
    S.speed = 13 + 17 * (1 - Math.exp(-S.dist / 2600));
    call(G.Audio, 'setIntensity', Math.min(1, (S.speed - 13) / 17));
    // power timers
    for (const k in S.power) if (S.power[k] > 0) {
      S.power[k] -= dt;
      if (S.power[k] <= 0) { S.power[k] = 0; sfx('powerEnd'); call(G.UI, 'power', k, null); }
      else call(G.UI, 'power', k, S.power[k] / POWER_DUR[k]);
    }
    S.invuln = Math.max(0, S.invuln - dt);

    // substeps
    const total = S.speed * dt; const n = Math.max(1, Math.ceil(total / 0.3)); const h = dt / n;
    for (let i = 0; i < n && S.mode === 'play'; i++) step(h);

    S.dist += S.speed * dt;
    S.score += S.speed * dt * (S.power.x2 > 0 ? 2 : 1) * 0.5;
    if (S.combo && S.t - (S._lastCoinT || 0) > 0.7) S.combo = 0;
    // chase
    if (S.t - S.stumbleT > 6) S.chaseTarget = 9;
    if (S.t < 2.5) S.chaseTarget = 3.4; else if (S.t < 4) S.chaseTarget = 9;
    S.chaseDist += (S.chaseTarget - S.chaseDist) * Math.min(1, dt * 1.2);

    // spawn & despawn
    while (spawnZ > -170) spawnPattern();
    const zh = G.World && (G.World.zoneHere || G.World.zone);
    if (zh && zh !== S.lastZone) {
      if (S.lastZone && S.t > 3) call(G.UI, 'toast', ({ yards: 'ДВОРЫ', garages: 'ГАРАЖИ', market: 'РЫНОК', railway: 'ЖЕЛЕЗКА' })[zh] || zh);
      S.lastZone = zh;
    }
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.z > 14) { despawn(it); items.splice(i, 1); }
    }
    call(G.UI, 'hud', { score: Math.floor(S.score), coins: S.coins, mult: S.power.x2 > 0 ? 2 : 1, dist: Math.floor(S.dist) });
  } else if (S.mode === 'over') {
    S.overT += dt;
    S.chaseDist += (0.7 - S.chaseDist) * Math.min(1, dt * 3);
    const slow = Math.max(0, S.speed * (1 - S.overT * 2));
    for (const it of items) { it.z += slow * dt; it.obj.position.z = it.z; }
    if (S.heroState === 'fall' && S.overT > 0.6) { S.heroState = 'caught'; S.stateT = 0; }
  }

  // world scroll
  const ws = S.mode === 'play' ? S.speed : S.mode === 'over' ? Math.max(0, S.speed * (1 - S.overT * 2)) : S.mode === 'menu' ? 0 : 0;
  call(G.World, 'update', dt, ws, S.dist);

  // pickups visuals
  for (const it of items) if (it.kind !== 'ob' && it.obj.userData.spin) it.obj.rotation.y = coinSpin + it.z * 0.15;

  // hero
  hero.root.position.set(S.x, S.y, 0);
  let hs = S.heroState;
  if (S.mode === 'play') {
    hs = S.power.board > 0 && S.onGround && !S.rolling ? 'board' : !S.onGround ? 'jump' : S.rolling > 0 ? 'roll' : 'run';
    if (hs !== S.heroState) { S.heroState = hs; S.stateT = 0; }
  }
  if (S.mode === 'menu') hs = 'idle';
  const lean = (LANES[S.lane + 1] - S.x) / 2.4;
  S.lean += (lean - S.lean) * Math.min(1, dt * 10);
  call(hero, 'update', dt, hs, { speed: S.speed / 13, t: S.stateT, airT: S.airT, lean: -S.lean, vy: S.vy });
  hero.root.visible = !(S.invuln > 0 && Math.floor(S.t * 12) % 2);

  // chaser
  let cs = 'run';
  if (S.mode === 'menu') cs = 'idle';
  if (S.mode === 'over') cs = S.overT < 1.2 ? 'grab' : 'stop';
  const cz = S.mode === 'menu' ? 3.2 : S.chaseDist;
  chaser.root.position.set(chaser.root.position.x + (S.x - chaser.root.position.x) * Math.min(1, dt * 4), 0, cz);
  chaser.root.visible = S.mode === 'menu' || cz < 7.5;
  if (S.mode === 'menu') chaser.root.position.set(-3.2, 0, -2.2);
  call(chaser, 'update', dt, cs, { speed: S.speed / 13, t: S.overT, lean: 0 });

  // camera
  const tx = S.x * 0.75, ty = 3.7 + S.y * 0.55, tz = 7.2;
  camera.position.x += (tx - camera.position.x) * Math.min(1, dt * 6);
  camera.position.y += (ty - camera.position.y) * Math.min(1, dt * 4);
  camera.position.z = tz;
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
    if (it.kind === 'ob' && it.moveSpeed && !it.warned && it.z > -70) { it.warned = true; sfx(it.type && /train|elektr|tram/.test(it.type) ? 'train' : 'click'); }
    if (it.kind === 'ob' && it.type === 'dogs' && !it.barked && it.z > -25) { it.barked = true; sfx('dog'); }
    // magnet
    if (S.power.magnet > 0 && it.kind === 'coin' && !it.taken && it.z > -14 && it.z < 2) {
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
  // vertical
  const sup = supportHeight(S.x, S.y);
  if (S.onGround) {
    if (S.y - sup > 0.05) { S.onGround = false; S.vy = 0; }
    else S.y = sup;
  }
  if (!S.onGround) {
    S.airT += h;
    S.vy -= GRAV * h * (S.vy < 0 ? 1.25 : 1);
    S.y += S.vy * h;
    const sup2 = supportHeight(S.x, Math.max(S.y, S.y - S.vy * h));
    if (S.y <= sup2 && S.vy <= 0) {
      S.y = sup2; S.vy = 0; S.onGround = true; sfx('land');
      if (S.queuedJump > 0) { S.queuedJump = 0; jump(); }
    }
  }
  S.queuedJump = Math.max(0, S.queuedJump - h);
  if (S.rolling > 0) S.rolling = Math.max(0, S.rolling - h);
  collide();
}

/* ---------- loop ---------- */
let last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (dt > 1 / 20) dt = 1 / 20;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  if (S.mode !== 'paused') update(dt);
  renderer.render(scene, camera);
}
G.debug = () => ({ fps: Math.round(fps), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, items: items.length,
  deaths: G.deaths || [], mode: S.mode, dist: Math.round(S.dist), score: Math.floor(S.score), coins: S.coins, speed: +S.speed.toFixed(1), zone: G.World && G.World.zone, reason: S.reason });
G.state = S;

/* ---------- UI wiring ---------- */
const handlers = {
  onStart: startRun, onRestart: startRun, onPause: pause, onResume: resume, onMenu: toMenu,
  onToggleMusic(v) { save.music = v == null ? !save.music : !!v; store.set('music', save.music); call(G.Audio, 'setMusic', save.music); return save.music; },
  onToggleSfx(v) { save.sfx = v == null ? !save.sfx : !!v; store.set('sfx', save.sfx); call(G.Audio, 'setSfx', save.sfx); return save.sfx; }
};
let uiOK = false;
if (G.UI && G.UI.init) { try { G.UI.init(handlers); uiOK = true; } catch (e) { console.error('UI.init', e); } }
if (!uiOK) {
  // minimal fallback: tap to start
  canvas.addEventListener('click', () => { if (S.mode === 'menu' || (S.mode === 'over' && S.overT > 1.5)) startRun(); });
}
call(G.Audio, 'init');
call(G.Audio, 'setMusic', save.music); call(G.Audio, 'setSfx', save.sfx);
toMenu();
if (AUTO) setTimeout(startRun, 300);
requestAnimationFrame(frame);
})();
