// Локальная проверка бота на настоящих данных eMaktab (сохранённых разведчиком).
// Поднимает поддельные eMaktab и Telegram и прогоняет основные сценарии.
// Запуск: node test/run.js <папка_с_данными_разведчиков>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { BotLogic } from '../src/logic.js';
import { todayISO } from '../src/time.js';

const DATA = process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures');
const PORT = 8777;
const loginHtml = fs.readFileSync(path.join(DATA, 'login.html'), 'utf8');
const marksHtml = fs.readFileSync(path.join(DATA, 'marks.html'), 'utf8');
const diary = JSON.parse(fs.readFileSync(path.join(DATA, 'diary_long.json'), 'utf8'));
// для теста берём насыщенную 1-ю четверть, но с датами 2-й
const quarter1 = JSON.parse(fs.readFileSync(path.join(DATA, 'quarter_1.json'), 'utf8'));
const quarter2 = JSON.parse(fs.readFileSync(path.join(DATA, 'quarter_2.json'), 'utf8'));

const server = { sessions: new Set(), password: 'secret', calls: [], msgId: 100, mutate: null, logins: 0, captcha: false, capN: 0, capIds: new Set(), gh: [] };

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => c.split('=')));
}

http.createServer((req, res) => {
  const host = req.headers.host.split(':')[0];
  const url = new URL(req.url, `http://${req.headers.host}`);
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, data, type = 'text/html; charset=utf-8', extra = {}) => {
      res.writeHead(code, { 'Content-Type': type, ...extra });
      res.end(typeof data === 'string' ? data : JSON.stringify(data));
    };
    // ---- GitHub ----
    if (url.pathname.startsWith('/gh/')) {
      server.gh.push({ method: req.method, path: url.pathname, body: body ? JSON.parse(body) : null });
      const hook = server.ghHook?.(req.method, decodeURIComponent(url.pathname), body ? JSON.parse(body) : null);
      if (hook) return send(hook[0], hook[1], 'application/json');
      if (req.method === 'GET' && server.ghRelease && url.pathname.endsWith('/releases/tags/books')) return send(200, server.ghRelease, 'application/json');
      if (req.method === 'GET' && server.ghRuns && url.pathname.endsWith('/books.yml/runs')) return send(200, server.ghRuns, 'application/json');
      if (req.method === 'GET' && server.ghBusy && url.pathname.endsWith('/contents/books.json')) return send(200, JSON.stringify(server.ghBusy), 'application/json');
      if (req.method === 'GET') return url.pathname.endsWith('/heads/main') ? send(200, { object: { sha: 'm1' } }, 'application/json') : send(404, {}, 'application/json');
      return send(204, '');
    }
    // ---- Telegram ----
    if (url.pathname.startsWith('/file/bot')) return send(200, 'OGGVOICE', 'audio/ogg');
    if (url.pathname.startsWith('/bot')) {
      const method = url.pathname.split('/').pop();
      let payload;
      try { payload = JSON.parse(body || '{}'); } catch { payload = { multipart: true, caption: (body.match(/name="caption"\r\n\r\n([^\r]*)/) || [])[1] }; }
      if (method === 'getMe') return send(200, { ok: true, result: { username: 'test_bot' } }, 'application/json');
      if (method === 'getFile') return send(200, { ok: true, result: { file_path: `voice/${payload.file_id}.oga` } }, 'application/json');
      if (method === 'getStickerSet') {
        if (!server.emojiSet) return send(200, { ok: false, description: 'STICKERSET_INVALID' }, 'application/json');
        if (server.emojiBusy?.some((p) => payload.name.startsWith(p))) return send(200, { ok: false, description: 'Too Many Requests: retry after 5' }, 'application/json');
        const ui = payload.name.startsWith('ui_');
        return send(200, { ok: true, result: { stickers: Array.from({ length: ui ? 112 : 182 }, (_, i) => ({ custom_emoji_id: `${ui ? 'U' : 'E'}${i}` })) } }, 'application/json');
      }
      const id = ++server.msgId;
      server.calls.push({ method, payload, result_id: id });
      return send(200, { ok: true, result: { message_id: id } }, 'application/json');
    }
    // ---- login.emaktab ----
    if (host === '127.0.0.1') {
      const capHtml = () => loginHtml.replaceAll('https://login.emaktab.uz/captcha', 'http://127.0.0.1:8777/captcha').replaceAll('https\\x3a\\x2f\\x2flogin.emaktab.uz', 'http\\x3a\\x2f\\x2f127.0.0.1\\x3a8777').replace('name="exceededAttempts" type="hidden" value="False"', 'name="exceededAttempts" type="hidden" value="True"')
        // как отдаёт сервер: картинки нет, id пустой — их задаёт скрипт страницы
        .replace(/<img[^>]*class="captcha__image"[^>]*>/g, '').replace(/(name="Captcha.Id" class="captcha__value" type="hidden" value=")[^"]*/, '$1');
      if (url.pathname.startsWith('/captcha/')) { server.capIds.add(url.pathname.split('/').pop()); return send(200, 'PNGDATA', 'image/png'); }
      if (req.method === 'GET' && !url.pathname.startsWith('/captcha') && server.remember && cookies(req).Remember === 'yes') {
        const sid = `s${Math.random()}`;
        server.sessions.add(sid);
        return send(302, '', 'text/html', { Location: 'http://localhost:8777/marks', 'Set-Cookie': [`Auth=${sid}; Domain=localhost; Path=/`] });
      }
      if (req.method === 'GET') return send(200, server.captcha ? capHtml() : loginHtml);
      const form = new URLSearchParams(body);
      if (server.captcha) {
        if (form.get('Captcha.Input') !== '4821' || !server.capIds.has(form.get('Captcha.Id'))) return send(200, capHtml());
        server.captcha = false;
      }
      if (form.get('password') !== server.password || !form.has('FingerprintId')) return send(200, loginHtml);
      server.logins++;
      const sid = `s${Math.random()}`;
      server.sessions.add(sid);
      return send(302, '', 'text/html', {
        Location: 'http://localhost:8777/',
        'Set-Cookie': [`Auth=${sid}; Domain=localhost; Path=/; HttpOnly`, 'tmp=1; Path=/; Max-Age=0', 'Remember=yes; Path=/; Max-Age=999999'],
      });
    }
    // ---- emaktab ----
    const authed = server.sessions.has(cookies(req).Auth);
    if (!authed) return send(302, '', 'text/html', { Location: 'http://127.0.0.1:8777/' });
    if (url.pathname === '/') return send(302, '', 'text/html', { Location: '/userfeed' });
    if (url.pathname === '/userfeed') return send(200, '<html>feed</html>');
    if (url.pathname === '/marks') return send(200, marksHtml);
    if (url.pathname === '/api/v2/marks/diary') {
      if (req.headers['x-requested-with'] !== 'XMLHttpRequest') return send(400, 'no xhr');
      const a = +url.searchParams.get('startDate'), b = +url.searchParams.get('finishDate');
      let days = structuredClone(diary.days).filter((d) => +d.date >= a && +d.date < b);
      if (server.mutate) days = server.mutate(days);
      return send(200, { ...diary, days }, 'application/json; charset=utf-8');
    }
    if (url.pathname.startsWith('/api/v2/marks/school/')) {
      const q = url.searchParams.get('periodId') === quarter1.periodId ? quarter1 : quarter2;
      return send(200, server.mutateQ ? server.mutateQ(structuredClone(q)) : q, 'application/json');
    }
    send(404, 'not found');
  });
}).listen(PORT);

class MemStorage {
  constructor() { this.m = new Map(); }
  async get(k) {
    if (Array.isArray(k)) { // как у Cloudflare: get([ключи]) → Map найденных, до 128
      if (k.length > 128) throw new Error('>128');
      this.many = (this.many || 0) + 1;
      return new Map(k.filter((x) => this.m.has(x)).map((x) => [x, structuredClone(this.m.get(x))]));
    }
    return this.m.has(k) ? structuredClone(this.m.get(k)) : undefined;
  }
  // как у Cloudflare: put({ключ: значение, …}) и delete([ключи]) — пачкой до 128
  async put(k, v) {
    if (typeof k === 'object') { if (Object.keys(k).length > 128) throw new Error('>128'); for (const [a, b] of Object.entries(k)) this.m.set(a, structuredClone(b)); return; }
    this.m.set(k, structuredClone(v));
  }
  async delete(k) {
    if (Array.isArray(k)) { if (k.length > 128) throw new Error('>128'); return k.filter((x) => this.m.delete(x)).length; }
    return this.m.delete(k);
  }
  async list({ prefix = '' } = {}) {
    return new Map([...this.m].filter(([k]) => k.startsWith(prefix)).sort());
  }
}

const storage = new MemStorage();
let alarmAt = null;
const bot = new BotLogic({
  storage,
  scheduler: (t) => { alarmAt = t; },
  env: {
    OWNER_ID: '42', BOT_TOKEN: 'TOKEN', TG_API: `http://localhost:${PORT}`,
    EMAKTAB_LOGIN: 'user', EMAKTAB_PASSWORD: 'secret',
    EMAKTAB_LOGIN_URL: `http://127.0.0.1:${PORT}/`, EMAKTAB_SITE: `http://localhost:${PORT}`,
    GH_TOKEN: 'ghtok', GH_REPO: 'me/repo', GH_API: `http://localhost:${PORT}/gh`,
  },
});

await storage.put('settings', { siteHwOff: [], cleanChat: false, ui: 'old' });
let fails = 0;
const check = (name, cond) => { console.log(`${cond ? '✅' : '❌'} ${name}`); if (!cond) fails++; };
const take = () => { const c = server.calls.splice(0); return c; };
const text = (c) => (c.payload.rich_message?.html || c.payload.text || '');
const msg = (t) => ({ message: { chat: { id: 42 }, text: t } });
const cb = (data) => ({ callback_query: { id: 'q', data, message: { message_id: 7, chat: { id: 42 } } } });
const show = (c) => console.log('   ', c.map((x) => `${x.method}: ${text(x).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160)}`).join('\n    '));

await new Promise((r) => setTimeout(r, 200));

let r = await bot.setup('https://example.workers.dev', 'sec');
let c = take();
check('setup: webhook + команды + первый снимок', r.webhook && r.commands && r.firstCheck === 'ok');
check('setup: без лишних сообщений (разве что пропущенная сводка и тихое обновление кнопок)', c.filter((x) => x.method.startsWith('send')).every((x) => /Напоминания|Кнопки обновлены|Бот обновился/.test(text(x))));
const kbMsg = c.find((x) => /Кнопки обновлены/.test(text(x)));
check('setup: новые нижние кнопки присланы тихо и сообщение с ними остаётся', kbMsg?.payload.disable_notification && !!(await storage.get('kbMsg')));
check('/start первым в списке команд', c.find((x) => x.method === 'setMyCommands')?.payload.commands[0].command === 'start');
check('setup: /pult убран из всех меню', c.some((x) => x.method === 'deleteMyCommands' && x.payload.scope?.chat_id === 42) && !c.some((x) => JSON.stringify(x.payload).includes('"pult"')));
await storage.put('uiRefreshAt', 0);
await bot.setup('https://example.workers.dev', 'sec'); c = take();
check('setup ещё раз: кнопки не менялись — ничего не присылает', !c.some((x) => /Кнопки обновлены/.test(text(x))));
check('setup: вход выполнен один раз', server.logins === 1);
{ // /setup сам перечитывает книги при новой версии обработки (BOOK_V) — строку в setup не убирать
  let called = 0; const orig = bot.bookAutoUpdate;
  bot.bookAutoUpdate = async () => { called++; return false; };
  await bot.setup('https://example.workers.dev', 'sec'); take();
  bot.bookAutoUpdate = orig;
  check('setup: вызывает перечитывание книг (bookAutoUpdate)', called === 1);
}

await bot.handleUpdate(msg('/start')); c = take();
check('/start: приветствие с клавиатурой', c[0]?.payload.reply_markup?.keyboard?.length === 3);

await bot.handleUpdate(msg('📅 Сегодня')); c = take(); show(c);
check('Сегодня: rich-сообщение с таблицей', c[0]?.method === 'sendRichMessage' && /<table bordered>/.test(text(c[0])));

await bot.handleUpdate(msg('18.11')); c = take(); show(c);
check('18.11: среда, 7 уроков и домашка', /Среда, 18 ноября/.test(text(c[0])) && (text(c[0]).match(/<tr>/g) || []).length === 7 && /Домашка/.test(text(c[0])));
check('18.11: время в формате 08:00', /08:00 – 08:45/.test(text(c[0])));

await bot.handleUpdate(msg('11 февраля')); c = take(); show(c);
check('11 февраля: расписания пока нет', /пока нет/.test(text(c[0])));

await bot.handleUpdate(msg('8 декабря')); c = take(); show(c);
check('8 декабря: праздник', /Праздник/.test(text(c[0])));

await bot.handleUpdate(msg('вс')); c = take();
check('вс: выходной', /выходной/.test(text(c[0])));

await bot.handleUpdate(cb('d:2026-11-19')); c = take(); show(c);
check('кнопка дня: редактирует сообщение', c[0]?.method === 'editMessageText' && /Четверг, 19 ноября/.test(text(c[0])));
check('кнопка дня: ответ на нажатие', c.some((x) => x.method === 'answerCallbackQuery'));

await bot.handleUpdate(msg('🗓 Неделя')); c = take(); show(c);
check('Неделя: 6 дней', (text(c[0]).match(/<h3>/g) || []).length === 6);

await bot.handleUpdate(msg('👤 Профиль')); c = take(); show(c);
check('Профиль: имя и класс', /Ivan Ivanov/.test(text(c[0])) && /10-D/.test(text(c[0])));
check('Профиль: лучший/слабый по полугодовым', /Истор\.Узб\.\* — 56|Истор\.Узб\. — 56/.test(text(c[0])) && /Слабее всего<\/td><td>Рус\.яз — 27/.test(text(c[0])) && /До конца четверти/.test(text(c[0])));
check('Профиль: «По причине (П)» без переноса', text(c[0]).includes('По\u00a0причине\u00a0(П)</td><td>0'));
check('Профиль: «Мало оценок» сворачивается', /<details><summary>⚠️ Мало оценок \(\d+\)<\/summary><p>Нужно минимум 4 оценки для четвертной/.test(text(c[0])) && text(c[0]).includes('<td>🔤 Анг.яз</td><td>ещё 3') && text(c[0]).includes('<td>🤲 Воспитание*</td><td>ещё 1'));
check('Профиль: все 18 предметов списком (без Факультатива), Информатика сокращена', ((text(c[0]).split('Оценки и баллы</summary><ul>')[1] || '').match(/<li>/g) || []).length === 18 && !/Факультатив/i.test(text(c[0])) && text(c[0]).includes('<li><b>💻 Информатика</b> — 4 10</li>'));
check('Профиль: полугодовые с баллами сайта', text(c[0]).includes('<li><b>🔠 Рус.яз*</b> · <b>27</b> б. — 7 6 6 27/50</li>'));

// ---------- домашка ----------
const kbOf = (x) => x.payload.reply_markup?.inline_keyboard?.flat() || [];
await bot.handleUpdate(msg('📖 Домашка')); c = take(); show(c);
check('Моя домашка: пока пусто, с сайта тут нет', /Своих заданий нет/.test(text(c[0])) && !/🏫/.test(text(c[0])));
async function addOwn(subject, task, diff, imp) {
  await bot.handleUpdate(cb('hn:')); let r = take();
  await bot.handleUpdate(cb(kbOf(r[0]).find((b) => b.text === subject || b.text.endsWith(` ${subject}`)).callback_data)); r = take();
  await bot.handleUpdate(cb(kbOf(r[0]).find((b) => b.text.startsWith('⭐')).callback_data)); take();
  await bot.handleUpdate(msg(task)); r = take();
  await bot.handleUpdate(cb(kbOf(r[0]).find((b) => b.callback_data.endsWith(`:${diff}`)).callback_data)); r = take();
  await bot.handleUpdate(cb(kbOf(r[0]).find((b) => b.callback_data.endsWith(`:${imp}`)).callback_data)); take();
  await bot.handleUpdate(cb('hc')); take();
}
await addOwn('Физика', 'задачи 1-5', 3, 4);
await addOwn('Химия', 'выучить формулы', 1, 1);
await bot.handleUpdate(msg('📖 Домашка')); c = take(); show(c);
check('Моя домашка: таблица только своих', /Моя домашка/.test(text(c[0])) && (text(c[0]).match(/<tr>/g) || []).length === 2 && !/🏫/.test(text(c[0])));
check('Важное — первым в списке', /<tr><td>1<\/td><td>🔴4️⃣/.test(text(c[0])));
const first = kbOf(c[0]).find((b) => b.callback_data.startsWith('hi:'));
check('Домашка: кнопки заданий', !!first);
check('Фильтр по сложности: есть кнопка «Трудно»', kbOf(c[0]).some((b) => b.callback_data === 'hl:3:'));
await bot.handleUpdate(cb('hl:3:')); c = take();
check('Фильтр «Трудно»: одно задание', (text(c[0]).match(/<tr>/g) || []).length === 1);
await bot.handleUpdate(cb(first.callback_data)); c = take(); show(c);
check('Карточка задания', /Сложность/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data.startsWith('hf:')));
const key = first.callback_data.split(':')[1];
await bot.handleUpdate(cb(`hf:${key}:2`)); c = take();
await bot.handleUpdate(cb(`hp:${key}:3`)); c = take();
check('Сложность и важность сохранились', /Средне/.test(text(c[0])) && /🟡3️⃣/.test(text(c[0])));
await bot.handleUpdate(cb(`hd:${key}`)); c = take();
check('Отметка «сделано»', /<td>Статус<\/td><td>сделано/.test(text(c[0])));

// настройки: выключаем домашку по алгебре
await bot.handleUpdate(msg('⚙️ Настройки')); c = take();
check('Настройки: сначала меню, а не все предметы', kbOf(c[0]).some((b) => b.callback_data === 'sm:hw') && kbOf(c[0]).some((b) => b.callback_data === 'sm:pj') && kbOf(c[0]).some((b) => b.callback_data === 'sm:dp'));
await bot.handleUpdate(cb('sm:hw')); c = take();
const alg = kbOf(c[0]).find((b) => / Алгебра$/.test(b.text));
check('Настройки: предметы с переключателями', alg && alg.text.startsWith('✅'));
await bot.handleUpdate(cb(alg.callback_data)); c = take();
check('Настройки: алгебра выключена', kbOf(c[0]).some((b) => b.text === '❌ Алгебра'));
await bot.handleUpdate(msg('18.11')); c = take();
check('Домашка по алгебре с сайта скрыта в дне', !/<b>(➗ )?Алгебра<\/b>/.test(text(c[0])) && /<b>📐 Геометрия<\/b>/.test(text(c[0])));

// своя домашка: предмет → урок → текст → сложность → важность → фото
await bot.handleUpdate(cb('hn:')); c = take();
const algSubj = kbOf(c[0]).find((b) => b.text === '➗ Алгебра');
check('Запись: выбор предмета', !!algSubj);
await bot.handleUpdate(cb(algSubj.callback_data)); c = take();
const lesson = kbOf(c[0]).find((b) => b.text.startsWith('⭐'));
check('Запись: следующий урок отмечен ⭐', !!lesson);
await bot.handleUpdate(cb(lesson.callback_data)); c = take();
check('Запись: просит текст', /Напиши задание/.test(text(c[0])));
await bot.handleUpdate(msg('стр. 80 № 5, 7, 9')); c = take();
const nf = kbOf(c[0]).find((b) => b.callback_data.endsWith(':3'));
check('Запись: спрашивает сложность', /сложность/.test(text(c[0])) && !!nf);
await bot.handleUpdate(cb(nf.callback_data)); c = take();
const ni = kbOf(c[0]).find((b) => b.callback_data.endsWith(':4'));
check('Запись: спрашивает важность 1–4', /важность/.test(text(c[0])) && kbOf(c[0]).length === 4);
await bot.handleUpdate(cb(ni.callback_data)); c = take();
check('Запись: предлагает фото', /фото/.test(text(c[0])));
await bot.handleUpdate({ message: { chat: { id: 42 }, photo: [{ file_id: 'small' }, { file_id: 'BIG' }] } }); c = take();
check('Запись: фото добавлено', /Фото добавлено \(1 из 4\)/.test(text(c[0])));
const lessonDate = lesson.callback_data.split(':')[1];
await bot.handleUpdate(msg(lessonDate.split('-').reverse().slice(0, 2).join('.'))); c = take(); show(c);
check('Своя домашка видна в дне с 📷 (без подписи)', /стр\. 80 № 5, 7, 9 📷/.test(text(c[0])));
await bot.handleUpdate(msg('📖 Домашка')); c = take();
const mine = kbOf(c[0]).find((b) => b.callback_data.startsWith('hi:m'));
await bot.handleUpdate(cb(mine.callback_data)); c = take();
await bot.handleUpdate(cb(`hs:${mine.callback_data.split(':')[1]}`)); c = take();
check('Показ фото задания', c.some((x) => x.method === 'sendPhoto' && x.payload.photo === 'BIG'));
await bot.handleUpdate(cb(`hx:${mine.callback_data.split(':')[1]}`)); c = take();
check('Удаление своей домашки', !/стр\. 80/.test(text(c[0])));

// запись с дня: фото с подписью сразу
await bot.handleUpdate(cb('hn:2026-11-19')); c = take();
const chem = kbOf(c[0]).find((b) => / Химия$/.test(b.text));
await bot.handleUpdate(cb(chem.callback_data)); c = take();
await bot.handleUpdate({ message: { chat: { id: 42 }, photo: [{ file_id: 'P1' }], caption: 'конспект §12' } }); c = take();
check('Фото с подписью = задание', /сложность/.test(text(c[0])));
await bot.handleUpdate(msg('19.11')); c = take();
check('Задание с подписью видно в дне', /конспект §12 📷/.test(text(c[0])));

// изменение расписания: в среду 18.11 третий урок меняется на другой предмет
const wed = String(Date.parse('2026-11-18T00:00:00Z') / 1000);
server.mutate = (days) => days.map((d) => {
  if (d.date === wed) for (const l of d.lessons) if (l.number === 3) l.subject = { id: '999', name: 'Химия' };
  return d;
});
await bot.handleUpdate(msg('/check')); c = take(); show(c);
check('изменение: сообщение «Расписание обновилось»', c.some((x) => /обновилось/.test(text(x)) && /Среда, 18 ноября/.test(text(x))));
check('изменение: кнопка «Посмотреть старое»', c.some((x) => JSON.stringify(x.payload.reply_markup || {}).includes('old:2026-11-18')));

await bot.handleUpdate(cb('old:2026-11-18')); c = take(); show(c);
check('старое расписание: там Истор.Узб.', /Старое/.test(text(c[0])) && /Истор\.Узб\./.test(text(c[0])));

await bot.handleUpdate(msg('/check')); c = take();
check('повторная проверка: без изменений', c.length === 1 && /не изменилось/.test(text(c[0])));

// сессия истекла → бот сам входит заново
server.sessions.clear();
const before = server.logins;
await storage.put('week:2026-11-16', { ...(await storage.get('week:2026-11-16')), at: 0 });
await bot.handleUpdate(msg('завтра')); c = take();
check('истёкшая сессия: тихий повторный вход', server.logins === before + 1 && /Вторник, 17 ноября/.test(text(c[0])));

// пароль больше не подходит → предупреждение + сохранённые данные
server.sessions.clear();
server.password = 'changed';
await storage.put('week:2026-11-16', { ...(await storage.get('week:2026-11-16')), at: 0 });
await bot.handleUpdate(msg('сегодня')); c = take(); show(c);
check('вход не удался: предупреждение', c.some((x) => /Не могу войти/.test(text(x))));
check('вход не удался: показано сохранённое', c.some((x) => /сохранённое/.test(text(x)) && /Понедельник, 16 ноября/.test(text(x))));
const logins = server.logins;
await bot.handleUpdate(msg('сегодня')); c = take();
check('пауза после неудачи: не долбим сайт', server.logins === logins && !c.some((x) => /Не могу войти/.test(text(x))));
await bot.handleUpdate(msg('/status')); c = take();
check('/status: видно ошибку входа', /Последняя ошибка: .* — wrong/.test(text(c[0])) && /Входов с паролем сегодня/.test(text(c[0])));

server.password = 'secret';
await bot.handleUpdate(msg('/retry')); c = take(); show(c);
check('/retry: вход снова работает', c.length === 1 && c.some((x) => /Снова получилось|работает/.test(text(x))));
// капча: бот присылает картинку, человек вводит цифры
server.captcha = true; server.capN = 0;
server.sessions.clear();
await storage.put('week:2026-11-16', { ...(await storage.get('week:2026-11-16')), at: 0 });
await bot.handleUpdate(msg('/retry')); c = take();
check('капча: прислана картинка', c.some((x) => x.method === 'sendPhoto' && /капчу/.test(x.payload.caption || '')));
{
  // пока ждём ответ на капчу — бот сам не входит: ни крон, ни проверка оценок, ни обновление бота
  let tries = 0;
  const od = bot.em.doLogin, os = bot.em.softLogin;
  bot.em.doLogin = async (...a) => { tries++; return od.apply(bot.em, a); };
  bot.em.softLogin = async (...a) => { tries++; return os.apply(bot.em, a); };
  await storage.put('auth', { ...(await storage.get('auth')), pausedUntil: 0 });
  await bot.cron(); await bot.gradesCron(0); await storage.put('uiRefreshAt', Date.now()); await bot.setup('https://example.workers.dev', 'sec'); take();
  check('капча: пока не решена, бот сам не входит (крон, оценки, обновление)', tries === 0 && !!(await storage.get('captcha')));
  bot.em.doLogin = od; bot.em.softLogin = os;
}
await bot.handleUpdate(msg('1111')); c = take();
check('капча: неверные цифры — новая картинка', c.some((x) => x.method === 'sendPhoto' && /Не те цифры/.test(x.payload.caption || '')));
const lc = server.logins;
await bot.handleUpdate(msg('48 21')); c = take();
check('капча: верные цифры — вошёл', server.logins === lc + 1 && c.some((x) => /Вошёл в eMaktab/.test(text(x))) && !(await storage.get('auth')).pausedUntil);
await bot.handleUpdate(msg('сегодня')); c = take();
check('после капчи всё работает', /Понедельник|Вторник/.test(text(c[0])) && !c.some((x) => /Не могу войти/.test(text(x))));

// сайт помнит бота — вход без пароля
server.remember = true;
server.sessions.clear();
await storage.put('week:2026-11-16', { ...(await storage.get('week:2026-11-16')), at: 0 });
const ls = server.logins;
await bot.handleUpdate(msg('сегодня')); c = take();
check('вход без пароля, если сайт помнит', server.logins === ls && (await storage.get('auth')).soft >= 1 && /Понедельник|Вторник/.test(text(c[0])));
server.remember = false;

// две проверки в одну минуту при истёкшей сессии — один вход, а не два
server.sessions.clear();
for (const k of ['week:2026-11-16', 'ctx']) { const v = await storage.get(k); if (v) await storage.put(k, { ...v, at: 0 }); }
const lb = server.logins;
await Promise.all([bot.handleUpdate(msg('сегодня')), bot.handleUpdate(msg('завтра'))]); take();
check('одновременные проверки: один вход', server.logins === lb + 1);

await bot.handleUpdate({ message: { chat: { id: 999 }, text: '/start' } }); c = take();
check('чужой человек: «личный бот»', /личный/.test(text(c[0])));

await bot.handleUpdate(msg('привет')); c = take();
check('непонятный текст: подсказка', /Не понял/.test(text(c[0])));

// ---------- просто фото без команды ----------
const photoMsg = (id, extra = {}) => ({ message: { chat: { id: 42 }, photo: [{ file_id: id }], ...extra } });
await bot.handleUpdate(photoMsg('A1', { media_group_id: 'G1' })); c = take();
const geo = kbOf(c[0]);
check('Фото без команды: спрашивает предмет', /Получил фото/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data.startsWith('hj:')));
await bot.handleUpdate(photoMsg('A2', { media_group_id: 'G1' })); c = take();
check('Второе фото альбома: без лишних сообщений', c.length === 0);
await bot.handleUpdate(photoMsg('X0')); c = take();
check('Ещё фото не из альбома: «Добавил (3 из 4)»', /Добавил \(3 из 4\)/.test(text(c[0])));
await bot.handleUpdate(cb(geo.find((b) => b.text.endsWith('География')).callback_data)); c = take();
await bot.handleUpdate(cb(kbOf(c[0]).find((b) => b.text.startsWith('⭐')).callback_data)); c = take();
check('После урока: просит название или «Без текста»', /Без текста|что это за задание/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data === 'hb'));
c = await (async () => { await bot.handleUpdate(msg('контурная карта стр. 12')); return take(); })();
check('Название → сложность', /сложность/.test(text(c[0])));
for (const t of [kbOf(c[0])[0].callback_data]) { await bot.handleUpdate(cb(t)); c = take(); }
await bot.handleUpdate(cb(kbOf(c[0])[0].callback_data)); take();
const items = [...(await storage.list({ prefix: 'myhw:' })).values()].filter((h) => h.text === 'контурная карта стр. 12');
check('Записано со всеми 3 фото', items.length === 1 && items[0].photos.join() === 'A1,A2,X0');
await bot.handleUpdate(cb(`hi:m${items[0].id}:a:`)); take(); // «Готово»
await bot.handleUpdate(photoMsg('C1', { caption: 'выучить формулы' })); take();
await bot.handleUpdate(cb(`hj:${items[0].subjId}`)); c = take();
await bot.handleUpdate(cb(kbOf(c[0]).find((b) => b.text.startsWith('⭐')).callback_data)); c = take();
check('Фото с подписью: сразу записано', c.some((x) => /сложность/.test(text(x))) && [...(await storage.list({ prefix: 'myhw:' })).values()].some((h) => h.text === 'выучить формулы' && h.photos[0] === 'C1'));
await bot.handleUpdate(cb('hc')); take();
// старое неразобранное фото не прилипает к новому фото с подписью
await bot.handleUpdate(photoMsg('OLD')); take();
await bot.handleUpdate(photoMsg('NEW', { caption: 'стр 51 упр 3' })); c = take();
check('Новое фото с подписью: снова выбор предмета, без старого фото', /Получил фото/.test(text(c[0])) && (await storage.get('state')).photos.join() === 'NEW');
await bot.handleUpdate(cb(`hj:${items[0].subjId}`)); c = take();
await bot.handleUpdate(cb(kbOf(c[0]).find((b) => b.text.startsWith('⭐')).callback_data)); c = take();
const nh = [...(await storage.list({ prefix: 'myhw:' })).values()].find((h) => h.text === 'стр 51 упр 3');
check('…и записано сразу, без вопроса о названии', nh && nh.photos.join() === 'NEW' && !c.some((x) => /Напиши, что это за задание/.test(text(x))));
await bot.handleUpdate(cb('hc')); take();

// ---------- значки оценок ----------
server.emojiSet = true;
await storage.delete('emojiMap');
await bot.handleUpdate(msg('👤 Профиль')); c = take();
check('Значки: в профиле премиум-эмодзи (10 → E9, 27/50 → свой id)', text(c[0]).includes('<tg-emoji emoji-id="E9">🟩</tg-emoji>') && text(c[0]).includes(`emoji-id="E${12 + 21 + 26 + 31 + 41 + 27}"`));
check('Иконки: заголовок профиля с логотипом', text(c[0]).startsWith('<h2><tg-emoji emoji-id="U2">🏫</tg-emoji>'));
await bot.handleUpdate(msg('сегодня')); c = take();
const wk = kbOf(c[0]).find((b) => b.callback_data.startsWith('w:'));
const nx = kbOf(c[0]).find((b) => b.callback_data.startsWith('d:') && b.icon_custom_emoji_id === 'U31');
check('Кнопки: «Четверг ▶» — стрелка своей иконкой, без ▶ в конце', !!nx && !/▶/.test(nx.text));
check('Кнопки: своя иконка вместо эмодзи', wk && wk.text === 'Вся неделя' && wk.icon_custom_emoji_id === 'U48');
const addB = kbOf(c[0]).find((b) => b.callback_data.startsWith('hn:'));
check('Кнопки: «Записать» синяя, без ➕', addB.text === 'Записать' && addB.style === 'primary');
const backB = kbOf(c[0]).find((b) => b.callback_data.startsWith('d:'));
check('Кнопки: стрелка назад тоже своей иконкой', backB && backB.icon_custom_emoji_id === 'U30' && !backB.text.startsWith('◀'));
await bot.handleUpdate(msg('/start')); c = take();
await bot.handleUpdate(msg('Профиль')); const pr = take();
check('Кнопка без эмодзи («Профиль») работает', /Ivan/.test(text(pr[0])));
check('Нижние кнопки тоже с иконками', c[0].payload.reply_markup.keyboard[0][0].icon_custom_emoji_id === 'U55' && c[0].payload.reply_markup.keyboard[0][0].text === 'Сегодня');
check('Кнопка «Профиль» с логотипом', c[0].payload.reply_markup.keyboard[1][0].icon_custom_emoji_id === 'U2' && c[0].payload.reply_markup.keyboard[1][0].text === 'Профиль');
await bot.handleUpdate(msg('📖 Домашка')); c = take();
check('Иконки: в таблицах пока обычные эмодзи', /<table bordered>(?:(?!tg-emoji).)*<\/table>/s.test(text(c[0])));
await bot.handleUpdate(msg('/emojitest')); c = take();
check('/emojitest: 4 варианта и кнопки', /Вариант 4/.test(text(c[0])) && /<table bordered compact>/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data === 'et:3'));
await bot.handleUpdate(cb('et:3')); take();
await bot.handleUpdate(msg('📖 Домашка')); c = take();
check('Иконки: после выбора способа 3 — в таблицах с неразрывным пробелом', /<table bordered>.*tg-emoji>\u00a0.*<\/table>/s.test(text(c[0])));
await bot.handleUpdate(msg('👤 Профиль')); c = take();
const pt = (text(c[0]).split('Оценки и баллы</summary>')[1] || '');
check('Профиль: при рабочем способе оценки таблицей со значками', pt.startsWith('<table bordered><tr><th>Предмет</th><th>Б.</th><th>Оценки</th></tr>') && (pt.match(/<tr>/g) || []).length === 19 && /<td><b>(?:[^<\s]+\s|<tg-emoji[^>]*>[^<]*<\/tg-emoji>\s*)?Рус\.яз\*<\/b><\/td><td>27<\/td><td><tg-emoji/.test(pt) && pt.includes('</tg-emoji>\u00a0'));
await bot.handleUpdate(cb('gy')); c = take();
check('Итог за год: выставленная оценка значком, а не «(3)»', /Алгебра<\/td><td>60 <tg-emoji emoji-id="[^"]+">/.test(text(c[0])) && !/\(3\)/.test(text(c[0])));
await bot.handleUpdate(cb('gl:0')); c = take();
const tabs = kbOf(c[0]).filter((b) => /^gl:\d$/.test(b.callback_data));
check('Вкладки четвертей: номер своей иконкой', tabs.length >= 1 && tabs.every((b) => b.icon_custom_emoji_id && /чтв/.test(b.text) && !/\d/.test(b.text)));
await bot.handleUpdate(cb('et:0')); take();
await bot.handleUpdate(msg('⚙️ Настройки')); c = take();
check('Настройки: переключателя «🎨 Значки оценок» больше нет', !kbOf(c[0]).some((b) => b.callback_data === 'se' || /Значки оценок/.test(b.text)));
await storage.put('settings', { ...(await bot.settings()), emoji: false }); await storage.delete('emojiMap'); // старая настройка «выкл»
await bot.handleUpdate(msg('👤 Профиль')); c = take();
check('Значки оценок всегда включены (даже если раньше выключали)', text(c[0]).includes('emoji-id="E'));
bot.hgMs = 0;
await bot.handleUpdate(msg('👤 Профиль')); c = take();
const hgs = c.filter((x) => x.method === 'sendMessage' && /^(<tg-emoji[^>]*>)?⏳(<\/tg-emoji>)?$/.test(x.payload.text));
check('⏳: долгий ответ — «⏳» и потом убирается (один, без книжного второго)', hgs.length === 1
  && c.some((x) => /deleteMessage/.test(x.method) && JSON.stringify(x.payload).includes(String(hgs[0].result_id))) && c.some((x) => x.method === 'sendRichMessage'));
bot.hgMs = undefined;
{ // сжатие оценок вживую: наборы gpa/gpb грузятся, профиль после «🗜 Сжатие» — меньше значков, но они есть
  await storage.delete('emojiMap');
  await bot.handleUpdate(msg('👤 Профиль')); c = take();
  const before = (text(c[0]).match(/<tg-emoji/g) || []).length;
  await bot.handleUpdate(cb('spk')); take();
  const em = await storage.get('emojiMap');
  await bot.handleUpdate(msg('👤 Профиль')); c = take();
  const after = (text(c[0]).match(/<tg-emoji/g) || []).length;
  check('Сжатие вживую: наборы стопкой и точками загружены', Object.keys(em.packA || {}).length === 180 && Object.keys(em.packB || {}).length === 180);
  check('Сжатие вживую: в профиле значки есть, и их меньше', after > 10 && after < before);
  await bot.handleUpdate(cb('spk')); take(); await bot.handleUpdate(cb('spk')); take();
  // Telegram не ответил про набор (занят) — прошлый набор остаётся, кэш «неполный» (перепроверка через час, а не сутки)
  const was = await storage.get('emojiMap');
  await storage.put('emojiMap', { ...was, at: 0 });
  server.emojiBusy = ['marks5'];
  await bot.loadEmoji();
  const em2 = await storage.get('emojiMap');
  server.emojiBusy = null;
  check('Значки: Telegram «занят» — набор оценок начальной школы не теряется', Object.keys(em2.map5 || {}).length > 100);
  await storage.put('emojiMap', { ...em2, map5: null, at: Date.now() - 2 * 3600 * 1000 });
  await bot.loadEmoji();
  check('Значки: набора не было — через час перепроверка, а не через сутки', Object.keys((await storage.get('emojiMap')).map5 || {}).length > 100);
}
server.emojiSet = false;
await storage.delete('emojiMap');

// фото по одному после выбора урока — копятся, лимит 4
await bot.handleUpdate(cb('hn:2026-11-19')); c = take();
await bot.handleUpdate(cb(kbOf(c[0]).find((b) => / Химия$/.test(b.text)).callback_data)); take();
for (const id of ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']) { await bot.handleUpdate(photoMsg(id)); c = take(); }
check('5-е фото: «до 4»', /до 4 фото/.test(text(c[0])));
await bot.handleUpdate(msg('параграф 7')); take();
check('Задание с 4 фото по одному', [...(await storage.list({ prefix: 'myhw:' })).values()].some((h) => h.text === 'параграф 7' && h.photos.join() === 'Q1,Q2,Q3,Q4'));
await bot.handleUpdate(cb('hc')); take();

// ---------- интерфейс ----------
await bot.handleUpdate(msg('/start')); c = take();
const keys = c[0].payload.reply_markup.keyboard.map((r) => r.map((b) => b.text).join('|'));
check('Клавиатура: Сегодня|Неделя / Профиль / Домашка|Настройки', keys.join(' / ') === '📆 Сегодня|🗓 Неделя / 🏫 Профиль / 📖 Домашка|⚙️ Настройки');
await bot.handleUpdate(msg('сегодня')); c = take();
check('Кнопки дней: полное название без даты', kbOf(c[0]).some((b) => b.text === '◀ Суббота') && kbOf(c[0]).some((b) => b.text === 'Вторник ▶'));
check('Домашка с сайта подписана 🏫', /🏫/.test(text(c[0])));

// ---------- этап 3: проекты ----------
const ans = async (t) => { await bot.handleUpdate(msg(t)); return take(); };
await bot.handleUpdate(cb('pn')); take();
await ans('Книга «Капитанская дочка»');
await bot.handleUpdate(cb('pk:count')); take();
c = await ans('235 стр.');
check('Проект: спрашивает срок', /До какого числа/.test(text(c[0])));
c = await ans('25.11');
const pd = kbOf(c[0]).find((b) => b.callback_data.startsWith('pd:'));
check('Проект: предлагает план в день (235 за 10 дн. → 24)', pd?.callback_data === 'pd:24');
await bot.handleUpdate(cb('pd:50')); c = take(); show(c);
check('Проект создан с планом 50', /Проект создан/.test(text(c[0])) && /50 стр\./.test(text(c[0])));
const projAdd = kbOf(c[0]).find((b) => b.text === '+50');
await bot.handleUpdate(cb(projAdd.callback_data)); c = take();
check('Проект: +50 → 50 из 235', /50 из 235/.test(text(c[0])) && /▓▓/.test(text(c[0])));

await bot.handleUpdate(cb('pn')); take();
await ans('Конспекты по истории');
await bot.handleUpdate(cb('pk:list')); take();
await ans('2.4, 2.5, 8 параграф');
c = await ans('пятница');
check('Проект-список создан', /Проект создан/.test(text(c[0])) && kbOf(c[0]).filter((b) => b.callback_data.startsWith('pt:')).length === 3);
await bot.handleUpdate(cb(kbOf(c[0]).find((b) => b.callback_data.startsWith('pt:')).callback_data)); c = take();
check('Проект-список: пункт отмечен', /<s>2\.4<\/s> ✅/.test(text(c[0])));

// ---------- этап 3: допы ----------
await bot.handleUpdate(cb('dn')); take();
await ans('Математика');
for (const d of ['dw:1', 'dw:3', 'dw:ok']) { await bot.handleUpdate(cb(d)); take(); }
c = await ans('17:00-18:30');
check('Допы созданы (вт, чт 17:00)', /Допы добавлены/.test(text(c[0])) && /Вторник, Четверг/.test(text(c[0])));
c = await ans('вторник');
check('Допы видны в расписании вторника', /🎓 Допы/.test(text(c[0])) && /Математика<\/td><td>17:00 – 18:30/.test(text(c[0])));

// хобби
await bot.handleUpdate(cb('on')); take();
await ans('Футбол');
for (const d of ['dw:0', 'dw:4', 'dw:ok']) { await bot.handleUpdate(cb(d)); take(); }
c = await ans('18:00-19:30');
check('Хобби добавлено (пн, пт)', /Хобби добавлено/.test(text(c[0])) && /Понедельник, Пятница/.test(text(c[0])));
c = await ans('пятница');
check('Хобби видно в расписании пятницы', /🎯 Хобби/.test(text(c[0])) && /Футбол<\/td><td>18:00 – 19:30/.test(text(c[0])));
await bot.handleUpdate(msg('⚙️ Настройки')); c = take();
check('Настройки: кнопка «Хобби»', kbOf(c[0]).some((b) => b.callback_data === 'sm:hb'));

// домашка для допов: из фото и из «Записать» во вторник
await bot.handleUpdate({ message: { chat: { id: 42 }, photo: [{ file_id: 'D1' }] } }); c = take();
const dopBtn = kbOf(c[0]).find((b) => b.text === '🎓 Математика');
check('Фото: в выборе есть допы', /Куда записать/.test(text(c[0])) && !!dopBtn);
await bot.handleUpdate(cb(dopBtn.callback_data)); c = take();
check('Допы из фото: просит текст или «Без текста»', kbOf(c[0]).some((b) => b.callback_data === 'hb'));
c = await ans('варианты 3 и 4');
const dopSaved = [...(await storage.list({ prefix: 'dop:' })).values()][0];
check('Допы: задание с фото записано без вопроса про предмет', /Записал задание к допам/.test(text(c[0])) && dopSaved.task === 'варианты 3 и 4' && dopSaved.photos[0] === 'D1');
await bot.handleUpdate(cb('hn:2026-11-17')); c = take();
check('Записать во вторник: в списке есть допы', kbOf(c[0]).some((b) => b.text === '🎓 Математика'));
await bot.handleUpdate(cb('hc')); take();

// ---------- этап 3: напоминание, сводка, отчёт ----------
await bot.handleUpdate(cb('rn')); take();
await ans('Купить тетрадь');
c = await ans('16.11');
check('Напоминание сохранено', /Напомню/.test(text(c[0])));
c = await ans('/digest'); show(c);
const dg = text(c[0]);
const order = ['📖 Домашка', 'Допы и 🎯 хобби', '📂 Проекты', 'Купить тетрадь'].map((x) => dg.indexOf(x));
check('Сводка: порядок — домашка, допы и хобби, проекты, напоминания', order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])));
check('Сводка: сегодняшнее хобби', /Сегодня: 🎯 <b>Футбол<\/b> 18:00 – 19:30/.test(dg));
check('Сводка: одно сообщение со всеми разделами', c.length === 1 && /📖 Домашка/.test(dg) && /📂 Проекты/.test(dg) && /🎓 Допы/.test(dg) && /Купить тетрадь/.test(dg));
check('Сводка: домашка с сайта подписана, пропущенное за сегодня', /🏫/.test(dg) && /❌ Пропустил/.test(dg));
const hqBtn = kbOf(c[0]).find((b) => b.callback_data.startsWith('hq:') && /Рус/.test(b.text));
check('Сводка: «Записать домашку» — кнопки всех сегодняшних предметов', /Записать домашку/.test(dg) && kbOf(c[0]).filter((b) => b.callback_data.startsWith('hq:')).length >= 5 && !!hqBtn);
{
  await bot.handleUpdate(cb(hqBtn.callback_data)); const q1 = take();
  check('Сводка → предмет: сразу следующий урок, просит написать задание', /Рус/.test(text(q1[0])) && /Напиши задание/.test(text(q1[0])) && (await storage.get('state'))?.step === 'hw_text');
  await bot.handleUpdate(cb('hc')); take();
  const before = (await storage.list({ prefix: 'myhw:' })).size;
  const r1 = await ans('домашка русский стр 57');
  const made = [...(await storage.list({ prefix: 'myhw:' })).values()].sort((x, y) => y.created - x.created)[0];
  check('«домашка русский стр 57» → своя домашка на следующий урок русского', (await storage.list({ prefix: 'myhw:' })).size === before + 1 && made.text === 'стр 57' && /Рус/.test(made.subj) && made.date > '2026-11-16'
    && /Записал/.test(text(r1[0])) && /стр 57/.test(text(r1[0])));
  await bot.handleUpdate(cb(`nf:m${made.id}:2`)); take();
  const r2 = await ans('дз физика упр 3, 4');
  const made2 = [...(await storage.list({ prefix: 'myhw:' })).values()].sort((x, y) => y.created - x.created)[0];
  check('«дз физика упр 3, 4» → физика', /Физика/.test(made2.subj) && made2.text === 'упр 3, 4');
  await bot.handleUpdate(cb(`nf:m${made2.id}:2`)); take();
  const r3 = await ans('домашка истор стр 5');
  check('«домашка истор …» — две истории: спрашивает какую', kbOf(r3[0]).filter((b) => b.callback_data.startsWith('hz:')).length === 2);
  await bot.handleUpdate(cb(kbOf(r3[0]).find((b) => b.callback_data.startsWith('hz:')).callback_data)); const r4 = take();
  const made3 = [...(await storage.list({ prefix: 'myhw:' })).values()].sort((x, y) => y.created - x.created)[0];
  check('Выбрал историю → записано', /истор/i.test(made3.subj) && made3.text === 'стр 5' && r4.some((x) => /Записал/.test(text(x))));
  await bot.handleUpdate(cb(`nf:m${made3.id}:2`)); take();
  const rh = await ans('домашка история');
  check('«домашка история» — спрашивает, какая (по корню «истор» — обе)', kbOf(rh[0]).filter((b) => b.callback_data.startsWith('hz:')).length === 2);
  await bot.handleUpdate(cb('hc')); take();
  const r7 = await ans('домашка истор');
  check('«домашка истор» без задания — сначала какая история', kbOf(r7[0]).filter((b) => b.callback_data.startsWith('hz:')).length === 2);
  await bot.handleUpdate(cb(kbOf(r7[0]).find((b) => b.callback_data.startsWith('hz:')).callback_data)); const r8 = take();
  check('…выбрал — просит написать задание на следующий урок', r8.some((x) => /Напиши задание/.test(text(x))) && (await storage.get('state'))?.step === 'hw_text');
  await bot.handleUpdate(cb('hc')); take();
  const r9 = await ans('домашка физика');
  check('«домашка физика» без задания — сразу просит написать задание', /Напиши задание/.test(text(r9[0])) && /Физика/.test(text(r9[0])));
  await bot.handleUpdate(cb('hc')); take();
  check('Номер предмета числом (как в демо) — следующий урок находится', !!bot.nextLesson({ '2026-11-17': { lessons: [{ n: 1, subjId: 5, subj: 'Физика' }] } }, '5'));
  const r5 = await ans('домашка пение стр 5');
  check('«домашка» с непонятным предметом — подсказка и кнопка', /не понял, какой предмет/i.test(text(r5[0])) && kbOf(r5[0]).some((b) => b.callback_data === 'hn:'));
  const r6 = await ans('домашка на завтра');
  check('«домашка на завтра» — как раньше, показывает день', /Вторник|17\.11/.test(text(r6[0])) && !/какой предмет/.test(text(r6[0])));
  for (const h of [made, made2, made3]) await storage.delete(`myhw:${h.id}`);
}
const dgBtn = kbOf(c[0]).find((b) => b.callback_data.startsWith('dg:rm|'));
await bot.handleUpdate(cb(dgBtn.callback_data)); c = take();
check('Сводка: отметка «сделано» убирает пункт', !/Купить тетрадь/.test(text(c[0])));
await bot.handleUpdate(cb('rp:2026-11-16')); c = take(); show(c);
check('Отчёт за день', /📊 Отчёт/.test(text(c[0])) && /❌|✅/.test(text(c[0])));
check('Время сводки: через час после уроков (пн → 13:20)', await bot.digestTime('2026-11-16') === '13:20');
check('Время сводки: воскресенье → 14:00', await bot.digestTime('2026-11-22') === '14:00');
await storage.delete('digestAutoSent');
check('Ручной /digest не отменяет плановую сводку', !(await storage.get('digestAutoSent')));
await bot.scheduleDigest(); take();
check('Будильник сводки поставлен', typeof alarmAt === 'number' && alarmAt > Date.now() - 86400000);

// ---------- этап 4: оценки ----------
await storage.delete('seenMarks');
await bot.checkGrades({ notify: true }); c = take();
check('Оценки: первый запуск без уведомлений', c.length === 0);
server.mutateQ = (q) => {
  const chem = q.subjects.find((x) => x.name === 'Химия');
  if (chem && q.periodId === quarter2.periodId) chem.works.push({ date: '1794787200', name: 'СОР', maxMarkValue: '25', type: {}, marks: [{ id: 'NEW1', value: '21', score: null, type: 'VariableUpperBoundary' }] });
  return q;
};
await bot.checkGrades({ notify: true }); c = take(); show(c);
check('Новая оценка: предмет, оценка, время и баллы', /Новая оценка/.test(text(c[0])) && /Химия/.test(text(c[0])) && /21\/25/.test(text(c[0])) && /🕓 \d\d\.\d\d/.test(text(c[0])) && /баллы за четверть: <b>\d+<\/b>/.test(text(c[0])));
await bot.checkGrades({ notify: true }); c = take();
check('Повторно не уведомляет', c.length === 0);
// оценка за урок: время берётся из дневника (UTC → Ташкент)
const prevMutate = server.mutateQ;
server.mutateQ = (q) => {
  q = prevMutate(q);
  const chem = q.subjects.find((x) => x.name === 'Химия');
  if (chem && q.periodId === quarter2.periodId) chem.works.push({ date: '1794787200', name: 'Ответ на уроке', type: {}, marks: [{ id: 'NEW2', value: '9', type: 'Mark10' }] });
  return q;
};
server.mutate = (days) => days.map((d) => {
  if (d.date === String(Date.parse('2026-11-16T00:00:00Z') / 1000)) d.lessons[0].workMarks = [{ workName: 'Ответ на уроке', marks: [{ id: 'NEW2', value: '9', createdDate: '2026-11-16T06:29:28.2' }] }];
  return d;
});
await bot.checkGrades({ notify: true }); c = take(); show(c);
check('Время выставления: 16.11 в 11:29', /16\.11 в 11:29/.test(text(c[0])));
server.mutate = null;
await bot.handleUpdate(msg('👤 Профиль')); c = take();
check('Профиль: кнопки «Оценки» и «Итог»', kbOf(c[0]).some((b) => b.callback_data === 'gl:') && kbOf(c[0]).some((b) => b.callback_data === 'gy'));
await bot.handleUpdate(cb('gl:')); c = take();
const chemBtn = kbOf(c[0]).find((b) => /^(🧪 )?Химия/.test(b.text));
check('Оценки: список предметов и вкладки четвертей', !!chemBtn && kbOf(c[0]).some((b) => b.callback_data === 'gl:0'));
await bot.handleUpdate(cb(chemBtn.callback_data)); c = take(); show(c);
check('Экран предмета: оценки с датами и прогноз', /21\/25/.test(text(c[0])) && /🔮/.test(text(c[0])));
await bot.handleUpdate(cb(`gs:${chemBtn.callback_data.split(':')[1]}:0`)); c = take(); show(c);
check('1 четверть: Химия 76 → «4»', /Баллы<\/td><td>76/.test(text(c[0])) && /«4»/.test(text(c[0])) && /До «5» \(86\) не хватает 10/.test(text(c[0])));
await bot.handleUpdate(cb('gy')); c = take(); show(c);
check('Итог за год: Алгебра 60 (3) в 1 четверти', /<td>➗ Алгебра<\/td><td>60 <b>\(3\)<\/b><\/td>/.test(text(c[0])));

// ===================== книги =====================
const photosOf = (c) => c.flatMap((x) => (x.method === 'sendPhoto' ? [x.payload.photo] : x.method === 'sendMediaGroup' ? x.payload.media.map((m) => m.media) : []));
await bot.handleUpdate(cb('bch')); take();
// без канала книга ждёт; добавили бота в канал — обработка стартует сама
await bot.handleUpdate({ message: { chat: { id: 42 }, document: { file_id: 'DOCW', file_name: 'Литература 10.pdf', mime_type: 'application/pdf', file_size: 1000 } } }); c = take();
check('Книга без канала: ждёт и объясняет, как подключить', /подключи канал/.test(text(c[0])) && !server.gh.some((g) => g.method !== 'GET'));
await bot.handleUpdate({ my_chat_member: { chat: { id: -100777, type: 'channel', title: 'Книги' }, from: { id: 42 }, new_chat_member: { status: 'administrator', can_post_messages: true } } }); c = take();
check('Бота добавили в канал: подключён и книга пошла в обработку', /Канал «Книги» подключён/.test(text(c[0])) && server.gh.some((g) => g.body?.inputs?.chat === '-100777' && g.body.inputs.file_id === 'DOCW'));
{ // ещё каналы (до 10): картинки новых книг грузятся во все разом
  await bot.handleUpdate({ my_chat_member: { chat: { id: -100778, type: 'channel', title: 'Книги 2' }, from: { id: 42 }, new_chat_member: { status: 'administrator', can_post_messages: true } } }); c = take();
  check('Второй канал — дополнительный («всего 2 из 10»), основной остался', /всего 2 из 10/.test(text(c[0])) && String((await storage.get('bookChannel')).id) === '-100777');
  const inp = (await bot.dispatchBook({ id: 'zz9', fileId: 'F', name: 'x.pdf' }, await storage.get('bookChannel')), server.gh.at(-1).body.inputs);
  check('…в обработку уходят оба канала через запятую', inp.chat === '-100777,-100778');
  await bot.handleUpdate({ my_chat_member: { chat: { id: -100778, type: 'channel', title: 'Книги 2' }, from: { id: 42 }, new_chat_member: { status: 'left' } } }); c = take();
  check('…убрали бота из второго — он больше не используется, основной на месте', !(await storage.get('bookExtra'))?.length && !!(await storage.get('bookChannel')));
  const add = (id) => bot.handleUpdate({ my_chat_member: { chat: { id, type: 'channel', title: `К${id}` }, from: { id: 42 }, new_chat_member: { status: 'administrator', can_post_messages: true } } });
  for (let k = 1; k <= 9; k++) await add(-100800 - k);
  c = take();
  check('Каналов до 10: десятый подключился', /всего 10 из 10/.test(text(c.at(-1))) && (await storage.get('bookExtra')).length === 9);
  await add(-100900); c = take();
  check('…одиннадцатый — «Каналов уже 10», не подключён', /Каналов уже 10/.test(text(c[0])) && (await storage.get('bookExtra')).length === 9);
  await storage.delete('bookExtra');
}
server.gh.length = 0; take();
const docMsg = (name, size) => ({ message: { chat: { id: 42 }, document: { file_id: 'DOC1', file_name: name, mime_type: 'application/pdf', file_size: size } } });
await bot.handleUpdate(docMsg('Большая.pdf', 30 * 1024 * 1024)); c = take();
check('Книга > 20 МБ: просит ссылку на Google Диск', /Google Диск/.test(text(c[0])) && server.gh.length === 0);
await bot.handleUpdate(docMsg('Русский язык 10 класс.pdf', 5 * 1024 * 1024)); c = take();
const disp = server.gh.find((g) => g.path.endsWith('/actions/workflows/books.yml/dispatches'));
check('Книга: запуск обработки на GitHub + предупреждение', !!disp && disp.body.inputs.file_id === 'DOC1' && /2–5 минут/.test(text(c[0])) && /канал «Книги»/.test(text(c[0])));
const bid = disp.body.inputs.id;
const pages = Array.from({ length: 20 }, (_, i) => `P${i + 1}`);
await bot.bookDone({ id: bid, ok: true, name: 'Русский язык 10 класс.pdf', size: 5 * 1024 * 1024, asset: 7, pages, offset: 2, paras: { 5: [4, 6] }, failedPages: [88], failedTasks: 2 });
c = take();
check('Книга готова: пишет, какие страницы не прошли', /не принял страницы: 88/.test(text(c[0])) && /заданий: 2 шт|задания: 2 шт/.test(text(c[0])));
check('Книга готова и сама привязана к русскому', /Книга готова/.test(text(c[0])) && /Рус/.test(text(c[0])) && (await storage.get(`book:${bid}`)).target?.type === 's');
await storage.put(`book:${bid}`, { ...(await storage.get(`book:${bid}`)), pages: pages.map((x, i) => (i === 7 ? null : x)) });
await bot.handleUpdate(msg('рус стр 5-7')); c = take();
const pBefore = c;
check('Непринятая страница: бот говорит, что её нет, остальные присылает', /Страниц 6 нет/.test(text(c[0])) && c[1]?.payload.media.map((m) => m.media).join() === 'P7,P9');
await storage.put(`book:${bid}`, { ...(await storage.get(`book:${bid}`)), pages });
await bot.handleUpdate(msg('рус стр 3')); c = take();
check('«рус стр 3» → страница с учётом сдвига', c[0]?.method === 'sendPhoto' && c[0].payload.photo === 'P5');
await bot.handleUpdate(msg('Рус стр 3-5')); c = take();
check('«Рус стр 3-5» → альбом из 3 страниц', c[0]?.method === 'sendMediaGroup' && c[0].payload.media.map((m) => m.media).join() === 'P5,P6,P7');
await bot.handleUpdate(msg('рус п5')); c = take();
check('«рус п5» → страницы параграфа', c[0]?.method === 'sendMediaGroup' && c[0].payload.media.map((m) => m.media).join() === 'P4,P5,P6');
await bot.handleUpdate(msg('стр 4')); c = take();
check('«стр 4» без предмета, книга одна — сразу страница', c[0]?.payload.photo === 'P6');
await bot.handleUpdate(msg('стр 3 русский язык')); c = take();
check('«стр 3 русский язык» — предмет после номера', c[0]?.payload.photo === 'P5');
await bot.handleUpdate(msg('страница 3, 5 рус')); c = take();
check('«страница 3, 5 рус» — две страницы, предмет в конце', c.filter((x) => x.method === 'sendPhoto').map((x) => x.payload.photo).join() === 'P5,P7');
await bot.handleUpdate(msg('Покажи пожалуйста рус стр 4')); c = take();
check('«покажи пожалуйста рус стр 4» — лишние слова не мешают', c[0]?.payload.photo === 'P6');
await bot.handleUpdate(msg('купить 2 хлеба стр 4 срочно')); c = take();
check('Посторонний текст с «стр» — не книга', !c.some((x) => x.method === 'sendPhoto'));
// темы: диапазон, главы с нумерацией заново, обрезки начала/конца темы, «вопросы»
{
  const cur = await storage.get(`book:${bid}`);
  await storage.put(`book:${bid}`, { ...cur, paras: { '1.1': [3, 4], '1.2': [4, 6], '2.1': [8, 9], '2.2': [10, 11] },
    paraCrops: { '1.1': { tail: 'T11', q: ['Q11'] }, '1.2': { head: 'H12', q: ['Q12a', 'Q12b'] } } });
  await bot.handleUpdate(msg('рус гл2 т1')); c = take();
  check('«гл2 т1» → тема 1 второй главы', c[0]?.method === 'sendMediaGroup' && c[0].payload.media.map((m) => m.media).join() === 'P8,P9');
  await bot.handleUpdate(msg('рус п2')); c = take();
  check('«п2» в книге с главами → спрашивает главу', kbOf(c[0]).some((b) => b.callback_data === `bq:${bid}:p2.2`) && kbOf(c[0]).some((b) => b.callback_data === `bq:${bid}:p1.2`));
  await bot.handleUpdate(msg('рус п1.1')); c = take();
  check('Конец темы посреди страницы — вместо страницы её верх (без следующей темы)', c[0]?.payload.media.map((m) => m.media).join() === 'P3,T11');
  await bot.handleUpdate(msg('рус п1.2')); c = take();
  check('Начало темы посреди страницы — её низ', c[0]?.payload.media.map((m) => m.media).join() === 'H12,P5,P6');
  await bot.handleUpdate(msg('рус п1.1-1.2')); c = take();
  check('«п1.1-1.2» → темы подряд', c[0]?.payload.media.map((m) => m.media).join() === 'P3,P4,P5,P6');
  await bot.handleUpdate(msg('рус п1.1 вопросы, п1.2 вопросы')); c = take();
  check('«п… вопросы, п… вопросы» → только блоки «Вопросы и задания»', photosOf(c).join() === 'Q11,Q12a,Q12b' && /вопросы и задания/.test(c[0].payload.caption));
  await bot.handleUpdate(msg('рус глава 1')); c = take();
  check('«глава 1» → вся глава', c[0]?.payload.media.map((m) => m.media).join() === 'P3,P4,P5,P6');
  // блоки-чтение «Для размышления», «Сокровищница мудрости» (воспитание 10) — по запросу
  await storage.put(`book:${bid}`, { ...cur, paras: { 2: [3, 5], 3: [6, 7] }, paraCrops: { 2: { x: { think: ['X2a', 'X2b'], wise: ['W2'] } }, 3: { q: ['Q3'] } } });
  await bot.handleUpdate(msg('рус п2 для размышления')); c = take();
  check('«п2 для размышления» → только эти блоки темы', photosOf(c).join() === 'X2a,X2b' && /Для размышления/.test(c[0].payload.media?.[0]?.caption || ''));
  await bot.handleUpdate(msg('рус п2 сокровищница мудрости')); c = take();
  check('«п2 сокровищница мудрости» → её вырезка', photosOf(c).join() === 'W2' && /Сокровищница мудрости/.test(c[0].payload.caption || ''));
  await bot.handleUpdate(msg('рус п3 для размышления')); c = take();
  check('В теме такого блока нет — так и пишет, страниц не шлёт', /блока «Для размышления» нет/.test(text(c[0])) && !photosOf(c).length);
  check('«💡 Как спросить» подсказывает «п2 для размышления»', /п2 для размышления/.test(bot.bookCardHtml(await storage.get(`book:${bid}`))));
  // «стр 24 vocab» (английский, 05.12): раздел VOCABULARY страницы — заголовок и упражнение со словами
  await storage.put(`book:${bid}`, { ...cur, vocab: { [4 + (cur.offset || 0)]: ['V4'] } }); // стр. 4 в книге = файл 4 + сдвиг
  await bot.handleUpdate(msg('рус стр 4 vocab')); c = take();
  check('«стр 4 vocab» → раздел Vocabulary страницы', photosOf(c).join() === 'V4' && /Vocabulary/.test(c[0].payload.caption || ''));
  await bot.handleUpdate(msg('рус стр 3 vocabulary')); c = take();
  check('На странице раздела нет — так и пишет', /Vocabulary нет/.test(text(c[0])) && !photosOf(c).length);
  await storage.put(`book:${bid}`, cur);
}
await bot.handleUpdate(msg('химия стр 4')); c = take();
check('Нет книги по предмету — так и пишет', /книги нет/.test(text(c[0])));
{ // значки (русский 10): каждый значок — своим запросом, к своей странице (30.11: «дом» терялся, вместо него — «перо»)
  const { iconQueries } = await import('../books/books.js');
  const isIc = (w) => ['перо', 'дом', 'домик'].some((n) => n === w || (w.length >= 3 && (n.startsWith(w) || w.startsWith(n))));
  const iq = (t) => iconQueries(t, isIc).map((q) => `${q.from}:${q.icon}${q.task ? `:${q.task}${q.taskTo ? `-${q.taskTo}` : ''}` : ''}`).join(' ');
  check('Значки: «стр 56 перо, стр 57 перо, дом» — 56 перо, 57 перо, 57 дом', iq('стр 56 перо, стр 57 перо, дом') === '56:перо 57:перо 57:дом');
  check('…«страница 56, перо Страница 57, перо, страница 57, дом» — так же', iq('страница 56, перо Страница 57, перо, страница 57, дом') === '56:перо 57:перо 57:дом');
  check('…«стр 57 перо и дом» — два запроса; «дом 1-2, 5-7» — номера заданий этого значка',
    iq('стр 57 перо и дом') === '57:перо 57:дом' && iq('стр 56 перо, стр 57 перо, дом 1-2, 5-7') === '56:перо 57:перо 57:дом:1-2 57:дом:5-7' && iq('рус стр 51') === '');
}
{ // какой предмет: «геом» — геометрия (не география), «узб» — узбекский; «история» — спросить
  const { SUBJECT_ALIASES } = await import('../books/books.js');
  const al = (re) => SUBJECT_ALIASES.find(([r]) => r.source === re)[1];
  const T = [{ type: 's', id: 'g1', name: 'География', aliases: al('^геог') }, { type: 's', id: 'g2', name: 'Геометрия', aliases: al('^геом') },
    { type: 's', id: 'u1', name: 'Узбекский язык', aliases: al('^узб\\.?\\s*яз') }, { type: 's', id: 'u2', name: 'История Узбекистана', aliases: al('^ист.*узб') },
    { type: 's', id: 'w1', name: 'Всемирная история', aliases: al('^вс') }];
  const hit = (ws) => bot.matchTargets(T, ws).hits.map((t) => t.id).join(',');
  check('Предмет: «геом» — только геометрия, «гео» — география', hit(['геом']) === 'g2' && hit(['гео']) === 'g1');
  check('…«узб» — узбекский, «ист узб» — история Узбекистана, «история» — спросит (обе истории)',
    hit(['узб']) === 'u1' && hit(['ист', 'узб']) === 'u2' && hit(['история']).split(',').sort().join() === 'u2,w1');
  const { iconQueries } = await import('../books/books.js');
  const isIc = (w) => ['перо', 'дом', 'вопросы'].includes(w);
  check('…«п2 вопросы узб», «п16 вопросы геом» — темы, а не страницы со значком', !iconQueries('п2 вопросы узб', isIc).length && !iconQueries('п16 вопросы геом', isIc).length);
  check('…длинное сообщение с «п12» внутри — не запрос к книгам', (await bot.bookQueryNow(`Главный комментарий: ${'очень недоволен '.repeat(12)}например п12 рус`)) === false);
}
{ // картинки из книги (02.12): кнопка в карточке → группа для картинок → GitHub (режим pics) → итог
  await storage.put('book:pk1', { id: 'pk1', name: 'bio.pdf', title: 'Биология - 10 класс (2022)', pages: ['P1', 'P2', 'P3'], offset: 2, paras: { 24: [50, 53] }, tasks: {},
    target: { type: 's', id: 'x', name: 'Биология' }, asset: 9 });
  check('Картинки: в карточке кнопка «🖼 Картинки»', kbOf({ payload: { reply_markup: bot.bookCard(await storage.get('book:pk1')).markup } }).some((b) => b.callback_data === 'bpx:pk1'));
  server.gh.length = 0;
  await bot.handleUpdate(cb('bpx:pk1')); c = take();
  check('…группы ещё нет — просит создать и добавить бота, ничего не запускает', /Куда складывать картинки/.test(text(c[0])) && (await storage.get('state'))?.step === 'bk_pics'
    && !server.gh.some((g) => /dispatches/.test(g.path)));
  await bot.handleUpdate({ message: { message_id: 5, chat: { id: -500, type: 'group', title: 'Картинки' }, from: { id: 42 }, new_chat_members: [{ id: 1 }] } }); c = take();
  check('…сообщения в группе бот не трогает', !c.length);
  await bot.handleUpdate({ my_chat_member: { chat: { id: -500, type: 'group', title: 'Картинки' }, from: { id: 42 }, new_chat_member: { status: 'member' } } }); c = take();
  const dp = server.gh.find((g) => /books\.yml\/dispatches/.test(g.path));
  check('…добавили в группу — запомнил её и сразу запустил выгрузку (только в неё, режим pics)', (await storage.get('bookPicsChannel'))?.id === -500
    && dp?.body.inputs.text_only === 'pics' && dp?.body.inputs.chat === '-500' && dp?.body.inputs.release === '1' && (await storage.get('bookjob:pk1'))?.pics
    && c.some((x) => /Выгружаю картинки/.test(text(x))) && !(await storage.get('bookChannel:x')), JSON.stringify(dp?.body.inputs));
  const info = await bot.bookDone({ id: 'pk1', kind: 'picsinfo' });
  check('…GitHub спрашивает темы и сдвиг — для подписей «п24 · стр. 48»', info.paras?.['24']?.[0] === 50 && info.offset === 2 && info.label === 'Биология');
  await bot.bookDone({ id: 'pk1', ok: true, kind: 'pics', pics: [['24', 50, 'F1'], ['24', 51, 'F2'], [null, 70, 'F3']], found: 3 }); c = take();
  check('…итог: сколько картинок и тем, куда; запомнил file_id; в карточке «🖼 Картинки (3) — ещё раз»',
    c.some((x) => /Картинки «Биология».*3 шт\. из 1 темы.*«Картинки»/s.test(text(x))) && (await storage.get('bpic:pk1')).length === 3 && !(await storage.get('bookjob:pk1'))
    && kbOf({ payload: { reply_markup: bot.bookCard(await storage.get('book:pk1')).markup } }).some((b) => b.text === '🖼 Картинки (3) — ещё раз'), c.map(text).join(' | '));
  server.gh.length = 0;
  await bot.handleUpdate(cb('bpx:pk1')); c = take();
  check('…второй раз — сразу в ту же группу', server.gh.some((g) => /books\.yml\/dispatches/.test(g.path) && g.body.inputs.chat === '-500'));
  await storage.put('book:pk1', { ...(await storage.get('book:pk1')), library: { path: 'Учебники/10 класс/Биология - 10 класс (2022).pdf' } });
  check('…PDF пропал из релиза — GitHub спрашивает, где он в хранилище', (await bot.bookDone({ id: 'pk1', kind: 'where' })).path === 'Учебники/10 класс/Биология - 10 класс (2022).pdf');
  server.gh.length = 0;
  const relWas = server.ghRelease;
  server.ghRelease = { assets: [{ id: 77, name: 'pk1.pdf' }] };
  await bot.handleUpdate(cb('bkx:pk1')); c = take();
  server.ghRelease = relWas;
  check('…«✖ Отменить» выгрузку картинок — PDF книги в релизе НЕ удаляется (02.12 так пропала «История Узбекистана»)',
    !server.gh.some((g) => g.method === 'DELETE') && c.some((x) => /выгрузку картинок/.test(text(x))) && !(await storage.get('bookjob:pk1')), JSON.stringify(server.gh.map((g) => g.method + ' ' + g.path)));
  await bot.handleUpdate(cb('bpx:pk1')); take();
  await bot.bookDone({ id: 'pk1', ok: true, kind: 'pics', pics: [], found: 0 }); c = take();
  check('…не нашлось (скан) — так и пишет', c.some((x) => /отдельных картинок не нашлось/.test(text(x))));
  await bot.handleUpdate({ my_chat_member: { chat: { id: -500, type: 'group', title: 'Картинки' }, from: { id: 42 }, new_chat_member: { status: 'left' } } }); c = take();
  check('…убрали из группы — забыл её', !(await storage.get('bookPicsChannel')) && /убрали/.test(text(c[0])));
  for (const k of ['book:pk1', 'bpic:pk1', 'state']) await storage.delete(k);
}
{ // книга из «Другое» — по своему названию; «п25» без предмета — только книги, где есть тема 25 (01.12)
  const geo = (await bot.bookTargets()).find((t) => t.type === 's');
  await storage.put('book:usm', { id: 'usm', name: 'Математика.pdf', title: 'Математика', pages: ['M1', 'M2', 'M3'], offset: 0, target: null, paras: { 25: [2, 3] }, tasks: {},
    library: { path: 'Учебники/Другое/Математика.pdf', st: 'added', meta: {} } });
  await bot.handleUpdate(msg('математика п25')); c = take();
  check('Книга из «Другое» по своему названию: «математика п25» — тема 25 из неё', c.some((x) => x.method === 'sendMediaGroup' && x.payload.media.map((m) => m.media).join() === 'M2,M3'));
  await bot.handleUpdate(msg('п25')); c = take();
  check('…«п25» без предмета — тема 25 есть только в ней: сразу оттуда', c.some((x) => x.method === 'sendMediaGroup' && x.payload.media.map((m) => m.media).join() === 'M2,M3'));
  await storage.put('book:g25', { id: 'g25', name: 'g.pdf', pages: ['G1'], offset: 0, target: { type: geo.type, id: geo.id, name: geo.name }, paras: { 25: [1, 1] }, tasks: {} });
  await bot.handleUpdate(msg('п25')); c = take();
  const ask = c.find((x) => /Из какой книги/.test(text(x)));
  check('…тема 25 в двух книгах — «Из какой книги?»: только эти две, книга из «Другое» — под своим названием',
    !!ask && kbOf(ask).length === 2 && kbOf(ask).some((b) => b.text === '📚 Математика' && b.callback_data.startsWith('bq:usm:')));
  await storage.delete('book:usm'); await storage.delete('book:g25');
  const { parseBookText } = await import('../books/books.js');
  const q86 = parseBookText('алг стр 86 26').qs;
  check('«алг стр 86 26» — стр. 86, задание 26 (а «стр 51, 53» — две страницы)', q86.length === 1 && q86[0].from === 86 && q86[0].task === '26'
    && parseBookText('стр 51, 53').qs.map((q) => q.from).join() === '51,53');
}
{ // тема по названию, части учебника, «❌ не то»
  const T = await bot.bookTargets();
  const lit = T.find((t) => /Литер/.test(t.name)), vos = T.find((t) => /Воспит/.test(t.name));
  const tg = (t) => ({ type: t.type, id: t.id, name: t.name });
  await storage.put('book:vos1', { id: 'vos1', name: 'v.pdf', pages: ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], offset: 0, target: tg(vos), paraKind: 'para',
    paras: { 1: [1, 2], 2: [3, 4], 4: [5, 6] }, paraTitles: { 1: 'РОДИНА ЕДИНА', 2: 'СЕМЬЯ - ЭТО МАЛАЯ ЧАСТИЦА РОДИНЫ', 4: 'СЕМЬЯ - ОСНОВА СЧАСТЬЯ' }, tasks: {} });
  await bot.handleUpdate(msg('воспит тема родина едина')); c = take();
  check('Тема по названию: «воспит тема родина едина» — тема 1', c.some((x) => x.method === 'sendMediaGroup' && x.payload.media.map((m) => m.media).join() === 'V1,V2'));
  await bot.handleUpdate(msg('воспит тема семья')); c = take();
  check('…«воспит тема семья» — две темы со словом «семья»: кнопки на выбор', c.some((x) => /несколько тем/.test(text(x)) && kbOf(x).length === 2 && kbOf(x).every((b) => /^bq:vos1:/.test(b.callback_data))));
  await bot.handleUpdate(msg('воспит тема космос')); c = take();
  check('…нет такой темы — так и пишет', /не нашёл/.test(text(c[0])));
  // две части литературы
  await storage.put('book:lit1', { id: 'lit1', name: 'l1.pdf', part: 1, title: 'Литература - 10 класс, часть 1 (2024)', pages: ['A1', 'A2', 'A3'], offset: 0, target: tg(lit), paras: { 1: [1, 1], 2: [2, 3] }, tasks: {} });
  await storage.put('book:lit2', { id: 'lit2', name: 'l2.pdf', part: 2, title: 'Литература - 10 класс, часть 2 (2024)', pages: ['B1', 'B2'], offset: 0, target: tg(lit), paras: { 30: [1, 2] }, tasks: { 2: [['4', 'T4']] } });
  await bot.handleUpdate(msg('лит п30')); c = take();
  check('Части учебника: «лит п30» — сам находит часть 2 (там есть тема 30)', c.some((x) => x.method === 'sendMediaGroup' && x.payload.media.map((m) => m.media).join() === 'B1,B2'));
  await bot.handleUpdate(msg('лит ч1 стр 2')); c = take();
  check('…«лит ч1 стр 2» — часть 1', c.some((x) => x.method === 'sendPhoto' && x.payload.photo === 'A2'));
  await bot.handleUpdate(msg('лит стр 1')); c = take();
  check('…страница есть в обеих частях — «в какой части?»', c.some((x) => /в какой части/.test(text(x)) && kbOf(x).length === 2));
  // «❌ не то»: под одиночной картинкой кнопка; нажал — страница целиком + запись в журнал на GitHub
  await bot.handleUpdate(msg('лит стр 2 №4')); c = take();
  const ph = c.find((x) => x.method === 'sendPhoto' && x.payload.photo === 'T4');
  const nb = ph && kbOf(ph).find((b) => /^bnt:/.test(b.callback_data));
  check('«❌ не то»: кнопка под вырезкой задания', !!nb);
  await bot.handleUpdate(cb(nb.callback_data)); c = take();
  const conf = c.find((x) => x.method === 'editMessageReplyMarkup');
  check('…нажал — сначала «Точно не то?»: «✅ Да, не то» / «↩️ Нет» (случайно — отменить)', !!conf && kbOf(conf).some((b) => /^bnty:/.test(b.callback_data)) && kbOf(conf).some((b) => /^bntn:/.test(b.callback_data))
    && !(await storage.get('bntlog'))?.length);
  await bot.handleUpdate(cb(nb.callback_data.replace('bnt:', 'bntn:'))); c = take();
  check('…«Нет» — кнопки как были, ничего не записано', c.some((x) => x.method === 'editMessageReplyMarkup' && kbOf(x).some((b) => /^blk:/.test(b.callback_data))) && !(await storage.get('bntlog'))?.length);
  server.gh.length = 0;
  await bot.handleUpdate(cb(nb.callback_data.replace('bnt:', 'bnty:'))); c = take();
  check('…нажал — присылает страницу целиком и пишет в checks/books/wrong.md',
    c.some((x) => x.method === 'sendPhoto' && x.payload.photo === 'B2' && /целиком/.test(x.payload.caption))
    && server.gh.some((g) => g.method === 'PUT' && /checks\/books\/wrong\.md/.test(g.path) && /лит стр 2 №4/.test(Buffer.from(g.body.content, 'base64').toString('utf8')))
    && (await storage.get('bntlog')).length === 1 && c.some((x) => /Что не так/.test(text(x))));
  server.gh.length = 0;
  await bot.handleUpdate(msg('прислал не то задание, нужно 4 с другой страницы')); c = take();
  const wmd = server.gh.filter((g) => g.method === 'PUT' && /wrong\.md/.test(g.path)).map((g) => Buffer.from(g.body.content, 'base64').toString('utf8')).at(-1) || '';
  check('…после «не то» — комментарий: в отчёте запрос, как понял, что прислал и комментарий',
    /лит стр 2 №4/.test(wmd) && /стр\. 2, №4/.test(wmd) && /прислал не то задание/.test(wmd) && /Комментарий записал/.test(text(c[0])));
  await bot.handleUpdate(msg('лит стр 2 №4')); c = take();
  const ph2 = c.find((x) => x.method === 'sendPhoto' && x.payload.photo === 'T4');
  const lk = ph2 && kbOf(ph2).find((b) => /^blk:/.test(b.callback_data));
  server.gh.length = 0;
  await bot.handleUpdate(cb(lk.callback_data)); c = take();
  check('«👍» под вырезкой: в «Понравившиеся» и на GitHub (likes.md)', (await storage.get('bklikes'))?.length === 1
    && server.gh.some((g) => g.method === 'PUT' && /likes\.md/.test(g.path)));
  check('…кнопка стала «👍 ✓»', c.some((x) => x.method === 'editMessageReplyMarkup' && kbOf(x).some((b) => b.text === '👍 ✓')));
  const menu = await bot.booksMenu();
  check('…в меню книг — «👍 Понравившиеся (1)»', menu.markup.inline_keyboard.flat().some((b) => b.callback_data === 'blkl' && /\(1\)/.test(b.text)));
  await bot.handleUpdate(cb(lk.callback_data)); c = take();
  check('…ещё раз «👍» — лайк снят, кнопка снова «👍»', !(await storage.get('bklikes'))?.length && c.some((x) => x.method === 'editMessageReplyMarkup' && kbOf(x).some((b) => b.text === '👍')));
  await storage.delete('bklikes');
  await bot.handleUpdate(msg('лит ч1 п2')); c = take();
  const alb = c.find((x) => x.method === 'sendMediaGroup');
  const albId = alb && Math.max(...Object.keys((await storage.get('bntmap')) || {}).map(Number)); // альбом — последний ответ
  await bot.handleUpdate({ message: { message_id: 9001, chat: { id: 42 }, from: { id: 42 }, text: 'не то', reply_to_message: { message_id: albId } } }); c = take();
  check('…на альбом — ответ свайпом «не то» делает то же', c.some((x) => x.method === 'sendMediaGroup' && /целиком/.test(x.payload.media[0].caption || '')) && (await storage.get('bntlog')).length === 2);
  const undo = c.flatMap((x) => kbOf(x)).find((b) => /^bnu:/.test(b.callback_data));
  server.gh.length = 0;
  await bot.handleUpdate(cb(undo?.callback_data || 'bnu:x')); c = take();
  const wmd2 = server.gh.filter((g) => g.method === 'PUT' && /wrong\.md/.test(g.path)).map((g) => Buffer.from(g.body.content, 'base64').toString('utf8')).at(-1) || '';
  check('…«↩️ Отменить «не то»» — строка ушла из отчёта и с GitHub, ждать комментария перестал',
    !!undo && (await storage.get('bntlog')).length === 1 && /лит стр 2 №4/.test(wmd2) && !/лит ч1 п2/.test(wmd2) && (await storage.get('state'))?.step !== 'bk_wrong', wmd2);
  for (const k of ['vos1', 'lit1', 'lit2']) await storage.delete(`book:${k}`);
  // окно «Вырезки»: владелец сам отмечает плохие вырезки по папкам книги (books/review.js)
  {
    const { reviewToken, reviewTokenOk } = await import('../books/review.js');
    const tk = await reviewToken('T0K');
    check('Вырезки: пропуск для картинок — свой подписью, чужой и просроченный не годятся',
      await reviewTokenOk('T0K', tk) && !(await reviewTokenOk('T0K', tk.replace(/.$/, (x) => (x === 'a' ? 'b' : 'a')))) && !(await reviewTokenOk('другой', tk))
      && !(await reviewTokenOk('T0K', tk, Date.now() + 13 * 3600e3)));
    await storage.put('book:rv1', { id: 'rv1', name: 'm.pdf', title: 'Математика', asset: 77, pages: ['Q1', 'Q2', 'Q3'], offset: -2, paras: { 1: [1, 2] },
      tasks: { 1: [['1', 'TA1'], ['2', 'TA2']], 2: [['3', 'TA3']] }, paraCrops: { 1: { head: 'H1', q: ['QQ1'], x: { think: [['XX1', 'XX2']] }, tail: 'E1' } } });
    await storage.put('book:rv2', { id: 'rv2', name: 'b.pdf', title: 'Биология', pages: ['Z1'], tasks: { 1: [['1', 'ZA1']] } });
    // старые общие папки (04.12) — к книге своих вырезок
    await storage.put('cropmarks', { folders: [{ id: '1', name: '1' }], items: { 'rv1:t:1:0': { key: 't:1:0', t: 't', p: 1, s: 3, n: '1', f: 'TA1', b: 'rv1', fd: '1', at: 1 } } });
    let r = await bot.reviewApi({ act: 'list' }, 'T0K');
    const rv = r.books?.find((b) => b.id === 'rv1');
    check('Вырезки: список книг — вырезки всех видов, темы, страницы, PDF', r.ok && rv?.crops === 8 && rv.topics === 1 && rv.pdf && rv.pages === 3 && rv.marked === 1 && !!r.token, JSON.stringify(rv));
    r = await bot.reviewApi({ act: 'book', b: 'rv1' }, 'T0K');
    check('Вырезки: книга — страница «как в книге» (сдвиг), у вопросов и концов тем тоже есть страница', r.ok && r.items.find((x) => x.key === 't:2:0')?.s === 4
      && r.items.find((x) => x.key === 'x:1:think:1')?.p === 1 && r.items.find((x) => x.key === 'e:1')?.p === 2 && r.folders[0]?.n === 1 && r.marks['t:1:0']?.fd === '1');
    r = await bot.reviewApi({ act: 'mark', b: 'rv1', key: 't:1:1', fd: 'new', note: 'верх срезан' }, 'T0K');
    const r2 = await bot.reviewApi({ act: 'mark', b: 'rv2', key: 't:1:0', fd: 'new' }, 'T0K');
    const r3 = await bot.reviewApi({ act: 'mark', b: 'rv1', keys: ['t:2:0', 'h:1'], fd: r.fd, note: 'тоже' }, 'T0K');
    const f2 = r.folders.find((f) => f.id === r.fd);
    check('Вырезки: папки у каждой книги свои, номер — по порядку в книге, цвет по кругу, комментарий новой папки — её общий',
      f2?.name === '2' && f2.color === 'orange' && f2.note === 'верх срезан' && r2.folders.length === 1 && r2.folders[0].name === '1'
      && r3.keys.length === 2 && r3.folders.find((f) => f.id === r.fd).n === 3, JSON.stringify([r.folders, r2.folders]));
    r = await bot.reviewApi({ act: 'mark', b: 'rv1', t: 'm', p: 2, x: 0.3, y: 0.62, fd: r.fd }, 'T0K');
    check('Вырезки: «нет задания» — место на странице', r.ok && (await bot.reviewApi({ act: 'book', b: 'rv1' }, 'T0K')).miss.some((m) => m.p === 2 && m.y === 0.62)
      && !(await bot.reviewApi({ act: 'mark', b: 'rv1', t: 'm', p: 9, x: 0.3, y: 0.6, fd: r.fd }, 'T0K')).ok);
    r = await bot.reviewApi({ act: 'fedit', b: 'rv1', fd: f2.id, name: 'Дроби', color: 'blue', note: 'верх дроби срезан' }, 'T0K');
    const fl = await bot.reviewApi({ act: 'folder', b: 'rv1', fd: f2.id }, 'T0K');
    check('Вырезки: папку — переименовать, цвет, общий комментарий; в папке — вырезки с комментариями',
      r.folders.find((f) => f.id === f2.id)?.name === 'Дроби' && r.folders.find((f) => f.id === f2.id).color === 'blue' && fl.list.length === 4 && fl.list.some((x) => x.note === 'тоже'));
    check('Вырезки: непустую папку не удалить', !(await bot.reviewApi({ act: 'delfolder', b: 'rv1', fd: f2.id }, 'T0K')).ok);
    await bot.reviewApi({ act: 'seen', b: 'rv1', keys: ['t:1:0', 't:1:1', 't:1:0'] }, 'T0K');
    await bot.reviewApi({ act: 'bm', b: 'rv1', key: 't:1:1', on: true }, 'T0K');
    r = await bot.reviewApi({ act: 'book', b: 'rv1' }, 'T0K');
    check('Вырезки: просмотренные и метка «досюда проверил» запоминаются', r.seen.length === 2 && r.bm.join() === 't:1:1'
      && (await bot.reviewApi({ act: 'bm', b: 'rv1', key: 't:1:1', on: false }, 'T0K')).bm.length === 0);
    server.gh.length = 0;
    r = await bot.reviewApi({ act: 'sync' , b: 'rv1' }, 'T0K');
    const put = server.gh.find((g) => g.method === 'PUT' && /checks\/books\/crops\.md/.test(g.path));
    const md = put && Buffer.from(put.body.content, 'base64').toString();
    check('Вырезки: отметки для ИИ — checks/books/crops.md по книгам и папкам, с комментариями', r.synced && /Математика \(`rv1`\) · папка Дроби — 4/.test(md)
      && /> верх дроби срезан/.test(md) && /стр\. 4 \(файл 2\), №3 \| тоже/.test(md) && /место x 0\.3, y 0\.62/.test(md) && /Биология \(`rv2`\) · папка 1 — 1/.test(md), md);
    server.gh.length = 0;
    await bot.reviewApi({ act: 'sync', b: 'rv1' }, 'T0K');
    check('Вырезки: без новых отметок второй раз на GitHub не пишет', !server.gh.some((g) => g.method === 'PUT'));
    await bot.reviewApi({ act: 'unmark', b: 'rv2', key: 't:1:0' }, 'T0K');
    check('Вырезки: убрать отметку; пустую папку — удалить', (await bot.reviewApi({ act: 'delfolder', b: 'rv2', fd: r2.fd }, 'T0K')).folders.length === 0);
    const hadOrigin = await storage.get('origin');
    if (!hadOrigin) await storage.put('origin', 'https://bot.test');
    check('Вырезки: в меню книг — кнопка окна «🔍 Проверить вырезки»', (await bot.booksMenu()).markup.inline_keyboard.flat().some((b) => b.web_app?.url.endsWith('/review')));
    if (!hadOrigin) await storage.delete('origin');
    check('Вырезки: PDF для окна — файл книги в релизе', (await bot.reviewAsset('rv1'))?.asset === 77 && !(await bot.reviewAsset('нет')));
    for (const k of ['book:rv1', 'book:rv2', 'cropmarks', 'cropseen:rv1', 'cropbm:rv1']) await storage.delete(k);
  }
  // /test: имитация двух частей из настоящей литературы
  await storage.put('book:litR', { id: 'litR', name: 'lit.pdf', title: 'Литература - 10 класс (2022)', asset: 55, pages: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12'], offset: 0, target: tg(lit),
    paras: { 1: [1, 3], 2: [4, 6], 3: [7, 9], 4: [10, 12] }, tasks: {} });
  await bot.bookPartsDemo(); c = take();
  check('Имитация частей (/test): три запроса — тема только во 2-й части сама, «ч1» явно, страница в обеих — спрашивает',
    c.filter((x) => /Ты пишешь/.test(text(x))).length === 3 && c.some((x) => x.method === 'sendMediaGroup' && x.payload.media.map((m) => m.media).join() === 'R7,R8,R9')
    && c.some((x) => x.method === 'sendMediaGroup' && x.payload.media.map((m) => m.media).join() === 'R1,R2,R3') && c.some((x) => /в какой части/.test(text(x))));
  await bot.clearTestJunk(); take();
  check('…после отметки демо-части убраны, настоящая книга на месте', !(await storage.get('book:demo_p1')) && !(await storage.get('book:demo_p2')) && !!(await storage.get('book:litR')));
  await storage.delete('book:litR');
  await storage.delete('bntlog');
}
// домашка: «Начать» присылает страницы из задания
const rusId = (await bot.bookTargets()).find((t) => /Рус/.test(t.name)).id;
await storage.put('myhw:bk1', { id: 'bk1', subj: 'Рус.яз', subjId: rusId, date: '2026-11-18', n: 1, text: 'упр на стр 3', diff: 2, imp: 1, done: false, photos: [] });
await bot.handleUpdate(cb('hi:mbk1:a:')); c = take();
check('Карточка домашки: кнопка «▶️ Начать»', kbOf(c[0]).some((b) => b.callback_data === 'hg:mbk1'));
await bot.handleUpdate(cb('hg:mbk1')); c = take();
check('«Начать»: в процессе + страница из книги', (await storage.get('myhw:bk1')).started === true && c.some((x) => x.method === 'sendPhoto' && x.payload.photo === 'P5'));
// повторная книга по русскому → спросит, заменить ли
server.gh.length = 0;
await bot.handleUpdate(docMsg('Русский язык новое издание.pdf', 4 * 1024 * 1024)); take();
const bid2 = server.gh[0].body.inputs.id;
await bot.bookDone({ id: bid2, ok: true, name: 'Русский язык новое издание.pdf', size: 4 * 1024 * 1024, asset: 8, pages: ['N1', 'N2'], offset: 0, paras: {} });
c = take();
const rep = kbOf(c[0]).find((b) => b.callback_data.startsWith('br:'));
check('Вторая книга по русскому: спрашивает (заменить / для допов)', !!rep);
await bot.handleUpdate(cb(rep.callback_data)); take();
check('Замена: старая удалена (и с GitHub)', !(await storage.get(`book:${bid}`)) && server.gh.some((g) => g.method === 'DELETE' && g.path.endsWith('/releases/assets/7')));
const bk = [...(await storage.list({ prefix: 'book:' })).values()][0];
server.gh.length = 0;
await bot.handleUpdate(cb(`brp:${bk.id}`)); c = take();
const progId = c.find((x) => x.method === 'sendMessage' && /Обрабатываю заново/.test(text(x)))?.result_id;
check('«Обработать заново»: ход — отдельным сообщением, «чистый чат» его не тронет', !!progId && !((await storage.get('screens')) || []).includes(progId));
check('«Обработать заново»: запуск из релиза с тем же id', server.gh[0]?.body.inputs.release === '1' && server.gh[0].body.inputs.id === bk.id);
await bot.bookDone({ id: bk.id, ok: true, name: bk.name, size: bk.size, asset: 11, pages: ['R1', 'R2', 'R3'], offset: 0, paras: { 7: [1, 3] } }); c = take();
const rb = await storage.get(`book:${bk.id}`);
check('…книга обновилась, привязка осталась', /Обработал заново/.test(text(c[0])) && rb.pages[0] === 'R1' && rb.paras[7] && rb.target?.type === 's');
check('…«Обработал заново» — в том же сообщении, а не новым', c.length === 1 && c[0].method === 'editMessageText' && c[0].payload.message_id === progId);
{ // «Обновить все книги»: одно сообщение, оно обновляется по мере готовности
  await storage.put('book:zz2', { ...rb, id: 'zz2', asset: 12, target: { type: 's', id: '99', name: 'Химия' }, name: 'химия_10_класс.pdf' });
  server.gh.length = 0;
  await bot.handleUpdate(cb('brpa')); c = take();
  check('Обновить все: одно новое сообщение «Обновляю книги · 0%», меню книг на месте', c.filter((x) => x.method === 'sendMessage' && /Обновляю книги<\/b> · 0%/.test(text(x))).length === 1
    && c.some((x) => x.method === 'editMessageText' && /Книги на GitHub/.test(text(x))) && server.gh.length === 2);
  await bot.bookDone({ id: 'zz2', kind: 'progress', pct: 40, what: 'читаю текст' }); c = take();
  check('Ход в процентах: книга прислала 40% — общий 20%, у книги «40% читаю текст»', c.length === 1 && c[0].method === 'editMessageText'
    && /Обновляю книги<\/b> · 20%/.test(text(c[0])) && /40% <i>читаю текст/.test(text(c[0])));
  { // долгая книга шлёт проценты — значит жива: через 45 минут после запуска второй раз не запускается
    const j = await storage.get('bookjob:zz2');
    await storage.put('bookjob:zz2', { ...j, at: Date.now() - 50 * 60 * 1000 });
    await bot.bookDone({ id: 'zz2', kind: 'progress', pct: 41, what: 'читаю текст' }); take();
    server.gh.length = 0;
    await bot.recoverBookJobs(); take();
    const r1 = await bot.bookDone({ id: 'zz2', ok: false, error: 'обработка на GitHub упала или не уложилась по времени — подробности в Actions' }); take();
    check('«Упала» от двойника, пока книга шлёт проценты, — не верим', r1.ignored === true && !!(await storage.get('bookjob:zz2')));
    { // книгу сочли упавшей, а живая обработка прислала проценты и результат — принимаем
      const jj = await storage.get('bookjob:zz2');
      await storage.delete('bookjob:zz2'); await storage.put('bookfail:zz2', jj);
      const r2 = await bot.bookDone({ id: 'zz2', kind: 'progress', pct: 42, what: 'читаю' }); take();
      check('Сочли упавшей — проценты живой обработки возвращают её', r2.ok === true && !!(await storage.get('bookjob:zz2')));
    }
    check('Долгая обработка с процентами не перезапускается через 45 минут', (await storage.get('bookjob:zz2')).seen > Date.now() - 5000
      && !server.gh.some((g) => g.body?.inputs?.id === 'zz2'));
  }
  await bot.bookDone({ id: 'zz2', kind: 'progress', pct: 45, what: 'читаю текст' }); c = take();
  check('Ход в процентах: чаще раза в 15 с сообщение не правится', c.length === 0 && (await storage.get('bookBatch')).items.zz2.pct === 45);
  await bot.bookDone({ id: bk.id, ok: true, name: bk.name, size: bk.size, asset: 13, pages: ['R1', 'R2'], offset: 0, paras: { 1: [1, 2] } }); c = take();
  check('Обновить все: готова одна — то же сообщение «73%», нового нет', c.length === 1 && c[0].method === 'editMessageText' && /73%/.test(text(c[0])) && /✅/.test(text(c[0])) && /⏳/.test(text(c[0])));
  await bot.bookDone({ id: 'zz2', ok: false, error: 'упало' }); c = take();
  check('Обновить все: всё — «Книги обновлены», ошибка с кнопкой «Повторить»', c.length === 1 && /Книги обновлены<\/b> · 2 из 2/.test(text(c[0])) && /❌/.test(text(c[0]))
    && kbOf(c[0]).some((b) => b.callback_data === 'brp:zz2') && kbOf(c[0]).some((b) => b.callback_data === 'bkm'));
  { // ⏳: долго думает — сначала «⏳», настоящее сообщение, потом «⏳» убирается; быстрый ответ — без «⏳»
    await bot.hourglass(async () => { await new Promise((r) => setTimeout(r, 40)); await bot.tg.send(bot.owner, 'готово'); }, 5); c = take();
    const hg = c.findIndex((x) => x.method === 'sendMessage' && x.payload.text === '⏳'), ok = c.findIndex((x) => x.payload.text === 'готово');
    const del = c.findIndex((x) => x.method === 'deleteMessage' && x.payload.message_id === c[hg]?.result_id);
    check('⏳ при долгом ответе: «⏳» → ответ → «⏳» удалён', hg >= 0 && hg < ok && ok < del);
    await bot.hourglass(async () => { await bot.tg.send(bot.owner, 'быстро'); }, 200); c = take();
    check('⏳ при быстром ответе не появляется', c.length === 1 && c[0].payload.text === 'быстро');
  }
  await bot.handleUpdate(cb(`bo:${bk.id}`)); c = take();
  const card = c.find((x) => x.payload.rich_message);
  check('Карточка книги: как профиль — таблица, название предмета, файл без «_» и «.pdf»', !!card && /<b>[^<]*Рус/.test(text(card)) && /<table bordered>/.test(text(card))
    && /<td>📄 Страницы<\/td><td><b>2<\/b>/.test(text(card)) && /💾 Размер/.test(text(card)) && /Как спросить/.test(text(card)) && !/\.pdf/.test(text(card)));
  await bot.handleUpdate(cb('bkm')); c = take();
  check('Карточка книги → «◀ Книги»: меню книг (даже из карточки другого вида)', c.some((x) => /Книги на GitHub/.test(text(x))));
  { // новая версия обработки: бот сам перечитывает все книги, тихо; в конце одно сообщение, копии убраны, «что проверить»
    const keep = { ...(await storage.get('book:zz2')) };
    await storage.delete('bookV'); await storage.delete('bookBatch');
    for (const k of (await storage.list({ prefix: 'bookjob:' })).keys()) await storage.delete(k);
    await storage.put('book:zz2', { ...keep, title: 'Химия - 10 класс (2022)' });
    await storage.put('book:zz4', { ...keep, id: 'zz4', asset: 44, at: 1, title: undefined, name: 'kimyo.pdf' });
    await storage.delete('tst:seen:books');
    server.gh.length = 0;
    bot.bookVOnly = ['zz4']; // версия только для нужных книг (BOOK_V_ONLY)
    await bot.bookAutoUpdate(); take();
    const only = server.gh.filter((g) => g.body?.inputs).map((g) => g.body.inputs.id);
    check('Новая версия книг для одной книги (BOOK_V_ONLY) — перечитывает только её', only.length === 1 && only[0] === 'zz4');
    await storage.delete('bookV'); await storage.delete('bookBatch');
    for (const k of (await storage.list({ prefix: 'bookjob:' })).keys()) await storage.delete(k);
    bot.bookVOnly = [];
    server.gh.length = 0;
    const started = await bot.bookAutoUpdate(); c = take();
    const ids = server.gh.filter((g) => g.body?.inputs).map((g) => g.body.inputs.id);
    check('Новая версия книг: перечитывает все сам, без сообщений', started && ids.includes('zz2') && ids.includes('zz4') && !c.some((x) => x.method === 'sendMessage'));
    check('…второй раз (та же версия) — не перечитывает', (await bot.bookAutoUpdate()) === false);
    { // вышла ещё версия, пока перечитывает: дождётся и перечитает ещё раз, сообщение одно в конце
      await storage.put('bookV', 'старая');
      check('Новая версия во время перечитывания — запомнил «ещё раз»', (await bot.bookAutoUpdate()) === true && (await storage.get('bookBatch')).again === true);
      const bb = await storage.get('bookBatch'); delete bb.again; await storage.put('bookBatch', bb); // дальше — как обычно
    }
    await bot.bookDone({ id: 'zz2', ok: true, name: 'химия.pdf', size: 1, asset: 12, pages: ['A', 'B'], offset: 0, paras: { 1: [1, 2], 2: [2, 2] }, title: 'Химия - 10 класс (2022)' }); c = take();
    check('…готова одна — тишина', !c.some((x) => x.method === 'sendMessage' || x.method === 'editMessageText'));
    await bot.bookDone({ id: 'zz4', ok: true, name: 'kimyo.pdf', size: 1, asset: 45, pages: ['C', 'D'], offset: 0, paras: { 1: [1, 2] }, title: 'Химия - 10 класс (2022)' });
    for (const [id, it] of Object.entries((await storage.get('bookBatch')).items)) if (it.s === 'wait') await bot.bookDone({ id, ok: true, name: 'x.pdf', size: 1, asset: 46, pages: ['E'], offset: 0, paras: {} });
    c = take();
    const fin = c.find((x) => x.method === 'sendMessage' && /перечитал сам/.test(text(x)));
    check('…все готовы — одно сообщение «Книги перечитал сам», копия убрана (осталась лучше разобранная)', !!fin && /Убрал копии/.test(text(fin)) && /Kimyo/.test(text(fin))
      && !(await storage.get('book:zz4')) && !!(await storage.get('book:zz2')));
    check('…карточка: название по титулу вместо имени файла', /Химия - 10 класс \(2022\)/.test(bot.bookCardHtml(await storage.get('book:zz2'))));
  }
  await storage.delete('book:zz2');
  bot.demoDelay = 0;
  await bot.bookBatchDemo(); c = take();
  check('Демо «Обновить все книги»: одно сообщение, 3 правки до «Книги обновлены (демо)»', c.filter((x) => x.method === 'sendMessage').length === 1
    && c.filter((x) => x.method === 'editMessageText').length === 3 && /Книги обновлены<\/b> <i>\(демо\)<\/i> · 3 из 3/.test(text(c.at(-1))) && !(await storage.get('book:d1')));
  const rk = kbOf(c.at(-1)).find((x) => /Повторить/.test(x.text));
  await bot.handleUpdate(cb(rk.callback_data)); c = take();
  check('Демо: «Повторить: Химия» — повтор имитации в том же сообщении, без «Книга не найдена»', rk.callback_data === 'bkdr'
    && c.filter((x) => x.method === 'editMessageText').length === 2 && !/❌/.test(text(c.filter((x) => x.method === 'editMessageText').at(-1))) && !c.some((x) => /не найдена/.test(x.payload.text || '')));
  // повторная обработка: сжатие — только у книг, где его ещё не проверяли; отмена
  const MB = 1024 * 1024;
  await storage.put('book:zz3', { ...rb, id: 'zz3', asset: 14, squeeze: { st: 'none', from: MB, to: MB }, target: { type: 's', id: '98', name: 'Физика' }, name: 'физика.pdf' });
  const fresh = await storage.get(`book:${bk.id}`); delete fresh.squeeze; await storage.put(`book:${bk.id}`, fresh);
  server.gh.length = 0;
  await bot.handleUpdate(cb('brpa')); c = take();
  const disp = server.gh.filter((g) => g.body?.inputs);
  check('Обновить все: сжатие проверяется только у книг, где его ещё не было (уже сжатые/компактные — только перечитать)',
    disp.find((g) => g.body.inputs.id === bk.id)?.body.inputs.squeeze === '1' && !('squeeze' in (disp.find((g) => g.body.inputs.id === 'zz3')?.body.inputs || { squeeze: 1 })));
  const prog = c.find((x) => x.method === 'sendMessage' && /Обновляю книги/.test(text(x)));
  check('Ход обработки: кнопка «✖ Отменить»', kbOf(prog).some((b) => b.callback_data === 'bkx:b'));
  check('book.py: «меня не отменили?» — нет', (await bot.bookDone({ id: 'zz3', kind: 'alive' })).ok === true);
  await bot.bookDone({ id: bk.id, ok: true, name: bk.name, size: 3 * MB, asset: 15, sha: 's1', pages: ['R1', 'R2'], offset: 0, paras: { 1: [1, 2] },
    squeeze: { st: 'done', from: 5 * MB, to: 3 * MB, ways: [{ id: 'photo', b: 2 * MB }] } }); take();
  const sq = await storage.get(`book:${bk.id}`);
  check('Повторная обработка со сжатием: отчёт, новый размер и файл сохранены', sq.squeeze?.st === 'done' && sq.size === 3 * MB && sq.asset === 15 && sq.sha === 's1');
  server.ghRuns = { workflow_runs: [{ id: 501, status: 'in_progress', display_title: 'Книга zz3' }, { id: 502, status: 'completed', display_title: 'Книга zz3' },
    { id: 503, status: 'queued', display_title: `Книга ${bk.id}` }] };
  server.gh.length = 0;
  await bot.handleUpdate(cb('bkx:b')); c = take();
  const cancels = server.gh.filter((g) => g.method === 'POST' && /\/cancel$/.test(g.path)).map((g) => g.path.split('/').at(-2));
  check('✖ Отменить (обновление): остановлен только идущий запуск оставшейся книги, файл книги не тронут', cancels.join() === '501'
    && !server.gh.some((g) => g.method === 'DELETE') && !(await storage.get('bookjob:zz3')) && !!(await storage.get('book:zz3')));
  check('✖ Отменить: сообщение — «Остановил», у книги «отменено»', c.some((x) => /✖ Остановил/.test(text(x)) && /отменено/.test(text(x)) && /✅/.test(text(x))));
  check('book.py после отмены: «меня отменили» → ok:false', (await bot.bookDone({ id: 'zz3', kind: 'alive' })).ok === false);
  await storage.delete('book:zz3');
  // новая книга: «Принял» с кнопкой отмены; отмена — запуск остановлен, файл из релиза убран
  server.gh.length = 0;
  await bot.handleUpdate(docMsg('Физика 9 класс.pdf', 5 * MB)); c = take();
  const nid = server.gh.find((g) => g.body?.inputs)?.body.inputs.id;
  const acc = c.find((x) => /Принял/.test(text(x)));
  check('«Принял»: кнопка «✖ Отменить»', kbOf(acc).some((b) => b.callback_data === `bkx:${nid}`));
  await bot.bookDone({ id: nid, kind: 'progress', pct: 30, what: 'рисую страницы' }); c = take();
  check('Новая книга: «Обрабатываю · 30%» в том же сообщении, кнопка «Отменить» на месте', c.length === 1 && c[0].method === 'editMessageText'
    && /Обрабатываю.*30%/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data === `bkx:${nid}`));
  server.ghRuns = { workflow_runs: [{ id: 601, status: 'queued', display_title: `Книга ${nid}` }] };
  server.ghRelease = { assets: [{ id: 701, name: `${nid}.pdf`, size: MB }, { id: 702, name: 'другая.pdf', size: MB }] };
  server.gh.length = 0;
  await bot.handleUpdate(cb(`bkx:${nid}`)); c = take();
  check('✖ Отменить (новая книга): запуск остановлен, её файл убран, другие не тронуты, задание забыто',
    server.gh.some((g) => g.method === 'POST' && g.path.endsWith('/runs/601/cancel')) && server.gh.filter((g) => g.method === 'DELETE').map((g) => g.path.split('/').pop()).join() === '701'
    && !(await storage.get(`bookjob:${nid}`)) && c.some((x) => /Отменил/.test(text(x))));
  await bot.handleUpdate(cb(`bkx:${nid}`)); c = take();
  check('✖ Отменить ещё раз — «уже закончилась»', c.some((x) => /уже закончилась/.test(text(x))));
  delete server.ghRuns; delete server.ghRelease;
  await storage.put(`book:${bk.id}`, { ...sq, size: bk.size }); // размер как был — дальше проверяется «сколько занято»
}
await bot.handleUpdate(cb('sm:bk')); c = take();
check('Настройки → Книги: сколько занято из 2 ГБ', /1 шт · 4,0 МБ из 2 ГБ/.test(text(c[0])) && /рус п18 №5/.test(text(c[0])));
// задания: вырезанные картинки по номеру
const nb = [...(await storage.list({ prefix: 'book:' })).values()][0];
await storage.put(`book:${nb.id}`, { ...nb, pages, offset: 2, paras: { 5: [4, 6] }, tasks: { 5: [[1, 'T1'], [2, 'T2']], 6: [[3, 'T3']], 9: [[1, 'T1b']] } });
await bot.handleUpdate(msg('рус стр 3 №1')); c = take();
check('«рус стр 3 №1» → вырезанное задание', c[0]?.method === 'sendPhoto' && c[0].payload.photo === 'T1' && /№1/.test(c[0].payload.caption));
await bot.handleUpdate(msg('рус п5 упр 2')); c = take();
check('«рус п5 упр 2» → задание из параграфа', c[0]?.payload.photo === 'T2');
await bot.handleUpdate(msg('рус №3')); c = take();
check('«рус №3» (номер один на книгу) → сразу задание', c[0]?.payload.photo === 'T3');
await bot.handleUpdate(msg('рус №1')); c = take();
const k1 = kbOf(c[0]).find((b) => b.callback_data === `bq:${nb.id}:k1-9`);
check('«рус №1» встречается дважды → спрашивает, в каком параграфе', !!k1);
await bot.handleUpdate(cb(k1.callback_data)); c = take();
check('…выбрал → прислал то самое задание', c.some((x) => x.payload.photo === 'T1b'));
await storage.put('myhw:bk2', { id: 'bk2', subj: 'Рус.яз', subjId: rusId, date: '2026-11-18', n: 1, text: 'п5 №2 и №3', diff: 2, imp: 1, done: false, photos: [] });
await bot.handleUpdate(cb('hg:mbk2')); c = take();
check('«Начать» с «п5 №2 и №3» → оба задания', c.filter((x) => x.method === 'sendPhoto').map((x) => x.payload.photo).join() === 'T2,T3');
await bot.handleUpdate(msg('рус п5 №1-3')); c = take();
check('«рус п5 №1-3» → задания с 1 по 3 альбомом', c[0]?.method === 'sendMediaGroup' && c[0].payload.media.map((m) => m.media).join() === 'T1,T2,T3');
await storage.put(`book:${nb.id}`, { ...(await storage.get(`book:${nb.id}`)), tasks: { 5: [['4.17', 'D17'], ['4.18', 'D18']], 6: [['4.19', 'D19']] } });
await bot.handleUpdate(msg('рус №4.18')); c = take();
check('«рус №4.18» → номер через точку', c[0]?.payload.photo === 'D18');
await bot.handleUpdate(msg('рус №4.17-19')); c = take();
check('«рус №4.17-19» → 4.17, 4.18, 4.19', c[0]?.method === 'sendMediaGroup' && c[0].payload.media.map((m) => m.media).join() === 'D17,D18,D19');
// задания со значками: бот спрашивает названия значков, потом «стр 3 домик»
await storage.put(`book:${nb.id}`, { ...(await storage.get(`book:${nb.id}`)), taskKind: 'icons', paraKind: 'toc',
  tasks: { 5: [['1', 'I1', 0], ['2', 'I2', 1], ['3', 'I3', 1]] }, icons: [{ fid: 'IC0', count: 5, names: [] }, { fid: 'IC1', count: 3, names: [] }] });
await bot.askIconNames(nb.id, 0); c = take();
check('Значки: бот показывает значок и спрашивает название', c[0]?.method === 'sendPhoto' && c[0].payload.photo === 'IC0' && /Как ты его называешь/.test(c[0].payload.caption));
await bot.handleUpdate(msg('Перо, ручка')); c = take();
check('…следующий значок', c[0]?.payload.photo === 'IC1');
await bot.handleUpdate(msg('дом, домик')); c = take();
check('…значки запомнил', /Значки запомнил/.test(text(c[0])) && (await storage.get(`book:${nb.id}`)).icons[1].names.join() === 'дом,домик');
await bot.handleUpdate(msg('рус стр 3 домик')); c = take();
check('«рус стр 3 домик» → оба задания с домиком', photosOf(c).join() === 'I2,I3');
await bot.handleUpdate(msg('стр 3 дом 2')); c = take();
check('«стр 3 дом 2» → второе задание с домиком (без предмета, по значку)', photosOf(c).join() === 'I3');
await bot.handleUpdate(msg('стр 3 перо, дом 1-2')); c = take();
check('«стр 3 перо, дом 1-2» — части через запятую наследуют страницу', photosOf(c).join() === 'I1,I2,I3');
{ // домашка из дневника «стр 3 ручка, дом» — материалы: и перо, и дом (30.11: в домашке «дом» не находился)
  const nbk = await storage.get(`book:${nb.id}`);
  await bot.sendPagesForText(nbk.target.type, nbk.target.id, 'Стр. 3 упр. ручка, дом'); c = take();
  check('Домашка «Стр. 3 упр. ручка, дом» → и перо, и оба дома', photosOf(c).join() === 'I1,I2,I3');
}
await bot.handleUpdate(msg('рус стр 3 №1')); c = take();
check('«рус стр 3 №1» в книге со значками → первое на странице', c[0]?.payload.photo === 'I1');
await bot.handleUpdate(msg('рус №1')); c = take();
check('«рус №1» без страницы в книге со значками → просит страницу', /без номеров/.test(text(c[0])));
await bot.handleUpdate(msg('рус №5')); c = take();
check('«рус №5» в книге без такого задания → тема/параграф 5 (как пишут в дневнике)', c[0]?.method === 'sendMediaGroup' && /урок 5/.test(c[0].payload.media[0].caption));
await bot.handleUpdate(msg('рус урок 5')); c = take();
check('«рус урок 5» → страницы урока', c[0]?.method === 'sendMediaGroup' && /урок 5/.test(c[0].payload.media[0].caption));

// допы: ищем по началу названия
await storage.put('dop:dx', { id: 'dx', name: 'Курсы английского', days: [0], start: '15:00', end: '16:00' });
server.gh.length = 0;
await bot.handleUpdate(docMsg('Курсы английского Unit 1-5.pdf', 1024 * 1024)); take();
await bot.bookDone({ id: server.gh[0].body.inputs.id, ok: true, name: 'Курсы английского Unit 1-5.pdf', size: 1024 * 1024, asset: 9, pages: ['E1', 'E2', 'E3'], offset: 0, paras: {} });
c = take();
check('Книга для допов сама привязалась по названию', /Курсы английского/.test(text(c[0])) && /Книга готова/.test(text(c[0])));
await bot.handleUpdate(msg('курсы стр 2')); c = take();
check('«курсы стр 2» → страница из книги допов', c[0]?.payload.photo === 'E2');
await bot.handleUpdate(msg('англ курсы стр 3')); c = take();
check('«англ курсы стр 3» — слова в любом порядке', c[0]?.payload.photo === 'E3');

// сжатие: отчёт в «Книга готова» и карточке, «эта книга уже есть», уборка дублей
{
  const MB = 1024 * 1024;
  server.gh.length = 0;
  await bot.handleUpdate(docMsg('Курсы английского Unit 6-9.pdf', 20 * MB)); take();
  const sid = server.gh[0].body.inputs.id;
  await bot.bookDone({ id: sid, ok: true, name: 'Курсы английского Unit 6-9.pdf', size: 30 * MB, asset: 21, pages: ['S1', 'S2'], offset: 0, paras: {}, sha: 'abc',
    squeeze: { st: 'done', from: 44.5 * MB, to: 30 * MB, ways: [{ id: 'photo', b: 10 * MB }, { id: 'same', b: 4.5 * MB }, { id: 'pack', b: 0 }], new: true, failed: ['cmyk'] } });
  take();
  await bot.handleUpdate(cb(`bo:${sid}`)); c = take();
  const ready = text(c.find((x) => x.payload.rich_message) || c[0]);
  check('Сжатие: в карточке (и «Книга готова» — та же карточка) — сколько убрал и какими способами', /🗜 Сжатие<\/td><td><b>−14,5 МБ<\/b> \(44,5 МБ → 30,0 МБ\) · фото, повторы</.test(ready) && !/пересжатие/.test(ready));
  check('Сжатие: «записал для ИИ» и «испортило бы» в карточке не пишутся (ИИ видит журнал сам)', !/🆕/.test(ready) && !/испортило бы/.test(ready) && !/записал для ИИ/.test(ready)
    && (await storage.get(`book:${sid}`)).sha === 'abc');
  const { squeezeLine } = await import('../books/books.js');
  check('Сжатие: «не нужно» / «уже компактная» / «оставил как было»', /выиграл бы ~0,3 МБ/.test(squeezeLine({ st: 'small', guess: 0.3 * MB }))
    && /уже компактная/.test(squeezeLine({ st: 'none' })) && /оставил как было: проверка/.test(squeezeLine({ st: 'kept', note: 'проверка качества не прошла' })));
  server.gh.length = 0;
  await bot.handleUpdate(docMsg('Курсы англ копия.pdf', 5 * MB)); take();
  const did = server.gh[0].body.inputs.id;
  let r = await bot.bookDone({ id: did, kind: 'dup', of: 'нет-такой', sha: 'abc' });
  check('Дубль: файл есть, а книги в боте нет — обработка идёт дальше', r.dup === false && !!(await storage.get(`bookjob:${did}`)));
  r = await bot.bookDone({ id: did, kind: 'dup', of: sid, sha: 'abc' }); c = take();
  check('Дубль: «Эта книга уже есть» с кнопкой открыть, второй раз не грузит', r.dup === true && !(await storage.get(`bookjob:${did}`))
    && c.some((x) => /Эта книга уже есть/.test(text(x)) && kbOf(x).some((b) => b.callback_data === `bo:${sid}`)));
  // одну книгу прислали два раза подряд: в релизе её ещё нет, первая уже обрабатывается с тем же отпечатком
  server.gh.length = 0;
  await bot.handleUpdate(docMsg('Алгебра 10.pdf', 5 * MB)); take();
  await bot.handleUpdate(docMsg('Алгебра 10 (2).pdf', 5 * MB)); take();
  const [t1, t2] = server.gh.map((g) => g.body.inputs.id);
  r = await bot.bookDone({ id: t1, kind: 'dup', of: null, sha: 'twin' });
  const r2 = await bot.bookDone({ id: t2, kind: 'dup', of: null, sha: 'twin' }); c = take();
  check('Дубль: та же книга дважды подряд — первая обрабатывается, вторая «уже обрабатывается»', r.dup === false && r2.dup === true
    && !!(await storage.get(`bookjob:${t1}`)) && !(await storage.get(`bookjob:${t2}`)) && c.some((x) => /уже обрабатывается/.test(text(x))));
  await storage.delete(`bookjob:${t1}`);
  // «✏️ Переименовать» — только у книги из «Другое»: файл в ветке library под новым именем, README тоже
  const readme = '## Что лежит\n### Другое\n| Книга | Размер |\n|---|---|\n| 881251821-УСМАНОВ-Алгебра-РУС | 18,8 МБ |\n';
  const b64 = (t) => Buffer.from(t, 'utf8').toString('base64');
  server.ghHook = (m, p) => {
    if (m === 'GET' && p.endsWith('/git/ref/heads/library')) return [200, { object: { sha: 'L1' } }];
    if (m === 'GET' && p.endsWith('/git/commits/L1')) return [200, { tree: { sha: 'T1' } }];
    if (m === 'GET' && p.endsWith('/contents/Учебники/Другое/881251821-УСМАНОВ-Алгебра-РУС.pdf')) return [200, { sha: 'B1' }];
    if (m === 'GET' && p.endsWith('/contents/README.md')) return [200, { content: b64(readme) }];
    if (m === 'POST' && p.endsWith('/git/trees')) return [201, { sha: 'T2' }];
    if (m === 'POST' && p.endsWith('/git/commits')) return [201, { sha: 'C2' }];
    if (m === 'PATCH' && p.endsWith('/git/refs/heads/library')) return [200, { ref: 'refs/heads/library', object: { sha: 'C2' } }];
    return null;
  };
  await storage.put('book:usm', { id: 'usm', name: '881251821-УСМАНОВ-Алгебра-РУС.pdf', pages: ['P'], library: { path: 'Учебники/Другое/881251821-УСМАНОВ-Алгебра-РУС.pdf', st: 'added', meta: {} } });
  await storage.put('book:shk', { id: 'shk', name: 'x.pdf', pages: ['P'], title: 'ОГП - 10 класс (2023)', library: { path: 'Учебники/10 класс/ОГП - 10 класс (2023).pdf', st: 'added', meta: { subject: 'ОГП', grade: 10, year: 2023 } } });
  check('Переименовать: кнопка только у книги из «Другое»', kbOf({ payload: { reply_markup: bot.bookCard(await storage.get('book:usm')).markup } }).some((b) => b.callback_data === 'bmv:usm')
    && !kbOf({ payload: { reply_markup: bot.bookCard(await storage.get('book:shk')).markup } }).some((b) => /^bmv:/.test(b.callback_data)));
  await bot.handleUpdate(cb('bmv:usm')); take(); server.gh.length = 0;
  await bot.handleUpdate(msg('Усманов: сборник задач по алгебре')); c = take();
  const tree = server.gh.find((g) => g.method === 'POST' && g.path.endsWith('/git/trees'))?.body.tree || [];
  const ub = await storage.get('book:usm');
  check('Переименовать: файл в «Другое» под новым именем (тот же PDF), старое имя убрано, README исправлен, в боте — новое название',
    tree.some((t) => t.path === 'Учебники/Другое/Усманов сборник задач по алгебре.pdf' && t.sha === 'B1') && tree.some((t) => t.path === 'Учебники/Другое/881251821-УСМАНОВ-Алгебра-РУС.pdf' && t.sha === null)
    && tree.some((t) => t.path === 'README.md' && /\| Усманов сборник задач по алгебре \|/.test(t.content))
    && ub.title === 'Усманов сборник задач по алгебре' && ub.library.path.endsWith('/Усманов сборник задач по алгебре.pdf') && /Переименовал/.test(text(c[0])));
  server.ghHook = null;
  await storage.delete('book:usm'); await storage.delete('book:shk');

  const mk = (id, asset, target, at) => ({ id, name: `${id}.pdf`, pages: ['P'], asset, at, ...(target ? { target } : {}) });
  await storage.put('book:dA', mk('dA', 101, { type: 's', id: '1', name: 'Физика' }, 1));
  await storage.put('book:dA2', mk('dA2', 102, null, 2));
  await storage.put('book:dB', mk('dB', 103, { type: 's', id: '2', name: 'Химия' }, 3));
  await storage.put('book:dB2', mk('dB2', 106, { type: 's', id: '3', name: 'Биология' }, 4));
  await storage.put('book:dE', { id: 'dE', name: 'пусто.pdf', pages: [], asset: 107 });
  await storage.put('bookjob:jj', { id: 'jj', name: 'идёт.pdf', at: Date.now() });
  server.ghRelease = { assets: [
    { id: 101, name: 'dA.pdf', size: 18 * MB, digest: 'sha256:x' }, { id: 102, name: 'dA2.pdf', size: 18 * MB, digest: 'sha256:x' },
    { id: 103, name: 'dB.pdf', size: 5 * MB, digest: 'sha256:y' }, { id: 106, name: 'dB2.pdf', size: 5 * MB, digest: 'sha256:y' },
    { id: 104, name: 'zz.pdf', size: 1 * MB, digest: 'sha256:z' }, { id: 105, name: 'jj.pdf', size: 2 * MB, digest: 'sha256:w' },
    { id: 107, name: 'dE.pdf', size: 1 * MB, digest: 'sha256:v' }] };
  await storage.delete('mig:bookDup');
  server.gh.length = 0; take();
  r = await bot.bookDupScan(); c = take();
  const del = server.gh.filter((g) => g.method === 'DELETE').map((g) => g.path.split('/').pop()).sort().join();
  check('Дубли: убрал копию без предмета и файл без книги; идущую обработку и запись без страниц не тронул', del === '102,104'
    && !(await storage.get('book:dA2')) && !!(await storage.get('book:dA')) && !!(await storage.get('book:dE')));
  check('Дубли: одна книга у двух разных предметов — оставил обе и сказал', !!(await storage.get('book:dB')) && !!(await storage.get('book:dB2'))
    && c.some((x) => /Дубли книг/.test(text(x)) && /освободил 19,0 МБ/.test(text(x)) && /Химия и Биология/.test(text(x))));
  check('Дубли: второй раз не запускается', (await bot.bookDupScan()) === null);
  // «технические работы»: пока ИИ переделывает часть книг — она отвечает «сейчас нельзя», остальное работает
  server.ghBusy = { on: true, parts: ['find', 'upload'], why: 'поиск по словам', until: Date.now() + 3600e3 };
  bot._busy = null; server.gh.length = 0; take();
  await bot.handleUpdate({ message: { chat: { id: 42 }, text: 'найди клетка' } }); c = take();
  check('Работы: «найди» — «идут работы, поиск по словам временно недоступен»', c.some((x) => /идут работы/.test(text(x)) && /поиск по словам/.test(text(x))));
  await bot.handleUpdate(docMsg('Химия 10.pdf', 1024)); c = take();
  check('Работы: новая книга не запускается, «пришли ещё раз, когда закончатся»', c.some((x) => /идут работы/.test(text(x)) && /ещё раз/.test(text(x)))
    && !server.gh.some((g) => g.body?.inputs));
  check('Работы: запросы по книгам (не в списке) работают', (await bot.bookBusy('query')) === null);
  server.ghBusy = { on: true, parts: ['all'], why: 'x', until: Date.now() - 1000 }; bot._busy = null;
  check('Работы: забыли выключить — флаг сам гаснет по времени', (await bot.bookBusy('find')) === null);
  server.ghBusy = { on: false }; bot._busy = null;
  check('Работы: выключены — всё как обычно', (await bot.bookBusy('upload')) === null);
  delete server.ghBusy; bot._busy = null;
  const { shelfLine } = await import('../books/books.js');
  check('Хранилище в карточке: куда легла / уже было / «Разобрать»', shelfLine({ st: 'added', path: 'books/library/10 класс/Химия - 10 класс (2022).pdf' }) === 'Химия - 10 класс (2022)'
    && /уже было/.test(shelfLine({ st: 'exists', path: 'a/b.pdf' })) && /не узнал класс, год/.test(shelfLine({ st: 'sort', meta: { subject: 'Химия' } })));
  take(); await bot.bookSqueezeDemo(); c = take();
  check('«УРОК 1–2»: п2 находит тему 1 (paraAlias)', bot.resolvePara({ paras: { 1: [1, 2], 3: [3, 4] }, paraAlias: { 2: '1', 4: '3' } }, '2') === '1'
    && bot.resolvePara({ paras: { 1: [1, 2] }, paraAlias: {} }, '5') === null);
  check('Карточка: про непонятное в разборе не пишет (владелец: «убери»)', !/непонятное/.test(bot.bookCardHtml({ id: 'x', name: 'x.pdf', pages: ['a'], paras: {}, tasks: {}, structNotes: 2, paraCrops: {} })));
  { // года в книге нет: кнопка «📅 Год издания» → пишешь год → название с годом, книга перечитывается с этим годом
    const yb = { id: 'yb1', name: 'www.idum.uz__Grade_10_Prepare.pdf', size: 1, asset: 77, pages: ['a'], paras: {}, tasks: {}, paraCrops: {}, title: 'Английский язык - 10 класс',
      library: { path: 'Учебники/10 класс/Английский язык - 10 класс.pdf', st: 'added', meta: { subject: 'Английский язык', grade: 10, year: null } } };
    await storage.put('book:yb1', yb);
    check('Года в книге нет — в карточке кнопка «📅 Год издания», в хранилище «(года в книге нет)»', kbOf({ payload: { reply_markup: bot.bookCard(yb).markup } }).some((x) => x.callback_data === 'byr:yb1')
      && /года в книге нет/.test(bot.bookCardHtml(yb)));
    await bot.handleUpdate(cb('byr:yb1')); take();
    server.gh.length = 0;
    await bot.handleUpdate(msg('2022')); take();
    const yb2 = await storage.get('book:yb1');
    check('…написал «2022» — название «Английский язык - 10 класс (2022)», перечитывается с годом', yb2.year === 2022 && yb2.title === 'Английский язык - 10 класс (2022)'
      && server.gh.some((g) => g.body?.inputs?.id === 'yb1' && g.body.inputs.year === '2022'));
    await storage.delete('book:yb1'); await storage.delete('bookjob:yb1');
  }
  check('Имитация в /test: «Книга готова» с отчётом о сжатии и «Эта книга уже есть», ничего не сохранено', c.length === 2
    && /🗜 Сжатие/.test(text(c[0])) && /демо/.test(text(c[0])) && /Эта книга уже есть/.test(text(c[1])) && !(await storage.get('book:demo')));
  { // учебник из двух частей: «📘 Часть книги» → «1» → «Литература - 10 класс, часть 1 (2022)», перечитывается с частью
    const lb = { id: 'lb1', name: 'lit.pdf', size: 1, asset: 78, pages: ['a'], paras: {}, tasks: {}, paraCrops: {}, title: 'Литература - 10 класс (2022)', collage: Array.from({ length: 12 }, (_, i) => [String(i + 1), `C${i + 1}`]),
      library: { path: 'Учебники/10 класс/Литература - 10 класс (2022).pdf', st: 'added', meta: { subject: 'Литература', grade: 10, year: 2022 } } };
    await storage.put('book:lb1', lb);
    const keys = kbOf({ payload: { reply_markup: bot.bookCard(lb).markup } }).map((x) => x.callback_data);
    check('Карточка: «📘 Часть книги» и «🖼 Коллаж тем»; год в книге есть — кнопки года нет', keys.includes('bpt:lb1') && keys.includes('bcl:lb1') && !keys.includes('byr:lb1'));
    await bot.handleUpdate(cb('bcl:lb1')); c = take();
    check('«🖼 Коллаж тем» → карточки тем альбомами по 10, подпись «темы 1–10»', photosOf(c).length === 12 && c[0].method === 'sendMediaGroup' && c[0].payload.media.length === 10
      && /темы 1–10/.test(c[0].payload.media[0].caption) && /темы 11–12/.test(c[1].payload.media[0].caption));
    await bot.handleUpdate(cb('bpt:lb1')); take();
    server.gh.length = 0;
    await bot.handleUpdate(msg('первая')); c = take();
    check('Часть: не цифра — просит цифру', /цифрой/.test(text(c[0])));
    await bot.handleUpdate(msg('1')); take();
    const lb2 = await storage.get('book:lb1');
    check('…«1» — «Литература - 10 класс, часть 1 (2022)», перечитывается с частью («|1»)', lb2.part === 1 && lb2.title === 'Литература - 10 класс, часть 1 (2022)'
      && server.gh.some((g) => g.body?.inputs?.id === 'lb1' && g.body.inputs.year === '|1'));
    check('В карточке теперь «📘 Часть 1»', kbOf({ payload: { reply_markup: bot.bookCard(lb2).markup } }).some((x) => x.text === '📘 Часть 1'));
    check('Не школьный учебник — «в папке «Другое»»', /Другое/.test(shelfLine({ st: 'added', path: 'Учебники/Другое/usmanov.pdf', meta: { subject: null, grade: null, year: null } })));
    await storage.delete('book:lb1'); await storage.delete('bookjob:lb1');
  }
  { // предметы без книг — в меню книг; физкультура, факультатив и УБ не считаются
    const miss = await bot.subjectsWithoutBook([]);
    check('Предметы без книг: есть список, без «УБ» и «физ-ра»', miss.length > 2 && !miss.some((n) => /^уб$|физ-?ра|физкульт/i.test(n)) && miss.some((n) => /Физика/.test(n)));
    const m = await bot.booksMenu();
    check('Меню книг: строка «📭 Без книги: …»', /📭 <b>Без книги:<\/b>/.test(m.text));
  }
  for (const k of ['dA', 'dB', 'dB2', 'dE', sid]) await storage.delete(`book:${k}`);
  await storage.delete('bookjob:jj');
  delete server.ghRelease;
}

// задачник из фото
await bot.handleUpdate(cb('bcn')); c = take();
check('Задачник: спрашивает название', /Как назовём/.test(text(c[0])));
await bot.handleUpdate(msg('Усманов')); c = take();
const algBtn = kbOf(c[0]).find((b) => /Алгеб/.test(b.text));
check('Задачник: выбор предмета', !!algBtn);
await bot.handleUpdate(cb(algBtn.callback_data)); c = take();
check('Задачник: режим добавления фото', c.some((x) => /Шли фото заданий/.test(text(x))));
await bot.handleUpdate(photoMsg('U417', { caption: '4.17' })); c = take();
check('Фото с подписью 4.17 → №4.17', /№4\.17/.test(text(c[0])));
await bot.handleUpdate(photoMsg('U418')); take();
await bot.handleUpdate(photoMsg('U10', { caption: 'п3 №10', media_group_id: 'UG' })); c = take();
await bot.handleUpdate(photoMsg('U11', { media_group_id: 'UG' })); const quiet = take();
await bot.handleUpdate(photoMsg('U12', { media_group_id: 'UG' })); take();
check('Альбом: один ответ, номера по порядку', /п3 №10 и дальше/.test(text(c[0])) && quiet.length === 0);
const coll = [...(await storage.list({ prefix: 'book:' })).values()].find((b) => b.kind === 'collection');
check('Задачник: номера разложены', coll.items.map((i) => `${i.p || ''}:${i.n}`).join() === ':4.17,:4.18,3:10,3:11,3:12');
await bot.handleUpdate(cb(`bcd:${coll.id}`)); take();
await bot.handleUpdate(msg('алг №4.18')); c = take();
check('«алг №4.18» → фото из задачника', c[0]?.payload.photo === 'U418');
await bot.handleUpdate(msg('алг п3 №10-12')); c = take();
check('«алг п3 №10-12» → альбом', c[0]?.method === 'sendMediaGroup' && c[0].payload.media.map((m) => m.media).join() === 'U10,U11,U12');
await bot.handleUpdate(photoMsg('HW1', { caption: 'просто фото' })); c = take();
check('После «Готово» фото снова идут в домашку', /Получил фото/.test(text(c[0])));
await storage.delete('state');

await bot.handleUpdate(msg('https://drive.google.com/file/d/ABCDEFGHIJKLMNOPQRSTUVWX/view?usp=sharing')); c = take();
check('Ссылка на Google Диск → обработка', server.gh.some((g) => g.body?.inputs?.url?.includes('drive.google.com')) && /Принял/.test(text(c[0])));
// обработка «пропала» (GitHub отменил) — через 45 минут бот запускает её снова
const lostId = server.gh.at(-1).body.inputs.id;
await storage.put(`bookjob:${lostId}`, { ...(await storage.get(`bookjob:${lostId}`)), at: Date.now() - 50 * 60 * 1000 });
const n0 = server.gh.length;
await bot.recoverBookJobs(); take();
check('Пропавшая обработка запускается снова', server.gh.length === n0 + 1 && server.gh.at(-1).body.inputs.id === lostId && (await storage.get(`bookjob:${lostId}`)).tries === 1);
await bot.bookDone({ id: lostId, ok: false, error: 'это не PDF' }); c = take();
check('Ошибка обработки — сообщает и даёт «Повторить»', /Не получилось обработать книгу/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data.startsWith('bre:')));
const ghBefore = server.gh.length;
await bot.handleUpdate(cb(kbOf(c[0]).find((b) => b.callback_data.startsWith('bre:')).callback_data)); take();
check('«Повторить» запускает обработку заново', server.gh.length === ghBefore + 1 && server.gh.at(-1).body.inputs.url.includes('drive.google.com'));

// ===================== пульт и пользователи =====================
const scr = (c) => c.find((x) => !['answerCallbackQuery', 'deleteMessages', 'deleteMessage'].includes(x.method));
const uCalls = [];
bot.users = (id, rec) => ({
  userSetup: async (i, mode, name) => { uCalls.push(['setup', i, mode]); return true; },
  userUpdate: async (u) => { uCalls.push(['upd', u.message?.text]); },
  userStatus: async () => ({ mode: 'full', lastOk: Date.now(), loginsToday: 1, gradesEvery: 60, hasCreds: true }),
  userMemory: async () => ({ groups: {}, total: 5000 }),
  userRevoke: async () => { uCalls.push(['revoke', id]); return true; },
  userWipe: async () => { uCalls.push(['wipe', id]); return true; },
  userCron: async () => {}, userGradesCron: async () => {},
});
const from = (id, name) => ({ id, first_name: name });
const chatMsg = (id, t, name = 'Мадина') => ({ message: { message_id: 500, chat: { id }, from: from(id, name), text: t } });
const chatCb = (id, data) => ({ callback_query: { id: 'q', data, from: from(id, 'X'), message: { message_id: 9, chat: { id } } } });
// чужой пишет
await bot.handleUpdate(chatMsg(77, 'привет')); c = take();
const note = c.find((x) => String(x.payload.chat_id) === '42');
check('Чужой: ему «личный бот», тебе — карточка с «Дать доступ»', c.some((x) => String(x.payload.chat_id) === '77' && /личный бот/.test(text(x))) && kbOf(note).some((b) => b.callback_data === 'ap:grant:77:full'));
// вход в пульт: PIN только через защищённое окно
if (!(await storage.get('origin'))) await storage.put('origin', 'https://bot.test');
const pinVia = async (id, pin, pin2) => bot.appPin(String(id), { nonce: (await storage.get(`apnonce:${id}`))?.n, pin, pin2 });
await bot.handleUpdate(msg('/pult')); c = take();
const pinBtn = kbOf(scr(c)).find((b) => b.web_app);
check('Пульт: кнопка «Ввести PIN» открывает окно (с одноразовым кодом)', /Придумай PIN/.test(text(scr(c))) && pinBtn && /\/app\?m=pin&n=[0-9a-f]{36}&s=1$/.test(pinBtn.web_app.url));
check('Окно: чужой ID не пройдёт', !(await bot.appPin('77', { nonce: (await storage.get('apnonce:42')).n, pin: '1234', pin2: '1234' })).ok);
check('Окно: неверный одноразовый код не пройдёт', !(await bot.appPin('42', { nonce: 'xx', pin: '1234', pin2: '1234' })).ok);
let ar = await pinVia(42, '1234', '1235');
check('Окно: PIN не совпал — просит заново', !ar.ok && /не совпал/.test(ar.msg));
ar = await pinVia(42, '1234', '1234'); c = take();
check('PIN задан → пульт открыт в чате, кнопка PIN удалена', ar.ok && /Пульт/.test(text(c.at(-1))) && kbOf(c.at(-1)).some((b) => b.callback_data === 'ap:users') && c.some((x) => x.method === 'deleteMessages'));
check('PIN хранится только хэшем', !Object.values(await storage.get('pin:owner')).includes('1234') && !JSON.stringify(await storage.get('pin:owner')).includes('"1234"'));
check('Одноразовый код сгорел', !(await storage.get('apnonce:42')) && !(await pinVia(42, '1234')).ok);
check('Пульт сам закроется через 15 минут: будильник поставлен', (await storage.get('apOpen'))['42'] > Date.now());
// дать доступ
await bot.handleUpdate(cb('ap:grant:77:nosite')); take();
check('Доступ «без сайта» выдан', uCalls.some(([k, i, m]) => k === 'setup' && i === '77' && m === 'nosite') && (await storage.get('users'))['77'].mode === 'nosite');
await bot.handleUpdate(chatMsg(77, 'сегодня')); take();
check('Сообщения пользователя уходят в его бота', uCalls.some(([k, t]) => k === 'upd' && t === 'сегодня'));
await bot.handleUpdate(cb('ap:u:77')); c = take();
check('Карточка пользователя: статус и кнопки', /Мадина/.test(text(scr(c))) && kbOf(scr(c)).some((b) => b.callback_data === 'ap:revq:77'));
// владельца трогать нельзя
await bot.handleUpdate(cb('ap:block:42')); c = take();
check('Владельца заблокировать нельзя', /Владельца заблокировать нельзя/.test(text(scr(c))));
await bot.handleUpdate(cb('ap:grant:42:full')); c = take();
check('Владельцу «доступ» не выдаётся', /владелец/.test(text(scr(c))) && !(await storage.get('users'))['42']);
// админ
await bot.handleUpdate(cb('ap:mkadm:88')); c = take();
check('Админ назначен, а /pult ни в каком меню нет', !!(await bot.getAdmins())['88'] && !c.some((x) => x.method === 'setMyCommands' && JSON.stringify(x.payload).includes('pult')));
await bot.handleUpdate(chatMsg(88, '/pult', 'Админ')); take();
await pinVia(88, '5555', '5555'); c = take();
check('Админ: свой PIN и пульт с пометкой «админ»', /Пульт<\/b> \(админ\)/.test(text(c.at(-1))) && !kbOf(c.at(-1)).some((b) => b.callback_data === 'ap:adms'));
await bot.handleUpdate(chatCb(88, 'ap:mkadm:99')); c = take();
check('Админ не может назначать админов', /только владелец/.test(text(scr(c))) && !(await bot.getAdmins())['99']);
await bot.handleUpdate(chatCb(88, 'ap:export')); c = take();
check('Админ не может делать экспорт', /только владелец/.test(text(scr(c))));
await bot.handleUpdate(chatCb(88, 'ap:grant:66:full')); c = take();
check('Админ может дать обычный доступ — тебе уведомление', (await storage.get('users'))['66'] && c.some((x) => String(x.payload.chat_id) === '42' && /Админ .* дал доступ/.test(text(x))));
// админ ошибся PIN 3 раза → блок до владельца
await bot.handleUpdate(chatCb(88, 'ap:lock')); take();
await bot.handleUpdate(chatMsg(88, '/pult', 'Админ')); take();
for (const p of ['1111', '2222']) { ar = await pinVia(88, p); take(); }
check('Неверный PIN: окно говорит, сколько осталось', /Осталось попыток: 1/.test(ar.msg));
ar = await pinVia(88, '3333'); c = take();
check('3 неверных PIN: админ заблокирован, тебе тревога с «Разблокировать»', (await bot.getAdmins())['88'].locked && ar.done
  && c.some((x) => String(x.payload.chat_id) === '42' && kbOf(x).some((b) => b.callback_data === 'ap:unlock:88')));
await bot.handleUpdate(chatMsg(88, '/pult', 'Админ')); c = take();
check('Заблокированный админ не войдёт, даже с верным PIN', /заблокирован/.test(text(scr(c))));
await bot.handleUpdate(cb('ap:unlock:88')); take();
check('Владелец разблокировал', !(await bot.getAdmins())['88'].locked);
// статистика, память, экспорт, каникулы
await bot.handleUpdate(cb('ap:stats')); c = take();
check('Статистика: таблица — сегодня, месяц, кто потратил', /Запросы к боту/.test(text(scr(c))) && /<td>Ты<\/td>/.test(text(scr(c))) && /100 000/.test(text(scr(c))) && /<table/.test(text(scr(c))));
await bot.handleUpdate(cb('ap:mem')); c = take();
const memH = text(scr(c));
check('Память: разбивка (домашка, книги…), без «<» в тексте', /Память бота/.test(memH) && /Домашка/.test(memH) && !/<1%/.test(memH));
check('Память: одна открывашка на бота — внутри прежние шкалы ▰▱ с размером и долей (без таблицы)', /<details><summary>Твой бот — <b>/.test(memH) && /<code>[▰▱]{10}<\/code> <b>[\d,]+ [КМ]Б<\/b> · /.test(memH) && !/<th>Что/.test(memH)
  && /Домашка/.test(memH) && (memH.match(/<details>/g) || []).length === 1 + (memH.match(/👤/g) || []).length);
await storage.put('log:ev', [{ at: Date.parse('2026-11-16T11:11:00Z'), text: 'позднее' }, { at: Date.parse('2026-11-16T00:37:00Z'), text: 'раннее' }, { at: Date.parse('2026-11-14T10:00:00Z'), text: 'старое' }]);
await bot.handleUpdate(cb('ap:lev')); c = take();
const evH = text(scr(c));
check('Журнал: старые дни свёрнуты сверху, сегодня внизу открыт, внутри — новое ниже, без 📅', /<details><summary>14\.11 · 1<\/summary>[\s\S]*<p><b>16\.11<\/b> · 2<\/p><ul><li><b>05:37<\/b> — раннее<\/li><li><b>16:11<\/b> — позднее/.test(evH) && !/📅/.test(evH));
await storage.put('log:audit', [{ at: Date.now(), by: '42', action: 'действие: check' }]);
await bot.handleUpdate(cb('ap:laud')); c = take();
check('Действия админов: «Owner» вместо «ты», понятное название действия', /Owner: действие: проверить сейчас/.test(text(scr(c))) && !/ты:/.test(text(scr(c))));
await bot.handleUpdate(cb('ap:users')); c = take();
check('Пользователи: каждый — одна полоска таблицы (имя, ник, ID, доступ и срок)', /<th>Кто<\/th><th>Ник<\/th><th>ID<\/th><th>Доступ<\/th>/.test(text(scr(c))) && /<tr><td><b>[^<]+<\/b><\/td><td>[^<]*<\/td><td><code>\d+<\/code><\/td><td>📒/.test(text(scr(c))));
await bot.handleUpdate(cb('ap:str')); c = take();
check('Чужие: каждый — одна полоска (ник, ID, сколько раз, когда)', /Писали боту без доступа/.test(text(scr(c))) && (/<th>Писал\(а\)<\/th>[\s\S]*<td>⛔? ?\d+× · \d\d\.\d\d<\/td>/.test(text(scr(c))) || /Никто/.test(text(scr(c)))));
await bot.handleUpdate(cb('ap:export')); c = take();
check('Экспорт: файл', c.some((x) => x.method === 'sendDocument'));
await bot.handleUpdate(cb('ap:vacset:me:7')); take();
check('Каникулы включены', !!(await bot.settings()).vacationUntil && await bot.vacation());
await bot.handleUpdate(cb('ap:vacset:me:off')); take();
check('Каникулы выключены', !(await bot.vacation()));
// срок доступа
{
  const { parseTerm } = await import('../src/admin.js');
  const H = 3600 * 1000, now = Date.now();
  check('Срок: «45м», «6ч», «3д», «2нед» понимает', parseTerm('45м', now) === now + 45 * 60000 && parseTerm('6 часов', now) === now + 6 * H
    && parseTerm('3д', now) === now + 72 * H && parseTerm('2нед', now) === now + 14 * 24 * H && parseTerm('1мес', now) > now + 27 * 24 * H && parseTerm('1 год', now) > now + 364 * 24 * H && !parseTerm('завтра'));
  await bot.handleUpdate(cb('ap:term:77')); c = take();
  check('Срок: в карточке выбор «1 час … 1 год, бессрочно, своё»', kbOf(scr(c)).some((b) => b.callback_data === 'ap:tset:77:1ч') && kbOf(scr(c)).some((b) => b.callback_data === 'ap:tcustom:77'));
  await bot.handleUpdate(cb('ap:tset:77:1д')); c = take();
  const u77 = (await storage.get('users'))['77'];
  check('Срок 1 день: записан, человеку пришло уведомление', Math.abs(u77.until - Date.now() - 24 * H) < 5000 && c.some((x) => String(x.payload.chat_id) === '77' && /Доступ к боту открыт до/.test(text(x))));
  await bot.handleUpdate(cb('ap:tcustom:77')); take();
  await bot.handleUpdate(msg('3д')); take();
  check('Срок «своё»: 3д', Math.abs((await storage.get('users'))['77'].until - Date.now() - 72 * H) < 5000);
  await bot.handleUpdate(cb('ap:tset:77:0')); take();
  check('Бессрочно: срок убран', !(await storage.get('users'))['77'].until);
  const us = await storage.get('users'); us['66'].until = Date.now() - 1000; await storage.put('users', us);
  await bot.checkTerms(); c = take();
  check('Срок вышел: доступ закрыт сам, тебе уведомление', !(await storage.get('users'))['66'] && uCalls.some(([k, i]) => k === 'revoke' && i === '66') && c.some((x) => String(x.payload.chat_id) === '42' && /Закончился срок/.test(text(x))));
  await bot.handleUpdate(cb('ap:wipe:77')); c = take();
  check('Стереть данные пользователя: доступ остаётся', uCalls.some(([k, i]) => k === 'wipe' && i === '77') && (await storage.get('users'))['77']);
}
// забрать доступ
await bot.handleUpdate(cb('ap:rev:77')); take();
check('Доступ забран', !(await storage.get('users'))['77'] && uCalls.some(([k, i]) => k === 'revoke' && i === '77'));
// владелец: 3 неверных PIN → блок на час
await bot.handleUpdate(cb('ap:lock')); take();
await bot.handleUpdate(msg('/pult')); take();
for (const p of ['0000', '0001']) { await pinVia(42, p); take(); }
await pinVia(42, '0002'); c = take();
check('Владелец: 3 неверных PIN — пульт на час заблокирован + тревога', c.some((x) => /заблокирован на час/.test(text(x))));
await bot.handleUpdate(cb('ap:lock')); c = take();
await bot.handleUpdate(msg('/pult')); c = take();
check('…и правда заблокирован', /заблокирован до/.test(text(scr(c))));
await bot.resetOwnerPin(); take();
check('Сброс PIN через GitHub', !(await storage.get('pin:owner')));
// пульт держит на экране одно сообщение
await bot.resetOwnerPin(); take();
await bot.handleUpdate({ message: { message_id: 801, chat: { id: 42 }, text: '/pult' } }); take();
await pinVia(42, '4321', '4321'); take();
const panelId = (await storage.get('apMsgs:42')).at(-1);
await bot.handleUpdate({ message: { message_id: 804, chat: { id: 42 }, text: '/pult' } }); c = take();
const d2 = c.find((x) => x.method === 'deleteMessages');
check('Пульт: новый /pult убирает старый экран и саму команду', d2 && d2.payload.message_ids.includes(panelId) && d2.payload.message_ids.includes(804));
await bot.handleUpdate({ callback_query: { id: 'q', data: 'ap:lock', message: { message_id: (await storage.get('apMsgs:42')).at(-1), chat: { id: 42 } } } }); c = take();
check('«Выйти из пульта» — пульт исчезает из чата', c.some((x) => x.method === 'deleteMessages') && !(await storage.get('apMsgs:42'))?.length && !(await bot.sessionOk('42')));
// любая кнопка не из пульта — пульт закрывается
await bot.handleUpdate(msg('/pult')); take();
await pinVia(42, '4321'); take();
const openIds = await storage.get('apMsgs:42');
await bot.handleUpdate(msg('📆 Сегодня')); c = take();
check('Нажал кнопку не из пульта → пульт закрыт и убран', !(await bot.sessionOk('42')) && c.some((x) => x.method === 'deleteMessages' && openIds.every((i) => x.payload.message_ids.includes(i))));
// 15 минут без действий → будильник закрывает пульт
await bot.handleUpdate(msg('/pult')); take();
await pinVia(42, '4321'); take();
const open15 = await storage.get('apOpen');
await storage.put('apOpen', { 42: Date.now() - 1 });
await bot.onAlarm(); c = take();
check('15 минут без действий → пульт закрылся сам', open15['42'] > Date.now() && !(await bot.sessionOk('42')) && c.some((x) => x.method === 'deleteMessages'));

// изменить свою домашку
await bot.handleUpdate(cb('hi:mbk1:a:')); c = take();
check('Своя домашка: «✏️ Изменить»', kbOf(c[0]).some((b) => b.callback_data === 'he:mbk1'));
await bot.handleUpdate(cb('he:mbk1')); take();
await bot.handleUpdate(msg('упр 5 на стр 3')); c = take();
check('Текст домашки изменён', (await storage.get('myhw:bk1')).text === 'упр 5 на стр 3');
// ввод логина/пароля: в базе ничего открытым текстом
const credSaved = [];
const cu = new BotLogic({ storage: new MemStorage(), scheduler: () => {}, env: { ...bot.env, OWNER_ID: '55', LITE: '1', NOSITE: '1', MODE: 'full' }, fetchImpl: bot.http,
  creds: async (l, p) => { credSaved.push([l, p]); return true; },
  seal: { enc: async (o) => ({ x: Buffer.from(JSON.stringify(o)).toString('base64').split('').reverse().join('') }), dec: async (b) => JSON.parse(Buffer.from(b.x.split('').reverse().join(''), 'base64').toString()) } });
await cu.askCreds(); take();
await cu.handleUpdate({ message: { message_id: 1, chat: { id: 55 }, text: 'ivanov_l' } }); c = take();
const stCred = JSON.stringify(await cu.s.get('state'));
check('Логин между шагами не лежит открытым текстом, сообщение удалено', !stCred.includes('ivanov_l') && c.some((x) => x.method === 'deleteMessage'));
await cu.handleUpdate({ message: { message_id: 2, chat: { id: 55 }, text: 'Secr3t!' } }); c = take();
check('Пароль: сообщение удалено, логин и пароль переданы на шифрование', credSaved[0]?.join() === 'ivanov_l,Secr3t!' && c.some((x) => x.method === 'deleteMessage'));

// окно входа в eMaktab (Mini App): логин и пароль не идут через чат
const cu2 = new BotLogic({ storage: new MemStorage(), scheduler: () => {}, env: { ...bot.env, OWNER_ID: '56', LITE: '1', NOSITE: '1', MODE: 'full', APP_URL: 'https://bot.test' }, fetchImpl: bot.http,
  creds: async (l, p, rem) => { credSaved.push([l, p, rem]); return l === 'good' ? true : 'неверный логин или пароль'; } });
await cu2.askCreds(); c = take();
const loginBtn = kbOf(c[0]).find((b) => b.web_app);
check('Вход в eMaktab: кнопка защищённого окна, в чат вводить не надо', loginBtn && /^https:\/\/bot\.test\/app\?m=login&n=[0-9a-f]{36}$/.test(loginBtn.web_app.url) && !(await cu2.s.get('state')));
const ln = (await cu2.s.get('appNonce')).n;
check('Окно входа: чужой код не пройдёт', !(await cu2.appLogin({ nonce: 'bad', login: 'good', password: 'x' })).ok);
let lr = await cu2.appLogin({ nonce: ln, login: 'bad', password: 'x', remember: true });
check('Окно входа: неверный пароль — можно ещё раз', !lr.ok && !lr.done && /неверный/.test(lr.msg));
lr = await cu2.appLogin({ nonce: ln, login: 'good', password: 'p', remember: false }); c = take();
check('Окно входа: вошёл, «не запоминать» передано, кнопка удалена', lr.ok && credSaved.at(-1)[2] === false && c.some((x) => x.method === 'deleteMessages'));
check('Окно входа: код одноразовый', !(await cu2.appLogin({ nonce: ln, login: 'good', password: 'p' })).ok);
await cu2.askCreds(); take();
const ln2 = (await cu2.s.get('appNonce')).n;
for (let i = 0; i < 5; i++) await cu2.appLogin({ nonce: ln2, login: 'bad', password: 'x' });
check('Окно входа: после 5 попыток кнопка сгорает', (await cu2.appLogin({ nonce: ln2, login: 'good', password: 'p' })).done && !(await cu2.s.get('appNonce')));
take();

// подпись Telegram у окна
{
  const { checkInitData } = await import('../src/app.js');
  const token = '123:ABC';
  const sign = async (fields) => {
    const enc = new TextEncoder();
    const k1 = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const secret = await crypto.subtle.sign('HMAC', k1, enc.encode(token));
    const k2 = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
    const h = Buffer.from(await crypto.subtle.sign('HMAC', k2, enc.encode(dcs))).toString('hex');
    return new URLSearchParams({ ...fields, hash: h }).toString();
  };
  const now = Math.floor(Date.now() / 1000);
  const good = await sign({ auth_date: String(now), user: JSON.stringify({ id: 42, first_name: 'Я' }), query_id: 'Q' });
  check('Подпись Telegram: настоящая проходит, ID берётся из неё', (await checkInitData(good, token))?.uid === '42');
  check('Подпись Telegram: подмена ID не проходит', !(await checkInitData(good.replace('%22id%22%3A42', '%22id%22%3A43'), token)));
  check('Подпись Telegram: чужой токен не проходит', !(await checkInitData(good, '999:XYZ')));
  check('Подпись Telegram: старше 10 минут — устарело', (await checkInitData(await sign({ auth_date: String(now - 700), user: '{"id":42}' }), token))?.expired === true);
  check('Подпись Telegram: без подписи (не из Telegram) — нет', !(await checkInitData('user=%7B%22id%22%3A42%7D', token)) && !(await checkInitData('', token)));
}

// у пользователя без своего выбора значки в таблицах — как у владельца (сводка сестры была со старыми эмодзи)
{
  const { tablesOk } = await import('../src/emoji.js');
  const u = new BotLogic({ storage: new MemStorage(), scheduler: () => {}, env: { ...bot.env, OWNER_ID: '57', LITE: '1', NOSITE: '1' }, fetchImpl: bot.http });
  await u.refreshUi(3); take();
  await u.loadEmoji();
  const inherited = tablesOk();
  await u.s.put('settings', { ...(await u.settings()), emojiTables: 0 });
  await u.loadEmoji();
  check('Значки в таблицах: пользователь берёт способ владельца, свой выбор важнее', inherited && !tablesOk());
  await bot.loadEmoji();
}

// иконки подгружаются перед любой отправкой (сводка по будильнику, крон, кнопки новых пользователей)
{
  let le = 0;
  const ol = bot.loadEmoji;
  bot.loadEmoji = async function () { le++; return ol.call(this); };
  await bot.tg.send('42', 'проверка'); take();
  check('Иконки: подгружаются перед каждой отправкой', le === 1);
  bot.loadEmoji = ol;
}

// четверть: сайт ответил пустотой — повтор, потом понятная ошибка (было «Cannot read properties of null»)
{
  const ctx = await bot.context();
  const orig = bot.em.api;
  let calls = 0;
  bot.em.api = async (p, q) => (p.includes('/marks/school/') && calls++ === 0 ? null : orig.call(bot.em, p, q));
  const q = await bot.fetchQuarter(ctx, ctx.periods[0].id);
  check('Четверть: пустой ответ сайта — второй запрос', q.subjects.length > 0 && calls === 2);
  bot.em.api = async (p, q2) => (p.includes('/marks/school/') ? null : orig.call(bot.em, p, q2));
  let err = '';
  try { await bot.fetchQuarter(ctx, ctx.periods[0].id); } catch (e) { err = e.message; }
  check('Четверть: сайт молчит — понятная ошибка, а не «null»', /не прислал оценки/.test(err));
  bot.em.api = orig;
}

// Сжатие оценок: одинаковые — одной плиткой со счётом; настройка выкл → стопкой → точками
{
  const E = await import('../src/emoji.js');
  const grades = Object.fromEntries(E.emojiLabels().map((l, i) => [l, `G${i}`]));
  const packA = Object.fromEntries(E.packLabels().map((l, i) => [l, `A${i}`]));
  const s = { marks: [10, 9, 10, 10, 8, 10].map((v, i) => ({ v, test: false, date: `2026-11-0${i + 1}` })).concat([{ v: 35, test: true, max: 40, date: '2026-11-03' }]),
    absences: [{ v: 'Б', date: '2026-11-02' }, { v: 'Б', date: '2026-11-04' }] };
  E.setEmojiMap(grades, null, 0, null, null);
  const plain = (E.marksRow(s).match(/<tg-emoji/g) || []).length;
  E.setEmojiMap(grades, null, 0, null, packA);
  const row = E.marksRow(s);
  const ids = [...row.matchAll(/emoji-id="([^"]+)"/g)].map((m) => m[1]);
  check('Сжатие: выключено — как раньше, каждая оценка отдельно', plain === 9);
  check('Сжатие: 10×4 одной плиткой, 9 и 8 по одной, контрольная, Б×2', ids.join() === [packA['10x4'], grades['9'], grades['8'], grades['35/40'], packA['Бx2']].join());
  const many = { marks: Array.from({ length: 20 }, (_, i) => ({ v: 9, test: false, date: `2026-10-${String(i + 1).padStart(2, '0')}` })), absences: [] };
  const ids2 = [...E.marksRow(many).matchAll(/emoji-id="([^"]+)"/g)].map((m) => m[1]);
  check('Сжатие: больше 16 одинаковых — несколько плиток (16 + 4)', ids2.join() === [packA['9x16'], packA['9x4']].join());
  check('Сжатие: начальная школа не сжимается', !/A\d/.test(E.marksRow({ five: true, marks: [{ five: true, label: '5', v: 5 }, { five: true, label: '5', v: 5 }], absences: [] })));
  check('Сжатие: не влезло в 100 значков — текстом «10(4)»', /10\(4\)/.test(E.capEmoji(row, 0)));
  E.setEmojiMap(null);
  await bot.handleUpdate(cb('spk')); c = take();
  const s1 = (await bot.settings()).pack;
  await bot.handleUpdate(cb('spk')); c = take();
  const s2 = (await bot.settings()).pack;
  check('Сжатие: настройка выкл → стопкой → точками', s1 === 'a' && s2 === 'b' && c.some((x) => kbOf(x).some((b) => /Сжатие оценок: точками/.test(b.text))));
  await bot.handleUpdate(cb('spk')); c = take();
  check('Сжатие: ещё раз — выключено', !(await bot.settings()).pack);
}

// Факультатив: нет нигде — ни в расписании, ни в оценках; старый снимок с ним — не «изменение расписания»
{
  const { compactDiary, compactQuarter, dropHiddenDays } = await import('../src/emaktab.js');
  const raw = JSON.parse(fs.readFileSync(new URL('./fixtures/diary_long.json', import.meta.url)));
  const days = compactDiary(raw);
  const all = Object.values(days).flatMap((d) => d.lessons);
  check('Факультатив: в расписании его нет', all.length > 0 && !all.some((l) => /факультатив/i.test(l.subj)));
  const q = compactQuarter(JSON.parse(fs.readFileSync(new URL('./fixtures/quarter_1.json', import.meta.url))));
  check('Факультатив: в оценках его нет', q.subjects.length > 0 && !q.subjects.some((x) => /факультатив/i.test(x.name)));
  const old = { '2026-11-16': { lessons: [{ n: 1, subj: 'Факультатив', subjId: 9 }, { n: 2, subj: 'Алгебра', subjId: 1 }] } };
  check('Факультатив: сохранённая раньше неделя показывается без него', dropHiddenDays(old)['2026-11-16'].lessons.map((l) => l.subj).join() === 'Алгебра');
}

// чистый чат: новая команда убирает прошлые ответы и само сообщение
await storage.put('settings', { ...(await bot.settings()), cleanChat: true });
await storage.put('screens', []);
await bot.handleUpdate({ message: { message_id: 901, chat: { id: 42 }, text: '/help' } }); c = take();
const helpId = c.find((x) => x.method === 'sendMessage')?.result_id;
const scr1 = await storage.get('screens');
check('Чистый чат: ответ бота запомнен', scr1.length === 1);
await bot.handleUpdate({ message: { message_id: 902, chat: { id: 42 }, text: '/settings' } }); c = take();
const delIds = c.filter((x) => x.method === 'deleteMessages').flatMap((x) => x.payload.message_ids);
check('Чистый чат: прошлый ответ и моя команда удалены', delIds.includes(scr1[0]) && delIds.includes(902));
// /start: приветствие с нижними кнопками чистый чат не трогает (иначе кнопки пропадают)
await bot.handleUpdate({ message: { message_id: 903, chat: { id: 42 }, text: '/start' } }); c = take();
const welcomeId = c.some((x) => x.method === 'sendMessage' && x.payload.reply_markup?.keyboard) && await storage.get('kbMsg');
const scrNow = await storage.get('screens');
await bot.handleUpdate({ message: { message_id: 904, chat: { id: 42 }, text: '/help' } }); c = take();
const del2 = c.find((x) => x.method === 'deleteMessages');
check('Чистый чат: сообщение с нижними кнопками остаётся', welcomeId && !scrNow.includes(welcomeId) && (await storage.get('kbMsg')) === welcomeId && !(del2?.payload.message_ids || []).includes(welcomeId));
await bot.handleUpdate({ message: { message_id: 905, chat: { id: 42 }, text: '/start' } }); c = take();
check('Повторный /start: старое приветствие с кнопками убрано, новое осталось', c.some((x) => x.method === 'deleteMessages' && x.payload.message_ids.includes(welcomeId)) && (await storage.get('kbMsg')) !== welcomeId);
await storage.put('settings', { ...(await bot.settings()), cleanChat: false });

// бот «без сайта»
const ns = new BotLogic({ storage: new MemStorage(), scheduler: () => {}, env: { ...bot.env, OWNER_ID: '77', LITE: '1', NOSITE: '1' }, fetchImpl: bot.http });
const loginsBefore = server.logins;
await ns.handleUpdate({ message: { chat: { id: 77 }, text: '/today' } }); c = take();
check('Без сайта: расписание не тянет с сайта', server.logins === loginsBefore && c.length > 0);
await ns.handleUpdate({ message: { chat: { id: 77 }, text: '📖 Домашка' } }); take();
const nsAdd = await ns.addHwStart();
check('Без сайта: можно записать своё задание', JSON.stringify(nsAdd.markup).includes('hfree'));

// поиск: «когда …»
{
  const lessons = Object.values((await bot.getWeek('2026-11-16')).days).flatMap((d) => d.lessons);
  const any = lessons.find((l) => /алгеб/i.test(l.subj)) || lessons[0];
  const wt = async (q) => { const w = await bot.whenSearch(q); return Object.assign(w.html, { markup: w.markup }); };
  let r = await wt(bot.parseWhen('когда алгебра'));
  const wq = await bot.whenSearch(bot.parseWhen('когда алгебра'));
  check('Когда: карточка — ближайший урок с «через…», дальше таблицей, каждую неделю, кнопка на день', /<p><b>➗ Алгебра<\/b><\/p><blockquote>📆 <b>/.test(wq.html) && /(через|завтра|идёт сейчас)/.test(wq.html)
    && /<table bordered>/.test(wq.html) && /Каждую неделю:/.test(wq.html) && /^d:\d{4}-\d\d-\d\d$/.test(wq.markup.inline_keyboard[0][0].callback_data), wq.html.slice(0, 300));
  check('Когда: без заголовков (свои иконки не мельчают), ближайший одной строкой', !/<h\d>/.test(wq.html) && /<p><b>➗ Алгебра<\/b><\/p><blockquote>📆 <b>[^<]+, \d-й урок<\/b> · /.test(wq.html), wq.html.slice(0, 200));
  // проверка оценок (2 недели до сегодня) не обрезает текущую неделю — «завтра» не пропадает
  {
    const { mondayOf, todayISO, addDays } = await import('../src/time.js');
    const t0 = todayISO();
    const before = Object.keys((await storage.get(`week:${mondayOf(t0)}`)).days).sort();
    await bot.fetchRange(addDays(t0, -14), t0);
    const after = Object.keys((await storage.get(`week:${mondayOf(t0)}`)).days).sort();
    check('Неделя: кусок «до сегодня» не стирает дни после сегодня', after.join() === before.join() && after.some((d) => d > t0), `${before} → ${after}`);
  }
  // день, где по неделе урок есть, а на сайте — нет: пишем это прямо
  {
    const iso0 = wq.markup.inline_keyboard[0][0].callback_data.slice(2);
    const { mondayOf } = await import('../src/time.js');
    const key = `week:${mondayOf(iso0)}`;
    const wk = await storage.get(key);
    const saved = structuredClone(wk);
    wk.days[iso0].lessons = [];
    await storage.put(key, wk);
    const wg = await bot.whenSearch('алгебра');
    const ok = /⚠️ [А-Я][а-я], \d\d\.\d\d — по сайту уроков нет/.test(wg.html);
    check('Когда: на сайте в этот день уроков нет — пишет об этом', ok || !/Каждую неделю/.test(wg.html), wg.html.slice(0, 400));
    await storage.put(key, saved);
  }
  r = await wt(bot.parseWhen('когда у нас алгебро?'));
  check('Когда: опечатка и «у нас» не мешают', /Алгебра/.test(r) && /blockquote/.test(r));
  await storage.put('dop:fx', { id: 'fx', name: 'Футбол', days: [0, 2, 4], start: '16:00', end: '17:30', task: '', taskDone: false });
  r = await wt(bot.parseWhen('Когда футбол'));
  check('Когда: доп — дни, время и ближайший', /Футбол/.test(r) && /Пн, Ср, Пт · 16:00–17:30/.test(r) && /blockquote/.test(r), r);
  r = await wt('бадминтон');
  check('Когда: не нашёл — пишет, какие предметы есть', /Не нашёл/.test(r) && /Предметы:/.test(r));
  await storage.delete('dop:fx');
  check('Когда: обычные сообщения не путает', bot.parseWhen('завтра') === null && !!any);
}

// поиск по словам в книгах
{
  const { words, stem } = await import('../books/stem.js');
  const { spawnSync } = await import('node:child_process');
  const sample = ['клетка', 'клетки', 'клеткой', 'растений', 'растения', 'hujayralarning', 'o‘simlik', 'teachers', 'фотосинтез', 'фотосинтеза', 'ё-моё', '4.17', 'Ўзбекистон'];
  const py = spawnSync('python3', ['-c', `import sys,json; sys.path.insert(0,'books'); from stem import words, stem; print(json.dumps([stem(w) for t in json.loads(sys.argv[1]) for w in words(t)], ensure_ascii=False))`, JSON.stringify(sample)], { encoding: 'utf8' });
  const js = sample.flatMap((t) => words(t).map(stem));
  check('Поиск: основы слов в Python и в боте совпадают', py.status === 0 && JSON.stringify(JSON.parse(py.stdout)) === JSON.stringify(js), `${py.stdout} ${js}`);
  const pages = { 1: 'Оглавление', 5: 'Строение клетки растений. Клетка — основа жизни.', 9: 'Фотосинтез идёт в клетках листа.', 12: 'Ткани растения состоят из клеток.' };
  const index = {};
  for (const [p, t] of Object.entries(pages)) for (const w of new Set(words(t))) (index[stem(w)] ||= []).push(Number(p));
  await storage.put('book:bk1', { id: 'bk1', name: 'Биология 10.pdf', pages: Array.from({ length: 12 }, (_, i) => `FID${i + 1}`), offset: 2, target: { type: 's', id: '1', name: 'Биология' } });
  let sc = await bot.bookSearchScreen('клетка');
  check('Поиск: без указателя — предлагает включить', /не включён/.test(sc.text) && kbOf({ payload: { reply_markup: sc.markup } }).some((b) => b.callback_data === 'bsi'));
  // текст приходит частями: первая часть стирает старое, потом книга отмечается
  await storage.put('bookjob:bk1', { id: 'bk1', textOnly: true, name: 'Биология 10.pdf' });
  const keys = Object.keys(index).sort();
  await bot.bookDone({ id: 'bk1', kind: 'searchpart', first: true, pages: { 1: pages[1], 5: pages[5] }, index: Object.fromEntries(keys.filter((k) => k < 'п').map((k) => [k, index[k]])) });
  await bot.bookDone({ id: 'bk1', kind: 'searchpart', first: false, pages: { 9: pages[9], 12: pages[12] }, index: Object.fromEntries(keys.filter((k) => k >= 'п').map((k) => [k, index[k]])) });
  await bot.bookDone({ id: 'bk1', ok: true, kind: 'text', search: { v: 3, parts: 2, words: keys.length } }); c = take();
  check('Поиск: текст частями — собран, книга отмечена, сообщение «готов»', (await storage.get('book:bk1')).search?.v === 3 && c.some((x) => /Поиск по словам готов/.test(text(x))) && !(await storage.get('bookjob:bk1')));
  sc = await bot.bookSearchScreen('клетка');
  check('Поиск: «клетка» находит «клетки», «клеткой», «клеток» — стр. с учётом сдвига', /3 стр\. в 1 книге/.test(sc.text) && /стр\. 3/.test(sc.text) && /<b>клетки<\/b>/.test(sc.text), sc.text);
  sc = await bot.bookSearchScreen('фотосинтез клеток');
  check('Поиск: несколько слов — страницы, где есть все', /1 стр\./.test(sc.text) && /стр\. 7/.test(sc.text));
  // часть слов — не вываливаем мусор, а говорим, чего нет
  const pages2 = { 3: 'Договор 1868 года между Бухарой и Россией.', 4: 'Версальский мирный договор подписан в 1919 году.', 6: 'Договор и версальский дворец: о Версальском договоре позже.' };
  const index2 = {};
  for (const [p, t] of Object.entries(pages2)) for (const w of new Set(words(t))) (index2[stem(w)] ||= []).push(Number(p));
  await storage.put('book:bk2', { id: 'bk2', name: 'Всемирная.pdf', pages: Array.from({ length: 8 }, (_, i) => `W${i + 1}`), offset: 0, target: { type: 's', id: '2', name: 'Всемирная' } });
  await bot.saveBookSearch('bk2', { v: 2, pages: pages2, index: index2 });
  sc = await bot.bookSearchScreen('Нейский договор');
  check('Поиск: части слов нет нигде — список не вываливает, говорит какого слова нет и предлагает показать', /не нашёл/.test(sc.text) && /«нейский»/.test(sc.text) && !/1\./.test(sc.text)
    && kbOf({ payload: { reply_markup: sc.markup } }).some((b) => b.callback_data === 'bsq:0:p'), sc.text);
  sc = await bot.bookSearchScreen('версальский договор');
  check('Поиск: фраза целиком — первой', /^[^]*?1\.<\/b> 🏛 Всемирная · стр\. 4 · <i>фраза целиком/.test(sc.text) && /стр\. 6/.test(sc.text), sc.text);
  check('Поиск: старые книги — кнопка обновить поиск', kbOf({ payload: { reply_markup: sc.markup } }).some((b) => b.callback_data === 'bsi' && /Обновить/.test(b.text)));
  // «германия» — сначала Германия, а не «гермафродиты»; кусочек — целыми предложениями
  const pages3 = { 1: 'Гермафродитами называются животные, у которых есть оба типа половых клеток.', 2: 'После войны Германия была разделена. В 1949 году появились две страны.', 3: 'Германские племена жили к северу от Рима.' };
  const index3 = {};
  for (const [p, t] of Object.entries(pages3)) for (const w of new Set(words(t))) (index3[stem(w)] ||= []).push(Number(p));
  await bot.saveBookSearch('bk2', { v: 2, pages: pages3, index: index3 });
  sc = await bot.bookSearchScreen('германия');
  check('Поиск: «германия» — Германия первой, «гермафродиты» не находятся', /^[^]*?1\.<\/b> 🏛 Всемирная · стр\. 2/.test(sc.text) && /стр\. 3/.test(sc.text) && !/Гермафродит/.test(sc.text), sc.text);
  check('Поиск: кусочек — целое предложение, без обрывков', /\nПосле войны <b>Германия<\/b> была разделена\.\n/.test(sc.text), sc.text);
  const long = 'Слово '.repeat(60) + 'Германия объединилась в 1871 году под руководством Пруссии и Бисмарка. ' + 'Потом '.repeat(60);
  const sn = bot.snippet(long, [stem('германия')]);
  check('Поиск: длинный текст — начало предложения и его конец', sn.startsWith('<b>Германия</b>') === false ? /^…?[А-Яа-я]+ /.test(sn) && /Бисмарка\.$/.test(sn) : /Бисмарка\.$/.test(sn), sn);
  // короткое слово — только точно; «путин» ≠ «путинцеву»; находка без слова в тексте не показывается; ники и ссылки не кликабельны
  const pages4 = { 1: 'Билл Гейтс основал Microsoft.', 2: 'Путинцеву написали письмо.', 3: 'Пишите @edurtm_uz или на www.edu.uz — «Путин» здесь.', 4: 'Шапка страницы.' };
  const index4 = {};
  for (const [p, t] of Object.entries(pages4)) for (const w of new Set(words(t))) (index4[stem(w)] ||= []).push(Number(p));
  (index4[stem('путин')] ||= []).push(4); // слово есть в указателе, но не в тексте страницы
  await bot.saveBookSearch('bk2', { v: 3, pages: pages4, index: index4 });
  sc = await bot.bookSearchScreen('гей');
  check('Поиск: «гей» не находит «Гейтс»', /не нашёл/.test(sc.text), sc.text);
  sc = await bot.bookSearchScreen('Путин');
  check('Поиск: «Путин» — только стр. 3, без «Путинцеву» и без страницы, где слова не видно', /1 стр\.|— [12] стр/.test(sc.text) && /стр\. 3/.test(sc.text) && !/Путинцеву/.test(sc.text) && !/стр\. 4/.test(sc.text), sc.text);
  check('Поиск: ники и ссылки из книги не кликабельны', /@\u2060edurtm_uz/.test(sc.text) && !/@edurtm_uz/.test(sc.text) && /www\u2060\./.test(sc.text), sc.text);
  { // одна книга или все (02.12): «найди клетка био», кнопки книг под находками, «Во всех книгах»; указатели — одним заходом
    const tg = await bot.bookTargets();
    const bioT = tg.find((t) => /биолог/i.test(t.name)), worldT = tg.find((t) => /всемирн|вс\.ист/i.test(t.name));
    const b1 = await storage.get('book:bk1'), b2 = await storage.get('book:bk2');
    await storage.put('book:bk1', { ...b1, target: { type: bioT.type, id: bioT.id, name: bioT.name } });
    await storage.put('book:bk2', { ...b2, target: { type: worldT.type, id: worldT.id, name: worldT.name } });
    const p5 = { 2: 'Клетка — единица живого, писали учёные XIX века.' };
    const i5 = {};
    for (const [p, t] of Object.entries(p5)) for (const w of new Set(words(t))) (i5[stem(w)] ||= []).push(Number(p));
    await bot.saveBookSearch('bk2', { v: 3, pages: p5, index: i5 });
    storage.many = 0;
    sc = await bot.bookSearchScreen('клетка');
    const kb5 = kbOf({ payload: { reply_markup: sc.markup } });
    check('Поиск во всех книгах: указатели всех книг — одним заходом в хранилище, под находками — кнопки книг', storage.many <= 3 && /в 2 книгах/.test(sc.text)
      && kb5.some((b) => b.callback_data === 'bsb:bk1' && /· 3$/.test(b.text)) && kb5.some((b) => b.callback_data === 'bsb:bk2'), `${storage.many} ${sc.text}`);
    await bot.onSearchCallback('bsb', 'bk2', ''); c = take();
    check('…кнопка книги — только в ней, и «Во всех книгах»', /«клетка» в «/.test(text(c[0])) && /— 1 стр\./.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data === 'bsb:all'), text(c[0]));
    sc = await bot.bookSearchScreen('клетка био');
    check('«найди клетка био» — только биология', /«клетка» в «Биолог/.test(sc.text) && /— 3 стр\./.test(sc.text) && !/Всемирн|Вс\.ист/.test(sc.text.split('\n').slice(1).join('\n')), sc.text);
    sc = await bot.bookSearchScreen('клетка в биологии');
    check('…«клетка в биологии» — тоже', /— 3 стр\./.test(sc.text) && /в «Биолог/.test(sc.text), sc.text);
    await bot.onSearchCallback('bsb', 'all', ''); c = take();
    check('…«Во всех книгах» — снова все', /в 2 книгах/.test(text(c[0])), text(c[0]));
    sc = await bot.bookSearchScreen('химическая клетка');
    check('…«химическая клетка» — не «химия»: ищется как есть', !/» в «/.test(sc.text), sc.text);
  }
  await bot.onBookCallback('bx', 'bk2', '', '', null); take();
  await bot.onSearchCallback('bsp', 'bk1', '5'); c = take();
  check('Поиск: кнопка — присылает страницу', c.some((x) => x.method === 'sendPhoto' && x.payload.photo === 'FID5' && /стр\. 3/.test(x.payload.caption)));
  check('Поиск: «найди …» распознаётся', bot.parseFind('Найди «клетка»') === 'клетка' && bot.parseFind('рус стр 5') === null);
  await bot.onBookCallback('bx', 'bk1', '', '', null); take();
  check('Поиск: удалил книгу — указатель удалён', !(await storage.list({ prefix: 'bix:bk1:' })).size && !(await storage.list({ prefix: 'btx:bk1:' })).size);
}

// выгрузка оценок в Excel
{
  const years = await bot.exportYears();
  check('Excel: список лет с сайта', years.length >= 1 && /класс/.test(years[0].label) && years[0].periods.length >= 1);
  const r = await bot.exportGrades(0, 'a');
  const fs = await import('node:fs');
  if (r.bytes) fs.writeFileSync('/tmp/export_test.xlsx', r.bytes);
  check('Excel: файл собран', r.bytes?.length > 500 && /\.xlsx$/.test(r.name) && !r.partial);
  const r1 = await bot.exportGrades(0, '0');
  check('Excel: одна четверть', r1.bytes?.length > 500 && /1 чтв/.test(r1.name));
  await bot.onGradeCallback('xp', '', '', null); c = take();
  check('Excel: в профиле выбор года', kbOf(c[0]).some((b) => /^xy:0$/.test(b.callback_data)));
  await bot.onGradeCallback('xq', '0', 'a', null); c = take();
  check('Excel: файл приходит документом', c.some((x) => x.method === 'sendDocument'));
}

// иконки предметов: у каждого предмета своя, и все есть в наборе
{
  const { subjIc } = await import('../src/render.js');
  const { UI } = await import('../src/emoji.js');
  const names = ['Алгебра', 'Анг.яз', 'Биолог', 'Воспитание', 'Вс.истор', 'География', 'Геометрия', 'Информатика', 'Истор.Узб.', 'Литер', 'НДП', 'ОГП', 'Рус.яз', 'УБ', 'Узб.яз',
    'Факультатив', 'физ-ра', 'Физика', 'Химия', 'естествознание', 'ИЗО', 'Информатика и ИКТ', 'Матем', 'Музыка', 'Технолог', 'читательская грамота'];
  const ics = names.map(subjIc);
  const inSet = new Set(Object.entries(UI).filter(([k]) => k.startsWith('sub_')).map(([, e]) => e));
  check('Иконки предметов: у всех 26 названий есть, история Узбекистана ≠ узбекский, физика ≠ физ-ра', ics.every((e) => inSet.has(e)) && subjIc('Истор.Узб.') !== subjIc('Узб.яз') && subjIc('Физика') !== subjIc('физ-ра'), ics.join(' '));
}

// новый интерфейс: 5 разделов, живой экран с вкладками, подсказка в поле ввода, откат на старые кнопки
{
  const st0 = await bot.settings();
  await storage.put('settings', { ...st0, ui: 'new' });
  await bot.handleUpdate(msg('/start')); c = take();
  const kbd = c.find((x) => x.payload.reply_markup?.keyboard)?.payload.reply_markup;
  check('Новые кнопки: Сегодня · Учёба · Домашка · Профиль · Настройки, в поле ввода без подсказки', kbd && kbd.keyboard.flat().map((b) => b.text).join('|') === '📆 Сегодня|📚 Учёба|📖 Домашка|👤 Профиль|⚙️ Настройки' && !kbd.input_field_placeholder);
  await bot.handleUpdate(msg('📆 Сегодня')); c = take();
  const day = c.find((x) => /sendRich|sendMessage/.test(x.method));
  check('Новые кнопки: «Сегодня» — прежний экран дня (◀ вчера · Сегодня · завтра ▶), без вкладок', kbOf(day).some((b) => b.callback_data?.startsWith('d:')) && !kbOf(day).some((b) => b.callback_data?.startsWith('lv:')));
  await bot.handleUpdate(msg('📚 Учёба')); c = take();
  check('Новые кнопки: «Учёба» — одна кнопка окна (с ИИ — «🤖 ИИ», без ИИ — «🔤 Слова»), без СОР/СОЧ и Книг — книги в Настройках', /Учёба/.test(text(c[0])) && kbOf(c[0]).length === 1 && kbOf(c[0])[0].web_app);
  await bot.handleUpdate(msg('📖 Домашка')); c = take();
  check('Новые кнопки: «Домашка» (бывшие «Дела») — прежний список домашки со своими кнопками', /домашка/i.test(text(c[0])) && kbOf(c[0]).length > 0);
  await bot.handleUpdate(msg('🏫 Школа')); c = take();
  check('Новые кнопки: старая надпись «Школа» (кнопки ещё не обновились) — открывает профиль', c.length > 0 && !/Не понял/.test(text(c[0])));
  check('Нижние кнопки без цвета (зелёный «Дела» убран)', !JSON.stringify(kbd).includes('"style"'));
  await bot.handleUpdate(cb('uim')); c = take();
  check('Откат: «Кнопки: старые» — вернулись старые кнопки', (await bot.settings()).ui === 'old' && c.some((x) => x.payload.reply_markup?.keyboard?.flat().some((b) => /Профиль/.test(b.text))));
  await storage.put('settings', { ...(await bot.settings()), ui: 'old' });
}

// начальная школа: оценки 1–5 с плюсами/минусами и двойные — средняя как на сайте
{
  const { compactQuarter, isPrimary } = await import('../src/emaktab.js');
  const { profileHtml } = await import('../src/render.js');
  const w = (vals) => vals.map((v, i) => ({ name: 'Ответ', date: 1757980800 + i * 86400, marks: [{ id: `${v}-${i}-${Math.random()}`, value: v }] }));
  const q = compactQuarter({ subjects: [
    { id: 1, name: 'Воспитание', works: w(['5-', '4/5+']) },
    { id: 2, name: 'Читательская грамота', works: w(['5', '5', '5', '4', '5', '5/5+', '5', '4-/5', '5', '4', '4', '5', '5/5+', '5', '5']), finalWorks: [{ marks: [{ value: '5' }] }] },
    { id: 3, name: 'Рус.яз', works: w(['5', '5', '5-', '5-', '5/4', '5', '5', '5-', '4']) },
    { id: 4, name: 'Музыка', works: w(['5', '5']), finalWorks: [{ marks: [{ value: 'ОСВ' }] }] },
  ] }, { five: isPrimary('3-А') });
  const av = (i) => Math.round(q.subjects[i].avg * 100) / 100;
  check('Начальная школа: «3-А» — пятибалльная, «10-А» — нет', isPrimary('3-А') && isPrimary('1 «Б»') && !isPrimary('10-А'));
  check('Начальная школа: «5-» и «4/5+» не теряются, средняя 4,67 как на сайте', q.subjects[0].marks.length === 2 && av(0) === 4.67);
  check('Начальная школа: читательская грамота 4,78, рус.яз 4,8 — как на сайте', av(1) === 4.78 && av(2) === 4.8);
  check('Начальная школа: без баллов и без правила 4 оценок', q.subjects.every((x) => x.score === null) && q.subjects[3].finalMark === 'ОСВ');
  const ph = profileHtml({ name: 'Сестра', className: '3-А', school: 'Школа', studyYear: 2026 }, q, { today: '2026-11-18' });
  check('Начальная школа: профиль без «баллов» и «мало оценок», средняя через запятую', !/балл\b|б\.|Мало оценок/.test(ph.replace('Средний балл', '')) && /4,67/.test(ph) && /5-/.test(ph) && /4\/5\+/.test(ph));
}

// ИИ: общий лимит, модель на выбор, «вопрос:», «кратко п…»
{
  const ans = (c) => c.find((x) => x.method === 'sendMessage');
  const calls = [];
  bot.env.AI = { run: async (model, input) => { calls.push({ model, input }); return model.includes('qwen') ? { choices: [{ message: { content: '<think>хм</think>**Главное:** клетка — основа жизни' } }] } : { response: '- пункт один\n- пункт два' }; } };
  await bot.handleUpdate(msg('вопрос: что такое клетка')); c = take();
  check('ИИ: «вопрос:» → ответ без «размышлений», жирный, остаток лимита', /<b>Главное:<\/b> клетка/.test(text(ans(c))) && !/think|хм/.test(text(ans(c))) && /Быстрая · осталось сегодня: 39/.test(text(ans(c))) && calls[0].model.includes('qwen3.8')
    && calls[0].input.chat_template_kwargs?.enable_thinking === false);
  await bot.handleUpdate(cb('ai:m:smart')); c = take();
  check('ИИ: выбор модели «Умная»', (await bot.settings()).aiModel === 'smart' && c.some((x) => /✅ Умная · 20/.test(JSON.stringify(x.payload.reply_markup || {}))));
  await bot.handleUpdate(msg('ии объясни дроби')); c = take();
  check('ИИ: «Умная» — списки точками, свой лимит', /• пункт один/.test(text(ans(c))) && /Умная · осталось сегодня: 19/.test(text(ans(c))) && calls.at(-1).model.includes('llama-3.3'));
  const n0 = calls.length;
  await bot.handleUpdate(msg('почему небо голубое?')); c = take();
  await bot.handleUpdate(msg('реши 2x+3=11')); c = take();
  check('ИИ: без включения обычный текст ИИ не трогает (лимит не тратится)', calls.length === n0 && !c.some((x) => /осталось сегодня/.test(text(x))));
  const nCalls = calls.length;
  await bot.handleUpdate(msg('ии реши 2x+3=11')); c = take();
  check('ИИ: «ии …» — разовый ответ', calls.length === nCalls + 1 && /реши 2x\+3=11/.test(calls.at(-1).input.messages.at(-1).content));
  {
    const was = bot.env.AI;
    const heard = [];
    bot.env.AI = { run: async (m, inp) => { heard.push([m, inp]); return m.includes('whisper') ? { text: ' Домашка русский, страница 58. ' } : was.run(m, inp); } };
    const vmsg = (id, dur = 3) => ({ message: { message_id: id, chat: { id: 42 }, from: { id: 42 }, voice: { file_id: 'VOICE1', duration: dur } } });
    const nb = (await storage.list({ prefix: 'myhw:' })).size;
    await bot.handleUpdate(vmsg(7201)); c = take();
    const vh = [...(await storage.list({ prefix: 'myhw:' })).values()].find((x) => x.text === 'страница 58') || {};
    check('Голосовое: распознано (Whisper) и понято как текст — домашка записана', heard[0]?.[0].includes('whisper-large-v3-turbo') && atob(heard[0][1].audio) === 'OGGVOICE' && heard[0][1].language === 'ru'
      && (await storage.list({ prefix: 'myhw:' })).size === nb + 1 && vh.text === 'страница 58' && c.some((x) => /Записал/.test(text(x)) && /Рус/.test(text(x))));
    await storage.delete(`myhw:${vh.id}`); await storage.delete('state');
    bot.env.AI = { run: async (m) => (m.includes('whisper') ? { text: 'Сегодня' } : {}) };
    await bot.handleUpdate(vmsg(7202)); c = take();
    check('Голосовое: кнопки не нажимает («Сегодня» голосом — как текст: день, а не экран кнопки)', c.some((x) => /Понедельник|16\.11/.test(text(x))));
    bot.env.AI = { run: async (m) => (m.includes('whisper') ? { text: 'абракадабра' } : {}) };
    await bot.handleUpdate(vmsg(7203)); c = take();
    check('Голосовое: не понял — показывает, что услышал', c.some((x) => /Не понял/.test(text(x)) && /Услышал: «абракадабра»/.test(text(x))));
    await bot.handleUpdate(vmsg(7204, 120)); c = take();
    check('Голосовое длиннее минуты — просит короче, ИИ не зовёт', c.some((x) => /до минуты/.test(text(x))));
    bot.env.AI = was;
  }
  const nCode = calls.length;
  await bot.handleUpdate(msg('ии сделай калькулятор на python')); c = take();
  check('ИИ голосом: «ИИ. Кто такой…» и «Вопрос, …» — тоже вопрос к ИИ', bot.parseAi('ИИ. Кто такой Билл Гейтс?')?.q === 'Кто такой Билл Гейтс?' && bot.parseAi('Вопрос, почему небо голубое')?.kind === 'ask');
  check('ИИ: просьба написать программу — отказ без запроса к модели (лимит цел)', calls.length === nCode && c.some((x) => /код не пишу/.test(text(x))));
  const q0 = await storage.get('aiq');
  await storage.put('aiq', { ...q0, smart: 20 });
  const nc = calls.length;
  await bot.handleUpdate(msg('вопрос: ещё')); c = take();
  check('ИИ: лимит кончился — говорит и предлагает другую модель', /закончились/.test(text(ans(c))) && /Быстрая/.test(text(ans(c))) && calls.length === nc);
  bot.env.AI.run = async () => { throw new Error('сбой'); };
  await storage.put('settings', { ...(await bot.settings()), aiModel: 'fast' });
  const before = (await storage.get('aiq')).fast;
  await bot.handleUpdate(msg('вопрос: тест')); c = take();
  check('ИИ: ошибка — запрос не списан', /не ответил/.test(text(ans(c))) && (await storage.get('aiq')).fast === before);
  // модель не приняла «без размышлений» — спрашиваем без параметра
  const seen = [];
  bot.env.AI.run = async (model, input) => { seen.push(input); if (input.chat_template_kwargs) throw new Error('bad input'); return { response: 'ответ без параметра' }; };
  await bot.handleUpdate(msg('вопрос: тест 2')); c = take();
  check('ИИ: не принял параметр — второй запрос без него', /ответ без параметра/.test(text(ans(c))) && seen.length === 2 && !seen[1].chat_template_kwargs);
  // разовый вопрос остаётся в чате, на ответ можно ответить свайпом
  const turns = [];
  bot.env.AI.run = async (model, input) => { turns.push(input.messages); return { response: `ответ ${turns.length}` }; };
  const cleanWas = (await bot.settings()).cleanChat;
  await storage.put('settings', { ...(await bot.settings()), cleanChat: true });
  await bot.handleUpdate({ message: { message_id: 7101, chat: { id: 42 }, text: 'вопрос: почему небо голубое?' } }); c = take();
  const a1 = ans(c)?.result_id;
  check('ИИ: вопрос и ответ не убираются «чистым чатом»', !!a1 && !c.some((x) => x.method === 'deleteMessages' && x.payload.message_ids.includes(7101)) && !((await storage.get('screens')) || []).includes(a1));
  await bot.handleUpdate({ message: { message_id: 7102, chat: { id: 42 }, text: 'а подробнее', reply_to_message: { message_id: a1 } } }); c = take();
  const t2 = turns.at(-1);
  check('ИИ: ответ на сообщение ИИ — помнит только тот вопрос и ответ', t2.length === 4 && t2[1].content === 'почему небо голубое?' && t2[2].content === 'ответ 1' && t2[3].content === 'а подробнее');
  // чат с ИИ — в окне «Учёба» (владелец, 05.12: «из бота убрать чат с ИИ, но базово на вопросы он может отвечать»)
  await storage.put('origin', 'https://bot.example');
  const aisc = await bot.aiScreen();
  check('ИИ: в боте чата нет — «💬 Чат с ИИ» открывает окно (/study?tab=chat)', aisc.markup.inline_keyboard.flat().some((b) => b.web_app?.url.endsWith('/study?tab=chat')) && !JSON.stringify(aisc.markup).includes('"ai:chat"'));
  await bot.handleUpdate(cb('ai:chat')); c = take();
  check('ИИ: старая кнопка «Чат с ИИ» — подсказка, что чат в окне', c.some((x) => x.method === 'answerCallbackQuery' && /окне/.test(x.payload.text)) && (await storage.get('state'))?.step !== 'ai_chat');
  await storage.put('state', { step: 'ai_chat', hist: [], at: Date.now() });
  await bot.handleUpdate(msg('📆 Сегодня')); c = take();
  check('ИИ: старый режим чата сбрасывается', !(await storage.get('state')));
  const hist7 = [];
  for (const q of ['один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь']) hist7.push({ role: 'user', content: `вопрос номер ${q}` }, { role: 'assistant', content: `ответ ${q}` });
  let wc = await bot.studyChat('вопрос номер восемь', JSON.stringify(hist7));
  const t4 = turns.at(-1);
  check('ИИ (окно): чат помнит последние 6 вопросов и ответов', wc.ok && t4.length === 14 && t4[1].content === 'вопрос номер два' && t4.at(-1).content === 'вопрос номер восемь' && wc.left >= 0);
  wc = await bot.studyChat('напиши программу на python калькулятор', '[]');
  check('ИИ (окно): код не пишет, лимит не тратит', wc.ok && wc.free && /код не пишу/.test(wc.text));
  // вопрос про тему учебника — ИИ получает текст этой темы; знает, что ОГП — книга «Основы государства и права»
  await storage.put('book:ogp', { id: 'ogp', name: 'основы_государства_и_права_10_класс.pdf', pages: ['O1', 'O2', 'O3', 'O4'], offset: 0, paras: { 11: [2, 3] },
    target: { type: 's', id: 'ogp1', name: 'ОГП' } });
  await storage.put('btx:ogp:2', 'Тема 11. Конституция — основной закон государства. '.repeat(5));
  await storage.put('btx:ogp:3', 'Вопросы и задания: 1. Что такое конституция?'.repeat(3));
  const tg0 = bot.bookTargets;
  bot.bookTargets = async () => [{ type: 's', id: 'ogp1', name: 'ОГП', aliases: ['огп', 'основы государства и права'] }];
  wc = await bot.studyChat('Расскажи 11 тему по огп коротко', '[]');
  const tb = turns.at(-1);
  check('ИИ (окно): «расскажи 11 тему по огп» — в вопросе текст этой темы из учебника', /Конституция — основной закон/.test(tb.at(-1).content) && /по учебнику: ОГП/.test(wc.book));
  check('ИИ: в подсказке учебники — «ОГП — «Основы государства и права 10 класс»»', /ОГП — «Основы государства и права 10 класс»/.test(tb[0].content));
  bot.bookTargets = tg0;
  await storage.delete('book:ogp');
  await storage.put('book:ogp', { id: 'ogp', name: 'основы_государства_и_права_10_класс.pdf', pages: ['O1', 'O2', 'O3', 'O4'], offset: 0, paras: { 11: [2, 3] },
    target: { type: 's', id: 'ogp1', name: 'ОГП' } });
  bot.bookTargets = async () => [{ type: 's', id: 'ogp1', name: 'ОГП', aliases: ['огп', 'основы государства и права'] }];
  await bot.handleUpdate(msg('кратко стр 2 огп')); c = take();
  check('ИИ: «кратко стр 2 огп» — пересказ именно этой страницы учебника', /Конституция — основной закон/.test(turns.at(-1).at(-1).content) && c.some((x) => /кратко/.test(text(x))));
  bot.bookTargets = tg0;
  await storage.delete('book:ogp');
  // «ии сделай домашку по …»: последняя домашка предмета, несколько — спросит какую
  {
    const nT = turns.length;
    await bot.handleUpdate(msg('ии сделай домашку по физике')); c = take();
    let pickB = c.flatMap((x) => kbOf(x)).find((b) => /^aiw:h:/.test(b.callback_data));
    if (pickB) { await bot.handleUpdate(cb(pickB.callback_data)); c = take(); }
    const hwT = turns.at(-1)?.at(-1)?.content || '';
    check('ИИ домашка: «ии сделай домашку по физике» — берёт домашку физики и делает', turns.length === nT + 1 && /домашнее задание по предмету «Физика»/.test(hwT) && c.some((x) => /📝 <b>Домашка · Физика<\/b>/.test(text(x))));
    await storage.put('myhw:hwai1', { id: 'hwai1', subj: 'Физика', subjId: (await bot.hwSubjects()).list.find((x) => /Физика/.test(x.name)).id, date: '2026-12-01', n: 1, text: 'выучить формулы', done: false, created: 1 });
    await bot.handleUpdate(msg('сделай домашку по физике')); c = take();
    check('ИИ домашка: несколько домашек — спрашивает, какую (кнопки)', c.flatMap((x) => kbOf(x)).filter((b) => /^aiw:h:/.test(b.callback_data)).length >= 2);
    const last = c.flatMap((x) => kbOf(x)).filter((b) => /^aiw:h:/.test(b.callback_data)).at(-1);
    await bot.handleUpdate(cb(last.callback_data)); c = take();
    check('ИИ домашка: выбрал — делает именно её', /«выучить формулы»/.test(turns.at(-1).at(-1).content));
    await storage.delete('myhw:hwai1');
    await bot.handleUpdate(msg('ии сделай домашку по пению')); c = take();
    check('ИИ домашка: непонятный предмет — подсказка, ИИ не зовём', c.some((x) => /Не понял предмет/.test(text(x))));
  }
  await storage.put('settings', { ...(await bot.settings()), cleanChat: cleanWas });
  delete bot.env.AI;
}

// тренажёр слов убран из бота (будет мини-приложением); сводка
{
  await bot.handleUpdate(msg('слова: apple — яблоко; table — стол')); c = take();
  check('Слова убраны: «слова: …» не добавляет слов', !c.some((x) => /Добавил слов/.test(text(x))) && !(await storage.list({ prefix: 'word:' })).size);
  const st = await bot.studyScreen();
  check('Слова: в «Учёбе» нет ИИ — вместо окна «Учёба» кнопка «🔤 Слова» (/words)', st.markup.inline_keyboard.flat().some((b) => b.web_app?.url.endsWith('/words')) && !JSON.stringify(st.markup).includes('wd:'));
  // данные окна «Слова»: добавить, повтор не добавляется, ответ двигает интервал, ошибка — снова завтра, удалить
  let r = await bot.wordsApi({ act: 'add', text: 'apple — яблоко\ntable - стол; cat = кошка' });
  check('Слова (окно): добавил 3 слова строками', r.ok && r.added === 3 && r.words.length === 3);
  r = await bot.wordsApi({ act: 'add', text: 'apple — яблоко' });
  check('Слова (окно): повтор не добавляется', r.added === 0 && r.skipped === 1);
  check('Слова (окно): непонятный текст — подсказка', !(await bot.wordsApi({ act: 'add', text: 'просто текст' })).ok);
  const ap = r.words.find((w) => w.w === 'apple');
  r = await bot.wordsApi({ act: 'res', id: ap.id, ok: true });
  check('Слова (окно): знаю — повторить позже', r.ok && r.box === 1 && r.due > todayISO());
  r = await bot.wordsApi({ act: 'res', id: ap.id, ok: false });
  check('Слова (окно): ошибся — снова завтра, с начала', r.box === 0 && (await storage.get(`word:${ap.id}`)).bad === 1);
  r = await bot.wordsApi({ act: 'del', id: ap.id });
  check('Слова (окно): удалить', r.words.length === 2 && !(await storage.get(`word:${ap.id}`)));
  // одно слово + язык; подсказка перевода; серия дней и задания
  await storage.put('wtr:en:old', 'старый'); await storage.delete('mig:wtr');
  await bot.wordsApi({ act: 'list' });
  check('Уборка: прежний кэш переводов удалён', !(await storage.get('wtr:en:old')) && (await storage.get('mig:wtr')) === true);
  r = await bot.wordsApi({ act: 'add1', w: 'Hund', tr: 'собака', lang: 'de' });
  check('Слова (окно): одно слово с языком (немецкий)', r.added === 1 && r.words.find((x) => x.w === 'Hund')?.lang === 'de' && r.stat.day.add >= 1);
  r = await bot.wordsApi({ act: 'add1', w: 'dog', tr: 'собака', lang: 'en' });
  check('Слова (окно): одно и то же слово в другом языке — не повтор', r.added === 1);
  const aiWas = bot.env.AI;
  const asked = [];
  bot.env.AI = { run: async (m, inp) => { asked.push([m, inp]); return m.includes('llama') ? { response: '«Кошка», кот (животное).' } : { translated_text: 'кошка' }; } };
  let t1 = await bot.wordsApi({ act: 'tr', text: 'Katze', lang: 'de' });
  let t2 = await bot.wordsApi({ act: 'tr', text: 'katze', lang: 'de' });
  check('Слова (окно): подсказка перевода как в словаре — варианты строчными, второй раз из памяти', t1.tr === 'кошка' && t1.alts.join() === 'кошка,кот' && t2.tr === 'кошка' && asked.length === 1
    && asked[0][0].includes('llama-3.1-8b') && /с немецкого на русский: «Katze»/.test(asked[0][1].messages[0].content));
  bot.env.AI = { run: async (m, inp) => { asked.push([m, inp]); return m.includes('llama') ? { response: '' } : { translated_text: 'УСЛУГИ' }; } };
  t1 = await bot.wordsApi({ act: 'tr', text: 'arrangements', lang: 'en' });
  check('Слова (окно): модель не ответила — запасной переводчик, без КАПСА', t1.tr === 'услуги' && asked.at(-1)[0].includes('m2m100'));
  bot.env.AI = { run: async () => { throw new Error('нет'); } };
  check('Слова (окно): переводчик не ответил — просто без подсказки', !(await bot.wordsApi({ act: 'tr', text: 'Maus', lang: 'de' })).ok);
  const hw1 = (await bot.wordsApi({ act: 'list' })).words.find((x) => x.w === 'Hund');
  bot.env.AI = { run: async (m, inp) => { asked.push([m, inp]); return { response: 'Hund | Der Hund spielt im Garten. | Собака играет в саду.\nwas anderes | x | y' }; } };
  let ex = await bot.wordsApi({ act: 'ex', id: [hw1.id] });
  const exAgain = asked.length;
  await bot.wordsApi({ act: 'ex', id: [hw1.id] });
  check('Слова (окно): «В предложении» — пример со словом придуман и сохранён (второй раз ИИ не зовём)', ex.ex[hw1.id]?.s === 'Der Hund spielt im Garten.' && ex.ex[hw1.id]?.t === 'Собака играет в саду.'
    && asked.length === exAgain && (await bot.wordsApi({ act: 'list' })).words.find((x) => x.id === hw1.id).ex?.s.includes('Hund') && /немецком/.test(asked.at(-1)[1].messages[0].content));
  bot.env.AI = aiWas;
  const { streakOf } = await import('../src/words.js');
  const T = todayISO(), D = (k) => new Date(Date.parse(T) - k * 864e5).toISOString().slice(0, 10);
  check('Серия дней: сегодня ещё не занимался — считаем до вчера', streakOf({ [D(1)]: { n: 3 }, [D(2)]: { n: 1 }, [D(4)]: { n: 5 } }, T) === 2);
  check('Серия дней: занимался сегодня', streakOf({ [T]: { n: 1 }, [D(1)]: { n: 3 } }, T) === 2 && streakOf({}, T) === 0);
  const hund = r.words.find((x) => x.w === 'Hund');
  r = await bot.wordsApi({ act: 'res', id: hund.id, ok: true });
  check('Слова (окно): ответ — в статистике дня и серии', r.streak >= 1 && r.day.n >= 1 && r.day.ok >= 1);
  const lst = await bot.wordsApi({ act: 'list' });
  check('Слова (окно): статистика — серия, рекорд, ответы', lst.stat.streak >= 1 && lst.stat.best >= 1 && lst.stat.answers >= 1 && Array.isArray(lst.stat.days));
  { // пак на сегодня и напоминание в сводке
    const { packOf, PACK_MAX } = await import('../src/words.js');
    const T0 = todayISO();
    const ws = [{ id: 'a', due: T0, box: 3, bad: 0 }, { id: 'b', due: D(5), box: 1, bad: 0 }, { id: 'c', due: D(1), box: 0, bad: 3 }, { id: 'd', due: D(-2), box: 0, bad: 0 }, { id: 'e', due: D(1), box: 2, bad: 0 }];
    check('Пак на сегодня: только те, кому пора; дольше ждут и чаще ошибался — первыми', packOf(ws, T0).map((w) => w.id).join() === 'b,c,e,a' && PACK_MAX === 15);
    const due = (await bot.wordsDue());
    check('Слова: сколько пора повторить (для сводки)', due.n >= 1);
    await storage.put('origin', 'https://bot.example');
    const dgw = await bot.digestHtml(T0);
    const wb = dgw.markup?.inline_keyboard.flat().find((b) => b.web_app);
    check('Сводка: «🔤 Повторить слова» — кнопка открывает пак на сегодня', /пора повторить/.test(dgw.html) && /\/words\?pack=1&l=[a-z]{2}$/.test(wb?.web_app.url || '') && /Повторить слова · \d+/.test(wb.text));
  }
  for (const w of lst.words) await storage.delete(`word:${w.id}`);
  await storage.delete('wstat');
  const d = await bot.digestHtml(todayISO());
  check('Сводка: кнопки открывают задание (📖 N → карточка), а не отмечают', JSON.stringify(d.markup).includes('"hi:') && !JSON.stringify(d.markup).includes('✅'));
  {
    const { capEmoji, setEmojiMap } = await import('../src/emoji.js');
    setEmojiMap({ 8: 'E8' }, { x: 'U1' });
    const h = '<tg-emoji emoji-id="U1">🏛</tg-emoji>' + '<tg-emoji emoji-id="E8">🟩</tg-emoji>'.repeat(101);
    const o = capEmoji(h);
    check('Больше 100 своих эмодзи: лишние — иконки обычными, оценки цифрами (не квадратиками)', (o.match(/<tg-emoji/g) || []).length === 100 && o.includes('🏛') && /8\u2009$/.test(o));
    await bot.loadEmoji();
  }
  check('Сводка: без «Слова на повторение»', !/Слова:/.test(d.html) && !JSON.stringify(d.markup).includes('wd:'));
}

// СОР/СОЧ: сам находит в дневнике, вручную «хим соч 20.12», напоминание в сводке
{
  const { examKind } = await import('../src/exams.js');
  check('СОР/СОЧ: распознаёт слова', examKind('СОЧ за 2 четверть') === 'СОЧ' && examKind('сор №2') === 'СОР' && examKind('Лабораторная работа 3') === 'Лабораторная' && !examKind('сорок задач') && !examKind('сочинение'));
  await bot.handleUpdate(msg('хим соч 18.11')); c = take();
  const ex = (await bot.exams()).find((e) => e.kind === 'СОЧ');
  check('СОР/СОЧ: «хим соч 18.11» записан с предметом', ex && /Хим/.test(ex.subj) && ex.date === '2026-11-18' && /Записал/.test(text(c[0])));
  const dg = await bot.digestHtml('2026-11-16');
  check('СОР/СОЧ: в сводке за 2 дня', /Контрольные/.test(dg.html) && /СОЧ/.test(dg.html) && /через 2 дн/.test(dg.html));
  await bot.handleUpdate(cb('sr:')); c = take();
  const del = kbOf(c.find((x) => /edit|send/.test(x.method))).find((b) => b.callback_data === `sr:x:${ex.id}`);
  check('СОР/СОЧ: экран со списком и удалением', !!del);
  await bot.handleUpdate(cb(del.callback_data)); take();
  check('СОР/СОЧ: удалено', !(await bot.exams()).some((e) => e.id === ex.id));
  const wk = await bot.getWeek(bot.currentMonday());
  const day = Object.keys(wk.days).sort().find((x) => x >= todayISO() && wk.days[x].lessons.length);
  wk.days[day].lessons[0].theme = 'СОР №2 по теме';
  await storage.put(`week:${bot.currentMonday()}`, { ...(await storage.get(`week:${bot.currentMonday()}`)), days: wk.days, at: Date.now() });
  const found = await bot.examScan(); c = take();
  check('СОР/СОЧ: нашёл в теме урока и сообщил', found.some((e) => e.kind === 'СОР' && e.date === day) && /Нашёл в дневнике/.test(text(c[0])));
  check('СОР/СОЧ: второй раз не дублирует', (await bot.examScan()).length === 0);
}

// /test: демо-режим с ненастоящим дневником, список «что проверить», чужим — тишина
{
  const { FakeEmaktab } = await import('../src/sandbox.js');
  const sb = new BotLogic({ storage: new MemStorage(), scheduler: () => {}, env: { ...bot.env, SANDBOX: '1', LITE: '', NOSITE: '', MODE: 'full' }, fetchImpl: bot.http });
  sb.em = new FakeEmaktab(sb.s);
  bot.sandboxHook = async (op, arg) => (op === 'update' ? sb.handleUpdate(arg) : op === 'enter' ? sb.sandboxEnter(arg) : op === 'cleanup' ? sb.sandboxCleanup()
    : op === 'clear' ? sb.sandboxCleanup({ keepKeyboard: true }) : op === 'reset' ? null : sb.sandboxAction(op));
  await bot.handleUpdate({ message: { message_id: 600, chat: { id: 555 }, from: { id: 555, first_name: 'Чужой' }, text: '/test' } }); c = take();
  check('/test от чужого — бот молчит', !c.some((x) => String(x.payload.chat_id) === '555'));
  await bot.handleUpdate(msg('/test')); c = take();
  const tm = c.find((x) => /Проверка/.test(text(x)));
  const tmId = (await storage.get('tstMsg'));
  check('/test: разделы «функции · демо» и «мини-апп · дизайн» свёрнуты', tm && kbOf(tm).some((b) => b.callback_data === 'tst:sec:demo') && kbOf(tm).some((b) => b.callback_data === 'tst:sec:web')
    && !kbOf(tm).some((b) => b.callback_data === 'tst:on') && !kbOf(tm).some((b) => b.web_app) && kbOf(tm).some((b) => b.callback_data === 'tst:gc') && !!tmId);
  const tcb = (d) => ({ callback_query: { id: 'q', data: d, message: { message_id: tmId, chat: { id: 42 } } } });
  const ed = (c) => c.filter((x) => x.method === 'editMessageText' && x.payload.message_id === tmId);
  await bot.handleUpdate(tcb('tst:sec:demo')); c = take();
  await bot.handleUpdate(tcb('tst:sec:web')); c = take();
  const opened = ed(c).at(-1);
  check('/test: нажал на заголовок — кнопки раздела появились', opened && kbOf(opened).some((b) => b.callback_data === 'tst:on') && kbOf(opened).some((b) => b.web_app?.url.includes('d=1')));
  await bot.handleUpdate(tcb('tst:sec:web')); c = take();
  check('/test: ещё раз — раздел спрятан', !kbOf(ed(c).at(-1)).some((b) => b.web_app) && kbOf(ed(c).at(-1)).some((b) => b.callback_data === 'tst:on'));
  await storage.put('settings', { ...(await bot.settings()), emojiTables: 2 });
  server.emojiSet = true; await storage.delete('emojiMap');
  await sb.s.put('settings', { ...(await sb.settings()), emoji: false }); // как будто в демо раньше выключили значки
  await bot.handleUpdate(tcb('tst:on')); c = take();
  check('Демо: значки в таблицах — как у владельца', (await sb.s.get('ownerTables')) === 2);
  const kbx = c.find((x) => x.payload.reply_markup?.keyboard)?.payload.reply_markup;
  check('Демо: свои кнопки с «Выйти из демо», меню /test на месте', kbx?.keyboard.flat().some((b) => /Выйти из демо/.test(b.text)) && ed(c).length === 1);
  await bot.handleUpdate(msg('📆 Сегодня')); c = take();
  check('Демо: день из придуманного дневника, меню /test не удаляется', c.some((x) => /Понедельник/.test(text(x))) && !c.some((x) => x.method === 'deleteMessages' && x.payload.message_ids.includes(tmId)));
  const exCount = (st) => [...st.keys()].filter((k) => k.startsWith('exam:')).length;
  const mainEx = exCount(await storage.list({ prefix: 'exam:' }));
  await bot.handleUpdate(msg('хим соч 20.12')); c = take();
  const sbEx = exCount(await sb.s.list({ prefix: 'exam:' }));
  check('Демо: сообщения идут в демо-бота, твои данные не трогаются', exCount(await storage.list({ prefix: 'exam:' })) === mainEx && sbEx >= 1);
  await bot.handleUpdate(tcb('tst:mark')); c = take();
  check('Демо: «Новая оценка» → уведомление', c.some((x) => /Новая оценка/.test(text(x))));
  check('Демо: в «Новой оценке» оценка значком (а не цифрой) и иконка предмета', c.some((x) => /Новая оценка/.test(text(x)) && /emoji-id="E\d+"/.test(text(x)) && /emoji-id="U\d+"/.test(text(x))));
  await bot.handleUpdate(msg('👤 Профиль')); c = take();
  check('Демо: профиль — оценки значками', c.some((x) => /Демо Ученик/.test(text(x)) && (text(x).match(/emoji-id="E/g) || []).length >= 10));
  await bot.handleUpdate(msg('📆 Сегодня')); c = take();
  check('Демо: день — иконки предметов в таблице своими значками', c.some((x) => /<table[\s\S]*emoji-id="U\d+"[\s\S]*<\/table>/.test(text(x))));
  await bot.handleUpdate(tcb('tst:sched')); c = take();
  check('Демо: «Поменять расписание» → сообщение об изменении', c.some((x) => /Расписание обновилось/.test(text(x))));
  await bot.handleUpdate(tcb('tst:list')); c = take();
  check('Что проверить: тот же месседж меняется, демо-сообщения убраны', ed(c).some((x) => /Что проверить/.test(text(x))) && c.some((x) => x.method === 'deleteMessages'));
  { const { CHECKS } = await import('../src/checks.js'); // пункты из прошлых версий — для проверок кнопок
    if (!CHECKS.items.some((x) => x[0] === 'year')) CHECKS.items.push(['year', 'Итог за год', { main: 'year' }]); }
  await bot.handleUpdate(tcb('tst:i:year')); c = take();
  const itp = ed(c)[0];
  check('Пункт: сразу кнопка проверки (Итог за год)', kbOf(itp).some((b) => b.callback_data === 'tst:run:year'));
  await bot.handleUpdate(tcb('tst:run:year')); c = take();
  check('«▶️ Проверить» в пункте про итог — открывает «Итог»', c.some((x) => /Итог/.test(text(x))));
  const diagMd = server.gh.filter((g) => g.method === 'PUT').map((g) => decodeURIComponent(escape(atob(g.body.content)))).at(-1) || '';
  check('Итог из /test: диагностика значков записана на GitHub (наборы загружены)', /## Диагностика[\s\S]*значки: оценки [1-9]\d*, иконки [1-9]\d*, оценки 2–5 [1-9]\d*/.test(diagMd) && !/ВЫКЛЮЧЕНЫ/.test(diagMd));
  check('Итог из /test: оценки значками', c.some((x) => /Итог/.test(text(x)) && /emoji-id="E/.test(text(x))));
  await storage.put('word:wd1', { id: 'wd1', w: 'apple', tr: 'яблоко', lang: 'en', box: 3, due: '2099-01-01', ok: 1, bad: 0 });
  await storage.put('origin', 'https://bot.example');
  { const { CHECKS } = await import('../src/checks.js');
    if (!CHECKS.items.some((x) => x[0] === 'wdigest')) CHECKS.items.push(['wdigest', 'Сводка сейчас', { main: 'digest' }]); }
  await bot.handleUpdate(tcb('tst:i:wdigest')); take();
  await bot.handleUpdate(tcb('tst:run:wdigest')); c = take();
  const wdb = c.flatMap((x) => kbOf(x)).find((b) => b.web_app && /pack=1/.test(b.web_app.url));
  check('/test: сводка сейчас — строка про слова и кнопка пака, даже если слова ещё «не созрели»', !!wdb && /Повторить слова · 1/.test(wdb.text) && c.some((x) => /пора повторить/.test(text(x))));
  await storage.delete('word:wd1');
  // пункт с демо-действием (сжатие) — добавляем в список, если в этой версии его нет
  const { CHECKS } = await import('../src/checks.js');
  if (!CHECKS.items.some((x) => x[0] === 'packa')) CHECKS.items.push(['packa', 'Демо: сжатие «стопкой»', { op: 'packa' }]);
  await bot.handleUpdate(tcb('tst:i:packa')); c = take();
  const it1 = ed(c)[0];
  check('Пункт: «▶️ Проверить», «Работает» / «Не работает» / коммент', kbOf(it1).some((b) => b.callback_data === 'tst:run:packa') && kbOf(it1).some((b) => b.callback_data.startsWith('tst:bad:')) && kbOf(it1).some((b) => b.callback_data.startsWith('tst:cm:')));
  await bot.handleUpdate(tcb('tst:run:packa')); c = take();
  check('«▶️ Проверить» (сжатие) — профиль демо со сжатием «стопкой»', c.some((x) => /Демо Ученик/.test(text(x))) && (await sb.settings()).pack === 'a');
  server.gh.length = 0;
  await bot.handleUpdate(tcb('tst:bad:packa')); c = take();
  check('«Не работает» → просьба написать в том же сообщении (без новых), запись на GitHub', ed(c).some((x) => /Напиши, что не так/.test(text(x))) && !c.some((x) => x.method === 'sendMessage')
    && server.gh.some((g) => g.method === 'PUT' && g.body?.branch === 'checks' && /checks\//.test(g.path)));
  const smCount = exCount(await sb.s.list({ prefix: 'exam:' }));
  await bot.handleUpdate({ message: { message_id: 7001, chat: { id: 42 }, text: 'кнопка не нажимается' } }); c = take();
  const md = () => decodeURIComponent(escape(atob(server.gh.filter((g) => g.method === 'PUT').at(-1).body.content)));
  check('Коммент: в демо не уходит, сразу удалён из чата, записан на GitHub', exCount(await sb.s.list({ prefix: 'exam:' })) === smCount && /кнопка не нажимается/.test(md()) && /❌/.test(md())
    && c.some((x) => x.method === 'deleteMessages' && x.payload.message_ids.includes(7001)));
  await bot.handleUpdate(tcb('tst:gc')); c = take();
  await bot.handleUpdate(msg('в целом удобно')); c = take();
  check('Общий комментарий — на GitHub в своём разделе', /## Общие комментарии[\s\S]*в целом удобно/.test(md()));
  // книги — отдельный раздел /test со своим файлом на GitHub (пункт — первый с запросом «say», какой бы ни был в этой версии)
  const { BOOK_CHECKS } = await import('../books/checks.js');
  const [BK, BKT] = BOOK_CHECKS.items.find(([, , r]) => r?.say);
  await bot.handleUpdate(tcb('tst:menu')); c = take();
  check('/test: отдельная кнопка «📚 Книги»', ed(c).some((x) => kbOf(x).some((b) => b.callback_data === 'tst:list:books')) && !ed(c).some((x) => /п24/.test(text(x))));
  await bot.handleUpdate(tcb('tst:list:books')); c = take();
  check('Книги: свой список пунктов', ed(c).some((x) => /Книги/.test(text(x)) && text(x).includes(BKT.slice(0, 20).replace(/</g, '&lt;')) && kbOf(x).some((b) => b.callback_data === 'tst:gc:books')));
  await bot.handleUpdate(tcb(`tst:i:${BK}`)); c = take();
  check('Книги: пункт → «▶️ Проверить», «◀ Список» ведёт в книги', ed(c).some((x) => kbOf(x).some((b) => b.callback_data === `tst:run:${BK}`) && kbOf(x).some((b) => b.callback_data === 'tst:list:books')));
  await bot.handleUpdate(tcb(`tst:run:${BK}`)); c = take();
  check('Книги: «▶️ Проверить» пишет запрос твоему боту, ответ уберётся после отметки', c.some((x) => x.method === 'sendMessage' && String(x.payload.chat_id) === '42') && ((await storage.get('tstJunk')) || []).length > 0);
  server.gh.length = 0;
  await bot.handleUpdate(tcb(`tst:ok:${BK}`)); c = take();
  check('Книги: отметка — в файл checks/books/…', server.gh.some((g) => g.method === 'PUT' && /checks\/books\//.test(g.path)) && !server.gh.some((g) => g.method === 'PUT' && /checks\/[^b]/.test(g.path)));
  await bot.handleUpdate(tcb('tst:gc:books')); c = take();
  await bot.handleUpdate(msg('книги грузятся долго')); c = take();
  check('Книги: общий комментарий — в файле книг', /Проверка книг[\s\S]*## Общие комментарии[\s\S]*книги грузятся долго/.test(md()));
  // длинный комментарий: Telegram режет на части — склеиваются в один; короткий — дальше обычные сообщения
  await bot.handleUpdate(tcb(`tst:cm:${BK}`)); c = take();
  const long1 = 'а'.repeat(4000), long2 = 'хвост комментария';
  await bot.handleUpdate(msg(long1)); c = take();
  await bot.handleUpdate(msg(long2)); c = take();
  const bc = (await bot.checkRes('books'))[BK]?.c || '';
  check('Комментарий: длинный (4000+) и его продолжение — одним комментарием, целиком', bc.length === 4000 + 1 + long2.length && bc.endsWith(long2)
    && !(await storage.get('tstwait')));  // после короткого хвоста ожидание закончилось
  await storage.delete('tstwait');
  await bot.handleUpdate(tcb('tst:list:books')); c = take();
  check('Список: длинный комментарий — коротко (целиком на GitHub), кнопка «♻️ Сбросить ответы»', ed(c).some((x) => /целиком — на GitHub/.test(text(x)) && text(x).length < 4096
    && kbOf(x).some((b) => b.callback_data === 'tst:rs:books')));
  await bot.handleUpdate(tcb('tst:rs:books')); c = take();
  check('Сброс ответов: сначала спрашивает', ed(c).some((x) => /Сбросить все отметки/.test(text(x)) && kbOf(x).some((b) => b.callback_data === 'tst:rsy:books')));
  server.gh.length = 0;
  await bot.handleUpdate(tcb('tst:rsy:books')); c = take();
  check('Сброс ответов: отметки и комментарии пустые, на GitHub тоже', Object.keys(await bot.checkRes('books')).length === 0
    && server.gh.some((g) => g.method === 'PUT' && /checks\/books\//.test(g.path)) && ed(c).some((x) => !kbOf(x).some((b) => b.callback_data === 'tst:rs:books')));
  const sentBefore = ((await sb.s.get('demo:sent')) || []).length;
  await bot.handleUpdate(msg('⏹ Выйти из демо')); c = take();
  check('Выход из демо: снова свой бот и свои кнопки', !(await storage.get('sandboxOn')) && c.some((x) => x.payload.reply_markup?.keyboard && !x.payload.reply_markup.keyboard.flat().some((b) => /демо/.test(b.text))));
  check('Выход из демо: сообщения демо удалены, меню /test осталось', sentBefore >= 1 && c.some((x) => x.method === 'deleteMessages' && x.payload.message_ids.length >= sentBefore) && !c.some((x) => x.method === 'deleteMessages' && x.payload.message_ids.includes(tmId)));
  await storage.delete('checksAnnounced');
  await storage.delete('checksAnnounced:books');
  await bot.announceChecks(); c = take();
  await bot.announceChecks(); const c2 = take();
  check('После обновления — один раз присылает «что проверить»', c.some((x) => /Бот обновился/.test(text(x))) && !c2.length);
  check('После обновления — и основное, и книги одним сообщением', c.length === 1 && /книги/.test(text(c[0])) && kbOf(c[0]).some((b) => b.callback_data === 'tst:list:books'));
  bot.sandboxHook = null;
}

// окно «Учёба»: конспекты, презентации, тесты к СОР/СОЧ, фото тетради, термины → «Слова»
{
  const { parseQuiz, parseSlides } = await import('../src/study.js');
  const { buildPptx } = await import('../src/pptx.js');
  const qz = parseQuiz('Вот тест:\n? Что такое фотосинтез?\n+ Образование веществ на свету\n- Дыхание\n- Испарение\n- Деление клетки\n! Так написано в §24\n'
    + '2) Где идёт фотосинтез?\n+ В хлоропластах\n- В ядре\n- В корнях\n- В митохондриях\n? битый вопрос\n- только неверный', false);
  const qj = parseQuiz('```json\n[{"q":"Столица?","ok":"Ташкент","no":["Самарканд","Бухара","Хива"],"why":"так"},{"q":"2+2?","ok":"4","no":["3","5"]},{"q":"Цвет неба?","options":["зелёный","голубой","красный"],"answer":1}]\n```', false);
  check('Тест: разбор JSON от сильной модели (и вариант options + answer)', qj.length === 3 && qj[0].o[qj[0].a] === 'Ташкент' && qj[0].e === 'так' && qj[2].o[qj[2].a] === 'голубой' && qj[2].o.length === 3);
  const qa = parseQuiz('1. Что такое ион?\nА) атом\nБ) заряженная частица\nВ) молекула\nГ) электрон\nОтвет: Б\n2. Вода — это?\na) H2O ✓\nb) CO2\nc) O2\n3. Без ответа\nА) да\nБ) нет', false);
  check('Тест: разбор «А) … Б) … Ответ: Б» и «✓» у верного', qa.length === 2 && qa[0].o[qa[0].a] === 'заряженная частица' && qa[1].o[qa[1].a] === 'H2O');
  check('Тест: разбор ответа ИИ — 2 вопроса, 4 варианта, верный отмечен, битый пропущен', qz.length === 2 && qz[0].o.length === 4 && qz[0].o[qz[0].a] === 'Образование веществ на свету' && qz[1].q === 'Где идёт фотосинтез?' && /§24/.test(qz[0].e));
  const sl = parseSlides('# Вода\n## Слайд 1: Где вода\n- океаны\n- **реки**\n> Скажу про воду\n## Пустой\n## Вывод\n- вода важна');
  check('Презентация: разбор ответа ИИ — заголовок, слайды, заметки, пустые убраны', sl.title === 'Вода' && sl.slides.length === 2 && sl.slides[0].t === 'Где вода' && sl.slides[0].b[1] === 'реки' && sl.slides[0].n === 'Скажу про воду');
  const px = buildPptx({ title: 'Вода <и> & жизнь', subj: 'Биология', slides: sl.slides });
  const pxs = new TextDecoder('latin1').decode(px);
  const sli = parseSlides('# Т\n## А\n- один\n@ картинка: «Хлоропласт»\n## Б\n- два\n@ нет');
  check('Презентация: строка «@ картинка» — запрос картинки, «нет» — без картинки', sli.slides[0].q === 'Хлоропласт' && !sli.slides[1].q);
  const jpgPic = { bytes: new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]), ext: 'jpeg', w: 800, h: 600 };
  const pxi = new TextDecoder('latin1').decode(buildPptx({ title: 'Т', slides: sli.slides }, { 0: jpgPic }));
  check('Презентация: .pptx с картинкой — файл картинки внутри, связь со слайдом, подпись «Википедия»', /ppt\/media\/image2\.jpeg/.test(pxi) && /Extension="jpeg"/.test(pxi) && /r:embed="rId3"/.test(pxi));
  check('Презентация: .pptx — zip со слайдами, заметками и темой', px[0] === 0x50 && px[1] === 0x4B && /ppt\/slides\/slide3\.xml/.test(pxs) && /notesSlide2\.xml/.test(pxs) && /theme1\.xml/.test(pxs) && !/<и>/.test(pxs));
  // ИИ-заглушка: отвечает по виду задания
  const aiWas = bot.env.AI;
  const seen = [];
  bot.env.AI = { run: async (m, inp) => {
    const last = inp.messages?.at(-1)?.content;
    const q = typeof last === 'string' ? last : JSON.stringify(inp.messages || inp.prompt || '');
    seen.push({ m, q });
    if (m.includes('vision') || m.includes('scout')) return { response: 'Фотосинтез — это процесс.\nХлорофилл зелёный.' };
    if (/перескажи/.test(q)) return { response: '- главное про фотосинтез' };
    if (/тест из 10/.test(q)) return { response: '? Что такое конституция?\n+ Основной закон\n- Книга\n- Указ\n- Газета\n! Так в учебнике\n? Кто принимает?\n+ Народ\n- Мэр\n- Школа\n- Суд\n? Когда?\n+ 1992\n- 1700\n- 2050\n- 1000' };
    if (/презентацию/.test(q)) return { response: '# Конституция\n## Что это\n- основной закон\n> скажу\n@ картинка: Конституция Узбекистана флаг\n## Вывод\n- важно\n@ картинка: нет' };
    if (/термины/.test(q)) return { response: 'Конституция — основной закон государства\nРеферендум — всенародное голосование\nИван Иванов — человек' };
    if (/перескажи/.test(q)) return { response: '- главное про фотосинтез' };
    return { response: '## Главное\n- **Конституция** — основной закон' };
  } };
  const st = await bot.studyScreen();
  const stb = st.markup.inline_keyboard.flat();
  check('Учёба: в «Учёбе» одна кнопка окна «🎓 Учёба» (/study), «Книг» нет — они в Настройках', stb.length === 1 && stb[0].text === '🎓 Учёба' && stb[0].web_app?.url.endsWith('/study'));
  {
    const uiWas = (await bot.settings()).ui;
    await storage.put('settings', { ...(await bot.settings()), ui: 'old' });
    const sm = await bot.settingsMenu().then((x) => x.markup.inline_keyboard.flat());
    check('Старые кнопки: в ⚙️ Настройках «🎓 Учёба» сразу открывает окно, «🤖 ИИ» — как было', sm.some((b) => b.text === '🎓 Учёба' && b.web_app?.url.endsWith('/study'))
      && !sm.some((b) => b.callback_data === 'lv:study') && sm.some((b) => b.callback_data === 'ai:') && sm.some((b) => b.callback_data === 'sm:bk'));
    take(); await bot.handleUpdate(cb('lv:study')); c = take();
    check('Старые кнопки: прежняя кнопка «📚 Учёба» в старых сообщениях — меню с окном', c.some((x) => kbOf(x).some((b) => b.web_app?.url.endsWith('/study'))));
    await storage.put('settings', { ...(await bot.settings()), ui: 'new' });
    const sn = (await bot.settingsMenu()).markup.inline_keyboard.flat();
    check('Новые кнопки: в Настройках «Учёбы» нет (она внизу), «🤖 ИИ» — как было', !sn.some((b) => b.callback_data === 'lv:study') && sn.some((b) => b.callback_data === 'ai:'));
    await storage.put('settings', { ...(await bot.settings()), ui: uiWas });
  }
  // Википедия — без сети: свой ответ
  const httpWas = bot.http;
  const wikiAsked = [];
  bot.http = async (u, o) => {
    const url = String(u);
    if (/wikipedia\.org\/w\/api\.php/.test(url)) {
      wikiAsked.push(decodeURIComponent(url));
      const img = /pageimages/.test(url) && !/extracts/.test(url);
      const pages = img ? [{ index: 1, title: 'Конституция Узбекистана', thumbnail: { source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Flag.jpg/800px-Flag.jpg', width: 800, height: 400 } }]
        : [{ index: 1, title: 'Конституция', fullurl: 'https://ru.wikipedia.org/wiki/Конституция', extract: 'Конституция — основной закон государства, обладающий высшей юридической силой.' }];
      return new Response(JSON.stringify({ query: { pages } }), { headers: { 'content-type': 'application/json' } });
    }
    if (/upload\.wikimedia\.org/.test(url)) return new Response(new Uint8Array([0xFF, 0xD8, 0xFF, 1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } });
    return httpWas(u, o);
  };
  // работа ИИ идёт в фоне: ждём её и берём то, что она сделала
  const studyRun = async (b) => {
    const r0 = await bot.studyApi(b);
    if (!r0.job) return r0;
    await bot.jobP;
    const j = await storage.get(`job:${r0.job.id}`);
    if (j.st !== 'done') return { ok: false, msg: j.msg, job: j };
    const [k, id] = Object.entries(j.open)[0];
    return { ok: true, [k]: await storage.get(`${k}:${id}`), job: j };
  };
  // учебник ОГП: «п11 огп» → текст темы
  await storage.put('book:ogp', { id: 'ogp', name: 'основы_государства_и_права_10_класс.pdf', pages: ['O1', 'O2', 'O3', 'O4'], offset: 0, paras: { 11: [2, 3] }, target: { type: 's', id: 'ogp1', name: 'ОГП' } });
  await storage.put('btx:ogp:2', 'Тема 11. Конституция — основной закон государства. '.repeat(5));
  await storage.put('btx:ogp:3', 'Вопросы: 1. Что такое конституция?');
  const tg0 = bot.bookTargets;
  bot.bookTargets = async () => [{ type: 's', id: 'ogp1', name: 'ОГП', aliases: ['огп', 'основы государства и права'] }];
  let r = await bot.studyApi({ act: 'nmake', text: 'п11 огп', len: 'full' });
  check('Учёба: «Создать» сразу отвечает номером работы — ИИ делает в фоне', r.ok && r.job?.st === 'run' && (await bot.studyApi({ act: 'jobs' })).jobs.some((j) => j.id === r.job.id));
  await bot.jobP;
  const jb = (await bot.studyApi({ act: 'jobs' })).jobs.find((j) => j.id === r.job.id);
  check('Учёба: работа закончилась — «готово» и что открыть', jb.st === 'done' && jb.open?.note);
  r = { ok: true, note: await storage.get(`note:${jb.open.note}`) };
  check('Учёба: конспект от ИИ по параграфу — ИИ получил текст учебника, конспект сохранён', r.ok && /Конституция — основной закон/.test(seen.at(-1).q) && /ОГП/.test(r.note.title) && r.note.text.includes('Конституция'));
  check('Учёба: «Полный» конспект — просим 1200–1800 слов, сильной моделью; по учебнику Википедию не трогаем', /Полный/.test(seen.at(-1).q) && /1200–1800/.test(seen.at(-1).q)
    && seen.at(-1).m === '@cf/openai/gpt-oss-120b' && !wikiAsked.length && r.note.len === 'full');
  await bot.studyApi({ act: 'jseen', id: jb.id });
  check('Учёба: «убрать» готовую работу из полоски', !(await bot.studyApi({ act: 'jobs' })).jobs.some((j) => j.id === jb.id));
  const noteAi = r.note;
  r = await studyRun({ act: 'qmake', text: 'п11 огп' });
  check('Учёба: тест к контрольной — вопросы с 4 вариантами из текста учебника', r.ok && r.quiz.qs.length === 3 && r.quiz.qs.every((q) => q.o.length === 4 && q.a >= 0) && /тест из 10/.test(seen.at(-1).q));
  const quizId = r.quiz.id;
  r = await bot.studyApi({ act: 'qres', id: quizId, score: 1, list: '[0,2,99]' });
  check('Учёба: результат теста сохраняется, ошибки запоминаются (лишние номера отброшены)', r.ok && r.quiz.tries.at(-1).ok === 1 && r.quiz.miss.join() === '0,2');
  let mi = await bot.studyApi({ act: 'mist' });
  check('Тесты: «Работа над ошибками» — только вопросы с ошибками, без ИИ', mi.ok && mi.quiz.qs.length === 2 && mi.quiz.qs[0].from.id === quizId && mi.quiz.qs[0].o.length === 4);
  const hm = await bot.studyApi({ act: 'qfix', list: JSON.stringify([{ id: quizId, i: 0 }]) });
  check('Тесты: ответил верно — ошибка уходит из разбора; на главной у теста видно число ошибок', hm.ok && hm.quizzes.find((x) => x.id === quizId).miss === 1 && (await bot.studyApi({ act: 'mist' })).quiz.qs.length === 1);
  r = await studyRun({ act: 'pmake', text: 'Конституция', n: 6 });
  check('Учёба: презентация — слайды из ответа ИИ, просили ровно 6 слайдов (своё число)', r.ok && r.pres.slides.length === 2 && /ровно 6 слайдов/.test(seen.at(-1).q));
  check('Учёба: тема без учебника — ИИ получил выдержку из Википедии, источник сохранён', /ВЫДЕРЖКИ ИЗ ВИКИПЕДИИ/.test(seen.at(-1).q) && /высшей юридической силой/.test(seen.at(-1).q) && r.pres.src?.[0]?.u.includes('wikipedia'));
  check('Учёба: картинка к слайду — из Википедии по запросу ИИ', r.pres.slides[0].img?.u.startsWith('https://upload.wikimedia.org/') && wikiAsked.some((u) => /gsrsearch=Конституция[+ ]Узбекистана[+ ]флаг/.test(u)));
  const p25 = await studyRun({ act: 'pmake', text: 'Вода', n: 25 });
  check('Учёба: слайдов больше 20 нельзя (своё число от 3 до 20)', /ровно 20 слайдов/.test(seen.at(-1).q) && p25.ok);
  take();
  r = await bot.studyApi({ act: 'psend', id: r.pres.id });
  c = take();
  const docCall = c.find((x) => x.method === 'sendDocument');
  check('Учёба: «Прислать .pptx» — файл приходит в чат', r.ok && !!docCall);
  r = await studyRun({ act: 'qmake', text: 'Конституция, §11', subj: 'ОГП' });
  check('Учёба: в теме контрольной нет названия книги — книга находится по предмету', r.ok && /Конституция — основной закон/.test(seen.at(-1).q));
  r = await bot.studyApi({ act: 'nmake', text: 'п99 огп' });
  check('Учёба: нет такого параграфа — понятная ошибка, ИИ не зовём', !r.ok && r.msg);
  // экзамен из дневника → тест по его теме
  await storage.put('exam:test1', { id: 'test1', kind: 'СОЧ', subj: 'Биология', date: '2026-11-20', note: 'Фотосинтез' });
  const home = await bot.studyApi({ act: 'home' });
  check('Учёба: главная — лимиты ИИ и фото, конспекты, тесты, ближайшие контрольные', home.ok && home.ai.photo === 20 && home.notes.length >= 1 && home.quizzes.length >= 1 && home.pres.length >= 1 && Array.isArray(home.exams));
  const ex1 = home.exams.find((e) => e.id === 'test1');
  if (ex1) {
    r = await studyRun({ act: 'qmake', exam: 'test1' });
    check('Учёба: «Тест» у контрольной — по её теме, тест привязан к контрольной', r.ok && r.quiz.exam === 'test1' && /Фотосинтез/.test(seen.at(-1).q) && /СОЧ/.test(r.quiz.title));
  }
  await storage.delete('exam:test1');
  // фото тетради: хранится кусками, читается обратно, ИИ распознаёт текст, «кратко»
  const jpg = new Uint8Array(250 * 1024); jpg[0] = 0xFF; jpg[1] = 0xD8; jpg[5000] = 7;
  check('Фото: не картинка — отказ', !(await bot.photoAdd(new Uint8Array([1, 2, 3]))).ok);
  r = await bot.photoAdd(jpg, { title: 'Биология, тетрадь' });
  const pn = r.note;
  const back = await bot.photoBytes(pn.photos[0]);
  check('Фото: сохранено кусками и читается обратно целиком', r.ok && pn.kind === 'photo' && back.bytes.length === jpg.length && back.bytes[5000] === 7 && back.mime === 'image/jpeg'
    && (await storage.list({ prefix: `nimg:${pn.photos[0]}:` })).size === 3);
  r = await bot.photoAdd(jpg, { note: pn.id });
  check('Фото: второе фото — в тот же конспект', r.ok && r.note.photos.length === 2);
  r = await studyRun({ act: 'nocr', id: pn.id });
  check('Фото: ИИ читает фото (модель с картинками) — текст в конспекте, лимит фото тратится', r.ok && /Фотосинтез — это процесс/.test(r.note.ocr) && r.note.ocrDone
    && seen.some((x) => x.m.includes('scout') && /image_url/.test(x.q)) && (await bot.aiQuota('left')).photo === 18);
  r = await studyRun({ act: 'nsum', id: pn.id });
  check('Фото: «Кратко» по распознанному тексту', r.ok && /главное про фотосинтез/.test(r.note.sum) && /Фотосинтез — это процесс/.test(seen.at(-1).q));
  // термины: из конспекта и по теме → «Слова» отдельной частью
  r = await bot.studyApi({ act: 'terms', noteId: noteAi.id });
  check('Термины: ИИ нашёл в конспекте — каждый «термин — определение»', r.ok && r.list.length >= 2 && r.list[0].w === 'Конституция' && /основной закон/.test(r.list[0].tr));
  r = await bot.wordsApi({ act: 'addt', text: JSON.stringify(r.list.slice(0, 2)), lang: 'tm', subj: 'ОГП' });
  check('Термины: добавлены в «Слова» как термины с предметом', r.ok && r.added === 2 && r.words.filter((w) => w.lang === 'tm' && w.subj === 'ОГП').length === 2);
  const long = 'образование органических веществ из углекислого газа и воды на свету при участии хлорофилла; идёт в хлоропластах листьев растений';
  r = await bot.wordsApi({ act: 'add', text: `Фотосинтез — ${long}`, lang: 'tm', subj: 'Биология' });
  check('Термины: длинное определение (с «;») не режется', r.ok && r.added === 1 && r.words.find((w) => w.w === 'Фотосинтез')?.tr === long);
  r = await bot.wordsApi({ act: 'terms', text: 'Фотосинтез', subj: 'Биология' });
  check('Термины: из окна «Слова» по теме', r.ok && r.list.length >= 2);
  const due = await bot.wordsDue();
  check('Термины: в напоминании о повторе считаются отдельно (язык tm)', due.n >= 3);
  for (const w of (await bot.wordsApi({ act: 'list' })).words) await storage.delete(`word:${w.id}`);
  // память пульта: фото считаются по размеру; удаление конспекта убирает фото
  const mem = await bot.memoryData();
  const mph = mem.parts['🎓 Учёба: конспекты, презентации, тесты']?.['фото конспектов'];
  check('Память: «🎓 Учёба» — отдельная часть, фото считаются по размеру (не как текст)', mph && mph.bytes / mph.n > 50 * 1024 && mph.bytes / mph.n < 70 * 1024);
  await bot.studyApi({ act: 'ndel', id: pn.id });
  check('Учёба: удалил конспект — фото тоже удалены', !(await storage.get(`note:${pn.id}`)) && !(await storage.list({ prefix: 'nimg:' })).size);
  // лимит фото кончился
  await storage.put('aiq', { ...(await storage.get('aiq')), photo: 20 });
  r = await bot.photoAdd(jpg, {});
  r = await studyRun({ act: 'nocr', id: r.note.id });
  check('Фото: лимит на сегодня кончился — понятное сообщение', !r.ok && /закончились/.test(r.msg));
  for (const k of (await storage.list({ prefix: 'note:' })).keys()) await bot.studyDelete('note:', k.slice(5));
  for (const k of [...(await storage.list({ prefix: 'pres:' })).keys(), ...(await storage.list({ prefix: 'quiz:' })).keys()]) await storage.delete(k);
  await storage.delete('aiq'); await storage.delete('book:ogp'); await storage.delete('btx:ogp:2'); await storage.delete('btx:ogp:3');
  // «стр 76 по химии сделай задания» — книга находится по основе слова, ИИ получает страницу (05.12: «говорит, что нет доступа»)
  await storage.put('book:him', { id: 'him', name: 'химия_8.pdf', pages: Array.from({ length: 80 }, (_, i) => `H${i}`), offset: 0, target: { type: 's', id: 'him1', name: 'Химия' } });
  await storage.put('btx:him:76', 'Задание 1. Составьте формулы оксидов. Задание 2. Уравняйте реакцию. '.repeat(3));
  bot.bookTargets = async () => [{ type: 's', id: 'ogp1', name: 'ОГП', aliases: ['огп'] }, { type: 's', id: 'him1', name: 'Химия', aliases: ['химия'] }];
  const ch = await bot.studyApi({ act: 'chat', text: 'стр 76 по химии сделай задания', hist: '[]' });
  check('ИИ: «стр 76 по химии сделай задания» — книга по слову «химии», ИИ получил страницу и просьбу выполнить задания', ch.ok && /Составьте формулы оксидов/.test(seen.at(-1).q)
    && /выполни по порядку/.test(seen.at(-1).q) && /Химия/.test(ch.book));
  const ch2 = await bot.studyApi({ act: 'chat', text: 'стр 76 по физике сделай', hist: '[]' });
  check('ИИ: учебника нет — честно говорит, какие есть, ИИ не зовём', ch2.ok && ch2.free && /Не понял, какой учебник/.test(ch2.text) && /Химия/.test(ch2.text));
  const n0 = seen.length;
  const ch3 = await bot.studyApi({ act: 'chat', text: 'Что такое конституция?', hist: '[]' });
  check('ИИ: «что такое…» — выдержка из Википедии, источник под ответом', ch3.ok && seen.length === n0 + 1 && /ВЫДЕРЖКИ ИЗ ВИКИПЕДИИ/.test(seen.at(-1).q) && ch3.src?.[0]?.t === 'Конституция');
  await bot.studyApi({ act: 'chat', text: 'Помоги составить план сочинения', hist: '[]' });
  check('ИИ: обычная просьба — без Википедии', !/ВЫДЕРЖКИ/.test(seen.at(-1).q));
  await storage.delete('book:him'); await storage.delete('btx:him:76');
  // тест: модель не держит формат — второй запрос построже; совсем непонятно — понятная ошибка
  const aiQ = bot.env.AI;
  let qn = 0;
  bot.env.AI = { run: async () => { qn++; return { response: 'Извини, не могу.' }; } };
  r = await studyRun({ act: 'qmake', text: 'Фотосинтез' });
  check('Тест: ИИ ответил не по формату — спросили ещё раз, потом понятная ошибка', !r.ok && /не по формату/.test(r.msg) && qn >= 2 && r.job.st === 'err');
  bot.env.AI = aiQ;
  bot.bookTargets = tg0;
  bot.http = httpWas;
  bot.env.AI = aiWas;
  // окно: страница и скрипт собираются, скрипт — без шаблонных вставок
  const { STUDY_HTML, STUDY_JS, STUDY_HEADERS } = await import('../src/study_app.js');
  check('Окно «Учёба»: страница со всеми экранами, скрипт со значками, фото разрешены (blob:) и картинки Википедии', /id="presv"/.test(STUDY_HTML) && /id="play"/.test(STUDY_HTML) && !STUDY_JS.includes('__ICONS__')
    && /img-src 'self' data: blob: https:\/\/upload\.wikimedia\.org/.test(STUDY_HEADERS['Content-Security-Policy']));
  check('Окно «Учёба»: работы в фоне (полоска над вкладками, «Открыть»), длина конспекта, своё число слайдов 3–20', /id="jobs"/.test(STUDY_HTML) && /act: 'jobs'/.test(STUDY_JS) && /data-jopen/.test(STUDY_JS)
    && /id="lens"/.test(STUDY_HTML) && /id="cntIn"[^>]*min="3" max="20"/.test(STUDY_HTML) && !/\[6, 8, 10, 12\]/.test(STUDY_JS));
  try { new Function(STUDY_JS); check('Окно «Учёба»: скрипт без ошибок синтаксиса', true); } catch (e) { check(`Окно «Учёба»: скрипт без ошибок синтаксиса (${e.message})`, false); }
  check('Окно «Учёба»: вкладки ИИ · Слова · Конспекты · Презентации · Тесты, смена темы на каждой вкладке, чат', (STUDY_HTML.match(/data-tab="/g) || []).length === 5 && /data-tab="words"/.test(STUDY_HTML)
    && ['notes', 'press', 'tests', 'chat'].every((id) => new RegExp(`id="${id}"[^]*?class="tt ib"`).test(STUDY_HTML)) && /id="chForm"/.test(STUDY_HTML));
  check('Окно «Учёба»: шестерёнка (вид вкладки ИИ), выбор модели в чате, контрольные — 5 и листать', /id="gear"/.test(STUDY_HTML) && /id="mSel"/.test(STUDY_HTML) && /aiLayout/.test(STUDY_JS) && /fitSoon/.test(STUDY_JS)
    && STUDY_HTML.indexOf('id="limCard"') < STUDY_HTML.indexOf('data-act="chat"') && STUDY_HTML.indexOf('data-act="chat"') < STUDY_HTML.indexOf('id="acts"') && STUDY_HTML.indexOf('id="acts"') < STUDY_HTML.indexOf('id="soonCard"'));
  check('Окно «Учёба»: метки СОР/СОЧ — мягкие цвета под обе темы, «Контрольная» короче', /\.t-light \.ex \.k \{/.test(STUDY_HTML) && /Контр\./.test(STUDY_JS));
  check('Окно «Учёба»: ИИ думает — искра и надпись с бликом (карандаша нет), новая кнопка нового чата, «Тесты» — итоги и работа над ошибками без контрольных',
    STUDY_JS.includes('class=\\"th\\"') && /class="th"/.test(STUDY_HTML) && !/scrib|ИИ печатает/.test(STUDY_JS + STUDY_HTML) && /@keyframes shim/.test(STUDY_HTML) && /id="chNew"[^>]*>[^]*?M17\.6 3\.4/.test(STUDY_HTML) && /id="tStats"/.test(STUDY_HTML) && /id="tFix"/.test(STUDY_HTML) && !/id="soon2"/.test(STUDY_HTML));
  const { WORDS_HTML, WORDS_JS } = await import('../src/words_app.js');
  check('Окно «Слова»: аватарка из Telegram (/app/ava), нет фото — буква', /\/app\/ava/.test(WORDS_JS) && /setAva/.test(WORDS_JS));
  {
    // стили окон: 24 (12 дневных + 12 ночных) + «Стандарт», у каждого свои иконки, вкладки и анимация
    const { STYLES, STYLE_CSS, STYLE_META } = await import('../src/styles.js');
    const ids = STYLES.map((x) => x.id);
    check('Стили: 24 штуки — 12 дневных и 12 ночных, имена разные, «Стандарт» — прежний вид', STYLES.length === 24 && STYLES.filter((x) => x.day).length === 12
      && new Set(ids).size === 24 && STYLE_META[0].id === 'std' && STYLE_META.length === 25);
    check('Стили: у каждого — свой набор переменных (фон, карточки, акцент, рамки, шрифт, живой фон), превью не наследует чужое',
      ids.every((id) => new RegExp(`\\[data-sty="${id}"\\] \\{[^}]*--accent:[^}]*--bd:[^}]*--font:[^}]*--deco:[^}]*--tabbg:`).test(STYLE_CSS)) && /\[data-sty="std"\] \{ --font/.test(STYLE_CSS));
    check('Стили: иконки разные — залитые, контур, двухцветные, цветом текста, брутал, свечение (вид числами — превью не путается с окном)', ['line', 'duo', 'mono', 'block', 'glow'].every((k) => STYLE_CSS.includes(`[data-ico="${k}"] { --m:`))
      && /\.th:is\(\[data-k="blob"\], html\[data-thk="blob"\] :not\(\[data-k\]\)\)/.test(STYLE_CSS) && STUDY_JS.includes("querySelectorAll('#tabs .tab')")
      && new Set(STYLES.map((x) => x.ic)).size === 6);
    check('Стили: нижние вкладки по стилю (подложка, полоска, точка, рамка, свечение), неактивные приглушены', ['pill', 'line', 'dot', 'block', 'glow'].every((k) => STYLE_CSS.includes(`:is(html[data-tbs="${k}"] .tabs, .stt[data-tb="${k}"]) .tab.on`))
      && /\.tab:not\(\.on\) \{ --accent: var\(--muted\)/.test(STYLE_CSS) && !/grayscale/.test(STUDY_HTML));
    check('Стили: 12 разных анимаций «ИИ думает»', new Set(STYLES.map((x) => x.k)).size === 12 && [...new Set(STYLES.map((x) => x.k))].every((k) => STYLE_CSS.includes(`[data-thk="${k}"]`) || STYLE_CSS.includes(`[data-thk="${k}"], `)));
    check('Стили: значки окна — из частей, которые красит стиль (вкладки и плитки)', STUDY_JS.includes('class=\\"sb\\"') && /class="sb"/.test(STUDY_HTML) && !/fill="var\(--accent\)"/.test(STUDY_HTML.split('<nav class="tabs')[1].split('</nav>')[0]));
    check('Стили: скругления, шрифт и текст на акценте — от стиля (в обоих окнах)', [STUDY_HTML, WORDS_HTML].every((h) => /border-radius: calc\(20px \* var\(--rk, 1\)\)/.test(h)
      && !/system-ui, sans-serif;/.test(h.split('<style>')[1].split('</style>')[0].replace(/--(font|tf): [^;]*;/g, '')) && /background: var\(--accent\); color: var\(--acct\)/.test(h) && h.includes('[data-sty="aurora"]')));
    check('Стили: выбор — экран «Стиль окна» (шестерёнка и ?tab=style), днём и ночью свой, общий для «Слов»', /id="style"/.test(STUDY_HTML) && /data-sty-open/.test(STUDY_JS) && /tab=\(notes\|press\|tests\|chat\|style\)/.test(STUDY_JS)
      && /styPick\(dark\)/.test(STUDY_JS) && /styPick\(dark\)/.test(WORDS_JS) && /localStorage\.getItem\(dark \? 'snight' : 'sday'\)/.test(STUDY_JS));
    const aiSt = bot.env.AI; bot.env.AI = aiSt || { run: async () => ({ response: '' }) };
    const sm2 = (await bot.settingsMenu()).markup.inline_keyboard.flat();
    bot.env.AI = aiSt;
    const { APP_HTML, APP_JS } = await import('../src/app.js');
    const { THEME_BOOT_JS } = await import('../src/styles.js');
    check('Стили: окна PIN и входа тоже по стилю', APP_HTML.includes('[data-sty="aurora"]') && /styPick\(dark\)/.test(APP_JS) && /background: var\(--accent\); color: var\(--acct\)/.test(APP_HTML));
    check('Переходы без мигания: тема и стиль ставятся на <html> до первой отрисовки (/theme.js первым), скрипты с версией и defer',
      [STUDY_HTML, WORDS_HTML, APP_HTML].every((h) => h.indexOf('/theme.js?v=__V__') < h.indexOf('<style>') && /telegram-web-app\.js" defer/.test(h) && /\.js\?v=__V__" defer><\/script>\s*<\/body>/.test(h) && /<body>/.test(h))
      && /d\.className = dark \? 't-dark' : 't-light'/.test(THEME_BOOT_JS) && /styApply\(d, styPick\(dark\)\)/.test(THEME_BOOT_JS));
    check('Стили: в ⚙️ Настройках — «🎨 Стиль окон» (открывает выбор в окне)', sm2.some((b) => b.text === '🎨 Стиль окон' && /\/study\?tab=style$/.test(b.web_app?.url || '')));
  }
  check('Окно «Слова»: те же нижние вкладки (Слова выбраны), переход в «Учёбу»', /class="tab on" data-tab="words"/.test(WORDS_HTML) && /location\.replace\('\/study'/.test(WORDS_JS));
  try { new Function(WORDS_JS); check('Окно «Слова»: переключатель «Слова | Термины» и скрипт без ошибок', /id="seg"/.test(WORDS_HTML) && /Термины/.test(WORDS_HTML)); } catch (e) { check(`Окно «Слова»: скрипт (${e.message})`, false); }
}

// технические работы — только пока идёт выкладка
{
  await bot.maintOn(); take();
  await bot.handleUpdate(msg('📅 Сегодня')); c = take();
  check('Тех. работы: на сообщение — «🛠 обновляется», сам запрос не выполняется', c.length === 1 && /обновляется/.test(text(c[0])));
  await bot.handleUpdate(msg('🗓 Неделя')); c = take();
  check('Тех. работы: второй раз молчит (одно сообщение на человека)', c.length === 0);
  await bot.handleUpdate(cb('d:2026-11-19')); c = take();
  check('Тех. работы: кнопка — только всплывашка', c.length === 1 && c[0].method === 'answerCallbackQuery' && /обновляется/.test(c[0].payload.text));
  await storage.put('uiRefreshAt', Date.now());
  await bot.setup('https://example.workers.dev', 'sec'); c = take();
  check('Тех. работы: /setup выключает и правит «🛠» на «✅ закончено»', !(await storage.get('maint')) && c.some((x) => x.method === 'editMessageText' && /закончено/.test(x.payload.text)));
  await bot.handleUpdate(msg('📅 Сегодня')); c = take();
  check('Тех. работы: после выкладки бот снова отвечает', c.some((x) => x.method === 'sendRichMessage' && /<table/.test(text(x))));
  await storage.put('maint', { until: Date.now() - 1, told: [] });
  await bot.handleUpdate(msg('📅 Сегодня')); c = take();
  check('Тех. работы: забыли выключить — через 15 минут гаснут сами', !(await storage.get('maint')) && c.some((x) => x.method === 'sendRichMessage'));
}

// один дневник — один человек: чужой дневник не подключится, логин забудется
{
  const st = new MemStorage();
  let forgot = false;
  const ub = new BotLogic({ storage: st, scheduler: () => {}, env: { ...bot.env, OWNER_ID: '58', LITE: '1' }, fetchImpl: bot.http, claim: async () => ({ ok: false }), creds: async (l) => { forgot = l === null; return true; } });
  ub.em.context = async () => ({ personId: '999', name: 'X' });
  ub.withSession = async (f) => f();
  let blocked = false;
  try { await ub.context({ force: true }); } catch (e) { blocked = e.constructor.name === 'AuthBlocked'; }
  c = take();
  check('Чужой дневник: не подключился, логин забыт, человеку объяснили', blocked && forgot && !(await st.get('ctx')) && c.some((x) => /уже подключён/.test(text(x))));
}

console.log(fails ? `\n❌ Ошибок: ${fails}` : '\n✅ Все проверки прошли');
process.exit(fails ? 1 : 0);
