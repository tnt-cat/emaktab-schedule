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

// Ссылки в тексте задания → список запросов к книге:
// «стр 51», «стр. 51-53», «92-стр», «п18», «§ 18», «18-§», «упр 245», «№5», «п18 №5», «стр 51 упр 3»
const REF = /(?:^|[\s,;(])(?:(?:п|пар|параграф|§|mavzu)\s*(\d{1,3})(?!\d)|(\d{1,3})\s*-?\s*§|(?:стр|с|page|bet)\s*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?|(\d{1,4})\s*-\s*(?:стр|bet)|(?:№|упр|упражнение|задание|зад|mashq)\s*(\d{1,4})|(\d{1,4})\s*-\s*(?:упр|mashq|topshiriq))/g;

export function parseRefs(text) {
  const t = ` ${norm(text)}`;
  const out = [];
  let ctx = null, used = false;
  for (const m of t.matchAll(REF)) {
    const para = m[1] || m[2], page = m[3] || m[5], task = m[6] || m[7];
    if (para || page) {
      if (ctx && !used) out.push(ctx);
      ctx = para ? { para: Number(para) } : { from: Number(page), to: Number(m[4] || page) };
      if (ctx.to < ctx.from || ctx.to - ctx.from > 60) ctx.to = ctx.from;
      used = false;
    } else if (task) {
      out.push({ ...(ctx || {}), task: Number(task) });
      used = true;
    }
  }
  if (ctx && !used) out.push(ctx);
  return out.slice(0, 6);
}

const qCode = (q) => `${q.para ? `p${q.para}` : q.from ? `s${q.from}-${q.to}` : ''}${q.task ? `t${q.task}` : ''}`;
function qDecode(code) {
  const m = code.match(/^(?:p(\d+)|s(\d+)-(\d+))?(?:t(\d+))?$/);
  if (!m) return null;
  return { ...(m[1] ? { para: +m[1] } : {}), ...(m[2] ? { from: +m[2], to: +m[3] } : {}), ...(m[4] ? { task: +m[4] } : {}) };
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
      if (res.status === 401) return { ok: false, error: 'ключ GitHub (GH_TOKEN) больше не работает — истёк или удалён. Создай новый и замени секрет GH_TOKEN.' };
      if (res.status === 403 || res.status === 404) return { ok: false, error: `у ключа GitHub не хватает прав (код ${res.status}) — нужны Actions и Contents «Read and write» для emaktab-schedule.` };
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
      offset: data.offset || 0, paras: data.paras || {}, tasks: data.tasks || {}, asset: data.asset || null, at: Date.now(), target: null,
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
    const tasks = Object.values(b.tasks || {}).reduce((n, v) => n + v.length, 0);
    return `✅ Книга готова: <b>${esc(b.name)}</b> → ${esc(b.target?.name || '—')}\n`
      + `${b.pages.length} стр.${paras ? `, параграфов: ${paras}` : ', параграфы не нашёл'}${tasks ? `, заданий: ${tasks}` : ''}`
      + `${b.offset ? `\nНомера страниц беру как в книге (в PDF сдвиг на ${b.offset}).` : ''}\n\n`
      + `Попробуй: <code>${esc(ex)} стр ${Math.min(10, b.pages.length)}</code>${paras ? ` или <code>${esc(ex)} п${Object.keys(b.paras)[0]}</code>` : ''}`
      + `${tasks ? ` или задание: <code>${esc(ex)} №${Object.values(b.tasks)[0][0][0]}</code>` : ''}`;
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
  // «рус стр 51», «рус п18 №5», «англ курсы упр 12», «стр 51» (без предмета)
  parseBookQuery(text) {
    const t = norm(text);
    const m = t.match(/^(.*?)\s*(?:(?:п|пар|параграф|§)\s*(\d{1,3})|(?:стр|с|page)\s*(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?)?\s*(?:(?:№|упр|упражнение|задание|зад|з)\s*(\d{1,4}))?$/);
    if (!m || !(m[2] || m[3] || m[5])) return null;
    const q = { who: m[1].trim() };
    if (m[2]) q.para = Number(m[2]);
    if (m[3]) { q.from = Number(m[3]); q.to = Number(m[4] || m[3]); if (q.to < q.from) return null; }
    if (m[5]) q.task = Number(m[5]);
    return q;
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
    let list;
    if (q.who) {
      const targets = await this.bookTargets();
      // 1) точное название/сокращение; 2) начало названия допов, хобби, проектов («курсы» → «Курсы английского»)
      let hits = targets.filter((t) => t.aliases.includes(q.who));
      if (!hits.length) {
        hits = targets.filter((t) => t.type !== 's' && t.aliases.some((a) => a.startsWith(q.who) || a.split(' ').some((w) => w.startsWith(q.who))));
      }
      if (!hits.length) return false; // это не про книги
      list = hits.map((t) => this.bookFor(books, t.type, t.id)).filter(Boolean);
      if (!list.length) {
        await this.reply(`📚 По «${esc(hits[0].name)}» книги нет. Пришли PDF прямо сюда.`);
        return true;
      }
    } else list = books;
    if (list.length > 1) {
      const rows = list.slice(0, 10).map((b) => [btn(`📚 ${b.target?.name || b.name}`.slice(0, 40), `bq:${b.id}:${qCode(q)}`)]);
      await this.reply('📚 Из какой книги?', kb(rows));
      return true;
    }
    await this.sendBookQuery(list[0], q);
    return true;
  },

  // Задание: ищем по номеру среди страниц запроса (или по всей книге)
  async sendBookQuery(book, q) {
    if (!q.task) return this.sendBookPart(book, q);
    const name = book.target?.name || book.name;
    const r = (q.para || q.from) ? this.bookRange(book, q) : { from: 1, to: book.pages.length };
    if (!r) return this.sendBookPart(book, q); // скажет, что такой страницы/параграфа нет
    const found = [];
    for (let pg = r.from; pg <= r.to; pg++) {
      for (const [num, fid] of book.tasks?.[pg] || []) if (num === q.task) found.push({ pg, fid });
    }
    if (found.length === 1 || (found.length > 1 && (q.para || q.from))) {
      for (const f of found.slice(0, 3)) {
        await this.tg.call('sendPhoto', { chat_id: this.owner, photo: f.fid, caption: `📚 ${name} · №${q.task} (стр. ${f.pg - (book.offset || 0)})` });
      }
      return true;
    }
    if (found.length > 1) {
      const paraOf = (pg) => Object.entries(book.paras || {}).find(([, [a, b]]) => pg >= a && pg <= b)?.[0];
      const rows = found.slice(0, 8).map((f) => {
        const p = paraOf(f.pg);
        return [btn(`${p ? `§${p}, ` : ''}стр. ${f.pg - (book.offset || 0)}`, `bq:${book.id}:k${q.task}-${f.pg}`)];
      });
      await this.reply(`📚 №${q.task} в книге «${esc(name)}» встречается несколько раз. В каком параграфе?`, kb(rows));
      return true;
    }
    if (q.para || q.from) {
      // на этих страницах нет — вдруг номер сквозной по всей книге
      const all = [];
      for (const [pg, list] of Object.entries(book.tasks || {})) for (const [num, fid] of list) if (num === q.task) all.push({ pg: Number(pg), fid });
      if (all.length === 1) {
        await this.tg.call('sendPhoto', { chat_id: this.owner, photo: all[0].fid, caption: `📚 ${name} · №${q.task} (стр. ${all[0].pg - (book.offset || 0)})` });
        return true;
      }
      await this.reply(`📚 Задание №${q.task} отдельно не нашёл — вот страницы целиком.`);
      return this.sendBookPart(book, q);
    }
    await this.reply(`📚 Задание №${q.task} в книге «${esc(name)}» не нашёл. Уточни страницу или параграф: <code>стр 51 №${q.task}</code>.`);
    return false;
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

  // Страницы/задания по ссылкам в тексте задания (стр 51, п18, №5) из книги цели
  async sendPagesForText(type, id, text) {
    const st = await this.settings();
    if (st.bookPages === false) return 'off';
    const book = this.bookFor(await this.books(), type, id);
    if (!book) return 'nobook';
    const qs = parseRefs(text);
    if (!qs.length) return 'norefs';
    let sent = false;
    for (const q of qs) sent = (await this.sendBookQuery(book, q)) || sent;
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
      + '\n\nСтраницы: <code>рус стр 51</code>, <code>рус стр 51-53</code>\nПараграф: <code>инфа п18</code>\nЗадание: <code>рус п18 №5</code>, <code>рус стр 51 №3</code>, <code>рус №245</code>';
    const rows = books.map((b) => [btn(`📚 ${b.target?.name || b.name}`.slice(0, 40), `bo:${b.id}`)]);
    rows.push([btn(`📖 Страницы при «Начать»: ${st.bookPages === false ? 'выкл' : 'вкл'}`, 'bt')]);
    rows.push([btn('◀ Настройки', 'sm:')]);
    return { text, markup: kb(rows) };
  },

  bookCard(b) {
    const paras = Object.keys(b.paras || {});
    const tasks = Object.values(b.tasks || {}).reduce((n, v) => n + v.length, 0);
    const text = `📚 <b>${esc(b.name)}</b>\n\nДля: ${esc(b.target?.name || '—')}\nСтраниц: ${b.pages.length}\nЗаданий найдено: ${tasks}\n`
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
      case 'bq': { // выбрали книгу (или место задания) для запроса
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const k = b.match(/^k(\d+)-(\d+)$/);
        if (k) {
          const hit = (book.tasks?.[k[2]] || []).find(([n]) => n === Number(k[1]));
          if (hit) await this.tg.call('sendPhoto', { chat_id: this.owner, photo: hit[1], caption: `📚 ${book.target?.name || book.name} · №${k[1]} (стр. ${Number(k[2]) - (book.offset || 0)})` });
          return true;
        }
        const q = qDecode(b);
        if (!q) return true;
        await editText(`📚 ${esc(book.target?.name || book.name)}`);
        await this.sendBookQuery(book, q);
        return true;
      }
      default: return false;
    }
  },
};
