import test from "node:test";
import assert from "node:assert/strict";
import * as Q from "./quest.js";
import { PARKS } from "./parks.js";

const xy = ([lat, lon]) => ({ lat, lon });

test("bearing: стороны света", () => {
  const o = { lat: 51.03, lon: 6.98 };
  for (const [dlat, dlon, b] of [[0.001, 0, 0], [0, 0.001, 90], [-0.001, 0, 180], [0, -0.001, 270]])
    assert.ok(Math.abs(Q.bearing(o, { lat: o.lat + dlat, lon: o.lon + dlon }) - b) < 0.1);
});

test("маршрут: вход, тайник с боем, база, победа", () => {
  const q = new Q.Quest(PARKS[0]);
  assert.equal(q.arrived({ lat: 51.2, lon: 6.98, acc: 5 }), false);
  assert.ok(q.arrived({ ...q.point, acc: 5 }));
  assert.equal(q.advance(), "go"); assert.equal(q.leg.event, "defend");
  assert.equal(q.advance(), "go"); assert.equal(q.leg.event, undefined);
  assert.equal(q.advance(), "win"); assert.ok(q.done);
});

test("грубый GPS не засчитывает приход", () => {
  const q = new Q.Quest(PARKS[0]);
  assert.equal(q.arrived({ ...q.point, acc: 1500 }), false);
});

test("парки идут от ближнего к дальнему", () => {
  for (const p of PARKS) assert.equal(Q.nearest(PARKS, xy(p.points[1]))[0].park, p);
  assert.equal(Q.nearest(PARKS, null).length, PARKS.length);
});

test("все точки лежат на дорожках внутри парка, этапы 90–300 м по прямой", () => {
  const ky = 111320, kx = ky * Math.cos(51.03 * Math.PI / 180);
  const inside = (lat, lon, ring) => {
    let c = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
      if (ring[i] > lat !== ring[j] > lat && lon < (ring[j + 1] - ring[i + 1]) * (lat - ring[i]) / (ring[j] - ring[i]) + ring[i + 1]) c = !c;
    return c;
  };
  const toLine = (lat, lon, l) => {
    let best = Infinity;
    for (let i = 0; i + 3 < l.length; i += 2) {
      const ax = (l[i + 1] - lon) * kx, ay = (l[i] - lat) * ky, dx = (l[i + 3] - l[i + 1]) * kx, dy = (l[i + 2] - l[i]) * ky;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  };
  for (const p of PARKS) {
    assert.equal(p.points.length, Q.LEGS.length);
    for (const [lat, lon] of p.points) {
      assert.ok(p.outline.some(r => inside(lat, lon, r)), `${p.de}: точка вне парка`);
      assert.ok(Math.min(...p.paths.map(l => toLine(lat, lon, l))) < 4, `${p.de}: точка не на дорожке`);
    }
    for (let i = 1; i < 3; i++) { const m = Q.metres(xy(p.points[i - 1]), xy(p.points[i])); assert.ok(m > 90 && m < 300, `${p.de}: ${m} м`); }
  }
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
