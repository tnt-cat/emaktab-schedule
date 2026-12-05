import { legacyHtml } from './render.js';
import { decorate, decorateFull, decorateMarkup, packEmoji } from './emoji.js';

export class Telegram {
  constructor(token, { api = 'https://api.telegram.org', fetchImpl } = {}) {
    this.base = `${api}/bot${token}`;
    this.fileBase = `${api}/file/bot${token}`;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
    this.rec = null; // { chat, ids } — запоминаем ответы бота, чтобы потом убрать их из чата
    this.onKeyboard = null; // (chat, id) — пришло новое сообщение с нижними кнопками
    this.prepare = null; // перед отправкой: подгрузить свежие иконки (сводка по будильнику, крон, пульт…)
    this.packFor = null; // чат, где эмодзи сверх 100 уходят хвостом для плагина emoji_1000 (только владелец)
  }

  async ready(method) {
    if (!this.prepare || this._prep || !/^(send|edit)/.test(method)) return;
    this._prep = true;
    try { await this.prepare(); } catch (e) { console.log('prepare', e); } finally { this._prep = false; }
  }

  // Скачать файл из Telegram (голосовое и т.п.) → байты или null
  async fileBytes(fileId) {
    const f = await this.call('getFile', { file_id: fileId }).catch(() => null);
    if (!f?.ok || !f.result?.file_path) return null;
    const res = await this.fetch(`${this.fileBase}/${f.result.file_path}`);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }

  // Удалить сообщения бота (до 100 за раз)
  async deleteMany(chatId, ids) {
    const list = [...new Set(ids.filter(Boolean))];
    for (let i = 0; i < list.length; i += 100) {
      await this.call('deleteMessages', { chat_id: chatId, message_ids: list.slice(i, i + 100) }).catch(() => {});
    }
  }

  async call(method, payload = {}) {
    await this.ready(method);
    if (payload.rich_message?.html) payload = { ...payload, rich_message: { ...payload.rich_message, html: decorate(payload.rich_message.html) } };
    else if (payload.text && payload.parse_mode === 'HTML') {
      // владельцу (у него exteraGram с плагином emoji_1000) — больше 100 своих эмодзи: невидимый хвост вместо обрезки
      const pack = this.packFor && String(payload.chat_id) === this.packFor && /^(sendMessage|editMessageText)$/.test(method);
      payload = { ...payload, text: pack ? await packEmoji(decorateFull(payload.text)) : decorate(payload.text) };
    }
    if (payload.reply_markup) payload = { ...payload, reply_markup: decorateMarkup(payload.reply_markup) };
    const res = await this.fetch(`${this.base}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!data.ok) console.log(`telegram ${method}: ${data.description}`);
    if (data.ok && this.onSent && /^send/.test(method)) {
      const ids = (Array.isArray(data.result) ? data.result : [data.result]).map((m) => m?.message_id).filter(Boolean);
      if (ids.length) await this.onSent(ids);
    }
    const sent = data.ok && (method === 'sendMessage' || method === 'sendRichMessage') && data.result?.message_id;
    // сообщение с нижними кнопками не удаляем «чистым чатом»: удалишь его — пропадут и кнопки
    if (sent && payload.reply_markup?.keyboard) {
      if (this.onKeyboard) await this.onKeyboard(String(payload.chat_id), data.result.message_id);
    } else if (sent && this.rec && String(payload.chat_id) === this.rec.chat) {
      this.rec.ids.push(data.result.message_id);
    }
    return data;
  }

  // Фото из байтов (капча с сайта).
  async sendPhotoBytes(chatId, bytes, caption, extra = {}) {
    await this.ready('sendPhoto');
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    fd.append('caption', caption);
    fd.append('parse_mode', 'HTML');
    if (extra.reply_markup) fd.append('reply_markup', JSON.stringify(decorateMarkup(extra.reply_markup)));
    fd.append('photo', new Blob([bytes], { type: 'image/png' }), 'captcha.png');
    const res = await this.fetch(`${this.base}/sendPhoto`, { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({ ok: false }));
    if (!data.ok) console.log(`telegram sendPhoto: ${data.description}`);
    return data;
  }

  async sendFileBytes(chatId, bytes, name, caption, mime = 'text/html') {
    const fd = new FormData();
    fd.append('chat_id', String(chatId));
    fd.append('caption', caption);
    fd.append('document', new Blob([bytes], { type: mime }), name);
    const res = await this.fetch(`${this.base}/sendDocument`, { method: 'POST', body: fd });
    return res.json().catch(() => ({ ok: false }));
  }

  send(chatId, text, extra = {}) {
    return this.call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...extra });
  }

  async sendRich(chatId, html, extra = {}) {
    const r = await this.call('sendRichMessage', { chat_id: chatId, rich_message: { html }, ...extra });
    if (r.ok) return r;
    return this.send(chatId, legacyHtml(html), extra);
  }

  async editRich(chatId, messageId, html, extra = {}) {
    const r = await this.call('editMessageText', {
      chat_id: chatId, message_id: messageId, rich_message: { html }, ...extra,
    });
    if (r.ok || /not modified/i.test(r.description || '')) return r;
    return this.sendRich(chatId, html, extra);
  }
}
