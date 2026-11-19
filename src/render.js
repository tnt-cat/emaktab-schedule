// Оформление сообщений (Rich Messages, HTML-режим).
import { humanDate, shortHuman, weekday, addDays, ddmm, MONTHS_GEN, WD_SHORT } from './time.js';

const WD_SHORT_LOWER = WD_SHORT.map((w) => w.toLowerCase());

import { marksRow, ic, tablesOk, chip5 } from './emoji.js';

const SHORT_NAMES = { 'Информатика и ИКТ': 'Информатика' };
export const subjName = (n) => SHORT_NAMES[n] || n;

// Иконка предмета (обычный эмодзи; бот подменяет его своей иконкой из набора)
const SUBJ_IC = [
  [/^алгеб/i, '➗'], [/^геом/i, '📐'], [/^физика/i, '⚛️'], [/^хим/i, '🧪'], [/^биол/i, '🧬'], [/^информ/i, '💻'],
  [/^анг/i, '🔤'], [/^рус/i, '🔠'], [/^ист.*узб/i, '🕌'], [/^узб|^ona tili/i, '🇺🇿'], [/^лит/i, '🪶'], [/^вс|всемирн/i, '🏛'],
  [/^геог/i, '🌏'], [/^физ-?ра|^физк/i, '⚽'], [/^воспит/i, '🤲'], [/^ндп/i, '🪖'], [/^огп/i, '⚖️'], [/^уб$/i, '📈'],
  [/^факульт/i, '💡'], [/^мат/i, '🟰'], [/^естеств/i, '🌱'], [/^изо/i, '🖌'], [/^музык/i, '🎵'], [/^технол/i, '✂️'], [/^читат/i, '👓'],
];
export const subjIc = (n) => SUBJ_IC.find(([re]) => re.test(String(n || '').trim()))?.[1] || '';
// «🧪 Химия» — для показа (для поиска и сравнения названий — только subjName)
export const subjLabel = (n) => { const e = subjIc(n); return e ? `${e} ${subjName(n)}` : subjName(n); };

export const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function lessonsTable(lessons) {
  const rows = lessons.map((l) => {
    const subj = l.canceled ? `<s>${esc(subjLabel(l.subj))}</s> ${ic('miss', { table: true })}` : esc(subjLabel(l.subj));
    return `<tr><td>${l.n}</td><td>${subj}</td><td>${l.start} – ${l.end}</td></tr>`;
  });
  return `<table bordered>${rows.join('')}</table>`;
}

export const DIFF = { 1: '🟢', 2: '🟡', 3: '🔴' };
export const DIFF_NAME = { 1: 'Легко', 2: 'Средне', 3: 'Трудно' };
export const IMP = { 1: '1️⃣', 2: '2️⃣', 3: '3️⃣', 4: '4️⃣' };

export const diffIc = (v, o) => ic(`d${v}`, o);
export const impIc = (v, o) => ic(`i${v}`, o);

export function hwLine(it, { withDate = false, table = false } = {}) {
  const head = `${diffIc(it.diff, { table })}${impIc(it.imp, { table })}`;
  const date = withDate ? ` <i>(${shortHuman(it.date)})</i>` : '';
  const text = it.done ? `<s>${esc(it.text)}</s> ${ic('done', { table })}` : `${esc(it.text)}${it.started ? ` ${ic('wait', { table })}` : ''}`;
  const tags = `${it.own ? '' : ` ${ic('site', { table })}`}${it.photos?.length ? ` ${ic('photo', { table })}` : ''}`;
  return `${head} <b>${esc(subjLabel(it.subj))}</b>${date}: ${text}${tags}`;
}

function homeworkBlock(items) {
  if (!items?.length) return '';
  const left = items.filter((i) => !i.done).length;
  const title = left === items.length ? `${items.length}` : `${left} из ${items.length}`;
  return `<details><summary>${ic('hw')} Домашка (${title})</summary><ul>${items.map((i) => `<li>${hwLine(i)}</li>`).join('')}</ul></details>`;
}

// status: 'ok' | 'free' (уроков нет) | 'sunday' | 'holiday' | 'nodata'
export function emptyText(status) {
  return {
    free: `${ic('party')} Уроков нет`,
    sunday: `${ic('party')} Воскресенье — выходной`,
    holiday: `${ic('party')} Праздник, уроков нет`,
    nodata: `${ic('wait')} Расписания на эту дату пока нет`,
  }[status] || 'Нет данных';
}

export function dopsBlock(dops) {
  if (!dops?.length) return '';
  return `<h3>${ic('dop')} Допы</h3><table bordered>` + dops.map((d) => `<tr><td>${esc(d.name)}</td><td>${d.start} – ${d.end}</td>`
    + `<td>${d.task ? esc(d.task) + (d.taskDone ? ` ${ic('done', { table: true })}` : '') : '—'}</td></tr>`).join('') + '</table>';
}

export function hobbiesBlock(list) {
  if (!list?.length) return '';
  return `<h3>🎯 Хобби</h3><table bordered>` + list.map((x) => `<tr><td>${esc(x.name)}</td><td>${x.start} – ${x.end}</td></tr>`).join('') + '</table>';
}

export function dayHtml(iso, { status, day }, { banner, note, homework, dops, hobbies } = {}) {
  let h = '';
  if (banner) h += `<p>${banner}</p>`;
  h += `<h2>${ic('cal')} ${humanDate(iso)}</h2>`;
  if (status === 'ok') h += lessonsTable(day.lessons);
  else h += `<p>${emptyText(status)}</p>`;
  h += homeworkBlock(homework);
  h += dopsBlock(dops);
  h += hobbiesBlock(hobbies);
  if (note) h += `<p><i>${note}</i></p>`;
  return h;
}

export function weekHtml(monday, days, { note } = {}) {
  const sat = addDays(monday, 5);
  const title = monday.slice(5, 7) === sat.slice(5, 7)
    ? `${+monday.slice(8)}–${+sat.slice(8)} ${MONTHS_GEN[+sat.slice(5, 7) - 1]}`
    : `${ddmm(monday)} – ${ddmm(sat)}`;
  let h = `<h2>${ic('cal')} Неделя ${title}</h2>`;
  for (let i = 0; i < 6; i++) {
    const iso = addDays(monday, i);
    const d = days[i];
    h += `<h3>${shortHuman(iso)}</h3>`;
    h += d.status === 'ok' ? lessonsTable(d.day.lessons) : `<p>${emptyText(d.status)}</p>`;
  }
  if (note) h += `<p><i>${note}</i></p>`;
  return h;
}

const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  return b === 1 ? one : many;
};


export function profileHtml(ctx, q, { periodName, today, lastCheck } = {}) {
  let h = `<h2>${ic('site')} ${esc(ctx.name)}</h2><p>${esc(ctx.className)} · ${esc(ctx.school)} · ${ctx.studyYear}/${ctx.studyYear + 1}</p>`;
  if (!q) return h + '<p><i>Данные четверти пока недоступны</i></p>';

  const five = !!q.five; // начальная школа: оценки 1–5, без баллов
  const fa = (v) => (v == null ? null : String(Math.round(v * 100) / 100).replace('.', ','));
  const score = (s) => (five ? fa(s.avg) : s.siteScore ?? (s.score || null));
  const simple = five ? q.subjects.flatMap((s) => s.marks.flatMap((m) => m.parts))
    : q.subjects.flatMap((s) => s.marks.filter((m) => !m.test).map((m) => m.v));
  const avg = simple.length ? (simple.reduce((a, b) => a + b, 0) / simple.length).toFixed(2) : '—';
  const withTests = q.subjects.filter((s) => s.testSum > 0 && score(s));
  const val = (s) => (five ? s.avg : score(s));
  const scored = (five ? q.subjects.filter((s) => s.avg != null) : withTests.length ? withTests : q.subjects.filter((s) => score(s)))
    .sort((a, b) => val(b) - val(a));
  const rows = [['Средний балл', simple.length ? `${five ? avg.replace('.', ',') : avg} <i>(${simple.length} ${plural(simple.length, 'оценка', 'оценки', 'оценок')})</i>` : 'оценок пока нет']];
  if (scored.length) {
    rows.push(['Лучший предмет', `${esc(subjName(scored[0].name))} — ${score(scored[0])}`]);
    rows.push(['Слабее всего', `${esc(subjName(scored.at(-1).name))} — ${score(scored.at(-1))}`]);
  }
  if (q.finish && today) {
    const left = Math.round((Date.parse(q.finish) - Date.parse(today)) / 86400000);
    if (left >= 0) {
      const [, m, d] = q.finish.split('-');
      rows.push(['До конца четверти', `${left} ${plural(left, 'день', 'дня', 'дней')} <i>(до ${+d} ${MONTHS_GEN[+m - 1]})</i>`]);
    }
  }
  h += `<h3>${ic('chart')} ${esc(periodName || 'Четверть')}</h3><table bordered>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;

  const sum = (k) => q.subjects.reduce((a, s) => a + s[k], 0);
  const nb = (t) => t.replace(/ /g, '\u00a0'); // неразрывные пробелы, чтобы «(П)» не переносилось
  const abs = [[nb('По болезни (Б)'), sum('ill')], [nb('По причине (П)'), sum('reason')]];
  if (sum('other')) abs.push(['Без причины', sum('other')]);
  abs.push(['Опоздания', sum('late')]);
  h += `<h3>${ic('sick')} Пропуски</h3><table bordered>${abs.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;

  const name = (s) => esc(subjLabel(s.name)) + (s.half ? '*' : '');
  const few = five ? [] : q.subjects.filter((s) => s.simpleCount > 0 && s.simpleCount < 4);
  if (few.length) {
    h += `<details><summary>${ic('warn')} Мало оценок (${few.length})</summary>`
      + '<p>Нужно минимум 4 оценки для четвертной, иначе баллы не выйдут.</p>'
      + `<table bordered>${few.map((s) => `<tr><td>${name(s)}</td><td>ещё ${4 - s.simpleCount}</td></tr>`).join('')}</table></details>`;
  }
  // Таблицей, если в /emojitest выбран рабочий способ; иначе списком (у Telegram баг со значками в таблицах).
  if (tablesOk()) {
    const trs = q.subjects.map((s) => `<tr><td><b>${name(s)}</b></td><td>${score(s) || '—'}</td><td>${marksRow(s) || '—'}</td></tr>`).join('');
    h += `<details><summary>${ic('list')} ${five ? 'Оценки' : 'Оценки и баллы'}</summary><table bordered><tr><th>Предмет</th><th>${five ? 'Ср.' : 'Б.'}</th><th>Оценки</th></tr>${trs}</table>`;
  } else {
    const list = q.subjects.map((s) => {
      const sc = score(s);
      const fin = five && s.finalMark ? ` · за четверть ${chip5(s.finalMark)}` : '';
      return `<li><b>${name(s)}</b>${sc ? ` · <b>${sc}</b>${five ? '' : ' б.'}` : ''}${fin} — ${marksRow(s) || '<i>нет оценок</i>'}</li>`;
    }).join('');
    h += `<details><summary>${ic('list')} ${five ? 'Оценки' : 'Оценки и баллы'}</summary><ul>${list}</ul>`;
  }
  if (q.subjects.some((s) => s.half)) h += '<p><i>* оценивается за полугодие, а не за четверть</i></p>';
  h += '</details>';
  if (lastCheck) h += `<p><i>Последняя проверка: ${lastCheck}</i></p>`;
  return h;
}

export function hwListHtml(items, { title, empty }) {
  let h = `<h2>${title}</h2>`;
  if (!items.length) return h + `<p>${empty}</p>`;
  const rows = items.map((it, i) => {
    const t = { table: true };
    const text = it.done ? `<s>${esc(it.text)}</s> ${ic('done', t)}` : esc(it.text);
    const tags = `${it.own ? '' : ` ${ic('site', t)}`}${it.photos?.length ? ` ${ic('photo', t)}` : ''}`;
    return `<tr><td>${i + 1}</td><td>${diffIc(it.diff, t)}${impIc(it.imp, t)}</td>`
      + `<td><b>${esc(subjLabel(it.subj))}</b> <i>${WD_SHORT_LOWER[weekday(it.date)]} ${ddmm(it.date)}</i></td><td>${text}${tags}</td></tr>`;
  });
  return h + `<table bordered>${rows.join('')}</table>`;
}

export function hwItemHtml(it) {
  const rows = [
    ['Предмет', esc(subjName(it.subj))],
    ['Урок', `${shortHuman(it.date)}${it.n ? `, ${it.n}-й урок` : ''}`],
    ['Сложность', DIFF_NAME[it.diff]],
    ['Важность', String(it.imp)],
    ['Откуда', it.own ? 'записал сам' : 'с сайта'],
    ['Статус', it.done ? 'сделано' : it.started ? 'в процессе' : 'не сделано'],
  ];
  if (it.photos?.length) rows.push(['Фото', String(it.photos.length)]);
  const badges = `${diffIc(it.diff)}${impIc(it.imp)}${it.own ? '' : ic('site')}${it.done ? ic('done') : ''}${it.photos?.length ? ic('photo') : ''}`;
  return `<h2>${subjIc(it.subj) || ic('hw')} ${esc(subjName(it.subj))}</h2><p>${badges}</p><blockquote>${esc(it.text)}</blockquote>`
    + `<table bordered>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
}

// Запасной вариант для обычного сообщения, если Rich Message не прошёл.
export function legacyHtml(html) {
  return html
    .replace(/<h[1-6]>(.*?)<\/h[1-6]>/g, '<b>$1</b>\n')
    .replace(/<p>(.*?)<\/p>/g, '$1\n')
    .replace(/<table[^>]*>/g, '').replace(/<\/table>/g, '\n')
    .replace(/<tr>/g, '').replace(/<\/tr>/g, '\n')
    .replace(/<t[dh]>(.*?)<\/t[dh]>/g, '$1  ')
    .replace(/<details><summary>(.*?)<\/summary>/g, '<blockquote expandable>$1\n')
    .replace(/<\/details>/g, '</blockquote>')
    .replace(/<\/?[uo]l>/g, '').replace(/<li>(.*?)<\/li>/g, '• $1\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

export { weekday };
