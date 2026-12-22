// Бот для GitHub Actions: проверяет крипту и шлёт в Telegram только сильные сигналы.
const { Strategy } = require("./strategy.js");
const PAIRS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT"], MIN = 5;
const manual = process.env.EVENT === "workflow_dispatch";
async function send(text) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: process.env.CHAT_ID, text }) });
  const d = await r.json();
  if (!d.ok) throw new Error("Telegram: " + d.description);
  console.log("отправлено");
}
(async () => {
  const lines = []; let failed = 0;
  for (const sym of PAIRS) {
    try {
      const d = await (await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${MIN}m&limit=500`)).json();
      const c = d.map(k => ({ time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4] })).filter(x => x.time + MIN * 60 <= Date.now() / 1000);
      const s = Strategy.decide(c, Strategy.indicators(c), c.length - 1), late = (Date.now() / 1000 - c.at(-1).time) / 60 - MIN;
      const dir = s.dir > 0 ? "⬆️ ВВЕРХ" : "⬇️ ВНИЗ", name = sym.replace("USDT", "/USDT");
      lines.push(`${name}: ${dir}, голосов ${Math.abs(s.score)} из 7`); console.log(lines.at(-1));
      if (s.level === 2) await send(`${name}\n${dir}\nСильный сигнал, время сделки ${MIN} минут\nЦена: ${c.at(-1).close}\n` +
        (late < 1 ? "✅ Свежий сигнал" : `⚠️ Опоздание ${late.toFixed(0)} мин, лучше пропустить`));
    } catch (e) { failed++; console.log(sym, e.message); }
  }
  if (manual) await send("🔎 Проверка по кнопке\n" + lines.join("\n") + "\n\nСильный сигнал начинается с 5 голосов.");
  if (failed) process.exitCode = 1;
})().catch(e => { console.log(e.message); process.exit(1); });
