/* «ДВОРЫ» — characters: hero (player) and soldier (chaser).
   Low-poly hierarchical rigs built from primitives, canvas-generated textures, procedural animation.
   API: G.Chars.createPlayer() / G.Chars.createChaser() -> { root, update(dt, state, info) } */
window.G = window.G || {};
(function () {
  'use strict';
  const T = THREE;
  const PI = Math.PI, TAU = PI * 2;

  /* ------------------------------------------------------------------ helpers */
  function col(hex) { const c = new T.Color(hex); if (c.convertSRGBToLinear) c.convertSRGBToLinear(); return c; }
  function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function toTex(c) {
    const t = new T.CanvasTexture(c);
    if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding;
    t.anisotropy = 2; t.needsUpdate = true; return t;
  }
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  let GRAD = null;
  function gradMap() {
    if (GRAD) return GRAD;
    const d = new Uint8Array([120, 120, 120, 255, 185, 185, 185, 255, 255, 255, 255, 255]);
    GRAD = new T.DataTexture(d, 3, 1, T.RGBAFormat);
    GRAD.minFilter = GRAD.magFilter = T.NearestFilter; GRAD.generateMipmaps = false; GRAD.needsUpdate = true;
    return GRAD;
  }
  function toon(o) {
    const p = { gradientMap: gradMap() };
    if (o.map) p.map = o.map;
    p.color = col(o.color !== undefined ? o.color : 0xffffff);
    if (o.emissive) p.emissive = col(o.emissive);
    return new T.MeshToonMaterial(p);
  }

  /* noise / knit speckle on canvas */
  function speckle(g, w, h, n, alpha, r, light) {
    for (let i = 0; i < n; i++) {
      const v = light ? 255 : 0;
      g.fillStyle = `rgba(${v},${v},${v},${alpha * r()})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
  }
  /* call fn at x and wrapped copies (horizontal seam of cylindrical UV) */
  function wrap(W, x, half, fn) { fn(x); if (x - half < 0) fn(x + W); if (x + half > W) fn(x - W); }

  /* ------------------------------------------------------------------ tattoo flash (grey-black ink) */
  const INK = 'rgba(28,24,26,0.92)', INK2 = 'rgba(30,26,28,0.55)', INK3 = 'rgba(40,34,36,0.28)';
  const SERIF = '"Times New Roman","DejaVu Serif","Liberation Serif",Georgia,serif';

  function tCross(g, x, y, s, rays) {
    g.save(); g.translate(x, y);
    if (rays) {
      g.strokeStyle = INK2; g.lineWidth = Math.max(1, s * 0.03);
      for (let i = 0; i < 20; i++) { const a = i / 20 * TAU; g.beginPath(); g.moveTo(Math.cos(a) * s * 0.3, -s * 0.22 + Math.sin(a) * s * 0.3); g.lineTo(Math.cos(a) * s * 0.75, -s * 0.22 + Math.sin(a) * s * 0.75); g.stroke(); }
    }
    g.fillStyle = INK; const w = s * 0.13;
    g.fillRect(-w / 2, -s * 0.62, w, s * 1.22);
    g.fillRect(-s * 0.17, -s * 0.48, s * 0.34, w * 0.8);
    g.fillRect(-s * 0.38, -s * 0.26, s * 0.76, w);
    g.save(); g.translate(0, s * 0.3); g.rotate(-0.4); g.fillRect(-s * 0.2, -w * 0.4, s * 0.4, w * 0.8); g.restore();
    // light highlight inside the cross (shaded tattoo look)
    g.fillStyle = 'rgba(200,170,150,0.35)'; g.fillRect(-w * 0.15, -s * 0.55, w * 0.3, s * 1.05);
    g.restore();
  }
  function dome(g, x, y, r) {
    g.beginPath(); g.moveTo(x - r, y);
    g.bezierCurveTo(x - r * 1.25, y - r * 1.1, x - r * 0.2, y - r * 1.2, x, y - r * 2);
    g.bezierCurveTo(x + r * 0.2, y - r * 1.2, x + r * 1.25, y - r * 1.1, x + r, y);
    g.closePath(); g.fill();
    g.fillRect(x - r * 0.06, y - r * 2.7, r * 0.12, r * 0.75); g.fillRect(x - r * 0.3, y - r * 2.45, r * 0.6, r * 0.1);
  }
  function tChurch(g, x, y, s) {
    g.save(); g.translate(x, y);
    g.fillStyle = INK3; g.fillRect(-s * 0.55, -s * 0.15, s * 1.1, s * 0.45);
    g.fillStyle = INK2; g.fillRect(-s * 0.45, -s * 0.35, s * 0.9, s * 0.62);
    g.fillRect(-s * 0.16, -s * 0.62, s * 0.32, s * 0.3);
    g.fillStyle = INK;
    dome(g, 0, -s * 0.62, s * 0.18); dome(g, -s * 0.33, -s * 0.35, s * 0.11); dome(g, s * 0.33, -s * 0.35, s * 0.11);
    g.fillStyle = 'rgba(210,175,150,0.9)';
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.arc(i * s * 0.16, -s * 0.12, s * 0.04, PI, 0); g.lineTo(i * s * 0.16 + s * 0.04, -s * 0.02); g.lineTo(i * s * 0.16 - s * 0.04, -s * 0.02); g.fill(); }
    g.fillStyle = INK; g.fillRect(-s * 0.08, s * 0.05, s * 0.16, s * 0.22);
    g.restore();
  }
  function tStar(g, x, y, s) {
    g.save(); g.translate(x, y);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU, b = a + TAU / 16, c = a - TAU / 16;
      const L = i % 2 ? s * 0.32 : s * 0.5;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * L, Math.sin(a) * L); g.lineTo(Math.cos(b) * s * 0.12, Math.sin(b) * s * 0.12); g.closePath();
      g.fillStyle = INK; g.fill();
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * L, Math.sin(a) * L); g.lineTo(Math.cos(c) * s * 0.12, Math.sin(c) * s * 0.12); g.closePath();
      g.fillStyle = INK3; g.fill(); g.strokeStyle = INK; g.lineWidth = 1; g.stroke();
    }
    g.restore();
  }
  function tSkull(g, x, y, s) {
    g.save(); g.translate(x, y);
    g.fillStyle = INK3; g.beginPath(); g.ellipse(0, 0, s * 0.32, s * 0.36, 0, 0, TAU); g.fill();
    g.strokeStyle = INK; g.lineWidth = Math.max(1.2, s * 0.04); g.stroke();
    g.fillStyle = INK3; g.fillRect(-s * 0.2, s * 0.22, s * 0.4, s * 0.2); g.strokeRect(-s * 0.2, s * 0.22, s * 0.4, s * 0.2);
    g.fillStyle = INK; g.beginPath(); g.ellipse(-s * 0.13, s * 0.02, s * 0.09, s * 0.1, 0, 0, TAU); g.ellipse(s * 0.13, s * 0.02, s * 0.09, s * 0.1, 0, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(0, s * 0.1); g.lineTo(-s * 0.04, s * 0.2); g.lineTo(s * 0.04, s * 0.2); g.fill();
    for (let i = -2; i <= 2; i++) g.fillRect(i * s * 0.07 - 0.5, s * 0.24, 1, s * 0.16);
    // crown
    g.beginPath(); g.moveTo(-s * 0.3, -s * 0.3);
    for (let i = 0; i <= 4; i++) { g.lineTo(-s * 0.3 + i * s * 0.15, -s * 0.62); g.lineTo(-s * 0.3 + i * s * 0.15 + s * 0.075, -s * 0.42); }
    g.lineTo(s * 0.3, -s * 0.3); g.closePath(); g.fillStyle = INK2; g.fill(); g.stroke();
    g.restore();
  }
  function tRose(g, x, y, s) {
    g.save(); g.translate(x, y);
    g.fillStyle = INK2;
    g.beginPath(); g.ellipse(-s * 0.35, s * 0.25, s * 0.25, s * 0.1, -0.6, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(s * 0.35, s * 0.25, s * 0.25, s * 0.1, 0.6, 0, TAU); g.fill();
    g.fillStyle = INK3; g.beginPath(); g.arc(0, 0, s * 0.3, 0, TAU); g.fill();
    g.strokeStyle = INK; g.lineWidth = Math.max(1, s * 0.05);
    for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(0, 0, s * (0.08 + i * 0.07), i, i + 4.2); g.stroke(); }
    g.restore();
  }
  function tFace(g, x, y, s) { // madonna-like veiled face (simplified)
    g.save(); g.translate(x, y);
    g.fillStyle = INK2; g.beginPath(); g.ellipse(0, 0, s * 0.42, s * 0.55, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(205,170,148,0.95)'; g.beginPath(); g.ellipse(0, s * 0.05, s * 0.24, s * 0.33, 0, 0, TAU); g.fill();
    g.fillStyle = INK; g.fillRect(-s * 0.15, -s * 0.02, s * 0.1, s * 0.03); g.fillRect(s * 0.05, -s * 0.02, s * 0.1, s * 0.03);
    g.fillRect(-s * 0.01, s * 0.02, s * 0.02, s * 0.14); g.fillRect(-s * 0.07, s * 0.22, s * 0.14, s * 0.025);
    g.strokeStyle = INK2; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, s * 0.62, PI * 1.1, PI * 1.9); g.stroke();
    g.restore();
  }
  function tText(g, x, y, txt, size, arc) {
    g.save(); g.translate(x, y);
    g.font = `bold ${size}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (arc) {
      const w = g.measureText(txt).width; const R = w * 1.1; let a = -w / R / 2;
      for (const ch of txt) {
        const cw = g.measureText(ch).width; a += cw / R / 2;
        g.save(); g.translate(Math.sin(a) * R, R - Math.cos(a) * R); g.rotate(a);
        g.fillStyle = INK; g.fillText(ch, 0, 0); g.restore(); a += cw / R / 2;
      }
    } else { g.fillStyle = INK; g.fillText(txt, 0, 0); }
    g.restore();
  }
  function tWire(g, W, y, s) {
    g.strokeStyle = INK; g.lineWidth = Math.max(1, s * 0.08);
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      for (let x = 0; x <= W; x += 4) { const yy = y + Math.sin(x / s * 1.3 + k * PI) * s * 0.35; x ? g.lineTo(x, yy) : g.moveTo(x, yy); }
      g.stroke();
    }
    for (let x = s; x < W; x += s * 2.4) {
      g.beginPath(); g.moveTo(x - s * 0.4, y - s * 0.5); g.lineTo(x + s * 0.4, y + s * 0.5); g.moveTo(x + s * 0.4, y - s * 0.5); g.lineTo(x - s * 0.4, y + s * 0.5); g.stroke();
    }
  }
  function tFill(g, W, H, r, n) { // background smoke/shading + small flash to cover skin densely
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * H, rr = 6 + r() * 22;
      const grd = g.createRadialGradient(x, y, 0, x, y, rr);
      grd.addColorStop(0, 'rgba(30,27,29,0.55)'); grd.addColorStop(1, 'rgba(35,30,32,0)');
      g.fillStyle = grd; g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    g.strokeStyle = INK2; g.lineWidth = 1;
    for (let i = 0; i < n * 0.6; i++) { // scrolls / ornamental lines
      const x = r() * W, y = r() * H, rr = 4 + r() * 12;
      g.beginPath(); g.arc(x, y, rr, r() * TAU, r() * TAU + 2.5); g.stroke();
    }
  }
  function skinBase(g, W, H, r) {
    g.fillStyle = '#c0a696'; g.fillRect(0, 0, W, H);
    speckle(g, W, H, W * H / 40, 0.06, r, false);
  }

  function sleeveCanvas(seed, upper) {
    const W = 384, H = 320, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(seed);
    skinBase(g, W, H, r); tFill(g, W, H, r, 230);
    for (let i = 0; i < 26; i++) { const f = [tStar, tRose, tSkull, tCross][i % 4]; f(g, r() * W, r() * H, 22 + r() * 26); }
    if (upper) {
      // outer side (u≈0.25 / 0.75) gets the church + ПРАВОСЛАВИЕ, back (u≈0) a star, front a rose
      wrap(W, W * 0.75, 80, (x) => { tText(g, x, 46, 'ПРАВОСЛАВИЕ', 26, true); tCross(g, x, 120, 60, true); tChurch(g, x, 225, 120); });
      wrap(W, W * 0.25, 80, (x) => { tText(g, x, 40, 'ЗА ВОРОВ', 28, true); tFace(g, x, 130, 90); tRose(g, x, 240, 50); });
      wrap(W, 0, 40, (x) => { tStar(g, x, 110, 70); tSkull(g, x, 230, 70); });
      wrap(W, W * 0.5, 40, (x) => { tStar(g, x, 90, 55); tRose(g, x, 200, 60); });
      tWire(g, W, H - 18, 9);
    } else {
      tWire(g, W, 16, 9);
      wrap(W, W * 0.75, 70, (x) => { tSkull(g, x, 120, 90); tStar(g, x, 250, 70); });
      wrap(W, W * 0.25, 70, (x) => { tText(g, x, 60, 'ЖИЗНЬ', 30); tText(g, x, 92, 'ВОРОВСКАЯ', 26); tCross(g, x, 190, 90, true); });
      wrap(W, 0, 40, (x) => { tRose(g, x, 90, 60); tFace(g, x, 220, 80); });
      wrap(W, W * 0.5, 40, (x) => { tStar(g, x, 110, 60); tChurch(g, x, 250, 90); });
    }
    speckle(g, W, H, 2500, 0.08, r, false);
    return toTex(c);
  }

  /* torso: white ribbed tank top with tattooed chest/back above the neckline.
     cylinder UV: u=0 back(+z), 0.25 right(+x), 0.5 front(-z), 0.75 left */
  function torsoCanvas() {
    const W = 512, H = 256, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(77);
    skinBase(g, W, H, r); tFill(g, W, H * 0.6, r, 60);
    // chest piece (front) & back piece
    tText(g, 256, 22, 'ЖИЗНЬ ВОРОВСКАЯ', 20, true);
    tCross(g, 256, 66, 52, true);
    tStar(g, 196, 40, 34); tStar(g, 316, 40, 34);
    wrap(W, 0, 90, (x) => { tChurch(g, x, 70, 110); tText(g, x, 18, 'БОГ', 20); });
    tRose(g, 128, 30, 30); tRose(g, 384, 30, 30);
    // tank top shape
    const top = (u) => {
      let y = 0;
      const df = Math.abs(u - 256), db = Math.min(u, W - u), da = Math.min(Math.abs(u - 128), Math.abs(u - 384));
      if (df < 64) y = Math.max(y, H * 0.36 * Math.sqrt(1 - (df / 64) ** 2));
      if (db < 60) y = Math.max(y, H * 0.24 * Math.sqrt(1 - (db / 60) ** 2));
      if (da < 52) y = Math.max(y, H * 0.5 * Math.sqrt(1 - (da / 52) ** 2));
      return y + 6;
    };
    g.beginPath(); g.moveTo(0, H);
    for (let u = 0; u <= W; u += 2) g.lineTo(u, top(u));
    g.lineTo(W, H); g.closePath();
    g.fillStyle = '#ebe6dc'; g.fill();
    g.save(); g.clip();
    for (let u = 0; u < W; u += 3) { g.fillStyle = u % 6 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.25)'; g.fillRect(u, 0, 1, H); }
    // dirt / wear & soft fold shading
    for (let i = 0; i < 30; i++) { const x = r() * W, y = H * 0.4 + r() * H * 0.6, rr = 10 + r() * 30; const grd = g.createRadialGradient(x, y, 0, x, y, rr); grd.addColorStop(0, 'rgba(120,110,90,0.12)'); grd.addColorStop(1, 'rgba(120,110,90,0)'); g.fillStyle = grd; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    g.fillStyle = 'rgba(90,80,70,0.18)'; g.fillRect(0, H - 8, W, 8);
    g.restore();
    // binding along the edge
    g.beginPath(); for (let u = 0; u <= W; u += 2) { const y = top(u); u ? g.lineTo(u, y) : g.moveTo(u, y); }
    g.strokeStyle = '#d9d3c6'; g.lineWidth = 5; g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.beginPath(); for (let u = 0; u <= W; u += 2) { const y = top(u) + 3; u ? g.lineTo(u, y) : g.moveTo(u, y); } g.stroke();
    return toTex(c);
  }

  /* balaclava head. SphereGeometry UV: u=0.75 is front (-z), u=0.25 back; canvas top = crown */
  function headCanvas() {
    const W = 256, H = 128, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(5);
    g.fillStyle = '#1b1b1e'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x += 2) { g.fillStyle = 'rgba(255,255,255,0.025)'; g.fillRect(x, 0, 1, H); }
    speckle(g, W, H, 900, 0.07, r, true);
    // eye opening
    const fx = 192, ey = H * 0.5;
    g.fillStyle = '#c9997e';
    g.beginPath(); g.ellipse(fx, ey, 30, 7.5, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(90,50,40,0.5)'; g.fillRect(fx - 30, ey - 8, 60, 3);
    // eyes
    for (const s of [-1, 1]) {
      g.fillStyle = '#f2ece4'; g.beginPath(); g.ellipse(fx + s * 12, ey + 0.5, 6, 3.2, 0, 0, TAU); g.fill();
      g.fillStyle = '#2a1c14'; g.beginPath(); g.arc(fx + s * 11.5, ey + 0.5, 2.8, 0, TAU); g.fill();
      g.fillStyle = '#2a2020'; g.fillRect(fx + s * 12 - 7, ey - 6, 14, 2.4); // brow
    }
    // nose ridge shading below the slit
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(fx - 3, ey + 9, 6, 24);
    // generic word on forehead and back
    g.fillStyle = '#f4f1ea'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = 'bold 17px "Arial Black","DejaVu Sans",Arial,sans-serif';
    g.fillText('ДВОРЫ', fx, H * 0.3);
    g.font = 'bold 26px "Arial Black","DejaVu Sans",Arial,sans-serif';
    g.fillText('ДВОРЫ', 64, H * 0.3);
    return toTex(c);
  }

  /* washed black baggy jeans (u=0 back) */
  function jeansCanvas() {
    const W = 256, H = 256, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(31);
    g.fillStyle = '#2e2e33'; g.fillRect(0, 0, W, H);
    for (let x = 0; x < W; x++) { g.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.05})`; g.fillRect(x, 0, 1, H); }
    // washed fade on front of thigh & knee, back of knee
    const blot = (x, y, rx, ry, a) => { const grd = g.createRadialGradient(x, y, 0, x, y, rx); grd.addColorStop(0, `rgba(150,150,158,${a})`); grd.addColorStop(1, 'rgba(150,150,158,0)'); g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y); g.fillStyle = grd; g.fillRect(x - rx, y - rx, rx * 2, rx * 2); g.restore(); };
    blot(128, 70, 50, 70, 0.35); blot(128, 180, 40, 50, 0.3); blot(0, 120, 30, 60, 0.18); blot(256, 120, 30, 60, 0.18);
    // whiskers
    g.strokeStyle = 'rgba(190,190,200,0.22)'; g.lineWidth = 2;
    for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(100 + i * 3, 10 + i * 9); g.quadraticCurveTo(128, 30 + i * 9, 156 - i * 3, 10 + i * 9); g.stroke(); }
    // rips / distress on front
    for (let i = 0; i < 6; i++) {
      const x = 100 + r() * 56, y = 40 + r() * 170, w = 8 + r() * 16;
      g.fillStyle = 'rgba(15,15,17,0.9)'; g.beginPath(); g.ellipse(x, y, w / 2, 3 + r() * 3, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(210,210,215,0.55)'; g.lineWidth = 1;
      for (let k = -3; k <= 3; k += 2) { g.beginPath(); g.moveTo(x - w / 2, y + k); g.lineTo(x + w / 2, y + k); g.stroke(); }
    }
    // side seams + cargo pocket outline on outer sides
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(63, 0, 2, H); g.fillRect(191, 0, 2, H);
    speckle(g, W, H, 4000, 0.1, r, true);
    return toTex(c);
  }

  /* camo patterns */
  function camoCanvas(base, colors, seed, W = 256, H = 256, webbing) {
    const c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    for (const [cc, n, sz] of colors) {
      g.fillStyle = cc;
      for (let i = 0; i < n; i++) {
        const x = r() * W, y = r() * H, s = sz * (0.5 + r());
        for (let dx = -W; dx <= W; dx += W) for (let dy = -H; dy <= H; dy += H) {
          g.beginPath();
          const k = 6 + (r() * 4 | 0);
          for (let j = 0; j < k; j++) { const a = j / k * TAU, rr = s * (0.5 + r() * 0.6); const px = x + dx + Math.cos(a) * rr * 1.4, py = y + dy + Math.sin(a) * rr * 0.8; j ? g.lineTo(px, py) : g.moveTo(px, py); }
          g.closePath(); g.fill();
        }
      }
    }
    speckle(g, W, H, W * H / 25, 0.08, r, false);
    if (webbing) { // MOLLE rows
      for (let y = 10; y < H; y += 26) {
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 10, W, 2);
        g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, y, W, 1);
        for (let x = 0; x < W; x += 24) { g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x, y, 2, 11); }
      }
    }
    return toTex(c);
  }
  function knitCanvas(base, seed, lines) {
    const W = 128, H = 128, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(seed);
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    speckle(g, W, H, 900, 0.04, r, true); speckle(g, W, H, 900, 0.05, r, false);
    if (lines) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 60, W, 2); g.fillRect(63, 0, 2, H); g.fillStyle = 'rgba(0,0,0,0.18)'; for (let i = 0; i < 4; i++) g.fillRect(20 + i * 25, 0, 1, 60); }
    return toTex(c);
  }
  function deckCanvas() {
    const W = 64, H = 256, c = mkCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#f2c21c'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#d8331f'; for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(0, i * 34); g.lineTo(W, i * 34 + 20); g.lineTo(W, i * 34 + 30); g.lineTo(0, i * 34 + 10); g.fill(); }
    g.fillStyle = '#111'; g.beginPath(); g.arc(32, 128, 22, 0, TAU); g.fill();
    g.fillStyle = '#f2c21c'; g.font = 'bold 22px "DejaVu Sans",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Д', 32, 129);
    return toTex(c);
  }

  /* ------------------------------------------------------------------ shared materials (lazy) */
  let M = null;
  function mats() {
    if (M) return M;
    M = {
      // hero
      sleeveU: toon({ map: sleeveCanvas(11, true) }),
      sleeveF: toon({ map: sleeveCanvas(23, false) }),
      torso: toon({ map: torsoCanvas() }),
      skin: toon({ color: 0xbda393 }),
      skinTat: toon({ color: 0x9a7a68 }),
      head: toon({ map: headCanvas() }),
      black: toon({ color: 0x1c1c20 }),
      jeans: toon({ map: jeansCanvas() }),
      jeansDark: toon({ color: 0x2a2a2f }),
      shoe: toon({ color: 0x18181b }),
      sole: toon({ color: 0x2e2e32 }),
      tank: toon({ color: 0xebe6dc }),
      silver: toon({ color: 0xd0d4da, emissive: 0x303236 }),
      watch: toon({ color: 0x101012 }),
      // board
      grip: toon({ color: 0x151517 }),
      deck: toon({ map: deckCanvas() }),
      deckEdge: toon({ color: 0xe0521a }),
      wheel: toon({ color: 0xf0e8c8 }),
      truck: toon({ color: 0x9a9ea6 }),
      // soldier
      olive: toon({ map: knitCanvas('#5c604f', 41, false) }),
      oliveSeam: toon({ map: knitCanvas('#585c4b', 42, true) }),
      oliveDark: toon({ color: 0x4b4f40 }),
      camo: toon({ map: camoCanvas('#958a69', [['#6e6145', 22, 16], ['#5c6645', 18, 14], ['#b3a682', 12, 12], ['#3a352a', 30, 5]], 9) }),
      camoMolle: toon({ map: camoCanvas('#958a69', [['#6e6145', 22, 16], ['#5c6645', 18, 14], ['#b3a682', 12, 12], ['#3a352a', 30, 5]], 19, 256, 256, true) }),
      camoBlk: toon({ map: camoCanvas('#2b2c2a', [['#43463f', 22, 18], ['#55584c', 12, 12], ['#171717', 30, 8]], 13) }),
      coyote: toon({ color: 0x8c7d5c }),
      coyoteDark: toon({ color: 0x6c5f45 }),
      glove: toon({ color: 0x18181a }),
      gear: toon({ color: 0x232325 }),
      mag: toon({ color: 0x2a2a2c }),
      boot: toon({ color: 0x1a1a1c }),
      // «САЛЮТ» rocket
      rocket: toon({ map: rocketCanvas() }),
      rocketNose: toon({ color: 0xe8b21c }),
      stick: toon({ color: 0x9c7a4c }),
      flame: new T.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.85, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
      flameCore: new T.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }),
    };
    return M;
  }

  /* ------------------------------------------------------------------ geometry builder
     Parts are merged per (bone, material) into one mesh to keep draw calls low. */
  function Builder() { this.groups = new Map(); }
  Builder.prototype.add = function (bone, geo, mat, p, r, s) {
    const m = new T.Matrix4(), q = new T.Quaternion();
    if (r) q.setFromEuler(new T.Euler(r[0] || 0, r[1] || 0, r[2] || 0));
    m.compose(new T.Vector3(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 0), q, new T.Vector3(s ? s[0] : 1, s ? s[1] : 1, s ? s[2] : 1));
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    // a negative-determinant scale would flip faces; we never use one
    const key = bone.uuid + '|' + mat.uuid;
    if (!this.groups.has(key)) this.groups.set(key, { bone, mat, list: [] });
    this.groups.get(key).list.push(g);
    geo.dispose && geo !== g && geo.dispose();
    return this;
  };
  Builder.prototype.finish = function () {
    let tris = 0;
    for (const { bone, mat, list } of this.groups.values()) {
      let n = 0; for (const g of list) n += g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      let o = 0;
      for (const g of list) {
        const c = g.attributes.position.count;
        pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
        if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
        o += c; g.dispose();
      }
      const bg = new T.BufferGeometry();
      bg.setAttribute('position', new T.BufferAttribute(pos, 3));
      bg.setAttribute('normal', new T.BufferAttribute(nor, 3));
      bg.setAttribute('uv', new T.BufferAttribute(uv, 2));
      bg.computeBoundingSphere();
      const mesh = new T.Mesh(bg, mat); mesh.castShadow = true; mesh.receiveShadow = false;
      bone.add(mesh); tris += n / 3;
    }
    this.groups.clear();
    return tris;
  };

  const Box = (w, h, d) => new T.BoxGeometry(w, h, d);
  const Cyl = (rt, rb, h, seg) => new T.CylinderGeometry(rt, rb, h, seg || 8, 1);
  const Cap = (r, len, cs, rs) => { // capsule with UV v remapped linearly along height (default lathe UVs squash the body)
    const g = new T.CapsuleGeometry(r, len, cs || 2, rs || 8), P = g.attributes.position, U = g.attributes.uv, h = len + 2 * r;
    for (let i = 0; i < P.count; i++) U.setY(i, (P.getY(i) + h / 2) / h);
    return g;
  };
  const Sph = (r, ws, hs, ts, tl) => new T.SphereGeometry(r, ws || 10, hs || 7, 0, TAU, ts || 0, tl === undefined ? PI : tl);

  /* ------------------------------------------------------------------ skeleton */
  function grp(parent, name, x, y, z) { const g = new T.Group(); g.name = name; g.position.set(x || 0, y || 0, z || 0); parent.add(g); return g; }
  function skeleton(d) {
    const root = new T.Group(); root.name = d.name;
    const B = { root };
    B.lean = grp(root, 'lean');
    B.tilt = grp(B.lean, 'tilt');                         // rotates about feet (fall)
    B.roll = grp(B.tilt, 'roll', 0, d.rollY, 0);          // rotates about ball centre (roll)
    B.body = grp(B.roll, 'body', 0, -d.rollY, 0);         // bob / yaw
    B.hips = grp(B.body, 'hips', 0, d.hipY, 0);
    B.spine = grp(B.hips, 'spine', 0, d.spineY, 0);
    B.neck = grp(B.spine, 'neck', 0, d.neckY, 0);
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? -1 : 1;
      B['sh' + s] = grp(B.spine, 'sh' + s, sx * d.shX, d.shY, 0);
      B['el' + s] = grp(B['sh' + s], 'el' + s, 0, -d.upper, 0);
      B['hp' + s] = grp(B.hips, 'hp' + s, sx * d.hipX, 0, 0);
      B['kn' + s] = grp(B['hp' + s], 'kn' + s, 0, -d.thigh, 0);
      B['ft' + s] = grp(B['kn' + s], 'ft' + s, 0, -d.shin, 0);
    }
    B.names = ['tilt', 'roll', 'body', 'hips', 'spine', 'neck', 'shL', 'elL', 'shR', 'elR', 'hpL', 'knL', 'ftL', 'hpR', 'knR', 'ftR'];
    B.base = {}; for (const n of B.names) B.base[n] = B[n].position.clone();
    return B;
  }

  /* ------------------------------------------------------------------ «САЛЮТ» firework rocket (fly pose) */
  function rocketCanvas() { // u = around, v = along (canvas top = nose)
    const W = 128, H = 256, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(91);
    g.fillStyle = '#c4201a'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#f2c21c'; for (let i = 0; i < 4; i++) g.fillRect(0, 18 + i * 64, W, 6);
    for (let i = 0; i < 18; i++) { const x = r() * W, y = r() * H; g.save(); g.translate(x, y); g.beginPath(); for (let k = 0; k < 10; k++) { const a = -PI / 2 + k * PI / 5, rr = k % 2 ? 2.5 : 6; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.fill(); g.restore(); }
    for (const u of [32, 96]) {
      g.save(); g.translate(u, 128); g.rotate(PI / 2);
      g.font = 'bold 34px "Arial Black","DejaVu Sans",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 5; g.strokeStyle = '#3a0806'; g.strokeText('САЛЮТ', 0, 0); g.fillStyle = '#fff4d8'; g.fillText('САЛЮТ', 0, 0);
      g.restore();
    }
    speckle(g, W, H, 1500, 0.1, r, false);
    return toTex(c);
  }
  function buildRocket(parent) {
    const m = mats(), R = grp(parent, 'rocket', 0, 2.08, -0.05), b = new Builder();
    const body = Cyl(0.088, 0.088, 1.05, 12); body.rotateX(-PI / 2); b.add(R, body, m.rocket, [0, 0, 0]);
    const nose = new T.ConeGeometry(0.09, 0.26, 12, 1); nose.rotateX(-PI / 2); b.add(R, nose, m.rocketNose, [0, 0, -0.655]);
    const ring = Cyl(0.094, 0.094, 0.04, 12); ring.rotateX(-PI / 2); b.add(R, ring, m.rocketNose, [0, 0, -0.5]); b.add(R, ring.clone(), m.rocketNose, [0, 0, 0.47]);
    const noz = Cyl(0.06, 0.075, 0.1, 10); noz.rotateX(-PI / 2); b.add(R, noz, m.black, [0, 0, 0.57]);
    for (let i = 0; i < 4; i++) { const a = i * PI / 2 + PI / 4; b.add(R, Box(0.008, 0.16, 0.2), m.rocketNose, [Math.sin(a) * 0.14, Math.cos(a) * 0.14, 0.42], [0, 0, -a]); }
    b.add(R, Box(0.025, 0.025, 1.3), m.stick, [0, -0.11, 0.85]);                    // guide stick
    b.add(R, Box(0.03, 0.035, 0.06), m.black, [0, -0.1, 0.25]); b.add(R, Box(0.03, 0.035, 0.06), m.black, [0, -0.1, -0.2]); // tape
    b.finish();
    const flame = new T.Mesh(new T.ConeGeometry(0.075, 0.6, 9, 1, true), m.flame); flame.geometry.rotateX(PI / 2); flame.geometry.translate(0, 0, 0.3);
    flame.position.z = 0.62; R.add(flame); R.userData.flame = flame;
    const core = new T.Mesh(new T.ConeGeometry(0.045, 0.32, 8, 1, true), m.flameCore); core.geometry.rotateX(PI / 2); core.geometry.translate(0, 0, 0.16);
    core.position.z = 0.62; R.add(core); R.userData.core = core;
    R.visible = false; return R;
  }

  /* ------------------------------------------------------------------ HERO */
  const HERO = { name: 'hero', rollY: 0.5, hipY: 0.93, spineY: 0.05, neckY: 0.5, shX: 0.225, shY: 0.43, upper: 0.29, hipX: 0.105, thigh: 0.44, shin: 0.41 };
  function buildHero() {
    const m = mats(), B = skeleton(HERO), b = new Builder();
    // --- pelvis / jeans top
    b.add(B.hips, Cyl(0.18, 0.195, 0.22, 10), m.jeans, [0, 0.0, 0], null, [1, 1, 0.7]);
    // --- torso (tank top)
    const torso = new T.Mesh(Cyl(0.205, 0.19, 0.48, 12), [m.torso, m.sleeveU, m.tank]);
    torso.position.y = 0.215; torso.scale.z = 0.68; torso.castShadow = true; B.spine.add(torso);
    // pecs / shoulder line rounding (skin with tattoos)
    b.add(B.spine, Sph(0.205, 12, 5, 0, PI / 2), m.sleeveU, [0, 0.452, 0], null, [1, 0.32, 0.68]);
    // balaclava neck gaiter (flares onto the shoulders)
    b.add(B.spine, Cyl(0.078, 0.125, 0.16, 10), m.black, [0, 0.52, 0.0], null, [1, 1, 0.85]);
    // --- head
    const head = new T.Mesh(Sph(0.122, 14, 10), m.head);
    head.position.set(0, 0.135, -0.005); head.scale.set(0.95, 1.12, 1.02); head.castShadow = true; B.neck.add(head);
    b.add(B.neck, Sph(0.085, 8, 6), m.black, [0, 0.04, -0.03], null, [1, 0.9, 1]); // jaw / mask under face
    // --- arms
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? -1 : 1, sh = B['sh' + s], el = B['el' + s];
      b.add(sh, Sph(0.078, 9, 6), m.sleeveU, [0, -0.02, 0]);                       // deltoid
      b.add(sh, Cap(0.064, 0.17, 3, 9), m.sleeveU, [0, -0.15, 0]);                  // upper arm
      b.add(el, Cap(0.055, 0.19, 3, 9), m.sleeveF, [0, -0.13, 0]);                  // forearm
      b.add(el, Sph(0.055, 8, 6), m.skin, [0, -0.315, -0.005], null, [0.8, 1.15, 0.62]); // fist/hand
      b.add(el, Box(0.03, 0.035, 0.07), m.skin, [sx * -0.035, -0.29, -0.03], [0, 0, 0]); // thumb
      if (s === 'L') { // black watch
        b.add(el, Cyl(0.056, 0.056, 0.035, 10), m.watch, [0, -0.245, 0]);
        b.add(el, Box(0.04, 0.045, 0.02), m.watch, [-0.055, -0.245, 0], null);
      } else { // silver chain bracelet
        const tor = new T.TorusGeometry(0.055, 0.011, 5, 12); tor.rotateX(PI / 2);
        b.add(el, tor, m.silver, [0, -0.25, 0], [0.15, 0, 0.1]);
      }
    }
    // --- legs: baggy washed black jeans, chunky black sneakers
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? -1 : 1, hp = B['hp' + s], kn = B['kn' + s], ft = B['ft' + s];
      b.add(hp, Cyl(0.112, 0.1, 0.48, 9), m.jeans, [0, -0.22, 0]);
      b.add(hp, Box(0.04, 0.15, 0.13), m.jeans, [sx * 0.105, -0.3, 0.0]);            // cargo pocket
      b.add(hp, Box(0.044, 0.03, 0.135), m.jeansDark, [sx * 0.106, -0.225, 0.0]);    // pocket flap
      b.add(kn, Cyl(0.1, 0.122, 0.44, 9), m.jeans, [0, -0.2, 0]);
      b.add(kn, Cyl(0.124, 0.13, 0.05, 9), m.jeansDark, [0, -0.42, 0.01]);            // stacked hem
      // sneaker (foot pivot at ankle ~0.08m)
      b.add(ft, Box(0.135, 0.05, 0.31), m.sole, [0, -0.055, -0.045]);
      b.add(ft, Cap(0.063, 0.15, 2, 8), m.shoe, [0, -0.01, -0.06], [PI / 2, 0, 0], [1.02, 1, 0.8]);
      b.add(ft, Box(0.12, 0.09, 0.12), m.shoe, [0, 0.0, 0.04]);
      b.add(ft, Box(0.14, 0.012, 0.32), m.tank, [0, -0.03, -0.045]);                  // midsole stripe (light)
    }
    // --- skateboard (shown only in 'board')
    const board = grp(B.tilt, 'board');
    b.add(board, Box(0.25, 0.025, 0.62), m.grip, [0, 0.105, 0]);
    b.add(board, Box(0.25, 0.025, 0.15), m.grip, [0, 0.128, -0.37], [-0.32, 0, 0]);
    b.add(board, Box(0.25, 0.025, 0.15), m.grip, [0, 0.128, 0.37], [0.32, 0, 0]);
    b.add(board, Box(0.255, 0.008, 0.62), m.deck, [0, 0.091, 0]);
    b.add(board, Box(0.26, 0.012, 0.88), m.deckEdge, [0, 0.098, 0], null, [1, 1, 1]);
    for (const z of [-0.25, 0.25]) {
      b.add(board, Box(0.2, 0.03, 0.05), m.truck, [0, 0.068, z]);
      for (const x of [-0.11, 0.11]) { const w = Cyl(0.034, 0.034, 0.04, 8); w.rotateZ(PI / 2); b.add(board, w, m.wheel, [x, 0.034, z]); }
    }
    board.visible = false; B.board = board;
    B.tris = b.finish() + 12 * 2 * 3 + 14 * 10 * 2;
    B.rocket = buildRocket(B.lean);
    return B;
  }

  /* ------------------------------------------------------------------ SOLDIER (≈1.9 m) */
  const SOLD = { name: 'chaser', rollY: 0.5, hipY: 0.98, spineY: 0.06, neckY: 0.54, shX: 0.245, shY: 0.46, upper: 0.3, hipX: 0.115, thigh: 0.46, shin: 0.43 };
  function buildSoldier() {
    const m = mats(), B = skeleton(SOLD), b = new Builder();
    // pelvis + belt + holster
    b.add(B.hips, Cyl(0.2, 0.205, 0.22, 10), m.camoBlk, [0, 0, 0], null, [1, 1, 0.76]);
    b.add(B.hips, Cyl(0.212, 0.212, 0.065, 10), m.coyote, [0, 0.09, 0], null, [1, 1, 0.8]);
    b.add(B.hips, Box(0.07, 0.05, 0.02), m.coyoteDark, [0, 0.09, -0.17]);             // buckle
    b.add(B.hips, Box(0.2, 0.12, 0.08), m.oliveDark, [0, 0.0, 0.2]);                   // dump pouch (back)
    b.add(B.hips, Box(0.06, 0.1, 0.06), m.coyoteDark, [-0.21, 0.04, 0.02]);            // side pouch
    // jacket torso
    b.add(B.spine, Cyl(0.225, 0.2, 0.5, 12), m.olive, [0, 0.24, 0], null, [1, 1, 0.7]);
    b.add(B.spine, Sph(0.226, 12, 5, 0, PI / 2), m.olive, [0, 0.488, 0], null, [1, 0.38, 0.7]);
    // plate carrier: front & back plates with MOLLE, cummerbund, straps
    b.add(B.spine, Box(0.36, 0.34, 0.075), m.camoMolle, [0, 0.27, -0.165]);
    b.add(B.spine, Box(0.38, 0.38, 0.07), m.camoMolle, [0, 0.27, 0.165]);
    b.add(B.spine, Cyl(0.236, 0.232, 0.16, 12), m.camoMolle, [0, 0.13, 0], null, [1, 1, 0.78]);
    for (const sx of [-1, 1]) b.add(B.spine, Box(0.08, 0.04, 0.34), m.camo, [sx * 0.13, 0.465, 0], null);
    // front: admin pouch, 3 mag pouches with mags, radio + tourniquet
    b.add(B.spine, Box(0.22, 0.11, 0.04), m.camo, [0, 0.36, -0.215]);
    b.add(B.spine, Box(0.05, 0.03, 0.01), m.coyote, [0, 0.36, -0.237]);                 // generic patch (no insignia)
    for (const x of [-0.11, 0, 0.11]) {
      b.add(B.spine, Box(0.095, 0.12, 0.055), m.camo, [x, 0.16, -0.225]);
      b.add(B.spine, Box(0.07, 0.07, 0.03), m.mag, [x, 0.25, -0.225]);
    }
    b.add(B.spine, Box(0.06, 0.16, 0.05), m.gear, [-0.2, 0.3, -0.12], [0, 0, 0.1]);    // radio
    b.add(B.spine, Box(0.045, 0.11, 0.045), m.gear, [0.19, 0.32, -0.15]);               // tourniquet
    // back: zip-on panel + hydration
    b.add(B.spine, Box(0.3, 0.2, 0.05), m.camoMolle, [0, 0.33, 0.215]);
    b.add(B.spine, Box(0.18, 0.1, 0.05), m.oliveDark, [0, 0.16, 0.215]);
    // high collar + hood bunched behind the neck
    b.add(B.spine, Cyl(0.105, 0.135, 0.13, 10), m.olive, [0, 0.555, 0], null, [1, 1, 0.9]);
    b.add(B.spine, Sph(0.13, 10, 6), m.oliveSeam, [0, 0.57, 0.08], null, [1.05, 0.6, 0.55]);
    // head: balaclava + helmet
    b.add(B.neck, Sph(0.118, 10, 8), m.black, [0, 0.14, -0.005], null, [0.95, 1.12, 1.02]);
    b.add(B.neck, Sph(0.145, 12, 6, 0, PI * 0.52), m.camo, [0, 0.165, 0.005], null, [1, 0.95, 1.08]);
    b.add(B.neck, Cyl(0.148, 0.148, 0.03, 12), m.coyoteDark, [0, 0.165, 0.005], null, [1, 1, 1.08]); // rim
    for (const sx of [-1, 1]) {
      const cup = Cyl(0.058, 0.058, 0.05, 10); cup.rotateZ(PI / 2);
      b.add(B.neck, cup, m.coyoteDark, [sx * 0.135, 0.12, 0.0]);                           // ear-pro cup
      b.add(B.neck, Box(0.02, 0.025, 0.2), m.gear, [sx * 0.15, 0.2, 0.0]);                  // side rail
      b.add(B.neck, Box(0.03, 0.08, 0.03), m.coyote, [sx * 0.135, 0.18, 0.0]);              // arc adapter
    }
    b.add(B.neck, Box(0.075, 0.06, 0.04), m.gear, [0, 0.235, -0.15], [-0.3, 0, 0]);       // NVG shroud
    b.add(B.neck, Box(0.05, 0.04, 0.05), m.gear, [0, 0.215, -0.185]);                      // mount arm
    for (const sx of [-1, 1]) { const tube = Cyl(0.024, 0.026, 0.1, 8); tube.rotateX(-0.5); b.add(B.neck, tube, m.gear, [sx * 0.033, 0.275, -0.135]); }
    b.add(B.neck, Box(0.11, 0.07, 0.05), m.coyote, [0, 0.17, 0.155]);                      // counterweight/battery
    b.add(B.neck, Cyl(0.014, 0.014, 0.04, 6), m.gear, [0.05, 0.31, 0.03]);                 // strobe
    // arms
    for (const s of ['L', 'R']) {
      const sh = B['sh' + s], el = B['el' + s];
      b.add(sh, Sph(0.082, 9, 6), m.olive, [0, -0.03, 0]);
      b.add(sh, Cap(0.074, 0.17, 3, 9), m.olive, [0, -0.15, 0]);
      b.add(el, Cap(0.066, 0.18, 3, 9), m.olive, [0, -0.13, 0]);
      b.add(el, Cyl(0.07, 0.07, 0.04, 9), m.oliveDark, [0, -0.25, 0]);                     // cuff
      b.add(el, Sph(0.063, 8, 6), m.glove, [0, -0.32, -0.005], null, [0.85, 1.2, 0.7]);
    }
    // legs: black multicam, knee pads, boots, drop holster on right thigh
    for (const s of ['L', 'R']) {
      const sx = s === 'L' ? -1 : 1, hp = B['hp' + s], kn = B['kn' + s], ft = B['ft' + s];
      b.add(hp, Cyl(0.122, 0.106, 0.49, 9), m.camoBlk, [0, -0.22, 0]);
      b.add(hp, Box(0.045, 0.16, 0.14), m.camoBlk, [sx * 0.115, -0.28, 0]);              // cargo pocket
      b.add(kn, Cyl(0.102, 0.098, 0.43, 9), m.camoBlk, [0, -0.2, 0]);
      b.add(kn, Sph(0.08, 8, 6), m.coyote, [0, -0.04, -0.08], null, [1.05, 1.25, 0.6]);  // knee pad
      b.add(kn, Cyl(0.105, 0.105, 0.03, 9), m.gear, [0, -0.04, 0]);                       // pad strap
      b.add(ft, Cyl(0.085, 0.09, 0.14, 9), m.boot, [0, 0.0, 0.0]);
      b.add(ft, Box(0.13, 0.08, 0.3), m.boot, [0, -0.06, -0.05]);
      b.add(ft, Box(0.14, 0.03, 0.31), m.gear, [0, -0.09, -0.05]);
    }
    b.add(B.hpR, Box(0.055, 0.2, 0.12), m.coyoteDark, [0.14, -0.15, 0.0]);               // holster
    b.add(B.hpR, Box(0.04, 0.07, 0.05), m.gear, [0.14, -0.03, 0.02], [0.3, 0, 0]);       // pistol grip
    b.add(B.hpR, Cyl(0.125, 0.125, 0.03, 9), m.coyoteDark, [0, -0.3, 0]);                 // leg strap
    B.tris = b.finish();
    return B;
  }

  /* ------------------------------------------------------------------ animation */
  function newPose(B) {
    const P = {};
    for (const n of B.names) P[n] = { x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 };
    return P;
  }
  function resetPose(P) { for (const k in P) { const p = P[k]; p.x = p.y = p.z = p.px = p.py = p.pz = 0; } }
  function applyPose(B, P, dt, k, skipRollX) {
    const a = 1 - Math.exp(-k * dt);
    for (const n of B.names) {
      const o = B[n], p = P[n], b0 = B.base[n];
      if (!(n === 'roll' && skipRollX)) o.rotation.x += (p.x - o.rotation.x) * a;
      o.rotation.y += (p.y - o.rotation.y) * a;
      o.rotation.z += (p.z - o.rotation.z) * a;
      o.position.x += (b0.x + p.px - o.position.x) * a;
      o.position.y += (b0.y + p.py - o.position.y) * a;
      o.position.z += (b0.z + p.pz - o.position.z) * a;
    }
  }
  function restArms(P) { P.shL.z = -0.09; P.shR.z = 0.09; P.elL.x = 0.15; P.elR.x = 0.15; }
  function runPose(P, ph, amp, heavy) {
    const s = Math.sin(ph), c = Math.cos(ph);
    P.hpL.x = s * 0.9 * amp - 0.05; P.hpR.x = -s * 0.9 * amp - 0.05;
    P.knL.x = -(0.2 + 1.55 * amp * Math.pow(Math.max(0, c), 1.3));
    P.knR.x = -(0.2 + 1.55 * amp * Math.pow(Math.max(0, -c), 1.3));
    P.ftL.x = 0.25 * Math.max(0, -s) - 0.1; P.ftR.x = 0.25 * Math.max(0, s) - 0.1;
    P.shL.x = -s * 0.95 * amp; P.shR.x = s * 0.95 * amp;
    P.shL.z = -0.14; P.shR.z = 0.14;
    P.elL.x = 1.25 + 0.45 * Math.max(0, -s); P.elR.x = 1.25 + 0.45 * Math.max(0, s);
    P.body.py = -0.05 + 0.07 * Math.abs(c) * amp;
    P.spine.x = heavy ? -0.28 : -0.22; P.spine.y = s * 0.2 * amp; P.hips.y = -s * 0.12 * amp;
    P.hips.z = c * 0.04; P.neck.x = heavy ? 0.22 : 0.18; P.neck.y = -s * 0.1 * amp;
  }
  function stepFreq(speed) {
    let v = speed || 0; if (v > 5) v /= 13;      // accept m/s or normalized speed
    return clamp(1.45 + v * 0.95, 1.5, 3.3);     // strides per second
  }

  /* ---------------- skateboard support: FK body pose from the G.Skate rig + 2-bone leg IK onto the deck */
  const SK_DEFAULT = { yaw: -PI / 2 + 0.13, crouch: 0.11, spineX: -0.12, run: 0, arms: 'balance', u: 0, carve: 0, feet: null, hand: 0 };
  function skateBody(P, rig, time, run, ph, carve) {
    const yaw = rig.yaw, side = clamp(-yaw / (PI / 2), 0, 1);
    if (run) {
      runPose(P, ph, 1, false); P.body.py += -rig.crouch * 0.5; P.body.y = yaw;
    } else {
      // stance legs (FK fallback; IK overrides when the feet are on the deck)
      P.hpL.z = -0.3 * side; P.hpR.z = 0.3 * side; P.hpL.x = P.hpR.x = 0.55; P.knL.x = P.knR.x = -1.05; P.ftL.x = P.ftR.x = 0.45;
      P.body.y = yaw; P.body.py = -rig.crouch;
      P.spine.x = rig.spineX; P.spine.y = 0.24 * side;
      P.hips.z = 0.02 * Math.sin(time * 1.3);
    }
    P.neck.y = clamp(-(yaw + P.spine.y + P.hips.y), -1.45, 1.45);
    P.neck.x = run ? P.neck.x : clamp(-rig.spineX * 0.55 + 0.04, -0.2, 0.5);
    const sw = Math.sin(time * 1.7), u = rig.u || 0, c = Math.abs(carve || 0);
    switch (rig.arms) {
      case 'carry': P.shR.x = 0.12; P.shR.z = 0.3; P.elR.x = 0.22; P.shR.y = 0; break;
      case 'run': break;
      case 'mount': P.shL.z = -1.0; P.shR.z = 0.9; P.shL.x = 0.35; P.shR.x = 0.0; P.elL.x = 0.55; P.elR.x = 0.6; break;
      case 'push': { const a = Math.sin(TAU * u); P.shL.x = 0.25 + 0.4 * a; P.shR.x = -0.25 - 0.45 * a; P.shL.z = -0.3; P.shR.z = 0.32; P.elL.x = 0.7; P.elR.x = 0.55; break; }
      case 'air': P.shL.z = -1.1; P.shL.x = 0.6; P.elL.x = 0.55; P.shR.z = 1.0; P.shR.x = -0.4; P.elR.x = 0.6; break;
      case 'wide': P.shL.z = -1.35 + 0.08 * sw; P.shR.z = 1.3 - 0.08 * sw; P.shL.x = 0.25; P.elL.x = 0.25; P.elR.x = 0.3; break;
      case 'grab': P.shL.x = 0.95; P.shR.x = 0.75; P.shL.z = -0.15; P.shR.z = 0.35; P.elL.x = 0.55; P.elR.x = 0.75; P.neck.x = 0.45; break;
      case 'catch': P.shR.x = 0.45; P.shR.z = 0.32; P.elR.x = 0.3; break;
      case 'fly': break;
      default: // balance: front arm leads toward the nose, back arm trails, small corrections
        P.shL.z = -0.52 - 0.07 * sw - 0.35 * c; P.shL.x = 0.32; P.elL.x = 0.5;
        P.shR.z = 0.45 + 0.07 * sw + 0.3 * c; P.shR.x = -0.22; P.elR.x = 0.62;
    }
  }
  const _w = { H: new T.Vector3(), K: new T.Vector3(), A: new T.Vector3(), D: new T.Vector3(), u: new T.Vector3(), n: new T.Vector3(), f: new T.Vector3(),
    x: new T.Vector3(), y: new T.Vector3(), z: new T.Vector3(), tg: new T.Vector3(), hq: new T.Quaternion(), tq: new T.Quaternion(), sq: new T.Quaternion(),
    fq: new T.Quaternion(), rq: new T.Quaternion(), lq: new T.Quaternion(), m: new T.Matrix4(), v: new T.Vector3() };
  function basisQ(out, yAxis, fwd) { // bone frame: +Y = yAxis (toward parent joint), −Z = fwd (knee cap direction)
    const W = _w; W.z.copy(fwd).addScaledVector(yAxis, -fwd.dot(yAxis)).normalize().negate();
    W.x.crossVectors(yAxis, W.z); W.m.makeBasis(W.x, yAxis, W.z); return out.setFromRotationMatrix(W.m);
  }
  function legIK(B, s, tgtW, footQW, w) {
    const W = _w, hp = B['hp' + s], kn = B['kn' + s], ft = B['ft' + s], L1 = HERO.thigh, L2 = HERO.shin;
    hp.getWorldPosition(W.H); B.hips.getWorldQuaternion(W.hq);
    // pole: hips forward + a little outward
    W.f.set(0, 0, -1).applyQuaternion(W.hq); W.v.set(s === 'L' ? -1 : 1, 0, 0).applyQuaternion(W.hq); W.f.addScaledVector(W.v, 0.28).normalize();
    W.D.subVectors(tgtW, W.H); let d = W.D.length(); if (d < 1e-4) return;
    W.u.copy(W.D).divideScalar(d); d = clamp(d, 0.12, L1 + L2 - 0.002);
    W.n.copy(W.f).addScaledVector(W.u, -W.f.dot(W.u)); if (W.n.lengthSq() < 1e-6) W.n.set(0, 0, -1); W.n.normalize();
    const ca = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
    W.K.copy(W.H).addScaledVector(W.u, L1 * ca).addScaledVector(W.n, L1 * sa);
    W.A.subVectors(tgtW, W.K).normalize();
    W.y.subVectors(W.H, W.K).normalize(); basisQ(W.tq, W.y, W.n);           // thigh world
    W.y.copy(W.A).negate(); basisQ(W.sq, W.y, W.n);                        // shin world
    W.lq.copy(W.hq).invert().multiply(W.tq); hp.quaternion.slerp(W.lq, w);
    W.lq.copy(W.tq).invert().multiply(W.sq); kn.quaternion.slerp(W.lq, w);
    W.lq.copy(W.sq).invert().multiply(footQW); ft.quaternion.slerp(W.lq, w);
  }
  function skateIK(B, rig) {
    const root = B.root, W = _w; root.updateMatrixWorld(true);
    root.getWorldQuaternion(W.rq);
    for (const s of ['L', 'R']) {
      const f = rig.feet && rig.feet[s]; if (!f || !(f.w > 0.001)) continue;
      W.tg.copy(f.p); W.tg.y -= rig.off || 0; root.localToWorld(W.tg);
      W.fq.copy(W.rq).multiply(f.q);
      legIK(B, s, W.tg, W.fq, Math.min(1, f.w));
      B['hp' + s].updateMatrixWorld(true);
    }
  }

  function makeHeroUpdate(B) {
    const P = newPose(B); let ph = 0, time = 0, prev = '', lean = 0;
    const hand = new T.Vector3();
    return function update(dt, state, info) {
      dt = Math.min(dt || 0.016, 0.1); info = info || {}; time += dt;
      const t = info.t || 0; state = state || 'run';
      const SKm = G.Skate, rig = SKm && SKm.rig && SKm.rig.active ? SKm.rig : null;
      if (state === 'board' && rig) state = 'skate_ride';
      const skating = state.indexOf('skate_') === 0;
      resetPose(P); restArms(P);
      let k = 14, rollDirect = false;
      if (state !== prev) { if (prev === 'roll') B.roll.rotation.x = 0; prev = state; }
      B.board.visible = state === 'board';
      B.rocket.visible = state === 'fly';
      if (skating) {
        const r = rig || SK_DEFAULT, run = r.run > 0.5;
        if (run) ph += dt * TAU * stepFreq(info.speed) * 1.25;
        skateBody(P, r, time, run, ph, r.carve !== undefined ? r.carve : (info.lean || 0));
        k = run ? 26 : state === 'skate_mount' || state === 'skate_dismount' ? 22 : 16;
      } else switch (state) {
        case 'fly': {
          const sw = Math.sin(time * 3.1), sw2 = Math.sin(time * 3.1 + 1.3);
          P.shL.x = P.shR.x = 2.92; P.shL.z = 0.14; P.shR.z = -0.14; P.elL.x = P.elR.x = 0.22;
          P.hpL.x = 0.3 + 0.22 * sw; P.knL.x = -0.35 - 0.3 * Math.max(0, sw2); P.hpR.x = 0.1 - 0.22 * sw; P.knR.x = -0.55 - 0.3 * Math.max(0, -sw2);
          P.ftL.x = P.ftR.x = -0.45; P.hpL.z = -0.06; P.hpR.z = 0.08;
          P.spine.x = 0.08 + 0.03 * sw; P.neck.x = -0.1; P.body.z = 0.03 * sw2; P.body.py = 0.02;
          const R = B.rocket, fl = R.userData.flame, cr = R.userData.core;
          R.rotation.x = 0.1 + 0.025 * Math.sin(time * 5.3); R.rotation.z = 0.04 * Math.sin(time * 2.3);
          const f = 0.8 + 0.35 * Math.random(); fl.scale.set(f, f, 0.8 + 0.6 * Math.random()); cr.scale.set(1, 1, 0.8 + 0.5 * Math.random());
          k = 10; break;
        }
        case 'run': {
          ph += dt * TAU * stepFreq(info.speed); runPose(P, ph, 1, false); k = 26; break;
        }
        case 'jump': {
          const a = smooth(t / 0.22);                     // take-off stretch -> tuck
          const vy = info.vy !== undefined ? info.vy : 1;
          const tuck = a * (vy < -2 ? 0.7 : 1);
          P.hpL.x = 1.25 * tuck; P.knL.x = -1.9 * tuck - 0.2;
          P.hpR.x = 0.35 * tuck - 0.25 * (1 - a); P.knR.x = -1.2 * tuck - 0.3;
          P.ftL.x = 0.3; P.ftR.x = 0.3;
          P.shL.x = 2.5 * a + 0.3; P.shL.z = -0.35; P.elL.x = 0.5;
          P.shR.x = 2.1 * a - 0.3 * (1 - a); P.shR.z = 0.45; P.elR.x = 0.7;
          P.spine.x = -0.12 * a; P.neck.x = 0.1; P.body.py = 0.04 * a;
          k = 16; break;
        }
        case 'roll': {
          const D = 0.6, u = clamp(t / D, 0, 1);
          P.hpL.x = P.hpR.x = 2.25; P.knL.x = P.knR.x = -2.45; P.ftL.x = P.ftR.x = 0.4;
          P.spine.x = -0.95; P.neck.x = -0.45;
          P.shL.x = P.shR.x = 1.25; P.elL.x = P.elR.x = 1.5; P.shL.z = 0.25; P.shR.z = -0.25;
          P.body.py = -0.48; P.body.pz = 0.08;
          // roll about the ball centre; full turn over D
          B.roll.rotation.x = -TAU * (u < 1 ? (u * u * (3 - 2 * u)) : 1);
          rollDirect = true; k = 22; break;
        }
        case 'fall': {
          const u = smooth(t / 0.5);
          P.tilt.x = 1.35 * u; P.tilt.pz = 0.35 * u;
          P.body.py = -0.05 - 0.1 * u;
          P.spine.x = 0.25 - 0.6 * u; P.neck.x = -0.35 * u;
          const fl = Math.sin(time * 18) * 0.35 * (1 - u * 0.6);
          P.shL.x = 2.3 + fl; P.shL.z = -0.7; P.shR.x = 2.0 - fl; P.shR.z = 0.8; P.elL.x = 0.6; P.elR.x = 0.6;
          P.hpL.x = 0.9 * u; P.knL.x = -0.9 * u; P.hpR.x = 0.4 * u; P.knR.x = -0.3;
          k = 10; break;
        }
        case 'caught': { // hands up, defeated
          P.shL.z = -1.45; P.shR.z = 1.45; P.elL.z = -1.45; P.elR.z = 1.45;
          P.shL.x = P.shR.x = -0.15;
          const sh = Math.sin(time * 9) * 0.03;
          P.spine.x = -0.12 + sh; P.neck.x = 0.35; P.neck.y = Math.sin(time * 0.9) * 0.15;
          P.hpL.x = 0.25; P.knL.x = -0.45; P.hpR.x = 0.15; P.knR.x = -0.3; P.body.py = -0.05;
          P.hpL.z = -0.08; P.hpR.z = 0.08;
          k = 8; break;
        }
        case 'board': { // legacy fallback (no G.Skate): simple built-in board
          const sw = Math.sin(time * 2.2);
          P.body.y = -PI / 2 + 0.12; P.body.py = 0.08; P.body.pz = 0.02;
          P.hpL.z = -0.32; P.hpR.z = 0.32; P.hpL.x = 0.55; P.hpR.x = 0.55; P.knL.x = -1.0; P.knR.x = -1.0;
          P.ftL.x = 0.45; P.ftR.x = 0.45; P.ftL.z = 0.3; P.ftR.z = -0.3;
          P.spine.x = -0.35 + sw * 0.03; P.spine.y = 0.35; P.neck.y = 1.05; P.neck.x = 0.1;
          P.shL.z = -1.0 + sw * 0.15; P.shR.z = 0.75 - sw * 0.15; P.shL.x = 0.3; P.shR.x = -0.2; P.elL.x = 0.5; P.elR.x = 0.6;
          P.tilt.z = sw * 0.04;
          k = 12; break;
        }
        default: { // idle: breathing, weight shift
          const br = Math.sin(time * 2.1);
          P.spine.x = 0.02 * br; P.body.py = 0.006 * br; P.neck.x = -0.04 + 0.02 * br;
          P.shL.z = -0.1 - 0.02 * br; P.shR.z = 0.1 + 0.02 * br;
          P.hips.z = 0.03 * Math.sin(time * 0.5); P.hpL.z = -0.05; P.hpR.z = 0.04;
          k = 6;
        }
      }
      applyPose(B, P, dt, k, rollDirect);
      if (!rollDirect && Math.abs(B.roll.rotation.x) > 0) B.roll.rotation.x *= Math.max(0, 1 - dt * 12);
      // lane-change lean (contract: tilt by info.lean*0.25); on the board the carve leans the body over the deck
      lean += ((info.lean || 0) - lean) * Math.min(1, dt * 12);
      B.lean.rotation.z = lean * (skating ? 0.16 : 0.25);
      // board placement + feet glued to the deck
      if (skating && rig && SKm.placeBoard) {
        B.root.updateMatrixWorld(true);
        B.elR.localToWorld(hand.set(0, -0.3, -0.01));
        SKm.placeBoard(B.root, hand);
        skateIK(B, rig);
      }
    };
  }

  function makeChaserUpdate(B) {
    const P = newPose(B); let ph = 0.7, time = 0, lean = 0;
    return function update(dt, state, info) {
      dt = Math.min(dt || 0.016, 0.1); info = info || {}; time += dt;
      const t = info.t || 0; state = state || 'run';
      resetPose(P); restArms(P);
      let k = 14;
      switch (state) {
        case 'run': {
          ph += dt * TAU * stepFreq(info.speed) * 0.95; runPose(P, ph, 1.05, true); k = 26; break;
        }
        case 'grab': { // lunging, arms reaching forward
          ph += dt * TAU * stepFreq(info.speed) * Math.max(0.3, 1 - t * 0.6);
          runPose(P, ph, Math.max(0.35, 0.9 - t * 0.5), true);
          const r = Math.sin(time * 7) * 0.1;
          P.spine.x = -0.5; P.spine.y = 0; P.neck.x = 0.45;
          P.shL.x = 1.75 + r; P.shR.x = 1.6 - r; P.shL.z = 0.12; P.shR.z = -0.12;
          P.elL.x = 0.2; P.elR.x = 0.25; P.body.py -= 0.06;
          k = 16; break;
        }
        case 'stop': { // hands on knees, panting
          const pant = Math.sin(time * 9);
          P.hpL.x = P.hpR.x = 0.7; P.knL.x = P.knR.x = -0.8; P.ftL.x = P.ftR.x = 0.1;
          P.hpL.z = -0.1; P.hpR.z = 0.1; P.body.py = -0.1; P.body.pz = 0.08;
          P.spine.x = -0.95 + pant * 0.04; P.neck.x = 0.65;
          P.shL.x = P.shR.x = 0.6; P.shL.z = 0.18; P.shR.z = -0.18; P.elL.x = P.elR.x = 0.05;
          k = 7; break;
        }
        default: { // idle: heavy breathing, looking around
          const br = Math.sin(time * 1.9);
          P.spine.x = 0.02 * br; P.body.py = 0.006 * br; P.neck.y = Math.sin(time * 0.6) * 0.35;
          P.shL.z = -0.16; P.shR.z = 0.16; P.elL.x = 0.25; P.elR.x = 0.25; P.hpL.z = -0.06; P.hpR.z = 0.06;
          k = 6;
        }
      }
      applyPose(B, P, dt, k, false);
      lean += ((info.lean || 0) - lean) * Math.min(1, dt * 10);
      B.lean.rotation.z = lean * 0.25;
    };
  }

  /* ------------------------------------------------------------------ API */
  G.Chars = {
    toon(o) { mats(); return toon(o); },
    createPlayer() {
      const B = buildHero(); const update = makeHeroUpdate(B);
      update(0.016, 'idle', { t: 0 });
      return { root: B.root, update, bones: B, tris: B.tris };
    },
    createChaser() {
      const B = buildSoldier(); const update = makeChaserUpdate(B);
      update(0.016, 'idle', { t: 0 });
      return { root: B.root, update, bones: B, tris: B.tris };
    },
  };
})();
