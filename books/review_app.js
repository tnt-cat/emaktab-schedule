// Мини-приложение «Вырезки» (окно /review): владелец сам листает вырезки книг, плохие кладёт в папки
// (1, 2, 3… — назвать можно потом), отмечает «нет задания» на странице, листает страницы книги и скачивает PDF.
// Данные и отметки — books/review.js (act: list, book, mark, unmark, rename, delfolder, folder, sync).
import { THEME_CSS, TOGGLE_SVG } from '../src/app.js';

export const REVIEW_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="referrer" content="no-referrer">
<title>Вырезки</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
${THEME_CSS}
  .screen { gap: 12px; max-width: 760px; padding: 12px 12px 90px; }
  .bar { display: flex; align-items: center; gap: 10px; position: sticky; top: 0; z-index: 5; background: var(--bg); padding: 6px 0; }
  .bar h1 { flex: 1; font-size: 18px; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ib { width: 40px; height: 40px; border-radius: 20px; border: 0; background: var(--card); color: var(--text); display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
  .ib svg { width: 22px; height: 22px; }
  .muted { color: var(--muted); font-size: 14px; }
  .card { background: var(--card); border-radius: 16px; padding: 14px 16px; display: flex; align-items: center; gap: 12px; cursor: pointer; border: 0; color: var(--text); text-align: left; width: 100%; font: inherit; }
  .card b { display: block; font-size: 16px; }
  .card .grow { flex: 1; min-width: 0; }
  .pill { background: var(--soft); border-radius: 12px; padding: 3px 10px; font-size: 13px; white-space: nowrap; }
  .pill.bad { background: var(--bad); color: #fff; }
  .sec { font-weight: 700; font-size: 15px; margin: 8px 2px 0; }
  .folders { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { border: 0; border-radius: 14px; padding: 8px 14px; background: var(--card); color: var(--text); font: inherit; font-size: 15px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
  .chip.on { background: var(--bad); color: #fff; }
  .chip.add { background: var(--soft); }
  .tabs { display: flex; gap: 8px; }
  .tabs .chip.on { background: var(--accent); }
  .grp { margin-top: 6px; }
  .grp h3 { font-size: 14px; margin: 10px 2px 6px; color: var(--muted); font-weight: 600; display: flex; justify-content: space-between; }
  .grp h3 a { color: var(--icon); text-decoration: none; cursor: pointer; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .th { position: relative; background: #fff; border-radius: 10px; overflow: hidden; cursor: pointer; min-height: 60px; border: 2px solid transparent; }
  .th.mk { border-color: var(--bad); }
  .th img { width: 100%; display: block; max-height: 220px; object-fit: contain; object-position: top; }
  .th .n { position: absolute; left: 4px; top: 4px; max-width: calc(100% - 8px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: rgba(0,0,0,.6); color: #fff; font-size: 12px; border-radius: 8px; padding: 1px 7px; }
  .th .f { position: absolute; right: 4px; top: 4px; background: var(--bad); color: #fff; font-size: 12px; border-radius: 8px; padding: 1px 7px; max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sheet { position: fixed; inset: 0; background: var(--bg); z-index: 20; display: flex; flex-direction: column; }
  .sheet .bar { padding: 8px 12px; }
  .sheet .body { flex: 1; overflow: auto; padding: 0 12px; -webkit-overflow-scrolling: touch; }
  .big { background: #fff; border-radius: 12px; overflow: hidden; }
  .big img { width: 100%; display: block; }
  .foot { padding: 10px 12px 18px; display: flex; flex-direction: column; gap: 10px; background: var(--bg); border-top: 1px solid var(--line); }
  .btn { border: 0; border-radius: 14px; padding: 13px; font: inherit; font-weight: 600; background: var(--accent); color: #fff; cursor: pointer; }
  .btn.sec2 { background: var(--card); color: var(--text); }
  .row { display: flex; gap: 8px; }
  .row > * { flex: 1; }
  .page { position: relative; background: #fff; border-radius: 10px; overflow: hidden; }
  .page img { width: 100%; display: block; }
  .dot { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 13px; background: var(--bad); color: #fff; font-size: 12px; display: flex; align-items: center; justify-content: center; border: 2px solid #fff; }
  .dot.new { background: var(--warn); }
  input.txt { width: 100%; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--field); color: var(--text); font: inherit; }
  .more { text-align: center; padding: 16px; color: var(--muted); }
  .toast { position: fixed; left: 50%; top: 64px; transform: translateX(-50%); background: var(--card); color: var(--text); padding: 10px 16px; border-radius: 14px; box-shadow: 0 4px 18px rgba(0,0,0,.25); z-index: 40; font-size: 14px; }
</style>
</head>
<body class="t-dark">
<div class="screen" id="home">
  <div class="bar"><h1>Вырезки</h1><button class="tt" aria-label="Тема">TOGGLE</button></div>
  <div class="muted">Плохую вырезку — в папку: одна папка на одну ошибку. Папки называются 1, 2, 3…, переименовать — потом. ИИ чинит по папкам.</div>
  <div class="sec" id="fTitle">Папки</div>
  <div class="folders" id="fList"></div>
  <div class="sec">Книги</div>
  <div id="bList"></div>
</div>
<div class="screen hide" id="book">
  <div class="bar"><button class="ib" id="bBack"></button><h1 id="bTitle"></h1><button class="ib" id="bPages" aria-label="Страницы"></button><button class="ib" id="bPdf" aria-label="Скачать PDF"></button></div>
  <div class="tabs"><button class="chip on" data-tab="all">Все</button><button class="chip" data-tab="t">Задания</button><button class="chip" data-tab="p">Темы</button><button class="chip" data-tab="mk">Отмеченные</button></div>
  <div class="row"><input class="txt" id="jump" inputmode="numeric" placeholder="К странице…"></div>
  <div id="bList2"></div>
  <div class="more" id="sentinel"></div>
</div>
<div class="screen hide" id="folder">
  <div class="bar"><button class="ib" id="fBack"></button><h1 id="fName"></h1><button class="ib" id="fRen" aria-label="Переименовать"></button></div>
  <div class="row hide" id="renRow"><input class="txt" id="renIn" maxlength="40"><button class="btn" id="renOk" style="flex:none">Ок</button></div>
  <div class="grid" id="fGrid"></div>
  <div class="muted" id="fEmpty"></div>
</div>
<div class="screen hide" id="out"><div class="bar"><h1>Вырезки</h1></div><p id="outMsg"></p></div>

<div class="sheet hide" id="crop">
  <div class="bar"><button class="ib" id="cClose"></button><h1 id="cTitle"></h1><button class="ib" id="cPage" aria-label="Страница"></button></div>
  <div class="body"><div class="big"><img id="cImg" alt=""></div><p class="muted" id="cInfo"></p></div>
  <div class="foot"><div class="muted">Не то — в папку:</div><div class="folders" id="cFolders"></div>
    <div class="row"><button class="btn sec2" id="cPrev">◀</button><button class="btn sec2 hide" id="cUn">Убрать отметку</button><button class="btn sec2" id="cNext">▶</button></div></div>
</div>
<div class="sheet hide" id="pager">
  <div class="bar"><button class="ib" id="pClose"></button><h1 id="pTitle"></h1></div>
  <div class="body"><div class="page" id="pBox"><img id="pImg" alt=""></div><p class="muted">Нажми на место, где задание есть, а вырезки нет, — отметишь «нет задания». Красная точка — уже отмечено (нажми, чтобы убрать).</p></div>
  <div class="foot"><div class="folders hide" id="pFolders"></div><div class="row"><button class="btn sec2" id="pPrev">◀</button><button class="btn sec2" id="pNo">Стр.</button><button class="btn sec2" id="pNext">▶</button></div></div>
</div>
<script src="/review.js"></script>
</body>
</html>`.replace('TOGGLE', TOGGLE_SVG);

const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  pages: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="12" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 21h11V7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M8 8h6M8 12h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4 11-11 3 3-11 11z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  book: '<svg viewBox="0 0 32 32" width="30" height="30"><path d="M5 7c4-1 8-1 11 2v17c-3-3-7-3-11-2z" fill="var(--accent)"/><path d="M27 7c-4-1-8-1-11 2v17c3-3 7-3 11-2z" fill="var(--accent)" opacity=".55"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor"/></svg>',
};

export const REVIEW_JS = `(function () {
  var I = ${JSON.stringify(I)};
  var tg = window.Telegram && window.Telegram.WebApp;
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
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
    b.addEventListener('click', function () { dark = !dark; paint(); try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {} });
  });
  $('bBack').innerHTML = I.back; $('fBack').innerHTML = I.back; $('cClose').innerHTML = I.close; $('pClose').innerHTML = I.close;
  $('bPages').innerHTML = I.pages; $('cPage').innerHTML = I.pages; $('bPdf').innerHTML = I.down; $('fRen').innerHTML = I.pen;
  var SCREENS = ['home', 'book', 'folder', 'out'];
  function show(id) { SCREENS.forEach(function (s) { $(s).classList.toggle('hide', s !== id); }); window.scrollTo(0, 0); }
  function fail(t) { show('out'); $('outMsg').textContent = t; }
  if (!tg || !tg.initData) return fail('Это окно открывается только из Telegram — кнопкой в боте.');
  tg.ready(); tg.expand();
  var tap = function () { try { if (tg.HapticFeedback) tg.HapticFeedback.selectionChanged(); } catch (e) {} };
  var esc = function (t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  function toast(t) { var d = document.createElement('div'); d.className = 'toast'; d.textContent = t; body.appendChild(d); setTimeout(function () { d.remove(); }, 2200); }
  function api(data, done) {
    data.initData = tg.initData; data.m = 'review';
    fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), credentials: 'omit' })
      .then(function (r) { return r.json(); }).then(function (d) { if (!d.ok && d.msg) toast(d.msg); done && done(d); })
      .catch(function () { toast('Нет связи с ботом'); done && done({ ok: false }); });
  }
  // запись для ИИ (на GitHub) — через 15 с после последней правки и когда окно уходит
  var syncT = null, dirty = false;
  function changed() { dirty = true; clearTimeout(syncT); syncT = setTimeout(sync, 15000); }
  function sync() { if (!dirty) return; dirty = false; api({ act: 'sync' }); }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && dirty) {
      dirty = false;
      try { navigator.sendBeacon('/app/api', new Blob([JSON.stringify({ initData: tg.initData, m: 'review', act: 'sync' })], { type: 'application/json' })); } catch (e) {}
    }
  });
  var token = '', folders = [], books = [], B = null, view = [], tab = 'all';
  function img(f) { return '/review/img?f=' + encodeURIComponent(f) + '&t=' + encodeURIComponent(token); }
  function fname(id) { for (var i = 0; i < folders.length; i++) if (folders[i].id === id) return folders[i].name; return id; }
  function setState(d) { if (d.token) token = d.token; if (d.folders) folders = d.folders; }
  // ---- главная ----
  function home() {
    show('home');
    api({ act: 'list' }, function (d) {
      if (!d.ok) return;
      setState(d); books = d.books || [];
      drawFolders();
      $('bList').innerHTML = books.map(function (b) {
        return '<button class="card" data-b="' + esc(b.id) + '">' + I.book + '<span class="grow"><b>' + esc(b.title) + '</b><span class="muted">' + b.crops + ' вырезок · ' + b.pages + ' стр.</span></span>'
          + (b.marked ? '<span class="pill bad">' + b.marked + '</span>' : '') + '</button>';
      }).join('<div style="height:8px"></div>');
    });
  }
  function drawFolders() {
    $('fTitle').classList.toggle('hide', !folders.length); $('fList').classList.toggle('hide', !folders.length);
    $('fList').innerHTML = folders.map(function (f) { return '<button class="chip" data-f="' + esc(f.id) + '">' + I.folder + esc(f.name) + ' <span class="muted">' + f.n + '</span></button>'; }).join('');
  }
  $('bList').addEventListener('click', function (e) { var c = e.target.closest('[data-b]'); if (c) { tap(); openBook(c.getAttribute('data-b')); } });
  $('fList').addEventListener('click', function (e) { var c = e.target.closest('[data-f]'); if (c) { tap(); openFolder(c.getAttribute('data-f')); } });
  // ---- книга ----
  var shown = 0, groups = [];
  function openBook(id, then) {
    show('book'); $('bTitle').textContent = '…'; $('bList2').innerHTML = ''; $('sentinel').textContent = 'Загружаю…';
    api({ act: 'book', b: id }, function (d) {
      if (!d.ok) return;
      setState(d); B = d; B.missByPage = {};
      (d.miss || []).forEach(function (m) { (B.missByPage[m.p] = B.missByPage[m.p] || []).push(m); });
      $('bTitle').textContent = d.title; $('bPdf').classList.toggle('hide', !d.pdf);
      regroup(); then && then();
    });
  }
  function label(it) {
    if (it.t === 't') return '№' + it.n;
    return { h: 'начало темы', e: 'конец темы', q: 'вопросы ' + it.n, x: 'чтение ' + it.n, m: 'нет задания' }[it.t] || it.t;
  }
  function gkey(it) { return it.t === 't' ? 's' + it.s : 'п' + it.para; }
  function regroup() {
    view = B.items.filter(function (it) { return tab === 'all' || (tab === 't' ? it.t === 't' : tab === 'p' ? it.t !== 't' : !!B.marks[it.key]); });
    groups = []; var last = null;
    view.forEach(function (it, i) {
      var k = gkey(it);
      if (!last || last.k !== k) { last = { k: k, title: it.t === 't' ? 'Стр. ' + it.s : 'Тема ' + it.para, page: it.t === 't' ? it.p : 0, idx: [] }; groups.push(last); }
      last.idx.push(i);
    });
    shown = 0; $('bList2').innerHTML = ''; more();
  }
  function thumb(it, i) {
    var f = B.marks[it.key];
    return '<div class="th' + (f ? ' mk' : '') + '" data-i="' + i + '"><img loading="lazy" src="' + img(it.f) + '" alt=""><span class="n">' + esc(label(it)) + '</span>'
      + (f ? '<span class="f">' + esc(fname(f)) + '</span>' : '') + '</div>';
  }
  function more() {
    var html = '', n = 0;
    while (shown < groups.length && n < 12) {
      var g = groups[shown++]; n++;
      html += '<div class="grp"><h3><span>' + esc(g.title) + '</span>' + (g.page ? '<a data-pg="' + g.page + '">страница</a>' : '') + '</h3><div class="grid">'
        + g.idx.map(function (i) { return thumb(view[i], i); }).join('') + '</div></div>';
    }
    $('bList2').insertAdjacentHTML('beforeend', html);
    $('sentinel').textContent = shown < groups.length ? 'Ещё…' : (view.length ? 'Это все.' : 'Пусто.');
  }
  new IntersectionObserver(function (es) { if (es[0].isIntersecting && B && shown < groups.length && !$('book').classList.contains('hide')) more(); }, { rootMargin: '600px' }).observe($('sentinel'));
  [].forEach.call(document.querySelectorAll('[data-tab]'), function (b) {
    b.addEventListener('click', function () {
      tab = b.getAttribute('data-tab'); tap();
      [].forEach.call(document.querySelectorAll('[data-tab]'), function (x) { x.classList.toggle('on', x === b); });
      if (B) regroup();
    });
  });
  $('jump').addEventListener('change', function () {
    var s = parseInt($('jump').value, 10); if (!s || !B) return;
    var gi = -1;
    for (var i = 0; i < groups.length; i++) { var it = view[groups[i].idx[0]]; if (it.t === 't' && it.s >= s) { gi = i; break; } }
    if (gi < 0) return toast('Нет такой страницы среди вырезок');
    while (shown <= gi) more();
    var el = $('bList2').children[gi]; if (el) el.scrollIntoView({ block: 'start' });
    $('jump').blur();
  });
  $('bList2').addEventListener('click', function (e) {
    var a = e.target.closest('[data-pg]'); if (a) { tap(); return openPage(Number(a.getAttribute('data-pg'))); }
    var c = e.target.closest('[data-i]'); if (c) { tap(); openCrop(view, Number(c.getAttribute('data-i')), B.id); }
  });
  $('bBack').addEventListener('click', function () { tap(); B = null; home(); });
  $('bPages').addEventListener('click', function () { tap(); openPage(1); });
  $('bPdf').addEventListener('click', function () {
    tap(); if (!B) return;
    var url = location.origin + '/review/pdf?b=' + encodeURIComponent(B.id) + '&t=' + encodeURIComponent(token);
    try { if (tg.downloadFile) return tg.downloadFile({ url: url, file_name: (B.title || 'book').replace(/[\\\\/:*?"<>|]+/g, ' ') + '.pdf' }); } catch (e) {}
    tg.openLink(url);
  });
  // ---- одна вырезка ----
  var C = { list: null, i: 0, b: null };
  function curMark(it) { return C.folder ? it.fd : (B && B.marks[it.key]); }
  function openCrop(list, i, bid, inFolder) {
    C = { list: list, i: i, b: bid, folder: inFolder };
    $('crop').classList.remove('hide'); drawCrop();
  }
  function drawCrop() {
    var it = C.list[C.i]; if (!it) return closeCrop();
    var bid = C.folder ? it.b : C.b;
    $('cTitle').textContent = (C.folder ? it.title + ' · ' : '') + (it.t === 't' || it.t === 'm' ? 'стр. ' + it.s + ' · ' : 'тема ' + it.para + ' · ') + label(it);
    $('cImg').src = img(it.f);
    $('cInfo').textContent = (C.i + 1) + ' из ' + C.list.length;
    $('cPage').classList.toggle('hide', !(it.p > 0) || C.folder);
    var cur = curMark(it);
    $('cFolders').innerHTML = folders.map(function (f) { return '<button class="chip' + (cur === f.id ? ' on' : '') + '" data-cf="' + esc(f.id) + '">' + esc(f.name) + '</button>'; }).join('')
      + '<button class="chip add" data-cf="new">+ папка ' + (folders.reduce(function (x, f) { return Math.max(x, Number(f.id) || 0); }, 0) + 1) + '</button>';
    $('cUn').classList.toggle('hide', !cur);
    $('cPrev').disabled = C.i === 0; $('cNext').disabled = C.i >= C.list.length - 1;
    C.bid = bid;
  }
  function closeCrop() {
    $('crop').classList.add('hide');
    if (C.folder) openFolder(curFolder);
    else if (B) { var y = window.scrollY; var keep = shown; regroup(); while (shown < keep && shown < groups.length) more(); window.scrollTo(0, y); }
  }
  $('cClose').addEventListener('click', function () { tap(); closeCrop(); });
  $('cPrev').addEventListener('click', function () { if (C.i > 0) { C.i--; drawCrop(); } });
  $('cNext').addEventListener('click', function () { if (C.i < C.list.length - 1) { C.i++; drawCrop(); } });
  $('cPage').addEventListener('click', function () { var it = C.list[C.i]; $('crop').classList.add('hide'); openPage(it.p); });
  $('cFolders').addEventListener('click', function (e) {
    var c = e.target.closest('[data-cf]'); if (!c) return;
    var it = C.list[C.i]; tap();
    api({ act: 'mark', b: C.bid, key: it.key, t: it.t === 'm' ? 'm' : '', p: it.p, x: it.x, y: it.y, fd: c.getAttribute('data-cf') }, function (d) {
      if (!d.ok) return;
      setState(d); changed();
      if (C.folder) it.fd = d.fd; else B.marks[it.key] = d.fd;
      toast('В папке ' + fname(d.fd));
      if (!C.folder && C.i < C.list.length - 1) C.i++;
      drawCrop();
    });
  });
  $('cUn').addEventListener('click', function () {
    var it = C.list[C.i]; tap();
    api({ act: 'unmark', b: C.bid, key: it.key }, function (d) {
      if (!d.ok) return;
      setState(d); changed();
      if (C.folder) { C.list.splice(C.i, 1); if (C.i >= C.list.length) C.i--; if (!C.list.length) return closeCrop(); }
      else delete B.marks[it.key];
      drawCrop();
    });
  });
  // ---- страница книги: листать, «нет задания» ----
  var P = { p: 1, pend: null };
  function openPage(p) { P.p = Math.max(1, Math.min(p, B.pages.length)); P.pend = null; $('pager').classList.remove('hide'); drawPage(); }
  function drawPage() {
    $('pTitle').textContent = B.title + ' · стр. ' + (P.p - B.offset);
    $('pNo').textContent = (P.p - B.offset) + ' / ' + (B.pages.length - B.offset);
    $('pImg').src = B.pages[P.p - 1] ? img(B.pages[P.p - 1]) : '';
    [].forEach.call($('pBox').querySelectorAll('.dot'), function (d) { d.remove(); });
    (B.missByPage[P.p] || []).forEach(function (m) {
      var d = document.createElement('div'); d.className = 'dot'; d.style.left = (m.x * 100) + '%'; d.style.top = (m.y * 100) + '%';
      d.textContent = fname(m.fd); d.setAttribute('data-mkey', m.key); $('pBox').appendChild(d);
    });
    $('pFolders').classList.add('hide');
  }
  $('pBox').addEventListener('click', function (e) {
    var dot = e.target.closest('.dot');
    if (dot && dot.getAttribute('data-mkey')) {
      var key = dot.getAttribute('data-mkey'); tap();
      return api({ act: 'unmark', b: B.id, key: key }, function (d) {
        if (!d.ok) return; setState(d); changed();
        B.missByPage[P.p] = (B.missByPage[P.p] || []).filter(function (m) { return m.key !== key; }); drawPage(); toast('Отметка убрана');
      });
    }
    var r = $('pImg').getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    tap(); P.pend = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    drawPage();
    var d = document.createElement('div'); d.className = 'dot new'; d.style.left = (x * 100) + '%'; d.style.top = (y * 100) + '%'; d.textContent = '?'; $('pBox').appendChild(d);
    $('pFolders').innerHTML = '<span class="muted" style="width:100%">Нет задания здесь — в папку:</span>' + folders.map(function (f) { return '<button class="chip" data-pf="' + esc(f.id) + '">' + esc(f.name) + '</button>'; }).join('')
      + '<button class="chip add" data-pf="new">+ папка ' + (folders.reduce(function (a, f) { return Math.max(a, Number(f.id) || 0); }, 0) + 1) + '</button><button class="chip" data-pf="">Отмена</button>';
    $('pFolders').classList.remove('hide');
  });
  $('pFolders').addEventListener('click', function (e) {
    var c = e.target.closest('[data-pf]'); if (!c) return; tap();
    var fd = c.getAttribute('data-pf');
    if (!fd || !P.pend) { P.pend = null; return drawPage(); }
    api({ act: 'mark', b: B.id, t: 'm', p: P.p, x: P.pend.x, y: P.pend.y, fd: fd }, function (d) {
      if (!d.ok) return; setState(d); changed();
      (B.missByPage[P.p] = B.missByPage[P.p] || []).push({ key: d.key, p: P.p, x: P.pend.x, y: P.pend.y, fd: d.fd });
      P.pend = null; drawPage(); toast('Отмечено: нет задания · папка ' + fname(d.fd));
    });
  });
  $('pPrev').addEventListener('click', function () { if (P.p > 1) { P.p--; P.pend = null; drawPage(); $('pager').querySelector('.body').scrollTop = 0; } });
  $('pNext').addEventListener('click', function () { if (P.p < B.pages.length) { P.p++; P.pend = null; drawPage(); $('pager').querySelector('.body').scrollTop = 0; } });
  $('pNo').addEventListener('click', function () {
    var s = parseInt(prompt('Страница (как в книге):', String(P.p - B.offset)) || '', 10);
    if (s) { P.p = Math.max(1, Math.min(s + B.offset, B.pages.length)); drawPage(); }
  });
  $('pClose').addEventListener('click', function () { tap(); $('pager').classList.add('hide'); });
  // ---- папка ----
  var curFolder = null, flist = [];
  function openFolder(fd) {
    curFolder = fd; show('folder'); $('renRow').classList.add('hide');
    $('fName').textContent = 'Папка ' + fname(fd); $('fGrid').innerHTML = ''; $('fEmpty').textContent = 'Загружаю…';
    api({ act: 'folder', fd: fd }, function (d) {
      if (!d.ok) return;
      setState(d); flist = (d.list || []).map(function (x) { x.fd = fd; return x; });
      $('fName').textContent = 'Папка ' + fname(fd);
      $('fGrid').innerHTML = flist.map(function (it, i) {
        return '<div class="th" data-fi="' + i + '"><img loading="lazy" src="' + img(it.f) + '" alt=""><span class="n">' + esc(it.title.slice(0, 14) + ' · ' + (it.s ? 'с.' + it.s + ' ' : '') + label(it)) + '</span></div>';
      }).join('');
      $('fEmpty').innerHTML = flist.length ? '' : 'Папка пуста. <a href="#" id="fDel" style="color:var(--bad)">Удалить папку</a>';
      var del = $('fDel'); if (del) del.addEventListener('click', function (e) { e.preventDefault(); api({ act: 'delfolder', fd: fd }, function (r) { if (r.ok) { setState(r); changed(); home(); } }); });
    });
  }
  $('fGrid').addEventListener('click', function (e) { var c = e.target.closest('[data-fi]'); if (c) { tap(); openCrop(flist, Number(c.getAttribute('data-fi')), null, true); } });
  $('fBack').addEventListener('click', function () { tap(); home(); });
  $('fRen').addEventListener('click', function () { tap(); $('renRow').classList.toggle('hide'); $('renIn').value = fname(curFolder); $('renIn').focus(); });
  $('renOk').addEventListener('click', function () {
    api({ act: 'rename', fd: curFolder, name: $('renIn').value }, function (d) {
      if (!d.ok) return; setState(d); changed(); $('renRow').classList.add('hide'); $('fName').textContent = 'Папка ' + fname(curFolder); $('renIn').blur();
    });
  });
  var q = new URLSearchParams(location.search);
  if (q.get('b')) openBook(q.get('b')); else home();
})();`;
