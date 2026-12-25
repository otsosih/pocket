// Мини-карта как в GTA: заранее собранные тайлы из map/, GPS, компас по полной матрице поворота и красная точка соперника.
// Координаты никуда не отправляются: карта лежит рядом с игрой, тайлы грузятся с того же сайта.
const RAD = Math.PI / 180, TAU = Math.PI * 2;
export const ORIGIN = { lat: 51.05, lon: 7 }, TILE = 1024;             // начало сетки и сторона тайла в метрах
export const COVER = { x0: -9, x1: 8, y0: -7, y1: 6 };                 // номера тайлов, которые есть в map/
const VIEW = 90, REACH = 1.62, SLACK = 40;                             // радиус обзора, сколько радиусов до дальнего угла, запас статичного слоя
const AHEAD = 0.14;                                                    // игрок чуть ниже середины: впереди видно больше
const DECL = 3;                                                        // магнитное склонение в Леверкузене, градусы на восток
const FOV = 60, FRESH = 600, FADE = 20000, DIM = 0.35;

// ---------- чистая математика ----------
export const wrap = d => ((d + 180) % 360 + 360) % 360 - 180;
export const norm = d => (d % 360 + 360) % 360;

// Метры на восток и север от начала. На десятке километров плоская проекция ошибается меньше, чем GPS.
export function project(lat, lon, o = ORIGIN) {
  const p = o.lat * RAD;
  const ky = 111132.95 - 559.85 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p), kx = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);
  return { x: (lon - o.lon) * kx, y: (lat - o.lat) * ky };
}
export const tileOf = (x, y) => [Math.floor(x / TILE), Math.floor(y / TILE)];
export const covered = (tx, ty) => tx >= COVER.x0 && tx <= COVER.x1 && ty >= COVER.y0 && ty <= COVER.y1;
export function tilesAround(x, y, r) {
  const [ax, ay] = tileOf(x - r, y - r), [bx, by] = tileOf(x + r, y + r), out = [];
  for (let i = ax; i <= bx; i++) for (let j = ay; j <= by; j++) if (covered(i, j)) out.push([i, j]);
  return out;
}

// Оси телефона в осях земли (восток, север, верх), матрица Rz(alpha)·Rx(beta)·Ry(gamma) из спецификации.
// Углы Эйлера у вертикального телефона скачут (beta около 90), сама матрица нет, поэтому дальше работаем только с осями.
export function axes(alpha, beta, gamma) {
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  return {
    x: [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg],
    y: [-sa * cb, ca * cb, sb],
    cam: [-(ca * sg + sa * sb * cg), -(sa * sg - ca * sb * cg), -(cb * cg)],   // задняя камера смотрит вдоль -Z
  };
}
const azOf = v => norm(Math.atan2(v[0], v[1]) / RAD), flat = v => Math.hypot(v[0], v[1]);

// Азимут задней камеры. Смотрит почти в землю: берём верх экрана, он указывает туда же. Почти в небо: null, держим прежний.
export function cameraAzimuth(alpha, beta, gamma, screenAngle = 0) {
  const A = axes(alpha, beta, gamma);
  if (flat(A.cam) > 0.4) return azOf(A.cam);
  if (A.cam[2] > 0) return null;
  const s = Math.sin(screenAngle * RAD), c = Math.cos(screenAngle * RAD);
  return azOf([A.x[0] * s + A.y[0] * c, A.x[1] * s + A.y[1] * c]);
}

// iOS: alpha начинается с произвольного нуля, а webkitCompassHeading это курс ВЕРХНЕГО ТОРЦА телефона, не камеры.
// Калибровка ищет одно число: на сколько повернуть всю систему, чтобы торец совпал с компасом.
// Чисто это работает, пока телефон наклонён к себе (так его и держат, когда жмут «Старт»): торец и камера смотрят в одну сторону.
// У вертикального телефона торец смотрит в небо, и показание бывает по торцу, по камере или развёрнуто на 180°. Такие показания
// не задают ноль, а только понемногу подправляют уход гироскопа, и только если почти сошлись с уже найденным.
export class Calibrator {
  constructor() { this.reset(); }
  reset() { this.offset = null; this.solid = false; this.n = 0; this.bad = 0; this.last = null; this.t = 0; }
  add(alpha, beta, gamma, compass, accuracy, now) {
    if (!(compass >= 0) || !(accuracy >= 0)) return this.offset;       // -1 значит «компас не готов»
    const A = axes(alpha, beta, gamma), dt = now - this.t, top = azOf(A.y), cam = azOf(A.cam), lead = flat(A.cam) > 0.5 ? cam : top;
    const spin = this.last === null ? 0 : Math.abs(wrap(lead - this.last)) / Math.max(1, dt) * 1000;
    this.last = lead; this.t = now;
    if (dt < 250 && spin > 40) return this.offset;                     // компас отстаёт от гироскопа, на повороте им нельзя верить
    const north = compass + DECL, good = accuracy <= 30 && flat(A.y) > 0.35 && A.y[2] > 0 && A.cam[2] < 0 && Math.abs(A.x[2]) < 0.45;
    if (good) {
      const o = wrap(north - top), d = this.offset === null ? 0 : wrap(o - this.offset);
      if (!this.solid) { this.offset = o; this.solid = true; this.n = 1; this.bad = 0; }
      else if (Math.abs(d) > 40 && this.n > 60) { if (++this.bad > 90) { this.offset = o; this.n = 1; this.bad = 0; } }   // полторы секунды спорит с нами: магнитометр перекалибровался
      else { this.bad = 0; this.n++; this.offset = wrap(this.offset + d * Math.max(1 / this.n, 1 / 300)); }
    } else if (this.offset === null) {
      if (flat(A.y) > 0.35) this.offset = wrap(north - top);           // лучше грубо, чем никак; первая хорошая поза заменит
      else if (flat(A.cam) > 0.5 && A.cam[2] <= 0) this.offset = wrap(north - cam);
    } else {
      const c = [];
      if (flat(A.y) > 0.35) c.push(wrap(north - top - this.offset));
      if (flat(A.cam) > 0.5) c.push(wrap(north - cam - this.offset));
      const d = c.sort((p, q) => Math.abs(p) - Math.abs(q))[0];
      if (Math.abs(d) < 20) this.offset = wrap(this.offset + d / 900);
    }
    return this.offset;
  }
}

// Тайл: байт версии, затем слои [вид, число фигур, фигуры]. Фигура: число контуров, в каждом число точек и сдвиги (zigzag varint, шаг 0,5 м).
export const KIND = { FIELD: 1, GREEN: 2, WOOD: 3, PITCH: 4, PLAZA: 5, WATER: 6, STREAM: 7, BUILDING: 8, RAIL: 9, PATH: 10, DRIVE: 11, TRACK: 12, SERVICE: 13, STREET: 14, TERTIARY: 15, SECONDARY: 16, PRIMARY: 17, MOTORWAY: 18, TREE: 19 };
export function decodeTile(buf, tx, ty) {
  const b = new Uint8Array(buf), out = {}, ox = tx * TILE, oy = ty * TILE; let i = 1;
  if (b[0] !== 1) throw Error("неизвестный формат тайла");
  const uint = () => { let n = 0, s = 0, c; do { if (i >= b.length) throw Error("тайл обрезан"); c = b[i++]; n |= (c & 127) << s; s += 7; } while (c > 127); return n; };
  const int = () => { const n = uint(); return n & 1 ? -(n + 1) / 2 : n / 2; };
  while (i < b.length) {
    const kind = b[i++], list = out[kind] = []; let x = 0, y = 0;
    for (let n = uint(); n > 0; n--) {
      const f = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, rings: [] };
      for (let r = uint(); r > 0; r--) {
        const p = new Float32Array(uint() * 2);
        for (let k = 0; k < p.length; k += 2) {
          x += int(); y += int(); const X = p[k] = ox + x / 2, Y = p[k + 1] = oy + y / 2;
          if (X < f.x0) f.x0 = X; if (X > f.x1) f.x1 = X; if (Y < f.y0) f.y0 = Y; if (Y > f.y1) f.y1 = Y;
        }
        f.rings.push(p);
      }
      list.push(f);
    }
  }
  return out;
}

// Точка в осях карты (вправо, вниз) от игрока; за краем рамки прижимаем к ней вдоль луча.
export function clampToBox(x, y, l, t, r, b) {
  const k = Math.min(1, x > 0 ? r / x : x < 0 ? l / x : 1, y > 0 ? b / y : y < 0 ? t / y : 1);
  return { x: x * k, y: y * k, out: k < 1 };
}

// ---------- вид ----------
const K = KIND, GROUND = "#25292b", CASE = "#15181a";
const AREAS = [[K.FIELD, "#2b2f2a"], [K.GREEN, "#2c3a2c"], [K.WOOD, "#263726"], [K.PITCH, "#3a4a37"], [K.PLAZA, "#43474a"], [K.WATER, "#2f4c60"]];
const ROADS = [[K.PATH, "#7d7a68", 1.5], [K.DRIVE, "#5b6063", 2.6], [K.TRACK, "#77705c", 2.4], [K.SERVICE, "#6d7276", 3.6], [K.STREET, "#92979a", 6], [K.TERTIARY, "#a8acae", 7.5], [K.SECONDARY, "#bcbfbf", 9], [K.PRIMARY, "#cfcdc2", 10.5], [K.MOTORWAY, "#d6c79c", 13]];   // ширина в метрах
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);

export class MiniMap {
  constructor(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext("2d"); this.base = document.createElement("canvas"); this.top = document.createElement("canvas");
    this.tiles = new Map(); this.origin = null; this.pos = { x: 0, y: 0 }; this.from = this.pos; this.to = this.pos; this.t0 = 0; this.dur = 1;
    this.fix = false; this.acc = 1e9; this.error = ""; this.now = 0; this.lastFix = 0; this.anchor = null;
    this.cal = new Calibrator(); this.dir = null; this.dirT = 0; this.course = null; this.courseT = -1e9; this.absolute = false; this.foe = null;
    this.size = 0; this.dirty = true; this.on = false;
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { this.dirty = true; }).observe(canvas);
  }

  get ready() { return this.fix; }
  get status() { return this.error || (this.fix ? "" : "Ищу GPS…"); }
  get heading() {
    if (this.dir) return norm(Math.atan2(this.dir[0], this.dir[1]) / RAD);
    return this.course !== null && this.now - this.courseT < 15000 ? this.course : null;     // без компаса годится курс GPS на ходу
  }

  // Разрешение на компас iOS даёт только прямо из касания, поэтому запрос идёт первой строкой, до любого await.
  async start() {
    let compass = typeof DeviceOrientationEvent !== "undefined", ask = null;
    try { if (compass && DeviceOrientationEvent.requestPermission) ask = DeviceOrientationEvent.requestPermission(); } catch { compass = false; }
    try { if (ask) compass = await ask === "granted"; } catch { compass = false; }
    this.stop(); this.on = true;
    if (compass) {
      this.onAbs = e => this.orient(e, true); this.onRel = e => this.orient(e, false);
      addEventListener("deviceorientationabsolute", this.onAbs); addEventListener("deviceorientation", this.onRel);
    }
    this.onShow = () => { if (document.visibilityState === "visible" && this.on) this.watch(); };   // после сворачивания Safari бросает слежение
    document.addEventListener("visibilitychange", this.onShow);
    return { gps: this.watch(), compass };
  }
  watch() {
    const g = navigator.geolocation; if (!g) { this.error = "GPS недоступен"; return false; }
    try {
      if (this.id !== undefined) g.clearWatch(this.id);
      this.id = g.watchPosition(p => this.locate(p.coords), e => { if (e.code === 1) { this.error = "GPS запрещён в настройках"; this.fix = false; } }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
      return true;
    } catch { this.error = "GPS недоступен"; return false; }
  }
  stop() {
    this.on = false;
    if (this.id !== undefined) navigator.geolocation?.clearWatch(this.id); this.id = undefined;
    if (this.onAbs) { removeEventListener("deviceorientationabsolute", this.onAbs); removeEventListener("deviceorientation", this.onRel); this.onAbs = this.onRel = null; }
    if (this.onShow) { document.removeEventListener("visibilitychange", this.onShow); this.onShow = null; }
  }

  orient(e, abs) {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    const ios = typeof e.webkitCompassHeading === "number", now = performance.now();
    if (abs || (e.absolute && !ios)) this.absolute = true; else if (this.absolute) return;           // Android шлёт оба события, верим абсолютному
    const off = this.absolute ? DECL : ios ? this.cal.add(e.alpha, e.beta, e.gamma, e.webkitCompassHeading, e.webkitCompassAccuracy ?? 0, now) : null;
    if (off === null) return;
    const az = cameraAzimuth(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0); if (az === null) return;
    const a = (az + off) * RAD, k = this.dir ? ease(Math.min(200, now - this.dirT), 45) : 1, d = this.dir || [0, 0];
    this.dir = [d[0] + (Math.sin(a) - d[0]) * k, d[1] + (Math.cos(a) - d[1]) * k]; this.dirT = now;   // сглаживаем вектор, а не угол: нет скачка через север
  }

  locate(c) {
    this.error = "";
    const acc = c.accuracy || 10; if (this.fix && acc > 60 && acc > this.acc * 2 && this.now - this.lastFix < 10000) return;   // грубая точка по вышкам хуже старой
    if (!this.origin) { const p = project(c.latitude, c.longitude); this.origin = Math.abs(p.x) < 20000 && Math.abs(p.y) < 20000 ? ORIGIN : { lat: c.latitude, lon: c.longitude }; }
    const p = project(c.latitude, c.longitude, this.origin), gap = this.now - this.lastFix, d = Math.hypot(p.x - this.to.x, p.y - this.to.y);
    const v = c.speed != null && c.speed >= 0 ? c.speed : null, walk = v !== null ? v > 0.6 : d > Math.max(6, acc);
    this.acc = acc; this.lastFix = this.now;
    if (!this.fix) {
      if (this.foe) { this.foe.x += p.x - this.pos.x; this.foe.y += p.y - this.pos.y; }   // точка стояла относительно игрока, переносим её на местность
      this.fix = true; this.pos = this.from = this.to = this.anchor = p; return;
    }
    if (walk && Number.isFinite(c.heading)) { this.course = norm(c.heading); this.courseT = this.now; this.anchor = p; }
    else if (Math.hypot(p.x - this.anchor.x, p.y - this.anchor.y) > Math.max(6, acc)) { this.course = azOf([p.x - this.anchor.x, p.y - this.anchor.y]); this.courseT = this.now; this.anchor = p; }
    if (d > 60 + acc) { this.pos = this.from = this.to = p; return; }    // проснулись в другом месте: плавно ехать незачем
    if (!walk && d < Math.max(2.5, Math.min(8, acc * 0.6))) return;      // стоим: дрожание GPS не показываем
    const k = walk ? 0.75 : 0.2;
    this.from = this.pos; this.to = { x: this.to.x + (p.x - this.to.x) * k, y: this.to.y + (p.y - this.to.y) * k };
    this.t0 = this.now; this.dur = Math.max(400, Math.min(1500, gap));   // едем ровно до следующей точки
  }

  seen(offsetDeg, metres, now) {
    const a = ((this.heading ?? 0) + offsetDeg) * RAD, x = this.pos.x + Math.sin(a) * metres, y = this.pos.y + Math.cos(a) * metres, f = this.foe;
    const k = f && now - f.t < FRESH ? 0.35 : 1;                         // расстояние по росту в кадре дрожит, сглаживаем
    this.foe = { x: f ? f.x + (x - f.x) * k : x, y: f ? f.y + (y - f.y) * k : y, t: now };
  }
  clear() { this.foe = null; }

  // ---------- тайлы и статичный слой ----------
  load() {
    if (this.origin !== ORIGIN) return;
    for (const [i, j] of tilesAround(this.pos.x, this.pos.y, 330)) {
      const key = i + "_" + j, t = this.tiles.get(key); if (t && (t.data || t.busy || this.now < t.retry)) continue;
      const slot = { i, j, busy: true, data: null, retry: 0 }; this.tiles.set(key, slot);
      fetch(new URL(`./map/t${key}.bin`, import.meta.url)).then(r => { if (!r.ok) throw r.status; return r.arrayBuffer(); })
        .then(b => { slot.data = decodeTile(b, i, j); this.stale = true; }).catch(() => { slot.retry = this.now + 5000; }).finally(() => { slot.busy = false; });
    }
    if (this.tiles.size > 12) for (const [k, t] of this.tiles) if (Math.hypot((t.i + 0.5) * TILE - this.pos.x, (t.j + 0.5) * TILE - this.pos.y) > TILE * 2) this.tiles.delete(k);
  }

  paint() {
    const half = VIEW * REACH + SLACK, s = this.ppm, n = Math.ceil(half * 2 * s), c = this.base.getContext("2d"), cx = this.pos.x, cy = this.pos.y;
    if (this.base.width !== n) this.base.width = this.base.height = n;
    this.at = { x: cx, y: cy }; this.stale = false;
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = "#1d2123"; c.fillRect(0, 0, n, n);
    c.setTransform(s, 0, 0, -s, n / 2 - cx * s, n / 2 + cy * s); c.lineJoin = "round"; c.lineCap = "round";
    // Сетка видна только там, где нет тайлов: вдали от Леверкузена карта остаётся радаром.
    c.beginPath(); for (let v = Math.ceil((cx - half) / 25) * 25; v < cx + half; v += 25) { c.moveTo(v, cy - half); c.lineTo(v, cy + half); }
    for (let v = Math.ceil((cy - half) / 25) * 25; v < cy + half; v += 25) { c.moveTo(cx - half, v); c.lineTo(cx + half, v); }
    c.strokeStyle = "#333a3d"; c.lineWidth = 0.6; c.stroke();
    const near = [...this.tiles.values()].filter(t => t.data && t.i * TILE < cx + half && (t.i + 1) * TILE > cx - half && t.j * TILE < cy + half && (t.j + 1) * TILE > cy - half);
    c.fillStyle = GROUND; for (const t of near) c.fillRect(t.i * TILE - 0.5, t.j * TILE - 0.5, TILE + 1, TILE + 1);
    const path = (kind, close, pad) => {
      let any = false; c.beginPath();
      for (const t of near) for (const f of t.data[kind] || []) {
        if (f.x0 > cx + half + pad || f.x1 < cx - half - pad || f.y0 > cy + half + pad || f.y1 < cy - half - pad) continue;
        any = true;
        for (const p of f.rings) { c.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) c.lineTo(p[k], p[k + 1]); if (close) c.closePath(); }
      }
      return any;
    };
    for (const [k, col] of AREAS) if (path(k, true, 0)) { c.fillStyle = col; c.fill(); }
    if (path(K.STREAM, false, 4)) { c.strokeStyle = "#35586f"; c.lineWidth = 2.2; c.stroke(); }
    c.fillStyle = "#34472f"; c.beginPath();
    for (const t of near) for (const f of t.data[K.TREE] || []) for (const p of f.rings) for (let k = 0; k < p.length; k += 2) if (Math.abs(p[k] - cx) < half && Math.abs(p[k + 1] - cy) < half) { c.moveTo(p[k] + 2.4, p[k + 1]); c.arc(p[k], p[k + 1], 2.4, 0, TAU); }
    c.fill();
    if (path(K.BUILDING, true, 0)) { c.fillStyle = "#3a4044"; c.fill(); c.strokeStyle = "#555d62"; c.lineWidth = 0.7; c.stroke(); }
    if (path(K.RAIL, false, 4)) { c.strokeStyle = "#4e5357"; c.lineWidth = 2.6; c.stroke(); c.lineCap = "butt"; c.setLineDash([3, 3]); c.strokeStyle = "#25292b"; c.lineWidth = 1.4; c.stroke(); c.setLineDash([]); c.lineCap = "round"; }
    // Сначала все тёмные обводки, потом все дороги: на перекрёстках не остаётся швов.
    for (const [k, , w] of ROADS) if (path(k, false, 10)) { c.strokeStyle = CASE; c.lineWidth = w + (w > 3 ? 1.8 : 1); c.stroke(); }
    for (const [k, col, w] of ROADS) if (path(k, false, 10)) { c.strokeStyle = col; c.lineWidth = w; c.stroke(); }
  }

  // Всё неподвижное поверх карты рисуем один раз: виньетка, конус, стрелка, рамка, подпись.
  overlay() {
    const S = this.size, D = this.dpr, c = this.top.getContext("2d"), X = S / 2, Y = this.py, u = S / 118;
    this.top.width = this.top.height = Math.round(S * D); c.setTransform(D, 0, 0, D, 0, 0);
    c.save(); this.frame(c); c.clip();
    let g = c.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.74); g.addColorStop(0, "rgba(8,11,12,0)"); g.addColorStop(1, "rgba(8,11,12,.62)"); c.fillStyle = g; c.fillRect(0, 0, S, S);
    c.strokeStyle = "rgba(255,255,255,.13)"; c.lineWidth = 0.8; c.beginPath(); c.arc(X, Y, 50 * this.ppm / D, 0, TAU); c.stroke();       // кольцо 50 м
    if (this.aim) {
      const R = S * 0.52, h = FOV / 2 * RAD; g = c.createRadialGradient(X, Y, 0, X, Y, R); g.addColorStop(0, "rgba(255,255,255,.34)"); g.addColorStop(0.6, "rgba(255,255,255,.13)"); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.beginPath(); c.moveTo(X, Y); c.arc(X, Y, R, -Math.PI / 2 - h, -Math.PI / 2 + h); c.closePath(); c.fill();
    }
    c.font = `500 ${Math.max(5.5, 5.6 * u)}px -apple-system, system-ui, sans-serif`; c.textAlign = "right"; c.textBaseline = "alphabetic";
    c.strokeStyle = "rgba(0,0,0,.6)"; c.lineWidth = 1.6; c.lineJoin = "round"; c.fillStyle = "rgba(255,255,255,.62)";
    c.strokeText("© OpenStreetMap", S - 9 * u, S - 5 * u); c.fillText("© OpenStreetMap", S - 9 * u, S - 5 * u);
    c.restore();
    c.save(); c.translate(X, Y); c.scale(u, u); c.shadowColor = "rgba(0,0,0,.75)"; c.shadowBlur = 3 * D; c.shadowOffsetY = D * 0.6; c.fillStyle = "#fff"; c.beginPath();
    if (this.aim) { c.moveTo(0, -7.5); c.lineTo(5.6, 6); c.lineTo(0, 3); c.lineTo(-5.6, 6); c.closePath(); } else c.arc(0, 0, 4, 0, TAU);   // направления нет: точка вместо стрелки
    c.fill(); c.restore();
    this.frame(c, 1); c.strokeStyle = "rgba(0,0,0,.55)"; c.lineWidth = 2; c.stroke(); this.frame(c, 1); c.strokeStyle = "rgba(236,240,240,.6)"; c.lineWidth = 1; c.stroke();
  }
  frame(c, i = 0.5) {
    const s = this.size, r = s * 0.12, a = i, b = s - i; c.beginPath(); c.moveTo(a + r, a);
    c.arcTo(b, a, b, b, r); c.arcTo(b, b, a, b, r); c.arcTo(a, b, a, a, r); c.arcTo(a, a, b, a, r); c.closePath();
  }

  draw(now) {
    this.now = now; const h = this.heading, aim = h !== null;
    if (this.dirty || aim !== this.aim) {
      const S = Math.min(this.cv.clientWidth, this.cv.clientHeight); if (!S) return;
      this.dirty = false; this.aim = aim; this.size = S; this.dpr = Math.min(3, window.devicePixelRatio || 1); this.py = S * (0.5 + AHEAD); this.ppm = S / 2 / VIEW * this.dpr; this.stale = true;
      const n = Math.round(S * this.dpr); if (this.cv.width !== n || this.cv.height !== n) this.cv.width = this.cv.height = n;
      this.overlay();
    }
    const k = Math.min(1, (now - this.t0) / this.dur); this.pos = k < 1 ? { x: this.from.x + (this.to.x - this.from.x) * k, y: this.from.y + (this.to.y - this.from.y) * k } : this.to;
    if (this.fix && now - (this.loadT ?? -1e9) > 500) { this.loadT = now; this.load(); }
    if (this.stale || !this.at || Math.hypot(this.pos.x - this.at.x, this.pos.y - this.at.y) > SLACK - 4) this.paint();
    const c = this.ctx, D = this.dpr, S = this.size, X = S / 2, Y = this.py, a = (h ?? 0) * RAD, m = this.ppm / D, B = this.base;
    c.setTransform(D, 0, 0, D, 0, 0); c.clearRect(0, 0, S, S); c.save(); this.frame(c); c.clip();
    c.translate(X, Y); c.rotate(-a); c.scale(1 / D, 1 / D);
    c.drawImage(B, -B.width / 2 - (this.pos.x - this.at.x) * this.ppm, -B.height / 2 + (this.pos.y - this.at.y) * this.ppm);
    c.restore(); c.drawImage(this.top, 0, 0, S, S);
    this.north(c, a, X, Y, S); if (this.foe) this.dot(c, now, a, m, X, Y, S);
  }
  north(c, a, X, Y, S) {
    const u = S / 118, e = 7.5 * u, p = clampToBox(-Math.sin(a) * 1e4, -Math.cos(a) * 1e4, e - X, e - Y, S - e - X, S - e - Y);
    c.fillStyle = "rgba(14,17,18,.82)"; c.beginPath(); c.arc(X + p.x, Y + p.y, 5.6 * u, 0, TAU); c.fill();
    c.fillStyle = "#f2f4f4"; c.font = `700 ${7.6 * u}px -apple-system, system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("N", X + p.x, Y + p.y + 0.4 * u);
  }
  dot(c, now, a, m, X, Y, S) {
    const f = this.foe, u = S / 118, dx = (f.x - this.pos.x) * m, dy = -(f.y - this.pos.y) * m, e = 7 * u, age = now - f.t, live = age < FRESH;
    const p = clampToBox(dx * Math.cos(a) + dy * Math.sin(a), dy * Math.cos(a) - dx * Math.sin(a), e - X, e - Y, S - e - X, S - e - Y), r = (p.out ? 3.6 : 4.4) * u;
    const d = Math.hypot(p.x, p.y), near = 13 * u; if (d < near) { const q = d > 0.01 ? near / d : 0; p.x *= q; p.y = q ? p.y * q : -near; }   // вплотную точка закрыла бы стрелку игрока
    c.save(); c.translate(X + p.x, Y + p.y);
    if (live) { const q = now % 1000 / 1000; c.fillStyle = `rgba(255,52,40,${0.42 * (1 - q)})`; c.beginPath(); c.arc(0, 0, r + q * 8 * u, 0, TAU); c.fill(); }
    c.globalAlpha = live ? 1 : Math.max(DIM, 1 - (1 - DIM) * (age - FRESH) / FADE);
    c.fillStyle = "#ff3528"; c.strokeStyle = "rgba(40,0,0,.85)"; c.lineWidth = 1.2 * u; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill(); c.stroke();
    c.restore();
  }
}
