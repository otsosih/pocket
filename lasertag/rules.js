// Правила и геометрия без экрана и сети: их проверяет rules.test.js.
export const HP = 100;
export const RESPAWN_MS = 5000, SHIELD_MS = 2000, WIN = 10;
// Снайперка сильнее, но между выстрелами передёргивает затвор, а без прицела пуля уходит вбок (hip, доля экрана).
export const WEAPONS = {
  pistol: { clip: 12, fireMs: 230, reloadMs: 1500, body: 25, head: 50, hip: 0 },
  sniper: { clip: 5, fireMs: 1500, reloadMs: 2600, body: 75, head: 100, hip: 0.07 },
};

// Здоровье каждый считает у себя: соперник только сообщает, куда попал.
export class Fighter {
  constructor() { this.reset(0); this.shieldUntil = 0; }
  reset(now) { this.hp = HP; this.deaths = 0; this.deadUntil = 0; this.shieldUntil = now + SHIELD_MS; }
  get alive() { return this.hp > 0; }
  shielded(now) { return now < this.shieldUntil; }
  // zone: "body" | "head". Возвращает "miss", "hit" или "kill".
  takeHit(zone, now, weapon = "pistol") {        // zone и weapon приходят по сети, поэтому проверяем
    const dmg = (zone === "body" || zone === "head") && Object.hasOwn(WEAPONS, weapon) ? WEAPONS[weapon][zone] : 0;
    if (!dmg || !this.alive || this.shielded(now)) return "miss";
    this.hp = Math.max(0, this.hp - dmg);
    if (this.alive) return "hit";
    this.deaths++; this.deadUntil = now + RESPAWN_MS;
    return "kill";
  }
  // true в тот момент, когда игрок ожил
  tick(now) {
    if (this.alive || now < this.deadUntil) return false;
    this.hp = HP; this.shieldUntil = now + SHIELD_MS;
    return true;
  }
}

// Рамка человека в координатах видео: {x, y, w, h}. Точка прицела: px, py.
export function zoneAt(box, px, py) {
  const pad = box.w * 0.08; // по краям рамки обычно фон, а не человек
  if (px < box.x + pad || px > box.x + box.w - pad || py < box.y || py > box.y + box.h) return null;
  // Голова только у того, кто виден в полный рост или по пояс, и ближе к середине рамки.
  const head = py < box.y + box.h * 0.17 && Math.abs(px - (box.x + box.w / 2)) < box.w * 0.3;
  return head ? "head" : "body";
}

export function overlap(a, b) { // какая часть меньшей рамки лежит внутри другой
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w <= 0 || h <= 0 ? 0 : (w * h) / Math.min(a.w * a.h, b.w * b.h);
}

// Видео заполняет экран с обрезкой краёв (object-fit: cover).
// zoom: во сколько раз видео дополнительно растянуто от центра.
export function coverMap(vw, vh, W, H, zoom = 1) {
  const s = Math.max(W / vw, H / vh) * zoom, ox = (W - vw * s) / 2, oy = (H - vh * s) / 2;
  return b => ({ x: b.x * s + ox, y: b.y * s + oy, w: b.w * s, h: b.h * s });
}

// Цвет повязки: оттенок от/до, насыщенность и яркость не меньше.
export const BANDS = {
  none: null,
  yellow: { name: "Жёлтый жилет", css: "#d8ff2e", hue: [48, 78], s: 0.55, v: 0.6 },
  pink: { name: "Розовый", css: "#ff3fa4", hue: [305, 345], s: 0.45, v: 0.5 },
  blue: { name: "Голубой", css: "#28b8ff", hue: [185, 222], s: 0.68, v: 0.5 },
};
export const BAND_MIN = 0.02;

export function bandShare(rgba, band) { // доля точек нужного цвета
  let hit = 0;
  const n = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (max < band.v * 255 || d < band.s * max || !d) continue;
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
    if (h >= band.hue[0] && h <= band.hue[1]) hit++;
  }
  return n ? hit / n : 0;
}

export function metres(a, b) { // расстояние между точками GPS
  const R = 6371000, rad = Math.PI / 180;
  const p = (b.lat - a.lat) * rad, q = (b.lon - a.lon) * rad;
  const k = Math.sin(p / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(q / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(k));
}

// Куда смотрит нейросеть. Она сжимает картинку в квадрат 320×320, поэтому широкий кадр целиком искажает людей,
// а дальних теряет. Смотрим по очереди квадратами: середина, края и увеличенная область у прицела.
export function lookAt(vw, vh, step) {
  const s = Math.min(vw, vh), z = s / 2, mid = { x: (vw - s) / 2, y: (vh - s) / 2, w: s, h: s };
  const zoom = { x: (vw - z) / 2, y: (vh - z) / 2, w: z, h: z };
  if (vh >= vw) return [{ x: 0, y: 0, w: vw, h: vh }, zoom, mid, zoom][step % 4];
  return [mid, zoom, { x: 0, y: 0, w: s, h: s }, mid, zoom, { x: vw - s, y: 0, w: s, h: s }][step % 6];
}
// Рамка упёрлась в край области, за которым кадр продолжается: это кусок человека, а не весь.
export function isCut(b, v, vw, vh) {
  const e = v.w * 0.015;
  return (v.x > 0 && b.x < v.x + e) || (v.y > 0 && b.y < v.y + e)
    || (v.x + v.w < vw && b.x + b.w > v.x + v.w - e) || (v.y + v.h < vh && b.y + b.h > v.y + v.h - e);
}

// Где соперник относительно камеры: угол от её оси и примерное расстояние по росту.
// 0,72 длинной стороны кадра: фокусное расстояние основной камеры айфона, 24–26 мм.
export function sight(b, vw, vh, zoom = 1) {
  const f = 0.72 * Math.max(vw, vh) * zoom;
  return { deg: Math.atan((b.x + b.w / 2 - vw / 2) / f) * 180 / Math.PI, m: Math.max(2, Math.min(150, 1.75 * f / Math.max(1, b.h))) };
}
