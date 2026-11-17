"""Обработка книги для бота (запускается на GitHub по команде бота).

1. Скачивает PDF (из Telegram до 20 МБ или по ссылке, в т.ч. Google Диск).
2. Кладёт PDF в релиз «books» этого репозитория.
3. Режет на страницы-картинки и распознаёт текст: номера страниц и параграфы (§18, 18-§, «Параграф 18»).
4. Загружает страницы в Telegram (в чат с владельцем, сразу удаляя сообщения) и запоминает их id.
5. Отправляет результат боту.
"""
import glob
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import requests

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


def log(*a):
    print(*a, flush=True)


def report(data):
    r = requests.post(f"{CALLBACK}/books", json=data, headers={"X-Books-Secret": SECRET}, timeout=60)
    log("бот ответил:", r.status_code, r.text[:200])


# ---------- 1. скачивание ----------
def download():
    os.makedirs(WORK, exist_ok=True)
    path = os.path.join(WORK, "book.pdf")
    name = NAME
    if FILE_ID:
        info = requests.get(f"{TG}/getFile", params={"file_id": FILE_ID}, timeout=60).json()
        if not info.get("ok"):
            raise RuntimeError(f"Telegram не отдал файл: {info.get('description')}")
        url = f"https://api.telegram.org/file/bot{TOKEN}/{info['result']['file_path']}"
        with requests.get(url, stream=True, timeout=300) as r:
            r.raise_for_status()
            with open(path, "wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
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
def to_release(path):
    if subprocess.run(["gh", "release", "view", "books", "-R", REPO], capture_output=True).returncode != 0:
        subprocess.run(["gh", "release", "create", "books", "-R", REPO, "--title", "Книги", "--notes", "PDF книг для бота"], check=True)
    asset = os.path.join(WORK, f"{BOOK_ID}.pdf")
    os.replace(path, asset)
    subprocess.run(["gh", "release", "upload", "books", asset, "-R", REPO, "--clobber"], check=True)
    out = subprocess.run(["gh", "api", f"repos/{REPO}/releases/tags/books", "--jq",
                          f'.assets[] | select(.name=="{BOOK_ID}.pdf") | .id'], capture_output=True, text=True, check=True)
    return asset, int(out.stdout.strip() or 0)


# ---------- 3. страницы и распознавание ----------
def render(pdf):
    os.makedirs(f"{WORK}/p", exist_ok=True)
    subprocess.run(["pdftoppm", "-jpeg", "-jpegopt", "quality=82", "-scale-to", "1600", pdf, f"{WORK}/p/p"], check=True)
    return sorted(glob.glob(f"{WORK}/p/p-*.jpg"), key=lambda p: int(re.search(r"-(\d+)\.jpg$", p).group(1)))


def ocr(img):
    r = subprocess.run(["tesseract", img, "stdout", "-l", os.environ.get("OCR_LANGS", "rus+uzb+eng"), "--psm", "3", "tsv"],
                       capture_output=True, text=True)
    words = []
    for line in r.stdout.splitlines()[1:]:
        c = line.split("\t")
        if len(c) < 12 or not c[11].strip():
            continue
        words.append({"block": int(c[2]), "par": int(c[3]), "line": int(c[4]), "x": int(c[6]), "y": int(c[7]),
                      "h": int(c[9]), "conf": float(c[10]), "t": c[11].strip()})
    return words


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
        out.append((x0, y0, x0 + 0.01 * len(" ".join(w["t"] for w in ws)), y1, " ".join(w["t"] for w in ws)))
    return sorted(out, key=lambda l: (l[1], l[0]))


def lines_of(words):
    groups = {}
    for w in words:
        groups.setdefault((w["block"], w["par"], w["line"]), []).append(w)
    out = []
    for ws in groups.values():
        ws.sort(key=lambda w: w["x"])
        out.append((min(w["y"] for w in ws), " ".join(w["t"] for w in ws)))
    return sorted(out)


PARA = [
    re.compile(r"(?:§|\$)\s*(\d{1,3})(?!\d)"),
    re.compile(r"^(?:S|8)\s+(\d{1,3})\.\s*\S"),  # распознавание часто путает § с 8 или S
    re.compile(r"(?<!\d)(\d{1,3})\s*[-–]?\s*§"),
    re.compile(r"(?i)\bпараграф\s*(\d{1,3})(?!\d)"),
    re.compile(r"(?i)(?<!\d)(\d{1,3})\s*-\s*mavzu"),
]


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
    log(f"текстовый слой: {n - len(need_ocr)} стр., распознаю: {len(need_ocr)} стр.")
    with ThreadPoolExecutor(4) as ex:
        ocred = dict(zip(need_ocr, ex.map(lambda i: ocr_lines(pages[i - 1]), need_ocr)))
        edges = dict(zip(need_ocr, ex.map(lambda i: edge_numbers(pages[i - 1]), need_ocr)))
    lines = {i: (ocred[i] if i in ocred else layer.get(i, [])) for i in range(1, n + 1)}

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

    # параграфы: первое появление «§N» по порядку (страницы оглавления, где их много, пропускаем)
    occ = {}
    for i in range(1, n + 1):
        found = {}
        for x0, y0, x1, y1, text in lines[i]:
            for rx in PARA:
                for m in rx.finditer(text):
                    k = int(m.group(1))
                    if 0 < k < 400:
                        found.setdefault(k, y0)
        if len(found) >= 3:
            continue
        for k, rel in found.items():
            occ.setdefault(k, []).append((i, rel))
    starts, clean, last = {}, [], 0
    for k in sorted(occ):
        hit = next((o for o in occ[k] if o[0] >= last), None)
        if hit:
            starts[k] = hit
            clean.append(k)
            last = hit[0]
    paras = {}
    for j, k in enumerate(clean):
        a = starts[k][0]
        if j + 1 < len(clean):
            nb, rel = starts[clean[j + 1]]
            b = nb if rel > 0.25 else max(a, nb - 1)
        else:
            b = min(n, a + 9)
        paras[str(k)] = [a, max(a, min(b, a + 39))]
    log("параграфов:", len(paras))
    return offset, paras, lines


# ---------- задания ----------
EXPLICIT = [
    re.compile(r"(?i)^(?:упражнение|упр\.?|задание|задача|mashq|topshiriq|exercise|task)\s*№?\s*(\d{1,4})(?!\d)"),
    re.compile(r"(?i)^(\d{1,4})\s*[-–]\s*(?:mashq|topshiriq|упражнение|задание)"),
    re.compile(r"^№\s*(\d{1,4})(?!\d)"),
]
BARE = re.compile(r"^(\d{1,3})\s*[.)]\s*\S")


def find_tasks(lines):
    """Начала заданий на страницах: {страница: [(номер, x0, y0)]}."""
    explicit, bare = {}, {}
    for i, ls in lines.items():
        for x0, y0, x1, y1, t in ls:
            t = t.strip()
            for rx in EXPLICIT:
                m = rx.match(t)
                if m:
                    explicit.setdefault(i, []).append((int(m.group(1)), x0, y0))
                    break
            else:
                m = BARE.match(t)
                if m:
                    bare.setdefault(i, []).append((int(m.group(1)), x0, y0))
    total = sum(len(v) for v in explicit.values())
    if total >= 10:
        return explicit
    # «5.» в начале строки — только у левого края колонки и по порядку (чтобы не ловить пункты внутри задания)
    out = {}
    for i, items in bare.items():
        lefts = [l[0] for l in lines[i]]
        col_lefts = [min([x for x in lefts if x < 0.45] or [1]), min([x for x in lefts if x >= 0.45] or [1])]
        good = [it for it in items if any(abs(it[1] - c) < 0.03 for c in col_lefts)]
        seq = [it for j, it in enumerate(good) if j == 0 or it[0] == good[j - 1][0] + 1 or (j + 1 < len(good) and good[j + 1][0] == it[0] + 1)]
        if len(seq) >= 2 or (len(seq) == 1 and explicit.get(i)):
            out[i] = seq
    for i, v in explicit.items():
        out.setdefault(i, []).extend(v)
    return out


def two_columns(ls):
    left = [l for l in ls if l[0] < 0.4 and l[2] < 0.55]
    right = [l for l in ls if l[0] > 0.45]
    return len(left) >= 5 and len(right) >= 5


def crop_tasks(pages, lines, tasks):
    """Вырезает каждое задание (от его начала до следующего в той же колонке). → [(страница, номер, файл)]"""
    from PIL import Image
    os.makedirs(f"{WORK}/t", exist_ok=True)
    out = []
    for i, items in sorted(tasks.items()):
        im = Image.open(pages[i - 1])
        W, H = im.size
        ls = lines[i]
        cols = two_columns(ls)
        for n, x0, y0 in items:
            if cols:
                col = (0.0, 0.52) if x0 < 0.45 else (0.48, 1.0)
            else:
                col = (0.0, 1.0)
            same = [t for t in items if (not cols or (t[1] < 0.45) == (x0 < 0.45)) and t[2] > y0 + 0.005]
            if same:
                y_end = min(t[2] for t in same) - 0.005
            else:
                below = [l[3] for l in ls if l[1] >= y0 and (not cols or (l[0] < 0.45) == (x0 < 0.45)) and l[3] < 0.93]
                y_end = (max(below) if below else 0.95) + 0.01
            box = (int(col[0] * W), max(0, int((y0 - 0.012) * H)), int(col[1] * W), min(H, int(y_end * H)))
            if box[3] - box[1] < 20:
                continue
            path = f"{WORK}/t/{i}-{n}.jpg"
            im.crop(box).convert("RGB").save(path, quality=88)
            out.append((i, n, path))
    log("заданий вырезано:", len(out))
    return out


# ---------- 4. в Telegram ----------
def tg_post(method, **kw):
    while True:
        r = requests.post(f"{TG}/{method}", timeout=300, **kw).json()
        if r.get("ok"):
            return r["result"]
        retry = (r.get("parameters") or {}).get("retry_after")
        if retry:
            time.sleep(retry + 1)
            continue
        raise RuntimeError(f"Telegram {method}: {r.get('description')}")


def upload(pages):
    ids = []
    for i in range(0, len(pages), 10):
        chunk = pages[i:i + 10]
        files = {f"f{k}": open(p, "rb") for k, p in enumerate(chunk)}
        try:
            if len(chunk) == 1:
                msgs = [tg_post("sendPhoto", data={"chat_id": OWNER, "disable_notification": "true"}, files={"photo": files["f0"]})]
            else:
                media = [{"type": "photo", "media": f"attach://f{k}"} for k in range(len(chunk))]
                msgs = tg_post("sendMediaGroup", data={"chat_id": OWNER, "disable_notification": "true", "media": json.dumps(media)}, files=files)
        finally:
            for f in files.values():
                f.close()
        for m in msgs:
            ids.append(max(m["photo"], key=lambda p: p.get("width", 0))["file_id"])
        try:
            tg_post("deleteMessages", data={"chat_id": OWNER, "message_ids": json.dumps([m["message_id"] for m in msgs])})
        except RuntimeError as e:
            log("не удалил:", e)
        log(f"загружено {len(ids)}/{len(pages)}")
        time.sleep(2)
    return ids


def main():
    path, name = download()
    size = os.path.getsize(path)
    log("книга:", name, size)
    asset_path, asset = to_release(path)
    pages = render(asset_path)
    log("страниц:", len(pages))
    offset, paras, lines = analyse(asset_path, pages)
    crops = crop_tasks(pages, lines, find_tasks(lines))
    ids = upload(pages)
    tasks = {}
    if crops:
        tids = upload([c[2] for c in crops])
        for (i, num, _), fid in zip(crops, tids):
            tasks.setdefault(str(i), []).append([num, fid])
    report({"id": BOOK_ID, "ok": True, "name": name, "size": size, "asset": asset, "pages": ids,
            "offset": offset, "paras": paras, "tasks": tasks})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # сообщаем боту об ошибке
        log("ошибка:", e)
        report({"id": BOOK_ID, "ok": False, "error": str(e)[:300]})
        sys.exit(1)
