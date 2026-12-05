// Точка входа Cloudflare Worker.
import { DurableObject } from 'cloudflare:workers';
import { BotLogic } from './logic.js';
import { esc } from './render.js';
import { FakeEmaktab } from './sandbox.js';
import { APP_HTML, APP_JS, SEC_HEADERS, checkInitData } from './app.js';
import { WORDS_HTML, WORDS_JS } from './words_app.js';
import { REVIEW_HTML, REVIEW_JS } from '../books/review_app.js';
import { reviewTokenOk } from '../books/review.js';
import { STUDY_HTML, STUDY_JS, STUDY_HEADERS } from './study_app.js';
import { THEME_BOOT_JS } from './styles.js';

async function webhookSecret(env, kind = 'webhook') {
  const data = new TextEncoder().encode(`${kind}:${env.BOT_TOKEN}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

// ---- шифрование логина/пароля пользователей ----
// Ключи — в двух секретах-«ячейках»: CREDS_KEY и CREDS_KEY_2 (значения можно не помнить).
// Бот помнит отпечатки ключей, которыми уже шифровал. Появился в ячейке ключ, которого он ещё не видел, —
// он новый: бот расшифровывает всё текущим ключом и перешифровывает новым. Смена ключа = записать новое
// значение в ту ячейку, которая сейчас НЕ активна (её показывает пульт). Ключ из токена — только для старых записей.
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keyFrom(material) {
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function fingerprint(material) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fp:${material}`));
  return [...new Uint8Array(h)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function slots(env) {
  const out = [];
  for (const name of ['CREDS_KEY', 'CREDS_KEY_2']) if (env[name]) out.push({ name, material: `key:${env[name]}` });
  for (const s of out) s.fp = await fingerprint(s.material);
  return out;
}
// Активная ячейка: та, что указана в CREDS_ACTIVE (её ставит генератор ключа из пульта);
// иначе новый (ещё не виденный) ключ, иначе тот, которым уже шифровали; без ключей — ключ из токена.
async function activeKey(env, history, currentFp) {
  const list = await slots(env);
  if (!list.length) return { name: 'токен бота', material: `creds:${env.BOT_TOKEN}`, fp: await fingerprint(`creds:${env.BOT_TOKEN}`) };
  const pinned = list.find((k) => k.name === env.CREDS_ACTIVE);
  if (pinned) return pinned;
  const fresh = list.filter((k) => !history.includes(k.fp));
  return fresh[0] || list.find((k) => k.fp === currentFp) || list.find((k) => k.fp === history.at(-1)) || list[0];
}
async function encrypt(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(key.material), new TextEncoder().encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(new Uint8Array(ct)), fp: key.fp };
}
async function decrypt(env, box) {
  const list = [...(await slots(env)), { material: `creds:${env.BOT_TOKEN}` }];
  for (const k of list) {
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, await keyFrom(k.material), unb64(box.ct));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch { /* следующий ключ */ }
  }
  return null;
}
async function rememberKey(storage, fp) {
  const h = (await storage.get('keyHist')) || [];
  if (!h.includes(fp)) { h.push(fp); await storage.put('keyHist', h.slice(-20)); }
}

const mainStub = (env) => env.BOT.get(env.BOT.idFromName('main'));
// бот пользователя: старая «сестра» живёт под своим именем, остальные — u:<id>
const userStub = (env, id, rec) => env.BOT.get(env.BOT.idFromName(rec?.doName || `u:${id}`));

// Состояние живёт в Durable Object: «main» — твой бот (и пульт), у каждого пользователя с доступом — свой
// (свой аккаунт eMaktab, свои cookies, своя домашка и сводка).
export class Bot extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.c = ctx;
    this.e = env;
    this.profile = null;
    this.creds = null;
    this.key = null;
    this.build();
    ctx.blockConcurrencyWhile(async () => {
      this.profile = (await ctx.storage.get('profile')) || null;
      await this.loadCreds();
      this.build();
    });
  }

  // Читает зашифрованный логин/пароль; если активный ключ сменился — перешифровывает новым
  async loadCreds() {
    const st = this.c.storage;
    const box = await st.get('creds');
    const hist = (await st.get('keyHist')) || [];
    this.key = await activeKey(this.e, box?.fp ? [...hist, box.fp] : hist, box?.fp);
    if (!box) return null;
    const data = await decrypt(this.e, box);
    if (data) {
      this.creds = data;
      if (box.fp !== this.key.fp) { // появился новый ключ — перешифровать
        if (box.fp) await rememberKey(st, box.fp);
        await st.put('creds', await encrypt(this.key, data));
      }
      await rememberKey(st, this.key.fp);
      return this.key.fp;
    }
    // ключ потерян (сменили токен/ключ без старого) — просим ввести заново
    await st.delete('creds');
    await st.put('credsLost', true);
    return null;
  }

  build() {
    const p = this.profile;
    let env = this.e;
    if (p?.sandbox) {
      // демо-бот для /test: придуманный дневник, сообщения — владельцу
      env = { ...this.e, LITE: '', MODE: 'full', NOSITE: '', SANDBOX: '1', EMAKTAB_LOGIN: 'demo', EMAKTAB_PASSWORD: 'demo' };
      this.logic = new BotLogic({ storage: this.c.storage, env, scheduler: null, ai: (op, m) => mainStub(this.e).aiQuota(op, m) });
      this.logic.em = new FakeEmaktab(this.c.storage);
      return;
    }
    if (p) {
      // старый бот сестры мог получать логин из секретов GitHub
      const legacy = p.legacy || p.mode === undefined; // старый бот сестры: логин из секретов GitHub
      const login = this.creds?.login || (legacy ? this.e.EMAKTAB_LOGIN_SISTER : null);
      const password = this.creds?.password || (legacy ? this.e.EMAKTAB_PASSWORD_SISTER : null);
      const full = p.mode !== 'nosite';
      env = {
        ...this.e, OWNER_ID: p.ownerId, LITE: '1', MODE: full ? 'full' : 'nosite',
        NOSITE: full && ((login && password) || p.cookiesOnly) ? '' : '1', EMAKTAB_LOGIN: login || '', EMAKTAB_PASSWORD: password || '',
        COOKIES_ONLY: p.cookiesOnly && !(login && password) ? '1' : '',
      };
    }
    this.logic = new BotLogic({
      storage: this.c.storage, env, scheduler: (t) => this.c.storage.setAlarm(t),
      sister: p ? null : (id, rec) => userStub(this.e, id, rec),
      creds: p ? (login, password, remember) => this.saveCreds(login, password, remember) : null,
      claim: p ? (pid) => mainStub(this.e).claimDiary(String(p.ownerId), pid) : null,
      wipe: p ? () => this.userWipe() : null,
      ai: p ? (op, m) => mainStub(this.e).aiQuota(op, m) : null,
      sandbox: p ? null : (op, arg) => this.e.BOT.get(this.e.BOT.idFromName('sandbox')).sandbox(op, arg),
      seal: { enc: (o) => encrypt(this.key, o), dec: (b) => decrypt(this.e, b) },
    });
    // работы ИИ из окна «Учёба» идут в фоне — ячейка ждёт их, даже если окно закрыли
    this.logic.bg = (pr) => { try { this.c.waitUntil?.(pr); } catch (e) { /* старый рантайм */ } };
    if (!p) {
      this.logic.dbSize = () => this.c.storage.sql?.databaseSize ?? null;
      this.logic.keyInfo = async () => {
        const hist = (await this.c.storage.get('keyHist')) || [];
        const k = await activeKey(this.e, hist, hist.at(-1));
        await rememberKey(this.c.storage, k.fp);
        const all = await slots(this.e);
        return { active: k.name, fp: k.fp, pinned: !!all.find((x) => x.name === this.e.CREDS_ACTIVE), slots: all.map((x) => ({ name: x.name, fp: x.fp })) };
      };
    }
  }

  // remember = false: пароль не сохраняем вообще — бот входит один раз и живёт на cookies сайта,
  // а когда сайт завершит сессию, попросит войти снова
  async saveCreds(login, password, remember = true) {
    if (login === null) { // забыть логин и пароль (дневник занят другим человеком)
      this.creds = null;
      await this.c.storage.delete('creds');
      this.profile = { ...this.profile, cookiesOnly: false };
      await this.c.storage.put('profile', this.profile);
      this.build();
      return true;
    }
    this.creds = { login, password };
    if (remember) {
      await this.c.storage.put('creds', await encrypt(this.key, this.creds));
      await rememberKey(this.c.storage, this.key.fp);
    } else await this.c.storage.delete('creds');
    this.profile = { ...this.profile, cookiesOnly: !remember };
    await this.c.storage.put('profile', this.profile);
    await this.c.storage.delete('jar');
    await this.c.storage.delete('captcha');
    this.build();
    try {
      await this.logic.relogin({ force: true });
      await this.logic.check({ notify: false }).catch(() => {});
      return true;
    } catch {
      const a = await this.c.storage.get('auth');
      return a?.reason === 'captcha' ? 'сайт просит капчу — картинка в чате' : a?.reason === 'wrong' ? 'неверный логин или пароль' : 'сайт не пустил';
    } finally {
      if (!remember) { this.creds = null; this.build(); } // в памяти тоже не держим
    }
  }

  // ---- основной бот ----
  update(u) { return this.logic.handleUpdate(u); }
  async cron() { await this.logic.countReq('cron'); await this.logic.cron(); await this.logic.fanOut('userCron'); }
  async gradesCron(minute) { await this.logic.countReq('cron'); await this.logic.gradesCron(minute); await this.logic.fanOut('userGradesCron', minute); }
  async setup(origin, secret) { await this.logic.countReq('deploy'); return this.logic.setup(origin, secret); }
  async bookDone(data) { await this.logic.countReq('books'); return this.logic.bookDone(data); }
  maint(on) { return on ? this.logic.maintOn() : this.logic.maintOff(); }
  resetPin() { return this.logic.resetOwnerPin(); }
  aiQuota(op, m) { return this.logic.aiQuotaLocal(op, m); }
  // демо-бот (/test)
  async sandbox(op, arg) {
    if (!this.profile?.sandbox || op === 'reset') {
      if (op === 'reset') await this.c.storage.deleteAll();
      this.profile = { sandbox: true };
      await this.c.storage.put('profile', this.profile);
      this.build();
      if (op === 'reset') return true;
    }
    if (op === 'update') return this.logic.handleUpdate(arg);
    if (op === 'enter') return this.logic.sandboxEnter(arg);
    if (op === 'cleanup') return this.logic.sandboxCleanup();
    if (op === 'clear') return this.logic.sandboxCleanup({ keepKeyboard: true });
    return this.logic.sandboxAction(op);
  }
  // один дневник eMaktab — один человек
  async claimDiary(uid, pid) {
    const ownerPid = String((await this.c.storage.get('ctx'))?.personId || '');
    const map = (await this.c.storage.get('diaries')) || {};
    const users = await this.logic.getUsers();
    const holder = pid === ownerPid ? this.logic.owner : map[pid] && map[pid] !== uid && users[map[pid]] ? map[pid] : null;
    if (holder) {
      const who = users[uid];
      await this.logic.tg.sendRich(this.logic.owner, `🚨 ${esc(who?.name || who?.username || uid)} (<code>${uid}</code>) пытался подключить `
        + `${holder === this.logic.owner ? '<b>твой</b> дневник eMaktab' : `дневник, который уже подключён у ${esc(users[holder]?.name || holder)}`}. Не пустил.`);
      await this.logic.audit(uid, 'пытался подключить чужой дневник');
      return { ok: false };
    }
    for (const [k, v] of Object.entries(map)) if (v === uid && k !== pid) delete map[k];
    map[pid] = uid;
    await this.c.storage.put('diaries', map);
    return { ok: true };
  }
  async diaryRelease(uid) {
    const map = (await this.c.storage.get('diaries')) || {};
    for (const [k, v] of Object.entries(map)) if (v === uid) delete map[k];
    await this.c.storage.put('diaries', map);
  }
  // окно входа: подпись Telegram уже проверена, uid — настоящий
  async app(uid, body) {
    if (body.m === 'words') return this.wordsApp(uid, body);
    if (body.m === 'review') return this.reviewApp(uid, body);
    if (body.m === 'study') return this.studyApp(uid, body);
    await this.logic.countReq('app');
    // не больше 10 запросов из окна за 10 минут с одного аккаунта
    const key = `appRate:${uid}`;
    const r = (await this.c.storage.get(key)) || { n: 0, since: Date.now() };
    if (Date.now() - r.since > 10 * 60 * 1000) { r.n = 0; r.since = Date.now(); }
    r.n++;
    await this.c.storage.put(key, r);
    if (r.n > 10) return { ok: false, msg: 'Слишком много попыток. Подожди 10 минут.', done: true };
    if (body.m === 'pin') return this.logic.appPin(uid, body);
    if (body.m === 'login') {
      const rec = (await this.logic.getUsers())[uid];
      if (!rec || rec.mode === 'nosite' || rec.legacy) return { ok: false, msg: 'Нет доступа.', done: true };
      return userStub(this.e, uid, rec).userApp(body);
    }
    return { ok: false, msg: 'Неизвестное окно.', done: true };
  }
  // окно «Слова»: свой лимит (упражнения шлют ответ на каждое слово), слова — в ячейке того, кто открыл
  async wordsApp(uid, body) {
    const key = `wordsRate:${uid}`;
    const r = (await this.c.storage.get(key)) || { n: 0, since: Date.now() };
    if (Date.now() - r.since > 10 * 60 * 1000) { r.n = 0; r.since = Date.now(); }
    r.n++;
    await this.c.storage.put(key, r);
    if (r.n > 400) return { ok: false, msg: 'Слишком много запросов. Передохни 10 минут.' };
    if (String(uid) === String(this.e.OWNER_ID)) return this.logic.wordsApi(body);
    const rec = (await this.logic.getUsers())[uid];
    if (!rec || ((await this.c.storage.get('blocked')) || {})[uid]) return { ok: false, msg: 'Нет доступа.', done: true };
    return userStub(this.e, uid, rec).userWords(body);
  }
  // окно «Вырезки» (книги): только владелец, свой лимит
  async reviewApp(uid, body) {
    if (String(uid) !== String(this.e.OWNER_ID)) return { ok: false, msg: 'Нет доступа.', done: true };
    const key = 'reviewRate';
    const r = (await this.c.storage.get(key)) || { n: 0, since: Date.now() };
    if (Date.now() - r.since > 10 * 60 * 1000) { r.n = 0; r.since = Date.now(); }
    r.n++;
    await this.c.storage.put(key, r);
    if (r.n > 600) return { ok: false, msg: 'Слишком много запросов. Передохни 10 минут.' };
    return this.logic.reviewApi(body, this.e.BOT_TOKEN);
  }
  reviewAsset(id) { return this.logic.reviewAsset(id); }
  // окно «Учёба»: конспекты, презентации, тесты — в ячейке того, кто открыл. op: api | up (фото) | img (показать фото)
  async studyApp(uid, body, op = 'api', extra) {
    const key = `studyRate:${uid}`;
    const r = (await this.c.storage.get(key)) || { n: 0, since: Date.now() };
    if (Date.now() - r.since > 10 * 60 * 1000) { r.n = 0; r.since = Date.now(); }
    const poll = op === 'api' && body.act === 'jobs'; // «готово ли?» — окно спрашивает часто, в лимит не считаем
    if (!poll) {
      r.n++;
      await this.c.storage.put(key, r);
      if (r.n > 300) return { ok: false, msg: 'Слишком много запросов. Передохни 10 минут.' };
      await this.logic.countReq('app');
    }
    if (String(uid) === String(this.e.OWNER_ID)) return this.studyLocal(body, op, extra);
    const rec = (await this.logic.getUsers())[uid];
    if (!rec || ((await this.c.storage.get('blocked')) || {})[uid]) return { ok: false, msg: 'Нет доступа.', done: true };
    return userStub(this.e, uid, rec).userStudy(body, op, extra);
  }
  studyLocal(body, op, extra) {
    if (op === 'up') return this.logic.photoAdd(extra, body);
    if (op === 'img') return this.logic.photoBytes(body.id);
    return this.logic.studyApi(body);
  }
  // генератор записал новый ключ в Cloudflare: будим всех — они перешифруются
  async keyDone() {
    const ki = await this.logic.keyInfo();
    const users = await this.logic.getUsers();
    let total = 0, moved = 0;
    for (const [id, rec] of Object.entries(users)) {
      const fp = await userStub(this.e, id, rec).userKeyFp().catch(() => null);
      if (fp === null || fp === undefined) continue;
      total++;
      if (fp === ki.fp) moved++;
    }
    await this.logic.audit('github', `ключ паролей сменён: ${ki.active}`);
    await this.logic.tg.send(this.logic.owner, `🔑 Новый ключ паролей записан в Cloudflare (${ki.active}).\n`
      + `Пароли перешифрованы: ${moved} из ${total}.${moved < total ? ' Остальные перешифруются при следующей проверке.' : ''}`);
    return { ok: true, active: ki.active, moved, total };
  }

  // ---- бот пользователя (вызывает основной) ----
  async userSetup(ownerId, mode, name, legacy = false) {
    const had = !!this.profile;
    this.profile = { ...(this.profile || {}), ownerId: String(ownerId), mode, name, legacy: legacy || this.profile?.legacy || false };
    await this.c.storage.put('profile', this.profile);
    this.build();
    const need = mode === 'full' && !this.creds && !this.profile.legacy && !this.profile.cookiesOnly;
    if (!had) return this.logic.userWelcome(need);
    if (need) await this.logic.askCreds();
    return true;
  }
  async userUpdate(u) {
    if (!this.profile) return null;
    if (await this.c.storage.get('credsLost')) {
      await this.c.storage.delete('credsLost');
      await this.logic.tg.send(this.profile.ownerId, '🔑 Ключ шифрования в боте сменился, и сохранённый пароль от eMaktab больше не читается. Введи логин и пароль заново.');
      await this.logic.askCreds();
      return null;
    }
    return this.logic.handleUpdate(u);
  }
  userCron() { return this.profile ? this.logic.cron() : null; }
  userGradesCron(minute) { return this.profile ? this.logic.gradesCron(minute) : null; }
  userPanel(tableMode = null) { return this.profile ? this.logic.profileScreen({ tableMode }) : 'Нет данных.'; }
  async userStatus() { return this.profile ? { ...(await this.logic.statusData()), hasCreds: !!this.creds || !!this.profile.legacy || !!this.profile.cookiesOnly } : null; }
  userExportYears() { return this.profile && !this.logic.nosite ? this.logic.exportYears() : []; }
  userExport(sel, quarter) { return this.profile ? this.logic.exportGrades(sel, quarter) : { error: 'Нет данных.' }; }
  userDump() { return this.profile ? this.logic.rawDump() : null; }
  userRefresh(ownerTables) { return this.profile ? this.logic.refreshUi(ownerTables) : null; }
  userWords(body) { return this.profile ? this.logic.wordsApi(body) : { ok: false, msg: 'Нет доступа.', done: true }; }
  userStudy(body, op, extra) { return this.profile ? this.studyLocal(body, op, extra) : { ok: false, msg: 'Нет доступа.', done: true }; }
  userApp(body) { return this.profile ? this.logic.appLogin(body) : { ok: false, msg: 'Нет доступа.', done: true }; }
  // отпечаток ключа, которым зашифрован пароль (заодно перешифровывает, если ключ сменился); null — пароля нет
  async userKeyFp() {
    if (!this.profile) return null;
    const fp = await this.loadCreds();
    this.build();
    return fp;
  }
  userMemory() { return this.profile ? this.logic.memoryData(this.c.storage.sql?.databaseSize ?? null) : null; }
  async userSettings(patch) {
    const st = await this.logic.settings();
    await this.c.storage.put('settings', { ...st, ...patch });
    return true;
  }
  async userLogout() { await this.c.storage.delete('jar'); await this.c.storage.delete('auth'); return true; }
  userCheck() { return this.profile ? this.logic.check().then(() => true, (e) => String(e.message || e)) : false; }
  // Стереть свои данные в боте, доступ остаётся (как будто только что дали доступ)
  async userWipe() {
    if (!this.profile) return false;
    const p = { ownerId: this.profile.ownerId, mode: this.profile.mode, name: this.profile.name, legacy: this.profile.legacy };
    await this.c.storage.deleteAlarm();
    await this.c.storage.deleteAll();
    this.profile = p;
    this.creds = null;
    await this.c.storage.put('profile', p);
    this.build();
    await mainStub(this.e).diaryRelease(String(p.ownerId)).catch(() => {});
    return true;
  }

  async userRevoke() {
    if (this.profile) await this.logic.tg.send(this.profile.ownerId, '🔒 Доступ к боту закрыт.', { reply_markup: { remove_keyboard: true } }).catch(() => {});
    await this.c.storage.deleteAlarm();
    await this.c.storage.deleteAll();
    this.profile = null;
    this.creds = null;
    this.build();
    return true;
  }

  alarm() { return this.logic.onAlarm(); }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/tg' && request.method === 'POST') {
      if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await webhookSecret(env)) {
        return new Response('forbidden', { status: 403 });
      }
      try {
        await mainStub(env).update(await request.json());
      } catch (e) {
        console.log('update failed', e.stack || e);
      }
      return new Response('ok');
    }
    // GitHub закончил обработку книги
    if (url.pathname === '/books' && request.method === 'POST') {
      if (request.headers.get('X-Books-Secret') !== await webhookSecret(env, 'books')) return new Response('forbidden', { status: 403 });
      return Response.json(await mainStub(env).bookDone(await request.json()));
    }
    // технические работы на время выкладки — только из GitHub (workflow «Деплой бота»)
    if (url.pathname === '/maint' && request.method === 'POST') {
      if (request.headers.get('X-Maint-Secret') !== await webhookSecret(env, 'maint')) return new Response('forbidden', { status: 403 });
      const b = await request.json().catch(() => ({}));
      return Response.json(await mainStub(env).maint(b.on === true));
    }
    // сброс PIN пульта — только из GitHub (workflow «Сброс PIN»)
    if (url.pathname === '/reset-pin' && request.method === 'POST') {
      if (request.headers.get('X-Reset-Secret') !== await webhookSecret(env, 'reset-pin')) return new Response('forbidden', { status: 403 });
      return Response.json(await mainStub(env).resetPin());
    }
    // окна (Telegram Mini App): страницы — с проверкой версии (304, если не менялись),
    // скрипты — по адресу с версией и в кэше телефона (переход ИИ ↔ Слова не ждёт загрузки и не мигает)
    const ver = String(env.GIT_SHA || env.DEPLOYED_AT || 'dev').slice(0, 12);
    const page = (html, headers) => {
      const etag = `"${ver}"`;
      const h = { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag };
      if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers: h });
      return new Response(html.replaceAll('__V__', ver), { headers: h });
    };
    const script = (js) => new Response(js, { headers: { ...SEC_HEADERS, 'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': url.searchParams.get('v') === ver ? 'public, max-age=31536000, immutable' : 'no-cache' } });
    if (url.pathname === '/app' && request.method === 'GET') return page(APP_HTML, SEC_HEADERS);
    if (url.pathname === '/words' && request.method === 'GET') return page(WORDS_HTML, SEC_HEADERS);
    if (url.pathname === '/words.js' && request.method === 'GET') return script(WORDS_JS);
    if (url.pathname === '/theme.js' && request.method === 'GET') return script(THEME_BOOT_JS);
    // окно «Вырезки» (книги): страница, картинки вырезок и страниц, PDF книги
    if (url.pathname === '/review' && request.method === 'GET') {
      return new Response(REVIEW_HTML, { headers: { ...SEC_HEADERS, 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (url.pathname === '/review.js' && request.method === 'GET') {
      return new Response(REVIEW_JS, { headers: { ...SEC_HEADERS, 'Content-Type': 'application/javascript; charset=utf-8' } });
    }
    if ((url.pathname === '/review/img' || url.pathname === '/review/pdf') && request.method === 'GET') {
      if (!await reviewTokenOk(env.BOT_TOKEN, url.searchParams.get('t'))) return new Response('forbidden', { status: 403 });
      if (url.pathname === '/review/img') {
        const fid = url.searchParams.get('f') || '';
        if (!/^[\w-]{10,200}$/.test(fid)) return new Response('bad', { status: 400 });
        const api = env.TG_API || 'https://api.telegram.org';
        const f = await fetch(`${api}/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fid)}`).then((x) => x.json()).catch(() => null);
        if (!f?.ok || !f.result?.file_path) return new Response('нет картинки', { status: 404 });
        const res = await fetch(`${api}/file/bot${env.BOT_TOKEN}/${f.result.file_path}`);
        if (!res.ok) return new Response('нет картинки', { status: 404 });
        return new Response(res.body, { headers: { ...SEC_HEADERS, 'Cache-Control': 'private, max-age=86400', 'Content-Type': 'image/jpeg' } });
      }
      const a = await mainStub(env).reviewAsset(String(url.searchParams.get('b') || '').slice(0, 40));
      if (!a) return new Response('нет файла', { status: 404 });
      // GitHub отвечает переходом на подписанную ссылку — по ней идём уже без ключа
      let res = await fetch(`${env.GH_API || 'https://api.github.com'}/repos/${env.GH_REPO}/releases/assets/${a.asset}`, {
        headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/octet-stream', 'User-Agent': 'emaktab-bot' }, redirect: 'manual',
      });
      const loc = res.status >= 300 && res.status < 400 && res.headers.get('Location');
      if (loc) res = await fetch(loc, { headers: { 'User-Agent': 'emaktab-bot' } });
      if (!res.ok) return new Response('нет файла', { status: 404 });
      return new Response(res.body, { headers: { ...SEC_HEADERS, 'Cache-Control': 'private, no-store', 'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="book.pdf"; filename*=UTF-8''${encodeURIComponent(a.name)}` } });
    }
    if (url.pathname === '/study' && request.method === 'GET') return page(STUDY_HTML, STUDY_HEADERS);
    if (url.pathname === '/study.js' && request.method === 'GET') return script(STUDY_JS);
    // окно «Учёба»: фото тетради (тело — сам JPEG, подпись Telegram — в заголовке) и показ фото
    // аватарка для окон: фото профиля Telegram (ссылка на файл содержит токен бота — отдаём сами байты)
    if (url.pathname === '/app/ava' && request.method === 'POST') {
      const who = await checkInitData(request.headers.get('X-Init-Data') || '', env.BOT_TOKEN, 12 * 3600);
      if (!who || who.expired) return new Response('нет', { status: 403, headers: SEC_HEADERS });
      const api = env.TG_API || 'https://api.telegram.org';
      const ph = await fetch(`${api}/bot${env.BOT_TOKEN}/getUserProfilePhotos?user_id=${encodeURIComponent(who.uid)}&limit=1`).then((x) => x.json()).catch(() => null);
      const sizes = ph?.ok && ph.result?.photos?.[0];
      if (!sizes?.length) return new Response('нет фото', { status: 404, headers: SEC_HEADERS });
      const pick = sizes.find((x) => x.width >= 160) || sizes.at(-1);
      const f = await fetch(`${api}/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(pick.file_id)}`).then((x) => x.json()).catch(() => null);
      if (!f?.ok || !f.result?.file_path) return new Response('нет фото', { status: 404, headers: SEC_HEADERS });
      const res = await fetch(`${api}/file/bot${env.BOT_TOKEN}/${f.result.file_path}`);
      if (!res.ok) return new Response('нет фото', { status: 404, headers: SEC_HEADERS });
      return new Response(res.body, { headers: { ...SEC_HEADERS, 'Content-Type': 'image/jpeg' } });
    }
    if ((url.pathname === '/app/up' || url.pathname === '/app/img') && request.method === 'POST') {
      const json = (o, status = 200) => Response.json(o, { status, headers: SEC_HEADERS });
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ ok: false, msg: 'Запрещено.' }, 403);
      const who = await checkInitData(request.headers.get('X-Init-Data') || '', env.BOT_TOKEN, 12 * 3600);
      if (!who) return json({ ok: false, msg: 'Открой окно из Telegram — через кнопку в боте.', done: true }, 403);
      if (who.expired) return json({ ok: false, msg: 'Окно открыто слишком давно. Закрой его и открой снова.', done: true });
      try {
        if (url.pathname === '/app/img') {
          const img = await mainStub(env).studyApp(who.uid, { id: String(url.searchParams.get('id') || '').slice(0, 20) }, 'img');
          if (!img?.bytes) return new Response('нет', { status: 404, headers: SEC_HEADERS });
          return new Response(img.bytes, { headers: { ...SEC_HEADERS, 'Content-Type': img.mime || 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
        }
        const len = Number(request.headers.get('Content-Length') || 0);
        if (len > 1600 * 1024) return json({ ok: false, msg: 'Фото слишком большое.' }, 413);
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.length > 1600 * 1024) return json({ ok: false, msg: 'Фото слишком большое.' }, 413);
        const meta = { note: String(url.searchParams.get('note') || '').slice(0, 20), title: String(url.searchParams.get('title') || '').slice(0, 100), subj: String(url.searchParams.get('subj') || '').slice(0, 40) };
        return json(await mainStub(env).studyApp(who.uid, meta, 'up', bytes));
      } catch (e) {
        console.log('study file failed', e.stack || e);
        return json({ ok: false, msg: 'Ошибка бота, попробуй ещё раз.' }, 500);
      }
    }
    if (url.pathname === '/app.js' && request.method === 'GET') return script(APP_JS);
    if (url.pathname === '/app/api' && request.method === 'POST') {
      const json = (o, status = 200) => Response.json(o, { status, headers: SEC_HEADERS });
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return json({ ok: false, msg: 'Запрещено.' }, 403);
      const raw = await request.text();
      if (raw.length > 16384) return json({ ok: false, msg: 'Слишком большой запрос.' }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ ok: false, msg: 'Плохой запрос.' }, 400); }
      const words = body?.m === 'words', review = body?.m === 'review', study = body?.m === 'study';
      if (!words && !study && raw.length > 8192) return json({ ok: false, msg: 'Слишком большой запрос.' }, 413);
      // окна «Слова», «Вырезки» и «Учёба» бывают открыты долго — подпись Telegram годится 12 часов; вход и PIN — 10 минут
      const who = await checkInitData(body?.initData, env.BOT_TOKEN, words || review || study ? 12 * 3600 : 600);
      if (!who) return json({ ok: false, msg: 'Открой окно из Telegram — через кнопку в боте.', done: true }, 403);
      if (who.expired) return json({ ok: false, msg: 'Окно открыто слишком давно. Закрой его и нажми кнопку в боте снова.', done: true });
      const clean = {
        m: String(body.m || ''), nonce: String(body.n || '').slice(0, 64), pin: String(body.pin || '').slice(0, 12), pin2: String(body.pin2 || '').slice(0, 12),
        login: String(body.login || '').slice(0, 100), password: String(body.password || '').slice(0, 100), remember: body.remember !== false,
        ...(words ? { act: String(body.act || '').slice(0, 10), text: String(body.text || '').slice(0, 12000), id: Array.isArray(body.id) ? body.id.slice(0, 8).map((x) => String(x).slice(0, 20)) : String(body.id || '').slice(0, 20), ok: body.ok === true,
          w: String(body.w || '').slice(0, 80), tr: String(body.tr || '').slice(0, 300), lang: String(body.lang || '').slice(0, 5), subj: String(body.subj || '').slice(0, 40) } : {}),
        ...(review ? { act: String(body.act || '').slice(0, 10), b: String(body.b || '').slice(0, 40), key: String(body.key || '').slice(0, 60), fd: String(body.fd || '').slice(0, 10),
          t: String(body.t || '').slice(0, 2), p: Number(body.p) || 0, x: Number(body.x) || 0, y: Number(body.y) || 0, name: body.name === undefined ? undefined : String(body.name).slice(0, 40),
          keys: Array.isArray(body.keys) ? body.keys.slice(0, 200).map((k) => String(k).slice(0, 60)) : undefined,
          note: body.note === undefined ? undefined : String(body.note).slice(0, 1000), color: String(body.color || '').slice(0, 10), on: !!body.on } : {}),
        ...(study ? { act: String(body.act || '').slice(0, 10), text: String(body.text || '').slice(0, 1500), id: String(body.id || '').slice(0, 20), hist: String(body.hist || '').slice(0, 12000), list: String(body.list || '').slice(0, 3000),
          bookId: String(body.bookId || '').slice(0, 40), noteId: String(body.noteId || '').slice(0, 20), exam: String(body.exam || '').slice(0, 80),
          subj: String(body.subj || '').slice(0, 40), title: String(body.title || '').slice(0, 100), n: Number(body.n) || 0, score: Number(body.score) || 0,
          len: String(body.len || '').slice(0, 6) } : {}),
      };
      try {
        return json(await mainStub(env).app(who.uid, clean));
      } catch (e) {
        console.log('app failed', e.stack || e);
        return json({ ok: false, msg: 'Ошибка бота, попробуй ещё раз.' }, 500);
      }
    }
    // генератор ключа паролей (GitHub) закончил — перешифровать всех
    if (url.pathname === '/key-done' && request.method === 'POST') {
      if (request.headers.get('X-Key-Secret') !== await webhookSecret(env, 'key-done')) return new Response('forbidden', { status: 403 });
      return Response.json(await mainStub(env).keyDone());
    }
    if (url.pathname === '/setup') {
      const result = await mainStub(env).setup(url.origin, await webhookSecret(env));
      return Response.json(result);
    }
    return new Response('emaktab bot работает');
  },

  async scheduled(event, env, ctx) {
    const s = mainStub(env);
    if (event.cron.startsWith('*/')) ctx.waitUntil(s.gradesCron(new Date(event.scheduledTime).getUTCMinutes()));
    else ctx.waitUntil(s.cron());
  },
};
