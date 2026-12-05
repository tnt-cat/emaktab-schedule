// Логика бота: команды, кнопки, расписание, домашка, профиль, проверка изменений.
import { Emaktab, NeedLogin, compactDiary, compactQuarter, isPrimary, isHiddenSubject, dropHiddenDays } from './emaktab.js';
import { Telegram } from './telegram.js';
import { decorateMarkup, withTableMode } from './emoji.js';
import { taskMethods } from './tasks.js';
import { gradeMethods } from './grades.js';
import { bookMethods } from '../books/books.js';
import { findMethods } from '../books/find.js';
import { reviewMethods } from '../books/review.js';
import { searchMethods } from './search.js';
import { wordMethods } from './words.js';
import { studyMethods } from './study.js';
import { uiMethods, NEW_BTN } from './ui.js';
import { adminMethods } from './admin.js';
import { aiMethods } from './ai.js';
import { examMethods } from './exams.js';
import { testMethods } from './checks.js';
import { sandboxMethods, SANDBOX_EXIT } from './sandbox.js';
import {
  dayHtml, weekHtml, profileHtml, hwListHtml, hwItemHtml, esc, subjName, DIFF, DIFF_NAME, IMP,
  subjIc, subjLabel,
} from './render.js';
import {
  todayISO, localHM, addDays, weekday, mondayOf, unixMidnight, parseDateQuery,
  stepSchoolDay, ddmm, shortHuman, WD_SHORT, WEEKDAYS,
} from './time.js';

const HOUR = 3600 * 1000;
const WEEK_FRESH = 2 * HOUR;        // неделя в кэше считается свежей 2 часа
const LOGIN_PAUSE = 6 * HOUR;       // после капчи не пытаемся 6 часов
const LOGIN_PAUSE_SOFT = HOUR;      // после другой ошибки — час

const BTN = {
  today: '📆 Сегодня', tomorrow: '➡️ Завтра', week: '🗓 Неделя',
  hw: '📖 Домашка', profile: '🏫 Профиль', settings: '⚙️ Настройки', study: '📚 Учёба',
};
const MAIN_KEYBOARD = {
  keyboard: [
    [{ text: BTN.today }, { text: BTN.week }],
    [{ text: BTN.profile }],
    [{ text: BTN.hw }, { text: BTN.settings }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

const HELP = [
  '<b>Что я умею</b>',
  '',
  '📅 Расписание на любой день — кнопки внизу или напиши дату:',
  '<code>завтра</code>, <code>пятница</code>, <code>11.02</code>, <code>11 февраля</code>',
  '',
  '📖 Домашка — список заданий по важности, фильтр по сложности, своя запись с фото.',
  '👤 Профиль — четверть, пропуски, все оценки и итог за год.',
  '⚙️ Настройки — домашка с сайта по предметам, проекты, допы, хобби, напоминания, книги.',
  '✍️ <code>домашка русский стр 57</code> — запишу на следующий урок.',
  '🔎 <code>когда русский</code> — ближайшие уроки по предмету, допы и хобби.',
  '🔎 <code>найди клетка</code> — поиск слова в книгах.',
  '📝 <code>хим соч 20.12</code> — напомню о СОР/СОЧ (из дневника нахожу сам).',
  '🤖 ИИ: <code>ии почему небо голубое?</code>, <code>кратко п24 рус</code>, <code>ии сделай домашку по русскому</code>; чат с ИИ — в окне «🎓 Учёба» (📚 Учёба).',
  '',
  '🎤 Можно голосовым — пойму как текст (кнопки голосом не нажимаются).',
  '🔔 Через час после уроков присылаю одну сводку напоминаний, в ней — кнопки «записать домашку».',
].join('\n');

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

export class AuthBlocked extends Error {}

export class BotLogic {
  constructor({ storage, env, fetchImpl, scheduler, sister, creds, seal, claim, wipe, ai, sandbox }) {
    this.sandboxHook = sandbox || null; // демо-режим /test (только у основного бота)
    this.sandbox = env.SANDBOX === '1'; // это сам демо-бот
    this.aiHook = ai || null;       // общий лимит ИИ (считает основной бот)
    this.claimHook = claim || null; // один дневник — один человек (проверяет основной бот)
    this.wipeHook = wipe || null;   // стереть свои данные
    this.credsHook = creds || null; // сохранить логин/пароль eMaktab пользователя (шифрует объект бота)
    this.seal = seal || null;       // шифрование временных данных (логин между шагами)
    this.s = storage;
    this.scheduler = scheduler;
    this.env = env;
    this.lite = env.LITE === '1';      // бот пользователя с доступом: без книг и без пульта
    this.nosite = env.NOSITE === '1';  // режим «без сайта»: своя домашка, допы, напоминания
    this.users = sister || null;       // (id) → бот пользователя (только у основного)
    this.http = fetchImpl || ((...a) => fetch(...a));
    this.owner = String(env.OWNER_ID);
    this.tg = new Telegram(env.BOT_TOKEN, { api: env.TG_API, fetchImpl });
    this.tg.prepare = () => this.loadEmoji();
    if (!this.lite) this.tg.packFor = this.owner; // владелец: плагин emoji_1000 (exteraGram) — у пользователей как было
    this.tg.onKeyboard = (chat, id) => this.keepKeyboard(chat, id);
    // демо: запоминаем все свои сообщения — при выходе из демо они удаляются
    if (this.sandbox) this.tg.onSent = async (ids) => this.s.put('demo:sent', [...((await this.s.get('demo:sent')) || []), ...ids].slice(-400));
    this.em = new Emaktab({
      storage,
      login: env.EMAKTAB_LOGIN,
      password: env.EMAKTAB_PASSWORD,
      loginUrl: env.EMAKTAB_LOGIN_URL,
      site: env.EMAKTAB_SITE,
      fetchImpl,
    });
  }

  // ======================= eMaktab =======================

  // Вход в eMaktab. Одновременно идёт только один вход: если проверка оценок и расписания
  // сработали в одну минуту, второй ждёт первый, а не сбрасывает ему cookies.
  relogin(opts = {}) {
    if (!this._login) this._login = this._relogin(opts).finally(() => { this._login = null; });
    return this._login;
  }

  async _relogin({ force = false } = {}) {
    const auth = (await this.s.get('auth')) || { fails: 0 };
    // ждём ответ на капчу — сами не входим вообще (ни по крону, ни после обновления): только /retry или цифры с картинки
    if (!force && (auth.reason === 'captcha' || (await this.s.get('captcha')))) throw new AuthBlocked();
    if (!force && auth.pausedUntil && Date.now() < auth.pausedUntil) throw new AuthBlocked();
    // сначала без пароля — вдруг сайт ещё помнит бота
    if (await this.em.softLogin().catch(() => false)) {
      await this.s.put('auth', { fails: 0, lastOk: Date.now(), logins: auth.logins, soft: (auth.soft || 0) + 1 });
      if (auth.notified) await this.tg.send(this.owner, '✅ Снова получилось войти в eMaktab.');
      return { recovered: !!auth.notified };
    }
    // пароль не сохранён (вход «без запоминания»): сессия сайта закончилась — просим войти снова
    if (this.env.COOKIES_ONLY === '1') {
      await this.s.put('auth', { ...auth, reason: 'expired', failedAt: Date.now(), notified: true, pausedUntil: Date.now() + 365 * 24 * HOUR });
      if (!auth.notified || force) {
        await this.reply('🔑 Сайт eMaktab завершил сессию, а пароль я не сохранял. Войди снова — пока показываю сохранённые данные.');
        await this.askCreds();
      }
      throw new AuthBlocked();
    }
    let r = await this.em.doLogin();
    // «не тот пароль» бывает случайным сбоем сайта — пробуем ещё раз через пару секунд
    if (!r.ok && r.reason === 'wrong') {
      await new Promise((ok) => setTimeout(ok, 3000));
      r = await this.em.doLogin();
    }
    const day = todayISO();
    const logins = auth.logins?.day === day ? auth.logins.n + 1 : 1;
    if (r.ok) {
      await this.s.put('auth', { fails: 0, lastOk: Date.now(), logins: { day, n: logins } });
      await this.logEv('вход в eMaktab с паролем');
      if (auth.notified) await this.tg.send(this.owner, '✅ Снова получилось войти в eMaktab.');
      return { recovered: !!auth.notified };
    }
    const pause = r.reason === 'captcha' ? LOGIN_PAUSE : LOGIN_PAUSE_SOFT;
    await this.s.put('auth', {
      ...auth, fails: (auth.fails || 0) + 1, pausedUntil: Date.now() + pause, notified: true,
      reason: r.reason, detail: r.detail || null, failedAt: Date.now(), logins: { day, n: logins },
    });
    await this.logErr('вход в eMaktab', { message: `${r.reason}${r.detail?.text ? `: ${r.detail.text}` : ''}` });
    // капча: присылаем картинку, цифры вводишь ты — и бот входит
    let capErr = '';
    if (r.reason === 'captcha') {
      if (!r.captcha) capErr = 'на странице не нашёл картинку капчи';
      else {
        const res = await this.askCaptcha(r.captcha);
        if (res === true) throw new AuthBlocked();
        capErr = res;
      }
      await this.s.put('auth', { ...(await this.s.get('auth')), capErr });
      // не вышло — присылаем всю страницу входа, чтобы разобраться
      if (r.captcha?.html) {
        await this.tg.sendFileBytes(this.owner, new TextEncoder().encode(r.captcha.html), 'login.html',
          'Страница входа eMaktab, как её видит бот.');
      }
    }
    if (!auth.notified || force) {
      const why = r.reason === 'captcha' ? 'eMaktab просит капчу.'
        : r.reason === 'wrong' ? 'Сайт не пустил с логином и паролем (2 попытки).' : 'Не нашёл форму входа.';
      const site = (r.detail?.text ? `\nСайт пишет: «${r.detail.text}»` : '')
        + (capErr ? `\nКартинку капчи прислать не смог: ${capErr}.` : '');
      const next = r.reason === 'captcha' ? 'Пока капча не решена, сам входить не буду — чтобы сайт не злился. '
        : `Сам попробую снова через ${pause === HOUR ? 'час' : '6 часов'}. `;
      await this.tg.send(this.owner,
        `⚠️ Не могу войти в eMaktab. ${why}${site}\n\n${next}Или нажми /retry. Пока показываю сохранённые данные.`);
    }
    throw new AuthBlocked();
  }

  // Присылает картинку капчи. true — прислал, иначе текст ошибки.
  async askCaptcha(captcha, note = '') {
    let img;
    try {
      img = await this.em.captchaImage(captcha.image);
    } catch (e) {
      return e.message;
    }
    await this.s.put('captcha', { form: captcha.form, at: Date.now() });
    const r = await this.tg.sendPhotoBytes(this.owner, img,
      `${note}🔐 eMaktab просит капчу. Напиши цифры с картинки — и я войду.`,
      { reply_markup: kb([[btn('🔄 Другая картинка', 'cap')]]) });
    return r.ok ? true : `Telegram: ${r.description || 'ошибка'}`;
  }

  // Ответ на капчу
  async solveCaptcha(answer) {
    const cap = await this.s.get('captcha');
    if (!cap) return false;
    const r = await this.em.submitLogin(cap.form, answer.replace(/\s+/g, ''));
    if (r.ok) {
      await this.s.delete('captcha');
      const auth = (await this.s.get('auth')) || {};
      const day = todayISO();
      await this.s.put('auth', { fails: 0, lastOk: Date.now(), logins: { day, n: auth.logins?.day === day ? auth.logins.n : 1 } });
      await this.reply('✅ Вошёл в eMaktab. Обновляю данные…');
      await this.check().catch(() => {});
      return true;
    }
    await this.s.delete('captcha');
    if (r.captcha && (await this.askCaptcha(r.captcha, r.reason === 'captcha' ? '❌ Не те цифры, вот новая картинка.\n' : '')) === true) return true;
    await this.reply(`⚠️ Не получилось войти${r.detail?.text ? `: «${esc(r.detail.text)}»` : ''}. Нажми /retry.`);
    return true;
  }

  async newCaptcha() {
    await this.s.delete('captcha');
    const r = await this.em.doLogin();
    if (r.ok) {
      const auth = (await this.s.get('auth')) || {};
      await this.s.put('auth', { fails: 0, lastOk: Date.now(), logins: auth.logins });
      return void await this.reply('✅ Капча не понадобилась — вошёл в eMaktab.');
    }
    const res = r.captcha ? await this.askCaptcha(r.captcha) : 'нет капчи на странице';
    if (res !== true) await this.reply(`Не получилось взять новую картинку (${esc(res)}). Нажми /retry.`);
  }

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
      let fresh = null;
      try {
        fresh = { ...(await this.withSession(() => this.em.context())), at: Date.now() };
      } catch (e) {
        if (!ctx) throw e;
      }
      if (fresh) {
        // один дневник — один человек: чужой (например, твой) логин в чужом боте не пройдёт
        if (this.claimHook && fresh.personId && fresh.personId !== ctx?.personId) {
          const r = await this.claimHook(String(fresh.personId)).catch(() => ({ ok: true }));
          if (!r?.ok) {
            await this.diaryTaken();
            throw new AuthBlocked();
          }
        }
        ctx = fresh;
        await this.s.put('ctx', ctx);
      }
    }
    return ctx;
  }

  // Этот дневник уже подключён у другого человека: выходим с сайта и забываем логин
  async diaryTaken() {
    await this.s.delete('jar');
    await this.s.delete('ctx');
    await this.s.put('auth', { fails: 0, reason: 'taken', pausedUntil: Date.now() + 365 * 24 * HOUR, notified: true });
    if (this.credsHook) await this.credsHook(null, null, false).catch(() => {});
    await this.reply('⛔ Этот дневник eMaktab уже подключён в боте у другого человека — подключить его второй раз нельзя. '
      + 'Если это твой дневник и логин знает кто-то ещё — смени пароль на eMaktab.');
  }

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
        if (iso >= from && iso <= to && days[iso]) week[iso] = days[iso];
      }
      // неделя целиком — сохраняем как есть; только кусок недели (проверка оценок берёт «2 недели до сегодня») —
      // дописываем эти дни в сохранённую неделю, остальные дни не трогаем (раньше пропадало «завтра»)
      if (from <= mon && addDays(mon, 6) <= to) await this.s.put(`week:${mon}`, { at: Date.now(), days: week });
      else {
        const old = await this.s.get(`week:${mon}`);
        if (old) await this.s.put(`week:${mon}`, { at: old.at, days: { ...old.days, ...week } });
      }
    }
    return days;
  }

  async getWeek(monday) {
    if (this.nosite) return { days: {}, stale: false };
    const cached = await this.s.get(`week:${monday}`);
    if (cached && Date.now() - cached.at < WEEK_FRESH) return { days: dropHiddenDays(cached.days), stale: false };
    try {
      await this.fetchRange(monday, addDays(monday, 6));
      return { days: dropHiddenDays((await this.s.get(`week:${monday}`)).days), stale: false };
    } catch (e) {
      if (cached && (e instanceof AuthBlocked || e instanceof NeedLogin)) return { days: dropHiddenDays(cached.days), stale: true };
      throw e;
    }
  }

  // Дни нескольких недель подряд одним объектом.
  async getDays(from, to) {
    const all = {};
    let stale = false;
    for (let mon = mondayOf(from); mon <= to; mon = addDays(mon, 7)) {
      const w = await this.getWeek(mon);
      Object.assign(all, w.days);
      stale ||= w.stale;
    }
    return { days: all, stale };
  }

  async fetchQuarter(ctx, periodId) {
    const get = () => this.withSession(() => this.em.api(
      `/api/v2/marks/school/${ctx.schoolId}/person/${ctx.personId}`,
      { groupId: ctx.groupId, periodId },
    ));
    // сайт иногда отвечает пустотой (была ошибка «Cannot read properties of null») — ещё раз, потом понятная ошибка
    let json = await get();
    if (!json) json = await get();
    if (!json) throw new Error('eMaktab не прислал оценки этой четверти — попробуй через минуту');
    return compactQuarter(json, { five: isPrimary(ctx.className) });
  }

  // Сырые ответы сайта (оценки за все четверти и дневник за 2 недели) — чтобы разобраться с форматом
  async rawDump() {
    const ctx = await this.context();
    const raw = await this.withSession(() => this.em.rawContext()).catch(() => null);
    const out = {
      className: ctx.className, studyYear: ctx.studyYear, periods: ctx.periods, quarters: {},
      groupHistory: (raw?.schoolMemberships || []).map((m) => ({ schoolId: m.schoolId, groupHistory: m.groupHistory })),
    };
    const cur = await this.currentNumber();
    for (const p of ctx.periods) {
      if (p.number > cur) continue;
      out.quarters[p.number] = await this.withSession(() => this.em.api(
        `/api/v2/marks/school/${ctx.schoolId}/person/${ctx.personId}`, { groupId: ctx.groupId, periodId: p.id }));
    }
    const today = todayISO();
    out.diary = await this.withSession(() => this.em.api('/api/v2/marks/diary', {
      personId: ctx.personId, schoolId: ctx.schoolId,
      startDate: String(unixMidnight(addDays(today, -14))), finishDate: String(unixMidnight(addDays(today, 1))),
    }));
    return JSON.stringify(out, null, 1);
  }

  async quarter() {
    return this.quarterByNumber(await this.currentNumber());
  }

  async dayStatus(iso, weekDays) {
    const day = weekDays[iso];
    if (day && day.lessons.length) return { status: 'ok', day };
    if (weekday(iso) === 6) return { status: 'sunday' };
    const ctx = await this.s.get('ctx');
    if (ctx?.holidays?.includes(iso)) return { status: 'holiday' };
    const mon = mondayOf(iso);
    const weekHas = Object.keys(weekDays).some((d) => d >= mon && d <= addDays(mon, 6));
    return { status: weekHas ? 'free' : 'nodata' };
  }

  // ======================= домашка =======================

  async settings() {
    return (await this.s.get('settings')) || { siteHwOff: [] };
  }

  siteItem(l, iso, meta = {}) {
    return {
      key: `s${l.id}`, own: false, subj: l.subj, subjId: l.subjId, date: iso, n: l.n, text: l.hw,
      diff: meta.diff || 2, imp: meta.imp || 1, done: meta.done ?? l.hwDone, photos: meta.photos || [],
    };
  }

  // Все задания на даты из days (+ свои задания) с пометками сложности/важности.
  async homeworkItems(days, { from, to } = {}) {
    const off = new Set((await this.settings()).siteHwOff);
    const items = [];
    for (const [iso, day] of Object.entries(days)) {
      if ((from && iso < from) || (to && iso > to)) continue;
      for (const l of day.lessons) {
        if (!l.hw || off.has(l.subjId) || !l.id) continue;
        const meta = (await this.s.get(`hwmeta:${l.id}`)) || {};
        if (!meta.hidden) items.push(this.siteItem(l, iso, meta));
      }
    }
    for (const h of (await this.s.list({ prefix: 'myhw:' })).values()) {
      if ((from && h.date < from) || (to && h.date > to)) continue;
      items.push({ ...h, key: `m${h.id}`, own: true });
    }
    return items;
  }

  sortHw(items) {
    return items.sort((a, b) => (a.done - b.done) || (b.imp - a.imp) || a.date.localeCompare(b.date) || (a.n - b.n));
  }

  // Запоминаем, на какой дате урок с этим id (callback_data не вмещает всё).
  async indexHw(items) {
    const index = (await this.s.get('hwindex')) || {};
    let changed = false;
    for (const it of items) {
      const id = it.key.slice(1);
      if (!it.own && index[id]?.date !== it.date) { index[id] = { date: it.date }; changed = true; }
    }
    if (changed) await this.s.put('hwindex', index);
  }

  async getHwItem(key) {
    if (key.startsWith('m')) {
      const h = await this.s.get(`myhw:${key.slice(1)}`);
      return h ? { ...h, key, own: true } : null;
    }
    const id = key.slice(1);
    const ref = ((await this.s.get('hwindex')) || {})[id];
    if (!ref) return null;
    const { days } = await this.getWeek(mondayOf(ref.date));
    const l = days[ref.date]?.lessons.find((x) => x.id === id);
    if (!l) return null;
    return this.siteItem(l, ref.date, (await this.s.get(`hwmeta:${id}`)) || {});
  }

  async updateHw(key, patch) {
    const id = key.slice(1);
    if (key.startsWith('m')) {
      const h = await this.s.get(`myhw:${id}`);
      if (h) await this.s.put(`myhw:${id}`, { ...h, ...patch });
    } else {
      const meta = (await this.s.get(`hwmeta:${id}`)) || {};
      await this.s.put(`hwmeta:${id}`, { ...meta, ...patch });
    }
  }

  hwItemKeyboard(it, back = 'hl:a:') {
    const d = (v) => btn(`${it.diff === v ? '• ' : ''}${DIFF[v]} ${DIFF_NAME[v]}`, `hf:${it.key}:${v}`);
    const i = (v) => btn(`${it.imp === v ? '• ' : ''}${IMP[v]}`, `hp:${it.key}:${v}`);
    const photoRow = [btn('📎 Добавить фото', `ha:${it.key}`)];
    if (it.photos?.length) photoRow.unshift(btn(`📷 Фото (${it.photos.length})`, `hs:${it.key}`));
    const top = [btn(it.done ? '↩️ Не сделано' : '✅ Сделано', `hd:${it.key}`)];
    if (!it.done) top.unshift(btn(it.started ? '📖 Страницы' : '▶️ Начать', `hg:${it.key}`));
    return kb([
      top,
      [d(1), d(2), d(3)],
      [i(1), i(2), i(3), i(4)],
      photoRow,
      it.own ? [btn('✏️ Изменить', `he:${it.key}`), btn('🗑 Удалить', `hx:${it.key}`)] : [btn('🙈 Скрыть', `hx:${it.key}`)],
      [btn('◀ К списку', back)],
    ]);
  }

  async hwListScreen(filter = 'a', date = '') {
    const today = todayISO();
    const from = date || today, to = date || addDays(today, 13);
    const { days, stale } = await this.getDays(from, to);
    // в списке — только своя домашка; домашка с сайта видна в расписании дня и в напоминаниях
    let items = (await this.homeworkItems(days, { from, to })).filter((i) => i.own);
    const diffs = new Set(items.filter((i) => !i.done).map((i) => i.diff));
    if (filter !== 'a') items = items.filter((i) => String(i.diff) === filter);
    this.sortHw(items);
    const shown = items.slice(0, 15);
    const title = date ? `📖 Моя домашка на ${shortHuman(date)}` : '📖 Моя домашка';
    let html = hwListHtml(shown, { title, empty: date ? 'На этот день своих заданий нет. Нажми «➕ Записать домашку».' : 'Своих заданий нет. Нажми «➕ Записать домашку» или просто пришли фото задания.' });
    if (items.length > shown.length) html += `<p><i>…и ещё ${items.length - shown.length}</i></p>`;
    if (stale) html += '<p><i>⚠️ eMaktab сейчас недоступен — показываю сохранённое</i></p>';
    const rows = [];
    const filters = [['a', 'Все'], ...[1, 2, 3].filter((v) => diffs.has(v)).map((v) => [String(v), `${DIFF[v]} ${DIFF_NAME[v]}`])];
    if (filters.length > 2) rows.push(filters.map(([f, t]) => btn(filter === f ? `• ${t}` : t, `hl:${f}:${date}`)));
    shown.forEach((it, idx) => rows.push([btn(
      `${idx + 1}. ${it.done ? '✅ ' : ''}${subjName(it.subj)} · ${WD_SHORT[weekday(it.date)]} ${ddmm(it.date)}`,
      `hi:${it.key}:${filter}:${date}`,
    )]));
    rows.push([btn('➕ Записать домашку', `hn:${date}`)]);
    return { html, markup: kb(rows) };
  }

  // Выбор урока для своей домашки: по дню или по предмету.
  async addHwStart(date) {
    if (date) {
      const { days } = await this.getWeek(mondayOf(date));
      const st = await this.dayStatus(date, days);
      if (st.status !== 'ok') return { text: `В ${shortHuman(date)} уроков нет.`, markup: null };
      const rows = st.day.lessons.filter((l) => !l.canceled).map((l) => [btn(`${subjIc(l.subj) ? `${subjIc(l.subj)} ` : ''}${l.n}. ${subjName(l.subj)}`, `hw:${date}:${l.n}`)]);
      for (const b of await this.dopButtons(date)) rows.push([b]);
      rows.push([btn('✖️ Отмена', 'hc')]);
      return { text: `✍️ На какой урок (${shortHuman(date)})?`, markup: kb(rows) };
    }
    const today = todayISO();
    const { days } = await this.getDays(today, addDays(today, 13));
    const subjects = new Map();
    for (const iso of Object.keys(days).sort()) {
      for (const l of days[iso].lessons) if (!subjects.has(l.subjId)) subjects.set(l.subjId, l.subj);
    }
    const list = [...subjects].sort((a, b) => a[1].localeCompare(b[1], 'ru'));
    const rows = [];
    for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2).map(([id, name]) => btn(subjLabel(name), `hj:${id}`)));
    const dops = await this.dopButtons();
    for (let i = 0; i < dops.length; i += 2) rows.push(dops.slice(i, i + 2));
    if (this.nosite || !list.length) rows.push([btn('📝 Своё задание (без предмета)', 'hfree')]);
    rows.push([btn('✖️ Отмена', 'hc')]);
    return { text: dops.length ? '✍️ Куда записать: предмет или допы?' : '✍️ По какому предмету домашка?', markup: kb(rows) };
  }

  async addHwPickLesson(subjId) {
    const today = todayISO();
    const { days } = await this.getDays(today, addDays(today, 13));
    const next = [];
    for (const iso of Object.keys(days).sort()) {
      if (iso <= today) continue;
      for (const l of days[iso].lessons) if (l.subjId === subjId && !l.canceled) next.push({ iso, l });
    }
    if (!next.length) return { text: 'Ближайших уроков по этому предмету не нашёл.', markup: null };
    const rows = next.slice(0, 4).map(({ iso, l }, i) => [btn(`${i === 0 ? '⭐ ' : ''}${shortHuman(iso)}, ${l.n}-й урок`, `hw:${iso}:${l.n}`)]);
    rows.push([btn('✖️ Отмена', 'hc')]);
    return { text: `✍️ <b>${esc(next[0].l.subj)}</b> — на какой урок? (⭐ — следующий)`, markup: kb(rows) };
  }

  async addHwAskText(date, n) {
    const { days } = await this.getWeek(mondayOf(date));
    const l = days[date]?.lessons.find((x) => x.n === Number(n));
    if (!l) return { text: 'Не нашёл этот урок 🤔', markup: null };
    const prev = await this.s.get('state');
    const lesson = { date, n: l.n, subj: l.subj, subjId: l.subjId };
    if (prev?.step === 'hw_newphotos') {
      // фото уже есть: если была подпись — сразу записываем, иначе спрашиваем название
      if (prev.caption) {
        await this.createOwnHw({ ...lesson, group: prev.group }, prev.caption, prev.photos);
        return { text: `✍️ <b>${esc(subjName(l.subj))}</b>, ${shortHuman(date)} — 📷 ${prev.photos.length}` };
      }
      await this.s.put('state', { step: 'hw_text', ...lesson, photos: prev.photos, group: prev.group });
      return {
        text: `✍️ <b>${esc(subjName(l.subj))}</b>, ${shortHuman(date)} — 📷 ${prev.photos.length}\n\nНапиши, что это за задание, или нажми «Без текста».`,
        markup: kb([[btn('📷 Без текста', 'hb'), btn('✖️ Отмена', 'hc')]]),
      };
    }
    await this.s.put('state', { step: 'hw_text', ...lesson });
    return {
      text: `✍️ <b>${esc(subjName(l.subj))}</b>, ${shortHuman(date)}\n\nНапиши задание одним сообщением. Можно прислать фото — с подписью или без.`,
      markup: kb([[btn('✖️ Отмена', 'hc')]]),
    };
  }

  async createOwnHw(state, text, photos = [], where = '') {
    const id = Date.now().toString(36);
    await this.s.put(`myhw:${id}`, {
      id, subj: state.subj, subjId: state.subjId, date: state.date, n: state.n,
      text, diff: 2, imp: 1, done: false, photos, created: Date.now(),
    });
    await this.s.put('state', { step: 'hw_diff', key: `m${id}`, group: state.group || null });
    await this.reply(`${where ? `${where}\n` : ''}Записал ✅\n\n<b>Какая сложность?</b>`,
      kb([[1, 2, 3].map((v) => btn(`${DIFF[v]} ${DIFF_NAME[v]}`, `nf:m${id}:${v}`))]));
  }

  // ======================= экраны =======================

  dayKeyboard(iso, { withOld } = {}) {
    const prev = stepSchoolDay(iso, -1), next = stepSchoolDay(iso, 1);
    const rows = [];
    if (withOld) rows.push([btn('🕓 Посмотреть старое', `old:${iso}`)]);
    rows.push([
      btn(`◀ ${WEEKDAYS[weekday(prev)]}`, `d:${prev}`),
      btn('📆 Сегодня', `d:${todayISO()}`),
      btn(`${WEEKDAYS[weekday(next)]} ▶`, `d:${next}`),
    ]);
    rows.push([btn('📖 Домашка дня', `hl:a:${iso}`), btn('➕ Записать', `hn:${iso}`)]);
    rows.push([btn('🗓 Вся неделя', `w:${mondayOf(iso)}`), btn('📊 Отчёт', `rp:${iso}`)]);
    return kb(rows);
  }

  weekKeyboard(monday) {
    return kb([
      [
        btn('◀ Пред.', `w:${addDays(monday, -7)}`),
        btn('📆 Эта неделя', `w:${this.currentMonday()}`),
        btn('След. ▶', `w:${addDays(monday, 7)}`),
      ],
      [btn('➕ Записать домашку', 'hn:')],
    ]);
  }

  currentMonday() {
    const t = todayISO();
    return weekday(t) === 6 ? addDays(mondayOf(t), 7) : mondayOf(t);
  }

  async dayScreen(iso, opts = {}) {
    const { days, stale } = await this.getWeek(mondayOf(iso));
    const st = await this.dayStatus(iso, days);
    const homework = (await this.homeworkItems(days, { from: iso, to: iso }))
      .sort((a, b) => (a.done - b.done) || (a.n - b.n));
    await this.indexHw(homework);
    const note = stale ? '⚠️ eMaktab сейчас недоступен — показываю сохранённое' : undefined;
    const dops = await this.dopsForDay(iso);
    const hobbies = await this.hobbiesForDay(iso);
    return { html: dayHtml(iso, st, { note, homework, dops, hobbies, banner: opts.banner }), markup: this.dayKeyboard(iso, opts) };
  }

  async weekScreen(monday) {
    const { days, stale } = await this.getWeek(monday);
    const list = [];
    for (let i = 0; i < 6; i++) list.push(await this.dayStatus(addDays(monday, i), days));
    const note = stale ? '⚠️ eMaktab сейчас недоступен — показываю сохранённое' : undefined;
    return { html: weekHtml(monday, list, { note }), markup: this.weekKeyboard(monday) };
  }

  profileMarkup() {
    return kb([[btn('📝 Оценки', 'gl:'), btn('📅 Итог за год', 'gy')], [btn('📥 Скачать оценки (Excel)', 'xp')]]);
  }

  async profileScreen({ tableMode = null } = {}) {
    if (this.nosite) return '<p>👤 Профиль берётся из дневника eMaktab — в режиме «без сайта» его нет.</p>';
    const ctx = await this.context();
    let q = null;
    try {
      q = await this.quarter();
    } catch (e) {
      if (!(e instanceof AuthBlocked)) throw e;
    }
    const period = (ctx.periods || []).find((p) => p.isDefault);
    const lastCheck = await this.s.get('lastCheck');
    const render = () => profileHtml(ctx, q, { periodName: period?.name, today: todayISO(), lastCheck });
    if (tableMode == null) return render();
    await this.loadEmoji();
    return withTableMode(tableMode, render);
  }

  async settingsScreen() {
    const q = await this.quarter();
    const off = new Set((await this.settings()).siteHwOff);
    const subj = q.subjects.map((s) => [s.id, s.name]).sort((a, b) => a[1].localeCompare(b[1], 'ru'));
    const rows = [];
    for (let i = 0; i < subj.length; i += 2) {
      rows.push(subj.slice(i, i + 2).map(([id, name]) => btn(`${off.has(id) ? '❌' : '✅'} ${subjName(name)}`, `st:${id}`)));
    }
    rows.push([btn('◀ Настройки', 'sm:')]);
    const text = '⚙️ <b>Домашка с сайта</b>\n\nНажми на предмет, чтобы включить ✅ или выключить ❌ его домашку из eMaktab. '
      + 'Твоя собственная домашка ✍️ показывается всегда.';
    return { text, markup: kb(rows) };
  }

  // ======================= проверка изменений =======================

  async check({ notify = true } = {}) {
    const today = todayISO();
    const mon = mondayOf(today);
    const end = addDays(mon, 13);
    const days = await this.fetchRange(mon, end);
    let changed = 0;
    for (let iso = today; iso <= end; iso = addDays(iso, 1)) {
      const wkMon = mondayOf(iso);
      const weekHasData = Object.keys(days).some((d) => d >= wkMon && d <= addDays(wkMon, 6));
      if (!weekHasData) continue;
      const day = days[iso] || { lessons: [] };
      const sigOf = (lessons) => JSON.stringify(lessons.filter((l) => !isHiddenSubject(l.subj)).map((l) => [l.n, l.subjId, l.canceled]));
      const sig = sigOf(day.lessons);
      const prev = await this.s.get(`snap:${iso}`);
      await this.s.put(`snap:${iso}`, { sig, day });
      // сравниваем без скрытых предметов: старый снимок мог быть с Факультативом — это не изменение расписания
      if (!prev || sigOf(prev.day?.lessons || []) === sig) continue;
      changed++;
      await this.s.put(`old:${iso}`, prev.day);
      if (notify) {
        const { html, markup } = await this.dayScreen(iso, { withOld: true, banner: '🔄 <b>Расписание обновилось</b>' });
        await this.tg.sendRich(this.owner, html, { reply_markup: markup });
      }
    }
    await this.cleanup(today);
    await this.s.put('lastCheck', `${ddmm(today)} в ${localHM()}`);
    try {
      await this.checkGrades({ notify });
    } catch (e) {
      if (!(e instanceof AuthBlocked)) console.log('grades error', e.stack || e);
    }
    if (changed && notify) await this.logEv(`расписание изменилось (${changed} дн.)`);
    return changed;
  }

  async cleanup(today) {
    const weekAgo = addDays(today, -7), monthAgo = addDays(today, -30);
    for (const prefix of ['snap:', 'old:']) {
      for (const key of (await this.s.list({ prefix })).keys()) {
        if (key.slice(prefix.length) < weekAgo) await this.s.delete(key);
      }
    }
    for (const [key, h] of await this.s.list({ prefix: 'myhw:' })) {
      if (h.date < monthAgo) await this.s.delete(key);
    }
    const index = (await this.s.get('hwindex')) || {};
    let dirty = false;
    for (const [id, ref] of Object.entries(index)) {
      if (ref.date < monthAgo) { delete index[id]; await this.s.delete(`hwmeta:${id}`); dirty = true; }
    }
    if (dirty) await this.s.put('hwindex', index);
    for (const [key, p] of await this.s.list({ prefix: 'proj:' })) if (p.deadline < monthAgo) await this.s.delete(key);
    for (const [key, r] of await this.s.list({ prefix: 'rem:' })) if (r.date < monthAgo) await this.s.delete(key);
  }

  // частая проверка только оценок (и подстраховка будильника сводки)
  // Проверка оценок: по частоте из настроек (15/30/60 мин), не в каникулы и не без сайта
  async gradesCron(minute = null) {
    const st = await this.settings();
    const every = st.gradesEvery || (this.lite ? 60 : 15);
    const m = minute ?? Math.round(((Date.now() / 60000) % 60) / 15) * 15 % 60;
    if (!this.nosite && !(await this.vacation()) && m % every === 0) {
      try {
        await this.checkGrades();
        await this.s.put('lastGradesCheck', Date.now());
      } catch (e) {
        if (!(e instanceof AuthBlocked)) { console.log('grades cron error', e.stack || e); await this.logErr('проверка оценок', e); }
      }
    }
    const at = await this.s.get('digestAt');
    if (!at || Date.now() >= at) await this.onAlarm();
    await this.recoverBookJobs().catch((e) => console.log('books recover', e.stack || e));
  }

  async cron() {
    if (!this.nosite && !(await this.vacation())) {
      try {
        await this.check();
      } catch (e) {
        if (!(e instanceof AuthBlocked)) { console.log('cron error', e.stack || e); await this.logErr('проверка расписания', e); }
      }
    }
    await this.onAlarm();
  }

  // ---- каникулы, журналы, счётчик запросов ----
  async vacation() {
    const until = (await this.settings()).vacationUntil;
    return !!until && todayISO() <= until;
  }

  async logErr(where, e) {
    const list = (await this.s.get('log:err')) || [];
    list.unshift({ at: Date.now(), where, msg: String(e?.message || e).slice(0, 200) });
    await this.s.put('log:err', list.slice(0, 30));
  }

  async logEv(text) {
    const list = (await this.s.get('log:ev')) || [];
    list.unshift({ at: Date.now(), text: String(text).slice(0, 200) });
    await this.s.put('log:ev', list.slice(0, 40));
  }

  // Запросы к боту за день (бесплатный лимит Cloudflare — 100 000 в день): кто сколько потратил
  async countReq(source) {
    const day = todayISO();
    const key = `stats:${day.slice(0, 7)}`;
    const st = (await this.s.get(key)) || {};
    const d = st[day] || (st[day] = { total: 0, src: {} });
    d.total++;
    d.src[source] = (d.src[source] || 0) + 1;
    await this.s.put(key, st);
  }

  // ======================= Telegram =======================

  async handleUpdate(u) {
    if (u.my_chat_member) {
      // каналы — для страниц книг; группа — только как место для картинок из книг (книжная часть сама решает)
      if (['channel', 'group', 'supergroup'].includes(u.my_chat_member.chat?.type)) await this.onChannelMember(u.my_chat_member);
      return;
    }
    const chatId = String(u.message?.chat?.id ?? u.callback_query?.message?.chat?.id ?? '');
    if (!chatId) return;
    // группа для картинок из книг: бот там только пишет, на сообщения в группе не отвечает
    if (['group', 'supergroup'].includes(u.message?.chat?.type || u.callback_query?.message?.chat?.type)) return;
    if (this.users) {
      // основной бот: счётчик запросов, пульт, пользователи с доступом, чужие
      await this.countReq(chatId === this.owner ? 'owner' : `u:${chatId}`);
      if (await this.isAdminUpdate(u, chatId)) return this.onAdmin(u, chatId);
      // любая кнопка или команда не из пульта — пульт закрывается
      await this.closePanelIfOpen(chatId);
      if (chatId === this.owner && await this.maintCheck(u, chatId)) return;
      if (chatId !== this.owner) {
        const users = (await this.s.get('users')) || {};
        if (users[chatId] && await this.maintCheck(u, chatId)) return;
        if (users[chatId]) return void await this.users(chatId, users[chatId]).userUpdate(u);
        await this.onStranger(u, chatId);
        return;
      }
    } else if (chatId !== this.owner) {
      if (u.message) await this.tg.send(chatId, 'Это личный бот 🙂');
      return;
    }
    // голосовое → текст (дальше как будто это написали). Кнопок голос не нажимает.
    this.voiceHeard = null;
    if (u.message?.voice && !u.message.text) {
      const t = await this.voiceText(u.message);
      if (!t) return;
      u.message.text = t;
      u.message.fromVoice = true;
    }
    // /test и демо-режим: всё, что про проверку, — основной бот; остальное в демо уходит демо-боту
    if (this.users && this.sandboxHook) {
      const t = u.message?.text?.trim() || '';
      if (/^\/test(@\w+)?$/i.test(t) || u.callback_query?.data?.startsWith('tst:') || t === SANDBOX_EXIT) return this.onTestUpdate(u);
      const tw = u.message?.text && (await this.s.get('tstwait'));
      if (tw && tw.more && Date.now() > tw.more) await this.s.delete('tstwait'); // 15 с после комментария прошли — дальше обычные сообщения
      else if (tw) return this.onTestUpdate(u); // коммент к проверке (или его продолжение)
      if (await this.s.get('sandboxOn')) {
        if (u.message?.text) { // «чистый чат» и для сообщений основного бота
          const prev = (await this.s.get('screens')) || [];
          if (prev.length) { await this.tg.deleteMany(this.owner, prev); await this.s.put('screens', []); }
        }
        return void await this.sandboxHook('update', u);
      }
    }
    // «чистый чат»: новая команда убирает прошлые ответы бота и само сообщение с командой.
    // Уведомления (оценки, сводка, изменения расписания), фото и страницы книг не трогаем.
    const clean = (await this.settings()).cleanChat !== false;
    if (clean) {
      if (u.message?.text) {
        const prev = (await this.s.get('screens')) || [];
        if (prev.length) await this.tg.deleteMany(this.owner, prev);
        await this.s.put('screens', []);
      }
      this.tg.rec = { chat: this.owner, ids: [] };
    }
    this.keepMsg = false; // вопрос к ИИ остаётся в чате (сообщение с командой убираем после ответа)
    this.replyTo = u.message?.reply_to_message?.message_id || null;
    try {
      await this.loadEmoji();
      if (u.callback_query) await this.onCallback(u.callback_query);
      else if (u.message?.photo) await this.onPhoto(u.message);
      else if (u.message?.document) await this.onDocument(u.message);
      else if (u.message?.text) { this.msgId = u.message.message_id; this.voiceHeard = u.message.fromVoice ? u.message.text : null; await this.withHourglass(() => this.onText(u.message.text.trim())); }
    } catch (e) {
      if (u.callback_query) await this.tg.call('answerCallbackQuery', { callback_query_id: u.callback_query.id });
      if (e instanceof AuthBlocked) {
        await this.tg.send(this.owner, '⚠️ eMaktab сейчас недоступен, а сохранённых данных нет. Нажми /retry позже.');
      } else {
        console.log('update error', e.stack || e);
        await this.logErr('сообщение', e);
        await this.tg.send(this.owner, `⚠️ Ошибка: ${esc(String(e.message || e).slice(0, 300))}`);
      }
    } finally {
      if (clean && u.message?.text && !this.keepMsg) await this.tg.deleteMany(this.owner, [u.message.message_id]).catch(() => {});
      if (clean && this.tg.rec) {
        const ids = this.tg.rec.ids;
        this.tg.rec = null;
        if (ids.length) await this.s.put('screens', [...((await this.s.get('screens')) || []), ...ids].slice(-60));
      }
    }
  }

  reply(text, markup) {
    return this.tg.send(this.owner, text, markup ? { reply_markup: markup } : {});
  }

  async showDay(iso) {
    const { html, markup } = await this.dayScreen(iso);
    await this.tg.sendRich(this.owner, html, { reply_markup: markup });
  }

  async onPhoto(m) {
    const MAX = 4;
    const photo = m.photo.at(-1).file_id;
    const caption = (m.caption || '').trim();
    const group = m.media_group_id || null;
    let state = await this.s.get('state');
    if (state?.step === 'coll_add' && await this.onCollectionPhoto(m, state)) return;
    // ожидание «ещё фото» к готовому заданию живёт 10 минут, потом фото — это новая домашка
    if (state?.step === 'hw_photo' && state.at && Date.now() - state.at > 10 * 60 * 1000) state = null;
    const sameAlbum = group && state?.group === group;
    // фото без выбранного предмета: новое фото с подписью (или спустя 10 минут) — это уже новая домашка,
    // старые неразобранные фото не смешиваем с ней
    if (state?.step === 'hw_newphotos' && !sameAlbum && (caption || !state.at || Date.now() - state.at > 10 * 60 * 1000)) state = null;
    const full = () => this.reply(`Можно прикрепить до ${MAX} фото — лишние не сохранил.`);
    const noText = kb([[btn('📷 Без текста', 'hb'), btn('✖️ Отмена', 'hc')]]);

    // фото к уже записанному заданию (во время выбора сложности/важности или после «📎 Добавить фото»)
    if (['hw_diff', 'hw_imp', 'hw_photo'].includes(state?.step)) {
      const it = await this.getHwItem(state.key);
      if (!it) return;
      if ((it.photos || []).length >= MAX) return void (sameAlbum ? null : await full());
      const photos = [...(it.photos || []), photo];
      await this.updateHw(state.key, { photos });
      if (!sameAlbum) {
        await this.s.put('state', { ...state, group, at: Date.now() });
        if (state.step === 'hw_photo') {
          await this.reply(`📷 Фото добавлено (${photos.length} из ${MAX}). Пришли ещё или нажми «Готово».`,
            kb([[btn('✅ Готово', `hi:${state.key}:a:`)]]));
        }
      }
      return;
    }
    // копим фото, пока не выбран предмет / не написан текст
    if (['hw_newphotos', 'hw_text', 'dp_task'].includes(state?.step)) {
      const have = state.photos || [];
      if (have.length >= MAX) return void (sameAlbum ? null : await full());
      const photos = [...have, photo];
      const next = { ...state, photos, group: group || state.group, caption: state.caption || caption, at: Date.now() };
      // подпись = текст задания: если урок уже выбран — сразу записываем
      if (caption && state.step === 'hw_text') return this.createOwnHw({ ...state, group }, caption, photos);
      if (caption && state.step === 'dp_task') return this.saveDopTask(state.id, caption, photos);
      await this.s.put('state', next);
      if (!sameAlbum) {
        if (state.step === 'hw_newphotos') await this.reply(`📷 Добавил (${photos.length} из ${MAX}). Выбери, куда записать, выше 👆`);
        else await this.reply(`📷 Добавил (${photos.length} из ${MAX}). Пришли ещё, напиши задание или нажми «Без текста».`, noText);
      }
      return;
    }
    // просто прислали фото — начинаем новую домашку
    await this.s.put('state', { step: 'hw_newphotos', photos: [photo], caption, group, at: Date.now() });
    const s = await this.addHwStart('');
    await this.reply(`📷 Получил фото. ${s.text.replace('✍️ ', '')}`, s.markup);
  }

  // нижняя кнопка или команда (а не ответ на вопрос пульта)
  isMenuText(raw) {
    const t = String(raw || '').trim();
    if (!t) return false;
    if (t.startsWith('/')) return true;
    const plain = (x) => x.replace(/^\S+\s/u, '');
    return [...Object.values(BTN), ...Object.values(NEW_BTN)].some((b) => b === t || plain(b) === t || plain(b) === plain(t));
  }

  // Нижние кнопки: новые или старые (переключатель в настройках)
  async keyboard() {
    const k = (await this.uiMode()) === 'old' ? MAIN_KEYBOARD : this.newKeyboard();
    if (!this.sandbox) return k;
    return { ...k, keyboard: [...k.keyboard, [{ text: SANDBOX_EXIT }]] };
  }

  // Прислать нижние кнопки (это сообщение остаётся в чате, прошлое такое — удаляется)
  async sendKeyboard(text) {
    return this.reply(text, await this.keyboard());
  }

  async onText(raw) {
    const voice = !!this.voiceHeard; // голосом кнопки не нажимаются: «сегодня» голосом — это просто текст
    // нижние кнопки могут прийти без эмодзи (иконка стоит отдельно) — приводим к виду из BTN
    const plain = (t) => t.replace(/^\S+\s/u, '');
    const text = voice ? raw : Object.values(BTN).find((b) => b === raw || plain(b) === raw || plain(b) === plain(raw)) || raw;
    const cmd = voice ? '' : text.split(/[\s@]/)[0].toLowerCase();
    if (cmd === '/test') return; // проверка — только у владельца (её ловит основной бот), остальным молчим
    const isMenu = !voice && (text.startsWith('/') || this.isMenuText(raw));
    let state = await this.s.get('state');
    if (state && isMenu) await this.s.delete('state');
    // новые нижние кнопки → живой экран на нужной вкладке
    if (!voice && !text.startsWith('/') && (await this.uiMode()) === 'new' && (await this.onNewButton(raw))) return;
    // ждём цифры с капчи (10 минут)
    if (!isMenu && /^[\d\s]{3,10}$/.test(text)) {
      const cap = await this.s.get('captcha');
      if (cap && Date.now() - cap.at < 10 * 60 * 1000 && await this.solveCaptcha(text)) return;
    }
    if (!isMenu && this.replyTo && (await this.bookWrongReply(text))) return; // «не то» свайпом на ответ по книге
    if (!isMenu && this.replyTo && (await this.aiFollowText(text))) return; // ответ на сообщение ИИ
    if (state?.step === 'ai_chat') { await this.s.delete('state'); state = null; } // чата в боте больше нет (он в окне «Учёба»)
    if (state?.step === 'bk_icon' && !isMenu) return this.onIconName(state, text);
    if (state?.step === 'bk_year' && !isMenu) return this.onBookYear(state, text);
    if (state?.step === 'bk_part' && !isMenu) return this.onBookPart(state, text);
    if (state?.step === 'bk_name' && !isMenu) return this.onBookName(state, text);
    if (state?.step === 'bk_wrong' && !isMenu) return this.onBookWrongComment(state, text);
    if (state?.step === 'hw_edit' && !isMenu) {
      await this.s.delete('state');
      const it = await this.getHwItem(state.key);
      if (!it?.own) return void await this.reply('Задание не найдено.');
      await this.updateHw(state.key, { text: text.slice(0, 500) });
      return void await this.tg.sendRich(this.owner, hwItemHtml({ ...it, text }), { reply_markup: this.hwItemKeyboard({ ...it, text }) });
    }
    if (state?.step === 'cred_login' && !isMenu) return this.onCredLogin(text);
    if (state?.step === 'cred_pass' && !isMenu) return this.onCredPass(text);
    if (state?.step === 'coll_name' && !isMenu) return this.onCollectionName(text);
    if (state?.step === 'hw_text' && !isMenu) return this.createOwnHw(state, text, state.photos || []);
    if (state?.step === 'dp_task' && !isMenu) return this.saveDopTask(state.id, text, state.photos || []);
    if (state?.step === 'hw_newphotos' && !isMenu) {
      await this.s.put('state', { ...state, caption: text });
      return void await this.reply('Записал текст. Теперь выбери предмет выше 👆');
    }
    if (state && !isMenu && /^(pj|dp|rm)_/.test(state.step) && await this.onTaskText(state, text)) return;
    if (state?.step === 'sr_add' && !isMenu) return void await this.onExamText(text, { fromState: true });

    const today = todayISO();
    const rich = (html, markup) => this.tg.sendRich(this.owner, html, markup ? { reply_markup: markup } : {});
    if (cmd === '/start') return void await this.sendKeyboard(`Привет! 👋\n\n${this.help()}`);
    if (cmd === '/help') return void await this.reply(this.help());
    if (cmd === '/today' || text === BTN.today) return this.showDay(today);
    if (cmd === '/tomorrow' || text === BTN.tomorrow) return this.showDay(addDays(today, 1));
    if (cmd === '/week' || text === BTN.week) {
      const s = await this.weekScreen(this.currentMonday());
      return void await rich(s.html, s.markup);
    }
    if (cmd === '/homework' || text === BTN.hw) {
      const s = await this.hwListScreen();
      return void await rich(s.html, s.markup);
    }
    if (cmd === '/profile' || text === BTN.profile) {
      return void await rich(await this.profileScreen(), this.profileMarkup());
    }
    if (text === BTN.study) { // старая кнопка «Учёба» (была в старых кнопках 05.12, теперь «Учёба» — в ⚙️ Настройках)
      const sc = await this.studyScreen();
      return void await this.reply(sc.text, sc.markup);
    }
    if (cmd === '/grades') {
      const s = await this.gradesList('');
      return void await rich(s.html, s.markup);
    }
    if (cmd === '/settings' || text === BTN.settings) {
      const s = await this.settingsMenu();
      return void await this.reply(s.text, s.markup);
    }
    if (cmd === '/digest') return void await this.sendDigest();
    if (cmd === '/status') {
      const fmt = (ms) => (ms ? new Date(ms + 5 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : '—');
      const auth = (await this.s.get('auth')) || {};
      const lines = [
        '<b>Состояние бота</b>',
        `Следующая сводка: ${fmt(await this.s.get('digestAt'))}`,
        `Последняя сводка: ${(await this.s.get('digestAutoSent')) || '—'}`,
        `Проверка eMaktab: ${(await this.s.get('lastCheck')) || '—'}`,
        `Вход в eMaktab: ${auth.pausedUntil && Date.now() < auth.pausedUntil ? `⚠️ пауза до ${fmt(auth.pausedUntil)}` : 'ок'}`,
        `Последний удачный вход: ${fmt(auth.lastOk)}`,
        `Входов с паролем сегодня: ${auth.logins?.day === todayISO() ? auth.logins.n : 0}, без пароля всего: ${auth.soft || 0}`,
      ];
      if (auth.failedAt) {
        const d = auth.detail || {};
        lines.push(`Последняя ошибка: ${fmt(auth.failedAt)} — ${auth.reason}`
          + `${d.status ? ` (код ${d.status}, ${esc(d.path || '')})` : ''}${d.text ? `\nСайт: «${esc(d.text)}»` : ''}`
          + `${auth.capErr ? `\nКапча: ${esc(auth.capErr)}` : ''}`);
      }
      return void await this.reply(lines.join('\n'));
    }
    if (cmd === '/emojitest') return void await this.emojiTest();
    if (cmd === '/check') {
      const n = await this.check();
      return void await this.reply(n ? `Проверил: изменений — ${n} (сообщения выше).` : '✅ Проверил: расписание не изменилось.');
    }
    if (cmd === '/retry') {
      let r;
      try {
        r = await this.relogin({ force: true });
      } catch (e) {
        if (e instanceof AuthBlocked) return;
        throw e;
      }
      if (!r.recovered) await this.reply('✅ Вход в eMaktab работает.');
      return;
    }
    // книга по ссылке (Google Диск или прямая ссылка на PDF)
    const link = text.match(/https?:\/\/\S+/);
    if (link && (/drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com/.test(link[0]) || /\.pdf(\?|$)/i.test(link[0]))) {
      return this.startBook({ src: 'url', url: link[0], name: '', size: 0 });
    }
    // «когда русский», «когда футбол»
    const when = this.parseWhen(text);
    if (when) {
      const w = await this.whenSearch(when);
      return void await this.tg.sendRich(this.owner, w.html, w.markup ? { reply_markup: w.markup } : {});
    }
    // «найди клетка» — слова в книгах
    const find = this.parseFind(text);
    if (find && !this.lite) {
      const sc = await this.bookSearchScreen(find);
      return void await this.reply(sc.text, sc.markup || undefined);
    }
    if (await this.onAiText(text)) return;
    if (await this.onHwText(text)) return; // «домашка русский стр 57»
    if (await this.onExamText(text)) return;
    if (await this.onBookQuery(text)) return;
    const iso = parseDateQuery(text, today);
    if (iso) return this.showDay(iso);
    await this.reply(`Не понял 🤔${this.voiceHeard ? `\n🎤 Услышал: «${esc(this.voiceHeard)}»` : ''}\n\n${this.help()}`);
  }

  // ⏳ на любой текст: если ответа нет через 0,8 с (сайт eMaktab, ИИ, Excel…), шлём «⏳» и убираем, когда ответ ушёл.
  // Книжный ⏳ внутри (hourglass в books) в это время молчит — второй не нужен.
  async withHourglass(fn) {
    if (this._hgOn || !this.hourglass) return fn();
    const prev = this.hgMs;
    this._hgOn = true; this.hgMs = 2e9;
    try { return await this.hourglass(fn, prev ?? 800); } finally { this.hgMs = prev; this._hgOn = false; }
  }

  // Голосовое → текст (Whisper в Workers AI). До минуты, 60 в день на человека. Не вышло — говорим и молчим дальше.
  async voiceText(m) {
    const v = m.voice;
    if (!this.env.AI) return void await this.reply('🎤 Голосовые пока не понимаю — напиши текстом.');
    if ((v.duration || 0) > 60) return void await this.reply('🎤 Слишком длинное — запиши до минуты.');
    const d = todayISO();
    const q = (await this.s.get('vq')) || {};
    const n = q.d === d ? q.n : 0;
    if (n >= 60) return void await this.reply('🎤 На сегодня голосовых хватит — напиши текстом.');
    await this.s.put('vq', { d, n: n + 1 });
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    try {
      const bytes = await this.tg.fileBytes(v.file_id);
      if (!bytes) throw new Error('файл не скачался');
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const r = await this.env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: btoa(bin), language: 'ru' });
      const t = String(r?.text ?? r?.result?.text ?? '').trim().replace(/[.!…]+$/, '').slice(0, 1500);
      if (!t) return void await this.reply('🎤 Не расслышал — попробуй ещё раз.');
      return t;
    } catch (e) {
      await this.logErr?.('голосовое', e)?.catch?.(() => {});
      return void await this.reply('🎤 Не получилось распознать голосовое — напиши текстом.');
    }
  }

  async onCallback(q) {
    const [kind, a = '', b = '', c = ''] = (q.data || '').split(':');
    const msgId = q.message?.message_id;
    const edit = (html, markup) => this.tg.editRich(this.owner, msgId, html, { reply_markup: markup });
    const editText = (text, markup) => this.tg.call('editMessageText', {
      chat_id: this.owner, message_id: msgId, text, parse_mode: 'HTML', ...(markup ? { reply_markup: markup } : {}),
    });
    let toast;

    switch (kind) {
      case 'd': { const s = await this.dayScreen(a); await edit(s.html, s.markup); break; }
      case 'w': { const s = await this.weekScreen(a); await edit(s.html, s.markup); break; }
      case 'old': {
        const day = await this.s.get(`old:${a}`);
        const st = day && day.lessons.length ? { status: 'ok', day } : { status: 'free' };
        await this.tg.sendRich(this.owner, dayHtml(a, st, { banner: '🕓 <b>Старое расписание</b> (до обновления)' }));
        break;
      }
      // --- домашка: список и карточка ---
      case 'hl': { const s = await this.hwListScreen(a || 'a', b); await edit(s.html, s.markup); break; }
      case 'hi': {
        await this.s.delete('state');
        const it = await this.getHwItem(a);
        if (!it) toast = 'Задание не найдено';
        else await this.tg.sendRich(this.owner, hwItemHtml(it), { reply_markup: this.hwItemKeyboard(it, `hl:${b || 'a'}:${c}`) });
        break;
      }
      case 'hg': {
        const it = await this.getHwItem(a);
        if (!it) { toast = 'Задание не найдено'; break; }
        if (!it.started) {
          await this.updateHw(a, { started: true });
          await edit(hwItemHtml({ ...it, started: true }), this.hwItemKeyboard({ ...it, started: true }));
        }
        const r = await this.sendPagesForText('s', it.subjId, it.text);
        toast = r === 'sent' ? null : it.started
          ? { nobook: 'Книги по этому предмету нет', norefs: 'В задании нет страниц или параграфа', off: 'Страницы выключены в настройках', none: 'Таких страниц в книге нет' }[r]
          : '⏳ В процессе';
        break;
      }
      case 'hd': case 'hf': case 'hp': {
        const it = await this.getHwItem(a);
        if (!it) { toast = 'Задание не найдено'; break; }
        const patch = kind === 'hd' ? { done: !it.done } : kind === 'hf' ? { diff: Number(b) } : { imp: Number(b) };
        await this.updateHw(a, patch);
        const upd = { ...it, ...patch };
        toast = kind === 'hd' ? (upd.done ? '✅ Сделано' : '↩️ Снова не сделано') : 'Сохранено';
        await edit(hwItemHtml(upd), this.hwItemKeyboard(upd));
        break;
      }
      case 'hs': {
        const it = await this.getHwItem(a);
        const caption = it ? `${it.subj}, ${ddmm(it.date)}` : '';
        if (it?.photos?.length === 1) await this.tg.call('sendPhoto', { chat_id: this.owner, photo: it.photos[0], caption });
        else if (it?.photos?.length) {
          await this.tg.call('sendMediaGroup', {
            chat_id: this.owner,
            media: it.photos.slice(0, 10).map((p, i) => ({ type: 'photo', media: p, ...(i ? {} : { caption }) })),
          });
        }
        break;
      }
      case 'ha':
        await this.s.put('state', { step: 'hw_photo', key: a, at: Date.now() });
        await this.reply('📎 Пришли фото (можно несколько).', kb([[btn('✖️ Отмена', 'hc')]]));
        break;
      case 'cred': await this.askCreds(); break;
      case 'scc': { // чистый чат вкл/выкл
        const st = await this.settings();
        await this.s.put('settings', { ...st, cleanChat: st.cleanChat === false });
        const m = await this.settingsMenu();
        await editText(m.text, m.markup);
        break;
      }
      case 'he': { // изменить текст своей домашки
        await this.s.put('state', { step: 'hw_edit', key: a });
        await this.reply('✏️ Напиши новый текст задания.', kb([[btn('✖️ Отмена', 'hc')]]));
        break;
      }
      case 'hfree': { // своё задание без предмета (на завтра)
        await this.s.put('state', { step: 'hw_text', subj: 'Своё', subjId: 0, date: addDays(todayISO(), 1), n: 0, photos: [] });
        await editText('📝 Своё задание на завтра. Напиши, что сделать:');
        break;
      }
      case 'hx': {
        if (a.startsWith('m')) await this.s.delete(`myhw:${a.slice(1)}`);
        else await this.updateHw(a, { hidden: true });
        toast = a.startsWith('m') ? '🗑 Удалено' : '🙈 Скрыто';
        const s = await this.hwListScreen();
        await edit(s.html, s.markup);
        break;
      }
      // --- своя домашка: мастер записи ---
      case 'hn': {
        await this.s.delete('state');
        const s = await this.addHwStart(a);
        await this.reply(s.text, s.markup);
        break;
      }
      case 'hj': { const s = await this.addHwPickLesson(a); await editText(s.text, s.markup); break; }
      case 'hz': { // выбрал предмет для «домашка история стр 5»
        const st = await this.s.get('state');
        if (st?.step !== 'hw_pick') { toast = 'Уже неактуально'; break; }
        await this.s.delete('state');
        await this.tg.call('deleteMessage', { chat_id: this.owner, message_id: msgId }).catch(() => {});
        await this.hwQuickSave(a, st.text);
        break;
      }
      case 'hq': { // из сводки: предмет → сразу следующий урок → пиши задание
        await this.s.delete('state');
        const { days } = await this.hwSubjects();
        const nx = this.nextLesson(days, a);
        if (!nx) { toast = 'Ближайших уроков не нашёл'; break; }
        const s = await this.addHwAskText(nx.iso, nx.l.n);
        await this.reply(s.text, s.markup);
        break;
      }
      case 'hw': { const s = await this.addHwAskText(a, b); await editText(s.text, s.markup); break; }
      case 'hb': {
        const st = await this.s.get('state');
        if (st?.step === 'dp_task') {
          await editText(`🎓 Задание на фото — 📷 ${(st.photos || []).length}`);
          await this.saveDopTask(st.id, '📷 Задание на фото', st.photos || []);
        } else if (st?.step === 'hw_text') {
          await editText(`✍️ <b>${esc(subjName(st.subj))}</b>, ${shortHuman(st.date)} — 📷 ${(st.photos || []).length}`);
          await this.createOwnHw(st, '📷 Задание на фото', st.photos || []);
        }
        break;
      }
      case 'hc':
        await this.s.delete('state');
        await editText('✖️ Отменено');
        break;
      case 'nf':
        await this.updateHw(a, { diff: Number(b) });
        await editText(`Сложность: ${DIFF[b]} ${DIFF_NAME[b]}\n\n<b>Какая важность?</b> (1 — можно не спешить, 4 — очень важно)`,
          kb([[1, 2, 3, 4].map((v) => btn(IMP[v], `ni:${a}:${v}`))]));
        break;
      case 'ni':
        await this.updateHw(a, { imp: Number(b) });
        await this.s.put('state', { step: 'hw_photo', key: a, at: Date.now() });
        await editText(`Важность: ${IMP[b]}\n\n📎 Прикрепить фото? Пришли его или нажми «Готово».`,
          kb([[btn('✅ Готово', `hi:${a}:a:`)]]));
        break;
      // --- настройки ---
      case 'cap': await this.newCaptcha(); break;
      case 'st': {
        const st = await this.settings();
        const off = new Set(st.siteHwOff);
        if (off.has(a)) off.delete(a); else off.add(a);
        await this.s.put('settings', { ...st, siteHwOff: [...off] });
        const s = await this.settingsScreen();
        await editText(s.text, s.markup);
        break;
      }
      default: {
        const r = (await this.onTaskCallback(kind, a, b, msgId)) || (await this.onGradeCallback(kind, a, b, msgId))
          || (await this.onSearchCallback(kind, a, b)) || (await this.onUiCallback(kind, a, b, msgId))
          || (await this.onAiCallback(kind, a, b, msgId)) || (await this.onExamCallback(kind, a, b, msgId))
          || (await this.onBookCallback(kind, a, b, c, msgId));
        if (typeof r === 'string') toast = r;
      }
    }
    await this.tg.call('answerCallbackQuery', { callback_query_id: q.id, ...(toast ? { text: toast } : {}) });
  }

  // ======================= первичная настройка =======================

  commandList() {
    return [
      { command: 'start', description: 'Запустить бота' },
      { command: 'today', description: 'Расписание на сегодня' },
      { command: 'tomorrow', description: 'Расписание на завтра' },
      { command: 'week', description: 'Расписание на неделю' },
      { command: 'homework', description: 'Домашка' },
      { command: 'profile', description: 'Профиль' },
      { command: 'grades', description: 'Оценки' },
      { command: 'digest', description: 'Сводка напоминаний сейчас' },
      { command: 'settings', description: 'Настройки' },
      { command: 'check', description: 'Проверить изменения' },
      { command: 'retry', description: 'Снова войти в eMaktab' },
      { command: 'help', description: 'Что умеет бот' },
    ];
  }

  help() {
    return this.lite ? HELP.split('\n').filter((l) => !/Книги|книги|книгах/.test(l)).join('\n') : HELP;
  }

  // Бот пользователя с доступом: первое сообщение
  async userWelcome(needCreds) {
    await this.tg.send(this.owner, `Привет! 👋 Тебе открыли доступ к боту.\n\n${this.help()}`, { reply_markup: await this.keyboard() });
    if (needCreds) await this.askCreds();
    else if (!this.nosite) {
      try { await this.check({ notify: false }); } catch (e) { console.log('user first check', e.stack || e); }
    }
    await this.scheduleDigest().catch(() => {});
    return true;
  }

  // Адрес окна входа (Mini App) с одноразовым кодом
  async appUrl(mode, nonce, extra = '') {
    const base = this.env.APP_URL || (await this.s.get('origin'));
    return base ? `${base.replace(/\/$/, '')}/app?m=${mode}&n=${nonce}${extra}` : null;
  }

  newNonce() {
    return [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async askCreds() {
    const n = this.newNonce();
    const url = await this.appUrl('login', n);
    if (url) {
      await this.s.delete('state');
      const old = await this.s.get('appNonce');
      if (old?.msg) await this.tg.deleteMany(this.owner, [old.msg]);
      const r = await this.reply('🔑 Чтобы бот видел твой дневник, войди в eMaktab через защищённое окно.\n\n'
        + 'Логин и пароль не попадут в чат, а хранятся только в зашифрованном виде. Кнопка работает 10 минут.',
      kb([[{ text: '🔑 Войти в eMaktab', web_app: { url } }], [btn('✖️ Не сейчас', 'hc')]]));
      await this.s.put('appNonce', { n, exp: Date.now() + 10 * 60 * 1000, tries: 0, msg: r?.result?.message_id || null });
      return;
    }
    // запасной путь (адрес бота ещё неизвестен): ввод в чат, сообщения сразу удаляются
    await this.s.put('state', { step: 'cred_login' });
    await this.reply('🔑 Чтобы бот видел твой дневник, напиши <b>логин</b> от eMaktab.\n\nСообщения с логином и паролем я сразу удалю из чата, '
      + 'а хранить буду только в зашифрованном виде.', kb([[btn('✖️ Не сейчас', 'hc')]]));
  }

  // Окно входа прислало логин и пароль (подпись Telegram уже проверена)
  async appLogin({ nonce, login, password, remember }) {
    const w = await this.s.get('appNonce');
    if (!w || w.n !== nonce || Date.now() > w.exp) return { ok: false, msg: 'Кнопка устарела — открой вход заново: ⚙️ Настройки → 🔑 Вход в eMaktab.', done: true };
    if ((w.tries || 0) >= 5) {
      await this.s.delete('appNonce');
      return { ok: false, msg: 'Слишком много попыток. Открой вход заново из настроек.', done: true };
    }
    login = String(login || '').trim().slice(0, 100);
    password = String(password || '').slice(0, 100);
    if (!login || !password) return { ok: false, msg: 'Нужны логин и пароль.' };
    if (!this.credsHook) return { ok: false, msg: 'Нет доступа.', done: true };
    await this.s.put('appNonce', { ...w, tries: (w.tries || 0) + 1 });
    const r = await this.credsHook(login, password, remember !== false);
    if (r === true) {
      await this.s.delete('appNonce');
      if (w.msg) await this.tg.deleteMany(this.owner, [w.msg]);
      await this.reply(`✅ Вошёл в eMaktab. Теперь бот видит твой дневник.${remember === false ? '\nПароль не сохранён — когда сайт завершит сессию, попрошу войти снова.' : ''}`);
      return { ok: true };
    }
    if (/капч/.test(String(r))) {
      await this.s.delete('appNonce');
      if (w.msg) await this.tg.deleteMany(this.owner, [w.msg]);
      return { ok: false, msg: 'Сайт просит капчу — напиши в чат цифры с картинки.', done: true };
    }
    return { ok: false, msg: `Не вошёл: ${r}.` };
  }

  async onCredLogin(text) {
    await this.tg.call('deleteMessage', { chat_id: this.owner, message_id: this.msgId }).catch(() => {});
    // логин до ввода пароля тоже храним только зашифрованным
    const login = text.slice(0, 100);
    await this.s.put('state', { step: 'cred_pass', box: this.seal ? await this.seal.enc({ login }) : null });
    this.pendingLogin = this.seal ? null : login;
    await this.reply('🔑 Теперь <b>пароль</b>.');
  }

  async onCredPass(text) {
    await this.tg.call('deleteMessage', { chat_id: this.owner, message_id: this.msgId }).catch(() => {});
    const st = await this.s.get('state');
    await this.s.delete('state');
    const login = st?.box && this.seal ? (await this.seal.dec(st.box))?.login : this.pendingLogin;
    if (!this.credsHook || !login) return void await this.reply('Не получилось, попробуй ещё раз: ⚙️ Настройки → 🔑 Вход в eMaktab.');
    await this.reply('⏳ Проверяю вход…');
    const r = await this.credsHook(login, text.slice(0, 100));
    await this.reply(r === true ? '✅ Вошёл в eMaktab. Теперь бот видит твой дневник.'
      : `⚠️ Не вошёл: ${esc(String(r))}. Попробуй ещё раз: ⚙️ Настройки → 🔑 Вход в eMaktab.`);
  }

  // После обновления бота или набора иконок: свежие иконки, а если нижние кнопки изменились —
  // тихо присылаем их заново (сообщение сразу удаляется, клавиатура остаётся)
  async refreshUi(ownerTables) {
    if (ownerTables !== undefined && !this.users) await this.s.put('ownerTables', ownerTables);
    // после обновления бота сохранённые недели перечитываем с сайта (старая проверка оценок могла их обрезать)
    for (const [k, v] of await this.s.list({ prefix: 'week:' })) if (v?.at) await this.s.put(k, { ...v, at: 0 });
    await this.s.delete('emojiMap');
    await this.loadEmoji();
    const sig = `v3:${JSON.stringify(decorateMarkup(await this.keyboard()))}`;
    if ((await this.s.get('kbSig')) === sig) return false;
    // сообщение с кнопками остаётся (иначе кнопки пропадут), прошлое такое же — удаляется
    const r = await this.tg.call('sendMessage', { chat_id: this.owner, text: '🔄 Кнопки обновлены', reply_markup: await this.keyboard(), disable_notification: true });
    if (!r?.ok) return false;
    await this.s.put('kbSig', sig);
    return true;
  }

  // Последнее сообщение с нижними кнопками держим в чате, прошлое — удаляем (кнопки остаются от нового)
  async keepKeyboard(chat, id) {
    if (chat !== this.owner) return;
    const prev = await this.s.get('kbMsg');
    await this.s.put('kbMsg', id);
    if (prev && prev !== id) await this.tg.deleteMany(chat, [prev]);
  }

  // ---- технические работы: только пока идёт выкладка ----
  // GitHub включает перед деплоем (/maint), выключает /setup в конце. Забыли выключить — гаснет сам через 15 минут.
  async maintOn() {
    const m = await this.s.get('maint');
    await this.s.put('maint', { until: Date.now() + 15 * 60 * 1000, told: m?.told || [] });
    return { ok: true };
  }

  // Выключить: сообщения «🛠 обновляется» превращаются в «✅ закончено» (новых сообщений не шлём)
  async maintOff() {
    const m = await this.s.get('maint');
    if (!m) return { ok: true, told: 0 };
    await this.s.delete('maint');
    for (const t of m.told || []) {
      await this.tg.call('editMessageText', { chat_id: t.chat, message_id: t.id, text: '✅ Обновление закончено — можно писать.' }).catch(() => {});
    }
    return { ok: true, told: (m.told || []).length };
  }

  // Идёт выкладка → отвечаем «🛠» (один раз на человека), запрос не выполняем. → true, если работы идут
  async maintCheck(u, chatId) {
    const m = await this.s.get('maint');
    if (!m) return false;
    if (Date.now() > m.until) { await this.s.delete('maint'); return false; }
    if (u.callback_query) {
      await this.tg.call('answerCallbackQuery', { callback_query_id: u.callback_query.id, text: '🛠 Бот обновляется — минутку' }).catch(() => {});
      return true;
    }
    if (!u.message || (m.told || []).some((t) => t.chat === chatId)) return true;
    const r = await this.tg.send(chatId, '🛠 Бот обновляется — это минута-две. Как закончу, это сообщение изменится.').catch(() => null);
    const id = r?.result?.message_id;
    if (id) await this.s.put('maint', { ...m, told: [...(m.told || []), { chat: chatId, id }].slice(-50) });
    return true;
  }

  async setup(origin, secret) {
    await this.s.put('origin', origin);
    // после обновления бота — новая попытка входа без ожидания паузы (но не когда ждём капчу)
    const auth = await this.s.get('auth');
    if (auth?.pausedUntil && auth.reason !== 'captcha') await this.s.put('auth', { ...auth, pausedUntil: 0 });
    const hook = await this.tg.call('setWebhook', {
      url: `${origin}/tg`,
      secret_token: secret,
      allowed_updates: ['message', 'callback_query', 'my_chat_member'],
      drop_pending_updates: true,
    });
    const cmds = await this.tg.call('setMyCommands', { commands: this.commandList() });
    // уборка старых данных (один раз): прежний кэш переводов слов, отметка старой миграции, настройка «значки выкл»
    if (!(await this.s.get('mig:clean1'))) {
      for (const k of (await this.s.list({ prefix: 'wtr:' })).keys()) await this.s.delete(k);
      await this.s.delete('mig:emojiOn');
      const st = await this.settings();
      if ('emoji' in st) { const { emoji, ...rest } = st; await this.s.put('settings', rest); }
      await this.s.put('mig:clean1', true);
    }
    // книги: новая версия обработки (BOOK_V в books/books.js) — бот сам перечитывает все книги. НЕ УБИРАТЬ (книжный чат)
    await this.bookAutoUpdate().catch((e) => console.log('bookAutoUpdate', e));
    await this.announceChecks().catch(() => {});
    await this.maintOff().catch(() => {}); // выкладка закончилась — технические работы выключаем
    // /pult — скрытая команда: ни в одном меню её нет (убираем старые личные меню с ней)
    await this.setAdminCommands(this.owner);
    for (const id of Object.keys(await this.getAdmins())) await this.setAdminCommands(id);
    // свежие иконки и нижние кнопки — у себя и у всех пользователей (не чаще раза в минуту)
    const last = (await this.s.get('uiRefreshAt')) || 0;
    if (Date.now() - last > 60 * 1000) {
      await this.s.put('uiRefreshAt', Date.now());
      await this.refreshUi().catch((e) => console.log('refreshUi', e));
      if (this.users) {
        const st = await this.settings();
        await this.fanOut('userRefresh', st.emojiTables === true ? 1 : Number(st.emojiTables) || 0);
      }
    }
    let first = 'skipped';
    try {
      if (!(await this.s.get('lastCheck'))) { await this.check({ notify: false }); first = 'ok'; }
      if (!(await this.s.get('seenMarks'))) await this.checkGrades({ notify: false });
    } catch (e) {
      first = String(e.message || e);
    }
    let digest = null;
    try {
      digest = new Date(await this.scheduleDigest()).toISOString();
    } catch (e) {
      digest = String(e.message || e);
    }
    return { webhook: hook.ok, ...(hook.ok ? {} : { webhookError: hook.description || hook.error || 'нет ответа' }), commands: cmds.ok, firstCheck: first, digest };
  }
}

Object.assign(BotLogic.prototype, taskMethods, gradeMethods, bookMethods, findMethods, reviewMethods, adminMethods, searchMethods, uiMethods, aiMethods, wordMethods, studyMethods, examMethods, testMethods, sandboxMethods);
