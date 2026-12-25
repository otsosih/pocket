// Оптический прицел: приближение 2× и 5×. Сначала просим зум у самой камеры (картинка остаётся чёткой),
// чего она не умеет, добираем растяжением видео. Переключение прячем за коротким затемнением, как в играх.
const IN = 90, OUT = 170, STEPS = [1, 2, 5];
const clamp = x => Math.max(0, Math.min(1, x));

export class Scope {
  constructor(video, base, onChange) {
    this.v = video; this.want = base; this.onChange = onChange;
    this.k = 1; this.native = 1; this.max = 1; this.unit = 1; this.next = 0; this.t0 = this.free = -1e9; this.kick = 0; this.seq = 0; this.asked = 1; this.busy = false;
  }
  get on() { return this.k > 1; }
  get css() { return this.k / this.native; }        // во сколько раз растянуть видео поверх зума камеры
  get target() { return this.next || this.k; }

  // После включения камеры узнаём, что она умеет. У некоторых камер айфона обычный вид это не 1, а середина шкалы.
  attach() {
    this.track = this.v.srcObject?.getVideoTracks()[0]; this.native = this.k = this.max = this.asked = 1; this.next = 0; this.busy = false; this.seq++;
    try {
      const z = this.track.getCapabilities?.().zoom; this.unit = this.track.getSettings().zoom || 1;
      if (z?.max > this.unit) this.max = z.max / this.unit;
    } catch {}
    // Своего зума нет: просим кадр покрупнее, иначе на 5× останется каша.
    if (this.max < 2) this.track?.applyConstraints?.({ width: { ideal: 1920 }, height: { ideal: 1080 } }).catch(() => {});
  }
  cycle(now) { this.set(STEPS[(STEPS.indexOf(this.target) + 1) % STEPS.length], now); }
  set(k, now) { if (k === this.target) return; this.next = k; this.t0 = now; this.free = Infinity; }
  off(now) { this.set(1, now); }

  tick(now) {                                       // сама смена кратности происходит в полной темноте
    if (this.next && now - this.t0 >= IN) { this.k = this.next; this.next = 0; this.camera(now); this.onChange(this.k); }
    this.kick *= 0.88;
  }
  async camera(now) {
    const want = Math.min(this.k, this.max);
    if (want === this.asked) { if (!this.busy) this.free = now + 30; return; }
    const id = ++this.seq; this.asked = want; this.busy = true;
    const zoom = want * this.unit, slow = new Promise(r => setTimeout(r, 700));
    try { await Promise.race([this.track.applyConstraints({ ...this.want, advanced: [{ zoom }] }), slow]); } catch {}
    if (id !== this.seq) return;                    // пока ждали камеру, кратность уже сменили
    this.busy = false;
    let got = NaN; try { got = this.track.getSettings().zoom / this.unit; } catch {}
    this.native = Number.isFinite(got) && got > 0 ? got : this.native;
    this.free = performance.now() + 110;            // первые кадры после смены ещё старые
    this.onChange(this.k);
  }
  dark(now) {                                       // 0 видно, 1 чёрный экран
    if (this.next) return clamp((now - this.t0) / IN);
    return now < this.free ? 1 : 1 - clamp((now - this.free) / OUT);
  }

  draw(ctx, W, H, now, color) {
    if (this.on) {
      const R = Math.min(W, H) * 0.47, x = W / 2, y = H / 2, sx = x + Math.sin(now / 1100) * 1.5, sy = y + Math.sin(now / 760) * 1.5 - this.kick * 26;
      // Труба: чёрное поле с круглым окном, у края мягкая тень, сверху слабый блик стекла.
      ctx.fillStyle = "#050607"; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.moveTo(sx + R, sy); ctx.arc(sx, sy, R, 0, 7); ctx.fill("evenodd");
      let g = ctx.createRadialGradient(sx, sy + this.kick * 20, R * 0.72, sx, sy, R);
      g.addColorStop(0, "#05060700"); g.addColorStop(0.7, "#05060766"); g.addColorStop(1, "#050607");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, R + 1, 0, 7); ctx.fill();
      g = ctx.createLinearGradient(sx - R, sy - R, sx, sy); g.addColorStop(0, "#7fb4ff30"); g.addColorStop(0.8, "#7fb4ff00");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, R, 0, 7); ctx.fill();
      ctx.strokeStyle = "#e2743a55"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, R + 2, 0, 7); ctx.stroke();
      // Сетка: тонкие линии с делениями, ближе к краю толстые. Светлая кайма, чтобы не терялась на тёмном.
      const lines = (w, c, a, b) => { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * a, y + dy * a); ctx.lineTo(x + dx * b, y + dy * b); } ctx.stroke(); };
      ctx.lineCap = "butt";
      lines(3.2, "#ffffff66", 9, R * 0.5); lines(1.4, "#0a0b0c", 9, R * 0.5); lines(6.6, "#ffffff40", R * 0.5, R * 0.985); lines(5, "#0a0b0c", R * 0.5, R * 0.985);
      ctx.beginPath();
      for (let i = 1; i <= 4; i++) { const p = R * 0.1 * i, l = i % 2 ? 3 : 5.5; for (const s of [1, -1]) { ctx.moveTo(x + s * p, y - l); ctx.lineTo(x + s * p, y + l); ctx.moveTo(x - l, y + s * p); ctx.lineTo(x + l, y + s * p); } }
      ctx.strokeStyle = "#ffffff55"; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = "#0a0b0c"; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = "#000a"; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 7); ctx.fill(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 2.2, 0, 7); ctx.fill();
    }
    const d = this.dark(now); if (d > 0) { ctx.fillStyle = `rgba(5,6,7,${d})`; ctx.fillRect(0, 0, W, H); }
  }
}
