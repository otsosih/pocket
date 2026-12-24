"""
Форекс-бот на котировках вашего брокера. Работает на Windows рядом с открытым MetaTrader 5.
Только читает котировки и баланс, сделок не открывает.

Установка:  pip install MetaTrader5   и Node.js 20+ (nodejs.org)
Запуск:     python mt5_bot.py          ждать новые часовые свечи и слать сигналы
            python mt5_bot.py --now    один раз проверить сейчас
            python mt5_bot.py --csv    сохранить историю в EURUSD_H1.csv для node backtest.js
Переменные: TELEGRAM_TOKEN, CHAT_ID; SYMBOL, если у брокера пара называется иначе (например EURUSD.m)
"""
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import MetaTrader5 as mt5

HERE = Path(__file__).resolve().parent
SYMBOL = os.environ.get("SYMBOL", "EURUSD")


def rates(count):
    r = mt5.copy_rates_from_pos(SYMBOL, mt5.TIMEFRAME_H1, 0, count)
    if r is None or len(r) < 2:
        raise RuntimeError(f"нет свечей {SYMBOL}: {mt5.last_error()}")
    return r


def check(manual=False):
    """Передать закрытые свечи в bot.js. Возвращает True, если всё прошло."""
    r, tick, acc = rates(3001), mt5.symbol_info_tick(SYMBOL), mt5.account_info()
    if tick is None or acc is None:
        raise RuntimeError(f"нет цены или счёта: {mt5.last_error()}")
    data = {
        "candles": [{k: float(x[k]) for k in ("time", "open", "high", "low", "close")} for x in r[:-1]],
        "price": tick.bid,
        "spread": tick.ask - tick.bid,
        "late": (tick.time - int(r[-1]["time"])) / 60,
        "balance": acc.balance if acc.currency == "EUR" else None,
        "source": acc.company,
    }
    env = {**os.environ, "EVENT": "workflow_dispatch" if manual else ""}
    p = subprocess.run(["node", str(HERE / "bot.js"), "--stdin"], input=json.dumps(data).encode(), env=env)
    return p.returncode == 0


def main():
    if not mt5.initialize():
        sys.exit(f"MetaTrader 5 не отвечает: {mt5.last_error()}")
    try:
        if not mt5.symbol_select(SYMBOL, True):
            sys.exit(f"У брокера нет пары {SYMBOL}. Задайте SYMBOL, как она названа в «Обзоре рынка».")
        if "--csv" in sys.argv:
            r = rates(50000)[:-1]
            with open(HERE / "EURUSD_H1.csv", "w") as f:
                f.write("time,open,high,low,close\n")
                for x in r:
                    t = datetime.fromtimestamp(int(x["time"]), timezone.utc)
                    f.write(f"{t:%Y-%m-%d %H:%M:%S},{x['open']},{x['high']},{x['low']},{x['close']}\n")
            print(f"Сохранено свечей: {len(r)}")
            return
        if "--now" in sys.argv:
            sys.exit(0 if check(manual=True) else 1)
        seen = int(rates(2)[-1]["time"])
        print("Жду новую часовую свечу. Остановить: Ctrl+C")
        while True:
            time.sleep(10)
            try:
                bar = int(rates(2)[-1]["time"])
                if bar != seen and check():
                    seen = bar
            except RuntimeError as e:
                print(e)
    except KeyboardInterrupt:
        pass
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
