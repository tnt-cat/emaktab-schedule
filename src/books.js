// Книги: загрузка PDF через бота (обработка на GitHub), страницы и параграфы по запросу,
// страницы к домашке/проекту по кнопке «▶️ Начать».
import { esc, subjName } from './render.js';
import { todayISO, addDays } from './time.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

export const BOOKS_LIMIT = 2 * 1024 ** 3; // 2 ГБ на все книги
const TG_LIMIT = 20 * 1024 * 1024;        // столько бот может скачать из Telegram
const MAX_PAGES = 40;                     // больше за раз не присылаем

// Названия предметов: как предмет зовётся на сайте → как его можно писать
const SUBJECT_ALIASES = [
  [/^алгеб/i, ['алгебра', 'алг', 'algebra']],
  [/^геом/i, ['геометрия', 'геом', 'geometriya']],
  [/^анг/i, ['английский', 'англ', 'english', 'ingliz']],
  [/^рус/i, ['русский', 'рус', 'rus tili']],
  [/^узб\.?\s*яз/i, ['узбекский', 'узб', 'ona tili', "o'zbek tili"]],
  [/^лит/i, ['литература', 'лит', 'adabiyot']],
  [/^ист.*узб/i, ['история узбекистана', 'история узб', 'ист узб', "o'zbekiston tarixi"]],
  [/^вс/i, ['всемирная история', 'всемирная', 'всемир', 'история', 'ист', 'jahon tarixi']],
  [/^геог/i, ['география', 'гео', 'geografiya']],
  [/^биол/i, ['биология', 'био', 'biologiya']],
  [/^физика/i, ['физика', 'fizika']],
  [/^хим/i, ['химия', 'хим', 'kimyo']],
  [/^информ/i, ['информатика', 'инфа', 'informatika']],
  [/^физ-?ра|^физк/i, ['физра', 'физкультура', 'физ-ра', 'jismoniy tarbiya']],
  [/^воспит/i, ['воспитание', 'воспит', 'tarbiya']],
  [/^ндп/i, ['ндп']],
  [/^огп/i, ['огп']],
  [/^уб$/i, ['уб']],
];

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ‘’`]/g, "'").replace(/[_.,]+/g, ' ').replace(/\s+/g, ' ').trim();

// Ссылки на страницы и параграфы в тексте: «стр 51», «стр. 51-53», «п18», «§ 18», «параграф 18»
export function parseRefs(text) {
  const t = norm(text).replace(/№/g, ' № ');
  const pages = [], paras = [];
  for (const m of t.matchAll(/(?:^|\s)(?:стр|с|page|bet)\s*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?/g)) {
    const a = Number(m[1]), b = Number(m[2] || m[1]);
    if (b >= a && b - a < 60) pages.push([a, b]);
  }
  for (const m of t.matchAll(/(?:^|\s)(?:п|пар|параграф|§|mavzu)\s*(\d{1,3})(?!\d)/g)) paras.push(Number(m[1]));
  for (const m of t.matchAll(/(\d{1,3})\s*-?\s*§/g)) paras.push(Number(m[1]));
  return { pages, paras };
}

function sizeMB(b) {
  return b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2).replace('.', ',')} ГБ` : `${(b / 1024 ** 2).toFixed(1).replace('.', ',')} МБ`;
}

export const bookMethods = {
  // ---------- куда можно привязать книгу ----------
  async bookTargets() {
    const out = [];
    const subjects = new Map();
    const today = todayISO();
    try {
      const { days } = await this.getDays(today, addDays(today, 13));
      for (const d of Object.values(days)) for (const l of d.lessons) if (!subjects.has(l.subjId)) subjects.set(l.subjId, l.subj);
    } catch { /* без сайта — только допы и проекты */ }
    for (const [id, name] of subjects) {
      const al = (SUBJECT_ALIASES.find(([re]) => re.test(name))?.[1]) || [];
      out.push({ type: 's', id, name: subjName(name), aliases: [...new Set([...al, norm(subjName(name)), norm(name)])] });
    }
    for (const [prefix, type] of [['dop:', 'd'], ['hobby:', 'h'], ['proj:', 'p']]) {
      for (const x of await this.listPrefix(prefix)) out.push({ type, id: x.id, name: x.name, aliases: [norm(x.name)] });
    }
    return out;
  },

  async books() {
    return (await this.listPrefix('book:')).filter((b) => b.pages?.length);
  },

  bookFor(books, type, id) {
    return books.find((b) => b.target?.type === type && String(b.target.id) === String(id));
  },

  // Предмет по названию файла: ищем знакомые слова. Возвращает цель или null.
  guessTarget(targets, fileName) {
    const n = ` ${norm(fileName.replace(/\.pdf$/i, '')).replace(/[()\[\]\d-]+/g, ' ')} `;
    // для каждой цели — самое длинное совпавшее название («история узбекистана» сильнее «истории»)
    const scored = targets.map((t) => ({
      t, len: Math.max(0, ...t.aliases.filter((a) => (a.length > 3 ? n.includes(a) : n.includes(` ${a} `))).map((a) => a.length)),
    })).filter((x) => x.len > 0);
    if (!scored.length) return null;
    const max = Math.max(...scored.map((x) => x.len));
    const best = scored.filter((x) => x.len === max);
    return best.length === 1 ? best[0].t : null;
  },

  // ---------- загрузка ----------
  async onDocument(m) {
    const d = m.document;
    const name = d.file_name || 'книга.pdf';
    if (!/pdf/i.test(d.mime_type || '') && !/\.pdf$/i.test(name)) return void await this.reply('📚 Книги принимаю в PDF.');
    if (d.file_size > TG_LIMIT) {
      return void await this.reply(`📚 «${esc(name)}» весит ${sizeMB(d.file_size)} — Telegram не даёт ботам скачивать файлы больше 20 МБ.\n\n`
        + 'Загрузи её на Google Диск, открой доступ «Все, у кого есть ссылка» и пришли мне ссылку.');
    }
    await this.startBook({ src: 'tg', fileId: d.file_id, name, size: d.file_size || 0 });
  },

  async startBook(job) {
    if (!this.env.GH_TOKEN) {
      return void await this.reply('📚 Для книг нужен ключ GitHub (секрет GH_TOKEN) — его ещё нет. Попроси Claude, он подскажет.');
    }
    const used = (await this.books()).reduce((s, b) => s + (b.size || 0), 0);
    if (job.size && used + job.size > BOOKS_LIMIT) {
      return void await this.reply(`📚 Не влезет: книги уже занимают ${sizeMB(used)} из 2 ГБ, а эта — ${sizeMB(job.size)}. Удали ненужную в ⚙️ Настройки → 📚 Книги.`);
    }
    const id = newId();
    const origin = await this.s.get('origin');
    await this.s.put(`bookjob:${id}`, { ...job, id, at: Date.now() });
    const r = await this.ghDispatch('books.yml', {
      id, file_id: job.fileId || '', url: job.url || '', name: job.name || '', callback: origin || '',
    });
    if (!r.ok) {
      await this.s.delete(`bookjob:${id}`);
      return void await this.reply(`⚠️ Не смог запустить обработку на GitHub: ${esc(r.error)}`);
    }
    await this.reply(`📚 Принял${job.name ? ` «${esc(job.name)}»` : ' книгу'}.\n\n⏳ Обработка займёт 2–5 минут (большие книги — до 15). `
      + 'Пока она идёт, в чате могут мелькать страницы — я их сразу удаляю. Напишу, когда будет готово.');
  },

  async ghDispatch(workflow, inputs) {
    try {
      const res = await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/actions/workflows/${workflow}/dispatches`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json',
          'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main', inputs }),
      });
      if (res.status === 204 || res.ok) return { ok: true };
      const t = await res.text().catch(() => '');
      return { ok: false, error: `GitHub ответил ${res.status} ${t.slice(0, 150)}` };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },

  async ghDeleteAsset(assetId) {
    if (!assetId || !this.env.GH_TOKEN) return;
    await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/releases/assets/${assetId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot' },
    }).catch(() => {});
  },

  // Ответ от GitHub: книга обработана
  async bookDone(data) {
    const job = await this.s.get(`bookjob:${data.id}`);
    if (!job) return { ok: false, error: 'unknown job' };
    await this.s.delete(`bookjob:${data.id}`);
    if (!data.ok) {
      await this.reply(`❌ Не получилось обработать книгу${job.name ? ` «${esc(job.name)}»` : ''}: ${esc(String(data.error || '').slice(0, 300))}`);
      return { ok: true };
    }
    const books = await this.books();
    const used = books.reduce((s, b) => s + (b.size || 0), 0);
    if (used + data.size > BOOKS_LIMIT) {
      await this.ghDeleteAsset(data.asset);
      await this.reply(`📚 Книга «${esc(data.name)}» не влезла в 2 ГБ (занято ${sizeMB(used)}, она — ${sizeMB(data.size)}). Удали ненужную и пришли снова.`);
      return { ok: true };
    }
    const book = {
      id: data.id, name: data.name || job.name || 'Книга', size: data.size, pages: data.pages,
      offset: data.offset || 0, paras: data.paras || {}, asset: data.asset || null, at: Date.now(), target: null,
    };
    const targets = await this.bookTargets();
    const t = this.guessTarget(targets, book.name);
    const dup = t && this.bookFor(books, t.type, t.id);
    if (t && !dup) {
      book.target = { type: t.type, id: t.id, name: t.name };
      await this.s.put(`book:${book.id}`, book);
      await this.reply(this.bookReadyText(book));
    } else {
      await this.s.put(`book:${book.id}`, book);
      await this.askBookTarget(book, targets, dup);
    }
    return { ok: true };
  },

  bookReadyText(b) {
    const paras = Object.keys(b.paras).length;
    const ex = b.target?.type === 's' ? (SUBJECT_ALIASES.find(([, al]) => al.includes(norm(b.target.name)))?.[1]?.[1] || norm(b.target.name)) : norm(b.target?.name || '');
    return `✅ Книга готова: <b>${esc(b.name)}</b> → ${esc(b.target?.name || '—')}\n`
      + `${b.pages.length} стр.${paras ? `, параграфов найдено: ${paras}` : ', параграфы не нашёл'}`
      + `${b.offset ? `\nНомера страниц беру как в книге (в PDF сдвиг на ${b.offset}).` : ''}\n\n`
      + `Попробуй: <code>${esc(ex)} стр ${Math.min(10, b.pages.length)}</code>${paras ? ` или <code>${esc(ex)} п${Object.keys(b.paras)[0]}</code>` : ''}`;
  },

  async askBookTarget(book, targets, dup) {
    const rows = [];
    const label = { s: '', d: '🎓 ', h: '🎯 ', p: '📂 ' };
    const list = targets.filter((t) => !dup || !(t.type === dup.target.type && String(t.id) === String(dup.target.id)));
    for (let i = 0; i < list.length; i += 2) {
      rows.push(list.slice(i, i + 2).map((t) => btn(`${label[t.type]}${t.name}`.slice(0, 30), `bk:${book.id}:${t.type}:${t.id}`)));
    }
    if (dup) rows.unshift([btn(`♻️ Заменить старую (${dup.target.name})`.slice(0, 40), `br:${book.id}:${dup.id}`)]);
    rows.push([btn('🗑 Не нужна', `bd:${book.id}`)]);
    const why = dup ? `По «${esc(dup.target.name)}» книга уже есть. Это замена или книга для другого (например, для допов)?`
      : 'Не понял по названию файла, к чему эта книга.';
    await this.reply(`📚 <b>${esc(book.name)}</b> готова (${book.pages.length} стр.).\n${why}`, kb(rows));
  },

  // ---------- запросы «рус стр 51», «инфа п18» ----------
  parseBookQuery(text) {
    const t = norm(text);
    const m = t.match(/^(.*?)\s*(?:(?:стр|с|page)\s*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?|(?:п|пар|параграф|§)\s*(\d{1,3}))$/);
    if (!m) return null;
    if (m[4]) return { who: m[1].trim(), para: Number(m[4]) };
    const a = Number(m[2]), b = Number(m[3] || m[2]);
    return b >= a ? { who: m[1].trim(), from: a, to: b } : null;
  },

  async onBookQuery(text) {
    const q = this.parseBookQuery(text);
    if (!q) return false;
    const books = await this.books();
    if (!books.length) {
      if (!q.who) return false;
      await this.reply('📚 Книг пока нет. Пришли PDF прямо сюда (до 20 МБ) или ссылку на Google Диск.');
      return true;
    }
    let book;
    if (q.who) {
      const targets = await this.bookTargets();
      const hits = targets.filter((t) => t.aliases.includes(q.who));
      const withBook = hits.map((t) => this.bookFor(books, t.type, t.id)).filter(Boolean);
      book = withBook[0];
      if (!book) {
        if (!hits.length) return false; // не про книги
        await this.reply(`📚 По «${esc(hits[0].name)}» книги нет. Пришли PDF прямо сюда.`);
        return true;
      }
    } else if (books.length === 1) book = books[0];
    else {
      const code = q.para ? `p${q.para}` : `s${q.from}-${q.to}`;
      const rows = books.map((b) => [btn(`📚 ${b.target?.name || b.name}`.slice(0, 40), `bq:${b.id}:${code}`)]);
      await this.reply('📚 Из какой книги?', kb(rows));
      return true;
    }
    await this.sendBookPart(book, q);
    return true;
  },

  // Номера PDF-страниц (с 1) для запроса
  bookRange(book, q) {
    if (q.para) {
      const r = book.paras[q.para];
      return r ? { from: r[0], to: r[1], title: `§${q.para}` } : null;
    }
    const from = q.from + (book.offset || 0), to = q.to + (book.offset || 0);
    if (from < 1 || from > book.pages.length) return null;
    return { from, to: Math.min(to, book.pages.length), title: q.from === q.to ? `стр. ${q.from}` : `стр. ${q.from}–${q.to}` };
  },

  async sendBookPart(book, q) {
    const r = this.bookRange(book, q);
    const name = book.target?.name || book.name;
    if (!r) {
      await this.reply(q.para
        ? `📚 В книге «${esc(name)}» не нашёл §${q.para}. Попробуй по страницам: <code>стр 51-53</code>.`
        : `📚 В книге «${esc(name)}» нет такой страницы (всего ${book.pages.length - (book.offset || 0)}).`);
      return false;
    }
    let ids = book.pages.slice(r.from - 1, r.to);
    let note = '';
    if (ids.length > MAX_PAGES) { ids = ids.slice(0, MAX_PAGES); note = ` (первые ${MAX_PAGES})`; }
    for (let i = 0; i < ids.length; i += 10) {
      const media = ids.slice(i, i + 10).map((fid, k) => ({
        type: 'photo', media: fid, ...(i === 0 && k === 0 ? { caption: `📚 ${name} · ${r.title}${note}` } : {}),
      }));
      if (media.length === 1) await this.tg.call('sendPhoto', { chat_id: this.owner, photo: media[0].media, caption: media[0].caption });
      else await this.tg.call('sendMediaGroup', { chat_id: this.owner, media });
    }
    return true;
  },

  // Страницы по ссылкам в тексте задания (стр 51, п18) из книги цели
  async sendPagesForText(type, id, text) {
    const st = await this.settings();
    if (st.bookPages === false) return 'off';
    const book = this.bookFor(await this.books(), type, id);
    if (!book) return 'nobook';
    const { pages, paras } = parseRefs(text);
    if (!pages.length && !paras.length) return 'norefs';
    let sent = false;
    for (const [from, to] of pages) sent = (await this.sendBookPart(book, { from, to })) || sent;
    for (const p of paras) sent = (await this.sendBookPart(book, { para: p })) || sent;
    return sent ? 'sent' : 'none';
  },

  async projectPages(p) {
    const st = await this.settings();
    if (st.bookPages === false) return 'off';
    const book = this.bookFor(await this.books(), 'p', p.id);
    if (!book) return 'nobook';
    if (p.kind !== 'count') return 'norefs';
    const start = (p.fromPage || 1) + (p.done || 0);
    await this.sendBookPart(book, { from: start, to: start + Math.max(1, p.perDay || 1) - 1 });
    return 'sent';
  },

  // ---------- настройки ----------
  async booksMenu() {
    const books = (await this.listPrefix('book:')).filter((b) => b.pages?.length);
    const used = books.reduce((s, b) => s + (b.size || 0), 0);
    const st = await this.settings();
    const lines = books.map((b) => `• <b>${esc(b.target?.name || '—')}</b> — ${b.pages.length} стр., ${sizeMB(b.size || 0)}`);
    const text = `📚 <b>Книги на GitHub:</b> ${books.length} шт · ${sizeMB(used)} из 2 ГБ\n\n`
      + (lines.length ? lines.join('\n') : 'Пока пусто. Пришли PDF прямо в чат (до 20 МБ) или ссылку на Google Диск.')
      + '\n\nСтраницы: <code>рус стр 51</code>, <code>рус стр 51-53</code>, параграф: <code>инфа п18</code>.';
    const rows = books.map((b) => [btn(`📚 ${b.target?.name || b.name}`.slice(0, 40), `bo:${b.id}`)]);
    rows.push([btn(`📖 Страницы при «Начать»: ${st.bookPages === false ? 'выкл' : 'вкл'}`, 'bt')]);
    rows.push([btn('◀ Настройки', 'sm:')]);
    return { text, markup: kb(rows) };
  },

  bookCard(b) {
    const paras = Object.keys(b.paras || {});
    const text = `📚 <b>${esc(b.name)}</b>\n\nДля: ${esc(b.target?.name || '—')}\nСтраниц: ${b.pages.length}\n`
      + `Параграфы: ${paras.length ? `${paras.length} (§${paras[0]}–§${paras[paras.length - 1]})` : 'не нашёл'}\n`
      + `Размер: ${sizeMB(b.size || 0)}${b.offset ? `\nСдвиг номеров страниц: ${b.offset}` : ''}\n\nЧтобы заменить — просто пришли новый PDF.`;
    return { text, markup: kb([[btn('🗑 Удалить', `bx:${b.id}`), btn('◀ Книги', 'sm:bk')]]) };
  },

  async onBookCallback(kind, a, b, c, msgId) {
    const editText = (text, markup) => this.tg.call('editMessageText', {
      chat_id: this.owner, message_id: msgId, text, parse_mode: 'HTML', ...(markup ? { reply_markup: markup } : {}),
    });
    switch (kind) {
      case 'bk': { // привязать
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const t = (await this.bookTargets()).find((x) => x.type === b && String(x.id) === c);
        if (!t) return 'Не нашёл, к чему привязать';
        const old = this.bookFor(await this.books(), t.type, t.id);
        if (old && old.id !== book.id) { await this.ghDeleteAsset(old.asset); await this.s.delete(`book:${old.id}`); }
        book.target = { type: t.type, id: t.id, name: t.name };
        await this.s.put(`book:${a}`, book);
        await editText(this.bookReadyText(book));
        return true;
      }
      case 'br': { // заменить старую
        const book = await this.s.get(`book:${a}`);
        const old = await this.s.get(`book:${b}`);
        if (!book || !old) return 'Книга не найдена';
        book.target = old.target;
        await this.ghDeleteAsset(old.asset);
        await this.s.delete(`book:${old.id}`);
        await this.s.put(`book:${a}`, book);
        await editText(`♻️ Заменил.\n\n${this.bookReadyText(book)}`);
        return true;
      }
      case 'bd': case 'bx': { // удалить
        const book = await this.s.get(`book:${a}`);
        if (book) { await this.ghDeleteAsset(book.asset); await this.s.delete(`book:${a}`); }
        if (kind === 'bd') { await editText('🗑 Книгу удалил.'); return true; }
        const s = await this.booksMenu();
        await editText(s.text, s.markup);
        return 'Удалено';
      }
      case 'bo': {
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const s = this.bookCard(book);
        await editText(s.text, s.markup);
        return true;
      }
      case 'bt': {
        const st = await this.settings();
        await this.s.put('settings', { ...st, bookPages: st.bookPages === false });
        const s = await this.booksMenu();
        await editText(s.text, s.markup);
        return true;
      }
      case 'bq': { // выбрали книгу для запроса без предмета
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const q = b.startsWith('p') ? { para: Number(b.slice(1)) } : (() => { const [f, t] = b.slice(1).split('-').map(Number); return { from: f, to: t }; })();
        await editText(`📚 ${esc(book.target?.name || book.name)}`);
        await this.sendBookPart(book, q);
        return true;
      }
      default: return false;
    }
  },
};
