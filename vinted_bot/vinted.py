"""
Клиент для поиска объявлений Vinted.

Использует тот же внутренний API, что и сайт vinted.* в браузере
(/api/v2/catalog/items). Официального публичного API у Vinted нет, поэтому
формат ответа может меняться — код разбирает поля «мягко».
"""

from __future__ import annotations

import statistics
import time
from dataclasses import dataclass

import requests

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"
)


@dataclass
class Item:
    id: int
    title: str
    price: float
    total: float | None  # цена с «защитой покупателя», если Vinted её отдаёт
    currency: str
    brand: str
    size: str
    condition: str
    url: str
    photo: str | None
    seller: str


def _money(value) -> tuple[float | None, str]:
    """Цена бывает и строкой "12.0", и объектом {"amount": "12.0", "currency_code": "EUR"}."""
    if value is None:
        return None, ""
    if isinstance(value, dict):
        try:
            return float(value.get("amount")), value.get("currency_code", "")
        except (TypeError, ValueError):
            return None, ""
    try:
        return float(value), ""
    except (TypeError, ValueError):
        return None, ""


def parse_item(raw: dict, domain: str) -> Item | None:
    price, cur = _money(raw.get("price"))
    if price is None or not raw.get("id"):
        return None
    total, cur2 = _money(raw.get("total_item_price"))
    photo = raw.get("photo") or {}
    url = raw.get("url") or f"https://www.{domain}/items/{raw['id']}"
    return Item(
        id=int(raw["id"]),
        title=raw.get("title") or "Без названия",
        price=price,
        total=total,
        currency=cur or cur2 or raw.get("currency") or "EUR",
        brand=raw.get("brand_title") or "",
        size=raw.get("size_title") or "",
        condition=raw.get("status") or "",
        url=url,
        photo=photo.get("url") if isinstance(photo, dict) else None,
        seller=(raw.get("user") or {}).get("login", ""),
    )


class VintedClient:
    def __init__(self, domain: str = "vinted.de"):
        self.domain = domain
        self.base = f"https://www.{domain}"
        self.session = requests.Session()
        self.session.headers.update(
            {"User-Agent": USER_AGENT, "Accept": "application/json, text/plain, */*"}
        )
        self._cookie_time = 0.0

    def _refresh_cookies(self) -> None:
        # Сайт выдаёт гостевую сессию (cookie) при открытии главной страницы.
        self.session.cookies.clear()
        self.session.get(self.base, timeout=20)
        self._cookie_time = time.time()

    def search(self, query: str, price_to: float | None = None, per_page: int = 96) -> list[Item]:
        if time.time() - self._cookie_time > 30 * 60:
            self._refresh_cookies()
        params = {
            "search_text": query,
            "order": "newest_first",
            "per_page": per_page,
            "page": 1,
        }
        if price_to:
            params["price_to"] = price_to
        url = f"{self.base}/api/v2/catalog/items"
        resp = self.session.get(url, params=params, timeout=20)
        if resp.status_code in (401, 403):  # сессия протухла — пробуем ещё раз
            self._refresh_cookies()
            resp = self.session.get(url, params=params, timeout=20)
        resp.raise_for_status()
        items = (parse_item(r, self.domain) for r in resp.json().get("items", []))
        return [i for i in items if i]


def market_median(items: list[Item]) -> float | None:
    """Медиана цен по выдаче — грубая оценка «рыночной» цены для этого поиска."""
    prices = [i.price for i in items]
    return statistics.median(prices) if len(prices) >= 5 else None
