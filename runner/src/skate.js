/* «ДВОРЫ» — rideable skateboard (G.Skate).
   Owns: the detailed board mesh (deck w/ kicktails + concave, grip tape print, trucks, 4 spinning urethane wheels),
   the ride state machine (mount → push → ride ⇄ ollie/grind/crouch → dismount | crash), board kinematics and the
   foot targets the hero rig (chars.js) solves its legs to (IK), so the feet really stay on the deck.
   Coordinates: "rider space" = hero root frame without lift: origin on the surface under the hero (S.x, S.y, 0),
   +Y up, forward (travel) = −Z, the board's nose points to −Z. Regular stance: left foot forward, chest faces +X.
   API (CONTRACT2): init({scene, hero, chaser}) · deploy(opts) · update(dt, ctx) · absorb() · active()
   extras: T (timings), rig (read by chars.js), placeBoard(root, handWorld), frac(), remaining(), stop(), reset(), extend(d).
   Core emits 'skate:start'/'skate:end'; this module emits 'trick' {name,label} and 'skate:mounted'. */
window.G = window.G || {};
(function () {
  'use strict';
  if (typeof THREE === 'undefined') return;
  const T = THREE, PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const sm = (a, b, x) => smooth((x - a) / (b - a));
  const lerp = (a, b, u) => a + (b - a) * u;
  const bump = (a, b, x) => { const u = (x - a) / (b - a); return u <= 0 || u >= 1 ? 0 : Math.sin(PI * u); };
  const emit = (n, d) => { try { G.emit && G.emit(n, d); } catch (e) { } };
  const sfx = (n, o) => { try { G.Audio && G.Audio.sfx && G.Audio.sfx(n, o); } catch (e) { } };

  /* ------------------------------------------------------------------ dimensions (metres) */
  const DIM = {
    half: 0.40, R: 0.105,              // deck 0.80 × 0.21, round nose/tail
    bottom: 0.080, th: 0.012,          // deck underside above ground in the flat middle, ply thickness
    kickStart: 0.235, kickRise: 0.058, // kicktails
    concave: 0.0055,
    truckZ: 0.18, wheelR: 0.027, wheelW: 0.032, axleX: 0.084,
  };
  const FOOT = { ankle: 0.08, fwd: 0.045 };   // hero sneaker: ankle pivot above sole / behind sole centre
  /* timings (s) — tweakable at runtime via G.Skate.T */
  const TM = {
    mount: 0.86, release: 0.10, drop: 0.30, bounce: 0.41, hop: 0.45, frontOn: 0.61, backOn: 0.68,
    push: 0.56, pushes: 2, settle: 0.40, repushAfter: 5.5, absorb: 0.34,
    pop: 0.085, level: 0.27, trickStart: 0.09, trickDur: 0.33, superTrickDur: 0.5,
    dismount: 0.74, ride: 15, crashLife: 1.7,
  };
  const deckKick = (a) => a <= DIM.kickStart ? 0 : DIM.kickRise * Math.pow((a - DIM.kickStart) / (DIM.half - DIM.kickStart), 1.55);
  const halfW = (a) => { const s = DIM.half - DIM.R; return a <= s ? DIM.R : Math.sqrt(Math.max(0, DIM.R * DIM.R - (a - s) * (a - s))); };
  const deckTop = (z) => DIM.bottom + DIM.th + deckKick(Math.abs(z));

  /* stance spots on the deck (board-local x,z) and foot yaw (rider-frame yaw of the sneaker; −π/2 = toes to +X) */
  const SP = {
    FRONT: { x: 0.0, z: -0.155, yaw: -PI / 2 + 0.34 },
    FRONT_M: { x: 0.0, z: -0.15, yaw: -PI / 2 + 0.62 },   // mount / push-ready (angled toward nose)
    FRONT_P: { x: 0.0, z: -0.13, yaw: -0.12 },            // pushing: points down the board
    NOSE: { x: 0.02, z: -0.27, yaw: -PI / 2 + 0.3 },      // ollie front-foot drag
    BACK: { x: 0.0, z: 0.19, yaw: -PI / 2 - 0.1 },
    TAIL: { x: 0.0, z: 0.335, yaw: -PI / 2 - 0.18 },
  };

  /* ------------------------------------------------------------------ materials & textures */
  function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c) { const t = new T.CanvasTexture(c); if (T.sRGBEncoding !== undefined) t.encoding = T.sRGBEncoding; t.anisotropy = 2; return t; }
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function mat(o) {
    if (G.Chars && G.Chars.toon) return G.Chars.toon(o);
    const p = { color: new T.Color(o.color !== undefined ? o.color : 0xffffff) };
    if (o.map) p.map = o.map;
    return new T.MeshLambertMaterial(p);
  }
  function gripCanvas() { // u = across (0 heel … 1 toe), v = along (canvas top = tail, bottom = nose)
    const W = 64, H = 256, c = mkCanvas(W, H), g = c.getContext('2d'), r = rng(7);
    g.fillStyle = '#18181a'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2600; i++) { const v = r() < 0.5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${0.05 + r() * 0.09})`; g.fillRect(r() * W, r() * H, 1, 1); }
    // worn patches where the feet live
    for (const y of [70, 175]) { const gr = g.createRadialGradient(32, y, 2, 32, y, 30); gr.addColorStop(0, 'rgba(90,90,90,0.22)'); gr.addColorStop(1, 'rgba(90,90,90,0)'); g.fillStyle = gr; g.fillRect(0, y - 30, W, 60); }
    // razor-cut stripe + spray tag near the tail
    g.fillStyle = '#c8c2b4'; g.fillRect(0, 118, W, 2);
    g.save(); g.translate(32, 40); g.rotate(-PI / 2);
    g.font = 'bold 15px "Arial Black","DejaVu Sans",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.9)'; g.strokeText('ДВОРЫ', 0, 0);
    g.fillStyle = '#e8402a'; g.fillText('ДВОРЫ', 0, 0);
    g.fillStyle = 'rgba(255,240,220,0.8)'; g.fillRect(-26, 8, 52, 1.5);
    g.restore();
    // drips + small sticker near the nose
    g.fillStyle = 'rgba(232,64,42,0.8)'; for (const x of [18, 27, 44]) g.fillRect(x, 54, 1.5, 6 + (x % 7));
    g.fillStyle = '#e9e2c9'; g.fillRect(22, 222, 20, 12); g.fillStyle = '#b52a1f'; g.fillRect(24, 224, 16, 3); g.fillRect(24, 229, 10, 2);
    return tex(c);
  }
  function bottomCanvas() {
    const W = 64, H = 256, c = mkCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#e9dfc4'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#b8261c'; for (let i = -2; i < 12; i++) { g.beginPath(); g.moveTo(0, i * 26); g.lineTo(W, i * 26 + 22); g.lineTo(W, i * 26 + 33); g.lineTo(0, i * 26 + 11); g.fill(); }
    g.fillStyle = '#e9dfc4'; g.fillRect(8, 86, 48, 84);
    g.fillStyle = '#161616'; g.save(); g.translate(32, 128); g.rotate(-PI / 2);
    g.font = 'bold 26px "Arial Black","DejaVu Sans",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ЗАРЯ', 0, 0); g.restore();
    g.fillStyle = '#b8261c'; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -PI / 2 + i * PI / 5, rr = i % 2 ? 6 : 14; g.lineTo(32 + Math.cos(a) * rr, 196 + Math.sin(a) * rr); } g.fill();
    for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(60,40,30,0.08)'; g.fillRect(Math.random() * W, Math.random() * H, 1, 1); }
    // scuffed tail & nose (board slides)
    g.fillStyle = 'rgba(150,110,70,0.5)'; g.fillRect(0, 0, W, 10); g.fillRect(0, H - 10, W, 10);
    return tex(c);
  }
  function wheelCanvas() { // stripe so the spin reads
    const c = mkCanvas(32, 8), g = c.getContext('2d');
    g.fillStyle = '#efe6c6'; g.fillRect(0, 0, 32, 8); g.fillStyle = '#b44a2a'; g.fillRect(0, 0, 7, 8); g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(16, 0, 3, 8);
    return tex(c);
  }
  let MAT = null;
  function mats() {
    if (MAT) return MAT;
    MAT = {
      grip: mat({ map: gripCanvas() }), bottom: mat({ map: bottomCanvas() }), ply: mat({ color: 0xc9a173 }),
      truck: mat({ color: 0xa9adb5 }), bush: mat({ color: 0xd8b23a }), wheel: mat({ map: wheelCanvas() }),
    };
    return MAT;
  }

  /* ------------------------------------------------------------------ board geometry (≈520 tris) */
  function deckGeometry() {
    const A = [0, 0.1, 0.19, 0.245, 0.29, 0.325, 0.353, 0.375, 0.392, 0.4];
    const Z = []; for (let i = A.length - 1; i > 0; i--) Z.push(-A[i]); for (const a of A) Z.push(a);
    const pos = [], uv = [], idx = [], groups = [];
    const v = (x, y, z, u, w) => { pos.push(x, y, z); uv.push(u, w); return pos.length / 3 - 1; };
    const n = Z.length;
    // top (grip): 5 points across with concave
    let start = idx.length; const S5 = [-1, -0.55, 0, 0.55, 1]; const top = [];
    for (let i = 0; i < n; i++) {
      const z = Z[i], a = Math.abs(z), w = halfW(a), y = deckTop(z), cv = DIM.concave * (1 - sm(0.27, 0.38, a) * 0.6);
      top.push(S5.map(s => v(s * w, y + cv * s * s, z, (s + 1) / 2, 1 - (z + DIM.half) / (2 * DIM.half))));
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 4; j++) { const a = top[i][j], b = top[i][j + 1], c = top[i + 1][j], d = top[i + 1][j + 1]; idx.push(a, c, b, b, c, d); }
    groups.push([start, idx.length - start, 0]);
    // bottom (graphic)
    start = idx.length; const S3 = [-1, 0, 1]; const bot = [];
    for (let i = 0; i < n; i++) {
      const z = Z[i], a = Math.abs(z), w = halfW(a), y = deckTop(z) - DIM.th, cv = DIM.concave * (1 - sm(0.27, 0.38, a) * 0.6);
      bot.push(S3.map(s => v(s * w, y + cv * s * s, z, (1 - s) / 2, 1 - (z + DIM.half) / (2 * DIM.half))));
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < 2; j++) { const a = bot[i][j], b = bot[i][j + 1], c = bot[i + 1][j], d = bot[i + 1][j + 1]; idx.push(a, b, c, b, d, c); }
    groups.push([start, idx.length - start, 1]);
    // sides (ply edge)
    start = idx.length;
    for (const side of [-1, 1]) {
      const col = [];
      for (let i = 0; i < n; i++) {
        const z = Z[i], a = Math.abs(z), w = halfW(a) * side, y = deckTop(z), cv = DIM.concave * (1 - sm(0.27, 0.38, a) * 0.6);
        col.push([v(w, y + cv, z, i / n, 1), v(w, y - DIM.th + cv, z, i / n, 0)]);
      }
      for (let i = 0; i < n - 1; i++) {
        const [a, b] = col[i], [c, d] = col[i + 1];
        if (side > 0) idx.push(a, d, c, a, b, d); else idx.push(a, c, d, a, d, b);
      }
    }
    groups.push([start, idx.length - start, 2]);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); for (const [s, c, m] of groups) g.addGroup(s, c, m);
    g.computeVertexNormals();
    return g;
  }
  function merge(parts) { // [geo, x,y,z, rx,ry,rz] → one non-indexed geometry
    const list = []; let n = 0;
    for (const [geo, x, y, z, rx, ry, rz] of parts) {
      const g = geo.index ? geo.toNonIndexed() : geo; geo !== g && geo.dispose();
      g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x || 0, y || 0, z || 0), new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)), new T.Vector3(1, 1, 1)));
      list.push(g); n += g.attributes.position.count;
    }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
    for (const g of list) { const c = g.attributes.position.count; pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += c; g.dispose(); }
    const bg = new T.BufferGeometry();
    bg.setAttribute('position', new T.BufferAttribute(pos, 3)); bg.setAttribute('normal', new T.BufferAttribute(nor, 3)); bg.setAttribute('uv', new T.BufferAttribute(uv, 2));
    bg.computeBoundingSphere(); return bg;
  }
  function createBoard() {
    const m = mats(), root = new T.Group(); root.name = 'skateboard';
    const deck = new T.Mesh(deckGeometry(), [m.grip, m.bottom, m.ply]); deck.castShadow = true; root.add(deck);
    const yA = DIM.wheelR, yB = DIM.bottom - 0.004; // axle, baseplate
    const tp = [], bp = [];
    for (const z of [-DIM.truckZ, DIM.truckZ]) {
      const k = z < 0 ? -1 : 1; // kingpins face the centre
      tp.push([new T.BoxGeometry(0.058, 0.008, 0.088), 0, yB, z]);                                    // baseplate
      tp.push([new T.BoxGeometry(0.15, 0.022, 0.03), 0, yA + 0.012, z, 0, 0, 0]);                   // hanger
      tp.push([new T.BoxGeometry(0.05, 0.03, 0.03), 0, yA + 0.03, z - k * 0.012, -k * 0.5, 0, 0]);   // hanger neck to pivot
      tp.push([new T.CylinderGeometry(0.0045, 0.0045, 0.205, 5, 1), 0, yA, z, 0, 0, PI / 2]);        // axle
      bp.push([new T.CylinderGeometry(0.014, 0.015, 0.03, 6, 1), 0, yB - 0.018, z - k * 0.02, -k * 0.45, 0, 0]); // bushings
    }
    const trucks = new T.Mesh(merge(tp), m.truck); trucks.castShadow = true; root.add(trucks);
    root.add(new T.Mesh(merge(bp), m.bush));
    const wheels = [];
    for (const z of [-DIM.truckZ, DIM.truckZ]) {
      const ax = new T.Group(); ax.position.set(0, yA, z); root.add(ax);
      const wm = new T.Mesh(merge([[new T.CylinderGeometry(DIM.wheelR, DIM.wheelR, DIM.wheelW, 8, 1), -DIM.axleX, 0, 0, 0, 0, PI / 2],
        [new T.CylinderGeometry(DIM.wheelR, DIM.wheelR, DIM.wheelW, 8, 1), DIM.axleX, 0, 0, 0, PI, PI / 2]]), m.wheel);
      wm.castShadow = true; ax.add(wm); wheels.push(ax);
    }
    let tris = 0; root.traverse(o => { if (o.isMesh) { const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    root.userData = { wheels, tris };
    return root;
  }

  /* ------------------------------------------------------------------ rig (read by chars.js) */
  const V = () => new T.Vector3(), Q = () => new T.Quaternion();
  const rig = {
    active: false, attached: false, visible: true, pose: '', t: 0,
    bp: V(), bq: Q(),                  // board transform, rider space
    feet: { L: { w: 0, p: V(), q: Q() }, R: { w: 0, p: V(), q: Q() } }, // ankle targets & sole orientation, rider space
    hand: 0, holdP: V(), holdQ: Q(), handP: new T.Vector3(0.3, 0.78, -0.08),
    yaw: 0, crouch: 0, spineX: 0, run: 0, arms: 'balance', armsK: 0, carve: 0, trick: '', u: 0, off: 0, kick: 0,
  };
  const _e = new T.Euler(0, 0, 0, 'YXZ'), _q = Q(), _q2 = Q(), _v = V(), _v2 = V(), _m = new T.Matrix4();
  const base = { p: V(), q: Q() };          // board without trick rotation (feet follow this one)
  const C = new T.Vector3(0, DIM.bottom + DIM.th * 0.5, 0); // deck centre (trick pivot)

  function setBase(x, y, z, pitch, yaw, roll, pivot) {
    _e.set(pitch || 0, yaw || 0, roll || 0, 'YXZ'); base.q.setFromEuler(_e);
    base.p.set(x, y, z);
    if (pivot) { _v.copy(pivot).applyQuaternion(base.q); base.p.add(pivot).sub(_v); }
    rig.bp.copy(base.p); rig.bq.copy(base.q);
  }
  function applyTrick(flip, shove) { // flip: roll about long axis (rad), shove: yaw about vertical (rad)
    if (!flip && !shove) return;
    _e.set(0, shove || 0, flip || 0, 'YXZ'); _q.setFromEuler(_e);
    rig.bq.copy(base.q).multiply(_q);
    _v.copy(C).applyQuaternion(base.q); _v2.copy(C).applyQuaternion(rig.bq);
    rig.bp.copy(base.p).add(_v).sub(_v2);
  }
  function footQ(q, yaw, pitch, parentQ) { _e.set(pitch || 0, yaw, 0, 'YXZ'); q.setFromEuler(_e); if (parentQ) q.premultiply(parentQ); return q; }
  function ankleFrom(f, cx, cy, cz) { _v.set(0, FOOT.ankle, FOOT.fwd).applyQuaternion(f.q); f.p.set(cx, cy, cz).add(_v); }
  /* foot on deck spot (uses base board, i.e. no flip), lifted `lift` m along rider up, dx/dz extra (rider) */
  function deckFoot(side, spot, w, lift, dx, dz, pitch) {
    const f = rig.feet[side]; f.w = w;
    footQ(f.q, spot.yaw, pitch || 0, base.q);
    _v2.set(spot.x, deckTop(spot.z) + (spot.z < 0 ? -0.001 : 0), spot.z).applyQuaternion(base.q).add(base.p);
    ankleFrom(f, _v2.x + (dx || 0), _v2.y + (lift || 0), _v2.z + (dz || 0));
    return f;
  }
  function groundFoot(side, x, y, z, yaw, w, pitch) { const f = rig.feet[side]; f.w = w; footQ(f.q, yaw, pitch || 0); ankleFrom(f, x, y, z); return f; }
  const _fa = { p: V(), q: Q() }, _tp = V(), _tq = Q();
  function blendFoot(side, u) { // blend current foot with snapshot _fa (u=0 → snapshot)
    const f = rig.feet[side]; f.p.lerpVectors(_fa.p, f.p, u); _q2.copy(_fa.q).slerp(f.q, u); f.q.copy(_q2);
  }
  function snapFoot(side) { _fa.p.copy(rig.feet[side].p); _fa.q.copy(rig.feet[side].q); }
  const HOLD_SIDE = { p: new T.Vector3(DIM.R - 0.01, DIM.bottom + DIM.th, 0.02), q: new T.Quaternion().setFromEuler(new T.Euler(0, 0, PI / 2 - 0.08)) };
  const HOLD_NOSE = { p: new T.Vector3(0, DIM.bottom + 0.03, -0.33), q: new T.Quaternion().setFromEuler(new T.Euler(1.25, 0.25, 0.15, 'YXZ')) };
  function hold(h, w) { rig.hand = w; rig.holdP.copy(h.p); rig.holdQ.copy(h.q); }

  /* ------------------------------------------------------------------ state */
  let scene = null, hero = null, board = null;
  const st = { phase: 'off', t: 0, ride: 0, dur: TM.ride, total: 0, pushes: TM.pushes, sinceAir: 0, absorb: 0, carve: 0, trick: 'ollie', super: false, jumpPending: false,
    lastPush: 0, relP: V(), relQ: Q(), relSet: false, grind: false, wheelAng: 0, airStartY: 0, fly: false, extra: 0, landJolt: 0 };
  const debris = { on: false, t: 0, v: V(), w: V(), obj: null };

  function ensureBoard() { if (!board) board = createBoard(); return board; }
  function attach() {
    ensureBoard(); if (!hero) return;
    if (board.parent !== hero.root) { board.parent && board.parent.remove(board); hero.root.add(board); }
    board.scale.setScalar(1); board.visible = true; rig.attached = true;
  }
  function go(phase) { st.phase = phase; st.t = 0; }
  function finish(reason) {
    st.phase = 'off'; rig.active = false; rig.attached = false; rig.pose = '';
    if (board && reason !== 'crash') { board.visible = false; board.parent && board.parent.remove(board); }
  }
  function fling(speed) { // detach & tumble away (crash absorbed / run ended)
    if (!board || !hero) return;
    const sc = scene || hero.root.parent; if (!sc) { board.visible = false; return; }
    hero.root.updateMatrixWorld(true); sc.attach(board);
    const side = (G.state && G.state.x > 0.5) ? -1 : (G.state && G.state.x < -0.5) ? 1 : (Math.random() < 0.5 ? -1 : 1);
    debris.on = true; debris.t = 0; debris.speed = speed || 13;
    debris.v.set(side * (1.6 + Math.random()), 5.2 + Math.random() * 1.5, -3.5 - Math.random() * 2);
    debris.w.set(-9 - Math.random() * 6, (Math.random() - 0.5) * 10, side * (6 + Math.random() * 6));
    board.visible = true;
  }
  function updateDebris(dt, speed) {
    if (!debris.on || !board) return;
    debris.t += dt; const v = debris.v, p = board.position;
    v.y -= 19 * dt; p.addScaledVector(v, dt);
    _e.set(debris.w.x * dt, debris.w.y * dt, debris.w.z * dt, 'XYZ'); _q.setFromEuler(_e); board.quaternion.multiply(_q);
    if (p.y < 0.03 && v.y < 0) { // bounce: ground drags it back toward the camera (world scrolls at speed)
      p.y = 0.03; v.y = -v.y * 0.38; v.z += ((speed || debris.speed) - v.z) * 0.55; v.x *= 0.6; debris.w.multiplyScalar(0.55);
      if (Math.abs(v.y) > 1.2) sfx('land', { vol: 0.4 });
    }
    const life = TM.crashLife;
    if (debris.t > life - 0.3) board.scale.setScalar(Math.max(0.01, (life - debris.t) / 0.3));
    if (debris.t > life || p.z > 14) { debris.on = false; board.visible = false; board.parent && board.parent.remove(board); board.scale.setScalar(1); }
  }
  function reset() {
    debris.on = false; st.phase = 'off'; rig.active = false; rig.attached = false;
    if (board) { board.visible = false; board.parent && board.parent.remove(board); board.scale.setScalar(1); }
  }

  /* ------------------------------------------------------------------ phases → rig */
  function common() { rig.hand = 0; rig.run = 0; rig.kick = 0; rig.arms = 'balance'; rig.trick = ''; }
  function wobble(sp) {
    const w = clamp((sp - 8) / 20, 0, 1), t = st.total;
    return { roll: Math.sin(t * 7.3) * 0.010 * w + Math.sin(t * 13.1) * 0.004 * w + Math.sin(t * 2.3) * 0.006, yaw: Math.sin(t * 1.9) * 0.012 * w };
  }
  function absorbDip() { // quick compression then recovery after a landing (0..1)
    const a = st.absorb; if (a <= 0) return 0; const u = 1 - a;
    return u < 0.22 ? u / 0.22 : 1 - smooth((u - 0.22) / 0.78);
  }
  const STANCE_YAW = -PI / 2 + 0.13;

  function phaseMount() {
    const t = st.t;
    rig.run = 1 - sm(TM.hop - 0.02, TM.hop + 0.06, t);
    // body: two quick steps, hop, sideways landing, absorb
    rig.yaw = lerp(0, -1.0, sm(TM.hop, TM.frontOn, t));
    const hopUp = 0.11 * bump(TM.hop - 0.02, TM.frontOn + 0.02, t);
    const land = bump(TM.frontOn - 0.02, TM.mount + 0.05, t);
    rig.crouch = -hopUp + 0.17 * land + 0.11 * sm(TM.frontOn, TM.mount, t) * (1 - land * 0.3);
    rig.spineX = -0.1 - 0.22 * land;
    rig.arms = t < TM.release + 0.06 ? 'carry' : t < TM.hop ? 'run' : 'mount';
    rig.u = t;
    // board
    if (t < TM.release) {
      hold(HOLD_SIDE, 1); st.relSet = false;
      setBase(0.30, 0.3, -0.05, 0, 0, PI / 2); // fallback (chars puts it into the hand)
    } else {
      if (!st.relSet) { // capture where the hand let go
        st.relSet = true; _v.copy(HOLD_SIDE.p).applyQuaternion(HOLD_SIDE.q);
        st.relP.copy(rig.handP).sub(_v); if (!(st.relP.y > 0.1 && st.relP.y < 1.4)) st.relP.set(0.3, 0.42, -0.1);
      }
      const zRoll = (t < TM.drop ? -0.5 : lerp(-0.55, 0.0, sm(TM.drop, TM.frontOn, t)));
      if (t < TM.drop) {
        const u = (t - TM.release) / (TM.drop - TM.release);
        const y = st.relP.y * (1 - u * u);
        setBase(lerp(st.relP.x, 0.03, smooth(u)), y, lerp(st.relP.z, -0.5, u), -0.08 * Math.sin(PI * u), 0.12 * Math.sin(PI * u), (PI / 2 - 0.08) * (1 - smooth(u * 1.08)));
      } else {
        const b = bump(TM.drop, TM.bounce, t);
        setBase(0.03 * (1 - sm(TM.drop, TM.frontOn, t)), 0.032 * b, zRoll, 0.07 * b, 0.05 * (1 - sm(TM.drop, TM.frontOn, t)), 0, null);
      }
    }
    // feet: run (FK) → reach for the deck → plant front then back
    const fw = sm(TM.hop + 0.02, TM.hop + 0.1, t), bw = sm(TM.hop + 0.05, TM.hop + 0.14, t);
    deckFoot('L', SP.FRONT_M, fw, 0.2 * (1 - sm(TM.hop, TM.frontOn, t)));
    deckFoot('R', SP.BACK, bw, 0.26 * (1 - sm(TM.hop + 0.02, TM.backOn, t)), 0, 0.05 * (1 - sm(TM.hop, TM.backOn, t)));
    if (t >= TM.frontOn - 0.01 && !st.mountSfx) { st.mountSfx = true; sfx('land', { vol: 0.35 }); emit('skate:mounted', {}); }
  }

  function pushFootR(u, w) { // one kick-push cycle for the back foot (rider space)
    let x = 0.25, y = 0, z, pitch = 0;
    if (u < 0.22) { const v = u / 0.22; z = lerp(-0.02, -0.17, v); y = 0.1 * (1 - smooth(v)); }
    else if (u < 0.62) { const v = (u - 0.22) / 0.4; z = lerp(-0.17, 0.5, v); pitch = -0.5 * sm(0.55, 1, v); }
    else { const v = (u - 0.62) / 0.38; z = lerp(0.5, -0.02, smooth(v)); y = 0.17 * Math.sin(PI * Math.min(1, v * 1.1)); pitch = -0.5 * (1 - smooth(v * 2)); x = 0.25 - 0.06 * Math.sin(PI * v); }
    groundFoot('R', x, y, z, -0.18, w, pitch);
    return u >= 0.22 && u < 0.62;
  }
  function phasePush(sp) {
    const t = st.t, n = st.pushes, cyc = TM.push, pushT = n * cyc, wob = wobble(sp);
    rig.arms = 'push';
    if (t < pushT) {
      const c = Math.floor(t / cyc), u = (t - c * cyc) / cyc;
      const shift = sm(0, 0.2, t);
      setBase(0, 0, 0.12 * shift, 0, wob.yaw, wob.roll * 0.5);
      rig.yaw = lerp(st.pushYaw0, -0.28, sm(0, 0.22, t));
      const contact = u >= 0.22 && u < 0.62 ? Math.sin(PI * (u - 0.22) / 0.4) : 0;
      rig.crouch = 0.15 + 0.12 * contact + 0.04 * (1 - shift);
      rig.spineX = -0.2 - 0.12 * contact;
      rig.u = u;
      // front foot pivots on the deck from mount angle to pointing down the board
      const fy = lerp(st.pushFootYaw0, SP.FRONT_P.yaw, sm(0.02, 0.2, t));
      deckFoot('L', { x: 0, z: lerp(SP.FRONT_M.z, SP.FRONT_P.z, shift), yaw: fy }, 1, 0);
      // back foot: first leaves the deck, then pushes
      const onGround = pushFootR(u, 1);
      if (c === 0 && u < 0.22) { _tp.copy(rig.feet.R.p); _tq.copy(rig.feet.R.q); deckFoot('R', SP.BACK, 1, 0); snapFoot('R'); rig.feet.R.p.copy(_tp); rig.feet.R.q.copy(_tq); blendFoot('R', sm(0, 0.18, u)); rig.feet.R.p.y += 0.06 * bump(0, 0.22, u); }
      st.speedPush = onGround ? 1 : st.speedPush * 0.98;
    } else {
      // settle into riding stance: foot back onto the bolts, front foot swivels, shoulders close
      const s = (t - pushT) / TM.settle, e = smooth(s);
      setBase(0, 0, 0.12 * (1 - e), 0, wob.yaw, wob.roll);
      rig.yaw = lerp(-0.28, STANCE_YAW, e);
      rig.crouch = lerp(0.15, 0.11, e) + 0.05 * bump(0.6, 1, s);
      rig.spineX = lerp(-0.2, -0.12, e);
      deckFoot('L', { x: 0, z: lerp(SP.FRONT_P.z, SP.FRONT.z, e), yaw: lerp(SP.FRONT_P.yaw, SP.FRONT.yaw, sm(0.1, 0.8, s)) }, 1, 0);
      pushFootR(0.98, 1); snapFoot('R');
      deckFoot('R', SP.BACK, 1, 0.16 * bump(0, 0.85, s)); blendFoot('R', sm(0.0, 0.85, s));
      rig.u = 1;
      if (s >= 1) { go('ride'); st.lastPush = 0; }
    }
  }

  function phaseRide(sp, ctx) {
    const wob = wobble(sp), dip = absorbDip();
    const carve = st.carve;
    setBase(0, 0, 0, 0, carve * 0.1 + wob.yaw, -carve * 0.2 + wob.roll);
    rig.yaw = STANCE_YAW; rig.crouch = 0.11 + 0.15 * dip + 0.012 * Math.sin(st.total * 2.2) + Math.abs(carve) * 0.05;
    rig.spineX = -0.12 - 0.18 * dip - Math.abs(carve) * 0.06;
    rig.arms = 'balance'; rig.u = st.total;
    deckFoot('L', SP.FRONT, 1, 0); deckFoot('R', SP.BACK, 1, 0);
  }
  function phaseCrouch(sp) {
    const wob = wobble(sp), e = sm(0, 0.12, st.t);
    setBase(0, 0, 0, 0, wob.yaw, wob.roll);
    rig.yaw = STANCE_YAW; rig.crouch = lerp(0.11, 0.47, e); rig.spineX = lerp(-0.12, -0.62, e); rig.arms = 'grab'; rig.u = e;
    deckFoot('L', SP.FRONT, 1, 0); deckFoot('R', SP.BACK, 1, 0);
  }
  function phaseGrind() {
    const t = st.t, j = Math.sin(st.total * 41) * 0.006 + Math.sin(st.total * 23) * 0.004;
    setBase(0, -0.036 + j * 0.5, 0, 0.035 + j, Math.sin(st.total * 3) * 0.02, j);
    rig.yaw = STANCE_YAW + 0.05; rig.crouch = 0.2 + 0.08 * (1 - sm(0, 0.2, t)); rig.spineX = -0.22; rig.arms = 'wide'; rig.u = t;
    deckFoot('L', SP.FRONT, 1, 0); deckFoot('R', SP.BACK, 1, 0);
  }
  function phaseAir(sp, ctx) {
    const t = st.t, vy = ctx.vy !== undefined ? ctx.vy : 0, tr = st.trick;
    const pop = tr !== 'drop';
    // board height under the hero (rider space): knees tuck up after the pop, extend again while falling
    const tuckH = st.super ? 0.4 : 0.32;
    let h = pop ? tuckH * sm(0, TM.level, t) : 0.06 * sm(0, 0.2, t);
    if (vy < 0) h *= 1 - smooth(-vy / (st.super ? 12 : 9.5)) * 0.9;
    rig.tuck = h;
    // pitch: tail snap (nose up, pivot at tail), then level out with a small overshoot
    let pitch = 0;
    if (pop) pitch = t < TM.pop ? 0.46 * smooth(t / TM.pop) : 0.46 * (1 - smooth((t - TM.pop) / (TM.level - TM.pop))) - 0.05 * bump(TM.level - 0.05, TM.level + 0.18, t);
    const wob = wobble(sp);
    setBase(0, h, 0, pitch, wob.yaw + st.carve * 0.09, -st.carve * 0.1, pop && t < TM.level ? PIVOT_TAIL : null);
    // trick rotation
    let flip = 0, shove = 0; const d = st.super ? TM.superTrickDur : TM.trickDur, ts = TM.trickStart;
    const tu = sm(ts, ts + d, t);
    if (tr === 'kickflip') flip = TAU * tu;
    else if (tr === 'heelflip') flip = -TAU * tu;
    else if (tr === 'shove') shove = PI * tu;
    else if (tr === '360shove') shove = TAU * tu;
    else if (tr === 'varial') { flip = TAU * tu; shove = PI * tu; }
    applyTrick(flip, shove);
    // feet
    const trickOn = tr !== 'ollie' && tr !== 'drop';
    const fl = trickOn ? 0.14 * bump(ts - 0.01, ts + d + 0.03, t) : 0;   // hover above the spinning board
    const flick = tr === 'kickflip' || tr === 'varial' ? bump(ts - 0.02, ts + 0.12, t) : tr === 'heelflip' ? -bump(ts - 0.02, ts + 0.12, t) : 0;
    if (pop) {
      const nose = sm(0.02, 0.15, t) * (1 - sm(0.22, 0.42, t));
      deckFoot('L', { x: lerp(SP.FRONT.x, SP.NOSE.x, nose), z: lerp(SP.FRONT.z, SP.NOSE.z, nose), yaw: lerp(SP.FRONT.yaw, SP.NOSE.yaw, nose) }, 1, fl + 0.05 * flick, 0.12 * flick, -0.05 * Math.abs(flick));
      const tail = 1 - sm(0.1, 0.3, t);
      deckFoot('R', { x: 0, z: lerp(SP.BACK.z, SP.TAIL.z, tail), yaw: lerp(SP.BACK.yaw, SP.TAIL.yaw, tail) }, 1, fl + (tr === 'shove' || tr === '360shove' ? 0.04 * bump(ts, ts + 0.12, t) : 0));
    } else { deckFoot('L', SP.FRONT, 1, 0); deckFoot('R', SP.BACK, 1, 0); }
    rig.yaw = STANCE_YAW; rig.crouch = 0.06 + (pop ? 0.05 * (1 - sm(0, 0.1, t)) : 0); rig.spineX = -0.2 - 0.25 * sm(0.03, 0.2, t) * (pop ? 1 : 0.4);
    rig.arms = 'air'; rig.trick = tr; rig.u = t;
  }
  const PIVOT_TAIL = new T.Vector3(0, DIM.wheelR * 0.3, 0.34);

  function phaseDismount(sp) {
    const t = st.t, D = TM.dismount;
    // 0–.2 front foot steps off; .2–.32 back foot stomps tail (board pops nose-up); .32–.46 catch by the nose; then run
    const stomp = sm(0.2, 0.31, t), rise = sm(0.31, 0.46, t);
    setBase(0, 0.05 * rise, 0.03 * stomp, 1.25 * stomp, 0, 0, PIVOT_TAIL);
    hold(HOLD_NOSE, rise);
    rig.yaw = lerp(STANCE_YAW, -0.15, sm(0.02, 0.4, t)) * (1 - sm(0.45, D, t));
    rig.run = sm(0.4, 0.6, t);
    rig.crouch = 0.11 + 0.08 * bump(0.0, 0.3, t);
    rig.spineX = -0.15;
    rig.arms = t < 0.3 ? 'balance' : 'catch'; rig.u = t;
    // left foot: deck → ground ahead/left
    deckFoot('L', SP.FRONT, 1, 0); snapFoot('L');
    groundFoot('L', -0.14, 0, -0.28, -0.25, 1); blendFoot('L', sm(0.02, 0.2, t)); rig.feet.L.p.y += 0.14 * bump(0.02, 0.2, t);
    rig.feet.L.w = 1 - sm(0.4, 0.55, t);
    // right foot rides the tail down, then steps to the ground
    deckFoot('R', { x: 0, z: lerp(SP.BACK.z, SP.TAIL.z, sm(0.12, 0.2, t)), yaw: SP.BACK.yaw }, 1, 0);
    if (t > 0.31) { snapFoot('R'); groundFoot('R', 0.12, 0, 0.12, -0.6, 1); blendFoot('R', sm(0.31, 0.42, t)); rig.feet.R.p.y += 0.1 * bump(0.31, 0.42, t); }
    rig.feet.R.w = 1 - sm(0.42, 0.56, t);
    if (t >= 0.2 && !st.stompSfx) { st.stompSfx = true; sfx('land', { vol: 0.5 }); }
    if (t >= D) { if (board) board.visible = false; finish('time'); }
  }

  function phaseFly() { rig.yaw = 0; rig.crouch = 0; rig.arms = 'fly'; rig.feet.L.w = rig.feet.R.w = 0; setBase(0, 0.3, 0, 0, 0, 0); }

  /* ------------------------------------------------------------------ bus */
  function pickTrick(sup) {
    const r = Math.random();
    if (sup) return r < 0.3 ? 'kickflip' : r < 0.5 ? '360shove' : r < 0.68 ? 'varial' : r < 0.8 ? 'heelflip' : 'ollie';
    return r < 0.17 ? 'kickflip' : r < 0.27 ? 'shove' : r < 0.32 ? 'heelflip' : 'ollie';
  }
  const TRICK_RU = { ollie: 'ОЛЛИ', kickflip: 'КИКФЛИП', heelflip: 'ХИЛФЛИП', shove: 'ШОВ-ИТ', '360shove': '360 ШОВ-ИТ', varial: 'ВАРИАЛ-ФЛИП' };
  function onJump(d) {
    if (!rig.active || st.phase === 'dismount') return;
    if (st.phase === 'mount' && st.t < TM.frontOn) { st.mountSfx = true; }
    st.super = !!(d && d.super); st.trick = G.Skate.nextTrick || pickTrick(st.super); go('air'); st.jumpPending = false;
    emit('trick', { name: st.trick, label: TRICK_RU[st.trick] });
  }
  function bind() {
    if (!G.on || bind.done) return; bind.done = true;
    G.on('jump', onJump);
    G.on('land', () => { if (rig.active && st.phase === 'air') { st.absorb = 1; go('ride'); } });
    G.on('run:start', reset); G.on('menu', reset);
    G.on('run:end', () => { if (rig.active) { fling(G.state && G.state.speed); st.phase = 'off'; rig.active = false; rig.attached = false; } });
  }

  /* ------------------------------------------------------------------ API */
  G.Skate = {
    T: TM, DIM, SP, rig, emitsLifecycle: false, deckTop, createBoard,
    init(o) {
      o = o || {}; scene = o.scene || scene; hero = o.hero || hero; bind(); ensureBoard();
      if (G.Chars && G.Chars.attachSkate && hero) G.Chars.attachSkate(hero);
      return true;
    },
    active() { return rig.active; },
    remaining() { return rig.active ? Math.max(0, st.dur - st.ride) : 0; },
    frac() { return rig.active ? clamp(1 - st.ride / st.dur, 0, 1) : 0; },
    deploy(opts) {
      opts = opts || {}; bind();
      if (rig.active || !hero) return false;
      const S = G.state;
      if (S && S.mode && S.mode !== 'play' && !opts.force) return false;
      if (S && S.fly > 0) return false;
      if (!opts.free && G.Meta && G.Meta.useSkate) { try { if (!G.Meta.useSkate()) return false; } catch (e) { } }
      let dur = TM.ride; try { if (G.Meta && G.Meta.duration) dur = G.Meta.duration('board') || dur; } catch (e) { }
      st.dur = opts.duration || dur; st.ride = 0; st.total = 0; st.absorb = 0; st.mountSfx = false; st.stompSfx = false; st.carve = 0;
      debris.on = false; attach(); rig.active = true;
      const air = S && S.onGround === false;
      if (air) { st.trick = 'drop'; go('air'); st.t = 0.3; } else go('mount');
      return true;
    },
    reset() { reset(); },
    extend(d) { if (rig.active) st.dur = Math.max(st.dur, st.ride + (d || TM.ride)); },
    stop() { if (rig.active && st.phase !== 'dismount' && st.phase !== 'mount') go('dismount'); },
    absorb() {
      if (!rig.active) return false;
      const sp = G.state ? G.state.speed : 13;
      fling(sp); st.phase = 'off'; rig.active = false; rig.attached = false; rig.pose = '';
      return true;
    },
    /* ctx = {S, dt, speed, onGround, vy, rolling, lean, grinding, airT} */
    update(dt, ctx) {
      ctx = ctx || {}; dt = Math.min(dt || 0.016, 0.1);
      const S = ctx.S || G.state || {};
      const sp = ctx.speed !== undefined ? ctx.speed : (S.speed || 13);
      updateDebris(dt, sp);
      if (!rig.active) return null;
      const onGround = ctx.onGround !== undefined ? ctx.onGround : S.onGround !== false;
      const rolling = ctx.rolling !== undefined ? ctx.rolling : S.rolling;
      const grinding = ctx.grinding !== undefined ? ctx.grinding : S.grinding;
      const fly = ctx.fly !== undefined ? !!ctx.fly : S.fly > 0;
      st.t += dt; st.total += dt;
      st.carve += (clamp(ctx.lean || 0, -1, 1) - st.carve) * Math.min(1, dt * 8);
      if (st.absorb > 0) st.absorb = Math.max(0, st.absorb - dt / TM.absorb);
      if (st.phase !== 'mount' && st.phase !== 'dismount') st.ride += dt;

      // transitions
      const ph = st.phase;
      if (fly) { if (ph !== 'fly') go('fly'); }
      else if (ph === 'fly') { st.trick = 'drop'; go(onGround ? 'ride' : 'air'); if (!onGround) st.t = 0.3; }
      else if (ph === 'mount') {
        if (!onGround && st.t < TM.hop) { st.trick = 'drop'; go('air'); st.t = 0.3; }
        else if (st.t >= TM.mount) { st.pushes = TM.pushes; st.pushYaw0 = rig.yaw; st.pushFootYaw0 = SP.FRONT_M.yaw; go('push'); }
      } else if (ph !== 'dismount') {
        if (grinding) { if (ph !== 'grind') go('grind'); }
        else if (ph === 'grind') { st.absorb = 0.6; go(onGround ? 'ride' : 'air'); if (!onGround) { st.trick = 'drop'; st.t = 0.3; } }
        else if (!onGround) { if (ph !== 'air') { st.trick = 'drop'; go('air'); st.t = 0.0; } }
        else if (ph === 'air') { st.absorb = 1; go('ride'); }
        else if (rolling) { if (ph !== 'crouch') go('crouch'); }
        else if (ph === 'crouch') go('ride');
        if (st.phase === 'ride' || st.phase === 'push' || st.phase === 'crouch') {
          if (st.ride >= st.dur) go('dismount');
          else if (st.phase === 'ride' && st.t > TM.repushAfter && st.dur - st.ride > 2.5 && Math.abs(st.carve) < 0.1) {
            st.pushes = 1; st.pushYaw0 = STANCE_YAW; st.pushFootYaw0 = SP.FRONT.yaw; go('push');
          }
        }
        if (st.phase === 'air' && st.ride >= st.dur + 2.5) go('dismount');
      }
      // pose
      common();
      let pose;
      switch (st.phase) {
        case 'mount': phaseMount(); pose = 'skate_mount'; break;
        case 'push': phasePush(sp); pose = 'skate_push'; break;
        case 'air': phaseAir(sp, Object.assign({ vy: S.vy }, ctx)); pose = 'skate_ollie'; break;
        case 'grind': phaseGrind(); pose = 'skate_grind'; break;
        case 'crouch': phaseCrouch(sp); pose = 'skate_crouch'; break;
        case 'dismount': phaseDismount(sp); pose = 'skate_dismount'; break;
        case 'fly': phaseFly(); pose = 'fly'; break;
        default: phaseRide(sp, ctx); pose = 'skate_ride';
      }
      if (!rig.active) return null; // dismount finished this frame
      rig.pose = pose; rig.t = st.t; rig.visible = pose !== 'fly';
      if (board && board.parent === (hero && hero.root)) board.visible = rig.visible;
      // wheels: spin with ground speed while touching, coast in the air (visual rate capped vs. aliasing)
      if (board) {
        const rolling = (st.phase !== 'air' && st.phase !== 'fly' && st.phase !== 'grind') && !(st.phase === 'mount' && st.t < TM.drop) && !(st.phase === 'dismount' && st.t > 0.3);
        const w = rolling ? sp / DIM.wheelR : 0;
        st.wheelVel = rolling ? w : (st.wheelVel || 0) * Math.exp(-dt * 1.5);
        st.wheelAng -= Math.min(Math.abs(st.wheelVel) * dt, 0.85);
        for (const ax of board.userData.wheels) ax.rotation.x = st.wheelAng % TAU;
      }
      let speedMul = 1.0;
      if (st.phase === 'ride' || st.phase === 'air' || st.phase === 'crouch') speedMul = 1.06;
      else if (st.phase === 'grind') speedMul = 1.08;
      else if (st.phase === 'push') speedMul = 1.0 + 0.06 * clamp(st.t / (st.pushes * TM.push), 0, 1);
      return { pose, t: st.t, lift: 0, speedMul, trick: st.phase === 'air' ? st.trick : null };
    },
    /* called by chars.js inside hero.update (after the body pose, before leg IK).
       Places the board in hero-root space; handWorld = right-hand world position (for carry / catch). */
    placeBoard(root, handWorld) {
      if (!board || !rig.active) return;
      if (board.parent !== root) { board.parent && board.parent.remove(board); root.add(board); }
      const Sy = G.state && typeof G.state.y === 'number' ? G.state.y : 0;
      rig.off = root.position.y - Sy;                       // lift actually applied by core (0 by default)
      board.visible = rig.visible;
      board.position.copy(rig.bp); board.position.y -= rig.off; board.quaternion.copy(rig.bq);
      if (handWorld) {
        _v.copy(handWorld); root.worldToLocal(_v); _v.y += rig.off;
        rig.handP.copy(_v);
        if (rig.hand > 0) {
          _v2.copy(rig.holdP).applyQuaternion(rig.holdQ); _v.sub(_v2); _v.y -= rig.off;
          board.position.lerp(_v, rig.hand); board.quaternion.slerp(rig.holdQ, rig.hand);
        }
      }
    },
  };
})();
