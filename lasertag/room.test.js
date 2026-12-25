import test from "node:test";
import assert from "node:assert/strict";
import { Room, MAX } from "./room.js";
import { WIN } from "./rules.js";

// Два конца провода. Сообщение проходит через JSON, как по настоящей сети, и доходит сразу.
function wire(a, b) {
  const end = peer => { const on = { data: [], close: [], open: [] }; return { peer: "duel-" + peer.toLowerCase(), open: true, on: (t, f) => on[t].push(f), fire: (t, x) => on[t].forEach(f => f(x)) }; };
  const x = end(b), y = end(a);                // x держит a и видит на том конце b
  for (const [c, d] of [[x, y], [y, x]]) { c.send = m => d.open && d.fire("data", JSON.parse(JSON.stringify(m))); c.close = () => { if (!c.open) return; c.open = d.open = false; c.fire("close"); d.fire("close"); }; }
  return [x, y];
}
const CODES = ["AAAAAA2", "BBBBBB2", "CCCCCC2", "DDDDDD2", "EEEEEE2", "FFFFFF2", "GGGGGG2", "HHHHHH2", "JJJJJJ2", "KKKKKK2", "MMMMMM2"], BAND = ["none", "black", "white", "red", "orange", "yellow", "green", "blue", "purple", "pink", "none"];
function player(i, link, band = BAND[i]) {
  const log = [], on = Object.fromEntries(["change", "start", "end", "shot", "hit", "state", "closed"].map(k => [k, (...a) => { if (k !== "change") log.push([k, ...a.map(v => v?.code ?? v)]); }]));
  const r = new Room({ code: CODES[i], nick: "И" + i, band }, on, link); clearInterval(r.timer);
  return { r, log, code: CODES[i], took: k => log.filter(x => x[0] === k) };
}
function join(h, i, band) { const [mine, his] = wire(CODES[i], h.code); h.r.welcome(his, CODES[i]); const p = player(i, mine, band); p.r.set({ ready: true }); return p; }
function party(n, band = i => BAND[i]) { const h = player(0, null, band(0)); h.r.set({ ready: true }); return [h, ...Array.from({ length: n - 1 }, (_, i) => join(h, i + 1, band(i + 1)))]; }
const die = (v, k) => { const m = v.r.mine; v.r.state(0, m.deaths + 1, { ...m.by, [k.code]: (m.by[k.code] || 0) + 1 }, k.code, "body"); v.r.state(100, m.deaths, m.by); };

test("вчетвером: все видят всех и начинают вместе", () => {
  const all = party(4); all[1].r.start(); assert.equal(all[0].r.phase, "lobby", "начинает только хозяин");
  all[0].r.start();
  for (const p of all) { assert.equal(p.r.rivals.length, 3); assert.equal(p.took("start").length, 1); }
});
test("попадание приходит только тому, в кого стреляли, а выстрел слышат все", () => {
  const [a, b, c, d] = party(4); a.r.start();
  b.r.shot("sniper"); b.r.hit(d.code, "head", "sniper");
  assert.deepEqual(d.took("hit"), [["hit", b.code, "head", "sniper"]]); assert.equal(a.took("hit").length + c.took("hit").length, 0);
  assert.deepEqual([a, b, c, d].map(p => p.took("shot").length), [1, 0, 1, 1]);
  c.r.hit(a.code, "body", "pistol"); a.r.hit(c.code, "body", "pistol"); assert.deepEqual([a.took("hit")[0][1], c.took("hit")[0][1]], [c.code, a.code]);
});
test("счёт у всех одинаковый, раунд до победы, потом новый с нуля", () => {
  const all = party(3), [a, b, c] = all; a.r.start();
  die(a, c); for (let i = 0; i < WIN; i++) die(i % 2 ? a : c, b);
  for (const p of all) { assert.equal(p.r.phase, "over"); assert.equal(p.r.win, b.code); assert.deepEqual(p.r.table.map(x => [x.p.code, x.kills]), [[b.code, 10], [c.code, 1], [a.code, 0]]); assert.equal(p.took("end").length, 1); }
  a.r.start(); for (const p of all) { assert.equal(p.r.kills(b.code), 0); assert.equal(p.took("start").length, 2); assert.equal(p.r.mine.deaths, 0); }
});
test("одинаковая одежда мешает троим, но не двоим", () => {
  const [a, b] = party(2, () => "none"); assert.equal(a.r.why, "");
  const c = join(a, 2, "black"); assert.equal(a.r.why, "clash"); a.r.start(); assert.equal(a.r.phase, "lobby");
  b.r.set({ band: "red" }); assert.equal(a.r.why, ""); assert.equal(c.r.players.get(b.code).band, "red");
});
test("опоздавший входит в идущий раунд, а с занятым цветом ждёт", () => {
  const all = party(3), [a, b] = all; a.r.start(); die(b, a);
  const d = join(a, 3, "black"); assert.equal(d.r.phase, "fight"); assert.equal(d.took("start").length, 0);
  d.r.set({ band: "pink" }); assert.equal(d.took("start").length, 1); assert.equal(d.r.kills(a.code), 1); assert.equal(b.r.rivals.length, 3); assert.equal(b.took("start").length, 1);
});
test("ушёл один: играют дальше, ушли все: раунд окончен", () => {
  const [a, b, c] = party(3); a.r.start(); die(b, a); b.r.close();
  assert.equal(c.r.phase, "fight"); assert.equal(c.r.rivals.length, 1); assert.equal(c.r.kills(a.code), 1);
  const again = join(a, 1); assert.equal(again.took("start").length, 1); assert.equal(again.r.mine.deaths, 1, "вернулся, а счёт на месте");
  again.r.close(); c.r.close(); assert.equal(a.r.phase, "over"); assert.equal(a.took("end").length, 1); a.r.back(); assert.equal(a.r.players.size, 1);
});
test("хозяин ушёл: остальные узнают", () => {
  const [a, b, c] = party(3); a.r.start(); a.r.close(); assert.deepEqual([b, c].map(p => p.took("closed").length), [1, 1]); assert.equal(a.took("closed").length, 0);
});
test("больше десяти не пускаем", () => { const all = party(MAX); assert.equal(all[0].r.why, ""); const x = join(all[0], 10); assert.equal(all[0].r.active.length, MAX); assert.equal(x.r.active.length, 1); });
test("чужие сообщения с мусором не ломают комнату", () => {
  const all = party(3), [a, b, c] = all; a.r.start(); const raw = m => b.r.link.send(m);
  for (const m of [null, 5, "x", [], {}, { t: "st" }, { t: "st", r: 1, hp: "NaN", deaths: -5, by: { __proto__: null, ZZZ: 9, [c.code]: 1e9 }, src: {} }, { t: "hit", to: "constructor" }, { t: "hit", to: b.code }, { t: "me", band: "__proto__" }, { t: "room", players: [{ code: "x" }] }]) raw(m);
  const p = c.r.players.get(b.code); assert.equal(p.hp, 0); assert.equal(p.deaths, 0); assert.equal(p.band, "black"); assert.equal(b.took("hit").length, 0);
  assert.equal(a.r.phase, "over"); assert.equal(a.r.win, c.code);                              // 999 побед по словам проигравшего: это его дело
  a.r.links.get(c.code).send({ t: "room", players: [null, { code: "bad" }, { code: b.code, nick: { a: 1 }, by: 7 }] }); assert.equal(c.r.players.get(b.code).nick, "Игрок"); assert.ok(c.r.mine);
});
