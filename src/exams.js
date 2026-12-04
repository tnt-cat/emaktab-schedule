// СОР, СОЧ, лабораторные, контрольные и проекты: бот сам находит их в дневнике (тема урока, домашка)
// и напоминает за 3 дня, за день и в день. Можно добавить вручную: «хим соч 20.12».
import { esc, subjName, subjLabel } from './render.js';
import { todayISO, addDays, humanDate } from './time.js';

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const KINDS = [
  ['СОЧ', /(?<![а-яё])(?:соч|сжб|чсб|summativ\S* chorak|итогов\S* за четверть)(?![а-яё])/i],
  ['СОР', /(?<![а-яё])(?:сор|бсб|summativ\S* bo['ʻ]lim)(?![а-яё])/i],
  ['Лабораторная', /(?<![а-яё])(?:лаборатор\S*|лаб\.?\s*раб\S*|л\/р|laborator\S*)/i],
  ['Практическая', /(?<![а-яё])практическ\S*\s+работ\S*/i],
  ['Контрольная', /(?<![а-яё])(?:контрольн\S*|к\/р|nazorat ish\S*)/i],
  ['Проект', /(?<![а-яё])(?:защит\S* проект\S*|проект\S* работ\S*|loyiha)/i],
];
export const examKind = (text) => KINDS.find(([, re]) => re.test(String(text || '')))?.[0] || null;
const KIND_IC = { СОЧ: '🔴', СОР: '🟠', Лабораторная: '🧪', Практическая: '🛠', Контрольная: '📝', Проект: '📂' };

export const examMethods = {
  async exams() {
    const t = todayISO();
    return (await this.listPrefix('exam:')).filter((e) => e.date >= t).sort((a, b) => a.date.localeCompare(b.date));
  },

  // Ищет в дневнике на 3 недели вперёд. Новые — короткое сообщение (один раз).
  async examScan({ notify = true } = {}) {
    if (this.nosite) return [];
    const t = todayISO();
    let days;
    try { ({ days } = await this.getDays(t, addDays(t, 20))); } catch { return []; }
    const found = [];
    for (const [iso, d] of Object.entries(days || {})) {
      if (iso < t) continue;
      for (const l of d.lessons || []) {
        if (l.canceled) continue;
        const kind = examKind(`${l.theme} ${l.hw}`);
        if (!kind) continue;
        const id = `a-${iso}-${l.subjId || l.subj}-${kind}`.replace(/[^\wа-яё-]/gi, '').slice(0, 60);
        if (await this.s.get(`exam:${id}`) || (await this.s.get('examGone'))?.includes(id)) continue;
        const e = { id, kind, subj: l.subj, date: iso, n: l.n, note: (l.theme || l.hw).slice(0, 120), auto: true, at: Date.now() };
        await this.s.put(`exam:${id}`, e);
        found.push(e);
      }
    }
    // старые записи (прошли больше недели назад) — убираем
    for (const e of await this.listPrefix('exam:')) if (e.date < addDays(t, -7)) await this.s.delete(`exam:${e.id}`);
    if (notify && found.length) {
      await this.reply(`📌 Нашёл в дневнике:\n${found.map((e) => `${KIND_IC[e.kind] || '📝'} <b>${e.kind}</b> · ${esc(subjLabel(e.subj))} — ${humanDate(e.date)}`).join('\n')}`
        + '\n\nНапомню за 3 дня, накануне и в этот день.', kb([[btn('📝 Все контрольные', 'sr:')]]));
    }
    return found;
  },

  // Для сводки: что скоро (0–3 дня)
  async examsSoon(today) {
    return (await this.exams()).map((e) => ({ e, left: daysBetween(today, e.date) })).filter((x) => x.left >= 0 && x.left <= 3);
  },

  examsHtml(list, today) {
    if (!list.length) return '';
    const when = (l) => (l === 0 ? '<b>сегодня</b>' : l === 1 ? '<b>завтра</b>' : `через ${l} дн.`);
    return '<h3>📝 Контрольные</h3><table bordered>' + list.map(({ e, left }) => `<tr><td>${KIND_IC[e.kind] || '📝'} <b>${esc(e.kind)}</b></td>`
      + `<td>${esc(subjLabel(e.subj))}</td><td>${when(left)}${left > 1 ? ` · ${e.date.slice(8)}.${e.date.slice(5, 7)}` : ''}</td></tr>`).join('') + '</table>';
  },

  async examsScreen() {
    const list = await this.exams();
    const t = todayISO();
    const text = `📝 <b>СОР, СОЧ и контрольные</b>\n\n${list.length ? list.map((e) => {
      const l = daysBetween(t, e.date);
      return `${KIND_IC[e.kind] || '📝'} <b>${esc(e.kind)}</b> · ${esc(subjName(e.subj))} — ${humanDate(e.date)}${l <= 3 ? (l === 0 ? ' (сегодня)' : l === 1 ? ' (завтра)' : ` (через ${l} дн.)`) : ''}`
        + `${e.note && !e.auto ? `\n   <i>${esc(e.note)}</i>` : ''}${e.auto ? ' 🏫' : ''}`;
    }).join('\n') : 'Пока ничего не нашёл.'}\n\n🏫 — нашёл сам в дневнике. Добавить: <code>хим соч 20.12</code>, <code>лаб физика 5.12</code>`;
    const rows = list.slice(0, 12).map((e) => [btn(`🗑 ${e.kind} · ${subjName(e.subj)} ${e.date.slice(8)}.${e.date.slice(5, 7)}`.slice(0, 40), `sr:x:${e.id}`)]);
    // тест к контрольной — в окне «Учёба» (вкладка «Тесты»)
    const base = this.env.APP_URL || (await this.s.get('origin'));
    if (list.length && base && this.env.AI) rows.push([{ text: '🎯 Тест к контрольной', web_app: { url: `${base.replace(/\/$/, '')}/study` } }]); // контрольные — на вкладке ИИ
    rows.push([btn('➕ Добавить', 'sr:add'), ...(this.nosite ? [] : [btn('🔄 Найти в дневнике', 'sr:scan')])]);
    rows.push([btn('◀ Домашка', 'lv:todo')]);
    return { text, markup: kb(rows) };
  },

  // «хим соч 20.12», «лаб физика 5.12 тема: плотность»
  async parseExam(text) {
    const t = String(text || '').trim();
    const kind = examKind(` ${t} `);
    const d = t.match(/(?<!\d)(\d{1,2})[./](\d{1,2})(?!\d)/);
    if (!kind || !d) return null;
    const today = todayISO();
    let iso = `${today.slice(0, 4)}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
    if (iso < today) iso = `${Number(today.slice(0, 4)) + 1}${iso.slice(4)}`;
    if (Number.isNaN(Date.parse(iso))) return null;
    const rest = t.replace(d[0], ' ').replace(KINDS.find(([k]) => k === kind)[1], ' ').replace(/\s+/g, ' ').trim();
    let subj = rest;
    if (this.matchTargets) {
      const words = rest.toLowerCase().split(/\s+/).filter(Boolean);
      const m = this.matchTargets((await this.bookTargets()).filter((x) => x.type === 's'), words);
      if (m.hits[0]) subj = m.hits[0].name;
    }
    return { kind, date: iso, subj: subj.slice(0, 40) || '—' };
  },

  async onExamText(text, { fromState = false } = {}) {
    if (!fromState && !(examKind(text) && /(?<!\d)\d{1,2}[./]\d{1,2}(?!\d)/.test(text) && String(text).length < 80)) return false;
    const e = await this.parseExam(text);
    if (!e) {
      if (!fromState) return false;
      await this.reply('Не понял. Пример: <code>хим соч 20.12</code> или <code>лаб физика 5.12</code>');
      return true;
    }
    const id = newId();
    await this.s.put(`exam:${id}`, { id, ...e, auto: false, at: Date.now() });
    await this.s.delete('state');
    await this.reply(`📌 Записал: ${KIND_IC[e.kind] || '📝'} <b>${e.kind}</b> · ${esc(e.subj)} — ${humanDate(e.date)}. Напомню за 3 дня, накануне и в этот день.`,
      kb([[btn('📝 Все контрольные', 'sr:')]]));
    return true;
  },

  async onExamCallback(kind, a, b, msgId) {
    if (kind !== 'sr') return false;
    const show = async (sc) => {
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: sc.markup });
        if (r?.ok !== false) return;
      }
      await this.reply(sc.text, sc.markup);
    };
    if (a === 'x' && b) {
      const e = await this.s.get(`exam:${b}`);
      await this.s.delete(`exam:${b}`);
      if (e?.auto) await this.s.put('examGone', [...((await this.s.get('examGone')) || []), b].slice(-100)); // сам больше не добавит
    } else if (a === 'add') {
      await this.s.put('state', { step: 'sr_add' });
      await this.reply('➕ Напиши: предмет, что и когда. Например:\n<code>хим соч 20.12</code>\n<code>лаб физика 5.12</code>\n<code>рус сор 1.12</code>');
      return true;
    } else if (a === 'scan') {
      const f = await this.examScan({ notify: false });
      await show(await this.examsScreen());
      return f.length ? `Нашёл новых: ${f.length}` : 'Новых нет';
    }
    await show(await this.examsScreen());
    return true;
  },
};
