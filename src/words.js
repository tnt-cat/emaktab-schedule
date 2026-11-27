// Тренажёр слов: карточки, тест на 4 варианта, написать, собрать из букв, на слух.
// Повторение по интервалам (как карточки Лейтнера): знаешь — следующее позже, ошибся — снова завтра.
import { esc } from './render.js';
import { todayISO, addDays } from './time.js';
import { aiHtml } from './ai.js';
import { parseBookText, qDecode } from '../books/books.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const STEPS = [0, 1, 2, 4, 7, 15, 30, 60];
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const nrm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9'\s-]/g, '').replace(/\s+/g, ' ').trim();
const shuffle = (a) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const latin = (w) => /^[a-z' -]+$/i.test(w);

// «apple — яблоко», «apple - яблоко», «apple = яблоко», «apple: яблоко»; по строкам или через «;»
export function parseWordLines(text) {
  const out = [];
  for (const line of String(text || '').split(/[\n;]+/)) {
    const m = line.trim().replace(/^\d+[.)]\s*/, '').replace(/^[•*-]\s*/, '').match(/^(.{1,60}?)\s+[—–=:-]\s+(.{1,80})$/) || line.trim().match(/^(.{1,60}?)\s*[—–=]\s*(.{1,80})$/);
    if (m && m[1].trim() && m[2].trim()) out.push({ w: m[1].trim().replace(/\*\*/g, ''), tr: m[2].trim().replace(/\*\*/g, '') });
  }
  return out.slice(0, 100);
}

// почти правильно: одна опечатка в слове от 5 букв
function close(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

export const wordMethods = {
  async allWords() { return this.listPrefix('word:'); },

  async wordsDue() {
    const t = todayISO();
    return (await this.allWords()).filter((w) => w.due <= t).length;
  },

  async addWords(list, src = '') {
    const have = new Map((await this.allWords()).map((w) => [nrm(w.w), w]));
    let added = 0;
    for (const x of list) {
      if (have.has(nrm(x.w))) continue;
      const w = { id: newId(), w: x.w.slice(0, 60), tr: x.tr.slice(0, 80), box: 0, due: todayISO(), at: Date.now(), ok: 0, bad: 0, ...(src ? { src } : {}) };
      await this.s.put(`word:${w.id}`, w);
      have.set(nrm(w.w), w);
      added++;
    }
    return added;
  },

  // «слова: apple — яблоко», «слова п5 англ», «удали слово apple», «слова»
  async onWordsText(text) {
    const t = String(text || '').trim();
    let m = t.match(/^(?:удали(?:ть)?|убери)\s+слово\s+(.+)$/i);
    if (m) {
      const w = (await this.allWords()).find((x) => nrm(x.w) === nrm(m[1]) || nrm(x.tr) === nrm(m[1]));
      if (!w) return void await this.reply('Такого слова нет.') || true;
      await this.s.delete(`word:${w.id}`);
      return void await this.reply(`🗑 Убрал: ${esc(w.w)} — ${esc(w.tr)}`) || true;
    }
    m = t.match(/^(?:слова|слово|выучить слова?|новые слова)\s*[:\-—]?\s*([\s\S]*)$/i);
    if (!m) return false;
    const rest = m[1].trim();
    if (!rest) { const sc = await this.wordsMenu(); await this.reply(sc.text, sc.markup); return true; }
    const list = parseWordLines(rest);
    if (list.length) {
      const n = await this.addWords(list);
      await this.reply(`🔤 Добавил слов: ${n}${n < list.length ? ` (повторы пропустил: ${list.length - n})` : ''}.`, kb([[btn('▶️ Учить', 'wd:go'), btn('🔤 Слова', 'wd:')]]));
      return true;
    }
    // «слова п5 англ» — ИИ выпишет слова из темы
    if (!this.lite && this.env.AI && parseBookText(rest)) {
      const got = await this.aiBookRef(rest, 'wdb');
      if (got?.book) await this.wordsFromBook(got.book, got.q);
      return true;
    }
    await this.reply('Пришли слова так:\n<code>слова: apple — яблоко; table — стол</code>\nили по одному на строку.');
    return true;
  },

  async wordsFromBook(book, q) {
    const bt = await this.bookText(book, q, 5000);
    if (bt.error) return void await this.reply(bt.error);
    await this.tg.call('sendChatAction', { chat_id: this.owner, action: 'typing' }).catch(() => {});
    const r = await this.aiAsk('Из текста учебника ниже выпиши 12 самых важных слов или терминов для запоминания. '
      + 'Если текст на иностранном языке — слово на этом языке и перевод на русский; если на русском — термин и короткое определение. '
      + 'Формат строго: каждая строка «слово — перевод», без нумерации и пояснений.\n\nТЕКСТ:\n' + bt.text, { max: 500 }).catch((e) => ({ error: e }));
    if (r.error) return void await this.reply(`⚠️ ИИ не ответил: ${esc(String(r.error.message || r.error).slice(0, 150))}`);
    if (r.limit) return void await this.reply(await this.aiLimitText(r));
    const list = parseWordLines(r.text);
    if (!list.length) return void await this.reply(`🤖 Не получилось выделить слова. Ответ ИИ:\n\n${aiHtml(r.text)}`);
    const n = await this.addWords(list, `${book.target?.name || book.name}, ${bt.title}`);
    await this.reply(`🔤 Слова из «${esc(book.target?.name || book.name)}», ${esc(bt.title)} — добавил ${n}:\n\n`
      + list.map((x) => `• <b>${esc(x.w)}</b> — ${esc(x.tr)}`).join('\n') + this.aiFoot(r), kb([[btn('▶️ Учить', 'wd:go'), btn('🔤 Слова', 'wd:')]]));
  },

  async wordsMenu() {
    const all = await this.allWords();
    const t = todayISO();
    const due = all.filter((w) => w.due <= t).length;
    const learned = all.filter((w) => w.box >= 5).length;
    const text = `🔤 <b>Слова</b>\n\nВсего: ${all.length} · выучено: ${learned} · на повторение сегодня: <b>${due}</b>\n\n`
      + (all.length ? 'Выбери, как учить. «Повторить» — сам меняет упражнения.' : 'Пока пусто. Добавь: <code>слова: apple — яблоко; table — стол</code>'
        + `${this.lite ? '' : '\nили из темы книги: <code>слова п5 англ</code>'}`);
    const rows = [];
    if (all.length) {
      rows.push([btn(`▶️ Повторить${due ? ` (${due})` : ''}`, 'wd:go')]);
      rows.push([btn('🃏 Карточки', 'wd:m:card'), btn('✅ Тест', 'wd:m:quiz')]);
      rows.push([btn('⌨️ Написать', 'wd:m:type'), btn('🧩 Собери слово', 'wd:m:build')]);
      if (this.env.AI && all.some((w) => latin(w.w))) rows.push([btn('🔊 На слух', 'wd:m:ear')]);
    }
    rows.push([btn('➕ Добавить', 'wd:add'), ...(all.length ? [btn('📋 Список', 'wd:l')] : [])]);
    return { text, markup: kb(rows) };
  },

  // Новое занятие: сначала слова на сегодня, если их нет — самые слабые
  async wordsStart(mode) {
    const all = await this.allWords();
    if (!all.length) return null;
    const t = todayISO();
    let pool = all.filter((w) => w.due <= t).sort((a, b) => a.box - b.box || a.due.localeCompare(b.due));
    if (!pool.length) pool = [...all].sort((a, b) => a.box - b.box || (b.bad - b.ok) - (a.bad - a.ok)).slice(0, 10);
    if (mode === 'ear') pool = pool.filter((w) => latin(w.w));
    const ses = { mode: mode || 'mix', queue: shuffle(pool.slice(0, 12).map((w) => w.id)), ok: 0, bad: 0, n: 0, cur: null };
    await this.s.put('wdses', ses);
    return ses;
  },

  // Упражнение для текущего слова → { text, markup, voice? }
  async wordsNext(ses, note = '') {
    const id = ses.queue.shift();
    if (!id) {
      await this.s.delete('wdses');
      await this.s.delete('state');
      const left = await this.wordsDue();
      return { text: `${note}🎉 <b>Готово!</b> ✅ ${ses.ok} · ❌ ${ses.bad}\n${left ? `На сегодня ещё: ${left}.` : 'На сегодня всё — следующие повторения бот напомнит в сводке.'}`,
        markup: kb([[btn('🔁 Ещё', `wd:m:${ses.mode}`), btn('🔤 Слова', 'wd:')]]) };
    }
    const w = await this.s.get(`word:${id}`);
    if (!w) return this.wordsNext(ses, note);
    const all = await this.allWords();
    let type = ses.mode;
    if (type === 'mix') {
      const can = ['card', 'type', 'build'];
      if (all.length >= 4) can.push('quiz', 'quiz');
      if (w.box >= 2) can.push('type');
      type = can[Math.floor(Math.random() * can.length)];
    }
    if (type === 'quiz' && all.length < 4) type = 'card';
    if (type === 'build' && (w.w.length > 14 || w.w.length < 3)) type = 'type';
    const head = `${note}<i>${++ses.n}/${ses.n + ses.queue.length}</i>\n\n`;
    const stop = btn('⏹ Хватит', 'wd:stop');
    ses.cur = { id, type };
    let out;
    if (type === 'card') {
      out = { text: `${head}🃏 <b>${esc(w.w)}</b>`, markup: kb([[btn('👀 Показать перевод', 'wd:s')], [stop]]) };
    } else if (type === 'quiz') {
      const back = Math.random() < 0.4; // иногда наоборот: перевод → слово
      const others = shuffle(all.filter((x) => x.id !== w.id && nrm(x.tr) !== nrm(w.tr))).slice(0, 3);
      const opts = shuffle([w, ...others]);
      ses.cur.right = opts.findIndex((x) => x.id === w.id);
      ses.cur.opts = opts.map((x) => (back ? x.w : x.tr));
      out = { text: `${head}✅ Выбери ${back ? 'слово' : 'перевод'}: <b>${esc(back ? w.tr : w.w)}</b>`,
        markup: kb([...opts.map((x, i) => [btn((back ? x.w : x.tr).slice(0, 60), `wd:a:${i}`)]), [stop]]) };
    } else if (type === 'build') {
      ses.cur.letters = shuffle([...w.w]);
      ses.cur.picked = [];
      out = this.wordsBuildView(w, ses, head);
    } else {
      // type и ear — ответ текстом
      await this.s.put('state', { step: 'wd_type' });
      if (type === 'ear') {
        out = { text: `${head}🔊 Послушай и напиши слово`, markup: kb([[btn('🔁 Ещё раз', 'wd:v'), btn('🤷 Не знаю', 'wd:n')], [stop]]), voice: w.w };
      } else {
        out = { text: `${head}⌨️ Напиши: <b>${esc(w.tr)}</b>`, markup: kb([[btn('💡 Подсказка', 'wd:h'), btn('🤷 Не знаю', 'wd:n')], [stop]]) };
      }
    }
    await this.s.put('wdses', ses);
    return out;
  },

  wordsBuildView(w, ses, head = '') {
    const got = ses.cur.picked.map((i) => ses.cur.letters[i]).join('');
    const slots = [...w.w].map((ch, i) => (i < got.length ? got[i] : ch === ' ' ? ' ' : '_')).join(' ');
    const rows = [];
    const free = ses.cur.letters.map((ch, i) => ({ ch, i })).filter((x) => !ses.cur.picked.includes(x.i));
    for (let i = 0; i < free.length; i += 6) rows.push(free.slice(i, i + 6).map((x) => btn(x.ch === ' ' ? '␣' : x.ch, `wd:k:${x.i}`)));
    rows.push([btn('⌫', 'wd:k:x'), btn('🤷 Не знаю', 'wd:n'), btn('⏹', 'wd:stop')]);
    return { text: `${head || `<i>${ses.n}/${ses.n + ses.queue.length}</i>\n\n`}🧩 Собери: <b>${esc(w.tr)}</b>\n\n<code>${esc(slots)}</code>`, markup: kb(rows) };
  },

  // Засчитать ответ и перейти к следующему
  async wordsGrade(ses, ok, extra = '') {
    const w = await this.s.get(`word:${ses.cur?.id}`);
    if (!w) return this.wordsNext(ses);
    const box = ok ? Math.min(w.box + 1, STEPS.length - 1) : 0;
    await this.s.put(`word:${w.id}`, { ...w, box, due: addDays(todayISO(), ok ? STEPS[box] : 1), ok: w.ok + (ok ? 1 : 0), bad: w.bad + (ok ? 0 : 1) });
    if (ok) ses.ok++; else ses.bad++;
    if (!ok && ses.queue.length > 1) ses.queue.splice(Math.min(3, ses.queue.length), 0, w.id); // ошибся — ещё раз через пару слов
    await this.s.delete('state');
    const note = ok ? `✅ Верно${extra}! <b>${esc(w.w)}</b> — ${esc(w.tr)}\n\n` : `❌ Правильно: <b>${esc(w.w)}</b> — ${esc(w.tr)}${extra}\n\n`;
    return this.wordsNext(ses, note);
  },

  async wordsShow(out, msgId) {
    if (out.voice) await this.wordsVoice(out.voice);
    if (msgId && !out.voice) {
      const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: out.text, parse_mode: 'HTML', reply_markup: out.markup });
      if (r?.ok !== false) return;
    }
    await this.reply(out.text, out.markup);
  },

  // Озвучка английского слова (Workers AI, Deepgram Aura) — тратит 1 «быстрый» запрос
  async wordsVoice(word) {
    try {
      const q = await this.aiQuota('take', 'fast');
      if (!q.ok) return void await this.reply('🔊 Лимит ИИ на сегодня закончился — озвучка будет завтра.');
      const res = await this.env.AI.run('@cf/deepgram/aura-1', { text: word, encoding: 'mp3' });
      const buf = res instanceof ReadableStream ? await new Response(res).arrayBuffer() : res?.audio
        ? Uint8Array.from(atob(res.audio), (c) => c.charCodeAt(0)) : await new Response(res).arrayBuffer();
      const r = await this.tg.sendAudioBytes(this.owner, buf, '🔊 слово.mp3');
      if (!r?.ok) throw new Error(r?.description || 'не отправилось');
    } catch (e) {
      console.log('voice', e);
      await this.reply('🔊 Озвучка сейчас не работает — напиши слово по переводу.');
    }
  },

  async onWordsAnswer(text) {
    const ses = await this.s.get('wdses');
    if (!ses?.cur) { await this.s.delete('state'); return false; }
    const w = await this.s.get(`word:${ses.cur.id}`);
    if (!w) { await this.s.delete('state'); return false; }
    const a = nrm(text), right = nrm(w.w);
    const ok = close(a, right);
    const out = await this.wordsGrade(ses, ok, ok && a !== right ? ' (с опечаткой)' : '');
    await this.wordsShow(out);
    return true;
  },

  async onWordsCallback(kind, a, b, msgId) {
    if (kind === 'wdb') { // выбрали книгу для «слова п5»
      const book = await this.s.get(`book:${a}`);
      const q = qDecode(b);
      if (book && q) await this.wordsFromBook(book, q);
      return true;
    }
    if (kind !== 'wd') return false;
    const ses = await this.s.get('wdses');
    if (!a) { const sc = await this.wordsMenu(); await this.wordsShow(sc, msgId); return true; }
    if (a === 'go' || a === 'm') {
      const s = await this.wordsStart(a === 'm' ? b : 'mix');
      if (!s) return 'Слов пока нет';
      await this.wordsShow(await this.wordsNext(s), msgId);
      return true;
    }
    if (a === 'add') {
      await this.s.put('state', { step: 'wd_add' });
      await this.reply('➕ Пришли слова, каждое с новой строки:\n<code>apple — яблоко\ntable — стол</code>');
      return true;
    }
    if (a === 'l') {
      const all = (await this.allWords()).sort((x, y) => y.box - x.box || x.w.localeCompare(y.w));
      const star = (w) => (w.box >= 5 ? '🟢' : w.box >= 2 ? '🟡' : '⚪️');
      const text = `📋 <b>Слова</b> (${all.length})\n🟢 выучено · 🟡 учу · ⚪️ новое\n\n${all.slice(0, 80).map((w) => `${star(w)} <b>${esc(w.w)}</b> — ${esc(w.tr)}`).join('\n')}`
        + `${all.length > 80 ? `\n…и ещё ${all.length - 80}` : ''}\n\nУбрать: <code>удали слово apple</code>`;
      await this.wordsShow({ text, markup: kb([[btn('◀ Слова', 'wd:')]]) }, msgId);
      return true;
    }
    if (a === 'stop') {
      await this.s.delete('wdses');
      await this.s.delete('state');
      const sc = await this.wordsMenu();
      await this.wordsShow({ ...sc, text: `⏹ Остановил. ✅ ${ses?.ok || 0} · ❌ ${ses?.bad || 0}\n\n${sc.text}` }, msgId);
      return true;
    }
    if (!ses?.cur) return 'Занятие закончилось — начни заново';
    const w = await this.s.get(`word:${ses.cur.id}`);
    if (!w) return 'Слово удалено';
    if (a === 's') { // карточка: показать перевод
      await this.wordsShow({ text: `🃏 <b>${esc(w.w)}</b> — ${esc(w.tr)}\n\nЗнал(а)?`, markup: kb([[btn('✅ Знаю', 'wd:y'), btn('❌ Не знаю', 'wd:n')]]) }, msgId);
      return true;
    }
    if (a === 'y') { await this.wordsShow(await this.wordsGrade(ses, true), msgId); return true; }
    if (a === 'n') { await this.wordsShow(await this.wordsGrade(ses, false), msgId); return true; }
    if (a === 'a') { // тест
      const ok = Number(b) === ses.cur.right;
      await this.wordsShow(await this.wordsGrade(ses, ok), msgId);
      return ok ? '✅' : '❌';
    }
    if (a === 'h') return `Начинается на «${w.w.slice(0, Math.max(1, Math.ceil(w.w.length / 3)))}…», букв: ${w.w.length}`;
    if (a === 'v') { await this.wordsVoice(w.w); return true; }
    if (a === 'k') { // собери слово
      if (b === 'x') ses.cur.picked.pop();
      else if (!ses.cur.picked.includes(Number(b))) ses.cur.picked.push(Number(b));
      const got = ses.cur.picked.map((i) => ses.cur.letters[i]).join('');
      if (got.length === w.w.length) {
        const ok = nrm(got) === nrm(w.w);
        await this.wordsShow(await this.wordsGrade(ses, ok), msgId);
        return ok ? '✅' : '❌';
      }
      if (!w.w.toLowerCase().startsWith(got.toLowerCase())) { // не та буква — сразу подсказываем
        ses.cur.picked.pop();
        await this.s.put('wdses', ses);
        return 'Не та буква';
      }
      await this.s.put('wdses', ses);
      await this.wordsShow(this.wordsBuildView(w, ses), msgId);
      return true;
    }
    return false;
  },
};
