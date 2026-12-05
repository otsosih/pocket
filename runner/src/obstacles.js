/* «ДВОРЫ» — obstacles, collectibles, power-ups, pattern generator.  G.Obstacles
 * Conventions (see CONTRACT.md):
 *  - Object origin = NEAR end (+Z side) of the obstacle, lane centre, ground. Obstacle extends from z=0 to z=-length.
 *  - Colliders are local AABBs {min:[x,y,z], max:[x,y,z], kind}; ~10% smaller than visuals (walkable tops kept exact).
 *  - Pattern item z = position of the object's origin (near end), relative to pattern start (0 … -length).
 *  - Coin / power item y = height of the surface/feet they are collected from (core adds +0.8 coin / +1.0 power for the centre).
 */
window.G = window.G || {};
(function () {
  'use strict';
  const LANES = G.LANES || [-2.4, 0, 2.4];
  const rnd = () => (typeof G.rand === 'function' ? G.rand() : Math.random());
  const R = (a, b) => a + (b - a) * rnd();
  const RI = (a, b) => Math.floor(R(a, b + 1 - 1e-9));
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const chance = (p) => rnd() < p;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function pickW(o) { let s = 0; for (const k in o) s += o[k]; let r = rnd() * s; for (const k in o) { r -= o[k]; if (r <= 0) return k; } return Object.keys(o)[0]; }

  // ------------------------------------------------------------------ type data (no THREE needed)
  // C(kind, half-width, y0, y1, zNear, zFar, extra) — extra props are copied onto the collider (e.g. {grind:true})
  function C(kind, hx, y0, y1, zn, zf, ex) { return Object.assign({ min: [-hx, y0, zf], max: [hx, y1, zn], kind }, ex || {}); }
  const GR = { grind: true };
  const DEF = {
    lada:        { len: 4.1, col: [C('solid', 0.72, 0, 1.35, -0.25, -3.85)] },
    lada_moving: { len: 4.1, col: [C('solid', 0.72, 0, 1.35, -0.25, -3.85)], move: 7 },
    elektrichka: { len: 16,  col: [C('solid', 0.98, 0, 3.0, -0.3, -15.7)] },
    ramp:        { len: 7,   col: [C('ramp', 0.98, 0, 3.0, 0, -7)] },
    kiosk:       { len: 3.2, col: [C('solid', 1.0, 0, 3.0, -0.15, -3.05)] },
    kvass:       { len: 3.4, col: [C('solid', 0.85, 0, 1.95, -0.25, -3.2)] },
    containers:  { len: 1.9, col: [C('solid', 1.0, 0, 1.25, -0.15, -1.75)] },
    pipe:        { len: 1.2, col: [C('low', 1.05, 0, 0.78, -0.15, -1.05, GR)] },
    beater_low:  { len: 1.0, col: [C('low', 1.0, 0, 0.78, -0.3, -0.7, GR)] },
    barrier_low: { len: 1.0, col: [C('low', 1.05, 0, 0.66, -0.4, -0.6, GR)] },
    concrete:    { len: 1.2, col: [C('low', 1.0, 0, 0.8, -0.15, -1.05, GR)] },
    tyres:       { len: 1.4, col: [C('low', 0.9, 0, 0.75, -0.2, -1.2)] },
    manhole:     { len: 1.6, col: [C('low', 0.8, 0, 0.8, -0.25, -1.35)] },
    babushka:    { len: 1.4, col: [C('low', 0.6, 0, 0.95, -0.15, -1.2)], move: 1.5 },
    laundry:     { len: 1.0, col: [C('overhead', 1.0, 1.05, 2.5, -0.35, -0.65)] },
    beater:      { len: 1.0, col: [C('overhead', 1.0, 1.05, 2.3, -0.35, -0.65)] },
    barrier:     { len: 1.0, col: [C('overhead', 1.05, 1.05, 1.6, -0.42, -0.58)] },
    dogs:        { len: 2.2, col: [C('stumble', 1.0, 0, 0.6, -0.2, -2.0)] },
    puddle:      { len: 3.0, col: [C('stumble', 1.0, 0, 0.15, -0.3, -2.7)] },
    // --- trams & prospekt (v2). Trams only in lanes −1/+1 (rails), trolleybuses only in lane 0 (wire pair).
    tram:        { len: 13.8, col: [C('solid', 0.98, 0, 3.0, -0.3, -13.4)], move: 5, bell: true, lanes: [0, 2] },
    tram_parked: { len: 13.8, col: [C('solid', 0.98, 0, 3.0, -0.3, -13.4)], lanes: [0, 2] },
    tram_parked2:{ len: 27.8, col: [C('solid', 0.98, 0, 3.0, -0.3, -27.4)], lanes: [0, 2] },
    trolleybus:  { len: 12.0, col: [C('solid', 0.98, 0, 3.0, -0.3, -11.7)], lanes: [1] },
    trolleybus_moving: { len: 12.0, col: [C('solid', 0.98, 0, 3.0, -0.3, -11.7)], move: 4, bell: true, lanes: [1] },
    tram_stop:   { len: 4.6, col: [C('solid', 1.0, 0, 2.45, -0.3, -4.3)] },
    railing:     { len: 0.8, col: [C('low', 1.05, 0, 0.85, -0.25, -0.55, GR)] },
    banner:      { len: 0.8, col: [C('overhead', 1.05, 1.1, 2.4, -0.3, -0.5)] },
    divider:     { len: 10,  col: [C('solid', 0.45, 0, 0.9, -0.2, -9.8, GR)] },
    pipe_long:   { len: 12,  col: [C('solid', 0.85, 0, 0.95, -0.2, -11.8, GR)] },
    // helpers (optional, never required by a pattern)
    mattress:    { len: 2.2, col: [C('spring', 0.9, 0, 0.5, -0.2, -2.0)] },
    salut:       { len: 2.0, col: [C('launch', 0.95, 0, 2.4, -0.2, -1.8)] },
    elektrichka_moving: { len: 16, col: [C('solid', 0.98, 0, 3.0, -0.3, -15.7)], move: 6, bell: true },
    rocket:      { len: 4.8, col: [C('ramp', 0.9, 0, 1.3, 0, -2.6), C('launch', 0.95, 0, 4.6, -2.4, -4.6)] },
  };
  const TYPES = Object.keys(DEF);

  const POOLS = {
    yards:   { low: ['pipe', 'beater_low', 'concrete', 'manhole'], over: ['laundry', 'beater'], solid: ['lada', 'lada', 'containers', 'kvass'], stumble: ['puddle', 'dogs'], wall: ['pipe', 'laundry', 'beater', 'beater_low', 'laundry'], mover: ['babushka', 'babushka', 'lada_moving'], roof: ['kiosk'], grindLong: 'pipe_long', launch: ['rocket', 'salut'] },
    garages: { low: ['tyres', 'barrier_low', 'concrete', 'pipe'], over: ['barrier'], solid: ['lada', 'lada', 'containers'], stumble: ['puddle', 'puddle', 'dogs'], wall: ['barrier', 'barrier_low', 'tyres', 'barrier'], mover: ['lada_moving'], roof: ['kiosk'], grindLong: 'pipe_long', launch: ['salut'] },
    market:  { low: ['tyres', 'concrete', 'manhole'], over: ['laundry', 'barrier'], solid: ['kiosk', 'kvass', 'containers', 'lada'], stumble: ['puddle', 'dogs'], wall: ['barrier', 'laundry', 'concrete'], mover: ['babushka', 'lada_moving'], roof: ['kiosk'], grindLong: 'divider', launch: ['salut'] },
    railway: { low: ['concrete', 'pipe', 'barrier_low'], over: ['barrier'], solid: ['containers', 'lada', 'kvass'], stumble: ['puddle', 'dogs'], wall: ['barrier', 'barrier_low', 'pipe'], mover: ['tram'], roof: ['elektrichka'], grindLong: 'pipe_long', launch: ['salut'] },
    prospekt:{ low: ['railing', 'railing', 'concrete', 'barrier_low', 'manhole'], over: ['banner', 'barrier'], solid: ['lada', 'kiosk', 'kvass', 'tram_stop'], stumble: ['puddle'], wall: ['railing', 'banner', 'barrier_low', 'railing'], mover: ['tram', 'tram', 'trolleybus_moving', 'lada_moving'], roof: ['tram_parked'], grindLong: 'divider', launch: ['salut'] },
  };
  POOLS.railway.mover = ['elektrichka_moving'];

  // ------------------------------------------------------------------ physics constants (shared with validator)
  // matches core: apex ~1.7m, airtime ~0.68s; spring vy 15 (apex ~4.3 m); launch = 5 s flight at y≈8
  const PHYS = { g: 26, gFall: 32.5, vj: 9.4, vSpring: 15, roll: 0.6, shift: 0.16, h: 1.8, hRoll: 0.9, flyT: 5.0, flyY: 8 };
  // matches core: speed = 13 + 17(1 - e^(-dist/2600)), difficulty = dist/6000; live speed used when available
  const speedFor = (d) => {
    const v = 13 + 17 * (1 - Math.exp(-clamp(d, 0, 1) * 6000 / 2600));
    const live = G.state && +G.state.speed > 0 ? +G.state.speed * 1.04 : 0;
    return Math.max(v, live);
  };
  const ROOF = 3.0; // tram / trolleybus / elektrichka / kiosk roof height (ramp top)

  // ------------------------------------------------------------------ run state (power-ups / launch pacing across patterns)
  const RUN = { sincePower: 0, nextPower: 150, sinceLaunch: 0, nextLaunch: 650, lastD: 0, lastDist: 0 };
  function resetRun() { RUN.sincePower = 0; RUN.nextPower = R(130, 190); RUN.sinceLaunch = 0; RUN.nextLaunch = R(560, 760); }
  function syncRun(d) {
    const dist = G.state && isFinite(+G.state.dist) ? +G.state.dist : null;
    if (RUN.lastD > d + 0.004 || (dist != null && dist < RUN.lastDist - 30)) resetRun();
    RUN.lastD = d; if (dist != null) RUN.lastDist = dist;
  }
  resetRun();

  // ------------------------------------------------------------------ pattern generator
  // internal coin y = coin CENTRE height (finalize converts to surface height: y - 0.8)
  function rowGap(P) { return P.V * (1.05 - 0.25 * P.d) + 1.5; }
  function addOb(P, type, lane, z, extra) {
    const it = Object.assign({ type, lane, z }, extra || {}); P.items.push(it);
    for (const c of DEF[type].col) if (c.kind === 'spring' || c.kind === 'launch') P.hasHelper = true;
    return it;
  }
  function addCoin(P, lane, z, y) { P.items.push({ coin: true, lane, z, y: y == null ? 1.0 : y }); }
  function coinLine(P, lane, z0, z1, y, step) {
    step = step || 2.3; const n = Math.max(1, Math.floor((z0 - z1) / step) + 1);
    for (let i = 0; i < n; i++) addCoin(P, lane, z0 - i * step, y);
  }
  function coinArc(P, lane, zNear, len, base) { // coins following a jump arc centred on the obstacle
    const zc = zNear - len / 2, zj = zc + P.V * 0.34, n = 7; base = base || 0;
    for (let k = 0; k <= n; k++) { const t = 0.68 * k / n, u = t / 0.68; addCoin(P, lane, zj - P.V * t, base + 0.85 + 6.6 * u * (1 - u)); }
  }
  function coinZig(P, z0, z1, lane0) { // diagonal zigzag across the three lanes
    let l = lane0 == null ? RI(0, 2) : lane0, dir = l === 2 ? -1 : 1, k = 0;
    for (let z = z0; z > z1; z -= 2.3) { addCoin(P, l - 1, z, 1.0); if (++k % 3 === 0) { if (l + dir < 0 || l + dir > 2) dir = -dir; l += dir; } }
  }
  function cellKind(t) { if (!t) return null; return DEF[t].col[0].kind; }
  function topOf(t) { let m = 0; for (const c of DEF[t].col) if (c.kind === 'solid' || c.kind === 'ramp') m = Math.max(m, c.max[1]); return m; }
  function laneOk(type, l) { const a = DEF[type].lanes; return !a || a.indexOf(l) >= 0; }

  function coinsForRow(P, cells, z, maxLen) {
    const cand = [0, 1, 2].filter((l) => cellKind(cells[l]) !== 'solid');
    if (!cand.length) return;
    const l = pick(cand), k = cellKind(cells[l]);
    if (k === 'low') coinArc(P, l - 1, z, DEF[cells[l]].len);
    else if (k === 'overhead') coinLine(P, l - 1, z + 3, z - maxLen - 2, 0.55, 2.2);
    else coinLine(P, l - 1, z + 5, z - maxLen - 4, 1.0);
    // second lane: arc over a low obstacle as a bonus
    const l2 = [0, 1, 2].find((q) => q !== l && cellKind(cells[q]) === 'low');
    if (l2 != null && chance(0.5)) coinArc(P, l2 - 1, z, DEF[cells[l2]].len);
  }

  function placeRow(P, cells, gapMul) {
    const z = P.z; let maxLen = 0;
    cells.forEach((t, li) => { if (t) { addOb(P, t, li - 1, z); maxLen = Math.max(maxLen, DEF[t].len); } });
    coinsForRow(P, cells, z, maxLen);
    P.z = z - maxLen - rowGap(P) * (gapMul || 1);
  }

  function randomRowCells(P) {
    const d = P.d, pool = P.pool, cells = [null, null, null];
    const safe = RI(0, 2), others = [0, 1, 2].filter((l) => l !== safe);
    if (chance(0.5)) others.reverse();
    const pr = rnd(); let nSolid = pr < 0.12 + 0.35 * d ? 2 : pr < 0.45 + 0.3 * d ? 1 : 0;
    for (let k = 0; k < nSolid; k++) cells[others[k]] = pick(pool.solid);
    for (let l = 0; l < 3; l++) {
      if (cells[l]) continue;
      if (l === safe) { if (chance(0.3 + 0.45 * d)) cells[l] = chance(0.5) ? pick(pool.low) : pick(pool.over); }
      else if (chance(0.3 + 0.45 * d)) { const k = pickW({ low: 0.4, over: 0.33, stumble: 0.27 }); cells[l] = pick(pool[k]); }
    }
    if (!cells.some(Boolean)) cells[RI(0, 2)] = pick(pool.low);
    return cells;
  }

  // sparse ground obstacles in lane l between zA and zB (zA > zB), with coins
  function groundLane(P, l, zA, zB, dens) {
    let z = zA - R(3, 8), coins = 0;
    while (z > zB + 4) {
      if (chance(dens)) {
        const t = chance(0.5) ? pick(P.pool.low) : chance(0.6) ? pick(P.pool.over) : pick(P.pool.stumble);
        addOb(P, t, l - 1, z);
        if (cellKind(t) === 'low' && chance(0.7)) coinArc(P, l - 1, z, DEF[t].len);
        else if (cellKind(t) === 'overhead' && chance(0.6)) coinLine(P, l - 1, z + 2.5, z - 3, 0.55, 2.2);
        z -= DEF[t].len + rowGap(P) * R(0.8, 1.2);
      } else { if (coins < 2 && chance(0.6)) { coinLine(P, l - 1, z, Math.max(zB + 3, z - 12), 1.0); coins++; } z -= rowGap(P) * 0.7; }
    }
  }

  // a run of roof vehicles in lane l from zStart: jumpable gaps, roof coin lines, arcs over the gaps. Returns the far end z.
  function roofRun(P, l, zStart, types, coins) {
    let z = zStart;
    types.forEach((t, k) => {
      const len = DEF[t].len, top = topOf(t);
      if (k > 0) {
        const gap = clamp(P.V * R(0.2, 0.34), 2.6, 8.5);
        if (coins) coinArc(P, l - 1, z + 0.3, gap - 0.6, top);
        z -= gap;
      }
      addOb(P, t, l - 1, z);
      if (coins) coinLine(P, l - 1, z - 0.8, z - len + 1.2, top + 0.9, 2.3);
      z -= len;
    });
    return z;
  }
  function vehicles(P, n, kinds) { const out = []; for (let i = 0; i < n; i++) out.push(pickW(kinds)); return out; }

  const SEG = {
    rows(P) { const n = 1 + RI(0, Math.round(1 + 2 * P.d)); for (let i = 0; i < n; i++) placeRow(P, randomRowCells(P)); },
    zigzag(P) {
      const n = 2 + RI(0, Math.round(1 + 2 * P.d)); let gap = RI(0, 2), dir = chance(0.5) ? 1 : -1;
      for (let i = 0; i < n; i++) {
        const cells = [null, null, null];
        for (let l = 0; l < 3; l++) {
          if (l === gap) { if (P.d > 0.5 && chance(0.3)) cells[l] = pick(P.pool.low); continue; }
          if (Math.abs(l - gap) === 1 || P.d > 0.35) cells[l] = chance(0.8) ? pick(P.pool.solid) : (P.d > 0.3 ? pick(P.pool.low) : null);
        }
        const z = P.z; let maxLen = 0;
        cells.forEach((t, li) => { if (t) { addOb(P, t, li - 1, z); maxLen = Math.max(maxLen, DEF[t].len); } });
        if (cells[gap] && cellKind(cells[gap]) === 'low') coinArc(P, gap - 1, z, DEF[cells[gap]].len);
        else coinLine(P, gap - 1, z + 4, z - maxLen - 2, 1.0);
        P.z = z - maxLen - rowGap(P) * 0.85;
        if (gap + dir < 0 || gap + dir > 2) dir = -dir;
        gap += dir;
      }
    },
    walls(P) {
      const n = 1 + RI(0, Math.round(1 + 1.5 * P.d));
      for (let i = 0; i < n; i++) {
        let cells;
        if (P.d < 0.35 || chance(0.45)) { const t = pick(P.pool.wall); cells = [t, t, t]; }
        else {
          cells = [0, 1, 2].map(() => (chance(0.5) ? pick(P.pool.low) : pick(P.pool.over)));
          if (P.d > 0.5 && chance(0.5)) cells[RI(0, 2)] = pick(P.pool.solid);
        }
        const z = P.z; placeRow(P, cells);
        if (cellKind(cells[0]) === 'low' && cells[0] === cells[2] && chance(0.6)) { const l = RI(0, 2); if (l !== 1) coinArc(P, l - 1, z, DEF[cells[l]].len); }
      }
    },
    soft(P) {
      const n = 1 + RI(0, 1);
      for (let i = 0; i < n; i++) {
        const cells = [null, null, null];
        const k = RI(1, 2); for (let j = 0; j < k; j++) cells[RI(0, 2)] = pick(P.pool.stumble);
        if (P.d > 0.4 && chance(0.5)) { const l = cells.findIndex((c) => !c); if (l >= 0) cells[l] = pick(P.pool.low); }
        const z = P.z; let maxLen = 0;
        cells.forEach((t, li) => { if (t) { addOb(P, t, li - 1, z); maxLen = Math.max(maxLen, DEF[t].len); } });
        const l = cells.findIndex((c) => c && cellKind(c) === 'stumble');
        if (l >= 0) coinArc(P, l - 1, z, maxLen);
        P.z = z - maxLen - rowGap(P) * 0.8;
      }
    },
    // railway: parked elektrichka cars; ramp or mattress to the roofs
    trains(P) {
      const d = P.d; let nT = 1;
      if (d > 0.1 && chance(0.4 + 0.4 * d)) nT = 2;
      if (d > 0.45 && chance(0.35)) nT = 3;
      const lanes = [0, 1, 2].sort(() => rnd() - 0.5).slice(0, nT);
      const rampLane = nT === 3 || chance(0.85) ? pick(lanes) : -1;
      const access = chance(0.7) ? 'ramp' : 'mattress';
      const z0 = P.z; let far = z0;
      for (const l of lanes) {
        let zs = z0 - (l === rampLane ? 0 : R(2, 10));
        if (l === rampLane) zs = access === 'ramp' ? rampUp(P, l, z0) : bounceUp(P, l, z0);
        zs = roofRun(P, l, zs, vehicles(P, chance(0.5) ? 2 : 1, { elektrichka: 1 }), l === rampLane || chance(0.5));
        far = Math.min(far, zs);
      }
      for (let l = 0; l < 3; l++) if (!lanes.includes(l)) groundLane(P, l, z0, far, 0.35 + 0.5 * d);
      P.z = far - P.V * 0.6 - 2; // room to drop off the roofs
    },
    kiosks(P) {
      const L = RI(0, 2), n = 3 + RI(0, 2);
      let z = chance(0.65) ? rampUp(P, L, P.z) : bounceUp(P, L, P.z);
      const zk0 = z;
      for (let i = 0; i < n; i++) { addOb(P, 'kiosk', L - 1, z); z -= 3.2 + 0.4; }
      coinLine(P, L - 1, zk0 - 0.5, z + 1, ROOF + 0.9, 2.3);
      const end = z;
      for (let l = 0; l < 3; l++) {
        if (l === L) continue;
        let zz = P.z - R(3, 8);
        const blockLane = P.d > 0.45 && chance(0.5);
        while (zz > end + 3) {
          if (blockLane && chance(0.6)) { const t = pick(['kiosk', 'kvass', 'containers']); addOb(P, t, l - 1, zz); zz -= DEF[t].len + R(2, 6); }
          else if (chance(0.3 + 0.4 * P.d)) { const t = chance(0.6) ? pick(P.pool.low) : pick(P.pool.over); addOb(P, t, l - 1, zz); if (cellKind(t) === 'low') coinArc(P, l - 1, zz, DEF[t].len); zz -= DEF[t].len + rowGap(P); }
          else zz -= rowGap(P) * 0.6;
        }
      }
      P.z = end - P.V * 0.6 - 2;
    },
    // prospekt: parked trams (lanes −1/+1, on the rails) + parked trolleybus (lane 0); roof routes, jumps between roofs
    trams(P) {
      const d = P.d;
      const tramLanes = chance(0.4 + 0.35 * d) ? [0, 2] : [pick([0, 2])];
      const trolley = chance(0.25 + 0.35 * d);
      const occ = tramLanes.concat(trolley ? [1] : []);
      const roofLane = pick(tramLanes);
      const access = pickW(occ.length === 3 ? { ramp: 1 } : { ramp: 2.2, mattress: 1.4, lada: 1 });
      const z0 = P.z; let far = z0;
      for (const l of tramLanes) {
        let zs;
        if (l === roofLane) zs = access === 'ramp' ? rampUp(P, l, z0) : access === 'mattress' ? bounceUp(P, l, z0) : ladaUp(P, l, z0);
        else zs = z0 - R(4, 14);
        const n = 1 + (chance(0.35 + 0.4 * d) ? 1 : 0) + (d > 0.4 && chance(0.3) ? 1 : 0);
        zs = roofRun(P, l, zs, vehicles(P, n, { tram_parked: 1.2, tram_parked2: 1 }), l === roofLane || chance(0.6));
        far = Math.min(far, zs);
      }
      if (trolley) {
        const zt = z0 - R(6, 16);
        const zf = roofRun(P, 1, zt, chance(0.35) ? ['trolleybus', 'trolleybus'] : ['trolleybus'], true);
        far = Math.min(far, zf);
      }
      for (let l = 0; l < 3; l++) if (!occ.includes(l)) groundLane(P, l, z0, far, 0.3 + 0.45 * d);
      P.z = far - P.V * 0.6 - 2;
    },
    // grind-friendly line: long heating main / road divider with coins on top; low grindables in other lanes
    skate(P) {
      const L = RI(0, 2), t = P.pool.grindLong, n = 2 + RI(0, 1);
      const z0 = P.z; let z = z0;
      coinLine(P, L - 1, z + 4, z + 1, 1.0);
      for (let i = 0; i < n; i++) {
        addOb(P, t, L - 1, z);
        coinLine(P, L - 1, z - 0.8, z - DEF[t].len + 0.8, topOf(t) + 0.85, 2.3);
        z -= DEF[t].len;
        const gap = R(3.5, 7); coinArc(P, L - 1, z + 0.2, gap - 0.4, topOf(t)); z -= gap;
      }
      const low = P.zone === 'prospekt' ? 'railing' : pick(['pipe', 'beater_low', 'concrete']);
      for (let l = 0; l < 3; l++) {
        if (l === L) continue;
        for (let zz = z0 - R(2, 6); zz > z + 4; zz -= rowGap(P) * R(0.7, 1.1)) {
          if (chance(0.55 + 0.3 * P.d)) { addOb(P, low, l - 1, zz); if (chance(0.6)) coinArc(P, l - 1, zz, DEF[low].len); }
        }
      }
      P.z = z - rowGap(P) * 0.5;
    },
    // mattress «БАТУТ» → roofs of kiosks / trams (zone themed)
    springRoof(P) {
      const roofT = P.pool.roof[0];
      let L = RI(0, 2);
      if (!laneOk(roofT, L)) L = pick(DEF[roofT].lanes);
      const z0 = P.z;
      let z = bounceUp(P, L, z0);
      if (roofT === 'kiosk') { const n = 3 + RI(0, 2); const zk = z; for (let i = 0; i < n; i++) { addOb(P, 'kiosk', L - 1, z); z -= 3.6; } coinLine(P, L - 1, zk - 0.5, z + 1, ROOF + 0.9, 2.3); }
      else z = roofRun(P, L, z, roofT === 'elektrichka' ? ['elektrichka', 'elektrichka'] : vehicles(P, 2, { tram_parked: 1, tram_parked2: 1 }), true);
      for (let l = 0; l < 3; l++) if (l !== L) groundLane(P, l, z0, z, 0.3 + 0.45 * P.d);
      P.z = z - P.V * 0.6 - 2;
    },
    mover(P) { // must be the first segment; its lane is a corridor up to the mover
      let type = pick(P.pool.mover);
      if (P.d < 0.03 && type !== 'babushka') type = P.pool.mover.indexOf('babushka') >= 0 ? 'babushka' : type;
      const m = DEF[type].move, L = DEF[type].lanes ? pick(DEF[type].lanes) : RI(0, 2);
      const Vs = P.V * 0.85;
      const corr = Obstacles.SPAWN_DIST * m / Vs + P.lead * (Vs + m) / Vs + 4;
      const zm = -corr;
      const zStart = P.z;
      while (P.z - 2 > zm) {
        const cells = [null, null, null];
        const oth = [0, 1, 2].filter((l) => l !== L);
        if (chance(0.35 + 0.5 * P.d)) {
          const a = pick(oth), b = oth[0] === a ? oth[1] : oth[0];
          cells[a] = chance(0.5) ? pick(P.pool.solid) : pick(P.pool.low);
          if (P.d > 0.4 && chance(0.4)) cells[b] = chance(0.5) ? pick(P.pool.low) : pick(P.pool.over);
          const z = P.z; let maxLen = 0;
          cells.forEach((t, li) => { if (t) { addOb(P, t, li - 1, z); maxLen = Math.max(maxLen, DEF[t].len); } });
          const cl = cellKind(cells[b]) === 'low' ? b : !cells[b] ? b : -1;
          if (cl >= 0) { if (cells[cl]) coinArc(P, cl - 1, z, DEF[cells[cl]].len); else coinLine(P, cl - 1, z + 3, z - 8, 1.0); }
          P.z = z - maxLen - rowGap(P);
        } else { coinLine(P, pick(oth) - 1, P.z, P.z - 8, 1.0); P.z -= rowGap(P) * 0.7; }
      }
      const it = { type, lane: L - 1, z: Math.min(P.z, zm), corridorFrom: zStart };
      P.items.push(it);
      P.moverItem = it;
      P.z = it.z - DEF[type].len - rowGap(P) * 0.6;
    },
    // «САЛЮТ» firework stand / rocket slide: optional 5 s flight with a sky coin trail; landing zone kept clear
    launch(P) {
      const V = P.V, L = RI(0, 2), type = pick(P.pool.launch);
      const zL = P.z - R(6, 12);
      coinLine(P, L - 1, P.z - 1, zL + 2.5, 1.0, 2.2);
      addOb(P, type, L - 1, zL);
      const zT = zL + (type === 'rocket' ? -2.4 : -0.2); // where the player touches it
      // rising coins then the sky trail at y 7.2 (surface 6.4), weaving across lanes
      for (let k = 1; k <= 4; k++) addCoin(P, L - 1, zT - V * 0.12 * k, 1.6 + k * 1.4);
      let l = L, dir = L === 2 ? -1 : 1, seg = 0;
      for (let z = zT - V * 0.6; z > zT - V * PHYS.flyT * 0.92; z -= 2.6) {
        addCoin(P, l - 1, z, 7.2);
        if (++seg % 9 === 0) { if (l + dir < 0 || l + dir > 2) dir = -dir; l += dir; }
      }
      // ground below for whoever skipped it
      P.z = zL - DEF[type].len - rowGap(P) * 0.6;
      const groundEnd = zT - V * 4.2;
      while (P.z - 8 > groundEnd) placeRow(P, randomRowCells(P), 0.9);
      // clear landing zone (flight ≈5 s + ~0.7 s drop)
      P.z = Math.min(P.z, zT - V * 6.9);
      P.landing = [zT - V * 4.2, zT - V * 6.9];
      coinLine(P, l - 1, zT - V * 5.9, zT - V * 6.8, 1.0, 2.3);
    },
  };
  // roof access helpers: return the z where the first roof vehicle starts
  function rampUp(P, l, z) {
    addOb(P, 'ramp', l - 1, z);
    coinLine(P, l - 1, z - 0.8, z - 6.2, null, 1.8); P.items.slice(-4).forEach((it, i) => { it.y = 1.25 + (i + 0.5) * 0.62; });
    return z - 7;
  }
  function bounceUp(P, l, z) {
    addOb(P, 'mattress', l - 1, z);
    coinLine(P, l - 1, z + 6, z + 1.5, 1.0, 2.2);
    for (let k = 1; k <= 5; k++) { const t = 0.1 * k; addCoin(P, l - 1, z - 1.1 - P.V * t, 0.5 + PHYS.vSpring * t - 13 * t * t + 0.9); }
    return z - 2.2 - Math.max(2.5, P.V * 0.42);
  }
  function ladaUp(P, l, z) { // parked Lada as a step onto the tram roof (jump onto the bonnet, then up)
    addOb(P, 'lada', l - 1, z);
    coinArc(P, l - 1, z + 1.2, 2.4, 0);
    coinLine(P, l - 1, z - 1.2, z - 3.4, 1.35 + 0.9, 2.2);
    return z - 4.1 - clamp(P.V * 0.24, 2.6, 7);
  }

  const SEG_W = {
    yards:   { rows: 3, zigzag: 2, walls: 3, soft: 1.2, kiosks: 0.6, skate: 1.3, springRoof: 0.7 },
    garages: { rows: 3, zigzag: 2.5, walls: 3, soft: 0.8, skate: 1.3, kiosks: 0.4, springRoof: 0.5 },
    market:  { rows: 2.5, kiosks: 2.5, zigzag: 1.5, walls: 1, soft: 1.2, springRoof: 1.2, skate: 0.6 },
    railway: { trains: 4.5, rows: 2, zigzag: 1, walls: 1, soft: 0.5, springRoof: 0.8, skate: 0.6 },
    prospekt:{ trams: 5, rows: 2, zigzag: 1.2, walls: 1.2, skate: 1, springRoof: 1.2, soft: 0.4 },
  };
  const MOVER_P = { yards: 0.22, garages: 0.18, market: 0.2, railway: 0.3, prospekt: 0.5 };
  const LONG_SEGS = { trams: 1, trains: 1, springRoof: 1 };

  function newP(d, zone) {
    const V = speedFor(d);
    const P = { items: [], d, V, zone, pool: POOLS[zone], lead: V * 0.75 + 3, hasHelper: false };
    P.z = -P.lead;
    return P;
  }
  function buildPattern(d, zone, zoneLeft, wantLaunch) {
    const P = newP(d, zone);
    if (wantLaunch) { SEG.launch(P); P.isLaunch = true; }
    else {
      const moverOk = d > (zone === 'prospekt' || zone === 'railway' ? 0.03 : 0.12);
      if (moverOk && chance(MOVER_P[zone] * (0.5 + d) * (zone === 'prospekt' ? 1.6 : 1))) {
        SEG.mover(P);
        if (P.moverItem.type !== 'babushka' && d < (zone === 'prospekt' || zone === 'railway' ? 0.03 : 0.25)) return null;
        P.z -= 2;
      }
      const nSeg = 1 + (chance(0.5 + 0.4 * d) ? 1 : 0) + (P.moverItem ? 0 : 1);
      for (let i = 0; i < nSeg; i++) {
        if (i > 0 || P.moverItem) P.z -= P.V * (0.45 - 0.15 * d) + 2;
        const w = Object.assign({}, SEG_W[zone]);
        if (zoneLeft + P.z < 70) for (const k in LONG_SEGS) delete w[k]; // don't start long vehicle runs right at a zone border
        SEG[pickW(w)](P);
      }
    }
    P.z -= P.V * 0.3 + 2;
    fillCoins(P);
    return P;
  }

  // top-up coins to ~30–36 per 100 m: lines in free stretches of lanes, sometimes zigzags
  function fillCoins(P) {
    const target = R(30, 36), z0 = -P.lead * 0.4, z1 = P.z + 3;
    const blk = [[], [], []];
    for (const it of P.items) {
      if (!it.type) continue;
      const def = DEF[it.type], li = it.lane + 1;
      if (def.move) { blk[li].push([it.corridorFrom != null ? it.corridorFrom + 2 : 0, -1e9]); continue; }
      for (const c of def.col) if (c.kind !== 'stumble' && c.kind !== 'trigger') blk[li].push([it.z + c.max[2] + 1.2, it.z + c.min[2] - 1.5]);
    }
    if (P.landing) for (let l = 0; l < 3; l++) blk[l].push([P.landing[0], P.landing[1]]); // landing zone: coins already placed
    const free = (l, zA, zB) => { for (const [a, b] of blk[l]) if (a >= zB && b <= zA) return false; return true; };
    const W = 13;
    for (let zA = z0; zA > z1 + 3; zA -= W) {
      const zB = Math.max(z1, zA - W);
      let have = 0; for (const it of P.items) if (it.coin && it.z <= zA && it.z > zB) have++;
      const want = Math.round((zA - zB) * target / 100);
      if (have >= want - 1) continue;
      const lanes = [0, 1, 2].filter((l) => free(l, zA, zB));
      if (lanes.length === 3 && chance(0.3)) { coinZig(P, zA - 0.5, zB); continue; }
      if (lanes.length) { const l = pick(lanes); coinLine(P, l - 1, zA - 0.6, zB + 0.2, 1.0, 2.3); continue; }
      // partially free: shorter line in the lane with the most free metres
      let best = -1, bestLen = 0, bestA = 0;
      for (let l = 0; l < 3; l++) for (let a = zA; a > zB + 3; a -= 1.5) { let b = a; while (b > zB && free(l, a, b - 0.5)) b -= 0.5; if (a - b > bestLen) { bestLen = a - b; best = l; bestA = a; } }
      if (best >= 0 && bestLen >= 4) coinLine(P, best - 1, bestA - 0.3, bestA - bestLen + 0.3, 1.0, 2.3);
    }
  }

  // one power-up ≈ every 240–300 m: turns a coin (ground or roof) into a power-up
  function placePower(P) {
    const len = -P.z, need = RUN.nextPower - RUN.sincePower;
    if (need > len) { RUN.sincePower += len; return; }
    const cands = P.items.filter((it) => it.coin && it.y < 4.5 && -it.z >= need - 25 && -it.z > 8);
    if (!cands.length) { RUN.sincePower += len; return; }
    const roof = cands.filter((it) => it.y > 2.5);
    const c = roof.length && chance(0.4) ? pick(roof) : cands.reduce((a, b) => (Math.abs(-a.z - need) < Math.abs(-b.z - need) ? a : b));
    c.coin = false; c.power = pickW({ magnet: 0.3, jump: 0.25, board: 0.2, x2: 0.25 }); c.y += 0.1;
    RUN.sincePower = len + c.z; RUN.nextPower = R(240, 300);
  }

  function finalize(P) {
    const items = P.items.filter((it) => !(it.coin && coinBlocked(P, it)));
    const out = { length: -P.z, items: items.map((it) => {
      const o = { lane: it.lane, z: +it.z.toFixed(2) };
      if (it.type) o.type = it.type; else if (it.power) { o.power = it.power; o.y = +Math.max(0, it.y - 1.1).toFixed(2); } else { o.coin = true; o.y = +Math.max(0, (it.y == null ? 1 : it.y) - 0.8).toFixed(2); }
      return o;
    }), zone: P.zone };
    if (P.isLaunch) out.launch = true;
    return out;
  }
  function coinBlocked(P, c) { // drop coins that sit inside a solid/low/ramp/helper volume (and duplicates)
    for (const it of P.items) {
      if (!it.type || it.lane !== c.lane) continue;
      const def = DEF[it.type];
      if (def.move) continue;
      for (const col of def.col) {
        if (col.kind === 'stumble' || col.kind === 'overhead' || col.kind === 'trigger') continue;
        const zn = it.z + col.max[2] + 0.3, zf = it.z + col.min[2] - 0.3;
        if (c.z <= zn && c.z >= zf) {
          let top = col.max[1];
          if (col.kind === 'ramp') { const t = (it.z + col.max[2] - c.z) / (col.max[2] - col.min[2]); top = col.min[1] + clamp(t, 0, 1) * (col.max[1] - col.min[1]); }
          if (c.y - 0.3 < top) return true;
        }
      }
    }
    for (const o of P.items) if (o !== c && o.coin && !o._dead && o.lane === c.lane && Math.abs(o.z - c.z) < 1.0 && Math.abs((o.y || 1) - (c.y || 1)) < 0.8) { c._dead = true; return true; }
    return false;
  }

  function fallback(d, zone) {
    const P = newP(d, zone);
    const l = RI(0, 2);
    const cells = [null, null, null]; cells[l] = pick(P.pool.low);
    placeRow(P, cells);
    P.z -= 2;
    fillCoins(P);
    return P;
  }

  function nextPattern(difficulty01, zone) {
    const d = clamp(+difficulty01 || 0, 0, 1);
    zone = POOLS[zone] ? zone : (G.World && POOLS[G.World.zone] ? G.World.zone : 'yards');
    syncRun(d);
    const zoneLeft = G.World && G.World.zone === zone && isFinite(+G.World.zoneLeft) ? +G.World.zoneLeft : 999;
    const wantLaunch = RUN.sinceLaunch >= RUN.nextLaunch;
    let res = null;
    for (let tries = 0; tries < 14 && !res; tries++) {
      const P = buildPattern(d, zone, zoneLeft, wantLaunch && tries < 8);
      if (P && validate(P, P.V)) res = P;
    }
    if (!res) res = fallback(d, zone);
    if (res.isLaunch) { RUN.sinceLaunch = 0; RUN.nextLaunch = R(700, 900); } else RUN.sinceLaunch += -res.z;
    placePower(res);
    return finalize(res);
  }

  // ------------------------------------------------------------------ survivability validator
  // Discrete forward reachability with real jump/roll/lane-switch kinematics. Conservative:
  // no landing on solids from a ground jump; lane switch occupies both lanes for 0.16s; movers block
  // their whole corridor lane. mode 0: springs bounce (vy 15) and launchers fly (5 s, collisions off, then drop from y 8);
  // mode 1: springs/launchers are plain obstacles (so they are never REQUIRED). validate(P,V) checks both.
  function validate(P, V, mode) {
    if (mode == null) return validate(P, V, 0) && (!P.hasHelper || validate(P, V, 1));
    const length = P.length != null ? P.length : -P.z;
    const items = P.items;
    const dz = Math.max(0.6, V / 20), dt = dz / V, n = Math.ceil(length / dz) + 1;
    const mk = (v) => [0, 1, 2].map(() => new Float32Array(n).fill(v));
    const solid = mk(0), ramp = mk(-1), low = mk(0), ovMin = mk(99), ovMax = mk(-1), spr = mk(-1), lau = mk(0);
    const sl = (z) => Math.floor(-z / dz);
    for (const it of items) {
      if (!it.type) continue;
      const def = DEF[it.type], li = it.lane + 1;
      if (def.move) {
        const lead = P.lead || V * 0.75;
        const a = Math.max(0, sl(-(lead * 0.55))), b = Math.min(n - 1, sl(it.z - def.len));
        for (let i = a; i <= b; i++) solid[li][i] = 99;
        continue;
      }
      for (const c of def.col) {
        const zn = it.z + c.max[2], zf = it.z + c.min[2];
        const i0 = Math.max(0, Math.floor(-zn / dz)), i1 = Math.min(n - 1, Math.floor(-zf / dz));
        for (let i = i0; i <= i1; i++) {
          const k = c.kind;
          if (k === 'solid' || (k === 'launch' && mode === 1)) solid[li][i] = Math.max(solid[li][i], k === 'launch' ? 99 : c.max[1]);
          else if (k === 'low' || (k === 'spring' && mode === 1)) low[li][i] = Math.max(low[li][i], c.max[1]);
          else if (k === 'overhead') { ovMin[li][i] = Math.min(ovMin[li][i], c.min[1]); ovMax[li][i] = Math.max(ovMax[li][i], c.max[1]); }
          else if (k === 'ramp') {
            const zc = -(i + 1) * dz; const t = clamp((zn - zc) / (zn - zf), 0, 1);
            ramp[li][i] = Math.max(ramp[li][i], c.min[1] + t * (c.max[1] - c.min[1]));
          } else if (k === 'spring') spr[li][i] = Math.max(spr[li][i], c.max[1]);
          else if (k === 'launch') lau[li][i] = 1;
        }
      }
    }
    const g = PHYS.g, rollN = Math.ceil(PHYS.roll / dt), shiftN = Math.ceil(PHYS.shift / dt), flyN = Math.ceil(PHYS.flyT / dt);
    // actions (jump/roll) only matter if something is within reach ahead in any lane
    const horizon = Math.ceil(0.9 / dt), busy = new Uint8Array(n);
    let lastBusy = -1e9;
    for (let i = n - 1; i >= 0; i--) {
      let any = false;
      for (let L = 0; L < 3; L++) if (solid[L][i] || ramp[L][i] >= 0 || low[L][i] || ovMax[L][i] > 0 || spr[L][i] >= 0 || lau[L][i]) any = true;
      if (any) lastBusy = i;
      busy[i] = lastBusy - i <= horizon ? 1 : 0;
    }
    let cur = new Map();
    const key = (s) => {
      let k = (s.l * 4 + (s.f + 1)) * 64 + s.s;
      k = k * 128 + s.r; k = k * 4 + (s.hi ? 2 : 0) + (s.gr ? 1 : 0);
      k = k * 400 + clamp(Math.round(s.y * 8), 0, 399); k = k * 400 + clamp(Math.round(s.vy * 1.5) + 200, 0, 399);
      return k * 256 + Math.min(255, s.fl);
    };
    const put = (m, s) => { const k = key(s); const e = m.get(k); if (e) e.mask |= s.mask; else m.set(k, s); };
    for (let l = 0; l < 3; l++) put(cur, { l, f: -1, s: 0, r: 0, y: 0, vy: 0, gr: true, hi: false, fl: 0, mask: 1 << l });
    function step(s, i) {
      const r = Math.max(0, s.r - 1); const sh = Math.max(0, s.s - 1); const f = sh > 0 ? s.f : -1;
      if (s.fl > 0) { // flying: collisions off
        const fl = s.fl - 1;
        return { l: s.l, f, s: sh, r: 0, y: PHYS.flyY, vy: 0, gr: false, hi: true, fl, mask: s.mask };
      }
      let y = s.y, vy = s.vy;
      const py = y;
      if (!s.gr) { const gg = vy > 0 ? g : PHYS.gFall; y += vy * dt - 0.5 * gg * dt * dt; vy -= gg * dt; }
      const h = r > 0 ? PHYS.hRoll : PHYS.h;
      let support = 0;
      const lanes = f >= 0 ? [s.l, f] : [s.l];
      for (let k = 0; k < lanes.length; k++) {
        const L = lanes[k];
        if (lau[L][i] && y < 4.6) return { l: s.l, f, s: sh, r: 0, y: PHYS.flyY, vy: 0, gr: false, hi: true, fl: flyN, mask: s.mask };
        if (spr[L][i] >= 0 && y <= spr[L][i] + 0.05) return { l: s.l, f, s: sh, r: 0, y: spr[L][i], vy: PHYS.vSpring, gr: false, hi: true, fl: 0, mask: s.mask };
      }
      for (let k = 0; k < lanes.length; k++) {
        const L = lanes[k], main = k === 0;
        const top = solid[L][i];
        if (top > 0) {
          const canTop = py >= top - 0.06 && (s.hi || py >= top + 0.4);
          if (canTop) { if (main) support = Math.max(support, top); }
          else if (y < top) return null;
        }
        const rh = ramp[L][i];
        if (rh >= 0) {
          if (y <= rh + 0.02) { if (py >= rh - 0.45) { if (main) support = Math.max(support, rh); } else return null; }
        }
        if (low[L][i] > 0 && y < low[L][i]) return null;
        if (ovMax[L][i] > 0 && y + h > ovMin[L][i] && y < ovMax[L][i]) return null;
      }
      let gr = false;
      if (y <= support + 1e-6) { y = support; vy = 0; gr = true; }
      else if (s.gr) { // walked off an edge
        gr = false; vy = Math.min(vy, 0);
      }
      const hi = gr ? y > 0.5 : s.hi;
      return { l: s.l, f, s: sh, r, y, vy, gr, hi, fl: 0, mask: s.mask };
    }
    for (let i = 0; i < n; i++) {
      const next = new Map();
      for (const s of cur.values()) {
        const opts = [s];
        if (s.s === 0) {
          if (s.l > 0) opts.push(Object.assign({}, s, { f: s.l, l: s.l - 1, s: shiftN }));
          if (s.l < 2) opts.push(Object.assign({}, s, { f: s.l, l: s.l + 1, s: shiftN }));
        }
        if (s.gr && s.r === 0 && s.fl === 0 && (busy[i] || s.y > 0.5)) {
          opts.push(Object.assign({}, s, { gr: false, vy: PHYS.vj, hi: s.y > 0.5 }));
          opts.push(Object.assign({}, s, { r: rollN }));
        }
        for (const o of opts) { const ns = step(o, i); if (ns) put(next, ns); }
      }
      cur = next;
      if (!cur.size) return false;
    }
    let mask = 0; for (const s of cur.values()) if (s.fl === 0 || mode === 1) mask |= s.mask; else mask |= s.mask; // flyers that are still airborne are fine (landing zone is clear)
    return mask === 7;
  }

  // ================================================================== VISUALS (THREE)
  let T = null, scene = null, inited = false;
  const geoCache = {}, matCache = {}, texCache = {}, templates = {};
  const pools = {}, recOf = new WeakMap();
  const live = new Set(), activeAnim = new Set(), activeCoins = new Set(), activePow = new Set();
  let time = 0;

  function boxG(w, h, d) { const k = 'b' + w + ',' + h + ',' + d; return geoCache[k] || (geoCache[k] = new T.BoxGeometry(w, h, d)); }
  function cylG(rt, rb, h, s, open) { const k = 'c' + rt + ',' + rb + ',' + h + ',' + s + (open ? 'o' : ''); return geoCache[k] || (geoCache[k] = new T.CylinderGeometry(rt, rb, h, s, 1, !!open)); }
  function lam(color, o) {
    const k = 'L' + color + (o ? JSON.stringify(o, (kk, v) => (v && v.isTexture ? v.uuid : v)) : '');
    if (matCache[k]) return matCache[k];
    const m = new T.MeshLambertMaterial(Object.assign({ color }, o || {}));
    return (matCache[k] = m);
  }
  function basic(color, o) { const k = 'B' + color + JSON.stringify(o || {}); return matCache[k] || (matCache[k] = new T.MeshBasicMaterial(Object.assign({ color }, o || {}))); }
  function B(p, w, h, d, m, x, y, z, rx, ry, rz) { const o = new T.Mesh(boxG(w, h, d), m); o.position.set(x || 0, y || 0, z || 0); o.rotation.set(rx || 0, ry || 0, rz || 0); p.add(o); return o; }
  function Cy(p, rt, rb, h, s, m, x, y, z, rx, ry, rz) { const o = new T.Mesh(cylG(rt, rb, h, s), m); o.position.set(x || 0, y || 0, z || 0); o.rotation.set(rx || 0, ry || 0, rz || 0); p.add(o); return o; }
  function seg(p, a, b, r, m) { // cylinder between two points
    const A = new T.Vector3(...a), Bv = new T.Vector3(...b), d = Bv.clone().sub(A), L = d.length();
    const o = new T.Mesh(cylG(r, r, +L.toFixed(3), 5), m);
    o.position.copy(A).addScaledVector(d, 0.5);
    o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); p.add(o); return o;
  }
  function plane(p, w, h, m, x, y, z, rx, ry) { const k = 'p' + w + ',' + h; const g = geoCache[k] || (geoCache[k] = new T.PlaneGeometry(w, h)); const o = new T.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx || 0, ry || 0, 0); p.add(o); return o; }

  function ctex(name, w, h, draw, rep) {
    if (texCache[name]) return texCache[name];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); draw(g, w, h);
    const t = new T.CanvasTexture(c); t.anisotropy = 2;
    if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
    return (texCache[name] = t);
  }
  // drawing helpers
  function speck(g, w, h, n, cols, a0, a1, s0, s1) { for (let i = 0; i < n; i++) { g.globalAlpha = R(a0, a1); g.fillStyle = pick(cols); const s = R(s0 || 1, s1 || 3); g.fillRect(R(0, w), R(0, h), s, s * R(0.5, 1.5)); } g.globalAlpha = 1; }
  function blot(g, x, y, r, col, a) { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.globalAlpha = a; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; }
  function txt(g, s, x, y, font, col, align) { g.font = font; g.fillStyle = col; g.textAlign = align || 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); }
  function grime(g, w, h, amt) {
    speck(g, w, h, 300 * amt, ['#000', '#3a2a1a', '#fff'], 0.03, 0.12, 1, 4);
    for (let i = 0; i < 6 * amt; i++) blot(g, R(0, w), R(h * 0.6, h), R(10, 30), '#6a4022', R(0.2, 0.45));
    const gr = g.createLinearGradient(0, h * 0.7, 0, h); gr.addColorStop(0, 'rgba(60,45,30,0)'); gr.addColorStop(1, 'rgba(60,45,30,0.45)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }
  const LET = 'авекмнорстух';
  function plateText() { return pick(LET.split('')) + ' ' + RI(100, 999) + ' ' + pick(LET.split('')) + pick(LET.split('')) + '|' + pick(['77', '50', '78', '52', '66', '23', '61']); }

  function textures() {
    const X = {};
    X.grime = ctx('grime', 128, 128, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); grime(g, w, h, 1);
      g.strokeStyle = 'rgba(255,255,255,0.5)'; for (let i = 0; i < 6; i++) { g.beginPath(); const x = R(0, w), y = R(0, h); g.moveTo(x, y); g.lineTo(x + R(-20, 20), y + R(-4, 4)); g.stroke(); } });
    X.plates = [0, 1, 2, 3].map((i) => ctex('plate' + i, 128, 32, (g, w, h) => {
      g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, w, h); g.strokeStyle = '#222'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
      const [a, b] = plateText().split('|'); txt(g, a, 50, h / 2 + 1, 'bold 19px Arial, sans-serif', '#1b1b1b');
      g.beginPath(); g.moveTo(100, 3); g.lineTo(100, h - 3); g.stroke(); txt(g, b, 114, h / 2 - 2, 'bold 14px Arial, sans-serif', '#1b1b1b');
      grime(g, w, h, 0.2); }));
    X.trainSide = ctex('trainSide', 1024, 160, (g, w, h) => {
      g.fillStyle = '#4d7a4f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#c8502e'; g.fillRect(0, h * 0.70, w, h * 0.09);
      g.fillStyle = '#e0d9c0'; g.fillRect(0, h * 0.20, w, h * 0.02);
      const door = (x) => { g.fillStyle = '#3f6a42'; g.fillRect(x, h * 0.12, 56, h * 0.86); g.strokeStyle = '#263b27'; g.lineWidth = 2; g.strokeRect(x, h * 0.12, 56, h * 0.86); g.beginPath(); g.moveTo(x + 28, h * 0.12); g.lineTo(x + 28, h * 0.98); g.stroke();
        g.fillStyle = '#2a3436'; g.fillRect(x + 6, h * 0.22, 17, h * 0.3); g.fillRect(x + 33, h * 0.22, 17, h * 0.3);
        txt(g, 'НЕ ПРИСЛОНЯТЬСЯ', x + 28, h * 0.62, 'bold 6px Arial', '#f0e8d0'); };
      for (let x = 150; x < 880; x += 52) { if (x > 120 && x < 230) continue; g.fillStyle = '#d8d2bd'; g.fillRect(x - 2, h * 0.26 - 2, 44, h * 0.3 + 4); g.fillStyle = '#2b3538'; g.fillRect(x, h * 0.26, 40, h * 0.3); g.fillStyle = 'rgba(200,210,215,0.35)'; g.fillRect(x + 4, h * 0.27, 10, h * 0.28); }
      door(80); door(w - 140);
      txt(g, 'ЭР2-1046', 260, h * 0.88, 'bold 13px Arial', '#e8e0c8'); txt(g, '04', w - 200, h * 0.88, 'bold 13px Arial', '#e8e0c8');
      grime(g, w, h, 2.5);
      g.fillStyle = 'rgba(40,30,20,0.25)'; for (let i = 0; i < 40; i++) g.fillRect(R(0, w), h * 0.58, 2, R(10, 40)); });
    X.trainFront = ctex('trainFront', 256, 256, (g, w, h) => {
      g.fillStyle = '#4d7a4f'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#c8502e'; g.fillRect(0, h * 0.62, w, h * 0.12); g.beginPath(); g.moveTo(w * 0.2, h * 0.62); g.lineTo(w * 0.5, h * 0.5); g.lineTo(w * 0.8, h * 0.62); g.fill();
      g.fillStyle = '#d8d2bd'; g.fillRect(w * 0.08, h * 0.16, w * 0.84, h * 0.3); g.fillStyle = '#273234'; g.fillRect(w * 0.1, h * 0.18, w * 0.38, h * 0.26); g.fillRect(w * 0.52, h * 0.18, w * 0.38, h * 0.26);
      g.fillStyle = 'rgba(210,220,225,0.3)'; g.fillRect(w * 0.14, h * 0.19, w * 0.1, h * 0.24);
      [0.2, 0.8].forEach((u) => { g.fillStyle = '#f3e7b8'; g.beginPath(); g.arc(w * u, h * 0.82, 13, 0, 7); g.fill(); g.strokeStyle = '#ccc'; g.lineWidth = 3; g.stroke(); });
      g.fillStyle = '#d63a2a'; g.fillRect(w * 0.44, h * 0.8, 28, 12);
      txt(g, 'ЭР2-1046', w / 2, h * 0.56, 'bold 18px Arial', '#e8e0c8'); grime(g, w, h, 1.5); });
    X.trainBack = ctex('trainBack', 128, 128, (g, w, h) => { g.fillStyle = '#4d7a4f'; g.fillRect(0, 0, w, h); g.fillStyle = '#2f3b33'; g.fillRect(w * 0.3, h * 0.15, w * 0.4, h * 0.85); g.fillStyle = '#c8502e'; g.fillRect(0, h * 0.7, w * 0.3, h * 0.09); g.fillRect(w * 0.7, h * 0.7, w * 0.3, h * 0.09); grime(g, w, h, 1); });
    X.tramSide = ctex('tramSide', 512, 128, (g, w, h) => {
      g.fillStyle = '#e4d8b8'; g.fillRect(0, 0, w, h); g.fillStyle = '#b8352e'; g.fillRect(0, h * 0.55, w, h * 0.45); g.fillRect(0, 0, w, h * 0.08);
      for (let x = 40; x < w - 30; x += 38) { g.fillStyle = '#2b3538'; g.fillRect(x, h * 0.15, 32, h * 0.33); }
      [12, 230, 450].forEach((x) => { g.fillStyle = '#8f2a24'; g.fillRect(x, h * 0.12, 40, h * 0.86); g.fillStyle = '#2b3538'; g.fillRect(x + 4, h * 0.18, 14, h * 0.3); g.fillRect(x + 22, h * 0.18, 14, h * 0.3); });
      txt(g, '1183', 150, h * 0.75, 'bold 16px Arial', '#f0e6c8'); txt(g, 'ТРАМВАЙНОЕ ДЕПО №3', 360, h * 0.75, 'bold 10px Arial', '#f0e6c8');
      grime(g, w, h, 2); });
    X.tramFront = ctex('tramFront', 256, 256, (g, w, h) => {
      g.fillStyle = '#e4d8b8'; g.fillRect(0, 0, w, h); g.fillStyle = '#b8352e'; g.fillRect(0, h * 0.58, w, h * 0.42);
      g.fillStyle = '#273234'; g.fillRect(w * 0.08, h * 0.16, w * 0.84, h * 0.36); g.fillStyle = 'rgba(210,220,225,0.25)'; g.fillRect(w * 0.12, h * 0.18, w * 0.15, h * 0.32);
      g.fillStyle = '#111'; g.fillRect(w * 0.3, h * 0.03, w * 0.4, h * 0.11); txt(g, '17', w / 2, h * 0.09, 'bold 26px Arial', '#ffb030');
      txt(g, '1183', w / 2, h * 0.72, 'bold 18px Arial', '#f0e6c8'); grime(g, w, h, 1.2); });
    X.kioskFront = [0, 1].map((v) => ctex('kioskFront' + v, 256, 256, (g, w, h) => {
      const base = v ? '#3e8c7e' : '#2f5d8a'; g.fillStyle = base; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffd27a'; g.fillRect(w * 0.08, h * 0.08, w * 0.84, h * 0.52);
      const goods = ['#c0392b', '#e8e0c8', '#2e7d32', '#f1c40f', '#6d4c41', '#1565c0', '#ef6c00', '#fff'];
      for (let row = 0; row < 3; row++) for (let x = w * 0.1; x < w * 0.88; x += R(9, 16)) { g.fillStyle = pick(goods); const bh = R(18, 34); g.fillRect(x, h * (0.22 + row * 0.15) - bh + 20, R(6, 12), bh); }
      g.strokeStyle = '#3a3936'; g.lineWidth = 3; for (let x = w * 0.08; x <= w * 0.92; x += 22) { g.beginPath(); g.moveTo(x, h * 0.08); g.lineTo(x, h * 0.6); g.stroke(); }
      g.beginPath(); g.moveTo(w * 0.08, h * 0.34); g.lineTo(w * 0.92, h * 0.34); g.stroke();
      g.fillStyle = '#111'; g.fillRect(w * 0.38, h * 0.48, w * 0.24, h * 0.12); g.fillStyle = '#fff'; g.fillRect(w * 0.12, h * 0.64, w * 0.38, h * 0.13);
      txt(g, v ? 'КРУГЛОСУТОЧНО' : 'ПИВО ВОДЫ', w * 0.31, h * 0.705, 'bold 12px Arial', '#b8352e');
      g.fillStyle = '#f2f0e8'; g.fillRect(w * 0.6, h * 0.66, w * 0.3, h * 0.24); txt(g, 'Куплю', w * 0.75, h * 0.72, 'bold 12px Arial', '#222'); txt(g, 'ВАУЧЕР', w * 0.75, h * 0.8, 'bold 13px Arial', '#222'); txt(g, 'т. 2-14-85', w * 0.75, h * 0.87, '9px Arial', '#333');
      grime(g, w, h, 1.5); }));
    X.kioskSide = [0, 1].map((v) => ctex('kioskSide' + v, 256, 256, (g, w, h) => {
      g.fillStyle = v ? '#3e8c7e' : '#2f5d8a'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      g.fillStyle = '#e8e4d8'; g.fillRect(30, 60, 80, 100); txt(g, 'МММ', 70, 90, 'bold 24px Arial', '#1a1a1a'); txt(g, 'Сдаю', 70, 120, 'bold 12px Arial', '#222'); txt(g, 'квартиру', 70, 136, '12px Arial', '#222');
      g.fillStyle = '#f5d33a'; g.fillRect(140, 140, 90, 22); txt(g, 'НЕ ПРИСЛОНЯТЬСЯ', 185, 151, 'bold 8px Arial', '#222');
      g.save(); g.translate(150, 60); g.rotate(-0.1); txt(g, 'ЦОЙ ЖИВ!', 40, 20, 'bold 22px Arial', 'rgba(250,250,250,0.85)'); g.restore();
      grime(g, w, h, 2); }));
    X.sign = [0, 1].map((v) => ctex('sign' + v, 512, 64, (g, w, h) => {
      g.fillStyle = v ? '#f2efe4' : '#b8352e'; g.fillRect(0, 0, w, h);
      txt(g, v ? 'ПРОДУКТЫ 24 ЧАСА' : 'ПИВО · ВОДЫ · СИГАРЕТЫ', w / 2, h / 2 + 2, 'bold 38px Arial', v ? '#2f5d8a' : '#f8f1dc'); grime(g, w, h, 0.6); }));
    X.kvass = ctex('kvass', 256, 128, (g, w, h) => {
      g.fillStyle = '#e0b33a'; g.fillRect(0, 0, w, h);
      for (const u of [0.25, 0.75]) { g.save(); g.translate(w * u, h * 0.5); g.rotate(Math.PI / 2); txt(g, 'КВАС', 0, 0, 'bold 34px Arial', '#8a3a1a'); g.restore(); }
      grime(g, w, h, 1.4); });
    X.carpet = ctex('carpet', 128, 128, (g, w, h) => {
      g.fillStyle = '#8e1f22'; g.fillRect(0, 0, w, h); g.strokeStyle = '#1f2a55'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      g.strokeStyle = '#d9c38c'; g.lineWidth = 2; g.strokeRect(12, 12, w - 24, h - 24);
      g.fillStyle = '#1f2a55'; g.beginPath(); g.moveTo(w / 2, 22); g.lineTo(w - 26, h / 2); g.lineTo(w / 2, h - 22); g.lineTo(26, h / 2); g.fill();
      g.fillStyle = '#d9c38c'; g.beginPath(); g.moveTo(w / 2, 38); g.lineTo(w - 44, h / 2); g.lineTo(w / 2, h - 38); g.lineTo(44, h / 2); g.fill();
      g.fillStyle = '#8e1f22'; g.beginPath(); g.arc(w / 2, h / 2, 12, 0, 7); g.fill();
      for (let i = 0; i < 4; i++) { g.fillStyle = '#d9c38c'; g.fillRect([18, w - 26][i & 1], [18, h - 26][i >> 1], 8, 8); } });
    X.sheets = [
      ctex('sheet0', 64, 64, (g, w, h) => { g.fillStyle = '#efece4'; g.fillRect(0, 0, w, h); for (let i = 0; i < 14; i++) { g.fillStyle = pick(['#e58aa0', '#d8607c', '#9fc08a']); g.beginPath(); g.arc(R(0, w), R(0, h), R(2, 4), 0, 7); g.fill(); } }),
      ctex('sheet1', 64, 64, (g, w, h) => { g.fillStyle = '#e8eef2'; g.fillRect(0, 0, w, h); g.fillStyle = '#5d86b0'; for (let x = 0; x < w; x += 12) g.fillRect(x, 0, 5, h); }),
      ctex('sheet2', 64, 64, (g, w, h) => { g.fillStyle = '#c9dcc0'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8d9a8'; g.fillRect(20, 30, 18, 14); speck(g, w, h, 40, ['#8aa080'], 0.3, 0.5); }),
      ctex('sheet3', 64, 64, (g, w, h) => { g.fillStyle = '#f2d23f'; g.fillRect(0, 0, w, h); g.fillStyle = '#c33'; g.fillRect(0, 48, w, 6); }),
    ];
    X.stripes = ctex('stripes', 128, 16, (g, w, h) => { g.fillStyle = '#f2f0e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#c42a24'; for (let x = -16; x < w + 16; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 16, 0); g.lineTo(x + 8, h); g.lineTo(x - 8, h); g.fill(); } grime(g, w, h, 0.3); });
    X.stripesV = ctex('stripesV', 16, 128, (g, w, h) => { g.fillStyle = '#f2f0e8'; g.fillRect(0, 0, w, h); g.fillStyle = '#c42a24'; for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 16); });
    X.concrete = [0, 1].map((v) => ctex('conc' + v, 128, 128, (g, w, h) => {
      g.fillStyle = '#9a9891'; g.fillRect(0, 0, w, h); speck(g, w, h, 500, ['#6e6d68', '#b5b3ab', '#3a3936'], 0.2, 0.5, 1, 3);
      g.strokeStyle = '#6e6d68'; g.lineWidth = 2; g.strokeRect(3, 3, w - 6, h - 6);
      for (let i = 0; i < 3; i++) blot(g, R(0, w), R(0, h), R(10, 25), '#6e6d68', 0.4);
      if (v) { g.save(); g.translate(w / 2, h / 2); g.rotate(-0.12); txt(g, 'ЦОЙ', 0, -14, 'bold 30px Arial', '#c42a24'); txt(g, 'ЖИВ!', 0, 18, 'bold 30px Arial', '#c42a24'); g.restore(); } }));
    X.container = ctex('container', 128, 128, (g, w, h) => {
      g.fillStyle = '#5e6b5a'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; for (let x = 10; x < w; x += 22) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      txt(g, 'ЖЭК-3', w / 2, h * 0.4, 'bold 22px Arial', '#e8e4d8'); txt(g, 'НЕ ЖЕЧЬ', w / 2, h * 0.62, 'bold 14px Arial', '#e8e4d8');
      for (let i = 0; i < 8; i++) blot(g, R(0, w), R(h * 0.3, h), R(6, 18), '#8a4b2a', 0.6); grime(g, w, h, 1.5); });
    X.foil = ctex('foil', 128, 32, (g, w, h) => { g.fillStyle = '#b9bcbc'; g.fillRect(0, 0, w, h); speck(g, w, h, 300, ['#e6e8e8', '#8b8f90'], 0.3, 0.7, 1, 4); g.fillStyle = '#7d7468'; for (let x = 0; x < w; x += 40) g.fillRect(x + R(0, 10), 0, R(6, 12), h); grime(g, w, h, 0.5); }, [2, 1]);
    X.planks = ctex('planks', 64, 128, (g, w, h) => { g.fillStyle = '#9a7a52'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 16) { g.fillStyle = pick(['#a5845a', '#8c6c46', '#9b7b50']); g.fillRect(x, 0, 15, h); g.fillStyle = '#4a3a28'; g.fillRect(x + 15, 0, 1, h); } speck(g, w, h, 120, ['#5a4632', '#c0a070'], 0.2, 0.4, 1, 3); }, [1, 3]);
    X.crate = ctex('crate', 64, 64, (g, w, h) => { g.fillStyle = '#8c6c46'; g.fillRect(0, 0, w, h); g.fillStyle = '#a5845a'; for (let y = 4; y < h; y += 15) g.fillRect(4, y, w - 8, 11); g.strokeStyle = '#5a4632'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4); });
    X.coin = ctex('coin', 128, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w * 0.4, h * 0.35, 5, w / 2, h / 2, w / 2); gr.addColorStop(0, '#fff0a0'); gr.addColorStop(0.6, '#e2b23a'); gr.addColorStop(1, '#9a6a12');
      g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = '#8a5c0c'; g.lineWidth = 5; g.beginPath(); g.arc(w / 2, h / 2, w / 2 - 6, 0, 7); g.stroke();
      g.strokeStyle = '#a87818'; g.lineWidth = 2; for (let i = 0; i < 18; i++) { const a = -2.6 + i * 0.17; g.beginPath(); g.ellipse(w / 2 + Math.cos(a) * 42, h / 2 - Math.sin(a) * 42 * -1, 4, 2, a, 0, 7); g.stroke(); }
      txt(g, '1', w / 2, h * 0.42, 'bold 52px Arial', '#7a4c08'); txt(g, 'РУБЛЬ', w / 2, h * 0.72, 'bold 17px Arial', '#7a4c08'); });
    X.halo = ctex('halo', 64, 64, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    X.cassette = ctex('cassette', 256, 160, (g, w, h) => {
      g.fillStyle = '#26272b'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2efe4'; g.fillRect(16, 14, w - 32, 96); g.fillStyle = '#ef6c2a'; g.fillRect(16, 14, w - 32, 24);
      txt(g, 'x2', w / 2, 74, 'bold 56px Arial', '#c42a24'); txt(g, 'С-90  ХИТЫ 96', w / 2, 27, 'bold 14px Arial', '#26272b');
      g.fillStyle = '#111'; g.fillRect(70, 112, 116, 34); g.fillStyle = '#ddd'; [100, 156].forEach((x) => { g.beginPath(); g.arc(x, 129, 12, 0, 7); g.fill(); }); g.fillStyle = '#111'; [100, 156].forEach((x) => { g.beginPath(); g.arc(x, 129, 5, 0, 7); g.fill(); }); });
    X.deck = ctex('deck', 32, 128, (g, w, h) => { g.fillStyle = '#ff3fa4'; g.fillRect(0, 0, w, h); g.fillStyle = '#39ff8f'; for (let y = 0; y < h; y += 24) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 12); g.lineTo(0, y + 20); g.fill(); } g.fillStyle = '#ffe23f'; g.fillRect(12, 40, 8, 48); });
    X.tartan = ctex('tartan', 64, 64, (g, w, h) => { g.fillStyle = '#2f4a7a'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(180,40,40,0.7)'; for (let i = 0; i < w; i += 16) { g.fillRect(i, 0, 5, h); g.fillRect(0, i, w, 5); } g.fillStyle = 'rgba(230,210,120,0.6)'; for (let i = 8; i < w; i += 16) { g.fillRect(i, 0, 1, h); g.fillRect(0, i, w, 1); } });
    X.scarf = ctex('scarf', 64, 64, (g, w, h) => { g.fillStyle = '#7a2a5a'; g.fillRect(0, 0, w, h); for (let i = 0; i < 12; i++) { g.fillStyle = pick(['#e8c060', '#e07a9a', '#f2efe4']); g.beginPath(); g.arc(R(0, w), R(0, h), 3, 0, 7); g.fill(); } });
    X.puddle = ctex('puddle', 128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h); const gr = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(120,135,145,1)'); gr.addColorStop(0.75, 'rgba(85,95,100,1)'); gr.addColorStop(0.93, 'rgba(60,55,48,0.9)'); gr.addColorStop(1, 'rgba(60,55,48,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(200,210,215,0.35)'; g.lineWidth = 1.5; for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse(R(35, 90), R(35, 90), R(6, 18), R(4, 10), 0, 0, 7); g.stroke(); } });
    X.tripod = ctex('tripodSign', 64, 64, (g, w, h) => { g.fillStyle = '#f2f0e8'; g.beginPath(); g.moveTo(w / 2, 4); g.lineTo(w - 4, h - 6); g.lineTo(4, h - 6); g.fill(); g.strokeStyle = '#c42a24'; g.lineWidth = 7; g.stroke(); txt(g, '!', w / 2, h * 0.62, 'bold 30px Arial', '#111'); });
    return X;
  }
  let TX = null;
  const ctx = (n, w, h, d, r) => ctex(n, w, h, d, r);

  // ---------------------------------------------------------------- geometry merge (per material)
  function mergeStatic(root) {
    root.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(root.matrixWorld).invert();
    const buckets = new Map(), remove = [];
    (function walk(o) {
      for (const c of o.children) {
        if (c.userData.keep) continue;
        if (c.isMesh) {
          const m = new T.Matrix4().multiplyMatrices(inv, c.matrixWorld);
          const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
          g.applyMatrix4(m);
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          const groups = Array.isArray(c.material) && g.groups.length ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
          const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv ? g.attributes.uv.array : null;
          for (const gr of groups) {
            let mat = mats[gr.materialIndex]; if (!mat) continue;
            const plain = mat.isMeshLambertMaterial && !mat.map && !mat.transparent && mat.side === T.FrontSide && !(mat.userData && mat.userData.paint) && mat.emissive.getHex() === 0;
            const col = plain ? mat.color : null; if (plain) mat = VC;
            let b = buckets.get(mat); if (!b) { b = { p: [], n: [], u: [], c: [], cast: false }; buckets.set(mat, b); }
            const end = Math.min(gr.start + gr.count, g.attributes.position.count);
            for (let i = gr.start; i < end; i++) { b.p.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); b.n.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); if (U) b.u.push(U[i * 2], U[i * 2 + 1]); else b.u.push(0, 0); if (col) b.c.push(col.r, col.g, col.b); }
            b.cast = b.cast || c.castShadow;
          }
          g.dispose(); remove.push(c);
        }
        walk(c);
      }
    })(root);
    for (const c of remove) c.parent.remove(c);
    for (const [mat, b] of buckets) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(b.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(b.u, 2));
      if (b.c.length) g.setAttribute('color', new T.Float32BufferAttribute(b.c, 3));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, mat); mesh.castShadow = b.cast; if (mat.userData && mat.userData.paint) mesh.userData.paint = 1;
      root.add(mesh);
    }
    // prune empty groups
    (function prune(o) { for (const c of o.children.slice()) { prune(c); if (c.type === 'Group' && !c.children.length && !c.userData.keep) o.remove(c); } })(root);
    return root;
  }
  function keep(o, anim, ph) { o.userData.keep = 1; if (anim) o.userData.anim = anim; if (ph != null) o.userData.ph = ph; return o; }

  // ---------------------------------------------------------------- builders (origin = near end, extends to -len)
  const PAINTS = ['#d8c9a0', '#e6e2d6', '#7a2430', '#5e6b3a', '#6f8ca8', '#c9a45c', '#8c3b2a'];
  let PAINT = null, VC = null; // placeholder material marked as paint
  function paintMat(col) { return lam(col, { map: TX.grime }); }
  function glowSprite(col, s) { const m = new T.SpriteMaterial({ map: TX.halo, color: col, blending: T.AdditiveBlending, depthWrite: false, transparent: true, fog: true }); const sp = new T.Sprite(m); sp.scale.set(s, s, 1); return sp; }

  const BUILD = {
    lada(variant) {
      const g = new T.Group(), c = new T.Group(); c.position.z = -2.05; if (variant === 'r') c.rotation.y = Math.PI; g.add(c);
      const moving = variant === 'm';
      const tyre = lam('#2a2826'), dark = lam('#3a3936'), glass = lam('#2c3638'), chrome = lam('#b9bcbc'), redL = lam('#a8221c');
      const head = moving ? basic('#fff4c8') : lam('#e8e4c8');
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) Cy(c, 0.3, 0.3, 0.2, 10, tyre, sx * 0.7, 0.3, sz * 1.3, 0, 0, Math.PI / 2);
      B(c, 1.6, 0.55, 4.1, PAINT, 0, 0.6, 0).castShadow = true;
      B(c, 1.5, 0.12, 3.9, dark, 0, 0.3, 0);
      B(c, 1.42, 0.36, 1.85, glass, 0, 1.06, -0.15);
      B(c, 1.4, 0.1, 1.95, PAINT, 0, 1.29, -0.15);
      for (const z of [0.73, -0.15, -1.03]) B(c, 1.44, 0.36, 0.07, PAINT, 0, 1.06, z);
      B(c, 1.0, 0.18, 0.04, dark, 0, 0.72, 2.06);
      for (const x of [-0.62, -0.42, 0.42, 0.62]) Cy(c, 0.085, 0.085, 0.04, 8, head, x, 0.72, 2.065, Math.PI / 2);
      B(c, 1.66, 0.1, 0.14, chrome, 0, 0.42, 2.07); B(c, 1.66, 0.1, 0.14, chrome, 0, 0.42, -2.07);
      for (const x of [-0.58, 0.58]) B(c, 0.34, 0.14, 0.04, redL, x, 0.74, -2.06);
      const pm = lam('#ffffff', { map: pick(TX.plates) });
      plane(c, 0.5, 0.12, pm, 0, 0.56, 2.145); plane(c, 0.5, 0.12, pm, 0, 0.56, -2.145, 0, Math.PI);
      B(c, 0.05, 0.05, 0.12, dark, 0.74, 0.98, 0.65); // mirror
      if (moving) {
        for (const x of [-0.52, 0.52]) { const s = glowSprite('#ffe9a8', 1.3); s.position.set(x, 0.72, 0.05); g.add(s); }
        const pool = new T.Mesh(new T.PlaneGeometry(2.0, 5), new T.MeshBasicMaterial({ map: TX.halo, color: '#ffe0a0', transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false }));
        pool.rotation.x = -Math.PI / 2; pool.position.set(0, 0.03, 2.4); g.add(keep(pool));
      }
      return g;
    },
    elektrichka() {
      const g = new T.Group(), dark = lam('#2e2d2b'), roof = lam('#7d817f');
      const side = lam('#ffffff', { map: TX.trainSide }), front = lam('#ffffff', { map: TX.trainFront }), back = lam('#ffffff', { map: TX.trainBack });
      for (const z of [-2.8, -13.2]) { B(g, 1.9, 0.5, 2.8, dark, 0, 0.32, z); for (const x of [-0.92, 0.92]) for (const dz of [-0.8, 0.8]) Cy(g, 0.32, 0.32, 0.1, 10, lam('#4a4640'), x, 0.34, z + dz, 0, 0, Math.PI / 2); }
      B(g, 2.0, 0.25, 15.2, dark, 0, 0.66, -8);
      const body = new T.Mesh(boxG(2.2, 2.18, 15.4), [side, side, roof, dark, front, back]); body.position.set(0, 1.81, -8); body.castShadow = true; g.add(body);
      B(g, 2.06, 0.1, 15.3, roof, 0, 2.95, -8);
      for (const s of [-1, 1]) B(g, 0.2, 0.06, 15.3, roof, s * 1.06, 2.9, -8, 0, 0, s * -0.5);
      for (let z = -2; z > -15; z -= 3.2) B(g, 0.5, 0.06, 0.8, lam('#5d615f'), 0, 3.0, z);
      B(g, 1.6, 0.18, 0.2, dark, 0, 0.75, -0.25);
      return g;
    },
    tram() {
      const g = new T.Group(), dark = lam('#2e2d2b'), roof = lam('#8a8c88');
      const side = lam('#ffffff', { map: TX.tramSide }), front = lam('#ffffff', { map: TX.tramFront });
      for (const z of [-2.6, -10.4]) B(g, 1.8, 0.45, 2.4, dark, 0, 0.3, z);
      const body = new T.Mesh(boxG(2.2, 2.45, 12.4), [side, side, roof, dark, front, front]); body.position.set(0, 1.72, -6.5); body.castShadow = true; g.add(body);
      B(g, 2.05, 0.1, 12, roof, 0, 2.98, -6.5);
      const pm = lam('#2a2826');
      seg(g, [0, 3.0, -5.4], [0, 3.6, -6.2], 0.03, pm); seg(g, [0, 3.0, -7.0], [0, 3.6, -6.2], 0.03, pm); B(g, 1.2, 0.04, 0.08, pm, 0, 3.62, -6.2);
      for (const x of [-0.65, 0.65]) { const s = glowSprite('#ffe9a8', 1.2); s.position.set(x, 0.9, -0.05); g.add(s); Cy(g, 0.1, 0.1, 0.05, 8, basic('#fff4c8'), x, 0.9, -0.28, Math.PI / 2); }
      return g;
    },
    ramp() {
      const g = new T.Group(); const a = Math.atan2(3, 7), L = Math.hypot(3, 7);
      const pl = lam('#ffffff', { map: TX.planks }), cr = lam('#ffffff', { map: TX.crate }), dark = lam('#5a4632');
      const slab = B(g, 2.0, 0.1, L, pl, 0, 1.5 - 0.05 / Math.cos(a), -3.5, a); slab.castShadow = true;
      for (const x of [-0.5, 0.5]) for (let k = 0; k < 3; k++) B(g, 0.98, 0.96, 0.98, cr, x, 0.48 + k * 0.97, -6.45);
      for (const x of [-0.5, 0.5]) B(g, 0.98, 0.96, 0.98, cr, x, 0.48, -3.9);
      B(g, 1.6, 0.14, 1.0, dark, 0, 1.03, -3.9);
      for (const x of [-0.95, 0.95]) B(g, 0.08, 0.12, L, dark, x, 1.5 + 0.05, -3.5, a);
      return g;
    },
    kiosk(v) {
      v = v | 0; const g = new T.Group();
      const base = lam(v ? '#3e8c7e' : '#2f5d8a', { map: TX.grime }), dark = lam('#3a3936'), roofT = lam('#6e6d68');
      const fr = new T.MeshLambertMaterial({ color: '#ffffff', map: TX.kioskFront[v], emissive: '#ffffff', emissiveMap: TX.kioskFront[v], emissiveIntensity: 0.25 });
      const sd = lam('#ffffff', { map: TX.kioskSide[v] }), sign = new T.MeshLambertMaterial({ color: '#ffffff', map: TX.sign[v], emissive: '#ffffff', emissiveMap: TX.sign[v], emissiveIntensity: 0.3 });
      const body = new T.Mesh(boxG(2.2, 2.5, 2.9), [sd, sd, base, dark, fr, base]); body.position.set(0, 1.35, -1.6); body.castShadow = true; g.add(body);
      B(g, 2.25, 0.12, 2.95, dark, 0, 0.06, -1.6);
      const roof = new T.Mesh(boxG(2.4, 0.4, 3.2), [base, base, roofT, base, sign, base]); roof.position.set(0, 2.8, -1.6); g.add(roof);
      B(g, 2.3, 0.06, 0.4, base, 0, 1.0, -0.0); // counter shelf
      B(g, 0.45, 0.32, 0.35, lam('#c0392b'), -0.7, 0.16, 0.05); B(g, 0.45, 0.32, 0.35, lam('#2e7d32'), -0.7, 0.48, 0.05); // bottle crates
      return g;
    },
    kvass() {
      const g = new T.Group(), y = lam('#ffffff', { map: TX.kvass }), yEnd = lam('#e0b33a', { map: TX.grime }), dark = lam('#2e2d2b'), tyre = lam('#2a2826');
      const tank = new T.Mesh(cylG(0.78, 0.78, 2.5, 12), [y, yEnd, yEnd]); tank.rotation.set(Math.PI / 2, 0, Math.PI / 2); tank.position.set(0, 1.15, -1.95); tank.castShadow = true; g.add(tank);
      B(g, 1.1, 0.12, 2.6, dark, 0, 0.42, -1.95);
      for (const x of [-0.82, 0.82]) { Cy(g, 0.32, 0.32, 0.18, 10, tyre, x, 0.32, -2.0, 0, 0, Math.PI / 2); B(g, 0.26, 0.05, 0.8, yEnd, x, 0.68, -2.0); }
      B(g, 0.1, 0.1, 1.2, dark, 0, 0.42, -0.6); Cy(g, 0.09, 0.09, 0.08, 8, tyre, 0, 0.09, -0.35, 0, 0, Math.PI / 2); B(g, 0.04, 0.3, 0.04, dark, 0, 0.25, -0.35);
      Cy(g, 0.05, 0.05, 0.25, 6, lam('#b9bcbc'), 0, 0.55, -3.25, Math.PI / 2);
      B(g, 0.5, 0.06, 0.4, dark, 0, 1.95, -1.9);
      return g;
    },
    containers() {
      const g = new T.Group(), m = lam('#ffffff', { map: TX.container }), dark = lam('#2e2d2b'), bag = lam('#2c2c30'), bag2 = lam('#4a4a52');
      const body = B(g, 2.1, 1.12, 1.5, m, 0, 0.7, -0.95); body.castShadow = true;
      B(g, 2.2, 0.06, 1.6, lam('#4a5548'), 0, 1.27, -0.95);
      for (const x of [-0.85, 0.85]) for (const z of [-0.35, -1.55]) Cy(g, 0.08, 0.08, 0.06, 6, dark, x, 0.08, z, 0, 0, Math.PI / 2);
      const sg = geoCache.sph || (geoCache.sph = new T.IcosahedronGeometry(0.25, 0));
      [[-0.5, -0.8, bag], [0.2, -1.1, bag2], [0.6, -0.7, bag]].forEach(([x, z, mm]) => { const s = new T.Mesh(sg, mm); s.position.set(x, 1.2, z); s.scale.set(1, 0.7, 1); g.add(s); });
      B(g, 0.3, 0.02, 0.4, lam('#d8c9a0'), -0.2, 1.33, -1.3, 0.3, 0.4, 0);
      return g;
    },
    pipe() {
      const g = new T.Group(), foil = lam('#ffffff', { map: TX.foil }), conc = lam('#ffffff', { map: TX.concrete[0] }), cap = lam('#6e6d68');
      for (const z of [-0.37, -0.85]) { const p = new T.Mesh(cylG(0.23, 0.23, 2.5, 10), [foil, cap, cap]); p.rotation.z = Math.PI / 2; p.position.set(0, 0.6, z); p.castShadow = true; g.add(p); }
      for (const x of [-1.0, 1.0]) B(g, 0.3, 0.38, 1.1, conc, x, 0.19, -0.61);
      return g;
    },
    laundry() {
      const g = new T.Group(), pole = lam('#5a7a8a', { map: TX.grime }), line = lam('#d8d2bd');
      for (const x of [-1.18, 1.18]) { Cy(g, 0.04, 0.05, 2.55, 6, pole, x, 1.27, -0.5); B(g, 0.06, 0.06, 0.6, pole, x, 2.5, -0.5); }
      B(g, 2.36, 0.015, 0.015, line, 0, 2.42, -0.35); B(g, 2.36, 0.015, 0.015, line, 0, 2.42, -0.65);
      const items = [[-0.55, 0.95, 1.22, 0, -0.35], [0.28, 0.55, 0.62, 3, -0.35], [0.75, 0.42, 0.95, 1, -0.35], [-0.2, 0.8, 1.15, 2, -0.65], [0.7, 0.5, 0.5, 3, -0.65]];
      items.forEach(([x, w, h, t, z], i) => {
        const pv = keep(new T.Group(), 'flap', i * 1.3); pv.position.set(x, 2.42, z);
        const m = lam('#ffffff', { map: TX.sheets[t], side: T.DoubleSide });
        plane(pv, w, h, m, 0, -h / 2, 0); g.add(pv);
      });
      return g;
    },
    beater(low) {
      const g = new T.Group(), pm = lam('#4f7a8c', { map: TX.grime }), cm = lam('#ffffff', { map: TX.carpet, side: T.DoubleSide });
      const H = low ? 0.85 : 2.15, X = low ? 1.08 : 1.15;
      for (const x of [-X, X]) Cy(g, 0.045, 0.045, H + 0.05, 6, pm, x, (H + 0.05) / 2, -0.5);
      Cy(g, 0.04, 0.04, X * 2 + 0.1, 6, pm, 0, H, -0.5, 0, 0, Math.PI / 2);
      if (!low) Cy(g, 0.035, 0.035, X * 2 + 0.1, 6, pm, 0, 1.75, -0.62, 0, 0, Math.PI / 2);
      const pv = keep(new T.Group(), 'flap', 0.5); pv.position.set(0, H, -0.47); pv.userData.amp = 0.06;
      const ch = low ? 0.42 : 0.95, cw = low ? 1.5 : 1.9;
      plane(pv, cw, ch, cm, 0, -ch / 2, 0.02); plane(pv, cw, ch * 0.4, cm, 0, -ch * 0.2, -0.08); g.add(pv);
      if (low) { for (const x of [-X, X]) B(g, 0.3, 0.05, 0.3, pm, x, 0.02, -0.5); }
      return g;
    },
    barrier(low) {
      const g = new T.Group(), st = lam('#ffffff', { map: TX.stripes }), sv = lam('#ffffff', { map: TX.stripesV }), dark = lam('#3a3936'), box = lam('#5a6a78', { map: TX.grime });
      if (!low) {
        B(g, 0.2, 1.35, 0.2, sv, -1.28, 0.675, -0.5); B(g, 0.4, 0.4, 0.4, box, -1.28, 1.25, -0.5);
        B(g, 2.7, 0.11, 0.11, st, 0.05, 1.25, -0.5); B(g, 0.35, 0.28, 0.2, dark, -1.62, 1.25, -0.5);
        B(g, 0.06, 1.2, 0.06, dark, 1.3, 0.6, -0.5); B(g, 0.2, 0.06, 0.12, dark, 1.3, 1.18, -0.5);
        B(g, 0.6, 0.06, 0.5, dark, -1.28, 0.03, -0.5);
      } else {
        for (const x of [-0.95, 0.95]) { B(g, 0.06, 0.78, 0.06, dark, x, 0.36, -0.38, 0.28); B(g, 0.06, 0.78, 0.06, dark, x, 0.36, -0.62, -0.28); }
        B(g, 2.3, 0.2, 0.04, st, 0, 0.58, -0.48);
        Cy(g, 0.07, 0.07, 0.08, 8, basic('#ff7a2a'), 0.95, 0.72, -0.48, Math.PI / 2);
      }
      return g;
    },
    concrete() {
      const g = new T.Group(), a = lam('#ffffff', { map: TX.concrete[0] }), b = lam('#ffffff', { map: TX.concrete[1] });
      B(g, 1.12, 0.58, 0.95, b, -0.58, 0.29, -0.62).castShadow = true; B(g, 1.12, 0.58, 0.95, a, 0.58, 0.29, -0.6).castShadow = true;
      B(g, 1.2, 0.28, 0.6, a, 0.12, 0.72, -0.6, 0, 0.2, 0);
      seg(g, [-0.2, 0.86, -0.6], [-0.2, 1.0, -0.6], 0.015, lam('#8a4b2a')); seg(g, [0.4, 0.86, -0.6], [0.4, 1.0, -0.6], 0.015, lam('#8a4b2a'));
      return g;
    },
    tyres() {
      const g = new T.Group(), t = lam('#2a2826'), w = lam('#e8e4d8'), bl = lam('#3a6aa0');
      const tg = geoCache.tor || (geoCache.tor = new T.TorusGeometry(0.3, 0.13, 5, 10));
      const put = (x, y, z, m, rx) => { const o = new T.Mesh(tg, m); o.rotation.x = rx == null ? Math.PI / 2 : rx; o.position.set(x, y, z); o.castShadow = true; g.add(o); };
      put(-0.55, 0.13, -0.55, t); put(0.1, 0.13, -0.7, t); put(0.6, 0.13, -0.45, w); put(-0.3, 0.39, -0.65, t); put(0.35, 0.39, -0.6, t); put(0.0, 0.62, -0.62, bl);
      put(-0.75, 0.43, -1.0, t, 0.25);
      return g;
    },
    manhole() {
      const g = new T.Group(), blk = basic('#141414'), iron = lam('#4a4640'), leg = lam('#d8d2bd'), sgn = lam('#ffffff', { map: TX.tripod, side: T.DoubleSide, transparent: true, alphaTest: 0.5 });
      const hole = new T.Mesh(new T.CircleGeometry(0.42, 12), blk); hole.rotation.x = -Math.PI / 2; hole.position.set(0, 0.02, -0.8); g.add(hole);
      const rim = new T.Mesh(geoCache.rim || (geoCache.rim = new T.TorusGeometry(0.46, 0.05, 4, 14)), iron); rim.rotation.x = Math.PI / 2; rim.position.set(0, 0.02, -0.8); g.add(rim);
      Cy(g, 0.42, 0.42, 0.04, 12, iron, 0.68, 0.3, -1.25, 0, 0, 1.25);
      const top = [0, 0.95, -0.8];
      for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; seg(g, [Math.cos(a) * 0.6, 0, -0.8 + Math.sin(a) * 0.6], top, 0.03, leg); }
      B(g, 0.3, 0.05, 0.05, lam('#c42a24'), 0, 0.45, -0.38);
      plane(g, 0.42, 0.42, sgn, 0, 0.62, -0.36, -0.1);
      const st = keep(new T.Group(), 'steam'); st.position.set(0, 0, -0.8);
      const sm = new T.MeshLambertMaterial({ color: '#eef0f0', transparent: true, opacity: 0.25, depthWrite: false });
      const sg = geoCache.sph2 || (geoCache.sph2 = new T.IcosahedronGeometry(0.3, 0));
      for (let i = 0; i < 3; i++) { const p = new T.Mesh(sg, sm); p.userData.ph = i / 3; st.add(p); }
      g.add(st);
      return g;
    },
    babushka() {
      const g = new T.Group(), w = keep(new T.Group(), 'walk'); g.add(w);
      const coat = lam(pick(['#4a3a32', '#3d4048', '#5a4a3a']), { map: TX.grime }), skin = lam('#d9a988'), scarf = lam('#ffffff', { map: TX.scarf }), st = lam('#5a4a40'), shoe = lam('#2a2826'), tart = lam('#ffffff', { map: TX.tartan }), dark = lam('#2e2d2b');
      Cy(w, 0.17, 0.34, 0.95, 8, coat, 0, 0.75, -0.8, 0.18);
      const sg = geoCache.hd || (geoCache.hd = new T.SphereGeometry(0.13, 8, 6));
      const hd = new T.Mesh(sg, skin); hd.position.set(0, 1.27, -0.67); w.add(hd);
      const sc = new T.Mesh(sg, scarf); sc.scale.set(1.18, 1.12, 1.1); sc.position.set(0, 1.31, -0.71); w.add(sc);
      B(w, 0.22, 0.16, 0.14, scarf, 0, 1.15, -0.74);
      for (const x of [-0.08, 0.08]) { B(w, 0.08, 0.3, 0.08, st, x, 0.15, -0.82); B(w, 0.1, 0.06, 0.16, shoe, x, 0.03, -0.8); }
      for (const x of [-0.17, 0.17]) B(w, 0.09, 0.09, 0.42, coat, x, 0.95, -0.52, 0.5);
      B(w, 0.36, 0.46, 0.26, tart, 0, 0.52, -0.22); B(w, 0.3, 0.04, 0.04, dark, 0, 0.96, -0.36);
      seg(w, [0, 0.96, -0.36], [0, 0.3, -0.33], 0.02, dark);
      for (const x of [-0.2, 0.2]) Cy(w, 0.1, 0.1, 0.05, 8, dark, x, 0.1, -0.2, 0, 0, Math.PI / 2);
      B(w, 0.22, 0.2, 0.06, lam('#6a8a3a'), 0.05, 0.85, -0.22); // leek/green onions sticking out
      mergeStatic(w);
      return g;
    },
    dogs() {
      const g = new T.Group();
      const spots = [[-0.55, -0.6, 1], [0.35, -1.25, -1], [0.75, -1.75, 1]];
      const furs = ['#a87a4a', '#2e2b28', '#8a7a68'];
      spots.forEach(([x, z, dir], i) => {
        const fur = lam(furs[i % 3]), fd = lam('#3a2a1e');
        const d = keep(new T.Group(), 'dog', i * 1.7); d.position.set(x, 0, z); d.rotation.y = dir * Math.PI / 2; d.userData.x0 = x;
        const sc = i === 2 ? 0.8 : 1; d.scale.set(sc, sc, sc);
        B(d, 0.24, 0.24, 0.62, fur, 0, 0.44, 0); B(d, 0.2, 0.2, 0.24, fur, 0, 0.58, 0.4); B(d, 0.11, 0.1, 0.14, fd, 0, 0.53, 0.56);
        B(d, 0.05, 0.09, 0.04, fd, -0.07, 0.71, 0.36); B(d, 0.05, 0.09, 0.04, fd, 0.07, 0.71, 0.36); B(d, 0.05, 0.05, 0.3, fur, 0, 0.56, -0.42, 0.7);
        mergeStatic(d);
        for (const lz of [0.22, -0.22]) { const lg = keep(new T.Group(), 'leg', lz > 0 ? 0 : Math.PI); lg.position.set(0, 0.34, lz); B(lg, 0.2, 0.34, 0.07, fur, 0, -0.17, 0); d.add(lg); }
        g.add(d);
      });
      return g;
    },
    puddle() {
      const g = new T.Group();
      const m = new T.MeshLambertMaterial({ color: '#8a949a', map: TX.puddle, transparent: true, depthWrite: false, emissive: '#1a2024', polygonOffset: true, polygonOffsetFactor: -2 });
      const p = new T.Mesh(geoCache.pud || (geoCache.pud = new T.CircleGeometry(1, 16)), m); p.rotation.x = -Math.PI / 2; p.scale.set(1.15, 1.6, 1); p.position.set(0, 0.025, -1.5); g.add(keep(p));
      return g;
    },
  };

  function getTemplate(type) {
    let key = type, build;
    switch (type) {
      case 'lada': key = 'lada:' + (chance(0.5) ? 'f' : 'r'); build = () => BUILD.lada(key.slice(5)); break;
      case 'lada_moving': build = () => BUILD.lada('m'); break;
      case 'kiosk': { const v = RI(0, 1); key = 'kiosk:' + v; build = () => BUILD.kiosk(v); break; }
      case 'beater_low': build = () => BUILD.beater(true); break;
      case 'beater': build = () => BUILD.beater(false); break;
      case 'barrier_low': build = () => BUILD.barrier(true); break;
      case 'barrier': build = () => BUILD.barrier(false); break;
      default: build = BUILD[type];
    }
    if (!templates[key]) { const t = build(); mergeStatic(t); templates[key] = t; }
    return templates[key];
  }

  function init(sc) {
    scene = sc || scene;
    if (inited) return;
    T = window.THREE; if (!T) return;
    TX = textures();
    PAINT = new T.MeshLambertMaterial({ color: PAINTS[0], map: TX.grime }); PAINT.userData.paint = 1;
    VC = new T.MeshLambertMaterial({ vertexColors: true });
    PAINTS.forEach(paintMat);
    inited = true;
  }

  function collectAnim(obj) { const a = []; obj.traverse((o) => { if (o.userData.anim) a.push(o); }); return a; }

  function create(type) {
    init();
    if (!DEF[type]) { console.warn('G.Obstacles: unknown type', type); type = 'concrete'; }
    const pool = pools[type] || (pools[type] = []);
    let rec = pool.pop();
    if (!rec) {
      const obj = getTemplate(type).clone(true);
      const def = DEF[type];
      rec = { type, object: obj, colliders: def.col.map((c) => ({ min: c.min.slice(), max: c.max.slice(), kind: c.kind })), length: def.len, moveSpeed: def.move || 0, anim: collectAnim(obj), paint: [] };
      obj.traverse((o) => { if (o.userData.paint) rec.paint.push(o); });
      obj.userData.obstacle = type;
      recOf.set(obj, rec);
    }
    const o = rec.object; o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.visible = true;
    if (rec.paint.length) { const m = paintMat(pick(PAINTS)); rec.paint.forEach((p) => (p.material = m)); }
    rec._orph = 0; live.add(rec);
    if (rec.anim.length) activeAnim.add(rec);
    return rec;
  }

  // coins
  let coinGeo = null, coinMats = null;
  function createCoin() {
    init();
    let c = (pools.__coin || (pools.__coin = [])).pop();
    if (!c) {
      if (!coinGeo) {
        coinGeo = new T.CylinderGeometry(0.3, 0.3, 0.07, 16); coinGeo.rotateX(Math.PI / 2);
        const side = coinGeo.groups[0], uv = coinGeo.attributes.uv, idx = coinGeo.index;
        for (let k = side.start; k < side.start + side.count; k++) uv.setXY(idx.getX(k), 0.5, 0.97); // rim pixel of the face texture
        coinGeo.clearGroups();
        coinMats = new T.MeshLambertMaterial({ color: '#ffffff', map: TX.coin, emissive: '#5a3c00', emissiveIntensity: 0.6 });
      }
      c = new T.Mesh(coinGeo, coinMats); c.userData.coin = 1;
    }
    c.position.set(0, 0, 0); c.scale.set(1, 1, 1); c.visible = true; c.userData._orph = 0;
    activeCoins.add(c);
    return c;
  }

  const POW_COL = { magnet: '#ff5a4a', jump: '#5aff8a', board: '#ff4fc0', x2: '#ffcf3a' };
  const powTpl = {};
  function buildPower(kind) {
    const g = new T.Group(), m = new T.Group(); m.name = 'model'; g.add(m);
    const em = (c, e) => new T.MeshLambertMaterial({ color: c, emissive: e || c, emissiveIntensity: 0.35 });
    if (kind === 'magnet') {
      const t = new T.Mesh(new T.TorusGeometry(0.26, 0.09, 6, 12, Math.PI), em('#d8302a')); t.rotation.z = Math.PI; m.add(t);
      for (const x of [-0.26, 0.26]) B(m, 0.19, 0.16, 0.19, em('#e8eaea', '#888'), x, 0.06, 0);
    } else if (kind === 'jump') {
      const wh = em('#f2f0e8', '#666'), up = em('#38c060', '#1a6a30'), wing = new T.MeshLambertMaterial({ color: '#ffffff', emissive: '#888', side: T.DoubleSide });
      B(m, 0.24, 0.07, 0.5, wh, 0, -0.12, 0); B(m, 0.22, 0.18, 0.32, up, 0, 0.0, -0.06); B(m, 0.2, 0.12, 0.2, up, 0, -0.04, 0.15);
      B(m, 0.04, 0.05, 0.3, wh, 0.11, 0.02, -0.06); // stripe
      for (const s of [-1, 1]) { const w = plane(m, 0.32, 0.18, wing, s * 0.24, 0.1, -0.1, 0, s * 0.5); w.rotation.z = s * 0.4; }
      for (const z of [-0.15, 0.15]) Cy(m, 0.05, 0.05, 0.14, 6, em('#b9bcbc', '#555'), 0, -0.22, z);
    } else if (kind === 'board') {
      const deck = new T.Mesh(boxG(0.24, 0.035, 0.8), [em('#222'), em('#222'), new T.MeshLambertMaterial({ color: '#fff', map: TX.deck, emissive: '#fff', emissiveMap: TX.deck, emissiveIntensity: 0.4 }), em('#c8a060'), em('#222'), em('#222')]); m.add(deck);
      for (const z of [-0.27, 0.27]) { B(m, 0.2, 0.04, 0.05, em('#b9bcbc', '#555'), 0, -0.04, z); for (const x of [-0.1, 0.1]) Cy(m, 0.04, 0.04, 0.04, 8, em('#f2e23a'), x, -0.08, z, 0, 0, Math.PI / 2); }
      m.rotation.x = -0.6;
    } else {
      const fr = new T.MeshLambertMaterial({ color: '#fff', map: TX.cassette, emissive: '#fff', emissiveMap: TX.cassette, emissiveIntensity: 0.35 }), bk = em('#26272b', '#111');
      const c = new T.Mesh(boxG(0.64, 0.4, 0.08), [bk, bk, bk, bk, fr, fr]); m.add(c);
    }
    m.scale.setScalar(1.25);
    const halo = glowSprite(POW_COL[kind], 1.6); g.add(halo);
    return g;
  }
  function createPowerup(kind) {
    init();
    if (!POW_COL[kind]) kind = 'magnet';
    const pool = pools['__p' + kind] || (pools['__p' + kind] = []);
    let p = pool.pop();
    if (!p) { if (!powTpl[kind]) powTpl[kind] = buildPower(kind); p = powTpl[kind].clone(true); p.userData.power = kind; p.userData.model = p.children[0]; }
    p.position.set(0, 0, 0); p.scale.set(1, 1, 1); p.visible = true; p.userData._orph = 0; p.userData.ph = rnd() * 6;
    activePow.add(p);
    return p;
  }

  function release(x) {
    if (!x) return;
    const obj = x.isObject3D ? x : x.object;
    if (!obj) return;
    if (obj.parent) obj.parent.remove(obj);
    if (obj.userData.coin) { activeCoins.delete(obj); pools.__coin.push(obj); return; }
    if (obj.userData.power) { activePow.delete(obj); (pools['__p' + obj.userData.power] || (pools['__p' + obj.userData.power] = [])).push(obj); return; }
    const rec = recOf.get(obj);
    if (!rec) return;
    activeAnim.delete(rec); live.delete(rec);
    if (pools[rec.type].indexOf(rec) < 0) pools[rec.type].push(rec);
  }

  function update(dt) {
    dt = Math.min(dt || 0, 0.1); time += dt;
    const ry = time * 3.2;
    for (const c of activeCoins) { if (!c.parent && ++c.userData._orph > 30) { activeCoins.delete(c); continue; } c.rotation.y = ry; }
    for (const p of activePow) {
      if (!p.parent && ++p.userData._orph > 30) { activePow.delete(p); continue; }
      const m = p.userData.model; m.position.y = Math.sin(time * 3 + p.userData.ph) * 0.12; m.rotation.y = time * 1.8;
    }
    for (const rec of activeAnim) {
      if (!rec.object.parent && ++rec._orph > 30) { activeAnim.delete(rec); continue; }
      for (const o of rec.anim) {
        const a = o.userData.anim, ph = o.userData.ph || 0;
        if (a === 'flap') o.rotation.x = Math.sin(time * 2.3 + ph) * (o.userData.amp || 0.22) + 0.05;
        else if (a === 'leg') o.rotation.x = Math.sin(time * 13 + ph) * 0.55;
        else if (a === 'dog') { o.position.x = o.userData.x0 + Math.sin(time * 0.9 + ph) * 0.25; o.position.y = Math.abs(Math.sin(time * 13 + ph)) * 0.03; }
        else if (a === 'walk') { o.position.y = Math.abs(Math.sin(time * 5)) * 0.04; o.rotation.z = Math.sin(time * 5) * 0.04; }
        else if (a === 'steam') {
          for (const s of o.children) { const u = (time * 0.45 + s.userData.ph) % 1; s.position.set(Math.sin(u * 5 + s.userData.ph * 9) * 0.15, 0.1 + u * 1.6, 0); s.scale.setScalar(0.4 + u * 1.2 * (1 - u) * 2.2); }
        }
      }
    }
  }

  const Obstacles = {
    init, create, createCoin, createPowerup, release, update, nextPattern,
    TYPES, DEF, POOLS, PHYS, SPAWN_DIST: 175,
    validate, speedFor, _live: live,
    stats() { let n = 0; for (const k in pools) n += pools[k].length; return { pooled: n, anim: activeAnim.size, coins: activeCoins.size, pow: activePow.size }; },
  };
  G.Obstacles = Obstacles;
  if (typeof module !== 'undefined' && module.exports) module.exports = Obstacles;
})();
