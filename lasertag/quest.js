// Квест по Леверкузену: маршрут по GPS и мини-игра «взлом тайника».
// Чистая логика без экрана и датчиков — её проверяет quest.test.js.
import { metres } from "./rules.js";
export { metres };

export const ARRIVE_R = 18;        // метров: ближе этого точка считается достигнутой
export const EARTH = 6371000;
const rad = Math.PI / 180, deg = 180 / Math.PI;

// Точка на расстоянии metres по азимуту bearingDeg (0 = север, 90 = восток).
export function project(p, bearingDeg, m) {
  const d = m / EARTH, b = bearingDeg * rad, lat = p.lat * rad, lon = p.lon * rad;
  const lat2 = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(b));
  const lon2 = lon + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(lat2));
  return { lat: lat2 * deg, lon: ((lon2 * deg + 540) % 360) - 180 };
}

// Азимут из a в b, 0..360.
export function bearing(a, b) {
  const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return (Math.atan2(y, x) * deg + 360) % 360;
}

// Реальные парки Леверкузена — для колорита и как «настоящая» цель, если игрок рядом.
export const PARKS = [
  { name: "Нойландпарк", lat: 51.0324, lon: 6.9870 },
  { name: "Японский сад", lat: 51.0247, lon: 6.9838 },
  { name: "Карл-Дуйсберг-Парк", lat: 51.0255, lon: 6.9860 },
  { name: "Парк на Рейне", lat: 51.0430, lon: 6.9540 },
];

// Этапы истории — три точки, короткая петля рядом со стартом, чтобы играть
// можно было где угодно в городе. В парке срабатывает событие "defend":
// сначала бой с дронами, затем взлом тайника.
export const LEGS = [
  { name: "Точка сбора", bearingDeg: 20, m: 110,
    brief: "Связной ждёт у точки сбора. Дойди до метки на карте." },
  { name: "Парк — тайник", bearingDeg: 115, m: 150, event: "defend",
    brief: "В парке спрятан тайник под охраной дронов. Дойди туда, сбей их и вскрой замок." },
  { name: "База", bearingDeg: 250, m: 120,
    brief: "Уходи с добычей на базу, пока не подняли тревогу." },
];

export class Quest {
  constructor(start) {
    this.start = start;
    this.stage = 0;
    // Точки фиксируем один раз от старта, иначе цель «убегала» бы вместе с игроком.
    this.points = LEGS.map(l => project(start, l.bearingDeg, l.m));
  }
  get leg() { return LEGS[this.stage]; }
  get point() { return this.points[this.stage]; }
  get done() { return this.stage >= LEGS.length; }
  distance(pos) { return this.done ? 0 : metres(pos, this.point); }
  bearingFrom(pos) { return this.done ? 0 : bearing(pos, this.point); }
  arrived(pos) { return !this.done && this.distance(pos) <= ARRIVE_R; }
  advance() { if (!this.done) this.stage++; return this.done ? "win" : "go"; }
}

// Мини-игра «взлом тайника»: бегунок ходит по шкале, нужно тапнуть в зелёной зоне.
export const CRACK_GOAL = 3, CRACK_SPEED = 0.9; // циклов в секунду
export class Crack {
  constructor() { this.hits = 0; this.misses = 0; this.t0 = null; }
  get done() { return this.hits >= CRACK_GOAL; }
  // Зона сужается с каждым успехом: 0 → широкая, перед финалом — узкая.
  get zone() {
    const half = 0.18 - 0.045 * this.hits;      // полуширина 0.18 → 0.045
    return [0.5 - half, 0.5 + half];
  }
  markerAt(t) {                                  // треугольная волна 0..1
    if (this.t0 == null) this.t0 = t;
    const x = ((t - this.t0) * CRACK_SPEED) % 1;
    return x < 0.5 ? x * 2 : 2 - x * 2;
  }
  tap(t) {
    const m = this.markerAt(t), [lo, hi] = this.zone;
    if (m >= lo && m <= hi) { this.hits++; return this.done ? "open" : "hit"; }
    this.misses++; return "miss";
  }
}
