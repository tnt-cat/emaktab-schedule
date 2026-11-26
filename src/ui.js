// Новый интерфейс: нижние кнопки «Сегодня · Учёба · Дела · Школа · Ещё», живой экран с вкладками
// (вкладки меняют это же сообщение), подсказки в поле ввода. Старые кнопки — по переключателю в настройках.
import { esc, subjIc } from './render.js';
import { todayISO, localHM, addDays, mondayOf } from './time.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

export const NEW_BTN = { today: '📆 Сегодня', study: '📚 Учёба', todo: '✅ Дела', school: '🏫 Школа', more: '⚙️ Ещё' };
const TABS = [['today', '📆 Сегодня'], ['study', '📚 Учёба'], ['todo', '✅ Дела'], ['school', '🏫 Школа']];

export const uiMethods = {
  async uiMode() {
    return (await this.settings()).ui === 'old' ? 'old' : 'new';
  },

  // Нижние кнопки: новые (5 разделов) или старые; в поле ввода — подсказка, что можно написать
  newKeyboard() {
    return {
      keyboard: [
        [{ text: NEW_BTN.today }, { text: NEW_BTN.study }],
        [{ text: NEW_BTN.todo }, { text: NEW_BTN.school }],
        [{ text: NEW_BTN.more }],
      ],
      resize_keyboard: true,
      is_persistent: true,
      input_field_placeholder: this.lite ? 'Спроси: когда русский, слова' : 'Спроси: когда химия, найди клетка, стр 51 рус',
    };
  },

  // Нажата одна из новых нижних кнопок → живой экран на нужной вкладке (или настройки)
  async onNewButton(text) {
    const plain = (t) => t.replace(/^\S+\s/u, '').trim().toLowerCase();
    const hit = Object.entries(NEW_BTN).find(([, b]) => b === text || plain(b) === plain(text));
    if (!hit) return false;
    if (hit[0] === 'more') {
      const s = await this.settingsMenu();
      await this.reply(s.text, s.markup);
      return true;
    }
    const sc = await this.liveScreen(hit[0]);
    await this.tg.sendRich(this.owner, sc.html, { reply_markup: sc.markup });
    return true;
  },

  // Уроки на сегодня уже кончились? Тогда «Сегодня» показывает завтра
  async liveDay() {
    const today = todayISO();
    try {
      const { days } = await this.getWeek(mondayOf(today));
      const ls = (days[today]?.lessons || []).filter((l) => !l.canceled);
      const end = ls.length ? ls.map((l) => l.end).sort().at(-1) : '14:00';
      return localHM() >= end ? addDays(today, 1) : today;
    } catch {
      return today;
    }
  },

  async hwPendingCount() {
    try {
      const today = todayISO();
      const { days } = await this.getDays(today, addDays(today, 6));
      return (await this.homeworkItems(days, { from: today, to: addDays(today, 6) })).filter((x) => !x.done).length;
    } catch {
      return 0;
    }
  },

  tabsRow(active) {
    return TABS.filter(([k]) => !(this.nosite && k === 'school')).map(([k, t]) => btn(k === active ? `• ${t.replace(/^\S+\s/u, '')} •` : t, `lv:${k}`));
  },

  // Живой экран: одно сообщение, вкладки под ним меняют его же
  async liveScreen(tab = 'today', arg = '') {
    const tabs = this.tabsRow(tab);
    const n = (x) => (x ? ` · ${x}` : '');
    if (tab === 'today') {
      const iso = arg || (await this.liveDay());
      const today = todayISO();
      const s = await this.dayScreen(iso);
      const hw = await this.hwPendingCount();
      const words = this.wordsDue ? await this.wordsDue() : 0;
      const other = iso === today ? btn('➡️ Завтра', `lv:today:${addDays(today, 1)}`) : btn('📆 Сегодня', `lv:today:${today}`);
      return {
        html: (iso !== today && !arg ? '<p><i>Уроки на сегодня закончились — показываю завтра.</i></p>' : '') + s.html,
        markup: kb([tabs, [btn(`📖 Домашка${n(hw)}`, 'lv:todo'), btn(`🔤 Слова${n(words)}`, 'wd:'), other]]),
      };
    }
    if (tab === 'study') {
      const books = this.lite ? [] : (await this.books()).filter((b) => b.kind !== 'collection');
      const list = books.map((b) => `${(b.target?.type === 's' && subjIc(b.target.name)) || '📗'} ${esc(b.target?.name || b.name)}`).join('<br>');
      const tips = this.lite ? ['<code>когда русский</code> — ближайший урок']
        : ['<code>рус стр 51</code>, <code>инфа п18</code>, <code>рус п18 №5</code> — книги',
          '<code>найди клетка</code> — слово во всех книгах',
          '<code>кратко п24 био</code>, <code>вопрос: …</code> — ИИ по учебнику',
          '<code>когда химия</code> — ближайший урок'];
      const rows = [tabs];
      rows.push([btn('🔤 Слова', 'wd:'), ...(this.lite ? [] : [btn('🤖 ИИ', 'ai:'), btn('📚 Книги', 'sm:bk')])]);
      return {
        html: `<p><b>📚 Учёба</b></p>${books.length ? `<p>${list}</p>` : ''}<p><b>Что можно написать</b><br>${tips.join('<br>')}</p>`,
        markup: kb(rows),
      };
    }
    if (tab === 'todo') {
      const s = await this.hwListScreen();
      return {
        html: s.html,
        markup: kb([tabs, [btn('➕ Записать домашку', 'hn:'), btn('📝 СОР / СОЧ', 'sr:')],
          [btn('📂 Проекты', 'sm:pj'), btn('🎓 Допы', 'sm:dp'), btn('⏰ Напоминания', 'sm:rm')]]),
      };
    }
    if (tab === 'school') {
      if (this.nosite) return { html: '<p>🏫 Школа — это дневник eMaktab. Он у тебя не подключён.</p>', markup: kb([tabs]) };
      const html = await this.profileScreen();
      const prof = this.profileMarkup().inline_keyboard;
      return { html, markup: kb([tabs, ...prof, [btn('🗓 Неделя', `w:${this.currentMonday()}`)]]) };
    }
    return this.liveScreen('today');
  },

  async onUiCallback(kind, a, b, msgId) {
    if (kind === 'lv') {
      const sc = await this.liveScreen(a || 'today', b || '');
      if (msgId) {
        const r = await this.tg.editRich(this.owner, msgId, sc.html, { reply_markup: sc.markup });
        if (r?.ok !== false) return true;
      }
      await this.tg.sendRich(this.owner, sc.html, { reply_markup: sc.markup });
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
      const html = '<p><b>🗑 Удалить мои данные?</b></p><p>Сотрутся домашка, допы, проекты, напоминания, слова, вход в eMaktab и настройки. '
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
