"""Тестовая тема иконок в стиле «линии»: белый фон, тёмно-синие контуры,
иногда заливка жёлтым, зелёным или красным."""
from PIL import Image, ImageDraw, ImageFont

K = 4
W = 100 * K
N = (35, 35, 91)          # тёмно-синие линии
Y = (240, 236, 32)        # жёлтый
G = (78, 170, 60)         # зелёный
R = (222, 62, 62)         # красный
WH = (255, 255, 255)
LW = 6                    # толщина линий
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def s(*v):
    return [x * K for x in v]


def line(d, *pts, w=LW, fill=N):
    d.line(s(*pts), fill=fill, width=w * K, joint="curve")
    for i in range(0, len(pts), 2):  # круглые концы
        x, y = pts[i], pts[i + 1]
        d.ellipse(s(x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=fill)


def rrect(d, box, r=8, fill=None, w=LW):
    d.rounded_rectangle(s(*box), radius=r * K, fill=fill, outline=N, width=w * K)


def circle(d, cx, cy, r, fill=None, w=LW):
    d.ellipse(s(cx - r, cy - r, cx + r, cy + r), fill=fill, outline=N, width=w * K)


def poly(d, pts, fill=None, w=LW):
    if fill:
        d.polygon(s(*pts), fill=fill)
    p = list(pts) + list(pts[:2])
    line(d, *p, w=w)


def text(d, t, size, cx=50, cy=50, fill=N):
    f = ImageFont.truetype(FONT, size * K)
    b = d.textbbox((0, 0), t, font=f)
    d.text((cx * K - (b[2] - b[0]) / 2 - b[0], cy * K - (b[3] - b[1]) / 2 - b[1]), t, font=f, fill=fill)


# ---------- иконки ----------
def cal(d):
    rrect(d, (20, 26, 80, 80))
    line(d, 20, 40, 80, 40)
    line(d, 34, 18, 34, 30)
    line(d, 66, 18, 66, 30)
    d.rounded_rectangle(s(56, 56, 70, 70), radius=3 * K, fill=Y, outline=N, width=4 * K)
    for x, y in ((32, 52), (44, 52), (32, 64), (44, 64)):
        d.ellipse(s(x - 3, y - 3, x + 3, y + 3), fill=N)


def hw(d):
    poly(d, (50, 32, 50, 80, 16, 74, 16, 26), fill=WH)
    poly(d, (50, 32, 50, 80, 84, 74, 84, 26), fill=WH)
    for y in (40, 52, 64):
        line(d, 24, y - 2, 42, y + 2, w=4)
        line(d, 58, y + 2, 76, y - 2, w=4)


def site(d):
    poly(d, (50, 16, 86, 40, 14, 40), fill=Y)
    rrect(d, (22, 40, 78, 82), r=3)
    rrect(d, (42, 60, 58, 82), r=3, fill=N)
    rrect(d, (28, 48, 38, 58), r=2, w=4)
    rrect(d, (62, 48, 72, 58), r=2, w=4)


def done(d):
    circle(d, 50, 50, 32, fill=G)
    line(d, 35, 51, 46, 62, 66, 38, w=8, fill=WH)


def miss(d):
    circle(d, 50, 50, 32, fill=R)
    line(d, 38, 38, 62, 62, w=8, fill=WH)
    line(d, 62, 38, 38, 62, w=8, fill=WH)


def wait(d):
    circle(d, 50, 50, 32)
    line(d, 50, 50, 50, 30)
    line(d, 50, 50, 64, 58)


def photo(d):
    rrect(d, (16, 32, 84, 78), r=10)
    poly(d, (36, 32, 42, 22, 58, 22, 64, 32))
    circle(d, 50, 55, 13, fill=Y)
    d.ellipse(s(70, 39, 76, 45), fill=N)


def proj(d):
    poly(d, (16, 28, 40, 28, 46, 36, 84, 36, 84, 78, 16, 78), fill=Y)
    line(d, 16, 46, 84, 46)


def dop(d):
    poly(d, (50, 22, 88, 40, 50, 58, 12, 40), fill=WH)
    poly(d, (28, 50, 28, 70, 50, 78, 72, 70, 72, 50))
    line(d, 50, 40, 80, 50, 80, 66)
    circle(d, 80, 70, 4, fill=Y, w=3)


def rem(d):
    circle(d, 50, 54, 28, fill=Y)
    line(d, 50, 54, 50, 38)
    line(d, 50, 54, 62, 60)
    line(d, 20, 30, 30, 20)
    line(d, 80, 30, 70, 20)
    line(d, 34, 80, 28, 86)
    line(d, 66, 80, 72, 86)


def bell(d):
    # купол
    d.pieslice(s(28, 20, 72, 64), 180, 360, fill=Y)
    d.polygon(s(28, 42, 72, 42, 76, 66, 24, 66), fill=Y)
    d.arc(s(28, 20, 72, 64), 180, 360, fill=N, width=LW * K)
    line(d, 28, 42, 24, 66)
    line(d, 72, 42, 76, 66)
    line(d, 16, 68, 84, 68)
    # язычок и ушко
    d.chord(s(42, 70, 58, 86), 0, 180, fill=N)
    line(d, 50, 13, 50, 20)


def prof(d):
    circle(d, 50, 36, 14, fill=Y)
    d.arc(s(22, 56, 78, 112), 180, 360, fill=N, width=LW * K)
    line(d, 22, 84, 78, 84)


def gear(d):
    import math
    pts = []
    for i in range(16):
        a = i * math.pi / 8
        r = 34 if i % 2 == 0 else 26
        pts += [50 + r * math.cos(a), 50 + r * math.sin(a)]
    poly(d, pts, fill=Y)
    circle(d, 50, 50, 10, fill=WH)


def warn(d):
    poly(d, (50, 16, 88, 82, 12, 82), fill=Y)
    line(d, 50, 40, 50, 60, w=8)
    d.ellipse(s(46, 67, 54, 75), fill=N)


def grade(d):
    poly(d, (66, 18, 82, 34, 40, 76, 24, 60), fill=Y)
    poly(d, (24, 60, 40, 76, 18, 82))
    line(d, 58, 26, 74, 42)


def chart(d):
    for x, h, c in ((16, 26, R), (40, 42, Y), (64, 58, G)):
        rrect(d, (x, 80 - h, x + 20, 80), r=3, fill=c, w=5)


def list_(d):
    for y in (30, 50, 70):
        circle(d, 23, y, 5, fill=Y, w=4)
        line(d, 36, y, 80, y)


def update(d):
    import math
    d.arc(s(22, 22, 78, 78), 60, 330, fill=N, width=LW * K)
    a = math.radians(330)
    ex, ey = 50 + 28 * math.cos(a), 50 + 28 * math.sin(a)
    tx, ty = -math.sin(a), math.cos(a)           # направление дуги в конце
    nx, ny = -ty, tx                               # перпендикуляр
    tip = (ex + tx * 12, ey + ty * 12)
    d.polygon(s(tip[0], tip[1], ex + nx * 10, ey + ny * 10, ex - nx * 10, ey - ny * 10), fill=N)


def party(d):
    import math
    pts = []
    for i in range(10):
        a = -math.pi / 2 + i * math.pi / 5
        r = 34 if i % 2 == 0 else 15
        pts += [50 + r * math.cos(a), 54 + r * math.sin(a)]
    poly(d, pts, fill=Y)


def sick(d):
    poly(d, (40, 18, 60, 18, 60, 40, 82, 40, 82, 60, 60, 60, 60, 82, 40, 82, 40, 60, 18, 60, 18, 40, 40, 40), fill=R)


def trend(d):
    line(d, 18, 74, 40, 52, 56, 64, 80, 34, w=7, fill=G)
    poly(d, (84, 26, 84, 46, 66, 30), fill=G, w=3)
    line(d, 14, 84, 86, 84, w=4)


def level(n, color):
    def f(d):
        for i in range(3):
            x, h = 16 + i * 24, 24 + i * 18
            rrect(d, (x, 80 - h, x + 20, 80), r=3, fill=color if i < n else WH, w=5)
    return f


def number(n, fill=WH, color=N):
    def f(d):
        circle(d, 50, 50, 32, fill=fill)
        text(d, str(n), 46, fill=color)
    return f


def hobby(d):
    circle(d, 50, 50, 32)
    circle(d, 50, 50, 21, fill=Y)
    circle(d, 50, 50, 10, fill=R, w=4)


def back(d):
    line(d, 74, 50, 28, 50, w=8)
    line(d, 48, 30, 28, 50, 48, 70, w=8)


def next_(d):
    line(d, 26, 50, 72, 50, w=8)
    line(d, 52, 30, 72, 50, 52, 70, w=8)


def paint(d):
    circle(d, 50, 50, 32, fill=WH)
    for (x, y, c) in ((38, 36, R), (58, 34, Y), (68, 52, G)):
        circle(d, x, y, 7, fill=c, w=3)
    circle(d, 42, 64, 7, fill=N, w=3)


def edit(d):
    poly(d, (62, 18, 82, 38, 40, 80, 20, 60), fill=Y)
    poly(d, (20, 60, 40, 80, 16, 84), fill=N)
    line(d, 54, 26, 74, 46)


def num(d):
    rrect(d, (14, 26, 86, 74), r=10)
    text(d, "123", 28)


def star(d):
    import math
    pts = []
    for i in range(10):
        r = 36 if i % 2 == 0 else 15
        a = -math.pi / 2 + i * math.pi / 5
        pts += [50 + r * math.cos(a), 54 + r * math.sin(a)]
    poly(d, pts, fill=Y)


def box(d):
    rrect(d, (22, 22, 78, 78), r=10)


DRAW = {
    "cal": cal, "hw": hw, "site": site, "done": done, "miss": miss, "wait": wait, "photo": photo, "proj": proj,
    "dop": dop, "rem": rem, "bell": bell, "prof": prof, "gear": gear, "warn": warn, "grade": grade,
    "chart": chart, "list": list_, "update": update, "party": party, "sick": sick, "trend": trend,
    "d1": level(1, G), "d2": level(2, Y), "d3": level(3, R),
    # важность растёт: белый → жёлтый → красный; 5 — допы, зелёный
    "i1": number(1), "i2": number(2), "i3": number(3, Y), "i4": number(4, R, WH), "i5": number(5, G, WH),
    "hobby": hobby,
    "back": back, "next": next_, "paint": paint, "edit": edit, "num": num, "star": star, "box": box,
}


LOGO = {"site": "emaktab.png"}  # иконки из готовых картинок (tools/assets)


def draw_outline(key):
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle(s(4, 4, 96, 96), radius=18 * K, fill=WH)
    if key in LOGO:
        import os
        pic = Image.open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "assets", LOGO[key])).convert("RGBA")
        box = 80 * K  # картинка вписывается в 80×80 по центру
        k = box / max(pic.size)
        pic = pic.resize((round(pic.size[0] * k), round(pic.size[1] * k)), Image.LANCZOS)
        im.alpha_composite(pic, ((W - pic.size[0]) // 2, (W - pic.size[1]) // 2))
    else:
        DRAW[key](d)
    return im.resize((100, 100), Image.LANCZOS)


if __name__ == "__main__":
    from ui_icons import ICONS
    sheet = Image.new("RGB", (10 * 104 + 4, 4 * 104 + 4), (33, 35, 40))
    for i, (k, _, _) in enumerate(ICONS):
        im = draw_outline(k)
        sheet.paste(im, (4 + (i % 10) * 104, 4 + (i // 10) * 104), im)
    sheet.save("ui_preview_outline.png")
    print("ok")
