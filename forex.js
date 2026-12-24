// Форекс: правила входа, стоп, тейк, объём и проверка на истории. Один и тот же код в боте и в проверке.
const { Strategy } = require("./strategy.js");
const PIP = 0.0001, SPREAD = 1 * PIP;          // спред 1 пункт, цены в свечах — bid
const STOP_ATR = 1.5, REWARD = 2, WARMUP = 200; // стоп 1.5 ATR, тейк вдвое дальше

function prepare(c) {
  const I = Strategy.indicators(c), k = 2 / 201;
  I.e200 = []; c.forEach((x, i) => I.e200.push(i ? x.close * k + I.e200[i - 1] * (1 - k) : x.close));
  return I;
}
// Правила: 1 = купить, -1 = продать, 0 = ждать. Смотрят только на закрытые свечи до i включительно.
const RULES = {
  // Прежняя стратегия: разворот, когда согласны хотя бы n индикаторов из 7
  reversal3: (c, I, i) => reversal(c, I, i, 3),
  reversal5: (c, I, i) => reversal(c, I, i, 5),
  // Откат по тренду: тренд по EMA 50/200, цена вернулась за EMA 21
  pullback: (c, I, i) => {
    const t = Math.sign(I.e50[i] - I.e200[i]);
    return t && (I.cl[i] - I.e200[i]) * t > 0 && (I.cl[i - 1] - I.e21[i - 1]) * t <= 0 && (I.cl[i] - I.e21[i]) * t > 0 ? t : 0;
  },
  breakout48: (c, I, i) => breakout(c, I, i, 48),
  // Рабочее правило бота: пробой 24 часов, только по тренду EMA 50/200 и только 06:00–16:00 UTC (Европа и начало США).
  // Выбрано из 81 комбинации по первым 60% истории 2017–2018. Перевес статистически не доказан.
  trend24: (c, I, i) => {
    const d = breakout(c, I, i, 24), h = new Date(c[i].time * 1000).getUTCHours();
    return d && h >= 6 && h < 16 && (I.e50[i] - I.e200[i]) * d > 0 && (I.cl[i] - I.e200[i]) * d > 0 ? d : 0;
  }
};
// Свеча закрылась выше максимума или ниже минимума предыдущих p часов
function breakout(c, I, i, p) {
  let h = -Infinity, l = Infinity;
  for (let j = i - p; j < i; j++) { h = Math.max(h, c[j].high); l = Math.min(l, c[j].low); }
  return I.cl[i] > h ? 1 : I.cl[i] < l ? -1 : 0;
}
function reversal(c, I, i, n) { const s = Strategy.decide(c, I, i).score; return Math.abs(s) >= n ? Math.sign(s) : 0; }

// bid — цена, по которой входим. Покупка идёт по ask, продажа по bid.
function plan(dir, bid, atr, spread = SPREAD) {
  const entry = dir > 0 ? bid + spread : bid, risk = STOP_ATR * atr;
  return { dir, entry, stop: entry - dir * risk, take: entry + dir * risk * REWARD, pips: risk / PIP };
}
// Объём EUR/USD, при котором стоп стоит не больше riskPct от депозита в евро. Округляем вниз; 0 = сделка слишком велика.
function lots(balanceEur, riskPct, p) {
  const eurPerLot = p.pips * 10 / p.entry; // 1 лот: пункт = $10
  return Math.floor(balanceEur * riskPct / 100 / eurPerLot * 100 + 1e-9) / 100;
}
// Одна сделка за раз. Если в одной свече задеты и стоп, и тейк, считаем стоп. Результат в R (1R = риск сделки).
function backtest(c, rule, from = WARMUP, to = c.length, spread = SPREAD, I = prepare(c)) {
  const out = [];
  for (let i = Math.max(from, WARMUP); i < to - 1; i++) {
    const dir = rule(c, I, i); if (!dir) continue;
    const p = plan(dir, c[i + 1].open, I.atr[i], spread), risk = Math.abs(p.entry - p.stop);
    let j = i + 1, exit = null;
    for (; j < to; j++) {
      const a = dir > 0 ? 0 : spread, o = c[j].open + a, h = c[j].high + a, l = c[j].low + a;
      if (dir > 0 ? l <= p.stop : h >= p.stop) { exit = j > i + 1 && (o - p.stop) * dir < 0 ? o : p.stop; break; }
      if (dir > 0 ? h >= p.take : l <= p.take) { exit = p.take; break; }
    }
    if (exit === null) { out.open = { ...p, time: c[i + 1].time }; break; } // сделка ещё не закрыта
    out.push({ ...p, time: c[i + 1].time, end: c[j].time, exit, r: (exit - p.entry) * dir / risk });
    i = j - 1;
  }
  return out;
}
// Что делать сейчас: повторяем сделки с начала прошлого месяца, чтобы, как в проверке, не открывать вторую поверх первой.
function live(c, rule, price = c.at(-1).close, spread = SPREAD) {
  const I = prepare(c), n = c.length - 1, d = new Date(c[n].time * 1000);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) / 1000, from = c.findIndex(x => x.time >= start);
  if (from < WARMUP) throw new Error("мало истории: " + c.length + " свечей");
  const done = backtest(c, rule, from, c.length, spread, I), open = done.open || null;
  const dir = open ? 0 : rule(c, I, n);
  return { open, closed: done.filter(x => x.end === c[n].time), signal: dir ? plan(dir, price, I.atr[n], spread) : null };
}
function stats(t) {
  let sum = 0, peak = 0, dd = 0;
  for (const x of t) { sum += x.r; peak = Math.max(peak, sum); dd = Math.max(dd, peak - sum); }
  const n = t.length, avg = n ? sum / n : 0, sd = n > 1 ? Math.sqrt(t.reduce((s, x) => s + (x.r - avg) ** 2, 0) / (n - 1)) : 0;
  return { n, win: n ? 100 * t.filter(x => x.r > 0).length / n : 0, sum, avg, err: n ? 1.96 * sd / Math.sqrt(n) : 0, dd };
}
module.exports = { RULES, PIP, SPREAD, REWARD, WARMUP, prepare, plan, lots, backtest, live, stats };
