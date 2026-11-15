"""Разведчик 2: проверяет, что бот может работать БЕЗ браузера — обычными запросами.

1. Вход в eMaktab обычным запросом.
2. Профиль и ID четвертей со страницы дневника.
3. Дневник: текущие 2 недели, февраль и длинный период.
4. Оценки за 1-ю четверть (ищем контрольные вида 35/40).
5. Telegram: какой бот, видит ли он тебя, и тестовое красивое сообщение.
Ничего на сайте не меняет. Логин, пароль и токен в файлы не попадают.
"""
import datetime as dt
import html as htmlmod
import json
import os
import re
import sys
import time
import urllib.parse
from pathlib import Path

import requests

LOGIN = os.environ["EMAKTAB_LOGIN"]
PASSWORD = os.environ["EMAKTAB_PASSWORD"]
BOT_TOKEN = os.environ.get("BOT_TOKEN", "")
LOGIN_URL = os.environ.get("EMAKTAB_LOGIN_URL", "https://login.emaktab.uz/")
SITE = os.environ.get("EMAKTAB_SITE", "https://emaktab.uz")
TG_API = os.environ.get("TG_API", "https://api.telegram.org")

TZ = dt.timezone(dt.timedelta(hours=5))  # Ташкент
OUT = Path("out")
OUT.mkdir(exist_ok=True)

S = requests.Session()
S.headers.update({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                  "(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
    "Accept-Language": "ru-RU,ru;q=0.9",
})

WEEKDAYS = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"]
MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля",
          "августа", "сентября", "октября", "ноября", "декабря"]


def log(msg):
    print(msg, flush=True)
    with open(OUT / "log.txt", "a", encoding="utf-8") as f:
        f.write(msg + "\n")


def save(name, data):
    text = data if isinstance(data, str) else json.dumps(data, ensure_ascii=False, indent=1)
    (OUT / name).write_text(text, encoding="utf-8")


def host(url):
    return urllib.parse.urlparse(url).netloc


# ---------- 1. вход ----------

def login():
    r = S.get(LOGIN_URL, timeout=30)
    form = {}
    for tag in re.findall(r"<input[^>]*>", r.text):
        name = re.search(r'name="([^"]*)"', tag)
        if not name:
            continue
        value = re.search(r'value="([^"]*)"', tag)
        if 'type="submit"' in tag:
            continue
        form[name.group(1)] = value.group(1) if value else ""
    log(f"[вход] поля формы: {sorted(form)}")
    if form.get("exceededAttempts", "").lower() == "true":
        log("[вход] сайт уже требует капчу (было много попыток) — не входим")
        return False
    form["login"] = LOGIN
    form["password"] = PASSWORD
    t0 = time.time()
    r2 = S.post(LOGIN_URL, data=form, timeout=30,
                headers={"Origin": LOGIN_URL.rstrip("/"), "Referer": LOGIN_URL})
    log(f"[вход] ответ за {time.time() - t0:.1f} c, оказались на {r2.url}")
    if host(r2.url).startswith("login."):
        save("login_failed.html", r2.text)
        log("[вход] НЕ УДАЛОСЬ обычным запросом")
        return False
    log(f"[вход] успешно, cookies: {sorted(c.name for c in S.cookies)}")
    return True


# ---------- 2. профиль ----------

def get_context():
    r = S.get(f"{SITE}/marks", timeout=30)
    i = r.text.find('"context":{')
    if i < 0:
        save("marks_page.html", r.text)
        raise RuntimeError("на странице дневника не нашёл блок context")
    ctx, _ = json.JSONDecoder().raw_decode(r.text[i + len('"context":'):])
    m = ctx["schoolMemberships"][0]
    group = m["groups"][0]
    hist = next(g for g in m["groupHistory"] if g["id"] == group["groupId"])
    info = {
        "personId": m["personId"], "schoolId": m["schoolId"], "groupId": group["groupId"],
        "name": f'{m["firstName"]} {m["lastName"]}', "school": m["schoolName"],
        "class": group["groupName"], "periods": hist["periods"],
        "holidays": [str(dt.datetime.fromtimestamp(int(h), TZ).date()) for h in m.get("holidays", [])],
    }
    log(f"[профиль] {info['name']}, {info['class']}, {info['school']}")
    log(f"[профиль] четверти: {[(p['name'], p['isDefault']) for p in info['periods']]}")
    log(f"[профиль] даты каникул/праздников: {info['holidays']}")
    return info


# ---------- 3. дневник ----------

def api(path, **params):
    params["timestamp"] = int(time.time() * 1000)
    t0 = time.time()
    r = S.get(f"{SITE}{path}", params=params, timeout=30, headers={
        "Accept": "application/json", "X-Requested-With": "XMLHttpRequest",
        "Referer": f"{SITE}/marks"})
    took = time.time() - t0
    r.raise_for_status()
    return r.json(), took


def midnight(d):
    return int(dt.datetime(d.year, d.month, d.day, tzinfo=TZ).timestamp())


def diary(info, first, last, tag):
    data, took = api("/api/v2/marks/diary", personId=info["personId"], schoolId=info["schoolId"],
                     startDate=midnight(first), finishDate=midnight(last + dt.timedelta(days=1)))
    save(f"diary_{tag}.json", data)
    days = data.get("days", [])
    log(f"[дневник {tag}] {first}…{last}: {len(days)} дней за {took:.1f} c")
    for d in days:
        day = dt.datetime.fromtimestamp(int(d["date"]), TZ).date()
        lessons = ", ".join(
            f'{l["number"]}.{l["subject"]["name"]}' + ("❌" if l["isCanceled"] else "")
            + ("📖" if l["homework"] else "") for l in d["lessons"])
        extra = f' | СОР/СОЧ: {len(d["sorSochs"])}' if d["sorSochs"] else ""
        log(f"    {day} {WEEKDAYS[day.weekday()][:2]}: {lessons}{extra}")
    return data


# ---------- 4. четверть ----------

def quarter(info, period):
    data, took = api(f'/api/v2/marks/school/{info["schoolId"]}/person/{info["personId"]}',
                     groupId=info["groupId"], periodId=period["id"])
    save(f'quarter_{period["number"] + 1}.json', data)
    log(f'[оценки] {period["name"]}: {len(data.get("subjects", []))} предметов за {took:.1f} c')
    for s in data.get("subjects", []):
        parts = []
        for w in s.get("works", []):
            date = dt.datetime.fromtimestamp(int(w["date"]), TZ).strftime("%d.%m") if w.get("date") else "?"
            ctrl = "К" if (w["type"].get("isAnyControlOrTestWork") or w["type"].get("isSummativeWork")) else ""
            for mk in w.get("marks", []):
                val = mk.get("value")
                if mk.get("score") is not None or w.get("maxMarkValue"):
                    score = mk.get("score") if mk.get("score") is not None else val
                    val = f'{score}/{w.get("maxMarkValue")}'
                parts.append(f"{val}{ctrl}({date})")
        summ = [f'{m.get("value")}' for m in s.get("summativeMarks", [])]
        rec = s.get("recommendedMarks") or {}
        log(f'    {s["name"]}: {" ".join(parts) or "—"}'
            + (f' | итоговые: {summ}' if summ else "")
            + f' | балл сайта: {rec.get("finalRecommendedMarkJournalValue")}'
            + f' | мин. оценок есть: {rec.get("hasMinFormativeMarksCount")}')


# ---------- 5. telegram ----------

def tg(method, **payload):
    r = requests.post(f"{TG_API}/bot{BOT_TOKEN}/{method}", json=payload, timeout=30)
    return r.json()


def day_html(day):
    date = dt.datetime.fromtimestamp(int(day["date"]), TZ).date()
    rows, hw = [], []
    for l in day["lessons"]:
        h = l["hours"]
        name = htmlmod.escape(l["subject"]["name"]) + (" ❌ отменён" if l["isCanceled"] else "")
        rows.append((str(l["number"]), name,
                     f'{int(h["startHour"]):02d}:{h["startMinute"]} – {int(h["endHour"]):02d}:{h["endMinute"]}'))
        if l["homework"] and l["homework"]["text"].strip():
            hw.append(f'<li><b>{htmlmod.escape(l["subject"]["name"])}:</b> '
                      f'{htmlmod.escape(l["homework"]["text"].strip())}</li>')
    title = f"📅 {WEEKDAYS[date.weekday()]}, {date.day} {MONTHS[date.month - 1]}"
    table = "".join(f"<tr><td>{a}</td><td>{b}</td><td>{c}</td></tr>" for a, b, c in rows)
    html = f"<h2>{title}</h2><table>{table}</table>"
    if hw:
        html += f"<details><summary>📖 Домашка ({len(hw)})</summary><ul>{''.join(hw)}</ul></details>"
    return html, title, rows, hw


def telegram(diary_now):
    if not BOT_TOKEN:
        log("[telegram] нет BOT_TOKEN")
        return
    me = tg("getMe")
    log(f'[telegram] бот: @{me.get("result", {}).get("username")} (ok={me.get("ok")})')
    hook = tg("getWebhookInfo").get("result", {})
    log(f'[telegram] webhook: {"есть" if hook.get("url") else "нет"}')
    upd = tg("getUpdates")
    if not upd.get("ok"):
        log(f'[telegram] getUpdates ошибка: {upd.get("description")}')
        return
    chats = [u["message"]["chat"]["id"] for u in upd["result"] if "message" in u]
    log(f'[telegram] сообщений боту: {len(upd["result"])}')
    if not chats:
        log("[telegram] боту никто не писал — проверь, что /start отправлен именно этому боту")
        return
    chat = chats[-1]
    save("telegram_chat_id.txt", str(chat))

    days = [d for d in diary_now.get("days", []) if d["lessons"]]
    today = dt.datetime.now(TZ).date()
    day = next((d for d in days if dt.datetime.fromtimestamp(int(d["date"]), TZ).date() >= today), None)
    if not day:
        tg("sendMessage", chat_id=chat, text="✅ Разведчик 2 закончил (уроков на ближайшие дни не нашёл)")
        return
    html, title, rows, hw = day_html(day)

    r = tg("sendRichMessage", chat_id=chat, rich_message={"html": html})
    log(f'[telegram] Rich Message (html): ok={r.get("ok")} {r.get("description", "")}')
    if not r.get("ok"):
        md_rows = "\n".join(f"| {a} | {b} | {c} |" for a, b, c in rows)
        md = f"## {title}\n\n| № | Урок | Время |\n|---|---|---|\n{md_rows}"
        r = tg("sendRichMessage", chat_id=chat, rich_message={"markdown": md})
        log(f'[telegram] Rich Message (markdown): ok={r.get("ok")} {r.get("description", "")}')
    if not r.get("ok"):
        plain = f"<b>{title}</b>\n\n" + "\n".join(f"{a}  {b}  {c}" for a, b, c in rows)
        if hw:
            items = "\n".join(re.sub(r"</?li>", "", x) for x in hw)
            plain += f"\n\n<blockquote expandable>📖 Домашка ({len(hw)})\n{items}</blockquote>"
        r = tg("sendMessage", chat_id=chat, text=plain, parse_mode="HTML")
        log(f'[telegram] обычное сообщение: ok={r.get("ok")} {r.get("description", "")}')


# ---------- запуск ----------

def scrub():
    for f in OUT.iterdir():
        if f.is_file():
            t = f.read_text(encoding="utf-8", errors="replace")
            new = t
            for s in (PASSWORD, LOGIN, BOT_TOKEN):
                if s and len(s) >= 3:
                    new = new.replace(s, "***")
            if new != t:
                f.write_text(new, encoding="utf-8")


def main():
    if not login():
        return False
    info = get_context()
    save("profile.json", info)
    today = dt.datetime.now(TZ).date()
    monday = today - dt.timedelta(days=today.weekday())
    now = diary(info, monday, monday + dt.timedelta(days=13), "now")
    diary(info, dt.date(2027, 2, 8), dt.date(2027, 2, 14), "feb")
    diary(info, dt.date(2026, 11, 1), dt.date(2026, 12, 31), "long")
    for p in info["periods"]:
        if p["number"] in (0, 1):
            quarter(info, p)
    telegram(now)
    return True


if __name__ == "__main__":
    ok = False
    try:
        ok = main()
    except Exception as e:
        log(f"[ошибка] {type(e).__name__}: {str(e)[:500]}")
    scrub()
    sys.exit(0 if ok else 1)
