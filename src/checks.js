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
export const CHECKS = {
  ver: '27.11-c',
  items: [
    ['demo', 'Демо: кнопки внизу убирают прошлые ответы, а при выходе из демо всё демо исчезает из чата. Внизу нет «🧪 Демо: пиши…».', 'demo'],
    ['demoemoji', 'Демо: в таблицах такие же значки, как у тебя (предметы, оценки).', 'demo'],
    ['digest', 'Сводка: кнопки «📖 1», «📖 2»… открывают задание (посмотреть, ▶️ Начать, ✅ Готово), а не отмечают сразу.', 'digest'],
    ['marks', 'Профиль: в конце таблицы оценки — значками или цифрами, без цветных квадратиков.', null],
    ['kb', 'Внизу «📆 Сегодня» → прежний экран дня (◀ вчера · Сегодня · завтра ▶). «Дела» — без зелёного цвета.', 'demo'],
    ['mark', 'Новая оценка приходит уведомлением (в демо — «📝 Новая оценка»).', 'mark'],
    ['sched', 'Изменение расписания приходит сообщением (в демо — «📅 Поменять расписание»).', 'sched'],
    ['words', 'Слова: «слова: apple — яблоко; cat — кошка», потом ▶️ Учить — тест, написать, собери, 🔊 на слух.', 'demo'],
    ['ai', 'ИИ: «почему небо голубое?», «реши 2x+3=11» — отвечает без «вопрос:».', 'demo'],
    ['books', '⚙️ → 📚 Книги → «🔄 Обновить все книги». После: «п24 вопросы рус», «ответь на вопросы п24 рус».', null],
    ['mem', 'Пульт → 💾 Память открывается.', null],
    ['grant', 'Выдать доступ новому человеку → бот сразу спрашивает срок.', null],
    ['pin', 'Окна PIN и входа (кнопки в /test — ничего не сохраняют).', null],
  ],
};
const ST = { ok: '✅', bad: '❌' };

export const testMethods = {
  async checkRes() { return (await this.s.get(`checkres:${CHECKS.ver}`)) || {}; },

  async testScreen() {
    const on = !!(await this.s.get('sandboxOn'));
    const res = await this.checkRes();
    const left = CHECKS.items.filter(([id]) => !res[id]).length;
    const bad = CHECKS.items.filter(([id]) => res[id]?.s === 'bad').length;
    const text = '🧪 <b>Проверка</b>\n\n<b>Демо-режим</b> — бот с ненастоящим дневником: всё можно нажимать, твои данные не трогаются. '
      + `Сейчас: ${on ? '🟢 <b>включён</b>' : '⚪️ выключен'}.\n\n`
      + `📋 Что проверить (версия ${esc(CHECKS.ver)}): ${left ? `осталось ${left} из ${CHECKS.items.length}` : 'всё отмечено'}${bad ? ` · ❌ не работает: ${bad}` : ''}`;
    const rows = [[on ? btn(SANDBOX_EXIT, 'tst:off') : btn('▶️ Войти в демо', 'tst:on'), btn(`📋 Что проверить${left ? ` (${left})` : ''}`, 'tst:list')]];
    if (on) rows.push([btn('📝 Новая оценка', 'tst:mark'), btn('📅 Поменять расписание', 'tst:sched')], [btn('🔔 Сводка', 'tst:digest'), btn('♻️ Сбросить демо', 'tst:reset')]);
    const pin = await this.appUrl('pin', 'demo', '&d=1&s=1');
    const login = await this.appUrl('login', 'demo', '&d=1');
    if (pin && login) rows.push([{ text: '🔐 Окно PIN', web_app: { url: pin } }, { text: '🔑 Окно входа', web_app: { url: login } }]);
    return { text, markup: kb(rows) };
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

  itemScreen(id, res) {
    const i = CHECKS.items.findIndex(([x]) => x === id);
    const [, t, act] = CHECKS.items[i];
    const r = res[id];
    const text = `📋 <b>Пункт ${i + 1}</b>\n\n${esc(t)}\n\nСейчас: ${r ? `${ST[r.s]} ${r.s === 'ok' ? 'работает' : 'не работает'}` : '⬜ не проверено'}${r?.c ? `\n💬 <i>${esc(r.c)}</i>` : ''}`;
    const rows = [[btn('✅ Работает', `tst:ok:${id}`), btn('❌ Не работает', `tst:bad:${id}`)], [btn('💬 Комментарий', `tst:cm:${id}`)]];
    if (act && act !== 'demo') rows.push([btn('▶️ Показать в демо', `tst:${act}`)]);
    rows.push([btn('◀ Список', 'tst:list')]);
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
      + CHECKS.items.map(([id, t], i) => { const r = res[id]; return `| ${i + 1} | ${t.replace(/\|/g, '/')} | ${r ? (r.s === 'ok' ? '✅ работает' : '❌ не работает') : '⬜'} | ${(r?.c || '').replace(/\|/g, '/').replace(/\n/g, ' ')} | ${r ? when(r.at) : ''} |`; }).join('\n')
      + '\n';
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

  // Всё, что относится к /test, обрабатывает основной бот (даже когда включён демо-режим)
  async onTestUpdate(u) {
    const cq = u.callback_query;
    const msgId = cq?.message?.message_id;
    const saved = this.tg.rec;
    this.tg.rec = { chat: this.owner, ids: [] }; // эти сообщения уберёт «чистый чат»
    const show = async (sc) => {
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: sc.markup });
        if (r?.ok !== false) return;
      }
      await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup });
    };
    await this.loadEmoji();
    let toast = '';
    const wait = await this.s.get('tstwait');
    const txt = u.message?.text?.trim() || '';
    const act = cq ? cq.data.split(':')[1] : (txt === SANDBOX_EXIT ? 'off' : /^\/test/i.test(txt) ? 'menu' : wait ? 'comment' : 'menu');
    const arg = cq ? cq.data.split(':')[2] : '';
    try {
      if (u.message) await this.tg.deleteMany(this.owner, [u.message.message_id]).catch(() => {});
      if (act !== 'comment' && wait) await this.s.delete('tstwait');
      if (act === 'on') {
        await this.s.put('sandboxOn', true);
        await show(await this.testScreen());
        const st = await this.settings();
        await this.sandboxHook('enter', st.emojiTables === true ? 1 : Number(st.emojiTables) || 0);
      } else if (act === 'off') {
        await this.s.delete('sandboxOn');
        await this.sandboxHook('cleanup').catch(() => {});
        if (cq) await show(await this.testScreen());
        await this.sendKeyboard('↩️ Вышел из демо — снова твой бот.');
      } else if (['mark', 'sched', 'digest'].includes(act)) {
        if (!(await this.s.get('sandboxOn'))) toast = 'Сначала войди в демо';
        else await this.sandboxHook(act);
      } else if (act === 'reset') {
        await this.sandboxHook('cleanup').catch(() => {});
        await this.sandboxHook('reset');
        if (await this.s.get('sandboxOn')) {
          const st = await this.settings();
          await this.sandboxHook('enter', st.emojiTables === true ? 1 : Number(st.emojiTables) || 0);
        }
        toast = 'Демо сброшено';
      } else if (act === 'list') {
        await show(await this.checksScreen());
      } else if (act === 'i') {
        await show(this.itemScreen(arg, await this.checkRes()));
      } else if (act === 'ok' || act === 'bad') {
        const g = await this.setCheck(arg, { s: act });
        await show(this.itemScreen(arg, await this.checkRes()));
        if (act === 'bad') {
          await this.s.put('tstwait', { id: arg, msg: msgId });
          await this.tg.send(this.owner, '💬 Что не так? Напиши коротко (скрин пришли в чат со мной — сюда только текст).');
        }
        toast = g.ok ? 'Записал на GitHub' : `Сохранил, но на GitHub не записал: ${g.error}`;
      } else if (act === 'cm') {
        await this.s.put('tstwait', { id: arg, msg: msgId });
        await this.tg.send(this.owner, '💬 Напиши комментарий к этому пункту.');
      } else if (act === 'comment') {
        await this.s.delete('tstwait');
        const g = await this.setCheck(wait.id, { c: txt.slice(0, 500), ...((await this.checkRes())[wait.id]?.s ? {} : { s: 'bad' }) });
        await this.tg.send(this.owner, g.ok ? '✅ Комментарий записал на GitHub.' : `⚠️ Сохранил, но на GitHub не записал: ${esc(g.error)}`);
        const sc = this.itemScreen(wait.id, await this.checkRes());
        if (wait.msg) await this.tg.call('editMessageText', { chat_id: this.owner, message_id: wait.msg, text: sc.text, parse_mode: 'HTML', reply_markup: sc.markup }).catch(() => {});
      } else {
        await show(await this.testScreen());
      }
    } catch (e) {
      console.log('test error', e.stack || e);
      await this.tg.send(this.owner, `⚠️ Проверка: ${esc(String(e.message || e).slice(0, 200))}`);
    } finally {
      const ids = this.tg.rec.ids;
      this.tg.rec = saved;
      if (ids.length) await this.s.put('screens', [...((await this.s.get('screens')) || []), ...ids].slice(-60));
    }
    if (cq) await this.tg.call('answerCallbackQuery', { callback_query_id: cq.id, ...(toast ? { text: toast.slice(0, 190) } : {}) });
  },
};
