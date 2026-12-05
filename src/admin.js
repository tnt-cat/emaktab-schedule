// 🛡 Пульт управления (/pult): только владелец и назначенные им админы.
// Защита: проверка Telegram ID на каждом шаге, PIN (хранится только хэш), сессия 15 минут,
// 3 неверных PIN — блок (у админа — пока владелец не разблокирует, у владельца — на час),
// владельца нельзя ни удалить, ни заблокировать, ни ограничить; админы не могут назначать админов.
import { esc } from './render.js';
import { todayISO, addDays, localHM, ddmm } from './time.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const SESSION = 15 * 60 * 1000;
const OWNER_LOCK = 60 * 60 * 1000;
const LIMIT_DAY = 100000;
const fmtT = (ts) => {
  const t = typeof ts === 'number' ? ts : typeof ts === 'string' ? Date.parse(ts) : (ts?.at ?? NaN);
  if (!Number.isFinite(t)) return '—';
  return `${ddmm(new Date(t + 5 * 3600e3).toISOString().slice(0, 10))} ${localHM(t)}`;
};
// Что за запись в памяти — по началу ключа (для подробностей в «💾 Память»)
const MEM_LABELS = [
  [/^week:/, 'недели расписания'], [/^(q\d*|qx\d*):|^quarter/, 'оценки за четверти'], [/^ctx/, 'данные дневника'],
  [/^(seenMarks|lastScores)/, 'просмотренные оценки'], [/^(snap|old):/, 'старые снимки расписания'], [/^(lastCheck|lastGradesCheck)/, 'время проверок'],
  [/^myhw:/, 'своя домашка'], [/^(hw:|hwstate|hwindex)/, 'отметки домашки'], [/^dop:/, 'допы'], [/^hobby:/, 'хобби'], [/^proj:/, 'проекты'], [/^rem:/, 'напоминания'],
  [/^stats:/, 'статистика запросов'], [/^log:err/, 'журнал ошибок'], [/^log:ev/, 'журнал событий'], [/^log:audit/, 'журнал действий'],
  [/^emojiMap/, 'карта значков'], [/^(kbSig|kbMsg|uiRefreshAt)/, 'нижние кнопки'],
  [/^note:/, 'конспекты'], [/^nimg:/, 'фото конспектов'], [/^pres:/, 'презентации'], [/^quiz:/, 'тесты'], [/^job:/, 'работы ИИ в фоне'], [/^studyRate/, 'лимит окна «Учёба»'],
  [/^word:/, 'слова'], [/^wstat/, 'серия и статистика слов'], [/^wtr2?:/, 'подсказки перевода (кэш)'], [/^wllm/, 'лимит словаря'],
  [/^aimsgs/, 'последние ответы ИИ'], [/^aiq/, 'лимит ИИ'], [/^vq$/, 'лимит голосовых'], [/^ai/, 'ИИ'],
  [/^(jar|auth)$/, 'вход: сессия'], [/^creds/, 'пароль (зашифрован)'], [/^captcha/, 'капча'], [/^keyHist/, 'история ключей'], [/^appNonce/, 'вход через окно'],
  [/^users$/, 'пользователи'], [/^admins$/, 'админы'], [/^strangers$/, 'чужие'], [/^blocked$/, 'заблокированные'], [/^(pin|pinOk)/, 'PIN и сессии'], [/^(ap|apwait|apMsgs|apOpen|apnonce|appRate)/, 'сообщения пульта'],
  [/^settings$/, 'настройки'], [/^state$/, 'текущий шаг'], [/^(digest|dg)/, 'сводка'], [/^exam/, 'контрольные'], [/^(tst|chk|checks)/, 'проверки /test'],
  [/^bnt/, 'книги: отметки «не то»'], [/^bookBatch/, 'ход обработки книг'], [/^bookChannel/, 'канал с книгами'], [/^bookV/, 'версия книг'],
  [/^marksParser/, 'разбор оценок'], [/^origin$/, 'адрес бота'], [/^botName$/, 'имя бота'],
  [/^demo/, 'демо'], [/^mig:/, 'отметки обновлений'], [/^(screens|tmsg|kb)/, 'чистый чат'], [/^book(job|fail)/, 'обработка книг'], [/^bsize:|^bookSearchQ/, 'поиск по книгам'],
];
const memLabel = (k) => MEM_LABELS.find(([re]) => re.test(k))?.[1] || k.split(':')[0];

// Люди в пульте: одна таблица, каждый человек — тонкая полоска (имя · ник · ID · что ещё нужно)
const peopleTable = (list, head, cell) => `<table bordered><tr><th>Кто</th><th>Ник</th><th>ID</th><th>${head}</th></tr>`
  + list.map((r) => `<tr><td><b>${nameOf(r)}</b></td><td>${r?.username ? `@${esc(r.username)}` : '—'}</td><td><code>${esc(String(r?.id ?? '—'))}</code></td><td>${cell(r)}</td></tr>`).join('')
  + '</table>';
// Журналы и версия: по дням как в чате — старые дни свёрнуты сверху, сегодня открыт внизу, внутри дня по времени (новое ниже)
const byDays = (items) => { // items: [{ at, html }] в любом порядке
  const days = new Map();
  for (const x of [...items].sort((a, b) => a.at - b.at)) {
    const day = fmtT(x.at).split(' ')[0];
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(`<li>${x.html}</li>`);
  }
  const list = [...days];
  return list.map(([day, ls], i) => (i === list.length - 1
    ? `<p><b>${day}</b> · ${ls.length}</p><ul>${ls.join('')}</ul>`
    : `<details><summary>${day} · ${ls.length}</summary><ul>${ls.join('')}</ul></details>`)).join('');
};
// понятные названия действий пульта (в журнале раньше писалось «действие: check»)
const ACT_NAMES = { check: 'проверить сейчас', relogin: 'войти заново', cache: 'очистить кэш', digest: 'сводка сейчас', logout: 'выйти из eMaktab' };

const nameOf = (r) => esc(r?.name || r?.username || r?.id || '—');
const kbSize = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`);

async function pinHash(pin, salt, pepper) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${pin}:${pepper}`), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Срок доступа: «45м», «3 часа», «2д», «1 нед», «6 мес», «1 год» → момент окончания
export function parseTerm(text, now = Date.now()) {
  const m = String(text).toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(м(?:ин[а-яё]*)?|ч(?:ас[а-яё]*)?|д(?:ень|ня|ней|н[а-яё]*)?|н(?:ед[а-яё]*)?|мес[а-яё]*|г(?:од[а-яё]*)?|лет)\.?$/);
  if (!m) return null;
  const n = Number(m[1]); const u = m[2];
  if (!(n > 0)) return null;
  const H = 3600 * 1000;
  if (u.startsWith('мес') || u.startsWith('г') || u === 'лет') {
    const d = new Date(now); d.setMonth(d.getMonth() + Math.round(n * (u.startsWith('мес') ? 1 : 12)));
    return d.getTime();
  }
  const ms = u.startsWith('м') ? 60 * 1000 : u.startsWith('ч') ? H : u.startsWith('н') ? 7 * 24 * H : 24 * H;
  return now + Math.round(n * ms);
}

// «через 3 дня», «через 5 ч»
export function leftText(until, now = Date.now()) {
  const ms = until - now;
  if (ms <= 0) return 'истёк';
  const min = Math.round(ms / 60000), h = Math.round(ms / 3600000), d = Math.round(ms / 86400000);
  if (min < 60) return `${min} мин`;
  if (h < 48) return `${h} ч`;
  if (d < 60) return `${d} дн`;
  return `${Math.round(d / 30)} мес`;
}

export const adminMethods = {
  // Сроки доступа: предупредить за сутки, по окончании — закрыть доступ
  async checkTerms() {
    const users = await this.getUsers();
    let changed = false;
    for (const r of Object.values(users)) {
      if (!r.until) continue;
      if (Date.now() >= r.until) {
        await this.users(r.id, r).userRevoke().catch(() => {});
        delete users[r.id];
        await this.releaseDiary(r.id);
        changed = true;
        await this.audit('срок', `закончился доступ у ${r.name || r.id}`);
        await this.tg.send(this.owner, `⏳ Закончился срок доступа у ${nameOf(r)} — доступ закрыт, данные удалены.`);
      } else if (!r.warned && r.until - Date.now() <= 24 * 3600 * 1000) {
        r.warned = true; changed = true;
        if (r.until - (r.termAt || r.at || 0) > 2 * 24 * 3600 * 1000) {
          await this.tg.send(r.id, `⏳ Доступ к боту закончится ${fmtT(r.until)} (через ${leftText(r.until)}). Если нужно дольше — напиши тому, кто дал доступ.`).catch(() => {});
        }
      }
    }
    if (changed) { await this.s.put('users', users); await this.arm(); }
  },

  async releaseDiary(uid) {
    const map = (await this.s.get('diaries')) || {};
    let ch = false;
    for (const [k, v] of Object.entries(map)) if (v === String(uid)) { delete map[k]; ch = true; }
    if (ch) await this.s.put('diaries', map);
  },

  // ---------- кто есть кто ----------
  async getUsers() {
    const users = (await this.s.get('users')) || {};
    // перенос старой «сестры» в общий список
    const sid = await this.s.get('sisterId');
    if (sid && !users[sid]) {
      users[sid] = { id: String(sid), name: 'Сестра', mode: 'full', doName: 'sister', legacy: true, at: Date.now(), addedBy: this.owner };
      await this.s.put('users', users);
      await this.s.delete('sisterId');
    }
    return users;
  },

  async getAdmins() { return (await this.s.get('admins')) || {}; },

  async roleOf(chatId) {
    if (chatId === this.owner) return 'owner';
    return (await this.getAdmins())[chatId] ? 'admin' : null;
  },

  async isAdminUpdate(u, chatId) {
    const role = await this.roleOf(chatId);
    if (!role) return false;
    const t = u.message?.text?.trim() || '';
    if (/^\/pult(@\w+)?$/.test(t)) return true;
    if (u.callback_query?.data?.startsWith('ap:')) return true;
    // ждём от пульта ID или дату — но нижняя кнопка или команда пульт закрывает
    if (u.message && !this.isMenuText(t) && (await this.s.get(`apwait:${chatId}`))) return true;
    return false;
  },

  async audit(by, action) {
    const list = (await this.s.get('log:audit')) || [];
    list.unshift({ at: Date.now(), by, action: String(action).slice(0, 200) });
    await this.s.put('log:audit', list.slice(0, 100));
  },

  // ---------- чужие ----------
  async onStranger(u, chatId) {
    if (/^\/test(@\w+)?$/i.test(u.message?.text?.trim() || '')) return; // /test — только владельцу, остальным тишина
    const blocked = (await this.s.get('blocked')) || {};
    if (blocked[chatId]) return; // заблокированным даже не отвечаем
    const f = u.message?.from || u.callback_query?.from || {};
    const strangers = (await this.s.get('strangers')) || {};
    const prev = strangers[chatId];
    strangers[chatId] = {
      id: chatId, name: [f.first_name, f.last_name].filter(Boolean).join(' ') || prev?.name || '', username: f.username || prev?.username || '',
      first: prev?.first || Date.now(), last: Date.now(), count: (prev?.count || 0) + 1,
    };
    const ids = Object.keys(strangers).sort((a, b) => strangers[b].last - strangers[a].last).slice(0, 100);
    await this.s.put('strangers', Object.fromEntries(ids.map((i) => [i, strangers[i]])));
    if (u.message) await this.tg.send(chatId, 'Это личный бот 🙂');
    if (!prev) {
      const r = strangers[chatId];
      await this.tg.send(this.owner, `👤 Боту написал(а) <b>${nameOf(r)}</b>${r.username ? ` (@${esc(r.username)})` : ''}, ID <code>${chatId}</code>.`,
        { reply_markup: kb([[btn('📒 Дать доступ', `ap:grant:${chatId}:full`), btn('⛔ Блок', `ap:block:${chatId}`)]]) });
    }
  },

  // ---------- вход в пульт ----------
  async onAdmin(u, chatId) {
    const role = await this.roleOf(chatId);
    const cq = u.callback_query;
    if (cq) await this.tg.call('answerCallbackQuery', { callback_query_id: cq.id });
    const msgId = cq?.message?.message_id;
    // в чате остаётся только текущий экран пульта: прошлые ответы и твои сообщения (/pult, ID, даты) удаляются
    const key = `apMsgs:${chatId}`;
    const prev = (await this.s.get(key)) || [];
    const lock = cq?.data === 'ap:lock';
    await this.tg.deleteMany(chatId, [...prev.filter((id) => lock || id !== msgId), ...(u.message ? [u.message.message_id] : [])]);
    const saved = this.tg.rec;
    this.tg.rec = { chat: chatId, ids: [] };
    try {
      await this.onAdminInner(u, chatId, role, cq, msgId, lock);
    } finally {
      const ids = this.tg.rec.ids;
      this.tg.rec = saved;
      await this.s.put(key, lock ? [] : [...(msgId ? [msgId] : []), ...ids].slice(-30));
    }
  },

  async onAdminInner(u, chatId, role, cq, msgId, lock) {
    if (lock) {
      await this.closePanel(chatId);
      if (msgId) await this.tg.deleteMany(chatId, [msgId]);
      return;
    }
    try {
      await this.loadEmoji();
      // заблокирован?
      const lock = await this.lockState(chatId, role);
      if (lock) return void await this.tg.send(chatId, lock);
      const wait = await this.s.get(`apwait:${chatId}`);
      if (u.message && wait) {
        await this.s.delete(`apwait:${chatId}`);
        return this.onAdminInput(chatId, role, wait, u.message);
      }
      const data = cq ? cq.data : 'ap:home';
      // сессия: без PIN — ничего
      if (!(await this.sessionOk(chatId))) return this.askPin(chatId, role, data);
      await this.touchPanel(chatId);
      await this.adminAction(chatId, role, data, msgId);
    } catch (e) {
      console.log('admin error', e.stack || e);
      await this.logErr('пульт', e);
      await this.tg.send(chatId, `⚠️ Ошибка пульта: ${esc(String(e.message || e).slice(0, 200))}`);
    }
  },

  async lockState(chatId, role) {
    if (role === 'owner') {
      const p = await this.s.get('pin:owner');
      if (p?.lockedUntil && Date.now() < p.lockedUntil) return `🔒 Пульт заблокирован до ${localHM(p.lockedUntil)} после трёх неверных PIN.`;
      return null;
    }
    const a = (await this.getAdmins())[chatId];
    return a?.locked ? '🔒 Пульт заблокирован после трёх неверных PIN. Разблокировать может только владелец.' : null;
  },

  async sessionOk(chatId) {
    const until = await this.s.get(`pinOk:${chatId}`);
    return !!until && Date.now() < until;
  },

  async pinRecord(chatId, role) {
    return role === 'owner' ? await this.s.get('pin:owner') : (await this.getAdmins())[chatId]?.pin || null;
  },

  // PIN вводится только в защищённом окне (Mini App): в чате его нет ни в каком виде
  async askPin(chatId, role, then) {
    const rec = await this.pinRecord(chatId, role);
    const n = this.newNonce();
    const url = await this.appUrl('pin', n, rec?.hash ? '' : '&s=1');
    await this.s.put(`apnonce:${chatId}`, { n, exp: Date.now() + 10 * 60 * 1000, then });
    if (!url) return void await this.tg.send(chatId, '⚠️ Адрес бота ещё неизвестен — запусти деплой, потом снова /pult.');
    await this.tg.send(chatId, rec?.hash ? '🛡 <b>Пульт</b>\n\nВведи PIN в защищённом окне. Кнопка работает 10 минут.'
      : '🛡 <b>Пульт</b>\n\nПридумай PIN из 4–6 цифр в защищённом окне. Храню только хэш.',
    { reply_markup: kb([[{ text: '🔐 Ввести PIN', web_app: { url } }]]) });
  },

  // Окно прислало PIN (подпись Telegram и ID уже проверены сервером)
  async appPin(uid, { nonce, pin, pin2 }) {
    const role = await this.roleOf(uid);
    if (!role) return { ok: false, msg: 'Нет доступа.', done: true };
    const lock = await this.lockState(uid, role);
    if (lock) return { ok: false, msg: lock.replace(/<[^>]+>/g, ''), done: true };
    const w = await this.s.get(`apnonce:${uid}`);
    if (!w || w.n !== nonce || Date.now() > w.exp) return { ok: false, msg: 'Кнопка устарела — набери /pult ещё раз.', done: true };
    if (!/^\d{4,6}$/.test(pin)) return { ok: false, msg: 'Нужно 4–6 цифр.' };
    const pepper = this.env.BOT_TOKEN;
    const rec = await this.pinRecord(uid, role);
    if (!rec?.hash) {
      if (pin !== pin2) return { ok: false, msg: 'PIN не совпал.' };
      const salt = crypto.randomUUID();
      const fresh = { salt, hash: await pinHash(pin, salt, pepper), fails: 0 };
      if (role === 'owner') await this.s.put('pin:owner', fresh);
      else {
        const admins = await this.getAdmins();
        admins[uid] = { ...admins[uid], pin: fresh };
        await this.s.put('admins', admins);
      }
      await this.audit(uid, 'задал PIN пульта');
    } else if (await pinHash(pin, rec.salt, pepper) !== rec.hash) {
      const fails = (rec.fails || 0) + 1;
      if (fails >= 3) {
        await this.s.delete(`apnonce:${uid}`);
        await this.closePanel(uid);
        await this.lockOut(uid, role);
        return { ok: false, msg: 'Три неверных PIN — пульт заблокирован.', done: true };
      }
      await this.savePinFails(uid, role, fails);
      return { ok: false, msg: `Неверный PIN. Осталось попыток: ${3 - fails}.` };
    } else await this.savePinFails(uid, role, 0);
    await this.s.delete(`apnonce:${uid}`);
    await this.openPanel(uid, role, w.then || 'ap:home');
    return { ok: true };
  },

  // Открыть пульт в чате после верного PIN: старые сообщения пульта (кнопка PIN) убираем
  async openPanel(chatId, role, then) {
    const key = `apMsgs:${chatId}`;
    await this.tg.deleteMany(chatId, (await this.s.get(key)) || []);
    const saved = this.tg.rec;
    this.tg.rec = { chat: chatId, ids: [] };
    try {
      await this.touchPanel(chatId);
      await this.adminAction(chatId, role, then === 'ap:lock' ? 'ap:home' : then, null);
    } catch (e) {
      console.log('admin error', e.stack || e);
      await this.logErr('пульт', e);
    } finally {
      const ids = this.tg.rec.ids;
      this.tg.rec = saved;
      await this.s.put(key, ids.slice(-30));
    }
  },

  // Сессия пульта: 15 минут с последнего действия, потом пульт сам закрывается (точный будильник)
  async touchPanel(chatId) {
    const until = Date.now() + SESSION;
    await this.s.put(`pinOk:${chatId}`, until);
    const open = (await this.s.get('apOpen')) || {};
    open[chatId] = until;
    await this.s.put('apOpen', open);
    await this.arm();
  },

  // Закрыть пульт: сообщения пульта удаляются, сессия заканчивается
  async closePanel(chatId) {
    const key = `apMsgs:${chatId}`;
    await this.tg.deleteMany(chatId, (await this.s.get(key)) || []);
    await this.s.delete(key);
    await this.s.delete(`pinOk:${chatId}`);
    await this.s.delete(`apwait:${chatId}`);
    await this.s.delete(`apnonce:${chatId}`);
    const open = (await this.s.get('apOpen')) || {};
    if (chatId in open) { delete open[chatId]; await this.s.put('apOpen', open); }
  },

  async closePanelIfOpen(chatId) {
    if (!(await this.roleOf(chatId))) return;
    const open = (await this.s.get('apOpen')) || {};
    if (open[chatId] || ((await this.s.get(`apMsgs:${chatId}`)) || []).length || (await this.s.get(`apnonce:${chatId}`))) await this.closePanel(chatId);
  },

  // будильник: закрыть пульты, где 15 минут ничего не нажимали
  async closeIdlePanels() {
    const open = (await this.s.get('apOpen')) || {};
    for (const [chatId, until] of Object.entries(open)) if (Date.now() >= until) await this.closePanel(chatId);
  },

  async onAdminInput(chatId, role, wait, m) {
    const text = (m.text || '').trim();
    // старый ввод PIN в чат больше не принимаем — только окно
    if (['pinset', 'pinset2', 'pin'].includes(wait.kind)) {
      await this.tg.call('deleteMessage', { chat_id: chatId, message_id: m.message_id }).catch(() => {});
      return this.askPin(chatId, role, wait.then || 'ap:home');
    }
    // ввод ID или даты для действия
    if (!(await this.sessionOk(chatId))) return this.askPin(chatId, role, 'ap:home');
    if (wait.kind === 'addid' || wait.kind === 'addadmin') {
      const id = text.replace(/\D/g, '');
      if (!id) return void await this.tg.send(chatId, 'Нужен числовой Telegram ID.');
      if (wait.kind === 'addadmin') return this.adminAction(chatId, role, `ap:mkadm:${id}`, null);
      return this.adminAction(chatId, role, `ap:card:${id}`, null);
    }
    if (wait.kind === 'term') {
      const until = parseTerm(text);
      if (!until) return void await this.s.put(`apwait:${chatId}`, wait).then(() => this.tg.send(chatId, 'Не понял. Пример: 45м, 6ч, 3д, 2нед, 4мес, 1г'));
      return this.adminAction(chatId, role, `ap:tset:${wait.target}:${text.replace(/\s+/g, '')}`, null);
    }
    if (wait.kind === 'vacdate') {
      const m2 = text.match(/^(\d{1,2})\.(\d{1,2})$/);
      if (!m2) return void await this.tg.send(chatId, 'Напиши дату так: 25.12');
      const t = todayISO();
      let iso = `${t.slice(0, 4)}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
      if (iso < t) iso = `${Number(t.slice(0, 4)) + 1}${iso.slice(4)}`;
      return this.adminAction(chatId, role, `ap:vacset:${wait.target}:${iso}`, null);
    }
  },

  async savePinFails(chatId, role, fails) {
    if (role === 'owner') {
      const p = await this.s.get('pin:owner');
      if (p) await this.s.put('pin:owner', { ...p, fails });
    } else {
      const admins = await this.getAdmins();
      if (admins[chatId]?.pin) { admins[chatId].pin.fails = fails; await this.s.put('admins', admins); }
    }
  },

  async lockOut(chatId, role) {
    await this.s.delete(`pinOk:${chatId}`);
    if (role === 'owner') {
      const p = await this.s.get('pin:owner');
      await this.s.put('pin:owner', { ...p, fails: 0, lockedUntil: Date.now() + OWNER_LOCK });
      await this.audit(chatId, '3 неверных PIN — пульт владельца заблокирован на час');
      return void await this.tg.send(this.owner, '🚨 Три неверных PIN подряд — пульт заблокирован на час.\n\nЕсли это был не ты — кто-то в твоём Telegram. '
        + 'Завершите чужие сеансы: Настройки → Устройства, и включи облачный пароль.');
    }
    const admins = await this.getAdmins();
    if (admins[chatId]) { admins[chatId].locked = true; if (admins[chatId].pin) admins[chatId].pin.fails = 0; await this.s.put('admins', admins); }
    await this.audit(chatId, '3 неверных PIN — админ заблокирован');
    await this.tg.send(chatId, '🔒 Три неверных PIN — пульт заблокирован. Разблокировать может только владелец.');
    await this.tg.send(this.owner, `🚨 Админ <b>${nameOf(admins[chatId])}</b> (ID <code>${chatId}</code>) трижды ввёл неверный PIN — его пульт заблокирован.`,
      { reply_markup: kb([[btn('🔓 Разблокировать', `ap:unlock:${chatId}`), btn('🗑 Снять админку', `ap:rmadm:${chatId}`)]]) });
  },

  async resetOwnerPin() {
    await this.s.delete('pin:owner');
    await this.s.delete(`pinOk:${this.owner}`);
    await this.audit('github', 'PIN владельца сброшен через GitHub');
    await this.tg.send(this.owner, '🛡 PIN пульта сброшен через GitHub. При следующем входе в /pult придумай новый.');
    return { ok: true };
  },

  // ---------- данные для экранов ----------
  async statusData() {
    const auth = (await this.s.get('auth')) || {};
    const st = await this.settings();
    return {
      mode: this.nosite ? 'nosite' : 'full',
      lastOk: auth.lastOk || null, failedAt: auth.failedAt || null, reason: auth.reason || null,
      paused: !!(auth.pausedUntil && Date.now() < auth.pausedUntil), pausedUntil: auth.pausedUntil || null,
      loginsToday: auth.logins?.day === todayISO() ? auth.logins.n : 0, soft: auth.soft || 0,
      lastCheck: (await this.s.get('lastCheck')) || null, lastGradesCheck: (await this.s.get('lastGradesCheck')) || null,
      digestAt: (await this.s.get('digestAt')) || null,
      vacationUntil: st.vacationUntil && todayISO() <= st.vacationUntil ? st.vacationUntil : null,
      gradesEvery: st.gradesEvery || (this.lite ? 60 : 15),
      captcha: !!(await this.s.get('captcha')),
    };
  },

  async memoryData(dbSize) {
    const groups = [
      ['🎓 Учёба: конспекты, презентации, тесты', /^(note:|nimg:|pres:|quiz:|job:|studyRate)/],
      ['🔤 Слова', /^(word:|wstat|wtr2?:|wllm|mig:wtr)/],
      ['🤖 ИИ', /^(ai|aimsgs|aiq|vq$)/],
      ['🔎 Поиск по книгам', /^(btx:|bix:|bookSearchQ|bsize:)/],
      ['📚 Книги и задачники', /^(book|bookjob|bookfail|bnt)/],
      ['📅 Расписание и оценки с сайта', /^(week:|q\d*:|qx\d*:|ctx|quarter|seenMarks|lastScores|snap:|old:|marksParser|lastCheck|lastGradesCheck)/],
      ['📖 Домашка', /^(myhw:|hwindex|hwstate|hw:)/],
      ['🎓 Допы, хобби, проекты, напоминания', /^(dop:|hobby:|proj:|rem:)/],
      ['🔑 Вход в eMaktab', /^(jar|auth|captcha|creds|keyHist|appNonce)$/],
      ['📊 Статистика и журналы', /^(stats:|log:)/],
      ['🎨 Иконки', /^(emojiMap|kbSig|kbMsg|uiRefreshAt)/],
      ['👥 Пользователи и пульт', /^(users|admins|strangers|blocked|pin|apwait|pinOk|apMsgs|apOpen|apnonce|appRate)/],
    ];
    const out = Object.fromEntries([...groups.map(([n]) => [n, 0]), ['⚙️ Настройки и прочее', 0]]);
    const parts = Object.fromEntries(Object.keys(out).map((n) => [n, {}])); // группа → {что: {n, bytes}}
    const put = (g, label, bytes) => { const x = (parts[g][label] ||= { n: 0, bytes: 0 }); x.n++; x.bytes += bytes; };
    // поиск по книгам — тысячи записей: не читаем их (бот не успевал), берём размер, записанный при сохранении
    const add = (k, v) => {
      const g = groups.find(([, re]) => re.test(k));
      const name = g ? g[0] : '⚙️ Настройки и прочее';
      const bytes = k.length + (ArrayBuffer.isView(v) || v instanceof ArrayBuffer ? v.byteLength : JSON.stringify(v ?? null).length); // фото — по размеру
      out[name] += bytes;
      put(name, /^book:/.test(k) && v?.name ? `«${String(v.name).slice(0, 40)}»` : memLabel(k), bytes);
    };
    for (const [start, end] of [[undefined, 'bix:'], ['bix;', 'btx:'], ['btx;', undefined]]) {
      for (const [k, v] of await this.s.list({ ...(start ? { start } : {}), ...(end ? { end } : {}) })) add(k, v);
    }
    for (const b of Object.values(Object.fromEntries(await this.s.list({ prefix: 'book:' })))) {
      if (b?.search) {
        const bytes = b.search.bytes || (b.search.words || 0) * 60;
        out['🔎 Поиск по книгам'] += bytes;
        put('🔎 Поиск по книгам', `«${String(b.name || b.id || 'книга').slice(0, 40)}»`, bytes);
      }
    }
    return { groups: out, parts, total: dbSize ?? Object.values(out).reduce((a, b) => a + b, 0) };
  },

  async fanOut(method, arg) {
    const users = await this.getUsers();
    for (const [id, rec] of Object.entries(users)) {
      try { await this.users(id, rec)[method](arg); } catch (e) { await this.logErr(`бот пользователя ${rec.name || id}`, e); }
    }
  },

  // Состояние бота блоками: вход, проверки
  statusLines(d) {
    if (!d) return '<blockquote>нет данных</blockquote>';
    const when = (x) => (typeof x === 'string' && !/^\d{4}-/.test(x) ? esc(x) : fmtT(x));
    if (d.mode === 'nosite') {
      return `<b>📝 Без сайта</b>\n<blockquote>🔔 сводка — ${d.digestAt ? fmtT(d.digestAt) : '—'}\n🏖 каникулы — ${d.vacationUntil ? `до ${ddmm(d.vacationUntil)}` : 'нет'}</blockquote>`;
    }
    const login = d.captcha ? '🔐 ждёт капчу' : d.paused ? `⚠️ пауза до ${localHM(d.pausedUntil)} (${esc(d.reason || '')})` : d.lastOk ? '✅ вход работает' : '— ещё не входил';
    return `<b>📒 eMaktab</b>\n<blockquote>${login}${d.lastOk ? `\nпоследний вход — ${fmtT(d.lastOk)}` : ''}\nвходов с паролем сегодня — ${d.loginsToday}</blockquote>\n`
      + `<b>⏱ Проверки</b>\n<blockquote>📝 оценки — каждые ${d.gradesEvery} мин, 8:00–23:00\n      последняя ${when(d.lastGradesCheck)}\n`
      + `📅 расписание — 4 раза в день\n      последняя ${when(d.lastCheck)}\n🔔 сводка — ${d.digestAt ? fmtT(d.digestAt) : '—'}\n`
      + `🏖 каникулы — ${d.vacationUntil ? `до ${ddmm(d.vacationUntil)}` : 'нет'}</blockquote>`;
  },

  // ---------- экраны и действия ----------
  async adminAction(chatId, role, data, msgId) {
    const [, act, a = '', b = '', c = ''] = data.split(':');
    const owner = role === 'owner';
    const show = async (text, rows) => {
      const markup = kb(rows);
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: chatId, message_id: msgId, text, parse_mode: 'HTML', reply_markup: markup });
        if (r?.ok !== false || /not modified/i.test(r?.description || '')) return;
        await this.tg.deleteMany(chatId, [msgId]).catch(() => {});
      }
      await this.tg.send(chatId, text, { reply_markup: markup });
    };
    const showRich = async (html, rows) => {
      const markup = kb(rows);
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: chatId, message_id: msgId, rich_message: { html }, reply_markup: markup });
        if (r?.ok !== false || /not modified/i.test(r?.description || '')) return;
        await this.tg.deleteMany(chatId, [msgId]).catch(() => {});
      }
      await this.tg.sendRich(chatId, html, { reply_markup: markup });
    };
    const pairs = (list) => { const out = []; for (let i = 0; i < list.length; i += 2) out.push(list.slice(i, i + 2)); return out; };
    const back = [btn('◀ Пульт', 'ap:home')];
    const deny = () => show('⛔ Это может только владелец.', [back]);
    const protect = (id) => String(id) === this.owner;
    const users = await this.getUsers();

    switch (act) {
      case 'home': {
        const d = await this.statusData();
        const today = await this.statsDay(todayISO());
        const ver = this.env.GIT_SHA ? `${this.env.GIT_SHA.slice(0, 7)}${this.env.DEPLOYED_AT ? ` от ${esc(this.env.DEPLOYED_AT.replace('_', ' '))}` : ''}` : '—';
        const ki = owner && this.keyInfo ? await this.keyInfo().catch(() => null) : null;
        const keyLine = ki ? `\n🔑 ключ паролей — ${ki.slots.length ? esc(ki.active) : 'ещё не создан'}` : '';
        const ai = this.env.AI ? await this.aiQuota('left').catch(() => null) : null;
        const p = Math.round((today.total / LIMIT_DAY) * 100);
        const bar = '▰'.repeat(Math.min(10, Math.round(p / 10))) + '▱'.repeat(10 - Math.min(10, Math.round(p / 10)));
        const text = `🛡 <b>Пульт</b>${owner ? '' : ' (админ)'}\n\n${this.statusLines(d)}\n`
          + `<b>🤖 Бот</b>\n<blockquote>📊 запросы сегодня — ${today.total.toLocaleString('ru')} из ${LIMIT_DAY.toLocaleString('ru')}\n<code>${bar}</code> ${p}%`
          + `${ai ? `\n🧠 ИИ осталось — быстрая ${ai.fast}, умная ${ai.smart}` : ''}`
          + `\n👥 пользователей — ${Object.keys(users).length}\n🏷 версия — ${ver}${keyLine}</blockquote>`;
        const rows = [
          [btn('👥 Пользователи', 'ap:users'), btn('🚪 Чужие', 'ap:str')],
          [btn('📊 Статистика', 'ap:stats'), btn('💾 Память', 'ap:mem')],
          [btn('📜 Журналы', 'ap:logs'), btn('⚙️ Действия', 'ap:acts')],
        ];
        if (owner) {
          rows.push([btn('🏖 Каникулы', 'ap:vac:me'), btn('⏱ Частота', 'ap:freq:me')]);
          rows.push([btn('🛡 Админы', 'ap:adms'), btn('📦 Экспорт', 'ap:export')]);
          rows.push([btn('🏷 Версия', 'ap:ver'), btn(ki?.slots.length ? '🔄 Сменить ключ' : '🔑 Создать ключ паролей', 'ap:key')]);
        }
        rows.push([btn('🔒 Выйти из пульта', 'ap:lock')]);
        return show(text, rows);
      }
      // --- ключ паролей: генерирует GitHub и кладёт прямо в Cloudflare (ни в GitHub, ни в чат он не попадает) ---
      case 'key': {
        if (!owner) return deny();
        const ki = this.keyInfo ? await this.keyInfo() : null;
        if (!ki) return show('Нет данных о ключах.', [back]);
        return show(`🔑 <b>${ki.slots.length ? 'Сменить' : 'Создать'} ключ паролей</b>\n\n`
          + 'GitHub сгенерирует случайный ключ и запишет его прямо в секреты Cloudflare. Ни в GitHub, ни в чат, ни мне он не попадает — '
          + 'запоминать его не нужно.\n\nПароли пользователей сами перешифруются новым ключом. Старый ключ остаётся во второй ячейке, '
          + 'пока все не перешифруются.', [[btn('✅ Да, запустить', 'ap:keygo')], back]);
      }
      case 'keygo': {
        if (!owner) return deny();
        if (!this.env.GH_TOKEN) return show('Нужен ключ GitHub (секрет GH_TOKEN).', [back]);
        const last = (await this.s.get('keygenAt')) || 0;
        if (Date.now() - last < 10 * 60 * 1000) return show('⏳ Генератор уже запущен — подожди пару минут, я напишу.', [back]);
        const ki = await this.keyInfo();
        // какой ячейкой пользуются пароли сейчас — её не трогаем
        const used = new Set();
        for (const [id, rec] of Object.entries(users)) {
          const fp = await this.users(id, rec).userKeyFp().catch(() => null);
          if (!fp) continue;
          const slot = ki.slots.find((x) => x.fp === fp);
          used.add(slot ? slot.name : 'token');
        }
        const names = ['CREDS_KEY', 'CREDS_KEY_2'];
        const free = names.filter((n) => !ki.slots.find((x) => x.name === n)).concat(names.filter((n) => ki.slots.find((x) => x.name === n)))
          .filter((n) => !used.has(n) && n !== (ki.pinned ? ki.active : null));
        if (!free.length) {
          return show('⚠️ Сейчас пароли зашифрованы обеими ячейками — новый ключ некуда положить без потерь. '
            + 'Подожди 15 минут (все перешифруются на активный ключ) и нажми ещё раз.', [back]);
        }
        const r = await this.ghDispatch('keygen.yml', { slot: free[0] });
        if (!r.ok) return show(`⚠️ Не запустилось: ${esc(r.error)}`, [back]);
        await this.s.put('keygenAt', Date.now());
        await this.audit(chatId, `запустил генератор ключа паролей (${free[0]})`);
        return show(`⏳ Запустил генератор (ячейка ${free[0]}). Через 1–2 минуты пришлю, что ключ записан и пароли перешифрованы.`, [back]);
      }
      case 'lock':
        await this.closePanel(chatId);
        return;

      // --- пользователи ---
      case 'users': {
        const list = Object.values(users);
        const html = `<p><b>👥 Пользователи с доступом · ${list.length}</b></p>`
          + (list.length ? peopleTable(list, 'Доступ', (r) => `${r.mode === 'nosite' ? '📝' : '📒'} ${r.until ? `⏳ ${leftText(r.until)}` : '∞'}`)
            : '<p>Пока никого.</p>')
          + '<p><i>📒 с дневником · 📝 без сайта · ⏳ сколько осталось · ∞ бессрочно. Нажми на человека — срок, частота, каникулы, данные.</i></p>';
        const rows = pairs(list.map((r) => btn(`${r.mode === 'nosite' ? '📝' : '📒'} ${r.name || r.id}`.slice(0, 40), `ap:u:${r.id}`)));
        rows.push([btn('➕ Добавить по ID', 'ap:addid'), ...back]);
        return showRich(html, rows);
      }
      case 'addid':
        await this.s.put(`apwait:${chatId}`, { kind: 'addid' });
        return show('➕ Пришли Telegram ID человека (только цифры). Узнать свой ID человек может у @userinfobot.', [back]);
      case 'card': { // ID без доступа: дать доступ / блок
        if (users[a]) return this.adminAction(chatId, role, `ap:u:${a}`, msgId);
        if (protect(a)) return show('Это владелец бота.', [back]);
        const s = ((await this.s.get('strangers')) || {})[a];
        const blocked = ((await this.s.get('blocked')) || {})[a];
        const text = `🚪 <b>${s ? nameOf(s) : 'ID'}</b> ${s?.username ? `@${esc(s.username)} ` : ''}<code>${a}</code>\n`
          + `${s ? `Писал(а): ${s.count} раз, последний ${fmtT(s.last)}\n` : 'Боту ещё не писал(а).\n'}${blocked ? '⛔ Заблокирован(а)' : ''}`;
        const rows = blocked ? [[btn('🔓 Разблокировать', `ap:unblock:${a}`)]]
          : [[btn('📒 Доступ с дневником', `ap:grant:${a}:full`)], [btn('📝 Доступ без сайта', `ap:grant:${a}:nosite`)], [btn('⛔ Заблокировать', `ap:block:${a}`)]];
        rows.push([btn('◀ Чужие', 'ap:str')]);
        return show(text, rows);
      }
      case 'grant': {
        if (protect(a)) return show('Это владелец бота.', [back]);
        if (((await this.s.get('blocked')) || {})[a]) return show('Сначала разблокируй.', [back]);
        const mode = b === 'nosite' ? 'nosite' : 'full';
        const isNew = !users[a];
        const s = ((await this.s.get('strangers')) || {})[a] || {};
        const rec = { ...(users[a] || {}), id: a, name: users[a]?.name || s.name || '', username: users[a]?.username || s.username || '', mode, addedBy: users[a]?.addedBy || chatId, at: users[a]?.at || Date.now() };
        users[a] = rec;
        await this.s.put('users', users);
        await this.users(a, rec).userSetup(a, mode, rec.name, !!rec.legacy);
        await this.audit(chatId, `дал доступ ${rec.name || a} (${mode === 'nosite' ? 'без сайта' : 'с дневником'})`);
        if (!owner) await this.tg.send(this.owner, `🛡 Админ ${nameOf((await this.getAdmins())[chatId])} дал доступ: ${nameOf(rec)} (${mode === 'nosite' ? 'без сайта' : 'с дневником'}).`);
        await this.logEv(`доступ: ${rec.name || a}`);
        return this.adminAction(chatId, role, isNew ? `ap:term:${a}:new` : `ap:u:${a}`, msgId); // новому — сразу спросить срок
      }
      case 'u': {
        const r = users[a];
        if (!r) return this.adminAction(chatId, role, `ap:card:${a}`, msgId);
        const st = await this.users(a, r).userStatus().catch(() => null);
        const adm = (await this.getAdmins())[a];
        const text = `👤 <b>${nameOf(r)}</b>${r.username ? ` @${esc(r.username)}` : ''} <code>${a}</code>${adm ? ' · 🛡 админ' : ''}\n`
          + `\n<b>🔐 Доступ</b>\n<blockquote>${r.mode === 'nosite' ? '📝 без сайта' : '📒 с дневником'}${r.mode !== 'nosite' && st && !st.hasCreds ? ' (ещё не ввёл логин)' : ''}\nвыдан ${fmtT(r.at)}\n${r.until ? `⏳ до ${fmtT(r.until)} (ещё ${leftText(r.until)})` : '♾ бессрочно'}</blockquote>\n${this.statusLines(st)}`;
        const rows = [
          [btn(r.mode === 'nosite' ? '📒 Включить дневник' : '📝 Сделать «без сайта»', `ap:grant:${a}:${r.mode === 'nosite' ? 'full' : 'nosite'}`)],
          [btn('🔄 Проверить сейчас', `ap:ucheck:${a}`), btn('🏖 Каникулы', `ap:vac:${a}`)],
          [btn('⏱ Частота', `ap:freq:${a}`), btn('⏳ Срок доступа', `ap:term:${a}`)],
        ];
        if (owner) {
          rows.push([btn('📊 Её/его оценки', `ap:ugrades:${a}`), btn('🚪 Выйти из eMaktab', `ap:ulogout:${a}`)]);
          if (r.mode !== 'nosite') rows.push([btn('📥 Оценки в Excel', `ap:xp:${a}`), btn('📤 Сырые данные', `ap:udump:${a}`)]);
          rows.push([btn(adm ? '🗑 Снять админку' : '🛡 Сделать админом', adm ? `ap:rmadm:${a}` : `ap:mkadm:${a}`), btn('🧹 Стереть данные', `ap:wipeq:${a}`)]);
        }
        if (owner || !adm) rows.push([btn('⛔ Забрать доступ', `ap:revq:${a}`)]);
        rows.push([btn('◀ Пользователи', 'ap:users')]);
        return show(text, rows);
      }
      case 'revq':
        return show(`⛔ Забрать доступ у ${nameOf(users[a])}? Все его данные в боте (домашка, допы, вход в eMaktab) удалятся.`,
          [[btn('Да, забрать', `ap:rev:${a}`), btn('Отмена', `ap:u:${a}`)]]);
      case 'rev': {
        const r = users[a];
        if (!r) return this.adminAction(chatId, role, 'ap:users', msgId);
        if (!owner && (await this.getAdmins())[a]) return deny();
        await this.users(a, r).userRevoke().catch(() => {});
        delete users[a];
        await this.s.put('users', users);
        await this.releaseDiary(a);
        await this.audit(chatId, `забрал доступ у ${r.name || a}`);
        if (!owner) await this.tg.send(this.owner, `🛡 Админ ${nameOf((await this.getAdmins())[chatId])} забрал доступ у ${nameOf(r)}.`);
        return this.adminAction(chatId, role, 'ap:users', msgId);
      }
      case 'term': {
        const r = users[a];
        if (!r) return this.adminAction(chatId, role, 'ap:users', msgId);
        if (!owner && (await this.getAdmins())[a]) return deny();
        const t = (x, v) => btn(x, `ap:tset:${a}:${v}`);
        return show(`${b === 'new' ? `✅ Доступ для ${nameOf(r)} выдан.\n\n⏳ <b>На какой срок?</b>` : `⏳ <b>Срок доступа</b> — ${nameOf(r)}\nСейчас: ${r.until ? `до ${fmtT(r.until)} (ещё ${leftText(r.until)})` : '♾ бессрочно'}`}\n\n`
          + 'Когда срок выйдет, доступ закроется сам, данные удалятся. За сутки человек получит предупреждение.',
        [[t('1 час', '1ч'), t('1 день', '1д'), t('1 неделя', '1н')], [t('1 месяц', '1мес'), t('3 месяца', '3мес'), t('1 год', '1г')],
          [t('♾ Бессрочно', '0'), btn('✏️ Своё', `ap:tcustom:${a}`)], [btn('◀ Назад', `ap:u:${a}`)]]);
      }
      case 'tcustom':
        await this.s.put(`apwait:${chatId}`, { kind: 'term', target: a });
        return show('✏️ Напиши срок: например <code>45м</code>, <code>6ч</code>, <code>3д</code>, <code>2нед</code>, <code>4мес</code>, <code>2г</code>.', [[btn('◀ Назад', `ap:term:${a}`)]]);
      case 'tset': {
        const r = users[a];
        if (!r) return this.adminAction(chatId, role, 'ap:users', msgId);
        if (!owner && (await this.getAdmins())[a]) return deny();
        const until = b === '0' ? null : parseTerm(b);
        if (b !== '0' && !until) return show('Не понял срок.', [[btn('◀ Назад', `ap:term:${a}`)]]);
        const had = !!r.until;
        if (until) { r.until = until; r.termAt = Date.now(); r.warned = false; } else { delete r.until; delete r.termAt; delete r.warned; }
        users[a] = r;
        await this.s.put('users', users);
        await this.arm();
        const what = until ? `до ${fmtT(until)}` : 'бессрочно';
        await this.audit(chatId, `срок доступа ${r.name || a}: ${what}`);
        if (!owner) await this.tg.send(this.owner, `🛡 Админ ${nameOf((await this.getAdmins())[chatId])} поставил срок доступа ${nameOf(r)}: ${what}.`);
        if (until || had) await this.tg.send(a, until ? `⏳ Доступ к боту открыт до ${fmtT(until)}.` : '♾ Доступ к боту теперь бессрочный.').catch(() => {});
        return this.adminAction(chatId, role, `ap:u:${a}`, msgId);
      }
      case 'wipeq':
        if (!owner) return deny();
        return show(`🧹 Стереть все данные ${nameOf(users[a])} в боте? Домашка, допы, проекты, вход в eMaktab и настройки удалятся. Доступ останется.`,
          [[btn('Да, стереть', `ap:wipe:${a}`), btn('Отмена', `ap:u:${a}`)]]);
      case 'wipe': {
        if (!owner || !users[a]) return deny();
        await this.users(a, users[a]).userWipe().catch(() => {});
        await this.releaseDiary(a);
        await this.audit(chatId, `стёр данные ${users[a].name || a}`);
        await this.tg.send(a, '🧹 Твои данные в боте стёрты. Доступ остался: нажми /start, чтобы начать заново.', { reply_markup: { remove_keyboard: true } }).catch(() => {});
        return this.adminAction(chatId, role, `ap:u:${a}`, msgId);
      }
      case 'ucheck': {
        const r = await this.users(a, users[a]).userCheck().catch((e) => String(e.message || e));
        await this.tg.send(chatId, r === true ? '✅ Проверил.' : `⚠️ ${esc(String(r))}`);
        return this.adminAction(chatId, role, `ap:u:${a}`, msgId);
      }
      case 'ugrades': {
        if (!owner) return deny();
        const st = await this.settings();
        const mode = st.emojiTables === true ? 1 : Number(st.emojiTables) || 0;
        const html = await this.users(a, users[a]).userPanel(mode).catch((e) => `⚠️ ${esc(String(e.message || e))}`);
        await this.tg.sendRich(chatId, `<h2>👤 ${nameOf(users[a])}</h2>${html}`);
        return true;
      }
      // выгрузка оценок пользователя в Excel: год → четверть
      case 'xp': case 'xy': case 'xq': {
        if (!owner) return deny();
        if (!users[a]) return this.adminAction(chatId, role, 'ap:users', msgId);
        const stub = this.users(a, users[a]);
        const years = await stub.userExportYears().catch(() => []);
        if (!years.length) return show('⚠️ Не получилось взять список лет с сайта (нет входа или сайт не ответил).', [[btn('◀ Назад', `ap:u:${a}`)]]);
        const pre = `ap:x`;
        const fix = (rows) => rows.map((r) => r.map((x) => ({ ...x, callback_data: x.callback_data.replace(/^ap:x(.)\:/, `ap:x$1:${a}:`) })));
        if (act === 'xp') {
          const sc = this.exportYearsScreen(years, pre);
          return show(`${sc.text.replace('Скачать оценки</b>', `Оценки: ${nameOf(users[a])}</b>`)}`, [...fix(sc.rows), [btn('◀ Назад', `ap:u:${a}`)]]);
        }
        if (act === 'xy') {
          const y = years[Number(b)];
          if (!y) return this.adminAction(chatId, role, `ap:xp:${a}`, msgId);
          const sc = this.exportQuarterScreen(y, pre);
          return show(sc.text, [...fix(sc.rows), [btn('◀ Годы', `ap:xp:${a}`)]]);
        }
        await this.tg.send(chatId, '⏳ Собираю оценки…');
        const res = await stub.userExport(b, c).catch((e) => ({ error: String(e.message || e) }));
        await this.sendExport(chatId, res);
        await this.audit(chatId, `скачал оценки ${users[a]?.name || a}`);
        return true;
      }
      case 'udump': {
        if (!owner) return deny();
        const json = await this.users(a, users[a]).userDump().catch((e) => null);
        if (!json) return void await this.tg.send(chatId, '⚠️ Не получилось взять данные с сайта (нет входа или сайт не ответил).');
        await this.tg.sendFileBytes(chatId, new TextEncoder().encode(json), 'оценки.json', `📤 Сырые данные оценок с сайта — ${users[a]?.name || users[a]?.username || 'пользователь'}`, 'application/json');
        await this.audit(chatId, `выгрузил данные оценок ${users[a]?.name || a}`);
        return true;
      }
      case 'ulogout': {
        if (!owner) return deny();
        await this.users(a, users[a]).userLogout();
        await this.audit(chatId, `стёр сессию eMaktab у ${users[a]?.name || a}`);
        await this.tg.send(chatId, '🚪 Сессию eMaktab стёр — при следующей проверке бот войдёт заново.');
        return true;
      }

      // --- чужие и блок ---
      case 'str': {
        const st = (await this.s.get('strangers')) || {};
        const blocked = (await this.s.get('blocked')) || {};
        const list = Object.values(st).filter((s) => !users[s.id]).sort((x, y) => y.last - x.last).slice(0, 20);
        const html = `<p><b>🚪 Писали боту без доступа · ${list.length}</b></p>`
          + (list.length ? peopleTable(list, 'Писал(а)', (x) => `${blocked[x.id] ? '⛔ ' : ''}${x.count}× · ${fmtT(x.last).split(' ')[0]}`)
            : '<p>Никто.</p>')
          + '<p><i>Нажми на человека — дать доступ или заблокировать.</i></p>';
        const rows = pairs(list.map((s) => btn(`${blocked[s.id] ? '⛔ ' : ''}${s.name || s.username || s.id}`.slice(0, 40), `ap:card:${s.id}`)));
        rows.push([btn('➕ По ID', 'ap:addid'), ...back]);
        return showRich(html, rows);
      }
      case 'block': case 'unblock': {
        if (protect(a)) return show('Владельца заблокировать нельзя.', [back]);
        if (act === 'block' && (await this.getAdmins())[a] && !owner) return deny();
        const blocked = (await this.s.get('blocked')) || {};
        if (act === 'block') {
          blocked[a] = { at: Date.now(), by: chatId };
          if (users[a]) { await this.users(a, users[a]).userRevoke().catch(() => {}); delete users[a]; await this.s.put('users', users); }
          if (owner) { const admins = await this.getAdmins(); if (admins[a]) { delete admins[a]; await this.s.put('admins', admins); } }
        } else delete blocked[a];
        await this.s.put('blocked', blocked);
        await this.audit(chatId, `${act === 'block' ? 'заблокировал' : 'разблокировал'} ${a}`);
        return this.adminAction(chatId, role, `ap:card:${a}`, msgId);
      }

      // --- админы (только владелец) ---
      case 'adms': {
        if (!owner) return deny();
        const admins = await this.getAdmins();
        const list = Object.values(admins);
        const text = `🛡 <b>Админы</b>: ${list.length}\n\nАдмины видят пульт, дают и забирают обычный доступ. Назначать админов, экспорт и чужие оценки — только ты.\n\n`
          + (list.map((x) => `• ${nameOf(x)} <code>${x.id}</code>${x.locked ? ' 🔒' : ''}${x.pin ? '' : ' (PIN ещё не задан)'}`).join('\n') || 'Пока никого.');
        const rows = list.map((x) => [btn(`${x.locked ? '🔒 ' : ''}${x.name || x.id}`.slice(0, 40), `ap:adm:${x.id}`)]);
        rows.push([btn('➕ Админ по ID', 'ap:addadm')], back);
        return show(text, rows);
      }
      case 'addadm':
        if (!owner) return deny();
        await this.s.put(`apwait:${chatId}`, { kind: 'addadmin' });
        return show('➕ Пришли Telegram ID нового админа.', [back]);
      case 'adm': {
        if (!owner) return deny();
        const x = (await this.getAdmins())[a];
        if (!x) return this.adminAction(chatId, role, 'ap:adms', msgId);
        const rows = [];
        if (x.locked) rows.push([btn('🔓 Разблокировать', `ap:unlock:${a}`)]);
        rows.push([btn('🔑 Сбросить его PIN', `ap:rstpin:${a}`), btn('🗑 Снять админку', `ap:rmadm:${a}`)], [btn('◀ Админы', 'ap:adms')]);
        return show(`🛡 <b>${nameOf(x)}</b> <code>${a}</code>\nАдмин с ${fmtT(x.at)}${x.locked ? '\n🔒 Заблокирован (3 неверных PIN)' : ''}`, rows);
      }
      case 'mkadm': {
        if (!owner) return deny();
        if (protect(a)) return show('Ты и так владелец 🙂', [back]);
        if (((await this.s.get('blocked')) || {})[a]) return show('Этот ID заблокирован.', [back]);
        const admins = await this.getAdmins();
        const s = ((await this.s.get('strangers')) || {})[a] || users[a] || {};
        admins[a] = { id: a, name: s.name || '', username: s.username || '', at: Date.now(), pin: null, locked: false };
        await this.s.put('admins', admins);
        await this.setAdminCommands(a);
        await this.audit(chatId, `назначил админом ${s.name || a}`);
        await this.tg.send(a, '🛡 Тебе открыли пульт бота: команда /pult. При первом входе придумай PIN.').catch(() => {});
        return this.adminAction(chatId, role, `ap:adm:${a}`, msgId);
      }
      case 'rmadm': {
        if (!owner) return deny();
        const admins = await this.getAdmins();
        const x = admins[a];
        delete admins[a];
        await this.s.put('admins', admins);
        await this.s.delete(`pinOk:${a}`);
        await this.setAdminCommands(a);
        await this.audit(chatId, `снял админку ${x?.name || a}`);
        return this.adminAction(chatId, role, 'ap:adms', msgId);
      }
      case 'unlock': case 'rstpin': {
        if (!owner) return deny();
        const admins = await this.getAdmins();
        if (admins[a]) {
          admins[a].locked = false;
          if (act === 'rstpin') admins[a].pin = null;
          else if (admins[a].pin) admins[a].pin.fails = 0;
          await this.s.put('admins', admins);
          await this.audit(chatId, `${act === 'unlock' ? 'разблокировал' : 'сбросил PIN'} админа ${admins[a].name || a}`);
        }
        return this.adminAction(chatId, role, `ap:adm:${a}`, msgId);
      }

      // --- статистика, память, журналы ---
      case 'stats': {
        const month = todayISO().slice(0, 7);
        const st = (await this.s.get(`stats:${month}`)) || {};
        const today = st[todayISO()] || { total: 0, src: {} };
        const sum = {};
        let monthTotal = 0;
        for (const d of Object.values(st)) { monthTotal += d.total; for (const [k, v] of Object.entries(d.src)) sum[k] = (sum[k] || 0) + v; }
        const label = (k) => (k === 'owner' ? 'Ты' : k === 'cron' ? 'Проверки по расписанию' : k === 'books' ? 'Книги' : k === 'deploy' ? 'Обновления бота'
          : k.startsWith('u:') ? (users[k.slice(2)] ? 'Пользователи' : 'Чужие') : esc(k));
        const merged = {}, perUser = {};
        for (const [k, v] of Object.entries(sum)) {
          merged[label(k)] = (merged[label(k)] || 0) + v;
          if (k.startsWith('u:') && users[k.slice(2)]) perUser[nameOf(users[k.slice(2)])] = (perUser[nameOf(users[k.slice(2)])] || 0) + v;
        }
        const share = (v) => { const q = (v / (monthTotal || 1)) * 100; return q < 1 ? '&lt;1%' : `${Math.round(q)}%`; };
        const trs = Object.entries(merged).sort((x, y) => y[1] - x[1]).map(([k, v]) => `<tr><td>${k}</td><td>${v.toLocaleString('ru')}</td><td>${share(v)}</td></tr>`).join('');
        const pct = ((today.total / LIMIT_DAY) * 100).toFixed(1).replace('.', ',');
        return showRich('<p><b>📊 Запросы к боту</b></p>'
          + `<table bordered><tr><td>Сегодня</td><td><b>${today.total.toLocaleString('ru')}</b> из ${LIMIT_DAY.toLocaleString('ru')} · ${pct}%</td></tr>`
          + `<tr><td>За месяц</td><td><b>${monthTotal.toLocaleString('ru')}</b></td></tr></table>`
          + (trs ? `<p><b>Кто потратил за месяц</b></p><table bordered><tr><th>Кто</th><th>Запросов</th><th>Доля</th></tr>${trs}</table>` : '')
          + (Object.keys(perUser).length ? `<details><summary>Пользователи — по каждому</summary><table bordered>${Object.entries(perUser).sort((x, y) => y[1] - x[1])
            .map(([k, v]) => `<tr><td>${k}</td><td>${v.toLocaleString('ru')}</td></tr>`).join('')}</table></details>` : '')
          + '<blockquote>Бесплатный лимит Cloudflare — 100 000 запросов в день, сбрасывается каждый день.</blockquote>', [back]);
      }
      case 'mem': {
        const GB = 1024 ** 3;
        const pct = (part, whole) => { const p = (part / whole) * 100; return p < 1 ? '&lt;1%' : `${Math.round(p)}%`; };
        const bar = (part, whole, n = 10) => { const f = Math.min(n, Math.round((part / whole) * n)); return '▰'.repeat(f) + '▱'.repeat(n - f); };
        // что внутри бота — как раньше: значок и название, ниже шкала, размер и доля (всё в одной открывашке)
        const inside = (m) => {
          const sum = Object.values(m.groups).reduce((a, b) => a + b, 0) || 1;
          const parts = Object.entries(m.groups).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1])
            .map(([k, v]) => `<p>${k}</p><p><code>${bar(v, sum)}</code> <b>${kbSize(v)}</b> · ${pct(v, sum)}</p>`).join('');
          return `<p><code>${bar(m.total, GB)}</code> ${pct(m.total, GB)} от 1 ГБ</p>${parts ? `<p><b>Из чего состоит</b></p>${parts}` : ''}`;
        };
        const mine = await this.memoryData(this.dbSize?.());
        let html = '<p><b>💾 Память бота</b></p>'
          + `<details><summary>Твой бот — <b>${kbSize(mine.total)}</b> из 1 ГБ · ${pct(mine.total, GB)}</summary>${inside(mine)}</details>`;
        const others = [];
        for (const [id, r] of Object.entries(users)) {
          const m = await this.users(id, r).userMemory().catch(() => null);
          if (m) others.push(`<details><summary>👤 ${nameOf(r)} — <b>${kbSize(m.total)}</b> · ${pct(m.total, GB)}</summary>${inside(m)}</details>`);
        }
        if (others.length) html += '<p><b>Пользователи</b> — у каждого свой 1 ГБ</p>' + others.join('');
        return showRich(html, [back]);
      }
      case 'logs':
        return show('📜 <b>Журналы</b>', [[btn('⚠️ Ошибки', 'ap:lerr'), btn('📝 События', 'ap:lev')], ...(owner ? [[btn('🛡 Действия админов', 'ap:laud')]] : []), back]);
      case 'lerr': case 'lev': case 'laud': {
        if (act === 'laud' && !owner) return deny();
        const key = { lerr: 'log:err', lev: 'log:ev', laud: 'log:audit' }[act];
        const list = ((await this.s.get(key)) || []).slice(0, 40);
        const admins = await this.getAdmins();
        const who = (id) => (id === this.owner ? 'Owner' : id === 'github' ? 'GitHub' : `admin ${admins[id]?.username ? `@${esc(admins[id].username)}` : nameOf(admins[id] || { id })}`);
        const human = (t) => esc(String(t || '')).replace(/действие: (\w+)/, (m0, k) => `действие: ${ACT_NAMES[k] || k}`);
        const days = byDays(list.map((x) => ({ at: x.at, html: `<b>${localHM(x.at)}</b> — ${act === 'lerr' ? `<b>${esc(x.where)}</b>: ${esc(x.msg)}` : act === 'laud' ? `${who(x.by)}: ${human(x.action)}` : esc(x.text)}` })));
        return showRich(`<p><b>📜 ${{ lerr: 'Ошибки', lev: 'События', laud: 'Действия админов' }[act]}</b></p>${days || '<p>Пусто.</p>'}`, [[btn('◀ Журналы', 'ap:logs')]]);
      }

      // --- действия ---
      case 'acts': {
        const rows = [[btn('🔄 Проверить сейчас', 'ap:do:check'), btn('🔑 Войти заново', 'ap:do:relogin')],
          [btn('🧹 Очистить кэш', 'ap:do:cache')]];
        if (owner) rows.push([btn('🔔 Сводка сейчас', 'ap:do:digest'), btn('🚪 Выйти из eMaktab', 'ap:do:logout')]);
        rows.push(back);
        return show('⚙️ <b>Действия</b> (с твоим ботом)', rows);
      }
      case 'do': {
        if ((a === 'digest' || a === 'logout') && !owner) return deny();
        let msg = '';
        if (a === 'check') {
          try { await this.check(); await this.checkGrades(); msg = '✅ Проверил расписание и оценки.'; } catch (e) { msg = `⚠️ ${esc(String(e.message || e))}`; }
        } else if (a === 'relogin') {
          try { await this.relogin({ force: true }); msg = '✅ Вошёл в eMaktab.'; } catch { msg = '⚠️ Не вошёл — подробности в сообщении бота выше.'; }
        } else if (a === 'cache') {
          let n = 0;
          for (const [k] of await this.s.list()) if (/^(week:|q:|ctx|emojiMap)/.test(k)) { await this.s.delete(k); n++; }
          msg = `🧹 Очистил кэш: ${n} записей. Данные заново подтянутся с сайта.`;
        } else if (a === 'digest') {
          await this.sendDigest({ auto: false }); msg = '🔔 Сводку отправил.';
        } else if (a === 'logout') {
          await this.s.delete('jar'); await this.s.delete('auth'); msg = '🚪 Сессию eMaktab стёр — бот войдёт заново при следующей проверке.';
        }
        await this.audit(chatId, `действие: ${ACT_NAMES[a] || a}`);
        await this.tg.send(chatId, msg);
        return true;
      }

      // --- каникулы и частота (me — твой бот, иначе ID пользователя) ---
      case 'vac': {
        if (a === 'me' && !owner) return deny();
        const target = a;
        const rows = [
          [btn('До конца недели', `ap:vacset:${target}:week`), btn('7 дней', `ap:vacset:${target}:7`)],
          [btn('14 дней', `ap:vacset:${target}:14`), btn('До даты…', `ap:vacdate:${target}`)],
          [btn('❌ Выключить', `ap:vacset:${target}:off`)],
          [target === 'me' ? back[0] : btn('◀ Назад', `ap:u:${target}`)],
        ];
        return show('🏖 <b>Каникулы</b>\n\nНе приходят школьные уведомления и не проверяется сайт. Допы, хобби, проекты и напоминания приходят как обычно.', rows);
      }
      case 'vacdate':
        await this.s.put(`apwait:${chatId}`, { kind: 'vacdate', target: a });
        return show('🏖 До какого числа? Напиши так: 25.12', [back]);
      case 'vacset': {
        if (a === 'me' && !owner) return deny();
        const t = todayISO();
        const until = b === 'off' ? null : b === 'week' ? addDays(t, 6 - ((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7)) : /^\d+$/.test(b) ? addDays(t, Number(b) - 1) : b;
        if (a === 'me') await this.s.put('settings', { ...(await this.settings()), vacationUntil: until });
        else await this.users(a, users[a]).userSettings({ vacationUntil: until });
        await this.audit(chatId, `каникулы ${a === 'me' ? 'у владельца' : `у ${users[a]?.name || a}`}: ${until ? `до ${ddmm(until)}` : 'выкл'}`);
        await this.tg.send(chatId, until ? `🏖 Каникулы до ${ddmm(until)} включительно.` : '🏖 Каникулы выключены.');
        return this.adminAction(chatId, role, a === 'me' ? 'ap:home' : `ap:u:${a}`, msgId);
      }
      case 'freq': {
        if (a === 'me' && !owner) return deny();
        const rows = [[15, 30, 60].map((n) => btn(`${n} мин`, `ap:freqset:${a}:${n}`)), [a === 'me' ? back[0] : btn('◀ Назад', `ap:u:${a}`)]];
        return show('⏱ <b>Как часто проверять оценки</b> (с 8:00 до 23:00)\n\nРеже — меньше запросов и заходов на сайт, но оценки приходят позже.', rows);
      }
      case 'freqset': {
        if (a === 'me' && !owner) return deny();
        const n = [15, 30, 60].includes(Number(b)) ? Number(b) : 15;
        if (a === 'me') await this.s.put('settings', { ...(await this.settings()), gradesEvery: n });
        else await this.users(a, users[a]).userSettings({ gradesEvery: n });
        await this.audit(chatId, `частота оценок ${a === 'me' ? 'у владельца' : `у ${users[a]?.name || a}`}: ${n} мин`);
        await this.tg.send(chatId, `⏱ Оценки — каждые ${n} мин.`);
        return this.adminAction(chatId, role, a === 'me' ? 'ap:home' : `ap:u:${a}`, msgId);
      }

      // --- экспорт и версия (только владелец) ---
      case 'export': {
        if (!owner) return deny();
        const skip = /^(jar|auth|captcha|creds|week:|q:|ctx|emojiMap|stats:|log:|pin|pinOk|apwait|hwindex)/;
        const data = {};
        for (const [k, v] of await this.s.list()) if (!skip.test(k)) data[k] = v;
        const json = JSON.stringify({ exported: new Date().toISOString(), data }, null, 1);
        await this.tg.sendFileBytes(chatId, new TextEncoder().encode(json), `emaktab-${todayISO()}.json`,
          '📦 Твои данные из бота: домашка, допы, хобби, проекты, напоминания, книги (оглавления), настройки, пользователи. Без паролей и кэша.', 'application/json');
        await this.audit(chatId, 'экспорт данных');
        return true;
      }
      case 'ver': {
        if (!owner) return deny();
        let log = '';
        if (this.env.GH_TOKEN) {
          try {
            const r = await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/commits?per_page=40`, {
              headers: { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot' },
            });
            const list = await r.json();
            // «Книги: что-то» → часть жирным; когда — по Ташкенту
            log = byDays(list.map((c) => {
              const t = esc(c.commit.message.split('\n')[0].slice(0, 120));
              const m = t.match(/^([А-ЯЁA-Z][^:]{1,20}):\s*(.+)$/);
              return { at: Date.parse(c.commit.author?.date || c.commit.committer?.date) || 0, html: m ? `<b>${m[1]}</b>: ${m[2]}` : t };
            }));
          } catch { log = ''; }
        }
        return showRich(`<p><b>🏷 Версия</b> <code>${esc((this.env.GIT_SHA || '—').slice(0, 7))}</code>${this.env.DEPLOYED_AT ? ` · выложена ${esc(this.env.DEPLOYED_AT.replace('_', ' '))}` : ''}</p>`
          + `<p><b>Что нового — по дням</b></p>${log || '<p>—</p>'}`, [back]);
      }
      default:
        return this.adminAction(chatId, role, 'ap:home', msgId);
    }
  },

  async statsDay(day) {
    const st = (await this.s.get(`stats:${day.slice(0, 7)}`)) || {};
    return st[day] || { total: 0, src: {} };
  },

  // Команда /pult видна в меню только владельцу и админам
  // /pult — скрытая команда: в меню её нет ни у кого. Убираем личное меню (если когда-то было) — остаётся общее.
  async setAdminCommands(chatId) {
    return this.tg.call('deleteMyCommands', { scope: { type: 'chat', chat_id: Number(chatId) } }).catch(() => {});
  },
};
