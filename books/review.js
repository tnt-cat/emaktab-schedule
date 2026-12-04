// Проверка вырезок самим владельцем (мини-приложение «Вырезки», окно /review, вид — books/review_app.js).
// Владелец, 04.12: «сделай мне возможность самому проверять эти обрезки и отмечать не то и добавлять несколько
// одинаковых ошибок в папки. По всем книгам… и возможность просматривать пдф… вместо проверки всех ты бы только
// ошибки исправлял». Папки называются сами (1, 2, 3…), переименовать — потом, когда захочет.
// Отметки хранит основной бот (cropmarks), для ИИ — файл checks/books/crops.md в ветке checks.
// Картинки окно берёт через бота (/review/img), PDF — из релиза books (/review/pdf); ссылки подписаны и живут 12 ч.
import { prettyName } from './books.js';

const TTL = 12 * 3600;
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`review:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
}
// Пропуск для картинок и PDF: «срок.подпись» (выдаётся только владельцу, после проверки подписи Telegram)
export async function reviewToken(secret, now = Date.now()) {
  const e = Math.floor(now / 1000) + TTL;
  return `${e}.${await hmac(secret, String(e))}`;
}
export async function reviewTokenOk(secret, t, now = Date.now()) {
  const [e, s] = String(t || '').split('.');
  if (!e || !s || Number(e) < now / 1000) return false;
  return s === await hmac(secret, e);
}

const labelOf = (b) => b.target?.name && !/\/Другое\//.test(b.library?.path || '') ? b.target.name : (b.title || prettyName(b.name));
const KIND = { t: 'задание', h: 'начало темы', e: 'конец темы', q: 'вопросы', x: 'чтение', m: 'нет задания' };
// цвета папок — по кругу, владелец может поменять (05.12: «возможность папкам цвета давать»)
export const FOLDER_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'];
const SEEN_MAX = 8000; // хранилище: одно значение до 128 КБ

export const reviewMethods = {
  // Папки — у каждой книги свои (05.12, владелец: «папки… в самих предметах, кнопка папки и там все папки»);
  // номер-имя считается внутри книги: 1, 2, 3…
  async cropMarks() {
    const m = (await this.s.get('cropmarks')) || {};
    const out = { folders: m.folders || [], items: m.items || {}, synced: m.synced || 0, dirty: m.dirty || false, seq: m.seq || 0 };
    for (const f of out.folders) { // папки 04.12 были общими — привязываем к книге первой вырезки, пустые убираем
      if (f.b) continue;
      f.b = Object.values(out.items).find((it) => it.fd === f.id)?.b || null;
      f.color = f.color || FOLDER_COLORS[0];
    }
    out.folders = out.folders.filter((f) => f.b);
    out.seq = Math.max(out.seq, ...out.folders.map((f) => Number(f.id) || 0));
    return out;
  },

  // Все вырезки книги: задания по страницам и куски тем (начало, конец, вопросы, чтение).
  // p — страница файла, где вырезка (у вопросов и чтения — первая страница темы: точнее обработка не сообщает)
  reviewItems(b) {
    const out = [];
    const off = b.offset || 0;
    for (const pg of Object.keys(b.tasks || {}).map(Number).sort((x, y) => x - y)) {
      (b.tasks[pg] || []).forEach(([n, fid], k) => fid && out.push({ key: `t:${pg}:${k}`, t: 't', p: pg, s: pg - off, n: String(n), f: fid }));
    }
    const pc = b.paraCrops || {};
    const keys = Object.keys(pc).sort((x, y) => parseFloat(x) - parseFloat(y) || x.localeCompare(y));
    for (const p of keys) {
      const c = pc[p] || {};
      const [p0, p1] = b.paras?.[p] || [0, 0];
      const at = (pg, extra) => ({ p: pg || 0, s: pg ? pg - off : 0, ...extra });
      if (c.head) out.push({ key: `h:${p}`, t: 'h', para: p, f: c.head, ...at(p0) });
      (c.q || []).forEach((fid, k) => out.push({ key: `q:${p}:${k}`, t: 'q', para: p, n: String(k + 1), f: fid, ...at(p0, { pa: 1 }) }));
      for (const [x, list] of Object.entries(c.x || {})) {
        (list || []).flat().forEach((fid, k) => typeof fid === 'string' && out.push({ key: `x:${p}:${x}:${k}`, t: 'x', para: p, n: String(k + 1), f: fid, ...at(p0, { pa: 1 }) }));
      }
      if (c.tail) out.push({ key: `e:${p}`, t: 'e', para: p, f: c.tail, ...at(p1) });
    }
    return out;
  },

  async reviewApi(body, secret) {
    const { act } = body;
    const books = (await this.books()).filter((b) => b.kind !== 'collection' && !b.demo);
    const book = (id) => books.find((b) => b.id === id);
    const m = await this.cropMarks();
    const save = async () => { m.dirty = true; await this.s.put('cropmarks', m); };
    const folders = (bid) => m.folders.filter((f) => f.b === bid)
      .map((f) => ({ id: f.id, name: f.name, color: f.color, note: f.note || '', n: Object.values(m.items).filter((it) => it.fd === f.id).length }));
    const seenOf = async (bid) => (await this.s.get(`cropseen:${bid}`)) || [];
    const bmOf = async (bid) => (await this.s.get(`cropbm:${bid}`)) || [];

    if (act === 'list') {
      const list = [];
      for (const b of books) {
        list.push({
          id: b.id, title: labelOf(b), subj: [b.target?.name, b.title, b.name].filter(Boolean).join(' '),
          pages: (b.pages || []).length, crops: this.reviewItems(b).length, topics: Object.keys(b.paras || {}).length,
          seen: (await seenOf(b.id)).length, marked: Object.values(m.items).filter((it) => it.b === b.id).length, pdf: !!b.asset,
        });
      }
      return { ok: true, token: await reviewToken(secret), books: list };
    }
    const b = book(body.b);
    if (!b) return { ok: false, msg: 'Книги нет.' };
    if (act === 'book') {
      const own = Object.entries(m.items).filter(([, it]) => it.b === b.id);
      return {
        ok: true, token: await reviewToken(secret), id: b.id, title: labelOf(b), offset: b.offset || 0, pdf: !!b.asset,
        pages: b.pages || [], items: this.reviewItems(b), folders: folders(b.id),
        marks: Object.fromEntries(own.map(([k, it]) => [k.slice(b.id.length + 1), { fd: it.fd, note: it.note || '' }])),
        miss: own.map(([, it]) => it).filter((it) => it.t === 'm').map((it) => ({ key: it.key, p: it.p, x: it.x, y: it.y, fd: it.fd, note: it.note || '' })),
        seen: await seenOf(b.id), bm: (await bmOf(b.id)).map((x) => x.key),
      };
    }
    if (act === 'mark') { // в папку (fd = 'new' — новая папка: имя — следующий номер в этой книге)
      let fd = body.fd;
      if (fd === 'new' || !m.folders.some((f) => f.id === fd && f.b === b.id)) {
        const mine = m.folders.filter((f) => f.b === b.id);
        let num = mine.length + 1;
        while (mine.some((f) => f.name === String(num))) num++;
        m.seq += 1;
        fd = String(m.seq);
        m.folders.push({ id: fd, b: b.id, name: String(num), color: FOLDER_COLORS[mine.length % FOLDER_COLORS.length], note: '' });
      }
      const note = String(body.note || '').trim().slice(0, 1000);
      const items = this.reviewItems(b);
      const done = [];
      if (body.t === 'm') { // «нет задания»: место на странице
        const x = Math.round(Number(body.x) * 1000) / 1000, y = Math.round(Number(body.y) * 1000) / 1000;
        const pg = Number(body.p) || 0;
        if (!(pg > 0 && pg <= (b.pages || []).length && x >= 0 && x <= 1 && y >= 0 && y <= 1)) return { ok: false, msg: 'Не то место.' };
        done.push({ key: `m:${pg}:${Math.round(x * 100)}:${Math.round(y * 100)}`, t: 'm', p: pg, s: pg - (b.offset || 0), x, y, f: b.pages[pg - 1] });
      } else {
        for (const key of (body.keys?.length ? body.keys : [body.key]).slice(0, 60)) {
          const it = items.find((x) => x.key === key);
          if (it) done.push(it);
        }
        if (!done.length) return { ok: false, msg: 'Вырезки нет (книга перечитана?) — обнови окно.' };
      }
      for (const it of done) {
        const k = `${b.id}:${it.key}`;
        m.items[k] = { ...it, b: b.id, title: labelOf(b), fd, at: Date.now(), note: note || (m.items[k]?.fd === fd ? m.items[k]?.note || '' : '') };
      }
      const f = m.folders.find((x) => x.id === fd);
      if (body.fd === 'new' && note && !f.note) f.note = note; // комментарий при новой папке — общий комментарий папки
      await save();
      return { ok: true, fd, key: done[0].key, keys: done.map((x) => x.key), folders: folders(b.id) };
    }
    if (act === 'unmark') {
      for (const key of (body.keys?.length ? body.keys : [body.key]).slice(0, 60)) delete m.items[`${b.id}:${key}`];
      await save();
      return { ok: true, folders: folders(b.id) };
    }
    if (act === 'fedit') { // папка: имя, цвет, общий комментарий
      const f = m.folders.find((x) => x.id === body.fd && x.b === b.id);
      if (!f) return { ok: false, msg: 'Папки нет.' };
      if (body.name !== undefined) f.name = String(body.name || '').trim().slice(0, 40) || f.name;
      if (FOLDER_COLORS.includes(body.color)) f.color = body.color;
      if (body.note !== undefined) f.note = String(body.note || '').trim().slice(0, 1000);
      await save();
      return { ok: true, folders: folders(b.id) };
    }
    if (act === 'delfolder') { // пустую папку — убрать
      if (Object.values(m.items).some((it) => it.fd === body.fd)) return { ok: false, msg: 'В папке есть вырезки — сначала убери их.' };
      m.folders = m.folders.filter((f) => !(f.id === body.fd && f.b === b.id));
      await save();
      return { ok: true, folders: folders(b.id) };
    }
    if (act === 'folder') { // что в папке
      const list = Object.values(m.items).filter((it) => it.fd === body.fd && it.b === b.id).sort((x, y) => (x.p || 0) - (y.p || 0) || x.at - y.at)
        .map((it) => ({ key: it.key, t: it.t, p: it.p, s: it.s, n: it.n, para: it.para, x: it.x, y: it.y, f: it.f, note: it.note || '' }));
      return { ok: true, token: await reviewToken(secret), list, folders: folders(b.id) };
    }
    if (act === 'seen') { // просмотренные (порядок не важен): окно шлёт пачкой
      const have = new Set(await seenOf(b.id));
      for (const k of (body.keys || []).slice(0, 200)) have.add(String(k).slice(0, 60));
      const all = [...have].slice(-SEEN_MAX);
      await this.s.put(`cropseen:${b.id}`, all);
      return { ok: true, n: all.length };
    }
    if (act === 'unseen') { // «начать заново»
      await this.s.delete(`cropseen:${b.id}`);
      return { ok: true };
    }
    if (act === 'bm') { // метка «досюда проверил»
      let list = (await bmOf(b.id)).filter((x) => x.key !== body.key);
      if (body.on) list = [...list, { key: String(body.key).slice(0, 60), at: Date.now() }].slice(-100);
      await this.s.put(`cropbm:${b.id}`, list);
      return { ok: true, bm: list.map((x) => x.key) };
    }
    if (act === 'sync') return { ok: true, ...(await this.syncCropMarks(true)) };
    return { ok: false, msg: 'Неизвестное действие.' };
  },

  // Отметки → checks/books/crops.md (для ИИ): по папкам — книга, страница, номер, что за вырезка.
  // Пишем не чаще раза в 20 с (окно зовёт sync после правок и при закрытии)
  async syncCropMarks(force = false) {
    const m = (await this.s.get('cropmarks')) || {};
    if (!m.dirty) return { synced: false };
    if (!force && Date.now() - (m.synced || 0) < 20000) return { synced: false };
    const items = Object.values(m.items || {});
    const when = (t) => new Date(t + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
    const cell = (x) => String(x ?? '').replace(/\|/g, '/').replace(/\n/g, ' ');
    const where = (it) => it.t === 't' ? `стр. ${it.s} (файл ${it.p}), №${it.n}`
      : it.t === 'm' ? `стр. ${it.s} (файл ${it.p}), место x ${it.x}, y ${it.y}`
        : `тема ${it.para}${it.t === 'q' || it.t === 'x' ? `, кусок ${it.n}` : ''}`;
    let md = '# Книги: вырезки, отмеченные владельцем\n\n'
      + 'Владелец сам проверяет вырезки в окне «Вырезки» и кладёт плохие в папки (у каждой книги свои): в одной папке — одна и та же ошибка, под названием папки — его общий комментарий. '
      + '«Нет задания» — на странице задание есть, а вырезки нет (место — доли страницы x, y от левого верхнего угла).\n'
      + 'ИИ (книжный чат): чини по папке целиком (`dev.py look <книга> <стр>` — номер файла страницы), проверь на всех вырезках папки, '
      + 'разобранное скажи владельцу (отметки он снимет в окне).\n';
    const marks = await this.cropMarks();
    for (const f of marks.folders) {
      const list = items.filter((it) => it.fd === f.id).sort((a, b) => (a.p || 0) - (b.p || 0) || a.at - b.at);
      const bt = list[0]?.title || f.b;
      md += `\n## ${cell(bt)} (\`${f.b}\`) · папка ${cell(f.name)} — ${list.length}\n\n`;
      if (f.note) md += `> ${cell(f.note)}\n\n`;
      if (!list.length) { md += '_пусто_\n'; continue; }
      md += '| Когда | Что | Где | Комментарий |\n|---|---|---|---|\n'
        + list.map((it) => `| ${when(it.at)} | ${KIND[it.t] || it.t} | ${cell(where(it))} | ${cell(it.note || '')} |`).join('\n') + '\n';
    }
    const r = await this.ghPutFile('checks/books/crops.md', md, 'Книги: вырезки — отметки владельца');
    if (r.ok) { m.dirty = false; m.synced = Date.now(); await this.s.put('cropmarks', m); }
    return { synced: r.ok, error: r.error };
  },

  // PDF книги для окна: id файла в релизе
  async reviewAsset(id) {
    const b = (await this.books()).find((x) => x.id === id);
    return b?.asset ? { asset: b.asset, name: `${labelOf(b).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'book'}.pdf` } : null;
  },
};
