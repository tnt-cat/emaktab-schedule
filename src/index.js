// Точка входа Cloudflare Worker.
import { DurableObject } from 'cloudflare:workers';
import { BotLogic } from './logic.js';

async function webhookSecret(env, kind = 'webhook') {
  const data = new TextEncoder().encode(`${kind}:${env.BOT_TOKEN}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

// Всё состояние бота живёт в одном Durable Object.
export class Bot extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.logic = new BotLogic({ storage: ctx.storage, env, scheduler: (t) => ctx.storage.setAlarm(t) });
  }
  alarm() { return this.logic.onAlarm(); }
  update(u) { return this.logic.handleUpdate(u); }
  cron() { return this.logic.cron(); }
  gradesCron() { return this.logic.gradesCron(); }
  setup(origin, secret) { return this.logic.setup(origin, secret); }
  bookDone(data) { return this.logic.bookDone(data); }
}

const stub = (env) => env.BOT.get(env.BOT.idFromName('main'));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/tg' && request.method === 'POST') {
      if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== await webhookSecret(env)) {
        return new Response('forbidden', { status: 403 });
      }
      try {
        await stub(env).update(await request.json());
      } catch (e) {
        console.log('update failed', e.stack || e);
      }
      return new Response('ok');
    }
    // GitHub закончил обработку книги
    if (url.pathname === '/books' && request.method === 'POST') {
      if (request.headers.get('X-Books-Secret') !== await webhookSecret(env, 'books')) return new Response('forbidden', { status: 403 });
      return Response.json(await stub(env).bookDone(await request.json()));
    }
    if (url.pathname === '/setup') {
      const result = await stub(env).setup(url.origin, await webhookSecret(env));
      return Response.json(result);
    }
    return new Response('emaktab bot работает');
  },

  async scheduled(event, env, ctx) {
    const s = stub(env);
    ctx.waitUntil(event.cron.startsWith('*/') ? s.gradesCron() : s.cron());
  },
};
