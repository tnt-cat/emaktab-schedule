# Проверка разбора структуры книги (books/book.py) на придуманных страницах: python3 books/book_test.py
import re
import os, sys
os.environ.update(BOT_TOKEN="x", OWNER_ID="1", GITHUB_REPOSITORY="a/b", BOOK_ID="1", BOOK_CALLBACK="http://x")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import book
L = lambda y, t: (0.1, y, 0.8, y + 0.02, t)
body = [L(0.3, "Какой-то длинный текст параграфа номер один"), L(0.5, "Ещё строка текста параграфа для объёма")]
lines = {
 1: [L(0.1, "Глава 1. Атомы"), L(0.3, "§1 Атом")],
 2: [L(0.1, "§1. Строение атома")] + body,
 3: body + [L(0.6, "Вопросы и задания"), L(0.65, "1. Что такое атом?")],
 4: [L(0.1, "Продолжение текста о молекулах второго параграфа")] + [L(0.55, "§ 2. Молекулы")] ,
 5: body + [L(0.7, "Вопросы и задания")],
 6: [L(0.4, "ГЛАВА II"), L(0.5, "Вещества")],
 7: [L(0.1, "§1. Простые вещества")] + body,
 8: body + [L(0.8, "Вопросы")],
 9: [L(0.1, "§2. Сложные вещества")] + body,
 10: body,
}
paras, heads = book.find_paras(lines, 10)
print(paras); print(heads)
print(book.para_parts(paras, heads, lines, 10))
print(book.chapter_num("Глава IV. Металлы"), book.chapter_num("II bob"), book.chapter_num("Глава 12"))
print(book.is_intro("Введение ........ 3"), book.is_intro("Kirish"))
# обычная книга без глав
ln = {i: [L(0.1, f"§{i}. Тема номер {i}")] + body for i in range(1, 9)}
ln[3] = body  # §3 не распознан
print(book.find_paras(ln, 8)[0])
# оглавление без номеров, с «Введением»
R = lambda y, t, pg: [(0.1, y, 0.5, y + 0.02, t), (0.85, y, 0.9, y + 0.02, str(pg))]
toc = {1: [(0.1, 0.06, 0.5, 0.08, "Содержание")] + R(0.2, "Введение", 3) + R(0.25, "Древние люди", 5) + R(0.3, "Первые государства", 8) + R(0.35, "Хорезм", 10)}
for i in range(2, 13): toc[i] = body
print(book.toc_paras(toc, 12, 0))
# оглавление с главами и сбросом нумерации
toc2 = {1: [(0.1, 0.06, 0.5, 0.08, "Содержание")] + R(0.15, "Глава 1. Атомы", 3) + R(0.2, "1. Атом", 4) + R(0.25, "2. Молекула", 6)
        + R(0.3, "Глава 2. Вещества", 8) + R(0.35, "1. Простые", 9) + R(0.4, "2. Сложные", 11)}
for i in range(2, 14): toc2[i] = body
print(book.toc_paras(toc2, 13, 0))


# ---------- правила (rules.py) и блоки вопросов: проверяется само ----------
from rules import block_kind, is_intro, squash  # noqa: E402

assert squash("ВОПРОСЫ И ЗА ДАНИЯ") == squash("Вопросы и задания")      # пробел внутри слова
assert block_kind("TЕМА")[0] is None and book.cyr("TЕМА") == "ТЕМА"     # латинская T
assert block_kind("ВОПРОСЫ И ЗАДАНИЯ")[0] == "q"
assert block_kind("АКТИВИРУЮЩИЕ ВОПРОСЫ И ЗАДАНИЯ")[0] == "other"       # разминка в начале темы — не вопросы
assert block_kind("ДЛЯ САМОСТОЯТЕЛЬНОЙ", "РАБОТЫ") == ("q", 2)          # заголовок в две строки
assert is_intro("Введение ....sssssss 3") and is_intro("Словарь терминов") and not is_intro("Тема 1. Клетка")
# заголовок из трёх кусков (по центру) и вопросы в двух местах темы: в середине и в конце
pg = [(0.1, 0.10, 0.9, 0.12, "Строка текста темы"), (0.40, 0.30, 0.60, 0.32, "ДЛЯ"), (0.30, 0.325, 0.70, 0.345, "САМОСТОЯТЕЛЬНОЙ"),
      (0.40, 0.35, 0.60, 0.37, "РАБОТЫ"), (0.1, 0.40, 0.9, 0.42, "1. Назовите виды сказок."), (0.1, 0.50, 0.9, 0.52, "ГЛОССАРИЙ"),
      (0.1, 0.55, 0.9, 0.57, "Сказка — вид фольклора."), (0.1, 0.70, 0.9, 0.72, "ВОПРОСЫ И ЗАДАНИЯ"), (0.1, 0.75, 0.9, 0.77, "1. Что такое сказка?")]
heads = book.block_heads(pg)
assert [h[1] for h in heads] == ["q", "other", "q"] and heads[0][2] == "ДЛЯ САМОСТОЯТЕЛЬНОЙ РАБОТЫ", heads
parts = book.para_parts({"1": [5, 5]}, {"1": (5, 0.05)}, {5: pg}, 5)
q = parts["1"]["q"]
assert len(q) == 2 and q[0][1] < 0.30 and 0.42 < q[0][2] < 0.50 and q[1][1] < 0.70, q   # до «Глоссария»; второй — до конца темы
assert book.lesson_ranges({"1": [6, 13], "3": [14, 20]}, {"1": (6, 0.06), "3": (14, 0.06)},
                          {6: [(0.1, 0.06, 0.9, 0.08, "УРОК 1–2. ПРАВА ЧЕЛОВЕКА")], 14: [(0.1, 0.06, 0.9, 0.08, "УРОК 3–4. ПРАВОВОЕ ПОЛОЖЕНИЕ")]}) == {"2": "1", "4": "3"}
print("✅ Правила разбора: двойники, заголовки в 2–3 строки, «Введение», блоки вопросов, «урок 1–2»")

# ---------- хранилище: путь и README ----------
import library  # noqa: E402

assert library.place({"subject": "ОГП", "grade": 10, "year": 2023}, "x.pdf")[0] == "Учебники/10 класс/ОГП - 10 класс (2023).pdf"
assert library.place({"subject": "Химия", "grade": None, "year": 2022}, "Kimyo 10-sinf.pdf") == ("Учебники/Разобрать/Kimyo 10-sinf.pdf", False)
assert library.place({"subject": "Английский язык", "grade": 10, "year": None}, "x.pdf") == ("Учебники/10 класс/Английский язык - 10 класс.pdf", True)  # года в книге нет — без года
md = library.readme([("Учебники/9 класс/Химия - 9 класс (2021).pdf", 3 * 1048576), ("Учебники/10 класс/ОГП - 10 класс (2023).pdf", 6 * 1048576), ("README.md", 100)])
assert md.index("### 9 класс") < md.index("### 10 класс") and "| ОГП - 10 класс (2023) | 6,0 МБ |" in md
print("✅ Хранилище: путь «Название - N класс (год)», «Разобрать», README по классам")

# ---------- поиск: мусор (rules.py) ----------
from rules import fix_mixed, is_garbage, junk_line  # noqa: E402

assert fix_mixed("kpacне cokpaщен диалекtu3mob English Mitsubishi café") == "красне сокращен диалектизмов English Mitsubishi café"  # чисто латинские не трогаем
assert fix_mixed("сердце, amé6a, инфузория") == "сердце, амеба, инфузория"  # «амёба» латиницей с é и 6
assert is_garbage("лииииинииниииии") and is_garbage("иининнин") and is_garbage("sssssssssessseessse")
assert not is_garbage("востребованность") and not is_garbage("лексикословообразовательный") and not is_garbage("синонимии")
assert junk_line("ta’lim markazi © uz") and junk_line("Respublika ta'lim markazi") and not junk_line("Пустыня — это не обязательно песок")
assert book.HYPHEN_GAP.sub(r"\1\2", "письменно предложе- ние: и северо-запад") == "письменно предложение: и северо-запад"
print("✅ Поиск: латиница в русских словах, узоры, водяные знаки, разорванные переносы")

# ---------- обрезка по картинке: граница — в пустой полоске между строками ----------
from PIL import Image, ImageDraw  # noqa: E402

im = Image.new("RGB", (400, 1000), "white")
dr = ImageDraw.Draw(im)
dr.rectangle((20, 480, 380, 497), fill="black")   # строка выше (низ на 0,497)
dr.rectangle((20, 503, 380, 520), fill="black")   # строка ниже (верх на 0,503)
y = book.snap_row(im, 0.506)  # по координатам граница попала бы в нижнюю строку
assert 0.497 < y < 0.503, y
print("✅ Обрезка: граница сама уходит в пустую полоску между строками")

# ---------- самопроверка вырезок ----------
page = [(0.1, 0.10, 0.4, 0.125, "ТВОРЧЕСКОЕ"), (0.1, 0.13, 0.9, 0.15, "1. Чем закончилось восстание?"),
        (0.1, 0.16, 0.9, 0.18, "2. Что послужило причиной")]
flag, drop = book.crop_flag(im, (0, 0, 100, 40), book.crop_lines(page, 0.09, 0.127))
assert drop and "нет ни одной строки" in flag, flag  # обрывок плашки «ТВОРЧЕСКОЕ» — выбросить
assert book.crop_flag(im, (0, 0, 100, 90), book.crop_lines(page, 0.09, 0.19)) == (None, False)
cut = book.cut_lines(page, 0.09, 0.14)  # край проходит через середину строки «1. Чем…»
assert len(cut) == 1 and book.crop_flag(im, (0, 0, 100, 50), book.crop_lines(page, 0.09, 0.14), cut, "q")[1] is False
assert book.crop_flag(im, (0, 0, 100, 50), book.crop_lines(page, 0.09, 0.14), cut, "t")[1] is True  # у задания такая полоска — мусор
cut2 = book.cut_lines(page, 0.14, 0.17)
assert len(cut2) == 2 and book.crop_flag(im, (0, 0, 100, 30), page, cut2)[1] is True  # кусок чужого текста
g = book.gap_around(page, 0.155)
assert 0.15 <= g["lo"] < g["hi"] <= 0.16, g
# «ДЛЯ ИНФОРМАЦИИ» в правой колонке не обрывает блок вопросов в левой
two = {1: [(0.10, 0.08, 0.40, 0.10, "ТВОРЧЕСКОЕ ЗАДАНИЕ"), (0.62, 0.09, 0.90, 0.11, "ДЛЯ ИНФОРМАЦИИ")]
       + [(0.10, 0.12 + 0.02 * k, 0.42, 0.135 + 0.02 * k, f"{k + 1}. Вопрос про восстание номер {k + 1}?") for k in range(5)]
       + [(0.62, 0.12 + 0.02 * k, 0.90, 0.135 + 0.02 * k, "текст справа про события того года") for k in range(8)]}
pp = book.para_parts({"1": [1, 1]}, {"1": (1, 0.0)}, two, 1)
assert pp["1"]["q"] and pp["1"]["q"][0][2] > 0.2, pp
print("✅ Вырезки: обрывок заголовка выбрасывается, разрез строк замечается, чужая колонка не обрывает блок")

# ---------- память загрузок: то, что уже в Telegram, второй раз не грузится ----------
import tempfile  # noqa: E402
tmp = tempfile.mkdtemp()
files = []
for k in range(3):
    f = f"{tmp}/{k}.jpg"
    Image.new("RGB", (20, 20), (k * 40, 0, 0)).save(f)
    files.append(f)
sent = []
book.send_photos = lambda chunk, chat=None: (sent.extend(chunk), ([f"fid-{os.path.basename(p)}" for p in chunk], []))[1]
book.time.sleep = lambda s: None
book.FIDS.clear(); book.USED.clear()
assert book.upload(files) == ["fid-0.jpg", "fid-1.jpg", "fid-2.jpg"] and len(sent) == 3
sent.clear()
assert book.upload(files) == ["fid-0.jpg", "fid-1.jpg", "fid-2.jpg"] and not sent and len(book.USED) == 3
print("✅ Память загрузок: повторная обработка не грузит те же картинки")

# ---------- несколько каналов: пачки картинок расходятся по всем каналам ----------
many = []
for k in range(25):
    f = f"{tmp}/m{k}.jpg"
    Image.new("RGB", (20, 20), (k * 9, 50, 0)).save(f)
    many.append(f)
used_chats = []
book.send_photos = lambda chunk, chat=None: (used_chats.append(chat), ([f"x{os.path.basename(p)}" for p in chunk], []))[1]
book.CHATS = ["-1001", "-1002", "-1003"]
book.FIDS.clear()
got = book.upload(many)
assert len(got) == 25 and all(got) and sorted(set(used_chats)) == ["-1001", "-1002", "-1003"], used_chats
book.CHATS = [book.CHAT]
print("✅ Несколько каналов: картинки грузятся во все разом")

# ---------- задания: соседняя колонка, варианты ответа, одинаковые номера ----------
ls3 = [(0.10, 0.10 + 0.02 * k, 0.36, 0.115 + 0.02 * k, "текст левой колонки про что-то") for k in range(3)] \
    + [(0.10, 0.20, 0.36, 0.215, "1. В какой группе все местоиме-"), (0.10, 0.22, 0.36, 0.235, "ния указывают на предмет?")] \
    + [(0.39, 0.10 + 0.02 * k, 0.62, 0.115 + 0.02 * k, "средняя колонка текст текст") for k in range(12)]
assert book.side_bounds(ls3, (0.0, 1.0), 0.10, 0.195, 0.24, 0.20)[1] < 0.39  # средняя колонка отрезана
one = [(0.10, 0.20, 0.90, 0.215, "Задание 2. Группы крови у человека определяются аллелями")] + ls3[5:]
assert book.side_bounds(one, (0.0, 1.0), 0.10, 0.195, 0.24, 0.20) == (0.0, 1.0)  # строка задания идёт через «границу» — не режем
opts = {1: [(0.10, 0.10, 0.6, 0.115, "3. Укажите строку, где есть только синонимы."), (0.12, 0.12, 0.3, 0.135, "1) хорошо, плохо;"),
            (0.12, 0.14, 0.3, 0.155, "2) днём, ночью;"), (0.10, 0.16, 0.6, 0.175, "4. Укажите предложение с антонимами.")]}
assert [t[0] for t in book.find_tasks(opts)[1]] == ["3", "4"]  # «1)», «2)» — варианты ответа
print("✅ Задания: соседняя колонка отрезается, строку задания не режет, варианты ответа — не задания")

# ---------- учебные случаи из настоящих книг (books/cases/crops.json) ----------
# Каждый раз, когда ИИ по листам review находит плохую вырезку и чинит обрезку, сюда добавляется случай:
# строки той страницы + чего ждём. Так обрезка «учится» и не забывает старое: правка, ломающая прошлый случай, не пройдёт.
import json as _json  # noqa: E402
_cases = _json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cases", "crops.json")))
_blank = f"{tmp}/blank.jpg"
Image.new("RGB", (1121, 1600), "white").save(_blank)
book.WORK = tmp
_bad = []
for c in _cases:
    ls = {int(k): [tuple(l) for l in v] for k, v in c["lines"].items()}
    e = c["expect"]
    if c["kind"] == "q":
        n = max(ls)
        q = book.para_parts({"k": c["para"]}, {"k": (c["para"][0], 0.0)}, ls, n).get("k", {}).get("q", [])
        ok = bool(q) or e.get("count_min", 1) == 0
        if ok and "first_bottom_min" in e: ok = q[0][2] >= e["first_bottom_min"]
        if ok and "first_right_max" in e: ok = q[0][4] <= e["first_right_max"]
        if ok and "first_bottom_max" in e: ok = q[0][2] <= e["first_bottom_max"]
        if ok and "last_bottom_min" in e: ok = q[-1][2] >= e["last_bottom_min"]
        if ok and "no_top_on" in e: ok = not any(s[0] == e["no_top_on"] and s[1] < 0.05 for s in q)  # нет «продолжения» сверху страницы
        if ok and "count_min" in e: ok = len(q) >= e["count_min"]
        if ok and "first_right_min" in e: ok = q[0][4] >= e["first_right_min"]
        got = q
    elif c["kind"] == "t":
        book.REVIEW.clear()
        pages = [_blank] * max(ls)
        tasks = book.find_tasks(ls)
        book.crop_tasks(pages, ls, tasks)
        boxes = [r[5] for r in book.REVIEW if r[1].endswith(f"-{e['task']}") and not r[4]]
        ok = bool(boxes)
        if ok and "right_max" in e: ok = boxes[0][2] <= e["right_max"]
        if ok and "right_min" in e: ok = boxes[0][2] >= e["right_min"]
        if ok and "bottom_max" in e: ok = boxes[0][3] <= e["bottom_max"]
        if ok and "bottom_min" in e: ok = boxes[0][3] >= e["bottom_min"]
        if ok and "left_min" in e: ok = boxes[0][0] >= e["left_min"]
        got = boxes[:1]
    elif c["kind"] == "answers":
        got = book.answers_start(ls)
        ok = got == e["start"] and not any(p >= e["start"] for p in book.find_tasks(ls))
    elif c["kind"] == "paras":
        got = sorted(book.find_paras({i: ls.get(i, []) for i in range(1, max(ls) + 1)}, max(ls))[0])
        ok = all(k in got for k in e["keys"])
    elif c["kind"] == "head":
        got = book.head_up(ls[e["page"]], e["y"])
        ok = got <= e["y_max"]
    elif c["kind"] == "tasks_nums":
        got = [t[0] for t in book.find_tasks(ls).get(e["page"], [])]
        ok = got[:len(e["nums"])] == e["nums"]
    elif c["kind"] == "toc":
        got = len(book.toc_paras(ls, e["n"], 0)[0])
        ok = got >= e["min"]
    elif c["kind"] == "tasks_not":
        tl = [l for l in ls[e["page"]] if l[4].startswith(e["text"])]
        got = [t for t in book.find_tasks(ls).get(e["page"], []) if any(abs(t[2] - l[1]) < 1e-6 for l in tl)]
        ok = bool(tl) and not got
    else:
        tasks = book.find_tasks(ls)
        paren = {(round(l[0], 3), round(l[1], 3)) for p in ls.values() for l in p if re.match(r"^\d{1,2}\)", l[4].strip())}
        got = [t for v in tasks.values() for t in v if (round(t[1], 3), round(t[2], 3)) in paren]
        ok = not got
    if not ok:
        _bad.append(f"{c['name']}: {got}")
assert not _bad, "\n".join(_bad)
print(f"✅ Учебные случаи вырезок: {len(_cases)} из настоящих книг")

# ---------- язык распознавания: кириллическая книга — без узбекской латинской модели ----------
_real_ocr = book.ocr
class _Fake:
    def __call__(self, img): return [{"t": "Какие задания выполняются на уроке русского языка"}]
    def cache_clear(self): pass
book.ocr = _Fake()
os.environ.pop("OCR_LANGS", None)
book.pick_ocr_langs(["x"] * 20, list(range(1, 21)))
assert os.environ.get("OCR_LANGS") == "rus+eng"
os.environ.pop("OCR_LANGS", None)
book.ocr = _real_ocr
print("✅ Распознавание: кириллическая книга — rus+eng")

# ---------- блоки-чтение, части учебника, «Другое», коллаж ----------
from rules import named_block  # noqa: E402
assert named_block("Для размышления") == "think" and named_block("[Р Для размышления") == "think" and named_block("Сокровищница мудр") == "wise"
assert named_block("для размышления.") is None and named_block("«Сокровищница мудрости».") is None  # строки текста, не плашки
assert library.place({"subject": "Литература", "grade": 10, "year": 2022, "part": 1}, "x.pdf")[0] == "Учебники/10 класс/Литература - 10 класс, часть 1 (2022).pdf"
assert library.place({"subject": None, "grade": None, "year": None}, "usmanov.pdf") == ("Учебники/Другое/usmanov.pdf", True)  # не школьный
print("✅ «Для размышления»/«Сокровищница» — плашки, а не строки текста; часть учебника и папка «Другое» в хранилище")
from PIL import Image as _I, ImageDraw as _D  # noqa: E402
_pg = _I.new("RGB", (600, 850), "white")
_D.Draw(_pg).rectangle((100, 400, 420, 418), fill=(231, 80, 110))           # плашка: цветная полоса на белом
_D.Draw(_pg).rectangle((0, 600, 600, 780), fill=(60, 160, 60))              # большая цветная картинка — не плашка
bars = book.color_bars(_pg)
assert len(bars) == 1 and abs(bars[0][0] - 400 / 850) < 0.01, bars
print("✅ Цветные плашки на странице находятся, картинки за них не считаются")
_cw = tempfile.mkdtemp()
book.WORK = _cw
_pages, _lines, _heads, _paras = [], {}, {}, {}
for i in range(1, 7):
    im = _I.new("RGB", (600, 850), (250, 240, 230))
    _D.Draw(im).rectangle((0, 0, 600, 380), fill=(90 + i * 20, 120, 160))  # картинка над «ТЕМА N»
    f = f"{_cw}/p-{i}.jpg"; im.save(f); _pages.append(f)
    _lines[i] = [(0.4, 0.45, 0.6, 0.48, f"ТЕМА {i}"), (0.2, 0.52, 0.8, 0.55, "Название темы номер"),
                 (0.1, 0.70, 0.9, 0.72, "АКТИВИРУЮЩИЕ ВОПРОСЫ И ЗАДАНИЯ"), (0.1, 0.74, 0.9, 0.76, "1. Какие черты эпохи вы знаете и почему они важны сегодня?")]
    _paras[str(i)] = [i, i]; _heads[str(i)] = (i, 0.45)
_col = book.collage(_pages, _paras, _heads, _lines, "Всемирная история - 10 класс (2022)")
assert _col and len(_col) == 6 and all(os.path.exists(p) and _I.open(p).size == (640, 640) for _, p in _col)  # квадраты
assert book.collage(_pages, _paras, {"1": (1, 0.45)}, _lines, "x") is None  # заголовков почти нет — коллажа нет
_top = {i: [(0.1, 0.05, 0.9, 0.08, "НАЗВАНИЕ ТЕМЫ"), (0.1, 0.12, 0.9, 0.14, "Обычный абзац текста темы, который идёт сразу под названием.")] for i in range(1, 7)}
assert book.collage(_pages, _paras, {str(i): (i, 0.05) for i in range(1, 7)}, _top, "x") is None  # тема без картинки сверху — коллажа нет
print("✅ Коллаж тем: квадрат на каждую тему; без картинок над темами или без заголовков — не делается")

# ---------- водяные знаки сайтов: вырезаются из самого PDF, остальной текст на месте ----------
import pikepdf  # noqa: E402
import subprocess  # noqa: E402
_wm = os.path.join(tmp, "wm.pdf")
_doc = pikepdf.new()
_font = pikepdf.Dictionary(Type=pikepdf.Name.Font, Subtype=pikepdf.Name.Type1, BaseFont=pikepdf.Name.Helvetica)
for _k in range(2):
    _c = (b"BT /F1 9 Tf 400 820 Td (skachano s saita www.idum.uz) Tj ET "  # знак сайта сверху (латиницей — у Helvetica нет кириллицы)
          b"q 1 0 0 1 50 700 cm BT /F1 12 Tf 0 0 Td (Respublika ta'lim markazi) Tj 0 -20 Td (Uchebnik dlya shkoly) Tj ET Q")
    _doc.pages.append(pikepdf.Page(pikepdf.Dictionary(Type=pikepdf.Name.Page, MediaBox=[0, 0, 595, 842],
                                                     Resources=pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=_font)),
                                                     Contents=_doc.make_stream(_c))))
_doc.save(_wm)
import rules as _rules  # noqa: E402
_rules.WATERMARK_SET.append(_rules.squash("skachano s saita"))  # латинская запись того же знака — только для проверки
assert book.unmark(_wm) == 2
_txt = subprocess.run(["pdftotext", _wm, "-"], capture_output=True, text=True).stdout
assert "idum" not in _txt and "skachano" not in _txt and "Uchebnik dlya shkoly" in _txt and "Respublika" in _txt, _txt
assert book.unmark(_wm) == 0  # знаков больше нет — файл не трогаем
print("✅ Водяные знаки сайтов: вырезаются из PDF, текст страницы и знак издателя на месте")

# ---------- русский 10: задания по значкам, а «1.», «2.» под значком — предложения упражнения ----------
_ic = {p: [(1, 0.07, 0.10, 0), (2, 0.07, 0.50, 1)] for p in range(1, 31)}  # по 2 значка на 30 страницах
_num = {p: [("1", 0.10, 0.20), ("2", 0.10, 0.25), ("1", 0.10, 0.60)] for p in range(1, 31)}  # номера под значками
assert book.prefer_icons(_num, _ic)
_hdr = {p: [(1, 0.07, 0.03, 0)] for p in range(1, 61)}  # значок-украшение в шапке страницы (химия)
_num2 = {p: [("1", 0.6, 0.02), ("2", 0.6, 0.025)] for p in range(1, 61)}  # номера выше значка / в другой колонке
assert not book.prefer_icons(_num2, _hdr)
print("✅ Значки заданий: русский — по значкам (номера под значками — пункты), значки-украшения не мешают")

# ---------- названия тем (для «воспит тема семья») ----------
book.TOC_TITLES.clear()
book.TOC_TITLES.update({"1": "Устное народное творчество ........ 5", "2": "2. Новеллистические сказки 12"})
_t = book.para_titles({"1": [5, 6], "2": [12, 14], "3": [15, 16]}, {"3": (15, 0.10)},
                      {15: [(0.1, 0.10, 0.8, 0.13, "§ 3. СЕМЬЯ - ОСНОВА"), (0.1, 0.135, 0.8, 0.165, "СЧАСТЬЯ"),
                            (0.1, 0.18, 0.9, 0.195, "Обычный текст темы, мелким шрифтом.")]})
assert _t == {"1": "Устное народное творчество", "2": "Новеллистические сказки", "3": "СЕМЬЯ - ОСНОВА СЧАСТЬЯ"}, _t
book.TOC_TITLES.clear()
print("✅ Названия тем: из оглавления (без номера и страницы) и из заголовка в 2 строки, без текста под ним")

# ---------- поля вырезок одинаковые со всех сторон (01.12) ----------
from PIL import Image as _I, ImageDraw as _D
_im = _I.new("RGB", (1000, 1400), "white")
_d = _D.Draw(_im)
_d.rectangle((300, 300, 500, 340), fill="black")   # само задание
_d.line((560, 250, 560, 450), fill="black", width=2)  # край таблицы соседней колонки (тонкая черта у края рамки)
_d.rectangle((0, 260, 120, 270), fill=(240, 80, 120))  # кусок соседа над рамкой, отрезанный ею
_b = book.fit_box(_im, (0, 265, 561, 420))
_pad = round(0.015 * 1000)
assert _b == (300 - _pad, 300 - _pad, 501 + _pad, 341 + _pad), _b
_im2 = _I.new("RGB", (1000, 1400), "white")
_D.Draw(_im2).rectangle((100, 500, 900, 560), fill="black")  # рамка режет строку справа — дотягивается до конца
assert book.fit_box(_im2, (80, 480, 880, 600))[2] >= 900
_im3 = _I.new("RGB", (1000, 1400), "white")
_d3 = _D.Draw(_im3)
_d3.rectangle((300, 590, 700, 640), fill="black")  # числитель дроби и строка задания — рамка задела верх
_d3.rectangle((300, 660, 500, 668), fill="black")  # знаменатель
_b3 = book.fit_box(_im3, (0, 600, 1000, 700))
assert _b3[1] < 590 and _b3[3] > 668, _b3  # большой кусок у края — само задание: дотягиваем, а не выкидываем
_im4 = _I.new("RGB", (1000, 1400), "white")
_d4 = _D.Draw(_im4)
_d4.rectangle((100, 1100, 900, 1200), fill="black")   # конец темы
_d4.rectangle((480, 1330, 520, 1345), fill="black")   # номер страницы «282»
assert book.fit_box(_im4, (0, 1050, 1000, 1400))[3] < 1300
print("✅ Поля вырезок: поджимаются к содержимому, со всех сторон одинаковые, без чужих кусков у края")

# ---------- Усманов: «26-5. Проценты» — это «26-§» (распознавание путает §) ----------
assert any(m.group(1) == "26" for rx in book.PARA for m in rx.finditer("26-5. Проценты"))
assert not any(rx.match("26-5 = 21") for rx in book.PARA)
print("✅ Темы: «N-§» с § как 5, 8, 3 или $ — тоже тема")

# ---------- картинки из книги: подписи и наборы по темам (02.12) ----------
_paras = {"24": [50, 53], "25": [53, 56]}
assert book.topic_of(_paras, 53) == "25" and book.topic_of(_paras, 51) == "24" and book.topic_of(_paras, 70) is None
_items = [("24", 50, "a"), ("24", 52, "b"), ("25", 54, "c")] + [(None, 70, f"x{i}") for i in range(12)]
_g = book.pic_groups(_items, "Биология", 2)
assert [c for c, _ in _g] == ["Биология · п24 · стр. 48–50", "Биология · п25 · стр. 52", "Биология · стр. 68", "Биология · стр. 68"], _g
assert [len(i) for _, i in _g] == [2, 1, 10, 2]
print("✅ Картинки: тема по странице, набор на тему (по 10), без темы — по страницам, подпись «Книга · п24 · стр.»")
