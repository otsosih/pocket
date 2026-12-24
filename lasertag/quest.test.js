import test from "node:test";
import assert from "node:assert/strict";
import * as Q from "./quest.js";

const LEV = { lat: 51.03, lon: 6.98 };

test("project и bearing согласованы", () => {
  const p = Q.project(LEV, 90, 150);              // 150 м на восток
  assert.ok(Math.abs(Q.metres(LEV, p) - 150) < 0.5);
  assert.ok(Math.abs(Q.bearing(LEV, p) - 90) < 0.5);
  const n = Q.project(LEV, 0, 100);
  assert.ok(Math.abs(Q.bearing(LEV, n) - 0) < 0.5 || Math.abs(Q.bearing(LEV, n) - 360) < 0.5);
  assert.ok(n.lat > LEV.lat);
});

test("маршрут: три точки, в парке событие defend, затем победа", () => {
  const q = new Q.Quest(LEV);
  assert.equal(Q.LEGS.length, 3);
  assert.equal(q.arrived(LEV), false);        // не на точке
  assert.ok(q.arrived(q.point));              // встали на точку сбора
  assert.equal(q.advance(), "go");            // → парк
  assert.equal(q.leg.event, "defend");        // в парке бой + взлом
  assert.ok(q.arrived(q.point));
  assert.equal(q.advance(), "go");            // → база
  assert.ok(q.arrived(q.point));
  assert.equal(q.advance(), "win");
  assert.ok(q.done);
  assert.equal(q.distance(LEV), 0);
});

test("точки фиксированы от старта, а не плывут за игроком", () => {
  const q = new Q.Quest(LEV);
  const p0 = q.point;
  // Игрок подвинулся, но цель та же.
  const far = Q.project(LEV, 200, 50);
  assert.equal(q.point.lat, p0.lat);
  assert.ok(q.distance(far) !== q.distance(LEV));
});

test("взлом: три точных тапа открывают, зона сужается", () => {
  const c = new Q.Crack();
  // markerAt(t0)=0 (не в зоне). Подберём t, где бегунок в центре: x=0.25 цикла → marker=0.5.
  const centre = () => 0.25 / Q.CRACK_SPEED + c.t0;  // после фиксации t0
  c.markerAt(0);                                      // фиксируем t0=0
  assert.ok(Math.abs(c.markerAt(centre()) - 0.5) < 1e-9);
  assert.equal(c.tap(centre()), "hit");
  assert.equal(c.tap(centre()), "hit");
  assert.equal(c.tap(centre()), "open");
  assert.ok(c.done);
});

test("взлом: промах не засчитывается", () => {
  const c = new Q.Crack();
  c.markerAt(0);
  const edge = () => 0 / Q.CRACK_SPEED + c.t0;  // marker=0, вне зоны
  assert.equal(c.tap(edge()), "miss");
  assert.equal(c.hits, 0);
  assert.equal(c.misses, 1);
});

test("в Леверкузене есть реальные парки с координатами", () => {
  assert.ok(Q.PARKS.length >= 3);
  for (const p of Q.PARKS) { assert.ok(p.lat > 50.9 && p.lat < 51.1); assert.ok(p.name); }
});
