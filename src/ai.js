// ИИ на бесплатном Cloudflare Workers AI: «кратко п24 рус», «вопрос: …», слова из параграфа.
// Лимит общий на всех пользователей бота и сбрасывается в 00:00 UTC (как и бесплатные «нейроны» Cloudflare).
import { esc } from './render.js';
import { parseBookText, qCode, qDecode } from '../books/books.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

export const AI_MODELS = {
  fast: { id: '@cf/qwen/qwen3-30b-a3b-fp8', name: 'Быстрая', limit: 100, think: '/no_think' },
  smart: { id: '@cf/meta/llama-3.3-70b-instruct-fp8-fast', name: 'Умная', limit: 20 },
};
const TASK = /^(?:ответь|ответить|ответы|реши|решить|решение|объясни|объяснить|выполни|сделай|напиши|составь|переведи|перевод|помоги|придумай|посчитай|вычисли|докажи|сравни|опиши|расскажи|что такое|что значит|кто так(?:ой|ая|ие)|почему|зачем|сколько|чем отличается|в чём|в чем)(?![а-яё])/i;
const utcDay = () => new Date().toISOString().slice(0, 10);
const SYSTEM = 'Ты — помощник школьника из Узбекистана. Отвечай по-русски, просто и по делу, без воды. '
  + 'Не выдумывай факты: если чего-то не знаешь или этого нет в тексте — так и скажи.';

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
    const left = (x) => Math.max(0, AI_MODELS[x].limit - (q[x] || 0));
    if (op === 'take') {
      if (!AI_MODELS[m] || left(m) <= 0) return { ok: false, fast: left('fast'), smart: left('smart') };
      q[m] = (q[m] || 0) + 1;
      await this.s.put('aiq', q);
    } else if (op === 'give' && AI_MODELS[m]) {
      q[m] = Math.max(0, (q[m] || 0) - 1);
      await this.s.put('aiq', q);
    }
    return { ok: true, fast: left('fast'), smart: left('smart') };
  },

  async aiQuota(op, m) { return this.aiHook ? this.aiHook(op, m) : this.aiQuotaLocal(op, m); },

  async aiModel() { return (await this.settings()).aiModel === 'smart' ? 'smart' : 'fast'; },

  // → { text, model, left } | { limit: true, model }
  async aiAsk(user, { max = 700, model, system = SYSTEM } = {}) {
    if (!this.env.AI) throw new Error('ИИ не подключён');
    const m = model || (await this.aiModel());
    const q = await this.aiQuota('take', m);
    if (!q.ok) return { limit: true, model: m, left: q };
    try {
      const M = AI_MODELS[m];
      const r = await this.env.AI.run(M.id, {
        messages: [{ role: 'system', content: system }, { role: 'user', content: M.think ? `${user}\n\n${M.think}` : user }],
        max_tokens: max, temperature: 0.3,
      });
      let text = r?.response ?? r?.choices?.[0]?.message?.content ?? r?.result?.response ?? '';
      if (typeof text !== 'string') text = JSON.stringify(text);
      text = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*?<\/think>/, '').trim();
      if (!text) throw new Error('пустой ответ');
      return { text, model: m, left: q[m] };
    } catch (e) {
      await this.aiQuota('give', m).catch(() => {});
      throw e;
    }
  },

  aiFoot(r) { return `\n\n<i>🤖 ${AI_MODELS[r.model].name} · осталось сегодня: ${r.left}</i>`; },

  async aiLimitText(r) {
    const other = r.model === 'fast' ? 'smart' : 'fast';
    return `🤖 На сегодня запросы к модели «${AI_MODELS[r.model].name}» закончились (лимит общий на всех).`
      + `${r.left?.[other] ? ` У «${AI_MODELS[other].name}» осталось ${r.left[other]} — переключи в 🤖 ИИ.` : ' Новые будут после 05:00.'}`;
  },

  // «вопрос: …», «кратко п24 рус», «ответь на вопросы п24 рус», «реши №5 стр 51 алг», «объясни дроби», «почему …?»
  parseAi(text) {
    const t = String(text || '').trim();
    let m = t.match(/^(?:вопрос|спроси|ии|ai)\s*[:,—-]?\s+([\s\S]{3,})$/i);
    if (m) return { kind: 'ask', q: m[1].slice(0, 1500) };
    m = t.match(/^(?:кратко|перескажи|пересказ|конспект|summary)\s*[:,—-]?\s+(.+)$/i);
    if (m && parseBookText(m[1])) return { kind: 'sum', ref: m[1] };
    if (TASK.test(t)) {
      // задание по учебнику: в тексте есть страница/параграф/номер
      if (!this.lite && parseBookText(t)?.qs.some((q) => q.para || q.from || q.chapter)) return { kind: 'book', ref: t, q: t.slice(0, 600) };
      return { kind: 'ask', q: t.slice(0, 1500) };
    }
    return null;
  },

  // Не команда и не запрос к книге — похоже на вопрос или задание → ИИ
  looksLikeQuestion(text) {
    const t = String(text || '').trim();
    return t.length >= 8 && t.length <= 1500 && (/\?\s*$/.test(t) || t.split(/\s+/).length >= 3);
  },

  async onAiText(text) {
    const p = this.parseAi(text);
    if (!p) return false;
    if (!this.env.AI) return void await this.reply('🤖 ИИ пока не подключён.') || true;
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    if (p.kind === 'ask') {
      const r = await this.aiAsk(p.q, { max: 600 }).catch((e) => ({ error: e }));
      if (r.error) return void await this.reply(`⚠️ ИИ не ответил: ${esc(String(r.error.message || r.error).slice(0, 150))}`) || true;
      if (r.limit) return void await this.reply(await this.aiLimitText(r)) || true;
      await this.reply(aiHtml(r.text) + this.aiFoot(r));
      return true;
    }
    if (this.lite) return void await this.reply('📚 Пересказ работает по книгам, а книги есть только у владельца бота.') || true;
    if (p.kind === 'book') {
      await this.s.put('aitask', { q: p.q, at: Date.now() });
      const got = await this.aiBookRef(p.ref, 'aib');
      if (!got) return false;
      if (!got.asked) await this.aiBookTask(got.book, got.q, p.q);
      return true;
    }
    const got = await this.aiBookRef(p.ref, 'ais');
    if (!got) return false;
    if (got.asked) return true;
    await this.aiSummary(got.book, got.q);
    return true;
  },

  async aiAnswer(q) {
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    const r = await this.aiAsk(q, { max: 700 }).catch((e) => ({ error: e }));
    if (r.error) return void await this.reply(`⚠️ ИИ не ответил: ${esc(String(r.error.message || r.error).slice(0, 150))}`);
    if (r.limit) return void await this.reply(await this.aiLimitText(r));
    await this.reply(aiHtml(r.text) + this.aiFoot(r));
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

  // Книга и место по тексту «п24 рус» (как обычный запрос к книге). Несколько книг — спросит кнопками.
  async aiBookRef(ref, cbKind) {
    const P = parseBookText(ref);
    if (!P) return null;
    const books = (await this.books()).filter((b) => b.kind !== 'collection');
    let list = books;
    const words = P.words.map((x) => x.w);
    if (words.length) {
      const m = this.matchTargets(await this.bookTargets(), words);
      if (m.hits.length) list = m.hits.flatMap((t) => books.filter((b) => b.target?.type === t.type && String(b.target.id) === String(t.id)));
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
    const text = `🤖 <b>ИИ</b>\n\n<b>Быстрая</b> — отвечает быстро, ${AI_MODELS.fast.limit} запросов в день.\n<b>Умная</b> — точнее и лучше пишет по-русски, ${AI_MODELS.smart.limit} в день.\n`
      + `Сегодня осталось: быстрая ${q.fast}, умная ${q.smart} (лимит общий на всех, новые — в 05:00).\n\n`
      + 'Как пользоваться:\n• <code>вопрос: почему небо голубое</code>\n'
      + `${this.lite ? '' : '• <code>кратко п24 рус</code> — пересказ темы из книги\n'}• <code>слова п5 англ</code> — слова из темы в тренажёр`;
    return { text, markup: kb([[btn(mark('fast'), 'ai:m:fast'), btn(mark('smart'), 'ai:m:smart')], [btn('◀ Учёба', 'lv:study')]]) };
  },

  async onAiCallback(kind, a, b, msgId) {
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
