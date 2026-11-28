"""Сжатие книги без потери качества.

run(path, work, book) — осмотреть PDF, прикинуть выигрыш, сжать (если стоит), проверить страницы,
записать новое в журнал. Файл по пути path заменяется сжатым, только если всё прошло.
Возвращает отчёт для бота (см. report ниже). Никогда не падает: при ошибке книга остаётся как была.

Порог «стоит ли» (worth): экономия ≥ 5 МБ при любом размере ИЛИ > 30% и ≥ 2 МБ; меньше 1 МБ — никогда.
"""
import os
import time
import traceback

import pikepdf

from . import learn
from .check import Checker
from .img import image_ppi
from .look import look
from .ways import WAYS, unclaimed

MB = 1024 * 1024
MIN_ANY = 5 * MB      # столько стоит сжимать при любом размере книги
MIN_PART = 0.30       # …или больше этой доли,
MIN_PART_B = 2 * MB   # …но не меньше 2 МБ
NEVER = 1 * MB        # меньше — никогда
NEW_B = 5 * MB        # «новое»: столько веса не взял ни один способ (или > 25% и ≥ 2 МБ)
NEW_PART = 0.25
WAY_MIN = 200 * 1024  # способ с прикидкой меньше — не запускаем


def worth(saved, size):
    if saved < NEVER:
        return False
    return saved >= MIN_ANY or (saved > MIN_PART * size and saved >= MIN_PART_B)


def log(*a):
    print('сжатие:', *a, flush=True)


def apply(src, ids, dst, ppi):
    pdf = pikepdf.open(src)
    ctx = {'ppi': ppi}
    for w in WAYS:
        if w['id'] in ids and w['run']:
            w['run'](pdf, ctx)
    pikepdf.settings.set_flate_compression_level(9)
    pdf.remove_unreferenced_resources()
    pdf.save(dst, compress_streams=True, recompress_flate=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    pdf.close()
    return os.path.getsize(dst)


def run(path, work, book):
    t0 = time.time()
    size = os.path.getsize(path)
    rep = {'st': 'none', 'from': size, 'to': size, 'guess': 0, 'ways': [], 'new': False, 'note': ''}
    try:
        return _run(path, work, book, size, rep, t0)
    except Exception as e:
        traceback.print_exc()
        rep.update(st='error', to=size, note=str(e)[:200])
        return rep
    finally:
        rep['sec'] = round(time.time() - t0)


def _run(path, work, book, size, rep, t0):
    prof = look(path)
    pdf = pikepdf.open(path)
    ppi = image_ppi(path)
    ctx = {'ppi': ppi}
    guesses = []
    for w in WAYS:
        if not w['sees'](prof):
            continue
        try:
            g = int(w['guess'](prof, pdf, ctx))
        except Exception as e:
            log(w['id'], 'прикидка не вышла:', e)
            g = 0
        guesses.append((w, max(0, g)))
    pdf.close()
    # повторы и способы для картинок считают одни и те же копии дважды — убираем пересечение
    same_b = prof['same']['b']
    if same_b:
        k = max(0.0, 1 - same_b / max(1, sum(im['b'] for im in prof['images'])))
        guesses = [(w, int(g * k) if w['id'] in ('photo', 'cmyk') else g) for w, g in guesses]
    # glyphs и round — оба про векторы: если есть буквы-контуры, округление не нужно
    if any(w['id'] == 'glyphs' for w, _ in guesses):
        guesses = [(w, g) for w, g in guesses if w['id'] != 'round']
    total = sum(g for _, g in guesses)
    rep['guess'] = total
    log(f'{size / MB:.1f} МБ, прикидка −{total / MB:.1f} МБ:', ', '.join(f"{w['id']} {g / MB:.2f}" for w, g in guesses) or 'нечего')

    # новое: тяжёлая часть, которую не взял ни способ, ни знакомый случай
    new = unclaimed(prof)
    new_b = sum(g['b'] for g in new)
    if new_b >= NEW_B or (new_b > NEW_PART * size and new_b >= MIN_PART_B):
        rep['new'] = True
        extra = [f"Не взял ни один способ: {learn.mb(new_b)} ({new_b * 100 // max(1, size)}% файла)"]
        extra += [f"  - {g['what']}: {g['n']} шт., {learn.mb(g['b'])}" + (f", ppi {g['ppi']}" if 'ppi' in g else '')
                  + (f", примеры {g['examples']}" if g.get('examples') else '') for g in new[:6]]
        extra.append(f"Прикидка известных способов: −{learn.mb(total)}")
        learn.append('learn/compress.md', learn.entry('новое', book, prof, extra), book.get('name', ''))

    if not worth(total, size):
        rep['st'] = 'small' if total >= 100 * 1024 else 'none'
        rep['note'] = 'пока не умею — записал для ИИ' if rep['new'] else 'выигрыш маленький' if total >= 100 * 1024 else 'книга уже компактная'
        return rep

    chosen = [w for w, g in guesses if g >= WAY_MIN or w['id'] == 'pack']
    ids = [w['id'] for w in chosen]
    out = os.path.join(work, 'squeezed.pdf')
    got = apply(path, ids, out, ppi)
    log(f'сжал {size / MB:.1f} → {got / MB:.1f} МБ за {time.time() - t0:.0f} с ({", ".join(ids)})')
    if not worth(size - got, size):
        rep.update(st='kept', note=f'на деле вышло только −{learn.mb(max(0, size - got))}')
        return rep

    chk = Checker(path, work)
    try:
        bad = chk.check(out)
        failed = []
        if bad:
            log('проверка не прошла:', bad[:5])
            # ищем, какой способ портит: добавляем по одному и проверяем
            ok_ids = []
            for i in ids:
                got = apply(path, ok_ids + [i], out, ppi)
                b2 = chk.check(out)
                if b2:
                    failed.append((i, b2))
                else:
                    ok_ids.append(i)
            ids = ok_ids
            for i, b2 in failed:
                w = next(w for w in WAYS if w['id'] == i)
                learn.append('learn/compress.md', learn.entry('сбой', book, prof, [
                    f"Способ «{i}» ({w['name']}) испортил страницы: " + ', '.join(f'{p}: {why}' for p, why in b2[:8]),
                    'Способ для этой книги отменён.']), book.get('name', ''))
            got = apply(path, ids, out, ppi) if ids else size
            if not ids or not worth(size - got, size) or chk.check(out):
                rep.update(st='kept', note='проверка качества не прошла — оставил как было',
                           failed=[i for i, _ in failed])
                return rep
            rep['failed'] = [i for i, _ in failed]
    finally:
        chk.close()

    os.replace(out, path)
    saved = size - got
    # сколько дал каждый способ — примерно, по прикидке
    gs = {w['id']: g for w, g in guesses if w['id'] in ids}
    gsum = sum(gs.values()) or 1
    rep.update(st='done', to=got, ways=[{'id': w['id'], 'name': w['name'], 'b': int(saved * gs[w['id']] / gsum)}
                                        for w in WAYS if w['id'] in gs and gs[w['id']] > 0])
    return rep
