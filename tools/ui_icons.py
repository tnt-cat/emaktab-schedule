"""Иконки интерфейса бота (второй набор премиум-эмодзи). Рисуются фигурами, в одном стиле:
цветной скруглённый квадрат и белый значок."""
from PIL import Image, ImageDraw, ImageFont

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
SYM = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
K = 4  # рисуем крупно и уменьшаем — так края гладкие
W = 100 * K

# Палитра по смыслу: синий — навигация и информация, зелёный — сделано, красный — плохо/пропуск,
# оранжевый — внимание, жёлтый — задачи и напоминания, фиолетовый — допы, серый — служебное.
C = {
    "blue": (47, 111, 219), "site": (0, 114, 188), "green": (78, 154, 46), "red": (208, 60, 60),
    "orange": (243, 144, 16), "amber": (232, 164, 0), "purple": (124, 92, 224), "gray": (107, 122, 144),
    "imp": (47, 111, 219), "hobby": (226, 72, 140),
}
WHITE = (255, 255, 255, 255)


def base(color):
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((4 * K, 4 * K, 96 * K, 96 * K), radius=18 * K, fill=color)
    return im, d


def s(*v):
    return [x * K for x in v]


def glyph(d, ch, size, font=SYM, dy=0, fill=None):
    fill = fill or WHITE
    f = ImageFont.truetype(font, size * K)
    b = d.textbbox((0, 0), ch, font=f)
    d.text(((W - (b[2] - b[0])) / 2 - b[0], (W - (b[3] - b[1])) / 2 - b[1] + dy * K), ch, font=f, fill=fill)


def calendar(d, color):
    d.rounded_rectangle(s(22, 26, 78, 80), radius=8 * K, fill=WHITE)
    d.rectangle(s(22, 40, 78, 44), fill=color)
    for x in (34, 66):
        d.rounded_rectangle(s(x - 3, 18, x + 3, 32), radius=3 * K, fill=WHITE)
    for y in (52, 66):
        for x in (32, 46, 60):
            d.rounded_rectangle(s(x, y, x + 8, y + 8), radius=2 * K, fill=color)


def book(d, color):
    d.polygon(s(18, 30, 48, 36, 48, 80, 18, 74), fill=WHITE)
    d.polygon(s(82, 30, 52, 36, 52, 80, 82, 74), fill=WHITE)
    for y in (46, 56, 66):
        d.line(s(24, y - 6 + 6, 42, y + 4), fill=color, width=3 * K)
        d.line(s(58, y + 4, 76, y - 6 + 6), fill=color, width=3 * K)


def school(d, color):
    d.polygon(s(50, 18, 84, 40, 16, 40), fill=WHITE)
    d.rectangle(s(22, 42, 78, 80), fill=WHITE)
    d.rounded_rectangle(s(43, 58, 57, 80), radius=3 * K, fill=color)
    for x in (28, 64):
        d.rectangle(s(x, 50, x + 8, 58), fill=color)
    d.ellipse(s(45, 26, 55, 36), fill=color)


def clock(d, color):
    d.ellipse(s(20, 20, 80, 80), fill=WHITE)
    d.line(s(50, 50, 50, 30), fill=color, width=6 * K)
    d.line(s(50, 50, 64, 58), fill=color, width=6 * K)
    d.ellipse(s(46, 46, 54, 54), fill=color)


def camera(d, color):
    d.rounded_rectangle(s(16, 32, 84, 76), radius=10 * K, fill=WHITE)
    d.rounded_rectangle(s(36, 24, 64, 36), radius=4 * K, fill=WHITE)
    d.ellipse(s(36, 40, 64, 68), fill=color)
    d.ellipse(s(42, 46, 58, 62), fill=WHITE)


def folder(d, color):
    d.rounded_rectangle(s(16, 26, 46, 40), radius=5 * K, fill=WHITE)
    d.rounded_rectangle(s(16, 34, 84, 78), radius=8 * K, fill=WHITE)
    d.line(s(16, 44, 84, 44), fill=color, width=3 * K)


def cap(d, color):
    d.polygon(s(50, 22, 88, 40, 50, 58, 12, 40), fill=WHITE)
    d.polygon(s(28, 48, 72, 48, 72, 68, 50, 76, 28, 68), fill=WHITE)
    d.line(s(50, 40, 80, 50, 80, 68), fill=WHITE, width=4 * K, joint="curve")
    d.ellipse(s(76, 66, 84, 74), fill=WHITE)
    d.line(s(28, 49, 72, 49), fill=color, width=3 * K)


def bell(d, color):
    d.pieslice(s(26, 20, 74, 70), 180, 360, fill=WHITE)
    d.rectangle(s(26, 44, 74, 66), fill=WHITE)
    d.polygon(s(18, 70, 82, 70, 74, 62, 26, 62), fill=WHITE)
    d.ellipse(s(43, 70, 57, 82), fill=WHITE)
    d.ellipse(s(46, 14, 54, 22), fill=WHITE)


def person(d, color):
    d.ellipse(s(36, 18, 64, 46), fill=WHITE)
    d.pieslice(s(20, 50, 80, 110), 180, 360, fill=WHITE)


def bars(d, color):
    for i, (x, h) in enumerate(((22, 26), (42, 44), (62, 60))):
        d.rounded_rectangle(s(x, 80 - h, x + 16, 80), radius=3 * K, fill=WHITE)


def lines(d, color):
    for y in (30, 50, 70):
        d.ellipse(s(18, y - 5, 28, y + 5), fill=WHITE)
        d.rounded_rectangle(s(34, y - 4, 82, y + 4), radius=4 * K, fill=WHITE)


def plus(d, color):
    d.rounded_rectangle(s(42, 20, 58, 80), radius=4 * K, fill=WHITE)
    d.rounded_rectangle(s(20, 42, 80, 58), radius=4 * K, fill=WHITE)


def warning(d, color):
    d.polygon(s(50, 16, 88, 82, 12, 82), fill=WHITE)
    d.rounded_rectangle(s(45, 38, 55, 64), radius=4 * K, fill=color)
    d.ellipse(s(44, 68, 56, 78), fill=color)


def pencil(d, color):
    # карандаш по диагонали
    d.polygon(s(66, 18, 82, 34, 40, 76, 24, 60), fill=WHITE)
    d.polygon(s(24, 60, 40, 76, 18, 82), fill=WHITE)
    d.line(s(60, 24, 76, 40), fill=color, width=4 * K)


def target(d, color):
    d.ellipse(s(18, 18, 82, 82), fill=WHITE)
    d.ellipse(s(29, 29, 71, 71), fill=color)
    d.ellipse(s(40, 40, 60, 60), fill=WHITE)
    d.ellipse(s(46, 46, 54, 54), fill=color)


def trend(d, color):
    d.line(s(18, 72, 40, 50, 56, 62, 80, 32), fill=WHITE, width=8 * K, joint="curve")
    d.polygon(s(84, 26, 84, 46, 64, 28), fill=WHITE)


def level(n):
    def f(d, color):
        for i in range(3):
            x = 22 + i * 20
            h = 22 + i * 18
            fill = WHITE if i < n else (255, 255, 255, 90)
            d.rounded_rectangle(s(x, 80 - h, x + 14, 80), radius=3 * K, fill=fill)
    return f


def number(n):
    def f(d, color):
        glyph(d, str(n), 62, font=FONT)
    return f


def sym(ch, size=64, dy=0):
    def f(d, color):
        glyph(d, ch, size, dy=dy)
    return f


# Порядок важен: бот сопоставляет значки по порядку в наборе.
ICONS = [
    ("cal", "blue", calendar), ("hw", "blue", book), ("site", "site", school), ("done", "green", sym("✔")),
    ("miss", "red", sym("✖", 56)), ("wait", "gray", clock), ("photo", "gray", camera), ("proj", "amber", folder),
    ("dop", "purple", cap), ("rem", "amber", clock), ("bell", "amber", bell), ("prof", "blue", person),
    ("gear", "gray", sym("⚙", 70)), ("warn", "orange", warning), ("grade", "blue", pencil),
    ("chart", "blue", bars), ("list", "blue", lines), ("update", "blue", sym("↻", 70)),
    ("party", "green", sym("★", 66)), ("sick", "red", plus), ("trend", "blue", trend),
    ("d1", "green", level(1)), ("d2", "amber", level(2)), ("d3", "red", level(3)),
    # важность — один цвет, отличается только цифрой; 5 — допы, их цвет
    ("i1", "imp", number(1)), ("i2", "imp", number(2)), ("i3", "imp", number(3)),
    ("i4", "imp", number(4)), ("i5", "purple", number(5)),
    ("hobby", "hobby", target),  # новые — только в конец, порядок важен
    # для кнопок; рисуются только в ui_outline.py
    ("back", "blue", None), ("next", "blue", None), ("paint", "blue", None), ("edit", "blue", None),
    ("num", "blue", None), ("star", "amber", None), ("box", "gray", None),
    # нарисованы пользователем (tools/icons/<ключ>.png)
    ("house", "blue", None),
    ("globe", "blue", None),
    ("trophy", "blue", None),
    ("okc", "blue", None),
    ("plus", "blue", None),
    ("minus", "blue", None),
    ("eyeoff", "blue", None),
    ("trash", "blue", None),
    ("clip", "blue", None),
    ("doc", "blue", None),
    ("clock", "blue", None),
    ("calclock", "blue", None),
    ("alert", "blue", None),
    ("question", "blue", None),
    ("clap", "blue", None),
    ("confused", "blue", None),
    ("books", "blue", None),
    ("package", "blue", None),
    ("today", "blue", None),
    ("wave", "blue", None),
    ("shield", "blue", None),
    ("users", "blue", None),
    ("door", "blue", None),
    ("save", "blue", None),
    ("scroll", "blue", None),
    ("beach", "blue", None),
    ("timer", "blue", None),
    ("tag", "blue", None),
    ("lock", "blue", None),
    ("unlock", "blue", None),
    ("noentry", "blue", None),
    ("notebook", "blue", None),
    ("key", "blue", None),
    ("broom", "blue", None),
    ("siren", "blue", None),
    ("sub_alg", "blue", None),
    ("sub_geom", "blue", None),
    ("sub_phys", "blue", None),
    ("sub_chem", "blue", None),
    ("sub_bio", "blue", None),
    ("sub_inf", "blue", None),
    ("sub_eng", "blue", None),
    ("sub_rus", "blue", None),
    ("sub_uzb", "blue", None),
    ("sub_lit", "blue", None),
    ("sub_histuz", "blue", None),
    ("sub_world", "blue", None),
    ("sub_geo", "blue", None),
    ("sub_pe", "blue", None),
    ("sub_vosp", "blue", None),
    ("sub_ndp", "blue", None),
    ("sub_ogp", "blue", None),
    ("sub_ub", "blue", None),
    ("sub_fak", "blue", None),
    ("sub_math", "blue", None),
    ("sub_nat", "blue", None),
    ("sub_izo", "blue", None),
    ("sub_music", "blue", None),
    ("sub_tech", "blue", None),
    ("sub_read", "blue", None),
    ("calc", "blue", None),
    ("earth", "blue", None),
    ("books2", "blue", None),
    ("cap", "blue", None),
    ("hourglass", "blue", None),
    ("micro", "blue", None),
    ("telescope", "blue", None),
    ("microbe", "blue", None),
    ("monitor", "blue", None),
    ("map", "blue", None),
    ("trophy2", "blue", None),
    ("calendar2", "blue", None),
    ("docpen", "blue", None),
    ("bank", "blue", None),
    ("clock2", "blue", None),
    ("printer", "blue", None),
    ("folder", "blue", None),
    ("upload", "blue", None),
    ("download", "blue", None),
    ("trash2", "blue", None),
    ("gear2", "blue", None),
    ("wrench", "blue", None),
    ("megaphone", "blue", None),
    ("bell2", "blue", None),
    ("pin", "blue", None),
]

FALLBACK = {
    "cal": "📅", "hw": "📖", "site": "🏫", "done": "✅", "miss": "❌", "wait": "⏳", "photo": "📷", "proj": "📂",
    "dop": "🎓", "rem": "⏰", "bell": "🔔", "prof": "👤", "gear": "⚙️", "warn": "⚠️", "grade": "📝", "chart": "📊",
    "list": "📋", "update": "🔄", "party": "🎉", "sick": "🏥", "trend": "🔮", "d1": "🟢", "d2": "🟡", "d3": "🔴",
    "i1": "1️⃣", "i2": "2️⃣", "i3": "3️⃣", "i4": "4️⃣", "i5": "5️⃣", "hobby": "🎯",
    "back": "◀️", "next": "▶️", "paint": "🎨", "edit": "✏️", "num": "🔢", "star": "⭐", "box": "⬜",
    "house": "🏠", "globe": "🌐", "trophy": "🏆", "okc": "✔️", "plus": "➕", "minus": "➖", "eyeoff": "🙈", "trash": "🗑", "clip": "📎", "doc": "📄", "clock": "🕓", "calclock": "🗓", "alert": "❗", "question": "❓", "clap": "👏", "confused": "😕", "books": "📚", "package": "📦", "today": "📆", "wave": "👋",
    "shield": "🛡", "users": "👥", "door": "🚪", "save": "💾", "scroll": "📜", "beach": "🏖", "timer": "⏱", "tag": "🏷",
    "lock": "🔒", "unlock": "🔓", "noentry": "⛔", "notebook": "📒", "key": "🔑", "broom": "🧹", "siren": "🚨",
    "sub_alg": "➗", "sub_geom": "📐", "sub_phys": "⚛️", "sub_chem": "🧪", "sub_bio": "🧬", "sub_inf": "💻", "sub_eng": "🔤", "sub_rus": "🔠", "sub_uzb": "🇺🇿", "sub_lit": "🪶", "sub_histuz": "🕌", "sub_world": "🏛", "sub_geo": "🌏", "sub_pe": "⚽", "sub_vosp": "🤲", "sub_ndp": "🪖", "sub_ogp": "⚖️", "sub_ub": "📈", "sub_fak": "💡", "sub_math": "🟰", "sub_nat": "🌱", "sub_izo": "🖌", "sub_music": "🎵", "sub_tech": "✂️", "sub_read": "👓", "calc": "🧮", "earth": "🌍", "books2": "📚", "cap": "🎓", "hourglass": "⏳", "micro": "🔬", "telescope": "🔭", "microbe": "🦠", "monitor": "🖥", "map": "🗺", "trophy2": "🏆", "calendar2": "📅", "docpen": "📝", "bank": "🏦", "clock2": "🕓", "printer": "🖨", "folder": "📁", "upload": "📤", "download": "📥", "trash2": "🗑", "gear2": "⚙️", "wrench": "🔧", "megaphone": "📢", "bell2": "🔔", "pin": "📌",
}


# Тестовая тема в цветах eMaktab: тёмно-синий фон, белые значки, жёлтые акценты.
NAVY, YELLOW = (35, 35, 91), (240, 240, 32)
YELLOW_GLYPH = {"done", "party", "bell", "warn", "i4", "i5", "hobby"}


def draw_icon(key, theme="default"):
    global WHITE
    for k, color, fn in ICONS:
        if k != key:
            continue
        if theme == "emaktab":
            saved = WHITE
            WHITE = (*YELLOW, 255) if k in YELLOW_GLYPH or k in ("d1", "d2", "d3") else (255, 255, 255, 255)
            try:
                im, d = base(NAVY)
                fn(d, NAVY)
            finally:
                WHITE = saved
        else:
            im, d = base(C[color])
            fn(d, C[color])
        return im.resize((100, 100), Image.LANCZOS)
    raise KeyError(key)


if __name__ == "__main__":
    import sys
    theme = sys.argv[1] if len(sys.argv) > 1 else "default"
    sheet = Image.new("RGB", (10 * 104 + 4, 3 * 104 + 4), (33, 35, 40))
    for i, (k, _, _) in enumerate(ICONS):
        im = draw_icon(k, theme)
        sheet.paste(im, (4 + (i % 10) * 104, 4 + (i // 10) * 104), im)
    sheet.save(f"ui_preview_{theme}.png")
    print(len(ICONS), "иконок")
