import os, time, requests
from datetime import datetime, timezone, timedelta

TOKEN = os.environ["TELEGRAM_TOKEN"]
CHAT_ID = os.environ["CHAT_ID"]
TWELVE_KEY = os.environ.get("TWELVE_KEY", "")

CRYPTO = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT"]
FOREX = ["EUR/CHF", "USD/CHF", "CAD/JPY", "EUR/GBP", "AUD/JPY", "USD/CAD"]

DE = timezone(timedelta(hours=1))


def send(text):
    requests.post(f"https://api.telegram.org/bot{TOKEN}/sendMessage",
                  data={"chat_id": CHAT_ID, "text": text}, timeout=10)


def crypto_candles(sym):
    d = requests.get("https://data-api.binance.vision/api/v3/klines",
                     params={"symbol": sym, "interval": "5m", "limit": 120}, timeout=10).json()
    return [(k[0] / 1000, float(k[4])) for k in d[:-1]]


def forex_candles(sym):
    d = requests.get("https://api.twelvedata.com/time_series",
                     params={"symbol": sym, "interval": "5min", "outputsize": 120,
                             "timezone": "UTC", "apikey": TWELVE_KEY}, timeout=10).json()
    if "values" not in d:
        print(sym, d.get("message"))
        return []
    out = []
    for v in reversed(d["values"][1:]):
        t = datetime.fromisoformat(v["datetime"]).replace(tzinfo=timezone.utc).timestamp()
        out.append((t, float(v["close"])))
    return out


def ema(data, p):
    k, out = 2 / (p + 1), [data[0]]
    for x in data[1:]:
        out.append(x * k + out[-1] * (1 - k))
    return out


def rsi(data, p=14):
    g = l = 0
    for i in range(1, p + 1):
        d = data[i] - data[i - 1]
        g += max(d, 0); l += max(-d, 0)
    g /= p; l /= p
    out = []
    for i in range(p + 1, len(data)):
        d = data[i] - data[i - 1]
        g = (g * (p - 1) + max(d, 0)) / p
        l = (l * (p - 1) + max(-d, 0)) / p
        out.append(100 if l == 0 else 100 - 100 / (1 + g / l))
    return out


def signal(candles):
    if len(candles) < 60:
        return None
    c = [x[1] for x in candles]
    e50, r = ema(c, 50), rsi(c)
    if c[-1] > e50[-1] and r[-2] < 40 <= r[-1]:
        return "⬆️ ВВЕРХ", r[-1]
    if c[-1] < e50[-1] and r[-2] > 60 >= r[-1]:
        return "⬇️ ВНИЗ", r[-1]
    return None


def check(sym, candles):
    s = signal(candles)
    if not s:
        return
    direction, r = s
    candle_end = candles[-1][0] + 300
    late = (time.time() - candle_end) / 60
    entry = datetime.fromtimestamp(candle_end, DE).strftime("%H:%M")
    warn = "✅ Свежий сигнал" if late < 2 else f"⚠️ Опоздание {late:.0f} мин, лучше пропустить"
    send(f"{sym}\n{direction}\nВремя сделки: 5 минут\n"
         f"Свеча закрылась в {entry}\nЦена: {candles[-1][1]}\nRSI: {r:.1f}\n{warn}")


for s in CRYPTO:
    try:
        check(s, crypto_candles(s))
    except Exception as e:
        print(s, e)

if TWELVE_KEY and datetime.now(timezone.utc).weekday() < 5 and 7 <= datetime.now(timezone.utc).hour < 17:

    for s in FOREX:
        try:
            check(s, forex_candles(s))
        except Exception as e:
            print(s, e)
        time.sleep(8)
