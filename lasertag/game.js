// Лазертаг через камеру + квест по Леверкузену.
// Логика правил и квеста — в rules.js / quest.js (они покрыты тестами).
// Здесь — камера, распознавание людей, связь между телефонами, отрисовка и датчики.
import { Fighter, WIN, CLIP, RELOAD_MS, FIRE_MS, zoneAt, coverMap, BANDS, BAND_MIN, bandShare } from "./rules.js";
import { Quest, Crack, LEGS, nearest, metres } from "./quest.js";
import { pose, yawOf, toScreen, focal } from "./aim.js";
import { PARKS } from "./parks.js";

// Библиотеки и модель лежат рядом (vendor/), сторонние CDN не нужны.
const VISION_LIB = "./vendor/tasks-vision/vision_bundle.mjs";
const VISION_WASM = "./vendor/tasks-vision/wasm";
const MODEL = "./vendor/efficientdet_lite0.tflite";

const $ = id => document.getElementById(id);
const panels = ["start", "loading", "wait", "over", "parks", "map"];
const show = name => { for (const p of panels) $(p).hidden = p !== name; };
const vibrate = ms => { try { navigator.vibrate?.(ms); } catch {} };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const G = {
  mode: null,            // "duel" | "solo" | "quest"
  nick: "", band: "none",
  cam: $("cam"), view: $("view"), ctx: $("view").getContext("2d"),
  detector: null, lastTs: -1, boxes: [],
  me: new Fighter(), foe: { nick: "Соперник", band: "none", hp: 100 },
  myKills: 0, clip: CLIP, reloadUntil: 0, flashUntil: 0,
  conn: null, peer: null, again: false, foeAgain: false,
  bots: [], wave: 0, charge: null, nextShot: 0,
  ori: null,             // последние углы DeviceOrientation; null: датчика нет или он запрещён
  quest: null, questRun: 0, pos: null, foePos: null, heading: null, geoWatch: null, geoDenied: false,
  crack: null, running: false,
};

// ---------- экран старта: выбор повязки ----------
function paintBands() {
  const box = $("bands"); box.innerHTML = "";
  for (const [key, b] of Object.entries(BANDS)) {
    const btn = document.createElement("button");
    btn.type = "button"; btn.dataset.k = key;
    btn.setAttribute("aria-pressed", key === G.band);
    btn.innerHTML = b ? `<i style="background:${b.css}"></i>${esc(b.name)}` : "Без повязки";
    btn.onclick = () => { G.band = key; paintBands(); };
    box.appendChild(btn);
  }
}

function readStart() {
  G.nick = ($("nick").value || "").trim().slice(0, 14) || "Игрок";
  $("err").hidden = true;
  unlockSound(); keepAwake();
}

// ---------- звук и экран ----------
// На айфоне нет navigator.vibrate, поэтому выстрел и попадание обязательно слышно.
let audio;
function unlockSound() {                       // iOS разрешает звук только из нажатия
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback";   // слышно и в беззвучном режиме
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch {}
}
const SOUNDS = {                               // [форма, частота от, до, секунды, громкость]
  shot: ["sawtooth", 900, 160, 0.13, 0.25], hit: ["square", 1300, 1700, 0.09, 0.2], hurt: ["sawtooth", 220, 70, 0.28, 0.4],
  kill: ["triangle", 500, 1500, 0.3, 0.35], empty: ["square", 140, 120, 0.05, 0.15], charge: ["sine", 400, 900, 0.5, 0.15],
};
function sound(name) {
  if (!audio || audio.state !== "running") return;
  const [type, from, to, len, vol] = SOUNDS[name], t = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
}
let awake;
async function keepAwake() { try { awake = await navigator.wakeLock?.request("screen"); } catch {} }
addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (awake) keepAwake();
  audio?.resume().catch(() => {});
});

// ---------- камера + распознавание людей ----------
async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  G.cam.srcObject = stream;
  await G.cam.play();
}
function stopCamera() {
  G.cam.srcObject?.getTracks().forEach(t => t.stop());
  G.cam.srcObject = null;
}

async function loadDetector() {
  if (G.detector) return;
  show("loading"); $("loadText").textContent = "Загружаю распознавание людей";
  const vision = await import(VISION_LIB);
  $("loadBar").style.width = "30%";
  const fileset = await vision.FilesetResolver.forVisionTasks(VISION_WASM);
  $("loadBar").style.width = "60%";
  // Модель тянем сами, чтобы показать прогресс.
  const buf = await fetchProgress(MODEL, p => { $("loadBar").style.width = (60 + p * 38) + "%"; });
  G.detector = await vision.ObjectDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: new Uint8Array(buf) },
    runningMode: "VIDEO", scoreThreshold: 0.45, maxResults: 6,
    categoryAllowlist: ["person"],
  });
  $("loadBar").style.width = "100%";
}

async function fetchProgress(url, onP) {
  const r = await fetch(url);
  const len = +r.headers.get("content-length") || 4.6e6;
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length; onP(Math.min(1, got / len));
  }
  const out = new Uint8Array(got); let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

// ---------- проверка цели по цвету повязки (чтобы прохожие не считались) ----------
const sampCan = document.createElement("canvas"); sampCan.width = sampCan.height = 20;
const sampCtx = sampCan.getContext("2d", { willReadFrequently: true });
function bandOnBox(box, bandKey) {
  const b = BANDS[bandKey]; if (!b) return 1;              // без повязки — цель всегда валидна
  const vw = G.cam.videoWidth, vh = G.cam.videoHeight;
  const sx = Math.max(0, box.x + box.w * 0.2), sy = Math.max(0, box.y + box.h * 0.2);
  const sw = Math.min(vw - sx, box.w * 0.6), sh = Math.min(vh - sy, box.h * 0.5);
  if (sw <= 0 || sh <= 0) return 0;
  sampCtx.drawImage(G.cam, sx, sy, sw, sh, 0, 0, 20, 20);
  return bandShare(sampCtx.getImageData(0, 0, 20, 20).data, b);
}

// ---------- связь между телефонами (PeerJS) ----------
function roomLink(id) { return location.origin + location.pathname + "#j=" + id; }

function host() {
  readStart(); if (!window.Peer) return fail("Нет связи. Проверь интернет и обнови страницу.");
  if ($("gps").checked) startGeo();
  const id = "lt" + Math.random().toString(36).slice(2, 9);
  // Код показываем сразу: id мы выбрали сами, ждать сервер не нужно.
  show("wait");
  $("waitText").textContent = "Пусть друг отсканирует код";
  $("waitHint").textContent = "или отправь ему ссылку. Как подключится — бой начнётся.";
  drawQR(roomLink(id));
  $("share").hidden = !navigator.share;
  $("share").onclick = () => navigator.share?.({ title: "Лазертаг", url: roomLink(id) }).catch(() => {});
  const hint = $("waitHint").textContent;
  G.peer?.destroy();
  G.peer = new Peer(id);
  G.peer.on("open", () => { $("waitHint").textContent = hint; });
  G.peer.on("connection", c => { if (G.conn) c.on("open", () => c.close()); else bind(c); });
  G.peer.on("error", () => { if (!G.conn) $("waitHint").textContent = "Нет связи с сервером. Проверь интернет."; });
  // Пока ссылку отправляют в мессенджере, Safari рвёт связь с сервером: поднимаем её снова.
  G.peer.on("disconnected", () => setTimeout(() => { if (!G.conn && G.peer.disconnected && !G.peer.destroyed) G.peer.reconnect(); }, 800));
}

function join(id) {
  readStart(); if (!window.Peer) return fail("Нет связи. Проверь интернет и обнови страницу.");
  if ($("gps").checked) startGeo();
  show("wait"); $("qr").hidden = true; $("share").hidden = true;
  $("waitText").textContent = "Подключаюсь к другу…"; $("waitHint").textContent = "";
  G.peer?.destroy();
  G.peer = new Peer();
  G.peer.on("open", () => bind(G.peer.connect(id, { reliable: true })));
  G.peer.on("error", () => { if (!G.conn?.open) { G.conn = null; fail("Друг не найден. Пусть откроет игру и покажет новый код."); } });
}

function bind(conn) {
  G.conn = conn;
  conn.on("open", async () => {
    send({ t: "hello", nick: G.nick, band: G.band });
    await enterCombat("duel");
  });
  conn.on("data", onData);
  conn.on("close", () => {
    if (G.running) endGame("Связь прервалась");
    if (G.mode === "duel") { $("again").hidden = true; $("overScore").textContent += " Друг вышел из игры."; }
  });
}
function send(m) { try { G.conn?.send(m); } catch {} }

function onData(m) {
  if (!m || typeof m !== "object") return;
  if (m.t === "hello") {
    G.foe.nick = String(m.nick || "").slice(0, 14) || "Соперник"; G.foe.band = Object.hasOwn(BANDS, m.band) ? m.band : "none";
    if (G.running) updateHud();
  } else if (m.t === "hit") {                // соперник заявляет попадание в меня
    if (!G.running) return;                  // ещё гружу камеру: бой для меня не начался
    const r = G.me.takeHit(m.zone, performance.now());
    if (r !== "miss") hurt(r === "kill");
    sendState();
    if (G.me.deaths >= WIN) endGame("Поражение");
  } else if (m.t === "st") {                 // состояние соперника
    const deaths = +m.deaths || 0, before = G.foe.hp; G.foe.hp = Math.max(0, Math.min(100, +m.hp || 0));
    if (deaths > G.myKills) { G.myKills = deaths; sound("kill"); banner(`${G.foe.nick} выбыл`, "Вернётся через 5 с"); }
    else if (G.foe.hp < before) { sound("hit"); banner("Попал!", ""); }
    updateHud();
    if (G.running && G.myKills >= WIN) endGame("Победа!");
  } else if (m.t === "pos") {
    if (Number.isFinite(m.lat) && Number.isFinite(m.lon)) { G.foePos = { lat: m.lat, lon: m.lon, acc: +m.acc || 0 }; updateHud(); }
  } else if (m.t === "again") { G.foeAgain = true; rematch(); }
}
function sendState() { send({ t: "st", hp: G.me.hp, deaths: G.me.deaths }); }

// Новый раунд без повторного сканирования: начинается, когда «Ещё раз» нажали оба.
function rematch() {
  if (G.mode !== "duel" || !G.again || !G.foeAgain) {
    if (G.foeAgain && !G.again && !$("over").hidden) $("overScore").textContent = `${G.foe.nick} хочет ещё раз`;
    return;
  }
  startRound();
}

function drawQR(url) {
  const box = $("qr"); box.hidden = false;
  try {
    const qr = qrcode(0, "M"); qr.addData(url); qr.make();
    box.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
  } catch { box.innerHTML = `<small style="color:#000">${esc(url)}</small>`; }
}

// ---------- бой: камера + прицел + стрельба ----------
async function enterCombat(mode) {
  G.mode = mode;
  try { await startCamera(); }
  catch { return fail("Нет доступа к камере. Разреши её: Настройки → Приложения → Safari → Камера."); }
  if (mode === "duel") {                       // распознавание людей нужно только в дуэли
    try { await loadDetector(); }
    catch { return fail("Не удалось загрузить распознавание. Проверь интернет и обнови страницу."); }
    if (!G.conn?.open) { G.conn = null; return fail("Друг вышел, пока грузилась игра. Начните заново."); }
  }
  startRound();
}

function startRound() {
  const now = performance.now();
  G.me.reset(now); G.myKills = 0; G.wave = 0; G.charge = null;
  G.foe.hp = 100; G.again = G.foeAgain = false;
  G.clip = CLIP; G.reloadUntil = 0; clearTimeout(reloadT);
  $("hurt").classList.remove("dead"); $("hurt").style.opacity = "0";
  show(null); $("hud").hidden = false;
  G.running = true; prevT = now; fitCanvas();
  if (G.mode !== "duel") {
    spawnWave(5);
    if (!G.ori) banner("Датчик поворота выключен", "Тапай прямо по дронам");
  }
  updateHud(); cancelAnimationFrame(raf); loop();
}

function fitCanvas() {
  const d = Math.min(devicePixelRatio || 1, 2);
  G.view.width = innerWidth * d; G.view.height = innerHeight * d;
  G.ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener("resize", () => { if (G.running) fitCanvas(); });

function detect() {
  const now = performance.now();
  if (!G.detector || G.cam.readyState < 2 || now - G.lastTs < 50) return;   // 20 раз в секунду хватает, телефон меньше греется
  const ts = Math.max(now, G.lastTs + 1); G.lastTs = ts;
  try {
    const res = G.detector.detectForVideo(G.cam, ts);
    G.boxes = res.detections.map(d => {
      const b = d.boundingBox; return { x: b.originX, y: b.originY, w: b.width, h: b.height };
    });
  } catch {}
}

function fire(tx, ty) {
  if (!G.running || !G.me.alive) return;
  const now = performance.now();
  if (now < G.reloadUntil) return;
  if (G.clip <= 0) { sound("empty"); return reload(); }
  G.clip--; G.flashUntil = now + FIRE_MS; sound("shot"); vibrate(15); updateHud();
  const W = innerWidth, H = innerHeight;

  if (G.mode === "duel") {
    const map = coverMap(G.cam.videoWidth || W, G.cam.videoHeight || H, W, H);
    for (const raw of G.boxes) {
      const zone = zoneAt(map(raw), W / 2, H / 2);
      if (!zone || bandOnBox(raw, G.foe.band) < BAND_MIN) continue;   // не соперник: мимо
      return send({ t: "hit", zone });                                // «Попал!» покажет ответ соперника
    }
    return;
  }
  // Боты: с датчиком целимся прицелом, без него попадаем туда, куда тапнули.
  const [px, py] = G.ori ? [W / 2, H / 2] : [tx, ty];
  for (const bot of G.bots) {
    if (bot.dead) continue;
    const s = place(bot);
    if (!s.front || Math.hypot(px - s.x, py - s.y) > s.r * 1.15) continue;
    bot.hp--; bot.flash = now + 120;
    if (G.charge?.bot === bot) { G.charge = null; G.nextShot = now + BOT_PAUSE; }   // сбили ему выстрел
    if (bot.hp <= 0) { bot.dead = true; bot.gone = now + 400; sound("kill"); onBotDown(); } else sound("hit");
    return;
  }
}

let reloadT;
function reload() {
  if (!G.running || G.clip === CLIP || performance.now() < G.reloadUntil) return;
  G.reloadUntil = performance.now() + RELOAD_MS;
  reloadT = setTimeout(() => { G.clip = CLIP; G.reloadUntil = 0; updateHud(); }, RELOAD_MS);
  updateHud();
}

// ---------- боты: дроны висят вокруг игрока, az/el: азимут и высота в градусах ----------
const BOT_R = 3.6, BOT_CHARGE = 2200, BOT_PAUSE = 3500;
const LEVEL = [0, 90, 0];                      // телефон вертикально: поза, когда датчика нет
function view() {
  const [a, b, g] = G.ori || LEVEL;
  return pose(a, b, g, G.ori ? (screen.orientation?.angle ?? window.orientation ?? 0) : 0);
}
function lens() { return focal(G.cam.videoWidth || 16, G.cam.videoHeight || 9, innerWidth, innerHeight); }
function place(bot) {
  const f = lens(), s = toScreen(bot.az, bot.el, view(), f, innerWidth, innerHeight);
  s.r = f * Math.tan(BOT_R * Math.PI / 180);
  return s;
}
function spawnWave(n) {
  G.wave++; G.charge = null; G.nextShot = performance.now() + BOT_PAUSE;
  // Без датчика повернуться нельзя, поэтому все дроны должны помещаться в кадр.
  const yaw = yawOf(view()), wide = G.ori ? 75 : 0.75 * Math.atan(innerWidth / 2 / lens()) * 180 / Math.PI;
  const low = G.ori ? -4 : -10, high = G.ori ? 22 : 16;
  G.bots = Array.from({ length: n }, (_, i) => ({
    az: yaw + wide * ((2 * i + 1) / n - 1) + (Math.random() - 0.5) * wide / n,
    el: low + Math.random() * (high - low), yaw, wide, low, high,
    vaz: (Math.random() < 0.5 ? -1 : 1) * (G.ori ? 2 + Math.random() * 4 : 1 + Math.random()), vel: (Math.random() - 0.5) * 4,
    hp: 2, dead: false, flash: 0,
  }));
}
function stepBots(dt, now) {
  for (const b of G.bots) {
    if (b.dead) continue;
    b.az += b.vaz * dt; b.el += b.vel * dt;
    if (Math.abs(b.az - b.yaw) > b.wide) b.vaz = Math.abs(b.vaz) * Math.sign(b.yaw - b.az);
    if (b.el < b.low) b.vel = Math.abs(b.vel); else if (b.el > b.high) b.vel = -Math.abs(b.vel);
  }
  // Один дрон заряжает выстрел. Успел попасть в него, значит, сбил атаку.
  const live = G.bots.filter(b => !b.dead);
  if (!G.charge && live.length && G.me.alive && now > G.nextShot) {
    G.charge = { bot: live[Math.floor(Math.random() * live.length)], at: now + BOT_CHARGE }; sound("charge");
  } else if (G.charge && now > G.charge.at) {
    G.charge = null; G.nextShot = now + BOT_PAUSE;
    const r = G.me.takeHit("body", now);
    if (r !== "miss") hurt(r === "kill");
  }
}
function onBotDown() {
  vibrate(30); G.myKills++; updateHud();
  if (G.bots.some(b => !b.dead)) return;
  G.charge = null; G.nextShot = Infinity;
  if (G.mode === "solo") setTimeout(() => { if (G.running) { banner(`Волна ${G.wave + 1}`, ""); spawnWave(Math.min(12, 5 + G.wave)); updateHud(); } }, 900);
  else { banner("Дроны сбиты", "Вскрой тайник"); setTimeout(startCrack, 900); }
}

// ---------- отрисовка ----------
let prevT = 0, raf = 0;
function loop() {
  if (!G.running) return;
  const now = performance.now(), dt = Math.min(0.05, (now - prevT) / 1000); prevT = now;
  if (G.mode === "duel") detect(); else stepBots(dt, now);
  if (G.me.tick(now)) {                        // ожил
    $("hurt").classList.remove("dead"); $("hurt").style.opacity = "0";
    banner("Ты снова в игре", ""); updateHud(); sendState();
  }
  draw(now);
  raf = requestAnimationFrame(loop);
}

function draw(now) {
  const ctx = G.ctx, W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2;
  ctx.clearRect(0, 0, W, H);

  if (G.mode === "duel") {
    const map = coverMap(G.cam.videoWidth || W, G.cam.videoHeight || H, W, H);
    for (const raw of G.boxes) {
      const valid = bandOnBox(raw, G.foe.band) >= BAND_MIN;
      if (!valid) continue;
      const b = map(raw);
      ctx.lineWidth = 3; ctx.strokeStyle = "#ff3d52cc";
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      tag(ctx, b.x + b.w / 2, b.y - 10, G.foe.nick, G.foe.hp);
    }
  } else {
    let seen = false, attacker = null, near = null;       // attacker, near: дроны за краем экрана
    for (const bot of G.bots) {
      if (bot.dead && now >= bot.gone) continue;
      const s = place(bot);
      if (bot.dead) { if (s.front) boom(ctx, s.x, s.y, (bot.gone - now) / 400); continue; }
      s.charge = G.charge?.bot === bot ? 1 - (G.charge.at - now) / BOT_CHARGE : 0;
      if (s.front) drone(ctx, s.x, s.y, s.r, now < bot.flash, s.charge);
      if (s.front && s.x > 0 && s.x < W && s.y > 0 && s.y < H) { seen = true; continue; }
      if (s.charge) attacker = s;
      s.far = s.front ? Math.hypot(s.x - cx, s.y - cy) : 1e5 + Math.abs(s.dy);
      if (!near || s.far < near.far) near = s;
    }
    const to = attacker || (seen ? null : near);
    if (to) pointer(ctx, to, W, H);                       // куда повернуться
  }
  crosshair(ctx, cx, cy, now < G.flashUntil);
}

function tag(ctx, x, y, nick, hp) {
  ctx.font = "700 15px -apple-system, system-ui, sans-serif";
  const w = Math.max(70, ctx.measureText(nick).width + 20);
  ctx.fillStyle = "#000a"; round(ctx, x - w / 2, y - 34, w, 30, 8); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.fillText(nick, x, y - 20);
  ctx.fillStyle = "#223"; round(ctx, x - w / 2 + 8, y - 10, w - 16, 5, 3); ctx.fill();
  ctx.fillStyle = "#37e39b"; round(ctx, x - w / 2 + 8, y - 10, (w - 16) * Math.max(0, hp) / 100, 5, 3); ctx.fill();
}
function crosshair(ctx, x, y, hot) {
  ctx.strokeStyle = hot ? "#ff6a1f" : "#ffffffcc"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, hot ? 26 : 22, 0, 7); ctx.stroke();
  ctx.beginPath(); for (const [a, b] of [[-34, -14], [14, 34]]) { ctx.moveTo(x + a, y); ctx.lineTo(x + b, y); ctx.moveTo(x, y + a); ctx.lineTo(x, y + b); } ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, 7); ctx.fill();
}
function drone(ctx, x, y, r, hot, charge) {
  ctx.strokeStyle = "#8a97ad"; ctx.lineWidth = r * 0.16;
  ctx.beginPath(); for (const k of [-1, 1]) { ctx.moveTo(x, y); ctx.lineTo(x + k * r * 1.25, y - r * 0.55); } ctx.stroke();
  ctx.fillStyle = "#c9d3e6aa"; for (const k of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + k * r * 1.25, y - r * 0.62, r * 0.6, r * 0.12, 0, 0, 7); ctx.fill(); }
  ctx.fillStyle = hot ? "#fff" : "#1b2230"; ctx.strokeStyle = "#ff3d52"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ff3d52"; ctx.beginPath(); ctx.arc(x, y, r * (0.28 + charge * 0.3), 0, 7); ctx.fill();
  if (charge) { ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y, r * 1.5, -Math.PI / 2, -Math.PI / 2 + charge * 2 * Math.PI); ctx.stroke(); }
}
function pointer(ctx, s, W, H) {
  const a = Math.atan2(s.front ? s.dy : s.dy * 0.3, s.dx || 0.01), cx = W / 2, cy = H / 2;
  const k = Math.min((W / 2 - 34) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - 130) / Math.abs(Math.sin(a) || 1e-6));
  ctx.save(); ctx.translate(cx + Math.cos(a) * k, cy + Math.sin(a) * k); ctx.rotate(a);
  ctx.fillStyle = s.charge ? "#ffd23f" : "#ff3d52"; ctx.strokeStyle = "#000a"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(-12, -17); ctx.lineTo(-5, 0); ctx.lineTo(-12, 17); ctx.closePath(); ctx.stroke(); ctx.fill();
  ctx.restore();
}
function boom(ctx, x, y, k) {
  ctx.strokeStyle = `rgba(255,120,40,${k})`; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(x, y, (1 - k) * 60 + 10, 0, 7); ctx.stroke();
}
function round(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

// ---------- HUD, попадания ----------
function updateHud() {
  const duel = G.mode === "duel";
  $("score").innerHTML = duel
    ? `${G.myKills} : ${G.me.deaths}<div><small>ты : ${esc(G.foe.nick)} · до ${WIN}</small></div>`
    : `${G.myKills}<div><small>${G.mode === "quest" ? `из ${G.bots.length} дронов` : "дронов сбито"}</small></div>`;
  $("info").textContent = duel ? foeDistance() : "";
  $("hp").querySelector("b").textContent = G.me.hp;
  $("hp").querySelector("i").style.width = G.me.hp + "%";
  $("ammo").querySelector("b").textContent = G.reloadUntil ? "…" : `${G.clip}/${CLIP}`;
}
function foeDistance() {
  if (!G.pos || !G.foePos) return $("gps").checked && G.geoDenied ? "GPS запрещён в настройках" : "";
  const err = Math.round(Math.hypot(G.pos.acc, G.foePos.acc));
  return `До соперника ≈ ${Math.round(metres(G.pos, G.foePos))} м (±${err})`;
}
function hurt(dead) {
  const el = $("hurt"); el.classList.toggle("dead", dead);
  el.style.opacity = "1"; setTimeout(() => { if (G.me.alive) el.style.opacity = "0"; }, 180);
  sound("hurt"); vibrate(dead ? [80, 60, 80] : 40);
  if (dead) banner("Тебя выбили", "Возвращение через 5 с");
  updateHud();
}
let bannerT;
function banner(big, small) {
  $("big").innerHTML = `${esc(big)}${small ? `<div><small>${esc(small)}</small></div>` : ""}`;
  clearTimeout(bannerT); bannerT = setTimeout(() => { $("big").innerHTML = ""; }, 1200);
}

function endGame(text) {
  G.running = false; $("hud").hidden = true; $("hurt").style.opacity = "0";
  show("over"); $("overText").textContent = text; $("again").hidden = false;
  $("overScore").textContent = `Ты выбил соперника: ${G.myKills}. Он тебя: ${G.me.deaths}.`;
}

function fail(msg) { G.running = false; stopCamera(); $("hud").hidden = true; show("start"); const e = $("err"); e.hidden = false; e.textContent = msg; }

// ---------- датчики ----------
function onOrient(e) {
  if (e.alpha != null && e.beta != null) G.ori = [e.alpha, e.beta, e.gamma || 0];
  // Компас есть только у Safari. Показания дрожат, поэтому сглаживаем.
  if (e.webkitCompassHeading >= 0) {
    const h = e.webkitCompassHeading + (screen.orientation?.angle ?? window.orientation ?? 0);
    G.heading = G.heading == null ? h : G.heading + ((h - G.heading + 540) % 360 - 180) * 0.2;
  }
}
// Вызывать сразу по нажатию: iOS спрашивает разрешение только так.
async function startMotion() {
  const E = window.DeviceOrientationEvent;
  if (!E) return;
  try { if (E.requestPermission && await E.requestPermission() !== "granted") return; } catch { return; }
  addEventListener("deviceorientation", onOrient);
  for (let i = 0; i < 10 && !G.ori; i++) await new Promise(r => setTimeout(r, 60));
}
let sentPos = 0;
function startGeo() {
  if (G.geoWatch != null) return;
  if (!navigator.geolocation) { G.geoDenied = true; return; }
  G.geoDenied = false;
  G.geoWatch = navigator.geolocation.watchPosition(p => {
    G.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
    if (G.conn && Date.now() - sentPos > 1500) { sentPos = Date.now(); send({ t: "pos", ...G.pos }); if (G.running) updateHud(); }
  }, e => { if (e.code === 1) { G.geoDenied = true; stopGeo(); if (G.running) updateHud(); } },
  { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
}
function stopGeo() { if (G.geoWatch != null) { navigator.geolocation.clearWatch(G.geoWatch); G.geoWatch = null; } }

// ---------- квест ----------
const dist = m => m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " км" : Math.round(m) + " м";

async function startQuest() {
  readStart();
  const motion = startMotion(); startGeo();
  const run = ++G.questRun;
  show("parks"); paintParks();
  await motion;
  // Пока игрок выбирает, GPS уточняется: обновляем расстояния.
  const iv = setInterval(() => {
    if ($("parks").hidden || run !== G.questRun) return clearInterval(iv);
    if (G.geoDenied) { clearInterval(iv); return fail("Квесту нужна геолокация. Разреши её: Настройки → Конфиденциальность → Службы геолокации → Safari."); }
    paintParks();
  }, 1500);
}
let parksKey;
function paintParks() {
  const list = nearest(PARKS, G.pos), key = list.map(x => x.park.de + (x.m == null ? "" : dist(x.m))).join();
  $("parksHint").textContent = G.pos ? "Сначала ближайшие, расстояние по прямой." : "Ищу тебя по GPS…";
  if (key === parksKey) return;                // не перерисовываем под пальцем без причины
  parksKey = key; const box = $("parkList"); box.innerHTML = "";
  for (const { park, m } of list) {
    const b = document.createElement("button"); b.type = "button";
    b.innerHTML = `<b>${esc(park.name)}</b><span>${m == null ? "" : dist(m)}</span><small>${esc(park.de)}${park.note ? ". " + esc(park.note) : ""}</small>`;
    b.onclick = () => {
      G.quest = new Quest(park); G.mode = "quest"; G.looted = G.defending = false; G.shape = shapeOf(park);
      show("map"); questStage("");
      mapLoop(G.questRun);
    };
    box.appendChild(b);
  }
}

function questStage(news) {
  const { leg, stage, park, point } = G.quest;
  $("mapStage").textContent = `${stage + 1}/${LEGS.length} · ${leg.name}`;
  $("mapPark").textContent = park.name;
  $("mapBrief").textContent = (news ? news + " " : "") + leg.brief;
  $("route").href = `https://maps.apple.com/?daddr=${point.lat},${point.lon}&dirflg=w`;
}

// Приход на точку проверяем, только когда карта на экране: в бою и при взломе она скрыта.
function mapLoop(run) {
  if (run !== G.questRun || G.mode !== "quest" || G.quest.done) return;
  if (!$("map").hidden) {
    const d = G.pos ? G.quest.distance(G.pos) : null;
    $("mapDist").textContent = d == null ? "Ищу GPS…" : dist(d);
    $("mapHint").textContent = d == null ? "Выйди на открытое место." : `Точность GPS ±${Math.round(G.pos.acc)} м.${G.heading == null ? " Компаса нет: север сверху." : ""}`;
    $("route").hidden = d != null && d < 400;
    drawMap();
    if (G.pos && G.quest.arrived(G.pos)) {
      if (G.quest.leg.event === "defend" && !G.looted) { if (!G.defending) { G.defending = true; enterCombat("quest"); } }
      else if (G.quest.advance() === "win") return finishQuest();
      else { sound("kill"); questStage(G.looted ? "" : "Метка найдена!"); }
    }
  }
  $("map").hidden ? setTimeout(mapLoop, 300, run) : requestAnimationFrame(() => mapLoop(run));
}

// Парк в метрах вокруг тайника: x на восток, y на юг, как на экране.
function shapeOf(park) {
  const [lat0, lon0] = park.points[1], ky = 111320, kx = ky * Math.cos(lat0 * Math.PI / 180);
  const xy = (lat, lon) => [(lon - lon0) * kx, (lat0 - lat) * ky];
  const path = (lines, close) => {
    const p = new Path2D();
    for (const l of lines) {
      for (let i = 0; i < l.length; i += 2) p[i ? "lineTo" : "moveTo"](...xy(l[i], l[i + 1]));
      if (close) p.closePath();
    }
    return p;
  };
  return { xy, outline: path(park.outline, true), water: path(park.water, true), streets: path(park.streets), paths: path(park.paths) };
}

function drawMap() {
  const c = $("radar"), g = c.getContext("2d"), S = c.width, R = S / 2, q = G.quest, sh = G.shape;
  const [tx, ty] = sh.xy(q.point.lat, q.point.lon), [px, py] = G.pos ? sh.xy(G.pos.lat, G.pos.lon) : [tx, ty];
  const far = Math.hypot(tx - px, ty - py), turn = -(G.heading || 0) * Math.PI / 180;
  const k = R / Math.max(120, Math.min(420, far * 1.25));       // пикселей на метр: цель в кадре, если до неё не слишком далеко
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#0f1726"; g.fillRect(0, 0, S, S);
  g.translate(R, R); g.rotate(turn); g.scale(k, k); g.translate(-px, -py);
  g.lineCap = g.lineJoin = "round";
  g.fillStyle = "#1d4a33"; g.fill(sh.outline);
  g.fillStyle = "#1f5f8f"; g.fill(sh.water);
  g.strokeStyle = "#465268"; g.lineWidth = 7; g.stroke(sh.streets);
  g.strokeStyle = "#d9c79a"; g.lineWidth = 2.6; g.stroke(sh.paths);
  g.setTransform(1, 0, 0, 1, R, R);
  // Цель: точка на карте или стрелка у края, если она дальше.
  const a = Math.atan2(ty - py, tx - px) + turn, r = Math.min(far * k, R - 34), x = Math.cos(a) * r, y = Math.sin(a) * r;
  g.strokeStyle = "#37e39b"; g.fillStyle = "#37e39b"; g.lineWidth = 5;
  if (far * k <= R - 34) {
    g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill();
    g.globalAlpha = 0.6; g.beginPath(); g.arc(x, y, 20 + performance.now() / 40 % 22, 0, 7); g.stroke(); g.globalAlpha = 1;
  } else {
    g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(24, 0); g.lineTo(-14, -20); g.lineTo(-6, 0); g.lineTo(-14, 20); g.fill(); g.restore();
  }
  if (G.pos) {                                 // игрок в центре, смотрит вверх экрана
    g.fillStyle = "#ff6a1f"; g.strokeStyle = "#fff"; g.lineWidth = 4;
    g.beginPath(); g.moveTo(0, -22); g.lineTo(15, 16); g.lineTo(0, 8); g.lineTo(-15, 16); g.closePath(); g.stroke(); g.fill();
  }
  const n = turn - Math.PI / 2;
  g.fillStyle = "#fff"; g.font = "bold 26px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("С", Math.cos(n) * (R - 22), Math.sin(n) * (R - 22));
}

function finishQuest() {
  G.mode = "done"; stopGeo(); sound("kill");
  show("over"); $("overText").textContent = "Квест пройден!"; $("again").hidden = false;
  $("overScore").textContent = `${G.quest.park.name}: дроны сбиты, тайник вскрыт, добыча на базе.`;
}

// ---------- мини-игра: взлом тайника ----------
function startCrack() {
  G.running = false; $("hud").hidden = true; $("hurt").style.opacity = "0"; stopCamera();
  G.crack = new Crack(); $("crack").hidden = false; $("crackState").textContent = "";
  crackLoop();
}
function crackLoop() {
  if (!G.crack || $("crack").hidden) return;
  const c = $("crackBar"), g = c.getContext("2d"), W = c.width, H = c.height;
  const t = performance.now() / 1000, m = G.crack.markerAt(t), [lo, hi] = G.crack.zone;
  g.fillStyle = "#0f1726"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#1c6b47"; g.fillRect(lo * W, 0, (hi - lo) * W, H);          // зелёная зона
  g.fillStyle = "#37e39b"; g.fillRect(lo * W, 0, (hi - lo) * W, 6); g.fillRect(lo * W, H - 6, (hi - lo) * W, 6);
  g.fillStyle = "#ff6a1f"; g.fillRect(m * W - 4, 0, 8, H);                   // бегунок
  g.fillStyle = "#fff"; g.font = "bold 22px system-ui"; g.textAlign = "left";
  g.fillText("●".repeat(G.crack.hits) + "○".repeat(3 - G.crack.hits), 14, 34);
  requestAnimationFrame(crackLoop);
}
$("crackBar").addEventListener("pointerdown", e => {
  e.preventDefault(); if (!G.crack) return;
  const r = G.crack.tap(performance.now() / 1000);
  if (r === "miss") { sound("empty"); vibrate(60); $("crackState").textContent = "Мимо! Соберись."; }
  else if (r === "hit") { sound("hit"); vibrate(20); $("crackState").textContent = "Есть! Ещё."; }
  else {
    sound("kill"); vibrate([40, 40, 80]); $("crackState").textContent = "Тайник вскрыт!";
    G.crack = null;
    // mapLoop всё это время жив: увидит, что тайник пуст, и поведёт на базу.
    setTimeout(() => { $("crack").hidden = true; G.looted = true; show("map"); }, 900);
  }
});

// ---------- общий ввод: тап по экрану = выстрел ----------
G.view.addEventListener("pointerdown", e => { e.preventDefault(); fire(e.clientX, e.clientY); });
$("reload").onclick = e => { e.stopPropagation(); reload(); };
$("exit").onclick = () => location.reload();

// ---------- кнопки ----------
$("go").onclick = () => host();
$("solo").onclick = async () => { readStart(); await startMotion(); enterCombat("solo"); };
$("quest").onclick = () => startQuest();
$("mapQuit").onclick = () => location.reload();
$("again").onclick = () => {
  if (G.mode !== "duel" || !G.conn?.open) return location.reload();
  G.again = true; send({ t: "again" }); $("again").hidden = true;
  $("overScore").textContent = `Жду, когда ${G.foe.nick} нажмёт «Ещё раз»`; rematch();
};
$("parksBack").onclick = () => location.reload();
$("leave").onclick = () => location.reload();
$("cancel").onclick = () => location.reload();

// ---------- тестовый хук (включается только через ?test в адресе) ----------
if (new URLSearchParams(location.search).has("test"))
  window.__LT = { G, place };

// ---------- старт ----------
paintBands();
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get("j")) {
  $("lead").textContent = "Тебя позвали в дуэль. Введи ник и жми «В бой».";
  $("go").textContent = "В бой"; $("quest").hidden = true; $("solo").hidden = true;
  $("go").onclick = () => join(hash.get("j"));
}
