// Форекс-бот EUR/USD, часовые свечи: шлёт в Telegram вход, стоп, тейк и объём. Сам сделок не открывает.
// Котировки: Yahoo (GitHub Actions) или MetaTrader 5 (mt5_bot.py передаёт их через --stdin).
// DRY=1 — печатать сообщения вместо отправки.
const F = require("./forex.js");
const RULE = F.RULES.breakout, HOUR = 3600;
const manual = process.env.EVENT === "workflow_dispatch";
const RISK = +(process.env.RISK_PCT || 1);

async function send(text) {
  if (process.env.DRY) return console.log(text + "\n");
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: process.env.CHAT_ID, text }) });
  const d = await r.json();
  if (!d.ok) throw new Error("Telegram: " + d.description);
  console.log("отправлено");
}
async function yahoo() {
  const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/EURUSD=X?interval=1h&range=6mo", { headers: { "user-agent": "Mozilla/5.0" } });
  if (!r.ok) throw new Error("Yahoo: HTTP " + r.status);
  const x = (await r.json()).chart.result[0], q = x.indicators.quote[0], now = Date.now() / 1000;
  const candles = x.timestamp.map((time, i) => ({ time, open: q.open[i], high: q.high[i], low: q.low[i], close: q.close[i] }))
    .filter(k => [k.open, k.high, k.low, k.close].every(Number.isFinite) && k.time % HOUR === 0 && k.time + HOUR <= now);
  if (!candles.length) throw new Error("Yahoo: нет свечей");
  return { candles, price: x.meta.regularMarketPrice, late: (now - candles.at(-1).time - HOUR) / 60, source: "Yahoo" };
}
async function stdin() { let s = ""; for await (const p of process.stdin) s += p; return JSON.parse(s); }

const side = p => p.dir > 0 ? "⬆️ ПОКУПКА" : "⬇️ ПРОДАЖА";
(async () => {
  const m = process.argv.includes("--stdin") ? await stdin() : await yahoo();
  if (m.late > 90) { // выходные: новых свечей нет, старый сигнал не повторяем
    console.log("рынок закрыт");
    if (manual) await send("🔎 EUR/USD: рынок закрыт, новых котировок нет.");
    return;
  }
  const balance = +(m.balance || process.env.BALANCE_EUR || 500);
  const s = F.live(m.candles, RULE, m.price, m.spread);
  for (const t of s.closed)
    await send(`EUR/USD: расчётная сделка закрыта\n${t.r > 0 ? "✅ Тейк" : "❌ Стоп"} ${t.exit.toFixed(5)}, итог ${t.r > 0 ? "+" : "−"}${Math.abs(t.r).toFixed(1)} от риска`);
  if (s.signal) {
    const p = s.signal, lot = F.lots(balance, RISK, p), lose = lot * p.pips * 10 / p.entry;
    await send(`EUR/USD, 1 час\n${side(p)}\nВход: ${p.entry.toFixed(5)}\nСтоп: ${p.stop.toFixed(5)} (${p.pips.toFixed(0)} п.)\nТейк: ${p.take.toFixed(5)} (${(p.pips * F.REWARD).toFixed(0)} п.)\n` +
      (lot ? `Объём: ${lot.toFixed(2)} лота, риск около €${lose.toFixed(2)} при счёте €${balance.toFixed(0)}` : `⛔ Пропустить: даже 0.01 лота рискует больше ${RISK}% от €${balance.toFixed(0)}`) +
      `\nКотировки: ${m.source}` + (m.late > 15 ? `\n⚠️ Опоздание ${m.late.toFixed(0)} мин, сверьте цену` : "") + "\nТолько для демо: прибыльность не доказана");
  }
  const state = s.open ? `идёт расчётная сделка ${side(s.open)} от ${s.open.entry.toFixed(5)}, стоп ${s.open.stop.toFixed(5)}, тейк ${s.open.take.toFixed(5)}` : s.signal ? "новый сигнал" : "сигнала нет, ждём";
  console.log(state);
  if (manual) await send(`🔎 Проверка по кнопке\nEUR/USD ${m.price.toFixed(5)}: ${state}`);
})().catch(e => { console.log(e.message); process.exitCode = 1; });
