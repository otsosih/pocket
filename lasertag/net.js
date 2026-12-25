// Связь: постоянный код телефона, друзья и заявки, кто сейчас в сети и вызовы в игру. Про экраны не знает, они в game.js.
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
  // on: nick() — мой ник, doing() — "menu", "room" или "fight", change() — перерисуй, added(nick) и denied(nick) — ответ на мою заявку,
  // asked(conn, code, nick) — просятся в друзья, knock(kind, conn, code, nick) — зовут в игру ("invite") или хотят войти ("join")
  constructor(on) {
    this.on = on; this.state = "wait"; this.tries = 0; this.quiet = false; this.guests = 0; this.outs = new Map();
    this.code = readCode(read("code")) || random(7); write("code", this.code);
    // С тем же ключом сервер сразу отдаёт код обратно после перезагрузки страницы, а не отвечает «занято».
    this.token = read("token") || random(16); write("token", this.token);
    this.mates = new Map(); this.friends = [];
    try {
      for (const f of JSON.parse(read("friends")) || []) { const code = readCode(f?.code); if (code && !this.friend(code) && this.friends.length < MAX) this.friends.push({ code, nick: cleanNick(f.nick), wait: !!f.wait }); }
    } catch {}
    setInterval(() => this.tick(), 5000);
    addEventListener("visibilitychange", () => {
      if (document.hidden) { this.hid = Date.now(); return; }
      // В фоне Safari рвёт связь, иногда молча. Если дуэли сейчас нет, проще начать с чистого листа.
      this.tries = 0; clearTimeout(this.retry); this.retry = 0;
      if (this.on.doing() === "menu" && !this.outs.size && !this.guests && (Date.now() - this.hid > 15000 || !this.peer?.open)) this.start(); else if (!this.peer?.open) this.up();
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
      this.outs.get(code)?.end("offline");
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
    const f = this.friend(code);
    // Друг принял заявку, но его ответ не успел дойти: раз он нас уже записал, записываем и мы.
    if (kind === "presence") { if (f?.wait) this.confirm(code, nick); return f ? this.mate(c, code) : drop(); }
    if (!["friend", "invite", "join"].includes(kind) || this.guests > 9) return void c.on("open", () => refuse(c, "no"));
    this.guests++; let left = () => { left = () => {}; this.guests--; clearTimeout(t); };
    const t = setTimeout(() => { left(); c.close(); }, 15000);
    c.on("open", () => {
      clearTimeout(t);
      if (kind !== "friend") { if (nick) this.rename(code, nick); return this.on.knock(kind, c, code, this.friend(code)?.nick || nick || "Друг"); }
      if (this.friend(code)) { this.confirm(code, nick); return this.agree(c); }     // попросились друг к другу одновременно
      this.on.asked(c, code, nick || "Друг");
    });
    c.on("close", () => left());
  }

  // ---------- друзья ----------
  friend(code) { return this.friends.find(f => f.code === code); }
  save() { write("friends", JSON.stringify(this.friends)); this.on.change(); }
  // Заявка лежит в списке и сама уходит, когда оба в сети. Другом человек становится, только когда согласится.
  request(code, nick = "") {
    if (!code || code === this.code || this.friend(code) || this.friends.length >= MAX) return;
    this.friends.push({ code, nick, wait: true }); this.at(code).next = 0; this.save(); this.tick();
  }
  accept(conn, code, nick) {                   // принимаем чужую заявку
    if (!this.friend(code) && this.friends.length < MAX) this.friends.push({ code, nick, wait: false });
    this.at(code).next = 0; this.save(); this.agree(conn); this.tick();
  }
  agree(conn) { tell(conn, { t: "yes", nick: this.on.nick() }); }
  confirm(code, nick) {
    const f = this.friend(code), m = this.at(code); if (!f?.wait) return;
    f.wait = false; if (nick) f.nick = nick; m.next = 0; this.save(); this.on.added(f.nick || "Друг"); setTimeout(() => this.tick(), 300);
  }
  remove(code) {
    this.friends = this.friends.filter(f => f.code !== code);
    const m = this.mates.get(code); this.mates.delete(code); m?.dial?.close(); if (m) for (const c of [...m.live]) c.close(); this.save();
  }
  rename(code, nick) { const f = this.friend(code); if (f && nick && f.nick !== nick) { f.nick = nick; this.save(); } }
  online(code) { return !!this.mates.get(code)?.live.size; }
  doing(code) { return this.mates.get(code)?.doing || "menu"; }

  // Кто в сети: между двумя открытыми меню висит тихое соединение. Набирают оба, когда только пришли,
  // а потом раз в 10 секунд один, у кого код меньше, иначе телефоны звонили бы друг другу наперебой.
  at(code) { if (!this.mates.has(code)) this.mates.set(code, { live: new Set(), dial: null, next: 0, doing: "menu" }); return this.mates.get(code); }
  greet() { for (const m of this.mates.values()) m.next = 0; this.tick(); }
  tick() {
    if (document.hidden) return;
    const now = Date.now(); let n = 0;
    for (const { code } of this.friends) for (const c of [...this.at(code).live]) if (now - c.seen > 22000) c.close(); else this.hi(c);
    if (this.quiet || !this.peer?.open) return;                 // в бою никого не набираем: каждый звонок отнимает процессор
    for (const { code, wait } of [...this.friends].sort((a, b) => this.at(a.code).next - this.at(b.code).next)) {
      const m = this.at(code);
      if (m.live.size || now < m.next || ++n > 3) continue;     // не больше трёх звонков за раз
      m.next = now + (wait ? 12000 : this.code < code ? 10000 : 60000);
      if (wait && m.dial?.open) continue;                       // заявка у друга на экране, ждём ответа
      m.dial?.close(); m.dial = this.peer.connect(idOf(code), { reliable: true, metadata: { kind: wait ? "friend" : "presence", nick: this.on.nick() } });
      if (m.dial) wait ? this.plead(m.dial, code) : this.mate(m.dial, code);
    }
  }
  plead(c, code) {
    const m = this.at(code), done = () => { if (m.dial === c) m.dial = null; setTimeout(() => c.close(), 300); };
    c.on("data", d => {
      if (d?.t === "yes") { this.confirm(code, cleanNick(d.nick)); done(); }
      else if (d?.t === "no" && d.why === "no") { const f = this.friend(code); if (f?.wait) { this.remove(code); this.on.denied(f.nick || "Друг"); } done(); }
    });
    c.on("close", () => { if (m.dial === c) m.dial = null; });
  }
  hi(c) { tell(c, { t: "hi", nick: this.on.nick(), doing: this.on.doing() }); }
  hello() { for (const m of this.mates.values()) for (const c of m.live) this.hi(c); }   // сразу сообщить друзьям, чем занят
  mate(c, code) {
    const m = this.at(code);
    c.on("open", () => {
      if (m.dial === c) m.dial = null;
      if (this.mates.get(code) !== m) return c.close();
      c.seen = Date.now(); m.live.add(c); this.hi(c);
      if (this.code < code) for (const o of [...m.live]) if (o !== c) o.close();   // дозвонились оба сразу: хватит одного
      this.on.change();
    });
    c.on("data", d => {
      c.seen = Date.now();
      if (d?.t !== "hi") return;
      this.rename(code, cleanNick(d.nick)); const was = m.doing; m.doing = ["room", "fight"].includes(d.doing) ? d.doing : "menu"; if (was !== m.doing) this.on.change();
    });
    c.on("close", () => { if (m.live.delete(c)) this.on.change(); });
  }
  rest(on) { this.quiet = on; this.hello(); if (!on) this.greet(); }

  // ---------- вызов ----------
  // Ждёт, пока на том конце согласятся: { conn } или { why }. ring() срабатывает, когда вызов дошёл. Звать можно сразу многих.
  call(code, kind, ring = () => {}) {
    this.outs.get(code)?.end("cancel");
    return new Promise(done => {
      const conn = this.peer?.open && this.peer.connect(idOf(code), { reliable: true, metadata: { kind, nick: this.on.nick() } });
      if (!conn) return done({ why: "broker" });
      let t; const wait = (ms, why) => { clearTimeout(t); t = setTimeout(() => out.end(why), ms); };
      const hear = m => {
        if (m?.t === "yes") out.end(); else if (m?.t === "soon") wait(60000, "silent");
        else if (m?.t === "no") out.end(["busy", "menu", "silent", "full"].includes(m.why) ? m.why : "no");
      };
      const gone = () => out.end("gone");
      const out = { end: why => {
        if (this.outs.get(code) !== out) return; this.outs.delete(code); clearTimeout(t); conn.off("data", hear); conn.off("close", gone);
        if (why) conn.close(); done(why ? { why } : { conn });
      } };
      this.outs.set(code, out); wait(12000, "deaf");
      conn.on("open", () => { if (this.outs.get(code) === out) { wait(60000, "silent"); ring(); } });
      conn.on("data", hear); conn.on("close", gone); conn.on("error", () => conn.open || out.end("deaf"));
    });
  }
  hang() { for (const o of [...this.outs.values()]) o.end("cancel"); }
}
