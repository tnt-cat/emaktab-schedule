// Поиск по словам в книгах: «найди клетка». Текст и указатель слов присылает books/book.py с GitHub.
import { esc, subjIc } from '../src/render.js';
import { words, stem, normText, WORD_RE } from './stem.js';

// Насколько слово из книги подходит к слову запроса: 3 — та же основа, 2 — продолжение основы
// («герман» → «германск»), 1 — беглая гласная («клетк» ↔ «клеток»), 0 — не подходит
// («герман» и «гермафродит» — разные слова, хоть и начинаются одинаково).
export function stemQuality(w, st) {
  if (w === st) return 3;
  // короткие слова («гей», «кит») — только точно; длинные — продолжение не больше чем на 2 буквы
  // («герман» → «германск» да, «путин» → «путинцев» нет)
  if (st.length < 4) return 0;
  if (w.startsWith(st) && w.length - st.length <= 2) return 2;
  let cp = 0;
  while (cp < w.length && cp < st.length && w[cp] === st[cp]) cp++;
  return cp >= 4 && cp >= Math.min(w.length, st.length) - 1 && Math.abs(w.length - st.length) <= 2 ? 1 : 0;
}
export const stemMatch = (w, st) => stemQuality(w, st) > 0;

export const SEARCH_V = 3; // версия разбора текста книг: старее — предлагаем перечитать
const kb = (rows) => ({ inline_keyboard: rows });
// Текст из книги — только как текст: ники, ссылки и хэштеги не должны становиться кликабельными
const WJ = '\u2060';
export const safeText = (html) => html.replace(/([@#])(?=\w)/g, `$1${WJ}`).replace(/:\/\//g, `:${WJ}//`).replace(/\bwww\./gi, (m) => `www${WJ}.`)
  .replace(/\.(uz|ru|com|org|net)\b/gi, `${WJ}.$1`);
const btn = (text, data) => ({ text, callback_data: data });

export const findMethods = {
  parseFind(text) {
    const m = String(text || '').trim().match(/^(?:найди|найти|поиск|искать|ищи)\s+(.+)$/i);
    return m ? m[1].replace(/^["«]|["»]$/g, '').trim() : null;
  },

  // Часть текста и указателя (GitHub шлёт частями, чтобы большая книга не упёрлась в лимиты бота).
  // Каждая буква указателя приходит ровно в одной части.
  async saveSearchPart(id, part) {
    if (part.first) await this.dropBookSearch(id);
    // сколько места занимает поиск этой книги (для «Памяти» в пульте)
    const bytes = JSON.stringify(part.pages || {}).length + JSON.stringify(part.index || {}).length;
    await this.s.put(`bsize:${id}`, (part.first ? 0 : (await this.s.get(`bsize:${id}`)) || 0) + bytes);
    const put = async (entries) => { for (let i = 0; i < entries.length; i += 128) await this.s.put(Object.fromEntries(entries.slice(i, i + 128))); };
    await put(Object.entries(part.pages || {}).map(([p, t]) => [`btx:${id}:${p}`, t]));
    const chunks = {};
    for (const [w, pages] of Object.entries(part.index || {})) (chunks[w[0]] ||= {})[w] = pages;
    await put(Object.entries(chunks).map(([ch, v]) => [`bix:${id}:${ch}`, v]));
  },

  // Сохраняет текст страниц и указатель слов (присылает GitHub после обработки книги).
  // search.parts — всё уже пришло частями, осталось отметить книгу.
  async saveBookSearch(id, search) {
    this.bsCache = null;
    if (search.parts) {
      const book = await this.s.get(`book:${id}`);
      const bytes = (await this.s.get(`bsize:${id}`)) || 0;
      if (book) await this.s.put(`book:${id}`, { ...book, search: { at: Date.now(), v: search.v || 1, words: search.words || 0, bytes } });
      return;
    }
    for (const prefix of [`btx:${id}:`, `bix:${id}:`]) {
      const keys = [...(await this.s.list({ prefix })).keys()];
      for (let i = 0; i < keys.length; i += 128) await this.s.delete(keys.slice(i, i + 128));
    }
    const put = async (entries) => { for (let i = 0; i < entries.length; i += 128) await this.s.put(Object.fromEntries(entries.slice(i, i + 128))); };
    await put(Object.entries(search.pages || {}).map(([p, t]) => [`btx:${id}:${p}`, t]));
    const chunks = {};
    for (const [w, pages] of Object.entries(search.index || {})) (chunks[w[0]] ||= {})[w] = pages;
    await put(Object.entries(chunks).map(([ch, v]) => [`bix:${id}:${ch}`, v]));
    const book = await this.s.get(`book:${id}`);
    if (book) await this.s.put(`book:${id}`, { ...book, search: { at: Date.now(), v: search.v || 1, words: Object.keys(search.index || {}).length } });
  },

  async dropBookSearch(id) {
    this.bsCache = null;
    await this.s.delete(`bsize:${id}`);
    for (const prefix of [`btx:${id}:`, `bix:${id}:`]) {
      const keys = [...(await this.s.list({ prefix })).keys()];
      for (let i = 0; i < keys.length; i += 128) await this.s.delete(keys.slice(i, i + 128));
    }
  },

  // Много ключей разом: get([…]) по 128 (у Cloudflare это один запрос вместо 128) → Map
  async getMany(keys) {
    const out = new Map();
    for (let i = 0; i < keys.length; i += 128) {
      const part = keys.slice(i, i + 128);
      let r = null;
      try { r = await this.s.get(part); } catch { r = null; }
      if (r instanceof Map) for (const [k, v] of r) out.set(k, v);
      else for (const k of part) { const v = await this.s.get(k); if (v !== undefined) out.set(k, v); }
    }
    return out;
  },

  // Где искать: «найди клетка био», «найди клетка в биологии», «найди био клетка» — одна книга (02.12, владелец:
  // «поиск по словам и по конкретной книге и по всем»). Книга — первое или последние 1–2 слова, если они точно
  // (или началом названия) совпадают с предметом или названием книги и остаётся что искать. → { q, ids|null, label }
  async findScope(query, books) {
    const ws = String(query).trim().split(/\s+/).filter(Boolean);
    if (ws.length < 2) return { q: query, ids: null };
    const targets = [...await this.bookTargets(), ...this.titleTargets(books)];
    const tries = [];
    for (const k of [2, 1]) {
      if (ws.length <= k) continue;
      let rest = ws.slice(0, -k);
      if (rest.length > 1 && /^(?:в|во|по|из)$/i.test(rest.at(-1))) rest = rest.slice(0, -1); // «клетка в био»
      tries.push([ws.slice(-k), rest]);
      tries.push([ws.slice(0, k), ws.slice(k)]);
    }
    for (const [part, rest] of tries) {
      const pw = part.map((w) => stem(normText(w)) || normText(w));
      const m = this.matchTargets(targets, pw);
      if (m.used.size !== pw.length || m.n < 2 * pw.length) continue; // «химическая» — не «хим»: только точно или началом названия
      const list = this.booksOf(books, m.hits).filter((b) => b.search);
      if (!list.length) continue;
      return { q: rest.join(' '), ids: list.map((b) => b.id), label: [...new Set(list.map((b) => this.bookLabel(b)))].join(', ') };
    }
    return { q: query, ids: null };
  },

  // Совпадения: { full: страницы со всеми словами (сначала — где слова идут подряд), part: с частью слов, missing: каких слов нет нигде }
  async bookSearchHits(query, ids = null) {
    const stems = [...new Set(words(query).map(stem))].slice(0, 6);
    const found = new Set();
    if (!stems.length) return { stems, full: [], part: [], missing: [] };
    const books = (await this.books()).filter((b) => b.search && b.kind !== 'collection' && (!ids || ids.includes(b.id)));
    // тот же запрос недавно («Ещё ▶», «Показать их») — не перечитываем указатели (кэш в памяти, 5 мин)
    const ck = JSON.stringify([stems, books.map((b) => [b.id, b.search?.at])]);
    if (this.bsCache?.k === ck && Date.now() - this.bsCache.at < 5 * 60e3) return this.bsCache.res;
    // все кусочки указателя всех книг — одним заходом в хранилище, а не книга × слово по одному
    const ix = await this.getMany([...new Set(books.flatMap((b) => stems.map((st) => `bix:${b.id}:${st[0]}`)))]);
    const all = [];
    for (const b of books) {
      const score = new Map(); // страница → сколько слов запроса есть
      const qual = new Map();  // страница → насколько точно (сумма лучших совпадений по словам)
      for (const st of stems) {
        const chunk = ix.get(`bix:${b.id}:${st[0]}`) || {};
        const best = new Map();
        for (const [w, ps] of Object.entries(chunk)) {
          const q = stemQuality(w, st);
          if (q) for (const p of ps) best.set(p, Math.max(best.get(p) || 0, q));
        }
        if (best.size) found.add(st);
        for (const [p, q] of best) { score.set(p, (score.get(p) || 0) + 1); qual.set(p, (qual.get(p) || 0) + q); }
      }
      for (const [p, sc] of score) all.push({ book: b, page: p, score: sc, q: qual.get(p) });
    }
    const byName = (a, b) => String(this.bookLabel(a.book)).localeCompare(String(this.bookLabel(b.book)), 'ru') || a.page - b.page;
    // сначала точные совпадения (то самое слово), потом формы и родственные
    const full = all.filter((h) => h.score === stems.length).sort((a, b) => b.q - a.q || byName(a, b)).slice(0, 200);
    // несколько слов: страницы, где они стоят рядом и по порядку (фраза), — первыми
    if (stems.length > 1) {
      const tx = await this.getMany(full.map((h) => `btx:${h.book.id}:${h.page}`));
      for (const h of full) h.phrase = this.findPhrase(tx.get(`btx:${h.book.id}:${h.page}`) || '', stems) >= 0;
      full.sort((a, b) => (b.phrase ? 1 : 0) - (a.phrase ? 1 : 0) || b.q - a.q || byName(a, b));
    }
    const part = all.filter((h) => h.score < stems.length).sort((a, b) => b.score - a.score || byName(a, b)).slice(0, 200);
    const res = { stems, full, part, missing: words(query).filter((w) => !found.has(stem(w))) };
    this.bsCache = { k: ck, at: Date.now(), res };
    return res;
  },

  // слова текста с позициями
  tokens(text) {
    const low = normText(text);
    const re = new RegExp(WORD_RE.source, 'g');
    const out = [];
    let m;
    while ((m = re.exec(low))) {
      const w = m[0].replace(/^'+|'+$/g, '');
      if (w.length >= 2) out.push({ s: stem(w), a: m.index, b: m.index + m[0].length });
    }
    return out;
  },

  // где слова запроса идут по порядку рядом (между ними не больше одного слова: «Версальский мирный договор»)
  // → [первое, последнее] слово в тексте, или null
  phraseSpan(text, stems) {
    const t = this.tokens(text);
    for (let i = 0; i < t.length; i++) {
      if (!stemMatch(t[i].s, stems[0])) continue;
      let j = i;
      let ok = true;
      for (const st of stems.slice(1)) {
        const k = [j + 1, j + 2].find((x) => x < t.length && stemMatch(t[x].s, st));
        if (k === undefined) { ok = false; break; }
        j = k;
      }
      if (ok) return [t[i], t[j]];
    }
    return null;
  },

  findPhrase(text, stems) { return this.phraseSpan(text, stems) ? 0 : -1; },

  // Кусочек текста: с начала предложения (или хотя бы с целого слова) до конца предложения; найденное — жирным
  snippet(text, stems) {
    const t = this.tokens(text);
    const marks = t.filter((x) => stems.some((st) => stemMatch(x.s, st)));
    if (!marks.length) return null; // слова в тексте нет — такую находку не показываем
    const ph = stems.length > 1 ? this.phraseSpan(text, stems) : null;
    const bestQ = (x) => Math.max(...stems.map((st) => stemQuality(x.s, st)));
    const at = ph ? ph[0] : marks.reduce((a, x) => (bestQ(x) > bestQ(a) ? x : a), marks[0]);
    const end0 = ph ? ph[1].b : at.b;
    // начало: ближайшее начало предложения не дальше 160 знаков назад, иначе — начало слова
    let from = 0;
    const back = text.slice(Math.max(0, at.a - 160), at.a + 1); // +1: чтобы видеть заглавную букву самого слова
    const sb = [...back.matchAll(/[.!?…]\s+(?=[«"(]?[A-ZА-ЯЁЎҚҒҲ0-9])/g)].pop();
    if (sb) from = Math.max(0, at.a - 160) + sb.index + sb[0].length;
    else if (at.a > 160) { from = at.a - 100; while (from < at.a && !/\s/.test(text[from - 1])) from++; }
    // конец: ближайший конец предложения не дальше 220 знаков вперёд, иначе — конец слова
    let to = text.length;
    const fwd = text.slice(end0, end0 + 220).match(/[.!?…](?=\s|$)/);
    if (fwd) to = end0 + fwd.index + 1;
    else if (end0 + 220 < text.length) { to = end0 + 160; while (to < text.length && !/\s/.test(text[to])) to++; }
    let out = '';
    let pos = from;
    for (const x of marks.filter((x) => x.a >= from && x.b <= to)) {
      out += esc(text.slice(pos, x.a)) + `<b>${esc(text.slice(x.a, x.b))}</b>`;
      pos = x.b;
    }
    out += esc(text.slice(pos, to));
    return safeText(`${from > 0 && !sb ? '…' : ''}${out.trim()}${to < text.length && !fwd ? '…' : ''}`);
  },

  bookSearchScreen(...a) { return this.hourglass(() => this.bookSearchScreenNow(...a)); },

  async bookSearchScreenNow(query, offset = 0, partOnly = false, scope) {
    const busy = await this.bookBusy('find');
    if (busy) return { text: busy, markup: null };
    const books = (await this.books()).filter((b) => b.kind !== 'collection');
    // новый запрос — сами решаем, в одной книге или во всех; «Ещё ▶» и кнопки книг — scope уже есть
    if (scope === undefined) scope = await this.findScope(query, books);
    query = scope.q;
    const ids = scope.ids || null;
    const where = ids ? ` в «${esc(scope.label)}»` : '';
    if (!books.length) return { text: '📚 Книг пока нет. Пришли PDF прямо сюда (до 20 МБ) или ссылку на Google Диск.', markup: null };
    const ready = books.filter((b) => b.search);
    const old = books.filter((b) => (b.search?.v || 0) < SEARCH_V).length;
    const fix = old ? [[btn(`🔎 ${ready.length ? 'Обновить' : 'Включить'} поиск по словам (${old} ${old === 1 ? 'книга' : 'книг'})`, 'bsi')]] : [];
    if (!ready.length) {
      return { text: '🔎 Поиск по словам ещё не включён: книги надо один раз прочитать (на GitHub, 2–5 минут на книгу).', markup: kb(fix) };
    }
    const notAll = ready.length < books.length ? `\n<i>Поиск готов в ${ready.length} из ${books.length} книг.</i>` : '';
    const { stems, full, part, missing } = await this.bookSearchHits(query, ids);
    await this.s.put('bookSearchQ', { q: query, ids, label: scope.label || null });
    const hits = partOnly ? part : full;
    const allBtn = ids ? [[btn('🔎 Во всех книгах', 'bsb:all')]] : [];
    if (!hits.length) {
      let text = `🔎 «${esc(query)}»${where || ' в книгах'} не нашёл.`;
      if (missing.length && missing.length < stems.length) text += `\nНет ни в одной книге: ${missing.map((w) => `«${esc(w)}»`).join(', ')}.`;
      const rows = [...fix, ...allBtn];
      if (part.length) {
        text += `\nСтраниц только с частью слов: ${part.length}${part.length >= 200 ? '+' : ''}.`;
        rows.unshift([btn('Показать их', 'bsq:0:p')]);
      }
      return { text: text + notAll, markup: rows.length ? kb(rows) : null };
    }
    // показываем только находки, где слово правда видно в тексте страницы (тексты страниц — пачками)
    const page = [];
    let next = offset;
    while (page.length < 8 && next < hits.length) {
      const batch = hits.slice(next, next + 12);
      const tx = await this.getMany(batch.map((h) => `btx:${h.book.id}:${h.page}`));
      for (const h of batch) {
        if (page.length >= 8) break;
        next++;
        const sn = this.snippet(tx.get(`btx:${h.book.id}:${h.page}`) || '', stems);
        if (sn) page.push({ ...h, sn });
      }
    }
    if (!page.length) return { text: `🔎 «${esc(query)}»${where || ' в книгах'} не нашёл.${notAll}`, markup: kb([...fix, ...allBtn]) };
    const nBooks = new Set(hits.map((h) => h.book.id)).size;
    const lines = page.map((h, i) => {
      const printed = h.page - (h.book.offset || 0);
      const bic = (h.book.target?.type === 's' && subjIc(h.book.target.name)) || '📗';
      return `<b>${offset + i + 1}.</b> ${bic} ${esc(this.bookLabel(h.book))} · стр. ${printed > 0 ? printed : `${h.page} (в PDF)`}${h.phrase ? ' · <i>фраза целиком</i>' : ''}\n${h.sn}`;
    });
    const rows = [];
    for (let i = 0; i < page.length; i += 4) {
      rows.push(page.slice(i, i + 4).map((h, j) => btn(`📄 ${offset + i + j + 1}`, `bsp:${h.book.id}:${h.page}`)));
    }
    const p = partOnly ? ':p' : '';
    const nav = [];
    if (offset > 0) nav.push(btn('◀ В начало', `bsq:0${p}`));
    if (next < hits.length) nav.push(btn('Ещё ▶', `bsq:${next}${p}`));
    if (nav.length) rows.push(nav);
    // нашлось в нескольких книгах — можно сузить до одной (по 2 в ряд, где больше находок — первыми)
    if (!ids && nBooks > 1) {
      const cnt = new Map();
      for (const h of hits) cnt.set(h.book.id, (cnt.get(h.book.id) || { b: h.book, n: 0 })) && (cnt.get(h.book.id).n += 1);
      const top = [...cnt.values()].sort((a, b) => b.n - a.n).slice(0, 6);
      for (let i = 0; i < top.length; i += 2) {
        rows.push(top.slice(i, i + 2).map(({ b, n }) => btn(`📗 ${this.bookLabel(b)}`.slice(0, 28) + ` · ${n}`, `bsb:${b.id}`)));
      }
    }
    rows.push(...fix, ...allBtn);
    const head = `🔎 «${esc(query)}»${where} — ${hits.length}${hits.length >= 200 ? '+' : ''} стр.${ids ? '' : ` в ${nBooks} ${nBooks === 1 ? 'книге' : 'книгах'}`}`
      + (partOnly ? `\n<i>Только часть слов${missing.length ? ` (нет ни в одной книге: ${missing.map((w) => `«${esc(w)}»`).join(', ')})` : ''}.</i>` : '') + notAll;
    return { text: `${head}\n\n${lines.join('\n\n')}\n\nНажми номер — пришлю страницу.`, markup: kb(rows) };
  },

  // Прочитать заново текст всех книг без поиска (только текст, страницы не перезагружаются)
  async enableBookSearch() {
    const busy = await this.bookBusy('upload');
    if (busy) return busy;
    const channel = await this.s.get('bookChannel');
    const books = (await this.books()).filter((b) => b.kind !== 'collection' && (b.search?.v || 0) < SEARCH_V && b.asset);
    if (!books.length) return 'Поиск уже готов во всех книгах.';
    if (!this.env.GH_TOKEN) return 'Нужен ключ GitHub (секрет GH_TOKEN).';
    const ids = [];
    for (const b of books) {
      if (await this.s.get(`bookjob:${b.id}`)) continue;
      const job = { id: b.id, src: 'release', name: b.name, size: b.size, textOnly: true, batch: true, at: Date.now(), tries: 0 };
      const r = await this.dispatchBook(job, channel || { id: '' });
      if (r.ok) { await this.s.put(`bookjob:${b.id}`, job); ids.push(b.id); }
    }
    if (!ids.length) return 'Уже читаю — подожди пару минут.';
    await this.batchStart('search', ids, null); // одно сообщение, оно обновляется по мере готовности
    return null;
  },

  async onSearchCallback(kind, a, b) {
    if (kind === 'bsp') {
      const book = await this.s.get(`book:${a}`);
      const fid = book?.pages?.[Number(b) - 1];
      if (!fid) return 'Страница не найдена';
      const printed = Number(b) - (book.offset || 0);
      await this.tg.call('sendPhoto', { chat_id: this.owner, photo: fid, caption: `📗 ${this.bookLabel(book)} · стр. ${printed > 0 ? printed : b}` });
      return true;
    }
    if (kind === 'bsq' || kind === 'bsb') {
      let st = await this.s.get('bookSearchQ');
      if (!st) return 'Поиск устарел — напиши заново';
      if (typeof st === 'string') st = { q: st, ids: null }; // сохранено старой версией
      let scope = { q: st.q, ids: st.ids || null, label: st.label };
      if (kind === 'bsb') {
        const book = a === 'all' ? null : await this.s.get(`book:${a}`);
        scope = book ? { q: st.q, ids: [book.id], label: this.bookLabel(book) } : { q: st.q, ids: null };
      }
      const sc = await this.bookSearchScreen(st.q, kind === 'bsq' ? Number(a) || 0 : 0, kind === 'bsq' && b === 'p', scope);
      await this.reply(sc.text, sc.markup || undefined);
      return true;
    }
    if (kind === 'bsi') {
      const t = await this.hourglass(() => this.enableBookSearch());
      if (t) await this.reply(t);
      return true;
    }
    return false;
  },
};
