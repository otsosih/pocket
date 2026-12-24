import test from "node:test";
import assert from "node:assert/strict";
import { pose, yawOf, toScreen, focal } from "./aim.js";

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);
const W = 390, H = 844, F = 600;

test("телефон вертикально: камера смотрит на север, верх экрана вверх", () => {
  const p = pose(0, 90, 0);
  [0, 1, 0].forEach((v, i) => near(p.fwd[i], v));
  [0, 0, 1].forEach((v, i) => near(p.up[i], v));
  [1, 0, 0].forEach((v, i) => near(p.right[i], v));
});

test("предмет прямо по взгляду попадает в прицел при любом повороте", () => {
  for (const alpha of [0, 77, 200, 359]) {
    const p = pose(alpha, 90, 0), s = toScreen(yawOf(p), 0, p, F, W, H);
    assert.ok(s.front); near(s.x, W / 2, 1e-3); near(s.y, H / 2, 1e-3);
  }
});

test("предмет стоит на месте: повернулся вправо, он уехал влево; поднял телефон, он опустился", () => {
  const at = (a, b) => toScreen(0, 0, pose(a, b, 0), F, W, H);
  assert.ok(at(-10, 90).x < W / 2 - 50);     // alpha растёт против часовой, значит −10 это вправо
  assert.ok(at(10, 90).x > W / 2 + 50);
  assert.ok(at(0, 100).y > H / 2 + 50);
});

test("в альбомной ориентации горизонт остаётся горизонтом", () => {
  // Телефон на левом боку (angle 90) и на правом (angle 270), камера смотрит вдаль.
  for (const [gamma, angle] of [[-90, 90], [90, 270]]) {
    const p = pose(0, 0, gamma, angle);
    near(p.up[2], 1); near(p.fwd[2], 0);
    const y = yawOf(p), c = toScreen(y, 0, p, F, H, W), r = toScreen(y + 10, 0, p, F, H, W), u = toScreen(y, 10, p, F, H, W);
    near(c.x, H / 2, 1e-3); assert.ok(r.x > c.x + 50); near(r.y, c.y, 1e-3); assert.ok(u.y < c.y - 50);
  }
});

test("за спиной: на экране нет, но известна сторона", () => {
  const p = pose(0, 90, 0);
  const s = toScreen(120, 0, p, F, W, H);
  assert.equal(s.front, false); assert.ok(s.dx > 0);
  assert.ok(toScreen(-120, 0, p, F, W, H).dx < 0);
});

test("телефон лежит экраном вверх: направление берём по верхнему краю", () => {
  near(yawOf(pose(0, 5, 0)), 0, 1); near(yawOf(pose(-90, 5, 0)), 90, 1);
});

test("фокус одинаков для книжного и альбомного кадра", () => {
  near(focal(720, 1280, 390, 844), focal(1280, 720, 844, 390));
});
