// /test — только у владельца (остальным бот молчит): демо-режим с ненастоящим дневником,
// окна PIN и входа без сохранения, список «что проверить» после каждого обновления.
// Отметки «работает / не работает» и комментарии бот пишет на GitHub (ветка checks, файл checks/<версия>.md) —
// оттуда их читает тот, кто исправляет.
import { esc } from './render.js';
import { SANDBOX_EXIT } from './sandbox.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

// Что проверить в этой версии. Новая версия — новый ver: бот сам пришлёт список после обновления.
// run — что откроет кнопка «▶️ Проверить» в пункте:
//   demo: текст, который «нажмётся» в демо; op: действие демо; web: окна мини-аппа; main: экран твоего бота
export const CHECKS = {
  ver: '27.11-d',
  items: [
    ['toggle', 'Окна PIN и входа: в светлой теме кнопка — луна, в тёмной — солнце (а не точка). Смена темы — кругом от кнопки.', { web: ['pin', 'login'] }],
    ['fastpin', 'PIN: быстро жми цифры несколькими пальцами — засчитываются все.', { web: ['pin'] }],
    ['testui', '/test: меню остаётся на месте, а подсказки и твои комментарии сразу исчезают из чата.', null],
    ['general', '/test → «💬 Общий комментарий» — коммент не к пункту, а ко всему.', null],
    ['demo', 'Демо: кнопки внизу убирают прошлые ответы; при выходе всё демо исчезает из чата.', { demo: '📆 Сегодня' }],
    ['demoemoji', 'Демо: в таблицах такие же значки, как у тебя (предметы, оценки).', { demo: '🏫 Школа' }],
    ['digest', 'Сводка: кнопки «📖 1», «📖 2»… открывают задание (посмотреть, ▶️ Начать, ✅ Готово).', { op: 'digest' }],
    ['marks', 'Профиль: в конце таблицы оценки — значками или цифрами, без цветных квадратиков.', { main: 'profile' }],
    ['mark', 'Новая оценка приходит уведомлением.', { op: 'mark' }],
    ['sched', 'Изменение расписания приходит сообщением.', { op: 'sched' }],
    ['words', 'Слова: добавились 4 слова → ▶️ Учить — тест, написать, собери, 🔊 на слух.', { demo: 'слова: apple — яблоко; cat — кошка; dog — собака; sun — солнце' }],
    ['ai', 'ИИ отвечает без «вопрос:».', { demo: 'почему небо голубое?' }],
    ['books', '📚 Книги → «🔄 Обновить все книги». После: «п24 вопросы рус», «ответь на вопросы п24 рус».', { main: 'books' }],
    ['mem', 'Пульт → 💾 Память открывается; главный экран блоками.', { main: 'pult' }],
    ['grant', 'Пульт: выдать доступ новому человеку → бот сразу спрашивает срок.', { main: 'pult' }],
  ],
};
const ST = { ok: '✅', bad: '❌' };

export const testMethods = {
  async checkRes() { return (await this.s.get(`checkres:${CHECKS.ver}`)) || {}; },

  async testScreen() {
    const on = !!(await this.s.get('sandboxOn'));
    const res = await this.checkRes();
    const left = CHECKS.items.filter(([id]) => !res[id]?.s).length;
    const bad = CHECKS.items.filter(([id]) => res[id]?.s === 'bad').length;
    const text = '🧪 <b>Проверка</b>\n\n'
      + `📋 Версия ${esc(CHECKS.ver)}: ${left ? `не проверено ${left} из ${CHECKS.items.length}` : 'всё отмечено'}${bad ? ` · ❌ ${bad}` : ''}\n`
      + `🎭 Демо (придуманный дневник, твои данные не трогаются): ${on ? '🟢 <b>включено</b>' : '⚪️ выключено'}`;
    const head = (t) => [btn(`— ${t} —`, 'tst:noop')];
    const rows = [[btn(`📋 Что проверить${left ? ` (${left})` : ''}`, 'tst:list'), btn('💬 Общий комментарий', 'tst:gc')]];
    rows.push(head('функции · демо'));
    rows.push([on ? btn('⏹ Выйти из демо', 'tst:off') : btn('▶️ Войти в демо', 'tst:on'), btn('♻️ Сбросить демо', 'tst:reset')]);
    rows.push([btn('📝 Новая оценка', 'tst:mark'), btn('📅 Расписание', 'tst:sched'), btn('🔔 Сводка', 'tst:digest')]);
    const web = await this.webRow(['pin', 'login']);
    if (web) rows.push(head('мини-апп · дизайн'), web);
    return { text, markup: kb(rows) };
  },

  async webRow(which) {
    const name = { pin: '🔐 Окно PIN', login: '🔑 Окно входа' };
    const urls = await Promise.all(which.map((m) => this.appUrl(m, 'demo', m === 'pin' ? '&d=1&s=1' : '&d=1')));
    if (urls.some((u) => !u)) return null;
    return which.map((m, i) => ({ text: name[m], web_app: { url: urls[i] } }));
  },

  async checksScreen() {
    const res = await this.checkRes();
    const text = `📋 <b>Что проверить</b> (версия ${esc(CHECKS.ver)})\n\n`
      + CHECKS.items.map(([id, t], i) => `${ST[res[id]?.s] || '⬜'} <b>${i + 1}.</b> ${esc(t)}${res[id]?.c ? `\n      💬 <i>${esc(res[id].c)}</i>` : ''}`).join('\n\n')
      + '\n\nНажми номер → «Работает» или «Не работает» с комментарием. Всё записывается на GitHub — я оттуда вижу и исправляю.';
    const nums = CHECKS.items.map(([id], i) => btn(`${ST[res[id]?.s] || '⬜'} ${i + 1}`, `tst:i:${id}`));
    const rows = [];
    for (let i = 0; i < nums.length; i += 4) rows.push(nums.slice(i, i + 4));
    rows.push([btn('◀ Проверка', 'tst:menu')]);
    return { text, markup: kb(rows) };
  },

  async itemScreen(id, res, waiting = false) {
    const i = CHECKS.items.findIndex(([x]) => x === id);
    if (i < 0) return this.checksScreen(); // пункт из прошлой версии
    const [, t, run] = CHECKS.items[i];
    const r = res[id];
    const text = `📋 <b>Пункт ${i + 1} из ${CHECKS.items.length}</b>\n\n${esc(t)}\n\n`
      + `Итог: ${r ? `${ST[r.s]} ${r.s === 'ok' ? 'работает' : 'не работает'}` : '⬜ не проверено'}${r?.c ? `\n💬 <i>${esc(r.c)}</i>` : ''}`
      + (waiting ? '\n\n✍️ <b>Напиши, что не так</b> — сообщение сразу уберу из чата и запишу на GitHub.' : '');
    const rows = [];
    if (run?.web) { const w = await this.webRow(run.web); if (w) rows.push(w); } else if (run) rows.push([btn('▶️ Проверить', `tst:run:${id}`)]);
    rows.push([btn('✅ Работает', `tst:ok:${id}`), btn('❌ Не работает', `tst:bad:${id}`)]);
    rows.push(waiting ? [btn('Отмена', `tst:i:${id}`)] : [btn('💬 Комментарий', `tst:cm:${id}`)]);
    const next = CHECKS.items[i + 1]?.[0];
    rows.push([btn('◀ Список', 'tst:list'), ...(next ? [btn('Следующий ▶', `tst:i:${next}`)] : [])]);
    return { text, markup: kb(rows) };
  },

  // Записать отметки в checks/<версия>.md (ветка checks — не мешает коду и не запускает деплой)
  async syncChecks() {
    const repo = this.env.GH_REPO, token = this.env.GH_TOKEN;
    if (!repo || !token) return { ok: false, error: 'нет GH_TOKEN' };
    const api = this.env.GH_API || 'https://api.github.com';
    const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json' };
    const res = await this.checkRes();
    const when = (t) => new Date(t + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
    const md = `# Проверка версии ${CHECKS.ver}\n\nВерсия бота: ${this.env.GIT_SHA?.slice(0, 7) || '—'}. Обновлено: ${when(Date.now())} (Ташкент).\n\n`
      + '| # | Пункт | Итог | Комментарий | Когда |\n|---|---|---|---|---|\n'
      + CHECKS.items.map(([id, t], i) => { const r = res[id]; return `| ${i + 1} | ${t.replace(/\|/g, '/')} | ${r?.s ? (r.s === 'ok' ? '✅ работает' : '❌ не работает') : '⬜'} | ${(r?.c || '').replace(/\|/g, '/').replace(/\n/g, ' ')} | ${r ? when(r.at) : ''} |`; }).join('\n')
      + `\n\n## Общие комментарии\n\n${(res._general || []).map((g) => `- ${when(g.at)} — ${g.c.replace(/\n/g, ' ')}`).join('\n') || '—'}\n`;
    try {
      // ветка checks: если её нет — создать от main
      let ref = await this.http(`${api}/repos/${repo}/git/ref/heads/checks`, { headers: h });
      if (ref.status === 404) {
        const main = await (await this.http(`${api}/repos/${repo}/git/ref/heads/main`, { headers: h })).json();
        ref = await this.http(`${api}/repos/${repo}/git/refs`, { method: 'POST', headers: h, body: JSON.stringify({ ref: 'refs/heads/checks', sha: main.object.sha }) });
        if (!ref.ok) return { ok: false, error: `ветка: ${ref.status}` };
      }
      const path = `checks/${CHECKS.ver}.md`;
      const cur = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}?ref=checks`, { headers: h });
      const sha = cur.ok ? (await cur.json()).sha : undefined;
      const put = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}`, {
        method: 'PUT', headers: h, body: JSON.stringify({ message: `Проверка ${CHECKS.ver}`, content: b64(md), branch: 'checks', ...(sha ? { sha } : {}) }),
      });
      return put.ok ? { ok: true } : { ok: false, error: `GitHub ${put.status}` };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },

  async setCheck(id, patch) {
    const res = await this.checkRes();
    res[id] = { ...(res[id] || {}), ...patch, at: Date.now() };
    await this.s.put(`checkres:${CHECKS.ver}`, res);
    const g = await this.syncChecks();
    if (!g.ok) await this.logErr('проверка → GitHub', new Error(g.error));
    return g;
  },

  // После обновления (деплой вызывает /setup) — один раз прислать список
  async announceChecks() {
    if ((await this.s.get('checksAnnounced')) === CHECKS.ver) return;
    await this.s.put('checksAnnounced', CHECKS.ver);
    await this.tg.send(this.owner, `🧪 <b>Бот обновился.</b> Что проверить: ${CHECKS.items.length} пунктов — можно в демо-режиме, без твоих данных.`,
      { reply_markup: kb([[btn('📋 Что проверить', 'tst:list'), btn('🧪 Демо', 'tst:menu')]]) }).catch(() => {});
  },

  // Убрать то, что наоткрывала проверка (меню /test остаётся)
  async clearTestJunk() {
    const junk = (await this.s.get('tstJunk')) || [];
    if (junk.length) { await this.tg.deleteMany(this.owner, junk); await this.s.put('tstJunk', []); }
    if (await this.s.get('sandboxOn')) await this.sandboxHook('clear').catch(() => {});
  },

  async ensureDemo() {
    if (await this.s.get('sandboxOn')) return;
    await this.s.put('sandboxOn', true);
    const st = await this.settings();
    await this.sandboxHook('enter', st.emojiTables === true ? 1 : Number(st.emojiTables) || 0);
  },

  // «▶️ Проверить» в пункте
  async runCheck(id) {
    const run = CHECKS.items.find(([x]) => x === id)?.[2];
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
      if (act === 'noop') {
        // заголовок раздела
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
      } else if (act === 'list') {
        await this.clearTestJunk();
        await show(await this.checksScreen());
      } else if (act === 'i') {
        await this.clearTestJunk();
        await show(await this.itemScreen(arg, await this.checkRes()));
      } else if (act === 'run') {
        await this.runCheck(arg);
      } else if (act === 'ok' || act === 'bad') {
        await this.clearTestJunk();
        const g = await this.setCheck(arg, { s: act });
        if (act === 'bad') await this.s.put('tstwait', { id: arg });
        await show(await this.itemScreen(arg, await this.checkRes(), act === 'bad'));
        toast = g.ok ? (act === 'bad' ? 'Записал. Напиши, что не так' : 'Записал на GitHub') : `Сохранил, но на GitHub не записал: ${g.error}`;
      } else if (act === 'cm') {
        await this.s.put('tstwait', { id: arg });
        await show(await this.itemScreen(arg, await this.checkRes(), true));
      } else if (act === 'gc') {
        await this.s.put('tstwait', { id: '_general' });
        await show({ text: `${(await this.testScreen()).text}\n\n✍️ <b>Напиши общий комментарий</b> — о чём угодно в этой версии. Сообщение сразу уберу и запишу на GitHub.`,
          markup: kb([[btn('Отмена', 'tst:menu')]]) });
      } else if (act === 'comment') {
        await this.s.delete('tstwait');
        let g;
        if (wait.id === '_general') {
          const res = await this.checkRes();
          res._general = [...(res._general || []), { c: txt.slice(0, 1000), at: Date.now() }].slice(-50);
          await this.s.put(`checkres:${CHECKS.ver}`, res);
          g = await this.syncChecks();
          const sc = await this.testScreen();
          await show({ ...sc, text: `${sc.text}\n\n${g.ok ? '✅ Общий комментарий записал на GitHub.' : `⚠️ Сохранил, но на GitHub не записал: ${esc(g.error)}`}` });
        } else {
          g = await this.setCheck(wait.id, { c: txt.slice(0, 500), ...((await this.checkRes())[wait.id]?.s ? {} : { s: 'bad' }) });
          const sc = await this.itemScreen(wait.id, await this.checkRes());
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
