// Подсветка соперника по силуэту и точное попадание: нейросеть отделяет человека от фона внутри рамки распознавания.
const N = 256, MODEL = new URL("./vendor/selfie_segmenter.tflite", import.meta.url);
const PAD = 0.11, FRESH = 350, GONE = 700, MAX = 768; // поля вокруг рамки; сколько мс маске верим; когда гаснет; размер холста
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Квадрат вокруг рамки: пропорции человека не искажаются, края могут выйти за кадр.
export function cropFor(b) {
  const s = Math.max(b.w, b.h, 24) * (1 + PAD * 2);
  return { x: b.x + b.w / 2 - s / 2, y: b.y + b.h / 2 - s / 2, s };
}
// Как рамка сместилась с момента съёмки маски. Мелкую дрожь рамки гасим, иначе контур трясётся на стоящем человеке.
export function follow(a, b) {
  const dead = (v, z) => Math.sign(v) * Math.max(0, Math.abs(v) - z), z = Math.min(a.w, a.h) * 0.04;
  return {
    s: 1 + dead(clamp(Math.sqrt((b.w * b.h) / (a.w * a.h)), 0.7, 1.4) - 1, 0.05),
    x: a.x + a.w / 2, y: a.y + a.h / 2, dx: dead(b.x + b.w / 2 - a.x - a.w / 2, z), dy: dead(b.y + b.h / 2 - a.y - a.h / 2, z),
  };
}
// Рамка перескочила: это другой человек или резкий поворот, старая маска не подходит.
export const jumped = (a, b) => Math.abs(b.x + b.w / 2 - a.x - a.w / 2) > 0.8 * Math.max(a.w, b.w) || Math.abs(b.y + b.h / 2 - a.y - a.h / 2) > 0.45 * Math.max(a.h, b.h)
  || Math.max(a.h / b.h, b.h / a.h) > 1.7;

// Оставляет в маске m (n×n) только человека из рамки seed, остальных людей стирает, мелкие дыры заливает.
// win = рабочее окно {x0,y0,x1,y1}, seed = рамка в клетках маски. Возвращает площадь фигуры в клетках и долю, вылезшую из рамки.
const lab = new Uint16Array(N * N), stack = new Int32Array(N * N);
export function region(m, n, win, seed) {
  const { x0, y0, x1, y1 } = win, parts = [null];
  for (let y = y0; y <= y1; y++) lab.fill(0, y * n + x0, y * n + x1 + 1);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * n + x; if (lab[i]) continue;
    const on = m[i] > 0.5, id = parts.length, p = { on, size: 0, core: 0, inside: 0, edge: false }; if (id > 65000) return { area: 0, out: 0 };
    let top = 0; stack[top++] = i; lab[i] = id;
    while (top) {
      const j = stack[--top], jx = j % n, jy = (j / n) | 0; p.size++;
      if (jx > seed.x && jx < seed.x + seed.w && jy > seed.y && jy < seed.y + seed.h) {
        p.inside++; if (Math.abs(jx - seed.x - seed.w / 2) < seed.w * 0.28) p.core++;
      }
      if (jx === x0 || jx === x1 || jy === y0 || jy === y1) p.edge = true;
      if (jx > x0 && !lab[j - 1] && m[j - 1] > 0.5 === on) { lab[j - 1] = id; stack[top++] = j - 1; }
      if (jx < x1 && !lab[j + 1] && m[j + 1] > 0.5 === on) { lab[j + 1] = id; stack[top++] = j + 1; }
      if (jy > y0 && !lab[j - n] && m[j - n] > 0.5 === on) { lab[j - n] = id; stack[top++] = j - n; }
      if (jy < y1 && !lab[j + n] && m[j + n] > 0.5 === on) { lab[j + n] = id; stack[top++] = j + n; }
    }
    parts.push(p);
  }
  let main = null; for (const p of parts) if (p?.on && p.core && (!main || p.core > main.core)) main = p;
  if (!main) return { area: 0, out: 0 };
  // Оторванные куски того же человека (ступня, голова над шарфом) целиком лежат в рамке; сосед из неё торчит.
  let area = 0;
  for (const p of parts) if (p) {
    p.keep = p.on ? p === main || (p.inside > p.size * 0.9 && p.size > main.size * 0.03 && p.core > p.size * 0.3) : !p.edge && p.size < main.size * 0.012;
    if (p.keep) area += p.size;
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * n + x, p = parts[lab[i]]; if (p.on && !p.keep) m[i] = 0; else if (!p.on && p.keep) m[i] = 1; }
  return { area, out: 1 - main.inside / main.size };
}

// Сосед «приклеился» (коснулись локтями, слились тени у ног): режем фигуру по узким перемычкам и берём части из рамки.
const dist = new Uint8Array(N * N);
export function split(m, n, win, seed) {
  const { x0, y0, x1, y1 } = win, r = Math.max(2, Math.round(seed.h * 0.022)), parts = [null];
  for (let y = y0; y <= y1; y++) for (let x = x0, i = y * n + x0; x <= x1; x++, i++) { lab[i] = 0; dist[i] = m[i] > 0.5 ? Math.min(250, (y > y0 ? dist[i - n] : 250) + 1, (x > x0 ? dist[i - 1] : 250) + 1) : 0; }
  for (let y = y1; y >= y0; y--) for (let x = x1, i = y * n + x1; x >= x0; x--, i--) if (dist[i]) dist[i] = Math.min(dist[i], (y < y1 ? dist[i + n] : 250) + 1, (x < x1 ? dist[i + 1] : 250) + 1);
  const walk = [i => i % n > x0 ? i - 1 : -1, i => i % n < x1 ? i + 1 : -1, i => i >= (y0 + 1) * n ? i - n : -1, i => i < y1 * n ? i + n : -1];
  const flood = (from, to, min) => { for (let h = from; h < to.n; h++) for (const w of walk) { const j = w(stack[h]); if (j >= 0 && !lab[j] && dist[j] > min) { lab[j] = lab[stack[h]]; stack[to.n++] = j; } } };
  const q = { n: 0 };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * n + x; if (dist[i] > r && !lab[i]) { const h = q.n; lab[i] = parts.length; stack[q.n++] = i; parts.push({ size: 0, inside: 0 }); flood(h, q, r); } }
  if (parts.length < 3 || parts.length > 60000) return;
  flood(0, q, 0);                                // все части растут одновременно, пока не встретятся
  for (let h = 0; h < q.n; h++) { const i = stack[h], p = parts[lab[i]], x = i % n, y = (i / n) | 0; p.size++; if (x > seed.x && x < seed.x + seed.w && y > seed.y && y < seed.y + seed.h) p.inside++; }
  for (let h = 0; h < q.n; h++) { const p = parts[lab[stack[h]]]; if (p.inside < p.size * 0.5) m[stack[h]] = 0; }
}

// Голова по форме силуэта: ширина верхней части задаёт её высоту. Работает и в рост, и по пояс, и боком.
// cut = верх фигуры обрезан кадром. Возвращает { x, r, y } (середина, полуширина, подбородок) или null.
export function headOf(m, n, win, cut = false) {
  const { x0, y0, x1, y1 } = win, long = [], rows = [];
  const runs = y => { const r = []; for (let x = x0, a = -1; x <= x1 + 1; x++) { const on = x <= x1 && m[y * n + x] > 0.5; if (on && a < 0) a = x; if (!on && a >= 0) { r.push([a, x - 1]); a = -1; } } return r; };
  const len = r => r[1] - r[0] + 1;
  for (let y = y0; y <= y1; y++) { const r = runs(y); if (r.length) { rows.push([y, r]); long.push(Math.max(...r.map(len))); } }
  if (rows.length < 8) return null;
  const H = rows.at(-1)[0] - rows[0][0] + 1, T = [...long].sort((a, b) => a - b)[Math.floor(long.length * 0.8)];
  if (cut && long[0] > T * 0.6) return null;     // в кадре только туловище
  // Поднятая рука уже головы: спускаемся, пока не встретим что-то пошире, а потом возвращаемся к макушке.
  let k = long.findIndex(l => l >= T * 0.36); if (k < 0) return null;
  let cur = rows[k][1].reduce((a, b) => len(b) > len(a) ? b : a);
  const touch = (r, c) => r.filter(q => q[0] <= c[1] && q[1] >= c[0]).sort((a, b) => len(b) - len(a))[0];
  for (let c = cur; k > 0; k--) { const up = touch(rows[k - 1][1], c); if (!up || rows[k][0] - rows[k - 1][0] > 1) break; if (rows[k][0] - rows[0][0] < H * 0.02 || len(up) > T * 0.12) c = up; else break; }
  cur = touch(rows[k][1], cur) || cur;
  const w = [], mid = []; let end = k;
  for (; end < rows.length; end++) {
    const r = touch(rows[end][1], cur); if (!r) break; cur = r;
    const l = len(r); w.splice(w.findIndex(v => v > l) < 0 ? w.length : w.findIndex(v => v > l), 0, l); mid.push((r[0] + r[1]) / 2);
    const d = end - k + 1; if (d > 3 && d >= 1.45 * w[w.length >> 1]) break;      // высота головы примерно 1,45 её средней ширины
    if (d >= H * 0.42) break;
  }
  const width = w[w.length >> 1], h = clamp(end - k + 1, H * 0.1, H * 0.42);
  mid.sort((a, b) => a - b);
  return { x: mid[mid.length >> 1], r: width * 0.85, y: rows[k][0] + h };
}

// Ближайшая клетка фигуры не дальше r от точки: [x, y] или null.
export function near(m, n, x, y, r) {
  const cx = Math.floor(x), cy = Math.floor(y), at = (i, j) => i >= 0 && j >= 0 && i < n && j < n && m[j * n + i] > 0.5;
  if (at(cx, cy)) return [cx, cy];
  let best = r * r, res = null; const q = Math.ceil(r);
  for (let j = cy - q; j <= cy + q; j++) for (let i = cx - q; i <= cx + q; i++) { const d = (i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2; if (d <= best && at(i, j)) { best = d; res = [i, j]; } }
  return res;
}

// Контур маски по уровню 0,5 с точностью до долей клетки, затем сглаживание: ступенек не остаётся.
let next = new Int32Array(0);
export function trace(m, n, win) {
  if (next.length < n * n * 2) next = new Int32Array(n * n * 2); next.fill(-1);
  const x0 = Math.max(0, win.x0 - 1), y0 = Math.max(0, win.y0 - 1), x1 = Math.min(n - 2, win.x1), y1 = Math.min(n - 2, win.y1), V = n * n, starts = [], loops = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * n + x, a = m[i] > 0.5, b = m[i + 1] > 0.5, c = m[i + n + 1] > 0.5, d = m[i + n] > 0.5;
    if (a === b && b === c && c === d) continue;
    // Обходим клетку по часовой стрелке: от входа в фигуру к ближайшему выходу.
    const e = [i, V + i + 1, i + n, V + i], v = [a, b, c, d];
    for (let s = 0; s < 4; s++) if (!v[s] && v[(s + 1) & 3]) { let t = (s + 1) & 3; while (v[(t + 1) & 3]) t = (t + 1) & 3; next[e[s]] = e[t]; starts.push(e[s]); }
  }
  const point = e => {
    const up = e >= V, i = up ? e - V : e, j = up ? i + n : i + 1, k = (0.5 - m[i]) / (m[j] - m[i]), x = i % n + 0.5, y = ((i / n) | 0) + 0.5;
    return up ? [x, y + k] : [x + k, y];
  };
  for (const s of starts) {
    if (next[s] < 0) continue;
    let p = []; for (let e = s; e >= 0 && next[e] >= 0;) { p.push(point(e)); const q = next[e]; next[e] = -1; e = q; }
    if (p.length < 16) continue;
    for (let k = 0; k < 3; k++) p = p.map((c, i) => { const a = p.at(i - 1), b = p[(i + 1) % p.length]; return [(a[0] + b[0] + c[0] * 2) / 4, (a[1] + b[1] + c[1] * 2) / 4]; });
    loops.push(p.filter((_, i) => i % 3 === 0));
  }
  return loops;
}
function toPath(loops) {
  const path = new Path2D(), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const p of loops) {
    path.moveTo(...mid(p.at(-1), p[0]));
    for (let i = 0; i < p.length; i++) path.quadraticCurveTo(...p[i], ...mid(p[i], p[(i + 1) % p.length]));
    path.closePath();
  }
  return path;
}

const canvas = s => { const c = document.createElement("canvas"); c.width = c.height = s; return c; };
export class Glow {
  constructor() { this.net = null; this.cost = 15; this.raw = new Float32Array(N * N); this.old = new Float32Array(N * N); this.m = new Float32Array(N * N); this.tmp = new Float32Array(N * N); this.reset(); }
  reset() { this.cur = this.last = null; this.at = -1e9; this.seen = -1e9; this.a = 0; }
  // Звать после создания детектора, а не одновременно: у загрузчика MediaPipe общие глобальные переменные.
  async load(vision, files) {
    try {
      const r = await fetch(MODEL); if (!r.ok) throw new Error("glow " + r.status);
      this.eye = canvas(N); this.ectx = this.eye.getContext("2d"); this.ectx.fillRect(0, 0, N, N);
      const net = await vision.ImageSegmenter.createFromOptions(files, {
        baseOptions: { modelAssetBuffer: new Uint8Array(await r.arrayBuffer()), delegate: "CPU" },
        runningMode: "IMAGE", outputConfidenceMasks: true, outputCategoryMask: false,
      });
      net.segment(this.eye).close();             // первый запуск долгий, пусть случится до боя
      this.paint = canvas(MAX); this.pctx = this.paint.getContext("2d"); this.net = net;
    } catch (e) { console.warn("glow", e); this.net = null; }
  }

  update(video, box, now) {
    if (!this.net || !box || !(box.w > 4 && box.h > 8) || video.readyState < 2) return;
    if (this.last && jumped(this.last, box)) { this.cur = null; this.at = now - 250; }
    this.last = { x: box.x, y: box.y, w: box.w, h: box.h };
    if (now - this.at < clamp(this.cost * 4, this.cur ? 80 : 50, 300)) return;      // не больше четверти времени телефона
    this.at = now; const t0 = performance.now();
    try { this.look(video, this.last, now); } catch { this.fails = (this.fails || 0) + 1; if (this.fails > 20) this.net = null; return; }
    this.cost += (performance.now() - t0 - this.cost) * 0.2;
  }
  look(video, box, now) {
    const vw = video.videoWidth, vh = video.videoHeight, c = cropFor(box), g = this.ectx, q = N / c.s; if (!vw) return;
    // Сами обрезаем по краю кадра: Safari по-разному рисует область, вылезшую за картинку.
    const ax = Math.max(0, c.x), ay = Math.max(0, c.y), bx = Math.min(vw, c.x + c.s), by = Math.min(vh, c.y + c.s); if (bx - ax < 4 || by - ay < 4) return;
    g.fillStyle = "#777"; g.fillRect(0, 0, N, N); g.imageSmoothingQuality = "high";
    g.drawImage(video, ax, ay, bx - ax, by - ay, (ax - c.x) * q, (ay - c.y) * q, (bx - ax) * q, (by - ay) * q);
    let ok = false;
    this.net.segment(this.eye, r => { const k = r.confidenceMasks?.[0]; if (k && k.width === N && k.height === N) { this.raw.set(k.getAsFloat32Array()); ok = true; } });
    if (ok) this.digest(box, c, { x0: (ax - c.x) * q, y0: (ay - c.y) * q, x1: (bx - c.x) * q, y1: (by - c.y) * q }, now, vh);
  }
  // raw → чистая маска одного человека, контур и голова. frame = где в маске настоящий кадр, а не серые поля.
  digest(box, c, frame, now, vh = 1e9) {
    const { raw, old, m, tmp, cur } = this, q = N / c.s, mx = box.w * 0.22 + box.h * 0.04, my = box.h * 0.1;
    const seed = { x: (box.x - c.x) * q, y: (box.y - c.y) * q, w: box.w * q, h: box.h * q };
    const x0 = Math.max(2, Math.floor((box.x - mx - c.x) * q)), x1 = Math.min(N - 3, Math.ceil((box.x + box.w + mx - c.x) * q));
    const y0 = Math.max(2, Math.floor((box.y - my - c.y) * q)), y1 = Math.min(N - 3, Math.ceil((box.y + box.h + my - c.y) * q)), win = { x0, y0, x1, y1 };
    // Смешиваем с прошлой маской, сдвинутой вслед за рамкой. Доля меньше половины, так что она решает только спорные края и не тянет шлейф.
    let mix = 0, f, pq, sx, sy;
    if (cur && now - cur.at < 400) {
      f = follow(cur.box, box); mix = 0.42 * clamp(1.2 - Math.hypot(f.dx, f.dy) / (box.w * 0.5), 0, 1);
      pq = N / cur.c.s; const inv = v => v / f.s;                                   // клетка новой маски → клетка прошлой
      sx = [inv(1 / q) * pq, ((c.x - f.x - f.dx) / f.s + f.x - cur.c.x) * pq + inv(0.5 / q) * pq - 0.5];
      sy = [inv(1 / q) * pq, ((c.y - f.y - f.dy) / f.s + f.y - cur.c.y) * pq + inv(0.5 / q) * pq - 0.5];
    }
    const fx0 = clamp(Math.ceil(frame.x0) + (frame.x0 > 0.5 ? 2 : 0), 0, N - 1), fx1 = clamp(Math.floor(frame.x1) - (frame.x1 < N - 0.5 ? 3 : 1), 0, N - 1);
    const fy0 = clamp(Math.ceil(frame.y0) + (frame.y0 > 0.5 ? 2 : 0), 0, N - 1), fy1 = clamp(Math.floor(frame.y1) - (frame.y1 < N - 0.5 ? 3 : 1), 0, N - 1);
    m.fill(0);
    for (let y = y0; y <= y1; y++) {
      // За краем кадра повторяем крайние клетки: контур уходит за экран, а не рисует черту по его кромке.
      const ry = clamp(y, fy0, fy1) * N, py = mix ? clamp(sy[0] * y + sy[1], 0, N - 1.01) : 0, iy = py | 0, ky = py - iy;
      for (let x = x0; x <= x1; x++) {
        let v = raw[ry + clamp(x, fx0, fx1)] - 0.08;     // сеть чаще прихватывает лишнее, чем теряет своё
        if (mix) { const px = clamp(sx[0] * x + sx[1], 0, N - 1.01), ix = px | 0, kx = px - ix, i = iy * N + ix; v += ((old[i] * (1 - kx) + old[i + 1] * kx) * (1 - ky) + (old[i + N] * (1 - kx) + old[i + N + 1] * kx) * ky - v) * mix; }
        m[y * N + x] = v;
      }
    }
    old.set(m);
    for (let y = y0; y <= y1; y++) for (let x = x0, i = y * N + x0; x <= x1; x++, i++) tmp[i] = (m[i - 1] + m[i] * 2 + m[i + 1]) / 4;
    for (let y = y0; y <= y1; y++) for (let x = x0, i = y * N + x0; x <= x1; x++, i++) m[i] = ((y > y0 ? tmp[i - N] : 0) + tmp[i] * 2 + (y < y1 ? tmp[i + N] : 0)) / 4;
    let { area, out } = region(m, N, win, seed); if (out > 0.05) { split(m, N, win, seed); area = region(m, N, win, seed).area; }
    // Почти пустая рамка: сеть не разглядела человека. Держим прошлую маску, пока она не устареет.
    if (area < seed.w * seed.h * 0.12) return void (this.bad = (this.bad || 0) + 1);
    const loops = trace(m, N, win); if (!loops.length) return;
    let l = N, t = N, r = 0, b = 0; for (const p of loops) for (const [x, y] of p) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    this.cur = { at: now, box, c, path: toPath(loops), rect: { l, t, r, b }, head: headOf(m, N, win, frame.y0 > 0.5 || box.y < box.h * 0.02), ink: "" };
  }

  // Точка видео → клетка маски с учётом того, куда человек сместился после съёмки маски.
  hit(px, py, box, tol = 0) {
    const cur = this.cur, now = performance.now(); if (!cur || !box || now - cur.at > FRESH || jumped(cur.box, box)) return undefined;
    const f = follow(cur.box, box), q = N / cur.c.s, x = ((px - f.x - f.dx) / f.s + f.x - cur.c.x) * q, y = ((py - f.y - f.dy) / f.s + f.y - cur.c.y) * q;
    const p = near(this.m, N, x, y, Math.min(tol / f.s * q, 60)), h = cur.head; if (!p) return null;
    return h && p[1] <= h.y && Math.abs(p[0] - h.x) <= h.r ? "head" : "body";
  }

  // Готовит цветной силуэт один раз на каждую новую маску. u = точек экрана в одной клетке маски.
  ink(color, u) {
    const { rect: r, path } = this.cur, g = this.pctx, h = (r.b - r.t) * u, lw = clamp(h * 0.006, 1.1, 2.1), glow = clamp(h * 0.035, 4, 12);
    const pad = glow / u + 1, w = r.r - r.l + pad * 2, hh = r.b - r.t + pad * 2, d = Math.min(u * Math.min(devicePixelRatio || 1, 3), MAX / Math.max(w, hh));
    this.cur.part = { x: r.l - pad, y: r.t - pad, w, h: hh, d }; this.cur.ink = color; this.cur.u = u;
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, MAX, MAX);
    g.setTransform(d, 0, 0, d, (pad - r.l) * d, (pad - r.t) * d); g.lineJoin = g.lineCap = "round";
    const line = (width, a, c = color) => { g.strokeStyle = c; g.globalAlpha = a; g.lineWidth = width / u; g.stroke(path); };
    // Ореол набираем из полупрозрачных линий: размытия (filter) у холста в Safari нет.
    for (let i = 5; i > 0; i--) line(lw + glow * 2 * (i / 5) ** 1.4, 0.055);
    g.globalCompositeOperation = "destination-out"; g.globalAlpha = 1; g.fill(path, "evenodd"); g.globalCompositeOperation = "source-over";
    g.globalAlpha = 0.2; g.fillStyle = color; g.fill(path, "evenodd");
    g.save(); g.clip(path, "evenodd"); for (let i = 4; i > 0; i--) line(lw + glow * 1.9 * i / 4, 0.07);   // к краю тела тон плотнее
    g.restore();
    line(lw * 2.1, 0.28, "#000"); line(lw, 0.95); line(lw * 0.45, 0.55, "#fff");
  }
  // true = нарисовано, false = свежего силуэта нет. Ошибка здесь не должна остановить игру.
  draw(ctx, box, map, now, color, k = 1) { try { return this.show(ctx, box, map, now, color, k); } catch { this.cur = null; return false; } }
  show(ctx, box, map, now, color, k) {
    const cur = this.cur; if (!cur || !box || now - cur.at > GONE || jumped(cur.box, box)) return false;
    const f = follow(cur.box, box), one = map({ x: 0, y: 0, w: cur.c.s / N * f.s, h: 1 }).w;
    if (cur.ink !== color || Math.abs(one / cur.u - 1) > 0.25) this.ink(color, one);
    this.a = now - this.seen > 600 ? 0.15 : Math.min(1, this.a + (now - this.seen) / 130); this.seen = now;      // плавное появление
    const p = cur.part, e = cur.c.s / N, at = (v, c, o, dd) => (c + v * e - o) * f.s + o + dd;
    const r = map({ x: at(p.x, cur.c.x, f.x, f.dx), y: at(p.y, cur.c.y, f.y, f.dy), w: p.w * e * f.s, h: p.h * e * f.s });
    ctx.save(); ctx.globalAlpha = clamp(k, 0, 1) * this.a * clamp((GONE - now + cur.at) / (GONE - FRESH), 0, 1); ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.paint, 0, 0, p.w * p.d, p.h * p.d, r.x, r.y, r.w, r.h); ctx.restore();
    return true;
  }
}
