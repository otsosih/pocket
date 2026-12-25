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
const px = (...c) => new Uint8ClampedArray(c.flatMap(([rgb, n]) => Array(n).fill([...rgb, 255]).flat()));
const CLOTH = { black: [24, 24, 28], white: [238, 236, 232], red: [205, 30, 38], orange: [255, 120, 20], yellow: [216, 255, 46], green: [40, 150, 70], blue: [30, 90, 200], purple: [120, 60, 190], pink: [255, 63, 164] };
test("каждая одежда похожа только на свой цвет", () => {
  for (const [name, rgb] of Object.entries(CLOTH)) for (const [key, band] of Object.entries(R.BANDS))
    if (band) assert.equal(R.bandShare(px([rgb, 1]), band), +(name === key), `${name} и ${key}`);
});
test("кожа, трава, джинсы и асфальт не сойдут за яркую одежду", () => {
  for (const rgb of [[224, 172, 135], [190, 130, 95], [90, 120, 60], [70, 90, 130], [128, 128, 128]]) for (const [key, band] of Object.entries(R.BANDS))
    if (band && !(key === "green" && rgb[0] === 90)) assert.equal(R.bandShare(px([rgb, 1]), band), 0, `${rgb} и ${key}`);
});
test("узнаём игрока по одежде", () => {
  const foe = (code, band) => ({ code, band }), who = (p, ...f) => R.whoIs(p, f)?.code ?? null, A = foe("A", "black"), B = foe("B", "red"), C = foe("C", "none"), Y = foe("Y", "yellow");
  const jacket = px([CLOTH.black, 60], [CLOTH.red, 8], [[150, 150, 150], 32]);          // чёрное пальто, красная футболка под ним
  assert.equal(who(jacket, A, B), "A"); assert.equal(who(jacket, B), null); assert.equal(who(jacket, B, C), "C");
  assert.equal(who(px([CLOTH.yellow, 40], [CLOTH.black, 50], [[150, 150, 150], 10]), A, Y), "Y");   // жилет поверх чёрной куртки
  assert.equal(who(px([[130, 128, 120], 100]), A, B), null); assert.equal(who(px([[130, 128, 120], 100]), A, C), "C");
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

