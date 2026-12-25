// Оружие от первого лица: готовые кадры из gun/ плюс отдача, вспышка, гильзы и дым.
// fire: кадры выстрела и их длительность, bolt: сколько кадров у затвора и когда он движется (мс после выстрела).
// sight, muzzle, port: прицельная точка, дуло и окно гильзы в долях ширины кадра. eject: когда вылетает гильза.
const SETS = {
  pistol: { pre: "", fire: [["f1", 45], ["f2", 40], ["f3", 45], ["f4", 60]], reload: 18, sight: 0.193, muzzle: [0.5, 0.24], port: [0.51, 0.26], eject: 0, kick: 1, flash: 1 },
  sniper: { pre: "s_", fire: [["f1", 60], ["f2", 70], ["f3", 90]], reload: 8, bolt: { n: 6, from: 380, to: 1380 }, sight: 0.18, muzzle: [0.507, 0.183], port: [0.611, 0.385], eject: 820, side: -1, kick: 2.2, flash: 1.5 },
};
const pad = i => String(i).padStart(2, "0");
const RATIO = 0.92;                          // высота кадра к ширине

export class Gun {
  constructor() { this.img = {}; this.set = SETS.pistol; this.name = "pistol"; this.shotAt = this.reloadAt = -1e9; this.reloadMs = 1; this.raise = 0; this.up = this.empty = this.scoped = false; this.kick = 0; this.lean = 0; this.bits = []; this.last = 0; }

  async load(onP = () => {}) {
    const names = Object.values(SETS).flatMap(s => ["idle", ...(s.bolt ? [] : ["lock"]), ...s.fire.map(f => f[0]),
      ...Array.from({ length: s.reload }, (_, i) => "r" + pad(i)), ...Array.from({ length: s.bolt?.n || 0 }, (_, i) => "b" + pad(i))].map(n => s.pre + n));
    let n = 0;
    await Promise.all(names.map(async k => {
      const im = new Image(); im.src = `gun/${k}.webp`; await im.decode();
      try { this.img[k] = await createImageBitmap(im); } catch { this.img[k] = im; }   // уже распакованный кадр: без рывка при первом показе
      onP(++n / names.length);
    }));
  }
  use(name) { this.name = name; this.set = SETS[name]; this.reset(); this.raise = 0; }

  // Прицел в середине экрана, мушка чуть ниже него.
  place(W, H) {
    const w = Math.min(W * 1.2, H * 1.1);
    // На высоком экране кадра может не хватить донизу, тогда опускаем оружие: рукава не должны висеть в воздухе.
    return { w, x: W / 2 - w / 2, y: Math.max(H / 2 + Math.max(8, H * 0.02) - this.set.sight * w, H + 8 - RATIO * w) };
  }

  fire(now, W, H) {
    this.shotAt = now; this.kick = 1; this.lean = (Math.random() - 0.5) * 2; if (this.scoped) return;
    const p = this.place(W, H), k = p.w / 480, { port, muzzle, eject } = this.set, from = now + eject, r = Math.random;
    this.bits.push({ t: "case", from, x: p.x + port[0] * p.w, y: p.y + port[1] * p.w, vx: (190 + r() * 130) * k * (this.set.side || 1), vy: -(330 + r() * 110) * k, a: r() * 6, va: 14 + r() * 12, k: eject ? k * 1.5 : k, end: from + 900 });
    for (let i = 0; i < 2; i++) this.bits.push({ t: "smoke", from: now, x: p.x + muzzle[0] * p.w + (r() - 0.5) * 10, y: p.y + muzzle[1] * p.w, vx: (r() - 0.5) * 24, vy: -46 - r() * 30, k, start: now, end: now + 650 });
  }
  reload(now, ms) { this.reloadAt = now; this.reloadMs = ms; }
  reset() { this.shotAt = this.reloadAt = -1e9; this.empty = false; this.bits = []; this.kick = 0; }

  frame(now) {
    const s = this.set, r = (now - this.reloadAt) / this.reloadMs, age = now - this.shotAt;
    if (r >= 0 && r < 1) return s.pre + "r" + pad(Math.floor(r * s.reload));
    let t = age;
    for (const [f, ms] of s.fire) { if (t < ms) return this.empty && !s.bolt && f > "f2" ? "lock" : s.pre + f; t -= ms; }
    if (s.bolt) { const b = (age - s.bolt.from) / (s.bolt.to - s.bolt.from); return b >= 0 && b < 1 ? s.pre + "b" + pad(Math.floor(b * s.bolt.n)) : s.pre + "idle"; }
    return this.empty ? "lock" : "idle";
  }

  draw(ctx, W, H, now) {
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    this.raise += ((this.up ? 1 : 0) - this.raise) * Math.min(1, dt * 9);
    this.kick *= Math.exp(-dt * 13);
    const p = this.place(W, H), im = this.img[this.frame(now)], age = now - this.shotAt;
    if (this.scoped) { this.bits = []; return; }          // в прицеле самого оружия не видно
    const kick = this.kick * this.set.kick;
    this.flash(ctx, p.x + this.set.muzzle[0] * p.w, p.y + this.set.muzzle[1] * p.w, p.w * this.set.flash, age, W, H);
    this.particles(ctx, now, dt, "smoke");
    if (im && this.raise > 0.01) {
      const bob = Math.sin(now / 900) * 2.2, sway = Math.sin(now / 1300) * 2.5;
      ctx.save();
      ctx.translate(W / 2 + sway, p.y + p.w * 0.6 + bob + (1 - this.raise) * p.w * 0.8 + kick * p.w * 0.022);
      ctx.rotate(this.lean * kick * 0.035 + (1 - this.raise) * 0.35);
      const s = 1 + kick * 0.045; ctx.scale(s, s);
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
      if (b.t !== type || now < b.from) continue;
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
