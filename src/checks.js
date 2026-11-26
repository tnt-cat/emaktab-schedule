// /test — только у владельца (остальным бот молчит): демо-режим с ненастоящим дневником,
// окна PIN и входа без сохранения, список «что проверить» после каждого обновления.
import { esc } from './render.js';
import { SANDBOX_EXIT } from './sandbox.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

// Что проверить в этой версии. Новая версия — новый ver: бот сам пришлёт список после обновления.
export const CHECKS = {
  ver: '27.11-b',
  items: [
    ['kb', 'Внизу «📆 Сегодня» → прежний экран дня: ◀ вчера · Сегодня · завтра ▶, без вкладок. «Дела» — без зелёного цвета.', 'demo'],
    ['study', '«📚 Учёба» → короткое меню: Слова, СОР/СОЧ, Книги, ИИ.', 'demo'],
    ['mark', 'Новая оценка приходит уведомлением (в демо — кнопка «📝 Новая оценка»).', 'mark'],
    ['sched', 'Изменение расписания приходит сообщением (в демо — «📅 Поменять расписание»).', 'sched'],
    ['digest', 'Сводка: домашка, СОР/СОЧ за 3 дня, слова на повторение (в демо — «🔔 Сводка»).', 'digest'],
    ['words', 'Слова: «слова: apple — яблоко; cat — кошка», потом ▶️ Учить — тест, написать, собери, 🔊 на слух.', 'demo'],
    ['ai', 'ИИ: «почему небо голубое?», «реши 2x+3=11» — отвечает без «вопрос:».', 'demo'],
    ['books', '⚙️ → 📚 Книги → «🔄 Обновить все книги». Когда обновятся: «п24 вопросы рус», «ответь на вопросы п24 рус».', null],
    ['mem', 'Пульт → 💾 Память открывается.', null],
    ['pult', 'Пульт: главный экран блоками (eMaktab, проверки, бот).', null],
    ['grant', 'Выдать доступ новому человеку → бот сразу спрашивает срок.', null],
    ['pin', 'Окно PIN и окно входа (кнопки ниже — ничего не сохраняют).', null],
  ],
};

export const testMethods = {
  async testScreen() {
    const on = !!(await this.s.get('sandboxOn'));
    const done = new Set((await this.s.get(`checks:${CHECKS.ver}`)) || []);
    const left = CHECKS.items.filter(([id]) => !done.has(id)).length;
    const text = `🧪 <b>Проверка</b>\n\n<b>Демо-режим</b> — бот с ненастоящим дневником: всё можно нажимать, твои данные не трогаются.`
      + ` Сейчас: ${on ? '🟢 <b>включён</b> — все твои сообщения идут в демо' : '⚪️ выключен'}.\n\n`
      + `📋 Что проверить в этой версии: ${left ? `осталось ${left} из ${CHECKS.items.length}` : 'всё проверено ✅'}`;
    const rows = [[on ? btn(SANDBOX_EXIT, 'tst:off') : btn('▶️ Войти в демо', 'tst:on'), btn(`📋 Что проверить${left ? ` (${left})` : ''}`, 'tst:list')]];
    if (on) rows.push([btn('📝 Новая оценка', 'tst:mark'), btn('📅 Поменять расписание', 'tst:sched')], [btn('🔔 Сводка', 'tst:digest'), btn('♻️ Сбросить демо', 'tst:reset')]);
    const pin = await this.appUrl('pin', 'demo', '&d=1&s=1');
    const login = await this.appUrl('login', 'demo', '&d=1');
    if (pin && login) rows.push([{ text: '🔐 Окно PIN', web_app: { url: pin } }, { text: '🔑 Окно входа', web_app: { url: login } }]);
    return { text, markup: kb(rows) };
  },

  async checksScreen() {
    const done = new Set((await this.s.get(`checks:${CHECKS.ver}`)) || []);
    const text = `📋 <b>Что проверить</b> (версия ${esc(CHECKS.ver)})\n\n`
      + CHECKS.items.map(([id, t], i) => `${done.has(id) ? '✅' : '⬜'} <b>${i + 1}.</b> ${esc(t)}`).join('\n\n')
      + '\n\nНажми номер, когда проверил. Нашёл ошибку — пришли скрин.';
    const nums = CHECKS.items.map(([id], i) => btn(`${done.has(id) ? '✅' : '⬜'} ${i + 1}`, `tst:c:${id}`));
    const rows = [];
    for (let i = 0; i < nums.length; i += 4) rows.push(nums.slice(i, i + 4));
    rows.push([btn('◀ Проверка', 'tst:menu')]);
    return { text, markup: kb(rows) };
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
    const show = async (sc) => {
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: sc.markup });
        if (r?.ok !== false) return;
      }
      await this.tg.send(this.owner, sc.text, { reply_markup: sc.markup });
    };
    await this.loadEmoji();
    let toast = '';
    const act = cq ? cq.data.split(':')[1] : (u.message?.text?.trim() === SANDBOX_EXIT ? 'off' : 'menu');
    const arg = cq ? cq.data.split(':')[2] : '';
    try {
      if (act === 'on') {
        await this.s.put('sandboxOn', true);
        await show(await this.testScreen());
        await this.sandboxHook('enter');
      } else if (act === 'off') {
        await this.s.delete('sandboxOn');
        if (cq) await show(await this.testScreen());
        await this.sendKeyboard('↩️ Вышел из демо — снова твой бот.');
      } else if (['mark', 'sched', 'digest'].includes(act)) {
        if (!(await this.s.get('sandboxOn'))) toast = 'Сначала войди в демо';
        else await this.sandboxHook(act);
      } else if (act === 'reset') {
        await this.sandboxHook('reset');
        if (await this.s.get('sandboxOn')) await this.sandboxHook('enter');
        toast = 'Демо сброшено';
      } else if (act === 'list') {
        await show(await this.checksScreen());
      } else if (act === 'c') {
        const key = `checks:${CHECKS.ver}`;
        const done = new Set((await this.s.get(key)) || []);
        if (done.has(arg)) done.delete(arg); else done.add(arg);
        await this.s.put(key, [...done]);
        await show(await this.checksScreen());
      } else {
        if (u.message) await this.tg.deleteMany(this.owner, [u.message.message_id]).catch(() => {});
        await show(await this.testScreen());
      }
    } catch (e) {
      console.log('test error', e.stack || e);
      await this.tg.send(this.owner, `⚠️ Демо: ${esc(String(e.message || e).slice(0, 200))}`);
    }
    if (cq) await this.tg.call('answerCallbackQuery', { callback_query_id: cq.id, ...(toast ? { text: toast } : {}) });
  },
};
