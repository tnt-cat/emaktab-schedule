// Окно «Учёба» (мини-приложение /study, src/study_app.js): ИИ делает конспекты, презентации и тесты к СОР/СОЧ,
// свои конспекты — фото тетради (ИИ распознаёт текст и коротко пересказывает).
// Владелец, 04.12: «одно окно, где можешь выбрать тесты перед СОР/СОЧ, конспекты посмотреть, с ИИ поработать —
// создать конспект, создать презентацию»; тест — «варианты ответа»; презентации — «смотреть + скачать .pptx».
// Всё живёт в ячейке того, кто открыл окно: note:<id> (конспекты), nimg:<id>… (фото), pres:<id>, quiz:<id>.
// Каждое «сделай» — один запрос к ИИ из общего лимита; фото — свой лимит (PHOTO_LIMIT).
import { subjName } from './render.js';
import { todayISO, humanDate } from './time.js';
import { parseBookText } from '../books/books.js';
import { AI_MODELS, STOP, PHOTO_LIMIT, GEN_LIMIT, CHAT_KEEP, KEEP_ANSWER, NO_CODE, isCodeAsk } from './ai.js';
import { buildPptx } from './pptx.js';
import { wikiFacts, wikiImage, factsPrompt, wantsFacts, wikiImgOk } from './web.js';

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const MAX = { note: 60, pres: 40, quiz: 60 }; // сколько хранить каждого (старые убираются)
const PHOTO_MAX = 1600 * 1024; // одно фото (окно сжимает до ~300 КБ)
const CHUNK = 100 * 1024; // фото хранится кусками: у хранилища предел на одно значение
const VISION = '@cf/meta/llama-4-scout-17b-16e-instruct'; // видит картинки
const VISION_OLD = '@cf/meta/llama-3.2-11b-vision-instruct'; // запасная (один раз просит «agree» — лицензия Meta)
// Работы ИИ идут в фоне (владелец, 05.12: «нужно ждать, пока он сделает, и другие вещи не могу поделать в других вкладках»):
// окно получает номер работы и спрашивает, готово ли. Дольше JOB_STALE — считаем, что прервалась.
const JOB_STALE = 8 * 60 * 1000;
const JOB_MAX = 3;
// длина конспекта (владелец: «почему нельзя полноценный конспект или средний попросить»)
export const NOTE_LEN = {
  short: { name: 'Кратко', words: '250–400', max: 1300, wiki: 1500 },
  mid: { name: 'Средний', words: '600–900', max: 2600, wiki: 3000 },
  full: { name: 'Полный', words: '1200–1800', max: 4500, wiki: 5000 },
};
export const SLIDES = { min: 3, max: 20, def: 8 };

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };

// ---------- разбор ответов ИИ ----------
const shuffleOpts = (right, wrong, shuffle) => {
  const o = [right, ...wrong].map((v) => String(v).trim().slice(0, 200));
  if (shuffle) for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
};
const quizItem = (q, right, wrong, e, shuffle) => {
  const o = shuffleOpts(right, wrong.slice(0, 3), shuffle);
  return { q: String(q).trim().slice(0, 400), o, a: o.indexOf(String(right).trim().slice(0, 200)), e: String(e || '').trim().slice(0, 400) };
};
// Тест → [{ q, o: [4], a, e }] (варианты перемешаны). Понимает:
// JSON [{ "q", "ok", "no": [..], "why" }] (так просим сильную модель) и строки «? вопрос / + верный / - неверный / ! почему»,
// а также «1. вопрос / А) … / Б) … / Ответ: Б» — модели не всегда держат формат (05.12: «ИИ ответил непонятно» два раза).
export function parseQuiz(text, shuffle = true) {
  const raw = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/gi, '');
  const a = raw.indexOf('['), b = raw.lastIndexOf(']');
  if (a >= 0 && b > a) {
    try {
      const arr = JSON.parse(raw.slice(a, b + 1));
      const out = (Array.isArray(arr) ? arr : []).map((x) => {
        if (!x || typeof x !== 'object') return null;
        const q = x.q || x.question || x.вопрос;
        let right = x.ok ?? x.right ?? x.correct ?? x.answer;
        let wrong = x.no || x.wrong || x.incorrect || [];
        if (Array.isArray(x.options) && (typeof right === 'number' || /^\d$/.test(String(right)))) { const i = Number(right); right = x.options[i]; wrong = x.options.filter((_, k) => k !== i); }
        else if (Array.isArray(x.options) && right != null) wrong = x.options.filter((o) => String(o).trim() !== String(right).trim());
        wrong = (Array.isArray(wrong) ? wrong : []).filter((w) => w != null && String(w).trim());
        if (!q || right == null || !String(right).trim() || wrong.length < 2) return null;
        return quizItem(q, right, wrong, x.why || x.e || x.explanation || '', shuffle);
      }).filter(Boolean);
      if (out.length >= 3) return out.slice(0, 20);
    } catch (e) { /* не JSON — читаем строки */ }
  }
  const out = [];
  let cur = null;
  const LET = 'абвгдabcd';
  const flush = () => {
    if (cur && cur.q) {
      if (!cur.right && cur.opts.length >= 3 && cur.ans != null) { // «А) … Б) … Ответ: Б»
        const i = cur.opts.findIndex((o) => o.k === cur.ans);
        if (i >= 0) { cur.right = cur.opts[i].t; cur.wrong = cur.opts.filter((_, k) => k !== i).map((o) => o.t); }
      }
      if (!cur.right && cur.opts.some((o) => o.mark)) { const i = cur.opts.findIndex((o) => o.mark); cur.right = cur.opts[i].t; cur.wrong = cur.opts.filter((_, k) => k !== i).map((o) => o.t); }
      if (cur.right && cur.wrong.length >= 2) out.push(quizItem(cur.q, cur.right, cur.wrong, cur.e, shuffle));
    }
    cur = null;
  };
  for (let line of raw.split('\n')) {
    line = line.trim().replace(/\*\*/g, '').replace(/^#+\s*/, '');
    if (!line) continue;
    let m;
    if ((m = line.match(/^(?:\?|вопрос\s*\d*\s*[.:)]?|\d+\s*[.)])\s*(.+)$/i))) { flush(); cur = { q: m[1].trim(), right: '', wrong: [], e: '', opts: [], ans: null }; continue; }
    if (!cur) continue;
    if ((m = line.match(/^\+\s*(.+)$/))) { if (!cur.right) cur.right = m[1].trim(); continue; }
    if ((m = line.match(/^[-–—]\s*(.+)$/))) { if (cur.wrong.length < 3) cur.wrong.push(m[1].trim()); continue; }
    if ((m = line.match(/^(?:!|пояснение\s*[:.-]|почему\s*[:.-]|объяснение\s*[:.-])\s*(.+)$/i))) { cur.e = m[1].trim(); continue; }
    if ((m = line.match(/^(?:правильный\s+)?ответ\s*[:.-]\s*([абвгдabcd])(?![а-яёa-z])/i))) { cur.ans = LET.indexOf(m[1].toLowerCase()) % 4; continue; }
    if ((m = line.match(/^([абвгдabcd])\s*[).]\s*(.+)$/i))) {
      let t = m[2].trim(); const mark = /(?:\(верно\)|\(правильно\)|✓|✅|\s\*)$/i.test(t);
      t = t.replace(/\s*(?:\(верно\)|\(правильно\)|✓|✅|\*)$/i, '').trim();
      cur.opts.push({ k: LET.indexOf(m[1].toLowerCase()) % 4, t, mark });
    }
  }
  flush();
  return out.slice(0, 20);
}

// Презентация: «# Заголовок», «## Слайд», «- пункт», «> что сказать», «@ картинка: запрос» → { title, slides: [{ t, b: [], n, q }] }
export function parseSlides(text) {
  const out = { title: '', slides: [] };
  let cur = null;
  for (let line of String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').split('\n')) {
    line = line.trim().replace(/\*\*/g, '');
    if (!line) continue;
    let m;
    if ((m = line.match(/^#\s+(.+)$/)) && !out.title) { out.title = m[1].trim().slice(0, 120); continue; }
    if ((m = line.match(/^##+\s*(?:слайд\s*\d+\s*[.:—-]?\s*)?(.+)$/i))) { cur = { t: m[1].trim().slice(0, 120), b: [], n: '' }; out.slides.push(cur); continue; }
    if (!cur) continue;
    if ((m = line.match(/^@\s*(?:картинка|изображение|фото|image)?\s*[:—-]?\s*(.+)$/i))) { const q = m[1].trim().replace(/[«»"]/g, ''); if (q && !/^нет\.?$/i.test(q)) cur.q = q.slice(0, 80); continue; }
    if ((m = line.match(/^[-*•]\s*(.+)$/))) { if (cur.b.length < 7) cur.b.push(m[1].trim().slice(0, 320)); continue; }
    if ((m = line.match(/^>\s*(.+)$/))) { cur.n = `${cur.n} ${m[1].trim()}`.trim().slice(0, 900); continue; }
  }
  out.slides = out.slides.filter((s) => s.t && (s.b.length || s.n)).slice(0, SLIDES.max + 2);
  return out;
}

export const studyMethods = {
  // Откуда ИИ берёт материал: «п24 био» — текст учебника (книги есть только у владельца), конспект (noteId),
  // иначе — просто тема словами. → { text, title, name, subj } | { topic } | { ask: [книги] } | { error }
  // subj — предмет (у контрольной или введённый): помогает найти книгу, если в теме её названия нет
  async studySource(t, { bookId, noteId, subj, max = 7000 } = {}) {
    if (noteId) {
      const n = await this.s.get(`note:${String(noteId).slice(0, 20)}`);
      const text = n && (n.text || n.ocr || '');
      if (!text) return { error: 'В конспекте пока нет текста — сначала распознай фото.' };
      return { text: text.slice(0, max), title: n.title, name: 'конспект', subj: n.subj || '' };
    }
    const P = parseBookText(t);
    const q = P?.qs?.find((x) => x.para || x.from || x.chapter);
    if (!q) return { topic: t };
    if (this.lite || !this.books) return { error: 'Учебников у тебя в боте нет — напиши тему словами, например «Фотосинтез».' };
    const books = (await this.books().catch(() => [])).filter((b) => b.kind !== 'collection');
    let list = books;
    // «стр 76 по химии» — по словам и по основе слова (booksByWords в ai.js)
    const hit = await this.booksByWords(P.words.map((x) => x.w), books);
    const hitSubj = hit.length ? [] : await this.booksByWords(String(subj || '').toLowerCase().split(/[^а-яёa-z0-9ʻ']+/i), books);
    if (hit.length || hitSubj.length) list = hit.length ? hit : hitSubj;
    if (bookId) list = books.filter((b) => b.id === bookId);
    if (!list.length) return { error: 'Не нашёл такую книгу.' };
    if (list.length > 1) return { ask: list.slice(0, 8).map((b) => ({ id: b.id, name: b.target?.name || b.name })) };
    const bt = await this.bookText(list[0], q, max).catch((e) => ({ error: String(e.message || e) }));
    if (bt.error) return { error: strip(bt.error) };
    const name = list[0].target?.name || list[0].name;
    return { text: bt.text, title: bt.title, name, subj: name };
  },

  // Запрос к ИИ для окна: один раз, без чата. gen — большая работа (сильная модель, свой лимит). → { text, left } | { error }
  async studyAsk(prompt, max, history = [], gen = false) {
    const r = await this.aiAsk(prompt, { max, history, gen }).catch((e) => ({ error: e }));
    if (r.error) return { error: `ИИ не ответил: ${String(r.error.message || r.error).slice(0, 120)}` };
    if (r.limit) return { error: r.model === 'gen' ? `Большие работы ИИ (конспекты, презентации, тесты) на сегодня закончились — ${GEN_LIMIT} в день на всех. Новые — в 05:00.`
      : `Запросы к модели «${AI_MODELS[r.model].name}» на сегодня закончились (лимит общий). Новые — в 05:00.` };
    return { text: r.text, left: r.left, model: r.model };
  },

  // ---------- работы в фоне ----------
  // run() → { ok, note | pres | quiz, left } | { ok: false, msg }. Окно спрашивает act: 'jobs'.
  async jobStart(kind, title, run) {
    const running = (await this.jobsList()).filter((j) => j.st === 'run');
    if (running.length >= JOB_MAX) return { ok: false, msg: `ИИ уже делает ${JOB_MAX} работы — дождись, пока одна закончится.` };
    const job = { id: newId(), kind, title: String(title || '').slice(0, 80), st: 'run', at: Date.now() };
    await this.s.put(`job:${job.id}`, job);
    const p = (async () => {
      let res;
      try { res = await run(); } catch (e) { res = { ok: false, msg: `Ошибка: ${String(e.message || e).slice(0, 120)}` }; }
      const open = res.note ? { note: res.note.id } : res.pres ? { pres: res.pres.id } : res.quiz ? { quiz: res.quiz.id } : null;
      await this.s.put(`job:${job.id}`, { ...job, st: res.ok ? 'done' : 'err', end: Date.now(), msg: res.ok ? '' : String(res.msg || 'Не получилось').slice(0, 300), open, left: res.left ?? null });
    })();
    this.jobP = p; // проверки ждут его
    if (this.bg) this.bg(p); // ячейка не засыпает, пока работа не кончилась
    return { ok: true, job };
  },

  async jobsList() {
    const now = Date.now(), out = [];
    for (const j of await this.listPrefix('job:')) {
      if (j.st === 'run' && now - j.at > JOB_STALE) Object.assign(j, { st: 'err', end: now, msg: 'ИИ не закончил — попробуй ещё раз.' }) && await this.s.put(`job:${j.id}`, j);
      if (j.st !== 'run' && now - (j.end || j.at) > 3600 * 1000) { await this.s.delete(`job:${j.id}`); continue; }
      out.push(j);
    }
    return out.sort((a, b) => a.at - b.at);
  },

  // источник → кусок подсказки для ИИ
  srcPrompt(src, t, subj) {
    return src.text ? `\n\n${src.name === 'конспект' ? `Конспект ученика «${src.title}»` : `Учебник «${src.name}» (${src.title})`}. Опирайся на этот текст; `
      + 'можно добавить общеизвестные школьные факты по теме, если ты в них уверен.\nТЕКСТ:\n' + src.text
      : `\n\nТема: «${t}»${subj ? `, предмет: ${subj}` : ''}. Пиши только то, в чём уверен; не выдумывай даты, числа и имена.`;
  },

  // тема без учебника — выдержки из Википедии (бесплатно), чтобы ИИ не выдумывал
  async studyFacts(src, t, chars = 2500) {
    if (src.text || !t) return [];
    return wikiFacts(t, { n: 3, chars, fetchFn: this.http });
  },

  async keepMax(prefix, max) {
    const all = (await this.listPrefix(prefix)).sort((a, b) => b.at - a.at);
    for (const x of all.slice(max)) await this.studyDelete(prefix, x.id);
  },

  async studyDelete(prefix, id) {
    const key = `${prefix}${String(id).slice(0, 20)}`;
    const x = await this.s.get(key);
    if (!x) return;
    for (const p of x.photos || []) await this.photoDelete(p);
    await this.s.delete(key);
  },

  // ---------- главная окна ----------
  async studyHome() {
    const q = await this.aiQuota('left');
    const notes = (await this.listPrefix('note:')).sort((a, b) => b.at - a.at)
      .map((n) => ({ id: n.id, title: n.title, subj: n.subj, at: n.at, kind: n.kind, photos: (n.photos || []).length, hasText: !!(n.text || n.ocr) }));
    const pres = (await this.listPrefix('pres:')).sort((a, b) => b.at - a.at).map((p) => ({ id: p.id, title: p.title, subj: p.subj, at: p.at, n: p.slides.length }));
    const quizzes = (await this.listPrefix('quiz:')).sort((a, b) => b.at - a.at)
      .map((x) => ({ id: x.id, title: x.title, subj: x.subj, at: x.at, n: x.qs.length, exam: x.exam || null, best: (x.tries || []).reduce((m, t) => Math.max(m, t.ok), -1),
        tries: (x.tries || []).length, last: x.tries?.at(-1)?.ok ?? -1, miss: (x.miss || []).length }));
    let exams = [];
    try { exams = (await this.exams()).filter((e) => ['СОР', 'СОЧ', 'Контрольная'].includes(e.kind)).slice(0, 10); } catch (e) { /* без контрольных */ }
    return {
      ok: true, today: todayISO(), lite: !!this.lite, model: await this.aiModel(),
      ai: { fast: q.fast, smart: q.smart, photo: q.photo ?? PHOTO_LIMIT, gen: q.gen ?? GEN_LIMIT, limits: { fast: AI_MODELS.fast.limit, smart: AI_MODELS.smart.limit, photo: PHOTO_LIMIT, gen: GEN_LIMIT } },
      jobs: await this.jobsList(),
      exams: exams.map((e) => ({ id: e.id, kind: e.kind, subj: subjName(e.subj), date: e.date, human: humanDate(e.date), note: e.note || '', quiz: quizzes.find((x) => x.exam === e.id)?.id || null })),
      notes, pres, quizzes,
    };
  },

  // ---------- конспект от ИИ ----------
  // len: short | mid | full. Сразу отвечает номером работы, сам конспект пишется в фоне.
  async noteMake({ text, bookId, subj, noteId, len }) {
    const t = String(text || '').trim();
    if (!t && !noteId) return { ok: false, msg: 'Напиши тему или параграф: п24 био или «Фотосинтез».' };
    const L = NOTE_LEN[len] ? len : 'mid';
    const src = await this.studySource(t, { bookId, noteId, subj, max: L === 'full' ? 14000 : 9000 });
    if (src.ask) return { ok: false, ask: src.ask };
    if (src.error) return { ok: false, msg: src.error };
    const title = (src.title ? `${src.name} · ${src.title}` : t).slice(0, 100);
    return this.jobStart('note', title, async () => {
      const facts = await this.studyFacts(src, t, NOTE_LEN[L].wiki);
      const r = await this.studyAsk(`Сделай школьный конспект — «${NOTE_LEN[L].name}», примерно ${NOTE_LEN[L].words} слов. Понятно ученику, без воды, но со всей важной информацией темы.\n`
        + 'Формат (Markdown):\n## Коротко о главном — 2–3 предложения: о чём тема и почему это важно.\n'
        + `Дальше ${L === 'short' ? '2–4' : L === 'mid' ? '4–6' : '6–9'} разделов «## Название» по логике темы (понятия, причины, ход/процесс, примеры, значение — что подходит). `
        + 'В разделах — пункты «- …» и, где нужно, короткие абзацы. Термины — **жирным**, сразу с определением. Даты, имена, формулы, правила и примеры — обязательно, если они есть в теме.'
        + (L === 'full' ? ' Для каждого важного понятия — пример. Если есть сравнение или классификация — список «- вид: признаки».' : '')
        + '\n## Главное запомнить — 4–6 пунктов.\n## Проверь себя — 3–5 вопросов.\nБез вступления «вот конспект» и без заключения.'
        + this.srcPrompt(src, t, subj) + factsPrompt(facts), NOTE_LEN[L].max, [], true);
      if (r.error) return { ok: false, msg: r.error };
      const n = { id: newId(), kind: 'ai', title, subj: src.subj || subj || '', at: Date.now(), len: L, text: r.text.trim().slice(0, 20000),
        ...(facts.length ? { src: facts.map((f) => ({ t: f.title, u: f.url })) } : {}) };
      await this.s.put(`note:${n.id}`, n);
      await this.keepMax('note:', MAX.note);
      return { ok: true, note: n, left: r.left };
    });
  },

  // ---------- свой конспект: фото тетради ----------
  // bytes — JPEG из окна (уже сжатый). note — в какой конспект добавить (нет — новый)
  async photoAdd(bytes, { note, title, subj } = {}) {
    if (!bytes?.length) return { ok: false, msg: 'Пустой файл.' };
    if (bytes.length > PHOTO_MAX) return { ok: false, msg: 'Фото слишком большое.' };
    if (!(bytes[0] === 0xFF && bytes[1] === 0xD8) && !(bytes[0] === 0x89 && bytes[1] === 0x50)) return { ok: false, msg: 'Это не фото (нужен JPEG или PNG).' };
    let n = note ? await this.s.get(`note:${String(note).slice(0, 20)}`) : null;
    if (n && (n.photos || []).length >= 10) return { ok: false, msg: 'В одном конспекте до 10 фото.' };
    const pid = newId();
    const parts = Math.ceil(bytes.length / CHUNK);
    for (let i = 0; i < parts; i++) await this.s.put(`nimg:${pid}:${i}`, bytes.slice(i * CHUNK, (i + 1) * CHUNK));
    await this.s.put(`nimg:${pid}`, { id: pid, parts, size: bytes.length, mime: bytes[0] === 0x89 ? 'image/png' : 'image/jpeg' });
    if (!n) {
      n = { id: newId(), kind: 'photo', title: String(title || '').trim().slice(0, 100) || `Конспект ${humanDate(todayISO())}`, subj: String(subj || '').slice(0, 40), at: Date.now(), photos: [] };
      await this.keepMax('note:', MAX.note - 1);
    }
    n.photos = [...(n.photos || []), pid];
    n.ocrDone = false;
    await this.s.put(`note:${n.id}`, n);
    return { ok: true, note: n };
  },

  async photoBytes(pid) {
    const meta = await this.s.get(`nimg:${String(pid).slice(0, 20)}`);
    if (!meta) return null;
    const chunks = [];
    for (let i = 0; i < meta.parts; i++) chunks.push(await this.s.get(`nimg:${meta.id}:${i}`));
    const out = new Uint8Array(meta.size);
    let off = 0;
    for (const c of chunks) { const u = new Uint8Array(c); out.set(u, off); off += u.length; }
    return { bytes: out, mime: meta.mime };
  },

  async photoDelete(pid) {
    const meta = await this.s.get(`nimg:${String(pid).slice(0, 20)}`);
    if (!meta) return;
    for (let i = 0; i < meta.parts; i++) await this.s.delete(`nimg:${meta.id}:${i}`);
    await this.s.delete(`nimg:${meta.id}`);
  },

  // Модель с картинками: фото → текст. Сначала Llama 4 Scout, не вышло — Llama 3.2 Vision
  async visionRead(bytes, mime, prompt) {
    const url = `data:${mime};base64,${b64(bytes)}`;
    const pick = (r) => String(r?.response ?? r?.choices?.[0]?.message?.content ?? r?.result?.response ?? '').trim();
    try {
      const r = await this.env.AI.run(VISION, { messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url } }] }], max_tokens: 1500, temperature: 0.1 });
      const t = pick(r);
      if (t) return t;
    } catch (e) { console.log('vision', e.message || e); }
    const run = () => this.env.AI.run(VISION_OLD, { messages: [{ role: 'user', content: prompt }], image: url, max_tokens: 1500 });
    try {
      return pick(await run());
    } catch (e) {
      if (!/agree/i.test(String(e.message || e))) throw e;
      await this.env.AI.run(VISION_OLD, { prompt: 'agree' }).catch(() => {});
      return pick(await run());
    }
  },

  // Распознать фото конспекта (те, что ещё не распознаны). Каждое фото — одно распознавание из лимита фото.
  async noteOcr(id) {
    const n = await this.s.get(`note:${String(id).slice(0, 20)}`);
    if (!n) return { ok: false, msg: 'Конспект не найден.' };
    if (!this.env.AI) return { ok: false, msg: 'ИИ не подключён.' };
    const done = n.ocrParts || {};
    const todo = (n.photos || []).filter((p) => !done[p]);
    if (!todo.length) return { ok: true, note: n };
    let left = null;
    for (const p of todo) {
      const q = await this.aiQuota('take', 'photo');
      if (!q.ok) { if (Object.keys(done).length) break; return { ok: false, msg: `Распознавания фото на сегодня закончились (${PHOTO_LIMIT} в день на всех). Новые — в 05:00.` }; }
      left = q.photo;
      const img = await this.photoBytes(p);
      if (!img) continue;
      try {
        const t = await this.visionRead(img.bytes, img.mime, 'Это фото страницы школьной тетради (конспект, чаще всего на русском или узбекском). '
          + 'Перепиши текст точно, как написано, сохраняя строки, списки и формулы. Неразборчивое слово — [?]. Если на фото нет текста — напиши: НЕТ ТЕКСТА. '
          + 'Только текст, без пояснений.');
        if (!t) throw new Error('пустой ответ');
        done[p] = /^НЕТ ТЕКСТА/i.test(t) ? '' : t.slice(0, 6000);
      } catch (e) {
        await this.aiQuota('give', 'photo').catch(() => {});
        if (!Object.keys(done).length) return { ok: false, msg: `ИИ не смог прочитать фото: ${String(e.message || e).slice(0, 120)}` };
        break;
      }
    }
    n.ocrParts = done;
    n.ocr = (n.photos || []).map((p) => done[p]).filter((x) => x).join('\n\n').slice(0, 20000);
    n.ocrDone = (n.photos || []).every((p) => p in done);
    await this.s.put(`note:${n.id}`, n);
    return { ok: true, note: n, photoLeft: left };
  },

  // Коротко о конспекте (своём или от ИИ)
  async noteSum(id) {
    const n = await this.s.get(`note:${String(id).slice(0, 20)}`);
    const text = n && (n.ocr || n.text);
    if (!text) return { ok: false, msg: n ? 'Сначала распознай фото.' : 'Конспект не найден.' };
    const r = await this.studyAsk('Вот конспект ученика. Коротко перескажи его: 4–7 пунктов «- …», главное и термины. '
      + 'Если в конспекте есть ошибки по сути — отметь их в конце строкой «Проверь: …».\n\nКОНСПЕКТ:\n' + text.slice(0, 7000), 700);
    if (r.error) return { ok: false, msg: r.error };
    n.sum = r.text.trim().slice(0, 4000);
    await this.s.put(`note:${n.id}`, n);
    return { ok: true, note: n, left: r.left };
  },

  async noteEdit(id, { title, subj }) {
    const n = await this.s.get(`note:${String(id).slice(0, 20)}`);
    if (!n) return { ok: false, msg: 'Конспект не найден.' };
    if (title) n.title = String(title).trim().slice(0, 100);
    if (subj !== undefined) n.subj = String(subj).trim().slice(0, 40);
    await this.s.put(`note:${n.id}`, n);
    return { ok: true, note: n };
  },

  // ---------- презентация ----------
  // n — сколько слайдов с содержанием (3–20, свой выбор); картинки — из Википедии по запросу ИИ к каждому слайду
  async presMake({ text, bookId, subj, noteId, n = SLIDES.def }) {
    const t = String(text || '').trim();
    if (!t && !noteId) return { ok: false, msg: 'Напиши тему презентации.' };
    const cnt = Math.max(SLIDES.min, Math.min(SLIDES.max, Math.round(Number(n)) || SLIDES.def));
    const src = await this.studySource(t, { bookId, noteId, subj, max: 12000 });
    if (src.ask) return { ok: false, ask: src.ask };
    if (src.error) return { ok: false, msg: src.error };
    const from = src.title ? `${src.name} · ${src.title}` : '';
    return this.jobStart('pres', t || src.title, async () => {
      const facts = await this.studyFacts(src, t, 4000);
      const r = await this.studyAsk(`Сделай школьную презентацию: ровно ${cnt} слайдов с содержанием (титульный слайд делается сам — его не пиши). Формат строго такой:\n`
        + '# Название презентации\n## Заголовок слайда\n- пункт — полное информативное предложение (10–25 слов): факт, определение, дата, пример\n'
        + '> что сказать на этом слайде: 2–4 предложения, дополняют пункты, а не повторяют их\n@ картинка: 2–4 слова для поиска картинки в Википедии (что изображено) или «нет»\n'
        + 'На каждом слайде 4–6 пунктов. Порядок: введение (что это и зачем изучать), разделы по логике темы (понятия, причины, процесс, примеры, значение), '
        + 'последний слайд — «Вывод» (3–5 главных итогов). Не повторяйся, без пустых слайдов и без нумерации.'
        + this.srcPrompt(src, t, subj) + factsPrompt(facts), Math.min(7000, 500 + cnt * 300), [], true);
      if (r.error) return { ok: false, msg: r.error };
      const d = parseSlides(r.text);
      if (d.slides.length < 2) return { ok: false, msg: 'ИИ ответил не по формату — попробуй ещё раз.' };
      await this.presImages(d.slides);
      const p = { id: newId(), title: d.title || t || src.title, subj: src.subj || subj || '', at: Date.now(), slides: d.slides, from,
        ...(facts.length ? { src: facts.map((f) => ({ t: f.title, u: f.url })) } : {}) };
      await this.s.put(`pres:${p.id}`, p);
      await this.keepMax('pres:', MAX.pres);
      return { ok: true, pres: p, left: r.left };
    });
  },

  // картинки к слайдам: по 4 запроса за раз; одна и та же картинка дважды не ставится
  async presImages(slides) {
    const used = new Set();
    for (let i = 0; i < slides.length; i += 4) {
      const part = slides.slice(i, i + 4);
      const got = await Promise.all(part.map((s) => (s.q ? wikiImage(s.q, { fetchFn: this.http }).catch(() => null) : null)));
      part.forEach((s, k) => { const g = got[k]; if (g && wikiImgOk(g.u) && !used.has(g.u)) { used.add(g.u); s.img = { u: g.u, w: g.w, h: g.h }; } });
    }
  },

  // .pptx — в чат (в окне Telegram скачать файл нельзя везде одинаково, а в чате он открывается и пересылается)
  async presSend(id) {
    const p = await this.s.get(`pres:${String(id).slice(0, 20)}`);
    if (!p) return { ok: false, msg: 'Презентация не найдена.' };
    const pics = {}; // картинки слайдов (из Википедии) — внутрь файла
    await Promise.all(p.slides.map(async (sl, i) => {
      if (!sl.img || !wikiImgOk(sl.img.u)) return;
      try {
        const r = await this.http(sl.img.u, { headers: { 'User-Agent': 'ScheduleBot/1.0 (Telegram-бот для учёбы)' } });
        const ct = r.headers?.get?.('content-type') || '';
        if (!r.ok || !/image\/(jpeg|png)/.test(ct)) return;
        const b = new Uint8Array(await r.arrayBuffer());
        if (b.length < 2e6) pics[i] = { bytes: b, ext: /png/.test(ct) ? 'png' : 'jpeg', w: sl.img.w, h: sl.img.h };
      } catch (e) { /* без картинки */ }
    }));
    const bytes = buildPptx(p, pics);
    const name = `${String(p.title).replace(/[\\/:*?"<>|«»]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Презентация'}.pptx`;
    const r = await this.tg.sendFileBytes(this.owner, bytes, name, `📊 ${p.title}`.slice(0, 200), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    return r?.ok === false ? { ok: false, msg: 'Telegram не принял файл — попробуй ещё раз.' } : { ok: true };
  },

  // ---------- тест к СОР/СОЧ ----------
  async quizMake({ text, bookId, subj, noteId, exam }) {
    let t = String(text || '').trim();
    let ex = null;
    if (exam) {
      ex = (await this.exams().catch(() => [])).find((e) => e.id === exam) || null;
      if (ex && !t) t = `${subjName(ex.subj)}: ${ex.note || ''}`.trim();
      if (ex && !subj) subj = subjName(ex.subj);
    }
    if (!t && !noteId) return { ok: false, msg: 'Напиши тему или параграфы: п20-24 био.' };
    const src = await this.studySource(t, { bookId, noteId, subj, max: 12000 });
    if (src.ask) return { ok: false, ask: src.ask };
    if (src.error) return { ok: false, msg: src.error };
    const title = (ex ? `${ex.kind} · ${subjName(ex.subj)} · ${humanDate(ex.date)}` : (src.title ? `${src.name} · ${src.title}` : t)).slice(0, 100);
    return this.jobStart('quiz', title, async () => {
      const facts = await this.studyFacts(src, t, 3000);
      const ask = (strict) => this.studyAsk('Составь школьный тест из 10 вопросов для подготовки к контрольной. '
        + 'Ответь ТОЛЬКО JSON-массивом, без текста до и после, вот так:\n'
        + '[{"q":"вопрос","ok":"правильный ответ","no":["неправильный","неправильный","неправильный"],"why":"почему правильный ответ верный (одно предложение)"}]\n'
        + 'Вопросы — по главному в теме (понятия, факты, причины, примеры), разной трудности. Ровно один правильный ответ; неправильные — правдоподобные, '
        + 'той же длины и вида, что правильный. Ответы короткие (до 12 слов).' + (strict ? ' Строго соблюдай формат JSON.' : '')
        + this.srcPrompt(src, t, subj) + factsPrompt(facts), 3000, [], true);
      let r = await ask(false);
      if (r.error) return { ok: false, msg: r.error };
      let qs = parseQuiz(r.text);
      if (qs.length < 3) { // не по формату — ещё раз, построже (это ещё одна работа из лимита)
        const r2 = await ask(true);
        if (!r2.error) { r = r2; qs = parseQuiz(r2.text); }
      }
      if (qs.length < 3) { console.log('quiz bad', String(r.text).slice(0, 300)); return { ok: false, msg: 'ИИ ответил не по формату — попробуй ещё раз.' }; }
      const x = { id: newId(), title, subj: src.subj || subj || '', at: Date.now(), qs, tries: [], ...(ex ? { exam: ex.id } : {}) };
      await this.s.put(`quiz:${x.id}`, x);
      await this.keepMax('quiz:', MAX.quiz);
      return { ok: true, quiz: x, left: r.left };
    });
  },

  // miss — номера вопросов с ошибкой в этой попытке (для «Работы над ошибками»)
  async quizResult(id, ok, miss) {
    const x = await this.s.get(`quiz:${String(id).slice(0, 20)}`);
    if (!x) return { ok: false };
    x.tries = [...(x.tries || []), { at: Date.now(), ok: Math.max(0, Math.min(x.qs.length, Number(ok) || 0)) }].slice(-20);
    let m = [];
    try { m = JSON.parse(miss || '[]'); } catch (e) { /* нет */ }
    x.miss = [...new Set((Array.isArray(m) ? m : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < x.qs.length))];
    await this.s.put(`quiz:${x.id}`, x);
    return { ok: true, quiz: x };
  },

  // «Работа над ошибками» — вопросы, где ошибся в последней попытке каждого теста (ИИ не нужен). → до 15 вопросов
  async quizMistakes() {
    const all = (await this.listPrefix('quiz:')).sort((a, b) => a.at - b.at);
    const qs = [];
    for (const x of all) for (const i of x.miss || []) if (x.qs[i]) qs.push({ ...x.qs[i], from: { id: x.id, i }, title: x.title });
    return { ok: true, quiz: { id: 'mist', title: 'Работа над ошибками', qs: qs.slice(0, 15), total: qs.length } };
  },

  // ответил верно на ошибку — она уходит из «Работы над ошибками». fixed: JSON [{ id, i }]
  async quizFix(fixed) {
    let list = [];
    try { list = JSON.parse(fixed || '[]'); } catch (e) { /* нет */ }
    const by = {};
    for (const f of Array.isArray(list) ? list.slice(0, 30) : []) (by[String(f?.id).slice(0, 20)] ||= new Set()).add(Number(f?.i));
    for (const [id, set] of Object.entries(by)) {
      const x = await this.s.get(`quiz:${id}`);
      if (!x?.miss) continue;
      x.miss = x.miss.filter((i) => !set.has(i));
      await this.s.put(`quiz:${id}`, x);
    }
    return this.studyHome();
  },

  // ---------- чат с ИИ (владелец, 05.12: чат — в окне, в боте только разовые вопросы) ----------
  // Историю хранит окно и присылает с каждым вопросом (последние 6 вопросов и ответов). → { ok, text, book, left }
  async studyChat(text, hist) {
    const q = String(text || '').trim().slice(0, 1500);
    if (!q) return { ok: false, msg: 'Напиши вопрос.' };
    if (!this.env.AI) return { ok: false, msg: 'ИИ не подключён.' };
    if (isCodeAsk(q)) return { ok: true, text: NO_CODE.replace(/^🤖\s*/, ''), free: true };
    let h = [];
    try { h = JSON.parse(hist || '[]'); } catch (e) { /* пусто */ }
    h = (Array.isArray(h) ? h : []).filter((x) => (x?.role === 'user' || x?.role === 'assistant') && typeof x.content === 'string')
      .slice(-CHAT_KEEP).map((x) => ({ role: x.role, content: x.content.slice(0, x.role === 'user' ? 1500 : KEEP_ANSWER) }));
    const p = await this.aiPrompt(q); // «расскажи 11 тему по огп», «стр 76 по химии сделай задания» — с текстом учебника
    if (p.miss) return { ok: true, text: p.miss, free: true };
    // «что такое алкены», «объясни…» — выдержки из Википедии (владелец: «даёшь ему инфу с поиска и он собственную тоже, но чтобы ничего не придумывал»)
    const facts = !p.head && wantsFacts(q) ? await wikiFacts(q, { n: 2, chars: 1500, fetchFn: this.http }) : [];
    const r = await this.studyAsk(p.content + factsPrompt(facts), 900, h);
    if (r.error) return { ok: false, msg: r.error };
    return { ok: true, text: r.text.trim(), book: strip(p.head).trim(), left: r.left, model: r.model, src: facts.map((f) => ({ t: f.title, u: f.url })) };
  },

  // ---------- запросы из окна ----------
  async studyApi(b) {
    const id = String(b.id || '').slice(0, 20);
    const get = async (p) => (await this.s.get(`${p}${id}`)) || null;
    switch (b.act) {
      case 'home': return this.studyHome();
      case 'chat': return this.studyChat(b.text, b.hist);
      case 'model': {
        if (!AI_MODELS[b.text]) return { ok: false };
        await this.s.put('settings', { ...(await this.settings()), aiModel: b.text });
        return this.studyHome();
      }
      case 'note': { const n = await get('note:'); return n ? { ok: true, note: n } : { ok: false, msg: 'Конспект не найден.' }; }
      case 'nmake': return this.noteMake(b);
      case 'nocr': case 'nsum': { // в фоне: можно уйти на другую вкладку
        const n = await get('note:');
        if (!n) return { ok: false, msg: 'Конспект не найден.' };
        return this.jobStart(b.act === 'nocr' ? 'ocr' : 'sum', n.title, () => (b.act === 'nocr' ? this.noteOcr(id) : this.noteSum(id)));
      }
      case 'jobs': return { ok: true, jobs: await this.jobsList() };
      case 'jseen': { const j = await get('job:'); if (j && j.st !== 'run') await this.s.delete(`job:${id}`); return { ok: true, jobs: await this.jobsList() }; }
      case 'nedit': return this.noteEdit(id, b);
      case 'ndel': await this.studyDelete('note:', id); return this.studyHome();
      case 'pres': { const p = await get('pres:'); return p ? { ok: true, pres: p } : { ok: false, msg: 'Презентация не найдена.' }; }
      case 'pmake': return this.presMake(b);
      case 'psend': return this.presSend(id);
      case 'pdel': await this.studyDelete('pres:', id); return this.studyHome();
      case 'quiz': { const x = await get('quiz:'); return x ? { ok: true, quiz: x } : { ok: false, msg: 'Тест не найден.' }; }
      case 'qmake': return this.quizMake(b);
      case 'qres': return this.quizResult(id, b.score, b.list);
      case 'mist': return this.quizMistakes();
      case 'qfix': return this.quizFix(b.list);
      case 'qdel': await this.studyDelete('quiz:', id); return this.studyHome();
      case 'terms': { // термины для «Слов»: из темы/параграфа или из конспекта
        if (b.noteId) {
          const src = await this.studySource('', { noteId: b.noteId });
          if (src.error) return { ok: false, msg: src.error };
          return this.termsFind(`конспект «${src.title}»`, src.subj, src);
        }
        return this.termsFind(b.text, b.subj, null, b.bookId);
      }
      default: return { ok: false, msg: 'Неизвестный запрос.' };
    }
  },
};
