// Логика бота: команды, кнопки, проверка изменений расписания.
import { Emaktab, NeedLogin, compactDiary } from './emaktab.js';
import { Telegram } from './telegram.js';
import { dayHtml, weekHtml, profileHtml } from './render.js';
import {
  todayISO, localHM, addDays, weekday, mondayOf, unixMidnight, parseDateQuery,
  stepSchoolDay, ddmm, WD_SHORT,
} from './time.js';

const HOUR = 3600 * 1000;
const WEEK_FRESH = 2 * HOUR;        // неделя в кэше считается свежей 2 часа
const LOGIN_PAUSE = 6 * HOUR;       // после неудачного входа не пытаемся 6 часов

const BTN = { today: '📅 Сегодня', tomorrow: '➡️ Завтра', week: '🗓 Неделя', profile: '👤 Профиль' };
const MAIN_KEYBOARD = {
  keyboard: [[{ text: BTN.today }, { text: BTN.tomorrow }], [{ text: BTN.week }, { text: BTN.profile }]],
  resize_keyboard: true,
  is_persistent: true,
};

const HELP = [
  '<b>Что я умею</b>',
  '',
  '📅 Расписание на любой день — кнопки внизу или напиши дату:',
  '<code>завтра</code>, <code>пятница</code>, <code>11.02</code>, <code>11 февраля</code>',
  '',
  '🔄 4 раза в день (00:00, 06:00, 12:00, 18:00) проверяю eMaktab и сообщаю, если расписание поменялось.',
  '',
  '/check — проверить прямо сейчас',
  '/retry — снова попробовать войти в eMaktab',
].join('\n');

export class AuthBlocked extends Error {}

export class BotLogic {
  constructor({ storage, env, fetchImpl }) {
    this.s = storage;
    this.env = env;
    this.owner = String(env.OWNER_ID);
    this.tg = new Telegram(env.BOT_TOKEN, { api: env.TG_API, fetchImpl });
    this.em = new Emaktab({
      storage,
      login: env.EMAKTAB_LOGIN,
      password: env.EMAKTAB_PASSWORD,
      loginUrl: env.EMAKTAB_LOGIN_URL,
      site: env.EMAKTAB_SITE,
      fetchImpl,
    });
  }

  // ---------- вход и данные eMaktab ----------

  async relogin({ force = false } = {}) {
    const auth = (await this.s.get('auth')) || { fails: 0 };
    if (!force && auth.pausedUntil && Date.now() < auth.pausedUntil) throw new AuthBlocked();
    const r = await this.em.doLogin();
    if (r.ok) {
      await this.s.put('auth', { fails: 0 });
      if (auth.notified) await this.tg.send(this.owner, '✅ Снова получилось войти в eMaktab.');
      return { recovered: !!auth.notified };
    }
    const next = { fails: auth.fails + 1, pausedUntil: Date.now() + LOGIN_PAUSE, notified: true, reason: r.reason };
    await this.s.put('auth', next);
    if (!auth.notified || force) {
      const why = r.reason === 'captcha'
        ? 'eMaktab просит капчу.'
        : r.reason === 'wrong' ? 'Логин или пароль не подошли.' : 'Не нашёл форму входа.';
      await this.tg.send(this.owner,
        `⚠️ Не могу войти в eMaktab. ${why}\n\nЗайди на сайт сам с телефона (если есть капча — пройди её), `
        + 'потом нажми /retry. Пока что показываю сохранённые данные.');
    }
    throw new AuthBlocked();
  }

  // Выполнить запрос к eMaktab; при необходимости один раз войти.
  async withSession(fn) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof NeedLogin)) throw e;
    }
    await this.relogin();
    return fn();
  }

  async context({ force = false } = {}) {
    let ctx = await this.s.get('ctx');
    if (!ctx || force || Date.now() - ctx.at > 24 * HOUR) {
      ctx = { ...(await this.withSession(() => this.em.context())), at: Date.now() };
      await this.s.put('ctx', ctx);
    }
    return ctx;
  }

  // Загружает дни [from..to] одним запросом и кладёт недели в кэш.
  async fetchRange(from, to) {
    const ctx = await this.context();
    const json = await this.withSession(() => this.em.api('/api/v2/marks/diary', {
      personId: ctx.personId,
      schoolId: ctx.schoolId,
      startDate: String(unixMidnight(from)),
      finishDate: String(unixMidnight(addDays(to, 1))),
    }));
    const days = compactDiary(json);
    for (let mon = mondayOf(from); mon <= to; mon = addDays(mon, 7)) {
      const week = {};
      for (let i = 0; i < 7; i++) {
        const iso = addDays(mon, i);
        if (days[iso]) week[iso] = days[iso];
      }
      await this.s.put(`week:${mon}`, { at: Date.now(), days: week });
    }
    return days;
  }

  // Неделя из кэша или с сайта. Возвращает { days, stale }.
  async getWeek(monday) {
    const cached = await this.s.get(`week:${monday}`);
    if (cached && Date.now() - cached.at < WEEK_FRESH) return { days: cached.days, stale: false };
    try {
      await this.fetchRange(monday, addDays(monday, 6));
      return { days: (await this.s.get(`week:${monday}`)).days, stale: false };
    } catch (e) {
      if (cached && (e instanceof AuthBlocked || e instanceof NeedLogin)) return { days: cached.days, stale: true };
      throw e;
    }
  }

  async dayStatus(iso, weekDays) {
    const day = weekDays[iso];
    if (day && day.lessons.length) return { status: 'ok', day };
    if (weekday(iso) === 6) return { status: 'sunday' };
    const ctx = await this.s.get('ctx');
    if (ctx?.holidays?.includes(iso)) return { status: 'holiday' };
    return { status: Object.keys(weekDays).length ? 'free' : 'nodata' };
  }

  // ---------- экраны ----------

  dayKeyboard(iso, { withOld } = {}) {
    const prev = stepSchoolDay(iso, -1), next = stepSchoolDay(iso, 1);
    const rows = [];
    if (withOld) rows.push([{ text: '🕓 Посмотреть старое', callback_data: `old:${iso}` }]);
    rows.push([
      { text: `◀ ${WD_SHORT[weekday(prev)]} ${ddmm(prev)}`, callback_data: `d:${prev}` },
      { text: 'Сегодня', callback_data: `d:${todayISO()}` },
      { text: `${WD_SHORT[weekday(next)]} ${ddmm(next)} ▶`, callback_data: `d:${next}` },
    ]);
    rows.push([{ text: '🗓 Вся неделя', callback_data: `w:${mondayOf(iso)}` }]);
    return { inline_keyboard: rows };
  }

  weekKeyboard(monday) {
    return {
      inline_keyboard: [[
        { text: '◀ Пред.', callback_data: `w:${addDays(monday, -7)}` },
        { text: 'Эта неделя', callback_data: `w:${this.currentMonday()}` },
        { text: 'След. ▶', callback_data: `w:${addDays(monday, 7)}` },
      ]],
    };
  }

  currentMonday() {
    const t = todayISO();
    return weekday(t) === 6 ? addDays(mondayOf(t), 7) : mondayOf(t);
  }

  async dayScreen(iso) {
    const { days, stale } = await this.getWeek(mondayOf(iso));
    const st = await this.dayStatus(iso, days);
    const note = stale ? '⚠️ eMaktab сейчас недоступен — показываю сохранённое' : undefined;
    return { html: dayHtml(iso, st, { note }), markup: this.dayKeyboard(iso) };
  }

  async weekScreen(monday) {
    const { days, stale } = await this.getWeek(monday);
    const list = [];
    for (let i = 0; i < 6; i++) list.push(await this.dayStatus(addDays(monday, i), days));
    const note = stale ? '⚠️ eMaktab сейчас недоступен — показываю сохранённое' : undefined;
    return { html: weekHtml(monday, list, { note }), markup: this.weekKeyboard(monday) };
  }

  async profileScreen() {
    const ctx = await this.context();
    const last = await this.s.get('lastCheck');
    return { html: profileHtml(ctx, { lastCheck: last }) };
  }

  // ---------- проверка изменений ----------

  async check({ notify = true } = {}) {
    const today = todayISO();
    const mon = mondayOf(today);
    const end = addDays(mon, 13);
    const days = await this.fetchRange(mon, end);
    let changed = 0;
    for (let iso = today; iso <= end; iso = addDays(iso, 1)) {
      const wkMon = mondayOf(iso);
      const weekHasData = Object.keys(days).some((d) => d >= wkMon && d <= addDays(wkMon, 6));
      if (!weekHasData) continue; // расписание недели ещё не опубликовано
      const day = days[iso] || { lessons: [] };
      const sig = JSON.stringify(day.lessons.map((l) => [l.n, l.subjId, l.canceled]));
      const prev = await this.s.get(`snap:${iso}`);
      await this.s.put(`snap:${iso}`, { sig, day });
      if (!prev || prev.sig === sig) continue;
      changed++;
      await this.s.put(`old:${iso}`, prev.day);
      if (notify) {
        const st = await this.dayStatus(iso, days);
        await this.tg.sendRich(this.owner,
          dayHtml(iso, st, { banner: '🔄 <b>Расписание обновилось</b>' }),
          { reply_markup: this.dayKeyboard(iso, { withOld: true }) });
      }
    }
    // чистим старые снимки
    const old = await this.s.list({ prefix: 'snap:' });
    for (const key of old.keys()) if (key.slice(5) < addDays(today, -7)) await this.s.delete(key);
    await this.s.put('lastCheck', `${ddmm(today)} в ${localHM()}`);
    return changed;
  }

  async cron() {
    try {
      await this.check();
    } catch (e) {
      if (!(e instanceof AuthBlocked)) console.log('cron error', e.stack || e);
    }
  }

  // ---------- Telegram ----------

  async handleUpdate(u) {
    const chatId = String(u.message?.chat?.id ?? u.callback_query?.message?.chat?.id ?? '');
    if (!chatId) return;
    if (chatId !== this.owner) {
      if (u.message) await this.tg.send(chatId, 'Это личный бот 🙂');
      return;
    }
    try {
      if (u.callback_query) await this.onCallback(u.callback_query);
      else if (u.message?.text) await this.onText(u.message.text.trim());
    } catch (e) {
      if (u.callback_query) await this.tg.call('answerCallbackQuery', { callback_query_id: u.callback_query.id });
      if (e instanceof AuthBlocked) {
        await this.tg.send(this.owner, '⚠️ eMaktab сейчас недоступен, а сохранённых данных на эту дату нет. Нажми /retry позже.');
      } else {
        console.log('update error', e.stack || e);
        await this.tg.send(this.owner, `⚠️ Ошибка: ${String(e.message || e).slice(0, 300)}`);
      }
    }
  }

  async showDay(iso) {
    const { html, markup } = await this.dayScreen(iso);
    await this.tg.sendRich(this.owner, html, { reply_markup: markup });
  }

  async onText(text) {
    const cmd = text.split(/[\s@]/)[0].toLowerCase();
    const today = todayISO();
    if (cmd === '/start') {
      await this.tg.send(this.owner, `Привет! 👋\n\n${HELP}`, { reply_markup: MAIN_KEYBOARD });
      return;
    }
    if (cmd === '/help') return void await this.tg.send(this.owner, HELP, { reply_markup: MAIN_KEYBOARD });
    if (cmd === '/today' || text === BTN.today) return this.showDay(today);
    if (cmd === '/tomorrow' || text === BTN.tomorrow) return this.showDay(addDays(today, 1));
    if (cmd === '/week' || text === BTN.week) {
      const { html, markup } = await this.weekScreen(this.currentMonday());
      return void await this.tg.sendRich(this.owner, html, { reply_markup: markup });
    }
    if (cmd === '/profile' || text === BTN.profile) {
      const { html } = await this.profileScreen();
      return void await this.tg.sendRich(this.owner, html);
    }
    if (cmd === '/check') {
      const n = await this.check();
      await this.tg.send(this.owner, n ? `Проверил: изменений — ${n} (сообщения выше).` : '✅ Проверил: расписание не изменилось.');
      return;
    }
    if (cmd === '/retry') {
      let r;
      try {
        r = await this.relogin({ force: true });
      } catch (e) {
        if (e instanceof AuthBlocked) return; // сообщение о проблеме уже отправлено
        throw e;
      }
      if (!r.recovered) await this.tg.send(this.owner, '✅ Вход в eMaktab работает.');
      return;
    }
    const iso = parseDateQuery(text, today);
    if (iso) return this.showDay(iso);
    await this.tg.send(this.owner, `Не понял 🤔\n\n${HELP}`, { reply_markup: MAIN_KEYBOARD });
  }

  async onCallback(q) {
    const [kind, arg] = (q.data || '').split(':');
    const msgId = q.message?.message_id;
    if (kind === 'd') {
      const { html, markup } = await this.dayScreen(arg);
      await this.tg.editRich(this.owner, msgId, html, { reply_markup: markup });
    } else if (kind === 'w') {
      const { html, markup } = await this.weekScreen(arg);
      await this.tg.editRich(this.owner, msgId, html, { reply_markup: markup });
    } else if (kind === 'old') {
      const day = await this.s.get(`old:${arg}`);
      const st = day && day.lessons.length ? { status: 'ok', day } : { status: 'free' };
      await this.tg.sendRich(this.owner, dayHtml(arg, st, { banner: '🕓 <b>Старое расписание</b> (до обновления)' }));
    }
    await this.tg.call('answerCallbackQuery', { callback_query_id: q.id });
  }

  // ---------- первичная настройка ----------

  async setup(origin, secret) {
    const hook = await this.tg.call('setWebhook', {
      url: `${origin}/tg`,
      secret_token: secret,
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
    });
    const cmds = await this.tg.call('setMyCommands', {
      commands: [
        { command: 'today', description: 'Расписание на сегодня' },
        { command: 'tomorrow', description: 'Расписание на завтра' },
        { command: 'week', description: 'Расписание на неделю' },
        { command: 'profile', description: 'Профиль' },
        { command: 'check', description: 'Проверить изменения сейчас' },
        { command: 'retry', description: 'Снова войти в eMaktab' },
        { command: 'help', description: 'Что умеет бот' },
      ],
    });
    // первый снимок расписания — без уведомлений
    let first = 'skipped';
    try {
      if (!(await this.s.get('lastCheck'))) { await this.check({ notify: false }); first = 'ok'; }
    } catch (e) {
      first = String(e.message || e);
    }
    return { webhook: hook.ok, commands: cmds.ok, firstCheck: first };
  }
}
