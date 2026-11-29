"""Журнал нового: то, что система ещё не умеет, записывается для ИИ.

Файл на GitHub: ветка `learn`, `learn/compress.md`. ИИ читает его по команде владельца
(«продолжаем книги»), дописывает способ или знакомый случай в ways.py и отмечает запись как разобранную.
"""
import base64
import json
import os
import time

import requests

BRANCH = 'learn'
API = 'https://api.github.com'


def _h():
    return {'Authorization': f"Bearer {os.environ.get('GH_TOKEN', '')}", 'Accept': 'application/vnd.github+json'}


def _ensure_branch(repo):
    r = requests.get(f'{API}/repos/{repo}/git/ref/heads/{BRANCH}', headers=_h(), timeout=30)
    if r.status_code == 200:
        return
    main = requests.get(f'{API}/repos/{repo}/git/ref/heads/main', headers=_h(), timeout=30).json()['object']['sha']
    requests.post(f'{API}/repos/{repo}/git/refs', headers=_h(), json={'ref': f'refs/heads/{BRANCH}', 'sha': main}, timeout=30)


def append(path, text, title, head=None):
    """Дописать запись в конец файла на ветке learn. Ошибка записи не мешает обработке книги."""
    repo = os.environ.get('GITHUB_REPOSITORY')
    if not repo or not os.environ.get('GH_TOKEN'):
        print('журнал: нет GITHUB_REPOSITORY/GH_TOKEN — пропускаю', flush=True)
        return False
    try:
        _ensure_branch(repo)
        for attempt in range(4):
            url = f'{API}/repos/{repo}/contents/{path}'
            r = requests.get(url, headers=_h(), params={'ref': BRANCH}, timeout=30)
            sha, old = None, ''
            if r.status_code == 200:
                j = r.json()
                sha, old = j['sha'], base64.b64decode(j['content']).decode('utf-8')
            if not old:
                old = head or HEAD
            body = {'message': f'Журнал книг: {title}', 'branch': BRANCH,
                    'content': base64.b64encode((old.rstrip() + '\n\n' + text.strip() + '\n').encode('utf-8')).decode()}
            if sha:
                body['sha'] = sha
            w = requests.put(url, headers=_h(), json=body, timeout=30)
            if w.status_code in (200, 201):
                print('журнал: записал', path, flush=True)
                return True
            print('журнал: GitHub ответил', w.status_code, w.text[:150], flush=True)
            time.sleep(3 * (attempt + 1))  # другая книга записала одновременно — читаем заново
    except Exception as e:
        print('журнал: не записал:', e, flush=True)
    return False


HEAD = """# Журнал сжатия книг

Сюда обработка книг пишет то, что ещё не умеет. ИИ: разбери записи со статусом «новое»,
добавь способ или знакомый случай в `books/compress/ways.py`, проверь на книге и поменяй статус на «разобрано».
"""


def mb(b):
    return f'{b / 1048576:.1f} МБ'.replace('.', ',')


def entry(kind, book, prof, extra):
    """Запись для журнала. kind: «новое» (вес, который не взял ни один способ) или «сбой» (способ испортил страницы)."""
    t = time.strftime('%d.%m.%Y %H:%M', time.gmtime(time.time() + 5 * 3600))
    lines = [f"## {t} · {kind} · «{book.get('name', '')}» (id `{book.get('id', '')}`)",
             f"- Статус: **новое**",
             f"- Книга: {mb(prof['size'])}, {prof['pages']} стр., {prof.get('creator', '')} / {prof.get('producer', '')}"]
    lines += [f'- {x}' for x in extra]
    slim = {k: v for k, v in prof.items() if k != 'images'}
    slim['images_n'] = len(prof['images'])
    lines.append(f'- Профиль: `{json.dumps(slim, ensure_ascii=False)}`')
    return '\n'.join(lines)
