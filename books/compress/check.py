"""Проверка после сжатия: каждая страница сравнивается с оригиналом.

1. Пиксели (из verify.py набора pdf_kit): сильно отличающихся точек не больше 0,05% страницы.
2. Тон: средняя разница по странице небольшая (иначе поехали цвета или яркость).
3. Мыльность и пиксели: страница делится на участки, у каждого считается чёткость краёв
   (видимых при обычном просмотре: мельчайшая рябь перед замером сглаживается).
   Где в оригинале было что-то чёткое, а стало заметно мягче (мыло) или резко «зубастее» (пиксели,
   артефакты JPEG) — страница плохая.
"""
import glob
import os
import shutil
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageFilter

DPI = 150           # бот показывает страницы ~190 dpi (1600 px по ширине); 150 — близко и быстрее
PIX_FRAC = 0.0005   # доля точек с разницей ≥128
MEAN_DIFF = 8.0     # средняя разница яркости (0–255)
TILES = (8, 10)     # участков по ширине и высоте
SHARP_MIN = 0.8     # участок считается «чётким», если в оригинале края не слабее этого
SOFT = 1.0          # перед замером чёткости обе страницы чуть размываются: убирает мелкую рябь,
                    # которую даёт отрисовка очень подробных фото (её легко спутать с чёткостью)
BLUR = 0.80         # стало мягче, чем 80% от оригинала, — мыло
JAGGY = 1.30        # стало резче на 30% — пиксели / артефакты


def npages(pdf):
    out = subprocess.run(['pdfinfo', pdf], capture_output=True, text=True).stdout
    for line in out.splitlines():
        if line.startswith('Pages:'):
            return int(line.split()[1])
    return 0


def render(pdf, out, jobs=4):
    """Нарисовать все страницы (в несколько потоков). Вернуть True, если отрисовка прошла без ошибок."""
    os.makedirs(out, exist_ok=True)
    n = npages(pdf)
    if n < 1:
        return False
    step = -(-n // jobs)
    ps = [subprocess.Popen(['pdftoppm', '-r', str(DPI), '-gray', '-f', str(a), '-l', str(min(n, a + step - 1)), pdf, f'{out}/p'],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for a in range(1, n + 1, step)]
    return all(p.wait() == 0 for p in ps)


def pages_of(d):
    return sorted(glob.glob(f'{d}/p-*.pgm'), key=lambda x: int(x.rsplit('-', 1)[1].split('.')[0]))


def sharpness(a):
    """Средняя сила краёв (лапласиан) по участкам."""
    a = a.astype(np.float32)
    lap = np.abs(4 * a[1:-1, 1:-1] - a[:-2, 1:-1] - a[2:, 1:-1] - a[1:-1, :-2] - a[1:-1, 2:])
    h, w = lap.shape
    tx, ty = TILES
    out = np.zeros((ty, tx), np.float32)
    for j in range(ty):
        for i in range(tx):
            t = lap[j * h // ty:(j + 1) * h // ty, i * w // tx:(i + 1) * w // tx]
            out[j, i] = t.mean() if t.size else 0
    return out


def soft(f):
    return np.asarray(Image.open(f).filter(ImageFilter.GaussianBlur(SOFT)), dtype=np.float32)


def compare_page(fa, fb):
    """None — страница в порядке, иначе причина."""
    A = np.asarray(Image.open(fa), dtype=np.int16)
    B = np.asarray(Image.open(fb), dtype=np.int16)
    if A.shape != B.shape:
        return 'другой размер страницы'
    d = np.abs(A - B)
    frac = float((d >= 128).mean())
    if frac > PIX_FRAC:
        return f'отличаются точки: {frac * 100:.2f}%'
    m = float(d.mean())
    if m > MEAN_DIFF:
        return f'поехал тон: {m:.1f}'
    sa, sb = sharpness(soft(fa)), sharpness(soft(fb))
    sharp = sa >= SHARP_MIN
    if sharp.any():
        r = sb[sharp] / sa[sharp]
        if r.min() < BLUR:
            return f'мыло: чёткость {r.min() * 100:.0f}%'
        if r.max() > JAGGY:
            return f'пиксели/артефакты: чёткость {r.max() * 100:.0f}%'
    return None


class Checker:
    """Оригинал рисуется один раз; потом с ним сравниваются варианты."""

    def __init__(self, original, work):
        self.dir = tempfile.mkdtemp(dir=work)
        self.orig = f'{self.dir}/a'
        render(original, self.orig)
        self.ref = pages_of(self.orig)

    def check(self, candidate):
        """Список плохих страниц: [(номер, причина)]. Пустой — всё хорошо."""
        out = f'{self.dir}/b'
        shutil.rmtree(out, ignore_errors=True)
        ok = render(candidate, out)
        got = pages_of(out)
        if not ok or len(got) != len(self.ref):
            return [(0, f'не открылась как PDF ({len(got)} из {len(self.ref)} стр.)')]
        bad = []
        for i, (fa, fb) in enumerate(zip(self.ref, got), 1):
            why = compare_page(fa, fb)
            if why:
                bad.append((i, why))
        shutil.rmtree(out, ignore_errors=True)
        return bad

    def close(self):
        shutil.rmtree(self.dir, ignore_errors=True)
