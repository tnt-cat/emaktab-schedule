// Мини-приложение «Слова» (Telegram Mini App, адрес /words): карточки, тест, написать, собери, на слух.
// Слова и интервалы повторения хранит бот (src/words.js), упражнения идут здесь, в окне.
// «На слух» — голосом самого телефона (speechSynthesis): бесплатно, лимит ИИ не тратит.
import { THEME_CSS, TOGGLE_SVG } from './app.js';

export const WORDS_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="referrer" content="no-referrer">
<title>Слова</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
${THEME_CSS}
  .screen { gap: 16px; }
  button, input, textarea { font-family: inherit; }
  .t-light .card, .t-light .mode { box-shadow: 0 1px 3px rgba(20,32,58,.1); }
  .bar { display: flex; align-items: center; gap: 12px; }
  .bar h1 { font-size: 22px; margin: 0; flex: 1; }
  .badge { width: 48px; height: 48px; border-radius: 15px; }
  .card { background: var(--card); border-radius: 20px; padding: 16px; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; text-align: center; }
  .stats b { display: block; font-size: 24px; } .stats span { font-size: 12px; color: var(--muted); }
  .go { height: 54px; border: 0; border-radius: 14px; background: var(--accent); color: #fff; font: 700 17px system-ui, sans-serif; cursor: pointer; width: 100%; }
  .go:disabled { opacity: .5; }
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .mode { border: 0; border-radius: 16px; background: var(--card); color: var(--text); padding: 14px 12px; text-align: left; cursor: pointer; font: 600 15px system-ui, sans-serif; display: flex; gap: 10px; align-items: center; transition: transform .1s; }
  .mode:active, .opt:active, .tile:active { transform: scale(.97); }
  .mode i { font-style: normal; font-size: 22px; width: 36px; height: 36px; border-radius: 11px; background: var(--soft); display: flex; align-items: center; justify-content: center; flex: none; }
  .mode small { display: block; font-weight: 400; font-size: 12px; color: var(--muted); }
  .ghost { height: 48px; border: 2px solid var(--line); border-radius: 14px; background: transparent; color: var(--text); font: 600 15px system-ui, sans-serif; cursor: pointer; width: 100%; }
  .list { display: flex; flex-direction: column; }
  .item { display: flex; align-items: center; gap: 10px; padding: 10px 2px; border-bottom: 1px solid var(--line); }
  .item:last-child { border-bottom: 0; }
  .item div { flex: 1; min-width: 0; } .item b { display: block; overflow-wrap: anywhere; } .item span { font-size: 13px; color: var(--muted); }
  .lvl { display: flex; gap: 3px; } .lvl u { width: 6px; height: 6px; border-radius: 3px; background: var(--line); } .lvl u.on { background: var(--good); }
  .del { width: 34px; height: 34px; border: 0; border-radius: 10px; background: transparent; color: var(--muted); font-size: 18px; cursor: pointer; }
  summary { cursor: pointer; font-weight: 600; list-style: none; display: flex; justify-content: space-between; }
  summary::-webkit-details-marker { display: none; }
  textarea { width: 100%; min-height: 220px; border: 2px solid var(--line); border-radius: 14px; background: var(--field); color: var(--text); font: 16px/1.5 system-ui, sans-serif; padding: 12px; resize: vertical; outline: none; }
  textarea:focus { border-color: var(--accent); }
  .hint { font-size: 13px; color: var(--muted); }
  .msg { font-size: 14px; min-height: 20px; text-align: center; color: var(--warn); }
  .msg.bad { color: var(--bad); } .msg.good { color: var(--good); }
  /* занятие */
  .prog { flex: 1; height: 8px; border-radius: 4px; background: var(--line); overflow: hidden; }
  .prog div { height: 100%; background: var(--good); width: 0; transition: width .3s; }
  .x { width: 40px; height: 40px; border: 0; border-radius: 20px; background: var(--card); color: var(--text); font-size: 18px; cursor: pointer; }
  .task { font-size: 13px; color: var(--muted); text-align: center; text-transform: uppercase; letter-spacing: .06em; }
  .big { font-size: 32px; font-weight: 700; text-align: center; overflow-wrap: anywhere; }
  .flip { min-height: 220px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; cursor: pointer; text-align: center; }
  .flip .tr { font-size: 22px; color: var(--muted); }
  .opts { display: flex; flex-direction: column; gap: 10px; }
  .opt { min-height: 54px; border: 2px solid var(--line); border-radius: 14px; background: var(--card); color: var(--text); font: 600 17px system-ui, sans-serif; cursor: pointer; padding: 8px 12px; transition: transform .1s, background .15s, border-color .15s; }
  .opt.right, .tile.right { background: var(--good); border-color: var(--good); color: #fff; }
  .opt.wrong { background: var(--bad); border-color: var(--bad); color: #fff; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .no { background: var(--soft); color: var(--text); }
  .slots { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; min-height: 48px; }
  .slot { width: 36px; height: 44px; border-bottom: 3px solid var(--line); font: 700 24px system-ui, sans-serif; display: flex; align-items: center; justify-content: center; }
  .slot.sp { border-color: transparent; width: 14px; }
  .tiles { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
  .tile { width: 48px; height: 52px; border: 0; border-radius: 12px; background: var(--key); color: var(--text); font: 700 22px system-ui, sans-serif; cursor: pointer; transition: transform .1s, opacity .2s; }
  .tile.used { opacity: 0; pointer-events: none; }
  .shake { animation: shake .4s; }
  @keyframes shake { 20%,60% { transform: translateX(-8px); } 40%,80% { transform: translateX(8px); } }
  .box { display: flex; align-items: center; height: 54px; border: 2px solid var(--line); border-radius: 14px; background: var(--field); padding: 0 14px; }
  .box:focus-within { border-color: var(--accent); }
  .box input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--text); font: 600 18px system-ui, sans-serif; outline: none; }
  .say { width: 96px; height: 96px; border-radius: 48px; border: 0; background: var(--accent); color: #fff; margin: 8px auto; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .res { text-align: center; } .res b { font-size: 56px; display: block; }
</style>
</head>
<body class="t-dark">
<div id="home" class="screen hide">
  <div class="bar">
    <div class="badge"><svg width="30" height="30" viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="6" width="36" height="36" rx="9" fill="var(--accent)"/><text x="24" y="31" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="18" fill="#fff">Aa</text></svg></div>
    <h1>Слова</h1>
    <button class="tt" type="button" aria-label="Сменить тему">TOGGLE</button>
  </div>
  <div class="card stats"><div><b id="sAll">0</b><span>всего</span></div><div><b id="sLearn">0</b><span>выучено</span></div><div><b id="sDue">0</b><span>сегодня</span></div></div>
  <button class="go" id="goMix">▶ Повторить</button>
  <div class="modes" id="modes"></div>
  <button class="ghost" id="toAdd">＋ Добавить слова</button>
  <details class="card" id="wl"><summary><span id="wlTitle">Все слова</span><span>▾</span></summary><div class="list" id="list"></div></details>
</div>
<div id="add" class="screen hide">
  <div class="bar"><button class="x" id="addBack" aria-label="Назад">←</button><h1>Добавить слова</h1></div>
  <textarea id="addText" placeholder="apple — яблоко&#10;table — стол&#10;cat — кошка"></textarea>
  <span class="hint">Каждое слово с новой строки: слово, тире, перевод. Можно вставить сразу список из тетради.</span>
  <div class="msg" id="addMsg"></div>
  <button class="go" id="addGo">Добавить</button>
</div>
<div id="play" class="screen hide">
  <div class="bar"><button class="x" id="stop" aria-label="Закончить">✕</button><div class="prog"><div id="progBar"></div></div><span class="hint" id="progTxt">1/10</span></div>
  <div id="stage" style="display:flex;flex-direction:column;gap:16px;flex:1"></div>
</div>
<div id="done" class="screen hide">
  <div class="card res"><span class="hint">Занятие окончено</span><b id="score">0/0</b><span id="scoreTxt"></span></div>
  <button class="go" id="again">▶ Ещё</button>
  <button class="ghost" id="toHome">Готово</button>
</div>
<div id="out" class="screen hide"><div class="msg bad" id="outMsg" style="margin-top:40px"></div></div>
<script src="/words.js"></script>
</body>
</html>`.replaceAll('TOGGLE', TOGGLE_SVG);

export const WORDS_JS = `(function () {
  var tg = window.Telegram && window.Telegram.WebApp;
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  // ---- тема (как в окнах входа и PIN) ----
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  var dark = saved ? saved === 'dark' : !(tg && tg.colorScheme === 'light');
  function paint() {
    body.className = dark ? 't-dark' : 't-light';
    var bg = getComputedStyle(body).getPropertyValue('--bg').trim();
    try { if (tg && tg.setHeaderColor) { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); } } catch (e) {}
  }
  paint();
  [].forEach.call(document.querySelectorAll('.tt'), function (b) {
    b.addEventListener('click', function (e) {
      var r = e.currentTarget.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      var flip = function () { dark = !dark; paint(); try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (er) {} };
      if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return flip();
      var end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      document.startViewTransition(flip).ready.then(function () {
        document.documentElement.animate({ clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + end + 'px at ' + x + 'px ' + y + 'px)'] },
          { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
      }).catch(function () {});
    });
  });
  function show(id) { ['home', 'add', 'play', 'done', 'out'].forEach(function (s) { $(s).classList.toggle('hide', s !== id); }); window.scrollTo(0, 0); }
  function fail(t) { show('out'); $('outMsg').textContent = t; }
  if (!tg || !tg.initData) return fail('Это окно открывается только из Telegram — кнопкой «🔤 Слова» в боте.');
  tg.ready(); tg.expand();
  var hap = function (k) { try { if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred(k); } catch (e) {} };
  var tap = function () { try { if (tg.HapticFeedback) tg.HapticFeedback.selectionChanged(); } catch (e) {} };
  function api(data, done) {
    data.initData = tg.initData; data.m = 'words';
    fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), credentials: 'omit' })
      .then(function (r) { return r.json(); }).then(function (d) { done && done(d); })
      .catch(function () { done && done({ ok: false, msg: 'Нет связи с ботом, попробуй ещё раз.' }); });
  }
  var esc = function (t) { var d = document.createElement('div'); d.textContent = t; return d.innerHTML; };
  var nrm = function (s) { return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9' -]/g, '').replace(/\\s+/g, ' ').trim(); };
  var shuffle = function (a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  var latin = function (w) { return /^[a-z' -]+$/i.test(w); };
  function close(a, b) { // одна опечатка в слове от 5 букв — засчитываем
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
    var i = 0; while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
  }
  var canSpeak = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
  function speak(w) {
    if (!canSpeak) return;
    try { speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(w); u.lang = latin(w) ? 'en-US' : 'ru-RU'; u.rate = 0.9; speechSynthesis.speak(u); } catch (e) {}
  }
  var words = [], today = '';
  var MODES = [
    ['card', '🃏', 'Карточки', 'вспомни перевод'], ['quiz', '✅', 'Тест', '4 варианта'],
    ['type', '⌨️', 'Написать', 'по переводу'], ['build', '🧩', 'Собери', 'из букв'], ['ear', '🔊', 'На слух', 'голос телефона'],
  ];
  function home() {
    var due = words.filter(function (w) { return w.due <= today; }).length;
    $('sAll').textContent = words.length;
    $('sLearn').textContent = words.filter(function (w) { return w.box >= 5; }).length;
    $('sDue').textContent = due;
    $('goMix').textContent = words.length ? '▶ Повторить' + (due ? ' (' + due + ')' : '') : '▶ Сначала добавь слова';
    $('goMix').disabled = !words.length;
    $('modes').innerHTML = MODES.filter(function (m) { return m[0] !== 'ear' || (canSpeak && words.some(function (w) { return latin(w.w); })); }).map(function (m) {
      return '<button class="mode" data-m="' + m[0] + '"' + (words.length ? '' : ' disabled') + '><i>' + m[1] + '</i><span>' + m[2] + '<small>' + m[3] + '</small></span></button>';
    }).join('');
    $('wlTitle').textContent = 'Все слова (' + words.length + ')';
    $('list').innerHTML = words.length ? words.map(function (w) {
      var lv = ''; for (var i = 1; i <= 5; i++) lv += '<u class="' + (w.box >= i ? 'on' : '') + '"></u>';
      return '<div class="item"><div><b>' + esc(w.w) + '</b><span>' + esc(w.tr) + '</span></div><span class="lvl" title="как хорошо знаешь">' + lv + '</span>'
        + '<button class="del" data-id="' + w.id + '" aria-label="Удалить">✕</button></div>';
    }).join('') : '<span class="hint">Пока пусто — нажми «＋ Добавить слова».</span>';
    show('home');
  }
  function load() {
    api({ act: 'list' }, function (d) {
      if (!d.ok) return fail(d.msg || 'Не получилось загрузить слова.');
      words = d.words || []; today = d.today; home();
    });
  }
  $('modes').addEventListener('click', function (e) { var b = e.target.closest('.mode'); if (b && !b.disabled) start(b.getAttribute('data-m')); });
  $('goMix').addEventListener('click', function () { start('mix'); });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('.del'); if (!b) return;
    var w = words.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
    var go = function () { api({ act: 'del', id: w.id }, function (d) { if (d.ok) { words = d.words; home(); $('wl').open = true; } }); };
    if (tg.showConfirm) tg.showConfirm('Удалить «' + w.w + '»?', function (ok) { if (ok) go(); }); else go();
  });
  // ---- добавить ----
  $('toAdd').addEventListener('click', function () { $('addMsg').textContent = ''; show('add'); $('addText').focus(); });
  $('addBack').addEventListener('click', home);
  $('addGo').addEventListener('click', function () {
    var t = $('addText').value.trim(); if (!t) return;
    $('addGo').disabled = true;
    api({ act: 'add', text: t }, function (d) {
      $('addGo').disabled = false;
      if (!d.ok) { $('addMsg').className = 'msg bad'; $('addMsg').textContent = d.msg || 'Ошибка'; hap('error'); return; }
      words = d.words; $('addText').value = ''; hap('success');
      $('addMsg').className = 'msg good'; $('addMsg').textContent = 'Добавлено: ' + d.added + (d.skipped ? ' (повторы пропустил: ' + d.skipped + ')' : '');
      setTimeout(home, 900);
    });
  });
  // ---- занятие ----
  var ses = null;
  function start(mode) {
    if (!words.length) return;
    var pool = words.filter(function (w) { return w.due <= today; }).sort(function (a, b) { return a.box - b.box; });
    if (pool.length < 10) pool = pool.concat(shuffle(words.filter(function (w) { return pool.indexOf(w) < 0; })).sort(function (a, b) { return a.box - b.box; }));
    pool = shuffle(pool.slice(0, 10));
    if (mode === 'ear') pool = pool.filter(function (w) { return latin(w.w); });
    if (!pool.length) return home();
    ses = { mode: mode, list: pool, i: 0, good: 0 };
    show('play'); next();
  }
  function pick(w) {
    if (ses.mode !== 'mix') return ses.mode;
    var can = w.box === 0 ? ['card', 'quiz'] : w.box === 1 ? ['quiz', 'build'] : ['type', 'build', 'quiz'];
    if (canSpeak && latin(w.w) && w.box >= 1) can.push('ear');
    return can[Math.floor(Math.random() * can.length)];
  }
  function answer(w, ok) {
    if (ok) ses.good++;
    hap(ok ? 'success' : 'error');
    api({ act: 'res', id: w.id, ok: ok }, function (d) {
      if (d && d.ok) words.forEach(function (x) { if (x.id === w.id) { x.box = d.box; x.due = d.due; } });
    });
  }
  function next() {
    if (ses.i >= ses.list.length) return finish();
    var w = ses.list[ses.i];
    $('progBar').style.width = (ses.i / ses.list.length * 100) + '%';
    $('progTxt').textContent = (ses.i + 1) + '/' + ses.list.length;
    var kind = pick(w), st = $('stage');
    var go = function () { ses.i++; next(); };
    var others = function (field) { return shuffle(words.filter(function (x) { return x.id !== w.id; })).slice(0, 3).map(function (x) { return x[field]; }); };
    if (kind === 'card') {
      st.innerHTML = '<div class="task">Вспомни перевод</div><div class="card flip" id="fl"><div class="big">' + esc(w.w) + '</div><div class="tr hint">нажми, чтобы перевернуть</div></div>'
        + '<div class="two hide" id="cb"><button class="go no" id="cn">Не помню</button><button class="go" id="cy">Помню</button></div>';
      if (latin(w.w)) speak(w.w);
      $('fl').addEventListener('click', function () { $('fl').querySelector('.tr').textContent = w.tr; $('fl').querySelector('.tr').className = 'tr'; $('cb').classList.remove('hide'); tap(); });
      $('cn').addEventListener('click', function () { answer(w, false); go(); });
      $('cy').addEventListener('click', function () { answer(w, true); go(); });
    } else if (kind === 'quiz' || kind === 'ear') {
      var opts = shuffle([w.tr].concat(others('tr')));
      st.innerHTML = '<div class="task">' + (kind === 'ear' ? 'Послушай и выбери перевод' : 'Выбери перевод') + '</div>'
        + (kind === 'ear' ? '<button class="say" id="say" aria-label="Послушать ещё раз"><svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M11 5L6 9H3v6h3l5 4z" fill="#fff"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg></button>' : '<div class="card big">' + esc(w.w) + '</div>')
        + '<div class="opts">' + opts.map(function (o) { return '<button class="opt">' + esc(o) + '</button>'; }).join('') + '</div>';
      if (kind === 'ear') { speak(w.w); $('say').addEventListener('click', function () { speak(w.w); }); }
      var done = false;
      [].forEach.call(st.querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () {
          if (done) return; done = true;
          var ok = b.textContent === w.tr;
          b.classList.add(ok ? 'right' : 'wrong');
          if (!ok) [].forEach.call(st.querySelectorAll('.opt'), function (x) { if (x.textContent === w.tr) x.classList.add('right'); });
          answer(w, ok);
          setTimeout(go, ok ? 650 : 1400);
        });
      });
    } else if (kind === 'type') {
      st.innerHTML = '<div class="task">Напиши слово</div><div class="card big">' + esc(w.tr) + '</div>'
        + '<form id="tf" class="box"><input id="ti" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="слово"></form>'
        + '<div class="msg" id="tm"></div><button class="go" id="tg">Проверить</button>';
      var inp = $('ti'), checked = false; setTimeout(function () { inp.focus(); }, 50);
      var check = function (e) {
        if (e) e.preventDefault();
        if (checked) return go();
        if (!inp.value.trim()) return;
        checked = true;
        var ok = close(nrm(inp.value), nrm(w.w));
        $('tm').className = 'msg ' + (ok ? 'good' : 'bad');
        $('tm').innerHTML = ok ? (nrm(inp.value) === nrm(w.w) ? 'Верно!' : 'Верно, но пишется: <b>' + esc(w.w) + '</b>') : 'Правильно: <b>' + esc(w.w) + '</b>';
        $('tg').textContent = 'Дальше'; answer(w, ok);
      };
      $('tf').addEventListener('submit', check); $('tg').addEventListener('click', check);
    } else { // build
      var letters = w.w.split(''), need = 0, missed = false;
      st.innerHTML = '<div class="task">Собери слово</div><div class="card big">' + esc(w.tr) + '</div>'
        + '<div class="slots" id="sl">' + letters.map(function (c) { return '<span class="slot' + (c === ' ' ? ' sp' : '') + '"></span>'; }).join('') + '</div>'
        + '<div class="tiles" id="tl">' + shuffle(letters.map(function (c, i) { return [c, i]; }).filter(function (x) { return x[0] !== ' '; }))
          .map(function (x) { return '<button class="tile">' + esc(x[0].toLowerCase()) + '</button>'; }).join('') + '</div>';
      var slots = st.querySelectorAll('.slot');
      var skip = function () { while (need < letters.length && letters[need] === ' ') need++; };
      skip();
      [].forEach.call(st.querySelectorAll('.tile'), function (b) {
        b.addEventListener('click', function () {
          if (b.textContent === letters[need].toLowerCase()) {
            slots[need].textContent = letters[need]; b.classList.add('used'); need++; skip(); tap();
            if (need >= letters.length) { answer(w, !missed); setTimeout(go, 600); }
          } else {
            missed = true; $('tl').classList.remove('shake'); void $('tl').offsetWidth; $('tl').classList.add('shake'); hap('error');
          }
        });
      });
    }
  }
  function finish() {
    $('progBar').style.width = '100%';
    $('score').textContent = ses.good + '/' + ses.list.length;
    var p = ses.list.length ? ses.good / ses.list.length : 0;
    $('scoreTxt').textContent = p >= 0.9 ? 'Отлично!' : p >= 0.6 ? 'Хорошо, повторим ошибки завтра' : 'Ничего, слова с ошибками будут завтра снова';
    show('done');
  }
  $('stop').addEventListener('click', function () { home(); });
  $('again').addEventListener('click', function () { start(ses ? ses.mode : 'mix'); });
  $('toHome').addEventListener('click', home);
  load();
})();`;
