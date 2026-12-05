/* ДВОРЫ — world: sky/fog/lights, scrolling ground + recycled scenery chunks (khrushchevkas, garages, market, railway).
   Everything is procedurally drawn into two canvas atlases (scenery + ground) and merged into 3 meshes per chunk
   (scenery / ground / glow). Chunk variants are built once at init and instanced from a pool (shared geometry). */
(function () {
'use strict';
const G = window.G = window.G || {};
const T = THREE;

const CHUNK = 40;          // chunk length (m)
const SPAWN_FAR = 205;     // build chunks up to this distance ahead
const KILL_NEAR = 14;      // recycle when far edge passes this z
// zone schedule: yards (first 360 m) → prospekt → garages → market → railway → prospekt → yards → … (440 m each)
const Z0 = 360, ZLEN = 440;
const ZCYC = ['prospekt', 'garages', 'market', 'railway', 'prospekt', 'yards'];
let zoneShift = 0;         // ?start=<zone> shifts the schedule so the run begins in that zone
const zoneOf = d => { d = Math.max(0, d) + zoneShift; return d < Z0 ? 'yards' : ZCYC[Math.floor((d - Z0) / ZLEN) % ZCYC.length]; };
const zoneLeftAt = d => { d = Math.max(0, d) + zoneShift; return d < Z0 ? Z0 - d : ZLEN - ((d - Z0) % ZLEN); };
function setStart(z) {
  zoneShift = 0;
  if (!z || z === 'yards') return;
  const i = ZCYC.indexOf(z); if (i >= 0) zoneShift = Z0 + i * ZLEN;
}
try { if (typeof location !== 'undefined') setStart(new URLSearchParams(location.search).get('start')); } catch (e) { /* ignore */ }

/* ---------------- utils ---------------- */
function RNG(seed) {
  let a = seed >>> 0;
  const f = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.r = (x, y) => x + (y - x) * f();
  f.i = (x, y) => Math.floor(x + (y - x + 1) * f());
  f.pick = arr => arr[Math.floor(f() * arr.length)];
  f.ch = p => f() < p;
  return f;
}
const TR = RNG(1996); // texture rng
function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }

let SRGB = true;
const _c = new T.Color();
function lin(hex) { _c.setHex(hex); if (SRGB) _c.convertSRGBToLinear(); return [_c.r, _c.g, _c.b]; }
function mul(c, k) { return [c[0] * k, c[1] * k, c[2] * k]; }
function jit(c, a, r) { const k = 1 + (r() * 2 - 1) * a; return [c[0] * k, c[1] * k, c[2] * k]; }

/* ---------------- atlases ---------------- */
const AS = 2048;
let A, E, atlasC, emisC;
let shX = 0, shY = 0, shH = 0;
const PAD = 6;
function alloc(w, h) {
  if (shX + w > AS) { shX = 0; shY += shH + PAD; shH = 0; }
  const r = { x: shX, y: shY, w, h }; shX += w + PAD; shH = Math.max(shH, h);
  if (shY + h > AS) console.warn('world atlas overflow');
  return r;
}
function reg(r, S, inset) {
  const i = inset == null ? 1.5 : inset;
  return { u0: (r.x + i) / S, u1: (r.x + r.w - i) / S, v0: 1 - (r.y + r.h - i) / S, v1: 1 - (r.y + i) / S };
}
function cell(w, h, draw) {
  const r = alloc(w, h);
  A.save(); A.translate(r.x, r.y); A.beginPath(); A.rect(0, 0, w, h); A.clip();
  E.save(); E.setTransform(0.5, 0, 0, 0.5, r.x * 0.5, r.y * 0.5); E.beginPath(); E.rect(0, 0, w, h); E.clip();
  draw(A, E, w, h);
  A.restore(); E.restore();
  return reg(r, AS);
}
// helpers
function speck(ctx, w, h, n, cols, s0, s1, alpha) {
  ctx.save(); if (alpha != null) ctx.globalAlpha = alpha;
  for (let i = 0; i < n; i++) { ctx.fillStyle = cols[(TR() * cols.length) | 0]; const s = s0 + TR() * (s1 - s0); ctx.fillRect(TR() * w, TR() * h, s, s); }
  ctx.restore();
}
function blot(ctx, x, y, r, col, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore();
}
function streaks(ctx, w, h, n, col, a) {
  ctx.save();
  for (let i = 0; i < n; i++) {
    const x = TR() * w, y = TR() * h * 0.6, ww = 2 + TR() * 8, hh = 20 + TR() * h;
    const g = ctx.createLinearGradient(0, y, 0, y + hh); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = a * (0.4 + TR() * 0.6); ctx.fillStyle = g; ctx.fillRect(x, y, ww, hh);
  }
  ctx.restore();
}
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

/* ---- text styles (spray w/ drips, stencil, chalk, brush/hand, sign) ---- */
let TC, TX;
const FONT_BOLD = '"Arial Black","Helvetica Neue",Arial,"DejaVu Sans",Inter,sans-serif';
const FONT_HAND = '"Comic Sans MS","Segoe Print","Bradley Hand","DejaVu Sans",Inter,sans-serif';
const FONT_MONO = '"Courier New","DejaVu Sans Mono","Liberation Mono",monospace';
const FONT_SIGN = '"Arial Narrow","Helvetica Neue",Arial,"DejaVu Sans",Inter,sans-serif';
function txt(ctx, text, cx, cy, maxW, size, style, color, o) {
  o = o || {};
  const W = 1024, H = 512;
  TX.setTransform(1, 0, 0, 1, 0, 0); TX.clearRect(0, 0, W, H);
  TX.globalCompositeOperation = 'source-over'; TX.globalAlpha = 1; TX.shadowBlur = 0;
  let font;
  if (style === 'stencil') font = `bold ${size}px ${FONT_MONO}`;
  else if (style === 'chalk' || style === 'hand') font = `bold ${size}px ${FONT_HAND}`;
  else if (style === 'sign') font = `bold ${size}px ${FONT_SIGN}`;
  else font = `900 ${size}px ${FONT_BOLD}`;
  TX.font = font; TX.textAlign = 'center'; TX.textBaseline = 'middle';
  const tw = TX.measureText(text).width;
  const sx = Math.min(1, maxW / tw);
  const rot = o.rot != null ? o.rot : (style === 'sign' ? 0 : (TR() - 0.5) * 0.12);
  TX.translate(W / 2, H / 2); TX.rotate(rot); TX.scale(sx, style === 'sign' ? 1 : 1 + (TR() - 0.5) * 0.15);
  TX.fillStyle = color; TX.strokeStyle = color;
  if (style === 'spray') {
    if (o.outline) { TX.lineWidth = size * 0.16; TX.lineJoin = 'round'; TX.strokeStyle = o.outline; TX.shadowColor = o.outline; TX.shadowBlur = size * 0.1; TX.strokeText(text, 0, 0); TX.shadowBlur = 0; }
    TX.shadowColor = color; TX.shadowBlur = size * 0.14; TX.fillText(text, 0, 0); TX.shadowBlur = 0; TX.fillText(text, 0, 0);
    // drips
    const n = 3 + (TR() * 8) | 0; TX.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const x = (TR() - 0.5) * tw * 0.9, y0 = size * (0.15 + TR() * 0.2), L = size * (0.2 + TR() * 0.9);
      TX.lineWidth = 1.2 + TR() * 2.2; TX.strokeStyle = color; TX.beginPath(); TX.moveTo(x, y0); TX.lineTo(x + (TR() - 0.5) * 2, y0 + L); TX.stroke();
      TX.beginPath(); TX.arc(x, y0 + L, TX.lineWidth * 0.8, 0, 6.3); TX.fill();
    }
  } else if (style === 'stencil') {
    TX.globalAlpha = 0.35; TX.shadowColor = color; TX.shadowBlur = size * 0.25; TX.fillText(text, 0, 0);
    TX.globalAlpha = 1; TX.shadowBlur = 0; TX.fillText(text, 0, 0);
    TX.globalCompositeOperation = 'destination-out';
    TX.fillRect(-tw, -size * 0.04, tw * 2, size * 0.07);
    for (let x = -tw / 2; x < tw / 2; x += size * 0.6) TX.fillRect(x, -size * 0.5, size * 0.06, size * 0.25);
  } else if (style === 'chalk') {
    TX.lineWidth = Math.max(1, size * 0.05); TX.globalAlpha = 0.55;
    for (let k = 0; k < 3; k++) TX.strokeText(text, (TR() - 0.5) * 2, (TR() - 0.5) * 2);
    TX.globalCompositeOperation = 'destination-out'; TX.globalAlpha = 1;
    for (let i = 0; i < 400; i++) TX.fillRect((TR() - 0.5) * tw, (TR() - 0.5) * size, 1.5, 1.5);
  } else if (style === 'hand') {
    // per-letter brush paint, uneven
    let x = -tw / 2;
    for (const ch of text) {
      const cw = TX.measureText(ch).width;
      TX.save(); TX.translate(x + cw / 2, (TR() - 0.5) * size * 0.12); TX.rotate((TR() - 0.5) * 0.2);
      TX.globalAlpha = 0.85 + TR() * 0.15; TX.fillText(ch, 0, 0);
      TX.globalAlpha = 0.5; TX.fillText(ch, 1, 1); TX.restore(); x += cw;
    }
    TX.globalCompositeOperation = 'destination-out'; TX.globalAlpha = 0.5;
    for (let i = 0; i < 160; i++) TX.fillRect((TR() - 0.5) * tw, (TR() - 0.5) * size, 1 + TR() * 3, 1);
  } else { // sign
    if (o.glow) { TX.shadowColor = o.glow; TX.shadowBlur = size * 0.3; }
    TX.fillText(text, 0, 0);
  }
  TX.setTransform(1, 0, 0, 1, 0, 0);
  ctx.save(); if (o.alpha != null) ctx.globalAlpha = o.alpha;
  ctx.drawImage(TC, cx - W / 2, cy - H / 2);
  ctx.restore();
}

/* graffiti texts (VIBE.md) */
const GRAF = ['ЦОЙ ЖИВ!', 'КИНО', 'Сектор Газа', 'АРИЯ', 'КиШ', 'ДДТ', 'АЛИСА', 'Наутилус', 'ГР.ОБ.', 'Агата Кристи', 'МЕТАЛЛИКА',
  'СПАРТАК – ЧЕМПИОН', 'ЦСКА', 'ЗЕНИТ', 'ДИНАМО', 'КОНИ', 'Таня + Саша = ♥', 'Здесь был Вася', 'Лена, я тебя люблю',
  '7 «Б» – лучший класс!', 'Не курить!', 'Машины не ставить!', 'Осторожно, злая собака', 'Ремонт ключей', 'ЛЮБЭ', 'Вова 1996',
  'Гараж не загораживать!', 'Серый + Оля', 'ДМБ-95', 'Сашка дурак'];
const GCOL = ['#e8e4da', '#262422', '#b8352e', '#2f5d8a', '#e8e4da', '#3e8c7e', '#d9b53a'];
let grafI = 0;
function graffiti(ctx, w, h, bgDark, cy) {
  const text = GRAF[grafI++ % GRAF.length];
  const style = ['spray', 'spray', 'hand', 'stencil', 'chalk', 'spray'][(TR() * 6) | 0];
  let col = GCOL[(TR() * GCOL.length) | 0];
  if (bgDark && col === '#262422') col = '#e8e4da';
  if (!bgDark && col === '#e8e4da' && TR() < 0.5) col = '#262422';
  const size = text.length > 12 ? h * 0.2 : h * 0.34;
  txt(ctx, text, w * (0.45 + TR() * 0.1), cy != null ? cy : h * (0.4 + TR() * 0.2), w * 0.9, size, style, style === 'chalk' ? '#ece6d6' : col,
    { outline: style === 'spray' && TR() < 0.45 ? (col === '#262422' ? '#e8e4da' : '#1e1c1a') : null });
  // small tag
  if (TR() < 0.6) txt(ctx, ['В.', 'ХЗ', 'ЖЕКА', 'AC/DC', 'Х.Ю.', '96', 'ЛЁХА', '!!!', '☺'][(TR() * 9) | 0], w * TR(), h * (0.15 + TR() * 0.7), w * 0.3, h * 0.12, 'spray', GCOL[(TR() * 4) | 0]);
}

/* ---------------- texture content ---------------- */
const RG = {}; // regions in scenery atlas
const GR = {}; // regions in ground atlas

function drawBrick(c, w, h, base, mortar) {
  c.fillStyle = mortar; c.fillRect(0, 0, w, h);
  const bh = 4, bw = 9;
  for (let y = 0, row = 0; y < h; y += bh, row++) {
    for (let x = (row & 1) ? -bw / 2 : 0; x < w; x += bw) {
      const l = 0.9 + TR() * 0.14;
      c.fillStyle = base; c.globalAlpha = l > 1 ? 1 : l; c.fillRect(x + 0.5, y + 0.5, bw - 1, bh - 1); c.globalAlpha = 1;
    }
  }
  speck(c, w, h, 160, ['rgba(0,0,0,.12)', 'rgba(255,255,255,.12)'], 1, 2);
}

function buildAtlas() {
  atlasC = cnv(AS); emisC = cnv(AS / 2);
  A = atlasC.getContext('2d'); E = emisC.getContext('2d');
  E.fillStyle = '#000'; E.fillRect(0, 0, AS / 2, AS / 2);
  TC = cnv(1024, 512); TX = TC.getContext('2d');

  // ---- big cells first ----
  // garage fronts 256x192 (3.2 x 2.4 m)
  RG.garage = [];
  const doorCols = ['#8A4B2A', '#4F6B4A', '#2F5D8A', '#6E6D68', '#7a5a3a', '#4F6B4A', '#5b6f80', '#8A4B2A', '#3e5a48', '#6b4a3a'];
  for (let k = 0; k < 10; k++) RG.garage.push(cell(256, 192, (c, e, w, h) => {
    drawBrick(c, w, h, k % 3 === 0 ? '#c9c3b4' : '#a8a49a', '#8a867c');
    const dc = doorCols[k];
    c.fillStyle = dc; c.fillRect(14, 26, 228, 166);
    // rust & peeling
    for (let i = 0; i < 26; i++) blot(c, 14 + TR() * 228, 26 + TR() * 166, 6 + TR() * 26, TR() < 0.7 ? '#6e3a22' : '#a0a090', 0.55);
    speck(c, 228, 166, 400, ['rgba(60,30,15,.5)', 'rgba(255,255,255,.12)'], 1, 3);
    // ribs/frame
    c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 2; c.strokeRect(16, 28, 224, 162);
    c.beginPath(); c.moveTo(128, 26); c.lineTo(128, 192); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.moveTo(130, 26); c.lineTo(130, 192); c.stroke();
    if (k % 2) { c.strokeStyle = 'rgba(0,0,0,.4)'; c.strokeRect(150, 70, 70, 118); } // wicket
    // padlock bar
    c.fillStyle = '#3a3936'; c.fillRect(96, 112, 64, 6); c.fillStyle = '#5a5a58'; c.fillRect(122, 116, 12, 16);
    // number
    txt(c, '№' + (10 + k * 7), 40, 46, 60, 18, 'hand', '#e8e4da', { rot: 0 });
    graffiti(c, w, h, true, 100 + TR() * 40);
    streaks(c, w, h, 10, 'rgba(40,25,15,.6)', 0.6);
    c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, 186, w, 6);
  }));

  // kiosk fronts 256x256 (2.6 x 2.6 m) with lit sign band and lit shelves
  RG.kiosk = [];
  const kTexts = ['ПИВО · ВОДЫ · СИГАРЕТЫ', 'ПРОДУКТЫ 24 ЧАСА', 'КРУГЛОСУТОЧНО', 'Аудиокассеты', 'ГАЗЕТЫ · ЖУРНАЛЫ', 'ЛОТО-МИЛЛИОН'];
  const kCols = ['#2F5D8A', '#3E8C7E', '#b8352e', '#2F5D8A', '#d9d4c8', '#3E8C7E'];
  for (let k = 0; k < 6; k++) RG.kiosk.push(cell(256, 256, (c, e, w, h) => {
    const kc = kCols[k];
    c.fillStyle = kc; c.fillRect(0, 0, w, h);
    speck(c, w, h, 300, ['rgba(0,0,0,.15)', 'rgba(255,255,255,.08)'], 1, 3);
    // sign band
    c.fillStyle = k === 4 ? '#b8352e' : '#e8e2d0'; c.fillRect(6, 6, 244, 44);
    const tcol = k === 4 ? '#f2e6c8' : (k === 2 ? '#b8352e' : '#1f3550');
    txt(c, kTexts[k], 128, 29, 232, 30, 'sign', tcol);
    e.fillStyle = k === 4 ? '#702018' : '#a89a70'; e.fillRect(6, 6, 244, 44);
    txt(e, kTexts[k], 128, 29, 232, 30, 'sign', k === 4 ? '#ffe0a0' : '#402010');
    // windows with goods
    c.fillStyle = '#2a2620'; c.fillRect(10, 58, 236, 120);
    e.fillStyle = '#5a4020'; e.fillRect(10, 58, 236, 120);
    for (let row = 0; row < 3; row++) {
      const y = 62 + row * 39;
      c.fillStyle = '#6a5a40'; c.fillRect(10, y + 34, 236, 3);
      for (let x = 12; x < 244;) {
        const bw = 5 + TR() * 9, bh = 12 + TR() * 20;
        const col = ['#2e6a2e', '#6a3a12', '#c8b048', '#b02a20', '#2a4a8a', '#e0e0d0', '#d07a20', '#7a2a5a'][(TR() * 8) | 0];
        c.fillStyle = col; c.fillRect(x, y + 34 - bh, bw, bh);
        e.fillStyle = col; e.globalAlpha = 0.55; e.fillRect(x, y + 34 - bh, bw, bh); e.globalAlpha = 1;
        x += bw + 1 + TR() * 2;
      }
    }
    c.strokeStyle = '#1e1e1e'; c.lineWidth = 4;
    for (let x = 10; x <= 246; x += 59) { c.beginPath(); c.moveTo(x, 58); c.lineTo(x, 178); c.stroke(); }
    c.strokeRect(10, 58, 236, 120);
    // serving window
    c.fillStyle = '#e8e0c8'; c.fillRect(100, 150, 56, 28); e.fillStyle = '#c0a060'; e.fillRect(100, 150, 56, 28);
    c.fillStyle = '#444'; c.fillRect(96, 178, 64, 6);
    // lower panel + posters
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 184, w, 72);
    for (let i = 0; i < 3; i++) {
      const px = 8 + TR() * 200, py = 192 + TR() * 20;
      c.fillStyle = ['#e8e4d0', '#f0e0a0', '#d0d8e0'][i]; c.fillRect(px, py, 40, 50);
      txt(c, ['Куплю ваучер', 'Сдаю кв.', 'Котята'][i], px + 20, py + 12, 36, 9, 'sign', '#333', { rot: 0 });
      for (let j = 0; j < 5; j++) { c.fillStyle = '#999'; c.fillRect(px + 2 + j * 8, py + 40, 1, 10); }
    }
    graffiti(c, w, 72, true, 230);
  }));

  // fence ПО-2 panels 256x128 (4 x 2 m)
  RG.fence = [];
  for (let k = 0; k < 8; k++) RG.fence.push(cell(256, 128, (c, e, w, h) => {
    c.fillStyle = '#9A9891'; c.fillRect(0, 0, w, h);
    speck(c, w, h, 900, ['#8a8880', '#a8a69e', '#7a7872'], 1, 2);
    c.lineWidth = 2;
    for (let i = -8; i < 16; i++) {
      c.strokeStyle = 'rgba(255,255,255,.22)'; c.beginPath(); c.moveTo(i * 24, 14); c.lineTo(i * 24 + 110, 124); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.moveTo(i * 24 + 110, 14); c.lineTo(i * 24, 124); c.stroke();
    }
    c.fillStyle = '#a8a69e'; c.fillRect(0, 0, w, 12); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, 12, w, 2);
    c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(w - 3, 0, 3, h);
    streaks(c, w, h, 14, 'rgba(40,40,35,.7)', 0.5);
    blot(c, TR() * w, h, 60, '#3a3428', 0.5);
    if (k < 7) graffiti(c, w, h, false);
  }));

  // plaster walls with graffiti 256x128
  RG.plaster = [];
  for (let k = 0; k < 4; k++) RG.plaster.push(cell(256, 128, (c, e, w, h) => {
    c.fillStyle = ['#a8a49a', '#b8aa90', '#9aa0a0', '#a89a88'][k]; c.fillRect(0, 0, w, h);
    speck(c, w, h, 800, ['rgba(0,0,0,.1)', 'rgba(255,255,255,.1)'], 1, 3);
    for (let i = 0; i < 6; i++) blot(c, TR() * w, TR() * h, 20 + TR() * 30, TR() < 0.5 ? '#6e6a60' : '#c8c4b8', 0.4);
    streaks(c, w, h, 10, 'rgba(40,40,35,.6)', 0.5);
    graffiti(c, w, h, false);
  }));

  // birch crown 256x256 (alpha)
  function branch(c, x, y, ang, len, wid, depth, droop) {
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
    c.lineWidth = wid; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + x2) / 2 + (TR() - 0.5) * len * 0.3, (y + y2) / 2, x2, y2); c.stroke();
    if (depth <= 0 || len < 6) {
      if (droop) { c.lineWidth = 1.2; c.beginPath(); c.moveTo(x2, y2); c.quadraticCurveTo(x2 + (TR() - 0.5) * 8, y2 + 10, x2 + (TR() - 0.5) * 6, y2 + 18 + TR() * 18); c.stroke(); }
      return;
    }
    const n = 2 + (TR() < 0.4 ? 1 : 0);
    for (let i = 0; i < n; i++) branch(c, x2, y2, ang + (TR() - 0.5) * 1.1, len * (0.62 + TR() * 0.2), Math.max(1.2, wid * 0.65), depth - 1, droop);
  }
  RG.birch = []; RG.poplar = [];
  for (let k = 0; k < 2; k++) RG.birch.push(cell(256, 256, (c) => {
    c.strokeStyle = '#3a3430'; c.lineCap = 'round';
    for (let i = 0; i < 5; i++) branch(c, 128 + (TR() - 0.5) * 6, 256 - i * 28, -Math.PI / 2 + (TR() - 0.5) * 1.6, 40 + TR() * 30, 5 - i * 0.6, 4, true);
    c.strokeStyle = '#e0dcd0'; c.lineWidth = 7; c.beginPath(); c.moveTo(128, 256); c.lineTo(128, 120); c.stroke();
    for (let i = 0; i < 40; i++) { c.fillStyle = ['#d9b53a', '#c88a2a', '#e0c050'][(TR() * 3) | 0]; c.fillRect(40 + TR() * 176, 40 + TR() * 170, 4, 3); }
  }));
  for (let k = 0; k < 2; k++) RG.poplar.push(cell(128, 256, (c) => {
    c.strokeStyle = '#2e2a26'; c.lineCap = 'round';
    for (let i = 0; i < 9; i++) branch(c, 64, 256 - i * 22, -Math.PI / 2 + (TR() - 0.5) * 0.7, 30 + TR() * 30, 4.5 - i * 0.3, 3, false);
    c.lineWidth = 8; c.beginPath(); c.moveTo(64, 256); c.lineTo(64, 40); c.stroke();
    for (let i = 0; i < 30; i++) { c.fillStyle = '#8a7a3a'; c.fillRect(30 + TR() * 68, 20 + TR() * 200, 3, 3); }
  }));
  RG.bush = cell(128, 64, (c) => {
    c.strokeStyle = '#3a3026'; c.lineCap = 'round';
    for (let i = 0; i < 14; i++) branch(c, 20 + TR() * 88, 64, -Math.PI / 2 + (TR() - 0.5) * 1.6, 14 + TR() * 12, 2.5, 3, false);
    for (let i = 0; i < 40; i++) { c.fillStyle = ['#8a5a2a', '#6a6a3a', '#a07030'][(TR() * 3) | 0]; c.fillRect(TR() * 128, 10 + TR() * 54, 3, 2); }
  });

  // facade blanks 128x128 (3 x 2.7 m)
  RG.brick = cell(128, 128, (c, e, w, h) => { drawBrick(c, w, h, '#f0ebe2', '#cfc8ba'); streaks(c, w, h, 6, 'rgba(60,55,45,.5)', 0.35); });
  RG.panel = cell(128, 128, (c, e, w, h) => {
    c.fillStyle = '#e6e3dc'; c.fillRect(0, 0, w, h); speck(c, w, h, 700, ['#d0cdc4', '#f4f2ec', '#bcb8b0'], 1, 2);
    c.fillStyle = '#4a4844'; c.fillRect(0, h - 4, w, 4); c.fillRect(w - 4, 0, 4, h);
    c.fillStyle = 'rgba(40,40,40,.25)'; c.fillRect(0, h - 10, w, 6); c.fillRect(w - 10, 0, 6, h);
    streaks(c, w, h, 8, 'rgba(60,58,50,.6)', 0.4);
  });
  RG.plinth = cell(128, 32, (c, e, w, h) => {
    c.fillStyle = '#8f8c86'; c.fillRect(0, 0, w, h); speck(c, w, h, 300, ['#7a7872', '#a09c96', '#6a6862'], 1, 2);
    c.fillStyle = '#222'; c.fillRect(54, 10, 20, 12); c.fillStyle = '#555'; for (let i = 0; i < 4; i++) c.fillRect(56 + i * 5, 10, 1, 12);
    blot(c, 20, 32, 30, '#3a3428', 0.5);
  });

  // windows 64x64 (1.5 x 1.5 m)
  function windowCell(st) {
    return cell(64, 64, (c, e, w, h) => {
      c.fillStyle = '#d6d0c2'; c.fillRect(0, 0, w, h);                 // frame
      c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, 0, w, 3); c.fillRect(0, 0, 3, h);
      const gx = 6, gy = 6, gw = 52, gh = 52;
      const lit = st.lit;
      if (lit) {
        c.fillStyle = '#3a3020'; c.fillRect(gx, gy, gw, gh);
        const g = e.createLinearGradient(0, gy, 0, gy + gh); g.addColorStop(0, lit[0]); g.addColorStop(1, lit[1]);
        e.fillStyle = g; e.fillRect(gx, gy, gw, gh);
        if (st.lamp) { blot(e, 32, 18, 14, '#fff0c0', 0.9); }
      } else {
        const g = c.createLinearGradient(0, gy, 0, gy + gh); g.addColorStop(0, '#59606a'); g.addColorStop(0.5, '#30353c'); g.addColorStop(1, '#22262b');
        c.fillStyle = g; c.fillRect(gx, gy, gw, gh);
        c.fillStyle = 'rgba(255,255,255,.06)'; c.beginPath(); c.moveTo(gx, gy + gh); c.lineTo(gx + 20, gy); c.lineTo(gx + 34, gy); c.lineTo(gx + 14, gy + gh); c.fill();
      }
      if (st.tulle) {
        for (const ctx of lit ? [c, e] : [c]) {
          ctx.save(); ctx.globalAlpha = lit ? 0.35 : 0.3; ctx.fillStyle = lit ? '#000' : '#c8c4b8';
          for (let x = gx; x < gx + gw; x += 4) ctx.fillRect(x, gy, 2, gh);
          ctx.restore();
        }
      }
      if (st.drape) {
        c.fillStyle = st.drape; c.fillRect(gx, gy, 14, gh); c.fillRect(gx + gw - 14, gy, 14, gh);
        if (lit) { e.fillStyle = '#301808'; e.fillRect(gx, gy, 14, gh); e.fillRect(gx + gw - 14, gy, 14, gh); }
      }
      if (st.full) { c.fillStyle = st.full; c.fillRect(gx, gy, gw, gh); if (lit) { e.fillStyle = st.fullE; e.fillRect(gx, gy, gw, gh); } }
      if (st.plant) {
        for (const ctx of lit ? [c, e] : [c]) {
          ctx.fillStyle = ctx === c ? '#2e4a22' : '#100c04';
          for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(12 + i * 8 + TR() * 4, gy + gh - 8 - TR() * 10, 5 + TR() * 4, 0, 6.3); ctx.fill(); }
          ctx.fillStyle = ctx === c ? '#8a4a2a' : '#100804'; ctx.fillRect(14, gy + gh - 8, 12, 8); ctx.fillRect(38, gy + gh - 8, 12, 8);
        }
      }
      if (st.paper) { c.fillStyle = '#b8b0a0'; c.fillRect(gx + 2, gy + 20, 24, 30); c.fillStyle = 'rgba(0,0,0,.4)'; for (let i = 0; i < 6; i++) c.fillRect(gx + 4, gy + 24 + i * 4, 18, 1); }
      // mullions (Soviet T-window)
      c.fillStyle = '#d6d0c2'; c.fillRect(30, gy, 4, gh); c.fillRect(gx, 22, gw, 4); c.fillRect(46, 26, 3, gh - 20);
      e.fillStyle = '#000'; e.fillRect(30, gy, 4, gh); e.fillRect(gx, 22, gw, 4);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(34, gy, 1, gh); c.fillRect(gx, 26, gw, 1);
      c.fillStyle = '#9a968c'; c.fillRect(0, 58, 64, 6); // sill
    });
  }
  const WARM = ['#ffd890', '#e8a050'], WARM2 = ['#ffe0a0', '#ffc070'], COLD = ['#a8c4f0', '#6080b0'], ORANGE = ['#ffb060', '#d06020'];
  RG.win = {
    dark: windowCell({}), darkTulle: windowCell({ tulle: 1 }), darkPlant: windowCell({ plant: 1, tulle: 1 }), darkDrape: windowCell({ drape: '#5a3030', tulle: 1 }),
    paper: windowCell({ paper: 1 }),
    warm: windowCell({ lit: WARM, lamp: 1 }), warmTulle: windowCell({ lit: WARM2, tulle: 1 }), warmDrape: windowCell({ lit: WARM, drape: '#7a3020' }),
    warmGreen: windowCell({ lit: WARM2, drape: '#3a5a30', tulle: 1 }), orange: windowCell({ lit: ORANGE, full: '#8a3a1a', fullE: '#c05018' }),
    tv: windowCell({ lit: COLD, tulle: 1 }), warmPlant: windowCell({ lit: WARM, plant: 1 }),
  };
  RG.stairLit = cell(32, 64, (c, e) => { c.fillStyle = '#d6d0c2'; c.fillRect(0, 0, 32, 64); c.fillStyle = '#3a3020'; c.fillRect(4, 4, 24, 56); e.fillStyle = '#b09050'; e.fillRect(4, 4, 24, 56); c.fillStyle = '#d6d0c2'; c.fillRect(4, 30, 24, 3); e.fillStyle = '#000'; e.fillRect(4, 30, 24, 3); });
  RG.stairDark = cell(32, 64, (c) => { c.fillStyle = '#d6d0c2'; c.fillRect(0, 0, 32, 64); c.fillStyle = '#2a2e34'; c.fillRect(4, 4, 24, 56); c.fillStyle = '#d6d0c2'; c.fillRect(4, 30, 24, 3); c.fillStyle = '#ccc'; c.fillRect(6, 40, 8, 10); });

  // entrance doors 96x160 (1.5 x 2.6 m)
  RG.door = [];
  for (let k = 0; k < 4; k++) RG.door.push(cell(96, 160, (c, e, w, h) => {
    c.fillStyle = '#8f8c86'; c.fillRect(0, 0, w, h); speck(c, w, h, 300, ['#7a7872', '#a09c96'], 1, 2);
    const dc = ['#5a3a2a', '#4a5058', '#6a4a30', '#3e4a40'][k];
    c.fillStyle = '#2a2826'; c.fillRect(14, 36, 68, 124);
    c.fillStyle = dc; c.fillRect(17, 39, 62, 121);
    for (let i = 0; i < 10; i++) blot(c, 17 + TR() * 62, 40 + TR() * 120, 6 + TR() * 10, '#3a2618', 0.5);
    c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 2; c.strokeRect(22, 46, 52, 50); c.strokeRect(22, 104, 52, 50);
    c.fillStyle = '#c8c4b8'; c.fillRect(68, 96, 4, 14); // handle
    c.fillStyle = '#2a2a2a'; c.fillRect(84, 80, 8, 14); c.fillStyle = '#7a7a70'; c.fillRect(85, 82, 6, 4); // buzzer
    // plate
    c.fillStyle = '#e8e6de'; c.fillRect(18, 6, 60, 24); c.strokeStyle = '#2F5D8A'; c.lineWidth = 2; c.strokeRect(19, 7, 58, 22);
    txt(c, 'ПОДЪЕЗД ' + (k + 1), 48, 14, 54, 9, 'sign', '#2F5D8A');
    txt(c, 'кв. ' + (k * 20 + 1) + '–' + (k * 20 + 20), 48, 24, 54, 8, 'sign', '#2F5D8A');
    // bulb
    c.fillStyle = '#ffe8b0'; c.beginPath(); c.arc(48, 34, 3, 0, 6.3); c.fill(); blot(e, 48, 34, 12, '#ffcf80', 1);
    // flyer
    c.fillStyle = '#efe8d8'; c.fillRect(2, 70, 11, 15); c.fillStyle = '#888'; c.fillRect(3, 73, 8, 1); c.fillRect(3, 76, 8, 1);
    graffiti(c, w, h * 0.5, false, 120);
  }));

  // balcony fronts 128x112 (3 x 2.6 m); top 64px is the glazing zone
  function laundry(c, y, w) {
    c.strokeStyle = '#333'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
    for (let x = 4; x < w - 10;) {
      const cw = 10 + TR() * 16, ch = 12 + TR() * 20;
      c.fillStyle = ['#e8e4da', '#b8352e', '#2F5D8A', '#d9b53a', '#e8e4da', '#7a9ac0', '#d8a0a8', '#5a7a4a'][(TR() * 8) | 0];
      c.fillRect(x, y, cw, ch); c.fillStyle = 'rgba(0,0,0,.15)'; c.fillRect(x, y + ch - 3, cw, 3);
      x += cw + 2 + TR() * 6;
    }
  }
  function parapet(c, col, kind) {
    c.fillStyle = col; c.fillRect(0, 64, 128, 48);
    if (kind === 'corr') { c.fillStyle = 'rgba(0,0,0,.18)'; for (let x = 0; x < 128; x += 6) c.fillRect(x, 64, 3, 48); }
    if (kind === 'lattice') { c.clearRect(0, 64, 128, 48); c.fillStyle = col; c.fillRect(0, 64, 128, 4); c.fillRect(0, 106, 128, 6); for (let x = 2; x < 128; x += 9) c.fillRect(x, 64, 3, 48); }
    speck(c, 128, 48, 80, ['rgba(0,0,0,.2)', 'rgba(255,255,255,.1)'], 1, 3);
    c.fillStyle = 'rgba(0,0,0,.4)'; c.fillRect(0, 64, 128, 2);
  }
  function glazing(c, e, frame, panes, litPane) {
    c.fillStyle = frame; c.fillRect(0, 0, 128, 64);
    const pw = 128 / panes;
    for (let i = 0; i < panes; i++) {
      const lit = i === litPane;
      c.fillStyle = lit ? '#3a3020' : (TR() < 0.5 ? '#2c3138' : '#3a4048'); c.fillRect(i * pw + 3, 3, pw - 6, 58);
      if (lit) { e.fillStyle = '#d0a060'; e.fillRect(i * pw + 3, 3, pw - 6, 58); }
      c.fillStyle = frame; c.fillRect(i * pw + 3, 22, pw - 6, 3);
      if (!lit && TR() < 0.3) { c.fillStyle = '#9a8a70'; c.fillRect(i * pw + 6, 30, pw - 12, 30); } // junk
    }
  }
  RG.balc = [
    cell(128, 112, (c, e) => { parapet(c, '#9aa89a', 'corr'); laundry(c, 12, 128); }),
    cell(128, 112, (c, e) => { glazing(c, e, '#6a4a30', 6, -1); parapet(c, '#8a8880', 'corr'); }),
    cell(128, 112, (c, e) => { glazing(c, e, '#e8e6e0', 4, 1); parapet(c, '#e0dcd4', 'flat'); }),
    cell(128, 112, (c, e) => { glazing(c, e, '#7a5a3a', 5, 3); parapet(c, '#2F5D8A', 'flat'); }),
    cell(128, 112, (c, e) => { parapet(c, '#3a3936', 'lattice'); laundry(c, 20, 128); c.fillStyle = '#4a6a3a'; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(16 + i * 30, 100, 8, 0, 6.3); c.fill(); } }),
    cell(128, 112, (c, e) => { glazing(c, e, '#8a6a4a', 6, 2); parapet(c, '#b8352e', 'corr'); c.fillStyle = '#ddd'; c.fillRect(100, 24, 4, 60); c.fillRect(106, 20, 4, 64); }),
  ];

  // signs 256x64
  RG.sign = [];
  const sgn = [['ВИДЕОПРОКАТ', '#1f3550', '#e8d070', 1], ['Обмен валюты', '#e8e2d0', '#b8352e', 1], ['АПТЕКА', '#e8e2d0', '#2a7a4a', 1], ['Ремонт обуви', '#d9b53a', '#262422', 0],
    ['ШИНОМОНТАЖ', '#e8e2d0', '#262422', 0], ['ПРОДУКТЫ', '#2F5D8A', '#f2e6c8', 1], ['Ремонт телевизоров', '#3E8C7E', '#f2f0e8', 0], ['ХЛЕБ', '#8A4B2A', '#f2e6c8', 1]];
  for (const [t, bg, fg, lit] of sgn) RG.sign.push(cell(256, 64, (c, e, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h); speck(c, w, h, 200, ['rgba(0,0,0,.15)', 'rgba(255,255,255,.1)'], 1, 3);
    c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4);
    txt(c, t, w / 2, h / 2 + 2, w - 24, 40, 'sign', fg);
    if (lit) { e.fillStyle = '#181410'; e.fillRect(0, 0, w, h); txt(e, t, w / 2, h / 2 + 2, w - 24, 40, 'sign', fg, { glow: fg }); }
    streaks(c, w, h, 5, 'rgba(40,30,20,.6)', 0.5);
  }));
  RG.platSign = cell(256, 64, (c, e, w, h) => { c.fillStyle = '#2F5D8A'; c.fillRect(0, 0, w, h); c.strokeStyle = '#e8e4da'; c.lineWidth = 3; c.strokeRect(4, 4, w - 8, h - 8); txt(c, 'ПЛАТФОРМА 47 км', w / 2, h / 2 + 2, w - 24, 34, 'sign', '#f2f0e8'); });
  RG.noCross = cell(256, 64, (c, e, w, h) => { c.fillStyle = '#e8e4da'; c.fillRect(0, 0, w, h); c.fillStyle = '#b8352e'; c.fillRect(0, 0, w, 8); c.fillRect(0, h - 8, w, 8); txt(c, 'Переход через пути запрещён', w / 2, h / 2, w - 20, 26, 'sign', '#b8352e'); });
  RG.danger = cell(64, 64, (c, e, w, h) => {
    c.fillStyle = '#e8e4da'; c.fillRect(0, 0, w, h); c.fillStyle = '#d9b53a'; c.beginPath(); c.moveTo(32, 4); c.lineTo(60, 40); c.lineTo(4, 40); c.fill();
    c.fillStyle = '#262422'; c.font = 'bold 26px sans-serif'; c.textAlign = 'center'; c.fillText('⚡', 32, 38);
    txt(c, 'Не влезай –', 32, 48, 60, 9, 'sign', '#b8352e'); txt(c, 'убьёт!', 32, 58, 60, 9, 'sign', '#b8352e');
  });
  RG.phone = cell(64, 160, (c, e, w, h) => {
    c.fillStyle = '#b8352e'; c.fillRect(0, 0, w, h); c.fillStyle = '#e8e2d0'; c.fillRect(4, 6, 56, 18); txt(c, 'ТАКСОФОН', 32, 15, 52, 11, 'sign', '#b8352e');
    e.fillStyle = '#504030'; e.fillRect(4, 6, 56, 18);
    c.fillStyle = '#2c3138'; for (let i = 0; i < 4; i++) c.fillRect(8, 30 + i * 30, 48, 26);
    c.fillStyle = '#1a1a1a'; c.fillRect(24, 70, 16, 24); speck(c, w, h, 100, ['rgba(0,0,0,.3)'], 1, 3);
  });
  RG.shopWin = cell(128, 128, (c, e, w, h) => {
    c.fillStyle = '#8f8c86'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#3a3020'; c.fillRect(8, 16, 112, 96); e.fillStyle = '#d0b070'; e.fillRect(8, 16, 112, 96);
    for (let i = 0; i < 40; i++) { const col = ['#c8b048', '#b02a20', '#2a4a8a', '#e0e0d0', '#d07a20'][(TR() * 5) | 0]; c.fillStyle = col; const x = 12 + TR() * 100, y = 50 + TR() * 56; c.fillRect(x, y, 6, 8); e.fillStyle = col; e.fillRect(x, y, 6, 8); }
    c.fillStyle = '#d6d0c2'; c.fillRect(62, 16, 4, 96); c.fillRect(8, 40, 112, 3); e.fillStyle = '#000'; e.fillRect(62, 16, 4, 96);
    txt(c, ['ХЛЕБ', 'МОЛОКО', 'ВИНО', 'СОКИ'][(TR() * 4) | 0], 64, 30, 100, 16, 'sign', '#b8352e');
  });
  RG.poster = [];
  for (const t of ['Куплю ваучер', 'Сдаю квартиру', 'Котята в добрые руки', 'Ремонт телевизоров']) RG.poster.push(cell(64, 80, (c, e, w, h) => {
    c.fillStyle = '#ece6d4'; c.fillRect(0, 0, w, h); txt(c, t.split(' ')[0], 32, 14, 58, 12, 'sign', '#222'); txt(c, t.split(' ').slice(1).join(' '), 32, 30, 58, 9, 'sign', '#333');
    for (let i = 0; i < 7; i++) { c.fillStyle = '#bbb'; c.fillRect(2 + i * 9, 56, 1, 24); }
    c.fillStyle = 'rgba(0,0,0,.2)'; c.fillRect(0, 54, 64, 1);
  }));
  RG.carpet = cell(64, 96, (c) => {
    c.fillStyle = '#7a1e1a'; c.fillRect(0, 0, 64, 96); c.strokeStyle = '#d9b53a'; c.lineWidth = 3; c.strokeRect(5, 5, 54, 86);
    c.fillStyle = '#1f2a4a'; c.beginPath(); c.moveTo(32, 18); c.lineTo(52, 48); c.lineTo(32, 78); c.lineTo(12, 48); c.fill();
    c.fillStyle = '#d9b53a'; c.beginPath(); c.arc(32, 48, 8, 0, 6.3); c.fill(); speck(c, 64, 96, 200, ['#5a1210', '#9a3a2a'], 1, 2);
  });
  RG.bark = cell(32, 128, (c) => { c.fillStyle = '#e4e0d6'; c.fillRect(0, 0, 32, 128); c.fillStyle = '#26221e'; for (let i = 0; i < 30; i++) c.fillRect(TR() * 32, TR() * 128, 3 + TR() * 8, 1 + TR() * 2); });
  RG.laundry = cell(128, 48, (c) => laundry(c, 4, 128));
  RG.lampHead = cell(32, 16, (c, e) => { c.fillStyle = '#ffd890'; c.fillRect(0, 0, 32, 16); e.fillStyle = '#ffb860'; e.fillRect(0, 0, 32, 16); });
  RG.white = cell(16, 16, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 16, 16); });
  RG.lit = cell(16, 16, (c, e) => { c.fillStyle = '#ffe0a0'; c.fillRect(0, 0, 16, 16); e.fillStyle = '#ffd890'; e.fillRect(0, 0, 16, 16); });
  RG.trafo = cell(128, 128, (c, e, w, h) => { c.fillStyle = '#9aa29a'; c.fillRect(0, 0, w, h); speck(c, w, h, 400, ['rgba(0,0,0,.15)'], 1, 3); c.strokeStyle = '#555'; c.lineWidth = 3; c.strokeRect(20, 30, 88, 98); c.strokeRect(64, 30, 1, 98); graffiti(c, w, h, false, 90); });
  // ---- prospekt (trams) ----
  // stalinka plaster with rustication 128x128 (3.6 × 3.2 m)
  RG.stucco = cell(128, 128, (c, e, w, h) => {
    c.fillStyle = '#ddd2b8'; c.fillRect(0, 0, w, h); speck(c, w, h, 900, ['#cfc3a6', '#e8dfca', '#b8ab90'], 1, 2);
    streaks(c, w, h, 7, 'rgba(70,60,45,.55)', 0.35);
    for (let i = 0; i < 3; i++) blot(c, TR() * w, TR() * h, 16 + TR() * 20, '#a89a80', 0.3);
  });
  RG.rust = cell(128, 128, (c, e, w, h) => {
    c.fillStyle = '#b9ae96'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(0, y, w, 2); for (let x = ((y / 16) & 1) * 32; x < w; x += 64) c.fillRect(x, y, 2, 16); }
    speck(c, w, h, 700, ['#a89c84', '#c8bea8', '#8a806c'], 1, 2); streaks(c, w, h, 6, 'rgba(60,50,40,.6)', 0.4);
  });
  function stalWin(lit) {
    return cell(64, 96, (c, e, w, h) => {
      c.fillStyle = '#ddd2b8'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#c8bca0'; c.beginPath(); c.moveTo(2, 18); c.lineTo(32, 4); c.lineTo(62, 18); c.fill(); // sandrik
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(2, 18, 60, 3);
      c.fillStyle = '#f0ece2'; c.fillRect(8, 22, 48, 66);
      if (lit) { c.fillStyle = '#3a3020'; c.fillRect(12, 26, 40, 58); const g = e.createLinearGradient(0, 26, 0, 84); g.addColorStop(0, lit[0]); g.addColorStop(1, lit[1]); e.fillStyle = g; e.fillRect(12, 26, 40, 58); }
      else { const g = c.createLinearGradient(0, 26, 0, 84); g.addColorStop(0, '#5a616c'); g.addColorStop(1, '#23272c'); c.fillStyle = g; c.fillRect(12, 26, 40, 58); }
      if (TR() < 0.5) { for (const ctx of lit ? [c, e] : [c]) { ctx.save(); ctx.globalAlpha = 0.3; ctx.fillStyle = lit ? '#000' : '#c8c4b8'; for (let x = 12; x < 52; x += 4) ctx.fillRect(x, 26, 2, 58); ctx.restore(); } }
      c.fillStyle = '#f0ece2'; c.fillRect(30, 26, 4, 58); c.fillRect(12, 44, 40, 4); e.fillStyle = '#000'; e.fillRect(30, 26, 4, 58); e.fillRect(12, 44, 40, 4);
      c.fillStyle = '#b8ab90'; c.fillRect(4, 88, 56, 6);
    });
  }
  RG.stalWin = [stalWin(null), stalWin(null), stalWin(['#ffd890', '#e8a050']), stalWin(['#ffe0a0', '#ffc070']), stalWin(['#a8c4f0', '#6080b0'])];
  // shop signs for prospekt
  RG.sign2 = [];
  for (const [t, bg, fg] of [['ГАСТРОНОМ', '#b8352e', '#f6eed8'], ['УНИВЕРМАГ', '#2F5D8A', '#f2e6c8'], ['ПАРИКМАХЕРСКАЯ', '#e8e2d0', '#2F5D8A'], ['СБЕРКАССА', '#3E8C7E', '#f2f0e8'],
    ['КНИГИ', '#8A4B2A', '#f2e6c8'], ['ГАЗЕТЫ · ЖУРНАЛЫ', '#e8e2d0', '#b8352e'], ['Ремонт часов', '#d9b53a', '#262422'], ['КАФЕ «ВСТРЕЧА»', '#5a3a5a', '#ffd8a0']]) RG.sign2.push(cell(256, 64, (c, e, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h); speck(c, w, h, 200, ['rgba(0,0,0,.15)', 'rgba(255,255,255,.1)'], 1, 3);
    c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4);
    txt(c, t, w / 2, h / 2 + 2, w - 24, 40, 'sign', fg);
    e.fillStyle = '#141010'; e.fillRect(0, 0, w, h); txt(e, t, w / 2, h / 2 + 2, w - 24, 40, 'sign', fg, { glow: fg });
    streaks(c, w, h, 4, 'rgba(40,30,20,.6)', 0.5);
  }));
  // rooftop slogan (red neon letters on a steel frame), alpha cut-out
  RG.slogan = [];
  for (const t of ['МИРУ — МИР!', 'СЛАВА ТРУДУ!', 'ГАСТРОНОМ']) RG.slogan.push(cell(512, 64, (c, e, w, h) => {
    c.clearRect(0, 0, w, h);
    txt(c, t, w / 2, h / 2 + 2, w - 16, 56, 'sign', '#d8392e');
    txt(e, t, w / 2, h / 2 + 2, w - 16, 56, 'sign', '#ff5a3a', { glow: '#ff3a20' });
  }));
  // tram stop: mosaic back wall 256x128, «ОСТАНОВКА» plate 256x48, stop sign «Т» 64x96
  RG.mosaic = cell(256, 128, (c, e, w, h) => {
    for (let y = 0; y < h; y += 6) for (let x = 0; x < w; x += 6) {
      const cx = x - 128, cy = y - 70, d = Math.hypot(cx, cy * 1.6);
      let col = '#2F5D8A';
      if (d < 34) col = TR() < 0.85 ? '#e0a83a' : '#d9b53a';           // sun
      else if (d < 44 && ((Math.atan2(cy, cx) * 8 / Math.PI) | 0) % 2 === 0) col = '#d9b53a';
      else if (y > 96) col = (((x / 18) | 0) + ((y / 12) | 0)) % 2 ? '#3E8C7E' : '#4F6B4A';
      else if (y < 30) col = '#7a9ac0';
      if ((x > 30 && x < 70 && y > 40 && y < 60 && (x + y) % 18 < 9) || (x > 190 && x < 230 && y > 30 && y < 50 && (x - y) % 18 < 9)) col = '#e8e4da'; // birds
      c.fillStyle = col; c.fillRect(x, y, 5, 5); c.fillStyle = 'rgba(0,0,0,' + (TR() * 0.2) + ')'; c.fillRect(x, y, 5, 5);
    }
    speck(c, w, h, 200, ['rgba(255,255,255,.15)'], 1, 2);
    graffiti(c, w, h, true, 104);
  });
  RG.stopPlate = cell(256, 48, (c, e, w, h) => {
    c.fillStyle = '#f2f0e8'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2F5D8A'; c.lineWidth = 4; c.strokeRect(3, 3, w - 6, h - 6);
    txt(c, 'ОСТАНОВКА', w / 2, h / 2 + 2, w - 30, 32, 'sign', '#2F5D8A');
    e.fillStyle = '#303028'; e.fillRect(0, 0, w, h);
  });
  RG.stopSign = cell(64, 96, (c, e, w, h) => {
    c.fillStyle = '#f2f0e8'; c.fillRect(0, 0, w, h); c.strokeStyle = '#b8352e'; c.lineWidth = 4; c.strokeRect(3, 3, w - 6, 58);
    txt(c, 'Т', w / 2, 34, 50, 46, 'sign', '#b8352e');
    c.fillStyle = '#2F5D8A'; c.fillRect(3, 66, w - 6, 27); txt(c, '7  23', w / 2, 80, 54, 18, 'sign', '#f2f0e8');
  });
  RG.schedule = cell(64, 64, (c, e, w, h) => {
    c.fillStyle = '#e8e4d8'; c.fillRect(0, 0, w, h); txt(c, 'Трамвай 7', 32, 8, 60, 8, 'sign', '#222');
    for (let i = 0; i < 9; i++) { c.fillStyle = '#555'; c.fillRect(6, 16 + i * 5, 20 + TR() * 30, 1.5); }
  });
  // white center uv
  const wr = RG.white; RG.W = { u0: (wr.u0 + wr.u1) / 2, u1: (wr.u0 + wr.u1) / 2, v0: (wr.v0 + wr.v1) / 2, v1: (wr.v0 + wr.v1) / 2 };
}

/* ---------------- ground atlas ---------------- */
const GS = 2048;
function buildGround() {
  const gc = cnv(GS), g = gc.getContext('2d');
  const tiles = {};
  function tile(name, x, y, w, h, draw) {
    g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); draw(g, w, h); g.restore();
    GR[name] = reg({ x, y, w, h }, GS, 0.5);
  }
  const leafCols = ['#c88a2a', '#a85a22', '#d9b53a', '#7a4a22', '#8a6a30', '#b07a28'];
  function leaves(c, w, h, n, edge) {
    for (let i = 0; i < n; i++) {
      let x = TR() * w; if (edge && TR() < 0.75) x = TR() < 0.5 ? TR() * edge : w - TR() * edge;
      c.save(); c.translate(x, TR() * h); c.rotate(TR() * 6.3); c.fillStyle = leafCols[(TR() * leafCols.length) | 0];
      c.beginPath(); c.ellipse(0, 0, 5 + TR() * 4, 2.5 + TR() * 2, 0, 0, 6.3); c.fill(); c.restore();
    }
  }
  function crack(c, x, y, len, wd) {
    c.strokeStyle = '#2a2a2c'; c.lineWidth = wd; c.beginPath(); c.moveTo(x, y);
    let a = TR() * 6.3;
    for (let i = 0; i < len; i++) { a += (TR() - 0.5) * 0.9; x += Math.cos(a) * 8; y += Math.sin(a) * 8; c.lineTo(x, y); if (TR() < 0.08) crack(c, x, y, len * 0.3 | 0, wd * 0.7); }
    c.stroke();
  }
  function pothole(c, x, y, r, puddle) {
    c.fillStyle = '#2c2b2d'; c.beginPath();
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, rr = r * (0.7 + TR() * 0.5); c.lineTo(x + Math.cos(a) * rr * 1.4, y + Math.sin(a) * rr); }
    c.fill();
    if (puddle) {
      const gr = c.createLinearGradient(x - r, y - r, x + r, y + r); gr.addColorStop(0, '#7a8494'); gr.addColorStop(1, '#4a5260');
      c.fillStyle = gr; c.beginPath(); c.ellipse(x, y, r * 1.1, r * 0.7, 0, 0, 6.3); c.fill();
      c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x - r * 0.6, y - 3, r * 1.1, 2);
    }
    speck(c, 0, 0, 0, ['#000'], 1, 1);
  }
  function asphalt(c, w, h, base, kind) {
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    speck(c, w, h, 26000, ['#6a6a6c', '#3e3d40', '#58575a', '#747270', '#4a4846'], 1, 2.2);
    for (let i = 0; i < 14; i++) blot(c, TR() * w, TR() * h, 40 + TR() * 120, TR() < 0.6 ? '#2e2d30' : '#7a7876', 0.18);
    // patches
    const np = kind === 'A' ? 1 : 3;
    for (let i = 0; i < np; i++) {
      const pw = 120 + TR() * 260, ph = 80 + TR() * 200, px = TR() * (w - pw), py = TR() * (h - ph);
      c.fillStyle = kind === 'C' ? '#3c3a38' : '#424145'; c.beginPath();
      c.moveTo(px, py); c.lineTo(px + pw, py + (TR() - 0.5) * 10); c.lineTo(px + pw + (TR() - 0.5) * 10, py + ph); c.lineTo(px, py + ph); c.fill();
      speck(c, w, h, 0, ['#000'], 1, 1);
      c.save(); c.beginPath(); c.rect(px, py, pw, ph); c.clip(); speck({ fillRect: (x, y, s1, s2) => c.fillRect(px + x, py + y, s1, s2), set fillStyle(v) { c.fillStyle = v; }, save() { }, restore() { } }, pw, ph, pw * ph / 25, ['#555456', '#353436'], 1, 2); c.restore();
      c.strokeStyle = 'rgba(20,20,20,.6)'; c.lineWidth = 2; c.strokeRect(px, py, pw, ph);
    }
    // lane markings (faded), lane dividers at x = ±1.2 m
    if (kind !== 'C') {
      c.fillStyle = 'rgba(214,208,190,0.42)';
      for (const mx of [366, 658]) c.fillRect(mx - 7, 30, 14, 250);
      speck(c, w, h, 5000, [base], 2, 4);
    }
    const nc = kind === 'A' ? 5 : 10;
    for (let i = 0; i < nc; i++) crack(c, TR() * w, TR() * h, 10 + TR() * 30, 1.5 + TR());
    if (kind !== 'A') { pothole(c, 150 + TR() * 700, 80 + TR() * 350, 22 + TR() * 18, true); if (kind === 'C') pothole(c, TR() * w, TR() * h, 30, true); }
    if (kind === 'A') { // manhole
      c.fillStyle = '#323134'; c.beginPath(); c.arc(820, 380, 42, 0, 6.3); c.fill(); c.strokeStyle = '#555'; c.lineWidth = 3; c.stroke();
      c.strokeStyle = '#4a4a4c'; c.lineWidth = 2; for (let i = -30; i <= 30; i += 10) { c.beginPath(); c.moveTo(790, 380 + i); c.lineTo(850, 380 + i); c.stroke(); }
    }
    // dirt along edges
    for (const ex of [0, w]) { const gr = c.createLinearGradient(ex, 0, ex === 0 ? 70 : w - 70, 0); gr.addColorStop(0, 'rgba(50,42,32,.75)'); gr.addColorStop(1, 'rgba(50,42,32,0)'); c.fillStyle = gr; c.fillRect(ex === 0 ? 0 : w - 70, 0, 70, h); }
    leaves(c, w, h, kind === 'C' ? 90 : 140, 110);
  }
  tile('asphA', 0, 0, 1024, 512, (c, w, h) => asphalt(c, w, h, '#58575a', 'A'));
  tile('asphB', 0, 512, 1024, 512, (c, w, h) => asphalt(c, w, h, '#525154', 'B'));
  tile('asphC', 0, 1024, 1024, 512, (c, w, h) => asphalt(c, w, h, '#4d4a46', 'C'));
  tile('rail', 0, 1536, 1024, 512, (c, w, h) => {
    c.fillStyle = '#5b5650'; c.fillRect(0, 0, w, h);
    speck(c, w, h, 40000, ['#6e6860', '#48443e', '#7a746a', '#3a3632', '#5e5048'], 2, 4);
    for (const lx of [219, 512, 805]) {
      for (let i = 0; i < 7; i++) {
        const y = i * 73 + 20;
        c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(lx - 134, y + 4, 268, 28);
        c.fillStyle = TR() < 0.15 ? '#5a4a3a' : '#8a8780'; c.fillRect(lx - 134, y, 268, 26);
        speck(c, 0, 0, 0, ['#000'], 1, 1);
        c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(lx - 134, y + 20, 268, 6);
      }
      blot(c, lx, h / 2, 140, '#2a2622', 0.25);
    }
    speck(c, w, h, 3000, ['#6e6860', '#48443e', '#7a746a'], 2, 4);
    leaves(c, w, h, 50, 0);
  });
  tile('walkA', 1024, 0, 1024, 512, (c, w, h) => {
    c.fillStyle = '#6c6a66'; c.fillRect(0, 0, w, h);
    speck(c, w, h, 22000, ['#7c7a76', '#5a5854', '#86837e', '#4e4c48'], 1, 2.2);
    for (let i = 0; i < 8; i++) crack(c, TR() * w, TR() * h, 12 + TR() * 20, 1.5);
    for (let i = 0; i < 10; i++) blot(c, TR() * w, TR() * h, 50 + TR() * 80, '#3a3630', 0.2);
    leaves(c, w, h, 260, 0);
  });
  tile('walkB', 1024, 512, 1024, 512, (c, w, h) => {
    c.fillStyle = '#6a6864'; c.fillRect(0, 0, w, h);
    speck(c, w, h, 22000, ['#7c7a76', '#5a5854', '#86837e', '#4e4c48'], 1, 2.2);
    // hopscotch «классики» in chalk (drawn along u = z)
    c.save(); c.globalAlpha = 0.6; c.strokeStyle = '#ece6d6'; c.lineWidth = 3;
    const cells = [1, 2, 3, 4, 5, 6, 7, 8];
    for (let i = 0; i < cells.length; i++) {
      const x = 120 + i * 70, y = 200; c.strokeRect(x, y, 70, 90);
      c.fillStyle = '#ece6d6'; c.font = 'bold 40px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.save(); c.translate(x + 35, y + 45); c.rotate(Math.PI / 2); c.fillText(String(cells[i]), 0, 0); c.restore();
    }
    c.restore();
    txt(c, 'Таня + Саша', 300, 420, 400, 46, 'chalk', '#f0d8e0', { rot: 0.05 });
    txt(c, '☺', 840, 120, 120, 70, 'chalk', '#d8e8f0');
    for (let i = 0; i < 5; i++) crack(c, TR() * w, TR() * h, 12, 1.5);
    leaves(c, w, h, 160, 0);
  });
  tile('mud', 1024, 1024, 1024, 512, (c, w, h) => {
    c.fillStyle = '#4a4238'; c.fillRect(0, 0, w, h);
    speck(c, w, h, 16000, ['#3a332a', '#5a5040', '#40382e', '#625846'], 1, 3);
    for (let i = 0; i < 14; i++) blot(c, TR() * w, TR() * h, 50 + TR() * 100, TR() < 0.5 ? '#2a241e' : '#6a6048', 0.35);
    for (let i = 0; i < 3; i++) { const gr = c.createLinearGradient(0, 0, 0, 60); const x = TR() * w, y = TR() * h; gr.addColorStop(0, '#6a7280'); gr.addColorStop(1, '#4a525c'); c.fillStyle = gr; c.beginPath(); c.ellipse(x, y, 50 + TR() * 60, 20 + TR() * 20, TR(), 0, 6.3); c.fill(); }
    c.lineWidth = 1.5;
    for (let i = 0; i < 2600; i++) {
      const x = TR() * w, y = TR() * h; c.strokeStyle = ['#8a7a4a', '#6a6a3a', '#9a8a5a', '#5a5232', '#7a6a40'][(TR() * 5) | 0];
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + (TR() - 0.5) * 10, y - 4 - TR() * 10); c.stroke();
    }
    leaves(c, w, h, 300, 0);
    for (let i = 0; i < 12; i++) { c.fillStyle = TR() < 0.5 ? '#d8d4c8' : '#5a7a4a'; c.fillRect(TR() * w, TR() * h, 6 + TR() * 8, 3 + TR() * 5); }
  });
  tile('gravel', 1024, 1536, 1024, 256, (c, w, h) => {
    c.fillStyle = '#5e5850'; c.fillRect(0, 0, w, h);
    speck(c, w, h, 36000, ['#6e6860', '#48443e', '#7a746a', '#3a3632', '#6a5848'], 2, 4);
    for (let i = 0; i < 700; i++) { c.strokeStyle = ['#7a6a40', '#5a5232'][(TR() * 2) | 0]; const x = TR() * w, y = TR() * h; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 2, y - 10); c.stroke(); }
    leaves(c, w, h, 80, 0);
  });
  // tram track bed 512x256 (2.0 m across × 4 m along z): granite setts between two grooved rails at u = 0.12 / 0.88
  tile('track', 1024, 1800, 512, 248, (c, w, h) => {
    c.fillStyle = '#4e4d52'; c.fillRect(0, 0, w, h);
    for (let y = 0, row = 0; y < h; y += 8, row++) for (let x = (row & 1) ? -16 : 0; x < w; x += 34) {
      const l = 74 + TR() * 38 | 0; c.fillStyle = `rgb(${l},${l - 2},${l - 5})`; c.fillRect(x + 2, y + 1, 30, 6);
    }
    speck(c, w, h, 3000, ['rgba(0,0,0,.25)', 'rgba(255,255,255,.07)'], 1, 3);
    for (let i = 0; i < 8; i++) blot(c, TR() * w, TR() * h, 30 + TR() * 50, '#2a292c', 0.35);
    for (const ex of [0, w - 26]) { c.fillStyle = '#525154'; c.fillRect(ex, 0, 26, h); speck(c, 26, h, 0, ['#000'], 1, 1); }
    for (const u of [0.12, 0.88]) {
      const x = u * w;
      c.fillStyle = '#222126'; c.fillRect(x - 15, 0, 30, h);
      c.fillStyle = '#7e8086'; c.fillRect(x - 9, 0, 14, h);
      c.fillStyle = '#c4c6cc'; c.fillRect(x - 6, 0, 6, h);
      c.fillStyle = 'rgba(120,64,30,.55)'; c.fillRect(x + 5, 0, 8, h);
    }
    leaves(c, w, h, 50, 0);
  });
  return gc;
}

/* ---------------- geometry builder ---------------- */
const _v = new T.Vector3(), _a = new T.Vector3(), _b = new T.Vector3(), _s = new T.Vector3(), _q = new T.Quaternion(), _e = new T.Euler();
const YUP = new T.Vector3(0, 1, 0), XUP = new T.Vector3(1, 0, 0);
function M(x, y, z, ry, rx, rz, sx, sy, sz) {
  _e.set(rx || 0, ry || 0, rz || 0, 'YXZ'); _q.setFromEuler(_e);
  return new T.Matrix4().compose(_v.set(x, y, z), _q, _s.set(sx == null ? 1 : sx, sy == null ? (sx == null ? 1 : sx) : sy, sz == null ? (sx == null ? 1 : sx) : sz));
}
function Builder() { this.P = []; this.U = []; this.C = []; this.st = [new T.Matrix4()]; }
Builder.prototype.top = function () { return this.st[this.st.length - 1]; };
Builder.prototype.push = function (m) { this.st.push(this.top().clone().multiply(m)); return this; };
Builder.prototype.pop = function () { this.st.pop(); return this; };
Builder.prototype.v = function (x, y, z, u, w, c) {
  _v.set(x, y, z).applyMatrix4(this.top()); this.P.push(_v.x, _v.y, _v.z); this.U.push(u, w); this.C.push(c[0], c[1], c[2]);
};
// a=bottom-left, b=bottom-right, c=top-right, d=top-left (as seen from the front)
Builder.prototype.quad = function (a, b, c, d, R, col, rot) {
  R = R || RG.W;
  const ua = rot ? [R.u0, R.v0] : [R.u0, R.v0], ub = rot ? [R.u0, R.v1] : [R.u1, R.v0], uc = [R.u1, R.v1], ud = rot ? [R.u1, R.v0] : [R.u0, R.v1];
  this.v(a[0], a[1], a[2], ua[0], ua[1], col); this.v(b[0], b[1], b[2], ub[0], ub[1], col); this.v(c[0], c[1], c[2], uc[0], uc[1], col);
  this.v(a[0], a[1], a[2], ua[0], ua[1], col); this.v(c[0], c[1], c[2], uc[0], uc[1], col); this.v(d[0], d[1], d[2], ud[0], ud[1], col);
};
// vertical rect facing +z (local)
Builder.prototype.rect = function (x0, y0, x1, y1, z, R, col) { this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], R, col); };
// rect facing +x (local) spanning z0..z1 (z1 nearer) — used for crossed quads
Builder.prototype.rectX = function (x, y0, z0, y1, z1, R, col) { this.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], R, col); };
Builder.prototype.rectNX = function (x, y0, z0, y1, z1, R, col) { this.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], R, col); };
// horizontal quad facing up
Builder.prototype.gq = function (x0, x1, z0, z1, y, R, col, rot) { this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], R, col, rot); };
// box; o: {R, pz, nz, px, nx, py, skip:'ny pz'}
Builder.prototype.box = function (x0, y0, z0, x1, y1, z1, col, o) {
  o = o || {}; const R = o.R || RG.W, sk = o.skip || 'ny';
  if (sk.indexOf('pz') < 0) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], o.pz || R, col);
  if (sk.indexOf('nz') < 0) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], o.nz || R, col);
  if (sk.indexOf('px') < 0) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], o.px || R, col);
  if (sk.indexOf('nx') < 0) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], o.nx || R, col);
  if (sk.indexOf('py') < 0) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], o.py || R, col);
  if (sk.indexOf('ny') < 0) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], o.ny || R, col);
};
Builder.prototype.geo = function (g, m, col, R) {
  R = R || RG.W;
  const p = g.attributes.position, uv = g.attributes.uv, mt = this.top().clone().multiply(m);
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i).applyMatrix4(mt);
    this.P.push(_v.x, _v.y, _v.z);
    const u = uv ? uv.getX(i) : 0.5, w = uv ? uv.getY(i) : 0.5;
    this.U.push(R.u0 + (R.u1 - R.u0) * u, R.v0 + (R.v1 - R.v0) * w); this.C.push(col[0], col[1], col[2]);
  }
};
// segment (wire/pipe/bar) between two points; g is z-aligned unit geometry
Builder.prototype.seg = function (x1, y1, z1, x2, y2, z2, t, col, g) {
  _a.set(x1, y1, z1); _b.set(x2, y2, z2); const len = _a.distanceTo(_b);
  const up = Math.abs(y2 - y1) > 0.9 * len ? XUP : YUP;
  const m = new T.Matrix4().lookAt(_a, _b, up); m.scale(_s.set(t, t, len)); m.setPosition((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
  this.geo(g || GEO.boxz, m, col);
};
Builder.prototype.cyl = function (x, y, z, r, h, col, R, g) { this.geo(g || GEO.cyl8, M(x, y, z, 0, 0, 0, r, h, r), col, R); };
Builder.prototype.finish = function () {
  if (!this.P.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(this.P, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(this.U, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(this.C, 3));
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
};
let GEO;
function buildGeo() {
  const ni = g => g.index ? g.toNonIndexed() : g;
  GEO = {
    box: ni(new T.BoxGeometry(1, 1, 1)),
    boxz: ni(new T.BoxGeometry(1, 1, 1)),
    cyl6: ni(new T.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0)),
    cyl8: ni(new T.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0)),
    cylz: ni(new T.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2)),
    cylx: ni(new T.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2)),
    cone: ni(new T.ConeGeometry(1, 1, 8).translate(0, 0.5, 0)),
    sph: ni(new T.SphereGeometry(1, 7, 5)),
    disc: ni(new T.CylinderGeometry(1, 0.75, 0.15, 10).rotateX(Math.PI / 2)),
    torus: ni(new T.TorusGeometry(1, 0.05, 4, 16)),
  };
}

/* ---------------- palette (linear) ---------------- */
let C;
function buildPalette() {
  const h = lin;
  C = {
    white: [1, 1, 1], ochre: h(0xC9A45C), silicate: h(0xC9C3B4), redbrick: h(0x9C5A43), panel: h(0x9A9891), panelL: h(0xb5b2a8), panelD: h(0x8a8a86),
    concrete: h(0x8f8c86), concreteD: h(0x6E6D68), tar: h(0x3A3936), roof: h(0x4a4844), rust: h(0x8A4B2A), green: h(0x4F6B4A), blue: h(0x2F5D8A),
    teal: h(0x3E8C7E), red: h(0xB8352E), yellow: h(0xD9B53A), steel: h(0x5a5c60), steelL: h(0x9a9ca0), black: h(0x1e1e20), wood: h(0x6a4a30),
    birch: h(0xe4e0d6), trunk: h(0x4a4038), glass: h(0x2c3138), foil: h(0xb0aea6), rag: h(0x7a7468), mud: h(0x4a4238), curb: h(0x8a8780),
    grass: h(0x6a6040), coat: [h(0x3a3530), h(0x4a3a40), h(0x2e3440), h(0x4a4232)], scarf: [h(0x7a2a2a), h(0x8a8070), h(0x2F5D8A), h(0x5a3a5a), h(0xa08a60)],
    skin: h(0xc8a088), cars: [h(0xD8C9A0), h(0xe0e0d8), h(0x7a1e24), h(0x6b6e3e), h(0x5a7aa0), h(0xc06030), h(0x3a5a4a)],
    tyre: h(0x222222), chrome: h(0xb0b0b0), kiosk: [h(0x2F5D8A), h(0x3E8C7E), h(0xB8352E), h(0x2F5D8A), h(0xd9d4c8), h(0x3E8C7E)],
    tarp: [h(0x2F5D8A), h(0xB8352E), h(0x3E8C7E), h(0xD9B53A), h(0x5a7a4a)], pipe: h(0xa8a69e),
  };
}

/* ---------------- props ---------------- */
// everything in builder-local coordinates unless noted
function bench(b, x, z, ry, r, babushka) {
  b.push(M(x, 0, z, ry));
  const wc = jit(r.ch(0.5) ? C.green : C.wood, 0.15, r);
  for (let i = 0; i < 3; i++) b.box(-0.9, 0.42, -0.2 + i * 0.13, 0.9, 0.46, -0.1 + i * 0.13, wc);
  b.box(-0.9, 0.55, -0.26, 0.9, 0.66, -0.22, wc); b.box(-0.9, 0.72, -0.26, 0.9, 0.82, -0.22, wc);
  b.box(-0.8, 0, -0.2, -0.72, 0.45, 0.2, C.concreteD); b.box(0.72, 0, -0.2, 0.8, 0.45, 0.2, C.concreteD);
  if (babushka) {
    const coat = r.pick(C.coat), scarf = r.pick(C.scarf), bx = (r() - 0.5) * 0.8;
    b.box(bx - 0.24, 0.46, -0.18, bx + 0.24, 1.08, 0.12, coat);
    b.box(bx - 0.22, 0.42, 0.05, bx + 0.22, 0.58, 0.45, coat);
    b.box(bx - 0.2, 0, 0.32, bx + 0.2, 0.46, 0.46, mul(coat, 0.7));
    b.geo(GEO.sph, M(bx, 1.2, -0.02, 0, 0, 0, 0.13, 0.15, 0.13), C.skin);
    b.geo(GEO.sph, M(bx, 1.23, -0.05, 0, 0, 0, 0.16, 0.16, 0.16), scarf);
    b.geo(GEO.cone, M(bx, 1.02, -0.07, 0, 0, 0, 0.17, 0.22, 0.12), scarf);
    if (r.ch(0.5)) b.box(bx + 0.3, 0.46, -0.05, bx + 0.6, 0.72, 0.15, r.pick(C.tarp)); // bag
  }
  b.pop();
}
function lada(b, x, z, ry, r) {
  b.push(M(x, 0, z, ry));
  const col = jit(r.pick(C.cars), 0.08, r);
  b.box(-0.8, 0.28, -2.05, 0.8, 0.86, 2.05, col);
  b.box(-0.72, 0.86, -0.95, 0.72, 1.36, 0.85, C.glass);
  b.box(-0.74, 1.36, -0.98, 0.74, 1.42, 0.88, col);
  b.box(-0.73, 0.86, -0.1, 0.73, 1.37, 0.0, col);
  b.box(-0.82, 0.28, 2.0, 0.82, 0.45, 2.12, C.chrome); b.box(-0.82, 0.28, -2.12, 0.82, 0.45, -2.0, C.chrome);
  b.box(-0.7, 0.55, 2.04, -0.45, 0.72, 2.07, [0.9, 0.85, 0.7]); b.box(0.45, 0.55, 2.04, 0.7, 0.72, 2.07, [0.9, 0.85, 0.7]);
  b.box(-0.7, 0.6, -2.08, -0.45, 0.72, -2.05, C.red); b.box(0.45, 0.6, -2.08, 0.7, 0.72, -2.05, C.red);
  for (const wz of [-1.3, 1.25]) for (const wx of [-0.72, 0.72]) b.geo(GEO.cylx, M(wx, 0.3, wz, 0, 0, 0, 0.18, 0.3, 0.3), C.tyre);
  b.pop();
}
function container(b, x, z, ry, r) {
  b.push(M(x, 0, z, ry)); const col = jit(r.ch(0.5) ? C.green : C.steel, 0.12, r);
  b.box(-0.8, 0.15, -0.55, 0.8, 1.1, 0.55, col); b.box(-0.85, 1.1, -0.6, 0.85, 1.18, 0.6, mul(col, 0.8));
  b.box(-0.7, 0, -0.45, 0.7, 0.15, 0.45, C.black);
  if (r.ch(0.6)) b.box(-0.5, 1.18, -0.3, 0.3, 1.4, 0.2, [0.6, 0.6, 0.55]);
  b.pop();
}
function tree(b, x, z, r, kind) {
  if (kind === 'poplar') {
    const h = r.r(3, 4.5); b.cyl(x, 0, z, 0.22, h, C.trunk, null, GEO.cyl6);
    const R = r.pick(RG.poplar), w = r.r(3.5, 5), H = r.r(11, 15);
    b.rect(x - w / 2, h * 0.3, x + w / 2, h * 0.3 + H, z, R, C.white);
    b.rectNX(x, h * 0.3, z - w / 2, h * 0.3 + H, z + w / 2, R, C.white); b.rectX(x, h * 0.3, z - w / 2, h * 0.3 + H, z + w / 2, R, C.white);
  } else if (kind === 'bush') {
    const w = r.r(1.5, 2.6), h = w * 0.5;
    b.rect(x - w / 2, 0, x + w / 2, h, z, RG.bush, C.white); b.rectNX(x, 0, z - w / 2, h, z + w / 2, RG.bush, C.white); b.rectX(x, 0, z - w / 2, h, z + w / 2, RG.bush, C.white);
  } else {
    const h = r.r(5, 7.5); b.cyl(x, 0, z, 0.13, h, C.white, RG.bark, GEO.cyl6);
    const R = r.pick(RG.birch), w = r.r(4.5, 6.5);
    b.rect(x - w / 2, h * 0.45, x + w / 2, h * 0.45 + w, z, R, C.white);
    b.rectNX(x, h * 0.45, z - w / 2, h * 0.45 + w, z + w / 2, R, C.white); b.rectX(x, h * 0.45, z - w / 2, h * 0.45 + w, z + w / 2, R, C.white);
  }
}
function crow(b, x, y, z, r) {
  b.push(M(x, y, z, r() * 6.3));
  b.box(-0.06, 0.02, -0.15, 0.06, 0.14, 0.1, C.black); b.box(-0.05, 0.1, 0.1, 0.05, 0.19, 0.2, C.black); b.box(-0.04, 0.03, -0.3, 0.04, 0.07, -0.15, C.black);
  b.pop();
}
function antenna(b, x, y, z, r) {
  const h = r.r(2, 3.5); b.box(x - 0.03, y, z - 0.03, x + 0.03, y + h, z + 0.03, C.steel);
  for (let i = 0; i < 6; i++) { const w = 0.9 - i * 0.1; b.box(x - 0.015, y + h - 0.2 - i * 0.22, z - w / 2, x + 0.015, y + h - 0.18 - i * 0.22, z + w / 2, C.steel); }
}
function dish(b, x, y, z, ry) { b.geo(GEO.disc, M(x, y, z, ry, -0.3, 0, 0.35, 0.35, 1), [0.75, 0.75, 0.72]); }
function playground(b, x, z, ry, r) {
  b.push(M(x, 0, z, ry));
  // rocket slide
  const rx = -3;
  for (let i = 0; i < 4; i++) b.cyl(rx, i * 0.9, 0, 0.75, 0.9, i % 2 ? C.white : C.red, null, GEO.cyl8);
  b.geo(GEO.cone, M(rx, 3.6, 0, 0, 0, 0, 0.75, 1.6, 0.75), C.red);
  for (let i = 0; i < 3; i++) { const a = i * 2.09; b.push(M(rx + Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9, -a)); b.box(-0.05, 0, -0.35, 0.05, 1.4, 0.35, C.yellow); b.pop(); }
  b.push(M(rx, 0, 0, 0.6)); b.box(0.7, 0.2, -0.3, 0.9, 0.3, 0.3, C.steelL); b.pop();
  b.seg(rx + 0.6, 2.6, 0.3, rx + 3.2, 0.2, 1.6, 0.25, C.steelL, GEO.boxz);
  // carousel
  b.cyl(2, 0, 0, 0.08, 0.9, C.steel); b.geo(GEO.cyl8, M(2, 0.45, 0, 0, 0, 0, 1.3, 0.08, 1.3), C.yellow);
  for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.3; b.seg(2 + Math.cos(a) * 1.1, 0.5, Math.sin(a) * 1.1, 2 + Math.cos(a) * 0.3, 1.1, Math.sin(a) * 0.3, 0.05, C.red); }
  // ring swing «солнышко»
  b.box(4.5, 0, -0.1, 4.62, 2.4, 0.1, C.blue); b.box(6.9, 0, -0.1, 7.02, 2.4, 0.1, C.blue);
  b.geo(GEO.torus, M(5.76, 1.6, 0, Math.PI / 2, 0, 0, 1.1, 1.1, 1.1), C.red);
  // sandbox
  b.box(-1, 0, 2.5, 1.2, 0.25, 2.62, C.wood); b.box(-1, 0, 4.4, 1.2, 0.25, 4.52, C.wood); b.box(-1, 0, 2.5, -0.88, 0.25, 4.52, C.wood); b.box(1.08, 0, 2.5, 1.2, 0.25, 4.52, C.wood);
  b.gq(-0.88, 1.08, 2.62, 4.4, 0.12, RG.W, lin(0xa08a60));
  b.pop();
}
function carpetRack(b, x, z, ry, r) {
  b.push(M(x, 0, z, ry));
  b.box(-1.1, 0, -0.05, -1.0, 2.1, 0.05, C.steel); b.box(1.0, 0, -0.05, 1.1, 2.1, 0.05, C.steel);
  for (const y of [1.2, 1.6, 2.0]) b.box(-1.1, y, -0.03, 1.1, y + 0.06, 0.03, C.steel);
  if (r.ch(0.6)) { b.rect(-0.7, 0.4, 0.5, 2.05, 0.05, RG.carpet, C.white); b.quad([0.5, 0.4, -0.05], [-0.7, 0.4, -0.05], [-0.7, 2.05, -0.05], [0.5, 2.05, -0.05], RG.carpet, C.white); }
  b.pop();
}

/* ---- lamp posts + wires (world coords) ---- */
function lamp(b, gl, s, z, kind) {
  const x = s * 5.4;
  if (kind === 'wood') { b.cyl(x, 0, z, 0.12, 7.6, C.trunk, null, GEO.cyl6); }
  else { b.cyl(x, 0, z, 0.14, 7.8, C.concrete, null, GEO.cyl6); }
  if (TR() < 0.7) { const px = x - s * 0.16, R = RG.poster[(TR() * RG.poster.length) | 0];
    if (s > 0) b.rectNX(px, 1.4, z - 0.25, 2.05, z + 0.25, R, C.white); else b.rectX(px, 1.4, z - 0.25, 2.05, z + 0.25, R, C.white); }
  const hx = s * 3.9;
  b.seg(x, 7.5, z, hx, 7.75, z, 0.08, C.steel);
  b.box(Math.min(hx, hx + s * -0.4) - 0.1, 7.55, z - 0.16, Math.max(hx, hx - s * 0.4) + 0.1, 7.72, z + 0.16, C.steel);
  b.quad([hx - 0.35, 7.54, z + 0.12], [hx + 0.35, 7.54, z + 0.12], [hx + 0.35, 7.54, z - 0.12], [hx - 0.35, 7.54, z - 0.12], RG.lampHead, C.white);
  // glow + ground pool
  gl.rect(hx - 1.1, 7.0, hx + 1.1, 8.2, z + 0.25, GLOW.head, C.white);
  gl.gq(hx - 4.2 + s * 0.3, hx + 4.2 + s * 0.3, z - 5, z + 5, 0.025, GLOW.pool, C.white);
}
function wires(b, x, z0, z1, ys, r, crows) {
  for (const y of ys) {
    const n = 6; let px = x, py = y, pz = z0;
    for (let i = 1; i <= n; i++) {
      const t = i / n, zz = z0 + (z1 - z0) * t, yy = y - Math.sin(t * Math.PI) * 0.55;
      b.seg(px, py, pz, x, yy, zz, 0.025, C.black); px = x; py = yy; pz = zz;
    }
  }
  if (crows) for (let i = 0; i < crows; i++) { const t = 0.2 + r() * 0.6; crow(b, x, ys[0] - Math.sin(t * Math.PI) * 0.55, z0 + (z1 - z0) * t, r); }
}

/* ---------------- building builders (local facade frame: facade along +x, front at z=0 facing +z) ---------------- */
function sideM(s, xFront, zFar, L) { return s > 0 ? M(xFront, 0, zFar, -Math.PI / 2) : M(-xFront, 0, zFar + L, Math.PI / 2); }

function pickWin(r) {
  const W = RG.win, x = r();
  if (x < 0.30) return W.dark; if (x < 0.42) return W.darkTulle; if (x < 0.48) return W.darkDrape; if (x < 0.54) return W.darkPlant; if (x < 0.56) return W.paper;
  if (x < 0.66) return W.warm; if (x < 0.74) return W.warmTulle; if (x < 0.80) return W.warmDrape; if (x < 0.85) return W.warmGreen;
  if (x < 0.89) return W.orange; if (x < 0.95) return W.tv; return W.warmPlant;
}
// khrushchevka. opts: {kind:'brick'|'panel', tint, floors, ents:[bay...], balc:prob, low:bool(far LOD), shop:bool}
function khrush(b, r, bays, o) {
  const BW = 3, FH = 2.7, PL = 0.7, floors = o.floors || 5, D = 11.5, L = bays * BW, H = PL + floors * FH;
  const tint = o.tint, wallR = o.kind === 'panel' ? RG.panel : RG.brick;
  const tintS = mul(tint, 0.82);
  // body (sides/back), roof
  b.box(0, 0, -D, L, H, 0, tintS, { skip: 'ny pz' });
  b.box(-0.1, H, -D - 0.1, L + 0.1, H + 0.5, 0.1, mul(tint, 0.7), { skip: 'ny' });
  b.gq(0.2, L - 0.2, -D + 0.2, -0.2, H + 0.51, RG.W, C.roof);
  // plinth
  for (let i = 0; i < bays; i++) b.rect(i * BW, 0, (i + 1) * BW, PL, 0.06, RG.plinth, C.white);
  const ents = o.ents || [];
  const balcCols = new Set();
  if (!o.low) for (let i = 0; i < bays; i++) if (ents.indexOf(i) < 0 && (i % 3 === 1 || r.ch(0.15))) balcCols.add(i);
  for (let f = 0; f < floors; f++) {
    const y0 = PL + f * FH;
    for (let i = 0; i < bays; i++) {
      const x0 = i * BW;
      b.rect(x0, y0, x0 + BW, y0 + FH, 0, wallR, jit(tint, 0.03, r));
      const isEnt = ents.indexOf(i) >= 0;
      if (isEnt) {
        if (f === 0) continue;
        const sy = y0 - FH * 0.35;
        b.rect(x0 + 1.15, sy, x0 + 1.85, sy + 1.4, 0.03, r.ch(0.5) ? RG.stairLit : RG.stairDark, C.white);
        continue;
      }
      if (f === 0 && o.shop) { b.rect(x0 + 0.2, y0 + 0.2, x0 + 2.8, y0 + 2.6, 0.04, RG.shopWin, C.white); continue; }
      const bal = balcCols.has(i) && f > 0;
      const wx = bal ? x0 + 0.4 : x0 + 0.75;
      b.rect(wx, y0 + 0.85, wx + 1.5, y0 + 2.35, 0.03, pickWin(r), C.white);
      if (bal) {
        const BR = r.pick(RG.balc), d = 1.0;
        const bx0 = x0 + 0.1, bx1 = x0 + 2.9;
        b.box(bx0 - 0.05, y0 - 0.12, 0, bx1 + 0.05, y0, d + 0.05, C.concrete);
        b.rect(bx0, y0, bx1, y0 + 2.55, d, BR, C.white);
        const glazed = BR !== RG.balc[0] && BR !== RG.balc[4];
        b.box(bx0, y0, 0, bx0 + 0.05, y0 + (glazed ? 2.55 : 1.1), d, glazed ? C.glass : C.concreteD, { skip: 'ny pz' });
        b.box(bx1 - 0.05, y0, 0, bx1, y0 + (glazed ? 2.55 : 1.1), d, glazed ? C.glass : C.concreteD, { skip: 'ny pz' });
        if (f === floors - 1 && glazed) b.box(bx0 - 0.05, y0 + 2.55, 0, bx1 + 0.05, y0 + 2.65, d + 0.05, C.concrete);
        if (r.ch(0.18)) dish(b, bx1 - 0.4, y0 + 1.6, d + 0.1, 0.2);
      } else if (r.ch(0.05)) dish(b, wx + 1.7, y0 + 1.8, 0.2, 0);
    }
  }
  if (o.low) return;
  // entrances
  for (const i of ents) {
    const cx = i * BW + 1.5;
    b.rect(cx - 0.75, 0, cx + 0.75, 2.6, 0.05, r.pick(RG.door), C.white);
    b.box(cx - 1.3, 2.6, 0, cx + 1.3, 2.75, 1.5, C.concrete);
    b.box(cx - 1.0, 0, 0, cx + 1.0, 0.18, 1.6, C.concreteD);
    b.box(cx - 1.25, 0, 1.35, cx - 1.15, 2.6, 1.45, C.steel); b.box(cx + 1.15, 0, 1.35, cx + 1.25, 2.6, 1.45, C.steel);
    if (r.ch(0.8)) bench(b, cx - 2.6, 1.6, 0, r, r.ch(0.45));
    if (r.ch(0.5)) bench(b, cx + 2.6, 1.6, 0, r, r.ch(0.3));
    // lift machine room
    b.box(cx - 1.3, H + 0.5, -6, cx + 1.3, H + 2.2, -3.5, mul(tint, 0.75));
  }
  // roof antennas
  const na = r.i(2, 5);
  for (let k = 0; k < na; k++) antenna(b, r.r(1, L - 1), H + 0.5, r.r(-9, -2), r);
  if (r.ch(0.3)) { b.rect(1, H + 0.5, 1 + 1.6, H + 0.5 + 0.8, 0.12, r.pick(RG.poster), C.white); }
}
function garageRow(b, r, n, rowSeed) {
  let x = 0, h = 2.4;
  for (let k = 0; k < n; k++) {
    if (k % 4 === 0) h = r.r(2.3, 2.6);
    const R = RG.garage[(rowSeed + k * 3 + r.i(0, 2)) % RG.garage.length];
    b.rect(x, 0, x + 3.2, h, 0, R, C.white);
    b.box(x, 0, -6, x + 3.2, h, 0, jit(C.silicate, 0.1, r), { skip: 'ny pz' });
    b.box(x - 0.05, h, -6.2, x + 3.25, h + 0.15, 0.35, jit(C.tar, 0.2, r));
    if (r.ch(0.15)) b.geo(GEO.torus, M(x + 0.6, 0.15, 0.4, 0, Math.PI / 2, 0, 0.35, 0.35, 2.5), C.tyre);
    x += 3.2;
  }
  return x;
}
function fenceRow(b, r, len, h) {
  for (let x = 0; x < len - 0.1; x += 4) {
    const R = r.pick(RG.fence);
    b.rect(x, 0, x + 4, h, 0, R, C.white); b.quad([x + 4, 0, -0.12], [x, 0, -0.12], [x, h, -0.12], [x + 4, h, -0.12], RG.W, C.concreteD);
    b.box(x + 3.9, 0, -0.2, x + 4.1, h + 0.1, 0.08, C.concrete);
  }
}
function kiosk(b, gl, r, x, wz, s) { // local frame front at z=0
  const k = r.i(0, RG.kiosk.length - 1), col = jit(C.kiosk[k], 0.08, r), w = 2.6, d = 2.2, h = 2.6;
  b.rect(x, 0, x + w, h, 0, RG.kiosk[k], C.white);
  b.box(x, 0, -d, x + w, h, 0, col, { skip: 'ny pz' });
  b.box(x - 0.15, h, -d - 0.1, x + w + 0.15, h + 0.14, 0.4, mul(col, 0.8));
  if (r.ch(0.6)) b.rectX(x + w, 0.6, -1.6, 1.6, -0.9, r.pick(RG.poster), C.white);
  if (r.ch(0.4)) b.box(x + 0.2, 0, 0.1, x + 0.8, 0.5, 0.6, lin(0x8a7a50)); // crates
}
function stall(b, r, x) {
  const tc = r.pick(C.tarp);
  b.box(x, 0.8, -1.2, x + 2.4, 0.88, 0, C.wood);
  for (const px of [x + 0.05, x + 2.3]) for (const pz of [-1.15, -0.05]) b.box(px, 0, pz - 0.05, px + 0.05, pz < -1 ? 2.2 : 2.0, pz, C.steel);
  b.push(M(x + 1.2, 2.1, -0.6, 0, -0.12)); b.box(-1.35, 0, -0.9, 1.35, 0.05, 0.9, tc, { skip: '' }); b.pop();
  for (let i = 0; i < 9; i++) b.box(x + 0.15 + i * 0.25, 0.88, -0.9 + r() * 0.3, x + 0.35 + i * 0.25, 0.88 + r.r(0.1, 0.3), -0.5, r.pick([C.red, C.yellow, C.green, C.white, C.blue, lin(0xd07a20)]));
}
function phone(b, x) {
  b.box(x, 0, -0.9, x + 0.9, 2.2, 0, C.red, { pz: RG.phone });
  b.box(x - 0.05, 2.2, -0.95, x + 0.95, 2.3, 0.05, mul(C.red, 0.7));
}
function heatPipe(b, r, s, z0, z1, xp) { // world coords along z
  const x = s * xp;
  for (let z = z0; z > z1; z -= 4) {
    b.box(x - 0.7, 0, z - 2.2, x + 0.7, 0.75, z - 1.8, C.concrete);
    for (const dx of [-0.35, 0.35]) {
      const col = r.ch(0.3) ? jit(C.rag, 0.1, r) : jit(C.foil, 0.08, r);
      b.seg(x + dx, 1.0, z, x + dx, 1.0, Math.max(z - 4, z1), 0.27, col, GEO.cylz);
    }
  }
}
function pipeArch(b, r, z) { // U-arch over the road
  for (const dx of [-0.35, 0.35]) {
    const zz = z + dx;
    for (const s of [-1, 1]) { b.seg(s * 9, 1.0, zz, s * 8.4, 1.0, zz, 0.27, C.foil, GEO.cylz); b.seg(s * 8.4, 1.0, zz, s * 8.4, 5.6, zz, 0.27, C.foil, GEO.cylz); }
    b.seg(-8.4, 5.6, zz, 8.4, 5.6, zz, 0.27, jit(C.foil, 0.1, r), GEO.cylz);
  }
  for (const s of [-1, 1]) { b.box(s * 8.4 - 0.15, 0, z - 0.6, s * 8.4 + 0.15, 5.4, z - 0.45, C.steel); b.box(s * 8.4 - 0.15, 0, z + 0.45, s * 8.4 + 0.15, 5.4, z + 0.6, C.steel); }
}

/* ---------------- ground strips (world coords) ---------------- */
function groundStrip(gb, zone, r) {
  const road = zone === 'railway' ? GR.rail : zone === 'garages' ? GR.asphC : null;
  for (let z = 0; z > -CHUNK; z -= 4) {
    const R = road || (r.ch(zone === 'market' ? 0.5 : 0.3) ? GR.asphB : GR.asphA);
    gb.gq(-4.2, 4.2, z - 4, z, 0, R, jit([1, 1, 1], 0.04, r));
  }
}
function sideGround(gb, s, zone, r, opts) {
  const tint = [0.95, 0.95, 0.95];
  let x0 = 4.45;
  if (opts.walk) {
    for (let z = 0; z > -CHUNK; z -= 5) { const xa = s * x0, xb = s * (x0 + 2.6); gb.gq(Math.min(xa, xb), Math.max(xa, xb), z - 5, z, 0.12, r.ch(0.15) ? GR.walkB : GR.walkA, tint, true); }
    x0 += 2.6;
  }
  const y = opts.y || 0;
  if (opts.slope) { // railway embankment: from x=4.2 (y 0) down to slope end
    for (let z = 0; z > -CHUNK; z -= 5) {
      const xa = s * 4.2, xb = s * 8;
      if (s > 0) gb.quad([xa, 0, z], [xb, y, z], [xb, y, z - 5], [xa, 0, z - 5], GR.gravel, tint, true);
      else gb.quad([xb, y, z], [xa, 0, z], [xa, 0, z - 5], [xb, y, z - 5], GR.gravel, tint, true);
    }
    x0 = 8;
  }
  if (opts.far) x0 = opts.far;
  const muds = x0 >= 14 ? [[x0, 30, 10], [30, 62, 20]] : [[x0, 14, 5], [14, 30, 10], [30, 62, 20]];
  for (const [a, bb, step] of muds) {
    for (let z = 0; z > -CHUNK; z -= step) for (let x = a; x < bb; x += step / 2) {
      const xa = s * x, xb = s * Math.min(bb, x + step / 2);
      gb.gq(Math.min(xa, xb), Math.max(xa, xb), z - step, z, y + (opts.walk ? 0.1 : 0.02), zone === 'railway' && x < 14 ? GR.gravel : GR.mud, jit([0.9, 0.9, 0.88], 0.06, r), true);
    }
  }
}
function curb(b, s, h) { const x = s * 4.32; for (let z = 0; z > -CHUNK; z -= 10) b.box(x - 0.13, 0, z - 10, x + 0.13, h, z, C.curb); }

/* ---------------- zone chunk builders ---------------- */
function farBuilding(b, r, s, x, opts) {
  const bays = r.i(10, 14), L = bays * 3;
  const zf = -CHUNK + r.r(0, 4);
  b.push(sideM(s, x, zf, L));
  khrush(b, r, bays, { kind: r.ch(0.5) ? 'panel' : 'brick', tint: r.pick([C.silicate, C.panel, C.panelL, C.ochre]), floors: r.ch(0.3) ? 9 : 5, low: true });
  b.pop();
}
function buildYards(b, gb, gl, r, v) {
  const arch = v === 1;
  for (const s of [-1, 1]) {
    curb(b, s, 0.15); sideGround(gb, s, 'yards', r, { walk: true });
    for (const z of [-10, -30]) lamp(b, gl, s, z, 'concrete');
    wires(b, s * 5.4, -10, -30, [7.3, 6.9], r, r.i(0, 3)); wires(b, s * 5.4, -30, -50, [7.3, 6.9], r, r.i(0, 1));
    wires(b, s * 5.4, 10, -10, [7.3, 6.9], r, 0);
    const layout = (v + (s > 0 ? 0 : 1)) % 4;
    if (layout === 0 || layout === 2) {
      // building along the road with entrances
      const bays = 12, L = bays * 3, xf = r.r(15, 18);
      b.push(sideM(s, xf, -38, L));
      khrush(b, r, bays, { kind: layout === 0 ? 'brick' : 'panel', tint: layout === 0 ? r.pick([C.ochre, C.silicate, C.redbrick]) : r.pick([C.panel, C.panelL]), ents: [1, 5, 9] });
      b.pop();
      // front yard
      for (let i = 0; i < 4; i++) tree(b, s * r.r(8.5, 12.5), r.r(-38, -2), r, r.ch(0.7) ? 'birch' : 'poplar');
      if (r.ch(0.7)) carpetRack(b, s * r.r(10, 12), r.r(-30, -10), Math.PI / 2, r);
      if (r.ch(0.7)) { const z = r.r(-36, -5); container(b, s * 8.5, z, 0, r); container(b, s * 8.5, z - 1.4, 0, r); }
      if (r.ch(0.75)) { const n = r.i(2, 4), zf = r.r(-38, -4 - n * 4); b.push(sideM(s, 7.3, zf, n * 4)); fenceRow(b, r, n * 4, 2.0); b.pop(); }
      else if (r.ch(0.7)) lada(b, s * 7.9, r.r(-35, -6), r.ch(0.5) ? 0 : Math.PI, r);
      if (r.ch(0.5)) heatPipe(b, r, s, 0, -CHUNK, 13);
    } else if (layout === 1) {
      // playground + perpendicular building behind
      playground(b, s * 13, -20, s > 0 ? -Math.PI / 2 : Math.PI / 2, r);
      for (let i = 0; i < 3; i++) tree(b, s * r.r(8, 18), r.r(-38, -2), r, r.ch(0.6) ? 'birch' : 'bush');
      bench(b, s * 8.6, -12, s > 0 ? -Math.PI / 2 : Math.PI / 2, r, r.ch(0.5));
      bench(b, s * 8.6, -28, s > 0 ? -Math.PI / 2 : Math.PI / 2, r, r.ch(0.3));
      const bays = 11, L = bays * 3;
      b.push(s > 0 ? M(19, 0, -24) : M(-19 - L, 0, -24));
      khrush(b, r, bays, { kind: 'panel', tint: r.pick([C.panel, C.panelL]), ents: [2, 7] });
      b.pop();
      if (r.ch(0.6)) lada(b, s * 7.6, r.r(-34, -6), 0, r);
    } else {
      // perpendicular building close (long facade facing the camera) + trees + transformer box
      const bays = 10, L = bays * 3;
      b.push(s > 0 ? M(12, 0, -27) : M(-12 - L, 0, -27));
      khrush(b, r, bays, { kind: 'brick', tint: r.pick([C.ochre, C.silicate]), ents: [2, 6] });
      b.pop();
      for (let i = 0; i < 3; i++) tree(b, s * r.r(8, 11), r.r(-20, -2), r, 'birch');
      // transformer box
      const tx = s * 9.5;
      b.box(tx - 1.5, 0, -12, tx + 1.5, 2.8, -8, lin(0xa8a49a), { px: RG.trafo, nx: RG.trafo, pz: RG.plaster[0] });
      b.box(tx - 1.6, 2.8, -12.1, tx + 1.6, 3.0, -7.9, C.concreteD);
      b.rect(tx - 0.3, 1.6, tx + 0.3, 2.2, -7.97, RG.danger, C.white);
      if (r.ch(0.6)) lada(b, s * 7.8, -16, 0, r);
      farBuilding(b, r, s, 45, {});
    }
  }
  if (arch) { pipeArch(b, r, -20); heatPipe(b, r, 1, 0, -CHUNK, 9); heatPipe(b, r, -1, 0, -CHUNK, 9); }
  else if (v === 3) { // laundry line between poles in yard
    for (const s of [-1, 1]) if (r.ch(0.6)) { b.push(M(s * 9.5, 0, -15, Math.PI / 2)); b.box(-3, 0, -0.04, -2.92, 2.3, 0.04, C.steel); b.box(2.92, 0, -0.04, 3, 2.3, 0.04, C.steel); b.rect(-2.92, 1.1, 2.92, 2.2, 0, RG.laundry, C.white); b.quad([2.92, 1.1, -0.01], [-2.92, 1.1, -0.01], [-2.92, 2.2, -0.01], [2.92, 2.2, -0.01], RG.laundry, C.white); b.pop(); }
  }
}
function buildGarages(b, gb, gl, r, v) {
  for (const s of [-1, 1]) {
    curb(b, s, 0.08); sideGround(gb, s, 'garages', r, {});
    for (const z of [-10, -30]) lamp(b, gl, s, z, 'wood');
    wires(b, s * 5.4, -10, -30, [7.2], r, r.i(0, 3)); wires(b, s * 5.4, -30, -50, [7.2], r, 0); wires(b, s * 5.4, 10, -10, [7.2], r, 0);
    const fence = (v === 1 && s < 0);
    if (fence) {
      b.push(sideM(s, 7.2, -CHUNK, CHUNK)); fenceRow(b, r, CHUNK, 2.1); b.pop();
      for (let i = 0; i < 3; i++) tree(b, s * r.r(10, 16), r.r(-38, -2), r, r.ch(0.5) ? 'poplar' : 'birch');
      farBuilding(b, r, s, 26, {});
    } else {
      b.push(sideM(s, 6.9, -38.4, 38.4)); garageRow(b, r, 12, (v * 5 + (s > 0 ? 0 : 3))); b.pop();
      // second row behind (roofs visible)
      b.push(sideM(s, 17, -38.4, 38.4)); garageRow(b, r, 12, v + 7); b.pop();
      if (r.ch(0.5)) tree(b, s * 15, r.r(-30, -10), r, 'poplar');
      farBuilding(b, r, s, r.r(34, 40), {});
    }
    if (r.ch(0.5)) container(b, s * 6.2, -39.2, Math.PI / 2, r);
    if (r.ch(0.45)) lada(b, s * 6.0, r.r(-34, -8), 0, r);
    for (let i = 0; i < 2; i++) tree(b, s * r.r(5.5, 6.5), r.r(-38, -2), r, 'bush');
  }
}
function buildMarket(b, gb, gl, r, v) {
  for (const s of [-1, 1]) {
    curb(b, s, 0.15); sideGround(gb, s, 'market', r, { walk: true });
    for (const z of [-10, -30]) lamp(b, gl, s, z, 'concrete');
    wires(b, s * 5.4, -10, -30, [7.3, 6.9], r, r.i(0, 2)); wires(b, s * 5.4, -30, -50, [7.3, 6.9], r, 0); wires(b, s * 5.4, 10, -10, [7.3, 6.9], r, 0);
    b.push(sideM(s, 7.4, -CHUNK, CHUNK));
    let x = r.r(0.5, 2);
    while (x < CHUNK - 3) {
      const t = r();
      if (t < 0.55) { kiosk(b, gl, r, x, 0, s); x += 2.6 + r.r(0.2, 1.5); }
      else if (t < 0.85) { stall(b, r, x); x += 2.6 + r.r(0.3, 1.2); }
      else { phone(b, x + 0.3); x += 1.6; }
    }
    b.pop();
    // kiosk light pools on sidewalk
    for (let z = -6; z > -CHUNK; z -= 12) gl.gq(s * 5.2 - 2, s * 5.2 + 2, z - 3, z + 3, 0.14, GLOW.pool, [0.6, 0.6, 0.6]);
    // shop building behind
    const bays = 12, L = 36;
    b.push(sideM(s, 16, -38, L));
    khrush(b, r, bays, { kind: r.ch(0.5) ? 'panel' : 'brick', tint: r.pick([C.silicate, C.panel, C.ochre]), shop: true, ents: [6] });
    for (let i = 0; i < 3; i++) { const sx = 1 + i * 11 + r.r(0, 3); b.rect(sx, 3.0, sx + 6, 3.0 + 1.5, 0.2, RG.sign[(v * 3 + i + (s > 0 ? 0 : 4)) % RG.sign.length], C.white); }
    b.pop();
    for (let i = 0; i < 2; i++) tree(b, s * r.r(12, 14), r.r(-38, -2), r, 'birch');
    if (r.ch(0.6)) container(b, s * 12.5, r.r(-30, -10), 0, r);
    if (r.ch(0.5)) lada(b, s * 12.5, r.r(-36, -5), 0, r);
  }
}
function buildRailway(b, gb, gl, r, v) {
  groundStrip; // (ground built separately)
  // rails (3 tracks)
  for (const lx of [-2.4, 0, 2.4]) for (const dx of [-0.76, 0.76]) {
    b.box(lx + dx - 0.04, 0, -CHUNK, lx + dx + 0.04, 0.14, 0, C.steel, { skip: 'ny nz pz' });
    b.gq(lx + dx - 0.035, lx + dx + 0.035, -CHUNK, 0, 0.141, RG.W, C.steelL);
  }
  for (const s of [-1, 1]) {
    const plat = v === 0 && s > 0;
    if (plat) {
      const x0 = s * 4.5, x1 = s * 10;
      b.box(Math.min(x0, x1), -1.6, -CHUNK, Math.max(x0, x1), 0.95, 0, C.concrete, { skip: 'ny nz pz' });
      b.gq(Math.min(s * 4.5, s * 4.85), Math.max(s * 4.5, s * 4.85), -CHUNK, 0, 0.955, RG.W, C.yellow);
      sideGround(gb, s, 'railway', r, { y: -1.6 });
      // shelter
      const sx = s * 8;
      for (const z of [-14, -22]) b.box(sx - 0.08, 0.95, z - 0.08, sx + 0.08, 3.6, z + 0.08, C.steel);
      b.box(sx - 1.6, 3.6, -24, sx + 1.6, 3.75, -12, C.blue);
      b.box(s > 0 ? sx + 1.2 : sx - 1.3, 0.95, -23, s > 0 ? sx + 1.3 : sx - 1.2, 3.6, -13, C.glass);
      bench(b, sx + s * 0.6, -18, s > 0 ? -Math.PI / 2 : Math.PI / 2, r, r.ch(0.4));
      for (const z of [-6, -34]) { b.box(sx - 0.05, 0.95, z - 0.05, sx + 0.05, 3.2, z + 0.05, C.steel); b.rect(sx - 1.3, 3.0, sx + 1.3, 3.65, z + 0.06, RG.platSign, C.white); }
      lamp(b, gl, s, -10, 'concrete');
    } else {
      sideGround(gb, s, 'railway', r, { slope: true, y: -1.6 });
      b.push(sideM(s, 8.6, -CHUNK, CHUNK)); b.push(M(0, -1.6, 0)); fenceRow(b, r, CHUNK, 2.6); b.pop(); b.pop();
      if (r.ch(0.6)) { b.push(M(s * 8.5, 0.2, -20, s > 0 ? -Math.PI / 2 : Math.PI / 2)); b.rect(-1.5, 0, 1.5, 0.75, 0.02, RG.noCross, C.white); b.pop(); }
      for (let i = 0; i < 2; i++) tree(b, s * r.r(13, 20), r.r(-38, -2), r, r.ch(0.5) ? 'poplar' : 'birch');
      b.push(sideM(s, 24, -38.4, 38.4)); b.push(M(0, -1.6, 0)); garageRow(b, r, 12, v * 4 + 1); b.pop(); b.pop();
    }
    farBuilding(b, r, s, r.r(36, 44), {});
    // catenary poles
    for (const z of [-10, -30]) {
      b.cyl(s * 5.4, -1.6, z, 0.17, 9.6, C.concrete, null, GEO.cyl6);
      b.box(-5.5, 7.6, z - 0.08, 5.5, 7.85, z + 0.08, C.steel, { skip: '' });
    }
  }
  // contact + messenger wires along tracks
  for (const lx of [-2.4, 0, 2.4]) {
    b.seg(lx, 6.4, 0, lx, 6.4, -CHUNK, 0.025, C.black);
    wires(b, lx, 0, -CHUNK, [7.5], r, 0);
    for (let z = -5; z > -CHUNK; z -= 10) b.seg(lx, 6.4, z, lx, 7.2, z, 0.015, C.black);
  }
  for (const z of [-10, -30]) for (const lx of [-2.4, 0, 2.4]) b.seg(lx, 7.6, z, lx, 6.4, z, 0.02, C.black);
}

/* ---------------- prospekt (tram street) ---------------- */
const WIRE_H = 5.9;        // tram / trolleybus contact wire height (obstacles.js uses the same)
// stalinka in the local facade frame (facade along +x, front at z=0 facing +z). o: {tint, floors, slogan, roof}
function stalinka(b, gl, r, L, o) {
  const BW = 3.6, n = Math.max(2, Math.round(L / BW)), FH = 3.2, GF = 4.4, floors = o.floors || 6, D = 14, H = GF + floors * FH;
  L = n * BW;
  const tint = o.tint, tD = mul(tint, 0.8), tL = mul(tint, 1.06);
  b.box(0, 0, -D, L, H, 0, tD, { skip: 'ny pz' });
  // ground floor: rusticated base, shop windows, entrance arches
  const ents = o.ents || [];
  for (let i = 0; i < n; i++) {
    const x0 = i * BW;
    b.rect(x0, 0, x0 + BW, GF, 0, RG.rust, jit(tint, 0.03, r));
    if (ents.indexOf(i) >= 0) {
      b.rect(x0 + 1.05, 0, x0 + 2.55, 2.6, 0.04, r.pick(RG.door), C.white);
      b.box(x0 + 0.7, 2.7, 0, x0 + 2.9, 2.85, 0.9, C.concrete);
    } else b.rect(x0 + 0.35, 0.45, x0 + BW - 0.35, 3.3, 0.05, RG.shopWin, C.white);
  }
  // shop sign boards
  for (let i = 0; i + 1 < n;) {
    const w = r.ch(0.35) ? 3 : 2; if (i + w > n) break;
    if (ents.indexOf(i) < 0 && ents.indexOf(i + 1) < 0) {
      const x0 = i * BW + 0.4, x1 = Math.min(n, i + w) * BW - 0.4;
      b.box(x0 - 0.05, 3.45, 0, x1 + 0.05, 4.25, 0.14, C.black);
      b.rect(x0, 3.5, x1, 4.2, 0.15, r.ch(0.7) ? r.pick(RG.sign2) : r.pick(RG.sign), C.white);
    }
    i += w + (r.ch(0.3) ? 1 : 0);
  }
  b.box(-0.15, GF - 0.05, 0, L + 0.15, GF + 0.3, 0.45, mul(tint, 0.9));            // belt cornice
  // upper floors
  for (let f = 0; f < floors; f++) {
    const y0 = GF + 0.3 + f * FH;
    for (let i = 0; i < n; i++) {
      const x0 = i * BW;
      b.rect(x0, y0 - 0.3, x0 + BW, y0 + FH - 0.3, 0, RG.stucco, jit(tint, 0.03, r));
      const W = RG.stalWin, x = r();
      const win = x < 0.45 ? W[0] : x < 0.66 ? W[1] : x < 0.84 ? W[2] : x < 0.94 ? W[3] : W[4];
      b.rect(x0 + 1.0, y0 + 0.1, x0 + 2.6, y0 + 2.5, 0.04, win, C.white);
      if ((f === 1 || f === 3) && i % 3 === 1) { // stone balcony with balusters
        b.box(x0 + 0.6, y0 - 0.15, 0, x0 + 3.0, y0, 0.9, mul(tint, 0.85));
        b.box(x0 + 0.6, y0 + 0.85, 0.75, x0 + 3.0, y0 + 0.98, 0.95, mul(tint, 0.95));
        for (let k = 0; k < 9; k++) { const bx = x0 + 0.7 + k * 0.27; b.box(bx, y0, 0.8, bx + 0.12, y0 + 0.85, 0.9, tL); }
      }
    }
  }
  for (let i = 0; i <= n; i += 2) { const x = i * BW; b.box(x - 0.28, GF + 0.3, 0, x + 0.28, H - 0.7, 0.2, tL); } // pilasters
  b.box(-0.4, H - 0.7, -0.3, L + 0.4, H, 0.75, mul(tint, 0.92));                    // main cornice
  b.box(-0.2, H - 0.95, 0, L + 0.2, H - 0.7, 0.4, mul(tint, 0.7));
  b.box(0, H, -0.3, L, H + 0.9, 0.3, tint, { skip: 'ny' });                           // attic parapet
  // pitched metal roof
  const rc = o.roof || lin(0x5a4c44), yR = H + 3.2;
  b.quad([0, H, -0.3], [L, H, -0.3], [L, yR, -D / 2], [0, yR, -D / 2], RG.W, rc);
  b.quad([L, H, -D], [0, H, -D], [0, yR, -D / 2], [L, yR, -D / 2], RG.W, mul(rc, 0.7));
  for (let k = 0; k < 2; k++) { const cx = r.r(3, L - 3); b.box(cx - 0.4, H + 1, -5, cx + 0.4, yR + 1.2, -4.2, lin(0x7a5a48)); } // chimneys
  if (o.slogan != null) {
    const sx = L / 2 - 6, sy = yR - 0.6;
    for (let x = sx; x <= sx + 12.01; x += 3) b.box(x - 0.05, H + 1.0, -4.0, x + 0.05, sy + 1.6, -3.9, C.steel);
    b.box(sx, sy - 0.05, -4.0, sx + 12, sy + 0.05, -3.9, C.steel);
    b.rect(sx, sy, sx + 12, sy + 1.6, -3.85, RG.slogan[o.slogan % RG.slogan.length], C.white);
  }
  for (let k = 0; k < 3; k++) antenna(b, r.r(1, L - 1), yR - 1.2, r.r(-6, -2), r);
}
// tram stop pavilion in local facade frame: length along +x (0..4.2), open side facing +z (the road)
function tramStop(b, gl, r) {
  b.box(-0.4, 0, -2.1, 4.6, 0.16, 0.5, C.concrete);                                   // platform slab
  b.box(0, 0.16, -1.95, 4.2, 2.55, -1.75, C.concrete, { pz: RG.mosaic });             // mosaic back wall
  b.box(0, 0.16, -1.75, 0.16, 2.55, -0.3, C.concrete);
  b.box(4.04, 0.16, -1.75, 4.2, 2.55, -0.3, C.glass);
  b.box(-0.35, 2.55, -2.2, 4.55, 2.8, 0.55, C.concreteD, { skip: '' });               // roof slab
  b.box(0.6, 2.8, 0.48, 3.6, 3.3, 0.56, C.black);
  b.rect(0.65, 2.84, 3.55, 3.26, 0.57, RG.stopPlate, C.white);
  bench(b, 2.1, -1.3, 0, r, r.ch(0.55));
  b.rectX(0.17, 1.0, -1.6, 1.8, -0.8, RG.schedule, C.white);
  b.cyl(4.6, 0.16, 0.2, 0.22, 0.75, C.green, null, GEO.cyl8);                         // urn
  // «Т» stop sign on a pole, facing along the road (local +x = towards the camera)
  b.cyl(-0.9, 0, 0.25, 0.05, 3.3, C.steel, null, GEO.cyl6);
  b.rectX(-0.84, 2.2, -0.1, 3.3, 0.6, RG.stopSign, C.white); b.rectNX(-0.96, 2.2, -0.1, 3.3, 0.6, RG.stopSign, C.white);
  gl.rect(0.6, 2.2, 3.6, 2.75, -1.6, GLOW.pool, [0.5, 0.5, 0.5]);
}
function catenary(b, r) { // world coords, whole chunk: span wires on the lamp poles, contact wires over lanes
  for (const z of [-10, -30]) {
    for (const s of [-1, 1]) { b.seg(s * 5.4, 6.85, z, s * 2.4, 6.55, z, 0.022, C.black); b.box(s * 5.4 - 0.2, 6.7, z - 0.06, s * 5.4 + 0.05, 6.95, z + 0.06, C.steel); }
    b.seg(-2.4, 6.55, z, 2.4, 6.55, z, 0.022, C.black);
    for (const x of [-2.4, 2.4, -0.3, 0.3]) { b.seg(x, 6.55, z, x, WIRE_H, z, 0.018, C.black); b.box(x - 0.05, 6.3, z - 0.05, x + 0.05, 6.45, z + 0.05, [0.55, 0.42, 0.3]); }
    b.box(-0.45, WIRE_H - 0.03, z - 0.03, 0.45, WIRE_H + 0.03, z + 0.03, C.steel); // trolley spreader bar
  }
  for (const x of [-2.4, 2.4]) b.seg(x, WIRE_H, 0.5, x, WIRE_H, -CHUNK - 0.5, 0.03, C.black);
  for (const x of [-0.3, 0.3]) b.seg(x, WIRE_H, 0.5, x, WIRE_H, -CHUNK - 0.5, 0.026, C.black);
}
function buildProspekt(b, gb, gl, r, v) {
  // tram tracks embedded in the asphalt of lanes −1 / +1 (ground atlas, receives shadows)
  for (let z = 0; z > -CHUNK; z -= 4) for (const lx of [-2.4, 2.4]) gb.gq(lx - 1.0, lx + 1.0, z - 4, z, 0.02, GR.track, jit([1, 1, 1], 0.04, r));
  catenary(b, r);
  for (const s of [-1, 1]) {
    curb(b, s, 0.15);
    // wide sidewalk up to the facades
    for (let z = 0; z > -CHUNK; z -= 5) for (let x = 4.45; x < 14; x += 3.2) { const xa = s * x, xb = s * Math.min(14.5, x + 3.2); gb.gq(Math.min(xa, xb), Math.max(xa, xb), z - 5, z, 0.12, r.ch(0.1) ? GR.walkB : GR.walkA, [0.95, 0.95, 0.95], true); }
    sideGround(gb, s, 'prospekt', r, { far: 14.5 });
    for (const z of [-10, -30]) lamp(b, gl, s, z, 'concrete');
    // trees in pits along the curb
    for (const z of [-4, -20, -36]) if (r.ch(0.8)) { const x = s * 7.6; b.box(x - 0.7, 0.12, z - 0.7, x + 0.7, 0.16, z + 0.7, C.mud); tree(b, x, z, r, r.ch(0.5) ? 'poplar' : 'birch'); }
    const stopHere = (v === 0 && s > 0) || (v === 1 && s < 0) || (v === 2 && r.ch(0.5));
    if (stopHere) {
      b.push(sideM(s, 4.9, -26, 4.2)); tramStop(b, gl, r); b.pop();
      b.push(sideM(s, 5.2, -19.5, 2.6)); kiosk(b, gl, r, 0, 0, s); b.pop();
      gl.gq(s * 5.6 - 2, s * 5.6 + 2, -24, -16, 0.14, GLOW.pool, [0.6, 0.6, 0.6]);
    } else {
      if (r.ch(0.6)) { b.push(sideM(s, 5.0, -22, 2.6)); kiosk(b, gl, r, 0, 0, s); b.pop(); }
      if (r.ch(0.5)) { b.push(sideM(s, 5.0, -15, 1)); phone(b, 0); b.pop(); }
      if (r.ch(0.5)) bench(b, s * 9.8, -24, s > 0 ? -Math.PI / 2 : Math.PI / 2, r, r.ch(0.5));
    }
    // facades: continuous stalinka row (40 m) or khrushchevka with shops + side street
    const stal = v === 2 ? true : (v === 0 ? true : s < 0);
    if (stal) {
      b.push(sideM(s, 14.5, -CHUNK, CHUNK));
      stalinka(b, gl, r, CHUNK, { tint: r.pick([lin(0xe0c890), lin(0xd8c8a8), lin(0xe8b880), lin(0xc8b8a0)]), floors: r.ch(0.3) ? 7 : 6, slogan: (v === 2 && s > 0) ? r.i(0, 2) : null, ents: [r.i(1, 9)] });
      b.pop();
    } else {
      const bays = 9, L = 27;
      b.push(sideM(s, 14.5, -CHUNK + 1, L));
      khrush(b, r, bays, { kind: 'brick', tint: r.pick([C.silicate, C.ochre]), shop: true, ents: [4] });
      for (let i = 0; i < 2; i++) { const sx = 1 + i * 13 + r.r(0, 3); b.rect(sx, 3.0, sx + 6, 4.5, 0.2, r.pick(RG.sign2), C.white); }
      b.pop();
      // side street opening: far building + bushes
      farBuilding(b, r, s, 40, {});
      for (let i = 0; i < 2; i++) tree(b, s * r.r(16, 24), r.r(-12, -2), r, 'bush');
    }
  }
}

/* ---------------- glow (sodium lamps) ---------------- */
let GLOW = {};
function buildGlowTex() {
  const c = cnv(128, 64), g = c.getContext('2d');
  let gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,236,190,1)'); gr.addColorStop(0.15, 'rgba(255,190,110,0.85)'); gr.addColorStop(0.45, 'rgba(242,165,65,0.25)'); gr.addColorStop(1, 'rgba(242,165,65,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  gr = g.createRadialGradient(96, 32, 0, 96, 32, 32);
  gr.addColorStop(0, 'rgba(255,190,110,0.32)'); gr.addColorStop(0.5, 'rgba(242,165,65,0.14)'); gr.addColorStop(1, 'rgba(242,165,65,0)');
  g.fillStyle = gr; g.fillRect(64, 0, 64, 64);
  GLOW.head = { u0: 0.01, u1: 0.49, v0: 0.02, v1: 0.98 };
  GLOW.pool = { u0: 0.51, u1: 0.99, v0: 0.02, v1: 0.98 };
  return c;
}

/* ---------------- world state ---------------- */
const W = G.World = {
  zone: 'yards', zoneHere: 'yards', zoneAhead: 'yards', traveled: 0,
  zoneAt: zoneOf, zoneLeftAt, setStart, WIRE_H,
};
let scene, variants = {}, active = [], nextIdx = 0, lastDist = 0, root, mats = {};
const VARIANTS = { yards: 4, garages: 3, market: 3, railway: 3, prospekt: 3 };

W.setupLights = function (sc) {
  const fogCol = 0x6a717c;
  const sky = cnv(4, 256), g = sky.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#363d4c'); gr.addColorStop(0.3, '#4f5767'); gr.addColorStop(0.5, '#6a717c'); gr.addColorStop(1, '#6a717c');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const st = new T.CanvasTexture(sky); if (SRGB) st.encoding = T.sRGBEncoding;
  sc.background = st;
  sc.fog = new T.Fog(fogCol, 18, 150);
  const hemi = new T.HemisphereLight(0xaab4c4, 0x4a4038, 0.95); sc.add(hemi);
  const dir = new T.DirectionalLight(0xffd8b0, 0.55);
  dir.position.set(-7, 14, 8); dir.target.position.set(0, 0, -3);
  dir.castShadow = true;
  dir.shadow.mapSize.set(1024, 1024);
  const sc2 = dir.shadow.camera; sc2.left = -7; sc2.right = 7; sc2.top = 9; sc2.bottom = -9; sc2.near = 1; sc2.far = 40;
  dir.shadow.bias = -0.0008; dir.shadow.normalBias = 0.02;
  sc.add(dir); sc.add(dir.target);
  W.hemi = hemi; W.dir = dir;
};

W.init = function (sc, renderer) {
  scene = sc;
  SRGB = !renderer || renderer.outputEncoding === T.sRGBEncoding;
  const t0 = performance.now();
  W.setupLights(sc);
  buildPalette(); buildGeo();
  buildAtlas();
  const gcan = buildGround();
  const gcan2 = buildGlowTex();
  const aniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const mk = (c, srgb) => { const t = new T.CanvasTexture(c); if (srgb && SRGB) t.encoding = T.sRGBEncoding; t.anisotropy = aniso; return t; };
  const atlasT = mk(atlasC, true), emisT = mk(emisC, true), groundT = mk(gcan, true), glowT = mk(gcan2, true);
  mats.main = new T.MeshLambertMaterial({ map: atlasT, emissiveMap: emisT, emissive: 0xffffff, vertexColors: true, alphaTest: 0.5 });
  mats.ground = new T.MeshLambertMaterial({ map: groundT, vertexColors: true });
  mats.glow = new T.MeshBasicMaterial({ map: glowT, vertexColors: true, transparent: true, depthWrite: false, fog: true });
  root = new T.Group(); root.name = 'world'; sc.add(root);
  // pre-build chunk variants
  let seed = 7;
  for (const zone in VARIANTS) {
    variants[zone] = [];
    for (let v = 0; v < VARIANTS[zone]; v++) {
      const r = RNG(seed++ * 977 + 13);
      const b = new Builder(), gb = new Builder(), gl = new Builder();
      groundStrip(gb, zone, r);
      if (zone === 'yards') buildYards(b, gb, gl, r, v);
      else if (zone === 'garages') buildGarages(b, gb, gl, r, v);
      else if (zone === 'market') buildMarket(b, gb, gl, r, v);
      else if (zone === 'prospekt') buildProspekt(b, gb, gl, r, v);
      else buildRailway(b, gb, gl, r, v);
      const vv = { zone, v, main: b.finish(), ground: gb.finish(), glow: gl.finish(), pool: [] };
      variants[zone].push(vv);
    }
  }
  // instance pool: 3 groups per variant
  for (const zone in variants) for (const vv of variants[zone]) for (let k = 0; k < 3; k++) vv.pool.push(makeInst(vv));
  W.reset();
  W.buildMs = Math.round(performance.now() - t0);
};
function makeInst(vv) {
  const g = new T.Group(); g.visible = false; g.userData.vv = vv;
  if (vv.main) g.add(new T.Mesh(vv.main, mats.main));
  if (vv.ground) { const m = new T.Mesh(vv.ground, mats.ground); m.receiveShadow = true; g.add(m); }
  if (vv.glow) { const m = new T.Mesh(vv.glow, mats.glow); m.renderOrder = 2; g.add(m); }
  root.add(g);
  return g;
}
let lastV = {};
function spawnChunk(i) {
  const zone = zoneOf(i * CHUNK);
  const list = variants[zone];
  let vi = Math.floor(Math.random() * list.length);
  if (list.length > 1 && vi === lastV[zone]) vi = (vi + 1) % list.length;
  lastV[zone] = vi;
  let vv = list[vi];
  if (!vv.pool.length) { vv = list.find(x => x.pool.length) || vv; }
  const g = vv.pool.length ? vv.pool.pop() : makeInst(vv);
  g.visible = true; g.userData.i = i;
  g.position.z = W.traveled - i * CHUNK + CHUNK / 2;
  active.push(g);
}
function placeAll() {
  for (let k = 0; k < active.length; k++) { const g = active[k]; g.position.z = W.traveled - g.userData.i * CHUNK + CHUNK / 2; }
}
W.reset = function () {
  for (const g of active) { g.visible = false; g.userData.vv.pool.push(g); }
  active.length = 0; W.traveled = 0; nextIdx = 0; lastV = {};
  while (W.traveled - nextIdx * CHUNK + CHUNK / 2 - CHUNK > -SPAWN_FAR) spawnChunk(nextIdx++);
  W.zone = W.zoneAhead = zoneOf(155); W.zoneHere = zoneOf(0); W.zoneLeft = zoneLeftAt(155);
};
W.update = function (dt, speed, dist) {
  if (!root) return;
  if (dist != null) { if (dist < lastDist - 5) W.reset(); lastDist = dist; }
  W.traveled += (speed || 0) * dt;
  placeAll();
  // recycle passed chunks
  for (let k = active.length - 1; k >= 0; k--) {
    const g = active[k];
    if (g.position.z - CHUNK > KILL_NEAR) { g.visible = false; g.userData.vv.pool.push(g); active.splice(k, 1); }
  }
  while (W.traveled - nextIdx * CHUNK + CHUNK / 2 - CHUNK > -SPAWN_FAR) spawnChunk(nextIdx++);
  // zone the obstacle spawner sees (spawn happens ~150-160 m ahead) and the zone at the player
  W.zone = W.zoneAhead = zoneOf(W.traveled + 155);
  W.zoneHere = zoneOf(W.traveled);
  W.zoneLeft = zoneLeftAt(W.traveled + 155); // metres of the current spawn zone left (obstacles avoid long segments across a border)
};
})();
