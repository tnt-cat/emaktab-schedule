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


// /theme.js — первым в <head> каждого окна: тема день/ночь ставится на <html> ДО первой отрисовки.
// Иначе при переходе ИИ ↔ Слова сначала рисовалась тёмная «заготовка», а потом нужная тема — мелькал тёмный экран.
export const THEME_BOOT_JS = `(function () {
  var t = null; try { t = localStorage.getItem('theme'); } catch (e) {}
  var dark = t ? t === 'dark' : !(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.className = dark ? 't-dark' : 't-light';
})();`;

// Общее для всех окон (вход, PIN, «Слова»): тема день/ночь и кнопка солнце/луна
export const THEME_CSS = `  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { height: 100%; }
  body { margin: 0; font: 16px/1.4 -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
  ::view-transition-old(root), ::view-transition-new(root) { animation: none; mix-blend-mode: normal; }
  /* тёмная — серая, как «Soft dark» в GitHub (без синего); главная кнопка зелёная, как у GitHub */
  .t-dark { --bg:#22272e; --card:#2d333b; --field:#1c2128; --line:#444c56; --text:#cdd9e5; --muted:#768390; --accent:#347d39; --icon:#adbac7; --key:#373e47; --soft:#373e47; --warn:#c69026; --bad:#e5534b; --good:#57ab5a; }
  .t-light { --bg:#eef3fb; --card:#ffffff; --field:#f4f7fc; --line:#c9d5ea; --text:#14203a; --muted:#4d5b78; --accent:#3d7be3; --icon:#2f66c8; --key:#dfe8fb; --soft:#dfe8fb; --warn:#8a5300; --bad:#c62828; --good:#1e7d3c; }
  .screen { min-height: 100%; display: flex; flex-direction: column; padding: 16px 20px 28px; gap: 18px; max-width: 480px; margin: 0 auto; }
  .top { display: flex; justify-content: flex-end; }
  .tt { width: 44px; height: 44px; border-radius: 22px; border: 0; background: var(--card); color: var(--text); display: flex; align-items: center; justify-content: center; cursor: pointer; transition: transform .15s; }
  .tt:active { transform: scale(.9); }
  .tt { position: relative; }
  .tt svg { position: absolute; left: 10px; top: 10px; transition: transform .5s cubic-bezier(.4,0,.2,1), opacity .35s; }
  .tt .moon { opacity: 0; transform: rotate(-90deg) scale(.5); }
  .t-light .tt .sun { opacity: 0; transform: rotate(90deg) scale(.5); }
  .t-light .tt .moon { opacity: 1; transform: none; }
  .badge { width: 72px; height: 72px; border-radius: 22px; background: var(--soft); display: flex; align-items: center; justify-content: center; }
  .hide { display: none !important; }
`;
export const TOGGLE_SVG = '<svg class="sun" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/>'
  + '<path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>'
  + '<svg class="moon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z" fill="currentColor"/></svg>';

export const APP_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="referrer" content="no-referrer">
<title>Schedule</title>
<script src="/theme.js?v=__V__"></script>
<script src="https://telegram.org/js/telegram-web-app.js" defer></script>
<style>
${THEME_CSS}  /* PIN */
  .pin { align-items: center; padding-bottom: 36px; }
  .pin h1 { font-size: 22px; margin: 18px 0 0; }
  .sub { font-size: 15px; color: var(--muted); }
  .dots { display: flex; gap: 16px; margin-top: 24px; height: 16px; }
  .dot { width: 16px; height: 16px; border-radius: 8px; border: 2px solid var(--line); transition: background .15s, border-color .15s, transform .15s; }
  .dot.on { background: var(--icon); border-color: var(--icon); transform: scale(1.08); }
  .dots.shake { animation: shake .4s; }
  @keyframes shake { 20%,60% { transform: translateX(-8px); } 40%,80% { transform: translateX(8px); } }
  .msg { font-size: 14px; min-height: 20px; text-align: center; color: var(--warn); }
  .msg.bad { color: var(--bad); } .msg.good { color: var(--good); }
  .pad { display: grid; grid-template-columns: repeat(3, 76px); gap: 14px 26px; justify-content: center; margin-top: auto; }
  .pad { touch-action: manipulation; user-select: none; -webkit-user-select: none; }
  .key { width: 76px; height: 76px; border: 0; border-radius: 38px; background: var(--key); color: var(--text); font: 500 28px system-ui, sans-serif; cursor: pointer; transition: transform .08s, filter .15s; touch-action: manipulation; }
  .key.down, .key:active { transform: scale(.92); filter: brightness(1.15); }
  .key.ghost { background: transparent; color: var(--muted); display: flex; align-items: center; justify-content: center; }
  .key.ok { background: var(--accent); color: #fff; display: flex; align-items: center; justify-content: center; }
  .key:disabled { opacity: .35; }
  .foot { font-size: 12px; color: var(--muted); text-align: center; }
  /* вход */
  .head { display: flex; align-items: center; gap: 14px; }
  .head .badge { width: 56px; height: 56px; border-radius: 18px; }
  .head b { font-size: 22px; display: block; }
  .card { background: var(--card); border-radius: 20px; padding: 18px; display: flex; flex-direction: column; gap: 14px; }
  .fld label { display: block; font-size: 13px; color: var(--muted); font-weight: 600; margin: 0 0 6px; }
  .box { display: flex; align-items: center; height: 50px; border: 2px solid var(--line); border-radius: 12px; background: var(--field); padding: 0 6px 0 14px; transition: border-color .15s; }
  .box:focus-within { border-color: var(--accent); }
  .box input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--text); font: 500 16px system-ui, sans-serif; outline: none; height: 100%; }
  .eye { width: 40px; height: 40px; border: 0; background: transparent; color: var(--muted); display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-top: 4px; }
  .row b { font-size: 15px; display: block; } .row small { font-size: 12px; color: var(--muted); }
  .sw { width: 52px; height: 32px; border: 0; border-radius: 16px; background: var(--line); padding: 3px; display: flex; cursor: pointer; transition: background .2s; flex: none; }
  .sw span { width: 26px; height: 26px; border-radius: 13px; background: #fff; transition: transform .2s; }
  .sw[aria-checked="true"] { background: var(--accent); } .sw[aria-checked="true"] span { transform: translateX(20px); }
  .notes { display: flex; flex-direction: column; gap: 8px; align-items: center; }
  .note { display: flex; gap: 8px; align-items: center; font-size: clamp(11px, 3.4vw, 13px); color: var(--muted); white-space: nowrap; }
  .go { height: 54px; border: 0; border-radius: 14px; background: var(--accent); color: #fff; font: 700 17px system-ui, sans-serif; margin-top: auto; cursor: pointer; }
  .go:disabled { opacity: .55; }
</style>
</head>
<body>
<div id="pinScr" class="screen pin hide">
  <div class="top" style="align-self:stretch"><button class="tt" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <div class="badge"><svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><path d="M15 22v-6a9 9 0 0 1 18 0v6" fill="none" stroke="var(--icon)" stroke-width="4" stroke-linecap="round"/><rect x="8" y="20" width="32" height="24" rx="7" fill="var(--accent)"/><g fill="#fff"><circle cx="17" cy="28" r="2.2"/><circle cx="24" cy="28" r="2.2"/><circle cx="31" cy="28" r="2.2"/><circle cx="17" cy="36" r="2.2"/><circle cx="24" cy="36" r="2.2"/><circle cx="31" cy="36" r="2.2"/></g></svg></div>
  <h1 id="pinTitle">Пульт</h1>
  <span class="sub" id="pinSub">Введи PIN</span>
  <div class="dots" id="dots" aria-live="polite"></div>
  <div class="msg" id="pinMsg"></div>
  <div class="pad" id="pad"></div>
  <span class="foot">Бот хранит только хэш PIN</span>
</div>
<form id="loginScr" class="screen hide" autocomplete="on">
  <div class="top"><button class="tt" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <div class="head">
    <div class="badge"><svg width="40" height="40" viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="9" width="38" height="34" rx="8" fill="var(--accent)"/><path d="M5 17a8 8 0 0 1 8-8h22a8 8 0 0 1 8 8v3H5z" fill="#000" opacity=".2"/><rect x="14" y="4" width="5" height="10" rx="2.5" fill="var(--icon)"/><rect x="29" y="4" width="5" height="10" rx="2.5" fill="var(--icon)"/><rect x="10" y="23" width="28" height="15" rx="4" fill="var(--card)"/><path d="M17 30.5l4.5 4.5 9-9" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
    <div><b>Вход в eMaktab</b><span class="sub" style="font-size:14px">чтобы бот видел твой дневник</span></div>
  </div>
  <div class="card">
    <div class="fld"><label for="login">Логин</label><div class="box"><input id="login" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" maxlength="100"></div></div>
    <div class="fld"><label for="password">Пароль</label><div class="box"><input id="password" type="password" autocomplete="current-password" maxlength="100">
      <button class="eye" id="eye" type="button" aria-label="Показать пароль"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div>
    <div class="row"><div><b id="rmLbl">Запомнить пароль</b><small>в зашифрованном виде</small></div>
      <button class="sw" id="remember" type="button" role="switch" aria-checked="true" aria-labelledby="rmLbl"><span></span></button></div>
  </div>
  <div class="notes">
    <div class="note"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--icon)" stroke-width="2" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Логин и пароль не попадают в чат</div>
    <div class="note"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--icon)" stroke-width="2" aria-hidden="true"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/></svg>Один дневник — только у одного человека</div>
  </div>
  <div class="msg" id="loginMsg"></div>
  <button class="go" id="go" type="submit">Войти</button>
</form>
<div id="out" class="screen hide"><div class="msg bad" id="outMsg" style="margin-top:40px"></div></div>
<script src="/app.js?v=__V__" defer></script>
</body>
</html>`.replaceAll('TOGGLE', TOGGLE_SVG);

export const APP_JS = `(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  var q = new URLSearchParams(location.search);
  var m = q.get('m'), n = q.get('n') || '', set = q.get('s') === '1';
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  // ---- тема: как в Telegram, переключатель солнце/луна, круг новой темы расходится от кнопки ----
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  var dark = saved ? saved === 'dark' : !(tg && tg.colorScheme === 'light');
  function paint() {
    document.documentElement.className = dark ? 't-dark' : 't-light'; // тема — на <html> (её ставит /theme.js ещё до отрисовки)
    var bg = getComputedStyle(body).getPropertyValue('--bg').trim();
    try { if (tg && tg.setHeaderColor) { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); } } catch (e) {}
    [].forEach.call(document.querySelectorAll('.tt'), function (b) { b.setAttribute('aria-label', dark ? 'Дневная тема' : 'Ночная тема'); });
  }
  paint();
  function toggle(e) {
    var r = e.currentTarget.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    var flip = function () { dark = !dark; paint(); try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (er) {} };
    if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) { flip(); return; }
    var w = innerWidth, h = innerHeight, end = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    var vt = document.startViewTransition(flip);
    vt.ready.then(function () {
      document.documentElement.animate({ clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + end + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(function () {});
  }
  [].forEach.call(document.querySelectorAll('.tt'), function (b) { b.addEventListener('click', toggle); });
  function fail(text) { $('out').className = 'screen'; $('outMsg').textContent = text; }
  if (!tg || !tg.initData) return fail('Это окно открывается только из Telegram — через кнопку в боте.');
  if (q.get('d') === '1') document.title = 'Демо';
  tg.ready(); tg.expand();
  var busy = false;
  function haptic(kind) { if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred(kind); }
  var demo = q.get('d') === '1', tries = 3;
  function send(data, done) {
    busy = true;
    if (demo) { // окно для проверки (/test): ничего не отправляет и не сохраняет
      return setTimeout(function () {
        busy = false;
        if (m === 'pin' && !set && data.pin === '0000') { tries--; return done({ ok: false, msg: tries > 0 ? 'Неверный PIN. Осталось попыток: ' + tries + ' (демо)' : 'Пульт заблокирован (демо)', done: tries <= 0 }); }
        if (m === 'login' && data.password === 'wrong') return done({ ok: false, msg: 'Неверный логин или пароль (демо)' });
        done({ ok: true });
      }, 700);
    }
    data.initData = tg.initData; data.m = m; data.n = n;
    fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (d) { busy = false; done(d); })
      .catch(function () { busy = false; done({ ok: false, msg: 'Нет связи с ботом, попробуй ещё раз.' }); });
  }
  // ---- PIN: клавиатура ----
  if (m === 'pin') {
    $('pinScr').classList.remove('hide');
    var pin = '', first = null, MAX = 6;
    var title = $('pinTitle'), sub = $('pinSub'), msg = $('pinMsg'), dots = $('dots'), pad = $('pad');
    title.textContent = (set ? 'Придумай PIN' : 'Пульт') + (demo ? ' · демо' : '');
    function stage() { sub.textContent = set ? (first === null ? '4–6 цифр — для входа в пульт' : 'Повтори PIN') : 'Введи PIN'; }
    stage();
    function draw() {
      var html = '';
      for (var i = 0; i < Math.max(4, pin.length); i++) html += '<div class="dot' + (i < pin.length ? ' on' : '') + '"></div>';
      dots.innerHTML = html;
      okBtn.disabled = pin.length < 4 || busy;
    }
    function say(t, c) { msg.textContent = t || ''; msg.className = 'msg' + (c ? ' ' + c : ''); }
    function shake() { dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake'); }
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'ok', '0', 'del'];
    var okBtn;
    keys.forEach(function (k) {
      var b = document.createElement('button');
      b.type = 'button';
      if (k === 'ok') { b.className = 'key ok'; b.setAttribute('aria-label', 'Готово'); b.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>'; okBtn = b; }
      else if (k === 'del') { b.className = 'key ghost'; b.setAttribute('aria-label', 'Стереть'); b.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 5h11v14H9l-6-7z"/><path d="M13 10l4 4M17 10l-4 4"/></svg>'; }
      else { b.className = 'key'; b.textContent = k; }
      // pointerdown — каждое касание сразу, даже если жмёшь быстро несколькими пальцами
      b.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        b.classList.add('down'); setTimeout(function () { b.classList.remove('down'); }, 120);
        press(k);
      });
      b.addEventListener('click', function (e) { if (e.detail === 0) press(k); }); // Enter/пробел с клавиатуры
      pad.appendChild(b);
    });
    function press(k) {
      if (busy) return;
      if (k === 'del') { pin = pin.slice(0, -1); say(''); }
      else if (k === 'ok') return submit();
      else if (pin.length < MAX) { pin += k; if (tg.HapticFeedback) tg.HapticFeedback.selectionChanged(); }
      draw();
    }
    function submit() {
      if (pin.length < 4) return;
      if (set && first === null) { first = pin; pin = ''; stage(); say(''); draw(); return; }
      if (set && pin !== first) { first = null; pin = ''; stage(); say('PIN не совпал — придумай заново.', 'bad'); haptic('error'); shake(); draw(); return; }
      var data = { pin: pin };
      if (set) data.pin2 = pin;
      say('Проверяю…', ''); okBtn.disabled = true;
      send(data, function (d) {
        if (d.ok) { say('✅ Готово', 'good'); haptic('success'); setTimeout(function () { tg.close(); }, 600); return; }
        haptic('error'); shake();
        pin = ''; if (set) { first = null; stage(); }
        say(d.msg || 'Не получилось.', 'bad'); draw();
        if (d.done) { pad.style.visibility = 'hidden'; setTimeout(function () { tg.close(); }, 2500); }
      });
    }
    document.addEventListener('keydown', function (e) {
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') press('ok');
    });
    draw();
    return;
  }
  // ---- вход в eMaktab: одна карточка ----
  if (m === 'login') {
    var f = $('loginScr'), lmsg = $('loginMsg'), rm = $('remember');
    f.classList.remove('hide');
    function lsay(t, c) { lmsg.textContent = t || ''; lmsg.className = 'msg' + (c ? ' ' + c : ''); }
    $('eye').addEventListener('click', function () {
      var p = $('password'), show = p.type === 'password';
      p.type = show ? 'text' : 'password';
      this.setAttribute('aria-label', show ? 'Скрыть пароль' : 'Показать пароль');
    });
    rm.addEventListener('click', function () { rm.setAttribute('aria-checked', rm.getAttribute('aria-checked') === 'true' ? 'false' : 'true'); });
    setTimeout(function () { $('login').focus(); }, 300);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      var data = { login: $('login').value.trim(), password: $('password').value, remember: rm.getAttribute('aria-checked') === 'true' };
      if (!data.login || !data.password) return lsay('Нужны логин и пароль.', 'bad');
      $('go').disabled = true; lsay('Проверяю вход… (до минуты)', '');
      send(data, function (d) {
        if (d.ok) { lsay('✅ Готово', 'good'); haptic('success'); setTimeout(function () { tg.close(); }, 700); return; }
        lsay(d.msg || 'Не получилось.', 'bad'); haptic('error');
        $('password').value = '';
        if (d.done) { setTimeout(function () { tg.close(); }, 2500); } else $('go').disabled = false;
      });
    });
    return;
  }
  fail('Неизвестное окно.');
})();`;
