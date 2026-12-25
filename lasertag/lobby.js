// Всё, что вокруг боя: меню, друзья, заявки, вызовы, сбор игроков и итоги. Сам бой в game.js, он передаёт сюда свои действия (hooks).
import { BANDS } from "./rules.js";
import { Net, readCode, cleanNick, tell, refuse } from "./net.js";
import { Room } from "./room.js";
import { unlock, play } from "./sound.js";

const $ = id => document.getElementById(id);
const panels = ["start", "add", "wait", "lobby", "over"];
export const show = name => { for (const p of panels) $(p).hidden = p !== name; };
const open = name => !$(name).hidden;
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} }, kept = k => { try { return localStorage.getItem(k); } catch { return null; } };
const link = (key, code) => location.origin + location.pathname + `#${key}=` + code, pretty = c => c.slice(0, 3) + " " + c.slice(3);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const myNick = () => cleanNick($("nick").value) || "Игрок";

export let room = null;                        // комната, в которой мы сейчас
let hooks, op = 0;                             // op: номер последнего действия, всё, что ждало по старому, бросаем
let band = Object.hasOwn(BANDS, kept("band") ?? "") ? kept("band") : "none";
let seeking = null;                            // код того, к кому входим по ссылке
let ask = null;                                // вопрос на экране: { kind, conn, code, nick, t }
let from = null;                               // ссылка, по которой открыли страницу: { kind: "join" | "friend", code }
const calls = new Map(), hope = new Set();     // кого зовём (код → { text, on }) и кого позовём, как только появится в сети
const live = () => room && !room.dead ? room : null;

export const net = new Net({
  nick: myNick, doing: () => live() ? room.phase === "fight" ? "fight" : "room" : "menu",
  change: () => { paint(); for (const code of hope) if (net.online(code) && net.doing(code) !== "fight") ring(code); },
  added: nick => { note(`${nick} теперь в друзьях.`); play("go"); }, denied: nick => note(`Заявку отклонили: ${nick}.`),
  asked, knock,
});

// Список строк. Их не пересоздаём, иначе палец попадёт по кнопке, которой уже нет.
function rows(ul) {
  const have = new Map();
  return items => {
    const keys = new Set(items.map(i => i.key));
    for (const [k, r] of have) if (!keys.has(k)) { r.li.remove(); have.delete(k); }
    items.forEach((it, i) => {
      let r = have.get(it.key);
      if (!r) {
        const el = t => document.createElement(t); r = { li: el("li"), dot: el("i"), who: el("span"), nick: el("b"), sub: el("small"), btn: el("button") };
        r.btn.type = "button"; r.who.append(r.nick, r.sub); r.li.append(r.dot, r.who, r.btn); have.set(it.key, r);
      }
      r.li.className = it.on ? "on" : ""; r.dot.style.background = it.dot || ""; r.nick.textContent = it.nick; r.sub.textContent = it.sub || "";
      r.btn.hidden = !it.btn; r.btn.disabled = !!it.off; r.btn.textContent = it.btn || ""; r.btn.onclick = it.act || null; r.btn.setAttribute("aria-label", `${it.btn}: ${it.nick}`);
      if (ul.children[i] !== r.li) ul.insertBefore(r.li, ul.children[i] || null);
    });
  };
}
const paintPals = rows($("pals")), paintCrew = rows($("crew")), paintMates = rows($("mates"));

// ---------- меню ----------
// Без ника в компании не разобраться, кто есть кто, поэтому просим его один раз.
function named() {
  if (cleanNick($("nick").value)) return true;
  note("Сначала напиши свой ник."); $("me").open = true; $("nick").focus(); return false;
}
function note(msg) { for (const id of ["err", "err2", "err3"]) { $(id).hidden = !msg; $(id).textContent = msg || ""; } }
let edit = false, sure = null, sureT, had = null;
function unfriend(code) {
  clearTimeout(sureT);
  if (sure === code) { sure = null; net.remove(code); if (!net.friends.length) edit = false; }
  else { sure = code; sureT = setTimeout(() => { sure = null; paint(); }, 4000); }
  paint();
}
function paintMenu() {
  const list = net.friends, has = list.length > 0, pals = list.filter(f => !f.wait);
  paintPals(list.map(({ code, nick, wait }) => {
    const on = net.online(code), busy = net.doing(code) === "fight";
    return { key: code, on: on && !wait, nick: nick || pretty(code), sub: wait ? "заявка отправлена" : on ? busy ? "в бою" : "в сети" : "не в сети",
      btn: edit ? sure === code ? "Точно?" : "Убрать" : wait ? "" : "Позвать", act: () => edit ? unfriend(code) : gather([code]) };
  }));
  $("friends").hidden = !has || !!from; $("edit").textContent = edit ? "Готово" : "Изменить";
  if (had !== has) { had = has; $("me").open = !has; }          // друзья есть: они главные, ник свёрнут
  $("start").classList.toggle("has", has && !from); $("meText").textContent = `Твой ник: ${myNick()}`;
  $("lead").textContent = !from ? "Каждый со своим телефоном, один двор. Поймай друзей в прицел раньше, чем они тебя."
    : from.kind === "join" ? "Друг зовёт тебя в игру." : `Добавить в друзья игрока с кодом ${pretty(from.code)}?`;
  $("go").textContent = from ? from.kind === "join" ? "Войти в игру" : "Добавить в друзья" : pals.length > 1 ? "Позвать всех" : "Собрать игру";
  $("plus").hidden = !!from; $("netErr").hidden = net.state !== "off";
  // Ссылка всегда открывается в Safari, а у приложения с экрана «Домой» своя память. Поэтому показываем ему код.
  const web = /iP(hone|ad|od)/.test(navigator.userAgent) && !navigator.standalone && !matchMedia("(display-mode: standalone)").matches;
  $("tip").hidden = !web || (!from && !!kept("tip")); $("tipX").hidden = !!from;
  $("tipText").textContent = from ? `Игра уже на экране «Домой»? Открой её и добавь друга по коду ${pretty(from.code)}` : "Установи: Поделиться → На экран «Домой»";
}
export function home(msg) {                    // без перезагрузки: iOS не спросит камеру заново, звук и модель остаются готовыми
  op++; seeking = null; net.hang(); if (ask?.kind === "invite") drop("no"); leave(); hooks.stop();
  show("start"); note(msg); net.rest(false); paint();
}
function leave() { const r = room; room = null; calls.clear(); hope.clear(); r?.close(); }
function paint() { paintMenu(); if (room) paintLobby(); if (open("over")) paintOver(); }

// ---------- друзья ----------
function drawCode(box, text) { const q = qrcode(0, "M"); q.addData(text); q.make(); $(box).innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); }
const share = (key, title) => () => navigator.share({ title, url: link(key, net.code) }).catch(() => {});
$("plus").onclick = () => { if (!named()) return; drawCode("addQr", link("f", net.code)); $("myCode").textContent = pretty(net.code); $("addShare").hidden = !navigator.share; note(); show("add"); };
$("addShare").onclick = share("f", "Давай дружить в «Дуэли»");
$("addBack").onclick = () => { note(); show("start"); paint(); };
function befriend(code) {
  const f = net.friend(code); if (code === net.code) return note("Это твой код. Нужен код друга.");
  if (f && !f.wait) return note(`${f.nick || "Этот игрок"} уже в друзьях.`);
  net.request(code, live()?.players.get(code)?.nick); return true;
}
$("codeForm").onsubmit = e => {
  e.preventDefault(); unlock(); const code = readCode($("code").value); if (!code) return note("В коде 7 букв и цифр. Проверь, всё ли верно.");
  if (befriend(code)) { $("code").blur(); $("code").value = ""; note("Заявка отправлена. Друг увидит её, когда откроет игру."); }
};
function asked(conn, code, nick) {
  if (open("add")) { net.accept(conn, code, nick); note(`${nick} теперь в друзьях.`); return play("go"); }   // сам показал код, спрашивать незачем
  question("friend", conn, code, nick, `${nick} хочет в друзья`, "Добавить", "Нет");
}

// ---------- вопрос на весь экран ----------
function question(kind, conn, code, nick, text, yes, no) {
  if (ask || live()?.phase === "fight") return refuse(conn, "busy");
  const q = ask = { kind, conn, code, nick, t: setTimeout(() => { drop("silent"); if (kind === "invite") note(`Пропущенный вызов: ${nick}.`); }, 50000) };
  conn.on("close", () => { if (ask !== q) return; drop(); if (kind !== "invite") return; if (open("wait")) home(`${nick} уже не ждёт.`); else note(`Вызов отменён: ${nick}.`); });
  $("askText").textContent = text; $("yes").textContent = yes; $("no").textContent = no; $("ask").hidden = false; $("yes").focus({ preventScroll: true }); play("go");
}
function take() { const q = ask; ask = null; $("ask").hidden = true; clearTimeout(q?.t); return q; }
function drop(why) { const q = take(); if (q && why) refuse(q.conn, why); }
$("no").onclick = () => drop("no");
$("yes").onclick = async () => {               // камеру и звук iOS даёт только после нажатия
  const q = ask; if (!q) return;
  if (q.kind === "friend") { unlock(); take(); net.accept(q.conn, q.code, q.nick); return note(`${q.nick} теперь в друзьях.`); }
  clearTimeout(q.t); tell(q.conn, { t: "soon" }); $("ask").hidden = true;
  if (!live()) { show("wait"); say("Включаем камеру", "Если телефон спросит, разреши."); }
  if (await begin() && ask === q) { take(); accept(q.conn); }
};

// ---------- вход в комнату ----------
const say = (title, hint) => { $("waitText").textContent = title; $("waitHint").textContent = hint; };
async function prepare() {                     // всё, что требует нажатия: звук, камера, не гасить экран
  keep("nick", cleanNick($("nick").value)); note(); unlock();
  if (!window.Peer) { home("Нет связи. Проверь интернет и обнови страницу."); return false; }
  try { await hooks.camera(); } catch { home("Нет доступа к камере. Разреши её: Настройки → Приложения → Safari → Камера."); return false; }
  hooks.assets().catch(() => {}); return true;
}
let prep;                                      // два быстрых нажатия не должны открыть камеру дважды
async function begin() {
  const my = ++op, ok = await (prep ||= prepare().finally(() => { prep = null; }));
  if (my !== op) { if (open("start")) hooks.stop(); return 0; }
  return ok ? my : 0;
}
function enter(r) {
  leave(); room = r; seeking = null; if (from) { from = null; history.replaceState(null, "", location.pathname + location.search); }
  show("lobby"); net.hello(); paint(); arm(r);
}
async function arm(r) {
  try { await hooks.assets(); } catch { if (room === r) home("Игра не загрузилась. Проверь интернет и обнови страницу."); return; }
  if (room === r) r.set({ ready: true });
}
const me = () => ({ code: net.code, nick: myNick(), band });
function accept(conn) { op++; tell(conn, { t: "yes" }); net.hang(); enter(new Room(me(), events, conn)); }

// Собираем игру и сразу зовём друзей. Тех, кого нет в сети, позовём, как только они откроют игру.
async function gather(codes) {
  if (!named()) return;
  if (!await begin()) return;
  enter(new Room(me(), events)); drawCode("qr", link("j", net.code)); $("share").hidden = !navigator.share; $("qrBox").open = !net.friends.some(f => !f.wait);
  for (const code of codes) ring(code);
}
async function ring(code) {
  const r = live(); if (!r?.isHost || calls.get(code)?.on || r.here(code)) return;
  const set = (text, on) => { calls.set(code, { text, on }); paint(); };
  hope.delete(code); set("зовём", true);
  const a = await net.call(code, "invite", () => { if (room === r) set("видит вызов", true); });
  if (room !== r) return void a.conn?.close();
  if (a.conn) { calls.delete(code); r.welcome(a.conn, code); return paint(); }
  if (a.why === "offline") hope.add(code);
  set({ offline: "не в сети, позовём позже", no: "сейчас не может", busy: "занят", silent: "не ответил", broker: "нет связи с сервером" }[a.why] || "не отвечает", false);
}
// Входим сами по ссылке или QR. Хозяин мог ещё не собрать игру, поэтому пробуем снова.
async function join(code) {
  const my = await begin(); if (!my) return;
  const until = Date.now() + 300000; seeking = code; show("wait"); say("Входим в игру", "Обычно это пара секунд.");
  while (Date.now() < until) {
    const a = await net.call(code, "join"); if (my !== op) return void a.conn?.close();
    if (a.conn) return enter(new Room(me(), events, a.conn));
    if (a.why === "full") return home("Мест нет: в игре уже 10 человек.");
    if (a.why === "broker") say("Нет связи с сервером", "Проверь интернет. Пробую ещё раз.");
    else if (a.why === "menu") say("Друг в меню", "Пусть нажмёт у себя «Собрать игру». Я подожду.");
    else if (a.why === "busy") say("Друг уже в другой игре", "Войдём, как только он соберёт свою.");
    else if (a.why === "offline") say("Друг пока не в сети", "Попроси его открыть игру. Я продолжаю искать.");
    else say("Друг не отвечает", "Пусть откроет игру. Если она открыта, подключитесь к одному Wi-Fi.");
    await sleep(3500); if (my !== op) return;
  }
  home("Друг так и не появился. Попробуй позже.");
}
function knock(kind, conn, code, nick) {
  const r = live(), alone = !r || (r.isHost && r.active.length === 1);
  if (kind === "join") { if (!r?.isHost) return refuse(conn, r ? "busy" : "menu"); tell(conn, { t: "yes" }); return r.welcome(conn, code); }
  if (seeking === code) return accept(conn);
  if (!net.friend(code)) return refuse(conn, "no");
  if (r?.isHost && alone && calls.get(code)?.on) return net.code < code ? refuse(conn, "busy") : accept(conn);   // позвали друг друга одновременно: хозяин тот, у кого код меньше
  if (!alone || seeking) return refuse(conn, "busy");
  question("invite", conn, code, nick, `${nick} зовёт в игру`, "Принять", "Не сейчас");
}

// ---------- сбор игроков ----------
const events = {
  change() { if (room?.phase === "lobby" && open("over")) show("lobby"); net.hello(); paint(); if (hooks.fighting()) hooks.board(); },
  start() { drop("busy"); note(); hooks.start(); net.rest(true); }, end() { hooks.end(); net.rest(false); },
  shot: (...a) => hooks.shot(...a), hit: (...a) => hooks.hit(...a), state: (...a) => hooks.state(...a),
  closed() {
    const nick = room?.players.get(room.host)?.nick || "Хозяин";
    if (hooks.fighting()) { hooks.end(); net.rest(false); }
    if (open("over")) { net.hello(); return paint(); }
    home(`${nick} закрыл игру.`);
  },
};
$("bands").append(...Object.entries(BANDS).map(([key, b]) => {
  const btn = document.createElement("button"), dot = document.createElement("i"); btn.type = "button"; btn.dataset.k = key; if (b) dot.style.background = b.css;
  btn.append(dot, b ? b.name : "Обычное"); btn.onclick = () => { band = key; keep("band", key); live()?.set({ band }); paint(); }; return btn;
}));
function paintLobby() {
  const r = room, crew = r.active, mine = r.mine, late = r.phase === "fight" && !mine.in, boss = r.players.get(r.host)?.nick;
  const clash = r.clash(), taken = new Set(crew.filter(p => p !== mine).map(p => p.band));
  $("lobbyText").textContent = `Игроков: ${crew.length}`;
  const people = crew.map(p => ({ key: p.code, on: p.ready, dot: BANDS[p.band]?.css || "transparent", nick: p.nick, sub: [p === mine && "ты", p.code === r.host && p !== mine && "собирает игру", !p.ready && "загружается", clash.includes(p) && "одежда совпадает"].filter(Boolean).join(", ") || "готов", ...pal(p) }));
  const away = !r.isHost ? [] : net.friends.filter(f => !f.wait && !r.here(f.code)).map(({ code, nick }) => {
    const c = calls.get(code), on = net.online(code);
    return { key: code, nick, sub: c?.text || (on ? net.doing(code) === "fight" ? "в бою" : "в сети" : "не в сети"), btn: "Позвать", off: !!c?.on, act: () => ring(code) };
  });
  paintCrew([...people, ...away]);
  for (const b of $("bands").children) { b.setAttribute("aria-pressed", b.dataset.k === band); b.classList.toggle("taken", crew.length > 2 && taken.has(b.dataset.k)); }
  const names = [...new Set(clash.map(p => p.nick))];
  $("lobbyHint").textContent = late ? clash.length ? "Раунд уже идёт. Выбери одежду, которой ни у кого нет, или подожди следующего." : "Раунд уже идёт, сейчас войдёшь."
    : clash.length ? `Одинаковая одежда: ${names.join(", ")}. Выберите разную, иначе игра вас перепутает.`
    : !r.isHost ? `Начнёт ${boss}.` : r.why === "alone" ? "Ждём друзей. Начать можно вдвоём." : r.why === "load" ? "Игроки загружаются." : crew.some(p => !p.ready) ? "Кто не загрузился, войдёт по ходу раунда." : "Все готовы.";
  $("load").hidden = mine.ready; $("begin").hidden = $("qrBox").hidden = !r.isHost; $("begin").disabled = !!r.why;
}
// Кнопка «В друзья» у тех, с кем играем, но ещё не дружим.
function pal(p) {
  const f = net.friend(p.code); if (p.code === net.code || (f && !f.wait)) return {};
  return { btn: f ? "Ждём" : "В друзья", off: !!f, act: () => befriend(p.code) };
}
$("begin").onclick = () => { unlock(); live()?.start(); };
$("share").onclick = share("j", "Заходи в «Дуэль»");

// ---------- итоги ----------
export function finish() {
  const r = room, t = r.table, won = r.win === r.me, duel = t.length === 2, title = $("overText");
  title.textContent = won ? "Победа" : r.win ? duel ? "Поражение" : `Победил ${r.players.get(r.win).nick}` : "Игра прервана"; $("over").dataset.r = won ? "win" : r.win ? "lose" : ""; if (r.win) play(won ? "win" : "lose");
  $("result").hidden = !duel; $("table").hidden = duel;
  if (duel) { const foe = t.find(x => x.p !== r.mine); $("overMe").textContent = r.kills(r.me); $("overFoe").textContent = foe.kills; $("overFoeNick").textContent = foe.p.nick; }
  const cell = (tag, x) => { const c = document.createElement(tag); c.textContent = x; return c; }, line = (tag, ...x) => { const tr = document.createElement("tr"); tr.append(...x.map(v => cell(tag, v))); return tr; };
  $("table").replaceChildren(line("th", "Игрок", "Очки", "Выбыл"), ...t.map(({ p, kills }) => { const tr = line("td", p.nick, kills, p.deaths); if (p === r.mine) tr.className = "mine"; return tr; }));
  show("over"); paint();
}
function paintOver() {
  const r = room; if (!r) return;
  const boss = r.players.get(r.host)?.nick || "Хозяин", few = r.active.length < 2;
  $("overHint").textContent = r.dead ? `${boss} закрыл игру.` : few ? "Остальные вышли." : r.isHost ? r.why === "clash" ? "У двоих одинаковая одежда. Нажми «К игрокам»." : "" : `Следующий раунд начнёт ${boss}.`;
  $("again").hidden = r.dead || !r.isHost; $("again").disabled = !!r.why; $("crewBack").hidden = r.dead || !r.isHost;
  paintMates(r.dead ? [] : r.active.filter(p => p !== r.mine).map(p => ({ key: p.code, on: true, dot: BANDS[p.band]?.css || "transparent", nick: p.nick, sub: net.friend(p.code)?.wait ? "заявка отправлена" : "", ...pal(p) })).filter(x => x.btn));
}
$("again").onclick = () => { unlock(); live()?.start(); };
$("crewBack").onclick = () => live()?.back();

// ---------- запуск ----------
function readLink() {                          // ссылку могли открыть и в уже открытой вкладке
  const q = new URLSearchParams(location.hash.slice(1)), kind = q.has("f") ? "friend" : "join", raw = q.get("f") ?? q.get("j"), code = readCode(raw);
  from = code && code !== net.code ? { kind, code } : null; if (raw && !code) note("Ссылка старая. Попроси новую или код друга."); paint();
}
export function init(h) {
  hooks = h; $("nick").value = kept("nick") || "";
  $("go").onclick = () => {
    if (!named()) return;
    if (!from) return gather(net.friends.filter(f => !f.wait).map(f => f.code));
    if (from.kind === "join") return join(from.code);
    unlock(); const { code } = from; from = null; history.replaceState(null, "", location.pathname + location.search); if (befriend(code)) note("Заявка отправлена."); paint();
  };
  $("edit").onclick = () => { edit = !edit; sure = null; paint(); };
  $("nick").oninput = () => keep("nick", cleanNick($("nick").value));
  $("nick").onchange = () => { net.hello(); paint(); };
  $("tipX").onclick = () => { keep("tip", "1"); $("tip").hidden = true; };
  for (const id of ["exit", "leave", "cancel", "quit"]) $(id).onclick = () => home();
  addEventListener("hashchange", () => { if (open("start") || open("add")) { show("start"); readLink(); } });
  readLink(); net.start();
}
