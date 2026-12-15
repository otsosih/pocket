"""
Голосовой ассистент: зажал кнопку — говоришь — отпустил — Claude отвечает голосом и текстом.

Распознавание и озвучка речи делает браузер (Web Speech API, лучше всего в Chrome),
ответ даёт Claude через Anthropic API. Ключ берётся из st.secrets["ANTHROPIC_API_KEY"]
или из переменной окружения ANTHROPIC_API_KEY.
"""

import os
from pathlib import Path

import anthropic
import streamlit as st
import streamlit.components.v1 as components

MODEL = "claude-opus-5-5"
HISTORY_LIMIT = 20  # сколько последних реплик помнить

_voice_button = components.declare_component(
    "voice_button", path=str(Path(__file__).parent / "voice_button")
)

SYSTEM = (
    "Ты — голосовой ассистент на сайте с учебными торговыми сигналами. "
    "Тебя слушают, а не читают: отвечай по-русски, коротко (1–4 предложения), "
    "простой разговорной речью, без markdown, списков, эмодзи и таблиц. "
    "Можешь говорить на любые темы. Если спрашивают про сигналы и торговлю — "
    "напоминай, что сигналы учебные и не гарантируют прибыль, и не обещай заработка."
)


def _api_key() -> str | None:
    try:
        key = st.secrets.get("ANTHROPIC_API_KEY")
    except Exception:  # нет файла secrets.toml
        key = None
    return key or os.environ.get("ANTHROPIC_API_KEY")


@st.cache_resource
def _client(key: str) -> anthropic.Anthropic:
    return anthropic.Anthropic(api_key=key)


def _ask(key: str, history: list[dict], context: str) -> str:
    system = SYSTEM + ("\n\nЧто сейчас на экране у пользователя:\n" + context if context else "")
    try:
        resp = _client(key).beta.messages.create(
            model=MODEL,
            max_tokens=2000,
            system=system,
            messages=history[-HISTORY_LIMIT:],
            output_config={"effort": "low"},  # голосу важна скорость
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
        )
    except anthropic.AuthenticationError:
        return "Ключ API не подошёл. Проверь ANTHROPIC_API_KEY."
    except anthropic.RateLimitError:
        return "Слишком много запросов. Попробуй через минуту."
    except anthropic.APIStatusError as e:
        return f"Сервис ответил ошибкой {e.status_code}. Попробуй ещё раз."
    except anthropic.APIConnectionError:
        return "Нет связи с сервером. Проверь интернет."
    if resp.stop_reason == "refusal":
        return "На это я ответить не могу."
    text = " ".join(b.text for b in resp.content if b.type == "text").strip()
    return text or "Не получилось ответить, спроси ещё раз."


def render(context: str = "") -> None:
    """Рисует блок ассистента. context — краткое описание того, что видит пользователь."""
    ss = st.session_state
    ss.setdefault("va_history", [])
    ss.setdefault("va_last_id", None)
    ss.setdefault("va_speak_id", 0)

    st.subheader("🎙️ Голосовой ассистент")
    key = _api_key()
    if not key:
        st.warning(
            "Чтобы ассистент заработал, добавь ключ Anthropic API в файл "
            "`.streamlit/secrets.toml` строкой `ANTHROPIC_API_KEY = \"sk-ant-...\"` "
            "(или в переменную окружения `ANTHROPIC_API_KEY`)."
        )
        return

    last = ss.va_history[-1]["content"] if ss.va_history and ss.va_history[-1]["role"] == "assistant" else ""
    heard = _voice_button(lang="ru-RU", speak=last, speak_id=ss.va_speak_id, key="va_btn", default=None)
    typed = st.chat_input("…или напиши вопрос")

    question = None
    if heard and heard.get("id") != ss.va_last_id:
        ss.va_last_id = heard["id"]
        question = heard.get("text", "").strip()
    elif typed:
        question = typed.strip()

    if question:
        ss.va_history.append({"role": "user", "content": question})
        with st.spinner("Думаю…"):
            answer = _ask(key, ss.va_history, context)
        ss.va_history.append({"role": "assistant", "content": answer})
        ss.va_speak_id += 1
        st.rerun()  # перерисовать кнопку с новым ответом — она его озвучит

    for msg in ss.va_history[-6:]:
        st.chat_message(msg["role"]).write(msg["content"])
    if ss.va_history and st.button("Очистить разговор"):
        ss.va_history = []
        st.rerun()
