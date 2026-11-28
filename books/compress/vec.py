"""Округление координат векторов (из набора pdf_kit, shrink.py).

Координаты линий и кривых округляются до 0,005 pt — глазом не видно, а текст страницы
становится короче. Грубее не округлять: портятся тонкие рамки из двух вложенных фигур.
"""
import re
import pikepdf

TOL = 0.005

PATH_OPS = {b'm', b'l', b'c', b'v', b'y', b're'}
PAINT = {b'f', b'F', b'f*', b'S', b's', b'B', b'B*', b'b', b'b*', b'n'}
TOK = re.compile(rb'[\x00\t\n\x0c\r ]*(?:(\()|(<<|>>|<[0-9A-Fa-f\x00\t\n\x0c\r ]*>|[\[\]{}]|/[^\x00\t\n\x0c\r /\[\]()<>{}%]*|%[^\r\n]*|[^\x00\t\n\x0c\r /\[\]()<>{}%]+))')
NUM = re.compile(rb'[+-]?(\d+\.?\d*|\.\d+)$')


def fmt(v, nd):
    t = ('%.*f' % (nd, v)).rstrip('0').rstrip('.')
    if t in ('-0', '', '-'):
        return b'0'
    if t.startswith('0.'):
        t = t[1:]
    elif t.startswith('-0.'):
        t = '-' + t[2:]
    return t.encode()


def skip_string(d, i):
    depth = 1
    n = len(d)
    while i < n:
        c = d[i]
        if c == 92:      # backslash
            i += 2
            continue
        if c == 40:
            depth += 1
        elif c == 41:
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return n


def round_stream(d, base_scale):
    if re.search(rb'(^|[\s\]>)])BI[\s/]', d):
        return None   # inline images: leave untouched
    out = []
    last = 0
    pos = 0
    n = len(d)
    operands = []     # (start, end, value) numeric
    nonnum = False
    scale = base_scale
    stack = []
    pend = []; clip = False; pend_bad = False
    match = TOK.match
    while pos < n:
        m = match(d, pos)
        if not m or m.end() == pos:
            if not d[pos:].strip():
                break
            return None
        if m.group(1):
            pos = skip_string(d, m.end())
            nonnum = True
            continue
        tok = m.group(2)
        s, e = m.span(2)
        pos = m.end()
        c = tok[0]
        if c in b'0123456789+-.':
            if NUM.match(tok):
                operands.append((s, e, tok))
                continue
        if c in b'/<[]{}%':
            if c != 37:
                nonnum = True
            continue
        # operator
        if tok in PATH_OPS and not nonnum and operands:
            nd = None
            for k in (1, 2, 3, 4):
                if 0.5 * 10 ** -k * scale <= TOL:
                    nd = k
                    break
            if nd is not None:
                for (a, b, t) in operands:
                    if b'.' in t:
                        pend.append((a, b, fmt(float(t), nd)))
            else:
                pend_bad = True
        elif tok in (b'h',):
            pass
        elif tok in (b'W', b'W*'):
            clip = True
        elif tok in PAINT:
            if not clip and not pend_bad:
                for (a, b, r) in pend:
                    out.append(d[last:a]); out.append(r); last = b
            pend = []; clip = False; pend_bad = False
        elif tok == b'q':
            stack.append(scale)
        elif tok == b'Q':
            if stack:
                scale = stack.pop()
        elif tok == b'cm' and len(operands) == 6 and not nonnum:
            v = [float(x[2]) for x in operands]
            f = max(abs(v[0]) + abs(v[2]), abs(v[1]) + abs(v[3]))
            scale *= max(f, 1e-9)
        operands = []
        nonnum = False
    out.append(d[last:])
    return b''.join(out)


def matrix_scale(mat):
    try:
        v = [float(x) for x in mat]
        return max(abs(v[0]) + abs(v[2]), abs(v[1]) + abs(v[3]))
    except Exception:
        return 1.0


def process_vectors(pdf):
    seen = set()
    before = after = 0

    def handle(stream, scale):
        nonlocal before, after
        if stream.objgen in seen:
            return
        seen.add(stream.objgen)
        try:
            d = stream.read_bytes()
        except Exception:
            return
        r = round_stream(d, scale)
        before += len(d)
        if r is not None and len(r) < len(d):
            stream.write(r)   # pikepdf compresses on save
            after += len(r)
        else:
            after += len(d)

    def walk_res(res, scale, depth=0):
        if depth > 8 or res is None or '/XObject' not in res:
            return
        for k, xo in res.XObject.items():
            if not isinstance(xo, pikepdf.Stream) or xo.get('/Subtype') != '/Form':
                continue
            if xo.objgen in seen:
                continue
            # unknown invocation scale -> assume up to 10x
            s = 10.0 * matrix_scale(xo.get('/Matrix', [1, 0, 0, 1, 0, 0]))
            handle(xo, s)
            walk_res(xo.get('/Resources'), s, depth + 1)

    for page in pdf.pages:
        uu = float(page.obj.get('/UserUnit', 1))
        c = page.obj.get('/Contents')
        if isinstance(c, pikepdf.Array) and len(c) > 1:
            page.contents_coalesce()
            c = page.obj.get('/Contents')
        if isinstance(c, pikepdf.Array):
            c = c[0]
        if isinstance(c, pikepdf.Stream):
            handle(c, uu)
        walk_res(page.obj.get('/Resources'), uu)
    return before, after
