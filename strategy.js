// Индикаторы и голоса. Один и тот же файл использует приложение и проверка на истории.
(function (root) {
  const ema = (d, p) => { const k = 2 / (p + 1), o = [d[0]]; for (let i = 1; i < d.length; i++) o.push(d[i] * k + o[i - 1] * (1 - k)); return o; };
  const sma = (d, p) => { const o = []; let s = 0; for (let i = 0; i < d.length; i++) { s += d[i]; if (i >= p) s -= d[i - p]; o.push(i >= p - 1 ? s / p : NaN); } return o; };
  function rsi(d, p) {
    const o = Array(d.length).fill(NaN); let g = 0, l = 0;
    for (let i = 1; i < d.length; i++) {
      const x = d[i] - d[i - 1], u = Math.max(x, 0), w = Math.max(-x, 0);
      if (i <= p) { g += u / p; l += w / p; } else { g = (g * (p - 1) + u) / p; l = (l * (p - 1) + w) / p; }
      if (i >= p) o[i] = g + l === 0 ? 50 : 100 * g / (g + l);
    }
    return o;
  }
  function boll(d, p, m) {
    const mid = sma(d, p), up = [], lo = [];
    for (let i = 0; i < d.length; i++) {
      let s = 0; if (i >= p - 1) for (let j = i - p + 1; j <= i; j++) s += (d[j] - mid[i]) ** 2;
      const sd = Math.sqrt(s / p); up.push(mid[i] + m * sd); lo.push(mid[i] - m * sd);
    }
    return { mid, up, lo };
  }
  function hl(c, i, p) { let h = -Infinity, l = Infinity; for (let j = Math.max(0, i - p + 1); j <= i; j++) { if (c[j].high > h) h = c[j].high; if (c[j].low < l) l = c[j].low; } return [h, l]; }
  function sar(c) {
    const o = [c[0].low]; let up = true, af = .02, ep = c[0].high, s = c[0].low;
    for (let i = 1; i < c.length; i++) {
      s += af * (ep - s);
      if (up) {
        s = Math.min(s, c[i - 1].low, i > 1 ? c[i - 2].low : Infinity);
        if (c[i].low < s) { up = false; s = ep; ep = c[i].low; af = .02; }
        else if (c[i].high > ep) { ep = c[i].high; af = Math.min(.2, af + .02); }
      } else {
        s = Math.max(s, c[i - 1].high, i > 1 ? c[i - 2].high : -Infinity);
        if (c[i].high > s) { up = true; s = ep; ep = c[i].high; af = .02; }
        else if (c[i].low < ep) { ep = c[i].low; af = Math.min(.2, af + .02); }
      }
      o.push(up ? 1 : -1);
    }
    o[0] = 0; return o;
  }
  function indicators(c) {
    const cl = c.map(x => x.close), n = cl.length, med = c.map(x => (x.high + x.low) / 2), tp = c.map(x => (x.high + x.low + x.close) / 3);
    const e12 = ema(cl, 12), e26 = ema(cl, 26), mac = e12.map((x, i) => x - e26[i]), sg = ema(mac, 9);
    const s5 = sma(med, 5), s34 = sma(med, 34), t20 = sma(tp, 20);
    const rawK = [], cci = [], atr = []; let a = 0;
    for (let i = 0; i < n; i++) {
      const [h, l] = hl(c, i, 14); rawK.push(h === l ? 50 : 100 * (cl[i] - l) / (h - l));
      let md = 0; if (i >= 19) for (let j = i - 19; j <= i; j++) md += Math.abs(tp[j] - t20[i]) / 20;
      cci.push(md ? (tp[i] - t20[i]) / (.015 * md) : 0);
      const tr = i ? Math.max(c[i].high - c[i].low, Math.abs(c[i].high - cl[i - 1]), Math.abs(c[i].low - cl[i - 1])) : c[i].high - c[i].low;
      a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14; atr.push(a);
    }
    return { cl, e9: ema(cl, 9), e21: ema(cl, 21), e50: ema(cl, 50), rsi: rsi(cl, 14), bb: boll(cl, 20, 2), hist: mac.map((x, i) => x - sg[i]), ao: s5.map((x, i) => x - s34[i]), k: sma(rawK, 3), cci, atr, sar: sar(c) };
  }
  // Голоса на свече i: 1 = вверх, -1 = вниз, 0 = молчит.
  // Все семь ищут разворот: на истории вход против сильного движения работал лучше, чем вход по тренду.
  const NAMES = { bb: "Боллинджер", rsi: "RSI 14", stoch: "Стохастик", cci: "CCI 20", dist: "Отрыв от EMA 50", streak: "Серия свечей", big: "Резкая свеча" };
  function votes(c, I, i) {
    const s = x => x > 0 ? 1 : x < 0 ? -1 : 0, lo = (v, a, b) => v < a ? 1 : v > b ? -1 : 0, cl = I.cl[i], a = I.atr[i] || 1e-9;
    let st = 0;
    for (let j = i; j > i - 6 && j >= 0; j--) { const d = s(c[j].close - c[j].open); if (!d || (st && d !== s(st))) break; st += d; }
    return {
      bb: cl > I.bb.up[i] ? -1 : cl < I.bb.lo[i] ? 1 : 0,
      rsi: lo(I.rsi[i], 30, 70), stoch: lo(I.k[i], 20, 80), cci: lo(I.cci[i], -100, 100),
      dist: lo((cl - I.e50[i]) / a, -3, 3), streak: Math.abs(st) >= 3 ? -s(st) : 0,
      big: lo((c[i].close - c[i].open) / a, -1.5, 1.5)
    };
  }
  // Решение: направление есть всегда, level показывает силу (2 сильный, 1 средний, 0 слабый)
  function decide(c, I, i) {
    const v = votes(c, I, i), score = Object.values(v).reduce((x, y) => x + y, 0), n = Math.abs(score);
    const dir = score ? Math.sign(score) : (I.cl[i] > I.bb.mid[i] ? -1 : 1);
    return { votes: v, score, dir, level: n >= 5 ? 2 : n >= 3 ? 1 : 0 };
  }
  // Доля угаданных свечей на истории (до 22.12.2026: крипта 40/150/365 дней, валюты ~5000 свечей на пару).
  // Индекс в массиве: слабый, средний, сильный. Вход сразу после закрытия свечи, сделка на одну свечу.
  const HIST = { crypto: { 1: [51, 53, 54], 5: [51, 53, 56], 15: [52, 55, 56] }, forex: { 1: [53, 44, 37], 5: [52, 53, 52], 15: [53, 53, 53] } };
  // На валютах большое число голосов не давало перевеса, поэтому «сильных» сигналов там нет, а на минутке все слабые.
  function grade(isCrypto, min, level) {
    return { level: isCrypto ? level : min === 1 ? 0 : Math.min(level, 1), rate: HIST[isCrypto ? "crypto" : "forex"][min][level] };
  }
  root.Strategy = { indicators, votes, decide, grade, NAMES };
})(typeof module !== "undefined" ? module.exports : window);
