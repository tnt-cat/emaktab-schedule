# Проверка разбора структуры книги (books/book.py) на придуманных страницах: python3 books/book_test.py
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
