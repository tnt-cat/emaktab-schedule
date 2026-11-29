"""Хранилище учебников (ветка `library`): книга, присланная боту, сама кладётся сюда с нормальным названием.

Путь в ветке: Учебники/<N класс>/<Название - N класс (год)>.pdf; рядом с папкой — README.md (список книг) — по-русски; ОГП и НДП сокращением.
Предмет, класс и год берутся с первых страниц книги. Что-то не узнали — книга кладётся в «Разобрать»
с исходным именем (ничего не придумываем), бот говорит об этом.
"""
import os
import re
import subprocess
import time
from collections import Counter

from rules import cyr, junk_line

BRANCH = "library"
ROOT = "Учебники"  # папка с классами внутри ветки; README.md (список) — рядом, не внутри

# Предметы: как пишется на обложке (рус / узб / англ) → название в хранилище. Длинные — раньше коротких.
SUBJECTS = [
    (r"основы\s+государства\s+и\s+права|davlat\s+va\s+huquq\s+asoslari", "ОГП"),
    (r"начальная\s+допризывная\s+подготовка|chaqiruvga\s+qadar\s+boshlang.?ich\s+tayyorgarlik", "НДП"),
    (r"истори[яи]\s+узбекистана|o.?zbekiston\s+tarixi", "История Узбекистана"),
    (r"всемирная\s+история|jahon\s+tarixi|world\s+history", "Всемирная история"),
    (r"русский\s+язык|rus\s+tili|russian", "Русский язык"),
    (r"узбекский\s+язык|o.?zbek\s+tili|uzbek\s+language", "Узбекский язык"),
    (r"родной\s+язык|ona\s+tili", "Родной язык"),
    (r"английский\s+язык|ingliz\s+tili|english", "Английский язык"),
    (r"немецкий\s+язык|nemis\s+tili", "Немецкий язык"),
    (r"французский\s+язык|fransuz\s+tili", "Французский язык"),
    (r"литература|adabiyot|literature", "Литература"),
    (r"чтение|o.?qish\s+kitobi", "Чтение"),
    (r"алгебра|algebra", "Алгебра"),
    (r"геометрия|geometriya|geometry", "Геометрия"),
    (r"математика|matematika|mathematics", "Математика"),
    (r"информатика|informatika|computer\s+science", "Информатика"),
    (r"физика|fizika|physics", "Физика"),
    (r"химия|kimyo|chemistry", "Химия"),
    (r"биология|biologiya|biology", "Биология"),
    (r"география|geografiya|geography", "География"),
    (r"экономик|iqtisod", "Экономика"),
    (r"технология|texnologiya", "Технология"),
    (r"воспитание|tarbiya", "Воспитание"),
    (r"природоведение|tabiiy\s+fan|tabiatshunoslik", "Природоведение"),
    (r"черчение|chizmachilik", "Черчение"),
    (r"физическая\s+культура|jismoniy\s+tarbiya", "Физическая культура"),
    (r"музык|musiqa", "Музыка"),
    (r"изобразительное\s+искусство|tasviriy\s+san", "Изобразительное искусство"),
    (r"история|tarix|history", "История"),
]
GRADE = [re.compile(r"(?i)(?<!\d)(\d{1,2})\s*[-–]?\s*(?:класс|sinf|grade)"),
         re.compile(r"(?i)(?:класс|sinf|grade)\s*[-–]?\s*(\d{1,2})(?!\d)")]
YEAR_CITY = re.compile(r"(?i)(?:ташкент|toshkent|tashkent)\W{0,6}((?:19|20)\d{2})")


def first_text(pdf, pages=4):
    """Текст первых страниц; нет текстового слоя — распознаём первые 2 страницы."""
    t = subprocess.run(["pdftotext", "-f", "1", "-l", str(pages), pdf, "-"], capture_output=True, text=True).stdout
    # водяной знак («скачано с сайта www.idum.uz») — не текст: у книги с буквами-рисунками другого текста нет
    t = "\n".join(l for l in t.splitlines() if not junk_line(l))
    if len(t.strip()) > 80:
        return t
    out = []
    for p in (1, 2):
        base = f"/tmp/lib-{os.getpid()}-{p}"
        subprocess.run(["pdftoppm", "-f", str(p), "-l", str(p), "-r", "150", "-gray", "-png", pdf, base], capture_output=True)
        img = next((f"/tmp/{f}" for f in os.listdir("/tmp") if f.startswith(os.path.basename(base))), None)
        if img:
            out.append(subprocess.run(["tesseract", img, "stdout", "-l", "rus+uzb+eng"], capture_output=True, text=True).stdout)
            os.remove(img)
    return "\n".join(out)


def meta(pdf, filename=""):
    """{'subject', 'grade', 'year'} — что удалось узнать (None — не узнали)."""
    text = cyr(first_text(pdf))
    flat = re.sub(r"\s+", " ", text.replace("­", ""))
    low = flat.lower()
    subject = None
    head = low[:1500]  # предмет — на обложке, в самом начале
    for rx, name in SUBJECTS:
        if re.search(rx, head):
            subject = name
            break
    grade = None
    for rx in GRADE:
        m = rx.search(flat)
        if m and 1 <= int(m.group(1)) <= 11:
            grade = int(m.group(1))
            break
    if grade is None and subject:  # «БИОЛОГИЯ 10», «ВСЕМИРНАЯ ИСТОРИЯ 10» на обложке
        m = re.search(r"(?<!\d)(1[01]|[1-9])(?!\d)", flat[:300])
        if m:
            grade = int(m.group(1))
    if grade is None:
        m = re.search(r"(?i)(?<!\d)(1[01]|[1-9])\s*[-_ ]?\s*(?:класс|sinf|grade|kl)", filename)
        grade = int(m.group(1)) if m else None
    year = None
    m = YEAR_CITY.search(flat)
    now = time.gmtime().tm_year
    if m and 1990 <= int(m.group(1)) <= now:
        year = int(m.group(1))
    else:
        ys = Counter(int(y) for y in re.findall(r"(?<!\d)(20[0-4]\d)(?!\d)", flat) if 2000 <= int(y) <= now)
        year = ys.most_common(1)[0][0] if ys else None
    return {"subject": subject, "grade": grade, "year": year}


def place(m, filename):
    """Путь в хранилище. Всё узнали — «N класс/Название - N класс (год).pdf» (часть — «…, часть 1 (год)»),
    не школьный учебник (ни предмета, ни класса) — «Другое/<исходное имя>», иначе «Разобрать/<исходное имя>»."""
    safe = re.sub(r"[\\/:*?\"<>|]+", "_", os.path.basename(filename) or "книга.pdf")
    safe = safe if safe.lower().endswith('.pdf') else safe + '.pdf'
    if m["subject"] and m["grade"]:  # года в книге нет (английский 10, Prepare) — без года, но в свой класс (год не выдумываем)
        part = f", часть {m['part']}" if m.get("part") else ""  # литература 10 — две части (номер указал владелец)
        year = f" ({m['year']})" if m["year"] else ""
        return f"{ROOT}/{m['grade']} класс/{m['subject']} - {m['grade']} класс{part}{year}.pdf", True
    if not m["subject"] and not m["grade"]:  # не школьный учебник (математика Усманова) — владелец, 29.11: папка «Другое»
        return f"{ROOT}/Другое/{safe}", True
    return f"{ROOT}/Разобрать/{safe}", False


README_HEAD = """# 📚 Хранилище учебников

Учебники по классам — с 1 по 11, в папке «Учебники». Книга, присланная боту, кладётся туда сама.
Этот файл бот пересобирает при каждой новой книге.

## Названия
Шаблон: **Название - N класс (год издания).pdf** — по-русски, даже если книга на узбекском или английском.
Год — по титульному листу («Ташкент — 2022»). Сокращения: **ОГП** (Основы государства и права), **НДП** (Начальная допризывная подготовка).
Книга из двух частей — «Название - N класс, часть 1 (год).pdf» (номер части бот спрашивает кнопкой).
Не школьный учебник (ни предмета, ни класса) — в папке «Другое» с исходным именем.
Если бот узнал не всё (например, класс есть, а предмета нет) — книга лежит в папке «Разобрать» с исходным именем.
"""


def readme(files):
    """README хранилища из списка (путь, размер)."""
    groups = {}
    for p, size in files:
        if p.lower().endswith(".pdf"):
            parts = p.split("/")[1:] if p.startswith(ROOT + "/") else []
            if len(parts) == 2:
                groups.setdefault(parts[0], []).append((parts[1][:-4], size))
    def order(g):
        m = re.match(r"(\d+)", g)
        return (0, int(m.group(1))) if m else (1, g)
    out = [README_HEAD, "## Что лежит"]
    for g in sorted(groups, key=order):
        out += [f"### {g}", "| Книга | Размер |", "|---|---|"]
        out += [f"| {n} | {f'{s / 1048576:.1f}'.replace('.', ',')} МБ |" for n, s in sorted(groups[g])]
        out.append("")
    return "\n".join(out).rstrip() + "\n"


def run(cmd, cwd=None, check=True):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd[:3])}: {r.stderr[-300:]}")
    return r


def big_to_release(pdf, path, repo, rep):
    """Книга больше 95 МБ → релиз `uchebniki` («Учебники»), файл назван как в хранилище."""
    name = os.path.basename(path)
    try:
        if subprocess.run(["gh", "release", "view", "uchebniki", "-R", repo], capture_output=True).returncode != 0:
            run(["gh", "release", "create", "uchebniki", "-R", repo, "--title", "Учебники (больше 100 МБ)",
                 "--notes", "Книги, которые не влезают в ветку library (GitHub не пускает в git файлы больше 100 МБ)."])
        tmp = os.path.join(os.path.dirname(pdf), name)
        if tmp != pdf:
            import shutil
            shutil.copy(pdf, tmp)
        run(["gh", "release", "upload", "uchebniki", tmp, "-R", repo, "--clobber"])
        return {**rep, "st": "release"}
    except Exception as e:  # noqa: BLE001
        return {**rep, "st": "error", "note": str(e)[:200]}


def put(pdf, filename, repo, token, work, url=None, meta=None):
    """Положить книгу в хранилище. → {'path', 'st': 'added'|'exists'|'sort'|'big'|'error', 'note'}
    Книга узнана, а раньше лежала в «Разобрать» (под своим именем файла) — оттуда убирается."""
    m = meta if meta is not None else globals()["meta"](pdf, filename)
    path, ok = place(m, filename)
    rep = {"path": path, "st": "added" if ok else "sort", "meta": m}
    if os.path.getsize(pdf) > 95 * 1024 * 1024:
        # в git файл больше 100 МБ GitHub не пускает вообще — такие книги кладём в релиз «Учебники» (там до 2 ГБ)
        if not ok or url:  # (в проверках url — локальный репозиторий, релизов нет)
            return {**rep, "st": "big", "note": "больше 95 МБ — в git не влезет"}
        return big_to_release(pdf, path, repo, rep)
    d = os.path.join(work, "library")
    url = url or f"https://x-access-token:{token}@github.com/{repo}.git"
    try:
        # без содержимого старых книг: качаются только списки файлов (--filter=blob:none)
        run(["git", "clone", "-q", "--depth", "1", "--filter=blob:none", "--no-checkout", "--branch", BRANCH, url, d])
        run(["git", "config", "user.name", "Книги"], d)
        run(["git", "config", "user.email", "books@users.noreply.github.com"], d)
        for attempt in range(4):
            tree = run(["git", "-c", "core.quotePath=false", "ls-tree", "-r", "-l", "-z", "HEAD"], d).stdout  # русские имена как есть
            files = [(e.split("\t", 1)[1], int(e.split()[3])) for e in tree.split("\0") if "\t" in e and e.split()[3].isdigit()]
            # раньше лежала в «Разобрать» или без года — теперь знаем больше, старый файл убираем
            base = os.path.basename(place({"subject": None, "grade": None, "year": None}, filename)[0])
            olds = [f"{ROOT}/Разобрать/{base}", f"{ROOT}/Другое/{base}"] + \
                ([place({**m, "year": None}, filename)[0]] if m.get("year") else []) + \
                ([place({**m, "part": None}, filename)[0], place({**m, "part": None, "year": None}, filename)[0]] if m.get("part") else []) if ok else []
            stray = next((o for o in olds if o != path and any(p == o for p, _ in files)), None)  # одна старая копия за раз
            have = any(p == path for p, _ in files)
            if have and not stray:
                return {**rep, "st": "exists"}
            run(["git", "read-tree", "HEAD"], d)
            if stray:  # была в «Разобрать» — теперь знаем, куда
                run(["git", "rm", "-q", "--cached", stray], d)
                files = [(p, sz) for p, sz in files if p != stray]
            if have:
                with open(os.path.join(d, "README.md"), "w") as f:
                    f.write(readme(files))
                run(["git", "add", "README.md"], d)
                run(["git", "commit", "-q", "-m", f"Хранилище: убрал из «Разобрать» {os.path.basename(stray)[:-4]}"], d)
                if run(["git", "push", "-q", "origin", f"HEAD:{BRANCH}"], d, check=False).returncode == 0:
                    return {**rep, "st": "exists"}
                time.sleep(3 * (attempt + 1))
                run(["git", "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", BRANCH], d)
                run(["git", "reset", "-q", "--soft", "FETCH_HEAD"], d)
                continue
            os.makedirs(os.path.join(d, os.path.dirname(path)), exist_ok=True)
            with open(pdf, "rb") as src, open(os.path.join(d, path), "wb") as dst:
                dst.write(src.read())
            with open(os.path.join(d, "README.md"), "w") as f:
                f.write(readme(files + [(path, os.path.getsize(pdf))]))
            run(["git", "add", path, "README.md"], d)
            run(["git", "commit", "-q", "-m", f"Хранилище: {os.path.basename(path)[:-4]}"], d)
            if run(["git", "push", "-q", "origin", f"HEAD:{BRANCH}"], d, check=False).returncode == 0:
                return rep
            time.sleep(3 * (attempt + 1))  # кто-то положил книгу одновременно — берём свежий список и повторяем
            run(["git", "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", BRANCH], d)
            run(["git", "reset", "-q", "--soft", "FETCH_HEAD"], d)
        return {**rep, "st": "error", "note": "не получилось отправить"}
    except Exception as e:
        return {**rep, "st": "error", "note": str(e)[:200]}
