// Слова: данные для мини-приложения «Слова» (окно /words, src/words_app.js).
// Упражнения идут в самом окне, бот хранит слова, считает повторения по интервалам (как карточки Лейтнера:
// знаешь — следующее повторение позже, ошибся — снова завтра), статистику и серию дней (как в Duolingo).
// Слова живут в ячейке человека (word:<id>), у каждого пользователя свои. Статистика — wstat.
// Термины (владелец, 04.12: «повторять их надо отдельно от слов») — те же карточки с языком 'tm':
// термин — определение — предмет (subj). Из параграфа их выбирает ИИ (общий лимит, один запрос).
import { todayISO, addDays } from './time.js';

// Через сколько дней повторить слово после верного ответа (кривая забывания: без повторов за 1–3 дня забывается
// большая часть, повтор «через день, через 3, через неделю, через 2–3 недели…» держит слово в памяти)
const STEPS = [0, 1, 3, 7, 16, 35, 75, 150];
export const PACK_MAX = 15; // сколько слов в «паке на сегодня»

// Пак на сегодня: только слова, которым пора (дольше всех ждут, чаще ошибался, слабее выучены — первыми)
export function packOf(words, today) {
  return words.filter((w) => w.due <= today)
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (b.bad || 0) - (a.bad || 0) || a.box - b.box)
    .slice(0, PACK_MAX);
}
const MAX_WORDS = 1000;
// языки слов (перевод — всегда на русский). Коды — как у переводчика m2m100.
export const WORD_LANGS = ['en', 'de', 'fr', 'es', 'it', 'tr', 'uz', 'ko', 'zh', 'ja', 'ar'];
export const TERM = 'tm'; // «язык» терминов
const LIM = { w: 60, tr: 80 }, TLIM = { w: 80, tr: 300 }; // длина: слово/перевод и термин/определение
const TR_MODEL = '@cf/meta/m2m100-1.2b'; // запасной переводчик (слова переводит плохо: «set off» → «стойка off»)
const LLM = '@cf/meta/llama-3.1-8b-instruct-fast'; // словарь и примеры: маленькая быстрая модель, общий лимит ИИ не тратит
const LLM_DAY = 200; // запросов к ней в день на одного человека
// «с английского» — для подсказки модели
const FROM = { en: 'английского', de: 'немецкого', fr: 'французского', es: 'испанского', it: 'итальянского', tr: 'турецкого', uz: 'узбекского', ko: 'корейского', zh: 'китайского', ja: 'японского', ar: 'арабского' };
const IN = { en: 'английском', de: 'немецком', fr: 'французском', es: 'испанском', it: 'итальянском', tr: 'турецком', uz: 'узбекском', ko: 'корейском', zh: 'китайском', ja: 'японском', ar: 'арабском' };
const clean = (x) => String(x || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/[«»"*_`]/g, '').trim();

// Ответ модели «отправляться, вызывать, пускаться в путь» → варианты перевода
export function parseVariants(text, word) {
  const line = clean(text).split('\n').map((x) => x.trim()).find((x) => x) || '';
  const caps = word && word === word.toUpperCase() && /[A-ZА-Я]/.test(word);
  const out = [];
  for (let v of line.replace(/^(перевод|ответ)\s*:\s*/i, '').split(/[,;\/]| или /)) {
    v = v.replace(/\(.*?\)/g, '').replace(/[.!]+$/, '').trim();
    if (!caps) v = v.toLowerCase();
    if (v && v.length <= 40 && !/[a-z]{3,}/i.test(v) && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 3);
}

// Ответ модели «apple | I eat an apple. | Я ем яблоко.» по строкам → { слово: {s, t} }
export function parseExamples(text) {
  const out = {};
  for (const line of clean(text).split('\n')) {
    const p = line.split('|').map((x) => x.trim().replace(/^\d+[.)]\s*/, ''));
    if (p.length >= 3 && p[0] && p[1] && p[2]) out[nrm(p[0])] = { s: p[1].slice(0, 160), t: p[2].slice(0, 160) };
  }
  return out;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const nrm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const langOf = (l) => (WORD_LANGS.includes(l) || l === TERM ? l : 'en');

// «apple — яблоко», «apple - яблоко», «apple = яблоко», «apple: яблоко»; по строкам или через «;»
// термины (term = true): «Фотосинтез — образование…»; определение длинное, «;» внутри него не режем
export function parseWordLines(text, term = false) {
  const L = term ? TLIM : LIM;
  const out = [];
  const re1 = new RegExp(`^(.{1,${L.w}}?)\\s+[—–=:-]\\s+(.{1,${L.tr}})$`), re2 = new RegExp(`^(.{1,${L.w}}?)\\s*[—–=]\\s*(.{1,${L.tr}})$`);
  for (const line of String(text || '').split(term ? /\n+/ : /[\n;]+/)) {
    const t = line.trim().replace(/^\d+[.)]\s*/, '').replace(/^[•*-]\s*/, '').replace(/\*\*/g, '');
    const m = t.match(re1) || t.match(re2);
    if (m && m[1].trim() && m[2].trim()) out.push({ w: m[1].trim().replace(/[.:]+$/, ''), tr: m[2].trim() });
  }
  return out.slice(0, 100);
}

// Серия дней: сколько дней подряд занимался (сегодня ещё не занимался — считаем до вчера)
export function streakOf(days, today) {
  let d = days[today]?.n ? today : addDays(today, -1);
  let n = 0;
  while (days[d]?.n) { n++; d = addDays(d, -1); }
  return n;
}

export const wordMethods = {
  async allWords() { return this.listPrefix('word:'); },

  async wordStat() { return (await this.s.get('wstat')) || { days: {}, best: 0 }; },

  // отметить в статистике дня: n — ответов, ok — верных, add — добавлено слов
  async wordStatAdd(patch) {
    const st = await this.wordStat();
    const t = todayISO();
    const day = st.days[t] || { n: 0, ok: 0, add: 0 };
    for (const [k, v] of Object.entries(patch)) day[k] = (day[k] || 0) + v;
    st.days[t] = day;
    const keep = addDays(t, -120); // храним 120 дней
    for (const d of Object.keys(st.days)) if (d < keep) delete st.days[d];
    st.best = Math.max(st.best || 0, streakOf(st.days, t));
    await this.s.put('wstat', st);
    return st;
  },

  // extra: subj — предмет термина, src — откуда пак (например, «Английский · Unit 4»)
  async addWords(list, lang = 'en', extra = {}) {
    const all = await this.allWords();
    const have = new Set(all.map((w) => `${langOf(w.lang)}:${nrm(w.w)}`));
    const L = langOf(lang) === TERM ? TLIM : LIM;
    const subj = String(extra.subj || '').trim().slice(0, 40), src = String(extra.src || '').trim().slice(0, 60);
    let added = 0;
    for (const x of list) {
      const key = `${langOf(lang)}:${nrm(x.w)}`;
      if (!String(x.w || '').trim() || !String(x.tr || '').trim() || have.has(key) || all.length + added >= MAX_WORDS) continue;
      const w = { id: newId(), w: String(x.w).trim().slice(0, L.w), tr: String(x.tr).trim().slice(0, L.tr), lang: langOf(lang), box: 0, due: todayISO(), at: Date.now(), ok: 0, bad: 0,
        ...(subj || x.subj ? { subj: subj || String(x.subj).slice(0, 40) } : {}), ...(src ? { src } : {}) };
      await this.s.put(`word:${w.id}`, w);
      have.add(key);
      added++;
    }
    if (added) await this.wordStatAdd({ add: added });
    return added;
  },

  async wordsList() {
    const t = todayISO();
    if (!(await this.s.get('mig:wtr'))) { // прежний кэш переводов (переводил плохо) — убрать один раз
      for (const k of (await this.s.list({ prefix: 'wtr:' })).keys()) await this.s.delete(k);
      await this.s.put('mig:wtr', true);
    }
    const words = (await this.allWords()).map(({ id, w, tr, lang, box, due, ok, bad, ex, subj, src }) => ({ id, w, tr, lang: langOf(lang), box, due, ok, bad, ex, subj, src }))
      .sort((a, b) => a.w.localeCompare(b.w));
    const st = await this.wordStat();
    const days = Object.entries(st.days).map(([d, v]) => ({ d, ...v })); // все хранимые (до 120 дней) — для календаря серии
    const sum = Object.values(st.days).reduce((a, v) => ({ n: a.n + (v.n || 0), ok: a.ok + (v.ok || 0) }), { n: 0, ok: 0 });
    return {
      today: t, words,
      stat: { streak: streakOf(st.days, t), best: st.best || 0, day: st.days[t] || { n: 0, ok: 0, add: 0 }, days, answers: sum.n, right: sum.ok },
    };
  },

  // Для сводки: сколько слов пора повторить (и в каком языке больше всего)
  async wordsDue() {
    const today = todayISO();
    const all = await this.allWords();
    const due = all.filter((w) => w.due <= today);
    const by = {};
    for (const w of due) by[langOf(w.lang)] = (by[langOf(w.lang)] || 0) + 1;
    const lang = Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || langOf(all[0]?.lang);
    return { n: due.length, total: all.length, lang };
  },

  // Своя маленькая модель: свой дневной лимит (общий лимит вопросов к ИИ не трогает)
  async wordLlm(user, max = 120) {
    const d = todayISO();
    const q = (await this.s.get('wllm')) || {};
    const n = q.d === d ? q.n : 0;
    if (n >= LLM_DAY) throw new Error('лимит');
    await this.s.put('wllm', { d, n: n + 1 });
    const r = await this.env.AI.run(LLM, { messages: [{ role: 'user', content: user }], max_tokens: max, temperature: 0.2 });
    return r?.response ?? r?.choices?.[0]?.message?.content ?? '';
  },

  // Подсказка перевода на русский: 1–3 варианта как в словаре. Не вышло — переводчик m2m100. Ошибка — без подсказки.
  async wordTranslate(text, from) {
    const t = String(text || '').trim().slice(0, 80);
    if (!t || !this.env.AI) return { ok: false };
    const l = langOf(from);
    const key = `wtr2:${l}:${nrm(t)}`.slice(0, 120);
    const hit = await this.s.get(key);
    if (hit) return { ok: true, tr: hit[0], alts: hit };
    let alts = [];
    try {
      alts = parseVariants(await this.wordLlm(`Ты словарь. Переведи с ${FROM[l]} на русский: «${t}». `
        + 'Ответь одной строкой: 1–3 самых частых перевода через запятую, строчными буквами, без пояснений. '
        + 'Фразовые глаголы и выражения переводи по смыслу, а не по словам.'), t);
    } catch (e) { /* дальше — запасной переводчик */ }
    if (!alts.length) {
      try {
        const r = await this.env.AI.run(TR_MODEL, { text: t, source_lang: l, target_lang: 'ru' });
        alts = parseVariants(r?.translated_text || r?.result?.translated_text || '', t).slice(0, 1);
      } catch (e) { /* без подсказки */ }
    }
    if (!alts.length) return { ok: false };
    await this.s.put(key, alts);
    return { ok: true, tr: alts[0], alts };
  },

  // Пак слов из другой части бота (книги: vocabulary из учебника) — сразу в «Слова». → сколько добавлено
  // list: [{ w, tr }], lang: 'en' и т.д., title — откуда («Английский · Unit 4»)
  async wordsAddPack(list, lang = 'en', title = '') {
    return this.addWords((Array.isArray(list) ? list : []).slice(0, 200), lang, { src: title });
  },

  // Термины по теме: «п24 био» — из текста учебника (только у владельца: книги есть только у него),
  // иначе по названию темы. Один запрос к ИИ (общий лимит). → { ok, list: [{w, tr}], subj, from } | { ok: false, msg }
  // given — уже готовый источник (конспект), bookId — выбранная книга, если по запросу их несколько
  async termsFind(text, subjHint = '', given = null, bookId = '') {
    const t = String(text || '').trim().slice(0, 200);
    if (!t) return { ok: false, msg: 'Напиши тему или параграф: п24 био' };
    if (!this.env.AI) return { ok: false, msg: 'ИИ не подключён.' };
    const src = given || await this.studySource(t, { bookId, subj: subjHint });
    if (src.ask) return { ok: false, ask: src.ask, msg: 'Из какой книги?' };
    if (src.error) return { ok: false, msg: src.error };
    const r = await this.aiAsk(`Выпиши из ${src.text ? 'текста учебника' : 'темы'} основные термины с короткими определениями для школьника (до 15 штук). `
      + 'Каждый термин — с новой строки строго в виде: Термин — определение (одно предложение, до 25 слов). Без нумерации, без вступления и выводов. '
      + 'Только термины и понятия этой темы (не имена людей и не даты).'
      + this.srcPrompt(src, t, subjHint),
    { max: 900 }).catch((e) => ({ error: e }));
    if (r.error) return { ok: false, msg: `ИИ не ответил: ${String(r.error.message || r.error).slice(0, 120)}` };
    if (r.limit) return { ok: false, msg: 'Запросы к ИИ на сегодня закончились.' };
    const list = parseWordLines(r.text, true).filter((x) => x.w.split(/\s+/).length <= 6);
    if (!list.length) return { ok: false, msg: 'ИИ не нашёл терминов — попробуй другую тему.' };
    return { ok: true, list, subj: src.subj || subjHint || '', from: src.title ? `${src.name} · ${src.title}` : t, left: r.left };
  },

  // Примеры «слово в предложении» для упражнения: делаем один раз и храним в слове (ex)
  async wordExamples(ids) {
    const words = [];
    for (const id of (Array.isArray(ids) ? ids : []).slice(0, 8)) {
      const wd = await this.s.get(`word:${String(id).slice(0, 20)}`);
      if (wd && !wd.ex) words.push(wd);
    }
    const got = {};
    if (!words.length || !this.env.AI) return { ok: true, ex: got };
    const byLang = {};
    for (const wd of words) (byLang[langOf(wd.lang)] ||= []).push(wd);
    for (const [l, list] of Object.entries(byLang)) {
      let parsed = {};
      try {
        parsed = parseExamples(await this.wordLlm(`Для каждого слова придумай простое предложение на ${IN[l]} языке (5–10 слов) для школьника. `
          + 'Слово должно стоять в предложении точно в таком виде, как дано. '
          + 'Ответ — по строке на слово, без нумерации: слово | предложение | перевод предложения на русский.\n'
          + list.map((wd) => `${wd.w} (${wd.tr})`).join('\n'), 60 * list.length + 40));
      } catch (e) { continue; }
      for (const wd of list) {
        const ex = parsed[nrm(wd.w)];
        if (!ex) continue;
        await this.s.put(`word:${wd.id}`, { ...wd, ex });
        got[wd.id] = ex;
      }
    }
    return { ok: true, ex: got };
  },

  // Запросы из окна «Слова»: list — всё; add — строками; add1 — одно слово; del — удалить;
  // res — ответ в упражнении; tr — подсказка перевода
  async wordsApi({ act, text, id, ok, w, tr, lang, subj }) {
    const term = lang === TERM;
    if (act === 'add') {
      const list = parseWordLines(text, term);
      if (!list.length) return { ok: false, msg: term ? 'Не понял. Пиши так: Фотосинтез — образование веществ на свету (каждый термин с новой строки).' : 'Не понял. Пиши так: apple — яблоко (каждое слово с новой строки).' };
      const added = await this.addWords(list, lang, { subj });
      return { ok: true, added, skipped: list.length - added, ...(await this.wordsList()) };
    }
    if (act === 'add1') {
      if (!String(w || '').trim() || !String(tr || '').trim()) return { ok: false, msg: term ? 'Нужно и термин, и определение.' : 'Нужно и слово, и перевод.' };
      const added = await this.addWords([{ w: String(w).trim(), tr: String(tr).trim() }], lang, { subj });
      return { ok: true, added, skipped: 1 - added, ...(await this.wordsList()) };
    }
    if (act === 'terms') return this.termsFind(text, subj, null, Array.isArray(id) ? '' : id);
    if (act === 'addt') { // выбранные термины из найденных ИИ: text — JSON [{w, tr}]
      let list = [];
      try { list = JSON.parse(text); } catch (e) { /* пусто */ }
      if (!Array.isArray(list) || !list.length) return { ok: false, msg: 'Ничего не выбрано.' };
      const added = await this.addWords(list.slice(0, 30), TERM, { subj });
      return { ok: true, added, skipped: Math.min(list.length, 30) - added, ...(await this.wordsList()) };
    }
    if (act === 'tr') return this.wordTranslate(text, lang);
    if (act === 'ex') return this.wordExamples(id);
    if (act === 'del') {
      if (id) await this.s.delete(`word:${String(id).slice(0, 20)}`);
      return { ok: true, ...(await this.wordsList()) };
    }
    if (act === 'res') {
      const wd = await this.s.get(`word:${String(id).slice(0, 20)}`);
      if (!wd) return { ok: false };
      const box = ok ? Math.min(wd.box + 1, STEPS.length - 1) : 0;
      const upd = { ...wd, box, due: addDays(todayISO(), ok ? STEPS[box] : 1), ok: wd.ok + (ok ? 1 : 0), bad: wd.bad + (ok ? 0 : 1) };
      await this.s.put(`word:${wd.id}`, upd);
      const st = await this.wordStatAdd({ n: 1, ok: ok ? 1 : 0 });
      return { ok: true, box, due: upd.due, streak: streakOf(st.days, todayISO()), day: st.days[todayISO()] };
    }
    return { ok: true, ...(await this.wordsList()) };
  },
};
