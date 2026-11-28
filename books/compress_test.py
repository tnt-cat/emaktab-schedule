"""Проверка сжатия на придуманных книгах: python3 books/compress_test.py

Для каждого способа — своя книга: тяжёлые фото, повторы, CMYK, текст контурами, неизвестный тип
(фото без сжатия — должно попасть в журнал как «новое»), и «плохой» способ, который мылит —
проверка качества должна его отменить. Журнал на GitHub не пишется (печатается сюда).
Нужны: fontTools, pikepdf, Pillow, numpy, poppler-utils.
"""
import io
import os
import shutil
import sys
import tempfile

import numpy as np
import pikepdf
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import compress  # noqa: E402
from compress import learn, ways  # noqa: E402

W, H = 595, 842
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
TEXT = ('Клетка — основная единица строения и жизнедеятельности всех живых организмов. '
        'Вопросы и задания: объясните, почему клетку называют элементарной единицей жизни. ') * 7
rng = np.random.default_rng(1)
journal = []
learn.append = lambda path, text, title: journal.append(text) or True  # не на GitHub


def photo(w, h, seed=0):
    """Похожая на фото картинка: плавные пятна + немного шума."""
    r = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w] / max(w, h)
    a = np.zeros((h, w, 3))
    for c in range(3):
        for _ in range(4):
            fx, fy, ph = r.uniform(1, 8, 2).tolist() + [r.uniform(0, 6)]
            a[..., c] += np.sin(x * fx * 6 + ph) * np.cos(y * fy * 6)
    a = (a - a.min()) / (a.max() - a.min()) * 220 + 15 + r.normal(0, 6, a.shape)
    return Image.fromarray(np.clip(a, 0, 255).astype('uint8'))


def jpeg(im, q=95):
    b = io.BytesIO(); im.save(b, 'JPEG', quality=q); return b.getvalue()


def plain_cmyk(im):
    """JPEG в «простом» CMYK без пометки Adobe — так бывает после InDesign/iLovePDF (география)."""
    from PIL import ImageChops
    b = io.BytesIO(); ImageChops.invert(im.convert('CMYK')).save(b, 'JPEG', quality=95); d = b.getvalue()
    i, out = 2, d[:2]
    while i < len(d) and d[i] == 0xFF:
        m, n = d[i + 1], int.from_bytes(d[i + 2:i + 4], 'big')
        if m == 0xDA:
            return out + d[i:]
        if m != 0xEE:  # APP14 Adobe — выкидываем
            out += d[i:i + 2 + n]
        i += 2 + n
    return out


def book(path, pages, draw):
    """Книга из pikepdf: draw(pdf, i) → (содержимое страницы, ресурсы)."""
    pdf = pikepdf.new()
    for i in range(pages):
        content, res = draw(pdf, i)
        pg = pikepdf.Page(pikepdf.Dictionary(Type=pikepdf.Name.Page, MediaBox=[0, 0, W, H], Resources=res,
                                             Contents=pdf.make_stream(content)))
        pdf.pages.append(pg)
    pdf.save(path)
    return path


def image_obj(pdf, data, w, h, cs='/DeviceRGB', filt='/DCTDecode'):
    st = pikepdf.Stream(pdf, data)
    st.Type, st.Subtype = pikepdf.Name.XObject, pikepdf.Name.Image
    st.Width, st.Height, st.BitsPerComponent = w, h, 8
    st.ColorSpace, st.Filter = pikepdf.Name(cs), pikepdf.Name(filt)
    return pdf.make_indirect(st)


def text_page(pdf, i, outlined=False):
    """Страница с текстом: настоящим шрифтом не встраиваем — рисуем буквы контурами или ставим заглушку-прямоугольники."""
    from fontTools.pens.basePen import BasePen
    from fontTools.ttLib import TTFont
    font = text_page.font = getattr(text_page, 'font', None) or TTFont(FONT)
    cmap, gs = font.getBestCmap(), font.getGlyphSet()
    upm = font['head'].unitsPerEm
    out = []

    class Pen(BasePen):
        def _moveTo(self, p): out.append(f'{p[0]:.3f} {p[1]:.3f} m')
        def _lineTo(self, p): out.append(f'{p[0]:.3f} {p[1]:.3f} l')
        def _curveToOne(self, a, b, c): out.append(f'{a[0]:.3f} {a[1]:.3f} {b[0]:.3f} {b[1]:.3f} {c[0]:.3f} {c[1]:.3f} c')
        def _closePath(self): out.append('h')

    size, x, y = 9, 40, H - 40
    k = size / upm
    for ch in TEXT:
        g = cmap.get(ord(ch))
        if not g:
            continue
        adv = gs[g].width * k
        if x + adv > W - 40:
            x, y = 40, y - 12
        out.append(f'q {k:.5f} 0 0 {k:.5f} {x:.3f} {y:.3f} cm')
        gs[g].draw(Pen(gs))
        out.append('f Q')
        x += adv
    return '\n'.join(out).encode(), pikepdf.Dictionary()


def run(name, path, expect, check=None):
    work = tempfile.mkdtemp()
    p = os.path.join(work, 'b.pdf'); shutil.copy(path, p)
    before = len(journal)
    r = compress.run(p, work, {'name': name, 'id': name})
    ok = expect(r) and (check(r, journal[before:]) if check else True)
    print(('✅' if ok else '❌'), name, f"{r['from'] / 1048576:.1f} → {r['to'] / 1048576:.1f} МБ", r['st'], [w['id'] for w in r['ways']],
          r.get('failed', ''), r['note'], f"новое: {r['new']}", f"{r.get('sec')} с")
    shutil.rmtree(work, ignore_errors=True)
    return ok


def main():
    d = tempfile.mkdtemp()
    res = []

    # 1. Тяжёлые фото: 600 ppi → должно уменьшить до 200 ppi
    ph = [jpeg(photo(1800, 1500, s)) for s in range(12)]
    def d1(pdf, i):
        im = image_obj(pdf, ph[i], 1800, 1500)
        return b'q 216 0 0 180 100 400 cm /Im0 Do Q', pikepdf.Dictionary(XObject=pikepdf.Dictionary(Im0=im))
    res.append(run('фото 600 ppi', book(f'{d}/1.pdf', 12, d1), lambda r: r['st'] == 'done' and 'photo' in [w['id'] for w in r['ways']]))

    # 2. Повторы: одна и та же картинка — отдельной копией на каждой странице
    one = jpeg(photo(900, 700, 7), 90)
    def d2(pdf, i):
        im = image_obj(pdf, one, 900, 700)
        return b'q 400 0 0 311 100 400 cm /Im0 Do Q', pikepdf.Dictionary(XObject=pikepdf.Dictionary(Im0=im))
    res.append(run('повторы', book(f'{d}/2.pdf', 40, d2), lambda r: r['st'] == 'done' and 'same' in [w['id'] for w in r['ways']]))

    # 2б. CMYK (как в географии): переводит в обычные цвета, страницы те же
    cm = [plain_cmyk(photo(1500, 1200, 20 + s)) for s in range(8)]
    def d2b(pdf, i):
        im = image_obj(pdf, cm[i], 1500, 1200, cs='/DeviceCMYK')
        return b'q 360 0 0 288 100 300 cm /Im0 Do Q', pikepdf.Dictionary(XObject=pikepdf.Dictionary(Im0=im))
    res.append(run('CMYK', book(f'{d}/2b.pdf', 8, d2b), lambda r: r['st'] == 'done' and 'cmyk' in [w['id'] for w in r['ways']]))

    # 2в. Повторы + фото: прикидка не больше самой книги
    def d2c(pdf, i):
        im = image_obj(pdf, ph[i % 2], 1800, 1500)
        return b'q 216 0 0 180 100 400 cm /Im0 Do Q', pikepdf.Dictionary(XObject=pikepdf.Dictionary(Im0=im))
    res.append(run('повторы + фото', book(f'{d}/2c.pdf', 10, d2c), lambda r: r['st'] == 'done' and r['guess'] < r['from']))

    # 3. Текст контурами: слов в тексте нет, векторы тяжёлые
    res.append(run('текст контурами', book(f'{d}/3.pdf', 80, lambda pdf, i: text_page(pdf, i, True)),
                   lambda r: r['st'] == 'done' and 'glyphs' in [w['id'] for w in r['ways']]))

    # 4. Неизвестное: фото без сжатия (Flate, 150 ppi) — способа нет → журнал «новое», книга не меняется
    raw = [photo(900, 1200, s) for s in range(6)]
    import zlib
    flat = [zlib.compress(im.tobytes(), 6) for im in raw]
    def d4(pdf, i):
        im = image_obj(pdf, flat[i], 900, 1200, filt='/FlateDecode')
        return b'q 432 0 0 576 80 200 cm /Im0 Do Q', pikepdf.Dictionary(XObject=pikepdf.Dictionary(Im0=im))
    res.append(run('неизвестный тип', book(f'{d}/4.pdf', 6, d4), lambda r: r['new'] and r['st'] in ('small', 'none'),
                   lambda r, j: len(j) == 1 and 'Flate rgb' in j[0] and 'новое' in j[0]))

    # 5. Плохой способ: «фото» мылит картинку — проверка должна его отменить и записать «сбой»
    real = ways.img.process_images

    def blurry(pdf, ppi):
        for o in pdf.objects:
            if isinstance(o, pikepdf.Stream) and o.get('/Subtype') == '/Image':
                im = Image.open(io.BytesIO(o.read_raw_bytes())).filter(ImageFilter.GaussianBlur(6)).resize((300, 250))
                o.write(jpeg(im, 60), filter=pikepdf.Name.DCTDecode)
                o.Width, o.Height = 300, 250
    ways.img.process_images = blurry
    try:
        res.append(run('мылящий способ отменён', f'{d}/1.pdf', lambda r: r['st'] == 'kept' and 'photo' in r.get('failed', []),
                       lambda r, j: any('сбой' in x and 'мыло' in x for x in j)))
    finally:
        ways.img.process_images = real

    shutil.rmtree(d, ignore_errors=True)
    print('Журнал:', *journal, sep='\n\n')
    print('\n✅ Все проверки сжатия прошли' if all(res) else '\n❌ Есть ошибки')
    sys.exit(0 if all(res) else 1)


if __name__ == '__main__':
    main()
