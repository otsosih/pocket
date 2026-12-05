/* ДВОРЫ — FX: pooled particles, speed feel (FOV kick, speed lines, micro-shake) and interactive ambient props
   (pigeon/crow flocks, kickable junk, puddles, babushka with speech bubbles, stray dog, cat, Lada with alarm, carpet beater).
   G.FX.init({scene, camera, renderer}); G.FX.update(dt). Listens to bus events. Zero per-frame allocations in hot paths. */
window.G = window.G || {};
(function () {
'use strict';
const G = window.G;
if (typeof THREE === 'undefined') return;
const T = THREE;
const LANES = [-2.4, 0, 2.4];
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[(Math.random() * a.length) | 0];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function sfx(n, o) { try { if (G.Audio && G.Audio.sfx) G.Audio.sfx(n, o); } catch (e) { } }
function emitBus(n, d) { try { if (G.emit) G.emit(n, d); } catch (e) { } }
const now = () => (window.performance ? performance.now() : Date.now());

const FX = G.FX = G.FX || {};
let scene = null, camera = null, renderer = null, inited = false;

/* ============================== PARTICLES ============================== */
const PVS = [
  'attribute float psize; attribute float palpha; attribute vec3 pcol; attribute float pshape;',
  'uniform float uScale; varying vec3 vC; varying float vA; varying float vS;',
  'void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; float d = -mv.z;',
  ' vA = palpha * clamp((150.0 - d) / 70.0, 0.0, 1.0) * smoothstep(0.35, 1.8, d); vC = pcol; vS = pshape;',
  ' gl_PointSize = (vA <= 0.002 || psize <= 0.0) ? 0.0 : clamp(psize * uScale / max(d, 0.1), 1.0, 110.0); }'
].join('\n');
const PFS = [
  'varying vec3 vC; varying float vA; varying float vS;',
  'void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float a;',
  ' if (vS < 0.5) { a = 1.0 - smoothstep(0.1, 1.0, length(p)); }',
  ' else if (vS < 1.5) { a = step(abs(p.x) * 1.5 + abs(p.y), 0.95); }',
  ' else { float c = max(1.0 - abs(p.x) * 7.0, 0.0) * (1.0 - abs(p.y)) + max(1.0 - abs(p.y) * 7.0, 0.0) * (1.0 - abs(p.x));',
  '        a = clamp(c + 1.0 - smoothstep(0.0, 0.42, length(p)), 0.0, 1.0); }',
  ' a *= vA; if (a < 0.01) discard; gl_FragColor = vec4(vC, a); }'
].join('\n');
const SOFT = 0, CHUNK = 1, STAR = 2;
const F_BOUNCE = 1, F_FLUTTER = 2, F_NOSCROLL = 4;

function PSys(n, additive) {
  this.n = n; this.next = 0; this.alive = 0;
  this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
  this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.shape = new Float32Array(n);
  this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
  this.s0 = new Float32Array(n); this.s1 = new Float32Array(n); this.a0 = new Float32Array(n);
  this.grav = new Float32Array(n); this.drag = new Float32Array(n); this.flags = new Uint8Array(n); this.ph = new Float32Array(n);
  const g = new T.BufferGeometry();
  this.aPos = new T.BufferAttribute(this.pos, 3); this.aCol = new T.BufferAttribute(this.col, 3);
  this.aSize = new T.BufferAttribute(this.size, 1); this.aAlpha = new T.BufferAttribute(this.alpha, 1); this.aShape = new T.BufferAttribute(this.shape, 1);
  for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha, this.aShape]) a.setUsage(T.DynamicDrawUsage);
  g.setAttribute('position', this.aPos); g.setAttribute('pcol', this.aCol); g.setAttribute('psize', this.aSize);
  g.setAttribute('palpha', this.aAlpha); g.setAttribute('pshape', this.aShape);
  g.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);
  this.mat = new T.ShaderMaterial({
    uniforms: { uScale: { value: 400 } }, vertexShader: PVS, fragmentShader: PFS,
    transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending
  });
  this.points = new T.Points(g, this.mat);
  this.points.frustumCulled = false; this.points.renderOrder = additive ? 6 : 5;
}
PSys.prototype.emit = function (x, y, z, vx, vy, vz, life, s0, s1, c, a0, grav, drag, shape, flags) {
  const i = this.next; this.next = (i + 1) % this.n;
  const i3 = i * 3;
  if (this.life[i] <= 0) this.alive++;
  this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
  this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
  this.col[i3] = c[0]; this.col[i3 + 1] = c[1]; this.col[i3 + 2] = c[2];
  this.life[i] = life; this.max[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a0;
  this.size[i] = s0; this.alpha[i] = a0; this.shape[i] = shape;
  this.grav[i] = grav; this.drag[i] = drag; this.flags[i] = flags | 0; this.ph[i] = Math.random() * 6.28;
};
PSys.prototype.update = function (dt, scroll, t) {
  if (this.alive <= 0) return;
  const P = this.pos, V = this.vel, L = this.life;
  let alive = 0;
  for (let i = 0; i < this.n; i++) {
    if (L[i] <= 0) continue;
    L[i] -= dt;
    if (L[i] <= 0) { L[i] = 0; this.alpha[i] = 0; this.size[i] = 0; continue; }
    alive++;
    const i3 = i * 3, f = this.flags[i];
    const k = 1 - Math.min(1, this.drag[i] * dt);
    V[i3] *= k; V[i3 + 1] = V[i3 + 1] * k - this.grav[i] * dt; V[i3 + 2] *= k;
    if (f & F_FLUTTER) { const ph = this.ph[i] + t * 5; V[i3] += Math.sin(ph) * 6 * dt; V[i3 + 2] += Math.cos(ph * 0.7) * 3 * dt; }
    P[i3] += V[i3] * dt; P[i3 + 1] += V[i3 + 1] * dt; P[i3 + 2] += V[i3 + 2] * dt + ((f & F_NOSCROLL) ? 0 : scroll * dt);
    if (P[i3 + 1] < 0.02) {
      P[i3 + 1] = 0.02;
      if (f & F_BOUNCE) { V[i3 + 1] = -V[i3 + 1] * 0.35; V[i3] *= 0.6; V[i3 + 2] *= 0.6; } else { V[i3 + 1] = 0; V[i3] *= 0.8; V[i3 + 2] *= 0.8; }
    }
    const u = L[i] / this.max[i]; // 1 → 0
    this.size[i] = this.s1[i] + (this.s0[i] - this.s1[i]) * u;
    this.alpha[i] = this.a0[i] * (u < 0.35 ? u / 0.35 : 1);
  }
  this.alive = alive;
  this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = this.aShape.needsUpdate = true;
};
PSys.prototype.clear = function () {
  this.life.fill(0); this.alpha.fill(0); this.size.fill(0); this.alive = 0;
  this.aAlpha.needsUpdate = this.aSize.needsUpdate = true;
};

let PA = null, PN = null; // additive / normal systems
const COL = {
  gold: [1, 0.86, 0.38], white: [1, 0.97, 0.88], spark: [1, 0.72, 0.25], sparkW: [1, 0.93, 0.6], red: [1, 0.32, 0.22],
  green: [0.45, 1, 0.45], blue: [0.5, 0.7, 1], dust: [0.6, 0.57, 0.52], dustL: [0.72, 0.69, 0.63], mud: [0.36, 0.33, 0.29],
  water: [0.55, 0.64, 0.72], waterL: [0.78, 0.84, 0.9], smoke: [0.55, 0.55, 0.58], debris1: [0.42, 0.38, 0.33], debris2: [0.62, 0.36, 0.22],
  carpet: [0.66, 0.6, 0.5]
};
const LEAF = [[0.79, 0.64, 0.36], [0.72, 0.38, 0.18], [0.54, 0.29, 0.16], [0.85, 0.71, 0.23], [0.6, 0.48, 0.2]];
const FIRE = [[1, 0.35, 0.25], [0.4, 1, 0.5], [1, 0.85, 0.3], [0.5, 0.7, 1], [1, 0.5, 0.9]];

function burstDust(x, y, z, n, power, col) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, sp = rnd(0.8, 2.4) * power;
    PN.emit(x + Math.cos(a) * 0.2, y + 0.06, z + Math.sin(a) * 0.2, Math.cos(a) * sp, rnd(0.3, 1.2) * power, Math.sin(a) * sp,
      rnd(0.45, 0.8), rnd(0.18, 0.3), rnd(0.6, 1.0) * Math.min(1.6, power), col || (i & 1 ? COL.dust : COL.dustL), 0.55, -0.4, 3.0, SOFT, 0);
  }
}
function burstLeaves(x, y, z, n, up) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, sp = rnd(0.6, 2.2);
    PN.emit(x + rnd(-0.4, 0.4), y + 0.08, z + rnd(-0.3, 0.3), Math.cos(a) * sp, rnd(1.2, 3.2) * (up || 1), Math.sin(a) * sp - 1,
      rnd(1.0, 1.8), 0.11, 0.09, LEAF[(Math.random() * LEAF.length) | 0], 1, 3.2, 1.6, CHUNK, F_FLUTTER);
  }
}
function sparkle(x, y, z) {
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * 6.283, b = rnd(-1, 1), sp = rnd(1.5, 3.5);
    PA.emit(x, y, z, Math.cos(a) * sp, b * sp + 1, Math.sin(a) * sp * 0.6, rnd(0.25, 0.45), rnd(0.18, 0.28), 0.02, i % 3 ? COL.gold : COL.white, 1, 2, 2.5, STAR, F_NOSCROLL);
  }
  PA.emit(x, y, z, 0, 0, 0, 0.22, 0.25, 0.9, COL.gold, 0.7, 0, 0, SOFT, F_NOSCROLL);
}
function splash(x, z, power) {
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * 6.283, sp = rnd(0.8, 2.6) * power;
    PN.emit(x + Math.cos(a) * 0.3, 0.06, z + Math.sin(a) * 0.3, Math.cos(a) * sp, rnd(2.5, 5) * power, Math.sin(a) * sp,
      rnd(0.5, 0.8), rnd(0.07, 0.12), 0.05, i & 1 ? COL.water : COL.waterL, 0.85, 14, 0.4, SOFT, 0);
  }
  for (let i = 0; i < 4; i++) PN.emit(x + rnd(-0.3, 0.3), 0.05, z + rnd(-0.3, 0.3), 0, 0.2, 0, 0.6, 0.3, 1.1, COL.waterL, 0.35, 0, 1, SOFT, 0);
}
function sparks(x, y, z, n) {
  for (let i = 0; i < n; i++) {
    PA.emit(x + rnd(-0.25, 0.25), y + 0.05, z + rnd(-0.2, 0.3), rnd(-2.5, 2.5), rnd(1, 4), rnd(2, 7),
      rnd(0.18, 0.38), rnd(0.06, 0.1), 0.02, i & 1 ? COL.spark : COL.sparkW, 1, 12, 0.5, SOFT, F_BOUNCE);
  }
}
function debris(x, y, z) {
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * 6.283, sp = rnd(1.5, 5);
    PN.emit(x, y + rnd(0.3, 1.4), z - 0.3, Math.cos(a) * sp, rnd(2, 7), Math.sin(a) * sp - 2, rnd(0.8, 1.3), rnd(0.1, 0.2), 0.08,
      i % 3 ? COL.debris1 : COL.debris2, 1, 16, 0.6, CHUNK, F_BOUNCE);
  }
  burstDust(x, y, z, 14, 1.8);
  sparks(x, y + 0.8, z, 10);
  for (let i = 0; i < 10; i++) { const a = Math.random() * 6.283; PA.emit(x, y + 1, z, Math.cos(a) * 4, Math.sin(a) * 4, -1, 0.25, 0.15, 0.02, COL.white, 1, 0, 3, STAR, 0); }
}
function fireworkTrail(x, y, z, dt) {
  const n = Math.max(2, Math.round(dt * 120));
  for (let i = 0; i < n; i++) {
    const c = FIRE[(Math.random() * FIRE.length) | 0];
    PA.emit(x + rnd(-0.15, 0.15), y + rnd(0.2, 0.6), z + 0.3, rnd(-1.5, 1.5), rnd(-2.5, -0.5), rnd(0, 2), rnd(0.4, 0.8), rnd(0.16, 0.28), 0.03, c, 1, 4, 1, STAR, 0);
  }
  if (Math.random() < dt * 30) PN.emit(x, y + 0.3, z + 0.4, rnd(-0.5, 0.5), rnd(-1, 0), 0, 1.2, 0.3, 1.3, COL.smoke, 0.35, -0.3, 1, SOFT, 0);
}

/* ============================== SPEED LINES ============================== */
const NL = 12;
let lines = null;
function buildLines() {
  const g = new T.BufferGeometry();
  const pos = new Float32Array(NL * 4 * 3), col = new Float32Array(NL * 4 * 3), idx = [];
  for (let i = 0; i < NL; i++) { const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  g.setIndex(idx);
  const aP = new T.BufferAttribute(pos, 3), aC = new T.BufferAttribute(col, 3);
  aP.setUsage(T.DynamicDrawUsage); aC.setUsage(T.DynamicDrawUsage);
  g.setAttribute('position', aP); g.setAttribute('color', aC);
  const m = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending, fog: false, side: T.DoubleSide });
  const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false;
  const L = { mesh, aP, aC, pos, col, ang: new Float32Array(NL), rad: new Float32Array(NL), d: new Float32Array(NL), len: new Float32Array(NL), w: new Float32Array(NL), k: new Float32Array(NL) };
  for (let i = 0; i < NL; i++) respawnLine(L, i, true);
  return L;
}
function respawnLine(L, i, initial) {
  const side = Math.random() < 0.5 ? 0 : Math.PI;
  L.ang[i] = side + rnd(-0.9, 0.9);
  L.rad[i] = rnd(0.95, 1.25);
  L.d[i] = initial ? rnd(1, 14) : rnd(10, 16);
  L.len[i] = rnd(2, 4.5); L.w[i] = rnd(0.006, 0.012); L.k[i] = rnd(0.5, 1);
}
function updateLines(dt, inten, speed) {
  const L = lines; if (!L) return;
  L.mesh.visible = inten > 0.01;
  if (!L.mesh.visible) return;
  const tf = Math.tan(camera.fov * Math.PI / 360), asp = camera.aspect || 0.5;
  for (let i = 0; i < NL; i++) {
    L.d[i] -= speed * 2.2 * dt;
    if (L.d[i] < 0.4) respawnLine(L, i, false);
    const d0 = L.d[i], d1 = d0 + L.len[i];
    const ref = 3.2, ca = Math.cos(L.ang[i]), sa = Math.sin(L.ang[i]);
    const x = ca * ref * tf * asp * L.rad[i], y = sa * ref * tf * L.rad[i] * 0.85;
    const nx = -sa * L.w[i], ny = ca * L.w[i];
    const b = i * 12, P = L.pos, C = L.col;
    P[b] = x - nx; P[b + 1] = y - ny; P[b + 2] = -d0;
    P[b + 3] = x + nx; P[b + 4] = y + ny; P[b + 5] = -d0;
    P[b + 6] = x + nx; P[b + 7] = y + ny; P[b + 8] = -d1;
    P[b + 9] = x - nx; P[b + 10] = y - ny; P[b + 11] = -d1;
    const fade = clamp((d0 - 0.4) / 1.5, 0, 1) * clamp((16 - d0) / 3, 0, 1);
    const a = inten * L.k[i] * fade * 0.3;
    C[b] = C[b + 1] = C[b + 2] = a; C[b + 3] = C[b + 4] = C[b + 5] = a;
    C[b + 6] = C[b + 7] = C[b + 8] = 0; C[b + 9] = C[b + 10] = C[b + 11] = 0;
  }
  L.aP.needsUpdate = true; L.aC.needsUpdate = true;
  L.mesh.position.copy(camera.position); L.mesh.quaternion.copy(camera.quaternion);
}

/* ============================== GEOMETRY HELPERS ============================== */
const _c = new T.Color();
let SRGB = true;
function linc(hex) { _c.setHex(hex); if (SRGB) _c.convertSRGBToLinear(); return [_c.r, _c.g, _c.b]; }
function GB() { this.parts = []; }
GB.prototype.add = function (geo, x, y, z, col, rx, ry, rz, sx, sy, sz) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  const m = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)), new T.Vector3(sx || 1, sy || 1, sz || 1));
  g.applyMatrix4(m);
  const n = g.attributes.position.count, c = new Float32Array(n * 3);
  const cols = Array.isArray(col) ? col : null, lc = cols ? null : linc(col);
  for (let i = 0; i < n; i++) {
    const cc = cols ? linc(cols[Math.floor(i / 3) % cols.length]) : lc;
    c[i * 3] = cc[0]; c[i * 3 + 1] = cc[1]; c[i * 3 + 2] = cc[2];
  }
  g.setAttribute('color', new T.BufferAttribute(c, 3));
  this.parts.push(g); return this;
};
GB.prototype.box = function (w, h, d, x, y, z, col, rx, ry, rz) { return this.add(new T.BoxGeometry(w, h, d), x, y, z, col, rx, ry, rz); };
GB.prototype.cyl = function (rt, rb, h, seg, x, y, z, col, rx, ry, rz) { return this.add(new T.CylinderGeometry(rt, rb, h, seg), x, y, z, col, rx, ry, rz); };
GB.prototype.ball = function (r, x, y, z, col, sx, sy, sz) { return this.add(new T.IcosahedronGeometry(r, 0), x, y, z, col, 0, 0, 0, sx, sy, sz); };
GB.prototype.done = function () {
  let n = 0; for (const g of this.parts) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0;
  for (const g of this.parts) {
    P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count; g.dispose();
  }
  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.BufferAttribute(P, 3)); out.setAttribute('normal', new T.BufferAttribute(N, 3)); out.setAttribute('color', new T.BufferAttribute(C, 3));
  out.computeBoundingSphere();
  return out;
};

/* ============================== SPEECH BUBBLES ============================== */
const PHRASES = {
  baba: ['Хулиган!', 'Куда несёшься?!', 'Вот я твоей матери скажу!', 'Ноги вытирай!', 'Наркоман!', 'Милицию вызову!', 'Ишь, разбегался!'],
  dog: ['ГАВ! ГАВ!', 'РРР-ГАВ!'], cat: ['Ш-Ш-Ш!'], alarm: ['ВИУ-ВИУ-ВИУ!'], carpet: ['Чего встал?!', 'Пыль глотай!']
};
const bubbleTex = {};
function makeBubbleTex(text) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  g.font = 'bold 30px "Arial Black", Impact, sans-serif';
  // wrap
  const words = text.split(' '), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > 210 && cur) { lines.push(cur); cur = w; } else cur = t; }
  lines.push(cur);
  const fs = lines.length > 2 ? 24 : 30;
  g.font = 'bold ' + fs + 'px "Arial Black", Impact, sans-serif';
  // bubble
  g.fillStyle = '#fbf6e8'; g.strokeStyle = '#1d1c1a'; g.lineWidth = 5;
  const x0 = 8, y0 = 6, x1 = 248, y1 = 96, r = 22;
  g.beginPath(); g.moveTo(x0 + r, y0); g.lineTo(x1 - r, y0); g.quadraticCurveTo(x1, y0, x1, y0 + r); g.lineTo(x1, y1 - r); g.quadraticCurveTo(x1, y1, x1 - r, y1);
  g.lineTo(120, y1); g.lineTo(92, 124); g.lineTo(96, y1); g.lineTo(x0 + r, y1); g.quadraticCurveTo(x0, y1, x0, y1 - r); g.lineTo(x0, y0 + r); g.quadraticCurveTo(x0, y0, x0 + r, y0);
  g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#b8352e'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lh = fs * 1.05, cy = (y0 + y1) / 2 - (lines.length - 1) * lh / 2;
  for (let i = 0; i < lines.length; i++) g.fillText(lines[i], 128, cy + i * lh);
  const t = new T.CanvasTexture(cv); t.minFilter = T.LinearFilter; t.generateMipmaps = false;
  if (SRGB) t.encoding = T.sRGBEncoding;
  return t;
}
const bubbles = [];
function buildBubbles() {
  for (const k in PHRASES) for (const p of PHRASES[k]) bubbleTex[p] = makeBubbleTex(p);
  for (let i = 0; i < 3; i++) {
    const m = new T.SpriteMaterial({ map: bubbleTex['Хулиган!'], transparent: true, depthWrite: false, fog: false });
    const s = new T.Sprite(m); s.visible = false; s.renderOrder = 15; s.center.set(0.5, 0.02);
    scene.add(s);
    bubbles.push({ s, m, owner: null, t: 0, dur: 0, ox: 0, oy: 0, w: 2.6 });
  }
}
function say(owner, list, ox, oy, dur, w) {
  let b = null;
  for (const x of bubbles) if (x.owner === owner) { b = x; break; }
  if (!b) for (const x of bubbles) if (!x.owner) { b = x; break; }
  if (!b) { b = bubbles[0]; for (const x of bubbles) if (x.t > b.t) b = x; }
  b.owner = owner; b.t = 0; b.dur = dur || 2.2; b.ox = ox; b.oy = oy; b.w = w || 2.6;
  b.m.map = bubbleTex[pick(list)]; b.m.opacity = 1; b.s.visible = true;
}
function updateBubbles(dt) {
  for (const b of bubbles) {
    if (!b.owner) continue;
    b.t += dt;
    const o = b.owner;
    if (!o.active || b.t > b.dur) { b.owner = null; b.s.visible = false; continue; }
    const pop = b.t < 0.18 ? 0.5 + b.t / 0.18 * 0.7 : b.t < 0.3 ? 1.2 - (b.t - 0.18) / 0.12 * 0.2 : 1;
    b.s.scale.set(b.w * pop, b.w * 0.5 * pop, 1);
    // keep the bubble inside the view horizontally
    const z = o.root.position.z, depth = Math.max(2, camera.position.z - z);
    const half = depth * Math.tan(camera.fov * Math.PI / 360) * (camera.aspect || 0.5), hw = b.w * pop * 0.5 + 0.15;
    const x = clamp(o.root.position.x + b.ox, camera.position.x - half + hw, camera.position.x + half - hw);
    b.s.position.set(x, o.root.position.y + b.oy, z);
    b.m.opacity = b.t > b.dur - 0.3 ? (b.dur - b.t) / 0.3 : 1;
  }
}

/* ============================== PROPS ============================== */
let matV, matVD, puddleMat, dogMat, ladaMat, blinkMat;
const props = [];        // every pooled prop
const pools = {};        // type -> [prop]
const MAX_ALIVE = 12;
let aliveCount = 0;

// birds (instanced, shared by all flocks)
const NB = 40, FLOCK_SLOTS = 5, PER_FLOCK = 8;
let birdBody = null, birdWing = null;
const bird = {
  x: new Float32Array(NB), y: new Float32Array(NB), z: new Float32Array(NB), vx: new Float32Array(NB), vy: new Float32Array(NB), vz: new Float32Array(NB),
  yaw: new Float32Array(NB), ph: new Float32Array(NB), on: new Uint8Array(NB), fly: new Uint8Array(NB), sc: new Float32Array(NB), dirty: false
};
const dummy = new T.Object3D();
const ZERO_M = new T.Matrix4().makeScale(0, 0, 0);

function mkProp(type, root, extra) {
  const p = Object.assign({ type, root, active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, kicked: false, settled: false, t: 0,
    state: 0, kickT: -9, side: 1, r: 0.3, h: 0.4, rest: 0.2, bounce: 0.3, fired: false, timer: 0 }, extra || {});
  root.visible = false; root.matrixAutoUpdate = true;
  scene.add(root);
  props.push(p); (pools[type] = pools[type] || []).push(p);
  return p;
}
function meshOf(geo, mat) { const m = new T.Mesh(geo, mat); m.castShadow = false; m.receiveShadow = false; return m; }

function buildProps() {
  matV = new T.MeshLambertMaterial({ vertexColors: true });
  matVD = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
  // --- cardboard box
  const gBox = new GB().box(0.62, 0.44, 0.5, 0, 0, 0, 0xa67c4e).box(0.63, 0.05, 0.12, 0, 0.2, 0, 0xc9b48a).box(0.2, 0.12, 0.01, 0.1, 0.02, 0.252, 0x5a4636).done();
  for (let i = 0; i < 3; i++) mkProp('box', meshOf(gBox, matV), { r: 0.32, h: 0.44, rest: 0.22, bounce: 0.25, snd: 'box' });
  // --- tin can (on side-able) -> a little stack of 1
  const gCan = new GB().cyl(0.085, 0.085, 0.22, 8, 0, 0, 0, [0xb8352e, 0xb8352e, 0xd8d0c0]).cyl(0.07, 0.085, 0.03, 8, 0, 0.125, 0, 0x9a9a9a).done();
  for (let i = 0; i < 3; i++) mkProp('can', meshOf(gCan, matV), { r: 0.15, h: 0.25, rest: 0.11, bounce: 0.45, snd: 'can' });
  // --- plastic bottle
  const gBot = new GB().cyl(0.09, 0.09, 0.26, 7, 0, 0, 0, 0x8fb8c8).cyl(0.035, 0.09, 0.1, 7, 0, 0.18, 0, 0x8fb8c8).cyl(0.03, 0.03, 0.05, 6, 0, 0.25, 0, 0x2f5d8a)
    .cyl(0.092, 0.092, 0.08, 7, 0, 0.0, 0, 0xd9b53a).done();
  for (let i = 0; i < 2; i++) mkProp('bottle', meshOf(gBot, matV), { r: 0.15, h: 0.3, rest: 0.13, bounce: 0.4, snd: 'bottle' });
  // --- newspaper
  const gNews = new GB().box(0.56, 0.02, 0.4, 0, 0, 0, 0xd8d2c0).box(0.48, 0.022, 0.05, 0, 0, -0.13, 0x3a3936).box(0.2, 0.022, 0.18, -0.13, 0, 0.06, 0x8a8780)
    .box(0.22, 0.022, 0.02, 0.13, 0, 0.0, 0x6e6d68).box(0.22, 0.022, 0.02, 0.13, 0, 0.06, 0x6e6d68).box(0.22, 0.022, 0.02, 0.13, 0, 0.12, 0x6e6d68).done();
  for (let i = 0; i < 2; i++) mkProp('news', meshOf(gNews, matVD), { r: 0.35, h: 0.1, rest: 0.02, bounce: 0, snd: 'box' });
  // --- football
  const ico = new T.IcosahedronGeometry(0.2, 1);
  const fc = []; for (let i = 0; i < 80; i++) fc.push(i % 5 === 0 ? 0x1d1c1a : 0xeeeae0);
  const gBall = new GB().add(ico, 0, 0, 0, fc).done();
  mkProp('ball', meshOf(gBall, matV), { r: 0.24, h: 0.4, rest: 0.2, bounce: 0.68, snd: 'ball' });
  // --- puddle
  puddleMat = new T.MeshLambertMaterial({ color: 0x1e242c, emissive: 0x1c2128, transparent: true, opacity: 0.88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
  const gPud = new T.CircleGeometry(1, 14); gPud.rotateX(-Math.PI / 2);
  for (let i = 0; i < 3; i++) { const m = meshOf(gPud, puddleMat); m.renderOrder = 1; mkProp('puddle', m, { r: 0.9 }); }
  // --- birds (instanced)
  const gBird = new GB().box(0.13, 0.11, 0.26, 0, 0.12, 0, 0xffffff).box(0.09, 0.09, 0.09, 0, 0.2, -0.13, 0xffffff).box(0.03, 0.025, 0.05, 0, 0.19, -0.19, 0x7a6a40)
    .box(0.1, 0.02, 0.12, 0, 0.13, 0.17, 0xd0d0d0).box(0.02, 0.07, 0.02, 0.03, 0.035, 0, 0xb04a3a).box(0.02, 0.07, 0.02, -0.03, 0.035, 0, 0xb04a3a).done();
  const gWing = new GB().box(0.26, 0.015, 0.14, 0.13, 0, 0.02, 0xc8c8c8).done();
  birdBody = new T.InstancedMesh(gBird, matV, NB); birdWing = new T.InstancedMesh(gWing, matVD, NB * 2);
  birdBody.instanceMatrix.setUsage(T.DynamicDrawUsage); birdWing.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const bc = new T.Color();
  for (let i = 0; i < NB; i++) {
    birdBody.setMatrixAt(i, ZERO_M); birdWing.setMatrixAt(i * 2, ZERO_M); birdWing.setMatrixAt(i * 2 + 1, ZERO_M);
    birdBody.setColorAt(i, bc.setRGB(1, 1, 1)); birdWing.setColorAt(i * 2, bc); birdWing.setColorAt(i * 2 + 1, bc);
  }
  birdBody.frustumCulled = birdWing.frustumCulled = false;
  scene.add(birdBody); scene.add(birdWing);
  for (let i = 0; i < FLOCK_SLOTS; i++) mkProp('flock', new T.Object3D(), { b0: i * PER_FLOCK, nb: 0, crow: false, wire: false });
  // --- babushka on a bench
  const coat = 0x4a4252, scarf = 0x8c3a3a, skin = 0xd9b79a;
  const gBaba = new GB()
    .box(1.7, 0.07, 0.42, 0, 0.45, 0, 0x7a5a3a).box(1.7, 0.3, 0.05, 0, 0.75, 0.22, 0x7a5a3a, -0.15).box(0.08, 0.45, 0.4, -0.75, 0.22, 0, 0x8a8780).box(0.08, 0.45, 0.4, 0.75, 0.22, 0, 0x8a8780)
    .box(0.46, 0.62, 0.32, 0.1, 0.8, 0.05, coat).box(0.44, 0.18, 0.42, 0.1, 0.55, -0.12, coat).box(0.36, 0.45, 0.14, 0.1, 0.25, -0.35, coat)
    .box(0.36, 0.08, 0.2, 0.1, 0.04, -0.4, 0x2a2622).ball(0.14, 0.1, 1.25, 0.02, skin).ball(0.165, 0.1, 1.29, 0.05, scarf, 1, 1.05, 1.1)
    .box(0.12, 0.1, 0.06, 0.1, 1.13, 0.0, scarf).box(0.14, 0.38, 0.12, -0.18, 0.86, 0.02, coat).box(0.3, 0.26, 0.16, -0.45, 0.6, 0, 0x2f5d8a)
    .box(0.03, 0.18, 0.03, -0.45, 0.8, 0, 0x2f5d8a).done();
  const gArm = new GB().box(0.12, 0.42, 0.12, 0, -0.18, 0, coat).ball(0.07, 0, -0.42, 0, skin).done();
  for (let i = 0; i < 1; i++) {
    const root = new T.Group(); root.add(meshOf(gBaba, matV));
    const arm = meshOf(gArm, matV); arm.position.set(0.38, 1.05, 0.02); root.add(arm);
    mkProp('baba', root, { arm });
  }
  // --- stray dog
  dogMat = new T.MeshLambertMaterial({ vertexColors: true, color: 0xffffff });
  const fur = 0xd8c3a0, dark = 0x2a2622;
  const gDog = new GB().box(0.24, 0.24, 0.6, 0, 0, 0, fur).box(0.2, 0.2, 0.22, 0, 0.12, -0.36, fur).box(0.11, 0.1, 0.14, 0, 0.08, -0.52, fur)
    .box(0.05, 0.05, 0.03, 0, 0.11, -0.6, dark).box(0.05, 0.09, 0.03, 0.07, 0.25, -0.33, fur, 0.3).box(0.05, 0.09, 0.03, -0.07, 0.25, -0.33, fur, 0.3)
    .box(0.05, 0.05, 0.3, 0, 0.1, 0.42, fur, -0.7).done();
  const gLegs = new GB().box(0.06, 0.32, 0.07, 0.08, -0.16, 0, fur).box(0.06, 0.32, 0.07, -0.08, -0.16, 0, fur).done();
  {
    const root = new T.Group(), body = meshOf(gDog, dogMat); body.position.y = 0.42; root.add(body);
    const fl = meshOf(gLegs, dogMat); fl.position.set(0, 0.36, -0.22); root.add(fl);
    const bl = meshOf(gLegs, dogMat); bl.position.set(0, 0.36, 0.22); root.add(bl);
    mkProp('dog', root, { body, fl, bl });
  }
  // --- cat (on garage roof)
  const cfur = 0x3a3632;
  const gCat = new GB().box(0.16, 0.16, 0.38, 0, 0.16, 0, cfur).box(0.15, 0.13, 0.13, 0, 0.27, -0.22, cfur).box(0.04, 0.06, 0.03, 0.045, 0.36, -0.22, cfur, 0, 0, 0.2)
    .box(0.04, 0.06, 0.03, -0.045, 0.36, -0.22, cfur, 0, 0, -0.2).box(0.03, 0.02, 0.01, 0.035, 0.28, -0.29, 0xd9b53a).box(0.03, 0.02, 0.01, -0.035, 0.28, -0.29, 0xd9b53a)
    .box(0.04, 0.12, 0.04, 0.05, 0.05, -0.13, cfur).box(0.04, 0.12, 0.04, -0.05, 0.05, -0.13, cfur).box(0.04, 0.12, 0.04, 0.05, 0.05, 0.14, cfur).box(0.04, 0.12, 0.04, -0.05, 0.05, 0.14, cfur).done();
  const gTail = new GB().box(0.035, 0.035, 0.32, 0, 0, 0.16, cfur).done();
  {
    const root = new T.Group(), body = meshOf(gCat, matV); root.add(body);
    const tail = meshOf(gTail, matV); tail.position.set(0, 0.2, 0.18); root.add(tail);
    mkProp('cat', root, { body, tail });
  }
  // --- parked Lada with alarm
  ladaMat = new T.MeshLambertMaterial({ vertexColors: true, color: 0xd8c9a0 });
  blinkMat = new T.MeshBasicMaterial({ color: 0x4a2a08 });
  const W = 0xffffff, glass = 0x202a36, rub = 0x1d1c1a, chrome = 0xa0a0a0;
  const gLadaB = new GB().box(1.6, 0.55, 4.1, 0, 0.58, 0, W).box(1.5, 0.08, 1.9, 0, 1.33, 0.15, W).box(1.56, 0.1, 1.2, 0, 0.9, -1.35, W).box(1.56, 0.1, 0.8, 0, 0.9, 1.6, W).done();
  const gLadaD = new GB().box(1.48, 0.45, 2.0, 0, 1.08, 0.15, glass).box(1.66, 0.1, 0.12, 0, 0.42, -2.08, chrome).box(1.66, 0.1, 0.12, 0, 0.42, 2.08, chrome)
    .box(0.9, 0.18, 0.04, 0, 0.66, -2.06, 0x3a3936).box(0.2, 0.14, 0.04, 0.6, 0.66, -2.06, 0xfff2c8).box(0.2, 0.14, 0.04, -0.6, 0.66, -2.06, 0xfff2c8)
    .box(0.3, 0.12, 0.04, 0.58, 0.68, 2.06, 0x9c2a22).box(0.3, 0.12, 0.04, -0.58, 0.68, 2.06, 0x9c2a22)
    .cyl(0.3, 0.3, 0.2, 10, 0.72, 0.3, -1.3, rub, 0, 0, Math.PI / 2).cyl(0.3, 0.3, 0.2, 10, -0.72, 0.3, -1.3, rub, 0, 0, Math.PI / 2)
    .cyl(0.3, 0.3, 0.2, 10, 0.72, 0.3, 1.3, rub, 0, 0, Math.PI / 2).cyl(0.3, 0.3, 0.2, 10, -0.72, 0.3, 1.3, rub, 0, 0, Math.PI / 2).done();
  const gBlink = new GB().box(0.16, 0.08, 0.05, 0.68, 0.52, -2.07, W).box(0.16, 0.08, 0.05, -0.68, 0.52, -2.07, W).box(0.16, 0.08, 0.05, 0.68, 0.52, 2.07, W).box(0.16, 0.08, 0.05, -0.68, 0.52, 2.07, W)
    .box(0.05, 0.06, 0.14, 0.81, 0.7, -1.7, W).box(0.05, 0.06, 0.14, -0.81, 0.7, -1.7, W).done();
  {
    const root = new T.Group(); root.add(meshOf(gLadaB, ladaMat)); root.add(meshOf(gLadaD, matV)); root.add(meshOf(gBlink, blinkMat));
    mkProp('lada', root, { alarm: 0 });
  }
  // --- carpet beater (yard rack + carpet + man with a beater)
  const pipe = 0xb8352e, jacket = 0x3b4a5a;
  const carpetCols = []; for (let i = 0; i < 12; i++) carpetCols.push([0x8a2a2a, 0x8a2a2a, 0xc9a45c, 0x2f4a6a][i % 4]);
  const gRack = new GB().box(0.07, 2.0, 0.07, 0, 1.0, -1.4, pipe).box(0.07, 2.0, 0.07, 0, 1.0, 1.4, pipe).box(0.06, 0.06, 2.9, 0, 1.95, 0, pipe).box(0.05, 0.05, 2.9, 0, 1.3, 0, pipe)
    .add(new T.BoxGeometry(0.04, 1.5, 2.2, 1, 4, 3), 0.04, 1.2, 0, carpetCols)
    .box(0.36, 0.6, 0.24, -0.75, 1.15, 0.2, jacket).box(0.32, 0.8, 0.2, -0.75, 0.4, 0.2, 0x2a2a30).ball(0.13, -0.75, 1.6, 0.2, skin).box(0.28, 0.08, 0.28, -0.75, 1.73, 0.2, 0x2a2a30)
    .box(0.1, 0.45, 0.1, -0.75, 1.15, 0.38, jacket).done();
  const gBeat = new GB().box(0.1, 0.42, 0.1, 0, -0.2, 0, jacket).box(0.03, 0.03, 0.55, 0, -0.42, -0.27, 0x7a5a3a).cyl(0.12, 0.12, 0.02, 8, 0, -0.42, -0.6, 0x7a5a3a, Math.PI / 2).done();
  {
    const root = new T.Group(); root.add(meshOf(gRack, matV));
    const arm = meshOf(gBeat, matV); arm.position.set(-0.75, 1.4, 0.02); root.add(arm);
    mkProp('carpet', root, { arm, beat: 0 });
  }
}

function setBird(i, sit) {
  const ph = bird.ph[i];
  if (!bird.on[i]) {
    birdBody.setMatrixAt(i, ZERO_M); birdWing.setMatrixAt(i * 2, ZERO_M); birdWing.setMatrixAt(i * 2 + 1, ZERO_M); return;
  }
  const s = bird.sc[i];
  const pitch = bird.fly[i] ? -0.25 : Math.max(0, Math.sin(ph)) * 0.6; // pecking
  dummy.position.set(bird.x[i], bird.y[i], bird.z[i]); dummy.rotation.set(pitch, bird.yaw[i], 0, 'YXZ'); dummy.scale.set(s, s, s);
  dummy.updateMatrix(); birdBody.setMatrixAt(i, dummy.matrix);
  const flap = bird.fly[i] ? Math.sin(ph) * 1.1 : -0.15;
  const ws = bird.fly[i] ? 1 : 0.5;
  const cy = Math.cos(bird.yaw[i]), sy = Math.sin(bird.yaw[i]);
  for (let k = 0; k < 2; k++) {
    const sgn = k ? -1 : 1, ox = 0.06 * sgn * s;
    dummy.position.set(bird.x[i] + ox * cy, bird.y[i] + 0.15 * s, bird.z[i] - ox * sy);
    dummy.rotation.set(0, bird.yaw[i], flap * sgn, 'YZX'); dummy.scale.set(sgn * s * ws, s, s);
    dummy.updateMatrix(); birdWing.setMatrixAt(i * 2 + k, dummy.matrix);
  }
}

/* --- spawn --- */
function getFree(type) { const a = pools[type]; if (!a) return null; for (const p of a) if (!p.active) return p; return null; }
function activate(p, x, y, z) {
  p.active = true; p.x = x; p.y = y; p.z = z; p.vx = p.vy = p.vz = 0; p.wx = p.wy = p.wz = 0; p.kicked = false; p.settled = false; p.t = 0; p.kickT = -9; p.state = 0; p.fired = false; p.timer = 0;
  p.root.position.set(x, y, z); p.root.rotation.set(0, 0, 0); p.root.scale.set(1, 1, 1); p.root.visible = true;
  aliveCount++;
}
function release(p) {
  if (!p.active) return;
  p.active = false; p.root.visible = false; aliveCount--;
  if (p.type === 'flock') { for (let i = p.b0; i < p.b0 + PER_FLOCK; i++) { bird.on[i] = 0; setBird(i); } bird.dirty = true; }
  if (p.type === 'lada') blinkMat.color.setHex(0x4a2a08);
}
const MOVER = /tram|train|elektr|car_|_car|moving|bus|babushka|dog|lada_drive|kvass_move/;
function laneFree(lane, z) {
  const items = G.items; if (!items) return true;
  const lx = LANES[lane + 1];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind !== 'ob') continue;
    if (it.lane !== lane && Math.abs((it.x != null ? it.x : 99) - lx) > 1.3) continue;
    if (it.moveSpeed || (it.type && MOVER.test(it.type))) { if (it.z < z + 12) return false; continue; }
    const len = it.len || 4;
    if (it.z + 5 > z - 1 && it.z - len - 5 < z + 1) return false;
  }
  return true;
}
function zoneAt(z) {
  const W = G.World; if (!W) return 'yards';
  try { if (W.zoneAt && W.traveled != null) return W.zoneAt(W.traveled - z); } catch (e) { }
  return W.zone || 'yards';
}
function pickLane(z) {
  const start = (Math.random() * 3) | 0;
  for (let k = 0; k < 3; k++) { const l = ((start + k) % 3) - 1; if (laneFree(l, z)) return l; }
  return null;
}
const KICK_TYPES = ['box', 'box', 'can', 'can', 'bottle', 'news', 'ball'];
function trySpawn(z, forceR, forceKick) {
  if (aliveCount >= MAX_ALIVE) return false;
  const zone = zoneAt(z);
  const rail = zone === 'railway', side = Math.random() < 0.5 ? -1 : 1;
  const r = forceR != null ? forceR : Math.random();
  let p = null;
  if (r < 0.36) { // kickable
    const type = forceKick || pick(KICK_TYPES); p = getFree(type); if (!p) return false;
    let x;
    if (Math.random() < 0.78 || rail) { const l = pickLane(z); if (l == null) return false; x = LANES[l + 1] + rnd(-0.5, 0.5); }
    else x = side * rnd(4.6, 5.6);
    activate(p, x, p.rest, z);
    if (type === 'can' || type === 'bottle') { if (Math.random() < 0.5) { p.root.rotation.z = Math.PI / 2; p.y = p.root.position.y = p.rest * 0.75; } }
    p.root.rotation.y = rnd(0, 6.28);
  } else if (r < 0.48) { // puddle
    if (rail) return false;
    p = getFree('puddle'); if (!p) return false;
    const l = pickLane(z); if (l == null) return false;
    activate(p, LANES[l + 1] + rnd(-0.3, 0.3), 0.025, z);
    p.root.scale.set(rnd(0.8, 1.2), 1, rnd(1.1, 1.8)); p.root.rotation.y = rnd(-0.3, 0.3);
  } else if (r < 0.64) { // flock
    p = getFree('flock'); if (!p) return false;
    const wire = !rail && Math.random() < 0.3;
    let cx, cy = 0;
    if (wire) { cx = side * 5.4; cy = zone === 'yards' || zone === 'market' ? 7.3 : 7.2; }
    else if (Math.random() < 0.65) { const l = pickLane(z); if (l == null) return false; cx = LANES[l + 1]; }
    else { if (rail) return false; cx = side * 5.0; }
    activate(p, cx, cy, z);
    p.crow = wire || Math.random() < 0.3; p.wire = wire;
    p.nb = wire ? ((rnd(3, 6)) | 0) : ((rnd(5, PER_FLOCK + 1)) | 0);
    const bc = new T.Color(); // spawn-time only
    for (let k = 0; k < PER_FLOCK; k++) {
      const i = p.b0 + k; bird.on[i] = k < p.nb ? 1 : 0; bird.fly[i] = 0;
      if (wire) { bird.x[i] = cx + rnd(-0.03, 0.03); bird.y[i] = cy; bird.z[i] = z - k * rnd(0.5, 0.9); bird.yaw[i] = side > 0 ? Math.PI / 2 : -Math.PI / 2; }
      else { const a = Math.random() * 6.28, rr = rnd(0, 1.1); bird.x[i] = cx + Math.cos(a) * rr; bird.y[i] = 0; bird.z[i] = z + Math.sin(a) * rr * 1.4; bird.yaw[i] = rnd(0, 6.28); }
      bird.ph[i] = rnd(0, 6.28); bird.sc[i] = p.crow ? rnd(1.25, 1.45) : rnd(1.05, 1.25);
      if (p.crow) bc.setRGB(0.09, 0.09, 0.1); else { const g = rnd(0.35, 0.55); bc.setRGB(g, g, g * 1.05); if (Math.random() < 0.2) bc.setRGB(0.55, 0.42, 0.33); if (Math.random() < 0.12) bc.setRGB(0.85, 0.85, 0.85); }
      birdBody.setColorAt(i, bc); birdWing.setColorAt(i * 2, bc); birdWing.setColorAt(i * 2 + 1, bc);
    }
    if (birdBody.instanceColor) birdBody.instanceColor.needsUpdate = true;
    if (birdWing.instanceColor) birdWing.instanceColor.needsUpdate = true;
  } else if (r < 0.73) { // babushka
    if (rail) return false;
    p = getFree('baba'); if (!p) return false;
    activate(p, side * 5.9, 0, z); p.side = side; p.root.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
  } else if (r < 0.81) { // dog
    if (rail) return false;
    p = getFree('dog'); if (!p) return false;
    activate(p, side * 5.2, 0, z); p.side = side;
    dogMat.color.setHex(pick([0xffffff, 0xd0a070, 0x5a5550, 0x9a7a5a]));
  } else if (r < 0.88) { // cat on garage roof
    if (zone !== 'garages') return false;
    p = getFree('cat'); if (!p) return false;
    activate(p, side * 7.5, 2.62, z); p.side = side; p.root.rotation.y = side > 0 ? Math.PI / 2 + 0.4 : -Math.PI / 2 - 0.4;
  } else if (r < 0.95) { // parked Lada at the curb
    if (rail || zone === 'garages') return false;
    p = getFree('lada'); if (!p) return false;
    activate(p, side * 6.4, 0, z); p.side = side; p.alarm = 0;
    ladaMat.color.setHex(pick([0xd8c9a0, 0xe8e4da, 0x7a2430, 0x6b6e3e, 0x6f8aa8, 0xc9a45c]));
    if (Math.random() < 0.5) p.root.rotation.y = Math.PI;
  } else { // carpet beater
    if (zone !== 'yards' && zone !== 'prospekt') return false;
    p = getFree('carpet'); if (!p) return false;
    activate(p, side * 7.6, 0, z); p.side = side; p.root.rotation.y = side > 0 ? 0 : Math.PI;
  }
  return true;
}

/* --- kick --- */
function kick(p, S) {
  p.kicked = true; p.settled = false;
  const spd = S.speed || 13;
  const dir = Math.abs(p.x - S.x) > 0.05 ? Math.sign(p.x - S.x) : (Math.random() < 0.5 ? -1 : 1);
  p.vx = dir * rnd(1.5, 4); p.vy = rnd(3.5, 6); p.vz = -spd * rnd(1.08, 1.35);
  p.wx = rnd(-14, 14); p.wy = rnd(-10, 10); p.wz = rnd(-14, 14);
  if (p.type === 'ball') { p.vy = rnd(6, 8.5); p.vz = -spd * rnd(1.25, 1.5); p.vx = dir * rnd(1, 2.5); }
  if (p.type === 'news') { p.vy = rnd(4, 6); p.vz = -spd * 0.98; p.vx = rnd(-1, 1); p.wx = rnd(-4, 4); p.wz = rnd(-6, 6); }
  if (p.type === 'box') { p.vy = rnd(3, 5); }
  sfx(p.snd || 'box');
  burstDust(p.x, 0, p.z, 5, 0.7);
  if (p.type === 'can' || p.type === 'bottle') sparks(p.x, p.y, p.z, 0);
  emitBus('kick', { type: p.type });
}

/* ============================== STATE ============================== */
const st = {
  t: 0, fov: 0, fovBase: 0, lastFov: -1, kick: 0, shake: 0, shx: 0, shy: 0, grinding: false, flying: false, skating: false,
  spawnAcc: 0, seedPending: false, leafAcc: 0, gustT: 8, overT: 0, prevMode: '', lastCoreUpd: 0, lastTick: -1e9, tickSpeed: 0,
  sparkSnd: 0, prev: { onGround: true, lane: 0, coins: 0, mode: '', vy: 0 }
};

function clearAll() {
  if (!inited) return;
  PA.clear(); PN.clear();
  for (const p of props) release(p);
  aliveCount = 0;
  for (const b of bubbles) { b.owner = null; b.s.visible = false; }
  st.grinding = st.flying = st.skating = false; st.kick = 0; st.shake = 0; st.spawnAcc = 0; st.seedPending = true;
  birdBody.instanceMatrix.needsUpdate = true; birdWing.instanceMatrix.needsUpdate = true;
}

/* --- event handlers --- */
function onCoin(d) { if (!inited || !d) return; sparkle(d.x != null ? d.x : 0, d.y != null ? d.y : 1, (d.z != null ? Math.min(0.3, d.z) : 0) + 0.7); }
function onLand(d) {
  if (!inited) return;
  const S = G.state || {}; d = d || {};
  const x = d.x != null ? d.x : S.x || 0, y = d.y != null ? d.y : S.y || 0, vy = Math.abs(d.vy || 0);
  const pw = clamp(vy / 12, 0.4, 1.8);
  if (d.surface === 'grind') sparks(x, y, 0, 12);
  else burstDust(x, y, 0.1, Math.round(6 + pw * 8), pw);
  if (y < 0.3 && Math.random() < 0.5) burstLeaves(x, y, 0, 3, 0.7);
  if (vy > 13) st.shake = Math.max(st.shake, Math.min(0.05, 0.02 + (vy - 13) * 0.006));
  // alarm on a nearby parked Lada
  for (const p of pools.lada) if (p.active && p.z > -16 && p.z < 3 && p.alarm <= 0) { p.alarm = 4; sfx('alarm'); say(p, PHRASES.alarm, -p.side * 2.4, 1.9, 2, 2.6); }
}
function onJump(d) {
  if (!inited) return; d = d || {};
  const S = G.state || {};
  burstDust(d.x != null ? d.x : S.x || 0, d.y != null ? d.y : S.y || 0, 0.1, 5, 0.6);
  if (d.super) st.kick = Math.max(st.kick, 5);
}
function onLane(d) {
  if (!inited) return; const S = G.state || {};
  if (S.onGround === false || (S.y || 0) > 0.3) return;
  burstLeaves(S.x || 0, S.y || 0, 0, 4, 0.8);
  if (st.skating) burstDust(S.x || 0, 0, 0.2, 4, 0.6);
}
function onCrash(d) {
  if (!inited) return; const S = G.state || {}; d = d || {};
  debris(d.x != null ? d.x : S.x || 0, d.y != null ? d.y : S.y || 0, -0.4);
  st.grinding = st.flying = false; st.kick = 0;
}
function onStumble(d) { if (!inited) return; const S = G.state || {}; d = d || {}; burstDust(d.x != null ? d.x : S.x || 0, d.y || 0, 0, 10, 1.1); burstLeaves(S.x || 0, 0, 0, 4, 1); }
function onSpring(d) { if (!inited) return; const S = G.state || {}; d = d || {}; burstDust(d.x != null ? d.x : S.x || 0, d.y || 0, 0, 16, 1.6); st.kick = Math.max(st.kick, 7); }

G.on && G.on('coin', onCoin);
G.on && G.on('land', onLand);
G.on && G.on('jump', onJump);
G.on && G.on('lane', onLane);
G.on && G.on('crash', onCrash);
G.on && G.on('stumble', onStumble);
G.on && G.on('spring', onSpring);
G.on && G.on('grind:start', d => { st.grinding = true; st.sparkSnd = 0; sfx('sparks'); });
G.on && G.on('grind:end', () => { st.grinding = false; });
G.on && G.on('fly:start', () => { st.flying = true; st.kick = Math.max(st.kick, 6); sfx('firework'); });
G.on && G.on('fly:end', () => { st.flying = false; });
G.on && G.on('skate:start', () => { st.skating = true; st.kick = Math.max(st.kick, 3); const S = G.state || {}; if (inited) burstDust(S.x || 0, 0, 0.3, 10, 1); });
G.on && G.on('skate:end', () => { st.skating = false; });
G.on && G.on('power', () => { st.kick = Math.max(st.kick, 4); const S = G.state || {}; if (inited) sparkle(S.x || 0, (S.y || 0) + 1, 0); });
G.on && G.on('run:start', () => { clearAll(); st.overT = 0; });
G.on && G.on('run:continue', () => { st.overT = 0; });
G.on && G.on('menu', () => clearAll());
G.on && G.on('tick', d => {
  st.lastTick = now(); if (d && d.speed != null) st.tickSpeed = d.speed;
  if (inited && now() - st.lastCoreUpd > 250 && d && d.dt) update(d.dt, true);
});

/* --- derive events from G.state when the core does not emit them (older core) --- */
function derive(S) {
  const pr = st.prev;
  if (S.mode !== pr.mode) {
    if (S.mode === 'play' && (S.dist || 0) < 5) { clearAll(); st.overT = 0; }
    else if (S.mode === 'menu') clearAll();
    else if (S.mode === 'over' && pr.mode === 'play') onCrash({ x: S.x, y: S.y });
  }
  if (S.mode === 'play') {
    if (!pr.onGround && S.onGround) onLand({ x: S.x, y: S.y, vy: pr.vy, surface: S.y > 0.5 ? 'roof' : 'ground' });
    else if (pr.onGround && !S.onGround && S.vy > 0) onJump({ x: S.x, y: S.y });
    if (S.lane !== pr.lane) onLane({});
    if ((S.coins || 0) > pr.coins) onCoin({ x: S.x, y: (S.y || 0) + 1, z: -0.2 });
  }
  pr.onGround = S.onGround; pr.lane = S.lane; pr.coins = S.coins || 0; pr.vy = S.vy || 0;
}

/* ============================== UPDATE ============================== */
function worldSpeed(S) {
  if (S.mode === 'play') return now() - st.lastTick < 300 ? st.tickSpeed : (S.speed || 0);
  if (S.mode === 'over' || S.mode === 'continue') return Math.max(0, (S.speed || 0) * (1 - st.overT * 2));
  return 0;
}

function updateProps(dt, ws, S) {
  const hx = S.x || 0, hy = S.y || 0, playing = S.mode === 'play';
  let birdsDirty = false;
  for (let n = 0; n < props.length; n++) {
    const p = props[n];
    if (!p.active) continue;
    p.t += dt;
    const type = p.type;
    if (type === 'flock') {
      let any = false;
      for (let i = p.b0; i < p.b0 + p.nb; i++) {
        if (!bird.on[i]) continue;
        any = true;
        if (bird.fly[i]) {
          bird.ph[i] += dt * (16 + (i % 3) * 2);
          bird.vy[i] += dt * 1.5; bird.vx[i] *= (1 - dt * 0.3);
          bird.x[i] += bird.vx[i] * dt; bird.y[i] += bird.vy[i] * dt; bird.z[i] += (ws + bird.vz[i]) * dt;
          bird.yaw[i] = Math.atan2(-bird.vx[i], -bird.vz[i] - ws * 0.3);
          if (bird.y[i] > 30 || bird.z[i] > 14) { bird.on[i] = 0; }
        } else {
          bird.z[i] += ws * dt;
          if (!p.wire) { bird.ph[i] += dt * (3 + (i % 4)); if (Math.random() < dt * 0.6) bird.yaw[i] += rnd(-1.2, 1.2); }
          else bird.ph[i] = 0;
        }
        setBird(i);
      }
      birdsDirty = true;
      p.z += ws * dt;
      if (!p.fired && playing) {
        const near = p.wire ? (p.z > -7) : (p.z > -6.5 && Math.abs(p.x - hx) < 4.5);
        if (near || (p.z > -9 && st.flying)) {
          p.fired = true; sfx('pigeons');
          for (let i = p.b0; i < p.b0 + p.nb; i++) {
            bird.fly[i] = 1;
            const dx = bird.x[i] - hx; const sx = Math.abs(dx) > 0.1 ? Math.sign(dx) : (Math.random() < 0.5 ? -1 : 1);
            bird.vx[i] = sx * rnd(1.5, 4.5); bird.vy[i] = rnd(3, 6.5); bird.vz[i] = -ws * rnd(0.55, 0.95);
            bird.ph[i] = rnd(0, 6.28);
          }
          if (!p.wire) for (let k = 0; k < 6; k++) PN.emit(p.x + rnd(-0.8, 0.8), 0.3, p.z + rnd(-0.8, 0.8), rnd(-1, 1), rnd(1, 2.5), rnd(-1, 1), 1.6, 0.09, 0.07, COL.dustL, 0.9, 1.2, 1.5, CHUNK, F_FLUTTER);
        }
      }
      if (!any || p.z > 40) release(p);
      continue;
    }
    if (p.kicked && !p.settled) {
      const isNews = type === 'news';
      const g = isNews ? 3.5 : 20, drag = isNews ? 1.6 : 0.25;
      p.vy -= g * dt;
      const k = 1 - Math.min(1, drag * dt); p.vx *= k; p.vz *= k; if (isNews) p.vy = Math.max(p.vy * k, -1.2);
      if (isNews) { p.vx += Math.sin(p.t * 4) * 3 * dt; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += (ws + p.vz) * dt;
      p.root.rotation.x += p.wx * dt; p.root.rotation.y += p.wy * dt; p.root.rotation.z += p.wz * dt;
      if (p.y <= p.rest) {
        p.y = p.rest;
        if (p.vy < -1.5 && p.bounce > 0) {
          p.vy = -p.vy * p.bounce; p.vx *= 0.7; p.vz *= 0.55; p.wx *= 0.6; p.wy *= 0.6; p.wz *= 0.6;
          if (p.vy > 2.5 && p.z < 4) { if (type === 'ball' || type === 'can') sfx(p.snd, { vol: 0.5 }); if (type === 'box') burstDust(p.x, 0, p.z, 3, 0.5); }
        } else {
          p.vy = 0; p.vz *= (1 - Math.min(1, dt * (type === 'ball' ? 1.2 : 5))); p.vx *= (1 - Math.min(1, dt * 4));
          if (type === 'ball') { p.root.rotation.x += p.vz * dt / p.r; }
          else {
            p.wx *= 0.85; p.wy *= 0.85; p.wz *= 0.85;
            if (Math.abs(p.vz) < 0.3) {
              p.settled = true;
              const q = Math.PI / 2;
              if (type === 'box') { p.root.rotation.x = Math.round(p.root.rotation.x / q) * q; p.root.rotation.z = Math.round(p.root.rotation.z / q) * q; }
              else if (type === 'news') { p.root.rotation.x = 0; p.root.rotation.z = 0; }
              else { p.root.rotation.x = 0; p.root.rotation.z = q; p.y = p.rest * 0.8; }
            }
          }
        }
      }
      // kicked junk hitting a parked Lada → alarm
      if (p.y < 1.4) for (const L of pools.lada) if (L.active && L.alarm <= 0 && Math.abs(p.x - L.x) < 1.0 && Math.abs(p.z - L.z) < 2.2) { L.alarm = 4; sfx('alarm'); say(L, PHRASES.alarm, -L.side * 2.4, 1.9, 2, 2.6); }
      p.root.position.set(p.x, p.y, p.z);
    } else {
      p.z += ws * dt;
      p.root.position.z = p.z;
    }
    // hero interaction
    if (playing) {
      if (type === 'box' || type === 'can' || type === 'bottle' || type === 'news' || type === 'ball') {
        const spd = S.speed || 13;
        if (p.t - p.kickT > 0.3 && (!p.kicked || p.settled || p.vz > -spd * 0.85) && Math.abs(p.x - hx) < 0.4 + p.r && p.y + p.h * 0.5 > hy - 0.05 && p.y < hy + 1.8 && Math.abs(p.z) < 0.4 + p.r) {
          p.kickT = p.t; kick(p, S);
        }
      } else if (type === 'puddle') {
        if (!p.fired && Math.abs(p.z) < 0.9 * p.root.scale.z && Math.abs(p.x - hx) < 0.95 && hy < 0.3 && S.onGround !== false) {
          p.fired = true; splash(hx, 0.2, 1.1 + (S.speed || 13) / 30); sfx('splash');
        }
      } else if (type === 'baba') {
        if (!p.fired && p.z > -30) { p.fired = true; p.timer = 2.6; sfx('shout'); say(p, PHRASES.baba, -p.side * 2.6, 1.9, 2.6, 2.8); }
        if (p.timer > 0) { p.timer -= dt; p.arm.rotation.x = 2.4 + Math.sin(p.t * 18) * 0.35; } else p.arm.rotation.x += (0 - p.arm.rotation.x) * Math.min(1, dt * 6);
      } else if (type === 'dog') {
        updateDog(p, dt, ws, S);
      } else if (type === 'cat') {
        if (!p.fired && p.z > -18) { p.fired = true; p.timer = 1.8; sfx('cat'); say(p, PHRASES.cat, -p.side * 2.6, 0.7, 1.7, 1.8); }
        const arch = p.timer > 0 ? 1 : 0; if (p.timer > 0) p.timer -= dt;
        p.body.scale.y += ((arch ? 1.35 : 1) - p.body.scale.y) * Math.min(1, dt * 12);
        p.tail.rotation.x = arch ? -1.3 : -0.3 + Math.sin(p.t * 2.5) * 0.25;
        p.tail.rotation.y = arch ? 0 : Math.sin(p.t * 1.7) * 0.5;
      } else if (type === 'carpet') {
        p.beat += dt * 3.2;
        const ph = p.beat % 1;
        p.arm.rotation.z = (ph < 0.25 ? ph / 0.25 : 1 - (ph - 0.25) / 0.75) * 1.6 - 0.2;
        p.arm.rotation.x = -1.2 + (ph < 0.25 ? 0.4 : 0);
        if (ph < p.lastPh && p.z > -70 && p.z < 10) {
          const cx = p.x + p.side * 0.06;
          for (let k = 0; k < 5; k++) PN.emit(cx, rnd(0.8, 1.8), p.z + rnd(-0.9, 0.9), p.side * rnd(0.3, 1.2), rnd(0, 0.6), rnd(-0.4, 0.4), rnd(1, 1.6), 0.3, 1.0, COL.carpet, 0.5, -0.2, 1.2, SOFT, 0);
          if (p.z > -25 && p.z < 3) sfx('box', { vol: 0.25 });
          if (!p.fired && p.z > -16) { p.fired = true; if (Math.random() < 0.6) say(p, PHRASES.carpet, -p.side * 2.0, 2.2, 2, 2.6); }
        }
        p.lastPh = ph;
      } else if (type === 'lada') {
        if (p.alarm > 0) { p.alarm -= dt; blinkMat.color.setHex(Math.floor(p.alarm * 5) % 2 ? 0xffb030 : 0x4a2a08); if (p.alarm <= 0) blinkMat.color.setHex(0x4a2a08); }
      }
    } else if (type === 'dog') updateDog(p, dt, ws, S);
    if (p.z > 12 && !(type === 'dog' && p.state === 1)) release(p);
  }
  if (birdsDirty || bird.dirty) { birdBody.instanceMatrix.needsUpdate = true; birdWing.instanceMatrix.needsUpdate = true; bird.dirty = false; }
}

function updateDog(p, dt, ws, S) {
  const playing = S.mode === 'play';
  if (p.state === 0) { // idle, tail wag
    p.body.rotation.z = Math.sin(p.t * 9) * 0.04;
    p.fl.rotation.x = p.bl.rotation.x = 0;
    p.root.rotation.y = p.side > 0 ? Math.PI / 2 + 0.5 : -Math.PI / 2 - 0.5;
    if (playing && p.z > -14) { p.state = 1; p.timer = rnd(3, 4.5); p.bark = 0.1; }
  } else if (p.state === 1) { // chase alongside
    p.timer -= dt;
    const tz = -5 + Math.sin(p.t * 1.3) * 1.2;
    const rel = clamp((p.z - tz) * 2.5, -ws * 0.6, ws * 0.6); // dog runs at world speed ± catch-up
    if (playing) p.z -= (ws + rel) * dt; // cancel world scroll: it runs with the hero
    const tx = p.side * 3.5; p.x += (tx - p.x) * Math.min(1, dt * 2.5);
    p.root.rotation.y = 0;
    const gal = p.t * 15; p.fl.rotation.x = Math.sin(gal) * 0.9; p.bl.rotation.x = Math.sin(gal + 2.2) * 0.9;
    p.body.position.y = 0.42 + Math.abs(Math.sin(gal)) * 0.06; p.body.rotation.x = Math.sin(gal) * 0.08;
    p.bark -= dt;
    if (p.bark <= 0 && playing) { p.bark = rnd(0.6, 1.0); sfx('dog'); if (!p.fired) { p.fired = true; say(p, PHRASES.dog, -p.side * 0.6, 1.0, 1.6, 2.0); } }
    if (p.timer <= 0 || !playing) p.state = 2;
  } else { // tired: falls behind
    p.z -= ws * 0.45 * dt;
    const gal = p.t * 9; p.fl.rotation.x = Math.sin(gal) * 0.5; p.bl.rotation.x = Math.sin(gal + 2.2) * 0.5;
    if (p.z > 12) release(p);
  }
  p.root.position.set(p.x, 0, p.z);
}

let lastFrameDt = 0;
function update(dt, fromTick) {
  if (!inited || !dt) return;
  if (!fromTick) st.lastCoreUpd = now();
  dt = Math.min(dt, 0.05); lastFrameDt = dt;
  const S = G.state || {};
  st.t += dt;
  if (now() - st.lastTick > 500) derive(S); else { st.prev.mode = S.mode; }
  if (S.mode !== st.prevMode) { if (S.mode === 'over' || S.mode === 'continue') st.overT = 0; st.prevMode = S.mode; }
  if (S.mode === 'over' || S.mode === 'continue') st.overT += dt;
  st.prev.mode = S.mode;
  const ws = worldSpeed(S);
  const playing = S.mode === 'play';
  const flying = st.flying || (S.fly || 0) > 0;
  const grinding = st.grinding || !!S.grinding;
  const skating = st.skating || !!S.skating || (S.power && S.power.board > 0);
  const hx = S.x || 0, hy = S.y || 0;

  // undo last shake offset
  if (st.shx || st.shy) { camera.position.x -= st.shx; camera.position.y -= st.shy; st.shx = st.shy = 0; }

  // ---------- particles emitters ----------
  if (playing) {
    if (grinding) { sparks(hx, hy, 0.1, Math.max(1, Math.round(dt * 160))); st.sparkSnd -= dt; if (st.sparkSnd <= 0) { st.sparkSnd = 0.55; sfx('sparks', { vol: 0.5 }); } }
    if (flying) fireworkTrail(hx, hy, 0, dt);
    if (S.onGround !== false && hy < 0.3 && !grinding) {
      st.leafAcc += dt * (skating ? 9 : 4 + ws * 0.15);
      while (st.leafAcc > 1) {
        st.leafAcc -= 1;
        if (skating) PN.emit(hx + rnd(-0.3, 0.3), 0.05, 0.3, rnd(-0.4, 0.4), rnd(0.2, 0.6), rnd(0.5, 2), rnd(0.4, 0.7), 0.15, 0.55, COL.dust, 0.4, -0.2, 2, SOFT, 0);
        else if (Math.random() < 0.55) PN.emit(hx + rnd(-0.3, 0.3), 0.06, 0.2, rnd(-1.2, 1.2), rnd(0.8, 2.2), rnd(0.5, 2), rnd(0.8, 1.4), 0.1, 0.08, LEAF[(Math.random() * LEAF.length) | 0], 1, 3.2, 1.6, CHUNK, F_FLUTTER);
        else PN.emit(hx + rnd(-0.2, 0.2), 0.04, 0.25, rnd(-0.3, 0.3), rnd(0.2, 0.5), rnd(0.5, 1.5), 0.5, 0.12, 0.4, COL.dust, 0.3, -0.2, 2, SOFT, 0);
      }
    }
    // ambient leaf gusts
    st.gustT -= dt;
    if (st.gustT <= 0) {
      st.gustT = rnd(7, 15);
      const z0 = -rnd(12, 30);
      for (let i = 0; i < 22; i++) PN.emit(rnd(-7, 7), rnd(4, 9), z0 + rnd(-8, 8), rnd(1, 3), rnd(-0.5, 0.2), rnd(-1, 1), rnd(3, 5), 0.13, 0.11, LEAF[i % LEAF.length], 1, 1.0, 0.6, CHUNK, F_FLUTTER);
    }
  }
  PA.update(dt, ws, st.t); PN.update(dt, ws, st.t);
  const sc = (renderer && renderer.domElement ? renderer.domElement.height : 800) * 0.5 / Math.tan(camera.fov * Math.PI / 360);
  PA.mat.uniforms.uScale.value = sc; PN.mat.uniforms.uScale.value = sc;

  // ---------- props ----------
  if (playing) {
    if (st.seedPending) {
      st.seedPending = false;
      for (let z = -28; z > -100; z -= rnd(12, 20)) trySpawn(z);
    }
    st.spawnAcc -= ws * dt;
    if (st.spawnAcc <= 0) { st.spawnAcc = rnd(8, 16); trySpawn(-105); }
  }
  updateProps(dt, ws, S);
  updateBubbles(dt);

  // ---------- FOV ----------
  const base = typeof G.baseFov === 'number' ? G.baseFov : (st.lastFov < 0 || Math.abs(camera.fov - st.lastFov) > 0.001 ? (st.fovBase = camera.fov) : st.fovBase);
  if (!st.fov) st.fov = base;
  st.kick = Math.max(0, st.kick - dt * 4);
  let target = base;
  if (playing) {
    target += clamp(((S.speed || 13) - 14) / 16, 0, 1) * 5 + (skating ? 3 : 0) + (flying ? 9 : 0) + st.kick;
    const pw = S.power; if (pw && (pw.jump > 0 || pw.magnet > 0 || pw.x2 > 0)) target += 1;
  }
  st.fov += (target - st.fov) * Math.min(1, dt * 3);
  if (Math.abs(st.fov - camera.fov) > 0.01) { camera.fov = st.fov; camera.updateProjectionMatrix(); }
  st.lastFov = camera.fov;

  // ---------- shake ----------
  if (st.shake > 0) {
    st.shake = Math.max(0, st.shake - dt * 0.25);
    st.shx = (Math.random() - 0.5) * 2 * st.shake; st.shy = (Math.random() - 0.5) * 2 * st.shake;
    camera.position.x += st.shx; camera.position.y += st.shy;
    if (st.shake < 0.004) st.shake = 0;
  }

  // ---------- speed lines ----------
  let inten = 0;
  if (playing) inten = clamp(((S.speed || 13) - 21) / 8, 0, 1) * 0.6 + (flying ? 0.8 : 0) + (skating ? 0.15 : 0) + st.kick * 0.05;
  updateLines(dt, Math.min(1, inten), Math.max(ws, 12));
}

/* ============================== API ============================== */
FX.init = function (o) {
  if (inited) return;
  o = o || {};
  scene = o.scene || G.scene; camera = o.camera || G.camera; renderer = o.renderer || G.renderer;
  if (!scene || !camera) return;
  SRGB = !renderer || renderer.outputEncoding === T.sRGBEncoding;
  PA = new PSys(500, true); PN = new PSys(700, false);
  scene.add(PN.points); scene.add(PA.points);
  lines = buildLines(); scene.add(lines.mesh);
  buildBubbles();
  buildProps();
  inited = true; st.seedPending = true; st.lastCoreUpd = 0;
};
FX.update = function (dt) { update(dt, false); };
FX.clear = clearAll;
FX.shake = a => { st.shake = Math.max(st.shake, Math.min(0.05, a || 0.03)); };
FX.fovKick = deg => { st.kick = Math.max(st.kick, deg || 4); };
FX.burst = function (kind, x, y, z) {
  if (!inited) return;
  if (kind === 'dust') burstDust(x, y, z, 12, 1); else if (kind === 'sparks') sparks(x, y, z, 14); else if (kind === 'splash') splash(x, z, 1.2);
  else if (kind === 'debris') debris(x, y, z); else if (kind === 'leaves') burstLeaves(x, y, z, 10, 1); else if (kind === 'sparkle') sparkle(x, y, z);
};
const CAT_R = { kick: 0.1, puddle: 0.4, flock: 0.55, baba: 0.7, dog: 0.77, cat: 0.85, lada: 0.9, carpet: 0.97 };
FX.debugSpawn = (cat, z, kickType) => inited && trySpawn(z, CAT_R[cat] != null ? CAT_R[cat] : null, kickType);
FX.stats = () => ({ props: aliveCount, pa: PA ? PA.alive : 0, pn: PN ? PN.alive : 0, types: props.filter(p => p.active).map(p => p.type + '@' + p.z.toFixed(0)).join(' ') });

// fallback: self-init / self-drive if the core never calls us (older core)
(function watchdog() {
  const step = () => {
    try {
      if (!inited && G.scene && G.camera) FX.init({ scene: G.scene, camera: G.camera, renderer: G.renderer });
      if (inited && now() - st.lastCoreUpd > 250 && now() - st.lastTick > 250) {
        const t = now(); const dt = watchdog.last ? (t - watchdog.last) / 1000 : 0.016; watchdog.last = t;
        update(Math.min(0.05, dt), true);
      } else watchdog.last = 0;
    } catch (e) { console.error('FX', e); }
    requestAnimationFrame(step);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
})();
})();
