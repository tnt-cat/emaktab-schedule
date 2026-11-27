// Клиент eMaktab: вход по логину и паролю, cookies, запросы к внутреннему API сайта.
import { isoFromUnix } from './time.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

export class NeedLogin extends Error {}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e) => ENTITIES[e]);

function setCookieLines(res) {
  if (typeof res.headers.getSetCookie === 'function') return res.headers.getSetCookie();
  if (typeof res.headers.getAll === 'function') return res.headers.getAll('Set-Cookie');
  const one = res.headers.get('set-cookie');
  return one ? [one] : [];
}

// Достаёт JSON-объект из текста, начиная с символа «{».
export function extractJsonObject(text, start) {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error('JSON не закрыт');
}

// Что сайт написал на странице входа (для диагностики): текст ошибки, адрес, код ответа.
function loginDetail(r, html) {
  const u = new URL(r.url);
  const msgs = [];
  const re = /<([a-z]+)[^>]*class="[^"]*(?:error|message|alert|validation|warning)[^"]*"[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of html.matchAll(re)) {
    const t = decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (t && !msgs.includes(t)) msgs.push(t);
  }
  return { status: r.res.status, path: u.pathname + (u.search.length > 60 ? u.search.slice(0, 60) + '…' : u.search), text: msgs.join(' | ').slice(0, 300) };
}

export class Emaktab {
  constructor({ storage, login, password, loginUrl, site, fetchImpl }) {
    this.storage = storage;
    this.login = login;
    this.password = password;
    this.loginUrl = loginUrl || 'https://login.emaktab.uz/';
    this.site = site || 'https://emaktab.uz';
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.jar = null;
  }

  // ---------- cookies ----------
  async loadJar() {
    if (!this.jar) this.jar = (await this.storage.get('jar')) || [];
  }
  async saveJar() {
    await this.storage.put('jar', this.jar);
  }
  async clearJar() {
    this.jar = [];
    await this.storage.delete('jar');
  }
  cookieHeader(url) {
    const u = new URL(url);
    const now = Date.now();
    this.jar = this.jar.filter((c) => !c.exp || c.exp > now);
    return this.jar
      .filter((c) => (c.hostOnly ? u.hostname === c.host
        : u.hostname === c.host || u.hostname.endsWith('.' + c.host)))
      .filter((c) => u.pathname.startsWith(c.path || '/'))
      .map((c) => `${c.name}=${c.value}`).join('; ');
  }
  addCookies(url, res) {
    const u = new URL(url);
    for (const line of setCookieLines(res)) {
      const [nv, ...attrs] = line.split(';');
      const eq = nv.indexOf('=');
      if (eq < 1) continue;
      const c = { name: nv.slice(0, eq).trim(), value: nv.slice(eq + 1).trim(), host: u.hostname, hostOnly: true, path: '/' };
      let exp = null;
      for (const a of attrs) {
        const [k, ...v] = a.trim().split('=');
        const key = k.toLowerCase(), val = v.join('=').trim();
        if (key === 'domain' && val) { c.host = val.replace(/^\./, '').toLowerCase(); c.hostOnly = false; }
        else if (key === 'path' && val) c.path = val;
        else if (key === 'max-age') exp = Date.now() + Number(val) * 1000;
        else if (key === 'expires' && exp === null) { const t = Date.parse(val); if (!isNaN(t)) exp = t; }
      }
      this.jar = this.jar.filter((x) => !(x.name === c.name && x.host === c.host && x.path === c.path));
      if (exp !== null && exp <= Date.now()) continue;
      if (exp !== null) c.exp = exp;
      this.jar.push(c);
    }
  }

  // ---------- запросы ----------
  async request(url, { method = 'GET', body, headers = {} } = {}) {
    await this.loadJar();
    let cur = url, m = method, b = body;
    for (let i = 0; i < 10; i++) {
      const h = { 'User-Agent': UA, 'Accept-Language': 'ru-RU,ru;q=0.9', ...headers };
      if (m === 'GET') delete h['Content-Type'];
      const ck = this.cookieHeader(cur);
      if (ck) h.Cookie = ck;
      const res = await this.fetch(cur, { method: m, headers: h, body: b, redirect: 'manual' });
      this.addCookies(cur, res);
      if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.get('location')) {
        cur = new URL(res.headers.get('location'), cur).toString();
        if (res.status !== 307 && res.status !== 308) { m = 'GET'; b = undefined; }
        continue;
      }
      return { res, url: cur };
    }
    throw new Error('eMaktab: слишком много перенаправлений');
  }

  isLoginUrl(url) {
    return new URL(url).hostname === new URL(this.loginUrl).hostname;
  }

  // Возвращает { ok, reason }: reason = 'captcha' | 'wrong' | null
  // Поля формы входа со страницы.
  parseForm(html) {
    const form = {};
    for (const tag of html.match(/<input[^>]*>/g) || []) {
      if (/type="submit"/i.test(tag)) continue;
      const name = tag.match(/name="([^"]*)"/);
      if (!name) continue;
      const val = tag.match(/value="([^"]*)"/);
      form[decode(name[1])] = val ? decode(val[1]) : '';
    }
    return form;
  }

  // Капча со страницы: id и адрес картинки (картинку отдаём человеку, он вводит цифры).
  // Сервер отдаёт страницу без картинки: id капчи придумывает скрипт на странице
  // (адрес = imagePart + id). Делаем так же сами.
  captchaFrom(html, form) {
    const img = html.match(/<img[^>]*class="captcha__image"[^>]*src="([^"]+)"/i) || html.match(/<img[^>]*src="([^"]+)"[^>]*class="captcha__image"/i);
    const f = { ...form };
    let image;
    if (img && f['Captcha.Id']) image = decode(img[1]);
    else {
      const part = html.match(/imagePart\\x22\\x3a\\x22(.*?)\\x22/i);
      const base = part ? part[1].replace(/\\x([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
        : `${new URL(this.loginUrl).origin}/captcha/true/`;
      f['Captcha.Id'] = f['Captcha.Id'] || crypto.randomUUID();
      image = base + f['Captcha.Id'];
    }
    return { form: f, image: new URL(image, this.loginUrl).toString(), html };
  }

  // Отправка формы входа. Возвращает { ok, reason, detail, captcha }.
  async submitLogin(form, captchaAnswer = null) {
    const f = { ...form, login: this.login, password: this.password };
    if (captchaAnswer !== null) f['Captcha.Input'] = captchaAnswer;
    const r = await this.request(this.loginUrl, {
      method: 'POST',
      body: new URLSearchParams(f).toString(),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: new URL(this.loginUrl).origin,
        Referer: this.loginUrl,
      },
    });
    const text = await r.res.text();
    if (this.isLoginUrl(r.url)) {
      const next = this.parseForm(text);
      const captcha = /name="exceededAttempts"[^>]*value="True"/i.test(text) || /isWrongCaptcha\\x22\\x3atrue/.test(text);
      await this.saveJar(); // cookies нужны, чтобы потом отправить ответ на капчу
      return { ok: false, reason: captcha ? 'captcha' : 'wrong', detail: loginDetail(r, text), captcha: captcha ? this.captchaFrom(text, next) : null };
    }
    await this.saveJar();
    return { ok: true, reason: null };
  }

  // Вход без пароля: открываем сайт с сохранёнными cookies. Если сайт помнит нас
  // (как кнопка «продолжить» в браузере) — он сам перекинет обратно уже с новой сессией.
  async softLogin() {
    await this.loadJar();
    if (!this.jar.length) return false;
    const { res, url } = await this.request(`${this.site}/marks`);
    const html = await res.text().catch(() => '');
    if (res.status === 200 && !this.isLoginUrl(url) && html.includes('"context":{')) {
      await this.saveJar();
      return true;
    }
    return false;
  }

  async doLogin() {
    await this.clearJar();
    const { res } = await this.request(this.loginUrl);
    const html = await res.text();
    const form = this.parseForm(html);
    if (!('login' in form) || !('password' in form)) return { ok: false, reason: 'form' };
    if ((form.exceededAttempts || '').toLowerCase() === 'true') {
      await this.saveJar();
      return { ok: false, reason: 'captcha', captcha: this.captchaFrom(html, form) };
    }
    return this.submitLogin(form);
  }

  // Картинка капчи (с теми же cookies, что и форма).
  async captchaImage(url) {
    const { res } = await this.request(url);
    if (res.status !== 200) throw new Error(`картинка капчи: код ${res.status}`);
    const b = new Uint8Array(await res.arrayBuffer());
    if (!b.length) throw new Error('картинка капчи пустая');
    return b;
  }

  // JSON из внутреннего API. Без входа — бросает NeedLogin.
  async api(path, params = {}) {
    const q = new URLSearchParams({ ...params, timestamp: String(Date.now()) });
    const { res, url } = await this.request(`${this.site}${path}?${q}`, {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', Referer: `${this.site}/marks` },
    });
    const ct = res.headers.get('content-type') || '';
    if (res.status === 200 && ct.includes('json') && !this.isLoginUrl(url)) {
      const data = await res.json();
      await this.saveJar();
      return data;
    }
    await res.text().catch(() => {});
    if ([401, 403].includes(res.status) || this.isLoginUrl(url) || ct.includes('html')) throw new NeedLogin();
    throw new Error(`eMaktab ответил ${res.status}`);
  }

  // Профиль, ID и четверти со страницы дневника.
  async context() {
    const { res, url } = await this.request(`${this.site}/marks`);
    const html = await res.text();
    if (this.isLoginUrl(url)) throw new NeedLogin();
    const i = html.indexOf('"context":{');
    if (i < 0) throw new NeedLogin();
    const ctx = extractJsonObject(html, i + '"context":'.length);
    const m = ctx.schoolMemberships[0];
    const group = m.groups[0];
    const hist = (m.groupHistory || []).find((g) => g.id === group.groupId) || {};
    await this.saveJar();
    return {
      personId: m.personId,
      schoolId: m.schoolId,
      groupId: group.groupId,
      name: `${m.firstName} ${m.lastName}`,
      school: m.schoolName,
      className: group.groupName,
      studyYear: m.studyYear,
      periods: (hist.periods || []).map((p) => ({ id: p.id, name: p.name, number: p.number, isDefault: p.isDefault })),
      holidays: (m.holidays || []).map((h) => isoFromUnix(+h)),
      years: allYears(ctx, m, group, hist),
    };
  }

  // Сырой контекст со страницы дневника (для выгрузки и разбора)
  async rawContext() {
    const { res, url } = await this.request(`${this.site}/marks`);
    const html = await res.text();
    if (this.isLoginUrl(url)) throw new NeedLogin();
    const i = html.indexOf('"context":{');
    if (i < 0) throw new NeedLogin();
    return extractJsonObject(html, i + '"context":'.length);
  }
}

// Все учебные годы, которые знает сайт (история классов во всех школах): для выгрузки оценок
function allYears(ctx, cur, curGroup, curHist) {
  const out = [];
  const seen = new Set();
  for (const m of ctx.schoolMemberships || []) {
    for (const g of m.groupHistory || []) {
      const gid = g.id ?? g.groupId;
      if (gid == null || seen.has(`${m.schoolId}:${gid}`) || !(g.periods || []).length) continue;
      seen.add(`${m.schoolId}:${gid}`);
      const name = g.name || g.groupName || g.title || (String(gid) === String(curGroup.groupId) ? curGroup.groupName : '');
      const yearNum = Number(g.studyYear ?? g.year ?? g.academicYear ?? (String(gid) === String(curGroup.groupId) ? cur.studyYear : NaN));
      out.push({
        schoolId: m.schoolId, personId: m.personId, school: m.schoolName || '', groupId: gid, name: name || '', year: Number.isFinite(yearNum) ? yearNum : null,
        current: String(gid) === String(curGroup.groupId) && m.schoolId === cur.schoolId,
        periods: g.periods.map((p) => ({ id: p.id, name: p.name, number: p.number })),
      });
    }
  }
  if (!out.some((y) => y.current)) {
    out.push({ schoolId: cur.schoolId, personId: cur.personId, school: cur.schoolName || '', groupId: curGroup.groupId, name: curGroup.groupName, year: cur.studyYear, current: true,
      periods: (curHist.periods || []).map((p) => ({ id: p.id, name: p.name, number: p.number })) });
  }
  // новые сверху: по году, иначе по номеру класса
  return out.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || (parseInt(b.name, 10) || 0) - (parseInt(a.name, 10) || 0));
}

// Предметы, которых в боте нет совсем: ни в расписании, ни в оценках, ни в таблицах (владелец: «Факультатив удалить везде»)
export const isHiddenSubject = (name) => /факультатив/i.test(String(name || ''));
export const dropHiddenDays = (days) => Object.fromEntries(Object.entries(days || {})
  .map(([iso, d]) => [iso, d?.lessons ? { ...d, lessons: d.lessons.filter((l) => !isHiddenSubject(l.subj)) } : d]));

// Ответ /api/v2/marks/diary → { 'YYYY-MM-DD': { lessons: [...], sor } }
export function compactDiary(json) {
  const hm = (h, m) => `${String(h ?? '').padStart(2, '0')}:${m ?? '00'}`;
  const out = {};
  for (const d of json.days || []) {
    out[isoFromUnix(+d.date)] = {
      sor: (d.sorSochs || []).length,
      lessons: (d.lessons || []).filter((l) => !isHiddenSubject(l.subject?.name)).map((l) => ({
        id: String(l.id || ''),
        n: l.number,
        subj: l.subject?.name || '?',
        subjId: l.subject?.id || '',
        start: hm(l.hours?.startHour, l.hours?.startMinute),
        end: hm(l.hours?.endHour, l.hours?.endMinute),
        canceled: !!l.isCanceled,
        theme: l.theme || '',
        hw: (l.homework?.text || '').trim(),
        hwDone: !!l.homework?.isCompleted,
        marks: (l.workMarks || []).flatMap((w) => (w.marks || []).map((mk) => ({
          id: String(mk.id || ''), v: mk.value, work: w.workName, at: mk.createdDate || null,
        }))),
      })).sort((a, b) => a.n - b.n),
    };
  }
  return out;
}

// Ответ /api/v2/marks/school/.../person/... → данные четверти для профиля и оценок.
// Начальная школа (1–4 класс): пятибалльные оценки с плюсами и минусами и двойные «4/5+».
// Как считает сайт (сверено по дневнику): плюс и минус на среднюю не влияют, двойная оценка — это две оценки.
export const isPrimary = (className) => { const g = parseInt(String(className || ''), 10); return g >= 1 && g <= 4; };
export function parseMark5(raw) {
  const label = String(raw ?? '').replace(/\s+/g, '').replace(/[−–]/g, '-');
  const parts = label.split('/').map((p) => p.match(/^([1-5])([+-]?)$/));
  if (!label || parts.some((p) => !p)) return null;
  return { label, parts: parts.map((p) => Number(p[1])) };
}

export function compactQuarter(json, { five = false } = {}) {
  json = { ...(json || {}), subjects: (json?.subjects || []).filter((s) => !isHiddenSubject(s.name)) };
  if (five) return compactQuarter5(json);
  const subjects = (json.subjects || []).map((s) => {
    const marks = [];
    for (const w of s.works || []) {
      for (const mk of w.marks || []) {
        const test = mk.type === 'VariableUpperBoundary' || !!w.maxMarkValue;
        const v = Number(String(mk.score ?? mk.value).replace(',', '.'));
        if (Number.isNaN(v)) continue;
        marks.push({
          id: String(mk.id || ''), v, test, max: test ? Number(w.maxMarkValue) || null : 10,
          work: w.name || '', date: w.date ? isoFromUnix(+w.date) : null,
        });
      }
    }
    const simple = marks.filter((m) => !m.test).map((m) => m.v);
    const testSum = marks.filter((m) => m.test).reduce((a, m) => a + m.v, 0);
    const avg = simple.length ? simple.reduce((a, b) => a + b, 0) / simple.length : null;
    const score = Math.round((simple.length >= 4 ? avg : 0) + testSum);
    const log = s.lessonLogEntries || [];
    const rec = s.recommendedMarks || {};
    const site = Number(rec.finalRecommendedMarkScore?.value);
    return {
      id: String(s.id),
      name: s.name,
      half: rec.finalRecommendedMarkJournalValue === '<100', // предмет оценивается за полугодие
      mark5: rec.finalRecommendedMark ?? null,
      finalMark: s.finalWorks?.[0]?.marks?.[0]?.value ?? null,
      absences: log.map((e) => ({ v: e.value, date: e.date ? isoFromUnix(+e.date) : null })),
      siteScore: Number.isFinite(site) ? site : null,
      marks,
      simpleCount: simple.length,
      avg,
      testSum,
      score,
      ill: log.filter((e) => e.value === 'Б').length,
      reason: log.filter((e) => e.value === 'П').length,
      other: log.filter((e) => e.value !== 'Б' && e.value !== 'П').length,
      late: s.countBeingLate || 0,
    };
  });
  return {
    periodId: String(json.periodId || ''),
    start: json.dateStart ? isoFromUnix(+json.dateStart) : null,
    finish: json.dateFinish ? isoFromUnix(+json.dateFinish) : null,
    subjects,
  };
}

function compactQuarter5(json) {
  const subjects = (json.subjects || []).map((s) => {
    const marks = [];
    for (const w of s.works || []) {
      for (const mk of w.marks || []) {
        const p = parseMark5(mk.value ?? mk.score);
        if (!p) continue;
        marks.push({
          id: String(mk.id || ''), v: p.parts.reduce((a, b) => a + b, 0) / p.parts.length, parts: p.parts, label: p.label,
          five: true, test: false, max: 5, work: w.name || '', date: w.date ? isoFromUnix(+w.date) : null,
        });
      }
    }
    const all = marks.flatMap((m) => m.parts);
    const avg = all.length ? all.reduce((a, b) => a + b, 0) / all.length : null;
    const log = s.lessonLogEntries || [];
    const fin = s.finalWorks?.[0]?.marks?.[0]?.value ?? s.recommendedMarks?.finalRecommendedMark ?? null;
    return {
      id: String(s.id), name: s.name, half: false, five: true,
      mark5: null, finalMark: fin == null || fin === '' ? null : String(fin),
      absences: log.map((e) => ({ v: e.value, date: e.date ? isoFromUnix(+e.date) : null })),
      siteScore: null, marks, simpleCount: all.length, avg, testSum: 0, score: null,
      ill: log.filter((e) => e.value === 'Б').length,
      reason: log.filter((e) => e.value === 'П').length,
      other: log.filter((e) => e.value !== 'Б' && e.value !== 'П').length,
      late: s.countBeingLate || 0,
    };
  });
  return {
    five: true,
    periodId: String(json.periodId || ''),
    start: json.dateStart ? isoFromUnix(+json.dateStart) : null,
    finish: json.dateFinish ? isoFromUnix(+json.dateFinish) : null,
    subjects,
  };
}
