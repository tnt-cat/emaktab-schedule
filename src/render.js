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

function homeworkBlock(lessons) {
  const hw = lessons.filter((l) => l.hw);
  if (!hw.length) return '';
  const items = hw.map((l) => `<li><b>${esc(l.subj)}:</b> ${esc(l.hw)}${l.hwDone ? ' ✅' : ''}</li>`);
  return `<details><summary>📖 Домашка (${hw.length})</summary><ul>${items.join('')}</ul></details>`;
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

export function dayHtml(iso, { status, day }, { banner, note } = {}) {
  let h = '';
  if (banner) h += `<p>${banner}</p>`;
  h += `<h2>📅 ${humanDate(iso)}</h2>`;
  if (status === 'ok') h += lessonsTable(day.lessons) + homeworkBlock(day.lessons);
  else h += `<p>${emptyText(status)}</p>`;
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

export function profileHtml(ctx, { lastCheck } = {}) {
  const period = (ctx.periods || []).find((p) => p.isDefault);
  const rows = [
    ['Класс', ctx.className],
    ['Школа', ctx.school],
    ['Учебный год', `${ctx.studyYear}/${ctx.studyYear + 1}`],
    ['Сейчас', period ? period.name : '—'],
  ];
  if (lastCheck) rows.push(['Последняя проверка', lastCheck]);
  return `<h2>👤 ${esc(ctx.name)}</h2><table bordered>`
    + rows.map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join('') + '</table>';
}

// Запасной вариант для обычного сообщения, если Rich Message не прошёл.
export function legacyHtml(html) {
  return html
    .replace(/<h[1-6]>(.*?)<\/h[1-6]>/g, '<b>$1</b>\n')
    .replace(/<p>(.*?)<\/p>/g, '$1\n')
    .replace(/<table[^>]*>/g, '').replace(/<\/table>/g, '\n')
    .replace(/<tr>/g, '').replace(/<\/tr>/g, '\n')
    .replace(/<td>(.*?)<\/td>/g, '$1  ')
    .replace(/<details><summary>(.*?)<\/summary>/g, '<blockquote expandable>$1\n')
    .replace(/<\/details>/g, '</blockquote>')
    .replace(/<\/?ul>/g, '').replace(/<li>(.*?)<\/li>/g, '• $1\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

export { weekday };
