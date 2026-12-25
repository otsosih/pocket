// Дуэль через камеру: два телефона, распознавание человека в кадре и оружие от первого лица.
// Правила: rules.js (покрыты тестами), оружие: gun.js, оптика: scope.js, подсветка: glow.js, карта: map.js, звук: sound.js.
import { Fighter, HP, WIN, WEAPONS, SHIELD_MS, zoneAt, coverMap, lookAt, isCut, sight, BANDS, BAND_MIN, bandShare } from "./rules.js";
import { Gun } from "./gun.js";
import { unlock, wake, play } from "./sound.js";
import { Fx, FILTERS } from "./fx.js";
import { Scope } from "./scope.js";
import { Glow } from "./glow.js";
import { MiniMap } from "./map.js";
import { Net, readCode, codeOf, cleanNick, tell, refuse } from "./net.js";

const VISION = "./vendor/tasks-vision/", MODEL = "./vendor/efficientdet_lite0.tflite";
const $ = id => document.getElementById(id);
const panels = ["start", "loading", "wait", "over"];
const show = name => { for (const p of panels) $(p).hidden = p !== name; };
const cam = $("cam"), view = $("view"), ctx = view.getContext("2d"), gun = new Gun(), fx = new Fx($("fx"), cam), glow = new Glow(), map = new MiniMap($("map"));
const RED = "#ff4b3e", GREEN = "#7dff9b", CAMERA = { width: { ideal: 1280 }, height: { ideal: 720 } };
// Кратность сменилась: старые рамки уже не на своих местах, начинаем искать заново.
const scope = new Scope(cam, CAMERA, () => {
  G.tracks = []; glow.reset(); gun.scoped = scope.on; cam.style.transform = scope.css > 1.001 ? `scale(${scope.css})` : ""; hud();
});
const weapon = () => WEAPONS[G.gun], freshClips = () => Object.fromEntries(Object.entries(WEAPONS).map(([k, w]) => [k, w.clip]));

const G = {
  phase: "menu",                   // menu → count → fight → over
  nick: "", band: "none", foe: { nick: "Соперник", band: "none", hp: HP, shieldUntil: 0 },
  me: new Fighter(), kills: 0, streak: 0, gun: "pistol", clips: {}, zone: "", reloadUntil: 0, nextShot: 0, trigger: false,
  conn: null, get peer() { return net.peer; }, ready: false, foeReady: false,
  detector: null, detectAt: 0, tracks: [],
  marks: [], hitAt: -1e9, hitKind: "", spread: 0, foeShotAt: -1e9,
};

// ---------- стартовый экран ----------
function paintBands() {
  $("bands").replaceChildren(...Object.entries(BANDS).map(([key, b]) => {
    const btn = document.createElement("button");
    btn.type = "button"; btn.setAttribute("aria-pressed", key === G.band);
    const dot = document.createElement("i"); if (b) dot.style.background = b.css;
    btn.append(dot, b ? b.name : "Обычное"); btn.onclick = () => { G.band = key; keep("band", key); paintBands(); paintMenu(); };
    return btn;
  }));
}
const keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
function note(msg) { $("err").hidden = !msg; $("err").textContent = msg || ""; }
// Мягкий возврат в меню, без перезагрузки: iOS не спросит камеру заново, звук и модель остаются готовыми.
function home(msg) {
  op++; want = held = null; net.hang(); dropGuest("no");
  const c = G.conn; G.conn = null; c?.close(); net.rest(false);
  G.phase = "menu"; G.ready = G.foeReady = G.trigger = false; gun.up = false; scope.off(performance.now()); map.stop(); stopCamera();
  awake?.release?.().catch(() => {}); awake = null;
  $("hud").hidden = true; document.body.classList.remove("dead", "low"); show("start"); note(msg); paintMenu();
}
const fail = home;

// Список друзей. Строки не пересоздаём, иначе палец попадёт по кнопке, которой уже нет.
const rows = new Map(); let edit = false, sure = null, sureT;
function row(code) {
  const li = document.createElement("li"), dot = document.createElement("i"), who = document.createElement("span"), nick = document.createElement("b"), sub = document.createElement("small"), btn = document.createElement("button");
  who.append(nick, sub); li.append(dot, who, btn); btn.type = "button";
  btn.onclick = () => {
    if (!edit) return seek(code, true);
    clearTimeout(sureT);
    if (sure === code) { sure = null; net.remove(code); if (!net.friends.length) edit = false; }
    else { sure = code; sureT = setTimeout(() => { sure = null; paintMenu(); }, 4000); }
    paintMenu();
  };
  return { li, paint(f) {
    const on = net.online(code); li.className = on ? "on" : ""; nick.textContent = f.nick; sub.textContent = on ? "в сети" : "не в сети";
    btn.textContent = !edit ? "Позвать" : sure === code ? "Точно убрать?" : "Убрать"; btn.setAttribute("aria-label", `${btn.textContent}: ${f.nick}`);
  } };
}
let had = null;
function paintMenu() {
  const list = net.friends, has = list.length > 0, el = $("start");
  for (const [code, r] of rows) if (!net.friend(code)) { r.li.remove(); rows.delete(code); }
  for (const f of list) { let r = rows.get(f.code); if (!r) { rows.set(f.code, r = row(f.code)); $("pals").append(r.li); } r.paint(f); }
  $("friends").hidden = !has || !!room; $("edit").textContent = edit ? "Готово" : "Изменить";
  if (had !== has) { had = has; $("me").open = !has; }          // друзья есть: они главные, настройки свёрнуты
  el.classList.toggle("has", has && !room);
  $("meText").textContent = `${cleanNick($("nick").value) || "Без ника"}, ${(BANDS[G.band]?.name || "Обычная одежда").toLowerCase()}`;
  $("lead").textContent = room ? `${net.friend(room)?.nick || "Друг"} вызвал тебя на дуэль.` : "Два телефона, один двор. Поймай друга в прицел раньше, чем он тебя.";
  $("go").textContent = room ? "Принять вызов" : has ? "Показать мой код" : "Вызвать друга"; $("go").className = has && !room ? "alt" : "main";
  $("codeForm").hidden = !!room; $("netErr").hidden = net.state !== "off";
  // Ссылка всегда открывается в Safari, а у приложения с экрана «Домой» своя память. Поэтому показываем ему код.
  const web = /iP(hone|ad|od)/.test(navigator.userAgent) && !navigator.standalone && !matchMedia("(display-mode: standalone)").matches;
  let shut; try { shut = localStorage.getItem("tip"); } catch {}
  $("tip").hidden = !web || (!room && !!shut); $("tipX").hidden = !!room;
  $("tipText").textContent = room ? `Игра уже на экране «Домой»? Введи там код ${pretty(room)}` : "Установи: Поделиться → На экран «Домой»";
}

// ---------- камера, пистолет, распознавание ----------
async function startCamera() {
  if (cam.srcObject) return;
  cam.srcObject = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, ...CAMERA }, audio: false,
  });
  await cam.play(); scope.attach();
}
function stopCamera() { cam.srcObject?.getTracks().forEach(t => t.stop()); cam.srcObject = null; }

// Грузим один раз и заранее, пока друг сканирует код.
let assets;
const loadAssets = () => assets ||= Promise.all([gun.load(p => bar("gun", p)), loadDetector()]).catch(e => { assets = null; throw e; });
const part = { gun: 0, model: 0 };
function bar(k, p) { part[k] = p; $("loadBar").style.width = (part.gun * 25 + part.model * 75) + "%"; }
async function loadDetector() {
  const v = await import(VISION + "vision_bundle.mjs"); bar("model", 0.1);
  const files = await v.FilesetResolver.forVisionTasks(VISION + "wasm"); bar("model", 0.3);
  const r = await fetch(MODEL); if (!r.ok) throw new Error("model " + r.status);
  const buf = new Uint8Array(await r.arrayBuffer()); bar("model", 0.6);
  G.detector = await v.ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: buf }, runningMode: "VIDEO", scoreThreshold: 0.42, maxResults: 6, categoryAllowlist: ["person"],
  });
  bar("model", 0.85); await glow.load(v, files); bar("model", 1);
}

let awake;
async function keepAwake() { try { awake = await navigator.wakeLock?.request("screen"); } catch {} }
addEventListener("visibilitychange", () => {
  G.trigger = false;
  if (document.hidden) return;
  if (awake) keepAwake();
  wake(); if (cam.srcObject) cam.play().catch(() => {});
});

const samp = document.createElement("canvas"); samp.width = samp.height = 20;
const sctx = samp.getContext("2d", { willReadFrequently: true });
function isFoe(b) {                            // на человеке та одежда, которую выбрал соперник?
  const band = BANDS[G.foe.band]; if (!band) return true;
  const x = Math.max(0, b.x + b.w * 0.2), y = Math.max(0, b.y + b.h * 0.2);
  const w = Math.min(cam.videoWidth - x, b.w * 0.6), h = Math.min(cam.videoHeight - y, b.h * 0.5);
  if (w <= 0 || h <= 0) return false;
  sctx.drawImage(cam, x, y, w, h, 0, 0, 20, 20);
  return bandShare(sctx.getImageData(0, 0, 20, 20).data, band) >= BAND_MIN;
}
const look = document.createElement("canvas"); look.width = look.height = 320;
const lctx = look.getContext("2d"); let step = 0, every = 50, gap = 50;
// Целиком соперник виден не в каждой области, а раз в 4–6 шагов. На медленном или горячем телефоне шаги реже, и помним дольше.
const keepFor = () => Math.max(600, Math.min(1500, gap * 7));
function detect(now) {                         // до 20 раз в секунду, на медленном телефоне реже
  // В прицеле видно только середину кадра: её и считаем всем кадром, края не ищем.
  const vw = cam.videoWidth, vh = cam.videoHeight, W = vw / scope.css, H = vh / scope.css, ox = (vw - W) / 2, oy = (vh - H) / 2;
  if (cam.readyState < 2 || !vw || now - G.detectAt < every || scope.dark(now) > 0.5) return;
  gap += (Math.min(400, now - G.detectAt) - gap) * 0.2; G.detectAt = now; const v = lookAt(W, H, step++), t0 = performance.now(); let found;
  try { lctx.drawImage(cam, ox + v.x, oy + v.y, v.w, v.h, 0, 0, 320, 320); found = G.detector.detectForVideo(look, now).detections; } catch { return; }
  every = Math.min(140, Math.max(50, (performance.now() - t0) * 2));
  const kx = v.w / 320, ky = v.h / 320, inner = b => ({ x: b.x - ox, y: b.y - oy, w: b.w, h: b.h });
  for (const { boundingBox: q } of found) {
    const b = { x: ox + v.x + q.originX * kx, y: oy + v.y + q.originY * ky, w: q.width * kx, h: q.height * ky };
    if (isCut(inner(b), v, W, H)) continue;
    // Та же фигура, что и в прошлый раз? Тогда рамка едет плавно, а не прыгает.
    const old = G.tracks.find(t => t.at !== now && Math.hypot(t.x + t.w / 2 - b.x - b.w / 2, t.y + t.h / 2 - b.y - b.h / 2) < 0.6 * Math.max(t.w, b.w));
    const t = old || { ...b, seenFoe: -1e9 };
    if (old) for (const k of ["x", "y", "w", "h"]) t[k] += (b[k] - t[k]) * 0.6; else G.tracks.push(t);
    t.at = now; t.miss = 0; if (isFoe(b)) t.seenFoe = now;
  }
  // Был целиком в этой области и достаточно крупный, но не нашёлся: два таких промаха, и рамку убираем.
  for (const t of G.tracks) if (t.at !== now && !isCut(inner(t), v, W, H) && t.h > v.h * 0.15) t.miss++;
  G.tracks = G.tracks.filter(t => t.miss < 2 && now - t.at < keepFor());
}
// Соперник в кадре. Одежда может на миг выпасть из кадра, поэтому помним её недолго (keepFor).
// Подходящих несколько (без яркой одежды это и прохожие)? Берём того, кто ближе к прицелу.
function foe(now) {
  const far = t => Math.hypot(t.x + t.w / 2 - cam.videoWidth / 2, (t.y + t.h / 2 - cam.videoHeight / 2) / 2);
  return G.tracks.filter(t => now - t.seenFoe < keepFor()).reduce((a, b) => a && far(a) <= far(b) ? a : b, null);
}
const toScreen = () => coverMap(cam.videoWidth || innerWidth, cam.videoHeight || innerHeight, innerWidth, innerHeight, scope.css);
// Куда попадёт выстрел со сдвигом dx, dy от прицела (пиксели экрана). Сначала спрашиваем силуэт, без него рамку.
function zone(t, dx = 0, dy = 0) {
  const s = toScreen()({ x: 0, y: 0, w: 1, h: 1 }).w, x = cam.videoWidth / 2 + dx / s, y = cam.videoHeight / 2 + dy / s;
  const z = glow.hit(x, y, t, (scope.on ? 3 : 10) / s);
  return z === undefined ? zoneAt(t, x, y) : z;
}

// ---------- связь ----------
const roomLink = code => location.origin + location.pathname + "#j=" + code, pretty = c => c.slice(0, 3) + " " + c.slice(3);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const net = new Net({ nick: () => cleanNick($("nick").value) || "Игрок", change: () => { paintMenu(); paintPal(); }, knock });
let op = 0;                                    // номер последнего действия: всё, что ждало по старому, бросаем
let want = null, held = null;                  // кого пускаем без вопросов ("*" — любого с кодом) и встречный вызов про запас
let guest = null;                              // { conn, code, nick, t } — вызов друга на экране
let room = null;                               // код из ссылки, по которой открыли страницу
const send = m => { try { G.conn?.send(m); } catch {} };
const sendState = () => send({ t: "st", hp: G.me.hp, deaths: G.me.deaths });

async function prepare() {                     // общее начало для обоих: всё, что требует нажатия
  G.nick = $("nick").value.trim().slice(0, 14) || "Игрок";
  try { localStorage.setItem("nick", $("nick").value.trim()); } catch {}
  $("err").hidden = true; unlock(); keepAwake();
  if (!window.Peer) { fail("Нет связи. Проверь интернет и обнови страницу."); return false; }
  G.map = $("gps").checked; if (G.map) map.start();            // айфон спрашивает про компас только из нажатия
  try { await startCamera(); } catch { fail("Нет доступа к камере. Разреши её: Настройки → Приложения → Safari → Камера."); return false; }
  loadAssets().catch(() => {});
  const c = G.conn; G.conn = null; c?.close();
  return true;
}
let prep;                                      // два быстрых нажатия не должны открыть камеру дважды
async function begin() {
  const my = ++op, ok = await (prep ||= prepare().finally(() => { prep = null; }));
  if (my !== op) { if (!$("start").hidden) stopCamera(); return 0; }
  return ok ? my : 0;
}
const say = (title, hint) => { $("waitText").textContent = title; $("waitHint").textContent = hint; };
const canShare = on => { $("share").hidden = !on || !navigator.share; };
$("share").onclick = () => navigator.share({ title: "Дуэль", url: roomLink(net.code) }).catch(() => {});
async function host() {
  if (!await begin()) return;
  if (guest) return accept(takeGuest());
  want = "*"; show("wait"); say("Пусть друг наведёт камеру на код", "Ещё можно отправить ссылку. Бой начнётся, когда друг подключится.");
  const qr = qrcode(0, "M"); qr.addData(roomLink(net.code)); qr.make();
  $("qr").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true }); $("myCode").textContent = pretty(net.code);
  $("qr").hidden = $("codeLine").hidden = false; canShare(true);
}
// Зовём сами: друга из списка или того, чей код ввели или открыли по ссылке. Если его пока нет, пробуем снова.
async function seek(code, pal) {
  const my = await begin(); if (!my) return;
  if (guest?.code === code) return accept(takeGuest());
  const nick = net.friend(code)?.nick || "Друг", until = Date.now() + 300000;
  want = code; $("qr").hidden = $("codeLine").hidden = true; canShare(false);
  show("wait"); say(pal ? "Зовём на дуэль" : "Подключаюсь к другу", "Обычно это пара секунд.");
  while (Date.now() < until) {
    const r = await net.call(code, () => { if (pal) say(`${nick} видит твой вызов`, "Ждём ответа."); });
    if (my !== op) return void r.conn?.close();
    if (r.conn) { op++; want = null; return bind(r.conn); }
    if (held?.open) return accept(held);
    held = null;
    const stop = { busy: `${nick} уже в бою. Позови чуть позже.`, no: `${nick} сейчас не может.`, silent: `${nick} не отвечает.`, gone: "Друг вышел из игры." }[r.why];
    if (stop) return fail(stop);
    if (r.why === "broker") say("Нет связи с сервером", "Проверь интернет. Пробую ещё раз.");
    else if (r.why === "menu") say("Друг в меню", "Пусть откроет на своём телефоне экран с кодом.");
    else if (r.why === "deaf") say(`${nick} не отвечает`, "Пусть откроет игру. Если она открыта, подключитесь к одному Wi-Fi.");
    else if (pal) { say(`${nick} не в сети`, "Вызов придёт, как только друг откроет игру. Ещё можно отправить ссылку."); want = "*"; canShare(true); }
    else say("Друг пока не в сети", "Проверь код и попроси друга открыть игру. Я продолжаю искать.");
    await sleep(3500); if (my !== op) return;
  }
  fail("Друг так и не появился. Попробуй позже.");
}
function accept(conn) { op++; want = held = null; net.hang(); tell(conn, { t: "yes" }); bind(conn); }

// К нам постучались с вызовом. Решаем, пустить сразу, спросить или отказать.
function knock(conn, code, nick) {
  if (G.conn && codeOf(G.conn.peer) === code) G.conn.close();   // тот же телефон пришёл заново, прежняя связь мертва
  if (G.conn?.open) return refuse(conn, "busy");
  if (want === "*" || want === code) {
    // Позвали друг друга одновременно: главным считаем вызов того, у кого код меньше.
    if (net.out?.code === code && net.code < code) { held = conn; return; }
    return accept(conn);
  }
  if (!net.friend(code)) return refuse(conn, "menu");
  if (want || guest) return refuse(conn, "busy");
  const g = guest = { conn, code, nick, t: setTimeout(() => { dropGuest("silent"); note(`Пропущенный вызов: ${nick}.`); }, 50000) };
  conn.on("close", () => { if (guest !== g) return; dropGuest(); if (!$("wait").hidden) fail(`${nick} уже не ждёт.`); else note(`Вызов отменён: ${nick}.`); });
  $("askText").textContent = `${nick} зовёт на дуэль`; $("ask").hidden = false; $("yes").focus({ preventScroll: true }); play("go");
}
function takeGuest() { const g = guest; guest = null; $("ask").hidden = true; clearTimeout(g?.t); return g?.conn; }
function dropGuest(why) { const c = takeGuest(); if (c && why) refuse(c, why); }
$("no").onclick = () => dropGuest("no");
$("yes").onclick = async () => {               // камеру и звук iOS даёт только после нажатия
  const g = guest; if (!g) return;
  clearTimeout(g.t); tell(g.conn, { t: "soon" }); $("ask").hidden = true;
  $("qr").hidden = $("codeLine").hidden = true; canShare(false); show("wait"); say("Включаем камеру", "Если телефон спросит, разреши.");
  if (await begin() && guest === g) accept(takeGuest());
};

// ---------- дружба: записываем, только когда согласны оба ----------
const wish = { me: false, foe: false, done: false };
function paintPal() {
  const code = codeOf(G.conn?.peer), nick = G.foe.nick, live = !!G.conn?.open, known = !!code && !!net.friend(code);
  $("pal").hidden = !code || (known ? !wish.done : !live);
  $("palText").textContent = known ? `${nick} теперь в друзьях` : wish.foe ? `${nick} хочет в друзья` : wish.me ? `Ждём, когда ${nick} согласится` : "";
  $("palBtn").hidden = known || wish.me; $("palBtn").textContent = wish.foe ? "Принять" : "Добавить в друзья";
}
function befriend(mine) {
  const code = codeOf(G.conn?.peer); if (!code) return;
  if (mine) { wish.me = true; net.asked.set(code, G.foe.nick); send({ t: "friend" }); }
  else { wish.foe = true; if (net.friend(code) && !wish.me) { wish.me = true; send({ t: "friend" }); } }
  if (wish.me && wish.foe && !net.friend(code)) { wish.done = true; net.add(code, G.foe.nick); }
  paintPal();
}
$("palBtn").onclick = () => befriend(true);

function bind(conn) {
  G.conn = conn; G.phase = "menu"; G.ready = G.foeReady = false; wish.me = wish.foe = wish.done = false; net.rest(true); dropGuest("busy"); note();
  G.foe.nick = "Соперник"; G.foe.band = "none";
  if (room) { room = null; history.replaceState(null, "", location.pathname + location.search); }
  const start = async () => {
    send({ t: "hello", nick: G.nick, band: G.band });
    show("loading"); $("loadText").textContent = "Заряжаем оружие";
    try { await loadAssets(); } catch { if (G.conn === conn) fail("Игра не загрузилась. Проверь интернет и обнови страницу."); return; }
    if (G.conn !== conn) return;
    $("loadText").textContent = "Готово. Ждём, пока загрузится друг"; ready();
  };
  if (conn.open) start(); else conn.on("open", start);
  conn.on("data", m => { if (G.conn === conn) onData(m); });
  conn.on("close", () => {
    if (G.conn !== conn) return;
    if (G.phase === "menu") return fail("Друг вышел. Позови его ещё раз.");
    if (G.phase === "count" || G.phase === "fight") endGame("Друг вышел", "");
    else if (G.phase === "over") $("overHint").textContent = "Друг вышел из игры.";
    $("again").hidden = true; paintPal(); net.rest(false);
  });
}
function onData(m) {
  if (!m || typeof m !== "object") return;
  const now = performance.now();
  if (m.t === "hello") {
    G.foe.nick = cleanNick(m.nick) || "Соперник"; G.foe.band = Object.hasOwn(BANDS, m.band) ? m.band : "none";
  } else if (m.t === "ready") {
    G.foeReady = true; tryStart();
    if (G.phase === "over" && !G.ready) $("overHint").textContent = `${G.foe.nick} хочет ещё раз`;
  } else if (m.t === "friend") befriend(false);
  else if (m.t === "shot") { if (G.phase === "fight") { G.foeShotAt = now; play(m.gun === "sniper" ? "farS" : "far"); } }
  else if (m.t === "hit") {                    // соперник заявляет попадание в меня, урон считаю я сам
    if (G.phase !== "fight") return;
    const r = G.me.takeHit(m.zone, now, m.gun); if (r !== "miss") hurt(r === "kill");
    sendState();
    if (G.me.deaths >= WIN) endGame("Поражение", "lose");
  } else if (m.t === "st") {
    if (G.phase !== "fight") return;
    const hp = Math.max(0, Math.min(HP, +m.hp || 0)), dmg = G.foe.hp - hp; G.foe.hp = hp;
    if ((+m.deaths || 0) > G.kills) {
      G.kills = +m.deaths; G.streak++; hitMark("kill", dmg, now);
      banner(G.streak > 1 ? `${G.streak} подряд!` : "Готов!", `${G.foe.nick} вернётся через 5 с`);
    } else if (dmg > 0) hitMark(G.zone === "head" ? "head" : "hit", dmg, now);
    else if (dmg < 0) G.foe.shieldUntil = now + SHIELD_MS;      // ожил, две секунды неуязвим
    hud(); if (G.kills >= WIN) endGame("Победа", "win");
  }
}

// ---------- раунд ----------
function ready() { G.ready = true; send({ t: "ready" }); tryStart(); }
function tryStart() {
  if (!G.ready || !G.foeReady) return;
  G.ready = G.foeReady = false; G.phase = "count";
  G.me.reset(performance.now()); G.kills = G.streak = 0; G.clips = freshClips(); G.reloadUntil = 0; G.trigger = false;
  G.foe.hp = HP; G.foe.shieldUntil = 0; G.tracks = []; G.marks = []; map.clear(); glow.reset(); scope.off(performance.now());
  document.body.classList.remove("dead", "low"); gun.reset(); gun.up = true; gun.raise = 0;
  show(null); $("hud").hidden = false; fit(); hud(); cancelAnimationFrame(raf); loop();
  let n = 3;
  (function tick() {
    if (G.phase !== "count") return;
    if (n) { play("tick"); banner(String(n--), `Против тебя ${G.foe.nick}. До ${WIN} побед`, 1000); return void setTimeout(tick, 900); }
    G.phase = "fight"; G.me.shieldUntil = 0; play("go"); banner("Огонь!", "");
  })();
}
function endGame(title, snd) {
  G.phase = "over"; G.ready = false; gun.up = false; scope.off(performance.now()); document.body.classList.remove("dead", "low");
  $("hud").hidden = true; if (snd) play(snd);
  $("over").dataset.r = snd; $("overText").textContent = title;
  $("overMe").textContent = G.kills; $("overFoe").textContent = G.me.deaths; $("overFoeNick").textContent = G.foe.nick;
  $("overHint").textContent = ""; $("again").hidden = !G.conn?.open; $("again").disabled = false;
  paintPal(); show("over");
}

// ---------- стрельба ----------
function fire(now) {
  const w = weapon(), sniper = G.gun === "sniper";
  if (G.phase !== "fight" || !G.me.alive || now < G.nextShot || G.reloadUntil || scope.dark(now) > 0.6) return;
  if (!G.clips[G.gun]) { play("empty"); return reload(); }
  G.nextShot = now + w.fireMs; G.clips[G.gun]--; G.spread = 1; gun.empty = !G.clips[G.gun]; scope.kick = 1;
  gun.fire(now, innerWidth, innerHeight); play(sniper ? "shotS" : "shot"); if (sniper) play("bolt"); send({ t: "shot", gun: G.gun }); hud();
  const t = foe(now), off = scope.on ? 0 : w.hip * Math.min(innerWidth, innerHeight) * Math.sqrt(Math.random()), a = Math.random() * 7;
  G.zone = t && zone(t, Math.cos(a) * off, Math.sin(a) * off);
  if (G.zone) send({ t: "hit", zone: G.zone, gun: G.gun });    // урон и отметку покажет ответ соперника
}
// Конец перезарядки проверяем в кадре, а не таймером: таймер опаздывает, и зажатый «Огонь» запускал её заново.
function loaded(now) {
  if (!G.reloadUntil || now < G.reloadUntil) return;
  G.clips[G.gun] = weapon().clip; G.reloadUntil = 0; gun.empty = false; hud();
}
function reload() {
  const now = performance.now(), ms = weapon().reloadMs;
  if (G.phase !== "fight" || !G.me.alive || G.clips[G.gun] === weapon().clip || G.reloadUntil) return;
  scope.off(now); G.reloadUntil = now + ms; gun.reload(now, ms); play(G.gun === "sniper" ? "reloadS" : "reload"); hud();
}
function swap() {
  if (G.phase !== "fight" || !G.me.alive) return;
  const now = performance.now(); scope.off(now); G.gun = G.gun === "pistol" ? "sniper" : "pistol";
  gun.use(G.gun); gun.empty = !G.clips[G.gun]; G.reloadUntil = 0; G.nextShot = now + 450; play("swap"); hud();
}
function hurt(dead) {
  play(dead ? "dead" : "hurt"); G.streak = 0;
  const el = $("hurt"); el.style.transition = "none"; el.style.opacity = 1; el.offsetWidth; el.style.transition = ""; el.style.opacity = 0;
  if (dead) { gun.up = false; G.trigger = false; G.reloadUntil = 0; scope.off(performance.now()); }
  document.body.classList.toggle("dead", dead); hud();
}
function hitMark(kind, dmg, now) {
  play(kind); G.hitAt = now; G.hitKind = kind;
  G.marks.push({ text: kind === "head" ? `В голову −${dmg}` : `−${dmg}`, kind, at: now, dx: (Math.random() - 0.5) * 30 });
}

// ---------- отрисовка ----------
let raf = 0, back = 0;
function fit() {
  const d = Math.min(devicePixelRatio || 1, 2.5);
  view.width = innerWidth * d; view.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener("resize", fit);

function loop() {
  if (G.phase !== "count" && G.phase !== "fight") { fx.hide(); return ctx.clearRect(0, 0, innerWidth, innerHeight); }
  raf = requestAnimationFrame(loop);
  const now = performance.now(), W = innerWidth, H = innerHeight;
  scope.tick(now); fx.draw(W, H, now, scope.css); detect(now);
  if (G.me.tick(now)) {
    document.body.classList.remove("dead"); gun.up = true; gun.reset(); G.clips = freshClips(); G.reloadUntil = 0;
    banner("Снова в бою", ""); sendState(); hud();
  } else if (!G.me.alive) {
    const s = Math.ceil((G.me.deadUntil - now) / 1000); if (s !== back) { back = s; banner(String(s), `${G.foe.nick} тебя достал`, 1100); }
  }
  loaded(now); if (G.trigger) fire(now);

  ctx.clearRect(0, 0, W, H);
  const t = foe(now), to = toScreen(), aim = !!t && G.foe.hp > 0 && !!zone(t), hot = aim ? RED : GREEN;
  if (t) {
    const c = G.foe.hp <= 0 ? "#b9b4ad" : now < G.foe.shieldUntil ? "#8fd0ff" : RED;
    glow.update(cam, t, now); glow.draw(ctx, t, to, now, c, aim ? 1 : 0.65); target(to(t), now, c);
    if (G.map && G.foe.hp > 0 && now - t.at < 150) { const s = sight(t, cam.videoWidth, cam.videoHeight, scope.native); map.seen(s.deg, s.m, now); }
  } else glow.update(cam, null, now);
  gun.draw(ctx, W, H, now); scope.draw(ctx, W, H, now, hot);
  if (G.me.alive && !scope.on && !scope.next) crosshair(W / 2, H / 2, aim, now);
  hitCross(W / 2, H / 2, now); marks(W / 2, H / 2, now);
  if (G.map) { map.draw(now); if (map.status !== $("mapNote").textContent) $("mapNote").textContent = map.status; }
}

// Ник и здоровье над головой. Без плашек и рамок: самого человека подсвечивает glow.js.
function target(b, now, c) {
  if (b.y < 92) return drawFoeShot(b, now);     // над головой нет места, а ник и здоровье есть на табло
  const dead = G.foe.hp <= 0, shield = now < G.foe.shieldUntil, text = dead ? `${G.foe.nick} выбыл` : shield ? `${G.foe.nick} под щитом` : G.foe.nick;
  ctx.font = "700 15px Tektur, system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
  const w = Math.max(56, ctx.measureText(text).width), x = Math.max(w / 2 + 10, Math.min(innerWidth - w / 2 - 10, b.x + b.w / 2)), y = b.y - 14;
  ctx.strokeStyle = "#000a"; ctx.lineWidth = 4; ctx.strokeText(text, x, y); ctx.fillStyle = "#fff"; ctx.fillText(text, x, y);
  if (!dead) { ctx.fillStyle = "#0008"; ctx.fillRect(x - 29, y + 5, 58, 6); ctx.fillStyle = c; ctx.fillRect(x - 28, y + 6, 56 * G.foe.hp / HP, 4); }
  drawFoeShot(b, now);
}
// Соперник выстрелил: вспышка у него и трассер мимо нас.
function drawFoeShot(b, now) {
  const k = 1 - (now - G.foeShotAt) / 160;
  if (k > 0) {
    const fx = b.x + b.w / 2, fy = b.y + b.h * 0.36, r = 18 + b.w * 0.35 * k;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, r); g.addColorStop(0, `rgba(255,240,200,${k})`); g.addColorStop(0.4, `rgba(255,140,50,${0.6 * k})`); g.addColorStop(1, "rgba(255,90,0,0)");
    ctx.fillStyle = g; ctx.fillRect(fx - r, fy - r, r * 2, r * 2);
    ctx.strokeStyle = `rgba(255,210,140,${k})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + (fx < innerWidth / 2 ? 1 : -1) * innerWidth * 0.5, innerHeight * 1.05); ctx.stroke();
    ctx.restore();
  }
}

// Точка в центре и четыре риски, которые расходятся от выстрела. На сопернике всё краснеет.
function crosshair(x, y, on, now) {
  G.spread *= 0.86;
  const gap = (on ? 9 : 13) + G.spread * 16, len = 10, draw = (w, c) => {
    ctx.strokeStyle = ctx.fillStyle = c; ctx.lineWidth = w; ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * gap, y + dy * gap); ctx.lineTo(x + dx * (gap + len), y + dy * (gap + len)); }
    ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, w * 1.1, 0, 7); ctx.fill();
  };
  ctx.lineCap = "round"; draw(5, "#000a"); draw(2.6, on ? RED : GREEN);
}
function hitCross(x, y, now) {                 // крестик: попал
  const k = 1 - (now - G.hitAt) / 260; if (k <= 0) return;
  const a = 9 + (1 - k) * 5, b = a + (G.hitKind === "hit" ? 9 : 14);
  ctx.lineCap = "round"; ctx.beginPath(); for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { ctx.moveTo(x + a * sx, y + a * sy); ctx.lineTo(x + b * sx, y + b * sy); }
  ctx.globalAlpha = k; ctx.strokeStyle = "#000a"; ctx.lineWidth = 7; ctx.stroke();
  ctx.strokeStyle = { hit: "#fff", head: "#ffd23f", kill: RED }[G.hitKind]; ctx.lineWidth = 4; ctx.stroke(); ctx.globalAlpha = 1;
}
function marks(x, y, now) {
  G.marks = G.marks.filter(m => now - m.at < 800);
  for (const m of G.marks) {
    const k = (now - m.at) / 800; ctx.globalAlpha = Math.min(1, 2 * (1 - k));
    ctx.font = `800 ${m.kind === "hit" ? 24 : 30}px Tektur, system-ui`; ctx.textAlign = "center"; ctx.lineJoin = "round";
    const tx = x + 74 + m.dx, ty = y - 34 - k * 46;
    ctx.strokeStyle = "#000b"; ctx.lineWidth = 5; ctx.strokeText(m.text, tx, ty);
    ctx.fillStyle = { hit: "#fff", head: "#ffd23f", kill: RED }[m.kind]; ctx.fillText(m.text, tx, ty); ctx.globalAlpha = 1;
  }
}

// ---------- табло ----------
function cells(el, hp) { [...el.children].forEach((c, i) => c.classList.toggle("off", hp <= i * 25)); el.setAttribute("aria-label", `Здоровье ${hp}`); }
function hud() {
  $("meNick").textContent = G.nick; $("foeNick").textContent = G.foe.nick; $("meScore").textContent = G.kills; $("foeScore").textContent = G.me.deaths;
  cells($("meHp"), G.me.hp); cells($("foeHp"), G.foe.hp);
  document.body.classList.toggle("low", G.me.hp > 0 && G.me.hp <= 25);
  const n = G.clips[G.gun], sniper = G.gun === "sniper", z = scope.target;
  $("ammo").textContent = G.reloadUntil ? "…" : n; $("reload").classList.toggle("warn", n <= weapon().clip / 4 && !G.reloadUntil);
  $("swap").dataset.gun = G.gun; $("zoom").hidden = !sniper; $("zoom").textContent = z > 1 ? z + "×" : "Прицел"; $("zoom").classList.toggle("set", z > 1);
  document.body.classList.toggle("scoped", scope.on); $("mapBox").hidden = !G.map;
}
let bannerT;
function banner(big, small, ms = 1300) {
  const b = document.createElement("b"), s = document.createElement("small"); b.textContent = big; s.textContent = small;
  $("big").replaceChildren(b, s); clearTimeout(bannerT); bannerT = setTimeout(() => $("big").replaceChildren(), ms);
}

// ---------- кнопки ----------
const hold = (el, down, up) => {
  el.addEventListener("pointerdown", e => { e.preventDefault(); el.classList.add("on"); down(); });
  for (const t of ["pointerup", "pointercancel", "pointerleave"]) el.addEventListener(t, () => { el.classList.remove("on"); up?.(); });
};
hold($("fire"), () => { G.trigger = true; fire(performance.now()); }, () => { G.trigger = false; });
hold($("reload"), reload);
hold($("swap"), swap);
hold($("zoom"), () => { if (G.phase === "fight" && G.me.alive && !G.reloadUntil) { play("scope"); scope.cycle(performance.now()); hud(); } });
for (const id of ["exit", "leave", "cancel", "stop"]) $(id).onclick = () => home();
let lookT;
$("look").onclick = () => {                    // фильтр у каждого свой, телефон его запоминает
  const keys = Object.keys(FILTERS), k = keys[(keys.indexOf(fx.mode) + 1) % keys.length]; fx.set(k);
  try { localStorage.setItem("look", k); } catch {}
  $("lookName").textContent = FILTERS[fx.mode]; clearTimeout(lookT); lookT = setTimeout(() => { $("lookName").textContent = ""; }, 1500);
};
$("again").onclick = () => { unlock(); $("again").disabled = true; $("overHint").textContent = `Ждём, когда ${G.foe.nick} нажмёт «Реванш»`; ready(); };
for (const t of ["gesturestart", "contextmenu"]) addEventListener(t, e => e.preventDefault());

if (new URLSearchParams(location.search).has("test")) window.__LT = { G, gun, fx, scope, glow, map, foe, zone, net };   // только для проверок
let saved; try { $("nick").value = localStorage.getItem("nick") || ""; saved = localStorage.getItem("look"); const b = localStorage.getItem("band"); if (Object.hasOwn(BANDS, b ?? "")) G.band = b; } catch {}
fx.set(Object.hasOwn(FILTERS, saved ?? "") ? saved : "pubg");
function readRoom() {                          // ссылку могли открыть и в уже открытой вкладке
  const raw = new URLSearchParams(location.hash.slice(1)).get("j"), code = readCode(raw);
  room = code && code !== net.code ? code : null; if (raw && !code) note("Ссылка старая. Попроси новую или введи код друга.");
  paintMenu();
}
addEventListener("hashchange", () => { if (!$("start").hidden) readRoom(); });
$("go").onclick = () => room ? seek(room) : host();
$("codeForm").onsubmit = e => {
  e.preventDefault(); const code = readCode($("code").value);
  if (!code || code === net.code) return note(code ? "Это твой код. Нужен код друга." : "В коде 7 букв и цифр. Проверь, всё ли верно.");
  $("code").blur(); $("code").value = ""; seek(code, !!net.friend(code));
};
$("edit").onclick = () => { edit = !edit; sure = null; paintMenu(); };
$("nick").onchange = () => { keep("nick", cleanNick($("nick").value)); paintMenu(); };
$("tipX").onclick = () => { keep("tip", "1"); $("tip").hidden = true; };
paintBands(); readRoom(); net.start();
