"""Фото: уменьшение слишком подробных и пересжатие (из набора pdf_kit, shrink.py и geo.py)."""
import io
import subprocess
import zlib

import pikepdf
from pikepdf import Name
from PIL import Image

TARGET_PPI = 200    # картинки подробнее MAX_PPI уменьшаются до этого
MAX_PPI = 300
JPEG_Q = 85

def image_ppi(path):
    out = subprocess.run(['pdfimages', '-list', path], capture_output=True, text=True).stdout
    ppi = {}
    for line in out.splitlines()[2:]:
        f = line.split()
        if len(f) < 14:
            continue
        try:
            obj = int(f[10]); xp = float(f[12]); yp = float(f[13])
        except ValueError:
            continue
        p = min(xp, yp)
        ppi[obj] = min(ppi.get(obj, 1e9), p)
    return ppi


def simple_cs(img):
    cs = img.get('/ColorSpace')
    if cs is None:
        return None
    if cs == '/DeviceRGB':
        return 'RGB'
    if cs == '/DeviceGray':
        return 'L'
    if isinstance(cs, pikepdf.Array) and len(cs) == 2 and cs[0] == '/ICCBased':
        n = int(cs[1].get('/N', 0))
        return {1: 'L', 3: 'RGB'}.get(n)
    return None


def process_images(pdf, ppi):
    stats = [0, 0]
    smask_scale = {}
    for obj in pdf.objects:
        if not isinstance(obj, pikepdf.Stream) or obj.get('/Subtype') != '/Image':
            continue
        if obj.get('/ImageMask') or '/Decode' in obj or '/Mask' in obj and not isinstance(obj.Mask, pikepdf.Stream):
            continue
        if int(obj.get('/BitsPerComponent', 0)) != 8:
            continue
        mode = simple_cs(obj)
        filt = obj.get('/Filter')
        if isinstance(filt, pikepdf.Array):
            if len(filt) != 1:
                continue
            filt = filt[0]
        if filt not in ('/DCTDecode', '/FlateDecode'):
            continue
        if mode is None:
            continue
        raw = obj.read_raw_bytes()
        p = ppi.get(obj.objgen[0])
        w, h = int(obj.Width), int(obj.Height)
        factor = 1.0
        if p and p > MAX_PPI:
            factor = TARGET_PPI / p
        if factor >= 1.0 and filt != '/DCTDecode':
            continue
        if factor >= 1.0 and len(raw) < 30000:
            continue
        try:
            if filt == '/DCTDecode':
                pil = Image.open(io.BytesIO(raw))
                pil.load()
            else:
                pil = Image.frombytes(mode, (w, h), obj.read_bytes())
        except Exception:
            continue
        if pil.mode != mode:
            continue
        nw, nh = w, h
        if factor < 1.0:
            nw, nh = max(1, round(w * factor)), max(1, round(h * factor))
            pil = pil.resize((nw, nh), Image.LANCZOS)
        if filt == '/DCTDecode':
            buf = io.BytesIO()
            pil.save(buf, 'JPEG', quality=JPEG_Q, optimize=True, subsampling='4:2:0' if pil.mode == 'RGB' else 0)
            data = buf.getvalue()
            new_filter = Name.DCTDecode
        else:
            data = zlib.compress(pil.tobytes(), 9)
            new_filter = Name.FlateDecode
        if factor >= 1.0 and len(data) > 0.7 * len(raw):
            continue
        if len(data) >= len(raw):
            continue
        obj.write(data, filter=new_filter)
        if '/DecodeParms' in obj:
            del obj['/DecodeParms']
        obj.Width, obj.Height = nw, nh
        stats[0] += len(raw); stats[1] += len(data)
        sm = obj.get('/SMask')
        if factor < 1.0 and isinstance(sm, pikepdf.Stream):
            smask_scale[sm.objgen] = (sm, nw, nh)
    for sm, nw, nh in smask_scale.values():
        try:
            if int(sm.get('/BitsPerComponent', 0)) != 8 or '/Decode' in sm:
                continue
            if int(sm.Width) <= nw:
                continue
            raw = sm.read_raw_bytes()
            if simple_cs(sm) != 'L' and sm.get('/ColorSpace') is not None:
                continue
            pil = Image.frombytes('L', (int(sm.Width), int(sm.Height)), sm.read_bytes())
            pil = pil.resize((nw, nh), Image.LANCZOS)
            data = zlib.compress(pil.tobytes(), 9)
            sm.write(data, filter=Name.FlateDecode)
            if '/DecodeParms' in sm:
                del sm['/DecodeParms']
            sm.Width, sm.Height = nw, nh
            stats[0] += len(raw); stats[1] += len(data)
        except Exception:
            pass
    return stats


# ---------- CMYK → обычные цвета (geo.py) ----------
ICC = __file__.rsplit('/', 1)[0] + '/FOGRA39L_coated.icc'  # профиль типографской печати (из пакета colorprofiles, TeX Live)
CMYK_CAP, CMYK_Q = 250, 85
_xf = None


def _transform():
    global _xf
    if _xf is None:
        from PIL import ImageCms
        _xf = ImageCms.buildTransform(ImageCms.getOpenProfile(ICC), ImageCms.createProfile('sRGB'), 'CMYK', 'RGB',
                                      renderingIntent=ImageCms.Intent.PERCEPTUAL)
    return _xf


def cmyk_candidates(pdf):
    """Картинки JPEG в CMYK (и обёрнутые в Flate после iLovePDF)."""
    for o in pdf.objects:
        if not isinstance(o, pikepdf.Stream) or o.get('/Subtype') != '/Image':
            continue
        f = o.get('/Filter')
        f = [str(x) for x in f] if isinstance(f, pikepdf.Array) else [str(f)]
        if f[-1] != '/DCTDecode' or '/Decode' in o or int(o.get('/BitsPerComponent', 0)) != 8:
            continue
        if o.get('/ColorSpace') != '/DeviceCMYK':
            continue
        yield o, f


def cmyk_one(o, f, ppi, write=True):
    """Перевести одну картинку. Вернуть (было, стало) байт или None, если не трогали."""
    from PIL import ImageCms, ImageChops
    raw = o.read_raw_bytes()
    jp = zlib.decompress(raw) if f == ['/FlateDecode', '/DCTDecode'] else raw
    try:
        im = Image.open(io.BytesIO(jp)); im.load()
    except Exception:
        return None
    if im.info.get('adobe') or im.mode != 'CMYK':
        return None  # «перевёрнутый» CMYK от Adobe — не трогаем
    im = ImageChops.invert(im)  # Pillow читает простой CMYK JPEG наоборот — без этого фото выйдет негативом
    im = ImageCms.applyTransform(im, _transform())
    p = ppi.get(o.objgen[0])
    if p and p > CMYK_CAP * 1.1:
        k = CMYK_CAP / p
        im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    b = io.BytesIO()
    im.save(b, 'JPEG', quality=CMYK_Q, optimize=True)
    data = b.getvalue()
    if len(data) >= len(raw):
        return None
    if write:
        o.write(data, filter=Name.DCTDecode)
        if '/DecodeParms' in o:
            del o['/DecodeParms']
        o.Width, o.Height = im.width, im.height
        o.ColorSpace = Name.DeviceRGB
    return len(raw), len(data)


def process_cmyk(pdf, ppi):
    before = after = 0
    for o, f in list(cmyk_candidates(pdf)):
        r = cmyk_one(o, f, ppi)
        if r:
            before += r[0]; after += r[1]
    return before, after
