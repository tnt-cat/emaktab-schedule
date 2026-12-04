"""Рабочие инструменты ИИ для книг: проверить обработку на настоящих книгах владельца, не запуская GitHub.

Книги качаются из релиза `books` (нужен `gh` с доступом к репозиторию), всё рабочее — в папке BOOKS_DEV
(по умолчанию ~/books-dev, в репозиторий не попадает). Короткие имена книг — books/dev/books.json.

  python3 books/dev/dev.py list                  какие книги есть в релизе и какие уже скачаны/разобраны
  python3 books/dev/dev.py probe world [bio …]   скачать, нарисовать страницы, прочитать строки (как на GitHub) — один раз
  python3 books/dev/dev.py parts all             темы и блоки по каждой книге: «вопросы 31/31, для размышления …»
  python3 books/dev/dev.py crops world           вырезать всё (задания, блоки, начала/концы тем) + самопроверка
  python3 books/dev/dev.py sheets world          листы-превью вырезок по текущему коду → смотреть Read'ом
  python3 books/dev/dev.py review world          настоящие листы бота с последней обработки на GitHub (релиз review)
  python3 books/dev/dev.py look world 64         одна страница: строки и что из неё вырезалось
  python3 books/dev/dev.py collage world         коллаж тем (квадраты) + превью альбома
  python3 books/dev/dev.py cases                 пересобрать учебные случаи books/cases/crops.json (книги из probe)
  python3 books/dev/dev.py smoke world           вся обработка book.main() без сети (отчёт вместо отправки боту)

После правки book.py/rules.py: parts all → crops/sheets у тех книг, которых касалось → book_test.py → BOOK_V.
"""
import glob
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BOOKS = os.path.dirname(HERE)
REPO = os.environ.get("GH_REPO", "tnt-cat/emaktab-schedule")
DEV = os.path.expanduser(os.environ.get("BOOKS_DEV", "~/books-dev"))
os.environ.update(BOT_TOKEN="x", OWNER_ID="1", GITHUB_REPOSITORY=REPO, BOOK_ID="dev", BOOK_CALLBACK="http://x")
sys.path.insert(0, BOOKS)
import book  # noqa: E402

TAGS = json.load(open(os.path.join(HERE, "books.json"), encoding="utf-8"))
if not os.environ.get("DEV_LOG"):  # журнал обработки (как на GitHub) — только по DEV_LOG=1
    book.log = lambda *a, **k: None


def tags_of(arg):
    return list(TAGS) if arg == "all" else arg.split(",") if "," in arg else [arg]


def work(tag):
    return os.path.join(DEV, tag)


def assets(release):
    """{имя: id} файлов релиза. Только REST (`gh release …` ходит через GraphQL, а он из среды ИИ закрыт)."""
    out = subprocess.run(["gh", "api", "--paginate", f"repos/{REPO}/releases/tags/{release}", "--jq", ".assets[] | [.name, .id] | @tsv"],
                         capture_output=True, text=True).stdout.splitlines()
    return {r.split("\t")[0]: r.split("\t")[1] for r in out if "\t" in r}


def fetch(release, name, to):
    """Скачать файл релиза в папку to (REST, по id файла)."""
    aid = assets(release).get(name)
    if not aid:
        sys.exit(f"в релизе {release} нет {name}")
    os.makedirs(to, exist_ok=True)
    with open(os.path.join(to, name), "wb") as fh:
        subprocess.run(["gh", "api", "-H", "Accept: application/octet-stream", f"repos/{REPO}/releases/assets/{aid}"], stdout=fh, check=True)
    return os.path.join(to, name)


def pdf_of(tag):
    """PDF книги из релиза books (один раз)."""
    f = os.path.join(DEV, "pdf", f"{TAGS[tag]['id']}.pdf")
    return f if os.path.exists(f) else fetch("books", f"{TAGS[tag]['id']}.pdf", os.path.dirname(f))


def load(tag):
    """Сохранённые строки книги → (строки, сдвиг, картинки страниц). Страницы распознавания — как на GitHub."""
    p = os.path.join(DEV, f"{tag}.json")
    if not os.path.exists(p):
        sys.exit(f"нет разбора «{tag}» — сначала: dev.py probe {tag}")
    d = json.load(open(p, encoding="utf-8"))
    lines = {int(k): [tuple(l) for l in v] for k, v in d["lines"].items()}
    book.OCR_PAGES.clear()
    book.OCR_PAGES.update(d.get("ocr", []))
    book.WORK = work(tag)
    pages = sorted(glob.glob(f"{work(tag)}/p/p-*.jpg"), key=lambda f: int(re.search(r"-(\d+)\.jpg$", f).group(1)))
    book.PAGE_FILES[:] = pages  # find_tasks у сканов смотрит в картинки (номер, который не распознан)
    return lines, d.get("offset", 0), pages


def structure(tag):
    lines, offset, pages = load(tag)
    paras, kind, heads = book.topics(lines, len(lines), offset)
    return lines, offset, pages, paras, kind, heads, book.book_parts(paras, heads, lines, len(lines))


def cmd_list(_=None):
    have = list(assets("books"))
    for tag, t in TAGS.items():
        st = "разобрана" if os.path.exists(os.path.join(DEV, f"{tag}.json")) else "скачана" if os.path.exists(os.path.join(DEV, "pdf", f"{t['id']}.pdf")) else ""
        print(f"{tag:8} {t['id']:12} {'в релизе' if t['id'] + '.pdf' in have else 'НЕТ в релизе':12} {st:9} {t['name']}")
    new = sorted(n[:-4] for n in have if n.endswith(".pdf") and n[:-4] not in {t["id"] for t in TAGS.values()} and not n.endswith(".old.pdf"))
    if new:
        print("в релизе без имени (допиши в books/dev/books.json):", ", ".join(new))


def cmd_probe(arg):
    for tag in tags_of(arg):
        pdf = pdf_of(tag)
        shutil.rmtree(work(tag), ignore_errors=True)
        os.makedirs(work(tag))
        book.WORK = work(tag)
        book.OCR_PAGES.clear()
        pages = book.render(pdf)
        offset, paras, lines, kind, _ = book.analyse(pdf, pages)
        json.dump({"offset": offset, "ocr": sorted(book.OCR_PAGES), "lines": {str(k): v for k, v in lines.items()}},
                  open(os.path.join(DEV, f"{tag}.json"), "w", encoding="utf-8"))
        print(f"{tag}: {len(pages)} стр., тем {len(paras)} ({kind}), распознано {len(book.OCR_PAGES)} стр.")


def cmd_parts(arg):
    for tag in tags_of(arg):
        if not os.path.exists(os.path.join(DEV, f"{tag}.json")):
            print(f"{tag}: нет разбора")
            continue
        lines, _, _, paras, kind, heads, parts = structure(tag)
        x = {}
        for p in parts.values():
            for name, bl in p.get("x", {}).items():
                x[name] = x.get(name, 0) + 1
        tasks = book.find_tasks(lines)
        print(f"{tag:8} тем {len(paras):3} ({kind}), заголовков {len(heads):3}, с вопросами {sum(1 for p in parts.values() if p['q']):3}, "
              f"кусков вопросов {sum(len(p['q']) for p in parts.values()):3}, заданий {sum(len(v) for v in tasks.values()):4}"
              + (f", чтение: {x}" if x else ""))


def cmd_crops(arg):
    for tag in tags_of(arg):
        lines, _, pages, paras, _, heads, parts = structure(tag)
        for d in ("t", "pp"):
            shutil.rmtree(f"{work(tag)}/{d}", ignore_errors=True)
        book.REVIEW.clear()
        files = [f for _, _, f, _ in book.crop_tasks(pages, lines, book.find_tasks(lines))] + [f for _, _, f in book.crop_parts(pages, parts, lines)]
        json.dump(files, open(os.path.join(DEV, f"{tag}.crops.json"), "w"))
        print(f"{tag}: вырезок {len(files)}")
        for n in book.review_notes():
            print("  самопроверка:", n)


def cmd_sheets(arg):
    for tag in tags_of(arg):
        cmd_crops(tag)

        class NoGh:  # листы — только на диск, в релиз review не грузим
            CalledProcessError = subprocess.CalledProcessError

            @staticmethod
            def run(*a, **k):
                raise OSError("dev: без gh")
        real = book.subprocess
        book.subprocess = NoGh
        for f in glob.glob(f"{work(tag)}/review-*.jpg"):
            os.remove(f)
        try:
            book.review_sheets(tag)
        except OSError:
            pass
        book.subprocess = real
        print("  листы:", " ".join(sorted(glob.glob(f"{work(tag)}/review-*.jpg"))))


def cmd_review(arg):
    """Настоящие листы вырезок бота (релиз review, их кладёт обработка на GitHub) → BOOKS_DEV/review/<имя>/ — смотреть Read'ом."""
    have = assets("review")
    for tag in tags_of(arg):
        bid = TAGS[tag]["id"]
        names = sorted(n for n in have if n.startswith(f"{bid}-") or n == f"{bid}.md")
        to = os.path.join(DEV, "review", tag)
        shutil.rmtree(to, ignore_errors=True)
        for n in names:
            fetch("review", n, to)
        print(f"{tag}: {len(names)} файлов → {to}")


def cmd_look(arg, page):
    lines, _, pages, paras, _, heads, parts = structure(arg)
    pg = int(page)
    print("строки (x0 y0 x1 y1 текст):")
    for l in sorted(lines.get(pg, []), key=lambda l: l[1]):
        print(f"  {l[0]:.3f} {l[1]:.3f} {l[2]:.3f} {l[3]:.3f}  {l[4][:90]}")
    print("заголовки блоков:", book.block_heads(lines.get(pg, [])))
    print("задания:", book.find_tasks(lines).get(pg, []))
    for k, p in parts.items():
        segs = [("q", s) for s in p["q"] if s[0] == pg] + [(n, s) for n, bl in p.get("x", {}).items() for b in bl for s in b if s[0] == pg]
        if segs:
            print(f"тема {k}:", segs)
    print("страница:", pages[pg - 1])


def cmd_collage(arg):
    from PIL import Image
    for tag in tags_of(arg):
        lines, _, pages, paras, _, heads, _ = structure(tag)
        cards = book.collage(pages, paras, heads, lines, TAGS[tag]["name"])
        if not cards:
            print(f"{tag}: коллажа нет (нет картинок над темами или заголовков)")
            continue
        sh = Image.new("RGB", (4 * 322, 3 * 322), (30, 30, 30))  # примерно как альбом из 10 в Telegram
        for i, (_, f) in enumerate(cards[:10]):
            sh.paste(Image.open(f).resize((320, 320)), ((i % 4) * 322, (i // 4) * 322))
        out = os.path.join(DEV, f"{tag}.album.jpg")
        sh.save(out, quality=80)
        print(f"{tag}: карточек {len(cards)}, превью первого альбома: {out}")


def cmd_cases(_=None):
    """Учебные случаи: определения — books/dev/cases.py; строки страниц — из разобранных книг. Книги, которых нет
    в BOOKS_DEV, берут строки из уже собранного books/cases/crops.json (по названию случая)."""
    sys.path.insert(0, HERE)
    from cases import CASES
    out = os.path.join(BOOKS, "cases", "crops.json")
    old = {c["name"]: c for c in json.load(open(out, encoding="utf-8"))} if os.path.exists(out) else {}
    cache, res = {}, []
    for c in CASES:
        c = dict(c)
        tag, ps = c["book"], c.pop("pages")
        p = os.path.join(DEV, f"{tag}.json")
        if os.path.exists(p):
            cache.setdefault(tag, json.load(open(p, encoding="utf-8"))["lines"])
            c["lines"] = {str(x): cache[tag][str(x)] for x in ps}
        elif c["name"] in old:
            c["lines"] = old[c["name"]]["lines"]
        else:
            sys.exit(f"случай «{c['name']}»: нет ни разбора «{tag}», ни прежних строк — сначала dev.py probe {tag}")
        res.append(c)
    json.dump(res, open(out, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"случаев {len(res)}, {os.path.getsize(out) // 1024} КБ → {out}; проверь: python3 books/book_test.py")


def cmd_smoke(arg):
    """book.main() целиком без сети: скачивание, загрузка в Telegram, отчёт боту, хранилище — заглушки."""
    import library
    tag = arg
    w = work(tag) + "-smoke"
    shutil.rmtree(w, ignore_errors=True)
    os.makedirs(w)
    book.WORK = w
    src = pdf_of(tag)

    def dl():
        shutil.copy(src, f"{w}/book.pdf")
        return f"{w}/book.pdf", TAGS[tag]["name"] + ".pdf"

    def rel(path, sha=None, replace=False):
        a = f"{w}/release.pdf"
        os.replace(path, a)
        return a, 1
    book.download, book.same_book, book.ask, book.cancelled = dl, (lambda sha: None), (lambda d: {}), (lambda: False)
    book.progress = lambda p, what: print(f"  [{p:.0f}% {what}]")
    book.to_release = rel
    book.upload = lambda files, pct=None, done=None: [f"fid{i}" for i in range(len(files))]
    book.send_search = lambda s: {"v": s["v"], "words": len(s["index"])}
    library.put = lambda *a, **k: {"path": "Учебники/dev.pdf", "st": "added"}
    book.report = lambda d: print("ОТЧЁТ", {k: (v if not isinstance(v, (dict, list)) else f"{type(v).__name__}[{len(v)}]") for k, v in d.items()})
    book.review_sheets = lambda name: print("самопроверка:", len(book.REVIEW), book.review_notes())
    book.main()


if __name__ == "__main__":
    cmds = {k[4:]: v for k, v in globals().items() if k.startswith("cmd_")}
    if len(sys.argv) < 2 or sys.argv[1] not in cmds:
        sys.exit(__doc__)
    cmds[sys.argv[1]](*sys.argv[2:])
