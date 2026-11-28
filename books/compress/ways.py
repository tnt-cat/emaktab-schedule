"""Список способов сжатия и знакомых случаев.

Каждый способ:
  id, name    — для отчёта в боте;
  tags        — метки «база» (бывает почти в каждой книге, смотрим первым) / «особый» (бывает редко);
  sees(p)     — признак: есть ли в книге то, с чем способ работает (по профилю из look.py);
  claims(part)— какие части веса способ берёт на себя (картинка, 'vec', 'junk'…);
  guess(p, pdf, ctx) — прикидка: сколько байт уберёт (без изменения книги);
  run(pdf, ctx)      — применить к открытой книге (pikepdf).

KNOWN — знакомые случаи, где сжимать нечего («фото уже сжаты»). Они тоже «забирают» части веса.
Если тяжёлую часть книги не взял ни способ, ни знакомый случай — это НОВОЕ: оно уходит в журнал
(learn.py), и ИИ дописывает сюда новый способ или знакомый случай.

Как добавить способ: функции sees/claims/guess/run + запись в WAYS (порядок в списке = порядок применения).
"""
import io
import zlib

import pikepdf
from PIL import Image

from . import glyphs, img, vec
from .look import duplicates, page_streams, private_streams, raw_len

KB = 1024
MB = 1024 * 1024


def _cmyk(im):
    return im['cs'] == 'cmyk' and im['f'].endswith('DCT')


def _jpeg(im):
    return im['f'] == 'DCT'


def _flate(im):
    return im['f'] == 'Flate'


# ---------- повторы ----------
def same_run(pdf, ctx):
    dup, _ = duplicates(pdf)
    if not dup:
        return
    canon = {k: pdf.get_object(v) for k, v in dup.items()}

    def fix(d):
        for k in list(d.keys()):
            v = d[k]
            if isinstance(v, (pikepdf.Stream, pikepdf.Dictionary)) and v.is_indirect and v.objgen in canon:
                d[k] = canon[v.objgen]

    for o in list(pdf.objects):
        if isinstance(o, (pikepdf.Dictionary, pikepdf.Stream)):
            res = o.get('/Resources')
            if isinstance(res, pikepdf.Dictionary) and isinstance(res.get('/XObject'), pikepdf.Dictionary):
                fix(res.XObject)
            if o.get('/Type') == '/FontDescriptor':
                fix(o)
            for k in ('/SMask', '/Mask'):
                v = o.get(k) if isinstance(o, pikepdf.Stream) else None
                if isinstance(v, pikepdf.Stream) and v.objgen in canon:
                    o[k] = canon[v.objgen]
    for page in pdf.pages:
        res = page.obj.get('/Resources')
        if isinstance(res, pikepdf.Dictionary) and isinstance(res.get('/XObject'), pikepdf.Dictionary):
            fix(res.XObject)


# ---------- служебные данные ----------
def junk_run(pdf, ctx):
    holders = [p.obj for p in pdf.pages] + [o for o in pdf.objects if isinstance(o, pikepdf.Stream) and o.get('/Subtype') == '/Form']
    for h in holders:
        for k in ('/PieceInfo', '/Thumb'):
            if k in h:
                del h[k]
    if '/PieceInfo' in pdf.Root:
        del pdf.Root['/PieceInfo']


# ---------- фото ----------
def photo_claims(im):
    return im['f'] in ('DCT', 'Flate') and im['cs'] in ('rgb', 'gray') and im['bpc'] == 8 and im['ppi'] > img.MAX_PPI


def photo_trial(o):
    """Пересжать одну JPEG как в img.process_images, без записи: сколько байт станет (или None)."""
    raw = o.read_raw_bytes()
    try:
        pil = Image.open(io.BytesIO(raw)); pil.load()
    except Exception:
        return None
    if pil.mode not in ('RGB', 'L'):
        return None
    b = io.BytesIO()
    pil.save(b, 'JPEG', quality=img.JPEG_Q, optimize=True, subsampling='4:2:0' if pil.mode == 'RGB' else 0)
    n = len(b.getvalue())
    return n if n <= 0.7 * len(raw) else None


def photo_guess(p, pdf, ctx):
    saved = 0
    for im in p['images']:
        if photo_claims(im) and not im['smask']:
            saved += im['b'] * (1 - (img.TARGET_PPI / im['ppi']) ** 2) * 0.9
    # большие JPEG, которые можно пересжать хотя бы на 30% (проверяем на 8 самых тяжёлых)
    big = sorted([im for im in p['images'] if _jpeg(im) and im['cs'] in ('rgb', 'gray') and im['b'] >= 30 * KB and im['ppi'] <= img.MAX_PPI],
                 key=lambda im: -im['b'])
    if big:
        tried = got = 0
        for im in big[:8]:
            o = pdf.get_object(im['obj'], 0)
            n = photo_trial(o)
            tried += im['b']
            if n is not None:
                got += im['b'] - n
        saved += got / tried * sum(im['b'] for im in big) if tried else 0
    return int(saved)


def photo_sees(p):
    return any(photo_claims(im) or (_jpeg(im) and im['b'] >= 30 * KB) for im in p['images'])


def photo_run(pdf, ctx):
    img.process_images(pdf, ctx['ppi'])


# ---------- CMYK ----------
def cmyk_guess(p, pdf, ctx):
    tot = sum(im['b'] for im in p['images'] if _cmyk(im))
    tried = got = 0
    for o, f in sorted(img.cmyk_candidates(pdf), key=lambda x: -raw_len(x[0]))[:6]:
        r = img.cmyk_one(o, f, ctx['ppi'], write=False)
        n = raw_len(o)
        tried += n
        if r:
            got += r[0] - r[1]
    return int(got / tried * tot) if tried else 0


def cmyk_run(pdf, ctx):
    img.process_cmyk(pdf, ctx['ppi'])


# ---------- векторы ----------
def outlined(p):
    """Текст нарисован контурами: слов в текстовом слое почти нет, а векторы страниц тяжёлые."""
    return p['words'] < 15 and p['vec']['b'] >= 40 * KB * max(1, p['pages']) * 0.5 and p['pages'] >= 4


def round_sees(p):
    return p['vec']['fine'] >= 0.3 and not outlined(p)


def round_guess(p, pdf, ctx):
    heavy = sorted(page_streams(pdf), key=raw_len, reverse=True)[:6]
    was = now = 0
    for s in heavy:
        try:
            d = s.read_bytes()
        except Exception:
            continue
        r = vec.round_stream(d, 1.0)
        if r is None:
            continue
        was += raw_len(s)
        now += len(zlib.compress(r, 9))
    return int((1 - now / was) * p['vec']['b']) if was and now < was else 0


def round_run(pdf, ctx):
    vec.process_vectors(pdf)


def glyphs_run(pdf, ctx):
    glyphs.run(pdf)


# ---------- пересжатие потоков (идёт при каждом сохранении) ----------
def pack_guess(p, pdf, ctx):
    heavy = sorted(page_streams(pdf), key=raw_len, reverse=True)[:6]
    was = now = 0
    for s in heavy:
        if str(s.get('/Filter', '')) != '/FlateDecode':
            continue
        try:
            d = s.read_bytes()
        except Exception:
            continue
        was += raw_len(s)
        now += len(zlib.compress(d, 9))
    return int((1 - now / was) * p['vec']['b']) if was and now < was else 0


WAYS = [
    {'id': 'same', 'name': 'повторы', 'about': 'одинаковые картинки и шрифты хранятся один раз', 'tags': ['база'],
     'sees': lambda p: p['same']['b'] > 0, 'claims': lambda part: False, 'guess': lambda p, pdf, ctx: p['same']['b'], 'run': same_run},
    {'id': 'junk', 'name': 'служебные данные', 'about': 'данные программы вёрстки и миниатюры страниц — на вид не влияют', 'tags': ['база'],
     'sees': lambda p: p['junk']['b'] > 0, 'claims': lambda part: part == 'junk', 'guess': lambda p, pdf, ctx: p['junk']['b'], 'run': junk_run},
    {'id': 'glyphs', 'name': 'буквы-контуры', 'about': 'текст нарисован контурами: каждая буква хранится один раз', 'tags': ['особый'],
     'sees': outlined, 'claims': lambda part: part == 'vec', 'guess': lambda p, pdf, ctx: int(p['vec']['b'] * 0.75), 'run': glyphs_run},
    {'id': 'round', 'name': 'векторы', 'about': 'координаты линий округлены до 0,005 pt', 'tags': ['база'],
     'sees': round_sees, 'claims': lambda part: part == 'vec', 'guess': round_guess, 'run': round_run},
    {'id': 'cmyk', 'name': 'CMYK → обычные цвета', 'about': 'картинки из типографских цветов переведены в обычные', 'tags': ['особый'],
     'sees': lambda p: any(_cmyk(im) for im in p['images']), 'claims': lambda part: isinstance(part, dict) and _cmyk(part),
     'guess': cmyk_guess, 'run': cmyk_run},
    {'id': 'photo', 'name': 'фото', 'about': 'слишком подробные фото уменьшены до 200 ppi, тяжёлые JPEG пересжаты', 'tags': ['база'],
     'sees': photo_sees, 'claims': lambda part: isinstance(part, dict) and photo_claims(part), 'guess': photo_guess, 'run': photo_run},
    {'id': 'pack', 'name': 'пересжатие', 'about': 'внутренние данные пересжаты сильнее (без потерь)', 'tags': ['база'],
     'sees': lambda p: True, 'claims': lambda part: False, 'guess': pack_guess, 'run': None},
]

KNOWN = [
    {'id': 'jpeg_ok', 'name': 'фото уже сжаты (JPEG до 300 ppi)',
     'claims': lambda part, p: isinstance(part, dict) and _jpeg(part) and part['cs'] in ('rgb', 'gray', 'icc') and part['ppi'] <= img.MAX_PPI * 1.05},
    {'id': 'img_small', 'name': 'мелкие картинки, схемы, маски, ч/б сканы',
     'claims': lambda part, p: isinstance(part, dict) and (part['b'] < 64 * KB or part['cs'] in ('index', 'mask', 'spot') or part['bpc'] == 1
                                                         or part['smask'] or any(x in part['f'] for x in ('JBIG2', 'CCITTFax', 'JPX')))},
    {'id': 'vec_ok', 'name': 'векторы уже компактные (координаты округлены)',
     'claims': lambda part, p: part == 'vec'},
    {'id': 'fonts', 'name': 'шрифты', 'claims': lambda part, p: part == 'fonts'},
    {'id': 'other', 'name': 'служебная часть PDF (меньше 2 МБ или 15% файла)',
     'claims': lambda part, p: part == 'other' and (p['other']['b'] < 0.15 * p['size'] or p['other']['b'] < 2 * MB)},
]


def parts(p):
    """Части веса: каждая картинка — отдельно; векторы, шрифты, служебное, остальное — целиком."""
    out = [(im, im['b']) for im in p['images']]
    out += [('vec', p['vec']['b']), ('fonts', p['fonts']['b']), ('junk', p['junk']['b']), ('other', p['other']['b'])]
    return [(x, b) for x, b in out if b > 0]


def owner(part, p):
    """Кто забрал часть: id способа, id знакомого случая или None (новое)."""
    for w in WAYS:
        if w['sees'](p) and w['claims'](part):
            return w['id']
    for k in KNOWN:
        if k['claims'](part, p):
            return k['id']
    return None


def unclaimed(p):
    """Новое: части, которые не взял ни способ, ни знакомый случай. Сгруппировано по виду."""
    groups = {}
    for part, b in parts(p):
        if owner(part, p) is not None:
            continue
        if isinstance(part, dict):
            key = f"картинки {part['f']} {part['cs']} {part['bpc']}bit"
            g = groups.setdefault(key, {'what': key, 'b': 0, 'n': 0, 'ppi': [], 'examples': []})
            g['ppi'].append(part['ppi'])
            if len(g['examples']) < 3:
                g['examples'].append({k: part[k] for k in ('obj', 'w', 'h', 'ppi', 'b')})
        else:
            g = groups.setdefault(part, {'what': part, 'b': 0, 'n': 0})
        g['b'] += b
        g['n'] += 1
    out = sorted(groups.values(), key=lambda g: -g['b'])
    for g in out:
        if 'ppi' in g:
            ps = sorted(x for x in g['ppi'] if x)
            g['ppi'] = f'{ps[0]}–{ps[-1]}' if ps else '?'
    return out
