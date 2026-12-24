// Лазертаг через камеру + квест по Леверкузену.
// Логика правил и квеста — в rules.js / quest.js (они покрыты тестами).
// Здесь — камера, распознавание людей, связь между телефонами, отрисовка и датчики.
import { Fighter, WIN, CLIP, RELOAD_MS, FIRE_MS, zoneAt, coverMap, BANDS, BAND_MIN, bandShare } from "./rules.js";
import { Quest, Crack, LEGS } from "./quest.js";

// Всё лежит в репозитории (vendor/), чтобы игра работала без интернета и сторонних CDN.
const VISION_LIB = "./vendor/tasks-vision/vision_bundle.mjs";
const VISION_WASM = "./vendor/tasks-vision/wasm";
const MODEL = "./vendor/efficientdet_lite0.tflite";

const $ = id => document.getElementById(id);
const panels = ["start", "loading", "wait", "over", "map"];
const show = name => { for (const p of panels) $(p).hidden = p !== name; };
const vibrate = ms => { try { navigator.vibrate?.(ms); } catch {} };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const G = {
  mode: null,            // "duel" | "solo" | "quest"
  nick: "", band: "none",
  cam: $("cam"), view: $("view"), ctx: $("view").getContext("2d"),
  detector: null, lastTs: -1, boxes: [],
  me: new Fighter(), foe: { nick: "Соперник", band: "none", hp: 100, deaths: 0 },
  myKills: 0, foeKills: 0,
  clip: CLIP, reloadUntil: 0, flashUntil: 0,
  conn: null, peer: null,
  bots: [], wave: 0,
  quest: null, geo: null, pos: null, heading: 0, geoWatch: null,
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
  return true;
}

// ---------- камера + распознавание людей ----------
async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  G.cam.srcObject = stream;
  await G.cam.play();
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
  const id = "lt" + Math.random().toString(36).slice(2, 7);
  // Код показываем сразу: id мы выбрали сами, ждать сервер не нужно.
  show("wait");
  $("waitText").textContent = "Пусть друг отсканирует код";
  $("waitHint").textContent = "или отправь ему ссылку. Как подключится — бой начнётся.";
  drawQR(roomLink(id));
  $("share").hidden = !navigator.share;
  $("share").onclick = () => navigator.share?.({ title: "Лазертаг", url: roomLink(id) }).catch(() => {});
  G.peer = new Peer(id);
  G.peer.on("connection", c => bind(c));
  G.peer.on("error", () => { if (!G.conn) $("waitHint").textContent = "Нет связи с сервером. Проверь интернет."; });
}

function join(id) {
  readStart(); if (!window.Peer) return fail("Нет связи. Проверь интернет и обнови страницу.");
  show("wait"); $("qr").hidden = true; $("share").hidden = true;
  $("waitText").textContent = "Подключаюсь к другу…"; $("waitHint").textContent = "";
  G.peer = new Peer();
  G.peer.on("open", () => bind(G.peer.connect(id, { reliable: true })));
  G.peer.on("error", () => fail("Друг не найден. Пусть создаст игру заново."));
}

function bind(conn) {
  G.conn = conn;
  conn.on("open", async () => {
    send({ t: "hello", nick: G.nick, band: G.band });
    await enterCombat("duel");
  });
  conn.on("data", onData);
  conn.on("close", () => { if (G.running) endGame("Связь прервалась"); });
}
function send(m) { try { G.conn?.send(m); } catch {} }

function onData(m) {
  if (m.t === "hello") { G.foe.nick = String(m.nick).slice(0, 14) || "Соперник"; G.foe.band = BANDS[m.band] ? m.band : "none"; }
  else if (m.t === "hit") {                 // соперник заявляет попадание в меня
    const r = G.me.takeHit(m.zone, performance.now());
    if (r !== "miss") { hurt(r === "kill"); vibrate(r === "kill" ? [80, 60, 80] : 40); }
    send({ t: "st", hp: G.me.hp, deaths: G.me.deaths });
    if (G.me.deaths >= WIN) endGame("Поражение");
  } else if (m.t === "st") {                 // состояние соперника
    const wasDeaths = G.foe.deaths; G.foe.hp = m.hp; G.foe.deaths = m.deaths;
    if (m.deaths > wasDeaths) { G.myKills = m.deaths; banner("Попал!", `${esc(G.foe.nick)} выбыл`); }
    updateHud();
    if (G.myKills >= WIN) endGame("Победа!");
  }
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
  try {
    await startCamera();
    if (mode === "duel") await loadDetector();   // распознавание людей нужно только в дуэли
  } catch (e) { return fail("Нет доступа к камере. Разреши камеру и открой страницу по https."); }
  G.me.reset(performance.now());
  if (mode === "solo") { G.myKills = 0; spawnWave(5); }
  if (mode === "quest") spawnWave(5);
  show("start"); $("start").hidden = true; $("hud").hidden = false;
  G.running = true; fitCanvas(); loop();
  updateHud();
}

function fitCanvas() {
  const d = Math.min(devicePixelRatio || 1, 2);
  G.view.width = innerWidth * d; G.view.height = innerHeight * d;
  G.ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener("resize", () => { if (G.running) fitCanvas(); });

function detect() {
  const now = performance.now();
  if (!G.detector || G.cam.readyState < 2) return;
  const ts = Math.max(now, G.lastTs + 1); G.lastTs = ts;
  try {
    const res = G.detector.detectForVideo(G.cam, ts);
    G.boxes = res.detections.map(d => {
      const b = d.boundingBox; return { x: b.originX, y: b.originY, w: b.width, h: b.height };
    });
  } catch {}
}

function fire() {
  if (!G.running || !G.me.alive) return;
  const now = performance.now();
  if (now < G.reloadUntil || G.clip <= 0) { if (G.clip <= 0) reload(); return; }
  G.clip--; G.flashUntil = now + FIRE_MS; vibrate(15); updateHud();
  const W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2;

  if (G.mode === "duel") {
    const map = coverMap(G.cam.videoWidth || W, G.cam.videoHeight || H, W, H);
    for (const raw of G.boxes) {
      if (bandOnBox(raw, G.foe.band) < BAND_MIN) continue;      // не соперник — мимо
      const zone = zoneAt(map(raw), cx, cy);
      if (zone) { send({ t: "hit", zone }); banner("🎯", ""); return; }
    }
  } else {                                                      // solo / quest — боты
    for (const bot of G.bots) {
      if (bot.dead) continue;
      const bx = bot.x * W, by = bot.y * H, r = bot.r * Math.min(W, H);
      if (Math.hypot(cx - bx, cy - by) <= r) {
        bot.hp--; bot.flash = now + 120;
        if (bot.hp <= 0) { bot.dead = true; bot.gone = now + 400; onBotDown(); }
        return;
      }
    }
  }
}

function reload() {
  if (G.clip === CLIP) return;
  G.reloadUntil = performance.now() + RELOAD_MS;
  setTimeout(() => { G.clip = CLIP; updateHud(); }, RELOAD_MS);
  updateHud();
}

// ---------- боты ----------
function spawnWave(n) {
  G.bots = []; G.wave++;
  for (let i = 0; i < n; i++) G.bots.push({
    x: 0.15 + Math.random() * 0.7, y: 0.2 + Math.random() * 0.45,
    vx: (Math.random() - 0.5) * 0.12, vy: (Math.random() - 0.5) * 0.06,
    r: 0.07, hp: 2, dead: false, flash: 0,
  });
}
function stepBots(dt) {
  for (const b of G.bots) {
    if (b.dead) continue;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.x < 0.12 || b.x > 0.88) b.vx *= -1;
    if (b.y < 0.15 || b.y > 0.7) b.vy *= -1;
  }
}
function onBotDown() {
  vibrate(30);
  if (G.mode === "solo") { G.myKills++; updateHud(); if (G.bots.every(b => b.dead)) spawnWave(5 + G.wave); }
  else if (G.mode === "quest") { if (G.bots.every(b => b.dead)) { banner("Дроны сбиты", "Вскрой тайник"); setTimeout(() => startCrack(), 700); } }
}

// ---------- отрисовка ----------
let prevT = performance.now();
function loop() {
  if (!G.running) return;
  const now = performance.now(), dt = Math.min(0.05, (now - prevT) / 1000); prevT = now;
  if (G.mode === "duel") detect(); else stepBots(dt);
  G.me.tick(now);
  draw(now);
  requestAnimationFrame(loop);
}

function draw(now) {
  const ctx = G.ctx, W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2;
  ctx.clearRect(0, 0, W, H);

  if (G.mode === "duel") {
    const map = coverMap(G.cam.videoWidth || W, G.cam.videoHeight || H, W, H);
    for (const raw of G.boxes) {
      const valid = bandOnBox(raw, G.foe.band) >= BAND_MIN;
      if (!valid && G.foe.band !== "none") continue;
      const b = map(raw);
      ctx.lineWidth = 3; ctx.strokeStyle = "#ff3d52cc";
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      tag(ctx, b.x + b.w / 2, b.y - 10, G.foe.nick, G.foe.hp);
    }
  } else {
    for (const bot of G.bots) {
      if (bot.dead) { if (now < bot.gone) boom(ctx, bot.x * W, bot.y * H, (bot.gone - now) / 400); continue; }
      drone(ctx, bot.x * W, bot.y * H, bot.r * Math.min(W, H), now < bot.flash);
    }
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
function drone(ctx, x, y, r, hot) {
  ctx.fillStyle = hot ? "#fff" : "#1b2230"; ctx.strokeStyle = "#ff3d52"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#ff3d52"; ctx.beginPath(); ctx.arc(x, y, r * 0.4, 0, 7); ctx.fill();
  ctx.fillStyle = "#000a"; round(ctx, x - 26, y - r - 24, 52, 18, 6); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = "700 12px system-ui"; ctx.textAlign = "center"; ctx.fillText("Дрон", x, y - r - 11);
}
function boom(ctx, x, y, k) {
  ctx.strokeStyle = `rgba(255,120,40,${k})`; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(x, y, (1 - k) * 60 + 10, 0, 7); ctx.stroke();
}
function round(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

// ---------- HUD, попадания ----------
function updateHud() {
  $("score").innerHTML = G.mode === "duel"
    ? `${G.myKills} : ${G.me.deaths}<div><small>${esc(G.foe.nick)} · до ${WIN} попаданий</small></div>`
    : G.mode === "solo" ? `${G.myKills}<div><small>попаданий</small></div>`
      : "";
  $("info").textContent = G.mode === "quest" ? "Сбей все дроны у тайника" : "";
  $("hp").querySelector("b").textContent = Math.max(0, G.me.hp);
  $("hp").querySelector("i").style.width = Math.max(0, G.me.hp) + "%";
  $("ammo").querySelector("b").textContent = performance.now() < G.reloadUntil ? "…" : `${G.clip}/${CLIP}`;
}
function hurt(dead) {
  const el = $("hurt"); el.classList.toggle("dead", dead && !G.me.alive);
  el.style.opacity = "1"; setTimeout(() => { if (G.me.alive) el.style.opacity = "0"; }, 180);
  if (dead) banner("Тебя выбили", "Возрождение через 5 с");
  updateHud();
}
let bannerT;
function banner(big, small) {
  $("big").innerHTML = `${esc(big)}${small ? `<div><small>${esc(small)}</small></div>` : ""}`;
  clearTimeout(bannerT); bannerT = setTimeout(() => { $("big").innerHTML = ""; }, 1200);
}

function endGame(text) {
  G.running = false;
  show("over"); $("overText").textContent = text;
  $("overScore").textContent = G.mode === "duel"
    ? `Твои попадания: ${G.myKills} · соперник: ${G.foe.deaths}`
    : G.mode === "solo" ? `Сбито дронов: ${G.myKills}` : "Квест пройден!";
}

function fail(msg) { show("start"); $("start").hidden = false; const e = $("err"); e.hidden = false; e.textContent = msg; }

// ---------- квест: датчики + миникарта ----------
async function startQuest() {
  readStart();
  $("err").hidden = true;
  try { await ensureSensors(); }
  catch { return fail("Для квеста нужны геолокация и датчик поворота. Разреши их в настройках Safari."); }
  if (!G.pos) { show("start"); $("start").hidden = false; }
  // Ждём первую точку GPS, затем строим маршрут.
  show("map"); $("mapStage").textContent = "Жду GPS…"; $("mapBrief").textContent = "Выйди на открытое место, чтобы поймать спутники.";
  G.defendDone = false; G.defending = false;
  waitFix().then(() => { G.quest = new Quest(G.pos); G.mode = "quest"; questStage(); mapLoop(); })
    .catch(() => fail("Не удалось поймать GPS. Попробуй на улице."));
}

function onOrient(e) {
  const h = e.webkitCompassHeading ?? (e.alpha != null ? 360 - e.alpha : null);
  if (h != null) G.heading = h;
}
// Обязательна только геолокация. Компас — по возможности: без него стрелка
// всё равно указывает направление, просто карта не вращается вслед за телефоном.
function ensureSensors() {
  return new Promise((res, rej) => {
    (async () => {
      try {
        if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
          const p = await DeviceOrientationEvent.requestPermission();
          if (p === "granted") addEventListener("deviceorientation", onOrient, true);
        } else if (typeof DeviceOrientationEvent !== "undefined") {
          addEventListener("deviceorientation", onOrient, true);
        }
      } catch {}
      if (!navigator.geolocation) return rej();
      try {
        G.geoWatch = navigator.geolocation.watchPosition(
          p => { G.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }; },
          () => {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
        res();
      } catch { rej(); }
    })();
  });
}
function waitFix() {
  return new Promise((res, rej) => {
    const t0 = Date.now(); const iv = setInterval(() => {
      if (G.pos) { clearInterval(iv); res(); }
      else if (Date.now() - t0 > 20000) { clearInterval(iv); rej(); }
    }, 300);
  });
}

function questStage() {
  if (G.quest.done) return;
  const leg = G.quest.leg;
  $("mapStage").textContent = `${G.quest.stage + 1}/${LEGS.length} · ${leg.name}`;
  $("mapBrief").textContent = leg.brief;
}

// Единый цикл квеста. Обрабатывает приход на точку только когда карта видна,
// поэтому во время боя/взлома (карта скрыта) событие не срабатывает повторно.
function mapLoop() {
  if (G.mode !== "quest" || G.quest.done) return;
  const leg = G.quest.leg;
  if (!$("map").hidden && G.pos) {
    const dist = G.quest.distance(G.pos);
    $("mapDist").textContent = dist > 1000 ? (dist / 1000).toFixed(1) + " км" : Math.round(dist) + " м";
    $("mapHint").textContent = G.pos.acc ? `Точность GPS ±${Math.round(G.pos.acc)} м` : "";
    drawRadar(G.quest.bearingFrom(G.pos), dist);
    if (G.quest.arrived(G.pos)) {
      if (leg.event === "defend" && !G.defendDone && !G.defending) { startDefend(); }
      else {
        const next = G.quest.advance();
        if (next === "win") return finishQuest();
        banner("На месте!", LEGS[G.quest.stage].name);
        questStage();
      }
    }
  }
  $("map").hidden ? setTimeout(mapLoop, 300) : requestAnimationFrame(mapLoop);
}

function startDefend() {
  G.defending = true;     // срабатывает один раз, пока камера асинхронно запускается
  banner("Цель рядом", "Подними камеру и сбей дроны");
  enterCombat("quest");   // прячет карту, показывает HUD, спавнит волну ботов
}

function drawRadar(bearingToWp, dist) {
  const c = $("radar"), g = c.getContext("2d"), S = c.width, cx = S / 2, cy = S / 2;
  g.clearRect(0, 0, S, S);
  g.strokeStyle = "#263247"; g.lineWidth = 2;
  for (const r of [60, 110, 150]) { g.beginPath(); g.arc(cx, cy, r, 0, 7); g.stroke(); }
  // Север относительно направления взгляда (телефон смотрит вверх экрана).
  const up = -G.heading * Math.PI / 180;
  g.save(); g.translate(cx, cy); g.rotate(up);
  g.fillStyle = "#64748b"; g.font = "bold 14px system-ui"; g.textAlign = "center";
  g.fillText("С", 0, -130); g.restore();
  // Стрелка к цели.
  const a = (bearingToWp - G.heading) * Math.PI / 180;
  const rr = Math.min(135, 40 + dist / 4);
  const tx = cx + Math.sin(a) * rr, ty = cy - Math.cos(a) * rr;
  g.strokeStyle = "#37e39b"; g.lineWidth = 6; g.lineCap = "round";
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(tx, ty); g.stroke();
  g.fillStyle = "#37e39b"; g.beginPath(); g.arc(tx, ty, 11, 0, 7); g.fill();
  g.fillStyle = "#0a0d14"; g.beginPath(); g.arc(tx, ty, 4, 0, 7); g.fill();
  g.fillStyle = "#ff6a1f"; g.beginPath(); g.arc(cx, cy, 7, 0, 7); g.fill();   // игрок
}

function finishQuest() {
  G.mode = "done"; stopGeo();
  show("over"); $("overText").textContent = "Квест пройден!";
  $("overScore").textContent = "Ты прошёл маршрут, сбил дроны, вскрыл тайник и ушёл на базу.";
}
function stopGeo() { if (G.geoWatch != null) { navigator.geolocation.clearWatch(G.geoWatch); G.geoWatch = null; } }

// ---------- мини-игра: взлом тайника ----------
function startCrack() {
  G.running = false; $("hud").hidden = true;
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
  if (r === "miss") { vibrate(60); $("crackState").textContent = "Мимо! Соберись."; }
  else if (r === "hit") { vibrate(20); $("crackState").textContent = "Есть! Ещё."; }
  else {                                   // open
    vibrate([40, 40, 80]); $("crackState").textContent = "Тайник вскрыт!";
    G.crack = null;
    setTimeout(() => {
      $("crack").hidden = true;
      G.defendDone = true;                 // mapLoop (он жив) увидит это и поведёт на базу
      banner("Добыча у тебя", "Уходи на базу");
      show("map");                         // questStage обновит тексты при переходе
    }, 900);
  }
});

// ---------- общий ввод: тап по экрану = выстрел ----------
G.view.addEventListener("pointerdown", e => { e.preventDefault(); fire(); });
$("reload").onclick = e => { e.stopPropagation(); reload(); };
$("exit").onclick = () => location.reload();

// ---------- кнопки ----------
$("go").onclick = () => host();
$("solo").onclick = () => { readStart(); enterCombat("solo"); };
$("quest").onclick = () => startQuest();
$("mapQuit").onclick = () => location.reload();
$("again").onclick = () => location.reload();
$("leave").onclick = () => location.reload();
$("cancel").onclick = () => location.reload();

// ---------- тестовый хук (включается только через ?test в адресе) ----------
if (new URLSearchParams(location.search).has("test"))
  window.__LT = { G, onBotDown, startCrack, spawnWave };

// ---------- старт ----------
paintBands();
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get("j")) {
  $("lead").textContent = "Тебя позвали в дуэль. Введи ник и жми «В бой».";
  $("go").textContent = "В бой"; $("quest").hidden = true; $("solo").hidden = true;
  $("go").onclick = () => join(hash.get("j"));
}
