// Время Ташкента (UTC+5, без перехода на летнее время).
export const TZ_OFFSET_MIN = 300;

export const WEEKDAYS = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
export const WD_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля',
  'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const shifted = (ms = Date.now()) => new Date(ms + TZ_OFFSET_MIN * 60000);
const isoOf = (d) => d.toISOString().slice(0, 10);
const parseIso = (iso) => new Date(iso + 'T00:00:00Z');

export const todayISO = (ms) => isoOf(shifted(ms));
export const localHM = (ms) => shifted(ms).toISOString().slice(11, 16);
export function addDays(iso, n) {
  const d = parseIso(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return isoOf(d);
}
export const weekday = (iso) => (parseIso(iso).getUTCDay() + 6) % 7; // 0 = понедельник
export const mondayOf = (iso) => addDays(iso, -weekday(iso));
export const unixMidnight = (iso) => Date.parse(iso + 'T00:00:00Z') / 1000 - TZ_OFFSET_MIN * 60;
export const isoFromUnix = (sec) => isoOf(shifted(sec * 1000));

export function humanDate(iso) {
  const d = parseIso(iso);
  return `${WEEKDAYS[weekday(iso)]}, ${d.getUTCDate()} ${MONTHS_GEN[d.getUTCMonth()]}`;
}
export function shortHuman(iso) {
  const d = parseIso(iso);
  return `${WD_SHORT[weekday(iso)]}, ${d.getUTCDate()} ${MONTHS_GEN[d.getUTCMonth()]}`;
}
export function ddmm(iso) {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
}

// Ближайший учебный день (без воскресенья) вперёд/назад.
export function stepSchoolDay(iso, dir) {
  let d = addDays(iso, dir);
  if (weekday(d) === 6) d = addDays(d, dir);
  return d;
}

const MONTH_STEMS = ['янв', 'фев', 'мар', 'апр', 'ма', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const WD_PATTERNS = [
  /^(пн|пон|понед|понедельник)$/, /^(вт|втор|вторник)$/, /^(ср|сред|среда|среду)$/,
  /^(чт|чет|четв|четверг)$/, /^(пт|пят|пятн|пятница|пятницу)$/, /^(сб|суб|субб|суббота|субботу)$/,
  /^(вс|вос|воскр|воскресенье)$/,
];

function validIso(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return isoOf(dt);
}

// Учебный год: сентябрь–август. «11.02» в ноябре 2026 → 11.02.2027.
function inferYear(month, today) {
  const ty = +today.slice(0, 4), tm = +today.slice(5, 7);
  const start = tm >= 8 ? ty : ty - 1;
  return month >= 8 ? start : start + 1;
}

function fixYear(y) {
  if (y === undefined) return undefined;
  const n = +y;
  return n < 100 ? 2000 + n : n;
}

// Понимает: сегодня, завтра, послезавтра, вчера, дни недели, 11.02, 11.02.27, 11/02, 11 февраля [2027].
export function parseDateQuery(text, today) {
  const t = text.toLowerCase().replace(/ё/g, 'е').replace(/[!?,]/g, ' ').trim()
    .replace(/^(на|в|во)\s+/, '').trim();
  if (/^(сегодня|сейчас)$/.test(t)) return today;
  if (/^завтра$/.test(t)) return addDays(today, 1);
  if (/^послезавтра$/.test(t)) return addDays(today, 2);
  if (/^вчера$/.test(t)) return addDays(today, -1);
  for (let i = 0; i < 7; i++) {
    if (WD_PATTERNS[i].test(t)) return addDays(today, (i - weekday(today) + 7) % 7);
  }
  let m = t.match(/^(\d{1,2})[./\-](\d{1,2})(?:[./\-](\d{2}|\d{4}))?$/);
  if (m) {
    const d = +m[1], mo = +m[2];
    return validIso(fixYear(m[3]) ?? inferYear(mo, today), mo, d);
  }
  m = t.match(/^(\d{1,2})\s*([а-я]+)\.?(?:\s+(\d{2}|\d{4}))?(?:\s*г(?:ода|\.)?)?$/);
  if (m) {
    const idx = MONTH_STEMS.findIndex((s) => m[2].startsWith(s));
    if (idx < 0) return null;
    // «ма» подходит и к «марта»: проверяем «мар» раньше
    const mo = m[2].startsWith('мар') ? 3 : idx + 1;
    return validIso(fixYear(m[3]) ?? inferYear(mo, today), mo, +m[1]);
  }
  return null;
}
