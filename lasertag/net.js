// Связь: постоянный код телефона, друзья, кто сейчас в сети и вызовы на дуэль. Про экраны не знает, они в game.js.
// Всё, что приходит с другого телефона, может быть чем угодно, поэтому проверяем тип и длину.
const ABC = "23456789ABCDEFGHJKMNPQRSTUVWXYZ", CODE = /^[2-9A-HJKMNP-Z]{7}$/, MAX = 50;   // без 0/O и 1/I/L
const RU = { А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", Р: "P", С: "C", Т: "T", У: "Y", Х: "X" };
const read = k => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const random = n => {
  let s = ""; while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < n) s += ABC[b % 31];
  return s;
};
const idOf = code => "duel-" + code.toLowerCase();
export const codeOf = id => { const c = typeof id === "string" && id.startsWith("duel-") ? id.slice(5).toUpperCase() : ""; return CODE.test(c) ? c : null; };
// Код вводят руками: терпим пробелы, маленькие буквы, русскую раскладку, вставленную целиком ссылку или адрес.
export function readCode(text) {
  const s = String(text ?? "").slice(0, 300).split("#j=").pop().toUpperCase().replace(/[^0-9A-ZА-Я]/g, "").replace(/[А-Я]/g, c => RU[c] || c).replace(/^DUEL(?=.{7}$)/, "");
  return CODE.test(s) ? s : null;
}
export const cleanNick = s => typeof s === "string" ? [...s.slice(0, 60).replace(/\p{C}/gu, "").trim()].slice(0, 14).join("") : "";
export const tell = (c, m) => { try { if (c.open) c.send(m); } catch {} };
export const refuse = (c, why) => { tell(c, { t: "no", why }); setTimeout(() => c.close(), 600); };   // пауза, чтобы ответ успел уйти

export class Net {
  constructor(on) {                            // on: nick() — мой ник, change() — перерисуй, knock(conn, code, nick) — ко мне пришли
    this.on = on; this.state = "wait"; this.tries = 0; this.quiet = false; this.guests = 0;
    this.code = readCode(read("code")) || random(7); write("code", this.code);
    // С тем же ключом сервер сразу отдаёт код обратно после перезагрузки страницы, а не отвечает «занято».
    this.token = read("token") || random(16); write("token", this.token);
    this.mates = new Map(); this.asked = new Map(); this.friends = [];
    try {
      for (const f of JSON.parse(read("friends")) || []) { const code = readCode(f?.code); if (code && !this.friend(code) && this.friends.length < MAX) this.friends.push({ code, nick: cleanNick(f.nick) || "Друг" }); }
    } catch {}
    setInterval(() => this.tick(), 5000);
    addEventListener("visibilitychange", () => {
      if (document.hidden) { this.hid = Date.now(); return; }
      // В фоне Safari рвёт связь, иногда молча. Если дуэли сейчас нет, проще начать с чистого листа.
      this.tries = 0; clearTimeout(this.retry); this.retry = 0;
      if (!this.quiet && !this.out && !this.guests && (Date.now() - this.hid > 15000 || !this.peer?.open)) this.start(); else if (!this.peer?.open) this.up();
    });
    addEventListener("pagehide", () => { const p = this.peer; this.peer = null; p?.destroy(); });
    addEventListener("pageshow", e => { if (e.persisted) this.start(); });
  }

  // ---------- сервер, через который телефоны находят друг друга ----------
  start() {
    clearTimeout(this.retry); this.retry = 0;
    const old = this.peer; this.peer = null; old?.destroy();
    if (!window.Peer) return this.set("off");
    const peer = this.peer = new Peer(idOf(this.code), { token: this.token }), mine = f => (...a) => { if (this.peer === peer) f(...a); };
    this.watch();
    peer.on("open", mine(() => { clearTimeout(this.slow); this.tries = 0; this.set("on"); this.greet(); }));
    peer.on("connection", mine(c => this.inbound(c)));
    peer.on("disconnected", mine(() => this.again()));
    peer.on("close", mine(() => this.again()));
    peer.on("error", mine(e => {
      if (e.type !== "peer-unavailable") return void (peer.open || this.again());
      const code = codeOf(/duel-\w+/.exec(e.message)?.[0]), m = this.mates.get(code);
      if (m?.dial) { m.dial.close(); m.dial = null; }
      if (this.out?.code === code) this.out.end("offline");
    }));
  }
  watch() { clearTimeout(this.slow); const p = this.peer; this.slow = setTimeout(() => { if (this.peer === p && !p.open && !p.destroyed) p.disconnect(); }, 12000); }
  again() {                                    // код ещё занят прошлой вкладкой или пропал интернет: пробуем всё реже
    if (this.retry) return;
    this.set(this.tries ? "off" : "wait");
    this.retry = setTimeout(() => { this.retry = 0; this.up(); }, Math.min(15000, 800 * 1.8 ** this.tries++));
  }
  up() {
    const p = this.peer; if (!p || p.destroyed) return this.start();
    if (p.disconnected) { p.reconnect(); this.watch(); }        // идущая дуэль при этом не рвётся
  }
  set(s) { if (s !== this.state) { this.state = s; this.on.change(); } }

  inbound(c) {
    const code = codeOf(c.peer), kind = c.metadata?.kind, nick = cleanNick(c.metadata?.nick), drop = () => setTimeout(() => c.close());
    if (!code || code === this.code) return drop();
    if (kind === "presence") {
      // Друг подтвердил запрос, но его ответ не успел дойти: раз он нас уже записал, записываем и мы.
      if (this.asked.has(code) && !this.friend(code)) this.add(code, nick || this.asked.get(code));
      return this.quiet || !this.friend(code) ? drop() : this.mate(c, code);
    }
    if (kind !== "duel" || this.guests > 5) return drop();
    this.guests++; let left = () => { left = () => {}; this.guests--; clearTimeout(t); };
    const t = setTimeout(() => { left(); c.close(); }, 15000);
    c.on("open", () => { clearTimeout(t); if (nick) this.rename(code, nick); this.on.knock(c, code, this.friend(code)?.nick || nick || "Друг"); });
    c.on("close", () => left());
  }

  // ---------- друзья ----------
  friend(code) { return this.friends.find(f => f.code === code); }
  save() { write("friends", JSON.stringify(this.friends)); this.on.change(); }
  add(code, nick) {
    if (!code || code === this.code || this.friend(code) || this.friends.length >= MAX) return;
    this.friends.push({ code, nick: cleanNick(nick) || "Друг" }); this.asked.delete(code); this.save(); this.tick();
  }
  remove(code) {
    this.friends = this.friends.filter(f => f.code !== code); this.asked.delete(code);
    const m = this.mates.get(code); this.mates.delete(code); m?.dial?.close(); if (m) for (const c of [...m.live]) c.close(); this.save();
  }
  rename(code, nick) { const f = this.friend(code); if (f && nick && f.nick !== nick) { f.nick = nick; this.save(); } }
  online(code) { return !!this.mates.get(code)?.live.size; }

  // Кто в сети: между двумя открытыми меню висит тихое соединение. Набирают оба, когда только пришли,
  // а потом раз в 10 секунд один, у кого код меньше, иначе телефоны звонили бы друг другу наперебой.
  at(code) { if (!this.mates.has(code)) this.mates.set(code, { live: new Set(), dial: null, next: 0 }); return this.mates.get(code); }
  greet() { for (const m of this.mates.values()) m.next = 0; this.tick(); }
  tick() {
    if (this.quiet || document.hidden || !this.peer?.open) return;
    const now = Date.now(); let n = 0;
    for (const { code } of [...this.friends].sort((a, b) => this.at(a.code).next - this.at(b.code).next)) {
      const m = this.at(code);
      for (const c of [...m.live]) if (now - c.seen > 22000) c.close(); else this.hi(c);
      if (m.live.size || now < m.next || ++n > 3) continue;     // не больше трёх звонков за раз
      m.next = now + (this.code < code ? 10000 : 60000); m.dial?.close();
      m.dial = this.peer.connect(idOf(code), { reliable: true, metadata: { kind: "presence", nick: this.on.nick() } });
      if (m.dial) this.mate(m.dial, code);
    }
  }
  hi(c) { tell(c, { t: "hi", nick: this.on.nick() }); }
  mate(c, code) {
    const m = this.at(code);
    c.on("open", () => {
      if (m.dial === c) m.dial = null;
      if (this.quiet || this.mates.get(code) !== m) return c.close();
      c.seen = Date.now(); m.live.add(c); this.hi(c);
      if (this.code < code) for (const o of [...m.live]) if (o !== c) o.close();   // дозвонились оба сразу: хватит одного
      this.on.change();
    });
    c.on("data", d => {
      c.seen = Date.now();
      if (d?.t === "hi") this.rename(code, cleanNick(d.nick));
      else if (d?.t === "bye") { m.next = Date.now() + 60000; c.close(); }         // ушёл в бой, сам объявится
    });
    c.on("close", () => { if (m.live.delete(c)) this.on.change(); });
  }
  rest(on) {                                   // во время дуэли друзей не беспокоим и сами не отвлекаемся
    if (this.quiet === on) return; this.quiet = on;
    if (!on) return this.greet();
    for (const m of this.mates.values()) { m.dial?.close(); m.dial = null; for (const c of m.live) { tell(c, { t: "bye" }); setTimeout(() => c.close(), 400); } }
  }

  // ---------- вызов ----------
  // Ждёт, пока на том конце согласятся: { conn } или { why }. ring() срабатывает, когда вызов дошёл.
  call(code, ring) {
    this.hang();
    return new Promise(done => {
      const conn = this.peer?.open && this.peer.connect(idOf(code), { reliable: true, metadata: { kind: "duel", nick: this.on.nick() } });
      if (!conn) return done({ why: "broker" });
      let t; const wait = (ms, why) => { clearTimeout(t); t = setTimeout(() => out.end(why), ms); };
      const hear = m => {
        if (m?.t === "yes") out.end(); else if (m?.t === "soon") wait(60000, "silent");
        else if (m?.t === "no") out.end(["busy", "menu", "silent"].includes(m.why) ? m.why : "no");
      };
      const gone = () => out.end("gone");
      const out = this.out = { code, end: why => {
        if (this.out !== out) return; this.out = null; clearTimeout(t); conn.off("data", hear); conn.off("close", gone);
        if (why) conn.close(); done(why ? { why } : { conn });
      } };
      wait(12000, "deaf");
      conn.on("open", () => { if (this.out === out) { wait(60000, "silent"); ring(); } });
      conn.on("data", hear); conn.on("close", gone); conn.on("error", () => conn.open || out.end("deaf"));
    });
  }
  hang() { this.out?.end("cancel"); }
}
