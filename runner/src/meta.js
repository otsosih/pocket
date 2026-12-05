/* «ДВОРЫ» — G.Meta : wallet, missions (multiplier ×1…×30), shop «ЛАРЁК» upgrades & consumables,
   word hunt «ДВОРЫ», daily gift, stats, «Тайник» mystery box. Persists in localStorage 'dvory:meta'.
   Listens to bus events (G.on). Emits: 'meta:change' {}, 'meta:mission' {m}, 'meta:set' {mult},
   'meta:letter' {ch, have}, 'meta:word' {reward}, 'meta:coins' {coins}. Works without THREE/bus/UI. */
window.G = window.G || {};
(function () {
  'use strict';
  var KEY = 'dvory:meta', WORD = ['Д', 'В', 'О', 'Р', 'Ы'], MAX_MULT = 30, MAX_LVL = 6;

  // ---------- upgrades / prices ----------
  var UP = {
    magnet: { name: 'МАГНИТ', sub: 'плеер «Электроника»', base: 10, step: 2.5 },
    jump:   { name: 'ТУРБО', sub: 'жвачка-прыгучка', base: 10, step: 2.5 },
    x2:     { name: '×2', sub: 'картридж 9999 в 1', base: 12, step: 3 },
    board:  { name: 'СКЕЙТ', sub: 'время катания', base: 15, step: 3 },
    fly:    { name: 'САЛЮТ', sub: 'полёт на ракете', base: 5, step: 0.6 }
  };
  var UP_ORDER = ['magnet', 'jump', 'x2', 'board', 'fly'];
  var UP_PRICE = [300, 700, 1500, 3000, 6000, 12000];
  var ITEMS = {
    skate:  { name: 'СКЕЙТ', sub: 'одноразовый заезд · 2× тап', price: 350 },
    skate5: { name: 'СКЕЙТЫ ×5', sub: 'оптом дешевле', price: 1500, give: ['skate', 5] },
    pie:    { name: 'ПИРОЖОК', sub: 'с капустой · ещё разок', price: 700 },
    pie5:   { name: 'ПИРОЖКИ ×5', sub: 'с картошкой · оптом', price: 3000, give: ['pie', 5] },
    box:    { name: 'ТАЙНИК', sub: 'что внутри — неизвестно', price: 1200 }
  };
  var ITEM_ORDER = ['skate', 'skate5', 'pie', 'pie5', 'box'];
  var DAILY = [
    { coins: 100 }, { skate: 1 }, { coins: 250 }, { pie: 1 }, { coins: 500 }, { box: 1 }, { coins: 1000, pie: 1 }
  ];

  // ---------- mission templates ----------
  // run:true = must be done within a single run (progress = best run); ev handlers return amount to add
  // (or {set:v} for absolute run value). reset: event names that zero the current-run value.
  function isT(re) { return function (d) { return d && re.test(String(d.type || '')); }; }
  var pipeT = isT(/pipe|труб|heat/i), laundryT = isT(/laund|бель/i), tramT = isT(/tram|trolley/i), trainT = isT(/elektr|train|wagon/i);
  function mv(d) { return d && d.speed > 0 && d.dt > 0 ? Math.min(d.speed * d.dt, 5) : 0; }
  function st() { return G.state || {}; }
  var T = [
    { id: 'coins_run', t: 'Собери {n} {монету|монеты|монет} за забег', run: 1, tiers: [100, 200, 300, 450, 600, 800, 1000], ev: { coin: 1 } },
    { id: 'coins_tot', t: 'Собери {n} {монету|монеты|монет}', tiers: [300, 600, 1000, 1500, 2500, 4000], ev: { coin: 1 } },
    { id: 'dist_run', t: 'Пробеги {n} м за забег', run: 1, tiers: [500, 800, 1200, 1600, 2200, 3000], ev: { tick: function (d) { return { set: d.dist || 0 }; } } },
    { id: 'dist_tot', t: 'Пробеги {n} м всего', tiers: [2000, 4000, 7000, 10000, 15000, 25000], ev: { tick: mv } },
    { id: 'jumps', t: 'Прыгни {n} {раз|раза|раз}', tiers: [20, 40, 70, 100, 150], ev: { jump: 1 } },
    { id: 'rolls', t: 'Подкатись {n} {раз|раза|раз}', tiers: [15, 30, 50, 80, 120], ev: { roll: 1 } },
    { id: 'jump_pipe', t: 'Перепрыгни {n} {трубу|трубы|труб}', tiers: [5, 10, 15, 25, 40], ev: { pass: function (d) { return pipeT(d) && d.how === 'jump' ? 1 : 0; } } },
    { id: 'roll_laundry', t: 'Подкатись под {n} {верёвку|верёвки|верёвок} с бельём', tiers: [3, 6, 10, 15, 25], ev: { pass: function (d) { return laundryT(d) && d.how === 'roll' ? 1 : 0; } } },
    { id: 'roll_run', t: 'Подкатись под {n} {препятствие|препятствия|препятствий} за забег', run: 1, tiers: [5, 10, 15, 25, 35], ev: { pass: function (d) { return d && d.how === 'roll' ? 1 : 0; } } },
    { id: 'jump_run', t: 'Перепрыгни {n} {препятствие|препятствия|препятствий} за забег', run: 1, tiers: [5, 10, 20, 30, 45], ev: { pass: function (d) { return d && d.how === 'jump' ? 1 : 0; } } },
    { id: 'dodge', t: 'Увернись от {n} {препятствия|препятствий|препятствий}', tiers: [30, 60, 100, 150, 250], ev: { pass: function (d) { return d && d.how === 'lane' ? 1 : 0; } } },
    { id: 'skate_dist', t: 'Проедь {n} м на скейте', tiers: [300, 600, 1000, 1500, 2500], ev: { tick: function (d) { return st().skating ? mv(d) : 0; } } },
    { id: 'skate_use', t: 'Встань на скейт {n} {раз|раза|раз}', tiers: [2, 4, 6, 10, 15], ev: { 'skate:start': 1 } },
    { id: 'grind', t: 'Прокатись по {n} {трубе|трубам|трубам}', tiers: [3, 5, 10, 15, 25], ev: { 'grind:start': 1 } },
    { id: 'grind_len', t: 'Прогринди {n} м', tiers: [20, 50, 100, 200, 350], ev: { 'grind:end': function (d) { return d && d.len > 0 ? d.len : 0; } } },
    { id: 'fly', t: 'Сорвись на ракете {n} {раз|раза|раз}', tiers: [1, 2, 3, 5, 8], ev: { 'fly:start': 1 } },
    { id: 'spring', t: 'Прыгни на батуте {n} {раз|раза|раз}', tiers: [2, 4, 6, 10, 15], ev: { spring: 1 } },
    { id: 'roof_land', t: 'Приземлись на крышу {n} {раз|раза|раз}', tiers: [3, 6, 10, 15, 25], ev: { land: function (d) { return d && d.surface === 'roof' ? 1 : 0; } } },
    { id: 'roof_dist', t: 'Пробеги {n} м по крышам', tiers: [100, 250, 500, 800, 1200], ev: { tick: function (d) { var s = st(); return s.onGround && (d.y || s.y || 0) > 1.2 ? mv(d) : 0; } } },
    { id: 'trick', t: 'Сделай {n} {трюк|трюка|трюков} на скейте', tiers: [3, 6, 10, 20, 30], ev: { trick: 1 } },
    { id: 'power_any', t: 'Подбери {n} {бонус|бонуса|бонусов}', tiers: [3, 6, 10, 15, 25], ev: { power: 1 } },
    { id: 'power_magnet', t: 'Подбери плеер-магнит {n} {раз|раза|раз}', tiers: [2, 4, 6, 10], ev: { power: function (d) { return d && d.kind === 'magnet' ? 1 : 0; } } },
    { id: 'power_jump', t: 'Подбери жвачку «Турбо» {n} {раз|раза|раз}', tiers: [2, 4, 6, 10], ev: { power: function (d) { return d && d.kind === 'jump' ? 1 : 0; } } },
    { id: 'power_x2', t: 'Подбери картридж ×2 {n} {раз|раза|раз}', tiers: [2, 4, 6, 10], ev: { power: function (d) { return d && d.kind === 'x2' ? 1 : 0; } } },
    { id: 'tram', t: 'Уйди от {n} {трамвая|трамваев|трамваев}', tiers: [3, 6, 10, 15, 25], ev: { pass: function (d) { return tramT(d) ? 1 : 0; } } },
    { id: 'train', t: 'Увернись от {n} {электрички|электричек|электричек}', tiers: [2, 4, 8, 12, 20], ev: { pass: function (d) { return trainT(d) ? 1 : 0; } } },
    { id: 'clean', t: 'Пробеги {n} м не споткнувшись', run: 1, tiers: [300, 500, 800, 1200, 1600, 2200], ev: { tick: mv }, reset: ['stumble', 'crash'] },
    { id: 'nocoin', t: 'Пробеги {n} м, не взяв ни монеты', run: 1, tiers: [150, 250, 400, 600, 800], ev: { tick: mv }, reset: ['coin'] },
    { id: 'score_run', t: 'Набери {n} {очко|очка|очков} за забег', run: 1, tiers: [5000, 10000, 20000, 40000, 80000, 150000], ev: { 'run:end': function (d) { return { set: d && d.score || 0 }; } } },
    { id: 'runs', t: 'Сыграй {n} {забег|забега|забегов}', tiers: [3, 5, 10, 15, 25], ev: { 'run:start': 1 } },
    { id: 'letters', t: 'Найди {n} {букву|буквы|букв} «ДВОРЫ»', tiers: [1, 2, 3, 5, 8], ev: { letter: 1 } },
    { id: 'combo', t: 'Собери {n} {монету|монеты|монет} подряд', run: 1, tiers: [20, 40, 60, 100, 150], ev: { coin: function (d) { return { set: d && d.combo || 0 }; } } },
    { id: 'lanes_run', t: 'Смени полосу {n} {раз|раза|раз} за забег', run: 1, tiers: [30, 60, 100, 150, 220], ev: { lane: 1 } }
  ];
  var TBY = {}; T.forEach(function (t) { TBY[t.id] = t; });

  // ---------- state ----------
  function blank() {
    return {
      v: 1, coins: 0, migrated: false, mult: 1, sets: 0, missions: [],
      up: { magnet: 0, jump: 0, x2: 0, board: 0, fly: 0 }, skates: 1, pies: 1,
      letters: [0, 0, 0, 0, 0], words: 0, boxes: 0,
      daily: { last: '', streak: 0 },
      stats: { bestScore: 0, bestDist: 0, totalDist: 0, totalCoins: 0, runs: 0, tricks: 0, jumps: 0, grinds: 0, flights: 0, missions: 0, words: 0, boxes: 0, coinsSpent: 0 }
    };
  }
  var D = blank();
  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) {}
    if (raw) {
      try {
        var o = JSON.parse(raw), b = blank(), k;
        for (k in b) if (o[k] != null) {
          if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) { for (var j in o[k]) b[k][j] = o[k][j]; }
          else b[k] = o[k];
        }
        D = b;
      } catch (e) { D = blank(); }
    }
    if (!D.migrated) {
      try {
        var old = localStorage.getItem('dvory:coins');
        var n = old == null ? 0 : +JSON.parse(old);
        if (n > 0 && isFinite(n)) D.coins += Math.floor(n);
      } catch (e) {}
      D.migrated = true;
    }
    if (!Array.isArray(D.letters) || D.letters.length !== 5) D.letters = [0, 0, 0, 0, 0];
    D.mult = Math.max(1, Math.min(MAX_MULT, D.mult | 0));
    D.missions = (D.missions || []).filter(function (m) { return m && TBY[m.id]; });
    while (D.missions.length < 3) D.missions.push(newMission(D.missions));
    save(true);
  }
  var saveT = 0;
  function save(now) {
    if (!now) { if (!saveT) saveT = setTimeout(function () { saveT = 0; save(true); }, 800); return; }
    if (saveT) { clearTimeout(saveT); saveT = 0; }
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) {}
    try { localStorage.setItem('dvory:coins', JSON.stringify(D.coins)); } catch (e) {} // mirror for legacy readers
  }
  function emit(n, d) { try { if (G.emit) G.emit(n, d || {}); } catch (e) {} }
  function changed() { emit('meta:change', {}); }

  // ---------- missions ----------
  function newMission(existing) {
    var used = {}; (existing || []).forEach(function (m) { used[m.id] = 1; });
    var pool = T.filter(function (t) { return !used[t.id]; });
    var t = pool[Math.floor(Math.random() * pool.length)];
    var base = Math.floor((D.mult - 1) / 4), tier = Math.min(t.tiers.length - 1, base + (Math.random() < 0.35 ? 1 : 0));
    return { id: t.id, tier: tier, n: t.tiers[tier], p: 0, done: false };
  }
  function plural(n, a, b, c) { n = Math.abs(Math.floor(n)) % 100; var k = n % 10; return (n > 10 && n < 20) ? c : k === 1 ? a : (k >= 2 && k <= 4) ? b : c; }
  function mText(m) {
    var t = TBY[m.id]; if (!t) return '?';
    return t.t.replace('{n}', fmtN(m.n)).replace(/\{([^|}]+)\|([^|}]+)\|([^}]+)\}/g, function (_, a, b, c) { return plural(m.n, a, b, c); });
  }
  function fmtN(n) { return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  var run = { on: false, v: {}, conts: 0, dist: 0, letterAt: 300, coins: 0 };
  function bump(m, amt) {
    if (m.done || !amt) return;
    var t = TBY[m.id];
    if (t.run) {
      var cur = run.v[m.id] || 0;
      cur = (amt && typeof amt === 'object') ? Math.max(cur, amt.set) : cur + amt;
      run.v[m.id] = cur;
      if (cur > m.p) m.p = cur;
    } else {
      if (typeof amt === 'object') return;
      m.p += amt;
    }
    if (m.p >= m.n) complete(m);
  }
  function complete(m) {
    m.p = m.n; m.done = true; D.stats.missions++;
    var view = missionView(m);
    emit('meta:mission', { m: view });
    try { if (G.Audio && G.Audio.sfx) G.Audio.sfx('power'); } catch (e) {}
    if (D.missions.every(function (x) { return x.done; })) {
      // set complete → multiplier up, reward, new set
      D.sets++;
      if (D.mult < MAX_MULT) D.mult++;
      var reward = 100 + 50 * D.mult;
      D.coins += reward; D.boxes++;
      D.missions = []; while (D.missions.length < 3) D.missions.push(newMission(D.missions));
      run.v = {};
      emit('meta:set', { mult: D.mult, coins: reward, box: 1 });
    }
    save(true); changed();
  }
  function onEvent(name, d) {
    if (name === 'tick') {
      run.on = true;
      if (d && d.dist != null) run.dist = d.dist;
    }
    for (var i = 0; i < D.missions.length; i++) {
      var m = D.missions[i], t = TBY[m.id];
      if (!t || m.done) continue;
      if (t.reset && t.reset.indexOf(name) >= 0) run.v[m.id] = 0;
      var h = t.ev[name];
      if (h == null) continue;
      if (name !== 'run:start' && name !== 'run:end' && !run.on) continue;
      var a = typeof h === 'function' ? h(d || {}) : h;
      if (a) bump(m, a);
    }
  }

  // ---------- word hunt ----------
  function nextMissing() { for (var i = 0; i < 5; i++) if (!D.letters[i]) return i; return -1; }
  function onLetter(d) {
    var ch = d && d.ch, i = WORD.indexOf(ch);
    if (i < 0) i = nextMissing();
    if (i < 0) return;
    D.letters[i] = 1;
    emit('meta:letter', { ch: WORD[i], have: D.letters.slice() });
    if (nextMissing() < 0) {
      D.words++; D.stats.words++;
      var reward = { coins: 1000 + 250 * Math.min(D.words - 1, 8), box: 1 };
      D.coins += reward.coins; D.boxes++;
      D.letters = [0, 0, 0, 0, 0];
      emit('meta:word', { reward: reward, words: D.words });
      try { if (G.Audio && G.Audio.sfx) G.Audio.sfx('highscore'); } catch (e) {}
    }
    save(true); changed();
  }
  var letterTex = {};
  function letterTexture(ch) {
    if (letterTex[ch]) return letterTex[ch];
    var c = document.createElement('canvas'); c.width = c.height = 256;
    var g = c.getContext('2d'), cols = { 'Д': '#ff3fa4', 'В': '#38e8ff', 'О': '#ffd43a', 'Р': '#7dff4a', 'Ы': '#ff7a2a' }, col = cols[ch] || '#ff3fa4';
    var s = 7 + ch.charCodeAt(0) % 13; function r() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 190px Impact,"Arial Black","Liberation Sans",Arial,sans-serif';
    // soft spray halo
    g.save(); g.shadowColor = col; g.shadowBlur = 36; g.fillStyle = col; g.globalAlpha = 0.55; g.fillText(ch, 128, 136); g.restore();
    // overspray speckles
    for (var i = 0; i < 420; i++) {
      var a = r() * Math.PI * 2, rr = 40 + r() * 92;
      g.fillStyle = col; g.globalAlpha = 0.25 + r() * 0.5;
      g.fillRect(128 + Math.cos(a) * rr, 134 + Math.sin(a) * rr * 0.9, 1 + r() * 2.2, 1 + r() * 2.2);
    }
    g.globalAlpha = 1;
    g.lineJoin = 'round'; g.lineWidth = 16; g.strokeStyle = '#0d0d10'; g.strokeText(ch, 128, 136);
    g.fillStyle = col; g.fillText(ch, 128, 136);
    // highlight stripe
    g.save(); g.globalCompositeOperation = 'source-atop'; var gr = g.createLinearGradient(0, 50, 0, 220);
    gr.addColorStop(0, 'rgba(255,255,255,.75)'); gr.addColorStop(0.35, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.25)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); g.restore();
    // drips
    g.fillStyle = col;
    for (var k = 0; k < 4; k++) { var x = 70 + r() * 116, h = 14 + r() * 30; g.fillRect(x, 200, 4, h); g.beginPath(); g.arc(x + 2, 200 + h, 3.5, 0, 7); g.fill(); }
    var tex = new THREE.CanvasTexture(c);
    if ('colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace; else if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.userData = { col: col };
    return (letterTex[ch] = tex);
  }
  var haloTex = null;
  function halo() {
    if (haloTex) return haloTex;
    var c = document.createElement('canvas'); c.width = c.height = 128; var g = c.getContext('2d');
    var gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return (haloTex = new THREE.CanvasTexture(c));
  }
  function createLetter(ch) {
    if (typeof THREE === 'undefined') return null;
    ch = WORD.indexOf(ch) >= 0 ? ch : WORD[Math.max(0, nextMissing())];
    var grp = new THREE.Group(), tex = letterTexture(ch);
    var hm = new THREE.SpriteMaterial({ map: halo(), color: new THREE.Color(tex.userData.col), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    var h = new THREE.Sprite(hm); h.scale.set(2.6, 2.6, 1); h.renderOrder = 2; grp.add(h);
    var lm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    var s = new THREE.Sprite(lm); s.scale.set(1.5, 1.5, 1); s.renderOrder = 3; grp.add(s);
    var t0 = Math.random() * 10;
    s.onBeforeRender = function () {
      var t = performance.now() / 1000 + t0;
      s.position.y = Math.sin(t * 3) * 0.12;
      var k = 1.5 * (1 + Math.sin(t * 6) * 0.04); s.scale.set(k * (0.85 + 0.15 * Math.abs(Math.cos(t * 1.7))), k, 1);
      h.scale.setScalar(2.4 + Math.sin(t * 5) * 0.3); hm.opacity = 0.45 + Math.sin(t * 5) * 0.15;
    };
    grp.userData.kind = 'letter'; grp.userData.ch = ch; grp.name = 'letter_' + ch;
    return grp;
  }

  // ---------- daily ----------
  function dayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function dailyInfo() {
    var today = dayKey(), y = new Date(); y.setDate(y.getDate() - 1);
    if (D.daily.last === today) return null;
    var streak = D.daily.last === dayKey(y) ? D.daily.streak + 1 : 1;
    var day = ((streak - 1) % 7) + 1;
    return { day: day, streak: streak, reward: DAILY[day - 1], rewards: DAILY.slice() };
  }
  function grant(r) {
    if (!r) return;
    if (r.coins) D.coins += r.coins;
    if (r.skate) D.skates += r.skate;
    if (r.pie) D.pies += r.pie;
    if (r.box) D.boxes += r.box;
    if (r.letter) { var i = nextMissing(); if (i >= 0) onLetter({ ch: WORD[i] }); }
  }

  // ---------- box ----------
  var BOX_TABLE = [
    [30, { coins: 150 }], [22, { coins: 400 }], [10, { coins: 900 }], [3, { coins: 3000, jackpot: 1 }],
    [14, { skate: 1 }], [5, { skate: 3 }], [9, { pie: 1 }], [2, { pie: 3 }], [5, { letter: 1 }]
  ];
  function rewardLabel(r) {
    var a = [];
    if (r.coins) a.push(fmtN(r.coins) + ' монет');
    if (r.skate) a.push(r.skate > 1 ? 'скейты ×' + r.skate : 'скейт');
    if (r.pie) a.push(r.pie > 1 ? 'пирожки ×' + r.pie : 'пирожок');
    if (r.box) a.push('тайник');
    if (r.letter) a.push('буква «' + (r.ch || '?') + '»');
    return a.join(' + ');
  }

  // ---------- public ----------
  var M = {
    WORD: WORD, UPGRADES: UP_ORDER, ITEMS: ITEM_ORDER, MAX_LVL: MAX_LVL, MAX_MULT: MAX_MULT,
    // wallet
    coins: function () { return D.coins; },
    addCoins: function (n) {
      n = Math.floor(+n || 0); if (n <= 0) return D.coins;
      D.coins += n; save(true); emit('meta:coins', { coins: D.coins }); changed(); return D.coins;
    },
    spend: function (n) {
      n = Math.floor(+n || 0); if (n < 0 || D.coins < n) return false;
      D.coins -= n; D.stats.coinsSpent += n; save(true); emit('meta:coins', { coins: D.coins }); changed(); return true;
    },
    // missions
    scoreMult: function () { return D.mult; },
    missions: function () { return D.missions.map(missionView); },
    sets: function () { return D.sets; },
    skipMission: function (i, price) { // optional: replace a mission for coins
      if (!D.missions[i] || D.missions[i].done) return false;
      if (price && !M.spend(price)) return false;
      D.missions[i] = newMission(D.missions); save(true); changed(); return true;
    },
    // upgrades
    duration: function (kind) { var u = UP[kind]; if (!u) return 10; return +(u.base + u.step * (D.up[kind] || 0)).toFixed(2); },
    level: function (kind) { return D.up[kind] || 0; },
    upgradeInfo: function (kind) {
      var u = UP[kind]; if (!u) return null; var l = D.up[kind] || 0;
      return { kind: kind, name: u.name, sub: u.sub, level: l, max: MAX_LVL, dur: M.duration(kind), next: l < MAX_LVL ? +(u.base + u.step * (l + 1)).toFixed(2) : null, price: l < MAX_LVL ? UP_PRICE[l] : null };
    },
    buyUpgrade: function (kind) {
      var i = M.upgradeInfo(kind); if (!i || i.price == null) return false;
      if (!M.spend(i.price)) return false;
      D.up[kind] = i.level + 1; save(true); changed(); return true;
    },
    // consumables
    itemInfo: function (id) { var it = ITEMS[id]; if (!it) return null; return { id: id, name: it.name, sub: it.sub, price: it.price, have: id.indexOf('skate') === 0 ? D.skates : id.indexOf('pie') === 0 ? D.pies : D.boxes }; },
    buyItem: function (id) {
      var it = ITEMS[id]; if (!it || !M.spend(it.price)) return false;
      var g = it.give || [id, 1];
      if (g[0] === 'skate') D.skates += g[1]; else if (g[0] === 'pie') D.pies += g[1]; else if (g[0] === 'box') D.boxes += g[1];
      save(true); changed(); return true;
    },
    skateCount: function () { return D.skates; },
    useSkate: function () { if (D.skates <= 0) return false; D.skates--; save(true); changed(); return true; },
    pieCount: function () { return D.pies; },
    continueCost: function () { return Math.pow(2, run.conts); },
    continuesUsed: function () { return run.conts; },
    continueInfo: function () { var c = M.continueCost(); return { count: D.pies, cost: c, can: D.pies >= c, used: run.conts }; },
    canContinue: function () { return D.pies >= M.continueCost(); },
    useContinue: function () {
      var c = M.continueCost(); if (D.pies < c) return false;
      D.pies -= c; run.conts++; save(true); changed(); return true;
    },
    // word hunt
    letters: function () { return D.letters.slice(); },
    words: function () { return D.words; },
    nextLetter: function () {
      var i = nextMissing(); if (i < 0) return null;
      var dist = (G.state && G.state.dist != null) ? G.state.dist : run.dist;
      if (dist < run.letterAt) return null;
      run.letterAt = dist + 600 + Math.random() * 150;
      return WORD[i];
    },
    createLetter: createLetter,
    // daily
    dailyPending: dailyInfo,
    claimDaily: function () {
      var info = dailyInfo(); if (!info) return null;
      D.daily.last = dayKey(); D.daily.streak = info.streak;
      grant(info.reward); save(true); changed();
      return info;
    },
    // box
    boxes: function () { return D.boxes; },
    openBox: function () {
      if (D.boxes <= 0) return null;
      D.boxes--; D.stats.boxes++;
      var tot = 0, i; for (i = 0; i < BOX_TABLE.length; i++) tot += BOX_TABLE[i][0];
      var x = Math.random() * tot, r = BOX_TABLE[0][1];
      for (i = 0; i < BOX_TABLE.length; i++) { x -= BOX_TABLE[i][0]; if (x < 0) { r = BOX_TABLE[i][1]; break; } }
      r = JSON.parse(JSON.stringify(r));
      if (r.letter) { var k = nextMissing(); r.ch = WORD[k < 0 ? 0 : k]; }
      grant(r); r.label = rewardLabel(r);
      save(true); changed(); return r;
    },
    rewardLabel: rewardLabel,
    stats: function () { var o = {}; for (var k in D.stats) o[k] = D.stats[k]; return o; },
    reset: function () { D = blank(); D.migrated = true; D.missions = []; while (D.missions.length < 3) D.missions.push(newMission(D.missions)); save(true); changed(); },
    _debug: function () { return D; }
  };
  function missionView(m) { return { id: m.id, text: mText(m), n: m.n, p: Math.min(m.p, m.n), done: !!m.done, tier: m.tier, run: !!TBY[m.id].run }; }

  load();

  // ---------- bus ----------
  if (G.on) {
    var EVS = ['tick', 'coin', 'power', 'jump', 'land', 'roll', 'lane', 'stumble', 'crash', 'pass', 'skate:start', 'grind:start', 'grind:end', 'trick', 'fly:start', 'spring', 'letter'];
    EVS.forEach(function (n) { G.on(n, function (d) { onEvent(n, d); }); });
    G.on('letter', onLetter);
    G.on('run:start', function () {
      run.on = true; run.v = {}; run.conts = 0; run.dist = 0; run.coins = 0; run.letterAt = 250 + Math.random() * 300;
      D.stats.runs++; onEvent('run:start', {}); save();
    });
    G.on('run:continue', function () { run.on = true; });
    G.on('coin', function () { run.coins++; D.stats.totalCoins++; });
    G.on('jump', function () { D.stats.jumps++; });
    G.on('trick', function () { D.stats.tricks++; });
    G.on('grind:start', function () { D.stats.grinds++; });
    G.on('fly:start', function () { D.stats.flights++; });
    G.on('run:end', function (d) {
      d = d || {};
      onEvent('run:end', d);
      var dist = d.dist != null ? d.dist : run.dist;
      D.stats.totalDist += Math.floor(dist || 0);
      if ((d.score || 0) > D.stats.bestScore) D.stats.bestScore = Math.floor(d.score);
      if ((dist || 0) > D.stats.bestDist) D.stats.bestDist = Math.floor(dist);
      run.on = false; save(true); changed();
    });
    G.on('menu', function () { run.on = false; });
  }
  G.Meta = M;
})();
