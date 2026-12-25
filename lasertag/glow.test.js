import test from "node:test"; import assert from "node:assert/strict";
import { Glow, cropFor, follow, jumped, region, split, headOf, near, trace } from "./glow.js";
const N = 256, win = { x0: 2, y0: 2, x1: 253, y1: 253 };
const mask = (...boxes) => { const m = new Float32Array(N * N); for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j++) m.fill(1, j * N + x, j * N + x + w); return m; };
const at = (m, x, y) => m[y * N + x] > 0.5;
// голова 20×27, тело 50 шириной, ноги с просветом
const man = x => [[x + 15, 30, 20, 27], [x, 57, 50, 80], [x, 137, 18, 80], [x + 32, 137, 18, 80]];

test("вырезка квадратная и вокруг рамки", () => {
  const c = cropFor({ x: 100, y: 50, w: 30, h: 90 }); assert.ok(c.s > 90 && c.s < 130); assert.equal(c.x + c.s / 2, 115); assert.equal(c.y + c.s / 2, 95);
});
test("дрожь рамки гасится, сдвиг передаётся", () => {
  const a = { x: 100, y: 100, w: 50, h: 150 }; let f = follow(a, { ...a, x: 101, w: 51 }); assert.equal(f.dx, 0); assert.equal(f.s, 1);
  f = follow(a, { ...a, x: 130 }); assert.ok(f.dx > 25 && f.dx <= 30); assert.ok(!jumped(a, { ...a, x: 130 })); assert.ok(jumped(a, { ...a, x: 160 }));
});
test("остаётся только человек из рамки, мелкая дыра залита", () => {
  const m = mask(...man(100), ...man(180)); m[90 * N + 120] = 0;
  const { area } = region(m, N, win, { x: 98, y: 28, w: 54, h: 192 }); assert.ok(area > 5000); assert.ok(at(m, 120, 90)); assert.ok(!at(m, 200, 90)); assert.ok(!at(m, 125, 180));
});
test("слипшегося соседа отрезаем по перемычке", () => {
  const m = mask(...man(100), ...man(170), [150, 212, 20, 4]), seed = { x: 98, y: 28, w: 54, h: 192 };
  assert.ok(region(m, N, win, seed).out > 0.3); split(m, N, win, seed); region(m, N, win, seed); assert.ok(at(m, 120, 90)); assert.ok(at(m, 105, 210)); assert.ok(!at(m, 195, 90));
});
test("голова: в рост, по пояс, с поднятой рукой, обрезана кадром", () => {
  let h = headOf(mask(...man(100)), N, win); assert.ok(Math.abs(h.y - 57) < 8 && Math.abs(h.x - 125) < 3, JSON.stringify(h));
  h = headOf(mask([95, 60, 50, 68], [60, 128, 125, 125]), N, win); assert.ok(Math.abs(h.y - 128) < 18, JSON.stringify(h));
  h = headOf(mask(...man(100), [100, 5, 8, 60]), N, win); assert.ok(h.y > 50 && h.y < 66 && Math.abs(h.x - 125) < 6, JSON.stringify(h));
  assert.equal(headOf(mask([80, 2, 60, 200]), N, win, true), null); assert.equal(headOf(mask(), N, win), null);
});
test("допуск и контур", () => {
  const m = mask(...man(100)); assert.ok(near(m, N, 120, 90, 0)); assert.equal(near(m, N, 95, 90, 3), null); assert.ok(near(m, N, 95, 90, 7));
  const l = trace(m, N, win); assert.equal(l.length, 1); for (const [x, y] of l[0]) assert.ok(x > 98 && x < 152 && y > 28 && y < 219);
});
test("попадание через digest; без сети и маски ничего не ломается", async () => {
  globalThis.Path2D = class { moveTo() {} quadraticCurveTo() {} closePath() {} };
  const g = new Glow(), box = { x: 98, y: 28, w: 54, h: 192 }; g.update({}, box, 0); assert.equal(g.hit(1, 1, box, 1), undefined); assert.equal(g.draw(null, null, null, 0, "#fff", 1), false);
  g.raw.set(mask(...man(100))); g.digest(box, { x: 0, y: 0, s: 256 }, { x0: 0, y0: 0, x1: 256, y1: 256 }, performance.now());
  assert.equal(g.hit(125, 40, box, 0), "head"); assert.equal(g.hit(125, 100, box, 0), "body"); assert.equal(g.hit(125, 190, box, 0), null); assert.equal(g.hit(94, 100, box, 8), "body");
  const to = { ...box, x: box.x + 22 }; assert.equal(g.hit(165, 100, to, 0), "body"); assert.equal(g.hit(105, 100, to, 0), null);
  g.reset(); assert.equal(g.hit(125, 100, box, 0), undefined);
  await g.load({}, {}); assert.equal(g.net, null);
});
