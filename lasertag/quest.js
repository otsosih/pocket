// Квест по Леверкузену: маршрут по GPS и мини-игра «взлом тайника».
// Чистая логика без экрана и датчиков — её проверяет quest.test.js.
import { metres } from "./rules.js";
export { metres };

export const ARRIVE_R = 25;        // метров: ближе этого точка считается достигнутой
const rad = Math.PI / 180, deg = 180 / Math.PI;

// Азимут из a в b, 0..360.
export function bearing(a, b) {
  const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return (Math.atan2(y, x) * deg + 360) % 360;
}

// Этапы: вход в парк → тайник (бой с дронами и взлом) → база.
export const LEGS = [
  { name: "Вход в парк", brief: "Связной оставил метку у входа. Дойди до неё." },
  { name: "Тайник", event: "defend", brief: "Тайник под охраной дронов. Дойди, сбей их и вскрой замок." },
  { name: "База", brief: "Добыча у тебя. Уходи на базу, пока не подняли тревогу." },
];
export const MAX_ACC = 60;         // при худшей точности GPS приход на точку не засчитываем

export class Quest {
  constructor(park) {
    this.park = park; this.stage = 0;
    this.points = park.points.map(([lat, lon]) => ({ lat, lon }));
  }
  get leg() { return LEGS[this.stage]; }
  get point() { return this.points[this.stage]; }
  get done() { return this.stage >= LEGS.length; }
  distance(pos) { return this.done ? 0 : metres(pos, this.point); }
  bearingFrom(pos) { return this.done ? 0 : bearing(pos, this.point); }
  arrived(pos) { return !this.done && !(pos.acc > MAX_ACC) && this.distance(pos) <= ARRIVE_R; }
  advance() { if (!this.done) this.stage++; return this.done ? "win" : "go"; }
}

// Парки от ближнего к дальнему.
export function nearest(parks, pos) {
  return parks.map(park => ({ park, m: pos ? metres(pos, { lat: park.points[0][0], lon: park.points[0][1] }) : null }))
    .sort((a, b) => a.m - b.m);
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
