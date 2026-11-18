// Окно входа (Telegram Mini App): логин/пароль eMaktab и PIN пульта.
// Работает только внутри Telegram: сервер проверяет подпись Telegram (initData) и одноразовый код из кнопки.
// Никаких сторонних скриптов, кроме официального telegram-web-app.js.

// ---- окно входа (Telegram Mini App): проверка подписи Telegram ----
// Подпись initData считается из токена бота: подделать её без токена нельзя. Хранить ничего не нужно.
const hexBytes = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
export async function checkInitData(initData, token, maxAge = 600) {
  if (typeof initData !== 'string' || !initData || initData.length > 4096) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  p.delete('hash');
  const dcs = [...p.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const enc = new TextEncoder();
  const k1 = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secret = await crypto.subtle.sign('HMAC', k1, enc.encode(token));
  const k2 = await crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  if (!(await crypto.subtle.verify('HMAC', k2, hexBytes(hash), enc.encode(dcs)))) return null;
  const at = Number(p.get('auth_date'));
  if (!at || Math.abs(Date.now() / 1000 - at) > maxAge) return { expired: true };
  let user = null;
  try { user = JSON.parse(p.get('user') || 'null'); } catch { /* нет */ }
  return user?.id ? { uid: String(user.id) } : null;
}
export const SEC_HEADERS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
  'Content-Security-Policy': "default-src 'none'; script-src 'self' https://telegram.org; style-src 'unsafe-inline'; "
    + "connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors https://web.telegram.org",
};


export const APP_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="referrer" content="no-referrer">
<title>Вход</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px 20px; font: 16px/1.4 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif;
    background: var(--tg-theme-bg-color, #fff); color: var(--tg-theme-text-color, #111); }
  h1 { font-size: 20px; margin: 0 0 6px; }
  p.hint { margin: 0 0 18px; color: var(--tg-theme-hint-color, #777); font-size: 14px; }
  label { display: block; margin: 0 0 6px; font-size: 14px; color: var(--tg-theme-hint-color, #777); }
  input[type=text], input[type=password], input[inputmode] { width: 100%; padding: 12px 14px; margin: 0 0 14px; font-size: 17px;
    border: 1px solid var(--tg-theme-hint-color, #ccc); border-radius: 10px;
    background: var(--tg-theme-secondary-bg-color, #f4f4f5); color: inherit; outline: none; }
  input.pin { letter-spacing: 8px; text-align: center; font-size: 24px; }
  .check { display: flex; gap: 10px; align-items: flex-start; margin: 4px 0 18px; font-size: 15px; }
  .check input { width: 20px; height: 20px; margin: 1px 0 0; flex: none; }
  .check small { display: block; color: var(--tg-theme-hint-color, #777); font-size: 13px; }
  button { width: 100%; padding: 14px; font-size: 17px; border: 0; border-radius: 10px;
    background: var(--tg-theme-button-color, #2481cc); color: var(--tg-theme-button-text-color, #fff); }
  button:disabled { opacity: .5; }
  #out { min-height: 22px; margin: 14px 0 0; text-align: center; }
  #out.bad { color: #d33; } #out.good { color: #2a2; }
  .hide { display: none; }
</style>
</head>
<body>
<form id="f" class="hide" autocomplete="on">
  <h1 id="title"></h1>
  <p class="hint" id="hint"></p>
  <div id="loginBox" class="hide">
    <label for="login">Логин eMaktab</label>
    <input id="login" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="100">
    <label for="password">Пароль</label>
    <input id="password" type="password" autocomplete="current-password" maxlength="100">
    <div class="check"><input id="remember" type="checkbox" checked>
      <label for="remember" style="margin:0;color:inherit">Запомнить пароль
        <small>Хранится только в зашифрованном виде. Без галочки бот войдёт один раз и попросит войти снова, когда сайт завершит сессию.</small></label></div>
  </div>
  <div id="pinBox" class="hide">
    <label for="pin">PIN</label>
    <input id="pin" class="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]*">
    <div id="pin2Box" class="hide">
      <label for="pin2">Повтори PIN</label>
      <input id="pin2" class="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]*">
    </div>
  </div>
  <button id="go" type="submit">Готово</button>
</form>
<div id="out"></div>
<script src="/app.js"></script>
</body>
</html>`;

export const APP_JS = `(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  var q = new URLSearchParams(location.search);
  var m = q.get('m'), n = q.get('n') || '', set = q.get('s') === '1';
  var $ = function (id) { return document.getElementById(id); };
  var out = $('out');
  function say(text, cls) { out.textContent = text; out.className = cls || ''; }
  if (!tg || !tg.initData) { say('Это окно открывается только из Telegram — через кнопку в боте.', 'bad'); return; }
  tg.ready(); tg.expand();
  var f = $('f');
  if (m === 'login') {
    $('title').textContent = 'Вход в eMaktab';
    $('hint').textContent = 'Логин и пароль уходят прямо боту и не попадают в чат.';
    $('loginBox').className = '';
  } else if (m === 'pin') {
    $('title').textContent = set ? 'Придумай PIN пульта' : 'PIN пульта';
    $('hint').textContent = set ? '4–6 цифр. Бот хранит только хэш.' : 'Введи PIN — пульт откроется в чате.';
    $('pinBox').className = '';
    if (set) $('pin2Box').className = '';
  } else { say('Неизвестное окно.', 'bad'); return; }
  f.className = '';
  setTimeout(function () { (m === 'login' ? $('login') : $('pin')).focus(); }, 300);
  var busy = false;
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    var body = { initData: tg.initData, m: m, n: n };
    if (m === 'login') {
      body.login = $('login').value.trim(); body.password = $('password').value; body.remember = $('remember').checked;
      if (!body.login || !body.password) return say('Нужны логин и пароль.', 'bad');
    } else {
      body.pin = $('pin').value;
      if (!/^[0-9]{4,6}$/.test(body.pin)) return say('Нужно 4–6 цифр.', 'bad');
      if (set) { body.pin2 = $('pin2').value; if (body.pin2 !== body.pin) return say('PIN не совпал.', 'bad'); }
    }
    busy = true; $('go').disabled = true; say(m === 'login' ? 'Проверяю вход… (до минуты)' : 'Проверяю…');
    fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        busy = false;
        if (d.ok) { say('✅ Готово', 'good'); if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success'); setTimeout(function () { tg.close(); }, 700); return; }
        say(d.msg || 'Не получилось.', 'bad');
        if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('error');
        if (m === 'pin') { $('pin').value = ''; if (set) $('pin2').value = ''; }
        else $('password').value = '';
        if (d.done) { f.className = 'hide'; setTimeout(function () { tg.close(); }, 2500); } else $('go').disabled = false;
      })
      .catch(function () { busy = false; $('go').disabled = false; say('Нет связи с ботом, попробуй ещё раз.', 'bad'); });
  });
})();`;
