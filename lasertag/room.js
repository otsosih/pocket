// Раунд на компанию: кто в комнате, кто кого достал, когда начали и кто победил. Про экраны и камеру не знает.
// Все телефоны связаны с хозяином комнаты, он пересылает сообщения остальным и ведёт список игроков.
// Здоровье каждый считает у себя. Кто сколько раз победил, складывается из того, что рассказали проигравшие (by).
import { HP, WIN, BANDS, WEAPONS } from "./rules.js";
import { codeOf, cleanNick, tell, refuse } from "./net.js";

export const MAX = 10;                         // столько разных цветов одежды мы умеем различать
const SILENT = 15000;                          // столько молчит связь, прежде чем считаем, что игрок ушёл
const num = (v, max) => Math.max(0, Math.min(max, Math.floor(+v) || 0));
const own = (o, k) => typeof k === "string" && Object.hasOwn(o, k);
const blank = () => ({ hp: HP, deaths: 0, by: {} });

export class Room {
  // me: { code, nick, band }. link: связь с хозяином, без неё хозяин я сам.
  // on: change(), start(), end(), shot(p, gun), hit(p, zone, gun), state(p, was, src, zone), closed()
  constructor(me, on, link = null) {
    this.on = on; this.me = me.code; this.link = link; this.host = link ? codeOf(link.peer) : me.code; this.links = new Map();
    this.players = new Map(); this.phase = "lobby"; this.round = 0; this.win = null; this.began = this.ended = 0; this.synced = !link; this.dead = false;
    this.put(me.code, me.nick, me.band);
    this.last = Date.now(); this.timer = setInterval(() => this.tick(), 2000); this.timer.unref?.();
    if (link) { this.listen(link, this.host); tell(link, { t: "hello", nick: me.nick, band: me.band }); }
  }
  get isHost() { return !this.link; }
  get mine() { return this.players.get(this.me); }
  get active() { return [...this.players.values()].filter(p => !p.gone); }
  get rivals() { return this.active.filter(p => p.in && p.code !== this.me); }
  here(code) { const p = this.players.get(code); return !!p && !p.gone; }
  kills(code) { let n = 0; for (const p of this.players.values()) n += p.by[code] || 0; return n; }
  get table() {                                // итоги: участники раунда, лучшие сверху
    return [...this.players.values()].filter(p => p.in).map(p => ({ p, kills: this.kills(p.code) })).sort((a, b) => b.kills - a.kills || a.p.deaths - b.p.deaths);
  }
  // Кого игра не сможет различить: одинаковая одежда. Вдвоём это не важно, соперник всего один.
  clash(list = this.active) {
    if (list.length < 3) return [];
    return list.filter(p => list.some(q => q !== p && q.band === p.band));
  }
  get why() {                                  // что мешает начать
    return this.active.length < 2 ? "alone" : this.clash().length ? "clash" : !this.mine.ready || this.active.filter(p => p.ready).length < 2 ? "load" : "";
  }

  put(code, nick, band) {
    const p = this.players.get(code) || { code, ready: false, in: false, shieldUntil: 0, shotAt: -1e9, ...blank() };
    p.nick = cleanNick(nick) || "Игрок"; p.band = own(BANDS, band) ? band : "none"; p.gone = false; this.players.set(code, p); return p;
  }

  // ---------- связь ----------
  listen(conn, code) {
    conn.seen = Date.now();
    conn.on("data", m => { conn.seen = Date.now(); if (!this.dead && m && typeof m === "object") this.link ? this.fromHost(m) : this.fromGuest(code, conn, m); });
    conn.on("close", () => { if (!this.dead) this.link ? this.lost() : this.left(code, conn); });
  }
  tick() {
    const now = Date.now(), all = this.link ? [this.link] : [...this.links.values()];
    if (now - this.last > 6000) for (const c of all) c.seen = now;      // телефон спал: тишина была у нас, а не у них
    this.last = now;
    for (const c of all) if (now - c.seen > SILENT) c.close(); else tell(c, { t: "ping" });
  }
  close() { this.dead = true; clearInterval(this.timer); this.link?.close(); for (const c of this.links.values()) c.close(); }
  lost() { this.dead = true; clearInterval(this.timer); this.on.closed(); }

  // ---------- хозяин ----------
  welcome(conn, code) { if (!this.here(code) && this.active.length >= MAX) return refuse(conn, "full"); this.listen(conn, code); }
  fromGuest(code, conn, m) {
    if (m.t === "hello") {
      const old = this.links.get(code); this.links.set(code, conn); if (old && old !== conn) old.close();   // тот же телефон зашёл заново
      if (!this.here(code) && this.active.length >= MAX) { this.links.delete(code); return refuse(conn, "full"); }
      const p = this.put(code, m.nick, m.band); p.ready = p.in = false; return this.sync();
    }
    if (this.links.get(code) === conn) this.handle(code, m);
  }
  handle(from, m) {
    const p = this.players.get(from), gun = own(WEAPONS, m.gun) ? m.gun : "pistol"; if (!p) return;
    if (m.t === "me") {
      if (own(BANDS, m.band)) p.band = m.band;
      if (m.ready) p.ready = true;
      this.sync();
    } else if (this.phase !== "fight" || !p.in) return;
    else if (m.t === "shot") this.emit({ t: "shot", from, gun }, from);
    else if (m.t === "hit" && m.to !== from && this.here(m.to)) {
      const out = { t: "hit", from, zone: m.zone === "head" ? "head" : "body", gun };
      if (m.to === this.me) this.event(out); else tell(this.links.get(m.to), out);
    } else if (m.t === "st" && m.r === this.round) { this.emit({ ...this.clean(m), t: "st", from, r: this.round }, from); this.judge(); }
  }
  emit(out, from) { for (const [code, c] of this.links) if (code !== from) tell(c, out); if (from !== this.me) this.event(out); }
  left(code, conn) {
    if (this.links.get(code) !== conn) return;
    this.links.delete(code); const p = this.players.get(code); if (!p) return;
    if (this.phase === "lobby" || !p.in) this.players.delete(code); else { p.gone = true; p.ready = false; }
    this.sync(); this.judge();
  }
  sync() {
    if (this.phase === "fight") for (const p of this.active) {          // опоздавший входит в раунд, если его ни с кем не спутать
      if (p.ready && !p.in && !this.clash(this.active.filter(q => q.in || q === p)).length) p.in = true;
    }
    const out = { t: "room", phase: this.phase, round: this.round, win: this.win, players: [...this.players.values()].map(({ code, nick, band, ready, in: on, gone, hp, deaths, by }) => ({ code, nick, band, ready, in: on, gone, hp, deaths, by })) };
    for (const c of this.links.values()) tell(c, out);
    this.settle();
  }
  start() {
    if (!this.isHost || this.dead || this.phase === "fight" || this.why) return;
    for (const p of [...this.players.values()]) if (p.gone) this.players.delete(p.code); else Object.assign(p, blank(), { in: p.ready, shieldUntil: 0 });
    this.round++; this.phase = "fight"; this.win = null; this.sync();
  }
  back() {                                     // снова в сбор: позвать ещё кого-нибудь
    if (!this.isHost || this.phase !== "over") return;
    for (const p of [...this.players.values()]) if (p.gone) this.players.delete(p.code); else p.in = false;
    this.phase = "lobby"; this.sync();
  }
  judge() {
    if (!this.isHost || this.phase !== "fight") return;
    const best = this.table[0], done = best?.kills >= WIN; if (!done && this.active.filter(p => p.in).length > 1) return;
    this.phase = "over"; this.win = done ? best.p.code : null; this.sync();
  }

  // ---------- гость ----------
  fromHost(m) {
    if (m.t !== "room") return this.event(m);
    if (!Array.isArray(m.players)) return;
    const round = num(m.round, 1e6), fresh = !this.synced || round !== this.round, seen = new Set();
    for (const q of m.players.slice(0, 40)) {
      if (!q || codeOf("duel-" + q.code) !== q.code) continue;
      seen.add(q.code); const me = q.code === this.me, p = me ? this.mine : this.put(q.code, q.nick, q.band);
      p.ready = me ? p.ready : !!q.ready; p.in = !!q.in; p.gone = !me && !!q.gone;
      if (!me || fresh) p.raw = q;             // своё здоровье знаю лучше хозяина, беру его слова только при входе и в новом раунде
    }
    for (const code of [...this.players.keys()]) if (!seen.has(code) && code !== this.me) this.players.delete(code);
    for (const p of this.players.values()) if (p.raw) { Object.assign(p, this.clean(p.raw)); delete p.raw; }
    this.phase = ["lobby", "fight", "over"].includes(m.phase) ? m.phase : "lobby"; this.round = round; this.win = this.players.has(m.win) ? m.win : null; this.synced = true;
    this.settle();
  }

  // ---------- общее ----------
  clean(m) {
    const by = {}; for (const code of this.players.keys()) if (m.by && own(m.by, code)) by[code] = num(m.by[code], 999);
    const out = { hp: num(m.hp, HP), deaths: num(m.deaths, 999), by };
    if (this.players.has(m.src)) { out.src = m.src; out.zone = m.zone === "head" ? "head" : "body"; }
    return out;
  }
  event(m) {                                   // то, что случилось у других
    const p = this.players.get(m.from); if (!p || m.from === this.me) return;
    if (m.t === "shot") this.on.shot(p, own(WEAPONS, m.gun) ? m.gun : "pistol");
    else if (m.t === "hit") this.on.hit(p, m.zone, m.gun);
    else if (m.t === "st" && m.r === this.round) {
      const was = { hp: p.hp, mine: p.by[this.me] || 0 }, { src, zone, ...s } = this.clean(m); Object.assign(p, s); this.on.state(p, was, src, zone);
    }
  }
  settle() {
    this.on.change(); if (this.dead) return;
    if (this.phase === "fight" && this.mine.in && this.began !== this.round) { this.began = this.round; this.on.start(); }
    if (this.phase === "over" && this.began === this.round && this.ended !== this.round) { this.ended = this.round; this.on.end(); }
  }
  say(m) { if (!this.dead) this.link ? tell(this.link, m) : this.handle(this.me, m); }
  set({ band, ready }) { if (band) this.mine.band = band; if (ready) this.mine.ready = true; this.say({ t: "me", band: this.mine.band, ready: this.mine.ready }); if (this.link) this.on.change(); }
  shot(gun) { this.say({ t: "shot", gun }); }
  hit(to, zone, gun) { this.say({ t: "hit", to, zone, gun }); }
  state(hp, deaths, by, src, zone) { Object.assign(this.mine, { hp, deaths, by: { ...by } }); this.say({ t: "st", r: this.round, hp, deaths, by, src, zone }); }
}
