// Слова для поиска по книгам. Ровно те же правила — в books/stem.py (проверяется тестом).
const byLen = (s) => s.split(' ').sort((a, b) => b.length - a.length);
const RU = byLen('иями ями ами иях ого его ому ему ыми ими ией ешь ете ите ться тся ает яет ует ают яют уют ала яла ила ыла ели али или '
  + 'ов ев ей ой ий ый им ым ою ею ая яя ое ее ую юю ом ем ам ям ах ях ых их ию ия ие ии ью ет ит ут ют ат ят ть ла ло ли '
  + 'а я о е ы и у ю ь й');
const LAT = byLen('lardan larni larga larda lari lar ning dagi dan ni ga da ing ed es s');

// длина строки не меняется — позиции совпадают с исходным текстом (нужно для кусочка текста)
export const normText = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ‘’`]/g, "'");
export const WORD_RE = /[a-zа-яўқғҳ0-9']+/g;

export function words(s) {
  return (normText(s).match(WORD_RE) || []).map((w) => w.replace(/^'+|'+$/g, '')).filter((w) => w.length >= 2);
}

export function stem(w) {
  if (/\d/.test(w)) return w;
  const ends = /[а-яўқғҳ]/.test(w) ? RU : LAT;
  for (const e of ends) if (w.endsWith(e) && w.length - e.length >= 3) return w.slice(0, -e.length);
  return w;
}
