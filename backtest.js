// Проверка правил на истории: node backtest.js файл.csv   (колонки: время, open, high, low, close; время в UTC)
const fs = require("fs"), F = require("./forex.js");
const file = process.argv[2]; if (!file) { console.log("Укажите CSV: node backtest.js EURUSD_H1.csv"); process.exit(1); }
const c = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).slice(1).map(s => {
  const [t, open, high, low, close] = s.split(","); return { time: Date.parse(t.replace(" ", "T") + "Z") / 1000, open: +open, high: +high, low: +low, close: +close };
}).filter(x => [x.time, x.open, x.high, x.low, x.close].every(Number.isFinite));
const cut = Math.floor(c.length * .6), d = x => new Date(x.time * 1000).toISOString().slice(0, 10);
console.log(`${c.length} свечей, ${d(c[0])} – ${d(c.at(-1))}. Спред 1 пункт. R = риск одной сделки.`);
for (const [name, rule] of Object.entries(F.RULES))
  for (const [part, a, b] of [["первые 60%", 0, cut], ["последние 40%", cut, c.length]]) {
    const s = F.stats(F.backtest(c, rule, a, b));
    console.log(`${name.padEnd(10)} ${part.padEnd(14)} сделок ${String(s.n).padStart(3)}  в плюс ${s.win.toFixed(0)}%  итог ${s.sum.toFixed(1)}R  на сделку ${s.avg.toFixed(2)} ± ${s.err.toFixed(2)}R  просадка ${s.dd.toFixed(1)}R`);
  }
