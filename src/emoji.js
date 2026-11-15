// Значки оценок (премиум-эмодзи бота). Набор создаётся workflow «Значки оценок» (tools/make_emoji.py).
export const MAXES = [20, 25, 30, 40, 50];

// Тот же порядок, что в tools/make_emoji.py — по нему сопоставляем значки.
export function emojiLabels() {
  const out = [...Array.from({ length: 10 }, (_, i) => String(i + 1)), 'Б', 'П'];
  for (const m of MAXES) for (let n = 0; n <= m; n++) out.push(`${n}/${m}`);
  return out;
}

function square(label) {
  if (label === 'Б' || label === 'П') return '⬜';
  if (label.includes('/')) {
    const [n, m] = label.split('/').map(Number);
    const p = (n / m) * 100;
    return p >= 66 ? '🟩' : p >= 30 ? '🟧' : '🟥';
  }
  const v = Number(label);
  return v >= 8 ? '🟩' : v >= 5 ? '🟧' : '🟥';
}

let MAP = null;
export const setEmojiMap = (m) => { MAP = m; };
export const emojiOn = () => !!MAP;

export function chip(label, text = label) {
  const id = MAP?.[label];
  return id ? `<tg-emoji emoji-id="${id}">${square(label)}</tg-emoji>` : text;
}

// Оценка из compactQuarter → значок (или текст, если значков нет).
export function markHtml(m) {
  if (m.test) {
    const t = `${m.v}/${m.max ?? '?'}`;
    return Number.isInteger(m.v) && MAXES.includes(m.max) && m.v >= 0 && m.v <= m.max ? chip(t, t) : t;
  }
  return Number.isInteger(m.v) && m.v >= 1 && m.v <= 10 ? chip(String(m.v)) : String(m.v);
}

// Ряд оценок вперемешку с пропусками по датам, как на сайте.
export function marksRow(s) {
  const items = [
    ...s.marks.map((m) => ({ date: m.date || '', html: markHtml(m) })),
    ...(s.absences || []).map((a) => ({ date: a.date || '', html: ['Б', 'П'].includes(a.v) ? chip(a.v) : a.v })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return items.map((x) => x.html).join(MAP ? '' : ' ');
}
