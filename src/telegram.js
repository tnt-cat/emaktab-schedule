import { legacyHtml } from './render.js';
import { decorate, decorateMarkup } from './emoji.js';

export class Telegram {
  constructor(token, { api = 'https://api.telegram.org', fetchImpl } = {}) {
    this.base = `${api}/bot${token}`;
    this.fetch = fetchImpl || ((...a) => fetch(...a));
  }

  async call(method, payload = {}) {
    if (payload.rich_message?.html) payload = { ...payload, rich_message: { ...payload.rich_message, html: decorate(payload.rich_message.html) } };
    else if (payload.text && payload.parse_mode === 'HTML') payload = { ...payload, text: decorate(payload.text) };
    if (payload.reply_markup) payload = { ...payload, reply_markup: decorateMarkup(payload.reply_markup) };
    const res = await this.fetch(`${this.base}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    if (!data.ok) console.log(`telegram ${method}: ${data.description}`);
    return data;
  }

  // Фото из байтов (капча с сайта).
  async sendPhotoBytes(chatId, bytes, caption, extra = {}) {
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
