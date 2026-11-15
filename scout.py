"""Разведчик: один раз входит в eMaktab как обычный браузер и сохраняет
страницы, скриншоты, скачанный Excel и список сетевых запросов в папку out/.
Ничего на сайте не меняет. Пароль в сохранённые файлы не попадает.
"""
import asyncio
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

from playwright.async_api import TimeoutError as PWTimeout
from playwright.async_api import async_playwright

LOGIN_URL = os.environ.get("EMAKTAB_LOGIN_URL", "https://login.emaktab.uz/")
MARKS_URL = os.environ.get("EMAKTAB_MARKS_URL", "https://emaktab.uz/marks")
LOGIN = os.environ["EMAKTAB_LOGIN"]
PASSWORD = os.environ["EMAKTAB_PASSWORD"]
BOT_TOKEN = os.environ.get("BOT_TOKEN", "")

OUT = Path("out")
for sub in ("pages", "shots", "responses", "downloads", "buttons"):
    (OUT / sub).mkdir(parents=True, exist_ok=True)

state = {"step": "start", "n": 0}
net = []
pending = set()
LOGIN_HOST_PREFIX = "login."


def log(msg):
    print(msg, flush=True)
    with open(OUT / "log.txt", "a", encoding="utf-8") as f:
        f.write(msg + "\n")


def is_login_host(url):
    return urllib.parse.urlparse(url).netloc.startswith(LOGIN_HOST_PREFIX)


# ---------- сеть ----------

async def grab_body(resp, entry):
    try:
        body = await resp.text()
    except Exception as e:  # бинарные файлы, редиректы и т.п.
        entry["body_error"] = str(e)[:200]
        return
    state["n"] += 1
    name = f"{state['n']:03d}_{state['step']}.txt"
    (OUT / "responses" / name).write_text(
        f"{resp.request.method} {resp.url}\n\n{body}", encoding="utf-8"
    )
    entry["saved"] = name


def on_response(resp):
    req = resp.request
    ctype = resp.headers.get("content-type", "")
    entry = {
        "step": state["step"],
        "method": req.method,
        "url": resp.url,
        "status": resp.status,
        "type": req.resource_type,
        "ctype": ctype,
        "req_headers": sorted(req.headers.keys()),
    }
    if not is_login_host(resp.url) and req.post_data:
        entry["post_data"] = req.post_data[:2000]
    if resp.headers.get("content-disposition"):
        entry["disposition"] = resp.headers["content-disposition"]
    net.append(entry)

    wanted = req.resource_type in ("xhr", "fetch") and not is_login_host(resp.url)
    if wanted and not re.search(r"image|font|octet-stream|spreadsheet|excel", ctype):
        task = asyncio.ensure_future(grab_body(resp, entry))
        pending.add(task)
        task.add_done_callback(pending.discard)


# ---------- страница ----------

async def settle(page, ms=1500):
    try:
        await page.wait_for_load_state("networkidle", timeout=15000)
    except PWTimeout:
        pass
    await page.wait_for_timeout(ms)


async def snap(page, name):
    try:
        (OUT / "pages" / f"{name}.html").write_text(await page.content(), encoding="utf-8")
        await page.screenshot(path=str(OUT / "shots" / f"{name}.png"), full_page=True)
        log(f"[снимок] {name}: {page.url}  «{await page.title()}»")
    except Exception as e:
        log(f"[снимок] {name}: ошибка {e}")


async def dump_buttons(page, name):
    """Список кнопок без текста (иконки, «три точки») — чтобы потом точно их найти."""
    data = await page.evaluate(
        """() => {
        const out = [];
        for (const el of document.querySelectorAll('button,[role=button],a,[aria-haspopup],[title]')) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const text = (el.innerText || '').trim();
            if (text.length > 3) continue;
            out.push({tag: el.tagName, text, cls: el.className && String(el.className),
                      aria: el.getAttribute('aria-label'), title: el.getAttribute('title'),
                      href: el.getAttribute('href'),
                      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
                      html: el.outerHTML.slice(0, 400)});
        }
        return out;
    }"""
    )
    (OUT / "buttons" / f"{name}.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8"
    )


async def any_visible(locator):
    for i in range(min(await locator.count(), 10)):
        if await locator.nth(i).is_visible():
            return locator.nth(i)
    return None


async def download_by_click(page, target, tag):
    try:
        async with page.expect_download(timeout=30000) as info:
            await target.click()
        dl = await info.value
        path = OUT / "downloads" / f"{tag}_{dl.suggested_filename}"
        await dl.save_as(path)
        log(f"[excel] {tag}: скачан {dl.suggested_filename} с {dl.url}")
        return True
    except Exception as e:
        log(f"[excel] {tag}: не скачался ({str(e)[:150]})")
        await snap(page, f"{tag}_failed")
        return False


async def try_export(page, tag):
    state["step"] = f"export_{tag}"
    pat = re.compile(r"excel", re.I)
    item = await any_visible(page.get_by_text(pat))
    if not item:
        menus = page.locator(
            '[aria-haspopup], [aria-label*="меню" i], [aria-label*="menu" i], '
            '[class*="kebab" i], [class*="dots" i], [class*="ellipsis" i]'
        )
        for i in range(min(await menus.count(), 10)):
            m = menus.nth(i)
            if not await m.is_visible():
                continue
            try:
                await m.click(timeout=3000)
            except Exception:
                continue
            await page.wait_for_timeout(800)
            item = await any_visible(page.get_by_text(pat))
            if item:
                await snap(page, f"{tag}_menu_open")
                break
            await page.keyboard.press("Escape")
    if not item:
        log(f"[excel] {tag}: кнопку экспорта не нашёл")
        return False
    return await download_by_click(page, item, tag)


async def click_text(page, pattern, step):
    state["step"] = step
    el = await any_visible(page.get_by_text(re.compile(pattern, re.I)))
    if not el:
        log(f"[{step}] не нашёл «{pattern}»")
        return False
    await el.click()
    await settle(page)
    return True


# ---------- шаги ----------

async def login(page):
    state["step"] = "login"
    await page.goto(LOGIN_URL, wait_until="domcontentloaded")
    await settle(page)
    await snap(page, "01_login")

    user = page.locator('input[name="login"]')
    if not await user.count():
        user = page.locator('input[type="text"], input[type="email"], input:not([type])')
    pw = page.locator('input[type="password"]')
    await user.first.fill(LOGIN)
    await pw.first.fill(PASSWORD)
    submit = page.locator('button[type="submit"], input[type="submit"]')
    if await submit.count():
        await submit.first.click()
    else:
        await pw.first.press("Enter")

    try:
        await page.wait_for_url(lambda u: not is_login_host(u), timeout=30000)
    except PWTimeout:
        await snap(page, "02_login_failed")
        log("[вход] НЕ УДАЛОСЬ: остались на странице входа (неверный пароль или капча?)")
        return False
    await settle(page)
    await snap(page, "02_after_login")
    log("[вход] успешно")
    return True


async def run():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(
            viewport={"width": 1366, "height": 900},
            locale="ru-RU",
            timezone_id="Asia/Tashkent",
            accept_downloads=True,
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"
            ),
        )
        page = await ctx.new_page()
        page.on("response", on_response)

        ok = await login(page)
        if ok:
            # Дневник (текущая неделя) + экспорт в Excel
            state["step"] = "marks"
            await page.goto(MARKS_URL, wait_until="domcontentloaded")
            await settle(page)
            await snap(page, "03_marks")
            await dump_buttons(page, "03_marks")
            await try_export(page, "04_marks")

            # Оценки по четвертям + окно одной оценки
            await page.goto(MARKS_URL, wait_until="domcontentloaded")
            await settle(page)
            if await click_text(page, r"^\s*(По четвертям|Choraklar bo.yicha)\s*$", "quarters"):
                await snap(page, "05_quarters")
                await dump_buttons(page, "05_quarters")
                state["step"] = "grade_popup"
                mark = await any_visible(page.get_by_text(re.compile(r"^\s*\d{1,2}/\d{2}\s*$")))
                if mark:
                    await mark.click()
                    await settle(page)
                    await snap(page, "06_grade_popup")
                    await page.keyboard.press("Escape")
                else:
                    log("[оценки] не нашёл оценку вида 35/40")

            # Страница «Расписание» + её Excel
            if await click_text(page, r"^\s*(Расписание|Dars jadvali|Jadval)\s*$", "schedule"):
                await snap(page, "07_schedule")
                await dump_buttons(page, "07_schedule")
                state["step"] = "export_08_schedule"
                icon = await any_visible(page.locator(
                    'a[href*="xls" i], a[href*="excel" i], [title*="excel" i], img[src*="excel" i]'
                ))
                if icon:
                    await download_by_click(page, icon, "08_schedule")
                else:
                    log("[excel] 08_schedule: значок Excel не нашёл")

        if pending:
            await asyncio.gather(*list(pending), return_exceptions=True)
        await browser.close()
        return ok


def notify_telegram(ok):
    if not BOT_TOKEN:
        return
    api = f"https://api.telegram.org/bot{BOT_TOKEN}"
    try:
        with urllib.request.urlopen(f"{api}/getUpdates", timeout=20) as r:
            updates = json.load(r).get("result", [])
        chats = [u["message"]["chat"]["id"] for u in updates if "message" in u]
        if not chats:
            log("[telegram] боту ещё никто не писал — отправь ему /start и запусти разведчика снова")
            return
        chat_id = chats[-1]
        (OUT / "telegram_chat_id.txt").write_text(str(chat_id))
        text = "✅ Разведчик закончил. Скачай файл scout и пришли его." if ok else \
               "⚠️ Разведчик не смог войти в eMaktab. Скачай файл scout и пришли его."
        data = urllib.parse.urlencode({"chat_id": chat_id, "text": text}).encode()
        urllib.request.urlopen(f"{api}/sendMessage", data=data, timeout=20)
        log("[telegram] сообщение отправлено")
    except Exception as e:
        log(f"[telegram] ошибка: {str(e).replace(BOT_TOKEN, '***')[:200]}")


def scrub():
    """Вычищаем логин и пароль из всех сохранённых текстов на всякий случай."""
    secrets = [s for s in (PASSWORD, LOGIN, BOT_TOKEN) if s and len(s) >= 3]
    for f in OUT.rglob("*"):
        if f.suffix in (".html", ".txt", ".json") and f.is_file():
            t = f.read_text(encoding="utf-8", errors="replace")
            new = t
            for s in secrets:
                new = new.replace(s, "***")
            if new != t:
                f.write_text(new, encoding="utf-8")


if __name__ == "__main__":
    ok = False
    try:
        ok = asyncio.run(run())
    except Exception as e:
        log(f"[ошибка] {type(e).__name__}: {str(e)[:500]}")
    (OUT / "network.json").write_text(json.dumps(net, ensure_ascii=False, indent=1), encoding="utf-8")
    notify_telegram(ok)
    scrub()
    sys.exit(0 if ok else 1)
