"""Рисует значки оценок (1–10, Б, П и все баллы контрольных) и загружает их
в Telegram как набор премиум-эмодзи бота. Запускается вручную из GitHub Actions.

Цвета как на eMaktab (сверено с сайтом):
  обычные оценки: 8–10 зелёный, 5–7 оранжевый, 1–4 красный
  контрольные: от 66% зелёный, от 30% оранжевый, ниже — красный
"""
import io
import json
import os
import sys
import time

import requests
from PIL import Image, ImageDraw, ImageFont

TOKEN = os.environ["BOT_TOKEN"]
OWNER = int(os.environ["OWNER_ID"])
API = f"https://api.telegram.org/bot{TOKEN}"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
GREEN, ORANGE, RED, GRAY = (78, 154, 46), (243, 144, 16), (208, 60, 60), (155, 172, 189)
MAXES = [20, 25, 30, 40, 50]


def labels():
    """Порядок важен: бот сопоставляет значки по порядку в наборе."""
    out = [str(i) for i in range(1, 11)] + ["Б", "П"]
    for m in MAXES:
        out += [f"{n}/{m}" for n in range(0, m + 1)]
    return out


def color(label):
    if label in ("Б", "П"):
        return GRAY
    if "/" in label:
        n, m = map(int, label.split("/"))
        p = n / m * 100
        return GREEN if p >= 66 else ORANGE if p >= 30 else RED
    v = int(label)
    return GREEN if v >= 8 else ORANGE if v >= 5 else RED


def center(d, text, font, cx, cy):
    b = d.textbbox((0, 0), text, font=font)
    d.text((cx - (b[2] - b[0]) / 2 - b[0], cy - (b[3] - b[1]) / 2 - b[1]), text, font=font, fill="white")


NAVY = (27, 27, 86)


def draw(label):
    """Значок оценки: цветной квадрат с тёмно-синей обводкой. Рисуем в 4 раза крупнее и уменьшаем."""
    k = 4
    im = Image.new("RGBA", (100 * k, 100 * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((3 * k, 3 * k, 97 * k, 97 * k), radius=15 * k, fill=color(label), outline=NAVY, width=6 * k)

    def c(t, size, cy):
        f = ImageFont.truetype(FONT, size * k)
        b = d.textbbox((0, 0), t, font=f)
        d.text((50 * k - (b[2] - b[0]) / 2 - b[0], cy * k - (b[3] - b[1]) / 2 - b[1]), t, font=f, fill="white")

    if "/" in label:
        n, m = label.split("/")
        c(n, 50, 40)
        c("/" + m, 25, 77)
    else:
        c(label, 60 if len(label) == 1 else 48, 50)
    buf = io.BytesIO()
    im.resize((100, 100), Image.LANCZOS).save(buf, "PNG")
    return buf.getvalue()


# ---- сжатие оценок: одна плитка вместо нескольких одинаковых («10» четыре раза) ----
# Два вида: gpa — стопка карточек и кружок с числом, gpb — точки снизу (до 5, дальше число).
PACK_MAX = 16
PACK_MARKS = [str(i) for i in range(1, 11)] + ["Б", "П"]


def pack_labels():
    """Порядок как packLabels() в src/emoji.js: для каждой оценки — штук 2…PACK_MAX."""
    return [f"{m}x{n}" for m in PACK_MARKS for n in range(2, PACK_MAX + 1)]


def _text(d, t, size, cx, cy, k, fill="white"):
    f = ImageFont.truetype(FONT, int(size * k))
    b = d.textbbox((0, 0), t, font=f)
    d.text((cx * k - (b[2] - b[0]) / 2 - b[0], cy * k - (b[3] - b[1]) / 2 - b[1]), t, font=f, fill=fill)


def _done(im):
    buf = io.BytesIO()
    im.resize((100, 100), Image.LANCZOS).save(buf, "PNG")
    return buf.getvalue()


def draw_stack(label):
    """A: стопка из трёх карточек, в углу белый кружок со счётом."""
    mark, n = label.split("x")
    k = 4
    im = Image.new("RGBA", (100 * k, 100 * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    c = color(mark)
    for (x0, y0, x1, y1), shade in (((17, 3, 97, 83), 0.72), ((10, 10, 90, 90), 0.86), ((3, 17, 83, 97), 1)):
        d.rounded_rectangle((x0 * k, y0 * k, x1 * k, y1 * k), radius=15 * k,
                            fill=tuple(int(v * shade) for v in c), outline=NAVY, width=5 * k)
    _text(d, mark, 46 if len(mark) == 1 else 38, 43, 57, k)
    d.ellipse((60 * k, 0, 100 * k, 40 * k), fill="white", outline=NAVY, width=4 * k)
    _text(d, n, 26 if len(n) == 1 else 21, 80, 20, k, fill=NAVY)
    return _done(im)


def draw_dots(label):
    """B: обычная плитка, оценка сверху, снизу точки по числу штук (больше пяти — числом)."""
    mark, n = label.split("x")
    n = int(n)
    k = 4
    im = Image.new("RGBA", (100 * k, 100 * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((3 * k, 3 * k, 97 * k, 97 * k), radius=15 * k, fill=color(mark), outline=NAVY, width=6 * k)
    _text(d, mark, 46 if len(mark) == 1 else 38, 50, 40, k)
    if n <= 5:
        r, gap = 6, 16
        x = 50 - gap * (n - 1) / 2
        for i in range(n):
            cx = x + i * gap
            d.ellipse(((cx - r) * k, (78 - r) * k, (cx + r) * k, (78 + r) * k), fill="white")
    else:
        _text(d, f"• {n} •", 20, 50, 78, k)
    return _done(im)


# ---- начальная школа (1–4 класс): 1–5 с плюсом/минусом, «ОСВ» и двойные «4/5+» ----
M5 = [f"{n}{m}" for n in range(1, 6) for m in ("", "+", "-")]
M5D = [f"{n}{m}" for n in range(2, 6) for m in ("", "+", "-")]


def labels5():
    """Порядок важен: тот же, что emojiLabels5() в src/emoji.js."""
    return M5 + ["ОСВ"] + [f"{a}/{b}" for a in M5D for b in M5D]


def color5(label):
    if not label[0].isdigit():
        return GRAY
    low = min(int(x[0]) for x in label.split("/"))
    return GREEN if low >= 4 else ORANGE if low == 3 else RED


def draw5(label):
    """Как на сайте: 4 и 5 — зелёные, 3 — оранжевая, 2 и 1 — красные; надпись подгоняется по ширине."""
    k = 4
    im = Image.new("RGBA", (100 * k, 100 * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((3 * k, 3 * k, 97 * k, 97 * k), radius=15 * k, fill=color5(label), outline=NAVY, width=6 * k)
    text = label.replace("-", "−")
    size = 60 if len(text) == 1 else 50
    while True:
        f = ImageFont.truetype(FONT, size * k)
        b = d.textbbox((0, 0), text, font=f)
        if b[2] - b[0] <= 82 * k or size <= 16:
            break
        size -= 2
    d.text((50 * k - (b[2] - b[0]) / 2 - b[0], 50 * k - (b[3] - b[1]) / 2 - b[1]), text, font=f, fill="white")
    buf = io.BytesIO()
    im.resize((100, 100), Image.LANCZOS).save(buf, "PNG")
    return buf.getvalue()


def fallback5(label):
    return {GREEN: "🟩", ORANGE: "🟧", RED: "🟥", GRAY: "⬜"}[color5(label)]


def fallback(label):
    return {GREEN: "🟩", ORANGE: "🟧", RED: "🟥", GRAY: "⬜"}[color(label)]


def call(method, data=None, files=None):
    fails = 0
    while True:
        try:
            r = requests.post(f"{API}/{method}", data=data, files=files, timeout=60).json()
        except requests.exceptions.RequestException as e:  # связь оборвалась — ждём и повторяем
            fails += 1
            if fails > 5:
                raise
            print(f"  связь оборвалась ({e.__class__.__name__}) — повтор через {5 * fails} с")
            time.sleep(5 * fails)
            continue
        if r.get("ok"):
            return r["result"]
        retry = r.get("parameters", {}).get("retry_after")
        if retry:
            print(f"  жду {retry} с (ограничение Telegram)")
            time.sleep(retry + 1)
            continue
        return r


def png(im):
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def try_create(name, title, items):
    """Создаёт набор под именем name. Возвращает True, «occupied» (имя занято) или текст ошибки."""
    def st(kw, emoji, i):
        return {"sticker": f"attach://f{i}", "format": "static", "emoji_list": [emoji], "keywords": [kw]}

    first = items[:50]
    res = call("createNewStickerSet", {
        "user_id": OWNER, "name": name, "title": title, "sticker_type": "custom_emoji",
        "stickers": json.dumps([st(kw, em, i) for i, (kw, _, em) in enumerate(first)]),
    }, {f"f{i}": (f"{i}.png", data, "image/png") for i, (_, data, _) in enumerate(first)})
    if res is not True:
        return "occupied" if "occupied" in str(res).lower() or "already" in str(res).lower() else str(res)
    for k, (kw, data, em) in enumerate(items[50:], start=51):
        r = call("addStickerToSet", {"user_id": OWNER, "name": name, "sticker": json.dumps(st(kw, em, 0))},
                 {"f0": ("0.png", data, "image/png")})
        if r is not True:
            return f"ошибка на {kw}: {r}"
        if k % 20 == 0:
            print(f"  загружено {k} из {len(items)}")
        time.sleep(0.3)
    return True


def replace_all(name, existing, items):
    """Заменяет картинки в готовом наборе на месте — порядок и имя сохраняются."""
    for k, ((kw, data, em), old) in enumerate(zip(items, existing["stickers"]), start=1):
        st = {"sticker": "attach://f0", "format": "static", "emoji_list": [em], "keywords": [kw]}
        r = call("replaceStickerInSet", {"user_id": OWNER, "name": name, "old_sticker": old["file_id"],
                                         "sticker": json.dumps(st)}, {"f0": ("0.png", data, "image/png")})
        if r is not True:
            print(f"  ошибка на {kw}: {r}")
            sys.exit(1)
        if k % 20 == 0:
            print(f"  обновлено {k} из {len(items)}")
        time.sleep(0.3)
    print(f"  обновлено: {len(items)} шт.")


def upload(prefix, bot, title, items, update=False):
    """Telegram не даёт снова занять имя удалённого набора, поэтому пробуем prefix, prefix2, prefix3…
    Бот ищет набор в том же порядке и берёт первый полный."""
    for v in ["", "2", "3", "4", "5"]:
        name = f"{prefix}{v}_by_{bot}"
        existing = call("getStickerSet", {"name": name})
        if isinstance(existing, dict) and existing.get("name") == name:
            have = len(existing["stickers"])
            if have > len(items):
                # иконки убрали из списка: лишние стикеры удаляем с конца, а картинки обновляем по порядку
                print(f"{name}: лишние ({have} → {len(items)}) — удаляю и обновляю картинки")
                for st in existing["stickers"][len(items):]:
                    r = call("deleteStickerFromSet", {"sticker": st["file_id"]})
                    if r is not True:
                        print(f"  ошибка удаления: {r}")
                        sys.exit(1)
                    time.sleep(0.3)
                existing = call("getStickerSet", {"name": name})
                update = True
            if have < len(items) and have > 0:
                print(f"{name}: дописываю новые ({have} → {len(items)})")
                for kw, data, em in items[have:]:
                    st = {"sticker": "attach://f0", "format": "static", "emoji_list": [em], "keywords": [kw]}
                    r = call("addStickerToSet", {"user_id": OWNER, "name": name, "sticker": json.dumps(st)},
                             {"f0": ("0.png", data, "image/png")})
                    if r is not True:
                        print(f"  ошибка на {kw}: {r}")
                        sys.exit(1)
                    time.sleep(0.3)
                existing = call("getStickerSet", {"name": name})
            if len(existing["stickers"]) == len(items):
                if update:
                    print(f"{name}: обновляю картинки")
                    replace_all(name, existing, items)
                else:
                    print(f"{name}: уже есть и полный — готово")
                return
            print(f"{name}: есть, но неполный ({len(existing['stickers'])} из {len(items)}) — удаляю и беру следующее имя")
            call("deleteStickerSet", {"name": name})
            continue
        print(f"{name}: создаю ({len(items)} шт.)")
        res = try_create(name, title, items)
        if res is True:
            print(f"  готово: https://t.me/addemoji/{name}")
            return
        if res == "occupied":
            print("  имя занято (набор с ним удаляли) — пробую следующее")
            continue
        print(f"  ошибка: {res}")
        sys.exit(1)
    print("Не нашлось свободного имени")
    sys.exit(1)


def main(which):
    from ui_icons import ICONS, FALLBACK
    bot = call("getMe")["username"]
    # all — создать недостающее; grades / ui — создать или обновить картинки этого набора
    if which in ("all", "grades"):
        upload("grades", bot, "Оценки eMaktab", [(l, draw(l), fallback(l)) for l in labels()], which == "grades")
    if which in ("all", "packs"):
        upload("gpa", bot, "Оценки стопкой", [(l, draw_stack(l), fallback(l.split("x")[0])) for l in pack_labels()], which == "packs")
        upload("gpb", bot, "Оценки с точками", [(l, draw_dots(l), fallback(l.split("x")[0])) for l in pack_labels()], which == "packs")
    if which in ("all", "marks5"):
        upload("marks5", bot, "Оценки начальной школы", [(l, draw5(l), fallback5(l)) for l in labels5()], which == "marks5")
    def ui_png(k):
        f = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons", f"{k}.png")
        if not os.path.exists(f):
            print(f"нет картинки tools/icons/{k}.png")
            sys.exit(1)
        return png(Image.open(f).convert("RGBA").resize((100, 100)))

    if which in ("all", "ui"):
        upload("ui", bot, "Иконки бота", [(k, ui_png(k), FALLBACK[k]) for k in ICONS], which == "ui")

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "preview":
        sheet = Image.new("RGB", (12 * 104, 104), (33, 35, 40))
        for i, l in enumerate(["1", "4", "5", "7", "8", "10", "Б", "П", "35/40", "26/40", "18/25", "5/20"]):
            im = Image.open(io.BytesIO(draw(l)))
            sheet.paste(im, (i * 104 + 2, 2), im)
        sheet.save("emoji_preview.png")
        print(len(labels()), "значков")
    else:
        main(sys.argv[1] if len(sys.argv) > 1 else "all")
