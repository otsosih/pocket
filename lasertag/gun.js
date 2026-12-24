// Пистолет от первого лица: готовые кадры из gun/ плюс отдача, вспышка, гильзы и дым.
const FIRE = [["f1", 45], ["f2", 40], ["f3", 45], ["f4", 60]], RELOAD_N = 18;
const RATIO = 0.92;                          // высота кадра к ширине
const SIGHT_Y = 0.193, MUZZLE_Y = 0.24, PORT = [0.51, 0.26];   // мушка, дуло и окно гильзы в долях ширины кадра

export class Gun {
  constructor() { this.img = {}; this.shotAt = -1e9; this.reloadAt = -1e9; this.reloadMs = 1; this.raise = 0; this.up = false; this.empty = false; this.kick = 0; this.lean = 0; this.bits = []; this.last = 0; }

  async load(onP = () => {}) {
    const names = ["idle", "lock", ...FIRE.map(f => f[0]), ...Array.from({ length: RELOAD_N }, (_, i) => "r" + String(i).padStart(2, "0"))];
    let n = 0;
    await Promise.all(names.map(async k => {
      const im = new Image(); im.src = `gun/${k}.webp`; await im.decode();
      this.img[k] = im; onP(++n / names.length);
    }));
  }

  // Прицел в середине экрана, мушка чуть ниже него.
  place(W, H) {
    const w = Math.min(W * 1.2, H * 1.1);
    // На высоком экране кадра может не хватить донизу, тогда опускаем пистолет: рукава не должны висеть в воздухе.
    return { w, x: W / 2 - w / 2, y: Math.max(H / 2 + Math.max(8, H * 0.02) - SIGHT_Y * w, H + 8 - RATIO * w) };
  }

  fire(now, W, H) {
    this.shotAt = now; this.kick = 1; this.lean = (Math.random() - 0.5) * 2;
    const p = this.place(W, H), k = p.w / 480;
    this.bits.push({ t: "case", x: p.x + PORT[0] * p.w, y: p.y + PORT[1] * p.w, vx: (190 + Math.random() * 130) * k, vy: -(330 + Math.random() * 110) * k, a: Math.random() * 6, va: 14 + Math.random() * 12, k, end: now + 900 });
    for (let i = 0; i < 2; i++) this.bits.push({ t: "smoke", x: W / 2 + (Math.random() - 0.5) * 10, y: p.y + MUZZLE_Y * p.w, vx: (Math.random() - 0.5) * 24, vy: -46 - Math.random() * 30, k, start: now, end: now + 650 });
  }
  reload(now, ms) { this.reloadAt = now; this.reloadMs = ms; }
  reset() { this.shotAt = this.reloadAt = -1e9; this.empty = false; this.bits = []; this.kick = 0; }

  frame(now) {
    const r = (now - this.reloadAt) / this.reloadMs;
    if (r >= 0 && r < 1) return "r" + String(Math.min(RELOAD_N - 1, Math.floor(r * RELOAD_N))).padStart(2, "0");
    let t = now - this.shotAt;
    for (const [f, ms] of FIRE) { if (t < ms) return this.empty && f > "f2" ? "lock" : f; t -= ms; }
    return this.empty ? "lock" : "idle";
  }

  draw(ctx, W, H, now) {
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    this.raise += ((this.up ? 1 : 0) - this.raise) * Math.min(1, dt * 9);
    this.kick *= Math.exp(-dt * 13);
    const p = this.place(W, H), im = this.img[this.frame(now)], age = now - this.shotAt;
    this.flash(ctx, W / 2, p.y + MUZZLE_Y * p.w, p.w, age, W, H);
    this.particles(ctx, now, dt, "smoke");
    if (im && this.raise > 0.01) {
      const bob = Math.sin(now / 900) * 2.2, sway = Math.sin(now / 1300) * 2.5;
      ctx.save();
      ctx.translate(W / 2 + sway, p.y + p.w * 0.6 + bob + (1 - this.raise) * p.w * 0.8 + this.kick * p.w * 0.022);
      ctx.rotate(this.lean * this.kick * 0.035 + (1 - this.raise) * 0.35);
      const s = 1 + this.kick * 0.045; ctx.scale(s, s);
      ctx.drawImage(im, -p.w / 2, -p.w * 0.6, p.w, p.w * RATIO);
      ctx.restore();
    }
    this.particles(ctx, now, dt, "case");
  }

  flash(ctx, x, y, w, age, W, H) {
    if (age > 70) return;
    const k = 1 - age / 70, R = w * 0.3 * (0.7 + 0.3 * k);
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(255,244,214,${k})`); g.addColorStop(0.18, `rgba(255,190,92,${0.85 * k})`); g.addColorStop(0.5, `rgba(255,112,32,${0.28 * k})`); g.addColorStop(1, "rgba(255,80,0,0)");
    ctx.fillStyle = g; ctx.fillRect(x - R, y - R, R * 2, R * 2);
    ctx.translate(x, y); ctx.rotate(this.lean);
    const S = R * 0.62, f = ctx.createRadialGradient(0, 0, 0, 0, 0, S);     // языки пламени, к концам гаснут
    f.addColorStop(0, `rgba(255,248,226,${k})`); f.addColorStop(0.4, `rgba(255,205,120,${0.8 * k})`); f.addColorStop(1, "rgba(255,140,50,0)");
    ctx.fillStyle = f; ctx.beginPath();
    for (let i = 0; i < 22; i++) { const a = i * Math.PI / 11, r = (i % 2 ? 0.3 : 0.5 + 0.5 * Math.abs(Math.sin(i * 7.3 + this.lean * 9))) * S; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.fill(); ctx.restore();
    // Трассер к прицелу.
    const cy = H / 2, l = ctx.createLinearGradient(x, y, W / 2, cy);
    l.addColorStop(0, "rgba(255,170,70,0)"); l.addColorStop(1, `rgba(255,240,205,${k})`);
    ctx.strokeStyle = l; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(W / 2, cy); ctx.stroke();
  }

  particles(ctx, now, dt, type) {
    this.bits = this.bits.filter(b => now < b.end);
    for (const b of this.bits) {
      if (b.t !== type) continue;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (type === "smoke") {
        const q = (now - b.start) / 650, r = (10 + 34 * q) * b.k;
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r); g.addColorStop(0, `rgba(220,222,228,${0.2 * (1 - q)})`); g.addColorStop(1, "rgba(220,222,228,0)");
        ctx.fillStyle = g; ctx.fillRect(b.x - r, b.y - r, r * 2, r * 2); continue;
      }
      b.vy += 1500 * b.k * dt; b.a += b.va * dt;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.scale(b.k, b.k);
      const g = ctx.createLinearGradient(0, -4, 0, 4); g.addColorStop(0, "#8a5a1c"); g.addColorStop(0.35, "#ffdf94"); g.addColorStop(1, "#7a4b12");
      ctx.fillStyle = g; ctx.fillRect(-9, -4, 17, 8); ctx.fillStyle = "#3a2408"; ctx.fillRect(7, -3, 2, 6); ctx.fillStyle = "#6b430f"; ctx.fillRect(-8, -4, 1.5, 8);
      ctx.restore();
    }
  }
}
