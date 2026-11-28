"""Текст, нарисованный контурами (из набора pdf_kit, glyphs.py).

Каждая повторяющаяся буква хранится один раз (Form XObject), на страницах — ссылки на неё.
Обычно файл меньше в 5–15 раз. Запускать на исходных векторах (не после округления vec.py).
"""
import pikepdf
from pikepdf import Name, Dictionary, Array
from .vec import TOK, NUM, skip_string, fmt

TOL = 0.005
PATH_CONS = {b'm', b'l', b'c', b'v', b'y', b'h', b're'}
FILLS = {b'f', b'F', b'f*'}
Q = 50  # key quantization: 1/50 pt


def nd_for(scale, tol=TOL):
    for k in (1, 2, 3, 4):
        if 0.5 * 10 ** -k * scale <= tol:
            return k
    return None


def tokenize(d):
    """Yield instructions: (start, end, op, operands[(s,e,tok)], ok_numeric)."""
    pos = 0; n = len(d)
    operands = []; nonnum = False; start = None
    match = TOK.match
    while pos < n:
        m = match(d, pos)
        if not m or m.end() == pos:
            if not d[pos:].strip():
                break
            raise ValueError('tokenize')
        if m.group(1):
            if start is None: start = m.start(1)
            pos = skip_string(d, m.end()); nonnum = True
            continue
        tok = m.group(2); s, e = m.span(2); pos = m.end()
        c = tok[0]
        if c == 37:  # comment
            continue
        if start is None: start = s
        if c in b'0123456789+-.' and NUM.match(tok):
            operands.append((s, e, tok)); continue
        if c in b'/<>[]{}':
            nonnum = True; continue
        if tok in (b'true', b'false', b'null'):
            nonnum = True; continue
        yield (start, e, tok, operands, not nonnum)
        if tok == b'ID':
            raise ValueError('inline image')
        operands = []; nonnum = False; start = None


def subpaths_of(instrs):
    """instrs: list of (op, [floats]) path construction ops -> list of subpaths."""
    subs = []
    for op, v in instrs:
        if op == b'm' or op == b're':
            subs.append([(op, v)])
        else:
            if not subs:
                return None
            subs[-1].append((op, v))
    return subs


def xrange_of(sub):
    xs = []
    for op, v in sub:
        if op == b're':
            xs += [v[0], v[0] + v[2]]
        else:
            xs += v[0::2]
    return (min(xs), max(xs)) if xs else (0, 0)


def group_subpaths(subs):
    groups = []
    cur = [subs[0]]; lo, hi = xrange_of(subs[0])
    for s in subs[1:]:
        a, b = xrange_of(s)
        if a < hi - 0.01 and b > lo + 0.01:
            cur.append(s); lo = min(lo, a); hi = max(hi, b)
        else:
            groups.append(cur); cur = [s]; lo, hi = a, b
    groups.append(cur)
    return groups


def rel(group):
    x0, y0 = group[0][0][1][0], group[0][0][1][1]
    out = []
    for sub in group:
        for op, v in sub:
            if op == b're':
                r = [v[0] - x0, v[1] - y0, v[2], v[3]]
            else:
                r = [(x - x0) if i % 2 == 0 else (x - y0) for i, x in enumerate(v)]
            out.append((op, r))
    return x0, y0, out


def key_of(relops, fill):
    parts = [fill]
    for op, r in relops:
        parts.append(op)
        parts.extend(round(x * Q) for x in r)
    return tuple(parts)


def emit_path(relops_or_abs, nd):
    out = []
    for op, v in relops_or_abs:
        out.append(b' '.join([fmt(x, nd) for x in v] + [op]))
    return b' '.join(out)


class Doc:
    def __init__(self, pdf):
        self.pdf = pdf
        self.counts = {}
        self.forms = {}   # key -> (name, objref)
        self.nid = 0

    def analyze(self, d, scale, count):
        """Walk a content stream. If count: tally keys. Else: return rewritten bytes and used glyph names."""
        out = []; last = 0; used = {}
        stack = []
        pending = []   # path construction instrs: (start, op, floats)
        pstart = None
        for (s, e, op, operands, ok) in tokenize(d):
            if op in PATH_CONS and ok:
                if pstart is None: pstart = s
                pending.append((op, [float(t) for (_, _, t) in operands]))
                continue
            if pending and op in FILLS and ok and not operands:
                res = self.handle_run(pending, op, scale, count, used)
                if res is not None and not count:
                    out.append(d[last:pstart]); out.append(res); last = e
                pending = []; pstart = None
                continue
            pending = []; pstart = None
            if op == b'q':
                stack.append(scale)
            elif op == b'Q':
                if stack: scale = stack.pop()
            elif op == b'cm' and ok and len(operands) == 6:
                v = [float(t) for (_, _, t) in operands]
                scale *= max(abs(v[0]) + abs(v[2]), abs(v[1]) + abs(v[3]), 1e-9)
        if count:
            return None
        out.append(d[last:])
        return b''.join(out), used

    def handle_run(self, pending, fill, scale, count, used):
        nd = nd_for(scale)
        if nd is None or scale > 5:
            return None
        subs = subpaths_of(pending)
        if not subs:
            return None
        groups = group_subpaths(subs)
        items = []
        for g in groups:
            x0, y0, relops = rel(g)
            k = key_of(relops, fill)
            xs = [x for op, r in relops for x in (r[0::2] if op != b're' else [r[0], r[0] + r[2]])]
            ys = [y for op, r in relops for y in (r[1::2] if op != b're' else [r[1], r[1] + r[3]])]
            if any(op == b're' for op, r in relops) or (xs and max(xs) - min(xs) < 1.2 and max(ys) - min(ys) < 1.2):
                k = None   # tiny dots: keep inline
            if count:
                if k is not None:
                    self.counts[k] = self.counts.get(k, 0) + 1
            else:
                items.append((k, x0, y0, relops, g))
        if count:
            return None
        nda = nd_for(scale, TOL) or 4   # anchors: tighter
        pieces = []
        block = []   # consecutive glyph placements
        inline = []  # consecutive inline groups

        def flush_block():
            if not block:
                return
            parts = [b'q']
            px = py = 0.0
            for name, ax, ay in block:
                parts.append(b'1 0 0 1 ' + fmt(ax - px, nda) + b' ' + fmt(ay - py, nda) + b' cm ' + name + b' Do')
                px, py = ax, ay
            parts.append(b'Q')
            pieces.append(b' '.join(parts)); block.clear()

        def flush_inline():
            if not inline:
                return
            ops = [x for g in inline for sub in g for x in sub]
            pieces.append(emit_path(ops, nd) + b' ' + fill); inline.clear()

        for k, x0, y0, relops, g in items:
            if k is not None and self.counts.get(k, 0) >= 2:
                flush_inline()
                name = self.form_for(k, relops, fill)
                used[name] = self.forms[k][1]
                ax = float(fmt(x0, nda)); ay = float(fmt(y0, nda))
                block.append((name, ax, ay))
            else:
                flush_block()
                inline.append(g)
        flush_block(); flush_inline()
        return b' '.join(pieces)

    def form_for(self, k, relops, fill):
        if k in self.forms:
            return self.forms[k][0]
        self.nid += 1
        name = b'/Gl' + str(self.nid).encode()
        xs = []; ys = []
        for op, r in relops:
            if op == b're':
                xs += [r[0], r[0] + r[2]]; ys += [r[1], r[1] + r[3]]
            else:
                xs += r[0::2]; ys += r[1::2]
        bbox = [min(xs) - 1, min(ys) - 1, max(xs) + 1, max(ys) + 1] if xs else [0, 0, 1, 1]
        content = emit_path(relops, 2) + b' ' + fill
        st = pikepdf.Stream(self.pdf, content)
        st.Type = Name.XObject; st.Subtype = Name.Form
        st.BBox = Array([round(x, 2) for x in bbox])
        ref = self.pdf.make_indirect(st)
        self.forms[k] = (name, ref)
        return name


def streams(pdf):
    """Yield (owner_kind, owner, stream, base_scale)."""
    seen = set()
    for page in pdf.pages:
        c = page.obj.get('/Contents')
        if isinstance(c, pikepdf.Array):
            if len(c) > 1:
                page.contents_coalesce(); c = page.obj.get('/Contents')
            if isinstance(c, pikepdf.Array):
                c = c[0]
        if isinstance(c, pikepdf.Stream) and c.objgen not in seen:
            seen.add(c.objgen)
            yield ('page', page, c, float(page.obj.get('/UserUnit', 1)))
        res = page.obj.get('/Resources')
        if res is not None and '/XObject' in res:
            for nm, xo in res.XObject.items():
                if isinstance(xo, pikepdf.Stream) and xo.get('/Subtype') == '/Form' and xo.objgen not in seen and '/Resources' in xo:
                    seen.add(xo.objgen)
                    yield ('form', xo, xo, 1.0)


def run(pdf):
    """Заменить повторяющиеся буквы-контуры ссылками. Вернуть (форм, пропущено потоков)."""
    for page in pdf.pages:
        if '/Resources' not in page.obj:
            node = page.obj.get('/Parent')
            while node is not None and '/Resources' not in node:
                node = node.get('/Parent')
            if node is not None:
                page.obj.Resources = node.Resources.copy() if isinstance(node.Resources, pikepdf.Dictionary) else node.Resources
    doc = Doc(pdf)
    items = list(streams(pdf))
    bad = 0
    for kind, owner, st, sc in items:
        try:
            doc.analyze(st.read_bytes(), sc, True)
        except ValueError:
            pass
    for kind, owner, st, sc in items:
        try:
            r = doc.analyze(st.read_bytes(), sc, False)
        except ValueError:
            bad += 1; continue
        data, used = r
        st.write(data)
        if not used:
            continue
        if kind == 'page':
            res = owner.obj.get('/Resources')
            if res is None:
                owner.obj.Resources = Dictionary(); res = owner.obj.Resources
        else:
            res = owner.Resources
        if '/XObject' not in res:
            res.XObject = Dictionary()
        xod = res.XObject
        for name, ref in used.items():
            xod[name.decode()] = ref
    return len(doc.forms), bad
