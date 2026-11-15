// Оформление сообщений (Rich Messages, HTML-режим).
import { humanDate, shortHuman, weekday, addDays, ddmm, MONTHS_GEN } from './time.js';

export const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function lessonsTable(lessons) {
  const rows = lessons.map((l) => {
    const subj = l.canceled ? `<s>${esc(l.subj)}</s> ❌` : esc(l.subj);
    return `<tr><td>${l.n}</td><td>${subj}</td><td>${l.start} – ${l.end}</td></tr>`;
  });
  return `<table bordered>${rows.join('')}</table>`;
}

export const DIFF = { 1: '🟢', 2: '🟡', 3: '🔴' };
export const DIFF_NAME = { 1: 'Легко', 2: 'Средне', 3: 'Трудно' };
export const IMP = { 1: '1️⃣', 2: '2️⃣', 3: '3️⃣', 4: '4️⃣' };

export function hwLine(it, { withDate = false } = {}) {
  const head = `${DIFF[it.diff] || ''}${IMP[it.imp] || ''}`;
  const date = withDate ? ` <i>(${shortHuman(it.date)})</i>` : '';
  const text = it.done ? `<s>${esc(it.text)}</s> ✅` : esc(it.text);
  const tags = `${it.own ? ' ✍️' : ''}${it.photos?.length ? ' 📷' : ''}`;
  return `${head} <b>${esc(it.subj)}</b>${date}: ${text}${tags}`;
}

function homeworkBlock(items) {
  if (!items?.length) return '';
  const left = items.filter((i) => !i.done).length;
  const title = left === items.length ? `${items.length}` : `${left} из ${items.length}`;
  return `<details><summary>📖 Домашка (${title})</summary><ul>${items.map((i) => `<li>${hwLine(i)}</li>`).join('')}</ul></details>`;
}

// status: 'ok' | 'free' (уроков нет) | 'sunday' | 'holiday' | 'nodata'
export function emptyText(status) {
  return {
    free: '🎉 Уроков нет',
    sunday: '😴 Воскресенье — выходной',
    holiday: '🎉 Праздник, уроков нет',
    nodata: '🤷 Расписания на эту дату пока нет',
  }[status] || '🤷 Нет данных';
}

export function dayHtml(iso, { status, day }, { banner, note, homework } = {}) {
  let h = '';
  if (banner) h += `<p>${banner}</p>`;
  h += `<h2>📅 ${humanDate(iso)}</h2>`;
  if (status === 'ok') h += lessonsTable(day.lessons);
  else h += `<p>${emptyText(status)}</p>`;
  h += homeworkBlock(homework);
  if (note) h += `<p><i>${note}</i></p>`;
  return h;
}

export function weekHtml(monday, days, { note } = {}) {
  const sat = addDays(monday, 5);
  const title = monday.slice(5, 7) === sat.slice(5, 7)
    ? `${+monday.slice(8)}–${+sat.slice(8)} ${MONTHS_GEN[+sat.slice(5, 7) - 1]}`
    : `${ddmm(monday)} – ${ddmm(sat)}`;
  let h = `<h2>🗓 Неделя ${title}</h2>`;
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
  let h = `<h2>👤 ${esc(ctx.name)}</h2><p>${esc(ctx.className)} · ${esc(ctx.school)} · ${ctx.studyYear}/${ctx.studyYear + 1}</p>`;
  if (!q) return h + '<p><i>Данные четверти пока недоступны</i></p>';

  const subj = q.subjects.filter((s) => s.marks.length);
  const simple = q.subjects.flatMap((s) => s.marks.filter((m) => !m.test).map((m) => m.v));
  const avg = simple.length ? (simple.reduce((a, b) => a + b, 0) / simple.length).toFixed(2) : '—';
  // лучший/слабый — среди предметов с контрольными (иначе факультативы без СОР всегда «слабее всего»)
  const withTests = subj.filter((s) => s.testSum > 0);
  const scored = (withTests.length ? withTests : subj.filter((s) => s.score > 0)).sort((a, b) => b.score - a.score);
  const rows = [['Средний балл', simple.length ? `${avg} <i>(${simple.length} ${plural(simple.length, 'оценка', 'оценки', 'оценок')})</i>` : 'оценок пока нет']];
  if (scored.length) {
    rows.push(['Лучший предмет', `${esc(scored[0].name)} — ${scored[0].score}`]);
    rows.push(['Слабее всего', `${esc(scored.at(-1).name)} — ${scored.at(-1).score}`]);
  }
  if (q.finish && today) {
    const left = Math.round((Date.parse(q.finish) - Date.parse(today)) / 86400000);
    if (left >= 0) {
      const [, m, d] = q.finish.split('-');
      rows.push(['До конца четверти', `${left} ${plural(left, 'день', 'дня', 'дней')} <i>(до ${+d} ${MONTHS_GEN[+m - 1]})</i>`]);
    }
  }
  h += `<h3>📊 ${esc(periodName || 'Четверть')}</h3><table bordered>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;

  const sum = (k) => q.subjects.reduce((a, s) => a + s[k], 0);
  const abs = [['🤒 По болезни (Б)', sum('ill')], ['📝 По уважительной причине (П)', sum('reason')]];
  if (sum('other')) abs.push(['🚫 Без причины', sum('other')]);
  abs.push(['⏰ Опоздания', sum('late')]);
  h += `<h3>🏥 Пропуски</h3><table bordered>${abs.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;

  const few = q.subjects.filter((s) => s.marks.length && s.simpleCount < 4);
  if (few.length) {
    h += `<p>⚠️ <b>Мало оценок</b> (нужно минимум 4, иначе средняя не идёт в баллы): `
      + few.map((s) => `${esc(s.name)} — ещё ${4 - s.simpleCount}`).join(', ') + '</p>';
  }
  if (subj.length) {
    const list = [...subj].sort((a, b) => b.score - a.score)
      .map((s) => `<tr><td>${esc(s.name)}</td><td>${s.score}</td><td>${s.avg !== null ? s.avg.toFixed(2) : '—'}</td></tr>`).join('');
    h += `<details><summary>📋 Баллы по предметам</summary><table bordered striped><tr><th>Предмет</th><th>Баллы</th><th>Средняя</th></tr>${list}</table></details>`;
  }
  if (lastCheck) h += `<p><i>Последняя проверка: ${lastCheck}</i></p>`;
  return h;
}

export function hwListHtml(items, { title, empty }) {
  let h = `<h2>${title}</h2>`;
  if (!items.length) return h + `<p>${empty}</p>`;
  h += `<ol>${items.map((i) => `<li>${hwLine(i, { withDate: true })}</li>`).join('')}</ol>`;
  h += '<p><i>🟢🟡🔴 — сложность, 1️⃣–4️⃣ — важность, ✍️ — записано тобой</i></p>';
  return h;
}

export function hwItemHtml(it) {
  const rows = [
    ['Предмет', esc(it.subj)],
    ['Урок', `${shortHuman(it.date)}${it.n ? `, ${it.n}-й урок` : ''}`],
    ['Сложность', `${DIFF[it.diff]} ${DIFF_NAME[it.diff]}`],
    ['Важность', IMP[it.imp]],
    ['Откуда', it.own ? '✍️ записал сам' : '🏫 с сайта'],
    ['Статус', it.done ? '✅ сделано' : '⏳ не сделано'],
  ];
  if (it.photos?.length) rows.push(['Фото', `📷 ${it.photos.length}`]);
  return `<h2>📖 ${esc(it.subj)}</h2><blockquote>${esc(it.text)}</blockquote>`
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
