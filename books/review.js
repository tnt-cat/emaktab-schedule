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

export const reviewMethods = {
  async cropMarks() {
    const m = (await this.s.get('cropmarks')) || {};
    return { folders: m.folders || [], items: m.items || {}, synced: m.synced || 0, dirty: m.dirty || false };
  },

  // Все вырезки книги: задания по страницам и куски тем (начало, конец, вопросы, чтение)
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
      if (c.head) out.push({ key: `h:${p}`, t: 'h', p: (b.paras?.[p] || [])[0] || 0, para: p, f: c.head });
      (c.q || []).forEach((fid, k) => out.push({ key: `q:${p}:${k}`, t: 'q', para: p, n: String(k + 1), f: fid }));
      for (const [x, list] of Object.entries(c.x || {})) {
        (list || []).flat().forEach((fid, k) => typeof fid === 'string' && out.push({ key: `x:${p}:${x}:${k}`, t: 'x', para: p, n: String(k + 1), f: fid }));
      }
      if (c.tail) out.push({ key: `e:${p}`, t: 'e', p: (b.paras?.[p] || [])[1] || 0, para: p, f: c.tail });
    }
    return out;
  },

  async reviewApi(body, secret) {
    const { act } = body;
    const books = (await this.books()).filter((b) => b.kind !== 'collection' && !b.demo);
    const book = (id) => books.find((b) => b.id === id);
    const m = await this.cropMarks();
    const save = async () => { m.dirty = true; await this.s.put('cropmarks', m); };
    const state = () => ({ folders: m.folders.map((f) => ({ ...f, n: Object.values(m.items).filter((it) => it.fd === f.id).length })) });

    if (act === 'list') {
      return {
        ok: true, token: await reviewToken(secret), ...state(),
        books: books.map((b) => ({
          id: b.id, title: labelOf(b), pages: (b.pages || []).length, crops: this.reviewItems(b).length,
          marked: Object.values(m.items).filter((it) => it.b === b.id).length, pdf: !!b.asset,
        })),
      };
    }
    if (act === 'book') {
      const b = book(body.b);
      if (!b) return { ok: false, msg: 'Книги нет.' };
      const marks = Object.fromEntries(Object.entries(m.items).filter(([, it]) => it.b === b.id).map(([k, it]) => [k.slice(b.id.length + 1), it.fd]));
      return {
        ok: true, token: await reviewToken(secret), ...state(), id: b.id, title: labelOf(b), offset: b.offset || 0, pdf: !!b.asset,
        pages: b.pages || [], items: this.reviewItems(b), marks,
        miss: Object.values(m.items).filter((it) => it.b === b.id && it.t === 'm').map((it) => ({ key: it.key, p: it.p, x: it.x, y: it.y, fd: it.fd })),
      };
    }
    if (act === 'mark') { // в папку (fd = 'new' — новая папка с номером по порядку)
      const b = book(body.b);
      if (!b) return { ok: false, msg: 'Книги нет.' };
      let fd = body.fd;
      if (fd === 'new' || !m.folders.some((f) => f.id === fd)) {
        const num = m.folders.reduce((x, f) => Math.max(x, Number(f.id) || 0), 0) + 1;
        fd = String(num);
        m.folders.push({ id: fd, name: String(num) });
      }
      let it;
      if (body.t === 'm') { // «нет задания»: место на странице
        const x = Math.round(Number(body.x) * 1000) / 1000, y = Math.round(Number(body.y) * 1000) / 1000;
        const pg = Number(body.p) || 0;
        if (!(pg > 0 && pg <= (b.pages || []).length && x >= 0 && x <= 1 && y >= 0 && y <= 1)) return { ok: false, msg: 'Не то место.' };
        it = { key: `m:${pg}:${Math.round(x * 100)}:${Math.round(y * 100)}`, t: 'm', p: pg, s: pg - (b.offset || 0), x, y, f: b.pages[pg - 1] };
      } else {
        it = this.reviewItems(b).find((x) => x.key === body.key);
        if (!it) return { ok: false, msg: 'Вырезки нет (книга перечитана?) — обнови окно.' };
      }
      m.items[`${b.id}:${it.key}`] = { ...it, b: b.id, title: labelOf(b), fd, at: Date.now() };
      await save();
      return { ok: true, fd, key: it.key, ...state() };
    }
    if (act === 'unmark') {
      delete m.items[`${body.b}:${body.key}`];
      await save();
      return { ok: true, ...state() };
    }
    if (act === 'rename') {
      const f = m.folders.find((x) => x.id === body.fd);
      if (!f) return { ok: false, msg: 'Папки нет.' };
      f.name = String(body.name || '').trim().slice(0, 40) || f.id;
      await save();
      return { ok: true, ...state() };
    }
    if (act === 'delfolder') { // пустую папку — убрать
      if (Object.values(m.items).some((it) => it.fd === body.fd)) return { ok: false, msg: 'В папке есть вырезки — сначала убери их.' };
      m.folders = m.folders.filter((f) => f.id !== body.fd);
      await save();
      return { ok: true, ...state() };
    }
    if (act === 'folder') { // что в папке (все книги)
      const list = Object.values(m.items).filter((it) => it.fd === body.fd).sort((x, y) => y.at - x.at)
        .map((it) => ({ b: it.b, title: it.title, key: it.key, t: it.t, p: it.p, s: it.s, n: it.n, para: it.para, x: it.x, y: it.y, f: it.f }));
      return { ok: true, token: await reviewToken(secret), list, ...state() };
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
      + 'Владелец сам проверяет вырезки в окне «Вырезки» и кладёт плохие в папки: в одной папке — одна и та же ошибка. '
      + '«Нет задания» — на странице задание есть, а вырезки нет (место — доли страницы x, y от левого верхнего угла).\n'
      + 'ИИ (книжный чат): чини по папке целиком (`dev.py look <книга> <стр>` — номер файла страницы), проверь на всех вырезках папки, '
      + 'разобранное скажи владельцу (отметки он снимет в окне).\n';
    for (const f of m.folders || []) {
      const list = items.filter((it) => it.fd === f.id).sort((a, b) => a.b.localeCompare(b.b) || (a.p || 0) - (b.p || 0));
      md += `\n## Папка ${cell(f.name)}${f.name !== f.id ? ` (№${f.id})` : ''} — ${list.length}\n\n`;
      if (!list.length) { md += '_пусто_\n'; continue; }
      md += '| Когда | Книга | Что | Где |\n|---|---|---|---|\n'
        + list.map((it) => `| ${when(it.at)} | ${cell(it.title)} (\`${it.b}\`) | ${KIND[it.t] || it.t} | ${cell(where(it))} |`).join('\n') + '\n';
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
