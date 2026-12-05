// ИИ на Cloudflare Workers AI. Отвечает ТОЛЬКО когда его позвали (владелец: «сделай включение ИИ, а не просто ответ
// на любой вопрос»): «💬 Чат с ИИ» (кнопка), «вопрос: …» / «ии …», «кратко п24 рус», ответ свайпом на сообщение ИИ.
// Чат помнит последние 6 вопросов и ответов. Если в вопросе есть тема учебника («11 тему по огп») — ИИ получает её текст.
// Лимит общий на всех пользователей бота и сбрасывается в 00:00 UTC (как и бесплатные «нейроны» Cloudflare).
import { esc, subjName } from './render.js';
import { todayISO, addDays, shortHuman } from './time.js';
import { parseBookText, qCode, qDecode, prettyName } from '../books/books.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

export const AI_MODELS = {
  // Qwen 3.8 дороже прежней Qwen 3 (её Cloudflare отключил 20.11.2026): бесплатных «нейронов» хватает примерно на 40 ответов.
  // Размышления выключаем — иначе они съедают лимит; если модель не поймёт параметр, спрашиваем без него.
  fast: { id: '@cf/qwen/qwen3.8-27b', name: 'Быстрая', limit: 40, extra: { chat_template_kwargs: { enable_thinking: false } } },
  smart: { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'Умная', limit: 20 },
};
// Сильная модель для больших работ (конспект, презентация, тест) — владелец, 05.12: «всё, что генерирует ИИ,
// неочень… либо модель помощнее». Свой дневной лимит (общий на всех): одна большая работа «весит» как несколько ответов.
// Не ответила — работу делает «Умная» (тогда списывается и из её лимита нет — только из этого).
export const GEN_MODEL = '@cf/openai/gpt-oss-120b';
export const GEN_LIMIT = 10;
// ответ Workers AI в любом из форматов (обычный, как у OpenAI, Responses API у gpt-oss)
export function aiText(r) {
  let t = r?.response ?? r?.choices?.[0]?.message?.content ?? r?.result?.response;
  if (t == null && Array.isArray(r?.output)) {
    t = r.output.filter((o) => o?.type === 'message').flatMap((o) => o.content || []).filter((c) => c?.type === 'output_text' || typeof c?.text === 'string').map((c) => c.text).join('');
  }
  if (t == null && typeof r?.output_text === 'string') t = r.output_text;
  if (t == null) t = '';
  if (typeof t !== 'string') t = JSON.stringify(t);
  return t.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?<\/think>/, '').trim();
}
// распознавание фото тетради (окно «Учёба»): своя модель с картинками и свой дневной лимит (общий на всех)
export const PHOTO_LIMIT = 20;
const LIMITS = { photo: PHOTO_LIMIT, gen: GEN_LIMIT };
// «сделай домашку по русскому» → «русский»: предмет из дательного падежа в обычную форму
export function nomSubj(t) {
  return String(t).trim().toLowerCase().split(/\s+/).map((w) => w
    .replace(/ому$/, 'ий').replace(/ей$/, 'ая')
    .replace(/([кртнлм])е$/, '$1а').replace(/ии$/, 'ия')).join(' ');
}
// «ии сделай домашку по русскому», «реши дз по алгебре», «домашку по физике сделай» → предмет
export function parseHwAi(text) {
  const t = String(text || '').trim().replace(/^(?:ии|и-и|ai)\s*[:,.!?—-]?\s*/i, '');
  const HW = '(?:домашк(?:ой|[ауие])|дз|д\\/з|домашнее\\s+задание)';
  const m = t.match(new RegExp(`^(?:сделай|реши|выполни|помоги\\s+(?:с|сделать))\\s+(?:мне\\s+)?${HW}\\s+(?:по\\s+)?(.{2,40}?)[.!?]*$`, 'i'))
    || t.match(new RegExp(`^${HW}\\s+по\\s+(.{2,40}?)\\s+(?:сделай|реши|выполни)[.!?]*$`, 'i'));
  return m ? nomSubj(m[1]) : null;
}

const utcDay = () => new Date().toISOString().slice(0, 10);
// основа слова для поиска книги: «химии» → «хим», «русскому» → «русск», «алгебре» → «алгебр»
export function stemRu(w) {
  w = String(w).toLowerCase();
  if (w.length < 5 || !/^[а-яё]+$/.test(w)) return w;
  const m = w.match(/^(.{3,}?)(?:ями|ами|ому|ему|ого|его|ой|ей|ий|ый|ая|яя|ую|юю|ии|ия|ие|ию|ам|ах|ям|ях|ом|ем|ы|и|а|я|е|у|ю|о)$/);
  return m ? m[1] : w;
}
export const CHAT_KEEP = 12; // чат (окно «Учёба») помнит последние 6 вопросов и 6 ответов (ответы — укороченные, чтобы беречь лимит)
export const KEEP_ANSWER = 600;
// слова запроса, которые не название предмета («расскажи 11 тему по огп коротко» → только «огп»)
export const STOP = new Set(['сделай', 'сделать', 'выполни', 'выполнить', 'помоги', 'задания', 'задание', 'заданий', 'упражнения', 'упражнение', 'ответы', 'реши', 'расскажи', 'расскажите', 'коротко', 'кратко', 'подробно', 'объясни', 'ответь', 'ответить', 'вопросы', 'вопрос', 'реши', 'решить', 'тему', 'тема', 'темы', 'про', 'что', 'это', 'как', 'для', 'мне', 'нам', 'из', 'по', 'на', 'в', 'и', 'о', 'об']);
const SYSTEM = 'Ты — помощник школьника из Узбекистана. Отвечай по-русски, просто и по делу, без воды. '
  + 'Не выдумывай факты: если чего-то не знаешь или этого нет в тексте — так и скажи. '
  + 'Ботом пользуются школьники, в том числе младшие: никакого контента 18+ и помощи в нарушении правил — вежливо откажи. '
  + 'Отвечай коротко (до 150 слов), если не просят подробно: лимит запросов маленький. '
  + 'Программы, код, сайты и игры не пиши — коротко откажи: лимит запросов маленький и нужен для учёбы.';

// просьба написать программу/код — отвечаем сами, не тратя лимит ИИ
const CODE_VERB = /(?<![а-яёa-z])(напиши|написать|напишешь|напиши-ка|сделай|сделать|сделаешь|создай|создать|запрограммируй|закодь|закодируй|скинь|дай|покажи|write|make|create|code)(?![а-яёa-z])/i;
const CODE_NOUN = /(?<![а-яёa-z])(код[а-яё]*|программ[а-яё]*|скрипт[а-яё]*|калькулятор[а-яё]*|python|питон[а-яё]*|javascript|html|css|c\+\+|java|бот[а-яё]*|сайт[а-яё]*|игр[а-яё]*|приложени[а-яё]*|script|program|game|app|website)(?![а-яёa-z])/i;
export const isCodeAsk = (q) => CODE_VERB.test(q) && CODE_NOUN.test(q);
export const NO_CODE = '🤖 Программы и код не пишу — берегу лимит ИИ для учёбы. Спроси по предметам или по учебнику.';

// Ответ модели → HTML для Telegram: **жирный**, списки, заголовки
export function aiHtml(text) {
  return esc(String(text).trim())
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>')
    .replace(/^\s*[-*•]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .slice(0, 3800);
}

export const aiMethods = {
  // Общий счётчик (живёт у основного бота). op: left | take | give (вернуть, если ответа не было)
  async aiQuotaLocal(op, m) {
    let q = (await this.s.get('aiq')) || {};
    if (q.day !== utcDay()) q = { day: utcDay(), fast: 0, smart: 0 };
    const lim = (x) => LIMITS[x] || AI_MODELS[x]?.limit || 0;
    const left = (x) => Math.max(0, lim(x) - (q[x] || 0));
    const all = () => ({ fast: left('fast'), smart: left('smart'), photo: left('photo'), gen: left('gen') });
    if (op === 'take') {
      if (!lim(m) || left(m) <= 0) return { ok: false, ...all() };
      q[m] = (q[m] || 0) + 1;
      await this.s.put('aiq', q);
    } else if (op === 'give' && lim(m)) {
      q[m] = Math.max(0, (q[m] || 0) - 1);
      await this.s.put('aiq', q);
    }
    return { ok: true, ...all() };
  },

  async aiQuota(op, m) { return this.aiHook ? this.aiHook(op, m) : this.aiQuotaLocal(op, m); },

  async aiModel() { return (await this.settings()).aiModel === 'smart' ? 'smart' : 'fast'; },

  // Учебники ученика: чтобы ИИ знал, что «ОГП» — это «Основы государства и права», а не ОГЭ
  async aiSystem() {
    if (this.lite || !this.books) return SYSTEM;
    const books = (await this.books().catch(() => [])).filter((b) => b.kind !== 'collection' && b.target?.name);
    if (!books.length) return SYSTEM;
    return `${SYSTEM} Учебники ученика (сокращение предмета — книга): ${books.map((b) => `${b.target.name} — «${prettyName(b.name)}»`).join('; ')}.`;
  },

  // Какие книги названы словами. Сначала слова как есть, не нашлось — по основе (05.12: «стр 76 по химии» —
  // «химии» не совпадало с «химия»). → [книги]
  async booksByWords(words, books) {
    const ws = words.filter((w) => w.length >= 2 && !STOP.has(w));
    if (!ws.length) return [];
    const targets = await this.bookTargets();
    const find = (list) => {
      const m = this.matchTargets(targets, list);
      return m.hits.flatMap((h) => books.filter((b) => b.target?.type === h.type && String(b.target.id) === String(h.id)));
    };
    const hit = find(ws);
    if (hit.length) return hit;
    const stems = ws.map(stemRu).filter((w) => w.length >= 3);
    return stems.join() === ws.join() ? [] : find(stems);
  },

  // «расскажи 11 тему по огп», «стр 76 по химии сделай задания» → текст из учебника (если понятно, какая книга).
  // → { name, title, text } | { miss: 'nobook' | 'many', list } | null (в вопросе нет страницы/темы)
  async aiBookContext(text) {
    if (this.lite || !this.books) return null;
    const t = String(text)
      .replace(/(\d+)\s*-?(?:ю|ую|ая|я|й)?\s+тем[аеуыо]?(?![а-яё])/gi, 'п$1')
      .replace(/(?<![а-яё])тем[аеуыо]?\s*№?\s*(\d+)/gi, 'п$1')
      .replace(/(?<![а-яё])параграф[а-яё]*\s*№?\s*(\d+)/gi, 'п$1');
    const P = parseBookText(t);
    const q = P?.qs?.find((x) => x.para || x.from || x.chapter);
    if (!q) return null;
    const books = (await this.books().catch(() => [])).filter((b) => b.kind !== 'collection');
    if (!books.length) return null;
    const list = await this.booksByWords(P.words.map((x) => x.w), books);
    if (!list.length) return { miss: 'nobook', list: books };
    if (list.length > 1) return { miss: 'many', list };
    const bt = await this.bookText(list[0], q, 6000).catch(() => ({ error: true }));
    if (bt.error) return null;
    return { name: list[0].target?.name || list[0].name, title: bt.title, text: bt.text };
  },

  // Вопрос + (если есть) текст темы учебника → сообщение для ИИ
  async aiPrompt(q) {
    const ctx = await this.aiBookContext(q);
    if (ctx?.miss) { // страница/тема есть, а какая книга — непонятно: не даём ИИ отвечать «нет доступа»
      const names = [...new Set(ctx.list.map((b) => b.target?.name || prettyName(b.name)))].slice(0, 10);
      return { content: q, head: '', miss: ctx.miss === 'many'
        ? `Таких учебников несколько: ${names.join(', ')}. Напиши точнее, например «стр 76 ${names[0]}».`
        : `Не понял, какой учебник. Напиши предмет, например «стр 76 химия». Учебники в боте: ${names.join(', ')}.` };
    }
    if (!ctx) return { content: q, head: '' };
    return {
      content: `${q}\n\nНиже — текст учебника «${ctx.name}» (${ctx.title}). У тебя есть доступ к нему — отвечай по нему. Если просят ответить на вопросы — `
        + `найди блок «Вопросы и задания» (обычно в конце темы) и ответь на каждый коротко. Если просят сделать задания (упражнения) — `
        + `найди их в тексте и выполни по порядку: номер задания, ответ, короткое объяснение.\n\nТЕКСТ:\n${ctx.text}`,
      head: `📚 <i>по учебнику: ${esc(ctx.name)} · ${esc(ctx.title)}</i>\n\n`,
    };
  },

  // → { text, model, left } | { limit: true, model }
  // gen: true — большая работа: сильная модель (GEN_MODEL), свой лимит «gen»
  async aiAsk(user, { max = 700, model, system, history = [], gen = false } = {}) {
    if (!this.env.AI) throw new Error('ИИ не подключён');
    system ||= await this.aiSystem();
    const m = gen ? 'gen' : model || (await this.aiModel());
    const q = await this.aiQuota('take', m);
    if (!q.ok) return { limit: true, model: m, left: q };
    try {
      const M = AI_MODELS[gen ? 'smart' : m];
      const messages = [{ role: 'system', content: system }, ...history, { role: 'user', content: user }];
      const run = (extra) => this.env.AI.run(M.id, { messages, max_tokens: max, temperature: 0.3, ...extra });
      let r, text = '';
      if (gen) { // сильная модель: размышлять немного (иначе съест лимит и время); не вышло — обычная «Умная»
        // у gpt-oss на Workers AI два вида запроса: как у чатов (messages) и Responses API (input) — пробуем оба
        const big = (extra) => this.env.AI.run(GEN_MODEL, { messages, max_tokens: max + 1500, ...extra });
        const resp = () => this.env.AI.run(GEN_MODEL, { input: messages, max_output_tokens: max + 1500, reasoning: { effort: 'low' } });
        for (const go of [() => big({ reasoning: { effort: 'low' } }), () => big({}), resp]) {
          try { r = await go(); text = aiText(r); } catch (e) { console.log('gen model', e.message || e); }
          if (text) break;
        }
      }
      if (!text) {
        try {
          r = await run(M.extra || {});
        } catch (e) {
          if (!M.extra || /5028|deprecat/i.test(String(e.message || e))) throw e;
          r = await run({}); // модель не приняла доп. параметр — ещё раз без него
        }
        text = aiText(r);
      }
      if (!text) throw new Error('пустой ответ');
      return { text, model: m, left: q[m] };
    } catch (e) {
      await this.aiQuota('give', m).catch(() => {});
      throw e;
    }
  },

  aiFoot(r) { return `\n\n<i>🤖 ${AI_MODELS[r.model].name} · осталось сегодня: ${r.left}</i>`; },

  // Ответ ИИ: «чистый чат» его не убирает (на него можно ответить свайпом), вопрос тоже остаётся в чате
  async aiSend(html, r, q, markup) {
    const res = await this.tg.send(this.owner, html, markup ? { reply_markup: markup } : {});
    const id = res?.result?.message_id;
    if (id) {
      if (this.tg.rec) this.tg.rec.ids = this.tg.rec.ids.filter((x) => x !== id);
      const map = (await this.s.get('aimsgs')) || {};
      map[id] = { q: String(q).slice(0, 1500), a: String(r.text).slice(0, 2500) };
      const keys = Object.keys(map);
      for (const k of keys.slice(0, Math.max(0, keys.length - 20))) delete map[k];
      await this.s.put('aimsgs', map);
    }
    this.keepMsg = true;
    return id;
  },

  aiErr(e) { return `⚠️ ИИ не ответил: ${esc(String(e.message || e).slice(0, 150))}`; },

  // Ответ (свайп) на сообщение ИИ — разовый вопрос, ИИ видит только тот вопрос и ответ
  async aiFollowText(text) {
    if (!this.replyTo || !this.env.AI) return false;
    const prev = ((await this.s.get('aimsgs')) || {})[this.replyTo];
    if (!prev) return false;
    this.keepMsg = true;
    if (isCodeAsk(text)) return void await this.reply(NO_CODE) || true;
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    const p = await this.aiPrompt(text.slice(0, 1500));
    if (p.miss) return void await this.reply(`📚 ${esc(p.miss)}`) || true;
    const r = await this.aiAsk(p.content, { max: 700, history: [{ role: 'user', content: prev.q }, { role: 'assistant', content: prev.a }] }).catch((e) => ({ error: e }));
    if (r.error) return void await this.reply(this.aiErr(r.error)) || true;
    if (r.limit) return void await this.reply(await this.aiLimitText(r)) || true;
    await this.aiSend(p.head + aiHtml(r.text) + this.aiFoot(r), r, text);
    return true;
  },

  async aiLimitText(r) {
    const other = r.model === 'fast' ? 'smart' : 'fast';
    return `🤖 На сегодня запросы к модели «${AI_MODELS[r.model].name}» закончились (лимит общий на всех).`
      + `${r.left?.[other] ? ` У «${AI_MODELS[other].name}» осталось ${r.left[other]} — переключи в 🤖 ИИ.` : ' Новые будут после 05:00.'}`;
  },

  // ИИ — только когда позвали: «вопрос: …» / «ии …» (разовый), «кратко п24 рус» (пересказ темы).
  // Обычный текст ИИ не трогает — он не мешает поиску, книгам и датам и не тратит лимит.
  parseAi(text) {
    const t = String(text || '').trim();
    // голосом приходит «ИИ. Кто такой…», «Вопрос, …», «И-и …» — точка/запятая после слова тоже годится
    let m = t.match(/^(?:вопрос|спроси|ии|и-и|ai)\s*[:,.!?—-]?\s+([\s\S]{3,})$/i);
    if (m) return { kind: 'ask', q: m[1].slice(0, 1500) };
    m = t.match(/^(?:кратко|перескажи|пересказ|конспект|summary)\s*[:,—-]?\s+(.+)$/i);
    if (m && parseBookText(m[1])) return { kind: 'sum', ref: m[1] };
    return null;
  },

  async onAiText(text) {
    const hwSubj = parseHwAi(text);
    if (hwSubj) {
      if (!this.env.AI) return void await this.reply('🤖 ИИ пока не подключён.') || true;
      this.keepMsg = true;
      await this.aiHomeworkStart(hwSubj);
      return true;
    }
    const p = this.parseAi(text);
    if (!p) return false;
    if (!this.env.AI) return void await this.reply('🤖 ИИ пока не подключён.') || true;
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    if (p.kind === 'ask') {
      if (isCodeAsk(p.q)) return void await this.reply(NO_CODE) || true;
      const pr = await this.aiPrompt(p.q);
      if (pr.miss) return void await this.reply(`📚 ${esc(pr.miss)}`) || true;
      const r = await this.aiAsk(pr.content, { max: 600 }).catch((e) => ({ error: e }));
      if (r.error) return void await this.reply(this.aiErr(r.error)) || true;
      if (r.limit) return void await this.reply(await this.aiLimitText(r)) || true;
      await this.aiSend(pr.head + aiHtml(r.text) + this.aiFoot(r), r, p.q);
      return true;
    }
    if (this.lite) return void await this.reply('📚 Пересказ работает по книгам, а книги есть только у владельца бота.') || true;
    const got = await this.aiBookRef(p.ref, 'ais');
    if (!got) return false;
    if (got.asked) return true;
    await this.aiSummary(got.book, got.q);
    return true;
  },

  // Задание по теме учебника: «ответь на вопросы п24 рус», «реши №3 стр 51 алг»
  async aiBookTask(book, q, task) {
    const bt = await this.bookText(book, q, 8000);
    if (bt.error) return void await this.reply(bt.error);
    const name = book.target?.name || book.name;
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    const r = await this.aiAsk(`Задание ученика: «${task}».\nНиже — текст учебника «${name}» (${bt.title}). Выполни задание по этому тексту. `
      + 'Если просят ответить на вопросы — найди блок «Вопросы и задания» (обычно в конце темы) и ответь на каждый по порядку, коротко и своими словами. '
      + 'Если это задача — реши по шагам и дай ответ.\n\nТЕКСТ:\n' + bt.text, { max: 900 }).catch((e) => ({ error: e }));
    if (r.error) return void await this.reply(`⚠️ ИИ не ответил: ${esc(String(r.error.message || r.error).slice(0, 150))}`);
    if (r.limit) return void await this.reply(await this.aiLimitText(r));
    await this.reply(`🤖 <b>${esc(name)} · ${esc(bt.title)}</b>\n\n${aiHtml(r.text)}${this.aiFoot(r)}`);
  },

  // ---------- «ИИ, сделай домашку по русскому» ----------
  // Берём последнюю домашку предмета (с сайта и свою записанную); несколько — спрашиваем, какую.
  async aiHomeworkStart(subjQ) {
    if (this.nosite) return void await this.reply('📖 Домашку с сайта бот не видит — в режиме без сайта ИИ её не сделает.');
    let list;
    try { list = (await this.hwSubjects()).list; } catch (e) { return void await this.reply('⚠️ Не получилось открыть расписание — попробуй позже.'); }
    const pick = this.pickHwSubject(subjQ, list);
    if (!pick) return void await this.reply(`🤔 Не понял предмет «${esc(subjQ)}». Пиши так: <b>ии сделай домашку по русскому</b>`);
    if (pick.hit.length > 1) {
      return void await this.reply('📖 По какому предмету?', kb(pick.hit.slice(0, 6).map((x) => [btn(subjName(x.name), `aiw:s:${x.id}`)])));
    }
    return this.aiHomeworkPick(pick.hit[0].id);
  },

  // Домашки предмета: впереди (на ближайшие уроки) — все; если впереди нет — последняя из прошлых
  async aiHomeworkList(subjId) {
    const t = todayISO();
    const { days } = await this.getDays(addDays(t, -14), addDays(t, 13));
    const all = [];
    for (const iso of Object.keys(days).sort()) {
      for (const l of days[iso].lessons || []) {
        if (String(l.subjId) === String(subjId) && (l.hw || '').trim()) all.push({ date: iso, subj: l.subj, text: l.hw.trim() });
      }
    }
    for (const h of (await this.s.list({ prefix: 'myhw:' })).values()) {
      if (String(h.subjId) === String(subjId) && !h.done && h.text) all.push({ date: h.date, subj: h.subj, text: h.text, own: true });
    }
    const seen = new Set();
    const uniq = all.filter((x) => !seen.has(`${x.date}|${x.text}`) && seen.add(`${x.date}|${x.text}`)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const ahead = uniq.filter((x) => x.date >= t);
    return ahead.length ? ahead : uniq.slice(-1);
  },

  async aiHomeworkPick(subjId) {
    const list = await this.aiHomeworkList(subjId);
    if (!list.length) return void await this.reply('📖 По этому предмету домашки не нашёл (ни на сайте, ни записанной).');
    if (list.length === 1) return this.aiHomework(list[0]);
    await this.s.put('aihw', list.slice(0, 5));
    await this.reply(`📖 <b>${esc(subjName(list[0].subj))}</b> — какую домашку сделать?`,
      kb(list.slice(0, 5).map((x, i) => [btn(`${shortHuman(x.date)} · ${x.text}`.slice(0, 60), `aiw:h:${i}`)])));
  },

  // Сделать: текст задания + (если нашлась книга и страница/параграф/упражнение) текст учебника
  async aiHomework(item) {
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    const subj = subjName(item.subj);
    let book = null; let bt = null;
    if (!this.lite && this.books) {
      try {
        const P = parseBookText(item.text);
        const q = P?.qs?.find((x) => x.para || x.from || x.chapter);
        const words = String(item.subj).toLowerCase().replace(/[.\-]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
        if (q && words.length) {
          const books = (await this.books()).filter((b) => b.kind !== 'collection');
          const found = await this.booksByWords(words, books);
          if (found.length === 1) {
            const r = await this.bookText(found[0], q, 7000).catch(() => ({ error: true }));
            if (!r.error) { book = found[0]; bt = r; }
          }
        }
      } catch (e) { /* без учебника */ }
    }
    const name = book ? book.target?.name || book.name : '';
    const content = `Ученик просит сделать домашнее задание по предмету «${subj}» (к ${shortHuman(item.date)}): «${item.text}».\n`
      + (bt ? `Ниже — текст учебника «${name}» (${bt.title}): упражнения и вопросы бери оттуда.\n` : 'Текста учебника нет. Если без него задание не сделать — коротко скажи, какая страница или упражнение нужны.\n')
      + 'Сделай задание полностью и дай готовый ответ: каждое упражнение или вопрос отдельно, по номерам. '
      + 'Если надо вставить буквы или слова — перепиши предложения уже исправленными. Если задача — решение по шагам и ответ. Без вступлений.'
      + (bt ? `\n\nТЕКСТ:\n${bt.text}` : '');
    const r = await this.aiAsk(content, { max: 1200 }).catch((e) => ({ error: e }));
    if (r.error) return void await this.reply(this.aiErr(r.error));
    if (r.limit) return void await this.reply(await this.aiLimitText(r));
    const head = `📝 <b>Домашка · ${esc(subj)}</b> · к ${shortHuman(item.date)}\n<i>${esc(item.text)}</i>\n`
      + (bt ? `📚 <i>по учебнику: ${esc(name)} · ${esc(bt.title)}</i>\n` : '') + '\n';
    await this.aiSend(head + aiHtml(r.text) + this.aiFoot(r), r, `Домашка по предмету ${subj}: ${item.text}`);
  },

  // Книга и место по тексту «п24 рус» (как обычный запрос к книге). Несколько книг — спросит кнопками.
  async aiBookRef(ref, cbKind) {
    const P = parseBookText(ref);
    if (!P) return null;
    const books = (await this.books()).filter((b) => b.kind !== 'collection');
    let list = books;
    const words = P.words.map((x) => x.w);
    if (words.length) {
      const found = await this.booksByWords(words, books);
      if (found.length) list = found;
    }
    const q = P.qs[0];
    if (!list.length) { await this.reply('📚 Не нашёл такую книгу.'); return { asked: true }; }
    if (list.length > 1) {
      await this.reply('📚 Из какой книги?', kb(list.slice(0, 8).map((b) => [btn(`📚 ${b.target?.name || b.name}`.slice(0, 40), `${cbKind}:${b.id}:${qCode(q)}`)])));
      return { asked: true };
    }
    return { book: list[0], q };
  },

  // Текст страниц темы из поиска по словам
  async bookText(book, q, limit = 7000) {
    const qq = { ...q };
    for (const f of ['para', 'paraTo']) if (qq[f]) { const r = this.resolvePara(book, qq[f]); if (r && !r.ask) qq[f] = r; }
    const r = this.bookRange(book, qq);
    if (!r) return { error: `📚 В книге «${esc(book.target?.name || book.name)}» нет ${qq.para ? `§${qq.para}` : 'такой страницы'}.` };
    let text = '';
    for (let pg = r.from; pg <= Math.min(r.to, r.from + 12) && text.length < limit; pg++) text += `${(await this.s.get(`btx:${book.id}:${pg}`)) || ''}\n`;
    text = text.trim();
    if (text.length < 100) return { error: '📚 У этой книги нет текста для ИИ. Включи поиск по словам: ⚙️ → 📚 Книги → 🔎.' };
    return { text: text.slice(0, limit), title: r.title };
  },

  async aiSummary(book, q) {
    const bt = await this.bookText(book, q);
    if (bt.error) return void await this.reply(bt.error);
    const name = book.target?.name || book.name;
    const r = await this.aiAsk(`Вот текст из учебника «${name}» (${bt.title}). Сделай краткий пересказ для подготовки к уроку: `
      + '5–8 пунктов — главное, термины с определениями, даты и имена, если есть. В конце — 2 вопроса для самопроверки.\n\nТЕКСТ:\n' + bt.text,
    { max: 700 }).catch((e) => ({ error: e }));
    if (r.error) return void await this.reply(`⚠️ ИИ не ответил: ${esc(String(r.error.message || r.error).slice(0, 150))}`);
    if (r.limit) return void await this.reply(await this.aiLimitText(r));
    await this.reply(`📝 <b>${esc(name)} · ${esc(bt.title)} — кратко</b>\n\n${aiHtml(r.text)}${this.aiFoot(r)}`);
  },

  async aiScreen() {
    const q = await this.aiQuota('left');
    const m = await this.aiModel();
    const mark = (x) => `${m === x ? '✅ ' : ''}${AI_MODELS[x].name} · ${q[x]}`;
    // лимиты — коротко сверху, «как позвать» — свёрнуто (стрелочка раскрывает)
    const text = `🤖 <b>ИИ</b> · осталось сегодня\n<blockquote><b>Быстрая</b> — ${q.fast} из ${AI_MODELS.fast.limit} · отвечает быстро\n`
      + `<b>Умная</b> — ${q.smart} из ${AI_MODELS.smart.limit} · точнее, лучше по-русски\nновые — в 05:00, лимит общий на всех</blockquote>\n`
      + '<b>Как позвать</b>\n<blockquote expandable>💬 <b>Чат с ИИ</b> — в окне «🎓 Учёба», помнит 6 вопросов и ответов\n'
      + '<b>вопрос: почему небо голубое</b> — один ответ\n'
      + 'ответь свайпом на сообщение ИИ — уточнить тот же ответ'
      + '\n<b>ии сделай домашку по русскому</b> — берёт последнюю домашку предмета и делает её'
      + `${this.lite ? '' : '\n<b>расскажи 11 тему по огп</b> — ИИ читает тему из учебника\n<b>кратко п24 рус</b>, <b>кратко стр 51 рус</b> — пересказ темы или страницы'}</blockquote>`;
    // чат с ИИ — в окне «Учёба» (владелец, 05.12: «из бота убрать чат с ИИ, но базово на вопросы он может отвечать»)
    const base = this.env.APP_URL || (await this.s.get('origin'));
    const chat = base ? [[{ text: '💬 Чат с ИИ', web_app: { url: `${base.replace(/\/$/, '')}/study?tab=chat` } }]] : [];
    return { text, markup: kb([[btn(mark('fast'), 'ai:m:fast'), btn(mark('smart'), 'ai:m:smart')], ...chat, [btn('◀ Учёба', 'lv:study')]]) };
  },

  async onAiCallback(kind, a, b, msgId) {
    if (kind === 'ai' && a === 'chat') return 'Чат с ИИ теперь в окне «🎓 Учёба»'; // кнопка из старых сообщений
    if (kind === 'ai' && a === 'end') {
      const st = await this.s.get('state');
      if (st?.step === 'ai_chat') await this.s.delete('state');
      if (msgId) await this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: msgId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
      return st?.step === 'ai_chat' ? 'Чат закончен' : 'Чат уже закончен';
    }
    if (kind === 'ai') {
      if (a === 'm' && AI_MODELS[b]) await this.s.put('settings', { ...(await this.settings()), aiModel: b });
      const sc = await this.aiScreen();
      if (msgId) {
        const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: sc.markup });
        if (r?.ok !== false) return a === 'm' ? `Модель: ${AI_MODELS[b]?.name}` : true;
      }
      await this.reply(sc.text, sc.markup);
      return true;
    }
    if (kind === 'aiw') { // домашка: выбрали предмет (s) или какую домашку (h)
      if (msgId) await this.tg.call('deleteMessage', { chat_id: this.owner, message_id: msgId }).catch(() => {});
      if (a === 's') { await this.aiHomeworkPick(b); return true; }
      const list = (await this.s.get('aihw')) || [];
      if (!list[Number(b)]) return 'Запрос устарел — напиши ещё раз';
      await this.s.delete('aihw');
      await this.aiHomework(list[Number(b)]);
      return true;
    }
    if (kind === 'aib') { // выбрали книгу для задания
      const book = await this.s.get(`book:${a}`);
      const q = qDecode(b);
      const t = await this.s.get('aitask');
      if (!book || !q || !t) return 'Запрос устарел — напиши ещё раз';
      await this.aiBookTask(book, q, t.q);
      return true;
    }
    if (kind === 'ais') { // выбрали книгу для пересказа
      const book = await this.s.get(`book:${a}`);
      const q = qDecode(b);
      if (!book || !q) return 'Книга не найдена';
      await this.aiSummary(book, q);
      return true;
    }
    return false;
  },
};
