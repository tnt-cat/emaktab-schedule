// Поиск: «когда русский» (уроки, допы, хобби) и «найди клетка» (слова в книгах).
import { esc, subjName, subjIc } from './render.js';
import { todayISO, localHM, addDays, weekday, mondayOf, ddmm, WD_SHORT, WEEKDAYS, shortHuman } from './time.js';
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

const ordinal = (n) => `${n}-й`;
export const SEARCH_V = 3; // версия разбора текста книг: старее — предлагаем перечитать
const kb = (rows) => ({ inline_keyboard: rows });
// Текст из книги — только как текст: ники, ссылки и хэштеги не должны становиться кликабельными
const WJ = '\u2060';
export const safeText = (html) => html.replace(/([@#])(?=\w)/g, `$1${WJ}`).replace(/:\/\//g, `:${WJ}//`).replace(/\bwww\./gi, (m) => `www${WJ}.`)
  .replace(/\.(uz|ru|com|org|net)\b/gi, `${WJ}.$1`);
const btn = (text, data) => ({ text, callback_data: data });

export const searchMethods = {
  // ---------------- «когда …» ----------------
  parseWhen(text) {
    const m = norm(text).match(/^(?:а\s+)?когда\s+(?:у\s+(?:меня|нас)\s+|будет\s+|следующ\S*\s+|ближайш\S*\s+)*(.+?)\??$/);
    return m ? m[1].replace(/^(урок|предмет)\s+/, '').trim() : null;
  },

  // «когда …»: карточка предмета (или допа/хобби) с ближайшими уроками и кнопкой на день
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
    const subjects = new Map();
    for (const iso of Object.keys(days).sort()) for (const l of days[iso].lessons || []) if (!subjects.has(l.subjId || l.subj)) subjects.set(l.subjId || l.subj, l.subj);
    const found = [];
    for (const [id, name] of subjects) {
      const al = SUBJECT_ALIASES.find(([re]) => re.test(name))?.[1] || [];
      const sc = nameScore(q, [...al, norm(subjName(name)), norm(name)]);
      if (sc) found.push({ type: 's', id, name: subjName(name), raw: name, sc });
    }
    for (const [prefix, type] of [['dop:', 'd'], ['hobby:', 'h']]) {
      for (const x of await this.listPrefix(prefix)) {
        const sc = nameScore(q, [norm(x.name)]);
        if (sc) found.push({ type, id: x.id, name: x.name, x, sc });
      }
    }
    if (!found.length) {
      const names = [...subjects.values()].map(subjName);
      return { html: `<p>🔎 Не нашёл «${esc(q)}» ни в расписании, ни в допах.</p>${names.length ? `<p>Предметы: ${names.map(esc).join(', ')}</p>` : ''}`, markup: null };
    }
    const top = Math.max(...found.map((f) => f.sc));
    const list = found.filter((f) => f.sc === top).slice(0, 3);
    const cards = list.map((f) => (f.type === 's' ? this.whenLesson(f, days, today, now) : this.whenExtra(f, today, now)));
    const rows = cards.flatMap((c) => c.rows || []);
    return {
      html: cards.map((c) => c.html).join('') + (stale ? '<p><i>⚠️ Сайт сейчас недоступен — расписание из сохранённого.</i></p>' : ''),
      markup: rows.length ? kb(rows) : null,
    };
  },

  // «через 2 дня», «завтра», «сегодня», «через 40 мин»
  untilText(iso, start, today, now) {
    const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
    if (iso === today) {
      const d = toMin(start) - toMin(now);
      if (d <= 0) return 'идёт сейчас';
      return d < 60 ? `через ${d} мин` : `через ${Math.floor(d / 60)} ч ${d % 60 ? `${d % 60} мин` : ''}`.trim();
    }
    const n = Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
    if (n === 1) return 'завтра';
    const w = n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней';
    return `через ${n} ${w}`;
  },

  whenLesson(f, days, today, now) {
    const icon = subjIc(f.raw || f.name) || '📚';
    const next = [];
    for (const iso of Object.keys(days).filter((d) => d >= today).sort()) {
      for (const l of days[iso].lessons || []) {
        if ((l.subjId || l.subj) !== f.id) continue;
        if (iso === today && l.end <= now) continue;
        next.push({ iso, l });
      }
    }
    let h = `<p><b>${icon} ${esc(f.name)}</b></p>`;
    const rows = [];
    const first = next.find((x) => !x.l.canceled);
    if (first) {
      const { iso, l } = first;
      h += `<blockquote>📆 <b>${shortHuman(iso)}, ${l.n}-й урок</b> · ${l.start}–${l.end} · ${this.untilText(iso, l.start, today, now)}</blockquote>`;
      rows.push([btn(`📆 Расписание: ${WEEKDAYS[weekday(iso)].toLowerCase()}, ${ddmm(iso)}`, `d:${iso}`)]);
    } else h += '<p>В ближайшие две недели уроков нет.</p>';
    const rest = next.filter((x) => x !== first).slice(0, 4);
    if (rest.length) {
      h += '<p><b>Дальше</b></p><table bordered>' + rest.map(({ iso, l }) => `<tr><td>${WD_SHORT[weekday(iso)]}, ${ddmm(iso)}</td>`
        + `<td>${l.n}-й урок</td><td>${l.canceled ? '<s>отменён</s>' : `${l.start}–${l.end}`}</td></tr>`).join('') + '</table>';
    }
    // каждую неделю — по последней известной неделе с уроками в этот день
    const byWd = new Map();
    for (const iso of Object.keys(days).sort()) {
      const ls = days[iso].lessons || [];
      if (!ls.length) continue;
      byWd.set(weekday(iso), ls.filter((l) => (l.subjId || l.subj) === f.id && !l.canceled).map((l) => l.n));
    }
    const pattern = [...byWd].filter(([, n]) => n.length).sort((a, b) => a[0] - b[0])
      .map(([wd, n]) => `${WD_SHORT[wd]} — ${n.map(ordinal).join(' и ')}`);
    if (pattern.length) h += `<p>🗓 <b>Каждую неделю:</b> ${pattern.join(' · ')}</p>`;
    // по неделе урок должен быть раньше ближайшего, а на сайте его нет — говорим прямо, что там
    const usual = new Set([...byWd].filter(([, n]) => n.length).map(([wd]) => wd));
    const gaps = [];
    for (let d = today; first && d < first.iso; d = addDays(d, 1)) {
      if (!usual.has(weekday(d))) continue;
      const ls = days[d]?.lessons;
      if (d === today && (ls || []).some((l) => (l.subjId || l.subj) === f.id)) continue; // сегодня уже прошёл
      const why = !days[d] ? 'сайт не отдал расписание' : !ls?.length ? 'по сайту уроков нет' : (ls.find((l) => (l.subjId || l.subj) === f.id)?.canceled ? 'урок отменён' : 'по сайту этого урока нет');
      gaps.push(`${WD_SHORT[weekday(d)]}, ${ddmm(d)} — ${why}`);
    }
    if (gaps.length) h += `<p><i>⚠️ ${gaps.join('; ')}.</i></p>`;
    return { html: h, rows };
  },

  whenExtra(f, today, now) {
    const x = f.x;
    const icon = f.type === 'd' ? '🎓' : '🎯';
    let next = null;
    for (let i = 0; i < 14 && !next; i++) {
      const iso = addDays(today, i);
      if (x.days.includes(weekday(iso)) && !(i === 0 && x.end <= now)) next = iso;
    }
    let h = `<p><b>${icon} ${esc(x.name)}</b></p>`;
    const rows = [];
    if (next) {
      h += `<blockquote>📆 <b>${shortHuman(next)}</b> · ${x.start}–${x.end} · ${this.untilText(next, x.start, today, now)}</blockquote>`;
      rows.push([btn(`📆 Расписание: ${WEEKDAYS[weekday(next)].toLowerCase()}, ${ddmm(next)}`, `d:${next}`)]);
    }
    h += `<p>🗓 <b>Каждую неделю:</b> ${x.days.map((d) => WD_SHORT[d]).join(', ')} · ${x.start}–${x.end}</p>`;
    return { html: h, rows };
  },

  // ---------------- поиск по словам в книгах ----------------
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
    await this.s.delete(`bsize:${id}`);
    for (const prefix of [`btx:${id}:`, `bix:${id}:`]) {
      const keys = [...(await this.s.list({ prefix })).keys()];
      for (let i = 0; i < keys.length; i += 128) await this.s.delete(keys.slice(i, i + 128));
    }
  },

  // Совпадения: { full: страницы со всеми словами (сначала — где слова идут подряд), part: с частью слов, missing: каких слов нет нигде }
  async bookSearchHits(query) {
    const stems = [...new Set(words(query).map(stem))].slice(0, 6);
    const found = new Set();
    if (!stems.length) return { stems, full: [], part: [], missing: [] };
    const books = (await this.books()).filter((b) => b.search && b.kind !== 'collection');
    const all = [];
    for (const b of books) {
      const score = new Map(); // страница → сколько слов запроса есть
      const qual = new Map();  // страница → насколько точно (сумма лучших совпадений по словам)
      for (const st of stems) {
        const chunk = (await this.s.get(`bix:${b.id}:${st[0]}`)) || {};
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
    const byName = (a, b) => String(a.book.target?.name || a.book.name).localeCompare(String(b.book.target?.name || b.book.name), 'ru') || a.page - b.page;
    // сначала точные совпадения (то самое слово), потом формы и родственные
    const full = all.filter((h) => h.score === stems.length).sort((a, b) => b.q - a.q || byName(a, b)).slice(0, 200);
    // несколько слов: страницы, где они стоят рядом и по порядку (фраза), — первыми
    if (stems.length > 1) {
      for (const h of full) h.phrase = this.findPhrase((await this.s.get(`btx:${h.book.id}:${h.page}`)) || '', stems) >= 0;
      full.sort((a, b) => (b.phrase ? 1 : 0) - (a.phrase ? 1 : 0) || b.q - a.q || byName(a, b));
    }
    const part = all.filter((h) => h.score < stems.length).sort((a, b) => b.score - a.score || byName(a, b)).slice(0, 200);
    return { stems, full, part, missing: words(query).filter((w) => !found.has(stem(w))) };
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

  // первые ~n знаков, не разрывая слово
  cutWords(text, from, n) {
    if (text.length <= from + n) return text.slice(from);
    let to = from + n;
    while (to < text.length && !/\s/.test(text[to])) to++;
    return `${text.slice(from, to)}…`;
  },

  async bookSearchScreen(query, offset = 0, partOnly = false) {
    const books = (await this.books()).filter((b) => b.kind !== 'collection');
    if (!books.length) return { text: '📚 Книг пока нет. Пришли PDF прямо сюда (до 20 МБ) или ссылку на Google Диск.', markup: null };
    const ready = books.filter((b) => b.search);
    const old = books.filter((b) => (b.search?.v || 0) < SEARCH_V).length;
    const fix = old ? [[btn(`🔎 ${ready.length ? 'Обновить' : 'Включить'} поиск по словам (${old} ${old === 1 ? 'книга' : 'книг'})`, 'bsi')]] : [];
    if (!ready.length) {
      return { text: '🔎 Поиск по словам ещё не включён: книги надо один раз прочитать (на GitHub, 2–5 минут на книгу).', markup: kb(fix) };
    }
    const notAll = ready.length < books.length ? `\n<i>Поиск готов в ${ready.length} из ${books.length} книг.</i>` : '';
    const { stems, full, part, missing } = await this.bookSearchHits(query);
    await this.s.put('bookSearchQ', query);
    const hits = partOnly ? part : full;
    if (!hits.length) {
      let text = `🔎 «${esc(query)}» в книгах не нашёл.`;
      if (missing.length && missing.length < stems.length) text += `\nНет ни в одной книге: ${missing.map((w) => `«${esc(w)}»`).join(', ')}.`;
      const rows = [...fix];
      if (part.length) {
        text += `\nСтраниц только с частью слов: ${part.length}${part.length >= 200 ? '+' : ''}.`;
        rows.unshift([btn('Показать их', 'bsq:0:p')]);
      }
      return { text: text + notAll, markup: rows.length ? kb(rows) : null };
    }
    // показываем только находки, где слово правда видно в тексте страницы
    const page = [];
    let next = offset;
    while (page.length < 8 && next < hits.length) {
      const h = hits[next++];
      const sn = this.snippet((await this.s.get(`btx:${h.book.id}:${h.page}`)) || '', stems);
      if (sn) page.push({ ...h, sn });
    }
    if (!page.length) return { text: `🔎 «${esc(query)}» в книгах не нашёл.${notAll}`, markup: fix.length ? kb(fix) : null };
    const nBooks = new Set(hits.map((h) => h.book.id)).size;
    const lines = page.map((h, i) => {
      const printed = h.page - (h.book.offset || 0);
      const bic = (h.book.target?.type === 's' && subjIc(h.book.target.name)) || '📗';
      return `<b>${offset + i + 1}.</b> ${bic} ${esc(h.book.target?.name || h.book.name)} · стр. ${printed > 0 ? printed : `${h.page} (в PDF)`}${h.phrase ? ' · <i>фраза целиком</i>' : ''}\n${h.sn}`;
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
    rows.push(...fix);
    const head = `🔎 «${esc(query)}» — ${hits.length}${hits.length >= 200 ? '+' : ''} стр. в ${nBooks} ${nBooks === 1 ? 'книге' : 'книгах'}`
      + (partOnly ? `\n<i>Только часть слов${missing.length ? ` (нет ни в одной книге: ${missing.map((w) => `«${esc(w)}»`).join(', ')})` : ''}.</i>` : '') + notAll;
    return { text: `${head}\n\n${lines.join('\n\n')}\n\nНажми номер — пришлю страницу.`, markup: kb(rows) };
  },

  // Прочитать заново текст всех книг без поиска (только текст, страницы не перезагружаются)
  async enableBookSearch() {
    const channel = await this.s.get('bookChannel');
    const books = (await this.books()).filter((b) => b.kind !== 'collection' && (b.search?.v || 0) < SEARCH_V && b.asset);
    if (!books.length) return 'Поиск уже готов во всех книгах.';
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
      const sc = await this.bookSearchScreen(q, Number(a) || 0, b === 'p');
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
