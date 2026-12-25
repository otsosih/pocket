import test from "node:test"; import assert from "node:assert/strict"; import { readFileSync, readdirSync } from "node:fs";
import { project, tileOf, tilesAround, covered, cameraAzimuth, axes, Calibrator, decodeTile, clampToBox, wrap, norm, COVER, TILE, KIND } from "./map.js";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(wrap(a - b)) <= e, `${a} вместо ${b}`);

test("проекция: метры и тайлы", () => {
  const p = project(51.06, 7.01);                                       // эталон WGS84 для этой широты: 70,12 и 111,25 км на градус
  assert.ok(Math.abs(p.x - 701.2) < 0.5 && Math.abs(p.y - 1112.5) < 0.5, JSON.stringify(p));
  assert.deepEqual(tileOf(-1, 1025), [-1, 1]);
  const q = project(51.0459, 6.985); assert.ok(covered(...tileOf(q.x, q.y)));
  assert.equal(tilesAround(0, 0, 10).length, 4); assert.equal(tilesAround(1e6, 0, 300).length, 0);
});

test("азимут камеры: портрет, альбом, наклоны", () => {
  near(cameraAzimuth(0, 90, 0), 0); near(cameraAzimuth(270, 90, 0), 90); near(cameraAzimuth(90, 70, 0), 270); near(cameraAzimuth(90, 110, 0), 270);
  near(cameraAzimuth(0, 0, -90), 90); near(cameraAzimuth(0, 0, 90), 270);   // альбом: камера смотрит вбок от торца
  near(cameraAzimuth(300, 5, 0, 0), 60);                                // экраном вверх: направление верха экрана
  near(cameraAzimuth(0, 0, 0, 90), 90); assert.equal(cameraAzimuth(0, 180, 0), null);
  near(cameraAzimuth(20, 90, 30), cameraAzimuth(50, 90, 0));            // beta 90: alpha и gamma вырождаются, камера та же
});

test("калибровка iOS: ноль берём из наклона к себе, вертикаль его не ломает", () => {
  const c = new Calibrator(), top = (a, b, g) => { const y = axes(a, b, g).y; return norm(Math.atan2(y[0], y[1]) * 180 / Math.PI); };
  assert.equal(c.add(10, 50, 0, -1, -1, 0), null); let t = 0;
  for (let i = 0; i < 200; i++) c.add(10, 50, 0, norm(top(10, 50, 0) + 120 + (i % 2 ? 4 : -4)), 10, t += 16);
  near(c.offset, 123, 1);                                               // 120 плюс склонение 3
  for (let i = 0; i < 600; i++) c.add(10, 100, 0, norm(top(10, 50, 0) + 120), 10, t += 16);   // за вертикалью, курс по камере
  near(c.offset, 123, 1);
  for (let i = 0; i < 600; i++) c.add(10, 0, -85, norm(top(10, 0, -85) + 120 + 90), 10, t += 16);   // чужая трактовка в альбоме
  near(c.offset, 123, 1);
});

test("тайл: ручной пример и все файлы с диска", () => {
  const f = decodeTile(new Uint8Array([1, 10, 1, 1, 2, 4, 6, 200, 1, 1]).buffer, 1, -1)[KIND.PATH][0];
  assert.deepEqual([...f.rings[0]], [1025, -1022.5, 1075, -1023]); assert.deepEqual([f.x0, f.y0, f.x1, f.y1], [1025, -1023, 1075, -1022.5]);
  assert.throws(() => decodeTile(new Uint8Array([1, 10, 1, 1, 2]).buffer, 0, 0));
  const names = readdirSync(new URL("./map/", import.meta.url)).filter(n => n.endsWith(".bin")); let bytes = 0, houses = 0;
  assert.equal(names.length, (COVER.x1 - COVER.x0 + 1) * (COVER.y1 - COVER.y0 + 1));
  for (const n of names) {
    const [, x, y] = n.match(/^t(-?\d+)_(-?\d+)\.bin$/).map(Number), b = readFileSync(new URL("./map/" + n, import.meta.url)); bytes += b.length;
    const t = decodeTile(b, x, y); houses += (t[KIND.BUILDING] || []).length;
    for (const r of t[KIND.STREET] || []) assert.ok(r.x0 >= x * TILE - 11 && r.x1 <= (x + 1) * TILE + 11 && r.y0 >= y * TILE - 11 && r.y1 <= (y + 1) * TILE + 11, n);
  }
  assert.ok(houses > 1e5 && bytes < 5e6, `${houses} ${bytes}`);
});

test("точка за краем прижимается к рамке", () => {
  assert.deepEqual(clampToBox(10, -5, -50, -70, 50, 40), { x: 10, y: -5, out: false });
  assert.deepEqual(clampToBox(100, -20, -50, -70, 50, 40), { x: 50, y: -10, out: true });
});
