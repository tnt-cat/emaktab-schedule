// Точка входа Cloudflare Worker.
import { DurableObject } from 'cloudflare:workers';
import { BotLogic } from './logic.js';

async function webhookSecret(env, kind = 'webhook') {
  const data = new TextEncoder().encode(`${kind}:${env.BOT_TOKEN}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48);
}

// Состояние бота живёт в Durable Object: «main» — твой бот, «sister» — бот сестры
// (свой аккаунт eMaktab, свои cookies, своё расписание сводки).
export class Bot extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.c = ctx;
    this.e = env;
    this.profile = null;
    this.build();
    ctx.blockConcurrencyWhile(async () => {
      this.profile = (await ctx.storage.get('profile')) || null;
      this.build();
    });
  }

  build() {
    const p = this.profile;
    const env = p ? {
      ...this.e, OWNER_ID: p.ownerId, LITE: '1',
      EMAKTAB_LOGIN: this.e.EMAKTAB_LOGIN_SISTER, EMAKTAB_PASSWORD: this.e.EMAKTAB_PASSWORD_SISTER,
    } : this.e;
    this.logic = new BotLogic({
      storage: this.c.storage, env, scheduler: (t) => this.c.storage.setAlarm(t),
      sister: p ? null : () => sisterStub(this.e),
    });
  }

  // ---- бот сестры ----
  async registerSister(ownerId) {
    this.profile = { ownerId: String(ownerId) };
    await this.c.storage.put('profile', this.profile);
    this.build();
    return this.logic.sisterWelcome();
  }
  sisterUpdate(u) { return this.profile ? this.logic.handleUpdate(u) : null; }
  sisterCron() { return this.profile ? this.logic.cron() : null; }
  sisterGradesCron() { return this.profile ? this.logic.gradesCron() : null; }
  sisterPanel() { return this.profile ? this.logic.profileScreen() : 'Бот сестры ещё не подключён.'; }

  alarm() { return this.logic.onAlarm(); }
  update(u) { return this.logic.handleUpdate(u); }
  cron() { return this.logic.cron(); }
  gradesCron() { return this.logic.gradesCron(); }
  setup(origin, secret) { return this.logic.setup(origin, secret); }
  bookDone(data) { return this.logic.bookDone(data); }
}

const stub = (env) => env.BOT.get(env.BOT.idFromName('main'));
const sisterStub = (env) => env.BOT.get(env.BOT.idFromName('sister'));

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
    const grades = event.cron.startsWith('*/');
    ctx.waitUntil(grades ? s.gradesCron() : s.cron());
    if (env.EMAKTAB_LOGIN_SISTER) {
      const sis = sisterStub(env);
      // оценки сестры — раз в час, расписание — как у тебя
      if (!grades) ctx.waitUntil(sis.sisterCron());
      else if (new Date(event.scheduledTime).getUTCMinutes() === 0) ctx.waitUntil(sis.sisterGradesCron());
    }
  },
};
