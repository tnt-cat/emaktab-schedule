// Этап 3: проекты (большие задачи), допы, напоминания, ежедневная сводка и отчёт за день.
import { esc, subjName, subjLabel, subjIc, DIFF, IMP } from './render.js';
import { emojiLabels, emojiLabels5, packLabels, setEmojiMap, UI_KEYS, ic, chip, tableFix } from './emoji.js';
import {
  todayISO, addDays, weekday, mondayOf, parseDateQuery, shortHuman, humanDate, ddmm, WEEKDAYS, WD_SHORT,
} from './time.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const DEFAULT_TIME = '14:00';   // в дни без уроков
const AFTER_SCHOOL_MIN = 60;    // через час после последнего урока

function bar(done, total) {
  const pct = total ? Math.min(1, done / total) : 0;
  const full = Math.round(pct * 10);
  return `${'▓'.repeat(full)}${'░'.repeat(10 - full)} ${Math.round(pct * 100)}%`;
}

function parseTimeRange(text) {
  const m = text.replace(/\s/g, '').match(/^(\d{1,2})[:.](\d{2})[-–—](\d{1,2})[:.](\d{2})$/);
  if (!m) return null;
  const f = (h, mm) => `${String(+h).padStart(2, '0')}:${mm}`;
  if (+m[1] > 23 || +m[3] > 23 || +m[2] > 59 || +m[4] > 59) return null;
  return { start: f(m[1], m[2]), end: f(m[3], m[4]) };
}

// Ближайшее занятие допов в день >= from.
function nextDopDate(dop, from) {
  for (let i = 0; i < 8; i++) {
    const d = addDays(from, i);
    if (dop.days.includes(weekday(d))) return d;
  }
  return null;
}

// Проект: сколько сделано и план на сегодня.
function projectState(p, today) {
  if (p.kind === 'list') {
    const done = p.items.filter((i) => i.done).length;
    return { done, total: p.items.length, finished: done === p.items.length };
  }
  return { done: p.done, total: p.total, finished: p.done >= p.total };
}

const DAY_MS = 24 * 3600 * 1000;

export const taskMethods = {
  async listPrefix(prefix) {
    return [...(await this.s.list({ prefix })).values()];
  },

  // ======================= настройки =======================

  async settingsMenu() {
    const st = await this.settings();
    // со старыми кнопками окно «🎓 Учёба» открывается прямо отсюда (владелец, 05.12: «в настройках не кнопка «Учёба», а кнопка открытия веб-аппа»)
    const aiUrl = st.ui === 'old' && this.env.AI ? await this.webUrl('study') : null;
    // стиль окон «ИИ» и «Слова» (владелец, 05.12: «выбор через настройки») — экран выбора в самом окне
    const styleUrl = this.env.AI ? await this.webUrl('study?tab=style') : null;
    return {
      text: '⚙️ <b>Настройки</b>',
      markup: kb([
        [btn('📖 Домашка с сайта по предметам', 'sm:hw')],
        [btn('🎓 Допы', 'sm:dp'), btn('🎯 Хобби', 'sm:hb')],
        [btn('📂 Проекты', 'sm:pj'), btn('⏰ Напоминания', 'sm:rm')],
        [btn(`🧹 Чистый чат: ${st.cleanChat === false ? 'выкл' : 'вкл'}`, 'scc'), btn(`🎛 Кнопки: ${st.ui === 'old' ? 'старые' : 'новые'}`, 'uim')],
        ...(this.lite ? (this.env.MODE === 'full' ? [[btn('🔑 Вход в eMaktab', 'cred')]] : []) : [[btn('📚 Книги', 'sm:bk')]]),
        [btn(`🗜 Сжатие оценок: ${{ a: 'стопкой', b: 'точками' }[st.pack] || 'выкл'}`, 'spk'), ...(styleUrl ? [{ text: '🎨 Стиль окон', web_app: { url: styleUrl } }] : [])],
        [btn('📝 СОР/СОЧ', 'sr:'), ...(this.env.AI ? [btn('🤖 ИИ', 'ai:')] : [])],
        ...(aiUrl ? [[{ text: '🎓 Учёба', web_app: { url: aiUrl } }]] : []),
        ...(st.ui === 'old' && !this.env.AI ? [[btn('📚 Учёба', 'lv:study')]] : []),
        ...(this.wipeHook ? [[btn('🗑 Удалить мои данные', 'wq')]] : []),
      ]),
    };
  },

  // Карты «оценка/иконка → id премиум-эмодзи» из наборов бота. Обновляются раз в сутки (если набора нет — раз в час).
  async loadEmoji() {
    const st = await this.settings();
    let cached = await this.s.get('emojiMap');
    // «полный» кэш — только когда загрузились все наборы; иначе через час попробуем снова
    // (раньше один неответ Telegram запоминался на сутки — и оценки в «Итоге» шли цифрами)
    const full = cached?.map && cached?.ui && Object.keys(cached.ui).length === UI_KEYS.length && cached.map5 && cached.packA && cached.packB;
    const ttl = full ? 24 * 3600 * 1000 : 3600 * 1000;
    if (!cached || Date.now() - cached.at > ttl) {
      // набор мог пересоздаваться под именем prefix2, prefix3… — берём первый полный
      const load = async (prefix, bot, keys) => {
        for (const v of ['', '2', '3', '4', '5']) {
          const set = await this.tg.call('getStickerSet', { name: `${prefix}${v}_by_${bot}` }).catch(() => null);
          if (set?.ok && set.result.stickers.length) {
            const st = set.result.stickers;
            return Object.fromEntries(keys.slice(0, st.length).map((k, i) => [k, st[i].custom_emoji_id]));
          }
          // Telegram «занят» (слишком часто) — не считаем, что набора нет
          if (set && !set.ok && /too many|retry/i.test(set.description || '')) return undefined;
        }
        return null;
      };
      const old = cached || {};
      const next = { at: Date.now() };
      try {
        let bot = await this.s.get('botName');
        if (!bot) { bot = (await this.tg.call('getMe')).result?.username; if (bot) await this.s.put('botName', bot); }
        if (bot) {
          // каждый набор отдельно: не загрузился — оставляем прошлый
          for (const [k, prefix, keys] of [['map', 'grades', emojiLabels()], ['ui', 'ui', UI_KEYS], ['map5', 'marks5', emojiLabels5()], ['packA', 'gpa', packLabels()], ['packB', 'gpb', packLabels()]]) {
            const got = await load(prefix, bot, keys).catch(() => undefined);
            next[k] = got === undefined ? (old[k] || null) : got;
          }
        }
      } catch (e) {
        console.log('emoji error', e);
      }
      cached = { map: null, ui: null, map5: null, packA: null, packB: null, ...old, ...next };
      await this.s.put('emojiMap', cached);
    }
    // переключатель отключает только значки оценок; иконки интерфейса остаются всегда.
    // Способ показа значков в таблицах: свой (/emojitest), иначе — как у владельца бота
    const own = st.emojiTables ?? (this.users ? undefined : await this.s.get('ownerTables'));
    const mode = own === true ? 1 : Number(own) || 0;
    const pack = st.pack === 'a' ? cached.packA : st.pack === 'b' ? cached.packB : null; // сжатие оценок
    // снимок «своих» значков этой ячейки: другие ячейки бота могут работать в той же памяти
    // и поменять общие значки, пока мы ждём сайт, — перед сборкой сообщения возвращаем свои (useEmoji)
    // значки оценок включены всегда (переключатель убран по просьбе владельца, 28.11)
    this.emo = [cached.map, cached.ui, mode, cached.map5 || null, pack || null];
    this.emoAt = cached.at;
    setEmojiMap(...this.emo);
  },

  // вернуть значки этой ячейки (вызывать после долгих ожиданий, прямо перед сборкой текста)
  useEmoji() { if (this.emo) setEmojiMap(...this.emo); },

  // что сейчас со значками (для /test → диагностика на GitHub)
  emojiDiag() {
    const n = (m) => (m ? Object.keys(m).length : 0);
    const [map, ui, mode, map5, pack] = this.emo || [];
    const at = this.emoAt ? new Date(this.emoAt + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '—';
    return `значки: оценки ${n(map)}, иконки ${n(ui)}, оценки 2–5 ${n(map5)}, сжатие ${pack ? n(pack) : 'выкл'}, таблицы ${mode || 0}, загружены ${at}`;
  },

  // Проверка: рисует ли Telegram свои эмодзи внутри таблиц.
  // Проверка: какой способ обойти баг Telegram со своими эмодзи в таблицах работает у тебя.
  async emojiTest() {
    await this.s.delete('emojiMap');
    await this.loadEmoji();
    const st = await this.settings();
    const cached = await this.s.get('emojiMap');
    setEmojiMap(cached.map, cached.ui, 0); // таблицы теста собираем сами
    const sample = '<table bordered>'
      + `<tr><td>1</td><td>${ic('d3')}${ic('i4')}</td><td><b>Физика</b></td><td>задачи 1-5</td></tr>`
      + `<tr><td>2</td><td>${ic('d1')}${ic('i1')}</td><td><b>Химия</b></td><td>выучить формулы ${ic('site')}</td></tr>`
      + `<tr><td>3</td><td>${chip('10')}</td><td><b>Англ.</b></td><td>—</td></tr></table>`;
    const names = ['', 'как есть', 'компактная таблица', 'неразрывный пробел после значка', 'невидимые символы вокруг значка'];
    let html = '<h2>Проверка таблиц</h2><p>Посмотри, в каком варианте строки обычной высоты (без пустого места).</p>';
    for (let m = 1; m <= 4; m++) html += `<h3>Вариант ${m} — ${names[m]}</h3>${tableFix(sample, m)}`;
    await this.tg.sendRich(this.owner, html, {
      reply_markup: kb([
        [1, 2, 3, 4].map((m) => btn(`✅ ${m}`, `et:${m}`)),
        [btn('❌ Все сломаны', 'et:0')],
      ]),
    });
    await this.loadEmoji();
    return st;
  },

  async projectsMenu() {
    const list = await this.listPrefix('proj:');
    const today = todayISO();
    const rows = list.map((p) => {
      const st = projectState(p, today);
      return [btn(`${st.finished ? '✅' : '📂'} ${p.name} · ${st.done}/${st.total}`, `pc:${p.id}`)];
    });
    rows.push([btn('➕ Новый проект', 'pn')], [btn('◀ Настройки', 'sm:')]);
    const text = '📂 <b>Проекты</b> — большие задачи с планом на каждый день (книга, конспекты, проект).'
      + (list.length ? '' : '\n\nПока проектов нет.');
    return { text, markup: kb(rows) };
  },

  async dopsMenu() {
    const list = await this.listPrefix('dop:');
    const rows = list.map((d) => [btn(`🎓 ${d.name} · ${d.days.map((x) => WD_SHORT[x]).join(', ')} ${d.start}`, `dc:${d.id}`)]);
    rows.push([btn('➕ Новые допы', 'dn')], [btn('◀ Настройки', 'sm:')]);
    const text = '🎓 <b>Допы</b> — дополнительные занятия. Видны в расписании дня, а в дни между занятиями '
      + 'я напоминаю про задание.' + (list.length ? '' : '\n\nПока допов нет.');
    return { text, markup: kb(rows) };
  },

  async hobbiesMenu() {
    const list = await this.listPrefix('hobby:');
    const rows = list.map((h) => [btn(`🎯 ${h.name} · ${h.days.map((x) => WD_SHORT[x]).join(', ')} ${h.start}`, `oc:${h.id}`)]);
    rows.push([btn('➕ Новое хобби', 'on')], [btn('◀ Настройки', 'sm:')]);
    const text = '🎯 <b>Хобби</b> — секции и занятия по расписанию. Видны в расписании дня и в сводке.'
      + (list.length ? '' : '\n\nПока хобби нет.');
    return { text, markup: kb(rows) };
  },

  hobbyCard(h) {
    const html = `<h2>🎯 ${esc(h.name)}</h2><table bordered>`
      + `<tr><td>Дни</td><td>${h.days.map((x) => WEEKDAYS[x]).join(', ')}</td></tr>`
      + `<tr><td>Время</td><td>${h.start} – ${h.end}</td></tr></table>`;
    return { html, markup: kb([[btn('🗑 Удалить', `ox:${h.id}`), btn('◀ Хобби', 'sm:hb')]]) };
  },

  async hobbiesForDay(iso) {
    const wd = weekday(iso);
    return (await this.listPrefix('hobby:')).filter((h) => h.days.includes(wd)).sort((x, y) => x.start.localeCompare(y.start));
  },

  async remindersMenu() {
    const list = (await this.listPrefix('rem:')).sort((a, b) => a.date.localeCompare(b.date));
    const rows = list.map((r) => [btn(`⏰ ${ddmm(r.date)} · ${r.text.slice(0, 30)}`, `rc:${r.id}`)]);
    rows.push([btn('➕ Новое напоминание', 'rn')], [btn('◀ Настройки', 'sm:')]);
    return { text: '⏰ <b>Напоминания</b> на конкретную дату.' + (list.length ? '' : '\n\nПока напоминаний нет.'), markup: kb(rows) };
  },

  // ======================= карточки =======================

  projectCard(p) {
    const today = todayISO();
    const st = projectState(p, today);
    const left = daysBetween(today, p.deadline);
    let h = `<h2>📂 ${esc(p.name)}</h2><p>${bar(st.done, st.total)}</p>`;
    const rows = [
      ['Сделано', `${st.done} из ${st.total}${p.unit ? ` ${esc(p.unit)}` : ''}`],
      ['Срок', `${shortHuman(p.deadline)}${left >= 0 ? ` (осталось ${left + 1} дн.)` : ' (прошёл)'}`],
    ];
    if (p.kind === 'count') {
      rows.push(['План в день', `${p.perDay}${p.unit ? ` ${esc(p.unit)}` : ''}`]);
      rows.push(['Сегодня', `${p.log?.[today] || 0} из ${p.perDay}`]);
    }
    h += `<table bordered>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
    if (p.kind === 'list') {
      h += `<ul>${p.items.map((i) => `<li>${i.done ? `<s>${esc(i.name)}</s> ✅` : esc(i.name)}</li>`).join('')}</ul>`;
    }
    if (st.finished) h += '<p>🎉 <b>Проект выполнен!</b></p>';
    const r = [];
    if (p.kind === 'count') {
      r.push([btn(`+${p.perDay}`, `pa:${p.id}:${p.perDay}`), btn('+10', `pa:${p.id}:10`), btn('+1', `pa:${p.id}:1`), btn('−1', `pa:${p.id}:-1`)]);
      r.push([btn('▶️ Начать', `pg:${p.id}`), btn('✏️ Своё число', `pe:${p.id}`)]);
    } else {
      const items = p.items.map((i, idx) => btn(`${i.done ? '✅' : '⬜'} ${i.name}`.slice(0, 40), `pt:${p.id}:${idx}`));
      for (let i = 0; i < items.length && i < 40; i += 2) r.push(items.slice(i, i + 2));
    }
    r.push([btn('🗑 Удалить', `px:${p.id}`), btn('◀ Проекты', 'sm:pj')]);
    return { html: h, markup: kb(r) };
  },

  dopCard(d) {
    const today = todayISO();
    const next = nextDopDate(d, today);
    let h = `<h2>🎓 ${esc(d.name)}</h2><table bordered>`
      + `<tr><td>Дни</td><td>${d.days.map((x) => WEEKDAYS[x]).join(', ')}</td></tr>`
      + `<tr><td>Время</td><td>${d.start} – ${d.end}</td></tr>`
      + `<tr><td>Следующее занятие</td><td>${next ? shortHuman(next) : '—'}</td></tr>`
      + `<tr><td>Задание</td><td>${d.task ? esc(d.task) : '— не записано'}${d.task && d.photos?.length ? ` 📷 ${d.photos.length}` : ''}</td></tr>`
      + `<tr><td>Статус</td><td>${d.task ? (d.taskDone ? '✅ сделано' : '⏳ не сделано') : '—'}</td></tr></table>`;
    const r = [[btn('✍️ Записать задание', `dt:${d.id}`)]];
    if (d.task) r[0].push(btn(d.taskDone ? '↩️ Не сделано' : '✅ Сделал', `dd:${d.id}`));
    if (d.task && !d.taskDone) r.push([btn('▶️ Начать', `dg:${d.id}`)]);
    if (d.task && d.photos?.length) r.push([btn(`📷 Фото (${d.photos.length})`, `dph:${d.id}`)]);
    r.push([btn('🗑 Удалить', `dx:${d.id}`), btn('◀ Допы', 'sm:dp')]);
    return { html: h, markup: kb(r) };
  },

  // ======================= мастера создания =======================

  async onTaskText(state, text) {
    const today = todayISO();
    const ask = (t, rows) => this.reply(t, kb([...(rows || []), [btn('✖️ Отмена', 'hc')]]));
    switch (state.step) {
      case 'pj_name':
        await this.s.put('state', { step: 'pj_kind', name: text.slice(0, 60) });
        await ask(`📂 <b>${esc(text)}</b>\n\nКак считаем прогресс?`, [
          [btn('🔢 Количество (страницы, задачи)', 'pk:count')], [btn('📋 Список пунктов', 'pk:list')]]);
        return true;
      case 'pj_total': {
        const m = text.match(/^(\d+)\s*(.*)$/);
        if (!m || +m[1] <= 0) { await ask('Напиши число и что считаем, например: <code>235 стр.</code>'); return true; }
        await this.s.put('state', { ...state, step: 'pj_deadline', total: +m[1], unit: m[2].trim().slice(0, 20) });
        await ask('📅 До какого числа? Например: <code>25.11</code> или <code>пятница</code>');
        return true;
      }
      case 'pj_items': {
        const items = text.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean).slice(0, 40);
        if (!items.length) { await ask('Пришли пункты через запятую или каждый с новой строки.'); return true; }
        await this.s.put('state', { ...state, step: 'pj_deadline', items });
        await ask(`Пунктов: ${items.length}.\n\n📅 До какого числа? Например: <code>25.11</code> или <code>пятница</code>`);
        return true;
      }
      case 'pj_deadline': {
        const iso = parseDateQuery(text, today);
        if (!iso || iso < today) { await ask('Не понял дату (или она уже прошла). Например: <code>25.11</code>'); return true; }
        if (state.kind === 'list') return this.createProject({ ...state, deadline: iso });
        const days = daysBetween(today, iso) + 1;
        const auto = Math.ceil(state.total / days);
        await this.s.put('state', { ...state, step: 'pj_perday', deadline: iso, auto });
        await ask(`Сколько в день? Если поровну на ${days} дн. — по <b>${auto}</b>. Нажми или напиши своё число.`,
          [[btn(`По ${auto} в день`, `pd:${auto}`)]]);
        return true;
      }
      case 'pj_perday': {
        const n = parseInt(text, 10);
        if (!(n > 0)) { await ask('Напиши число, например <code>50</code>'); return true; }
        return this.createProject({ ...state, perDay: n });
      }
      case 'pj_add': {
        const n = parseInt(text.replace(/[^\d-]/g, ''), 10);
        if (Number.isNaN(n)) { await ask('Напиши число, например <code>35</code>'); return true; }
        await this.s.delete('state');
        await this.projectAdd(state.id, n, null);
        return true;
      }
      case 'dp_name':
        await this.s.put('state', { step: 'dp_days', kind: state.kind || 'dop', name: text.slice(0, 40), days: [] });
        await this.reply(`${state.kind === 'hobby' ? '🎯' : '🎓'} <b>${esc(text)}</b>\n\nВ какие дни? Нажми нужные и потом «Готово».`, this.dopDaysKeyboard([]));
        return true;
      case 'dp_time': {
        const t = parseTimeRange(text);
        if (!t) { await ask('Напиши время так: <code>17:00-18:30</code>'); return true; }
        await this.s.delete('state');
        if (state.kind === 'hobby') {
          const h = { id: newId(), name: state.name, days: state.days, ...t };
          await this.s.put(`hobby:${h.id}`, h);
          const c = this.hobbyCard(h);
          await this.tg.sendRich(this.owner, `<p>✅ Хобби добавлено</p>${c.html}`, { reply_markup: c.markup });
          return true;
        }
        const d = { id: newId(), name: state.name, days: state.days, ...t, task: '', taskDone: false };
        await this.s.put(`dop:${d.id}`, d);
        const c = this.dopCard(d);
        await this.tg.sendRich(this.owner, `<p>✅ Допы добавлены</p>${c.html}`, { reply_markup: c.markup });
        return true;
      }
      case 'dp_task':
        await this.saveDopTask(state.id, text, state.photos || []);
        return true;
      case 'rm_text':
        await this.s.put('state', { step: 'rm_date', text: text.slice(0, 300) });
        await ask('📅 На какую дату? Например: <code>25.11</code>');
        return true;
      case 'rm_date': {
        const iso = parseDateQuery(text, today);
        if (!iso || iso < today) { await ask('Не понял дату (или она уже прошла). Например: <code>25.11</code>'); return true; }
        const r = { id: newId(), text: state.text, date: iso, done: false };
        await this.s.put(`rem:${r.id}`, r);
        await this.s.delete('state');
        await this.reply(`✅ Напомню ${shortHuman(iso)}: ${esc(r.text)}`);
        return true;
      }
      default:
        return false;
    }
  },

  // Задание к следующему занятию допов (если занятие сегодня и ещё не началось — к сегодняшнему).
  async saveDopTask(id, text, photos = []) {
    await this.s.delete('state');
    const d = await this.s.get(`dop:${id}`);
    if (!d) return;
    const today = todayISO();
    const nowHM = new Date(Date.now() + 5 * 3600000).toISOString().slice(11, 16);
    const from = d.days.includes(weekday(today)) && nowHM < d.start ? today : addDays(today, 1);
    const upd = { ...d, task: text.slice(0, 300), photos, taskDone: false, taskFor: nextDopDate(d, from) };
    await this.s.put(`dop:${d.id}`, upd);
    const c = this.dopCard(upd);
    await this.tg.sendRich(this.owner, `<p>✅ Записал задание к допам</p>${c.html}`, { reply_markup: c.markup });
  },

  // Кнопки допов для выбора «куда записать домашку».
  async dopButtons(onlyDay) {
    const list = await this.listPrefix('dop:');
    return list.filter((d) => !onlyDay || d.days.includes(weekday(onlyDay))).map((d) => btn(`🎓 ${d.name}`, `hk:${d.id}`));
  },

  dopDaysKeyboard(days) {
    const b = (i) => btn(`${days.includes(i) ? '✅' : '⬜'} ${WD_SHORT[i]}`, `dw:${i}`);
    return kb([[b(0), b(1), b(2), b(3)], [b(4), b(5), b(6)], [btn('Готово ▶', 'dw:ok')], [btn('✖️ Отмена', 'hc')]]);
  },

  async createProject(st) {
    const p = {
      id: newId(), name: st.name, kind: st.kind, deadline: st.deadline, created: todayISO(), log: {},
      ...(st.kind === 'list'
        ? { items: st.items.map((name) => ({ name, done: false })) }
        : { total: st.total, unit: st.unit, perDay: st.perDay, done: 0 }),
    };
    await this.s.put(`proj:${p.id}`, p);
    await this.s.delete('state');
    const c = this.projectCard(p);
    await this.tg.sendRich(this.owner, `<p>✅ Проект создан. Буду напоминать каждый день.</p>${c.html}`, { reply_markup: c.markup });
    return true;
  },

  async projectAdd(id, n, msgId) {
    const p = await this.s.get(`proj:${id}`);
    if (!p) return;
    const today = todayISO();
    p.done = Math.max(0, Math.min(p.total, p.done + n));
    p.log = { ...p.log, [today]: Math.max(0, (p.log?.[today] || 0) + n) };
    await this.s.put(`proj:${id}`, p);
    const c = this.projectCard(p);
    if (msgId) await this.tg.editRich(this.owner, msgId, c.html, { reply_markup: c.markup });
    else await this.tg.sendRich(this.owner, c.html, { reply_markup: c.markup });
  },

  // ======================= кнопки этапа 3 =======================

  async onTaskCallback(kind, a, b, msgId) {
    const edit = (html, markup) => this.tg.editRich(this.owner, msgId, html, { reply_markup: markup });
    const editText = (text, markup) => this.tg.call('editMessageText', {
      chat_id: this.owner, message_id: msgId, text, parse_mode: 'HTML', ...(markup ? { reply_markup: markup } : {}),
    });
    const cancel = kb([[btn('✖️ Отмена', 'hc')]]);
    switch (kind) {
      case 'sm': {
        const s = a === 'hw' ? await this.settingsScreen() : a === 'pj' ? await this.projectsMenu()
          : a === 'dp' ? await this.dopsMenu() : a === 'hb' ? await this.hobbiesMenu()
            : a === 'rm' ? await this.remindersMenu() : a === 'bk' ? await this.booksMenu() : await this.settingsMenu();
        await editText(s.text, s.markup);
        return true;
      }
      // проекты
      case 'pn':
        await this.s.put('state', { step: 'pj_name' });
        await this.reply('📂 Как назовём проект? Например: <code>Книга «Капитанская дочка»</code> или <code>Конспекты по истории</code>', cancel);
        return true;
      case 'pk': {
        const st = await this.s.get('state');
        if (!st) return true;
        await this.s.put('state', { ...st, kind: a, step: a === 'list' ? 'pj_items' : 'pj_total' });
        await editText(a === 'list'
          ? '📋 Пришли пункты через запятую или каждый с новой строки.\nНапример: <code>2.4, 2.5, 8 параграф</code>'
          : '🔢 Сколько всего и чего? Например: <code>235 стр.</code> или <code>10 задач</code>', cancel);
        return true;
      }
      case 'pd': {
        const st = await this.s.get('state');
        if (st?.step === 'pj_perday') await this.createProject({ ...st, perDay: Number(a) });
        return true;
      }
      case 'pc': {
        const p = await this.s.get(`proj:${a}`);
        if (p) { const c = this.projectCard(p); await this.tg.sendRich(this.owner, c.html, { reply_markup: c.markup }); }
        return true;
      }
      case 'pa': await this.projectAdd(a, Number(b), msgId); return true;
      case 'pg': {
        const p = await this.s.get(`proj:${a}`);
        if (!p) return true;
        const r = await this.projectPages(p);
        return { nobook: 'К проекту не привязана книга', off: 'Страницы выключены в настройках', norefs: 'Для списка пунктов страниц нет' }[r] || true;
      }
      case 'dg': {
        const d = await this.s.get(`dop:${a}`);
        if (!d?.task) return true;
        const r = await this.sendPagesForText('d', a, d.task);
        return { nobook: 'К допам не привязана книга', off: 'Страницы выключены в настройках', norefs: 'В задании нет страниц или параграфа', none: 'Таких страниц в книге нет' }[r] || true;
      }
      case 'pe':
        await this.s.put('state', { step: 'pj_add', id: a });
        await this.reply('✏️ Сколько сделал сейчас? Напиши число (можно с минусом, чтобы исправить).', cancel);
        return true;
      case 'pt': {
        const p = await this.s.get(`proj:${a}`);
        if (!p) return true;
        const it = p.items[Number(b)];
        if (it) {
          it.done = !it.done;
          const today = todayISO();
          p.log = { ...p.log, [today]: Math.max(0, (p.log?.[today] || 0) + (it.done ? 1 : -1)) };
          await this.s.put(`proj:${a}`, p);
        }
        const c = this.projectCard(p);
        await edit(c.html, c.markup);
        return true;
      }
      case 'px': {
        await this.s.delete(`proj:${a}`);
        const s = await this.projectsMenu();
        await editText(`🗑 Проект удалён\n\n${s.text}`, s.markup);
        return true;
      }
      // допы
      case 'dn':
        await this.s.put('state', { step: 'dp_name' });
        await this.reply('🎓 Как называются допы? Например: <code>Математика</code>', cancel);
        return true;
      case 'dw': {
        const st = await this.s.get('state');
        if (st?.step !== 'dp_days') return true;
        if (a === 'ok') {
          if (!st.days.length) return 'Выбери хотя бы один день';
          await this.s.put('state', { ...st, step: 'dp_time' });
          await editText(`${st.kind === 'hobby' ? '🎯' : '🎓'} <b>${esc(st.name)}</b>: ${st.days.map((x) => WD_SHORT[x]).join(', ')}\n\n⏰ Во сколько? Например: <code>17:00-18:30</code>`, cancel);
          return true;
        }
        const i = Number(a);
        const days = st.days.includes(i) ? st.days.filter((x) => x !== i) : [...st.days, i].sort();
        await this.s.put('state', { ...st, days });
        await this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: msgId, reply_markup: this.dopDaysKeyboard(days) });
        return true;
      }
      // хобби
      case 'on':
        await this.s.put('state', { step: 'dp_name', kind: 'hobby' });
        await this.reply('🎯 Как называется хобби? Например: <code>Футбол</code>', cancel);
        return true;
      case 'oc': {
        const h = await this.s.get(`hobby:${a}`);
        if (h) { const c = this.hobbyCard(h); await this.tg.sendRich(this.owner, c.html, { reply_markup: c.markup }); }
        return true;
      }
      case 'ox': {
        await this.s.delete(`hobby:${a}`);
        const s = await this.hobbiesMenu();
        await editText(`🗑 Хобби удалено\n\n${s.text}`, s.markup);
        return true;
      }
      case 'dc': {
        const d = await this.s.get(`dop:${a}`);
        if (d) { const c = this.dopCard(d); await this.tg.sendRich(this.owner, c.html, { reply_markup: c.markup }); }
        return true;
      }
      case 'dt':
        await this.s.put('state', { step: 'dp_task', id: a, photos: [] });
        await this.reply('✍️ Какое задание к следующему занятию? Можно прислать фото — с подписью или без.', cancel);
        return true;
      // домашка для допов из общего «Записать» или из присланного фото
      case 'hk': {
        const d = await this.s.get(`dop:${a}`);
        if (!d) return true;
        const st = await this.s.get('state');
        const photos = st?.step === 'hw_newphotos' ? st.photos : [];
        if (st?.step === 'hw_newphotos' && st.caption) {
          await editText(`🎓 <b>${esc(d.name)}</b> — 📷 ${photos.length}`);
          await this.saveDopTask(a, st.caption, photos);
          return true;
        }
        await this.s.put('state', { step: 'dp_task', id: a, photos, group: st?.group || null });
        await editText(`🎓 <b>${esc(d.name)}</b>${photos.length ? ` — 📷 ${photos.length}` : ''}\n\n`
          + (photos.length ? 'Напиши, что это за задание, или нажми «Без текста».' : 'Напиши задание к следующему занятию. Можно прислать фото.'),
        kb([...(photos.length ? [[btn('📷 Без текста', 'hb')]] : []), [btn('✖️ Отмена', 'hc')]]));
        return true;
      }
      case 'dph': {
        const d = await this.s.get(`dop:${a}`);
        if (d?.photos?.length === 1) await this.tg.call('sendPhoto', { chat_id: this.owner, photo: d.photos[0], caption: d.name });
        else if (d?.photos?.length) {
          await this.tg.call('sendMediaGroup', {
            chat_id: this.owner,
            media: d.photos.slice(0, 10).map((p, i) => ({ type: 'photo', media: p, ...(i ? {} : { caption: d.name }) })),
          });
        }
        return true;
      }
      case 'dd': {
        const d = await this.s.get(`dop:${a}`);
        if (!d) return true;
        const upd = { ...d, taskDone: !d.taskDone };
        await this.s.put(`dop:${a}`, upd);
        const c = this.dopCard(upd);
        await edit(c.html, c.markup);
        return upd.taskDone ? '✅ Сделано' : '↩️ Не сделано';
      }
      case 'dx': {
        await this.s.delete(`dop:${a}`);
        const s = await this.dopsMenu();
        await editText(`🗑 Допы удалены\n\n${s.text}`, s.markup);
        return true;
      }
      // напоминания
      case 'rn':
        await this.s.put('state', { step: 'rm_text' });
        await this.reply('⏰ О чём напомнить?', cancel);
        return true;
      case 'rc': {
        const r = await this.s.get(`rem:${a}`);
        if (r) {
          await this.reply(`⏰ <b>${shortHuman(r.date)}</b>\n${esc(r.text)}`,
            kb([[btn('🗑 Удалить', `rx:${a}`), btn('◀ Напоминания', 'sm:rm')]]));
        }
        return true;
      }
      case 'rx': {
        await this.s.delete(`rem:${a}`);
        const s = await this.remindersMenu();
        await editText(`🗑 Удалено\n\n${s.text}`, s.markup);
        return true;
      }
      case 'et': {
        const st = await this.settings();
        await this.s.put('settings', { ...st, emojiTables: Number(a) || 0 });
        await this.loadEmoji();
        // у пользователей без своего выбора — так же, как у тебя
        if (this.users) await this.fanOut('userRefresh', Number(a) || 0);
        await this.reply(Number(a) ? `Понял: в таблицах будут значки, способ ${a}.` : 'Понял: в таблицах оставлю обычные эмодзи, а значки — в списках и заголовках.');
        return true;
      }
      case 'spk': { // сжатие оценок: выкл → стопкой → точками → выкл
        const st = await this.settings();
        const next = { a: 'b', b: undefined }[st.pack] ?? (st.pack ? undefined : 'a');
        await this.s.put('settings', { ...st, pack: next });
        await this.loadEmoji();
        const m = await this.settingsMenu();
        await editText(m.text, m.markup);
        return next ? `Сжатие оценок: ${next === 'a' ? 'стопкой' : 'точками'}` : 'Сжатие оценок выключено';
      }
      // сводка: отметить пункт
      case 'dg': return this.digestToggle(a, msgId);
      case 'rp': {
        const html = await this.reportHtml(a);
        await this.tg.sendRich(this.owner, html);
        return true;
      }
      default:
        return false;
    }
  },

  // ======================= допы в расписании =======================

  async dopsForDay(iso) {
    const wd = weekday(iso);
    const list = (await this.listPrefix('dop:')).filter((d) => d.days.includes(wd)).sort((x, y) => x.start.localeCompare(y.start));
    return list.map((d) => ({ ...d, task: d.taskFor === iso ? d.task : '', taskDone: d.taskFor === iso && d.taskDone }));
  },

  // ======================= сводка напоминаний =======================

  async digestTime(iso) {
    try {
      const { days } = await this.getWeek(mondayOf(iso));
      const lessons = days[iso]?.lessons?.filter((l) => !l.canceled) || [];
      if (!lessons.length) return DEFAULT_TIME;
      const [h, m] = lessons.at(-1).end.split(':').map(Number);
      const total = h * 60 + m + AFTER_SCHOOL_MIN;
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    } catch {
      return DEFAULT_TIME;
    }
  },

  // Ставит будильник на ближайшую сводку. Если сегодняшняя не отправлена и время прошло — отправляет сразу.
  async scheduleDigest() {
    const today = todayISO();
    const sent = await this.s.get('digestAutoSent');
    const todayAt = Date.parse(`${today}T${await this.digestTime(today)}:00+05:00`);
    if (sent !== today && Date.now() >= todayAt) {
      await this.sendDigest({ auto: true });
      return this.scheduleDigest();
    }
    const day = sent === today ? addDays(today, 1) : today;
    const at = Date.parse(`${day}T${await this.digestTime(day)}:00+05:00`);
    await this.s.put('digestAt', at);
    await this.arm(at);
    return at;
  },

  // Будильник у объекта один: ставим на ближайшее из «сводка» и «закрыть пульт после 15 минут без действий»
  async arm(digestAt) {
    if (!this.scheduler) return;
    const at = digestAt ?? (await this.s.get('digestAt'));
    const panels = Object.values((await this.s.get('apOpen')) || {});
    // сроки доступа пользователей: момент окончания и предупреждение за сутки
    const terms = this.users ? Object.values((await this.s.get('users')) || {}).filter((r) => r.until)
      .map((r) => (!r.warned && r.until - Date.now() > DAY_MS ? r.until - DAY_MS : r.until)) : [];
    const t = Math.min(...[at, ...panels, ...terms].filter((x) => Number.isFinite(x)));
    if (Number.isFinite(t)) await this.scheduler(t);
  },

  async onAlarm() {
    try {
      await this.closeIdlePanels().catch((e) => console.log('panels', e));
      if (this.users) await this.checkTerms().catch((e) => console.log('terms', e));
      await this.scheduleDigest();
    } catch (e) {
      console.log('alarm error', e.stack || e);
      if (this.scheduler) await this.scheduler(Date.now() + 30 * 60 * 1000);
    }
  },

  // Что напомнить сегодня: [{ key, kind, ... }]
  async digestItems(today) {
    const items = [];
    // каникулы: школьная домашка не напоминается, допы/хобби/проекты/напоминания — да
    const vac = await this.vacation();
    // домашка: окно напоминаний = важность (1 → за день, 2 → за 2 дня, 3 → за 3 дня, 4 → за неделю)
    const { days } = vac ? { days: {} } : await this.getDays(today, addDays(today, 7));
    for (const it of vac ? [] : await this.homeworkItems(days, { from: addDays(today, 1), to: addDays(today, 7) })) {
      if (it.done) continue;
      const left = daysBetween(today, it.date);
      const win = it.imp >= 4 ? 7 : it.imp;
      if (left >= 1 && left <= win) items.push({ kind: 'hw', key: it.key, it, left });
    }
    await this.indexHw(items.map((x) => x.it));
    // проекты
    for (const p of await this.listPrefix('proj:')) {
      const st = projectState(p, today);
      if (!st.finished && p.deadline >= today) items.push({ kind: 'pj', key: p.id, p, st });
    }
    // допы: в дни без занятия — напоминание про задание к следующему
    for (const d of await this.listPrefix('dop:')) {
      if (d.days.includes(weekday(today))) continue;
      const next = nextDopDate(d, today);
      if (!(d.task && d.taskFor === next && d.taskDone)) items.push({ kind: 'dp', key: d.id, d, next });
    }
    // напоминания на сегодня
    for (const r of await this.listPrefix('rem:')) if (r.date === today && !r.done) items.push({ kind: 'rm', key: r.id, r });
    return items;
  },

  async missedItems(today) {
    const missed = [];
    const vac = await this.vacation();
    const { days } = vac ? { days: {} } : await this.getWeek(mondayOf(today));
    for (const it of vac ? [] : await this.homeworkItems(days, { from: today, to: today })) {
      if (!it.done) missed.push(`${esc(subjName(it.subj))}: ${esc(it.text)}${it.own ? '' : ' 🏫'}`);
    }
    for (const p of await this.listPrefix('proj:')) {
      const st = projectState(p, today);
      if (p.deadline === addDays(today, -1) && !st.finished) missed.push(`📂 ${esc(p.name)} — срок вчера, сделано ${st.done}/${st.total}`);
      else if (p.kind === 'count' && p.deadline >= today && p.created < today && !st.finished) {
        const y = p.log?.[addDays(today, -1)] || 0;
        if (y < p.perDay) missed.push(`📂 ${esc(p.name)} — вчера ${y} из ${p.perDay}`);
      }
    }
    for (const d of await this.listPrefix('dop:')) {
      if (d.taskFor === addDays(today, -1) && d.task && !d.taskDone) missed.push(`🎓 ${esc(d.name)}: ${esc(d.task)}`);
    }
    return missed;
  },

  async digestHtml(today, { forceWords = false } = {}) {
    const items = await this.digestItems(today);
    const missed = await this.missedItems(today);
    let h = `<h2>🔔 Напоминания · ${humanDate(today)}</h2>`;
    let n = 0;
    const num = new Map();
    const hw = items.filter((x) => x.kind === 'hw').sort((x, y) => (y.it.imp - x.it.imp) || (x.left - y.left));
    if (hw.length) {
      h += '<h3>📖 Домашка</h3><table bordered>' + hw.map((x) => {
        num.set(++n, x);
        const when = x.left === 1 ? 'завтра' : WEEKDAYS[weekday(x.it.date)].toLowerCase();
        return `<tr><td>${n}</td><td>${DIFF[x.it.diff]}${IMP[x.it.imp]}</td><td><b>${esc(subjLabel(x.it.subj))}</b> <i>${when}</i></td>`
          + `<td>${esc(x.it.text)}${x.it.own ? '' : ' 🏫'}</td></tr>`;
      }).join('') + '</table>';
    }
    // допы и хобби: сегодняшние занятия + задания к следующим допам
    const dp = items.filter((x) => x.kind === 'dp');
    const todayDops = await this.dopsForDay(today);
    const todayHobbies = await this.hobbiesForDay(today);
    if (dp.length || todayDops.length || todayHobbies.length) {
      h += '<h3>🎓 Допы и 🎯 хобби</h3>';
      const sessions = [
        ...todayDops.map((d) => `🎓 <b>${esc(d.name)}</b> ${d.start} – ${d.end}`),
        ...todayHobbies.map((x) => `🎯 <b>${esc(x.name)}</b> ${x.start} – ${x.end}`),
      ];
      if (sessions.length) h += `<p>Сегодня: ${sessions.join(' · ')}</p>`;
      if (dp.length) {
        h += '<table bordered>' + dp.map((x) => {
          num.set(++n, x);
          const task = x.d.task && x.d.taskFor === x.next ? esc(x.d.task) : '<i>задание не записано</i>';
          return `<tr><td>${n}</td><td><b>${esc(x.d.name)}</b> <i>${x.next ? `${WD_SHORT[weekday(x.next)].toLowerCase()} ${x.d.start}` : ''}</i></td><td>${task}</td></tr>`;
        }).join('') + '</table>';
      }
    }
    const pj = items.filter((x) => x.kind === 'pj');
    if (pj.length) {
      h += '<h3>📂 Проекты</h3><table bordered>' + pj.map((x) => {
        num.set(++n, x);
        const left = daysBetween(today, x.p.deadline) + 1;
        const plan = x.p.kind === 'count' ? `сегодня ${x.p.log?.[today] || 0}/${x.p.perDay}` : `осталось ${x.st.total - x.st.done} пункт.`;
        return `<tr><td>${n}</td><td><b>${esc(x.p.name)}</b></td><td>${plan}</td><td>${x.st.done}/${x.st.total} · ${left} дн.</td></tr>`;
      }).join('') + '</table>';
    }
    const rm = items.filter((x) => x.kind === 'rm');
    if (rm.length) {
      h += '<h3>⏰ Напоминания</h3><table bordered>' + rm.map((x) => {
        num.set(++n, x);
        return `<tr><td>${n}</td><td>${esc(x.r.text)}</td></tr>`;
      }).join('') + '</table>';
    }
    const ex = await this.examsSoon(today).catch(() => []);
    h += this.examsHtml(ex, today);
    if (missed.length) h += `<h3>❌ Пропустил</h3><ul>${missed.map((m) => `<li>${m}</li>`).join('')}</ul>`;
    if (!n && !missed.length && !ex.length) h += '<p>🎉 На сегодня ничего не нужно</p>';
    // записать домашку: все сегодняшние предметы кнопками (задание пойдёт на следующий урок)
    const todaySubj = new Map();
    if (!this.nosite) {
      try {
        const { days } = await this.getWeek(mondayOf(today));
        for (const l of days[today]?.lessons || []) if (l.subjId && !l.canceled && !todaySubj.has(l.subjId)) todaySubj.set(l.subjId, l.subj);
      } catch (e) { /* сайт недоступен — без этих кнопок */ }
    }
    if (todaySubj.size) h += '<p>✍️ <b>Записать домашку</b> — нажми предмет внизу или напиши: <code>домашка русский стр 57</code></p>';
    // слова: пора повторить — кнопка открывает «пак на сегодня» (только те, что начинают забываться)
    let wd = this.wordsDue ? await this.wordsDue().catch(() => null) : null;
    // /test: показать строку про слова сразу, не дожидаясь, когда слова «созреют»
    if (forceWords && wd && !wd.n && wd.total) wd = { ...wd, n: Math.min(wd.total, 15) };
    const base = (this.env.APP_URL || (await this.s.get('origin')) || '').replace(/\/$/, '');
    if (wd?.n && base) h += `<p>🔤 <b>Слова</b> — ${wd.n} пора повторить, иначе забудутся</p>`;
    // кнопки: номер → открыть пункт (посмотреть, начать, отметить)
    const IC = { hw: '📖', pj: '📂', dp: '🎓', rm: '⏰' };
    const buttons = [...num].map(([i, x]) => btn(`${IC[x.kind] || '📌'} ${i}`,
      x.kind === 'hw' ? `hi:${x.key}:a:` : x.kind === 'pj' ? `pc:${x.key}` : x.kind === 'dp' ? `dc:${x.key}` : `dg:${x.kind}|${x.key}`));
    const rows = [];
    for (let i = 0; i < buttons.length; i += 6) rows.push(buttons.slice(i, i + 6));
    if (ex.length) rows.push([btn('📝 Контрольные', 'sr:')]);
    if (wd?.n && base) rows.push([{ text: `🔤 Повторить слова · ${Math.min(wd.n, 15)}`, web_app: { url: `${base}/words?pack=1&l=${wd.lang}` } }]);
    const hwBtns = [...todaySubj].map(([id, name]) => btn(subjIc(name) ? subjLabel(name) : `✍️ ${subjName(name)}`, `hq:${id}`));
    for (let i = 0; i < hwBtns.length; i += 3) rows.push(hwBtns.slice(i, i + 3));
    return { html: h, markup: rows.length ? kb(rows) : undefined, count: n };
  },

  // auto — плановая сводка (помечаем день отправленным); /digest вручную день не «съедает»
  async sendDigest({ auto = false } = {}) {
    const today = todayISO();
    await this.logEv(auto ? 'сводка отправлена' : 'сводка по запросу');
    if (auto) await this.s.put('digestAutoSent', today);
    if (auto) await this.examScan().catch((e) => console.log('exams', e));
    const d = await this.digestHtml(today);
    await this.tg.sendRich(this.owner, d.html, d.markup ? { reply_markup: d.markup } : {});
  },

  async digestToggle(ref, msgId) {
    const [kind, key] = ref.split('|');
    if (kind === 'hw') {
      const it = await this.getHwItem(key);
      if (it) await this.updateHw(key, { done: !it.done });
    } else if (kind === 'rm') {
      const r = await this.s.get(`rem:${key}`);
      if (r) await this.s.put(`rem:${key}`, { ...r, done: !r.done });
    }
    const d = await this.digestHtml(todayISO());
    await this.tg.editRich(this.owner, msgId, d.html, d.markup ? { reply_markup: d.markup } : {});
    return '✅ Отмечено';
  },

  // ======================= отчёт за день =======================

  async reportHtml(iso) {
    let h = `<h2>📊 Отчёт · ${humanDate(iso)}</h2>`;
    const { days } = await this.getWeek(mondayOf(iso));
    const hw = await this.homeworkItems(days, { from: iso, to: iso });
    if (hw.length) {
      h += '<h3>📖 Домашка к этому дню</h3><table bordered>'
        + hw.map((it) => `<tr><td>${it.done ? '✅' : '❌'}</td><td><b>${esc(subjName(it.subj))}</b></td><td>${esc(it.text)}${it.own ? '' : ' 🏫'}</td></tr>`).join('')
        + '</table>';
    }
    const pj = (await this.listPrefix('proj:')).filter((p) => p.created <= iso && (p.deadline >= iso || p.log?.[iso]));
    if (pj.length) {
      h += '<h3>📂 Проекты</h3><table bordered>' + pj.map((p) => {
        const did = p.log?.[iso] || 0;
        const ok = p.kind === 'count' ? did >= p.perDay : did > 0;
        const plan = p.kind === 'count' ? `${did} из ${p.perDay}${p.unit ? ` ${esc(p.unit)}` : ''}` : `отмечено пунктов: ${did}`;
        return `<tr><td>${ok ? '✅' : '❌'}</td><td><b>${esc(p.name)}</b></td><td>${plan}</td></tr>`;
      }).join('') + '</table>';
    }
    const dops = await this.dopsForDay(iso);
    if (dops.length) {
      h += '<h3>🎓 Допы</h3><table bordered>' + dops.map((d) => `<tr><td>${d.task ? (d.taskDone ? '✅' : '❌') : '—'}</td>`
        + `<td><b>${esc(d.name)}</b> ${d.start}</td><td>${d.task ? esc(d.task) : 'задание не записано'}</td></tr>`).join('') + '</table>';
    }
    const rems = (await this.listPrefix('rem:')).filter((r) => r.date === iso);
    if (rems.length) {
      h += '<h3>⏰ Напоминания</h3><table bordered>' + rems.map((r) => `<tr><td>${r.done ? '✅' : '❌'}</td><td>${esc(r.text)}</td></tr>`).join('') + '</table>';
    }
    if (!hw.length && !pj.length && !dops.length && !rems.length) h += '<p>На этот день ничего не было.</p>';
    return h;
  },
};
