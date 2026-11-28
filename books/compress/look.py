"""Осмотр книги: из чего состоит вес PDF.

Возвращает «профиль»: картинки (каждая — с фильтром, цветом, ppi, весом), векторы страниц,
шрифты, служебные данные, повторы. По профилю способы (ways.py) решают, могут ли они помочь,
а знакомые случаи (KNOWN в ways.py) отмечают то, что уже сжато.
"""
import hashlib
import os
import re
import subprocess
import zlib

import pikepdf

from .img import image_ppi

FONT_KEYS = ('/FontFile', '/FontFile2', '/FontFile3')


def filters(o):
    f = o.get('/Filter')
    if f is None:
        return []
    return [str(x) for x in f] if isinstance(f, pikepdf.Array) else [str(f)]


def color(o):
    cs = o.get('/ColorSpace')
    if cs is None:
        return 'mask' if o.get('/ImageMask') else 'none'
    if isinstance(cs, pikepdf.Array) and len(cs):
        head = str(cs[0])
        if head == '/ICCBased':
            try:
                return {1: 'gray', 3: 'rgb', 4: 'cmyk'}.get(int(cs[1].get('/N', 0)), 'icc')
            except Exception:
                return 'icc'
        return {'/Indexed': 'index', '/Separation': 'spot', '/DeviceN': 'spot', '/Lab': 'lab', '/CalRGB': 'rgb', '/CalGray': 'gray'}.get(head, head.strip('/').lower())
    return {'/DeviceRGB': 'rgb', '/DeviceGray': 'gray', '/DeviceCMYK': 'cmyk'}.get(str(cs), str(cs).strip('/').lower())


def raw_len(o):
    try:
        return len(o.read_raw_bytes())
    except Exception:
        return 0


def page_streams(pdf):
    """Потоки страниц и форм (векторы): (поток, масштаб)."""
    seen = set()
    for page in pdf.pages:
        c = page.obj.get('/Contents')
        for s in (list(c) if isinstance(c, pikepdf.Array) else [c]):
            if isinstance(s, pikepdf.Stream) and s.objgen not in seen:
                seen.add(s.objgen)
                yield s
    for o in pdf.objects:
        if isinstance(o, pikepdf.Stream) and o.get('/Subtype') == '/Form' and o.objgen not in seen:
            seen.add(o.objgen)
            yield o


def private_streams(pdf):
    """Служебные данные, которые на вид страницы не влияют: /PieceInfo (данные InDesign/Illustrator), /Thumb (миниатюры)."""
    found = {}

    def walk(x, depth=0):
        if depth > 6:
            return
        if isinstance(x, pikepdf.Stream):
            found[x.objgen] = raw_len(x)
            x = x.stream_dict
        if isinstance(x, pikepdf.Dictionary):
            for k in list(x.keys()):
                walk(x[k], depth + 1)
        elif isinstance(x, pikepdf.Array):
            for v in x:
                walk(v, depth + 1)

    holders = [p.obj for p in pdf.pages] + [o for o in pdf.objects if isinstance(o, pikepdf.Stream) and o.get('/Subtype') == '/Form']
    for h in holders:
        if '/PieceInfo' in h:
            walk(h.PieceInfo)
        th = h.get('/Thumb')
        if isinstance(th, pikepdf.Stream):
            found[th.objgen] = raw_len(th)
    if '/PieceInfo' in pdf.Root:
        walk(pdf.Root.PieceInfo)
    return found


def stream_key(o):
    """Отпечаток потока: одинаковые байты и одинаковое описание → это один и тот же объект."""
    h = hashlib.sha1(o.read_raw_bytes())
    for k in ('/Filter', '/DecodeParms', '/Width', '/Height', '/ColorSpace', '/BitsPerComponent', '/Decode', '/ImageMask',
              '/Length1', '/Length2', '/Length3', '/Subtype', '/Intent', '/Interpolate'):
        v = o.get(k)
        if v is not None:
            h.update(k.encode() + repr(v.unparse() if hasattr(v, 'unparse') else v).encode())
    for k in ('/SMask', '/Mask'):
        v = o.get(k)
        if isinstance(v, pikepdf.Stream):
            h.update(k.encode() + hashlib.sha1(v.read_raw_bytes()).digest())
        elif v is not None:
            h.update(k.encode() + repr(v).encode())
    return h.hexdigest()


def duplicates(pdf):
    """Одинаковые картинки и программы шрифтов: {objgen копии: objgen оригинала}, сколько байт лишних."""
    first, dup, extra = {}, {}, 0
    for o in pdf.objects:
        if not isinstance(o, pikepdf.Stream):
            continue
        if o.get('/Subtype') == '/Image' or '/Length1' in o or '/Length2' in o or o.get('/Subtype') in ('/Type1C', '/CIDFontType0C', '/OpenType'):
            k = stream_key(o)
            if k in first:
                dup[o.objgen] = first[k]
                extra += raw_len(o)
            else:
                first[k] = o.objgen
    return dup, extra


def text_words(path, pages, sample=10):
    """Сколько слов в текстовом слое на нескольких страницах из середины (текст контурами → почти ноль)."""
    if pages < 1:
        return 0, 0
    a = max(1, pages // 2 - sample // 2)
    b = min(pages, a + sample - 1)
    out = subprocess.run(['pdftotext', '-f', str(a), '-l', str(b), path, '-'], capture_output=True, text=True).stdout
    return len(re.findall(r'\w{2,}', out)), b - a + 1


NUMS = re.compile(rb'(?<![\w.])-?\d*\.(\d+)')


def look(path):
    size = os.path.getsize(path)
    pdf = pikepdf.open(path)
    ppi = image_ppi(path)
    images = []
    for o in pdf.objects:
        if isinstance(o, pikepdf.Stream) and o.get('/Subtype') == '/Image':
            images.append({
                'obj': o.objgen[0], 'f': '+'.join(x.strip('/').replace('Decode', '') for x in filters(o)) or 'raw',
                'cs': color(o), 'bpc': int(o.get('/BitsPerComponent', 1) or 1), 'w': int(o.get('/Width', 0)), 'h': int(o.get('/Height', 0)),
                'ppi': round(ppi.get(o.objgen[0], 0)), 'b': raw_len(o), 'mask': o.get('/SMask') is not None,
            })
    # смаски — тоже картинки; помечаем, чтобы не считать их «фото»
    smasks = {o.SMask.objgen[0] for o in pdf.objects if isinstance(o, pikepdf.Stream) and isinstance(o.get('/SMask'), pikepdf.Stream)}
    for im in images:
        im['smask'] = im['obj'] in smasks
    vec = list(page_streams(pdf))
    vec_b = sum(raw_len(s) for s in vec)
    # точность координат на самых тяжёлых потоках: сколько чисел с 3+ знаками после запятой
    heavy = sorted(vec, key=raw_len, reverse=True)[:6]
    fine = tot = 0
    for s in heavy:
        try:
            d = s.read_bytes()[:400000]
        except Exception:
            continue
        for m in NUMS.finditer(d):
            tot += 1
            fine += len(m.group(1)) >= 3
    fonts_b = sum(raw_len(o) for o in pdf.objects if isinstance(o, pikepdf.Dictionary) and o.get('/Type') == '/FontDescriptor'
                  for k in FONT_KEYS if isinstance(o.get(k), pikepdf.Stream))
    priv = private_streams(pdf)
    dup, dup_b = duplicates(pdf)
    words, sampled = text_words(path, len(pdf.pages))
    nfonts = sum(1 for o in pdf.objects if isinstance(o, pikepdf.Dictionary) and o.get('/Type') == '/Font')
    known = sum(im['b'] for im in images) + vec_b + fonts_b + sum(priv.values())
    prof = {
        'size': size, 'pages': len(pdf.pages), 'producer': str(pdf.docinfo.get('/Producer', '')) if pdf.docinfo else '',
        'creator': str(pdf.docinfo.get('/Creator', '')) if pdf.docinfo else '',
        'images': images, 'vec': {'b': vec_b, 'n': len(vec), 'fine': round(fine / tot, 3) if tot else 0},
        'fonts': {'b': fonts_b, 'n': nfonts}, 'junk': {'b': sum(priv.values()), 'n': len(priv)},
        'same': {'b': dup_b, 'n': len(dup)}, 'words': round(words / sampled, 1) if sampled else 0,
        'other': {'b': max(0, size - known)},
    }
    pdf.close()
    return prof


def zsize(data):
    return len(zlib.compress(data, 9))
