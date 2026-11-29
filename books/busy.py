"""«Технические работы» в книгах: пока ИИ переделывает часть книг, бот говорит «сейчас нельзя».

Включать — только когда реально меняешь эту часть (перед правкой и выкладкой), выключать — сразу после выкладки.
Флаг — файл books.json в ветке `status` (бот читает его не чаще раза в минуту). Через `until` флаг сам гаснет,
если забыть выключить (по умолчанию через 2 часа).

  python3 books/busy.py on find "поиск по словам"          # части: upload, query, find, all
  python3 books/busy.py on upload,query "разбор книг" 3     # 3 часа
  python3 books/busy.py off
  python3 books/busy.py                                     # показать, что сейчас
"""
import json
import os
import subprocess
import sys
import tempfile
import time

REPO_URL = "https://github.com/tnt-cat/emaktab-schedule"
BRANCH, PATH = "status", "books.json"
PARTS = {"upload", "query", "find", "all"}


def git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)


def current():
    d = tempfile.mkdtemp()
    if git("clone", "-q", "--depth", "1", "--branch", BRANCH, REPO_URL, d).returncode != 0:
        return None, d
    p = os.path.join(d, PATH)
    return (json.load(open(p)) if os.path.exists(p) else None), d


def write(val, msg):
    """Через git push (запись через GitHub API из среды ИИ закрыта)."""
    _, d = current()
    if not os.path.isdir(os.path.join(d, ".git")):  # ветки ещё нет — отдельная пустая ветка
        git("init", "-q", d)
        git("checkout", "-q", "--orphan", BRANCH, cwd=d)
        git("remote", "add", "origin", REPO_URL, cwd=d)
    with open(os.path.join(d, PATH), "w") as f:
        json.dump(val, f, ensure_ascii=False, indent=1)
    git("add", PATH, cwd=d)
    git("-c", "user.name=Claude", "-c", "user.email=noreply@anthropic.com", "commit", "-q", "-m", msg, cwd=d)
    r = git("push", "-q", "origin", f"HEAD:{BRANCH}", cwd=d)
    print("готово" if r.returncode == 0 else f"ошибка: {r.stderr[-300:]}")


def main(a):
    if not a:
        print(current()[0])
    elif a[0] == "off":
        write({"on": False}, "Книги: работы закончены")
    elif a[0] == "on":
        parts = a[1].split(",") if len(a) > 1 else ["all"]
        if not set(parts) <= PARTS:
            sys.exit(f"части: {', '.join(sorted(PARTS))}")
        hours = float(a[3]) if len(a) > 3 else 2
        write({"on": True, "parts": parts, "why": a[2] if len(a) > 2 else "", "until": int((time.time() + hours * 3600) * 1000)},
              f"Книги: идут работы ({', '.join(parts)})")


if __name__ == "__main__":
    main(sys.argv[1:])
