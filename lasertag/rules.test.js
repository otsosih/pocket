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

test("нейросеть осматривает весь кадр и чаще всего прицел", () => {
  for (const [W, H, n] of [[1280, 720, 6], [720, 1280, 4]]) {
    const v = Array.from({ length: n }, (_, i) => R.lookAt(W, H, i));
    for (const a of v) assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H);
    assert.equal(Math.min(...v.map(a => a.x)), 0); assert.equal(Math.max(...v.map(a => a.x + a.w)), W);
    assert.ok(v.filter(a => a.w === 360).length >= n / 3);
    assert.deepEqual(R.lookAt(W, H, n), v[0]);
  }
});

test("обрезанный краем области человек не считается", () => {
  const z = R.lookAt(1280, 720, 1);                                          // 460..820 × 180..540
  assert.ok(R.isCut({ x: 560, y: 181, w: 150, h: 358 }, z, 1280, 720));
  assert.ok(!R.isCut({ x: 600, y: 260, w: 60, h: 180 }, z, 1280, 720));
  assert.ok(!R.isCut({ x: 400, y: 0, w: 250, h: 720 }, R.lookAt(1280, 720, 0), 1280, 720));   // край самого кадра
});

test("снайперка: два попадания в тело или одно в голову", () => {
  const a = new R.Fighter(); a.shieldUntil = 0;
  assert.deepEqual([a.takeHit("body", 1, "sniper"), a.takeHit("body", 1, "sniper")], ["hit", "kill"]);
  const b = new R.Fighter(); b.shieldUntil = 0; assert.equal(b.takeHit("head", 1, "sniper"), "kill");
  const c = new R.Fighter(); c.shieldUntil = 0;
  for (const w of ["constructor", "bomb", null, 5]) assert.equal(c.takeHit("body", 1, w), "miss");
  assert.equal(c.takeHit("clip", 1, "sniper"), "miss"); assert.equal(c.hp, R.HP);
});

test("приближение растягивает картинку от центра", () => {
  const m = R.coverMap(1280, 720, 640, 360, 2), c = m({ x: 640, y: 360, w: 10, h: 10 });
  assert.deepEqual(c, { x: 320, y: 180, w: 10, h: 10 }); assert.equal(m({ x: 540, y: 360, w: 0, h: 0 }).x, 220);
});

test("угол и расстояние до соперника по рамке", () => {
  const near = R.sight({ x: 590, y: 100, w: 100, h: 322 }, 1280, 720); assert.ok(Math.abs(near.deg) < 0.01); assert.ok(near.m > 4.5 && near.m < 5.5);
  const right = R.sight({ x: 1180, y: 300, w: 100, h: 161 }, 1280, 720); assert.ok(right.deg > 25 && right.deg < 35); assert.ok(Math.abs(right.m / near.m - 2) < 0.01);
  assert.ok(Math.abs(R.sight({ x: 590, y: 100, w: 100, h: 644 }, 1280, 720, 2).m - near.m) < 0.01);   // с зумом камеры расстояние то же
});
