// Слова: данные для мини-приложения «Слова» (окно /words, src/words_app.js).
// Упражнения идут в самом окне, бот только хранит слова и считает повторения по интервалам
// (как карточки Лейтнера): знаешь — следующее повторение позже, ошибся — снова завтра.
// Слова живут в ячейке человека (word:<id>), у каждого пользователя свои.
import { todayISO, addDays } from './time.js';

const STEPS = [0, 1, 2, 4, 7, 15, 30, 60];
const MAX_WORDS = 1000;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const nrm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9'\s-]/g, '').replace(/\s+/g, ' ').trim();

// «apple — яблоко», «apple - яблоко», «apple = яблоко», «apple: яблоко»; по строкам или через «;»
export function parseWordLines(text) {
  const out = [];
  for (const line of String(text || '').split(/[\n;]+/)) {
    const m = line.trim().replace(/^\d+[.)]\s*/, '').replace(/^[•*-]\s*/, '').match(/^(.{1,60}?)\s+[—–=:-]\s+(.{1,80})$/) || line.trim().match(/^(.{1,60}?)\s*[—–=]\s*(.{1,80})$/);
    if (m && m[1].trim() && m[2].trim()) out.push({ w: m[1].trim().replace(/\*\*/g, ''), tr: m[2].trim().replace(/\*\*/g, '') });
  }
  return out.slice(0, 100);
}

export const wordMethods = {
  async allWords() { return this.listPrefix('word:'); },

  async addWords(list) {
    const all = await this.allWords();
    const have = new Map(all.map((w) => [nrm(w.w), w]));
    let added = 0;
    for (const x of list) {
      if (have.has(nrm(x.w)) || all.length + added >= MAX_WORDS) continue;
      const w = { id: newId(), w: x.w.slice(0, 60), tr: x.tr.slice(0, 80), box: 0, due: todayISO(), at: Date.now(), ok: 0, bad: 0 };
      await this.s.put(`word:${w.id}`, w);
      have.set(nrm(w.w), w);
      added++;
    }
    return added;
  },

  async wordsList() {
    const words = (await this.allWords()).map(({ id, w, tr, box, due, ok, bad }) => ({ id, w, tr, box, due, ok, bad }))
      .sort((a, b) => a.w.localeCompare(b.w));
    return { today: todayISO(), words };
  },

  // Запросы из окна «Слова»: list — все слова; add — добавить строками; del — удалить; res — ответ в упражнении
  async wordsApi({ act, text, id, ok }) {
    if (act === 'add') {
      const list = parseWordLines(text);
      if (!list.length) return { ok: false, msg: 'Не понял. Пиши так: apple — яблоко (каждое слово с новой строки).' };
      const added = await this.addWords(list);
      return { ok: true, added, skipped: list.length - added, ...(await this.wordsList()) };
    }
    if (act === 'del') {
      if (id) await this.s.delete(`word:${String(id).slice(0, 20)}`);
      return { ok: true, ...(await this.wordsList()) };
    }
    if (act === 'res') {
      const w = await this.s.get(`word:${String(id).slice(0, 20)}`);
      if (!w) return { ok: false };
      const box = ok ? Math.min(w.box + 1, STEPS.length - 1) : 0;
      const upd = { ...w, box, due: addDays(todayISO(), ok ? STEPS[box] : 1), ok: w.ok + (ok ? 1 : 0), bad: w.bad + (ok ? 0 : 1) };
      await this.s.put(`word:${w.id}`, upd);
      return { ok: true, box, due: upd.due };
    }
    return { ok: true, ...(await this.wordsList()) };
  },
};
