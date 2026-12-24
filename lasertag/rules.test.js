// Запуск: node --test lasertag/
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "./rules.js";

test("четыре попадания в тело убивают, два в голову тоже", () => {
  const a = new R.Fighter(); a.reset(-R.SHIELD_MS);
  assert.deepEqual([1, 2, 3, 4].map(() => a.takeHit("body", 1)), ["hit", "hit", "hit", "kill"]);
  const b = new R.Fighter(); b.reset(-R.SHIELD_MS);
  assert.deepEqual([b.takeHit("head", 1), b.takeHit("head", 1)], ["hit", "kill"]);
  assert.equal(b.deaths, 1);
});
test("мёртвого и защищённого не ранить, потом игрок оживает", () => {
  const a = new R.Fighter(); a.reset(0);
  assert.equal(a.takeHit("head", 10), "miss");
  const t = R.SHIELD_MS; a.takeHit("head", t); a.takeHit("head", t);
  assert.equal(a.takeHit("head", t + 1), "miss");
  assert.equal(a.deaths, 1);
  assert.equal(a.tick(t + R.RESPAWN_MS - 1), false);
  assert.equal(a.tick(t + R.RESPAWN_MS), true);
  assert.equal(a.hp, R.HP);
  assert.equal(a.takeHit("body", t + R.RESPAWN_MS + 1), "miss");
});
test("чужое сообщение с неизвестной зоной не вредит", () => {
  const a = new R.Fighter(); a.reset(-R.SHIELD_MS);
  for (const z of ["constructor", "__proto__", 999, null, undefined]) assert.equal(a.takeHit(z, 1), "miss");
  assert.equal(a.hp, R.HP);
});
test("зоны попадания", () => {
  const box = { x: 100, y: 100, w: 100, h: 300 };
  assert.equal(R.zoneAt(box, 150, 120), "head");
  assert.equal(R.zoneAt(box, 115, 120), "body");
  assert.equal(R.zoneAt(box, 150, 250), "body");
  assert.equal(R.zoneAt(box, 102, 250), null);
  assert.equal(R.zoneAt(box, 150, 401), null);
});
test("центр видео всегда в центре экрана", () => {
  for (const [W, H] of [[852, 393], [393, 852]]) {
    const p = R.coverMap(1280, 720, W, H)({ x: 640, y: 360, w: 0, h: 0 });
    assert.ok(Math.abs(p.x - W / 2) < 1e-9 && Math.abs(p.y - H / 2) < 1e-9);
  }
});
test("цвет повязки отличается от кожи, травы и джинсов", () => {
  const share = (rgb, k) => R.bandShare(new Uint8ClampedArray([...rgb, 255]), R.BANDS[k]);
  assert.equal(share([216, 255, 46], "yellow"), 1);
  assert.equal(share([255, 63, 164], "pink"), 1);
  assert.equal(share([40, 184, 255], "blue"), 1);
  for (const c of [[224, 172, 135], [90, 120, 60], [70, 90, 130], [128, 128, 128], [0, 0, 0]])
    for (const k of ["yellow", "pink", "blue"]) assert.equal(share(c, k), 0, `${c} ${k}`);
});
test("расстояние по GPS", () => {
  assert.ok(Math.abs(R.metres({ lat: 51, lon: 7 }, { lat: 51.001, lon: 7 }) - 111.2) < 0.5);
});
