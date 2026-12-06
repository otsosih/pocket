"""
Telegram-бот: присылает новые объявления Vinted по твоим поискам.

Запуск:
    pip install -r requirements.txt
    TELEGRAM_TOKEN=123:ABC python bot.py

Команды в боте:
    /add nike air max 90 до 40   — следить за поиском (цена «до» необязательна)
    /list                        — твои поиски
    /remove 2                    — удалить поиск №2
    /pause, /resume              — приостановить / включить уведомления
"""

from __future__ import annotations

import asyncio
import html
import json
import logging
import os
import re
from pathlib import Path

from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update
from telegram.constants import ParseMode
from telegram.ext import Application, CommandHandler, ContextTypes

from vinted import Item, VintedClient, market_median

TOKEN = os.environ.get("TELEGRAM_TOKEN", "")
DOMAIN = os.environ.get("VINTED_DOMAIN", "vinted.de")  # vinted.fr, vinted.pl, vinted.it …
INTERVAL = int(os.environ.get("CHECK_EVERY_SEC", "60"))
HOT_DISCOUNT = 0.30  # 🔥 если цена на 30%+ ниже медианы по поиску
# Список chat id через запятую — чтобы ботом не пользовались чужие люди. Пусто = все.
ALLOWED = {int(x) for x in os.environ.get("ALLOWED_CHAT_IDS", "").split(",") if x.strip()}
DATA_FILE = Path(os.environ.get("DATA_FILE", Path(__file__).with_name("data.json")))
MAX_SEEN = 1000

logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO)
log = logging.getLogger("vinted-bot")
client = VintedClient(DOMAIN)


# ---------- Хранилище ----------

def load_data() -> dict:
    if DATA_FILE.exists():
        return json.loads(DATA_FILE.read_text(encoding="utf-8"))
    return {}


def save_data(data: dict) -> None:
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(DATA_FILE)


DATA = load_data()


def chat_state(chat_id: int) -> dict:
    return DATA.setdefault(str(chat_id), {"searches": [], "paused": False, "next_id": 1})


# ---------- Разбор команд и форматирование ----------

def parse_add(text: str) -> tuple[str, float | None]:
    """'nike air max 90 до 40' -> ('nike air max 90', 40.0). Также понимает '| 40'."""
    m = re.match(r"^(.*?)\s*(?:\bдо\b|\|)\s*(\d+(?:[.,]\d+)?)\s*€?\s*$", text, re.I)
    if m and m.group(1).strip():
        return m.group(1).strip(), float(m.group(2).replace(",", "."))
    return text.strip(), None


def money(x: float, cur: str) -> str:
    sign = "€" if cur in ("EUR", "") else f" {cur}"
    return f"{x:.2f}".rstrip("0").rstrip(".") + sign


def format_item(item: Item, query: str, median: float | None) -> str:
    e = html.escape
    lines = [f"<b>{e(item.title)}</b>"]
    price = money(item.price, item.currency)
    if item.total and item.total > item.price:
        price += f" (с защитой покупателя ≈ {money(item.total, item.currency)})"
    lines.append(f"💶 {price}")
    if median:
        diff = 1 - item.price / median
        tag = "🔥 " if diff >= HOT_DISCOUNT else ""
        if diff > 0:
            lines.append(f"{tag}на {diff:.0%} дешевле медианы по поиску ({money(median, item.currency)})")
        else:
            lines.append(f"медиана по поиску: {money(median, item.currency)}")
    details = " · ".join(e(x) for x in (item.brand, item.size, item.condition) if x)
    if details:
        lines.append(details)
    lines.append(f"🔎 {e(query)}" + (f" · продавец {e(item.seller)}" if item.seller else ""))
    return "\n".join(lines)


# ---------- Команды ----------

def allowed(update: Update) -> bool:
    return not ALLOWED or update.effective_chat.id in ALLOWED


async def start(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not allowed(update):
        await update.message.reply_text(f"Нет доступа. Твой chat id: {update.effective_chat.id}")
        return
    chat_state(update.effective_chat.id)
    save_data(DATA)
    await update.message.reply_text(
        f"Привет! Я слежу за новыми объявлениями на {DOMAIN}.\n\n"
        "/add nike air max 90 до 40 — добавить поиск (цена «до» необязательна)\n"
        "/list — мои поиски\n"
        "/remove 2 — удалить поиск №2\n"
        "/pause и /resume — выключить / включить уведомления\n\n"
        f"Проверяю каждые {INTERVAL} сек. 🔥 — цена заметно ниже медианы похожих объявлений.\n"
        f"Твой chat id: {update.effective_chat.id}"
    )


async def add(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not allowed(update):
        return
    query, max_price = parse_add(" ".join(context.args))
    if not query:
        await update.message.reply_text("Напиши так: /add levis 501 до 25")
        return
    st = chat_state(update.effective_chat.id)
    search = {"id": st["next_id"], "query": query, "max_price": max_price, "seen": [], "primed": False}
    st["next_id"] += 1
    st["searches"].append(search)
    save_data(DATA)
    limit = f" до {money(max_price, 'EUR')}" if max_price else ""
    await update.message.reply_text(
        f"✅ Поиск №{search['id']}: «{query}»{limit}.\n"
        "Сейчас запомню текущие объявления и дальше буду присылать только новые."
    )


async def list_cmd(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not allowed(update):
        return
    st = chat_state(update.effective_chat.id)
    if not st["searches"]:
        await update.message.reply_text("Поисков пока нет. Добавь: /add carhartt до 30")
        return
    rows = [
        f"№{s['id']}: «{s['query']}»" + (f" до {money(s['max_price'], 'EUR')}" if s["max_price"] else "")
        for s in st["searches"]
    ]
    status = "⏸ на паузе" if st["paused"] else "▶️ работает"
    await update.message.reply_text(f"{status}\n" + "\n".join(rows))


async def remove(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if not allowed(update):
        return
    st = chat_state(update.effective_chat.id)
    try:
        sid = int(context.args[0])
    except (IndexError, ValueError):
        await update.message.reply_text("Напиши номер: /remove 2 (номера — в /list)")
        return
    before = len(st["searches"])
    st["searches"] = [s for s in st["searches"] if s["id"] != sid]
    save_data(DATA)
    await update.message.reply_text("🗑 Удалил." if len(st["searches"]) < before else "Нет такого номера.")


async def pause(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if allowed(update):
        chat_state(update.effective_chat.id)["paused"] = True
        save_data(DATA)
        await update.message.reply_text("⏸ Уведомления на паузе. /resume — включить.")


async def resume(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    if allowed(update):
        st = chat_state(update.effective_chat.id)
        st["paused"] = False
        for s in st["searches"]:  # не присылать всё, что накопилось за паузу
            s["primed"] = False
        save_data(DATA)
        await update.message.reply_text("▶️ Снова слежу за объявлениями.")


# ---------- Проверка новых объявлений ----------

async def send_item(context: ContextTypes.DEFAULT_TYPE, chat_id: int, item: Item, text: str) -> None:
    kb = InlineKeyboardMarkup([[InlineKeyboardButton("Открыть в Vinted", url=item.url)]])
    try:
        if item.photo:
            await context.bot.send_photo(chat_id, item.photo, caption=text,
                                         parse_mode=ParseMode.HTML, reply_markup=kb)
            return
    except Exception as exc:  # фото может не загрузиться — шлём текстом
        log.warning("photo failed for %s: %s", item.id, exc)
    await context.bot.send_message(chat_id, text, parse_mode=ParseMode.HTML, reply_markup=kb)


async def check(context: ContextTypes.DEFAULT_TYPE) -> None:
    for chat_id, st in list(DATA.items()):
        if st.get("paused"):
            continue
        for s in list(st["searches"]):
            try:
                items = await asyncio.to_thread(client.search, s["query"])
            except Exception as exc:
                log.warning("search %r failed: %s", s["query"], exc)
                await asyncio.sleep(5)
                continue
            seen = set(s["seen"])
            new = [i for i in items if i.id not in seen]
            if s["primed"]:
                median = market_median(items)
                for item in reversed(new):  # от старых к новым
                    if s["max_price"] and item.price > s["max_price"]:
                        continue
                    await send_item(context, int(chat_id), item, format_item(item, s["query"], median))
            s["primed"] = True
            s["seen"] = (s["seen"] + [i.id for i in new])[-MAX_SEEN:]
            save_data(DATA)
            await asyncio.sleep(2)  # не долбим Vinted запросами подряд


def main() -> None:
    if not TOKEN:
        raise SystemExit("Укажи токен бота: TELEGRAM_TOKEN=... python bot.py (токен даёт @BotFather)")
    app = Application.builder().token(TOKEN).build()
    app.add_handler(CommandHandler(["start", "help"], start))
    app.add_handler(CommandHandler("add", add))
    app.add_handler(CommandHandler("list", list_cmd))
    app.add_handler(CommandHandler("remove", remove))
    app.add_handler(CommandHandler("pause", pause))
    app.add_handler(CommandHandler("resume", resume))
    app.job_queue.run_repeating(check, interval=INTERVAL, first=5)
    log.info("Бот запущен, Vinted: %s, проверка каждые %s сек.", DOMAIN, INTERVAL)
    app.run_polling()


if __name__ == "__main__":
    main()
