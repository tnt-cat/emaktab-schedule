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


def draw(label):
    im = Image.new("RGBA", (100, 100), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((4, 4, 96, 96), radius=14, fill=color(label))
    if "/" in label:
        n, m = label.split("/")
        center(d, n, ImageFont.truetype(FONT, 52), 50, 40)
        center(d, "/" + m, ImageFont.truetype(FONT, 26), 50, 80)
    else:
        center(d, label, ImageFont.truetype(FONT, 62 if len(label) == 1 else 50), 50, 50)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def fallback(label):
    return {GREEN: "🟩", ORANGE: "🟧", RED: "🟥", GRAY: "⬜"}[color(label)]


def call(method, data=None, files=None):
    while True:
        r = requests.post(f"{API}/{method}", data=data, files=files, timeout=60).json()
        if r.get("ok"):
            return r["result"]
        retry = r.get("parameters", {}).get("retry_after")
        if retry:
            print(f"  жду {retry} с (ограничение Telegram)")
            time.sleep(retry + 1)
            continue
        return r


def sticker(label, i):
    return {"sticker": f"attach://f{i}", "format": "static", "emoji_list": [fallback(label)], "keywords": [label]}


def main():
    me = call("getMe")
    name = f"grades_by_{me['username']}"
    print(f"Набор: {name}")
    existing = call("getStickerSet", {"name": name})
    if isinstance(existing, dict) and existing.get("name") == name:
        print("Набор уже есть — пересоздаю")
        call("deleteStickerSet", {"name": name})
        time.sleep(2)

    all_labels = labels()
    first = all_labels[:50]
    res = call("createNewStickerSet", {
        "user_id": OWNER, "name": name, "title": "Оценки eMaktab", "sticker_type": "custom_emoji",
        "stickers": json.dumps([sticker(l, i) for i, l in enumerate(first)]),
    }, {f"f{i}": (f"{i}.png", draw(l), "image/png") for i, l in enumerate(first)})
    if res is not True:
        print(f"Ошибка создания: {res}")
        sys.exit(1)
    for k, label in enumerate(all_labels[50:], start=51):
        r = call("addStickerToSet", {"user_id": OWNER, "name": name, "sticker": json.dumps(sticker(label, 0))},
                 {"f0": ("0.png", draw(label), "image/png")})
        if r is not True:
            print(f"Ошибка на {label}: {r}")
            sys.exit(1)
        if k % 20 == 0:
            print(f"  загружено {k} из {len(all_labels)}")
        time.sleep(0.3)
    got = call("getStickerSet", {"name": name})
    print(f"Готово: {len(got['stickers'])} значков. Ссылка: https://t.me/addemoji/{name}")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "preview":
        sheet = Image.new("RGB", (12 * 104, 104), (33, 35, 40))
        for i, l in enumerate(["1", "4", "5", "7", "8", "10", "Б", "П", "35/40", "26/40", "18/25", "5/20"]):
            im = Image.open(io.BytesIO(draw(l)))
            sheet.paste(im, (i * 104 + 2, 2), im)
        sheet.save("emoji_preview.png")
        print(len(labels()), "значков")
    else:
        main()
