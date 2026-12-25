// Бой: камера, распознавание соперников, стрельба, отрисовка и табло. Меню и сбор игроков в lobby.js, раунд в room.js,
// правила в rules.js, оружие в gun.js, оптика в scope.js, распознавание в eye.js, звук в sound.js.
import { Fighter, HP, WIN, WEAPONS, SHIELD_MS, zoneAt, coverMap, lookAt, isCut, whoIs, BANDS } from "./rules.js";
import { Gun } from "./gun.js";
import { wake, play } from "./sound.js";
import { Scope } from "./scope.js";
import { Eye } from "./eye.js";
import { init, room, net, show, finish } from "./lobby.js";

const $ = id => document.getElementById(id);
const cam = $("cam"), view = $("view"), ctx = view.getContext("2d"), gun = new Gun(), eye = new Eye();
const RED = "#ff4b3e", GREEN = "#7dff9b", CAMERA = { width: { ideal: 1280 }, height: { ideal: 720 } };
// Кратность сменилась: старые рамки уже не на своих местах, начинаем искать заново.
const scope = new Scope(cam, CAMERA, () => {
  G.tracks = []; G.view++; gun.scoped = scope.on; cam.style.transform = scope.css > 1.001 ? `scale(${scope.css})` : ""; hud();
});
const weapon = () => WEAPONS[G.gun], freshClips = () => Object.fromEntries(Object.entries(WEAPONS).map(([k, w]) => [k, w.clip]));

const G = {
  phase: "menu",                   // menu → count → fight → over
  me: new Fighter(), by: {}, killer: "", streak: 0, gun: "pistol", clips: {}, reloadUntil: 0, nextShot: 0, trigger: false,
  detectAt: 0, tracks: [], view: 0,
  busy: [], marks: [], hitAt: -1e9, hitKind: "", spread: 0,
};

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
const loadAssets = () => assets ||= Promise.all([gun.load(p => bar("gun", p)), eye.load(p => bar("model", p))]).catch(e => { assets = null; throw e; });
const part = { gun: 0, model: 0 };
function bar(k, p) { part[k] = p; $("loadBar").style.width = (part.gun * 25 + part.model * 75) + "%"; }

let awake;
async function keepAwake() { try { awake = await navigator.wakeLock?.request("screen"); } catch {} }
addEventListener("visibilitychange", () => {
  G.trigger = false;
  if (document.hidden) return;
  if (awake) keepAwake();
  wake(); if (cam.srcObject) cam.play().catch(() => {});
});

// Кто из соперников в этой рамке? Смотрим на цвет одежды на груди. Соперник один и без яркой одежды: значит, он.
const samp = document.createElement("canvas"); samp.width = samp.height = 20;
const sctx = samp.getContext("2d", { willReadFrequently: true });
function who(b) {
  const foes = room.rivals; if (foes.every(p => !BANDS[p.band])) return foes[0] || null;
  const x = Math.max(0, b.x + b.w * 0.3), y = Math.max(0, b.y + b.h * 0.18), w = Math.min(cam.videoWidth - x, b.w * 0.4), h = Math.min(cam.videoHeight - y, b.h * 0.3);
  if (w <= 0 || h <= 0) return null;
  sctx.drawImage(cam, x, y, w, h, 0, 0, 20, 20);
  return whoIs(sctx.getImageData(0, 0, 20, 20).data, foes);
}
const look = document.createElement("canvas"); look.width = look.height = 320;
const lctx = look.getContext("2d"); let step = 0, gap = 60;
// Целиком соперник виден не в каждой области, а раз в 4–6 шагов. На медленном или горячем телефоне шаги реже, и помним дольше.
const keepFor = () => Math.max(600, Math.min(1500, gap * 7));
function detect(now) {                         // до 16 раз в секунду, на медленном телефоне реже
  // В прицеле видно только середину кадра: её и считаем всем кадром, края не ищем.
  const vw = cam.videoWidth, vh = cam.videoHeight, W = vw / scope.css, H = vh / scope.css, ox = (vw - W) / 2, oy = (vh - H) / 2;
  if (cam.readyState < 2 || !vw || !eye.free(now) || now - G.detectAt < Math.max(60, eye.ms * 1.4) || scope.dark(now) > 0.5) return;
  gap += (Math.min(400, now - G.detectAt) - gap) * 0.2; G.detectAt = now;
  const v = lookAt(W, H, step++), id = G.view;
  try { lctx.drawImage(cam, ox + v.x, oy + v.y, v.w, v.h, 0, 0, 320, 320); } catch { return; }
  // Пока считали, могли сменить кратность или начать новый бой: такой ответ уже не нужен.
  eye.look(look, now, found => { if (found && room && id === G.view) track(found, v, W, H, ox, oy, now); });
}
function track(found, v, W, H, ox, oy, now) {
  const kx = v.w / 320, ky = v.h / 320, inner = b => ({ x: b.x - ox, y: b.y - oy, w: b.w, h: b.h });
  for (const q of found) {
    const b = { x: ox + v.x + q.x * kx, y: oy + v.y + q.y * ky, w: q.w * kx, h: q.h * ky };
    if (isCut(inner(b), v, W, H)) continue;
    // Та же фигура, что и в прошлый раз? Тогда рамка едет плавно, а не прыгает.
    const old = G.tracks.find(t => t.at !== now && Math.hypot(t.x + t.w / 2 - b.x - b.w / 2, t.y + t.h / 2 - b.y - b.h / 2) < 0.6 * Math.max(t.w, b.w));
    const t = old || { ...b, votes: {}, code: null, seen: -1e9 }, p = who(b);
    if (old) for (const k of ["x", "y", "w", "h"]) t[k] += (b[k] - t[k]) * 0.6; else G.tracks.push(t);
    t.at = now; t.miss = 0;
    // Голосуем за каждую проверку, старые голоса слабеют: складка или тень на миг не превратит одного игрока в другого.
    for (const k in t.votes) t.votes[k] *= 0.7;
    if (p) { t.votes[p.code] = (t.votes[p.code] || 0) + 1; t.seen = now; }
    t.code = Object.keys(t.votes).reduce((a, k) => t.votes[k] > (t.votes[a] || 0.4) ? k : a, null);
  }
  // Был целиком в этой области и достаточно крупный, но не нашёлся: два таких промаха, и рамку убираем.
  for (const t of G.tracks) if (t.at !== now && !isCut(inner(t), v, W, H) && t.h > v.h * 0.15) t.miss++;
  G.tracks = G.tracks.filter(t => t.miss < 2 && now - t.at < keepFor());
}
// Соперники в кадре: [{ t: рамка, p: игрок }], ближайшие к прицелу первыми. Один игрок не может быть в двух местах:
// подошли двое (без яркой одежды это и прохожие), берём того, кто ближе к прицелу.
function foes(now) {
  const far = t => Math.hypot(t.x + t.w / 2 - cam.videoWidth / 2, (t.y + t.h / 2 - cam.videoHeight / 2) / 2), found = new Map();
  for (const t of G.tracks.filter(t => t.code && now - t.seen < keepFor()).sort((a, b) => far(a) - far(b))) {
    const p = room.rivals.find(p => p.code === t.code); if (p && !found.has(p.code)) found.set(p.code, { t, p });
  }
  return [...found.values()];
}
const toScreen = () => coverMap(cam.videoWidth || innerWidth, cam.videoHeight || innerHeight, innerWidth, innerHeight, scope.css);
// Куда попадёт выстрел со сдвигом dx, dy от прицела (пиксели экрана).
function zone(t, dx = 0, dy = 0) {
  const s = toScreen()({ x: 0, y: 0, w: 1, h: 1 }).w, x = cam.videoWidth / 2 + dx / s, y = cam.videoHeight / 2 + dy / s;
  return zoneAt(t, x, y);
}

// ---------- раунд ----------
const sendState = (src, zone) => room.state(G.me.hp, G.me.deaths, G.by, src, zone);
function start() {
  const mine = room.mine, n = room.rivals.length;
  G.phase = "count"; G.me.reset(performance.now()); G.me.deaths = mine.deaths; G.by = { ...mine.by };      // вернулся в тот же раунд: счёт на месте
  G.streak = 0; G.killer = ""; G.clips = freshClips(); G.reloadUntil = 0; G.trigger = false; G.tracks = []; G.marks = []; G.view++; scope.off(performance.now());
  document.body.classList.remove("dead", "low"); gun.reset(); gun.up = true; gun.raise = 0;
  show(null); $("hud").hidden = false; fit(); hud(); cancelAnimationFrame(raf); loop();
  const now = room.round; let left = 3;
  (function tick() {
    if (G.phase !== "count" || room?.round !== now) return;
    if (left) { play("tick"); banner(String(left--), `${n === 1 ? `Против тебя ${room.rivals[0]?.nick || "друг"}` : `Соперников: ${n}`}. До ${WIN} побед`, 1000); return void setTimeout(tick, 900); }
    G.phase = "fight"; G.me.shieldUntil = 0; sendState(); play("go"); banner("Огонь!", "");
  })();
}
function calm() {                              // бой окончен или вышли в меню
  G.phase = "over"; G.trigger = false; gun.up = false; scope.off(performance.now()); $("hud").hidden = true; document.body.classList.remove("dead", "low");
}
function onHit(p, zone, w) {                   // соперник заявляет попадание в меня, урон считаю я сам
  if (G.phase !== "fight") return;
  const res = G.me.takeHit(zone, performance.now(), w);
  if (res === "kill") { G.by[p.code] = (G.by[p.code] || 0) + 1; G.killer = p.nick; }
  if (res !== "miss") hurt(res === "kill");
  sendState(res === "miss" ? null : p.code, zone);
}
function onState(p, was, src, zone) {          // что стало с соперником. src: чья пуля
  if (G.phase !== "fight") return;
  const now = performance.now(), dmg = was.hp - p.hp;
  if (dmg < 0) p.shieldUntil = now + SHIELD_MS;                 // ожил, две секунды неуязвим
  if (src === room.me && dmg > 0) {
    if (p.hp) hitMark(zone === "head" ? "head" : "hit", dmg, now);
    else { G.streak++; hitMark("kill", dmg, now); banner(G.streak > 1 ? `${G.streak} подряд!` : "Готов!", `${p.nick} вернётся через 5 с`); }
  }
  board();
}

// ---------- стрельба ----------
function fire(now) {
  const w = weapon(), sniper = G.gun === "sniper";
  if (G.phase !== "fight" || !G.me.alive || now < G.nextShot || G.reloadUntil || scope.dark(now) > 0.6) return;
  if (!G.clips[G.gun]) { play("empty"); return reload(); }
  G.nextShot = now + w.fireMs; G.clips[G.gun]--; G.spread = 1; gun.empty = !G.clips[G.gun]; scope.kick = 1;
  gun.fire(now, innerWidth, innerHeight); play(sniper ? "shotS" : "shot"); if (sniper) play("bolt"); room.shot(G.gun); hud();
  const off = scope.on ? 0 : w.hip * Math.min(innerWidth, innerHeight) * Math.sqrt(Math.random()), a = Math.random() * 7;
  for (const { t, p } of foes(now)) {          // ближайший к прицелу, в кого пуля пришлась. Урон и отметку покажет его ответ
    const z = p.hp > 0 && zone(t, Math.cos(a) * off, Math.sin(a) * off); if (z) { room.hit(p.code, z, G.gun); break; }
  }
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
  const d = Math.min(devicePixelRatio || 1, 2);
  view.width = innerWidth * d; view.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0);
  if (room && !$("hud").hidden) board();      // телефон повернули: табло стоит уже в другом месте
}
addEventListener("resize", fit);

function loop() {
  if (G.phase !== "count" && G.phase !== "fight") return ctx.clearRect(0, 0, innerWidth, innerHeight);
  raf = requestAnimationFrame(loop);
  const now = performance.now(), W = innerWidth, H = innerHeight;
  scope.tick(now); detect(now);
  if (G.me.tick(now)) {
    document.body.classList.remove("dead"); gun.up = true; gun.reset(); G.clips = freshClips(); G.reloadUntil = 0;
    banner("Снова в бою", ""); sendState(); hud(); board();
  } else if (!G.me.alive) {
    const s = Math.ceil((G.me.deadUntil - now) / 1000); if (s !== back) { back = s; banner(String(s), `${G.killer} тебя достал`, 1100); }
  }
  loaded(now); if (G.trigger) fire(now);

  ctx.clearRect(0, 0, W, H);
  const seen = foes(now), to = toScreen(), aim = seen.some(({ t, p }) => p.hp > 0 && zone(t)), hot = aim ? RED : GREEN;
  for (const { t, p } of seen) target(to(t), p, now);
  gun.draw(ctx, W, H, now); scope.draw(ctx, W, H, now, hot);
  if (G.me.alive && !scope.on && !scope.next) crosshair(W / 2, H / 2, aim, now);
  hitCross(W / 2, H / 2, now); marks(W / 2, H / 2, now);
}

// Ник и здоровье над головой. Самого человека не выделяем: подсветка силуэта тормозила на iPhone 13.
// Ниже чего писать ник, чтобы не залезть на табло, список игроков и крестик.
function under(x, w) {
  const l = x - w / 2, r = x + w / 2; let y = 0;
  for (const q of G.busy) if (r > q.left - 6 && l < q.right + 6) y = Math.max(y, q.bottom + 20);
  return y;
}
function target(b, p, now) {
  if (b.y < 92 && !$("rivals").children.length) return drawFoeShot(b, p, now);  // вдвоём ник и здоровье и так на табло
  const dead = p.hp <= 0, shield = now < p.shieldUntil, text = dead ? `${p.nick} выбыл` : shield ? `${p.nick} под щитом` : p.nick;
  ctx.font = "700 15px Tektur, system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
  const w = Math.max(56, ctx.measureText(text).width), x = Math.max(w / 2 + 10, Math.min(innerWidth - w / 2 - 10, b.x + b.w / 2)), y = Math.max(b.y - 14, under(x, w));
  ctx.strokeStyle = "#000a"; ctx.lineWidth = 4; ctx.strokeText(text, x, y); ctx.fillStyle = "#fff"; ctx.fillText(text, x, y);
  if (!dead) { ctx.fillStyle = "#0008"; ctx.fillRect(x - 29, y + 5, 58, 6); ctx.fillStyle = shield ? "#8fd0ff" : RED; ctx.fillRect(x - 28, y + 6, 56 * p.hp / HP, 4); }
  drawFoeShot(b, p, now);
}
// Соперник выстрелил: вспышка у него и трассер мимо нас.
function drawFoeShot(b, p, now) {
  const k = 1 - (now - p.shotAt) / 160;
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
  cells($("meHp"), G.me.hp);
  document.body.classList.toggle("low", G.me.hp > 0 && G.me.hp <= 25);
  const n = G.clips[G.gun], sniper = G.gun === "sniper", z = scope.target;
  $("ammo").textContent = G.reloadUntil ? "…" : n; $("reload").classList.toggle("warn", n <= weapon().clip / 4 && !G.reloadUntil);
  $("swap").dataset.gun = G.gun; $("zoom").hidden = !sniper; $("zoom").textContent = z > 1 ? z + "×" : "Прицел"; $("zoom").classList.toggle("set", z > 1);
  document.body.classList.toggle("scoped", scope.on);
}
// Справа вверху главный соперник: вдвоём он один, в компании тот, кто впереди. Ниже остальные.
function board() {
  const all = room.rivals.map(p => ({ p, kills: room.kills(p.code) })).sort((a, b) => b.kills - a.kills), top = all[0];
  $("meNick").textContent = room.mine.nick; $("meScore").textContent = room.kills(room.me);
  if (top) { $("foeNick").textContent = top.p.nick; $("foeScore").textContent = top.kills; cells($("foeHp"), top.p.hp); }
  $("rivals").replaceChildren(...all.slice(1).map(({ p, kills }) => {
    const li = document.createElement("li"), n = document.createElement("span"), k = document.createElement("b"), bar = document.createElement("i");
    n.textContent = p.nick; k.textContent = kills; bar.style.width = p.hp + "%"; li.append(n, k, bar); return li;
  }));
  G.busy = [document.querySelector(".top"), $("rivals"), $("exit")].map(e => e.getBoundingClientRect());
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
for (const t of ["gesturestart", "contextmenu"]) addEventListener(t, e => e.preventDefault());

if (new URLSearchParams(location.search).has("test")) window.__LT = { G, gun, scope, eye, foes, zone, net, get room() { return room; } };   // только для проверок
init({
  camera() { keepAwake(); return startCamera(); }, assets: loadAssets, fighting: () => G.phase === "count" || G.phase === "fight",
  stop() { calm(); G.phase = "menu"; stopCamera(); awake?.release?.().catch(() => {}); awake = null; },
  start, board, end() { calm(); finish(); }, hit: onHit, state: onState,
  shot(p, w) { if (G.phase === "fight") { p.shotAt = performance.now(); play(w === "sniper" ? "farS" : "far"); } },
});
