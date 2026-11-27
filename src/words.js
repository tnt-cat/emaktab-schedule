// Слова: данные для мини-приложения «Слова» (окно /words, src/words_app.js).
// Упражнения идут в самом окне, бот хранит слова, считает повторения по интервалам (как карточки Лейтнера:
// знаешь — следующее повторение позже, ошибся — снова завтра), статистику и серию дней (как в Duolingo).
// Слова живут в ячейке человека (word:<id>), у каждого пользователя свои. Статистика — wstat.
import { todayISO, addDays } from './time.js';

const STEPS = [0, 1, 2, 4, 7, 15, 30, 60];
const MAX_WORDS = 1000;
// языки слов (перевод — всегда на русский). Коды — как у переводчика m2m100.
export const WORD_LANGS = ['en', 'de', 'fr', 'es', 'it', 'tr', 'uz', 'ko', 'zh', 'ja', 'ar'];
const TR_MODEL = '@cf/meta/m2m100-1.2b';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const nrm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const langOf = (l) => (WORD_LANGS.includes(l) ? l : 'en');

// «apple — яблоко», «apple - яблоко», «apple = яблоко», «apple: яблоко»; по строкам или через «;»
export function parseWordLines(text) {
  const out = [];
  for (const line of String(text || '').split(/[\n;]+/)) {
    const m = line.trim().replace(/^\d+[.)]\s*/, '').replace(/^[•*-]\s*/, '').match(/^(.{1,60}?)\s+[—–=:-]\s+(.{1,80})$/) || line.trim().match(/^(.{1,60}?)\s*[—–=]\s*(.{1,80})$/);
    if (m && m[1].trim() && m[2].trim()) out.push({ w: m[1].trim().replace(/\*\*/g, ''), tr: m[2].trim().replace(/\*\*/g, '') });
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

  async addWords(list, lang = 'en') {
    const all = await this.allWords();
    const have = new Set(all.map((w) => `${langOf(w.lang)}:${nrm(w.w)}`));
    let added = 0;
    for (const x of list) {
      const key = `${langOf(lang)}:${nrm(x.w)}`;
      if (have.has(key) || all.length + added >= MAX_WORDS) continue;
      const w = { id: newId(), w: x.w.slice(0, 60), tr: x.tr.slice(0, 80), lang: langOf(lang), box: 0, due: todayISO(), at: Date.now(), ok: 0, bad: 0 };
      await this.s.put(`word:${w.id}`, w);
      have.add(key);
      added++;
    }
    if (added) await this.wordStatAdd({ add: added });
    return added;
  },

  async wordsList() {
    const t = todayISO();
    const words = (await this.allWords()).map(({ id, w, tr, lang, box, due, ok, bad }) => ({ id, w, tr, lang: langOf(lang), box, due, ok, bad }))
      .sort((a, b) => a.w.localeCompare(b.w));
    const st = await this.wordStat();
    const days = Object.entries(st.days).filter(([d]) => d >= addDays(t, -27)).map(([d, v]) => ({ d, ...v }));
    const sum = Object.values(st.days).reduce((a, v) => ({ n: a.n + (v.n || 0), ok: a.ok + (v.ok || 0) }), { n: 0, ok: 0 });
    return {
      today: t, words,
      stat: { streak: streakOf(st.days, t), best: st.best || 0, day: st.days[t] || { n: 0, ok: 0, add: 0 }, days, answers: sum.n, right: sum.ok },
    };
  },

  // Подсказка перевода (переводчик Cloudflare, на русский). Ошибка — просто без подсказки.
  async wordTranslate(text, from) {
    const t = String(text || '').trim().slice(0, 80);
    if (!t || !this.env.AI) return { ok: false };
    const key = `wtr:${langOf(from)}:${nrm(t)}`.slice(0, 120);
    const hit = await this.s.get(key);
    if (hit) return { ok: true, tr: hit };
    try {
      const r = await this.env.AI.run(TR_MODEL, { text: t, source_lang: langOf(from), target_lang: 'ru' });
      const tr = String(r?.translated_text || r?.result?.translated_text || '').trim().slice(0, 80);
      if (!tr) return { ok: false };
      await this.s.put(key, tr);
      return { ok: true, tr };
    } catch (e) {
      return { ok: false };
    }
  },

  // Запросы из окна «Слова»: list — всё; add — строками; add1 — одно слово; del — удалить;
  // res — ответ в упражнении; tr — подсказка перевода
  async wordsApi({ act, text, id, ok, w, tr, lang }) {
    if (act === 'add') {
      const list = parseWordLines(text);
      if (!list.length) return { ok: false, msg: 'Не понял. Пиши так: apple — яблоко (каждое слово с новой строки).' };
      const added = await this.addWords(list, lang);
      return { ok: true, added, skipped: list.length - added, ...(await this.wordsList()) };
    }
    if (act === 'add1') {
      if (!String(w || '').trim() || !String(tr || '').trim()) return { ok: false, msg: 'Нужно и слово, и перевод.' };
      const added = await this.addWords([{ w: String(w).trim(), tr: String(tr).trim() }], lang);
      return { ok: true, added, skipped: 1 - added, ...(await this.wordsList()) };
    }
    if (act === 'tr') return this.wordTranslate(text, lang);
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
