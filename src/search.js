// Поиск: «когда русский» (уроки, допы, хобби) и «найди клетка» (слова в книгах).
import { esc, subjName } from './render.js';
import { todayISO, localHM, addDays, weekday, mondayOf, ddmm, WD_SHORT } from './time.js';
import { SUBJECT_ALIASES, norm } from './books.js';
import { words, stem, normText, WORD_RE } from './stem.js';

// расстояние Левенштейна (для опечаток: «руский» → «русский»)
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

// насколько запрос похож на название: 3 — точно, 2 — начало слова, 1 — с опечаткой, 0 — нет
export function nameScore(q, aliases) {
  let best = 0;
  for (const a of aliases) {
    if (!a) continue;
    if (a === q) return 3;
    if ((q.length >= 2 && a.startsWith(q)) || (a.length >= 3 && q.startsWith(a))) best = Math.max(best, 2);
    else if (q.length >= 5 && lev(q, a.slice(0, q.length)) <= 1) best = Math.max(best, 1);
    // по отдельным словам названия: «история узб» → «узб»
    for (const t of a.split(/[\s\-.]+/)) if (t.length >= 3 && q.length >= 3 && (t.startsWith(q) || q.startsWith(t))) best = Math.max(best, 2);
  }
  return best;
}

// слово из книги подходит к слову запроса: та же основа, начинается с неё или отличается последней буквой
// («клеток» ↔ «клетк»: беглая гласная)
export function stemMatch(w, st) {
  if (w === st || w.startsWith(st)) return true;
  if (st.length < 4) return false;
  let cp = 0;
  while (cp < w.length && cp < st.length && w[cp] === st[cp]) cp++;
  return cp >= Math.max(4, Math.min(w.length, st.length) - 1);
}

const ordinal = (n) => `${n}-й`;
const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });

export const searchMethods = {
  // ---------------- «когда …» ----------------
  parseWhen(text) {
    const m = norm(text).match(/^(?:а\s+)?когда\s+(?:у\s+(?:меня|нас)\s+|будет\s+|следующ\S*\s+|ближайш\S*\s+)*(.+?)\??$/);
    return m ? m[1].replace(/^(урок|предмет)\s+/, '').trim() : null;
  },

  async whenSearch(q) {
    const today = todayISO();
    const now = localHM();
    let days = {};
    let stale = false;
    if (!this.nosite) {
      try {
        ({ days, stale } = await this.getDays(today, addDays(mondayOf(today), 13)));
      } catch { /* без сайта — только допы и хобби */ }
    }
    // что вообще есть: предметы из расписания, допы, хобби
    const subjects = new Map();
    for (const iso of Object.keys(days).sort()) for (const l of days[iso].lessons || []) if (!subjects.has(l.subjId || l.subj)) subjects.set(l.subjId || l.subj, l.subj);
    const found = [];
    for (const [id, name] of subjects) {
      const al = SUBJECT_ALIASES.find(([re]) => re.test(name))?.[1] || [];
      const sc = nameScore(q, [...al, norm(subjName(name)), norm(name)]);
      if (sc) found.push({ type: 's', id, name: subjName(name), sc });
    }
    for (const [prefix, type] of [['dop:', 'd'], ['hobby:', 'h']]) {
      for (const x of await this.listPrefix(prefix)) {
        const sc = nameScore(q, [norm(x.name)]);
        if (sc) found.push({ type, id: x.id, name: x.name, x, sc });
      }
    }
    if (!found.length) {
      const names = [...subjects.values()].map(subjName);
      return `🔎 Не нашёл «${esc(q)}» ни в расписании, ни в допах.${names.length ? `\n\nПредметы: ${names.map(esc).join(', ')}` : ''}`;
    }
    const top = Math.max(...found.map((f) => f.sc));
    const list = found.filter((f) => f.sc === top).slice(0, 4);
    const blocks = list.map((f) => (f.type === 's' ? this.whenLesson(f, days, today, now) : this.whenExtra(f, today, now)));
    return blocks.join('\n\n') + (stale ? '\n\n<i>⚠️ Сайт сейчас недоступен — расписание из сохранённого.</i>' : '');
  },

  whenLesson(f, days, today, now) {
    const isos = Object.keys(days).filter((d) => d >= today).sort();
    const next = [];
    for (const iso of isos) {
      for (const l of days[iso].lessons || []) {
        if ((l.subjId || l.subj) !== f.id) continue;
        if (iso === today && l.end <= now) continue;
        next.push({ iso, l });
      }
    }
    const when = (iso) => (iso === today ? 'Сегодня' : iso === addDays(today, 1) ? 'Завтра' : WD_SHORT[weekday(iso)]);
    let h = `📚 <b>${esc(f.name)}</b>`;
    if (next.length) {
      h += '\nБлижайшие:\n' + next.slice(0, 4).map(({ iso, l }) => {
        const live = iso === today && l.start <= now ? ' — <b>идёт сейчас</b>' : '';
        return `• ${when(iso)}, ${ddmm(iso)} · ${ordinal(l.n)} урок · ${l.start}–${l.end}${l.canceled ? ' · <s>отменён</s>' : ''}${live}`;
      }).join('\n');
    } else h += '\nВ ближайшие две недели уроков нет.';
    // по дням недели — по последней известной неделе с уроками в этот день
    const byWd = new Map();
    for (const iso of Object.keys(days).sort()) {
      const ls = days[iso].lessons || [];
      if (!ls.length) continue;
      const nums = ls.filter((l) => (l.subjId || l.subj) === f.id && !l.canceled).map((l) => l.n);
      byWd.set(weekday(iso), nums);
    }
    const pattern = [...byWd].filter(([, n]) => n.length).sort((a, b) => a[0] - b[0])
      .map(([wd, n]) => `${WD_SHORT[wd].toLowerCase()} — ${n.map(ordinal).join(' и ')}`);
    if (pattern.length) h += `\nПо дням недели: ${pattern.join(', ')}`;
    return h;
  },

  whenExtra(f, today, now) {
    const x = f.x;
    const icon = f.type === 'd' ? '🎓' : '🎯';
    let next = null;
    for (let i = 0; i < 14 && !next; i++) {
      const iso = addDays(today, i);
      if (x.days.includes(weekday(iso)) && !(i === 0 && x.end <= now)) next = iso;
    }
    const when = !next ? '' : next === today ? (x.start <= now ? 'идёт сейчас' : 'сегодня') : next === addDays(today, 1) ? 'завтра' : `${WD_SHORT[weekday(next)].toLowerCase()} ${ddmm(next)}`;
    return `${icon} <b>${esc(x.name)}</b>\n${x.days.map((d) => WD_SHORT[d].toLowerCase()).join(', ')} · ${x.start}–${x.end}${when ? `\nБлижайший: <b>${when}</b>` : ''}`;
  },

  // ---------------- поиск по словам в книгах ----------------
  parseFind(text) {
    const m = String(text || '').trim().match(/^(?:найди|найти|поиск|искать|ищи)\s+(.+)$/i);
    return m ? m[1].replace(/^["«]|["»]$/g, '').trim() : null;
  },

  // Сохраняет текст страниц и указатель слов (присылает GitHub после обработки книги)
  async saveBookSearch(id, search) {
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
    if (book) await this.s.put(`book:${id}`, { ...book, search: { at: Date.now(), words: Object.keys(search.index || {}).length } });
  },

  async dropBookSearch(id) {
    for (const prefix of [`btx:${id}:`, `bix:${id}:`]) {
      const keys = [...(await this.s.list({ prefix })).keys()];
      for (let i = 0; i < keys.length; i += 128) await this.s.delete(keys.slice(i, i + 128));
    }
  },

  // Все совпадения: [{ book, page (номер в PDF), score }]
  async bookSearchHits(query) {
    const stems = [...new Set(words(query).map(stem))].slice(0, 6);
    if (!stems.length) return { stems, hits: [] };
    const books = (await this.books()).filter((b) => b.search && b.kind !== 'collection');
    const all = [];
    for (const b of books) {
      const score = new Map();
      for (const st of stems) {
        const chunk = (await this.s.get(`bix:${b.id}:${st[0]}`)) || {};
        const pages = new Set();
        for (const [w, ps] of Object.entries(chunk)) if (stemMatch(w, st)) for (const p of ps) pages.add(p);
        for (const p of pages) score.set(p, (score.get(p) || 0) + 1);
      }
      for (const [p, sc] of score) all.push({ book: b, page: p, score: sc });
    }
    const full = all.filter((h) => h.score === stems.length);
    const hits = (full.length ? full : all).sort((a, b) => b.score - a.score
      || String(a.book.target?.name || a.book.name).localeCompare(String(b.book.target?.name || b.book.name), 'ru') || a.page - b.page);
    return { stems, hits: hits.slice(0, 200), partial: !full.length && stems.length > 1 };
  },

  // кусочек текста вокруг первого найденного слова, найденные слова — жирным
  snippet(text, stems) {
    const low = normText(text);
    const re = new RegExp(WORD_RE.source, 'g');
    const marks = [];
    let m;
    while ((m = re.exec(low))) {
      const w = m[0].replace(/^'+|'+$/g, '');
      const s = stem(w);
      if (stems.some((st) => stemMatch(s, st))) marks.push([m.index, m.index + m[0].length]);
    }
    if (!marks.length) return esc(text.slice(0, 120));
    const from = Math.max(0, marks[0][0] - 60);
    const to = Math.min(text.length, marks[0][1] + 80);
    let out = '';
    let pos = from;
    for (const [a, b] of marks.filter(([a, b]) => a >= from && b <= to)) {
      out += esc(text.slice(pos, a)) + `<b>${esc(text.slice(a, b))}</b>`;
      pos = b;
    }
    out += esc(text.slice(pos, to));
    return `${from > 0 ? '…' : ''}${out.trim()}${to < text.length ? '…' : ''}`;
  },

  async bookSearchScreen(query, offset = 0) {
    const books = (await this.books()).filter((b) => b.kind !== 'collection');
    if (!books.length) return { text: '📚 Книг пока нет. Пришли PDF прямо сюда (до 20 МБ) или ссылку на Google Диск.', markup: null };
    const ready = books.filter((b) => b.search);
    if (!ready.length) {
      return { text: '🔎 Поиск по словам ещё не включён: книги надо один раз прочитать заново (на GitHub, 2–5 минут на книгу).',
        markup: kb([[btn('🔎 Включить поиск по словам', 'bsi')]]) };
    }
    const { stems, hits, partial } = await this.bookSearchHits(query);
    if (!hits.length) return { text: `🔎 «${esc(query)}» в книгах не нашёл.${ready.length < books.length ? `\n<i>Поиск готов в ${ready.length} из ${books.length} книг.</i>` : ''}`, markup: null };
    const page = hits.slice(offset, offset + 8);
    const nBooks = new Set(hits.map((h) => h.book.id)).size;
    const lines = [];
    for (const [i, h] of page.entries()) {
      const text = (await this.s.get(`btx:${h.book.id}:${h.page}`)) || '';
      const printed = h.page - (h.book.offset || 0);
      lines.push(`<b>${offset + i + 1}.</b> 📗 ${esc(h.book.target?.name || h.book.name)} · стр. ${printed > 0 ? printed : `${h.page} (в PDF)`}\n${this.snippet(text, stems)}`);
    }
    await this.s.put('bookSearchQ', query);
    const rows = [];
    for (let i = 0; i < page.length; i += 4) {
      rows.push(page.slice(i, i + 4).map((h, j) => btn(`📄 ${offset + i + j + 1}`, `bsp:${h.book.id}:${h.page}`)));
    }
    const nav = [];
    if (offset > 0) nav.push(btn('◀ Назад', `bsq:${Math.max(0, offset - 8)}`));
    if (offset + 8 < hits.length) nav.push(btn('Ещё ▶', `bsq:${offset + 8}`));
    if (nav.length) rows.push(nav);
    const head = `🔎 «${esc(query)}» — ${hits.length}${hits.length >= 200 ? '+' : ''} стр. в ${nBooks} ${nBooks === 1 ? 'книге' : 'книгах'}`
      + `${partial ? '\n<i>Все слова сразу не нашлись — показываю страницы, где есть часть.</i>' : ''}`
      + `${ready.length < books.length ? `\n<i>Поиск готов в ${ready.length} из ${books.length} книг.</i>` : ''}`;
    return { text: `${head}\n\n${lines.join('\n\n')}\n\nНажми номер — пришлю страницу.`, markup: kb(rows) };
  },

  // Прочитать заново текст всех книг без поиска (только текст, страницы не перезагружаются)
  async enableBookSearch() {
    const channel = await this.s.get('bookChannel');
    const books = (await this.books()).filter((b) => b.kind !== 'collection' && !b.search && b.asset);
    if (!books.length) return 'Поиск уже включён во всех книгах.';
    if (!this.env.GH_TOKEN) return 'Нужен ключ GitHub (секрет GH_TOKEN).';
    let n = 0;
    for (const b of books) {
      if (await this.s.get(`bookjob:${b.id}`)) continue;
      const job = { id: b.id, src: 'release', name: b.name, size: b.size, textOnly: true, at: Date.now(), tries: 0 };
      const r = await this.dispatchBook(job, channel || { id: '' });
      if (r.ok) { await this.s.put(`bookjob:${b.id}`, job); n++; }
    }
    return n ? `🔎 Читаю ${n} ${n === 1 ? 'книгу' : 'книг'} на GitHub — по 2–5 минут. Напишу, когда поиск будет готов.` : 'Уже читаю — подожди пару минут.';
  },

  async onSearchCallback(kind, a, b) {
    if (kind === 'bsp') {
      const book = await this.s.get(`book:${a}`);
      const fid = book?.pages?.[Number(b) - 1];
      if (!fid) return 'Страница не найдена';
      const printed = Number(b) - (book.offset || 0);
      await this.tg.call('sendPhoto', { chat_id: this.owner, photo: fid, caption: `📗 ${book.target?.name || book.name} · стр. ${printed > 0 ? printed : b}` });
      return true;
    }
    if (kind === 'bsq') {
      const q = await this.s.get('bookSearchQ');
      if (!q) return 'Поиск устарел — напиши заново';
      const sc = await this.bookSearchScreen(q, Number(a) || 0);
      await this.reply(sc.text, sc.markup || undefined);
      return true;
    }
    if (kind === 'bsi') {
      await this.reply(await this.enableBookSearch());
      return true;
    }
    return false;
  },
};
