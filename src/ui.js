// Новые нижние кнопки «Сегодня · Учёба · Дела · Школа · Ещё» и подсказка в поле ввода.
// Сообщения — те же, что у старых кнопок. Старые кнопки — по переключателю в настройках.
import { todayISO } from './time.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

export const NEW_BTN = { today: '📆 Сегодня', study: '📚 Учёба', todo: '✅ Дела', school: '🏫 Школа', more: '⚙️ Ещё' };

export const uiMethods = {
  async uiMode() {
    return (await this.settings()).ui === 'old' ? 'old' : 'new';
  },

  // Нижние кнопки: новые (5 разделов) или старые; поле ввода — без подсказки
  newKeyboard() {
    return {
      keyboard: [
        [{ text: NEW_BTN.today }, { text: NEW_BTN.study }],
        [{ text: NEW_BTN.todo }, { text: NEW_BTN.school }],
        [{ text: NEW_BTN.more }],
      ],
      resize_keyboard: true,
      is_persistent: true,
    };
  },

  // Нажата одна из новых нижних кнопок → те же экраны, что и раньше (новые только кнопки внизу)
  async onNewButton(text) {
    const plain = (t) => t.replace(/^\S+\s/u, '').trim().toLowerCase();
    const hit = Object.entries(NEW_BTN).find(([, b]) => b === text || plain(b) === plain(text));
    if (!hit) return false;
    const rich = (sc) => this.tg.sendRich(this.owner, sc.html, sc.markup ? { reply_markup: sc.markup } : {});
    switch (hit[0]) {
      case 'today': await this.showDay(todayISO()); break;
      case 'todo': await rich(await this.hwListScreen()); break;
      case 'school':
        if (this.nosite) await this.reply('🏫 Дневник eMaktab у тебя не подключён.');
        else await rich({ html: await this.profileScreen(), markup: this.profileMarkup() });
        break;
      case 'study': { const sc = await this.studyScreen(); await this.reply(sc.text, sc.markup); break; }
      default: { const sc = await this.settingsMenu(); await this.reply(sc.text, sc.markup); }
    }
    return true;
  },

  // «Учёба»: слова и окно «Учёба с ИИ» (мини-приложения), книги, ИИ, контрольные — одним коротким меню
  async studyScreen() {
    const base = this.env.APP_URL || (await this.s.get('origin'));
    const app = (p, text) => (base ? [{ text, web_app: { url: `${base.replace(/\/$/, '')}/${p}` } }] : []);
    const rows = [[...app('words', '🔤 Слова'), ...(this.env.AI ? app('study', '🎓 Учёба с ИИ') : [])], [btn('📝 СОР / СОЧ', 'sr:')]];
    if (!this.lite) rows[1].push(btn('📚 Книги', 'sm:bk'), ...(this.env.AI ? [btn('🤖 ИИ', 'ai:')] : []));
    else if (this.env.AI) rows[1].push(btn('🤖 ИИ', 'ai:'));
    if (!rows[0].length) rows.shift();
    return { text: '📚 <b>Учёба</b>', markup: kb(rows) };
  },

  async onUiCallback(kind, a, b, msgId) {
    if (kind === 'lv') { // старые кнопки живого экрана в прошлых сообщениях
      if (a === 'study') { const sc = await this.studyScreen(); await this.reply(sc.text, sc.markup); return true; }
      if (a === 'todo') { const sc = await this.hwListScreen(); await this.tg.sendRich(this.owner, sc.html, { reply_markup: sc.markup }); return true; }
      await this.showDay(b || todayISO());
      return true;
    }
    if (kind === 'uim') { // переключатель «новые / старые кнопки»
      const st = await this.settings();
      const next = st.ui === 'old' ? 'new' : 'old';
      await this.s.put('settings', { ...st, ui: next });
      await this.sendKeyboard(next === 'new' ? '✅ Новые кнопки включены.' : '↩️ Вернул старые кнопки. Новые — в ⚙️ Настройках.');
      return true;
    }
    if (kind === 'wq') { // удалить свои данные — сначала спросить
      if (!this.wipeHook) return false;
      const markup = { inline_keyboard: [[{ text: '🗑 Да, удалить', callback_data: 'wy' }, { text: 'Отмена', callback_data: 'lv:today' }]] };
      const html = '<p><b>🗑 Удалить мои данные?</b></p><p>Сотрутся домашка, допы, проекты, напоминания, вход в eMaktab и настройки. '
        + 'Доступ к боту останется — можно начать заново через /start. Вернуть данные будет нельзя.</p>';
      if (msgId) { const r = await this.tg.editRich(this.owner, msgId, html, { reply_markup: markup }); if (r?.ok !== false) return true; }
      await this.tg.sendRich(this.owner, html, { reply_markup: markup });
      return true;
    }
    if (kind === 'wy') {
      if (!this.wipeHook) return false;
      if (msgId) await this.tg.deleteMany(this.owner, [msgId]).catch(() => {});
      await this.wipeHook();
      await this.tg.send(this.owner, '🧹 Готово — твои данные в боте стёрты. Доступ остался: нажми /start, чтобы начать заново.', { reply_markup: { remove_keyboard: true } });
      return true;
    }
    return false;
  },
};
