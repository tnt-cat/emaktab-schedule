"""Слова для поиска по книгам. Ровно те же правила — в books/stem.js (проверяется тестом)."""
import re

RU = sorted("иями ями ами иях ого его ому ему ыми ими ией ешь ете ите ться тся ает яет ует ают яют уют ала яла ила ыла ели али или "
            "ов ев ей ой ий ый им ым ою ею ая яя ое ее ую юю ом ем ам ям ах ях ых их ию ия ие ии ью ет ит ут ют ат ят ть ла ло ли "
            "а я о е ы и у ю ь й".split(), key=len, reverse=True)
LAT = sorted("lardan larni larga larda lari lar ning dagi dan ni ga da ing ed es s".split(), key=len, reverse=True)
WORD = re.compile(r"[a-zа-яўқғҳ0-9']+")


def norm(s):
    s = s.lower().replace("ё", "е")
    return re.sub(r"[ʻʼ‘’`]", "'", s)


def words(s):
    """Слова текста (в нижнем регистре), без апострофов по краям, от 2 букв."""
    out = []
    for w in WORD.findall(norm(s)):
        w = w.strip("'")
        if len(w) >= 2:
            out.append(w)
    return out


def stem(w):
    if re.search(r"\d", w):
        return w
    ends = RU if re.search(r"[а-яўқғҳ]", w) else LAT
    for e in ends:
        if w.endswith(e) and len(w) - len(e) >= 3:
            return w[: -len(e)]
    return w
