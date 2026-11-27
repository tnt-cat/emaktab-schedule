# Проверка разбора структуры книги (tools/book.py) на придуманных страницах: python3 test/book_test.py
import os, sys
os.environ.update(BOT_TOKEN="x", OWNER_ID="1", GITHUB_REPOSITORY="a/b", BOOK_ID="1", BOOK_CALLBACK="http://x")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))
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
print(bool(book.INTRO.match("Введение ........ 3")), bool(book.INTRO.match("Kirish")))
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
