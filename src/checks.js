// /test — только у владельца (остальным бот молчит): демо-режим с ненастоящим дневником,
// окна PIN и входа без сохранения, список «что проверить» после каждого обновления.
// Отметки «работает / не работает» и комментарии бот пишет на GitHub (ветка checks, файл checks/<версия>.md) —
// оттуда их читает тот, кто исправляет. Книги — отдельный список (books/checks.js) и свой файл checks/books/<версия>.md.
import { chip, packEmoji, decorateFull } from './emoji.js';
import { esc } from './render.js';
import { todayISO } from './time.js';
import { SANDBOX_EXIT } from './sandbox.js';
import { BOOK_CHECKS } from '../books/checks.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

// Что проверить в этой версии. Новая версия — новый ver: бот сам пришлёт список после обновления.
// run — что откроет кнопка «▶️ Проверить» в пункте:
//   demo: текст, который «нажмётся» в демо; op: действие демо; web: окна мини-аппа; main: экран твоего бота
export const CHECKS = {
  ver: '05.12-h',
  items: [
    ['e1000', 'Больше 100 своих эмодзи (exteraGram + плагин emoji_1000): придут 3 сообщения по 300 значков оценок. 1) обычное — все должны быть премиумными; 2) и 3) — опыт с rich-сообщениями (как профиль, день, домашка): напиши, в каком из них все премиумные. Без плагина премиумные только первые 100 — так и должно быть.', { main: 'e1000' }],
    ['sswitch', 'Переход ИИ ↔ Слова (и открытие любого окна): без чёрного экрана — тема ставится до первой отрисовки, скрипты окон берутся из памяти телефона. Стили окон убраны — всё как было (стандартные день/ночь).', { web: ['study', 'words'] }],
    ['kbname', 'Кнопка окна снова «🎓 Учёба» (в 📚 Учёбе; со старыми кнопками — в ⚙️ Настройках, а «🤖 ИИ» там — как было).', { main: 'study' }],
    ['sjob', 'Работы ИИ в фоне: «Создать конспект/презентацию/тест», «Прочитать фото», «Кратко» — окно не ждёт, внизу полоска «ИИ делает…» со временем. Уйди на другую вкладку (и в «Слова») — по готовности «Открыть».', { web: ['study'] }],
    ['sthink', 'Пока ИИ думает — вместо карандаша искра (поворачивается, «дышит») и надпись с бегущим бликом: «Открываю учебник… / Ищу в Википедии… / Думаю… / Пишу ответ…».', { web: ['study'] }],
    ['shw', 'Чат: «стр 76 по химии сделай задания» — ИИ берёт страницу из учебника и делает задания (раньше говорил «нет доступа»). Нет такого учебника — скажет, какие есть.', { web: ['study'] }],
    ['swiki', 'Чат: «что такое алкены» — ИИ отвечает по выдержке из Википедии, под ответом кнопка-источник.', { web: ['study'] }],
    ['snote', 'Конспект: выбор «Кратко / Средний / Полный». Делает сильная модель (лимит «Работы» — 10 в день на всех).', { web: ['study'] }],
    ['spres', 'Презентация: своё число слайдов (3–20), пункты полнее, заметки «что сказать», картинки из Википедии (и в .pptx).', { web: ['study'] }],
    ['stests', 'Тест: создаётся (раньше «ИИ ответил непонятно»). Проходи и проверь варианты.', { web: ['study'] }],
    ['sava', '«Слова»: вместо буквы — твоя аватарка из Telegram (из прошлой версии).', { web: ['words'] }],
    ['maint', 'Технические работы: пока идёт выкладка, напиши боту — «🛠 Бот обновляется», потом «✅ Обновление закончено».', null],
  ],
};

const ST = { ok: '✅', bad: '❌' };

// Списки проверок: основной и книги (у каждого своя версия, свои отметки и свой файл на GitHub)
const LISTS = {
  main: { def: () => CHECKS, icon: '📋', name: 'Что проверить', file: (v) => `checks/${v}.md`, store: (v) => `checkres:${v}`, seen: 'checksAnnounced', title: 'Проверка версии' },
  books: { def: () => BOOK_CHECKS, icon: '📚', name: 'Книги', file: (v) => `checks/books/${v}.md`, store: (v) => `checkres:books:${v}`, seen: 'checksAnnounced:books', title: 'Проверка книг, версия' },
};
const listOf = (id) => (BOOK_CHECKS.items.some(([x]) => x === id) ? 'books' : 'main');
const short = (t, n) => (t.length > n ? `${t.slice(0, n)}… (целиком — на GitHub)` : t);
const COMMENT_MAX = 12000; // длинный текст Telegram режет на части — части подряд склеиваются (см. «comment»)
const listCb = (list) => (list === 'books' ? 'tst:list:books' : 'tst:list');

export const testMethods = {
  // /test: 300 значков оценок — обычным сообщением (хвост для плагина emoji_1000 дописывается сам)
  // и два опыта с rich-сообщениями (профиль, день, домашка — rich): хвост в конце одного абзаца и после нескольких абзацев
  async emoji1000Demo() {
    await this.loadEmoji();
    const row = (n) => Array.from({ length: n }, (_, i) => chip(String(10 - (i % 10)))).join('');
    await this.tg.send(this.owner, `<b>1. Обычное сообщение</b> — 300 значков:\n${row(300)}`);
    await this.tg.call('sendRichMessage', { chat_id: this.owner,
      rich_message: { html: await packEmoji(decorateFull(`<p><b>2. Rich, один абзац</b> — 300 значков: ${row(300)}</p>`), { rich: true }) } });
    await this.tg.call('sendRichMessage', { chat_id: this.owner,
      rich_message: { html: await packEmoji(decorateFull(`<p><b>3. Rich, три абзаца</b></p><p>${row(100)}</p><p>${row(100)}</p><p>${row(100)}</p>`), { rich: true }) } });
  },
  async checkRes(list = 'main') { const L = LISTS[list]; return (await this.s.get(L.store(L.def().ver))) || {}; },

  async listStat(list) {
    const { items } = LISTS[list].def();
    const res = await this.checkRes(list);
    return { all: items.length, left: items.filter(([id]) => !res[id]?.s).length, bad: items.filter(([id]) => res[id]?.s === 'bad').length };
  },

  async testScreen() {
    const on = !!(await this.s.get('sandboxOn'));
    const st = await this.listStat('main'), sb = await this.listStat('books');
    const line = (icon, what, x) => `${icon} ${what}: ${x.left ? `не проверено ${x.left} из ${x.all}` : 'всё отмечено'}${x.bad ? ` · ❌ ${x.bad}` : ''}\n`;
    const text = '🧪 <b>Проверка</b>\n\n'
      + line('📋', `Версия ${esc(CHECKS.ver)}`, st)
      + (sb.all ? line('📚', `Книги ${esc(BOOK_CHECKS.ver)}`, sb) : '')
      + `🎭 Демо (придуманный дневник, твои данные не трогаются): ${on ? '🟢 <b>включено</b>' : '⚪️ выключено'}`;
    // разделы свёрнуты: нажал на заголовок — открылись кнопки раздела, ещё раз — спрятались
    const open = (await this.s.get('tstOpen')) || {};
    const head = (t, key) => [btn(`${open[key] ? '▾' : '▸'} ${t}`, `tst:sec:${key}`)];
    const rows = [[btn(`📋 Что проверить${st.left ? ` (${st.left})` : ''}`, 'tst:list'), ...(sb.all ? [btn(`📚 Книги${sb.left ? ` (${sb.left})` : ''}`, 'tst:list:books')] : [])],
      [btn('💬 Общий комментарий', 'tst:gc')]];
    rows.push(head('функции · демо', 'demo'));
    if (open.demo) {
      rows.push([on ? btn('⏹ Выйти из демо', 'tst:off') : btn('▶️ Войти в демо', 'tst:on'), btn('♻️ Сбросить демо', 'tst:reset')]);
      rows.push([btn('📝 Новая оценка', 'tst:mark'), btn('📅 Расписание', 'tst:sched'), btn('🔔 Сводка', 'tst:digest')]);
    }
    const web = await this.webRow(['pin', 'login']);
    if (web) { rows.push(head('мини-апп · дизайн', 'web')); if (open.web) rows.push(web); }
    return { text, markup: kb(rows) };
  },

  async webRow(which) {
    const name = { pin: '🔐 Окно PIN', login: '🔑 Окно входа', study: '🎓 Учёба', words: '🔤 Слова' };
    const base = (this.env.APP_URL || (await this.s.get('origin')) || '').replace(/\/$/, '');
    // «Учёба» и «Слова» — настоящие окна (не демо): проверяешь на своих данных
    const urls = await Promise.all(which.map((m) => (m === 'study' || m === 'words' ? (base ? `${base}/${m}` : null) : this.appUrl(m, 'demo', m === 'pin' ? '&d=1&s=1' : '&d=1'))));
    if (urls.some((u) => !u)) return null;
    return which.map((m, i) => ({ text: name[m], web_app: { url: urls[i] } }));
  },

  async checksScreen(list = 'main') {
    const L = LISTS[list], { ver, items } = L.def();
    const res = await this.checkRes(list);
    const text = `${L.icon} <b>${L.name}</b> (версия ${esc(ver)})\n\n`
      + items.map(([id, t], i) => `${ST[res[id]?.s] || '⬜'} <b>${i + 1}.</b> ${esc(t)}${res[id]?.c ? `\n      💬 <i>${esc(short(res[id].c, 120))}</i>` : ''}`).join('\n\n')
      + '\n\nНажми номер → «Работает» или «Не работает» с комментарием. Всё записывается на GitHub — я оттуда вижу и исправляю.';
    const nums = items.map(([id], i) => btn(`${ST[res[id]?.s] || '⬜'} ${i + 1}`, `tst:i:${id}`));
    const rows = [];
    for (let i = 0; i < nums.length; i += 4) rows.push(nums.slice(i, i + 4));
    if (list === 'books') rows.push([btn('💬 Общий комментарий о книгах', 'tst:gc:books')]);
    if (Object.keys(res).length) rows.push([btn('♻️ Сбросить ответы', `tst:rs:${list}`)]);
    rows.push([btn('◀ Проверка', 'tst:menu')]);
    return { text, markup: kb(rows) };
  },

  async itemScreen(id, waiting = false) {
    const list = listOf(id), L = LISTS[list], { items } = L.def();
    const res = await this.checkRes(list);
    const i = items.findIndex(([x]) => x === id);
    if (i < 0) return this.checksScreen(list); // пункт из прошлой версии
    const [, t, run] = items[i];
    const r = res[id];
    const text = `${L.icon} <b>${list === 'books' ? 'Книги · п' : 'П'}ункт ${i + 1} из ${items.length}</b>\n\n${esc(t)}\n\n`
      + `Итог: ${r ? `${ST[r.s]} ${r.s === 'ok' ? 'работает' : 'не работает'}` : '⬜ не проверено'}${r?.c ? `\n💬 <i>${esc(short(r.c, 2500))}</i>` : ''}`
      + (waiting ? '\n\n✍️ <b>Напиши, что не так</b> — сообщение сразу уберу из чата и запишу на GitHub.' : '');
    const rows = [];
    if (run?.web) { const w = await this.webRow(run.web); if (w) rows.push(w); } else if (run) rows.push([btn('▶️ Проверить', `tst:run:${id}`)]);
    rows.push([btn('✅ Работает', `tst:ok:${id}`), btn('❌ Не работает', `tst:bad:${id}`)]);
    rows.push(waiting ? [btn('Отмена', `tst:i:${id}`)] : [btn('💬 Комментарий', `tst:cm:${id}`)]);
    const next = items[i + 1]?.[0];
    rows.push([btn('◀ Список', listCb(list)), ...(next ? [btn('Следующий ▶', `tst:i:${next}`)] : [])]);
    return { text, markup: kb(rows) };
  },

  // Записать отметки в checks/<версия>.md (ветка checks — не мешает коду и не запускает деплой)
  async syncChecks(list = 'main') {
    const repo = this.env.GH_REPO, token = this.env.GH_TOKEN;
    if (!repo || !token) return { ok: false, error: 'нет GH_TOKEN' };
    const api = this.env.GH_API || 'https://api.github.com';
    const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json' };
    const L = LISTS[list], { ver, items } = L.def();
    const res = await this.checkRes(list);
    const when = (t) => new Date(t + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
    const md = `# ${L.title} ${ver}\n\nВерсия бота: ${this.env.GIT_SHA?.slice(0, 7) || '—'}. Обновлено: ${when(Date.now())} (Ташкент).\n\n`
      + '| # | Пункт | Итог | Комментарий | Когда |\n|---|---|---|---|---|\n'
      + items.map(([id, t], i) => { const r = res[id]; return `| ${i + 1} | ${t.replace(/\|/g, '/')} | ${r?.s ? (r.s === 'ok' ? '✅ работает' : '❌ не работает') : '⬜'} | ${(r?.c || '').replace(/\|/g, '/').replace(/\n/g, ' ')} | ${r ? when(r.at) : ''} |`; }).join('\n')
      + `\n\n## Общие комментарии\n\n${(res._general || []).map((g) => `- ${when(g.at)} — ${g.c.replace(/\n/g, ' ')}`).join('\n') || '—'}\n`
      + (res._diag ? `\n## Диагностика\n\n${res._diag}\n` : '');
    try {
      // ветка checks: если её нет — создать от main
      let ref = await this.http(`${api}/repos/${repo}/git/ref/heads/checks`, { headers: h });
      if (ref.status === 404) {
        const main = await (await this.http(`${api}/repos/${repo}/git/ref/heads/main`, { headers: h })).json();
        ref = await this.http(`${api}/repos/${repo}/git/refs`, { method: 'POST', headers: h, body: JSON.stringify({ ref: 'refs/heads/checks', sha: main.object.sha }) });
        if (!ref.ok) return { ok: false, error: `ветка: ${ref.status}` };
      }
      const path = L.file(ver);
      const cur = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}?ref=checks`, { headers: h });
      const sha = cur.ok ? (await cur.json()).sha : undefined;
      const put = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}`, {
        method: 'PUT', headers: h, body: JSON.stringify({ message: `${L.title} ${ver}`, content: b64(md), branch: 'checks', ...(sha ? { sha } : {}) }),
      });
      return put.ok ? { ok: true } : { ok: false, error: `GitHub ${put.status}` };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },

  async setCheck(id, patch) {
    const list = listOf(id), L = LISTS[list];
    const res = await this.checkRes(list);
    res[id] = { ...(res[id] || {}), ...patch, at: Date.now() };
    await this.s.put(L.store(L.def().ver), res);
    const g = await this.syncChecks(list);
    if (!g.ok) await this.logErr('проверка → GitHub', new Error(g.error));
    return g;
  },

  // После обновления (деплой вызывает /setup) — один раз прислать список
  async announceChecks() {
    const fresh = [];
    for (const [list, L] of Object.entries(LISTS)) {
      const { ver, items } = L.def();
      if (!items.length || (await this.s.get(L.seen)) === ver) continue;
      if (list === 'books' && (await this.s.get('bookBatch'))?.kind === 'auto') continue; // книги ещё перечитываются — пришлём, когда готово
      await this.s.put(L.seen, ver);
      fresh.push(list);
    }
    if (!fresh.length) return;
    const parts = fresh.map((l) => (l === 'books' ? `📚 книги — ${BOOK_CHECKS.items.length}` : `📋 основное — ${CHECKS.items.length}`));
    const btns = fresh.map((l) => btn(`${LISTS[l].icon} ${LISTS[l].name}`, listCb(l)));
    await this.tg.send(this.owner, `🧪 <b>Бот обновился.</b> Что проверить: ${parts.join(', ')} — можно в демо-режиме, без твоих данных.`,
      { reply_markup: kb([[...btns, btn('🧪 Демо', 'tst:menu')]]) }).catch(() => {});
  },

  // Убрать то, что наоткрывала проверка (меню /test остаётся)
  async clearTestJunk() {
    const junk = (await this.s.get('tstJunk')) || [];
    if (junk.length) { await this.tg.deleteMany(this.owner, junk); await this.s.put('tstJunk', []); }
    if (await this.s.get('sandboxOn')) await this.sandboxHook('clear').catch(() => {});
    if (await this.s.get('partsDemo')) await this.bookPartsDemoClean(); // имитация частей учебника
  },

  async ensureDemo() {
    if (await this.s.get('sandboxOn')) return;
    await this.s.put('sandboxOn', true);
    const st = await this.settings();
    await this.sandboxHook('enter', st.emojiTables === true ? 1 : Number(st.emojiTables) || 0);
  },

  // «▶️ Проверить» в пункте
  async runCheck(id) {
    const run = LISTS[listOf(id)].def().items.find(([x]) => x === id)?.[2];
    if (!run) return;
    if (run.op) { await this.ensureDemo(); return this.sandboxHook(run.op); }
    if (run.demo) {
      await this.ensureDemo();
      return this.sandboxHook('update', { message: { message_id: 0, chat: { id: Number(this.owner) }, from: { id: Number(this.owner) }, text: run.demo } });
    }
    // экраны твоего бота: их сообщения уберутся после отметки
    const saved = this.tg.rec;
    this.tg.rec = { chat: this.owner, ids: [] };
    try {
      if (run.main === 'books') { const sc = await this.booksMenu(); await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup }); }
      else if (run.main === 'profile') await this.tg.sendRich(this.owner, await this.profileScreen(), { reply_markup: this.profileMarkup() });
      else if (run.main === 'e1000') await this.emoji1000Demo();
      else if (run.say) { this.msgId = 0; await this.onText(run.say); } // как будто ты написал это своему боту
      else if (run.main === 'bookdemo') await this.bookBatchDemo();
      else if (run.main === 'squeezedemo') await this.bookSqueezeDemo();
      else if (run.main === 'partsdemo') await this.bookPartsDemo();
      else if (run.main === 'study') { const sc = await this.studyScreen(); await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup }); }
      else if (run.main === 'digest') { // сводка прямо сейчас (со строкой про слова), не ждать вечера
        const d = await this.digestHtml(todayISO(), { forceWords: true });
        await this.tg.sendRich(this.owner, d.html, d.markup ? { reply_markup: d.markup } : {});
      }
      else if (run.main === 'year') {
        const sc = await this.yearScreen(); await this.tg.sendRich(this.owner, sc.html, { reply_markup: sc.markup });
        // что со значками — в файл проверки на GitHub (чтобы ИИ видел причину, если опять цифры)
        const list = listOf(id), L = LISTS[list], res = await this.checkRes(list);
        res._diag = `${id}: ${this.emojiDiag()}; в итоге значков оценок: ${(sc.html.match(/<tg-emoji/g) || []).length}`;
        await this.s.put(L.store(L.def().ver), res);
        await this.syncChecks(list);
      }
      else if (run.main === 'settings') { const sc = await this.settingsMenu(); await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup }); }
      else if (run.main === 'ai') { const sc = await this.aiScreen(); await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup }); }
      else if (run.main === 'pult') await this.onAdmin({ message: { message_id: 0, chat: { id: Number(this.owner) }, text: '/pult' } }, this.owner);
    } finally {
      const ids = this.tg.rec.ids;
      this.tg.rec = saved;
      if (ids.length) await this.s.put('tstJunk', [...((await this.s.get('tstJunk')) || []), ...ids].slice(-60));
    }
  },

  // Всё, что относится к /test, обрабатывает основной бот (даже когда включено демо).
  // Меню /test — одно сообщение, оно меняется на месте; твои комментарии сразу убираются из чата.
  async onTestUpdate(u) {
    const cq = u.callback_query;
    let msgId = cq?.message?.message_id || (await this.s.get('tstMsg'));
    const show = async (sc) => {
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: sc.markup });
        if (r?.ok !== false || /not modified/.test(r?.description || '')) return;
      }
      const r = await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup });
      msgId = r?.result?.message_id;
      if (msgId) await this.s.put('tstMsg', msgId);
    };
    await this.loadEmoji();
    let toast = '';
    const wait = await this.s.get('tstwait');
    const txt = u.message?.text?.trim() || '';
    const act = cq ? cq.data.split(':')[1] : (txt === SANDBOX_EXIT ? 'off' : /^\/test/i.test(txt) ? 'new' : wait ? 'comment' : 'menu');
    const arg = cq ? cq.data.split(':')[2] : '';
    try {
      if (u.message) await this.tg.deleteMany(this.owner, [u.message.message_id]).catch(() => {});
      if (act !== 'comment' && wait && act !== 'noop') await this.s.delete('tstwait');
      if (act === 'sec') { // открыть / спрятать раздел
        const open = (await this.s.get('tstOpen')) || {};
        open[arg] = !open[arg];
        await this.s.put('tstOpen', open);
        await show(await this.testScreen());
      } else if (act === 'noop') {
        // старый заголовок раздела
      } else if (act === 'new') { // /test — новое меню внизу чата, старое убрать
        if (msgId) await this.tg.deleteMany(this.owner, [msgId]);
        msgId = null;
        await show(await this.testScreen());
      } else if (act === 'on') {
        await this.ensureDemo();
        await show(await this.testScreen());
      } else if (act === 'off') {
        await this.s.delete('sandboxOn');
        await this.sandboxHook('cleanup').catch(() => {});
        await this.clearTestJunk();
        await this.sendKeyboard('↩️ Вышел из демо — снова твой бот.');
        await show(await this.testScreen());
      } else if (['mark', 'sched', 'digest'].includes(act)) {
        await this.ensureDemo();
        await this.sandboxHook(act);
      } else if (act === 'reset') {
        await this.sandboxHook('cleanup').catch(() => {});
        await this.sandboxHook('reset');
        if (await this.s.get('sandboxOn')) { await this.s.delete('sandboxOn'); await this.ensureDemo(); }
        toast = 'Демо сброшено';
      } else if (act === 'rs' || act === 'rsy') { // сбросить ответы этой версии (с подтверждением)
        const list = arg === 'books' ? 'books' : 'main', L = LISTS[list];
        if (act === 'rs') {
          const sc = await this.checksScreen(list);
          await show({ text: `${sc.text}\n\n♻️ <b>Сбросить все отметки и комментарии этой версии?</b> На GitHub тоже станет пусто.`,
            markup: kb([[btn('Да, сбросить', `tst:rsy:${list}`), btn('Отмена', listCb(list))]]) });
        } else {
          await this.s.put(L.store(L.def().ver), {});
          const g = await this.syncChecks(list);
          await show(await this.checksScreen(list));
          toast = g.ok ? 'Ответы сброшены' : `Сбросил, но на GitHub не записал: ${g.error}`;
        }
      } else if (act === 'list') {
        await this.clearTestJunk();
        await show(await this.checksScreen(arg === 'books' ? 'books' : 'main'));
      } else if (act === 'i') {
        await this.clearTestJunk();
        await show(await this.itemScreen(arg));
      } else if (act === 'run') {
        await this.runCheck(arg);
      } else if (act === 'ok' || act === 'bad') {
        await this.clearTestJunk();
        const g = await this.setCheck(arg, { s: act });
        if (act === 'bad') await this.s.put('tstwait', { id: arg });
        await show(await this.itemScreen(arg, act === 'bad'));
        toast = g.ok ? (act === 'bad' ? 'Записал. Напиши, что не так' : 'Записал на GitHub') : `Сохранил, но на GitHub не записал: ${g.error}`;
      } else if (act === 'cm') {
        await this.s.put('tstwait', { id: arg });
        await show(await this.itemScreen(arg, true));
      } else if (act === 'gc') {
        const list = arg === 'books' ? 'books' : 'main';
        await this.s.put('tstwait', { id: '_general', list });
        const base = list === 'books' ? await this.checksScreen('books') : await this.testScreen();
        await show({ text: `${base.text}\n\n✍️ <b>Напиши общий комментарий</b> — ${list === 'books' ? 'о книгах' : 'о чём угодно в этой версии'}. Сообщение сразу уберу и запишу на GitHub.`,
          markup: kb([[btn('Отмена', list === 'books' ? 'tst:list:books' : 'tst:menu')]]) });
      } else if (act === 'comment') {
        await this.s.delete('tstwait');
        let g;
        const more = wait.more && Date.now() < wait.more; // продолжение: Telegram разрезал длинное сообщение
        // Telegram режет текст длиннее ~4000 знаков на части: после такого куска ещё 15 с ждём продолжение
        if (txt.length >= 3500) await this.s.put('tstwait', { ...wait, more: Date.now() + 15000 });
        if (wait.id === '_general') {
          const list = wait.list === 'books' ? 'books' : 'main', L = LISTS[list];
          const res = await this.checkRes(list);
          const gen = res._general || [];
          if (more && gen.length) gen[gen.length - 1].c = `${gen[gen.length - 1].c}\n${txt}`.slice(0, COMMENT_MAX);
          else gen.push({ c: txt.slice(0, COMMENT_MAX), at: Date.now() });
          res._general = gen.slice(-50);
          await this.s.put(L.store(L.def().ver), res);
          g = await this.syncChecks(list);
          const sc = list === 'books' ? await this.checksScreen('books') : await this.testScreen();
          await show({ ...sc, text: `${sc.text}\n\n${g.ok ? '✅ Общий комментарий записал на GitHub.' : `⚠️ Сохранил, но на GitHub не записал: ${esc(g.error)}`}` });
        } else {
          const prev = (await this.checkRes(listOf(wait.id)))[wait.id];
          g = await this.setCheck(wait.id, { c: (more && prev?.c ? `${prev.c}\n${txt}` : txt).slice(0, COMMENT_MAX), ...(prev?.s ? {} : { s: 'bad' }) });
          const sc = await this.itemScreen(wait.id);
          await show({ ...sc, text: `${sc.text}\n\n${g.ok ? '✅ Записал на GitHub.' : `⚠️ На GitHub не записал: ${esc(g.error)}`}` });
        }
      } else {
        await show(await this.testScreen());
      }
    } catch (e) {
      console.log('test error', e.stack || e);
      const r = await this.tg.send(this.owner, `⚠️ Проверка: ${esc(String(e.message || e).slice(0, 200))}`);
      if (r?.result?.message_id) await this.s.put('tstJunk', [...((await this.s.get('tstJunk')) || []), r.result.message_id]);
    }
    if (cq) await this.tg.call('answerCallbackQuery', { callback_query_id: cq.id, ...(toast ? { text: toast.slice(0, 190) } : {}) });
  },
};
