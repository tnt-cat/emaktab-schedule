"""Обработка книги для бота (запускается на GitHub по команде бота).

1. Скачивает PDF (из Telegram до 20 МБ или по ссылке, в т.ч. Google Диск).
   Та же книга уже есть (отпечаток sha256 совпал) — сообщает боту и дальше не идёт.
   Сжимает без потери качества, если стоит (books/compress: способы по признакам, порог, проверка страниц).
2. Кладёт PDF в релиз «books» этого репозитория (с отпечатком оригинала в подписи файла).
3. Режет на страницы-картинки и распознаёт текст: номера страниц и параграфы (§18, 18-§, «Параграф 18»).
4. Загружает страницы в Telegram (в чат с владельцем, сразу удаляя сообщения) и запоминает их id.
5. Отправляет результат боту.
"""
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from difflib import SequenceMatcher
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor

import requests

# tesseract сам занимает все ядра; мы запускаем его в нескольких потоках — пусть каждый берёт одно ядро, иначе мешают друг другу
os.environ.setdefault("OMP_THREAD_LIMIT", "1")
CPU = max(2, os.cpu_count() or 2)

from rules import block_kind, cyr, fix_mixed, is_garbage, is_intro, junk_line, named_block, squash, watermark_line  # noqa: E402  правила (books/rules.py)

TOKEN = os.environ["BOT_TOKEN"]
OWNER = os.environ["OWNER_ID"]
REPO = os.environ["GITHUB_REPOSITORY"]
BOOK_ID = os.environ["BOOK_ID"]
FILE_ID = os.environ.get("BOOK_FILE_ID", "")
URL = os.environ.get("BOOK_URL", "")
NAME = os.environ.get("BOOK_NAME", "")
CALLBACK = os.environ["BOOK_CALLBACK"].rstrip("/")
TG = f"https://api.telegram.org/bot{TOKEN}"
WORK = "work"
SECRET = hashlib.sha256(f"books:{TOKEN}".encode()).hexdigest()[:48]


def log(*a, sep=" "):
    print(*a, sep=sep, flush=True)


def report(data):
    """Отправить боту. Не принял — 3 попытки, потом ошибка (тогда GitHub сообщит боту, что обработка упала)."""
    for attempt in range(3):
        try:
            r = requests.post(f"{CALLBACK}/books", json=data, headers={"X-Books-Secret": SECRET}, timeout=180)
            log("бот ответил:", r.status_code, r.text[:200])
            if r.ok and '"ok":false' not in r.text.replace(" ", ""):
                return
        except requests.RequestException as e:
            log("бот не ответил:", e)
        time.sleep(5 * (attempt + 1))
    raise RuntimeError("бот не принял результат")


def ask(data):
    """Спросить бота и получить ответ (для «эта книга уже есть?»). Не ответил — {} (идём дальше как обычно)."""
    for attempt in range(3):
        try:
            r = requests.post(f"{CALLBACK}/books", json=data, headers={"X-Books-Secret": SECRET}, timeout=60)
            log("бот ответил:", r.status_code, r.text[:200])
            if r.ok:
                return r.json()
        except (requests.RequestException, ValueError) as e:
            log("бот не ответил:", e)
        time.sleep(3 * (attempt + 1))
    return {}


_last_pct = [0, 0.0]


def progress(pct, what):
    """Сколько процентов готово — боту (ход обработки в процентах). Не чаще раза в 20 с; ошибки не важны."""
    pct = max(_last_pct[0], min(99, int(pct)))
    if pct == _last_pct[0] or time.time() - _last_pct[1] < 20 and pct < 99:
        return
    _last_pct[:] = [pct, time.time()]
    try:
        requests.post(f"{CALLBACK}/books", json={"id": BOOK_ID, "kind": "progress", "pct": pct, "what": what},
                      headers={"X-Books-Secret": SECRET}, timeout=15)
    except requests.RequestException:
        pass


def cancelled():
    """Владелец нажал «✖ Отменить»: бот забыл задание и отвечает ok:false. Бот не ответил — считаем, что не отменено."""
    r = ask({"id": BOOK_ID, "kind": "alive"})
    if r and r.get("ok") is False:
        log("обработку отменили — останавливаюсь")
        return True
    return False


def file_sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def same_book(sha):
    """id книги в релизе с тем же оригиналом: отпечаток файла (старые, несжатые) или подпись «sha256:…» (сжатые)."""
    out = subprocess.run(["gh", "api", f"repos/{REPO}/releases/tags/books", "--jq", ".assets[] | [.name, .digest // \"\", .label // \"\"] | @tsv"],
                         capture_output=True, text=True)
    for line in out.stdout.splitlines():
        name, digest, label = (line.split("\t") + ["", "", ""])[:3]
        if name == f"{BOOK_ID}.pdf" or not name.endswith(".pdf"):
            continue
        if f"sha256:{sha}" in (digest, label):
            return name[:-4]
    return None


def send_search(search):
    """Текст и указатель — частями (по ~40 страниц и по группам букв), чтобы большая книга не упёрлась в лимиты бота."""
    import math
    pages = sorted(search["pages"].items(), key=lambda kv: int(kv[0]))
    letters = sorted({k[0] for k in search["index"]})
    n = max(1, math.ceil(len(pages) / 40), math.ceil(len(search["index"]) / 4000))
    group = {ch: i % n for i, ch in enumerate(letters)}
    for i in range(n):
        report({"id": BOOK_ID, "kind": "searchpart", "first": i == 0,
                "pages": dict(pages[i::n]), "index": {k: v for k, v in search["index"].items() if group[k[0]] == i}})
    log(f"поиск: отправил частями: {n}")
    return {"v": search["v"], "parts": n, "words": len(search["index"])}


# ---------- 1. скачивание ----------
def restore_from_library(path, why=""):
    """PDF книги пропал из релиза books (03.12: отмена выгрузки картинок по ошибке удалила «Историю Узбекистана»).
    Копия лежит в хранилище учебников (ветка library) — берём оттуда и кладём в релиз обратно."""
    log("в релизе нет PDF книги:", why.strip()[-200:])
    where = ask({"id": BOOK_ID, "kind": "where"}).get("path") or ""
    if not where:
        raise RuntimeError("PDF книги нет ни в релизе, ни в хранилище учебников — пришли книгу заново")
    enc = urllib.parse.quote(where)
    with open(path, "wb") as f:
        r = subprocess.run(["gh", "api", "-H", "Accept: application/vnd.github.raw", f"repos/{REPO}/contents/{enc}?ref=library"], stdout=f)
    if r.returncode != 0 or os.path.getsize(path) < 1000:
        raise RuntimeError(f"PDF книги нет в релизе, а из хранилища ({where}) не скачался")
    log("взял из хранилища:", where, os.path.getsize(path))
    copy = os.path.join(WORK, f"{BOOK_ID}.pdf")
    shutil.copyfile(path, copy)
    up = subprocess.run(["gh", "release", "upload", "books", copy, "-R", REPO, "--clobber"], capture_output=True, text=True)
    log("вернул в релиз:" if up.returncode == 0 else "в релиз не вернул:", up.stderr[-200:] if up.returncode else f"{BOOK_ID}.pdf")


def download():
    os.makedirs(WORK, exist_ok=True)
    path = os.path.join(WORK, "book.pdf")
    name = NAME
    if os.environ.get("BOOK_RELEASE"):
        r = subprocess.run(["gh", "release", "download", "books", "-R", REPO, "-p", f"{BOOK_ID}.pdf", "-O", path, "--clobber"], capture_output=True, text=True)
        if r.returncode != 0:
            restore_from_library(path, r.stderr)
    elif FILE_ID:
        info = requests.get(f"{TG}/getFile", params={"file_id": FILE_ID}, timeout=60).json()
        if not info.get("ok"):
            raise RuntimeError(f"Telegram не отдал файл: {info.get('description')}")
        url = f"https://api.telegram.org/file/bot{TOKEN}/{info['result']['file_path']}"
        for attempt in range(5):
            try:
                with requests.get(url, stream=True, timeout=300) as r:
                    r.raise_for_status()
                    with open(path, "wb") as f:
                        for chunk in r.iter_content(1 << 20):
                            f.write(chunk)
                break
            except requests.RequestException as e:
                log("скачивание прервалось:", e)
                if attempt == 4:
                    raise
                time.sleep(5 * (attempt + 1))
    else:
        m = re.search(r"/d/([\w-]{20,})|[?&]id=([\w-]{20,})", URL)
        if m and "google" in URL:
            import gdown
            out = gdown.download(id=m.group(1) or m.group(2), output=WORK + "/", quiet=True)
            if not out:
                raise RuntimeError("Google Диск не отдал файл — проверь, что доступ «Все, у кого есть ссылка»")
            name = name or os.path.basename(out)
            os.replace(out, path)
        else:
            with requests.get(URL, stream=True, timeout=300, allow_redirects=True) as r:
                r.raise_for_status()
                cd = r.headers.get("content-disposition", "")
                mm = re.search(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)", cd)
                name = name or (urllib.parse.unquote(mm.group(1)) if mm else os.path.basename(urllib.parse.urlparse(URL).path))
                with open(path, "wb") as f:
                    for chunk in r.iter_content(1 << 20):
                        f.write(chunk)
    with open(path, "rb") as f:
        if f.read(5) != b"%PDF-":
            raise RuntimeError("это не PDF (или ссылка ведёт не на сам файл)")
    return path, name or "Книга.pdf"


# ---------- 2. релиз ----------
def asset_id(name):
    out = subprocess.run(["gh", "api", f"repos/{REPO}/releases/tags/books", "--jq",
                          f'.assets[] | select(.name=="{name}") | .id'], capture_output=True, text=True, check=True)
    return int(out.stdout.strip().splitlines()[0]) if out.stdout.strip() else 0


def junk_boxes(pdf):
    """Где на страницах водяные знаки сайтов («скачано с сайта www.idum.uz»): {страница: [(x0, y0, x1, y1) в пунктах,
    отсчёт сверху]}. Строки текстового слоя склеиваем по высоте и проверяем правилом watermark_line (rules.WATERMARKS)."""
    import html
    n = int((re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout) or [0, 0])[1])
    if n < 1:
        return {}
    # pdftotext — в одно ядро; кусками по 40 страниц во все ядра (литература 10: 312 стр. — 35 с в одно ядро)
    def part(a):
        return subprocess.run(["pdftotext", "-bbox", "-f", str(a), "-l", str(min(n, a + 39)), pdf, "-"],
                              capture_output=True, text=True).stdout
    with ThreadPoolExecutor(CPU) as ex:
        texts = list(ex.map(part, range(1, n + 1, 40)))
    out, page = {}, 0
    words = []
    def flush():
        rows = []
        for w in words:
            row = next((x for x in rows if abs(x["y"] - w[1]) < 3), None)
            if row:
                row["w"].append(w)
            else:
                rows.append({"y": w[1], "w": [w]})
        for row in rows:
            ws = sorted(row["w"])
            if not watermark_line(" ".join(w[4] for w in ws)):
                continue
            # строка водяного знака бывает в одной строке с текстом страницы — берём только слова, из которых он состоит:
            # каждое слово, которое входит в кусок из 1–6 слов подряд, похожий на знак
            mark = [False] * len(ws)
            for a in range(len(ws)):
                for b in range(a + 1, min(len(ws), a + 8) + 1):
                    if watermark_line(" ".join(w[4] for w in ws[a:b])):
                        mark[a:b] = [True] * (b - a)
                        break
            k = 0
            while k < len(ws):
                if not mark[k]:
                    k += 1
                    continue
                j = k
                while j + 1 < len(ws) and mark[j + 1]:
                    j += 1
                out.setdefault(page, []).append((ws[k][0], min(w[1] for w in ws[k:j + 1]), ws[j][2], max(w[3] for w in ws[k:j + 1])))
                k = j + 1
    for line in "\n".join(texts).splitlines():
        if "<page " in line:
            if words:
                flush()
            page, words = page + 1, []
        m = re.search(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*)</word>', line)
        if m:
            words.append((float(m[1]), float(m[2]), float(m[3]), float(m[4]), html.unescape(m[5])))
    if words:
        flush()
    return out


def unmark(pdf):
    """Убрать водяные знаки сайтов из самого PDF (владелец, 29.11: «скачано с сайта www.idum.uz» на страницах).
    Знак — обычный текст поверх страницы: выкидываем команды рисования текста, которые начинаются внутри его рамки
    (остальная страница не меняется), и ссылки на этот сайт. Знак картинкой (скан) так не убрать. → сколько страниц почищено"""
    boxes = junk_boxes(pdf)
    if not boxes:
        return 0
    import pikepdf
    done = 0
    with pikepdf.open(pdf, allow_overwriting_input=True) as doc:
        for pno, bs in boxes.items():
            if pno < 1 or pno > len(doc.pages):
                continue
            page = doc.pages[pno - 1]
            box = page.obj.get("/CropBox") or page.obj.get("/MediaBox")
            px0, py0, px1, py1 = [float(v) for v in box]
            H = py1 - py0
            # рамки знака в координатах PDF (снизу вверх), с запасом (слева 4 пт: начало буквы левее её рамки)
            rects = [(px0 + b[0] - 4, py0 + H - b[3] - 2, px0 + b[2] + 2, py0 + H - b[1] + 2) for b in bs]
            inside = lambda x, y: any(a <= x <= c and b <= y <= d for a, b, c, d in rects)  # noqa: E731
            if int(page.obj.get("/Rotate", 0)) % 360:
                continue  # повёрнутая страница — координаты другие, не рискуем
            ops = pikepdf.parse_content_stream(page)
            mul = lambda m, n: [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2],  # noqa: E731
                                m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
            ctm, stack, tm, tlm, lead, out, cut = [1, 0, 0, 1, 0, 0], [], None, None, 0.0, [], 0
            blocks, blk = [], None  # текстовые объекты BT…ET: [(ops, позиции показов)] — решаем на ET
            for operands, op in ops:
                o = str(op)
                if o == "q":
                    stack.append(ctm[:])
                elif o == "Q" and stack:
                    ctm = stack.pop()
                elif o == "cm":
                    ctm = mul([float(v) for v in operands], ctm)
                elif o == "BT":
                    tm = tlm = [1, 0, 0, 1, 0, 0]
                    blk = {"ops": [], "at": [], "start": len(out)}
                elif o == "Tm":
                    tm = tlm = [float(v) for v in operands]
                elif o in ("Td", "TD") and tlm is not None:
                    tx, ty = float(operands[0]), float(operands[1])
                    if o == "TD":
                        lead = -ty
                    tm = tlm = mul([1, 0, 0, 1, tx, ty], tlm)
                elif o == "TL":
                    lead = float(operands[0])
                elif o in ("T*", "'", '"') and tlm is not None:
                    tm = tlm = mul([1, 0, 0, 1, 0, -lead], tlm)
                pos = None
                if o in ("Tj", "TJ", "'", '"') and tm is not None:
                    m = mul(tm, ctm)
                    pos = (m[4], m[5])
                out.append((operands, op))
                if blk is not None:
                    blk["ops"].append(len(out) - 1)
                    if pos:
                        blk["at"].append((len(out) - 1, pos, o))
                if o == "ET" and blk is not None:
                    blocks.append(blk)
                    blk = None
            # что убрать: показ текста, который начинается в рамке знака; если текстовый объект — одна строка
            # (знак — отдельная строка), то и всю строку: буквы без юникода (кириллица знака uzedu) pdftotext не видит,
            # и рамка знака их не покрывает
            drop = set()
            hit_lines = []
            for bl in blocks:
                ins = [k for k, (x, y), _ in bl["at"] if inside(x, y)]
                if not ins:
                    continue
                ys = [y for _, (x, y), _ in bl["at"]]
                edge = all(y - py0 < 25 or y - py0 > H - 25 for y in ys)  # весь объект — у самого края страницы (знак в 2 строки)
                if max(ys) - min(ys) < 3 or edge:
                    drop |= {k for k, _, _ in bl["at"]}
                    hit_lines.append(min(ys))
                else:
                    drop |= set(ins)
            # строка у самого края страницы (в 25 пт), одна, рядом с убранным знаком — его вторая строка
            # («*Книга предоставлена исключительно…» над «UZEDU.ONLINE»); номер страницы и колонтитул дальше от края
            for bl in blocks:
                ys = [y for _, (x, y), _ in bl["at"]]
                if not ys or max(ys) - min(ys) >= 3 or all(k in drop for k, _, _ in bl["at"]):
                    continue
                y = min(ys) - py0
                if (y < 25 or y > H - 25) and any(abs(min(ys) - h) < 16 for h in hit_lines):
                    drop |= {k for k, _, _ in bl["at"]}
            if drop:
                kept = []
                for k, (operands, op) in enumerate(out):
                    if k in drop:
                        if str(op) in ("'", '"'):
                            kept.append(([], pikepdf.Operator("T*")))  # перенос строки остаётся, текста нет
                        continue
                    kept.append((operands, op))
                out, cut = kept, len(drop)
            annots = page.obj.get("/Annots")
            if annots is not None:
                keep = [a for a in annots if not watermark_line(str((a.get("/A") or {}).get("/URI", "")))]
                if len(keep) != len(annots):
                    page.obj.Annots = pikepdf.Array(keep)
                    cut += 1
            if cut:
                page.obj.Contents = doc.make_stream(pikepdf.unparse_content_stream(out))
                done += 1
        if done:
            doc.save(pdf, compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    log(f"водяные знаки убраны: {done} стр.")
    return done


def to_release(path, sha=None, replace=False):
    """Положить PDF в релиз. Повторная обработка — файл уже там; replace — заменить его сжатым."""
    asset = os.path.join(WORK, f"{BOOK_ID}.pdf")
    os.replace(path, asset)
    label = f"{asset}#sha256:{sha}" if sha else asset  # подпись — отпечаток оригинала: по нему узнаём ту же книгу, даже сжатую
    if os.environ.get("BOOK_RELEASE"):  # книга уже лежит в релизе
        old = asset_id(f"{BOOK_ID}.pdf")
        if not replace or not old:
            return asset, old
        # старый файл сначала переименовываем и удаляем только после загрузки нового — книга не пропадёт
        api = f"repos/{REPO}/releases/assets/{old}"
        subprocess.run(["gh", "api", "-X", "PATCH", api, "-f", f"name={BOOK_ID}.old.pdf"], check=True, capture_output=True)
        up = subprocess.run(["gh", "release", "upload", "books", label, "-R", REPO], capture_output=True, text=True)
        if up.returncode != 0:
            subprocess.run(["gh", "api", "-X", "PATCH", api, "-f", f"name={BOOK_ID}.pdf"], capture_output=True)
            log("сжатый файл не загрузился, оставил старый:", up.stderr[-300:])
            return asset, old
        subprocess.run(["gh", "api", "-X", "DELETE", api], capture_output=True)
        return asset, asset_id(f"{BOOK_ID}.pdf")
    if subprocess.run(["gh", "release", "view", "books", "-R", REPO], capture_output=True).returncode != 0:
        subprocess.run(["gh", "release", "create", "books", "-R", REPO, "--title", "Книги", "--notes", "PDF книг для бота"], check=True)
    subprocess.run(["gh", "release", "upload", "books", label, "-R", REPO, "--clobber"], check=True)
    return asset, asset_id(f"{BOOK_ID}.pdf")


# ---------- 3. страницы и распознавание ----------
def render(pdf):
    """Картинки страниц — в CPU потоков пачками по 6 страниц (pdftoppm рисует в одно ядро; «Воспитание 10» с тысячами
    градиентных полосок рисовалось 28 минут)."""
    os.makedirs(f"{WORK}/p", exist_ok=True)
    n = int((re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout) or [0, 0])[1])
    if n < 1:
        subprocess.run(["pdftoppm", "-jpeg", "-jpegopt", "quality=82", "-scale-to", "1600", pdf, f"{WORK}/p/p"], check=True)
    else:
        def part(a):
            subprocess.run(["pdftoppm", "-jpeg", "-jpegopt", "quality=82", "-scale-to", "1600", "-f", str(a), "-l", str(min(n, a + 5)),
                            pdf, f"{WORK}/p/p"], check=True)
        with ThreadPoolExecutor(CPU) as ex:
            list(ex.map(part, range(1, n + 1, 6)))
    return sorted(glob.glob(f"{WORK}/p/p-*.jpg"), key=lambda p: int(re.search(r"-(\d+)\.jpg$", p).group(1)))


@lru_cache(maxsize=None)  # распознанная страница нужна и для разбора, и для поиска — второй раз не распознаём
def ocr(img):
    r = subprocess.run(["tesseract", img, "stdout", "-l", os.environ.get("OCR_LANGS", "rus+uzb+eng"), "--psm", "3", "tsv"],
                       capture_output=True, text=True)
    words = []
    for line in r.stdout.splitlines()[1:]:
        c = line.split("\t")
        if len(c) < 12 or not c[11].strip():
            continue
        words.append({"block": int(c[2]), "par": int(c[3]), "line": int(c[4]), "x": int(c[6]), "y": int(c[7]),
                      "w": int(c[8]), "h": int(c[9]), "conf": float(c[10]), "t": c[11].strip()})
    return words


def fix_tall(ls, img):
    """Текстовый слой с «высокими» строками (биология 10: рамка строки в ~3 раза выше самой строки — так задан шрифт):
    из-за них вырезки резали строки пополам. Находим по картинке, где в рамке сама строка, и сужаем все рамки страницы.
    Сдвиг один на страницу: у первой строки колонки выше пусто, у последней — ниже пусто; верный сдвиг тот,
    при котором и у первых, и у последних строк в окне есть «чернила». → исправленные строки (или те же)"""
    import statistics
    body = sorted([l for l in ls if len(l[4]) > 12], key=lambda l: (round(l[0], 1), l[1]))
    hs = [l[3] - l[1] for l in body]
    sp = [b[1] - a[1] for a, b in zip(body, body[1:]) if 0.005 < b[1] - a[1] < 0.04 and abs(b[0] - a[0]) < 0.05]
    if len(hs) < 5 or len(sp) < 5:
        return ls
    H0, S = statistics.median(hs), statistics.median(sp)
    if H0 < 1.6 * S:
        return ls
    from PIL import Image
    import numpy as np
    g = np.asarray(Image.open(img).convert("L").resize((400, 600))) < 140
    h = 0.8 * S
    def ink(l, off):
        a, b = int((l[1] + off) * 600), int((l[1] + off + h) * 600)
        x0, x1 = int(l[0] * 400), max(int(l[0] * 400) + 1, int(l[2] * 400))
        return g[max(0, a):max(a + 1, b), x0:x1].mean() if b > a else 0.0
    near = lambda l, d: any(abs(m[0] - l[0]) < 0.08 and 0 < (m[1] - l[1]) * d < 1.5 * S for m in body)  # noqa: E731
    first = [l for l in body if not near(l, -1)]
    last = [l for l in body if not near(l, 1)]
    if not first or not last:
        return ls
    offs = [k * 0.002 for k in range(int((H0 - h) / 0.002) + 1)]
    best = max(offs, key=lambda o: min(np.mean([ink(l, o) for l in first]), np.mean([ink(l, o) for l in last])))
    return [(l[0], l[1] + best, l[2], l[1] + best + h, l[4]) if l[3] - l[1] > 1.6 * S else l for l in ls]


def pick_ocr_langs(pages, need):
    """Книга на кириллице — распознаём «rus+eng», без узбекской (латинской) модели: с ней русское оглавление
    распознавалось хуже (русский язык 10: 18 тем вместо 26). Пробуем 3 страницы из середины."""
    if len(need) < 10 or os.environ.get("OCR_LANGS"):
        return
    sample = [need[len(need) * k // 4] for k in (1, 2, 3)]
    text = " ".join(" ".join(w["t"] for w in ocr(pages[i - 1])) for i in sample)
    cyr_n = len(re.findall(r"[А-Яа-яЁё]", text))
    lat_n = len(re.findall(r"[A-Za-zʻ‘’]", text))
    if cyr_n > 4 * max(1, lat_n):
        os.environ["OCR_LANGS"] = "rus+eng"
        ocr.cache_clear()
        log(f"распознавание: книга на кириллице ({cyr_n} кир. / {lat_n} лат.) — языки rus+eng")


def pmap(fn, items, pct=None, what=""):
    """fn по всем items в CPU потоков, по порядку. pct = (от, до) — проценты двигаются по мере готовности страниц."""
    items, out = list(items), []
    with ThreadPoolExecutor(CPU) as ex:
        for k, r in enumerate(ex.map(fn, items), 1):
            out.append(r)
            if pct and items:
                progress(pct[0] + (pct[1] - pct[0]) * k / len(items), f"{what} {k}/{len(items)}")
    return out


def text_layer(pdf):
    """Строки текстового слоя PDF (если он есть): {страница: [(x0, y0, x1, y1, текст)]} в долях страницы."""
    out_html = os.path.join(WORK, "text.html")
    r = subprocess.run(["pdftotext", "-bbox-layout", pdf, out_html], capture_output=True)
    if r.returncode != 0 or not os.path.exists(out_html):
        return {}
    html = open(out_html, encoding="utf-8", errors="replace").read()
    pages = {}
    for i, pm in enumerate(re.finditer(r'<page width="([\d.]+)" height="([\d.]+)">(.*?)</page>', html, re.S), start=1):
        W, H = float(pm.group(1)), float(pm.group(2))
        lines = []
        for lm in re.finditer(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>', pm.group(3), re.S):
            words = re.findall(r"<word[^>]*>(.*?)</word>", lm.group(5), re.S)
            t = " ".join(w.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"') for w in words).strip()
            if t:
                lines.append((float(lm.group(1)) / W, float(lm.group(2)) / H, float(lm.group(3)) / W, float(lm.group(4)) / H, t))
        pages[i] = lines
    return pages


def ocr_lines(img):
    """Строки через распознавание (если у страницы нет текстового слоя), в тех же долях страницы."""
    from PIL import Image
    W, H = Image.open(img).size
    groups = {}
    for w in ocr(img):
        groups.setdefault((w["block"], w["par"], w["line"]), []).append(w)
    out = []
    for ws in groups.values():
        ws.sort(key=lambda w: w["x"])
        x0 = min(w["x"] for w in ws) / W
        y0 = min(w["y"] for w in ws) / H
        y1 = max(w["y"] + w["h"] for w in ws) / H
        x1 = max(w["x"] + w.get("w", 0) for w in ws) / W  # настоящий правый край (раньше прикидка по числу букв — строки «залезали» в соседнюю колонку)
        out.append((x0, y0, max(x1, x0 + 0.005), y1, " ".join(w["t"] for w in ws)))
    return sorted(out, key=lambda l: (l[1], l[0]))


PARA = [
    re.compile(r"(?:§|\$)\s*(\d{1,3})(?!\d)"),
    re.compile(r"^(?:S|8)\s+(\d{1,3})\.\s*\S"),  # распознавание часто путает § с 8 или S
    re.compile(r"(?<!\d)(\d{1,3})\s*[-–]?\s*§"),
    re.compile(r"^\W{0,2}(\d{1,3})\s*(?:[-–]\s*[$8S53]|\$)\.?\s+(?:[‚,'`’]\s*)?[А-ЯЁA-Z][а-яё]"),  # «26-5. Проценты», «38$ Решение»: «§» распознан как 5, 8, 3, $ (Усманов)
    re.compile(r"(?i)\bпараграф\s*(\d{1,3})(?!\d)"),
    re.compile(r"(?i)(?<!\d)(\d{1,3})\s*-\s*mavzu"),
    re.compile(r"(?i)^(?:тем[аы]|mavzu|урок[и]?|dars)\s*№?\s*(\d{1,3})(?!\d)"),  # «Темы 2-3. Семья…» (воспитание 10)
]
HEAD_WORD = re.compile(r"(?i)^(?:тема|mavzu|урок|dars)$")  # «ТЕМА» в кружке, а номер строкой ниже


def edge_numbers(img):
    """Числа у верхнего и нижнего края страницы (там обычно номер страницы)."""
    from PIL import Image
    im = Image.open(img).convert("L")
    W, H = im.size
    nums = []
    for box in ((0, 0, W, int(H * 0.08)), (0, int(H * 0.91), W, H)):
        strip = os.path.join(WORK, f"strip-{os.getpid()}-{os.path.basename(img)}-{box[1]}.png")
        im.crop(box).save(strip)
        r = subprocess.run(["tesseract", strip, "stdout", "--psm", "6"],
                           capture_output=True, text=True)
        os.remove(strip)
        nums += [int(x) for x in re.findall(r"(?<!\d)\d{1,3}(?!\d)", r.stdout)]
    return nums


def analyse(pdf, pages):
    """Возвращает (сдвиг номеров страниц, параграфы, строки всех страниц)."""
    n = len(pages)
    layer = text_layer(pdf)
    need_ocr = [i for i in range(1, n + 1) if sum(len(l[4]) for l in layer.get(i, [])) < 40]
    OCR_PAGES.update(need_ocr)
    pick_ocr_langs(pages, need_ocr)
    log(f"текстовый слой: {n - len(need_ocr)} стр., распознаю: {len(need_ocr)} стр.")
    ocred = dict(zip(need_ocr, pmap(lambda i: ocr_lines(pages[i - 1]), need_ocr, (30, 42), "распознаю стр.")))
    edges = dict(zip(need_ocr, pmap(lambda i: edge_numbers(pages[i - 1]), need_ocr, (42, 44), "номера стр.")))
    lines = {i: (ocred[i] if i in ocred else layer.get(i, [])) for i in range(1, n + 1)}
    lines = dict(zip(lines, pmap(lambda i: fix_tall(lines[i], pages[i - 1]), list(lines))))  # «высокие» строки текстового слоя

    # номера страниц: числа у верхнего/нижнего края → самый частый сдвиг
    votes = Counter()
    for i in range(1, n + 1):
        nums = set(edges.get(i, []))
        for x0, y0, x1, y1, t in lines[i]:
            if (y0 < 0.08 or y1 > 0.92) and re.fullmatch(r"\d{1,3}", t.strip()):
                nums.add(int(t))
        for k in nums:
            if 0 < k <= n + 50:
                votes[i - k] += 1
    offset = 0
    if votes:
        off, cnt = votes.most_common(1)[0]
        if cnt >= max(3, n // 10):
            offset = off
    log("сдвиг номеров страниц:", offset, votes.most_common(3))
    paras, kind, heads = topics(lines, n, offset)
    return offset, paras, lines, kind, heads


def book_parts(paras, heads, lines, n):
    """para_parts всей книги; блоки «вопросов» нашлись меньше чем в 20% тем — в этой книге их просто нет (русский
    язык 10: упражнения со значками), а найденное — ложное («Вопросы: какой? какая?» в таблице) — не вырезаем."""
    parts = para_parts(paras, heads, lines, n) if heads else {}
    if parts and sum(1 for p in parts.values() if p["q"]) < 0.2 * len(paras):
        # ложными бывают только голые «Вопросы»/«Задания» (таблица «Вопросы: какой? какая?» в русском);
        # «ПРОВЕРЬТЕ СЕБЯ» в конце главы геометрии — настоящий блок, хоть он и не в каждой теме
        generic = {squash(x) for x in ("Вопросы", "Задания", "Questions", "Savollar")}
        def real(q):
            hs = [h for h in block_heads(lines.get(q[0], [])) if h[1] == "q" and abs(h[0] - q[1]) < 0.03]
            return any(squash(h[2].rstrip(":.!?")) not in generic for h in hs)
        for p in parts.values():
            p["q"] = [q for q in p["q"] if real(q)]
    return parts


TOC_TITLES = {}  # названия тем из оглавления последнего topics() — для para_titles


def para_titles(paras, heads, lines):
    """Названия тем для поиска «воспит тема семья»: из оглавления, иначе — строка заголовка на странице темы
    (и строки заголовка ниже, если он в 2–3 строки). → {ключ: название}"""
    num = r"^\W*(?:(?:§|тема|темы|урок|параграф|mavzu|dars|unit)\s*)?\d{1,2}(?:\.\d{1,2})?(?:\s*[-–]\s*\d{1,2})?\.?\s*"
    out = {}
    for k in paras:
        t = TOC_TITLES.get(k, "")
        t = re.split(r"\.{3,}|…|\s\d{1,3}\s*$", t)[0] if t else ""
        if not t and k in heads:
            pg, y = heads[k]
            ls = sorted(lines.get(pg, []), key=lambda l: l[1])
            first = [l for l in ls if abs(l[1] - y) < 0.008]
            if first:
                t = " ".join(l[4] for l in sorted(first, key=lambda l: l[0]))
                bottom = max(l[3] for l in first)
                h0 = max(l[3] - l[1] for l in first)
                caps = lambda x: re.sub(r"[^A-Za-zА-Яа-яЁё]", "", x).isupper()  # noqa: E731
                for l in ls:  # продолжение заголовка: сразу ниже, тем же крупным шрифтом и так же (ЗАГЛАВНЫМИ или нет)
                    if bottom - 0.004 < l[1] < bottom + 0.02 and len(l[4]) <= 60 and l not in first \
                            and l[3] - l[1] >= 0.9 * h0 and caps(l[4]) == caps(t):
                        t += " " + l[4]
                        bottom = l[3]
        t = re.sub(r"\s+", " ", re.sub(num, "", cyr(t), flags=re.I)).strip(" .:-–")
        if len(t) >= 3:
            out[k] = t[:120]
    return out


def topics(lines, n, offset):
    """Темы по строкам страниц: «§»/«Тема N» или оглавление, заголовки тем, раздел ответов.
    → (темы {ключ: [стр_от, стр_до]}, 'para'|'toc', заголовки {ключ: (стр, y)}). Его же зовёт books/dev/dev.py."""
    paras, heads = find_paras(lines, n)
    kind = "para"
    if len(paras) < 10:  # «§» почти не нашлось (бывает 2–3 ложных от распознавания) — оглавление, если в нём заметно больше тем
        toc, titles = toc_paras(lines, n, offset)
        if len(toc) >= 3 and len(toc) > 2 * len(paras):
            paras, kind = toc, "toc"
    TOC_TITLES.clear()
    if kind == "toc":
        TOC_TITLES.update(titles)
        heads = toc_heads(paras, titles, lines)  # заголовки тем — по названиям из оглавления
        log("заголовков тем по оглавлению:", len(heads), "из", len(paras))
    log("параграфов:", len(paras), kind)
    heads = {k: (p, head_up(lines.get(p, []), y)) for k, (p, y) in heads.items()}
    ans = answers_start(lines)
    if ans:  # раздел ответов — не часть последней темы (физика 10: «Упражнение 8. 1. 16 J…» считалось вопросами темы)
        paras = {k: [a, min(b, ans - 1)] if a < ans else [a, b] for k, (a, b) in paras.items()}
    return paras, kind, heads


CHAPTER = re.compile(r"(?i)^(?:глава|раздел|часть|bob|bo['ʻ‘’`]?lim|qism|chapter|unit)\s*([IVXLC]{1,6}|\d{1,2})\b"
                     r"|^([IVXLC]{1,6}|\d{1,2})\s*[-–.]?\s*(?:глава|раздел|bob|bo['ʻ‘’`]?lim|qism)\b")
ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}


def head_up(ls, y):
    """Заголовок темы в несколько строк ЗАГЛАВНЫМИ («КАРАКАЛПАКИ И КАРАКАЛПАКСКАЯ КУЛЬТУРА / ВО ВТОРОЙ ПОЛОВИНЕ XIX — /
    НАЧАЛЕ XX ВЕКА»): тема начинается с первой строки заголовка, а не с той, где нашёлся номер/название."""
    while True:
        up = [l for l in ls if -0.01 <= y - l[3] < 0.025 and l[1] < y - 0.012 and len(l[4]) <= 70
              and len(re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4])) >= 4 and re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4]).isupper()]
        if not up:
            return y
        y = min(l[1] for l in up)


def chapter_num(t):
    m = CHAPTER.match(t.strip())
    if not m:
        return None
    v = (m.group(1) or m.group(2)).upper()
    if v.isdigit():
        return int(v)
    total = 0
    for j, ch in enumerate(v):
        x = ROMAN[ch]
        total += -x if j + 1 < len(v) and ROMAN[v[j + 1]] > x else x
    return total


# начало темы в строке («65-§. Логарифмические уравнения», «§ 12. …», «Тема 3») — конец задания (02.12, Усманов)
PARA_START = [re.compile(r"^\W{0,2}\d{1,3}\s*(?:[-–]?\s*[§$]\.?|[-–]\s*[$8S53]\.?)\s+(?:[‚,'`’]\s*)?[А-ЯЁA-Z][а-яё]"), re.compile(r"^§\s*\d{1,3}\.?\s+[А-ЯЁA-Z]"),
              re.compile(r"^(?:ТЕМА|Тема|MAVZU|Mavzu)\s+\d{1,3}\b"),
              re.compile(r"(?i)^(?:\S{1,3}\s+)?[\W_]{0,8}(?:повторение|вариант|bapuanm|bариант)\s*(?:№|N[oоe]?[sS5]?)?\s*\d{0,3}\W{0,3}$")]  # «Повторение №3», «Вариант №17» (Усманов)


def find_paras(lines, n):
    """Параграфы по заголовкам «§N» / «Тема N» в порядке страниц.
    Нумерация может начинаться заново в каждой главе (химия, всемирная история) — тогда ключи «глава.номер».
    → (параграфы {ключ: [первая, последняя страница]}, заголовки {ключ: (страница, y)})"""
    cands = []  # (страница, y, номер, в начале строки, текст над заголовком)
    chap_pages = {}
    for i in range(1, n + 1):
        found = {}
        ls = lines[i]
        chap = None
        for j, (x0, y0, x1, y1, text) in enumerate(ls):
            t = cyr(text.strip())  # «TЕМА» с латинской T → «ТЕМА»
            c = chapter_num(t)
            if c and len(t) < 80:
                chap = c
            for rx in PARA:
                for m in rx.finditer(t):
                    k = int(m.group(1))
                    if 0 < k < 400 and k not in found:
                        found[k] = (y0, m.start() <= 2)
            if HEAD_WORD.match(t):
                near = [l for l in ls if 0 <= l[1] - y1 < 0.06 and abs((l[0] + l[2]) / 2 - (x0 + x1) / 2) < 0.08 and re.fullmatch(r"\d{1,3}", l[4].strip())]
                if near:
                    found.setdefault(int(near[0][4].strip()), (y0, True))
        if chap:
            chap_pages[i] = chap
        # «$ 4» в формулах — не «§»: если в начале строки только один номер, это заголовок, а не оглавление (Усманов, 10-§)
        heads_here = {k: v for k, v in found.items() if v[1]}
        if len(found) >= 3 and len(heads_here) == 1 and not chap:
            found = heads_here
        # оглавление (много «§» на странице) и страница главы со списком её тем — не начала параграфов
        if len(found) >= 3 or (chap and len(found) >= 2):
            continue
        for k, (y, at_start) in found.items():
            above = any(0.08 < l[3] <= y + 0.002 and len(l[4].strip()) > 15 for l in ls)
            cands.append((i, y, k, at_start, above))
    cands.sort(key=lambda c: (c[0], c[1]))
    # тот же номер на 1–2 страницы дальше — значит, здесь страница главы или анонс, а параграф начинается там
    def true_start(c):
        if c[0] not in chap_pages:
            return c
        later = next((d for d in cands if d[2] == c[2] and c[0] < d[0] <= c[0] + 2 and d[0] not in chap_pages), None)
        return later or c
    # идём по порядку: следующий номер (с пропуском до 3) или «1» в начале новой главы
    acc, chapter, last, last_page, reset = [], 1, 0, 0, False
    for c in cands:
        i, y, k, at_start, above = true_start(c)
        if i < last_page or (acc and acc[-1][2] == i and acc[-1][1] == k):
            continue
        if last < k <= last + 3 or (k > last and at_start and k <= last + 15):
            acc.append([chapter, k, i, y, above])
            last, last_page = k, i
        elif k == 1 and last >= 2 and at_start:
            real = next((chap_pages[p] for p in range(i, max(0, i - 3), -1) if p in chap_pages), None)
            chapter = real if real and real > chapter else chapter + 1
            reset = True
            acc.append([chapter, k, i, y, above])
            last, last_page = k, i
    # единственная «вторая глава» из 1–3 номеров в последней четверти книги — это тесты/ответы, а не новая глава
    # (у химии глав 4, последняя из 3 тем — настоящая)
    # (Усманов: §1–91, а на стр. 412+ в тестах «1-§», «3-§» — все темы стали «1.25» и «п25» не находилось)
    if reset and acc:
        lastc = [a for a in acc if a[0] == acc[-1][0]]
        if len({a[0] for a in acc}) == 2 and len(lastc) <= 3 and lastc[0][2] > 0.75 * n and len(acc) - len(lastc) >= 10:
            acc = acc[:-len(lastc)]
            reset = len({a[0] for a in acc}) > 1
    # если номера не повторяются — главы не нужны
    if reset and len({a[1] for a in acc}) == len(acc):
        reset = False
    key = (lambda a: f"{a[0]}.{a[1]}") if reset else (lambda a: str(a[1]))
    paras, heads = {}, {}
    for j, a in enumerate(acc):
        start = a[2]
        if j + 1 < len(acc):
            nb, ny, nabove = acc[j + 1][2], acc[j + 1][3], acc[j + 1][4]
            end = nb if nabove else max(start, nb - 1)  # над следующим заголовком есть текст — его страница тоже наша
            # страница с началом следующей главы (между параграфами) — не наша
            while end > start and end in chap_pages and end != nb:
                end -= 1
        else:
            end = min(n, start + 9)
        k = key(a)
        if k in paras:
            continue
        paras[k] = [start, max(start, min(end, start + 39))]
        heads[k] = (start, round(a[3], 4))
    return paras, heads


QUESTIONS = re.compile(r"(?i)^(?:\W{0,3})(?:вопросы\s+и\s+задания|вопросы\s+(?:и\s+задания\s+)?(?:для\s+)?(?:самопроверки|повторения|обсуждения)|вопросы|"
                       r"проверь(?:те)?\s+себя|задания|savol(?:lar)?\s+va\s+topshiriq\w*|savol\w*|o['ʻ‘’`]z-?o['ʻ‘’`]zingizni\s+tekshiring|questions)\b\W*$")


def gap_span(ls, y):
    """Промежуток над строкой y: (низ строки выше, y)."""
    above = [min(l[3], y) for l in ls if l[1] < y - 0.006]
    return (max(above) if above else max(0.0, y - 0.02)), y


def gap_top(ls, y):
    """Граница над строкой на высоте y: посередине промежутка до строки выше (не впритык к буквам), но не выше 2% страницы."""
    above = [min(l[3], y) for l in ls if l[1] < y - 0.006]  # строки выше (налезающая снизу — до y, чужое не берём)
    if not above:
        return max(0.0, y - 0.02)
    b = max(above)
    return max((b + y) / 2, y - 0.02)


def next_piece(ls, l, taken):
    """Продолжение заголовка: кусок той же строки правее или строка прямо под ней."""
    x0, y0, x1, y1 = l[:4]
    right = [(i, m) for i, m in enumerate(ls) if i not in taken and abs(m[1] - y0) < 0.006 and 0 <= m[0] - x1 < 0.06 and len(m[4]) <= 40]
    if right:
        return min(right, key=lambda b: b[1][0])
    def under(m):  # прямо под ней: перекрываются по ширине хотя бы наполовину более короткой строки
        return min(x1, m[2]) - max(x0, m[0]) >= 0.5 * min(x1 - x0, m[2] - m[0])
    below = [(i, m) for i, m in enumerate(ls) if i not in taken and -0.015 <= m[1] - y1 < 0.03 and m[1] > y0 + 0.004 and len(m[4]) <= 40 and under(m)]
    return min(below, key=lambda b: b[1][1]) if below else (None, None)


def blank_gap(im, lo, hi, min_run=4):
    """Пустая полоса (≥ min_run строк пикселей без чернил по всей ширине) между lo и hi, ближайшая к hi —
    граница над упражнением-формулой (выше неё — прошлое упражнение, ниже — степени и дроби этого). → y"""
    W, H = im.size
    k = 800 / W
    g = im.convert("L").resize((800, max(1, int(H * k))))
    a, b = int(lo * g.size[1]), int(hi * g.size[1])
    if b <= a:
        return lo
    px = g.crop((0, a, 800, b)).point(lambda v: 255 if v < 150 else 0).load()
    blank = [not any(px[c, r] for c in range(0, 800, 2)) for r in range(b - a)]
    best, run = None, 0
    for r in range(len(blank)):
        run = run + 1 if blank[r] else 0
        if run >= min_run:
            best = r - run // 2  # середина последней (самой нижней) пустой полосы
    return (a + best) / g.size[1] if best is not None else snap_row(im, (lo + hi) / 2, reach=(hi - lo) / 2 + 0.002, lo=lo, hi=hi)


def v_rule(im, xa, xb, ya, yb):
    """Есть ли в полосе вертикальная черта (разделитель колонок): столбец пикселей, тёмный на ≥ 70% высоты."""
    import numpy as np
    W, H = im.size
    a, b = max(0, int(xa * W)), min(W, int(xb * W))
    c, d = int(ya * H), int(yb * H)
    if b <= a or d - c < 10:
        return False
    g = np.asarray(im.convert("L").crop((a, c, b, d))) < 150
    hit = np.nonzero(g.mean(axis=0) >= 0.7)[0]
    return (a + float(hit.mean())) / W if len(hit) else False  # x черты (доля ширины) или False


def col_rule(im, ya, yb):
    """Черта между колонками теста (x доли ширины) в полосе ya…yb или False. Длинных вертикальных линий 3 и больше —
    это таблица (Усманов, стр. 11: «12. Используя признаки делимости…»), а не две колонки."""
    import numpy as np
    x = v_rule(im, 0.3, 0.7, ya, yb)
    if not x:
        return False
    W, H = im.size
    g = np.asarray(im.convert("L").crop((int(0.05 * W), int(ya * H), int(0.95 * W), int(yb * H)))) < 150
    dark = np.nonzero(g.mean(axis=0) >= 0.7)[0]
    groups = 1 + int((np.diff(dark) > 3).sum()) if len(dark) else 0
    return x if groups <= 2 else False


def left_ink(row):
    """Левый край чернил в строке пикселей без крапинок скана и вертикальных черт рамки (5 точек в пределах 40 пикселей)."""
    import numpy as np
    idx = np.nonzero(row)[0]
    for k in range(len(idx) - 4):
        if idx[k + 4] - idx[k] < 40:
            return int(idx[k])
    return int(idx[0]) if len(idx) else len(row)


def ink_down(im, y, col, limit, num_x):
    """Скан: от y вниз, пока идут чернила без пустого промежутка ≥ 2% страницы (не дальше limit). Строка, которая
    начинается левее номера задания (заголовок, текст во всю ширину), — уже не наше. → новый низ"""
    import numpy as np
    W, H = im.size
    a, b = int(y * H), int(limit * H)
    if b - a < 5:
        return y
    xa, xb = int(col[0] * W), int(col[1] * W)
    g = np.asarray(im.convert("L").crop((xa, a, xb, b))) < 150
    quiet = max(6, int(0.012 * g.shape[1]))
    ink = g.sum(axis=1) > quiet
    gap_max, end, blank = int(0.02 * H), 0, 0
    for r in range(len(ink)):
        if ink[r]:
            if blank >= gap_max:
                break
            left = left_ink(g[r]) + xa
            if blank and left < num_x * W - 0.02 * W:  # новая строка левее номера — чужое
                break
            end, blank = r + 1, 0
        else:
            blank += 1
    return (a + end + 2) / H if end else y


def ink_up(im, y, col, num_x, right=1.0, gap=0.012):
    """Скан: над верхом задания (через пустоту ≤ 1,2% страницы) — чернила правее номера на 10% страницы и больше
    (числитель, степень)? Берём их. Строка, которая начинается у номера, — конец прошлого задания, не наше. → новый верх"""
    import numpy as np
    W, H = im.size
    a = max(0, int((y - 0.04) * H))
    b = int(y * H)
    if b - a < 5:
        return y
    xa, xb = int(col[0] * W), int(col[1] * W)
    g = np.asarray(im.convert("L").crop((xa, a, xb, b))) < 150
    quiet = max(6, int(0.012 * g.shape[1]))
    own = num_x * W + 0.1 * W - xa
    top, blank, seen, mine = None, 0, False, True
    for r in range(len(g) - 1, -1, -1):
        if g[r].sum() <= quiet:
            blank += 1
            mine = False
            if (not seen and blank > gap * H) or (seen and blank > 0.006 * H):
                break
            continue
        left = left_ink(g[r])
        far = right * W + 0.05 * W - xa  # числитель — над своей строкой; правее её конца — чужое (пункты прошлого задания)
        if left < own or (left >= own and len(np.nonzero(g[r])[0]) and np.nonzero(g[r])[0][-1] > far and not mine):
            if mine and left < own and abs(left + xa - num_x * W) < 0.04 * W:
                top = r  # верх своей же строки с номером (её буквы выше, чем говорит распознавание)
                continue
            return y if not seen else (a + top) / H
        seen, blank, top, mine = True, 0, r, False
    return (a + top - 2) / H if seen else y


def num_glyph_top(im, y0, y1, x):
    """Скан: верх первых чернил в узкой полосе у начала номера задания (x … x+1,4%) между y0 и y1 — сами цифры
    номера (пункты «1)» начинаются правее). Чернила должны быть высотой с цифру (≥ 0,6% страницы). → y или None"""
    import numpy as np
    W, H = im.size
    a, b = int(max(0.0, y0 - 0.004) * H), int(y1 * H)
    xa, xb = int(max(0.0, x - 0.004) * W), int(min(1.0, x + 0.022) * W)
    if b - a < 5 or xb - xa < 3:
        return None
    g = np.asarray(im.convert("L").crop((xa, a, xb, b))) < 150
    rule = np.nonzero(g.mean(axis=0) >= 0.5)[0]
    if len(rule):  # вертикальная черта между колонками теста: рамка строки начинается с неё, цифры — правее черты
        xa = xa + int(rule.max()) + 5
        g = np.asarray(im.convert("L").crop((xa, a, xa + int(0.026 * W), b))) < 150
    ink = g.sum(axis=1) >= 2
    r = 0
    while r < len(ink):
        if not ink[r]:
            r += 1
            continue
        e, gap = r, 0
        while e + 1 < len(ink) and (ink[e + 1] or gap < 1):
            gap = 0 if ink[e + 1] else gap + 1
            e += 1
        if e - r + 1 >= 0.006 * H and (a + e) / H > y0 + 0.002:
            return (a + r) / H
        r = e + 1
    return None


def blank_above(im, y, col, lo):
    """Ближайшая строка пикселей без чернил на y или выше (не выше lo). Нет такой — y."""
    import numpy as np
    W, H = im.size
    a, b = int(lo * H), int(y * H)
    if b <= a:
        return y
    g = np.asarray(im.convert("L").crop((int(col[0] * W), a, int(col[1] * W), b + 1))) < 150
    ink = g.sum(axis=1)
    quiet = max(6, int(0.012 * g.shape[1]))  # крапинки скана и вертикальная черта рамки — не чернила
    for r in range(len(ink) - 1, -1, -1):
        if ink[r] <= quiet:
            return (a + r) / H
    return y


def snap_row(im, y, x0=0.0, x1=1.0, reach=0.012, lo=None, hi=None):
    """Граница по картинке: в полосе ±reach от y ищем строку пикселей, где меньше всего «чернил» (промежуток между строками).
    Так обрезка не задевает буквы ни сверху, ни снизу, даже если строки стоят вплотную. → y (доля страницы)"""
    W, H = im.size
    g = im.convert("L")
    a, b = max(0, int((y - reach) * H)), min(H - 1, int((y + reach) * H))
    if lo is not None and hi is not None:  # ищем только между строками (не уйти в чужую строку)
        if hi - lo < 0.008:  # строки вплотную: настоящий промежуток — около их границы
            lo, hi = lo - 0.005, hi + 0.005
        a, b = max(a, int(lo * H)), min(b, int(hi * H))
    if b <= a:
        return y
    xa, xb = int(x0 * W), max(int(x0 * W) + 1, int(x1 * W))
    band = g.crop((xa, a, xb, b + 1)).point(lambda v: 255 if v < 150 else 0)
    best, best_ink = int(y * H), None
    data = band.load()
    for row in range(b - a + 1):
        ink = sum(1 for col in range(0, xb - xa, 2) if data[col, row])
        dist = abs(a + row - y * H)
        score = (ink, dist)
        if best_ink is None or score < best_ink:
            best_ink, best = score, a + row
    return best / H


def block_heads(ls, skip=lambda y: False, consumed=None):
    """Заголовки блоков на странице: [(y, 'q'|'other', текст, x0)] (см. rules.py).
    Заголовок бывает из 1–3 кусков («ДЛЯ / САМОСТОЯТЕЛЬНОЙ / РАБОТЫ») — берём самый длинный подходящий.
    consumed — сюда кладутся номера строк, ушедших в заголовки (для журнала непонятного)."""
    out, used_ids = [], set() if consumed is None else consumed
    for j, l in enumerate(ls):
        if j in used_ids or len(l[4].strip()) > 60:
            continue
        chain = [(j, l)]
        while len(chain) < 3:
            i2, m = next_piece(ls, chain[-1][1], {c[0] for c in chain} | used_ids)
            if m is None:
                break
            chain.append((i2, m))
        for size in range(len(chain), 0, -1):
            text = " ".join(m[4].strip() for _, m in chain[:size])
            kind, _ = block_kind(text)
            if kind:
                if not skip(l[1]):
                    out.append((l[1], kind, text, l[0]))
                used_ids.update(i for i, _ in chain[:size])
                break
    return sorted(out)


def block_extent(lines, pg, y, x0, stop, last_pg, np_=None, ny=None):
    """Где кончается блок с заголовком на (pg, y): строки под ним, которые пересекаются с блоком по ширине
    (центрированный заголовок, отступы — не мешают; текст, обтекающий врезку сбоку, — не входит), без разрыва больше
    3,5% страницы и не дальше следующего заголовка (stop). Узкая врезка режется по своей ширине.
    Дошёл до низа страницы — продолжается на следующей, пока строки идут сплошь. → [(стр, y_от, y_до, x_от, x_до)]"""
    segs, first, had_body = [], True, False
    ls = lines.get(pg, [])
    head = [l for l in ls if abs(l[1] - y) < 0.006 and abs(l[0] - x0) < 0.03]  # только сам заголовок, не текст правее
    xa, xb = min([l[0] for l in head] or [x0]), max([l[2] for l in head] or [x0 + 0.2])
    for l in sorted(ls, key=lambda l: l[1]):  # заголовок в 2–3 строки: короткие строки ЗАГЛАВНЫМИ сразу под ним
        t = re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4])
        if y + 0.004 < l[1] < max([h[3] for h in head] or [y]) + 0.03 and t and t.isupper() and len(l[4]) <= 40 \
                and min(l[2], xb) - max(l[0], xa) > -0.05:
            head.append(l)
            xa, xb = min(xa, l[0]), max(xb, l[2])
    hb = max([h[3] for h in head] or [y + 0.02])
    near = [l for l in ls if 0 <= l[1] - hb < 0.03 and l not in head]
    if near and not any(min(l[2], xb) - max(l[0], xa) > 0.02 for l in near):
        # заголовок на плашке сбоку («ВЫВОДЫ ПО ТЕМЕ» справа), а текст сразу под ней левее — блок начинается с этого текста
        xa, xb = min(xa, min(l[0] for l in near)), max(xb, max(l[2] for l in near))
    while True:
        ls = lines.get(pg, [])
        top = y if first else 0.0
        last = max([l[3] for l in head] or [y + 0.02]) if first else 0.0
        got, ended, tail, body = False, False, "", []
        for l in sorted(ls, key=lambda l: l[1]):
            if l[1] <= top + (0.004 if first else 0) or l[3] >= 0.93 or (stop is not None and l[1] >= stop - 0.003) or l in head \
                    or re.fullmatch(r"\d{1,3}", l[4].strip()):  # номер страницы — не текст блока (иначе «оборвано» на «11»)
                continue
            # разрыв — блок кончился; между заголовком на плашке и первой строкой бывает отступ побольше (ОГП: 0,035)
            if (got or first) and l[1] - last > (0.035 if got else 0.06):
                ended = True
                break
            if got and len(l[4]) <= 45 and min(l[2], xb) - max(l[0], xa) > 0.02 and block_kind(l[4].strip())[0]:
                ended = True  # заголовок другого блока прямо под этим («Для размышления» на плашке справа) — блок кончился
                break
            caps = re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4])
            if got and (len(caps) >= 8 and caps.isupper() and len(l[4]) <= 45 or re.match(r"^\s*[§$]\s*\d", l[4])):  # или «§ 15. Практическое занятие»
                ended = True  # заголовок ЗАГЛАВНЫМИ («ЗАДАНИЯ К ГЛАВЕ VII») — уже другой раздел
                break
            if not first and not got and min(l[2], xb) - max(l[0], xa) > 0.02 \
                    and (l[1] > 0.2 or (had_body and not re.match(r"^\s*(?:[а-яёa-z]|\d{1,2}\s*[.)])", l[4]))):
                # на следующей странице сверху рисунок или заголовок главы, а не продолжение фразы/следующий пункт — блок кончился
                break
            if min(l[2], xb) - max(l[0], xa) > 0.02:  # под блоком (пересекается по ширине)
                # ширину задают заголовок и первые строки; дальше строка намного шире — это уже обычный текст под врезкой
                # (но пункт списка «3. …» и продолжение недописанной фразы — это ещё блок: в биологии первые вопросы короткие)
                if got and (l[2] > xb + 0.1 or l[0] < xa - 0.1) \
                        and not re.match(r"^(?:\d{1,2}[.)]|[а-яa-z]\))\s", l[4].strip()) and re.search(r"[.?!:»)]\s*$", tail) \
                        and not re.match(r"^[А-ЯЁA-Z][а-яёa-z]+(?:\s[а-яёa-z]+){0,2}[.:]\s", l[4].strip()):  # «Применение. …», «Анализ. …» — подраздел того же блока
                    ended = True
                    break
                last, xa, xb, got = max(last, l[3]), min(xa, l[0]), max(xb, l[2]), True
                tail = l[4].strip()
                body.append(l)
        if not first and not got:
            break
        had_body = had_body or got
        beside = [l for l in ls if (l[0] > xb + 0.01 or l[2] < xa - 0.01) and l[3] > top and l[1] < last]
        # вторая колонка внутри самой плашки (узбекский 10: «Ko‘chirma gap | O‘zlashtirma gap», пары пословиц):
        # строки справа стоят на тех же строках, что и строки блока, а над заголовком в той колонке текста нет
        pair = [m for m in beside if m[0] > xb and any(abs((m[1] + m[3]) / 2 - (b[1] + b[3]) / 2) < 0.006 for b in body)]
        caps_right = any(l[0] > xb and y - 0.03 < l[1] < last and len(re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4])) >= 5
                         and re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4]).isupper() for l in ls)  # своя плашка «ДЛЯ ИНФОРМАЦИИ» справа
        if len(pair) >= 2 and len(pair) >= 0.7 * len([m for m in beside if m[0] > xb]) and not caps_right and not any(
                l[3] <= y and l[3] > y - 0.06 and l[0] > xb and min(l[2], max(m[2] for m in pair)) - max(l[0], min(m[0] for m in pair)) > 0.02
                for l in ls if first):
            xb = max(xb, max(m[2] for m in pair))
            beside = [l for l in ls if (l[0] > xb + 0.01 or l[2] < xa - 0.01) and l[3] > top and l[1] < last]
        x_from, x_to = (max(0.0, xa - 0.03), min(1.0, xb + 0.03)) if xb - xa < 0.6 and beside else (0.0, 1.0)
        if beside and xb - xa < 0.6:  # поле до соседней колонки — не больше промежутка (иначе в вырезку попадают её первые буквы)
            x_to = min([x_to] + [m[0] - 0.004 for m in beside if m[0] > xb])
            x_from = max([x_from] + [m[2] + 0.004 for m in beside if m[2] < xa])
        y_from = gap_top([l for l in ls if l[0] < x_to and l[2] > x_from], y) if first else 0.0
        y_to = min(last + 0.012, gap_top(ls, stop) if stop is not None else 1.0)
        if y_to - y_from > 0.03:
            segs.append((pg, round(max(0.0, y_from), 4), round(y_to, 4), round(x_from, 4), round(x_to, 4)))
        # дальше на следующую страницу — только если упёрся в низ и последняя строка оборвана на полуслове
        if ended or last < 0.85 or re.search(r"[.?!:»)]\s*$", tail) or pg >= last_pg or len(segs) >= 4:
            break
        pg, first, stop = pg + 1, False, (ny if pg + 1 == np_ else None)
        # на следующей странице блок кончается на первом же заголовке над ним («ДЛЯ ИНФОРМАЦИИ»)
        # (и любой заголовок ЗАГЛАВНЫМИ, даже незнакомый)
        hs = [h[0] for h in block_heads(lines.get(pg, [])) if h[3] < xb and h[3] > xa - 0.3] \
            + [l[1] for l in lines.get(pg, []) if len(l[4]) <= 40 and min(l[2], xb) - max(l[0], xa) > 0.02
               and len(re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4])) >= 5 and re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4]).isupper()]
        if hs:
            stop = min(hs + ([stop] if stop is not None else []))
    return segs


def reading_extent(lines, pg, y, after, last_pg, np_=None, ny=None, most=3):
    """Блок-чтение («Для размышления»: рассказ с картинками и вопросами) — на всю ширину, от заголовка до следующего
    заголовка блока (after: [(стр, y)] — какой угодно колонки) или конца темы, не больше most страниц.
    → [(стр, y_от, y_до, 0, 1)]"""
    segs = []
    for p in range(pg, min(last_pg, pg + most - 1) + 1):
        ls = [l for l in lines.get(p, []) if l[3] < 0.93 and not re.fullmatch(r"\d{1,3}", l[4].strip())
              and (p == pg or l[1] > 0.07)]  # колонтитул сверху («Глава II. Человек и общество») — не продолжение
        top = y if p == pg else 0.0
        stops = [hy for hp, hy in after if hp == p and hy > top + 0.01] + ([ny] if p == np_ and ny is not None else [])
        stop = min(stops) if stops else None
        body = [l for l in ls if l[1] >= top - 0.003 and (stop is None or l[1] < stop - 0.003)]
        if not body:
            break
        y_from = gap_top(ls, y) if p == pg else max(0.0, min(l[1] for l in body) - 0.012)
        y_to = gap_top(ls, stop) if stop is not None else min(1.0, max(l[3] for l in body) + 0.012)
        if y_to - y_from > 0.03:
            segs.append((p, round(max(0.0, y_from), 4), round(y_to, 4), 0.0, 1.0))
        if stop is not None:
            break
    return segs


def column_of(ls, x0):
    """Колонка, в которой стоит заголовок: вся ширина или левая/правая половина."""
    if not two_columns(ls):
        return (0.0, 1.0)
    split = min([l[0] for l in ls if l[0] > 0.45] or [0.5]) - 0.008
    return (0.0, split) if x0 < 0.45 else (split, 1.0)


def para_parts(paras, heads, lines, n):
    """Где у параграфа начало/конец посреди страницы и где блоки вопросов.
    Вопросы — все блоки темы с заголовком-вопросом (rules.QUESTIONS), каждый — до следующего заголовка в своей колонке.
    Последние подряд блоки-вопросы (в конце темы) идут до конца темы. Разминки в начале («Обдумайте») — rules.OTHER.
    → {ключ: {"head": (стр, y) | None, "tail": (стр, y) | None, "q": [(стр, y_от, y_до, x_от, x_до)],
       "x": {"think": [[куски блока], …]} — блоки-чтение rules.NAMED, только если есть}}"""
    order = sorted(paras, key=lambda k: (paras[k][0], heads.get(k, (0, 0))[1]))
    out = {}
    for j, k in enumerate(order):
        a, b = paras[k]
        hp, hy = heads.get(k, (a, 0))
        nxt = order[j + 1] if j + 1 < len(order) else None
        np_, ny = heads.get(nxt, (None, None)) if nxt else (None, None)
        part = {"head": (hp, round(gap_top(lines.get(hp, []), hy), 4)) if hy > 0.15 else None,
                "tail": (b, round(gap_top(lines.get(b, []), ny), 4)) if np_ == b and ny and ny > 0.12 else None, "q": []}
        found = []  # (стр, y, вид, x0)
        for pg in range(a, b + 1):
            def skip(y, pg=pg):
                return (pg == hp and y <= hy) or (pg == np_ and ny is not None and y >= ny - 0.005)
            found += [(pg, y, kind, x0, text) for y, kind, text, x0 in block_heads(lines.get(pg, []), skip)]
        for i, (pg, y, kind, x0, text) in enumerate(found):
            name = named_block(text) if kind == "other" else None  # «Для размышления», «Сокровищница мудрости» — по запросу
            if kind != "q" and not name:
                continue
            # следующий заголовок — только в той же колонке («ДЛЯ ИНФОРМАЦИИ» справа не обрывает «ТВОРЧЕСКОЕ ЗАДАНИЕ» слева)
            col = column_of(lines.get(pg, []), x0)
            # (или заголовок почти под ним: в «Воспитании» плашки сдвинуты, а «две колонки» находятся из-за картинок)
            stop = next((f[1] for f in found[i + 1:] if f[0] == pg and f[1] > y + 0.01
                         and (column_of(lines.get(pg, []), f[3]) == col or abs(f[3] - x0) < 0.25)), None)
            if pg == np_ and ny is not None:
                stop = min(stop, ny) if stop is not None else ny
            if name:  # блок-чтение (рассказ, притча): от плашки до следующей плашки любого вида или конца темы
                after = [(f[0], f[1]) for f in found[i + 1:]]
                part.setdefault("x", {}).setdefault(name, []).append(reading_extent(lines, pg, y, after, b, np_, ny))
            else:
                part["q"] += block_extent(lines, pg, y, x0, stop, b if pg < b else pg, np_, ny)
        if part["head"] or part["tail"] or part["q"] or part.get("x"):
            out[k] = part
    return out


# ---------- самопроверка вырезок ----------
# Каждую вырезку бот проверяет сам: без строки текста (обрывок плашки «ТВОРЧЕСКОЕ», кусок рисунка) — выбрасывает,
# буквы разрезаны по краю — помечает. Всё складывается в REVIEW → листы-превью в релиз `review` (их смотрит ИИ)
# и строка в журнал learn/structure.md.
REVIEW = []  # (вид: t|q|head|tail, ключ, путь, пометка или None, выброшена?, (x0, y0, x1, y1) в долях страницы)
BODY = re.compile(r"[a-zа-яёʻ'’]{3,}")


def crop_lines(ls, y0, y1, x0=0.0, x1=1.0):
    """Строки, которые целиком попали в вырезку (по середине строки)."""
    # середина — по верху строки и обычной высоте: у строки с формулой рамка бывает втрое выше (геометрия 10, «3.41. … √3»)
    return [l for l in ls if y0 - 0.003 <= (l[1] + min(l[3], l[1] + 0.025)) / 2 <= y1 + 0.003 and l[2] > x0 + 0.01 and l[0] < x1 - 0.01]


def gap_around(ls, y, x0=0.0, x1=1.0):
    """Промежуток между строками вокруг границы y: {lo: низ строки выше, hi: верх строки ниже} — для snap_row,
    чтобы граница не ушла в буквы (заголовок «ПОДУМАЙТЕ И…» срезало сверху)."""
    col = [l for l in ls if l[2] > x0 + 0.01 and l[0] < x1 - 0.01]
    above = [l[3] for l in col if (l[1] + l[3]) / 2 < y]
    below = [l[1] for l in col if (l[1] + l[3]) / 2 >= y]
    lo, hi = max(above, default=y - 0.012), min(below, default=y + 0.012)
    return {"lo": max(lo, y - 0.012), "hi": min(hi, y + 0.012)} if lo < hi else {}


def cut_lines(ls, y0, y1, x0=0.0, x1=1.0):
    """Строки, через которые проходит край вырезки (разрезаны пополам)."""
    return [l for l in ls if min(l[2], x1) - max(l[0], x0) > 0.5 * (l[2] - l[0])  # строка хотя бы наполовину в вырезке (кусок соседней колонки у края — не в счёт)
            and BODY.search(l[4]) and l[3] - l[1] < 0.03  # высокие «строки» — надписи на рисунках
            and any(l[1] + 0.3 * (l[3] - l[1]) < y < l[3] - 0.3 * (l[3] - l[1]) for y in (y0, y1))]


def two_texts(ls):
    """Две колонки текста рядом в одной вырезке: есть вертикальный промежуток, слева и справа от него
    по 2+ строки обычного текста, и ни одна строка его не пересекает. → x промежутка или None."""
    body = [l for l in ls if BODY.search(l[4]) and l[3] - l[1] < 0.03]
    if len(body) < 4:
        return None
    for x in sorted({round(l[0], 3) for l in body}):
        right = [l for l in body if abs(l[0] - x) < 0.012]
        left = [l for l in body if l[2] < x - 0.015]
        if len(right) >= 2 and len(left) >= 2 and not any(l[0] < x - 0.01 and l[2] > x + 0.01 for l in body) \
                and any(min(r[3], q[3]) > max(r[1], q[1]) for r in right for q in left):  # стоят рядом, а не друг под другом
            return x
    return None


def formula(ls):
    """Упражнение из одной формулы (алгебра 10: «10. 2·3ˣ⁺¹ − 4·3ˣ⁻² = 150» — слов нет, текстовый слой даёт
    «10. 2 3 x 1 4 3 x 2 150»): номер упражнения и заметный кусок цифр/знаков рядом. Подпись рисунка «1» — нет."""
    text = " ".join(l[4] for l in ls)
    return any(re.match(r"^\s*\d{1,3}(?:\.\d{1,3})?[.)]", l[4]) for l in ls) and \
        len(re.sub(r"\s", "", text)) >= 5 and len(re.findall(r"[\dA-Za-z=<>≤≥+−\-∙·√()]", text)) >= 4


def crop_flag(im, box, ls, cut=(), kind="t"):
    """→ (пометка, выбросить?). ls — строки в вырезке, cut — строки, разрезанные краем."""
    short = (box[3] - box[1]) < 0.06 * im.size[1]
    if kind == "x":  # блок-чтение: текст бывает на картинке (изречение на «пергаменте») — выбрасываем только полоску с заголовком
        if len(ls) < 2 and short:
            return "только заголовок блока", True
        return (f"край режет строку «{cut[0][4][:30]}»", False) if cut else (None, False)
    if not any(BODY.search(l[4]) for l in ls) and not (kind == "t" and formula(ls)):
        return "нет ни одной строки текста (обрывок заголовка или рисунка)", True
    if kind == "q" and len(ls) < 2:
        return "только заголовок блока, без вопросов", True
    if box[3] - box[1] < 8:
        return "слишком низкая", True
    gutter = two_texts(ls) if kind in ("t", "q") else None  # начало/конец темы — целая страница, там колонки нормальны
    if gutter:
        return f"в вырезке две колонки текста (промежуток на {gutter:.2f})", False
    if len(cut) >= 2:  # край проходит сквозь несколько строк — вырезали кусок чужого текста или подписи к рисунку
        return f"край режет {len(cut)} строки («{cut[0][4][:30]}»)", True
    if cut and kind == "t" and (box[3] - box[1]) < 0.06 * im.size[1]:
        return f"узкая полоска, край режет строку «{cut[0][4][:30]}» (пункт списка или подпись, а не задание)", True
    if cut:
        return f"край режет строку «{cut[0][4][:30]}»", False
    return None, False


def ink_mask(im):
    """Где на странице «чернила» (текст, линии таблиц, рисунки): темнее 190. Бледный фон (жёлтая полоса и соты биологии,
    заливка ячеек) — не чернила."""
    import numpy as np
    return np.asarray(im.convert("L")) < 190


def fit_box(im, box, pad=None, mask=None, num_x=None, up=None):
    """Поля вырезки одинаковые со всех сторон (01.12, владелец: «таблицу в притык обрезает, хотя место есть, а слева —
    дохуя»; «задание слева, а справа столько пространства»): рамка поджимается к содержимому и расширяется на pad
    (1,5% ширины страницы) — но только по пустому месту, в чужой текст и картинки не заходит.
    Рамка режет строку или таблицу по краю — сначала дотягиваем до конца (до 3% страницы). Тонкая черта у самого
    края, отделённая пустым местом (край таблицы соседней колонки), — не содержимое. → новая рамка"""
    import numpy as np
    W, H = im.size
    pad = pad or max(8, round(0.015 * W))
    g = np.asarray(im.convert("L"))
    m = g < 190 if mask is None else mask   # чернила
    busy = g < 235                          # что угодно, кроме белого фона (бледная заливка, фон-картинка)
    x0, y0, x1, y1 = box

    def runs(idx):  # [(от, до)] подряд идущих номеров
        out = []
        for i in idx:
            if out and i <= out[-1][1] + 1:
                out[-1][1] = i
            else:
                out.append([i, i])
        return out

    def span(prof, gap, thin, wide, cut_lo, cut_hi, sliver=0):
        """Содержимое без чужого у края: тонкой черты (край таблицы соседней колонки) или куска, который рамка
        отрезала от соседнего (ковёр с картинки над заданием), — если оно отделено зазором ≥ gap."""
        r = runs(np.nonzero(prof >= 2)[0])
        if not r:
            return None
        n = len(prof)
        if len(r) > 1 and r[1][0] - r[0][1] > gap and r[0][1] - r[0][0] < thin:
            r = r[1:]
        if len(r) > 1 and r[-1][0] - r[-2][1] > gap and r[-1][1] - r[-1][0] < thin:
            r = r[:-1]
        # отрезанный кусок соседа: группы, разделённые зазором шире пробела между словами (2,5% страницы, а у строк — wide)
        cl = []
        for a, b in r:
            if cl and a - cl[-1][1] <= wide:
                cl[-1][1] = b
            else:
                cl.append([a, b])
        mass = lambda c: float(prof[c[0]:c[1] + 1].sum())
        total = sum(mass(c) for c in cl) or 1.0
        # отрезанный кусок соседа — только если он меньше остального (иначе это само задание, а рамка задела дробь)
        if len(cl) > 1 and cl[0][0] == 0 and cut_lo and mass(cl[0]) < 0.3 * total:
            cl = cl[1:]
        # строки вплотную (Усманов: «E)2√3−2» прямо над «75.»): рамка срезала низ чужой строки — узкая полоска у края,
        # отделённая хоть каким-то промежутком, — чужое, даже если промежуток меньше обычного
        elif len(r) > 1 and r[0][0] == 0 and cut_lo and r[0][1] - r[0][0] < sliver and r[1][0] - r[0][1] > 2 and mass(r[0]) < 0.15 * total:
            cl = [[r[1][0], cl[0][1]]] + cl[1:]
        if len(cl) > 1 and cl[-1][1] == n - 1 and cut_hi and mass(cl[-1]) < 0.3 * total and not sliver:
            cl = cl[:-1]
        elif len(r) > 1 and r[-1][1] == n - 1 and cut_hi and r[-1][1] - r[-1][0] < sliver and r[-1][0] - r[-2][1] > 2 and mass(r[-1]) < 0.15 * total:
            cl = cl[:-1] + [[cl[-1][0], r[-2][1]]] if cl[-1][0] <= r[-2][1] else cl[:-1]
        # крапинки скана с краю (меньше 1,5% всех чернил, отдельно от текста) — не содержимое (Усманов, 02.12)
        while len(cl) > 1 and mass(cl[0]) < 0.015 * total:
            cl = cl[1:]
        while len(cl) > 1 and mass(cl[-1]) < 0.015 * total:
            cl = cl[:-1]
        return cl[0][0], cl[-1][1] + 1
    # номер страницы внизу (или вверху) вырезки — отдельный маленький кусок в поле страницы (02.12, «282» под темой)
    def runs_rows(a, b):
        r = runs(np.nonzero(m[a:b, x0:x1].sum(axis=1) >= 2)[0])
        return [(a + p, a + q) for p, q in r]
    rr = runs_rows(y0, y1)
    # крапинки скана ниже/выше номера страницы — не в счёт
    tiny = lambda r: m[r[0]:r[1] + 1, x0:x1].sum() < 40
    rr = [r for r in rr if not tiny(r)] if sum(not tiny(r) for r in rr) >= 2 else rr
    def small(lo, hi):  # кусок — маленький (ширина главного скопления < 8% страницы, остальное — крапинки)
        cs = m[lo:hi + 1, x0:x1].sum(axis=0)
        idx = np.nonzero(cs)[0]
        if not len(idx) or hi - lo >= 0.025 * H:
            return False
        groups = runs([i for i in idx])
        groups = [[a, b] for a, b in groups]
        merged = []
        for a, b in groups:  # промежуток до 15 пикселей — одно скопление (цифры номера)
            if merged and a - merged[-1][1] <= 15:
                merged[-1][1] = b
            else:
                merged.append([a, b])
        best = max(merged, key=lambda g: cs[g[0]:g[1] + 1].sum())
        return best[1] - best[0] < 0.08 * W and cs.sum() - cs[best[0]:best[1] + 1].sum() < 0.25 * cs.sum()
    if len(rr) > 1:
        lo, hi = rr[-1]
        if lo > 0.85 * H and lo - rr[-2][1] > 0.008 * H and small(lo, hi):
            y1 = rr[-2][1] + 1
        lo, hi = rr[0]
        if hi < 0.07 * H and rr[1][0] - hi > 0.01 * H and small(lo, hi):
            y0 = rr[1][0]
    # рамка режет чужую строку сверху/снизу (строки вплотную, у скана рамки строк неточные): отступаем до ближайшей
    # «тихой» строки пикселей (не дальше 1,5% страницы), если отрезаем мало (< 15% чернил) — Усманов, тесты 03.12
    quiet = max(2, int(0.004 * (x1 - x0)))
    rowink = m[y0:y1, x0:x1].sum(axis=1)
    tot = float(rowink.sum()) or 1.0
    if y1 < H and m[y1:y1 + 3, x0:x1].sum() >= 2:
        for k in range(1, min(int(0.015 * H), len(rowink) - 1)):
            if rowink[-k] <= quiet:
                if rowink[-k:].sum() < 0.15 * tot:
                    y1 -= k - 1
                break
    if y0 > 0 and m[max(0, y0 - 3):y0, x0:x1].sum() >= 2:
        rowink = m[y0:y1, x0:x1].sum(axis=1)
        for k in range(0, min(int(0.015 * H), len(rowink) - 1)):
            if rowink[k] <= quiet:
                if rowink[:k].sum() < 0.15 * tot:
                    y0 += k
                break
    reg = m[y0:y1, x0:x1]
    # за рамкой (4 пикселя) тоже чернила — рамка что-то разрезала; у края страницы — полосы-украшения (биология), не текст
    out = lambda a: a.size == 0 or a.sum() >= 2
    cs = span(reg.sum(axis=0), 0.01 * W, 0.008 * W, 0.025 * W, out(m[y0:y1, max(0, x0 - 4):x0]), out(m[y0:y1, x1:x1 + 4]))
    rs = span(reg.sum(axis=1), 0.01 * H, 0.004 * H, 0.007 * H, out(m[max(0, y0 - 4):y0, x0:x1]), out(m[y1:y1 + 4, x0:x1]), 0.01 * H)  # снизу рамка бывает уже своего текста — не трогаем
    if not cs or not rs:
        return box
    bx0, bx1, by0, by1 = x0 + cs[0], x0 + cs[1], y0 + rs[0], y0 + rs[1]
    # номер задания слева — маленький кусок отдельно от текста («1.   Найдите…»), его не считаем крапинкой (Усманов, стр. 266)
    if num_x is not None and x0 <= num_x < bx0:
        cols = reg.sum(axis=0)
        a = max(0, int(num_x - 0.01 * W) - x0)
        hit = np.nonzero(cols[a:bx0 - x0] >= 2)[0]
        if len(hit):
            bx0 = x0 + a + int(hit[0])

    def grow(line, lim, own=None):  # край режет содержимое: идём наружу, пока не станет пусто (не дальше lim)
        for d in range(lim + 1):
            v = line(d)
            if v is None or v.sum() < 2:
                return d
            if own is not None and left_ink(v) < own:
                return 0  # строка начинается у края колонки, где номер задания, — это соседнее задание, а не наше
        return 0  # дальше тоже занято — это соседнее, а не наше
    lim = int(0.03 * W)
    # у задания своё сверху/снизу — только правее номера (числитель, знаменатель дроби); строка от края — чужая
    # (Усманов, тесты: «E)2√3−2» прямо над «75.», «63. Найдите…» прямо под «62.»)
    own = None if num_x is None else max(0, int(num_x + 0.06 * W) - bx0)
    # up — сколько можно дотянуться вверх (скан: числители уже добрал ink_up, выше — заголовок «Повторение №6»)
    if by0 == y0: by0 -= grow(lambda d: m[by0 - 1 - d, bx0:bx1] if by0 - 1 - d >= 0 else None, lim if up is None else int(up * H), own)
    if by1 == y1: by1 += grow(lambda d: m[by1 + d, bx0:bx1] if by1 + d < H else None, lim if up is None else int(up * H), own)  # и вниз (скан: низ уже добрал ink_down)
    if bx0 == x0: bx0 -= grow(lambda d: m[by0:by1, bx0 - 1 - d] if bx0 - 1 - d >= 0 else None, lim)
    if bx1 == x1: bx1 += grow(lambda d: m[by0:by1, bx1 + d] if bx1 + d < W else None, lim)

    def reach(line):  # сколько можно отойти наружу по пустому месту (до pad; у чужого — середина зазора)
        fr = 0  # бледная кромка самого содержимого (сглаживание букв, край значка) — не помеха
        while fr < 6:
            v = line(fr + 1)
            if v is None or v.sum() < max(3, 0.01 * len(v)):
                break
            fr += 1
        for d in range(1, pad + 1):
            v = line(fr + d)
            if v is None:
                return fr + d - 1
            if v.sum() >= max(3, 0.01 * len(v)):  # одиночные пиксели — шум сжатия
                return fr + max(0, d // 2)
        return fr + pad
    top = reach(lambda d: busy[by0 - d, bx0:bx1] if by0 - d >= 0 else None)
    bot = reach(lambda d: busy[by1 - 1 + d, bx0:bx1] if by1 - 1 + d < H else None)
    ny0, ny1 = by0 - top, by1 + bot
    left = reach(lambda d: busy[ny0:ny1, bx0 - d] if bx0 - d >= 0 else None)
    right = reach(lambda d: busy[ny0:ny1, bx1 - 1 + d] if bx1 - 1 + d < W else None)
    return (int(bx0 - left), int(ny0), int(bx1 + right), int(ny1))


def junk_crop(im, box, empty_only=False):
    """Вырезка-мусор по картинке (02.12, владелец: «просто номер страницы обрезал или просто белый кусок»):
    почти пусто, одна черта или маленький значок вроде номера страницы. Распознавание на сканах находит «строки»
    в шуме, поэтому одной проверки строк (crop_flag) мало. → причина или None"""
    import numpy as np
    W, H = im.size
    x0, y0, x1, y1 = box
    if (np.asarray(im.convert("L").resize((200, max(1, 200 * H // W)))) < 150).mean() < 0.001:
        return None  # пустая страница (учебные случаи — строки без картинки): судить не по чему
    m = np.asarray(im.convert("L").crop(box)) < 150
    if m.size == 0 or m.mean() < 0.002:
        return "пусто (почти нет чернил)"
    rows = np.nonzero(m.sum(axis=1) >= 3)[0]
    cols = np.nonzero(m.sum(axis=0) >= 3)[0]
    if not len(rows) or not len(cols):
        return "пусто (почти нет чернил)"
    if empty_only:
        return None
    h, w = (rows[-1] - rows[0] + 1) / H, (cols[-1] - cols[0] + 1) / W
    if h < 0.008:
        return "одна черта, без текста"
    if h < 0.02 and w < 0.08:
        return "маленький значок или номер страницы, без текста"
    return None


def skip_rule(im, y, x0=0.0, x1=1.0, reach=0.02):
    """Линейка под колонтитулом: если сразу под y тонкая (≤ 0,4% страницы) черта, а под ней пусто — y под неё."""
    import numpy as np
    W, H = im.size
    m = ink_mask(im)[:, int(x0 * W):int(x1 * W)]
    a, b = int(y * H), min(H, int((y + reach) * H))
    ink = m[a:b].sum(axis=1) > 0.2 * m.shape[1]  # строка пикселей почти во всю ширину — черта
    rows = np.nonzero(ink)[0]
    if not len(rows):
        return y
    end = rows[0]
    while end + 1 < len(ink) and ink[end + 1]:
        end += 1
    if end - rows[0] + 1 <= max(2, int(0.004 * H)):
        return (a + end + 2) / H
    return y


def keep_crop(kind, key, im, box, path, ls, cut=(), quality=86, num_x=None, up=None):
    """Сохранить вырезку и записать в REVIEW. → путь или None (выброшена)."""
    flag, drop = crop_flag(im, box, ls, cut, kind)
    # «узкая полоска» — это пункт списка, только если она не начинается с номера самого задания: «5. Атом
    # сверхтяжёлого водорода…» у Усманова — настоящее задание, его край режет строка формулы (02.12)
    num = re.match(r"стр\d+-(.+)$", key)
    if drop and kind == "t" and num and str(flag).startswith("узкая полоска"):
        firsts = [l[4].strip() for l in sorted(ls, key=lambda l: l[1])[:2]]  # над номером бывает числитель дроби
        if any(re.match(rf"^\W{{0,2}}{re.escape(num.group(1))}\s*[.)]", t) for t in firsts):
            flag, drop = "край режет строку (короткое задание)", False
    if not drop:
        why = junk_crop(im, box, empty_only=True)  # пустоту — по исходной рамке (крапинки скана не «содержимое»)
        box = fit_box(im, box, num_x=num_x, up=up)
        why = why or junk_crop(im, box)
        if why:
            flag, drop = why, True
    im.crop(box).convert("RGB").save(path, quality=quality)
    W, H = im.size
    REVIEW.append((kind, key, path, flag, drop, (box[0] / W, box[1] / H, box[2] / W, box[3] / H)))
    return None if drop else path


def review_notes():
    """Строки для журнала: сколько вырезок выброшено и помечено."""
    groups = {}
    for r in REVIEW:
        if r[3]:
            what = ("выбросил: " if r[4] else "пометил: ") + re.sub(r"\d+", "N", re.sub(r"\s*[(«].*$", "", r[3]))
            groups.setdefault(what, []).append(f"{r[0]} {r[1]}")
    return [f"вырезки — {what}: {len(v)} ({', '.join(v[:8])}{'…' if len(v) > 8 else ''})" for what, v in groups.items()]


# ---------- коллаж тем ----------
def opening_box(ls, hy):
    """Где на странице «открытие» темы: от верха (или от заголовка, если выше текст прошлой темы) до первого блока
    («Активирующие вопросы», «Сегодня на уроке») или первого абзаца под заголовком. → (y_от, y_до) или None"""
    body = lambda l: len(l[4]) >= 45 and l[3] < 0.93  # строка абзаца, а не заголовка
    top = 0.0 if not any(body(l) and l[3] < hy - 0.01 for l in ls) else gap_top(ls, hy)
    below = [h[0] for h in block_heads(ls) if h[0] > hy + 0.02] + [l[1] for l in ls if body(l) and l[1] > hy + 0.02]
    bottom = gap_top(ls, min(below)) if below else hy + 0.25
    if below:  # значок плашки выше её текста — отступаем, но не в название темы
        title_end = max((l[3] for l in ls if hy - 0.005 <= l[1] < min(below) - 0.005), default=hy)
        bottom = max(title_end + 0.008, bottom - 0.05)
    bottom = min(bottom, hy + 0.45, 0.93)
    return (round(top, 4), round(bottom, 4)) if bottom - top >= 0.06 else None


def collage(pages, paras, heads, lines, title, side=640):
    """Коллаж тем — квадратные карточки, по одной на тему (бот шлёт их альбомами по 10: в Telegram это сетка квадратов,
    каждую можно открыть крупно). Только для книг, где тема открывается картинкой с «ТЕМА N» и названием (всемирная
    история; владелец, 29.11: «про остальные не говорил»), и если заголовок найден у ≥ 60% тем (и их ≥ 5).
    → [(тема, путь)] или None"""
    from PIL import Image
    keys = sorted((k for k in paras if k in heads), key=lambda k: (heads[k][0], heads[k][1]))
    if len(keys) < 5 or len(keys) < 0.6 * len(paras):
        return None
    boxes = {k: opening_box(lines.get(heads[k][0], []), heads[k][1]) for k in keys}
    lift = sorted(heads[k][1] - b[0] for k, b in boxes.items() if b)
    if not lift or lift[len(lift) // 2] < 0.15:  # над заголовком темы обычно нет картинки — коллаж не нужен
        return None
    S = side
    os.makedirs(f"{WORK}/col", exist_ok=True)
    out = []
    for k in keys:
        box = boxes[k]
        if not box:
            continue
        im = Image.open(pages[heads[k][0] - 1]).convert("RGB")
        W, H = im.size
        crop = im.crop((0, int(box[0] * H), W, int(box[1] * H)))
        sc = max(S / crop.width, S / crop.height)  # заполнить квадрат: по бокам режем поровну, сверху — картинку
        crop = crop.resize((max(S, round(crop.width * sc)), max(S, round(crop.height * sc))), Image.LANCZOS)
        x = (crop.width - S) // 2
        path = f"{WORK}/col/{len(out) + 1:02d}.jpg"
        crop.crop((x, crop.height - S, x + S, crop.height)).save(path, quality=88)
        out.append((k, path))
    return out if len(out) >= 5 else None


def review_sheets(name):
    """Листы-превью всех вырезок (сначала выброшенные и помеченные) + описание → релиз `review` (для ИИ)."""
    from PIL import Image, ImageDraw
    if not REVIEW:
        return
    items = sorted(REVIEW, key=lambda r: (not r[4], not r[3], r[0] != "q", r[1]))
    W, CAP, COLS, MAXH = 380, 260, 3, 2400
    tiles = []
    for kind, key, path, flag, drop, *_ in items:
        try:
            im = Image.open(path).convert("RGB")
        except OSError:
            continue
        im = im.resize((W, max(1, int(im.height * W / im.width))))
        tiles.append((f"{'✗ ' if drop else '! ' if flag else ''}{kind} {key}", (200, 0, 0) if drop or flag else (40, 40, 40), im.crop((0, 0, W, min(im.height, CAP)))))
    sheets, rows = [], [tiles[i:i + COLS] for i in range(0, len(tiles), COLS)]
    while rows:
        take, h = [], 0
        while rows and (not take or h + max(t[2].height for t in rows[0]) + 18 <= MAXH):
            r = rows.pop(0); take.append(r); h += max(t[2].height for t in r) + 18
        sh = Image.new("RGB", (COLS * (W + 8), h), (180, 180, 180))
        d, y = ImageDraw.Draw(sh), 0
        for r in take:
            for c, (label, color, im) in enumerate(r):
                d.text((c * (W + 8) + 3, y + 3), label, fill=color)
                sh.paste(im, (c * (W + 8), y + 16))
            y += max(t[2].height for t in r) + 18
        f = f"{WORK}/review-{len(sheets) + 1}.jpg"
        sh.save(f, quality=70)
        sheets.append(f)
    md = f"{WORK}/{BOOK_ID}.md"
    with open(md, "w", encoding="utf-8") as fh:
        fh.write(f"# {name}\n\nвырезок: {len(REVIEW)}, выброшено: {sum(r[4] for r in REVIEW)}, помечено: {sum(bool(r[3]) and not r[4] for r in REVIEW)}\n\n")
        fh.writelines(f"- {'выброшена' if r[4] else 'пометка'}: {r[0]} {r[1]} — {r[3]}\n" for r in items if r[3])
    try:
        if subprocess.run(["gh", "release", "view", "review", "-R", REPO], capture_output=True).returncode != 0:
            subprocess.run(["gh", "release", "create", "review", "-R", REPO, "--title", "Проверка вырезок",
                            "--notes", "Листы-превью вырезок каждой книги (для ИИ). Боту не нужны."], check=True, capture_output=True)
        def assets(tag):
            rid = subprocess.run(["gh", "api", f"repos/{REPO}/releases/tags/{tag}", "--jq", ".id"], capture_output=True, text=True).stdout.strip()
            out = subprocess.run(["gh", "api", "--paginate", f"repos/{REPO}/releases/{rid}/assets?per_page=100", "--jq", ".[] | [.id, .name] | @tsv"],
                                 capture_output=True, text=True).stdout.splitlines() if rid else []
            return [r.split("\t") for r in out if "\t" in r]
        # книги, которые есть (их PDF в релизе books): листы удалённых книг и дублей — мусор (02.12, владелец: «почему не
        # удалил дубль?» — из среды ИИ релизы менять нельзя, поэтому убирает сама обработка на GitHub)
        alive = {an[:-4] for _, an in assets("books") if an.endswith(".pdf")} | {BOOK_ID}
        for aid, an in assets("review"):
            owner = re.match(r"([a-z0-9]+)(?:-\d+\.jpg|\.md)$", an)
            mine = an.startswith(f"{BOOK_ID}-") or an == f"{BOOK_ID}.md"  # прошлые листы этой книги
            if mine or (owner and len(alive) > 1 and owner.group(1) not in alive):
                subprocess.run(["gh", "api", "-X", "DELETE", f"repos/{REPO}/releases/assets/{aid}"], capture_output=True)
                if not mine:
                    log("убрал листы проверки книги, которой больше нет:", an)
        named = []
        for i, f in enumerate(sheets, 1):
            nf = f"{WORK}/{BOOK_ID}-{i}.jpg"
            os.replace(f, nf)
            named.append(nf)
        subprocess.run(["gh", "release", "upload", "review", md, *named, "-R", REPO, "--clobber"], check=True, capture_output=True)
        log(f"проверка вырезок: {len(named)} листов в релизе review")
    except (subprocess.CalledProcessError, OSError, ValueError) as e:
        log("листы проверки не загрузились:", e)


def crop_parts(pages, parts, lines=None):
    """Картинки: начало параграфа с середины страницы, конец до следующего заголовка, блок вопросов."""
    from PIL import Image
    os.makedirs(f"{WORK}/pp", exist_ok=True)
    files = []  # (ключ, вид, путь)
    def cut(what, key, pg, y0, y1, path, x0=0.0, x1=1.0):
        im = Image.open(pages[pg - 1])
        W, H = im.size
        ls_pg = lines.get(pg, []) if lines is not None else []
        if y0 > 0.005:
            y0 = snap_row(im, y0, x0, x1, **gap_around(ls_pg, y0, x0, x1))
        if y1 < 0.995:
            y1 = snap_row(im, y1, x0, x1, **gap_around(ls_pg, y1, x0, x1))
        box = (int(x0 * W), max(0, int(y0 * H)), int(x1 * W), min(H, int(y1 * H)))
        if box[3] - box[1] < 40:
            return None
        ls = crop_lines(ls_pg, y0, y1, x0, x1) if lines is not None else [(0, 0, 1, 0, "текст")]
        return keep_crop(what, key, im, box, path, ls, cut_lines(ls_pg, y0, y1, x0, x1))
    for k, part in parts.items():
        safe = k.replace(".", "_")
        if part["head"]:
            f = cut("head", k, part["head"][0], part["head"][1], 1.0, f"{WORK}/pp/{safe}-h.jpg")
            if f: files.append((k, "head", f))
        if part["tail"]:
            # конец темы сверху следующей страницы — без колонтитула: в нём название СЛЕДУЮЩЕЙ темы (биология 10, стр. 59:
            # «2.7. Практическое занятие…» над вопросами «Синтез», «Оценка» темы 2.6 — владелец решил, что прислан кусок 2.7)
            tp = part["tail"][0]
            body = [l for l in (lines or {}).get(tp, []) if 0.06 < l[1] < part["tail"][1] and l[0] < 0.35 and len(l[4].strip()) >= 15]
            top = 0.0
            if body:  # сразу под колонтитулом (и его линейкой), а не по первой строке: над ней бывает таблица (01.12)
                y_body = min(l[1] for l in body)
                hd = [l[3] for l in lines.get(tp, []) if l[3] <= y_body - 0.004 and l[1] < 0.08]
                top = skip_rule(Image.open(pages[tp - 1]), max(hd) + 0.002) if hd else max(0.0, y_body - 0.008)
            f = cut("tail", k, tp, top, part["tail"][1], f"{WORK}/pp/{safe}-t.jpg")
            if f: files.append((k, "tail", f))
        for j, (pg, y0, y1, x0, x1) in enumerate(part["q"]):
            f = cut("q", k, pg, y0, y1, f"{WORK}/pp/{safe}-q{j}.jpg", x0, x1)
            if f: files.append((k, "q", f))
        # блоки-чтение: {вид: [[куски блока], …]}
        blocks = [(name, n_, segs) for name, bl in part.get("x", {}).items() for n_, segs in enumerate(bl)]
        for name, n_, segs in blocks:
            for j, (pg, y0, y1, x0, x1) in enumerate(segs):
                # плашка следующего блока, которую распознавание не прочитало (белые буквы на цветной полосе поверх фото)
                bar = next((a for a, _ in color_bars(Image.open(pages[pg - 1])) if y0 + (0.035 if j == 0 else 0.01) < a < y1), None)
                if bar is not None:  # значок плашки (круг) выше самой полосы — отступаем от неё, но не в строку над ней
                    above = [l[3] for l in (lines or {}).get(pg, []) if l[3] < bar - 0.003]
                    y1 = max(max(above, default=y0) + 0.006, bar - 0.022)
                f = cut("x", k, pg, y0, y1, f"{WORK}/pp/{safe}-x{name}{n_}-{j}.jpg", x0, x1)
                if f: files.append((k, "x:" + name, f))
                if bar is not None:
                    break
    return files


def color_bars(im, minw=0.18):
    """Цветные плашки-заголовки на странице: полоса одного цвета шириной ≥ minw страницы и высотой 0,8–4%,
    хотя бы с одной стороны (сверху/снизу) — не цветное (так не путается с травой и небом на фото). → [(y_от, y_до)]"""
    import numpy as np
    W, H = im.size
    a = np.asarray(im.convert("RGB").resize((600, max(1, int(H * 600 / W)))).convert("HSV")).astype(int)
    h, col = a[..., 0], (a[..., 1] > 90) & (a[..., 2] > 110)
    n = a.shape[0]
    best, span = np.zeros(n), [(0, 0)] * n
    for y in range(n):
        if col[y].mean() < minw:
            continue
        run, hue0, st = 0, 0, 0
        for x in range(600):
            if col[y, x] and run and min(abs(h[y, x] - hue0), 256 - abs(h[y, x] - hue0)) < 12:
                run += 1
            elif col[y, x]:
                run, hue0, st = 1, h[y, x], x
            else:
                run = 0
            if run > best[y] * 600:
                best[y], span[y] = run / 600, (st, x + 1)
    out, y, m = [], 0, max(2, n // 200)
    while y < n:
        if best[y] < minw:
            y += 1
            continue
        y2 = y
        while y2 + 1 < n and best[y2 + 1] >= minw * 0.6:
            y2 += 1
        xa, xb = span[(y + y2) // 2]
        above = col[max(0, y - m):y, xa:xb].mean() if y > 0 else 0.0
        below = col[y2 + 1:y2 + 1 + m, xa:xb].mean() if y2 + 1 < n else 0.0
        if 0.008 <= (y2 - y + 1) / n <= 0.04 and min(above, below) < 0.3:
            out.append((round(y / n, 4), round((y2 + 1) / n, 4)))
        y = y2 + 1
    return out


def toc_paras(lines, n, offset):
    """Нет «§» — берём разделы из оглавления: «4.1. Законы наследственности ..... 107» → п4.1,
    без номеров — по порядку (урок 1, 2, 3…)."""
    pages = [i for i in list(range(1, min(n, 12) + 1)) + list(range(max(1, n - 11), n + 1))
             if any(re.search(r"(?i)содержание|оглавление|mundarija|contents", re.sub(r"\s", "", l[4])) for l in lines.get(i, []))]
    # продолжение оглавления на следующих страницах (уже без слова «Содержание»)
    # (у распознанных строк правый край прикидочный — номер страницы часто отдельной строкой справа)
    toc_like = lambda i: sum(1 for l in lines.get(i, []) if re.search(r"(?:^|[\s.…])\d{1,3}\s*$", l[4].strip())
                             and (l[2] > 0.6 or l[0] > 0.55)) >= 5
    for i in list(pages):
        j = i + 1
        while j <= n and j <= i + 4 and toc_like(j):
            pages.append(j)
            j += 1
    entries, pending, pending_t, chapter = [], None, "", 0  # (номер или None, страница, название, глава, это глава)
    def toc_cols(ls):
        """Оглавление в две колонки (узбекский 10: темы 5–90 слева, 94–194 справа) → [(строки, правый край колонки)]:
        сначала левая, потом правая — иначе строки двух колонок склеивались в одну, а левые номера страниц не видны."""
        endnum = lambda l: re.search(r"[\s.…]\d{1,3}\s*$", l[4].strip())  # noqa: E731
        left = [l for l in ls if endnum(l) and l[0] < 0.3 and 0.35 < l[2] < 0.56]
        right = [l for l in ls if endnum(l) and l[0] > 0.44 and l[2] > 0.6]
        if len(left) >= 5 and len(right) >= 5:
            mid = (max(l[2] for l in left) + min(l[0] for l in right)) / 2
            return [([l for l in ls if l[2] <= mid + 0.01], 0.3), ([l for l in ls if l[2] > mid + 0.01], 0.6)]
        return [(ls, 0.6)]
    for i in sorted(set(pages)):
        for col_ls, pg_x in toc_cols(lines[i]):
            # номер страницы часто отдельный кусок справа — склеиваем всё, что на одной высоте
            rows = []
            for l in sorted(col_ls, key=lambda l: (l[1], l[0])):
                if l[1] < 0.05 or l[1] > 0.93:
                    continue  # колонтитулы и номер самой страницы
                cy = (l[1] + l[3]) / 2
                row = next((r for r in rows if abs(r["cy"] - cy) < 0.008), None)
                if row:
                    row["parts"].append(l)
                else:
                    rows.append({"cy": cy, "parts": [l]})
            merged = []
            for r in rows:
                ps = sorted(r["parts"], key=lambda l: l[0])
                merged.append((ps[0][0], min(p[1] for p in ps), max(p[2] for p in ps), max(p[3] for p in ps), " ".join(p[4] for p in ps)))
            for x0, y0, x1, y1, t in merged:
                t = t.strip()
                c = chapter_num(t)
                if c:
                    chapter = c
                key = re.match(r"(?i)^(?:(?:тема|урок|параграф|§|mavzu|dars)\s*)?(\d{1,2}(?:\.\d{1,2})?)\.?\s+\S", t)
                pg = re.search(r"(?:^|[\s.…])(\d{1,3})\s*$", t)
                if key and re.fullmatch(r"\d{1,3}", t):
                    key = None
                if c:
                    key = None  # «Глава 2. …» — граница, а не тема
                if pg and x1 > pg_x:
                    k = key.group(1) if key else pending
                    title = t if key or not pending else pending_t
                    entries.append((k, int(pg.group(1)) + offset, title, chapter, bool(c)))
                    pending = None
                elif key:
                    pending, pending_t = key.group(1), t  # название перенеслось, страница будет строкой ниже
    # номера повторяются в разных главах — ключ «глава.номер»
    seen, reset = set(), False
    for k, pg, title, ch, is_ch in entries:
        if k and "." not in k:
            if (ch, k) not in seen and any(x[1] == k for x in seen):
                reset = True
            seen.add((ch, k))
    starts, keys, extra = [], [], []
    for k, pg, title, ch, is_ch in entries:
        if reset and k and "." not in k and ch:
            k = f"{ch}.{k}"
        if 1 <= pg <= n and (not starts or pg >= starts[-1]) and (k is None or k not in keys):
            starts.append(pg)
            keys.append(k)
            extra.append((title, is_ch))
    numbered = sum(1 for k in keys if k) >= len(keys) / 2
    out, titles, idx = {}, {}, 0
    for j, a in enumerate(starts):
        if numbered and not keys[j]:
            continue  # «Введение», «Приложения» — без номера, только граница для соседей
        if extra[j][1] or is_intro(extra[j][0]):
            continue  # «Введение», «Глава 2», «Повторение» — не тема, только граница (даже с номером)
        idx += 1
        name = keys[j] if numbered else str(idx)
        nxt = starts[j + 1] if j + 1 < len(starts) else None
        b = (nxt - 1 if nxt > a else a) if nxt else min(n, a + 9)
        out[name] = [a, max(a, min(b, a + 39))]
        titles[name] = extra[j][0]
    return out, titles


STRUCT_HEAD = """# Журнал разбора книг

Сюда обработка книг пишет то, что не поняла в устройстве книги: незнакомые заголовки блоков, темы без вопросов,
заголовки тем, которых не нашла. ИИ: разбери записи со статусом «новое» — допиши правило в `books/rules.py`
(вопросы → QUESTIONS, не вопросы → OTHER, «не тема» → INTRO) или в `books/book.py`, проверь на книге, статус → «разобрано».
"""


def structure_notes(paras, heads, parts, lines, kind, n):
    """Что в разборе книги непонятно (для журнала). → [строки]"""
    notes = []
    if not paras:
        return ["Темы не найдены совсем (ни заголовков «§/Тема N», ни оглавления)."]
    page_para = {}
    for k, (a, b) in paras.items():
        for p in range(a, b + 1):
            page_para.setdefault(p, k)
    titles = {squash(cyr(l[4]))[:12] for k, (p, y) in heads.items() for l in lines.get(p, []) if abs(l[1] - y) < 0.004}
    seen, where, pages_of = {}, {}, {}
    for p, ls in lines.items():
        consumed = set()
        block_heads(ls, consumed=consumed)  # строки, которые уже стали частью знакомых заголовков
        for j, (x0, y0, x1, y1, t) in enumerate(ls):
            if j in consumed:
                continue
            t = t.strip()
            letters = re.sub(r"[^A-Za-zА-Яа-яЁё]", "", t)
            if not (0.08 < y0 < 0.92 and 4 <= len(t) <= 45 and len(letters) >= 0.75 * len(t.replace(" ", "")) and letters[:1].isupper()):
                continue
            if not (letters.isupper() and len(letters) >= 6 or t.rstrip().endswith((":", ".")) and len(t.split()) <= 4):
                continue
            nxt = ls[j + 1][4] if j + 1 < len(ls) else ""
            if chapter_num(cyr(t)) or squash(cyr(t))[:12] in titles:
                continue
            key = squash(t.rstrip(":."))
            if len(key) < 4:
                continue
            seen.setdefault(key, t.rstrip(":. "))
            where.setdefault(key, set()).add(page_para.get(p, "-"))
            pages_of.setdefault(key, []).append((p, nxt.strip()[:50]))
    need = max(3, len(paras) // 5)
    unknown = sorted([k for k in seen if len(where[k]) >= need and len({p for p, _ in pages_of[k]}) < 0.5 * n],
                     key=lambda k: -len(where[k]))[:8]
    for k in unknown:
        p, nx = pages_of[k][0]
        notes.append(f"Незнакомый заголовок «{seen[k]}» — в {len(where[k])} темах (стр. {p}, дальше: «{nx}»). Вопросы это или нет?")
    with_q = [k for k in paras if parts.get(k, {}).get("q")]
    # меньше 20% — в книге просто нет блоков вопросов (русский язык 10: упражнения со значками) — это не непонятное
    if 0.2 * len(paras) <= len(with_q) < 0.5 * len(paras):
        missing = [k for k in paras if k not in with_q][:12]
        notes.append(f"Блок вопросов найден только в {len(with_q)} из {len(paras)} тем (нет в: {', '.join(missing)}).")
    if kind == "toc" and len(heads) < 0.8 * len(paras):
        notes.append(f"Темы взяты из оглавления; заголовок темы на странице найден у {len(heads)} из {len(paras)} — "
                     f"без заголовка тема начинается с верха страницы.")
    return notes


RANGE = re.compile(r"(?i)(?:урок[и]?|тем[аы]|§|параграф|dars|mavzu)\s*№?\s*(\d{1,3})\s*[–—-]\s*(\d{1,3})(?!\d)")


def lesson_ranges(paras, heads, lines):
    """Тема на несколько уроков («УРОК 1–2. Права человека»): {"2": "1"} — чтобы «п2» нашёл эту тему."""
    alias = {}
    for k, (pg, y) in heads.items():
        if not k.isdigit():
            continue
        for l in lines.get(pg, []):
            if abs(l[1] - y) < 0.004:
                m = RANGE.search(cyr(l[4]))
                if m and int(m.group(1)) == int(k) and 0 < int(m.group(2)) - int(k) <= 4:
                    for x in range(int(k) + 1, int(m.group(2)) + 1):
                        if str(x) not in paras:
                            alias[str(x)] = k
                break
    return alias


def toc_heads(paras, titles, lines):
    """Заголовки тем по оглавлению: на первой странице темы ищем её номер («1.4.») или название. → {ключ: (стр, y)}
    Тема начинается с середины страницы — верх этой страницы остаётся у предыдущей темы."""
    heads = {}
    for k, (a, b) in paras.items():
        ls = [l for l in lines.get(a, []) if 0.06 <= l[1] and l[3] <= 0.95]
        if re.fullmatch(r"\d{1,2}\.\d{1,2}|\d{1,2}", k) and "." in k:
            rx = re.compile(r"^\W*(?:§|тема|урок)?\s*" + re.escape(k) + r"\.?\s+\S", re.I)
            hit = next((l for l in ls if rx.match(cyr(l[4].strip()))), None)
            if hit:
                heads[k] = (a, round(hit[1], 4))
                continue
        t = re.sub(r"^\W*(?:(?:тема|урок|параграф|§|mavzu|dars)\s*)?\d{1,2}(?:\.\d{1,2})?\.?\s*", "", cyr(titles.get(k, "")), flags=re.I)
        key = squash(re.split(r"\.{3,}|…|\s\d{1,3}\s*$", t)[0])[:16]
        if len(key) < 5:
            continue
        # сначала крупные строки (заголовок темы набран крупно и бывает у самого верха — узбекский 10: «Renessans»
        # на y 0,054, а ниже в тексте «Renessans g‘oyalarining…» совпадал раньше заголовка)
        allp = lines.get(a, [])
        med_h = sorted(l[3] - l[1] for l in allp)[len(allp) // 2] if allp else 0
        big = sorted([l for l in allp if l[3] - l[1] >= 1.8 * med_h and 0.02 <= l[1] and l[3] <= 0.95 and len(squash(l[4])) >= 4],
                     key=lambda l: l[1])
        hit = next((l for l in big if squash(re.sub(r"^\W*(?:(?:тема|урок|§)\s*)?\d{1,2}(?:\.\d{1,2})?\.?\s*", "", cyr(l[4]), flags=re.I)).startswith(key)
                    or (len(squash(l[4])) >= 5 and key.startswith(squash(l[4])))), None)
        if hit:
            heads[k] = (a, round(hit[1], 4))
            continue
        for j, l in enumerate(ls):
            s = squash(re.sub(r"^\W*(?:(?:тема|урок|§)\s*)?\d{1,2}(?:\.\d{1,2})?\.?\s*", "", cyr(" ".join(x[4] for x in ls[j:j + 3])), flags=re.I))
            # начало названия; распознавание путает 1–2 буквы («БАНТРИИ»), а оглавление склеивает колонки — сравниваем начало нечётко
            if s.startswith(key) or (len(key) >= 8 and l[1] < 0.5 and SequenceMatcher(None, key[:10], s[:10]).ratio() >= 0.8):
                heads[k] = (a, round(l[1], 4))
                break
        else:
            # в оглавлении название перенесено, и осталась только его концовка («…империи») — ищем её внутри
            # заголовка в верхней части страницы (до 5 строк подряд), начало заголовка — первая из них
            if len(key) >= 6:
                for j, l in enumerate(ls):
                    if l[1] > 0.45:
                        break
                    if key in squash(cyr(" ".join(x[4] for x in ls[j:j + 5]))):
                        heads[k] = (a, round(l[1], 4))
                        break
    order = sorted(paras, key=lambda x: paras[x][0])
    for p, q in zip(order, order[1:]):
        if q in heads and heads[q][1] > 0.15 and paras[p][1] == paras[q][0] - 1:
            paras[p][1] = paras[q][0]
    return heads


# ---------- задания ----------
NUM = r"(\d{1,4}(?:\.\d{1,3})?)"  # 245 или 4.17
EXPLICIT = [
    re.compile(r"(?i)^(?:упражнение|упр\.?|задание|задача|mashq|topshiriq|exercise|task)\s*№?\s*" + NUM + r"(?![\d.]\d)"),
    re.compile(r"(?i)^" + NUM + r"\s*[-–]\s*(?:mashq|topshiriq|упражнение|задание)"),
    re.compile(r"^№\s*" + NUM + r"(?![\d.]\d)"),
]
# «2.2» в таблице — не «2.»; «73, После…» — распознавание прочитало точку как запятую (Усманов, 03.12)
BARE = re.compile(r"^(\d{1,3}\.\d{1,3}|\d{1,3})(?:\s*[.)](?!\d)\s*|,(?=\s+[А-ЯЁ][а-яё]{2})\s*|\s+)(?=\S)")


def next_num(a, b):
    """b идёт сразу за a: 5 → 6, 4.17 → 4.18 (или 4.17 → 5.1)"""
    pa, pb = [int(x) for x in a.split(".")], [int(x) for x in b.split(".")]
    if len(pa) != len(pb):
        return False
    if len(pa) == 1:
        return pb[0] == pa[0] + 1
    return (pb[0] == pa[0] and pb[1] == pa[1] + 1) or (pb[0] == pa[0] + 1 and pb[1] == 1)


def answers_start(lines):
    """Первая страница раздела ответов в конце книги («ОТВЕТЫ К УПРАЖНЕНИЯМ», «Javoblar») или 0."""
    return min([i for i, ls in lines.items() if i > len(lines) * 0.7 and any(
        l[1] < 0.25 and re.fullmatch(r"(?i)ответы(?:\s+к\s+.*)?|javoblar|answers", l[4].strip(" .:")) for l in ls)] or [0])


def split_merged(ls):
    """Скан: распознавание склеило строки двух колонок теста («15. Найдите значение выражения 18. Составьте…»,
    Усманов, стр. 121) — второе задание терялось, а первое резалось на всю ширину. Строку с номером в начале и ещё
    одним «N. Слово» во второй половине режем на две; x второй части — по доле знаков. → новый список строк"""
    out = []
    for l in ls:
        t = l[4]
        m = l[2] - l[0] > 0.55 and \
            next((m for m in re.finditer(r"(?<=\S)\s+[|!]?\s*(\d{1,3})\s*[.,]\s*[А-ЯЁA-Z][а-яёa-z]", t) if 0.3 <= m.start() / len(t) <= 0.8), None)
        if not m:
            out.append(l)
            continue
        xs = l[0] + (l[2] - l[0]) * (m.start(1) - 1) / len(t)
        piece = (xs, l[1], l[2], l[3], t[m.start():].strip(" |!"))
        SPLIT.add(piece[:2])
        out += [(l[0], l[1], xs - 0.01, l[3], t[:m.start()].rstrip()), piece]
    return out


SPLIT = set()  # (x, y) кусков склеенных строк — x у них прикидка, crop_tasks уточняет по картинке


def gap_x(im, y0, y1, est):
    """Начало второй колонки в полосе строки: правый край пустого вертикального промежутка (≥ 1,5% ширины; черта
    разделителя — тоже промежуток), ближайшего к прикидке est. Нет — est."""
    import numpy as np
    W, H = im.size
    ra = max(0.03, min(y0 - 0.04, 0.75))
    rule = col_rule(im, ra, ra + 0.2) or col_rule(im, max(0.03, y0 - 0.1), max(0.03, y0 - 0.1) + 0.2)  # черта между колонками теста — граница
    if rule:
        return rule + 0.004
    a, b = int(max(0.25, est - 0.15) * W), int(min(0.8, est + 0.12) * W)
    g = np.asarray(im.convert("L").crop((a, int(y0 * H), b, int(y1 * H)))) < 150
    ink = g.sum(axis=0) > 1
    rows = g.shape[0] or 1
    ink &= g.mean(axis=0) < 0.7  # вертикальная черта — не текст
    runs, r = [], None
    for k, v in enumerate(list(ink) + [True]):
        if not v and r is None:
            r = k
        elif v and r is not None:
            if k - r >= 0.015 * W and k < len(ink):
                runs.append((r, k))
            r = None
    if not runs:
        return est
    best = min(runs, key=lambda q: abs((a + q[1]) / W - est))
    return (a + best[1]) / W


def fill_gaps(seq, ls):
    """Скан: номер задания не распознался как задание («27. рт выражения» — слово испорчено, «32.» жирным крупно) —
    между 26 и 28 в той же колонке ищем строку, которая начинается с «27.» / «27,» у края номеров (Усманов, 03.12:
    задания 26+27, 31+32, 38+39 шли одной вырезкой)."""
    out = list(seq)
    for a, b in zip(seq, seq[1:]):
        if not (a[0].isdigit() and b[0].isdigit()) or abs(a[1] - b[1]) > 0.05 or not 2 <= int(b[0]) - int(a[0]) <= 4 or b[2] <= a[2]:
            continue
        lo = a[2]
        for n in range(int(a[0]) + 1, int(b[0])):
            hit = sorted((l for l in ls if lo + 0.008 < l[1] < b[2] - 0.008 and min(abs(l[0] - a[1]), abs(l[0] - b[1])) < 0.045
                          and re.match(r"^(?:\d\s+)?[^0-9A-Za-zА-Яа-яЁё]{0,3}" + str(n) + r"(?:\s*[.,:;](?:\s*[^\s\d)]|$)|\s+[А-ЯЁA-Z][а-яёa-z]{2})", l[4].strip())), key=lambda l: l[1])
            if hit:
                out.append((str(n), hit[0][0], hit[0][1]))
                lo = hit[0][1]
    # и после последнего номера колонки: «54.» найдено, а «55.», «56.» ниже крупным шрифтом — нет (стр. 355)
    for col in (False, True):
        mine = [it for it in out if (it[1] >= 0.45) == col and it[0].isdigit()]
        if not mine:
            continue
        a = max(mine, key=lambda it: it[2])
        n, y = int(a[0]) + 1, a[2]
        while True:
            hit = sorted((l for l in ls if l[1] > y + 0.008 and abs(l[0] - a[1]) < 0.045
                          and re.match(r"^[^0-9A-Za-zА-Яа-яЁё]{0,3}" + str(n) + r"\s*[.,:;]\s*[А-ЯЁA-Z][а-яёa-z]", l[4].strip())),
                         key=lambda l: l[1])
            if not hit:
                break
            out.append((str(n), hit[0][0], hit[0][1]))
            n, y = n + 1, hit[0][1]
    out.sort(key=lambda it: (it[1] >= 0.45, it[2]))
    return out


def find_tasks(lines):
    """Начала заданий на страницах: {страница: [(номер, x0, y0)]}."""
    explicit, bare, boxed = {}, {}, {}
    scanned = len(OCR_PAGES & set(lines)) >= 0.8 * max(1, len(lines))
    if scanned:  # скан: склеенные строки двух колонок — на две
        for i in list(lines):  # (те же строки потом берёт crop_tasks)
            lines[i] = split_merged(lines[i])
    for i, ls in lines.items():
        for x0, y0, x1, y1, t in ls:
            t = t.strip()
            if scanned:  # крапинки и черта перед номером («’| 73.Решите…», Усманов, стр. 178)
                t = re.sub(r"^[’'`‘|!_.,:;\-—]{1,3}\s*(?=\d{1,3}\s*[.,]\s*[А-ЯЁA-Z])", "", t)
            # номер в цветном квадрате отдельным куском, правее — короткое указание (узбекский 10: «1  O‘qing.»,
            # «3  O‘ylang va toping. Yozing.»); строка таблицы «1  Alloma  Fikr yurituvchi…» не такая — нет точки в конце
            if re.fullmatch(r"\d{1,2}", t) and x1 - x0 < 0.03:
                cy = (y0 + y1) / 2
                right = [m for m in ls if abs((m[1] + m[3]) / 2 - cy) < 0.008 and 0.005 < m[0] - x1 < 0.08]
                if len(right) == 1 and re.match(r"^[A-ZА-ЯЁ]", right[0][4].strip()) and re.search(r"[.!?:]$", right[0][4].strip()) \
                        and len(right[0][4]) <= 80 and not any(abs((m[1] + m[3]) / 2 - cy) < 0.008 and m[0] > right[0][2] + 0.01 for m in ls):
                    boxed.setdefault(i, []).append((t, x0, y0))
                    continue
            # «…the words in / Exercise 1 or its opposite.» — ссылка, перенесённая на новую строку, а не заголовок упражнения
            above = [m for m in ls if m[1] < y0 - 0.006 and -0.006 < y0 - m[3] < 0.012 and abs(m[0] - x0) < 0.06 and m[2] - m[0] > 0.25]  # строка того же абзаца
            ref = bool(above) and bool(re.search(r"(?i)(?:^|\s)(?:in|to|from|at|of|the|for|with|и|в|из|к|на|по|упр\.?)\s*$", above[-1][4].strip()))
            for rx in EXPLICIT:
                m = rx.match(t)
                if m and ref:
                    break
                if m:
                    explicit.setdefault(i, []).append((m.group(1), x0, y0))
                    break
            else:
                m = BARE.match(t)
                if not m and re.fullmatch(r"\d{1,3}\.", t):
                    # «5.» отдельным куском, правее — формула (текстовый слой алгебры); в таблице правее — текст строки
                    cy = (y0 + y1) / 2
                    row = [l for l in ls if abs((l[1] + l[3]) / 2 - cy) < 0.008 and l[0] > x1]
                    if row and not any(BODY.search(l[4]) for l in row):
                        m = re.fullmatch(r"(\d{1,3})\.", t)
                if m and re.fullmatch(r"0+(?:\.\d+)?", m.group(1)):
                    m = None  # «0 решим…» — кусок формулы, а не номер
                # «5 класс», «12 лет» без точки — не задание; без точки берём только номера вида 4.17
                # «4 Read the descriptions…» (английский: номер упражнения без точки, дальше слово с большой буквы)
                if m and ("." in m.group(1) or re.match(r"^\d{1,3}\s*[.)]", t) or re.match(r"^\d{1,3},\s+[А-ЯЁ][а-яё]{2}", t)
                          or re.match(r"^\d{1,2}\s+[A-Z][a-z]{2,}", t)):
                    bare.setdefault(i, []).append((m.group(1), x0, y0, bool(re.match(r"^\d{1,3}\s*\)", t)),
                                                   bool(re.match(r"^\d{1,2}\s+[A-Z][a-z]{2,}", t))))
    # оглавление и указатели («16. Архаизмы ..... 187») — не задания
    def listing_page(ls):  # строк «название … номер страницы» много и это большая часть страницы (не таблица с цифрами)
        k = sum(1 for l in ls if re.search(r"[A-Za-zА-Яа-яЁё]{3}.*[\s.…]\d{1,3}\s*$", l[4].strip()) and l[2] > 0.6)
        return k >= 8 and k >= 0.4 * len(ls)
    listing = {i for i, ls in lines.items() if listing_page(ls)}
    # страницы ответов («ОТВЕТЫ», «Javoblar»): «Упражнение 8. 1. 16 J; 2. …» — не задания. Ответы идут до конца книги
    ans = answers_start(lines)
    if ans:
        listing |= {i for i in lines if i >= ans}
    explicit = {i: v for i, v in explicit.items() if i not in listing}
    bare = {i: v for i, v in bare.items() if i not in listing}
    # номера в квадратах идут по порядку внутри темы (1, 2 | 3, 4, 5 на следующей странице); одиночный — если рядом есть соседний номер
    nums = {(i, int(n)) for i, v in boxed.items() for n, *_ in v}
    boxed = {i: [b for b in v if any((j, int(b[0]) + d) in nums for j in (i - 1, i, i + 1) for d in (-1, 1))]
             for i, v in boxed.items() if i not in listing}
    boxed = {i: sorted(v, key=lambda b: b[2]) for i, v in boxed.items() if v}
    if sum(len(v) for v in boxed.values()) >= 10:
        bare = {i: v for i, v in bare.items() if i not in boxed}  # «1. Daho deganda…» под заданием 2 — пункты, а не задания
    total = sum(len(v) for v in explicit.values())
    # настоящие «Задача 1, 2, 3…» идут по порядку; ссылки «Exercise 3 …» в тексте — вразнобой
    flat = [n for i in sorted(explicit) for n, *_ in explicit[i]]
    in_order = sum(1 for a, b in zip(flat, flat[1:]) if next_num(a, b))
    if total >= 10 and in_order >= 0.4 * (len(flat) - 1):
        return explicit
    if total >= 10:  # это ссылки — не задания
        explicit = {}
    # «5.» в начале строки — только у левого края колонки и по порядку (чтобы не ловить пункты внутри задания)
    out = {}
    scan = len(OCR_PAGES & set(lines)) >= 0.8 * max(1, len(lines))  # книга-скан целиком (Усманов)
    for i, items in bare.items():
        # «3. Укажите строку…» и под ним «1) хорошо, плохо; 2) …» — «1)» это варианты ответа, а не задания
        if any(not it[3] for it in items):
            items = [it for it in items if not it[3]]
        paren = any(it[3] for it in items)  # остались только «1)» — это пункты (русский 10: предложения упражнения)
        nodot = {(it[1], it[2]) for it in items if len(it) > 4 and it[4]}  # «4 Read» — номер без точки
        items = [it[:3] for it in items]
        lefts = [l[0] for l in lines[i]]
        # край колонки на скане — самый левый x, с которого начинаются хотя бы 2 строки (одиночный мусор скана левее не в счёт;
        # Усманов: обрывок на 0,531 сдвигал край, и «74.» на 0,563 не считался заданием)
        firm = [x for x in lefts if sum(1 for y in lefts if abs(y - x) < 0.008) >= 2] if scan and len(lefts) > 6 else lefts
        col_lefts = [min([x for x in firm if x < 0.45] or [x for x in lefts if x < 0.45] or [1]),
                     min([x for x in firm if x >= 0.45] or [x for x in lefts if x >= 0.45] or [1])]
        # правая колонка начинается чуть левее середины (алгебра 10: упражнения на x 0,438) — край колонки там,
        # где с одной x начинаются хотя бы 3 строки
        edge = [x for x in lefts if 0.38 <= x < 0.45 and sum(1 for y in lefts if abs(y - x) < 0.006) >= 3]
        if edge:
            col_lefts.append(min(edge))
        # или номер крупнее обычной строки (английский 10: «1 Look», «4 Read» — номер упражнения жирный и высокий)
        import statistics
        med_h = statistics.median([l[3] - l[1] for l in lines[i]] or [0.02])
        tall = {(round(l[0], 4), round(l[1], 4)) for l in lines[i] if l[3] - l[1] >= 1.5 * med_h}
        # «красная строка»: номер с отступом 0,03–0,05, а продолжение задачи — от края колонки (физика 10: «1. Уравнение колебаний…»)
        def red_line(it):
            nxt = [l for l in lines[i] if 0.005 < l[1] - it[2] < 0.03 and abs(l[0] - it[1]) < 0.2]
            return any(0.02 < it[1] - c < 0.05 for c in col_lefts) and any(abs(l[0] - c) < 0.01 for l in nxt for c in col_lefts)
        good = [it for it in items if any(abs(it[1] - c) < 0.03 for c in col_lefts) or (round(it[1], 4), round(it[2], 4)) in tall or red_line(it)
                or (it[1], it[2]) in SPLIT]
        # английский 10: упражнения «1 Read» — крупным номером, а пункты внутри «1 Have you got…» — обычным;
        # если на странице есть крупные номера без точки, обычные номера без точки — пункты, а не упражнения
        if any((it[1], it[2]) in nodot and (round(it[1], 4), round(it[2], 4)) in tall for it in good):
            good = [it for it in good if (it[1], it[2]) not in nodot or (round(it[1], 4), round(it[2], 4)) in tall]
        # номер идёт подряд с соседом хотя бы в одном порядке чтения: как в тексте страницы, по строкам (две колонки
        # упражнений алгебры: 9 слева, 10 справа, 11 слева…) или по колонкам. «Любой соседний номер на странице»
        # не годится: в русском 10 предложения «1.», «3.» разных упражнений давали +120 ложных заданий
        # скан: номер между ними мог не распознаться («45.», «47.», а «46.» — нет) — через один тоже подряд, если в одну колонку
        def nn(a, b):
            return next_num(a[0], b[0]) or (scan and a[0].isdigit() and b[0].isdigit() and int(a[0]) >= 5 and 2 <= int(b[0]) - int(a[0]) <= 3 and abs(a[1] - b[1]) < 0.04)

        def adjacent(order):
            return {id(it) for j, it in enumerate(order)
                    if (j > 0 and nn(order[j - 1], it)) or (j + 1 < len(order) and nn(it, order[j + 1]))}
        xs, col_of_x = sorted({round(it[1], 3) for it in good}), {}
        for k, x in enumerate(xs):  # колонки номеров: x рядом (≤ 0,05) — одна колонка (русский 10: три колонки вопросов)
            col_of_x[x] = col_of_x[xs[k - 1]] + (x - xs[k - 1] > 0.05) if k else 0
        ok_ids = adjacent(good)
        if not paren:  # другие порядки чтения — только для «5.», «4.17», а не для пунктов «1)»
            ok_ids |= adjacent(sorted(good, key=lambda it: (round(it[2], 2), it[1]))) \
                | adjacent(sorted(good, key=lambda it: (col_of_x[round(it[1], 3)], it[2])))
        seq = [it for it in good if id(it) in ok_ids]
        seq.sort(key=lambda it: (it[1] >= 0.45, it[2]))  # порядок чтения: левая колонка, потом правая
        if scan:
            seq = fill_gaps(seq, lines[i])
        if len(seq) >= 2 or (len(seq) == 1 and explicit.get(i)):
            out[i] = seq
    for i, v in explicit.items():
        out.setdefault(i, []).extend(v)
    if sum(len(v) for v in boxed.values()) >= 10:
        for i, v in boxed.items():
            out[i] = v + [e for e in explicit.get(i, [])]
    return out


def detect_icons(img, ls):
    """Значки заданий (цветные квадраты с картинкой внутри, справа от них — текст задания).
    → [(x0, y0, x1, y1, цвет, подпись-форма)] в долях страницы."""
    import numpy as np
    from PIL import Image
    from scipy import ndimage
    im = Image.open(img).convert("RGB")
    W0, H0 = im.size
    k = 800 / W0
    a = np.asarray(im.resize((800, int(H0 * k))), dtype=np.int16)
    H, W = a.shape[:2]
    mask = a.min(axis=2) < 215
    lab, n = ndimage.label(mask, structure=np.ones((3, 3)))
    out = []
    for i, sl in enumerate(ndimage.find_objects(lab), start=1):
        if sl is None:
            continue
        h, w = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
        if not (0.04 * W <= w <= 0.11 * W and 0.75 <= w / h <= 1.33):
            continue
        comp = lab[sl] == i
        fill = comp.mean()
        if not 0.45 <= fill <= 0.97:
            continue
        px = a[sl][comp]
        med = np.median(px, axis=0)
        # не сплошной цвет — картинка, а не значок (русский 10: в оранжевом значке бледная голова — 73% одного цвета)
        if (np.abs(px - med).sum(axis=1) < 60).mean() < 0.7:
            continue
        x0, y0, x1, y1 = sl[1].start / W, sl[0].start / H, sl[1].stop / W, sl[0].stop / H
        # справа от значка должен начинаться текст задания
        if not any(x1 - 0.005 <= l[0] <= x1 + 0.09 and y0 - 0.02 <= l[1] <= y1 for l in ls):
            continue
        inner = ~comp  # белая картинка внутри значка
        sig = np.asarray(Image.fromarray((inner * 255).astype("uint8")).resize((10, 10), Image.BILINEAR)) > 127
        out.append((x0, y0, x1, y1, tuple(int(c) for c in med), sig))
    return out


def prefer_icons(numbered, icons):
    """Задания в книге — по значкам, а не по номерам: значков больше, или (русский 10) номера «1.», «2.» стоят
    под значками — это предложения внутри упражнений, а сами упражнения отмечены значками. В химии значки —
    украшения в шапке страницы, номера под ними почти не стоят. → True/False"""
    n_ic = sum(len(v) for v in icons.values())
    n_num = sum(len(v) for v in numbered.values())
    if n_ic > max(20, n_num):
        return True
    under = sum(1 for p, v in numbered.items() for it in v
                if any(ic[2] < it[2] and abs(ic[1] - it[1]) < 0.25 for ic in icons.get(p, [])))
    return n_ic >= 50 and under >= 0.3 * n_num


def icon_tasks(pages, lines):
    """Задания по значкам: {страница: [(порядковый номер на странице, x0, y0, тип)]}, типы: [(образец, страница)]."""
    found = {}
    with ThreadPoolExecutor(CPU) as ex:
        res = list(ex.map(lambda i: detect_icons(pages[i - 1], lines.get(i, [])), range(1, len(pages) + 1)))
    types = []  # (цвет, форма, страница, рамка, сколько)
    for i, icons in enumerate(res, start=1):
        if not icons:
            continue
        cols = two_columns(lines.get(i, []))
        icons.sort(key=lambda c: ((c[0] >= 0.45) if cols else 0, c[1]))
        items = []
        for j, (x0, y0, x1, y1, color, sig) in enumerate(icons, start=1):
            # самый похожий вид (цвет + рисунок внутри), а не первый подходящий: «дом» и «перо» одного цвета
            best, t = None, None
            for ti, ty in enumerate(types):
                dc = sum(abs(a - b) for a, b in zip(ty[0], color))
                ds = int((ty[1] != sig).sum())
                if dc < 60 and ds <= 16:
                    score = dc / 60 + ds / 16
                    if best is None or score < best:
                        best, t = score, ti
            if t is None:
                types.append([color, sig, i, (x0, y0, x1, y1), 0])
                t = len(types) - 1
            types[t][4] += 1
            items.append((j, x0, y0, t))
        found[i] = items
    # редкие «значки» (1–2 раза на книгу) — скорее всего не значки заданий
    keep = {t for t, ty in enumerate(types) if ty[4] >= 3}
    remap = {t: n for n, t in enumerate(sorted(keep))}
    out = {}
    for i, items in found.items():
        good = [(x0, y0, remap[t]) for _, x0, y0, t in items if t in keep]
        if good:
            out[i] = [(j, x0, y0, t) for j, (x0, y0, t) in enumerate(good, start=1)]
    samples = [(types[t][2], types[t][3], types[t][4]) for t in sorted(keep)]
    log("значков заданий:", sum(len(v) for v in out.values()), "видов:", len(samples), [s[2] for s in samples])
    return out, samples


def two_columns(ls):
    left = [l for l in ls if l[0] < 0.4 and l[2] < 0.55]
    right = [l for l in ls if l[0] > 0.45]
    return len(left) >= 5 and len(right) >= 5


SECTION = re.compile(r"(?i)^(?:работа|опыт|лабораторная\s+работа|практическая\s+работа|практическое\s+занятие)\s*№?\s*\d+\s*[.:]")


def side_bounds(ls, col, x0, top, bottom, y0=None):
    """Соседняя колонка рядом с заданием (3 колонки, или «две колонки» не распознались) — ширину режем по ней.
    Колонка — это строки правее (или левее) задания, которые идут и выше или ниже него: варианты ответа
    в две колонки внутри самого задания так не режутся."""
    a, b = col
    inside = lambda l: top + 0.003 < (l[1] + l[3]) / 2 < bottom - 0.003  # noqa: E731
    outside = lambda l: (l[3] < top - 0.01 or l[1] > bottom + 0.01) and l[1] > 0.05 and l[3] < 0.95  # noqa: E731
    def runs_on(x, right):  # строки этой колонки есть и вне задания, а внутри задания между колонками — пустой промежуток
        if sum(1 for l in ls if outside(l) and abs((l[0] if right else l[2]) - x) < 0.02) < 2:
            return False
        if any(inside(l) and l[0] < x - 0.01 and l[2] > x + 0.01 for l in ls):
            return False  # какая-то строка задания проходит через эту границу — это не промежуток между колонками
        rows = [l for l in ls if inside(l) and abs((l[0] if right else l[2]) - x) < 0.01]
        # слово той же строки вплотную (текстовый слой режет строку на куски) — это не колонка;
        # у большинства строк, а не у одной (в узкой колонке длинная строка тоже подходит к соседней почти вплотную)
        glued = 0
        for r in rows:
            cy = (r[1] + r[3]) / 2
            glued += any(l is not r and abs((l[1] + l[3]) / 2 - cy) < 0.006
                         and (0 <= x - l[2] < 0.025 if right else 0 <= l[0] - x < 0.025) for l in ls)
        return len(rows) >= 2 and glued * 2 < len(rows)
    own = [l for l in ls if abs(l[1] - (top if y0 is None else y0)) < 0.01 and abs(l[0] - x0) < 0.03]  # строка самого задания — граница не может её резать
    rights = sorted({round(l[0], 3) for l in ls if inside(l) and l[0] > x0 + 0.15 and a < l[0] < b
                     and not any(o[0] < l[0] - 0.01 < o[2] for o in own)})
    for x in rights:
        if runs_on(x, True):
            b = min(b, x - 0.008)
            break
    lefts = sorted({round(l[2], 3) for l in ls if inside(l) and l[2] < x0 - 0.02 and l[2] > a}, reverse=True)
    for x in lefts:
        if runs_on(x, False):
            a = max(a, x + 0.008)
            break
    return (a, b) if b - a > 0.15 else col


def icon_left(im, x0, x1, y):
    """Цветной значок слева от строки (квадрат упражнения): заметная доля насыщенных пикселей в полосе."""
    if x1 - x0 < 0.03:
        return False
    W, H = im.size
    box = (int(x0 * W), int(max(0, y - 0.005) * H), int(x1 * W), int(min(1, y + 0.035) * H))
    hsv = im.crop(box).convert("RGB").resize((40, 20)).convert("HSV")
    sat = [p[1] > 90 and p[2] > 60 for p in hsv.getdata()]
    return sum(sat) / len(sat) > 0.15


OCR_PAGES = set()  # страницы, строки которых взяты из распознавания (там колонки бывают склеены в одну строку)


def pixel_side(im, col, x0, top, bottom):
    """То же, что side_bounds, но по картинке: распознавание иногда склеивает две колонки в одну строку
    (русский язык 10: вопросы в серой рамке в две колонки). Ищем справа от начала задания пустой вертикальный
    промежуток (≥ 2,5% ширины), который идёт и выше или ниже задания, а за ним — текст. → (x_от, x_до)"""
    import numpy as np
    W, H = im.size
    k = 600 / W
    g = np.asarray(im.convert("L").resize((600, max(1, int(H * k))))) < 150
    h = g.shape[0]
    r0, r1 = int(top * h), max(int(top * h) + 1, int(bottom * h))
    a, b = int(col[0] * 600), int(col[1] * 600)
    band = g[r0:r1, a:b]
    if band.size == 0:
        return col
    ink = band.mean(axis=0) > 0.003
    start = int((x0 + 0.12) * 600) - a
    run = 0
    for c in range(max(0, start), len(ink)):
        if not ink[c]:
            run += 1
            continue
        if run >= 15:  # пустой промежуток кончился, дальше текст
            gl, gr = a + c - run, a + c
            ok = False
            for y0, y1 in ((max(0, r0 - int(0.08 * h)), r0), (r1, min(h, r1 + int(0.08 * h)))):
                if y1 - y0 < 5:
                    continue
                gap = g[y0:y1, gl + 2:gr - 2].mean() < 0.003
                txt = g[y0:y1, gr:min(600, gr + 30)].mean() > 0.01
                ok = ok or (gap and txt)
            if ok:
                return (col[0], (gl + 3) / 600)
        run = 0
    return col


def crop_tasks(pages, lines, tasks):
    """Вырезает каждое задание (от его начала до следующего в той же колонке). → [(страница, номер, файл)]"""
    from PIL import Image
    scan = len(OCR_PAGES & set(lines)) >= 0.8 * max(1, len(lines))  # книга-скан целиком (Усманов)
    os.makedirs(f"{WORK}/t", exist_ok=True)
    out = []
    for i, items in sorted(tasks.items()):
        im = Image.open(pages[i - 1])
        W, H = im.size
        ls = lines[i]
        if scan and any(l[:2] in SPLIT for l in ls):  # кусок склеенной строки: x — по пустому промежутку на картинке
            fix = {}
            for l in ls:
                if l[:2] in SPLIT:
                    fix[l[:2]] = gap_x(im, l[1], min(l[3], l[1] + 0.03), l[0])
            ls = lines[i] = [(fix[l[:2]],) + tuple(l[1:]) if l[:2] in fix else l for l in ls]
            items = [(it[0], fix.get((it[1], it[2]), it[1])) + tuple(it[2:]) for it in items]
        cols = two_columns(ls)
        split = min([l[0] for l in ls if l[0] > 0.45] or [0.5]) - 0.008
        # правая колонка упражнений чуть левее середины (алгебра 10: x 0,438) — граница по её краю
        lefts = [l[0] for l in ls]
        edge = [x for x in lefts if 0.38 <= x < 0.45 and sum(1 for y in lefts if abs(y - x) < 0.006) >= 3]
        if edge and cols:
            split = min(split, min(edge) - 0.008)
        page_split = split
        heads = block_heads(ls)  # «Обсудите и сделайте выводы», «Вопросы…» — задача на них заканчивается
        # упражнение-формула (алгебра 10: «3. (21/6)^(29x²−8x) = …»): номер посередине формулы, степени и дроби
        # выше и ниже его строки — граница между упражнениями по пустой полосе между ними, а не по строке номера
        ftop, gtop = {}, {}
        for it in items:
            row = [l for l in ls if abs((l[1] + l[3]) / 2 - (it[2] + 0.009)) < 0.012 and it[1] - 0.01 <= l[0] < it[1] + 0.4]
            if not row or any(BODY.search(l[4]) for l in row):
                continue
            above = [t[2] for t in items if t is not it and abs(t[1] - it[1]) < 0.05 and t[2] < it[2] - 0.005]
            lo = max(above) + 0.02 if above else it[2] - 0.035
            lo, hi = max(lo, it[2] - 0.06), it[2] + 0.002
            if hi - lo > 0.004:
                ftop[id(it)] = blank_gap(im, lo, hi)
        if scan:  # рамка строки у скана выше настоящих букв на полстроки и больше (Усманов, стр. 108: «29.» по рамке
            # начиналось на строке пунктов задания 28) — верх задания по самим цифрам номера
            # (и вместо «упражнения-формулы»: у скана строка мусора распознавания рядом с номером — не формула; степени и
            # числители выше строки номера потом добирает ink_up)
            for it in items:
                nxt = min([t[2] for t in items if abs(t[1] - it[1]) < 0.05 and t[2] > it[2] + 0.005] + [it[2] + 0.06])
                g = num_glyph_top(im, it[2], min(it[2] + 0.06, nxt - 0.004), it[1])
                if g is not None:
                    c = (max(0.0, it[1] - 0.02), min(1.0, it[1] + 0.4))
                    gtop[id(it)] = (g, blank_above(im, g - 0.002, c, g - 0.012))
                    # числитель дроби над строкой номера («3. Вычислите: ∛−16+…/∛−250», стр. 152) — тоже это задание:
                    # конец прошлого — над ним
                    # (только вплотную: знаменатель прошлого задания отделён промежутком — стр. 213, 288, 291)
                    ftop[id(it)] = ink_up(im, gtop[id(it)][1], c, it[1], it[1] + 0.45, gap=0.003)
        for it in items:
            n, x0, y0 = it[0], it[1], it[2]
            typ = it[3] if len(it) > 3 else None
            # колонка — только если строка самой задачи не пересекает середину (рядом может быть просто рисунок с подписями)
            # строка самой задачи — и номер, и текст правее на той же строке (узбекский 10: номер в квадрате отдельно,
            # «Savollarga javob bering…» правее — иначе задание резалось по левой колонке посреди строки)
            own = [l for l in ls if abs(l[1] - y0) < 0.01 and x0 - 0.03 < l[0] < x0 + 0.1]
            # и строки самого задания до следующего (любой колонки): строка через середину («Kalla – ________» в
            # узбекском 10) — страница не в две колонки, просто таблица ниже дала «вторую колонку»
            nxt_any = min([t[2] for t in items if t[2] > y0 + 0.005] + [0.93])
            span = [l for l in ls if y0 - 0.002 <= l[1] < nxt_any and (l[0] < split) == (x0 < split)]
            in_col = cols and not any(l[0] < split - 0.03 and l[2] > split + 0.03 for l in own + span)
            split = page_split
            if scan:  # тест в две колонки с чертой между ними: распознавание склеивает строки колонок — делим по черте
                # (черта длинная — на 20% страницы; скобки систем «{», стоящие друг под другом, — короче)
                ra = max(0.03, min(y0 + 0.005, 0.75))
                rule = col_rule(im, ra, ra + 0.2) or col_rule(im, max(0.03, y0 - 0.1), max(0.03, y0 - 0.1) + 0.2)
                if rule and x0 - 0.01 <= rule < x0 + 0.03:  # рамка строки начинается с самой черты («_| 21.») — номер правее
                    x0 = rule + 0.006
                if not (rule and abs(rule - x0) > 0.005):
                    rule = None
                if rule:
                    in_col, split = True, rule + (0.004 if x0 > rule else -0.004)
            # номер чуть левее середины, а сама строка — в правой колонке (геометрия 10, стр. 100: «13.3.» на x 0,425,
            # слева — рисунок с подписями): колонка правая, иначе вырезался рисунок слева
            right_side = x0 >= 0.45 or x0 >= split - 0.01 or (x0 > split - 0.05 and max([l[2] for l in own] or [0]) > split + 0.15)
            thr = min(0.45, split - 0.05)
            col = ((min(split, x0 - 0.01), 1.0) if right_side else (0.0, split)) if in_col else (0.0, 1.0)
            if scan and rule and right_side:
                col = (rule + 0.006, 1.0)  # правее черты — без неё и без хвостов левой колонки
            side = lambda x: (not in_col) or ((x >= thr) == right_side)  # noqa: E731
            col_ls = [l for l in ls if side(l[0])]
            # задание другой колонки, строка которого идёт через всю ширину (алгебра 10, стр. 103: «30. Найдите сумму…»
            # под колонками) — тоже конец этого задания
            wide = [t for t in items if not side(t[1]) and t[2] > y0 + 0.005 and any(
                abs(l[1] - t[2]) < 0.01 and abs(l[0] - t[1]) < 0.03 and l[0] < split - 0.03 and l[2] > split + 0.03 for l in ls)]
            same = [t for t in items if side(t[1]) and t[2] > y0 + 0.005] + wide
            stops = [ftop.get(id(t), t[2]) for t in same] + [h[0] for h in heads if h[0] > y0 + 0.01 and side(h[3])] \
                + [l[1] for l in col_ls if l[1] > y0 + 0.01 and SECTION.match(l[4].strip())] \
                + [l[1] for l in ls if l[1] > y0 + 0.01 and l[2] > col[0] and l[0] < col[1] and any(rx.match(cyr(l[4].strip())) for rx in PARA_START)] \
                + [l[1] for l in col_ls if l[1] > y0 + 0.01 and re.match(r"[^.:]{4,50}[.:]", l[4].strip())  # «Обсудите и сделайте выводы. Обмен…» в одной строке
                   and block_kind(re.match(r"([^.:]{4,50})[.:]", l[4].strip()).group(1))[0]] \
                + [l[1] for l in ls if l[1] > y0 + 0.02 and len(l[4]) <= 45 and min(l[2], col[1]) - max(l[0], col[0]) > 0.05  # заголовок ЗАГЛАВНЫМИ («СТОРОНЫ ОБЯЗАТЕЛЬСТВ») — новый раздел
                   and re.match(r"^[^0-9A-Za-zА-Яа-яЁё]{0,2}[A-Za-zА-Яа-яЁё]", l[4].strip())  # не мусор формул скана «1) V0.0; BE 2 DENT:»
                   and len(re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4])) >= 6 and re.sub(r"[^A-Za-zА-Яа-яЁё]", "", l[4]).isupper()]
            # упражнение со значком (русский язык 10: цветной квадрат слева, текст правее) — новое задание
            stops += [l[1] for l in col_ls if y0 + 0.01 < l[1] < (min(stops) if stops else 0.93) and l[0] > x0 + 0.1
                      and icon_left(im, max(col[0], x0 - 0.03), l[0] - 0.01, l[1])]
            stop = min(stops) if stops else 0.93
            # конец задания — где кончается его сплошной текст (не тянуть до низа страницы с картинками)
            last = max([l[3] for l in col_ls if abs(l[1] - y0) < 0.006] or [y0 + 0.02])
            for l in sorted([l for l in col_ls if y0 + 0.004 < l[1] < stop - 0.003 and l[3] < 0.93], key=lambda l: l[1]):
                if l[1] - last > 0.035 or l[0] < x0 - 0.06:  # разрыв или строка заметно левее номера (не красная строка) — конец
                    break
                last = max(last, l[3])
            nxt = min([l[1] for l in col_ls if l[1] > last - 0.002 and l[1] >= y0 + 0.004] + [stop, 0.95])
            y_end = min(snap_row(im, min((last + nxt) / 2, last + 0.006), *col, lo=last, hi=min(nxt, last + 0.012)),
                        stop if stops else 1.0)  # начало следующей задачи / раздела — жёсткий предел
            if stops and y_end >= stop - 0.001 and last > stop:
                # рамки строк с индексами налезают друг на друга (геометрия 10: последняя строка «14.23» кончается
                # на 0,660, а «14.24» начинается с 0,651) — режем по настоящему промежутку около начала следующей
                y_end = snap_row(im, stop, *col, lo=stop - 0.006, hi=stop + 0.008)
            # скан: формулы распознавание часто не видит (строк нет) — задание обрывалось на тексте «1. Решите…», а
            # пункты с формулами под ним терялись (Усманов, 03.12: 70-6, 221-8, 468-1…). Продолжаем по пикселям: пока
            # под заданием чернила без большого пустого промежутка (< 2% страницы) — это ещё оно, до следующего задания
            if scan and not (stops and y_end >= stop - 0.002):
                # предел — пустая строка пикселей над следующим заданием (его буквы выше рамки распознавания)
                lim = blank_above(im, min(stop, 0.975), col, y_end) if stops else 0.975  # номер страницы ниже — уберёт fit_box
                y_end = ink_down(im, y_end, col, lim, x0)
            # уперлись в начало следующего задания: рамка его строки у скана ниже настоящих букв (Усманов: верх «60.»
            # на 15 пикселей выше, чем говорит распознавание) — поднимаемся до ближайшей пустой строки пикселей
            if stops and y_end >= stop - 0.002:
                mine = [l for l in col_ls if y0 - 0.002 <= l[1] < stop - 0.003]
                low = max(mine, key=lambda l: l[1]) if mine else None  # своя последняя строка: выше её середины не поднимаемся
                y_end = blank_above(im, y_end, col, max(y0 + 0.015, low[1] + 0.7 * (low[3] - low[1]) if low else 0))
            # пункты a) b) | c) d) идут через обе колонки (алгебра 10: «2. Решите уравнения.» и под ним a)…l) сеткой),
            # а в другой колонке рядом нет своих заданий — задание на всю ширину
            # (скан задачника: так же пункты «2)», «5)» — Усманов, 03.12)
            if in_col and any(not side(l[0]) and y0 - 0.005 < l[1] < y_end and re.match(r"^[a-zа-яё]\s*\)" if not scan else r"^\W{0,2}(?:[a-zа-яё]|\d{1,2})\s?\)", l[4].strip()) for l in ls) \
                    and not any(not side(t[1]) and (y0 - (0.15 if scan else 0.01)) < t[2] < y_end for t in items) \
                    and not (scan and (v_rule(im, split - 0.1, split + 0.06, y0, y_end) or any(
                        not side(l[0]) and y0 - 0.05 <= l[1] < y_end and re.search(r"(?<!\d)\d{1,3}\s*[.,]\s*[А-ЯЁ][а-яё]{2}", l[4][:12]) for l in ls))):
                col, grid = (0.0, 1.0), True
            else:
                grid = False
            lo, hi = gap_span(col_ls, y0)
            lo = max(lo, y0 - 0.025)  # над заданием картинка без строк — верх не уходит в неё (узбекский 10, стр. 131)
            if id(it) in ftop:
                lo = hi = ftop[id(it)]  # упражнение-формула: верх — пустая полоса над ним (со степенями и дробями)
            # строки другой колонки, которые заходят в эту (таблица задания 13.5 на всю ширину над «13.6» справа) —
            # верх не выше их низа
            over = [l[3] for l in ls if not side(l[0]) and l[2] > col[0] + 0.02 and l[3] <= y0 + 0.002 and l[1] < y0 - 0.006]
            if over and max(over) > lo:
                lo = min(max(over), hi)
            top = snap_row(im, (lo + hi) / 2, *col, lo=lo, hi=hi)
            if scan:  # числитель дроби выше строки номера («1. Вычислите: дробь») — распознавание его не видит
                own_line = [l for l in ls if abs(l[1] - y0) < 0.012 and l[0] < x0 + 0.05]
                up = ink_up(im, top, col, x0, max([l[2] for l in own_line] or [col[1]]))
                # но не заголовок над заданием («Повторение №3», «65-§. …»)
                hd = [l for l in ls if up - 0.01 <= l[3] <= y0 + 0.006 and l[1] < y0 - 0.004 and any(rx.match(cyr(l[4].strip())) for rx in PARA_START)]
                for h in list(hd):  # вторая строка заголовка темы («…тригонометрических функций») — тоже заголовок
                    nx = [l for l in ls if l is not h and -0.012 <= l[1] - h[3] < 0.012 and l[1] > h[1] + 0.008 and l[1] < y0 - 0.004 and l[0] > col[0] + 0.1 and not re.match(r"^\W{0,2}\d", l[4].strip())]
                    hd += nx[:1]
                hd = [l[3] for l in hd]
                cand = max(hd) + 0.002 if hd else None  # низ заголовка; если его рамка налезает на цифры номера — верх по цифрам
                gb = gtop.get(id(it), (1.0, cand))
                top = max(up, cand if cand <= gb[0] else gb[1]) if hd else up
            # справа от «промежутка» — пункты «2)», «5)» того же задания (сеткой), а не другая колонка (Усманов, 03.12)
            # или (скан, задания с номерами) правее нет ни одного другого задания — значит, правее его же пункты
            # (если номера справа не распознались, но там есть строка «73.Решите…» или колонки разделены чертой — это другая колонка)
            beside = lambda c: any(l[0] >= c[1] - 0.01 and top - 0.003 <= l[1] < y_end and re.match(r"^\W{0,2}\d{1,2}\s?\)", l[4].strip()) for l in ls) \
                or (scan and typ is None and not any(t is not it and t[1] >= c[1] - 0.01 and top - 0.01 <= t[2] < y_end + 0.01 for t in items)
                    and not any(l[0] >= c[1] - 0.01 and top - 0.05 <= l[1] < y_end and re.search(r"(?<!\d)\d{1,3}\s*[.,]\s*[А-ЯЁ][а-яё]{2}", l[4][:12]) for l in ls)
                    and not v_rule(im, c[1] - 0.03, c[1] + 0.06, top, y_end))
            if not grid:
                narrow = side_bounds(ls, col, x0, top, y_end, y0)
                if not (scan and narrow != col and beside(narrow)):
                    col = narrow
            # пункты «1) … 2) … 3) …» в строку (задачник Усманова): промежутки между пунктами — не колонки (02.12)
            own = [l for l in ls if top - 0.003 <= l[1] < y_end and l[0] < col[1]]
            items_row = sum(len(re.findall(r"(?<![\d,.])\d{1,2}\s?\)", l[4])) >= 2 for l in own) >= max(1, len(own) // 3)
            if i in OCR_PAGES and not items_row:  # у текстового слоя строки точные — там хватает side_bounds (а таблицы с пустыми клетками давали ложный «промежуток»)
                narrow = pixel_side(im, col, x0, top, y_end)
                if narrow != col and not beside(narrow):
                    col = narrow
            box = (int(col[0] * W), max(0, int(top * H)), int(col[1] * W), min(H, int(y_end * H)))
            if box[3] - box[1] < 20:
                continue
            # номер в имени файла не уникален («1.» в двух упражнениях на странице) — иначе вторая вырезка затирала первую
            path = f"{WORK}/t/{i}-{str(n).replace('.', '_')}-{len(out)}.jpg"
            inside, cut = crop_lines(ls, top, y_end, *col), cut_lines(ls, top, y_end, *col)
            if scan:  # рамка строки с номером у скана выше букв — её середина бывает над вырезкой, но строка наша
                cut = [l for l in cut if l not in own]
                if not any(BODY.search(l[4]) for l in inside):
                    # распознавание испортило слова («12. Выразите» → мусор), но номер задания найден, а пустые и
                    # шумные куски отсеет junk_crop по пикселям — не выбрасываем как «нет текста»
                    inside = inside + [(x0, y0, x0 + 0.1, y0 + 0.02, "задание")]
            if keep_crop("t", f"стр{i}-{n}", im, box, path, inside, cut, quality=88,
                         num_x=int(x0 * W), up=0.006 if scan else None):
                out.append((i, n, path, typ))
    log("заданий вырезано:", len(out))
    return out


# ---------- 4. в Telegram ----------
# каналы для картинок (основной + до 9 дополнительных через запятую); без канала — чат с владельцем.
# Telegram ограничивает скорость в каждом канале отдельно, поэтому несколько каналов грузят быстрее.
CHATS = [c for c in (os.environ.get("BOOK_CHAT") or OWNER).split(",") if c.strip()] or [OWNER]
CHAT = CHATS[0]


def tg_post(method, data=None, files=None):
    """Запрос к Telegram с повторами: сеть иногда рвётся, Telegram просит подождать."""
    for attempt in range(6):
        try:
            opened = {k: open(v, "rb") for k, v in (files or {}).items()}
            try:
                r = requests.post(f"{TG}/{method}", data=data, files=opened or None, timeout=300).json()
            finally:
                for f in opened.values():
                    f.close()
        except requests.RequestException as e:
            log(f"сеть ({method}): {e}, повтор")
            time.sleep(5 * (attempt + 1))
            continue
        if r.get("ok"):
            return r["result"]
        retry = (r.get("parameters") or {}).get("retry_after")
        if retry:
            time.sleep(retry + 1)
            continue
        raise RuntimeError(f"Telegram {method}: {r.get('description')}")
    raise RuntimeError(f"Telegram {method}: нет связи")


def fit_for_telegram(path):
    """Telegram не принимает слишком вытянутые фото (сторона больше другой в 20 раз) — добавляем поля."""
    from PIL import Image
    im = Image.open(path)
    w, h = im.size
    if max(w, h) / max(1, min(w, h)) <= 12 and w + h <= 9000 and min(w, h) >= 30:
        return path
    if w + h > 9000:
        k = 9000 / (w + h)
        im = im.resize((max(1, int(w * k)), max(1, int(h * k))))
        w, h = im.size
    W, H = max(w, h // 12, 30), max(h, w // 12, 30)
    canvas = Image.new("RGB", (W, H), "white")
    canvas.paste(im.convert("RGB"), ((W - w) // 2, (H - h) // 2))
    out = path.rsplit(".", 1)[0] + "-fit.jpg"
    canvas.save(out, quality=88)
    return out


def send_photos(chunk, chat=None, caption=None):
    """Отправляет до 10 фото; если группа не прошла — по одному. → список file_id (None, если фото не принято).
    caption — подпись (у альбома — под первым фото)."""
    paths = [fit_for_telegram(p) for p in chunk]
    base = {"chat_id": chat or CHAT, "disable_notification": "true"}
    try:
        if len(paths) == 1:
            msgs = [tg_post("sendPhoto", data={**base, **({"caption": caption} if caption else {})}, files={"photo": paths[0]})]
        else:
            media = [{"type": "photo", "media": f"attach://f{k}", **({"caption": caption} if caption and not k else {})} for k in range(len(paths))]
            msgs = tg_post("sendMediaGroup", data={**base, "media": json.dumps(media)}, files={f"f{k}": p for k, p in enumerate(paths)})
        ids = [max(m["photo"], key=lambda p: p.get("width", 0))["file_id"] for m in msgs]
        return ids, [m["message_id"] for m in msgs]
    except RuntimeError as e:
        if len(paths) == 1:
            log("фото не принято:", chunk[0], e)
            return [None], []
        ids, mids = [], []
        for n, p in enumerate(chunk):
            i, m = send_photos([p], chat, caption if not n else None)
            ids += i
            mids += m
        return ids, mids


# Память загрузок: отпечаток картинки → file_id в Telegram. Лежит в релизе books (<id>.fids.json).
# При повторной обработке те же страницы и вырезки (байт в байт) заново не грузятся — это самое долгое
# (Telegram пускает в канал ~20 сообщений в минуту, а 7 книг разом делят этот лимит).
FIDS, USED = {}, {}


def img_key(path):
    with open(path, "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:20]


def load_fids():
    f = os.path.join(WORK, "fids.json")
    r = subprocess.run(["gh", "release", "download", "books", "-R", REPO, "-p", f"{BOOK_ID}.fids.json", "-O", f, "--clobber"],
                       capture_output=True)
    if r.returncode == 0:
        try:
            FIDS.update(json.load(open(f)))
        except (OSError, ValueError):
            pass
    log("память загрузок:", len(FIDS))


def save_fids():
    """Сохранить только то, что нужно этой версии книги (старое выбрасывается). → id файла в релизе или None."""
    if not USED:
        return None
    f = os.path.join(WORK, f"{BOOK_ID}.fids.json")
    json.dump(USED, open(f, "w"))
    r = subprocess.run(["gh", "release", "upload", "books", f, "-R", REPO, "--clobber"], capture_output=True, text=True)
    if r.returncode != 0:
        log("память загрузок не сохранилась:", r.stderr[-200:])
        return None
    try:
        return asset_id(f"{BOOK_ID}.fids.json") or None
    except subprocess.CalledProcessError:
        return None


def upload(pages, pct=None, done=None):
    """pct = (от, до) — двигать проценты хода обработки по мере загрузки; done — счётчик для фоновой загрузки.
    Картинки, которые уже есть в Telegram (FIDS), не грузятся."""
    keys = [img_key(p) for p in pages]
    ids = [FIDS.get(k) for k in keys]
    todo = [i for i, fid in enumerate(ids) if not fid]
    if len(todo) < len(pages):
        log(f"уже в Telegram: {len(pages) - len(todo)} из {len(pages)}")
    chunks = [todo[j:j + 10] for j in range(0, len(todo), 10)]
    sent = [0]

    def lane(k):  # канал k грузит каждую len(CHATS)-ю пачку — каналы работают одновременно
        chat = CHATS[k]
        for chunk in chunks[k::len(CHATS)]:
            got, mids = send_photos([pages[i] for i in chunk], chat)
            for i, fid in zip(chunk, got):
                ids[i] = fid
                if fid:
                    FIDS[keys[i]] = fid
            sent[0] += len(chunk)
            if pct:
                progress(pct[0] + (pct[1] - pct[0]) * sent[0] / max(1, len(todo)), "загружаю картинки в канал")
            if done is not None:
                done[0] = len(pages) - len(todo) + sent[0]
            if chat == OWNER and mids:  # без канала — убираем из чата
                try:
                    tg_post("deleteMessages", data={"chat_id": chat, "message_ids": json.dumps(mids)})
                except RuntimeError as e:
                    log("не удалил:", e)
            log(f"загружено {sent[0]}/{len(todo)}")
            time.sleep(0.5)

    if chunks:
        with ThreadPoolExecutor(min(len(CHATS), len(chunks))) as ex:
            list(ex.map(lane, range(min(len(CHATS), len(chunks)))))
    for k, fid in zip(keys, ids):
        if fid:
            USED[k] = fid
    if done is not None:
        done[0] = len(pages)
    return ids


# ---------- поиск по словам ----------
# Текст для поиска собираем в порядке чтения: блоками (колонки, врезки «Обдумайте» — отдельно),
# а не строками сверху вниз по всей странице. Страницы с испорченным текстовым слоем
# (буквы вида «Æ», «Ð» — шрифт без нормальной кодировки) распознаём заново.
SOFT = "-\u2010\u2011\u00ad"
BAD_CHARS = re.compile(r"[\u00c0-\u024f\ufffd\ue000-\uf8ff]")
# маркер списка в начале строки: шрифт со значками даёт «Æ», «Ð», «»-символы — это не порча текста
BULLET = re.compile(r"^\s*[\u00c0-\u024f\ue000-\uf8ff\u2022\u25aa-\u25cf\u27a2\u2713](?:\s+|$)")
LINE_END_HYPHEN = re.compile(r"[-\u2010\u2011\u00ad]\s*$")
# перенос, оставшийся посреди слова: «счита л - ся», «кор и - дором»
SPLIT_HYPHEN = re.compile(r"(?<![а-яё])[а-яё]{1,3}\s?[-\u2010\u2011\u00ad]\s[а-яё]")  # короткий кусок до дефиса — не тире
# ники, ссылки, хэштеги — из книги в бота не переносим
JUNK_TOKEN = re.compile(r"(?:[@#]\w[\w.]*|https?://\S+|www\.\S+|\S+\.(?:uz|ru|com|org|net)\b\S*)", re.I)


def join_lines(lines):
    """Строки блока → текст: перенос «клет-»+«ка» склеиваем, остальное — через пробел."""
    out = ""
    for ln in lines:
        ln = ln.strip()
        if not ln:
            continue
        if not out:
            out = ln
        elif out[-1] in SOFT and len(out) > 1 and out[-2].isalpha() and ln[0].isalpha():
            out = out[:-1] + ln
        else:
            out = out + " " + ln
    return out


def layer_blocks(pdf):
    """Текстовый слой по блокам в порядке чтения pdftotext: {страница: [[строки блока], …]}."""
    out_html = os.path.join(WORK, "text.html")
    if not os.path.exists(out_html):
        subprocess.run(["pdftotext", "-bbox-layout", pdf, out_html], capture_output=True)
    if not os.path.exists(out_html):
        return {}
    html = open(out_html, encoding="utf-8", errors="replace").read()
    unesc = lambda w: w.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&apos;", "'")
    pages = {}
    for i, pm in enumerate(re.finditer(r"<page [^>]*>(.*?)</page>", html, re.S), start=1):
        blocks = []
        for bm in re.finditer(r"<block [^>]*>(.*?)</block>", pm.group(1), re.S):
            lines = [BULLET.sub("", " ".join(unesc(w) for w in re.findall(r"<word[^>]*>(.*?)</word>", lm, re.S)))
                     for lm in re.findall(r"<line [^>]*>(.*?)</line>", bm.group(1), re.S)]
            if any(l.strip() for l in lines):
                blocks.append(lines)
        pages[i] = blocks
    return pages


def ocr_blocks(img):
    """Распознанная страница блоками (абзацами) в порядке чтения tesseract."""
    groups = {}
    for w in ocr(img):
        groups.setdefault((w["block"], w["par"]), {}).setdefault(w["line"], []).append(w)
    return [[" ".join(x["t"] for x in sorted(ws, key=lambda x: x["x"])) for _, ws in sorted(par.items())] for par in groups.values()]


def layer_ok(blocks):
    """Годится ли текстовый слой страницы: есть текст, нет «Æ»-мусора, слова не порваны переносами и пробелами."""
    text = " ".join(" ".join(b) for b in blocks)
    letters = sum(ch.isalpha() for ch in text)
    if letters < 40:
        return False
    if len(BAD_CHARS.findall(text)) > max(2, letters * 0.003):
        return False
    words = re.findall(r"\w+", text.lower())
    # перенос в конце строки («лич-» + «ность») — обычный, его склеит join_lines; считаем только разрывы внутри строки
    inner = sum(len(SPLIT_HYPHEN.findall(LINE_END_HYPHEN.sub("", l).lower())) for bl in blocks for l in bl)
    if inner > max(3, len(words) * 0.01):
        return False
    # одиночные буквы, которые не бывают отдельными словами («счита л ся»)
    # (только кириллица: в узбекском и английском одиночные «u», «a», «I» — обычные слова; «т. д.» — терпимо)
    # строчные, не перед точкой: «С. Тиллабоев», «т. д.» — инициалы и сокращения, не порча
    singles = sum(1 for w in re.findall(r"(?<![^\W\d_])([а-яё])(?![^\W\d_]|\.)", text) if w not in "вксуоиаяб")
    return singles <= max(6, len(words) * 0.04)


def norm_line(t):
    return re.sub(r"\s+", " ", re.sub(r"\d+", "#", t.lower())).strip()


HYPHEN_GAP = re.compile(r"([а-яё]{2})[-\u2010\u00ad]\s+([а-яё]{2})")  # «предложе- ние» → «предложение»


def build_search(pdf, pages):
    """Текст каждой страницы и указатель «слово → страницы» (слова приведены к основе, как в books/stem.js).
    Мусор (rules.py): водяные знаки (`junk_line`), повторяющиеся на многих страницах строки, латинские «двойники»
    в русских словах (`fix_mixed`), разорванные переносы, слова-узоры (`is_garbage`), обрывки короче 3 букв."""
    from stem import words, stem
    layer = layer_blocks(pdf)
    n = len(pages)
    need = [i for i in range(1, n + 1) if not layer_ok(layer.get(i, []))]
    log(f"поиск: текстовый слой годится на {n - len(need)} стр., распознаю {len(need)}")
    ocred = dict(zip(need, pmap(lambda i: ocr_blocks(pages[i - 1]), need, (45, 58), "поиск: распознаю стр.")))
    blocks = {i: (ocred.get(i) or layer.get(i, [])) for i in range(1, n + 1)}
    # колонтитулы и водяные знаки: одна и та же строка на многих страницах («Respublika ta'lim markazi»);
    # сравниваем «сжатые» строки — так ловятся и варианты с разными пробелами и знаками
    seen = Counter()
    for i, bs in blocks.items():
        seen.update({squash(norm_line(l)) for b in bs for l in b if len(squash(l)) >= 4})
    limit = max(4, int(n * 0.15))
    boiler = {k for k, c in seen.items() if c >= limit}
    log(f"поиск: убрал повторяющиеся строки: {len(boiler)}")
    texts, index, stat = {}, {}, Counter()
    for i in range(1, n + 1):
        parts = []
        for b in blocks[i]:
            lines = []
            for l in b:
                if squash(norm_line(l)) in boiler or junk_line(l):
                    stat["строк-мусора"] += 1
                    continue
                lines.append(JUNK_TOKEN.sub(" ", l))
            t = join_lines(lines)
            if re.search(r"\w", t):
                parts.append(t)
        text = re.sub(r"\s+", " ", "\n".join(parts)).strip()
        fixed = HYPHEN_GAP.sub(r"\1\2", fix_mixed(text))
        stat["исправлено"] += (fixed != text)
        text = fixed
        if not text:
            continue
        ws = set(words(text))
        junk = {w for w in ws if is_garbage(w)}
        if junk:
            stat["слов-мусора"] += len(junk)
            stat.setdefault("примеры", [])
            for w in list(junk)[:2]:
                if len(stat["примеры"]) < 8:
                    stat["примеры"].append(f"{w[:30]} (стр. {i})")
            text = " ".join(w for w in text.split(" ") if w.lower().strip(".,:;!?«»()\"") not in junk)
        texts[str(i)] = text[:20000]
        for w in ws - junk:
            if len(w) >= 3 or w.isdigit():
                index.setdefault(stem(w), set()).add(i)
    stat["распознано"] = len(need)
    return {"v": 3, "pages": texts, "index": {k: sorted(v) for k, v in index.items()}, "stat": dict(stat)}


def search_notes(stat, n):
    """Что в тексте для поиска подозрительно (для журнала learn/search.md)."""
    notes = []
    if stat.get("распознано", 0) > 0.5 * n:
        notes.append(f"Текстовый слой плохой: распознавал {stat['распознано']} из {n} стр. — в поиске возможны ошибки распознавания.")
    if stat.get("слов-мусора", 0) >= 20:
        notes.append(f"Убрал слов-мусора: {stat['слов-мусора']} (узоры, рамки), например: {', '.join(stat.get('примеры', [])[:6])}.")
    return notes


def journal_search(search, n, name):
    """Подозрительное в тексте для поиска — в журнал learn/search.md. → сколько записей"""
    notes = search_notes(search.pop("stat", {}), n)
    if notes:
        log("поиск, непонятное:", *notes, sep="\n  ")
        from compress import learn
        t = time.strftime('%d.%m.%Y %H:%M', time.gmtime(time.time() + 5 * 3600))
        learn.append("learn/search.md", f"## {t} · поиск · «{name}» (id `{BOOK_ID}`)\n- Статус: **новое**\n" + "\n".join(f"- {x}" for x in notes),
                     name, SEARCH_HEAD)
    return len(notes)


SEARCH_HEAD = """# Журнал поиска по книгам

Сюда обработка книг пишет подозрительное в тексте для поиска: плохой текстовый слой, много мусора от узоров и рамок.
ИИ: разбери записи «новое» — допиши правило в `books/rules.py` (JUNK_LINES, fix_mixed, is_garbage) или `build_search` в `books/book.py`,
проверь на книге, статус → «разобрано».
"""


def text_only():
    """Только текст для поиска (книга уже обработана): без загрузки страниц заново."""
    path, name = download()
    progress(10, "рисую страницы")
    pages = render(path)
    progress(30, "читаю текст")
    search = build_search(path, pages)
    progress(90, "отправляю боту")
    journal_search(search, len(pages), name)
    log("слов в указателе:", len(search["index"]))
    report({"id": BOOK_ID, "ok": True, "kind": "text", "search": send_search(search)})


# ---------- картинки из книги (кнопка «🖼 Картинки» в карточке) ----------
# 02.12, владелец: «вырезал все картинки с книги… отдельно создам группу/канал, он туда кидает… по одной и с темой
# (номер, а не название) или набором, если на одной теме». Берём рисунки, вставленные в PDF картинками
# (pdftohtml знает, где каждая стоит), и вырезаем их со страницы в хорошем качестве — вместе с подписями поверх.
# Скан (страница целиком — одна картинка) и рисунки линиями сюда не попадают.
def find_pictures(pdf):
    """{страница: [(x0, y0, x1, y1) доли страницы]} — рисунки без значков, фона, плашек под текстом и повторяющихся украшений."""
    import collections
    import tempfile
    tmp = tempfile.mkdtemp(dir=WORK)
    subprocess.run(["pdftohtml", "-xml", "-zoom", "1", "-q", "-nodrm", pdf, os.path.join(tmp, "o")], capture_output=True, timeout=3600)
    try:
        xml = open(os.path.join(tmp, "o.xml"), encoding="utf-8", errors="ignore").read()
    except OSError:
        xml = ""
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    raw = {}
    for pm in re.finditer(r'<page number="(\d+)"[^>]*height="([\d.]+)" width="([\d.]+)">(.*?)</page>', xml, re.S):
        p, H, W = int(pm.group(1)), float(pm.group(2)), float(pm.group(3))
        texts = [tuple(map(float, t.groups()[:4])) + (len(re.sub(r"<[^>]+>", "", t.group(5)).split()),)
                 for t in re.finditer(r'<text top="(-?[\d.]+)" left="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*>(.*?)</text>', pm.group(4), re.S)]
        for im in re.finditer(r'<image top="(-?[\d.]+)" left="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"', pm.group(4)):
            t, l, w, h = map(float, im.groups())
            x0, y0, x1, y1 = max(0.0, l / W), max(0.0, t / H), min(1.0, (l + w) / W), min(1.0, (t + h) / H)
            if x1 <= x0 or y1 <= y0:
                continue
            # текст поверх картинки: много слов или строки занимают заметную часть — плашка-фон под текст, а не рисунок
            inside = [x for x in texts if x[1] >= l - 2 and x[1] + x[2] <= l + w + 2 and x[0] >= t - 2 and x[0] + x[3] <= t + h + 2]
            if sum(x[4] for x in inside) >= 25 or sum(x[2] * x[3] for x in inside) / max(1.0, w * h) > 0.25:
                continue
            raw.setdefault(p, []).append((x0, y0, x1, y1))
    # украшения: то же место на многих страницах (полосы по краю, колонтитулы, фон)
    key = lambda b: tuple(round(v, 2) for v in b)
    cnt = collections.Counter(key(b) for bs in raw.values() for b in set(bs))
    many = max(4, 0.15 * (len(raw) or 1))
    out = {}
    for p, bs in raw.items():
        keep = []
        for b in bs:
            w, h = b[2] - b[0], b[3] - b[1]
            if cnt[key(b)] >= many or w * h > 0.8 or w < 0.07 or h < 0.04 or (h < 0.05 and w > 0.35):
                continue  # украшение / страница целиком (скан, фон) / значок / плашка-заголовок
            keep.append(list(b))
        merged = True  # куски одного рисунка (перекрываются или вплотную) — одна рамка
        while merged:
            merged = False
            for i in range(len(keep)):
                for j in range(i + 1, len(keep)):
                    a, c = keep[i], keep[j]
                    if a[0] - 0.01 <= c[2] and c[0] - 0.01 <= a[2] and a[1] - 0.01 <= c[3] and c[1] - 0.01 <= a[3]:
                        keep[i] = [min(a[0], c[0]), min(a[1], c[1]), max(a[2], c[2]), max(a[3], c[3])]
                        keep.pop(j)
                        merged = True
                        break
                if merged:
                    break
        keep = [b for b in keep if (b[2] - b[0]) * (b[3] - b[1]) >= 0.01]
        if keep:
            out[p] = sorted(keep, key=lambda b: (round(b[1], 2), b[0]))
    return out


def page_size(pdf, p):
    info = subprocess.run(["pdfinfo", "-f", str(p), "-l", str(p), pdf], capture_output=True, text=True).stdout
    m = re.search(r"Page\s+%d size:\s+([\d.]+) x ([\d.]+)" % p, info)
    return (float(m.group(1)), float(m.group(2))) if m else (595.0, 842.0)


def crop_picture(pdf, p, b, path, dpi=200):
    """Рисунок со страницы в 200 dpi (чётче, чем страница целиком)."""
    W, H = page_size(pdf, p)
    k = dpi / 72
    x, y = int(b[0] * W * k), int(b[1] * H * k)
    w, h = int((b[2] - b[0]) * W * k), int((b[3] - b[1]) * H * k)
    r = subprocess.run(["pdftoppm", "-f", str(p), "-l", str(p), "-r", str(dpi), "-x", str(x), "-y", str(y), "-W", str(w), "-H", str(h),
                        "-jpeg", "-jpegopt", "quality=88", "-singlefile", pdf, path[:-4]], capture_output=True)
    return path if r.returncode == 0 and os.path.exists(path) else None


def is_qr(path):
    """QR-код: почти квадрат, без цвета, много и чёрного, и белого (ссылки на видео в учебниках — не рисунок)."""
    from PIL import Image
    im = Image.open(path)
    w, h = im.size
    if abs(w / max(1, h) - 1) > 0.2:
        return False
    g = im.convert("L").histogram()
    s = im.convert("HSV").split()[1].histogram()
    n = w * h
    return sum(s[60:]) / n < 0.02 and sum(g[:90]) / n >= 0.25 and sum(g[170:]) / n >= 0.3


def topic_of(paras, p):
    """Тема страницы: из тем, где она есть, — та, что начинается позже всех."""
    hit = [(a, k) for k, (a, b) in paras.items() if a <= p <= b]
    return max(hit)[1] if hit else None


def pic_groups(items, label, offset):
    """[(тема, стр, файл)] → альбомы по 10: одна тема — один набор, без темы — по страницам. → [(подпись, [(тема, стр, файл)])]"""
    groups, cur = [], None
    for it in items:
        gk = it[0] if it[0] is not None else f"стр{it[1]}"
        if cur is None or cur[0] != gk or len(cur[1]) == 10:
            cur = (gk, [])
            groups.append(cur)
        cur[1].append(it)
    pr = lambda p: p - offset if p - offset > 0 else p
    out = []
    for gk, its in groups:
        a, b = pr(its[0][1]), pr(its[-1][1])
        where = f"стр. {a}" if a == b else f"стр. {a}–{b}"
        head = f"п{its[0][0]} · " if its[0][0] is not None else ""
        out.append(((f"{label} · " if label else "") + head + where, its))
    return out


def pics_only():
    path, name = download()
    progress(5, "ищу картинки")
    info = ask({"id": BOOK_ID, "kind": "picsinfo"})
    paras = {k: v for k, v in (info.get("paras") or {}).items() if isinstance(v, list) and len(v) == 2}
    offset, label = int(info.get("offset") or 0), str(info.get("label") or "")
    found = find_pictures(path)
    first = min((v[0] for v in paras.values()), default=1)  # до первой темы — обложка, авторы, оглавление
    os.makedirs(f"{WORK}/pics", exist_ok=True)
    items = []
    pages = [p for p in sorted(found) if not paras or p >= first]
    for n, p in enumerate(pages):
        for i, b in enumerate(found[p]):
            f = crop_picture(path, p, b, f"{WORK}/pics/{p}-{i}.jpg")
            if f and not is_qr(f):
                items.append((topic_of(paras, p), p, f))
        progress(10 + 30 * (n + 1) / max(1, len(pages)), "вырезаю картинки")
    log("картинок:", len(items), "на страницах:", len(pages))
    sent = []
    groups = pic_groups(items, label, offset)
    for n, (cap, its) in enumerate(groups):
        if cancelled():
            return
        ids, _ = send_photos([f for _, _, f in its], CHAT, cap)
        sent += [[k, p, fid] for (k, p, _), fid in zip(its, ids) if fid]
        progress(40 + 59 * (n + 1) / max(1, len(groups)), f"отправляю {len(sent)}/{len(items)}")
    report({"id": BOOK_ID, "ok": True, "kind": "pics", "pics": sent, "found": len(items)})


def main():
    if cancelled():
        return
    if os.environ.get("BOOK_TEXT_ONLY") == "pics":
        return pics_only()
    if os.environ.get("BOOK_TEXT_ONLY"):
        return text_only()
    progress(1, "скачиваю книгу")
    path, name = download()
    progress(5, "скачал")
    log("книга:", name, os.path.getsize(path))
    sha, squeeze = None, None
    again = bool(os.environ.get("BOOK_RELEASE"))  # «Обработать заново» / «Обновить все книги»
    # новая книга — всегда; повторная — только если сжатие ни разу не проверялось (бот передаёт BOOK_SQUEEZE=1).
    # Уже сжата или сжимать нечего — только перечитываем (страницы, темы, поиск).
    if not again or os.environ.get("BOOK_SQUEEZE"):
        sha = file_sha(path)
        if not again:
            other = same_book(sha)
            # спрашиваем всегда: бот помнит отпечатки книг, которые сейчас обрабатываются (одну книгу прислали дважды подряд)
            if ask({"id": BOOK_ID, "kind": "dup", "of": other, "sha": sha}).get("dup"):
                log("эта книга уже есть или уже обрабатывается:", other or "(та же сейчас в обработке)")
                return
    # знаки сайтов («скачано с сайта www.idum.uz») — из самого PDF, до сжатия и рисования страниц (отпечаток выше — от оригинала)
    progress(6, "убираю водяные знаки")
    try:
        unmark(path)
    except Exception as e:  # noqa: BLE001  не вышло — книга важнее знака
        log("водяные знаки не убрал:", e)
    if sha is not None:
        import compress
        progress(7, "проверяю, можно ли сжать")
        squeeze = compress.run(path, WORK, {"id": BOOK_ID, "name": name})
        log("сжатие:", json.dumps(squeeze, ensure_ascii=False))
    if squeeze and cancelled():  # сжатие могло идти несколько минут
        return
    # название по титулу («Русский язык - 10 класс (2022)») — в карточку бота вместо имени файла,
    # и книга в хранилище учебников (ветка library); при повторной обработке — тоже (досортирует «Разобрать»)
    import library
    meta = library.meta(path, name)
    # указал владелец: «2022» (кнопка «📅 Год издания» — года в книге нет), «2022|1» / «|1» — ещё и часть («📘 Часть»)
    told = re.fullmatch(r"((?:19|20)\d\d)?(?:\|(\d))?", os.environ.get("BOOK_YEAR", "").strip()) or None
    if told and told.group(1) and not meta.get("year"):
        meta["year"] = int(told.group(1))
    if told and told.group(2) and int(told.group(2)):
        meta["part"] = int(told.group(2))
    spot, known = library.place(meta, name)
    title = os.path.basename(spot)[:-4] if known and "/Другое/" not in spot else None
    shelf = library.put(path, name, REPO, os.environ.get("GH_TOKEN", ""), WORK, meta=meta)
    log("хранилище:", json.dumps(shelf, ensure_ascii=False))
    size = os.path.getsize(path)
    asset_path, asset = to_release(path, sha, replace=again and bool(squeeze) and squeeze.get("st") == "done")
    progress(20, "рисую страницы")
    pages = render(asset_path)
    if again:
        load_fids()
    # страницы в канал — в фоне, пока идёт распознавание (раньше это были ещё ~10 минут в конце)
    page_done = [0]
    bg = ThreadPoolExecutor(1)
    page_job = bg.submit(upload, pages, None, page_done)
    progress(30, "читаю текст и ищу темы")
    log("страниц:", len(pages))
    offset, paras, lines, para_kind, heads = analyse(asset_path, pages)
    parts = book_parts(paras, heads, lines, len(pages))
    alias = lesson_ranges(paras, heads, lines)  # «УРОК 1–2»: п2 → п1
    progress(45, "готовлю поиск по словам")
    search = build_search(asset_path, pages)
    progress(60, "ищу задания")
    search_n = journal_search(search, len(pages), name)
    notes = structure_notes(paras, heads, parts, lines, para_kind, len(pages))
    numbered = find_tasks(lines)
    icons, samples = icon_tasks(pages, lines)
    kind = "numbers"
    if prefer_icons(numbered, icons):
        numbered, kind = icons, "icons"  # задания отмечены значками, а не номерами
    crops = crop_tasks(pages, lines, numbered)
    while not page_job.done():  # страницы ещё грузятся — показываем, сколько
        progress(62 + 13 * page_done[0] / max(1, len(pages)), f"загружаю страницы {page_done[0]}/{len(pages)}")
        time.sleep(5)
    ids = page_job.result()
    bg.shutdown()
    progress(75, "загружаю вырезки")
    failed_pages = [i + 1 - offset for i, fid in enumerate(ids) if fid is None]
    failed_tasks = 0
    tasks = {}
    if crops:
        tids = upload([c[2] for c in crops], (75, 85))
        failed_tasks = sum(1 for fid in tids if fid is None)
        for (i, num, _, typ), fid in zip(crops, tids):
            if fid is None:
                continue
            tasks.setdefault(str(i), []).append([str(num), fid] + ([typ] if typ is not None else []))
    # части параграфов: начало/конец посреди страницы, блок «Вопросы и задания»
    pfiles = crop_parts(pages, parts, lines) if parts else []
    para_crops = {}
    if pfiles:
        for (k, what, _), fid in zip(pfiles, upload([f[2] for f in pfiles], (85, 95))):
            if fid is None:
                continue
            c = para_crops.setdefault(k, {})
            if what == "q":
                c.setdefault("q", []).append(fid)
            elif what.startswith("x:"):
                c.setdefault("x", {}).setdefault(what[2:], []).append(fid)
            else:
                c[what] = fid
    log("частей параграфов:", len(pfiles), "с вопросами:", sum(1 for c in para_crops.values() if c.get("q")))
    for kind_, key, _, _, drop, *_ in REVIEW:
        if kind_ == "tail" and drop and key in paras and paras[key][1] > paras[key][0]:
            paras[key] = [paras[key][0], paras[key][1] - 1]
    notes += review_notes()  # самопроверка вырезок: выброшенные и помеченные
    if notes:  # журнал непонятного — для ИИ (ветка learn, learn/structure.md)
        log("непонятное в разборе:", *notes, sep="\n  ")
        from compress import learn
        t = time.strftime('%d.%m.%Y %H:%M', time.gmtime(time.time() + 5 * 3600))
        learn.append("learn/structure.md", f"## {t} · разбор · «{name}» (id `{BOOK_ID}`)\n- Статус: **новое**\n"
                     f"- {len(pages)} стр., темы: {len(paras)} ({'по оглавлению' if para_kind == 'toc' else 'по заголовкам'})\n"
                     + "\n".join(f"- {x}" for x in notes) + "\n- Листы-превью вырезок: релиз `review`, файлы `" + BOOK_ID + "-*.jpg`",
                     name, STRUCT_HEAD)
    icon_list = []
    if kind == "icons" and samples:
        from PIL import Image
        files = []
        for n, (pg, (x0, y0, x1, y1), cnt) in enumerate(samples):
            im = Image.open(pages[pg - 1])
            W, H = im.size
            f = f"{WORK}/icon-{n}.jpg"
            im.crop((int(x0 * W) - 6, int(y0 * H) - 6, int(x1 * W) + 6, int(y1 * H) + 6)).resize((160, 160)).convert("RGB").save(f, quality=92)
            files.append(f)
        for (pg, _, cnt), fid in zip(samples, upload(files)):
            if fid is None:
                continue
            icon_list.append({"fid": fid, "count": cnt, "names": []})
    col = None
    try:  # коллаж тем — кнопка «🖼 Коллаж тем» в карточке (альбомы квадратов); не вышел — книга без него
        cards = collage(pages, paras, heads, lines, title or name) if heads else None  # только «открытки» с картинками
        if cards:
            col = [[k, fid] for (k, _), fid in zip(cards, upload([p for _, p in cards])) if fid] or None
        log("коллаж тем:", len(col or []), "карточек")
    except Exception as e:  # noqa: BLE001
        log("коллаж не вышел:", e)
    fids = save_fids()
    report({"id": BOOK_ID, "ok": True, "fids": fids, "collage": col, "name": name, "size": size, "asset": asset, "pages": ids, "sha": sha, "squeeze": squeeze,
            "offset": offset, "paras": paras, "tasks": tasks, "taskKind": kind, "icons": icon_list, "paraKind": para_kind, "paraCrops": para_crops, "paraAlias": alias, "paraTitles": para_titles(paras, heads, lines), "structNotes": len(notes) + search_n, "library": shelf, "title": title,
            "failedPages": failed_pages, "failedTasks": failed_tasks, "search": send_search(search)})
    review_sheets(name)  # после отчёта: бот уже ответил, листы — только для ИИ


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # сообщаем боту об ошибке
        log("ошибка:", e)
        report({"id": BOOK_ID, "ok": False, "error": str(e)[:300]})
        sys.exit(1)
