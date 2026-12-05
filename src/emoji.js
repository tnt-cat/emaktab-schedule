// Значки оценок (премиум-эмодзи бота). Набор создаётся workflow «Значки оценок» (tools/make_emoji.py).
export const MAXES = [20, 25, 30, 40, 50];

// Тот же порядок, что в tools/make_emoji.py — по нему сопоставляем значки.
export function emojiLabels() {
  const out = [...Array.from({ length: 10 }, (_, i) => String(i + 1)), 'Б', 'П'];
  for (const m of MAXES) for (let n = 0; n <= m; n++) out.push(`${n}/${m}`);
  return out;
}

// Сжатие оценок: одна плитка вместо нескольких одинаковых («10» ×4 → значок «10» со счётом 4).
// Два вида (настройка «🗜 Сжатие оценок»): a — стопка с кружком-числом, b — точки снизу.
// Порядок как в tools/make_emoji.py: для каждой оценки — штук 2…PACK_MAX.
export const PACK_MAX = 16;
export const PACK_MARKS = [...Array.from({ length: 10 }, (_, i) => String(i + 1)), 'Б', 'П'];
export function packLabels() {
  return PACK_MARKS.flatMap((m) => Array.from({ length: PACK_MAX - 1 }, (_, i) => `${m}x${i + 2}`));
}

// Начальная школа: 1–5 с плюсом/минусом, «ОСВ» и двойные «4/5+» (порядок как в tools/make_emoji.py)
const M5 = [1, 2, 3, 4, 5].flatMap((n) => [`${n}`, `${n}+`, `${n}-`]);
const M5D = [2, 3, 4, 5].flatMap((n) => [`${n}`, `${n}+`, `${n}-`]);
export function emojiLabels5() {
  return [...M5, 'ОСВ', ...M5D.flatMap((a) => M5D.map((b) => `${a}/${b}`))];
}
const square5 = (label) => {
  if (!/^\d/.test(label)) return '⬜';
  const low = Math.min(...label.split('/').map((x) => parseInt(x, 10)));
  return low >= 4 ? '🟩' : low === 3 ? '🟧' : '🟥';
};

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

// Иконки интерфейса — тот же порядок, что в tools/ui_icons.py
export const UI = {
  cal: '📅', hw: '📖', site: '🏫', done: '✅', miss: '❌', wait: '⏳', photo: '📷', proj: '📂',
  dop: '🎓', rem: '⏰', bell: '🔔', prof: '👤', gear: '⚙️', warn: '⚠️', grade: '📝', chart: '📊',
  list: '📋', update: '🔄', party: '🎉', sick: '🏥', trend: '🔮', d1: '🟢', d2: '🟡', d3: '🔴',
  i1: '1️⃣', i2: '2️⃣', i3: '3️⃣', i4: '4️⃣', i5: '5️⃣', hobby: '🎯',
  back: '◀️', next: '▶️', paint: '🎨', edit: '✏️', num: '🔢', star: '⭐', box: '⬜',
  house: '🏠', globe: '🌐', trophy: '🏆', okc: '✔️', plus: '➕', minus: '➖', eyeoff: '🙈', trash: '🗑', clip: '📎', doc: '📄', clock: '🕓', calclock: '🗓', alert: '❗', question: '❓', clap: '👏', confused: '😕', books: '📚', package: '📦', today: '📆', wave: '👋',
  shield: '🛡', users: '👥', door: '🚪', save: '💾', scroll: '📜', beach: '🏖', timer: '⏱', tag: '🏷', lock: '🔒', unlock: '🔓', noentry: '⛔', notebook: '📒', key: '🔑', broom: '🧹', siren: '🚨',
  // предметы
  sub_alg: '➗', sub_geom: '📐', sub_phys: '⚛️', sub_chem: '🧪', sub_bio: '🧬', sub_inf: '💻', sub_eng: '🔤', sub_rus: '🔠', sub_uzb: '🇺🇿', sub_lit: '🪶', sub_histuz: '🕌', sub_world: '🏛', sub_geo: '🌏', sub_pe: '⚽', sub_vosp: '🤲', sub_ndp: '🪖', sub_ogp: '⚖️', sub_ub: '📈', sub_fak: '💡', sub_math: '🟰', sub_nat: '🌱', sub_izo: '🖌', sub_music: '🎵', sub_tech: '✂️', sub_read: '👓',
  // общие
  calc: '🧮', earth: '🌍', micro: '🔬', telescope: '🔭', microbe: '🦠', monitor: '🖥', map: '🗺', bank: '🏦', printer: '🖨', folder: '📁', upload: '📤', download: '📥', wrench: '🔧', megaphone: '📢', pin: '📌',
};
export const UI_KEYS = Object.keys(UI);

let MAP = null;      // оценки → id
let MAP5 = null;     // оценки начальной школы → id
let UIMAP = null;    // иконки → id
let PACK = null;     // сжатые оценки («10x4») → id выбранного вида; null — сжатие выключено
// Режим своих эмодзи в таблицах (у Telegram баг: строки с ними растягиваются в высоту).
// 0 — в таблицах обычные эмодзи; 1–4 — способы обойти баг (выбираются через /emojitest).
let TABLE_MODE = 0;
let TABLE_OK = false;
export function setEmojiMap(m, ui = null, tableMode = 0, m5 = null, pack = null) {
  MAP = m; UIMAP = ui; MAP5 = m5; TABLE_MODE = Number(tableMode) || 0; TABLE_OK = TABLE_MODE > 0; PACK = m ? pack : null;
}

// Отрисовать с чужим режимом таблиц (пульт: оценки пользователя показываем так, как привык смотрящий)
export function withTableMode(mode, fn) {
  const was = [TABLE_MODE, TABLE_OK];
  TABLE_MODE = Number(mode) || 0; TABLE_OK = TABLE_MODE > 0;
  try { return fn(); } finally { [TABLE_MODE, TABLE_OK] = was; }
}

// Обходы бага для таблиц
export function tableFix(tableHtml, mode) {
  if (mode === 2) return tableHtml.replace(/^<table([^>]*)>/, (_, a) => `<table${a.includes('compact') ? a : `${a} compact`}>`);
  if (mode === 3) return tableHtml.replace(/<\/tg-emoji>/g, '</tg-emoji>\u00a0');
  if (mode === 4) return tableHtml.replace(/<td>(?=<tg-emoji)/g, '<td>\u2060').replace(/<\/tg-emoji>(?=<\/td>)/g, '</tg-emoji>\u2060');
  return tableHtml;
}
export const tablesOk = () => TABLE_OK;

const tag = (id, fb) => `<tg-emoji emoji-id="${id}">${fb}</tg-emoji>`;

export function chip(label, text = label) {
  const id = MAP?.[label];
  return id ? tag(id, square(label)) : text;
}

// Иконка интерфейса. В таблицах — только если проверено, что Telegram рисует их там нормально.
export function ic(key, { table = false } = {}) {
  const id = UIMAP?.[key];
  if (!id || (table && !TABLE_OK)) return UI[key] || '';
  return tag(id, UI[key]);
}

// Оценка начальной школы («5-», «4/5+», «ОСВ») → значок или текст
export function chip5(label) {
  const id = MAP5?.[label];
  return id ? tag(id, square5(label)) : esc5(label);
}
const esc5 = (t) => String(t).replace(/[<>&]/g, '');

// Оценка из compactQuarter → значок (или текст, если значков нет).
export function markHtml(m) {
  if (m.five) return chip5(m.label);
  if (m.test) {
    const t = `${m.v}/${m.max ?? '?'}`;
    return Number.isInteger(m.v) && MAXES.includes(m.max) && m.v >= 0 && m.v <= m.max ? chip(t, t) : t;
  }
  return Number.isInteger(m.v) && m.v >= 1 && m.v <= 10 ? chip(String(m.v)) : String(m.v);
}

// Сжатый ряд: одинаковые оценки и пропуски — одной плиткой со счётом (сначала оценки от высшей, потом
// контрольные по датам, потом Б и П). Больше PACK_MAX одинаковых — несколько плиток.
function packedRow(s) {
  const count = new Map();
  const tests = [];
  for (const m of s.marks) {
    if (!m.test && Number.isInteger(m.v) && m.v >= 1 && m.v <= 10) count.set(String(m.v), (count.get(String(m.v)) || 0) + 1);
    else tests.push(m);
  }
  for (const a of s.absences || []) if (['Б', 'П'].includes(a.v)) count.set(a.v, (count.get(a.v) || 0) + 1);
  const tile = (label, n) => {
    const out = [];
    for (let left = n; left > 0; left -= PACK_MAX) {
      const k = Math.min(left, PACK_MAX);
      const id = k > 1 ? PACK[`${label}x${k}`] : null;
      out.push(id ? tag(id, square(label)) : Array.from({ length: k }, () => chip(label)).join(''));
    }
    return out.join('');
  };
  const order = [...PACK_MARKS.slice(0, 10).reverse(), 'Б', 'П'];
  const simple = order.filter((l) => count.has(l) && !['Б', 'П'].includes(l)).map((l) => tile(l, count.get(l)));
  const t = tests.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(markHtml);
  const abs = ['Б', 'П'].filter((l) => count.has(l)).map((l) => tile(l, count.get(l)));
  const items = [...simple, ...t, ...abs];
  return items.reduce((out, x, i) => out + (i && !(x.startsWith('<tg-emoji') && items[i - 1].startsWith('<tg-emoji')) ? ' ' : '') + x, '');
}

// Ряд оценок вперемешку с пропусками по датам, как на сайте.
export function marksRow(s) {
  if (PACK && !s.five) return packedRow(s);
  const items = [
    ...s.marks.map((m) => ({ date: m.date || '', html: markHtml(m) })),
    ...(s.absences || []).map((a) => ({ date: a.date || '', html: ['Б', 'П'].includes(a.v) ? chip(a.v) : a.v })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  // значки идут вплотную, обычный текст — через пробел
  return items.reduce((out, x, i) => out + (i && !(x.html.startsWith('<tg-emoji') && items[i - 1].html.startsWith('<tg-emoji')) ? ' ' : '') + x.html, '');
}

// Заменяет обычные эмодзи в тексте сообщения на свои иконки (кнопки не трогаем — там нельзя).
const REPLACE = [
  ['📅', 'cal'], ['📆', 'today'], ['👋', 'wave'], ['🗓', 'calclock'], ['📚', 'books'], ['📦', 'package'], ['📸', 'photo'], ['🏆', 'trophy'],
  ['❗', 'alert'], ['❓', 'question'], ['👏', 'clap'], ['😕', 'confused'], ['🏠', 'house'], ['🌐', 'globe'], ['📖', 'hw'], ['🏫', 'site'], ['✅', 'done'], ['❌', 'miss'], ['⏳', 'wait'],
  ['📷', 'photo'], ['📂', 'proj'], ['🎓', 'dop'], ['⏰', 'rem'], ['🔔', 'bell'], ['👤', 'prof'],
  ['⚙️', 'gear'], ['⚙', 'gear'], ['⚠️', 'warn'], ['⚠', 'warn'], ['📝', 'grade'], ['📊', 'chart'],
  ['📋', 'list'], ['🔄', 'update'], ['🎉', 'party'], ['🏥', 'sick'], ['🔮', 'trend'],
  ['🟢', 'd1'], ['🟡', 'd2'], ['🔴', 'd3'],
  ['1️⃣', 'i1'], ['2️⃣', 'i2'], ['3️⃣', 'i3'], ['4️⃣', 'i4'], ['5️⃣', 'i5'], ['🎯', 'hobby'],
  ['🛡️', 'shield'], ['🛡', 'shield'], ['👥', 'users'], ['🚪', 'door'], ['💾', 'save'], ['📜', 'scroll'], ['🏖️', 'beach'], ['🏖', 'beach'],
  ['⏱️', 'timer'], ['⏱', 'timer'], ['🏷️', 'tag'], ['🏷', 'tag'], ['🔒', 'lock'], ['🔐', 'lock'], ['🔓', 'unlock'], ['⛔', 'noentry'],
  ['📒', 'notebook'], ['🔑', 'key'], ['🧹', 'broom'], ['🚨', 'siren'],
  // предметы (вариант с \uFE0F — раньше)
  ['⚛️', 'sub_phys'], ['⚖️', 'sub_ogp'], ['✂️', 'sub_tech'],
  ['➗', 'sub_alg'], ['📐', 'sub_geom'], ['🧪', 'sub_chem'], ['🧬', 'sub_bio'], ['💻', 'sub_inf'], ['🔤', 'sub_eng'], ['🔠', 'sub_rus'], ['🇺🇿', 'sub_uzb'], ['🪶', 'sub_lit'], ['🕌', 'sub_histuz'], ['🏛', 'sub_world'], ['🌏', 'sub_geo'], ['⚽', 'sub_pe'], ['🤲', 'sub_vosp'], ['🪖', 'sub_ndp'], ['📈', 'sub_ub'], ['💡', 'sub_fak'], ['🟰', 'sub_math'], ['🌱', 'sub_nat'], ['🖌', 'sub_izo'], ['🎵', 'sub_music'], ['👓', 'sub_read'], ['⚛', 'sub_phys'], ['⚖', 'sub_ogp'], ['🏛️', 'sub_world'], ['✂', 'sub_tech'], ['🖌️', 'sub_izo'],
  ['🧮', 'calc'], ['🌍', 'earth'], ['🌎', 'earth'], ['🔬', 'micro'], ['🔭', 'telescope'], ['🦠', 'microbe'], ['🖥️', 'monitor'], ['🖥', 'monitor'], ['🗺️', 'map'], ['🗺', 'map'], ['🏦', 'bank'], ['🖨️', 'printer'], ['🖨', 'printer'], ['📁', 'folder'], ['📤', 'upload'], ['📥', 'download'], ['🔧', 'wrench'], ['📢', 'megaphone'], ['📌', 'pin'],
];

function swap(text) {
  if (!UIMAP) return text;
  let out = text;
  for (const [emoji, key] of REPLACE) {
    if (UIMAP[key] && out.includes(emoji)) out = out.split(emoji).join(`\u0000${key}\u0000`);
  }
  return out.replace(/\u0000(\w+)\u0000/g, (_, key) => tag(UIMAP[key], UI[key]));
}

// Telegram рисует в одном сообщении не больше 100 своих эмодзи — остальные превращаются в обычные
// (оценки становятся цветными квадратиками). Лишние убираем сами: сначала иконки (вместо них обычные эмодзи),
// потом оценки — их пишем цифрами.
export const EMOJI_LIMIT = 100;
export function capEmoji(html, limit = EMOJI_LIMIT) {
  const re = /<tg-emoji emoji-id="([^"]+)">([\s\S]*?)<\/tg-emoji>/g;
  const all = [...html.matchAll(re)];
  if (all.length <= limit) return html;
  const markOf = new Map();
  for (const [k, id] of Object.entries(MAP || {})) markOf.set(String(id), k);
  for (const [k, id] of Object.entries(MAP5 || {})) markOf.set(String(id), k);
  for (const [k, id] of Object.entries(PACK || {})) markOf.set(String(id), k.replace(/x(\d+)$/, '($1)'));
  let extra = all.length - limit;
  const drop = new Set();
  for (let i = all.length - 1; i >= 0 && extra > 0; i--) if (!markOf.has(all[i][1])) { drop.add(i); extra--; }
  for (let i = all.length - 1; i >= 0 && extra > 0; i--) if (!drop.has(i)) { drop.add(i); extra--; }
  let i = -1;
  return html.replace(re, (whole, id, fb) => {
    i++;
    if (!drop.has(i)) return whole;
    const mark = markOf.get(id);
    return mark ? `\u2009${mark}\u2009` : fb;
  });
}

export function decorate(html) {
  if (!UIMAP || !html) return html;
  return capEmoji(decorateInner(html));
}

// То же без обрезки до 100 — для упаковки ниже
export const decorateFull = (html) => (!UIMAP || !html ? html : decorateInner(html));

// ---- больше 100 своих эмодзи: хвост для плагина exteraGram «emoji_1000» ----
// Telegram оставляет в сообщении 100 своих эмодзи. Остальные убираем из тегов (в тексте остаётся обычный значок),
// а их места и id дописываем в конец текста невидимым хвостом — плагин у получателя возвращает их премиумными.
// Формат хвоста задан плагином и должен совпадать байт в байт: версия 1, varint, int64 LE, zlib,
// "⁤⁣" + по два символа U+FE00+полубайт на каждый байт. Длины — в UTF-16 (в JS это .length).
const MARK = '⁤⁣';
const MAX_TOTAL = 1000;
const MAX_LEN = 4096;
const unesc = (t) => t.replace(/&(lt|gt|amp|quot|#39|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'amp') return '&'; if (k === 'quot') return '"'; if (k === '#39') return "'";
  return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const varint = (n, out) => { while (n > 0x7f) { out.push((n & 0x7f) | 0x80); n = Math.floor(n / 128); } out.push(n); };
async function zlib(bytes) {
  const cs = new CompressionStream('deflate'); // deflate = zlib-обёртка (RFC 1950)
  const w = cs.writable.getWriter();
  w.write(bytes); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
export async function emojiTail(items) { // items: [rel, len, id]
  const ids = [], index = new Map();
  for (const [, , doc] of items) if (!index.has(doc)) { index.set(doc, ids.length); ids.push(doc); }
  const raw = [1];
  varint(ids.length, raw);
  const dv = new DataView(new ArrayBuffer(8));
  for (const doc of ids) { dv.setBigInt64(0, BigInt(doc), true); raw.push(...new Uint8Array(dv.buffer)); }
  varint(items.length, raw);
  let prev = 0;
  for (const [off] of items) { varint(off - prev, raw); prev = off; }
  for (const [, ln] of items) varint(ln, raw);
  for (const [, , doc] of items) varint(index.get(doc), raw);
  const data = await zlib(new Uint8Array(raw));
  let t = MARK;
  for (const b of data) t += String.fromCharCode(0xfe00 + (b >> 4), 0xfe00 + (b & 15));
  return t;
}
async function fitTail(items, room) {
  let lo = 0, hi = items.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if ((await emojiTail(items.slice(0, mid))).length <= room) lo = mid; else hi = mid - 1;
  }
  return lo ? emojiTail(items.slice(0, lo)) : '';
}
// HTML (parse_mode HTML) → первые 100 своих эмодзи остаются, остальные — без тегов + хвост в самом конце.
// rich: true — для rich-сообщения (опыт): после </p> считаем перевод строки, хвост — внутрь последнего </p>.
export async function packEmoji(html, { rich = false } = {}) {
  const parts = [], found = [], stack = [];
  let pos = 0;
  for (const m of String(html).matchAll(/<[^>]*>|[^<]+/g)) {
    const tok = m[0];
    parts.push(tok);
    if (tok[0] !== '<') { pos += unesc(tok).length; continue; }
    const op = tok.match(/^<tg-emoji\s+emoji-id\s*=\s*["']?(\d+)["']?\s*>$/i);
    if (op) stack.push([parts.length - 1, pos, op[1]]);
    else if (/^<\/tg-emoji/i.test(tok) && stack.length) { const [i, start, doc] = stack.pop(); found.push([start, pos - start, doc, i, parts.length - 1]); }
    else if (rich && /^<\/(p|h\d|li|tr|blockquote|summary)>$/i.test(tok)) pos += 1;
  }
  if (found.length <= EMOJI_LIMIT) return html;
  found.sort((a, b) => a[0] - b[0]);
  const base = found[0][0];
  const items = found.slice(EMOJI_LIMIT, MAX_TOTAL).map(([s, ln, doc]) => [s - base, ln, doc]);
  for (const [, , , i, j] of found.slice(EMOJI_LIMIT)) parts[i] = parts[j] = '';
  const tail = await fitTail(items, MAX_LEN - pos);
  const out = parts.join('');
  if (!rich) return out + tail;
  const k = out.lastIndexOf('</p>');
  return k < 0 ? out + tail : out.slice(0, k) + tail + out.slice(k);
}

function decorateInner(html) {
  return html.split(/(<tg-emoji[^>]*>[\s\S]*?<\/tg-emoji>|<table[\s\S]*?<\/table>)/).map((part) => {
    if (part.startsWith('<tg-emoji')) return part;
    if (part.startsWith('<table')) {
      if (!TABLE_OK) return part;
      const swapped = part.split(/(<tg-emoji[^>]*>[\s\S]*?<\/tg-emoji>)/).map((x) => (x.startsWith('<tg-emoji') ? x : swap(x))).join('');
      return tableFix(swapped, TABLE_MODE);
    }
    return swap(part);
  }).join('');
}

// Кнопки: эмодзи в начале текста → своя иконка (icon_custom_emoji_id, Bot API 9.4) + цвет кнопки.
const BUTTON_EXTRA = [['✍️', 'grade'], ['📎', 'clip'], ['✖️', 'miss'], ['🕓', 'clock'], ['🗑', 'trash'], ['🔙', 'back'], ['➕', 'plus'], ['➖', 'minus'], ['🙈', 'eyeoff'], ['📄', 'doc'],
  ['◀', 'back'], ['◀️', 'back'], ['▶', 'next'], ['▶️', 'next'], ['➡️', 'next'], ['➡', 'next'],
  ['🎨', 'paint'], ['✏️', 'edit'], ['✏', 'edit'], ['🔢', 'num'], ['⭐', 'star'], ['⬜', 'box']];
const STYLE = { '✅': 'success', '🗑': 'danger', '➕': 'primary' };

function decorateButton(b) {
  if (!b || typeof b.text !== 'string') return b;
  const tail = b.text.match(/^(.+?)\s(▶️|▶|➡️|➡)$/u);
  if (tail && UIMAP?.next) return { ...b, text: tail[1], icon_custom_emoji_id: UIMAP.next };
  const m = b.text.match(/^(• )?(\S+?)\s(.+)$/u);
  if (!m) return b;
  const [, mark = '', emoji, rest] = m;
  const out = { ...b };
  const style = STYLE[emoji.replace('\uFE0F', '')] || STYLE[emoji];
  if (style && b.callback_data) out.style = style; // цвет только у кнопок в сообщениях, нижние — без цвета
  const key = (REPLACE.find(([e]) => e === emoji) || BUTTON_EXTRA.find(([e]) => e === emoji))?.[1];
  if (key && UIMAP?.[key]) {
    out.icon_custom_emoji_id = UIMAP[key];
    out.text = `${mark}${rest}`;
  } else if (emoji === '➕') {
    out.text = `${mark}${rest}`;
  }
  return out;
}

export function decorateMarkup(markup) {
  if (!markup || !UIMAP) return markup;
  if (markup.inline_keyboard) return { ...markup, inline_keyboard: markup.inline_keyboard.map((r) => r.map(decorateButton)) };
  if (markup.keyboard) return { ...markup, keyboard: markup.keyboard.map((r) => r.map(decorateButton)) };
  return markup;
}
