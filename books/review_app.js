// Мини-приложение «Вырезки» (окно /review): владелец сам листает вырезки книг и плохие кладёт в папки книги
// (1, 2, 3… — имя само, переименовать, цвет и общий комментарий — потом), к вырезке — свой комментарий.
// По одной или пачкой (все вырезки одной страницы), страница книги — прямо под вырезкой, «нет задания» — ткнуть место,
// просмотренные и метки «досюда проверил» — в фильтрах, «Продолжить» — с первой непросмотренной, картинки — с приближением.
// Данные и отметки — books/review.js (act: list, book, mark, unmark, fedit, delfolder, folder, seen, unseen, bm, sync).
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
  .screen { gap: 12px; max-width: 760px; padding: 10px 12px 90px; }
  .bar { display: flex; align-items: center; gap: 8px; position: sticky; top: 0; z-index: 5; background: var(--bg); padding: 6px 0; }
  .bar h1 { flex: 1; font-size: 18px; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ib { width: 40px; height: 40px; border-radius: 20px; border: 0; background: var(--card); color: var(--text); display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; position: relative; }
  .ib svg { width: 22px; height: 22px; }
  .ib.on { background: var(--accent); color: #fff; }
  .ib .bd { position: absolute; top: -3px; right: -3px; min-width: 18px; height: 18px; border-radius: 9px; background: var(--bad); color: #fff; font-size: 11px; display: flex; align-items: center; justify-content: center; padding: 0 4px; }
  .muted { color: var(--muted); font-size: 14px; }
  .card { background: var(--card); border-radius: 16px; padding: 12px 14px; display: flex; align-items: center; gap: 12px; cursor: pointer; border: 0; color: var(--text); text-align: left; width: 100%; font: inherit; }
  .card b { display: block; font-size: 16px; }
  .card .grow { flex: 1; min-width: 0; }
  .bi { width: 46px; height: 46px; border-radius: 14px; display: flex; align-items: center; justify-content: center; flex: none; }
  .bi svg { width: 28px; height: 28px; }
  .prog { height: 4px; border-radius: 2px; background: var(--soft); margin-top: 7px; overflow: hidden; }
  .prog i { display: block; height: 100%; background: var(--accent); border-radius: 2px; }
  .pill { background: var(--bad); color: #fff; border-radius: 12px; padding: 3px 10px; font-size: 13px; white-space: nowrap; }
  .chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
  .chips::-webkit-scrollbar { display: none; }
  .chip { border: 0; border-radius: 14px; padding: 8px 13px; background: var(--card); color: var(--text); font: inherit; font-size: 14px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; white-space: nowrap; flex: none; }
  .chip.on { background: var(--accent); color: #fff; }
  .row { display: flex; gap: 8px; }
  .row > * { flex: 1; }
  .seg { display: flex; background: var(--card); border-radius: 14px; padding: 3px; flex: none; }
  .seg button { border: 0; background: none; color: var(--muted); font: inherit; font-size: 14px; padding: 7px 10px; border-radius: 11px; cursor: pointer; }
  .seg button.on { background: var(--soft); color: var(--text); }
  input.txt, textarea.txt { width: 100%; padding: 11px 13px; border-radius: 12px; border: 1px solid var(--line); background: var(--field); color: var(--text); font: inherit; }
  textarea.txt { resize: none; min-height: 64px; }
  .grp h3 { font-size: 14px; margin: 12px 2px 6px; color: var(--muted); font-weight: 600; display: flex; justify-content: space-between; align-items: center; }
  .grp h3 a { color: var(--icon); cursor: pointer; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
  .th { position: relative; background: #fff; border-radius: 10px; overflow: hidden; cursor: pointer; min-height: 56px; border: 3px solid transparent; }
  .th img { width: 100%; display: block; max-height: 220px; object-fit: contain; object-position: top; }
  .th .n { position: absolute; left: 4px; top: 4px; background: rgba(0,0,0,.62); color: #fff; font-size: 12px; border-radius: 8px; padding: 1px 7px; max-width: calc(100% - 8px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .th .f { position: absolute; right: 4px; bottom: 4px; color: #fff; font-size: 12px; border-radius: 8px; padding: 1px 7px; max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .th .ok { position: absolute; right: 5px; top: 5px; width: 18px; height: 18px; border-radius: 9px; background: rgba(0,0,0,.45); color: #fff; display: flex; align-items: center; justify-content: center; }
  .th .ok svg { width: 12px; height: 12px; }
  .th .fl { position: absolute; right: 26px; top: 3px; color: var(--warn); }
  .th .fl svg { width: 20px; height: 20px; }
  .th.seen img { opacity: .72; }
  .spin { width: 26px; height: 26px; margin: 18px auto; border-radius: 13px; border: 3px solid var(--soft); border-top-color: var(--accent); animation: rot .8s linear infinite; }
  @keyframes rot { to { transform: rotate(360deg); } }
  .empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 40px 0; color: var(--muted); font-size: 16px; text-align: center; }
  .empty svg { width: 150px; height: 120px; }
  .empty .mg { animation: sweep 3.2s ease-in-out infinite; transform-origin: 75px 60px; }
  .empty .sp { animation: tw 2.4s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
  .empty .sp.b { animation-delay: .8s; } .empty .sp.c { animation-delay: 1.6s; }
  .empty .ln { animation: fade 3.2s ease-in-out infinite; }
  @keyframes sweep { 0%,100% { transform: translate(-22px, 6px) rotate(-8deg); } 50% { transform: translate(22px, -6px) rotate(8deg); } }
  @keyframes tw { 0%,100% { opacity: 0; transform: scale(.4); } 50% { opacity: 1; transform: scale(1); } }
  @keyframes fade { 0%,100% { opacity: .25; } 50% { opacity: .6; } }
  .sheet { position: fixed; inset: 0; background: var(--bg); z-index: 20; display: flex; flex-direction: column; }
  .sheet .bar { padding: 8px 12px; }
  .sheet .body { flex: 1; overflow: auto; padding: 0 12px 12px; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; gap: 10px; }
  .big { background: #fff; border-radius: 12px; overflow: hidden; cursor: zoom-in; position: relative; flex: none; }
  .big img { width: 100%; display: block; }
  .foot { padding: 10px 12px 16px; display: flex; flex-direction: column; gap: 8px; background: var(--bg); border-top: 1px solid var(--line); }
  .btn { border: 0; border-radius: 14px; padding: 12px; font: inherit; font-weight: 600; background: var(--card); color: var(--text); cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; }
  .btn.bad { background: var(--bad); color: #fff; }
  .btn.ok { background: var(--accent); color: #fff; }
  .btn.on { outline: 2px solid var(--accent); }
  .btn:disabled { opacity: .4; }
  .btn svg { width: 18px; height: 18px; }
  .mk { display: flex; align-items: center; gap: 8px; background: var(--card); border-radius: 12px; padding: 8px 10px; flex: none; }
  .mk .dot { width: 12px; height: 12px; border-radius: 6px; flex: none; }
  .mk .grow { flex: 1; min-width: 0; font-size: 14px; }
  .mk .grow i { color: var(--muted); font-style: normal; display: block; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mk button { border: 0; background: var(--soft); color: var(--text); border-radius: 10px; padding: 6px 10px; font: inherit; font-size: 13px; cursor: pointer; }
  .pg { background: var(--card); border-radius: 14px; padding: 8px; display: flex; flex-direction: column; gap: 8px; }
  .pg .hd { display: flex; align-items: center; gap: 8px; }
  .pg .hd b { flex: 1; font-size: 15px; text-align: center; }
  .pg .hd button { border: 0; background: var(--soft); color: var(--text); width: 40px; height: 34px; border-radius: 10px; cursor: pointer; display: flex; align-items: center; justify-content: center; }
  .pg .hd button svg { width: 20px; height: 20px; }
  .page { position: relative; background: #fff; border-radius: 10px; overflow: hidden; }
  .page img { width: 100%; display: block; }
  .page.miss { outline: 3px dashed var(--bad); outline-offset: -3px; cursor: crosshair; }
  .pdot { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 13px; color: #fff; font-size: 11px; display: flex; align-items: center; justify-content: center; border: 2px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.4); }
  .pdot.new { background: var(--warn); animation: pulse 1s ease-in-out infinite; }
  @keyframes pulse { 50% { transform: scale(1.2); } }
  .pk { display: flex; flex-direction: column; gap: 10px; }
  .pk .card2 { background: #fff; border-radius: 12px; overflow: hidden; position: relative; border: 3px solid transparent; cursor: pointer; }
  .pk .card2.sel { border-color: var(--bad); }
  .pk .card2 img { width: 100%; display: block; }
  .pk .card2 .n { position: absolute; left: 6px; top: 6px; background: rgba(0,0,0,.62); color: #fff; font-size: 13px; border-radius: 8px; padding: 2px 8px; }
  .pk .card2 .f { position: absolute; left: 6px; bottom: 6px; color: #fff; font-size: 12px; border-radius: 8px; padding: 2px 8px; max-width: calc(100% - 12px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pk .card2 .zm { position: absolute; right: 6px; top: 6px; width: 32px; height: 32px; border-radius: 16px; background: rgba(0,0,0,.5); color: #fff; border: 0; display: flex; align-items: center; justify-content: center; }
  .pk .card2 .zm svg { width: 18px; height: 18px; }
  .pk .card2 .ck { position: absolute; right: 44px; top: 6px; width: 32px; height: 32px; border-radius: 16px; background: var(--bad); color: #fff; display: none; align-items: center; justify-content: center; }
  .pk .card2.sel .ck { display: flex; }
  .pk .card2 .ck svg { width: 18px; height: 18px; }
  .pop { position: fixed; inset: 0; z-index: 30; background: rgba(0,0,0,.45); display: flex; align-items: flex-end; }
  .pop .in { background: var(--bg); width: 100%; border-radius: 18px 18px 0 0; padding: 14px 14px 20px; display: flex; flex-direction: column; gap: 12px; max-height: 85vh; overflow: auto; }
  .pop .in h2 { margin: 0; font-size: 17px; display: flex; align-items: center; gap: 8px; }
  .pop .in h2 span { flex: 1; }
  .fchips { display: flex; flex-wrap: wrap; gap: 8px; }
  .fchip { border: 0; border-radius: 14px; padding: 9px 14px; color: #fff; font: inherit; font-size: 15px; cursor: pointer; display: inline-flex; gap: 6px; align-items: center; max-width: 100%; }
  .fchip svg { width: 16px; height: 16px; }
  .fchip.add { background: var(--soft); color: var(--text); }
  .fchip.cur { outline: 3px solid var(--text); outline-offset: 1px; }
  .frow { display: flex; align-items: center; gap: 10px; background: var(--card); border-radius: 14px; padding: 10px 12px; cursor: pointer; }
  .frow .sw { width: 34px; height: 34px; border-radius: 10px; display: flex; align-items: center; justify-content: center; color: #fff; flex: none; }
  .frow .sw svg { width: 18px; height: 18px; }
  .frow .grow { flex: 1; min-width: 0; }
  .frow .grow i { color: var(--muted); font-style: normal; display: block; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .swatches { display: flex; gap: 10px; flex-wrap: wrap; }
  .swatches button { width: 34px; height: 34px; border-radius: 17px; border: 3px solid transparent; cursor: pointer; }
  .swatches button.on { border-color: var(--text); }
  .zoom { position: fixed; inset: 0; z-index: 40; background: #000; touch-action: none; overflow: hidden; }
  .zoom img { position: absolute; left: 0; top: 0; transform-origin: 0 0; max-width: none; user-select: none; -webkit-user-drag: none; }
  .zoom .ib { position: absolute; right: 12px; top: 12px; background: rgba(255,255,255,.15); color: #fff; }
  .toast { position: fixed; left: 50%; top: 64px; transform: translateX(-50%); background: var(--card); color: var(--text); padding: 10px 16px; border-radius: 14px; box-shadow: 0 4px 18px rgba(0,0,0,.25); z-index: 50; font-size: 14px; }
</style>
</head>
<body class="t-dark">
<div class="screen" id="home">
  <div class="bar"><h1>Вырезки</h1><button class="tt ib" aria-label="Тема">TOGGLE</button></div>
  <div id="bList"></div>
</div>
<div class="screen hide" id="book">
  <div class="bar"><button class="ib" id="bBack"></button><h1 id="bTitle"></h1><button class="ib" id="bFold" aria-label="Папки"></button><button class="ib" id="bPdf" aria-label="Скачать PDF"></button></div>
  <div class="chips" id="tabs"></div>
  <div class="row" style="align-items:center"><input class="txt" id="jump" inputmode="numeric" placeholder="К странице"><div class="seg" id="mode"><button data-m="one">По одной</button><button data-m="pack">Пачкой</button></div></div>
  <button class="btn ok" id="cont"></button>
  <div id="bList2"></div>
  <div id="sentinel"></div>
</div>
<div class="screen hide" id="out"><div class="bar"><h1>Вырезки</h1></div><p id="outMsg"></p></div>

<div class="sheet hide" id="one">
  <div class="bar"><button class="ib" id="oClose"></button><h1 id="oTitle"></h1><button class="ib" id="oBm" aria-label="Метка"></button></div>
  <div class="body" id="oBody"><div class="big" id="oBig"><img id="oImg" alt=""></div><div class="muted" id="oInfo"></div><div id="oMark"></div><div id="oPage"></div></div>
  <div class="foot">
    <div class="row"><button class="btn" id="oPg"></button><button class="btn" id="oMiss"></button></div>
    <div class="row"><button class="btn" id="oPrev" style="flex:.6"></button><button class="btn bad" id="oBad">Не то</button><button class="btn" id="oNext" style="flex:.6"></button></div>
  </div>
</div>
<div class="sheet hide" id="pack">
  <div class="bar"><button class="ib" id="kClose"></button><h1 id="kTitle"></h1><button class="ib" id="kBm" aria-label="Метка"></button></div>
  <div class="body" id="kBody"><div class="pk" id="kList"></div><div id="kPage"></div></div>
  <div class="foot">
    <div class="row"><button class="btn" id="kPg"></button><button class="btn" id="kMiss"></button></div>
    <div class="row"><button class="btn" id="kPrev" style="flex:.6"></button><button class="btn bad" id="kBad"></button><button class="btn" id="kNext" style="flex:.6"></button></div>
  </div>
</div>
<div class="sheet hide" id="folds">
  <div class="bar"><button class="ib" id="fClose"></button><h1 id="fTitle"></h1><button class="ib hide" id="fEdit" aria-label="Изменить"></button></div>
  <div class="body" id="fBody"></div>
</div>
<script src="/review.js"></script>
</body>
</html>`.replace('TOGGLE', TOGGLE_SVG);

const svg = (inner, vb = '0 0 24 24') => `<svg viewBox="${vb}">${inner}</svg>`;
const st = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const I = {
  back: svg(`<path d="M15 5l-7 7 7 7" ${st}/>`),
  close: svg(`<path d="M6 6l12 12M18 6L6 18" ${st}/>`),
  down: svg(`<path d="M12 4v11M7 11l5 5 5-5M5 20h14" ${st}/>`),
  pen: svg(`<path d="M4 20l1-4 11-11 3 3-11 11z" ${st}/>`),
  folder: svg('<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor"/>'),
  flag: svg('<path d="M6 21V4M6 4h11l-2.5 4L17 12H6" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'),
  flagO: svg(`<path d="M6 21V4M6 4h11l-2.5 4L17 12H6" ${st}/>`),
  check: svg(`<path d="M5 12.5l4.5 4.5L19 7.5" ${st} stroke-width="3"/>`),
  zoom: svg(`<circle cx="10.5" cy="10.5" r="6" ${st}/><path d="M15 15l5 5M10.5 8v5M8 10.5h5" ${st}/>`),
  page: svg(`<rect x="5" y="3" width="14" height="18" rx="2" ${st}/><path d="M8.5 8h7M8.5 12h7M8.5 16h4" ${st}/>`),
  miss: svg(`<rect x="5" y="3" width="14" height="18" rx="2" ${st}/><circle cx="12" cy="12" r="3.5" ${st}/><path d="M12 6.5v2M12 15.5v2M6.5 12h2M15.5 12h2" ${st}/>`),
  left: svg(`<path d="M14.5 6l-6 6 6 6" ${st}/>`),
  right: svg(`<path d="M9.5 6l6 6-6 6" ${st}/>`),
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
};
// значки книг — у каждого предмета свой (владелец, 05.12: «почему у всех книг одинаковые картинки»)
const S = (inner) => svg(inner, '0 0 32 32');
const sw = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const COLUMNS = S(`<path d="M5 12h22M7 12v12M12.5 12v12M19.5 12v12M25 12v12M4 27h24M16 4l11 6H5z" ${sw}/>`);
const BOOK_ICONS = [
  [/истор.*узб|узб.*истор|tarix/i, '#c69026', COLUMNS],
  [/всемир|вс\.?\s*истор|world/i, '#c96a3a', S(`<circle cx="16" cy="16" r="11" ${sw}/><path d="M5 16h22M16 5c4 4 4 18 0 22M16 5c-4 4-4 18 0 22" ${sw}/>`)],
  [/истор|history/i, '#c69026', COLUMNS],
  [/географ|geograf/i, '#39a0cf', S(`<circle cx="16" cy="16" r="11" ${sw}/><path d="M9 10c3 1 4 4 2 6s1 5 3 6M20 7c-1 3 1 5 4 5M22 20c-2 0-3 2-2 4" ${sw}/>`)],
  [/биолог|biolog/i, '#57ab5a', S(`<path d="M7 25C6 13 13 6 26 6c0 13-7 20-19 19z" ${sw}/><path d="M7 25L18 14" ${sw}/>`)],
  [/литер|adabiyot/i, '#986ee2', S(`<path d="M26 5C15 7 9 14 7 26M26 5c-1 6-5 11-11 13M20 12l-8 1" ${sw}/>`)],
  [/огп|госуд|право|huquq/i, '#7a8ba8', S(`<path d="M16 5v22M10 27h12M6 10h20M6 10l-3 8h6zM26 10l-3 8h6z" ${sw}/>`)],
  [/англ|english|prepare/i, '#e5534b', S(`<path d="M6 25L12 7l6 18M8 19h8M21 13h7M21 19h6M21 25h7M21 13v12" ${sw}/>`)],
  [/узбек|o.?zbek|ona tili/i, '#2fb0a0', S(`<ellipse cx="11" cy="16" rx="6" ry="8" ${sw}/><path d="M21 6l2-3M23 10v10a5 5 0 0 0 5 5" ${sw}/>`)],
  [/рус|rus/i, '#539bf5', S(`<path d="M8 25V7h6a5 5 0 0 1 0 10H8M14 17l6 8M22 7v18M22 16h5" ${sw}/>`)],
  [/геометр|geometr/i, '#e0823d', S(`<path d="M16 5L4 26h24z" ${sw}/><path d="M16 26v-21" ${sw} stroke-dasharray="2 3"/>`)],
  [/матем|алгеб|усман|algebra/i, '#e0823d', S(`<path d="M5 9h22M11 9v16M21 9v13c0 2 1 3 3 3" ${sw}/>`)],
  [/физ|fizika/i, '#539bf5', S(`<ellipse cx="16" cy="16" rx="12" ry="5" ${sw}/><ellipse cx="16" cy="16" rx="12" ry="5" transform="rotate(60 16 16)" ${sw}/><ellipse cx="16" cy="16" rx="12" ry="5" transform="rotate(-60 16 16)" ${sw}/><circle cx="16" cy="16" r="2" fill="currentColor"/>`)],
  [/хим|kimyo/i, '#57ab5a', S(`<path d="M12 4h8M13 4v8L6 25a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3l-7-13V4M9.5 20h13" ${sw}/>`)],
  [/воспит|tarbiya/i, '#e275ad', S(`<path d="M16 27C6 20 4 14 6 10a5.5 5.5 0 0 1 10-1 5.5 5.5 0 0 1 10 1c2 4 0 10-10 17z" ${sw}/>`)],
];
const BOOK_DEF = ['#57ab5a', S(`<path d="M5 7c4-1 8-1 11 2v17c-3-3-7-3-11-2zM27 7c-4-1-8-1-11 2v17c3-3 7-3 11-2z" ${sw}/>`)];
const COLORS = { red: '#e5534b', orange: '#e0823d', yellow: '#c69026', green: '#57ab5a', teal: '#2fb0a0', blue: '#539bf5', purple: '#986ee2', pink: '#e275ad' };
// пусто: лупа ходит над пустым листом, вокруг вспыхивают искры
const EMPTY_SVG = `<svg viewBox="0 0 150 120"><rect x="38" y="12" width="74" height="96" rx="8" fill="var(--card)" stroke="var(--line)" stroke-width="2"/>
<g class="ln" stroke="var(--muted)" stroke-width="4" stroke-linecap="round"><path d="M52 34h46M52 48h38M52 62h44M52 76h30"/></g>
<g class="mg"><circle cx="75" cy="56" r="17" fill="rgba(87,171,90,.12)" stroke="var(--accent)" stroke-width="5"/><path d="M87 68l14 14" stroke="var(--accent)" stroke-width="7" stroke-linecap="round"/></g>
<path class="sp" d="M24 30l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="var(--warn)"/><path class="sp b" d="M128 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="var(--accent)"/><path class="sp c" d="M126 86l2.5 6 6 2.5-6 2.5-2.5 6-2.5-6-6-2.5 6-2.5z" fill="var(--icon)"/></svg>`;

export const REVIEW_JS = `(function () {
  var I = ${JSON.stringify(I)}, BOOK_ICONS = ${JSON.stringify(BOOK_ICONS.map(([rx, c, s]) => [rx.source, c, s]))}, BOOK_DEF = ${JSON.stringify(BOOK_DEF)};
  var COLORS = ${JSON.stringify(COLORS)}, EMPTY_SVG = ${JSON.stringify(EMPTY_SVG)};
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
  [['bBack', 'back'], ['oClose', 'close'], ['kClose', 'close'], ['fClose', 'close'], ['bFold', 'folder'], ['bPdf', 'down'], ['fEdit', 'pen']].forEach(function (x) { $(x[0]).innerHTML = I[x[1]]; });
  $('oPrev').innerHTML = I.left; $('oNext').innerHTML = I.right; $('kPrev').innerHTML = I.left; $('kNext').innerHTML = I.right;
  $('oPg').innerHTML = I.page + 'Страница'; $('kPg').innerHTML = I.page + 'Страница';
  $('oMiss').innerHTML = I.miss + 'Нет задания'; $('kMiss').innerHTML = I.miss + 'Нет задания';
  var SCREENS = ['home', 'book', 'out'];
  function show(id) { SCREENS.forEach(function (s) { $(s).classList.toggle('hide', s !== id); }); window.scrollTo(0, 0); }
  function fail(t) { show('out'); $('outMsg').textContent = t; }
  if (!tg || !tg.initData) return fail('Это окно открывается только из Telegram — кнопкой в боте');
  tg.ready(); tg.expand();
  var tap = function () { try { if (tg.HapticFeedback) tg.HapticFeedback.selectionChanged(); } catch (e) {} };
  var esc = function (t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  function toast(t) { var d = document.createElement('div'); d.className = 'toast'; d.textContent = t; body.appendChild(d); setTimeout(function () { d.remove(); }, 2000); }
  function api(data, done) {
    data.initData = tg.initData; data.m = 'review';
    fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), credentials: 'omit' })
      .then(function (r) { return r.json(); }).then(function (d) { if (!d.ok && d.msg) toast(d.msg); done && done(d); })
      .catch(function () { toast('Нет связи с ботом'); done && done({ ok: false }); });
  }
  function beacon(data) {
    data.initData = tg.initData; data.m = 'review';
    try { navigator.sendBeacon('/app/api', new Blob([JSON.stringify(data)], { type: 'application/json' })); } catch (e) {}
  }
  // запись для ИИ (на GitHub) — через 15 с после последней правки и когда окно уходит; просмотренные — пачкой
  var syncT = null, dirty = false, seenQ = [], seenT = null;
  function changed() { dirty = true; clearTimeout(syncT); syncT = setTimeout(sync, 15000); }
  function sync() { if (!dirty || !B) return; dirty = false; api({ act: 'sync', b: B.id }); }
  function flushSeen() { clearTimeout(seenT); if (!seenQ.length || !B) return; api({ act: 'seen', b: B.id, keys: seenQ.splice(0, 200) }); if (seenQ.length) seenT = setTimeout(flushSeen, 500); }
  function seen(keys) {
    if (!B) return;
    keys.forEach(function (k) { if (!B.seen.has(k)) { B.seen.add(k); seenQ.push(k); } });
    clearTimeout(seenT); seenT = setTimeout(flushSeen, 2500);
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'hidden' || !B) return;
    if (seenQ.length) beacon({ act: 'seen', b: B.id, keys: seenQ.splice(0, 200) });
    if (dirty) { dirty = false; beacon({ act: 'sync', b: B.id }); }
  });
  var token = '', books = [], B = null, view = [], groups = [], tab = 'all', mode = 'one', shown = 0;
  try { mode = localStorage.getItem('rvmode') || 'one'; } catch (e) {}
  function img(f) { return '/review/img?f=' + encodeURIComponent(f) + '&t=' + encodeURIComponent(token); }
  function fold(id) { for (var i = 0; i < B.folders.length; i++) if (B.folders[i].id === id) return B.folders[i]; return { id: id, name: '?', color: 'red', n: 0 }; }
  function col(f) { return COLORS[f.color] || COLORS.red; }
  function empty(t) { return '<div class="empty">' + EMPTY_SVG + '<div>' + esc(t) + '</div></div>'; }
  function bookIcon(s) {
    for (var i = 0; i < BOOK_ICONS.length; i++) if (new RegExp(BOOK_ICONS[i][0], 'i').test(s)) return BOOK_ICONS[i];
    return [null, BOOK_DEF[0], BOOK_DEF[1]];
  }
  function plural(n, a, b, c) { var m = n % 10, h = n % 100; return n + ' ' + (m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); }
  // ---- главная ----
  function home() {
    show('home'); B = null;
    $('bList').innerHTML = '<div class="spin"></div>';
    api({ act: 'list' }, function (d) {
      if (!d.ok) return;
      token = d.token; books = d.books || [];
      $('bList').innerHTML = books.length ? books.map(function (b) {
        var ic = bookIcon(b.title + ' ' + b.subj), pct = b.crops ? Math.round(100 * Math.min(b.seen, b.crops) / b.crops) : 0;
        return '<button class="card" data-b="' + esc(b.id) + '"><span class="bi" style="background:' + ic[1] + '26;color:' + ic[1] + '">' + ic[2] + '</span><span class="grow"><b>' + esc(b.title) + '</b><span class="muted">'
          + plural(b.crops, 'вырезка', 'вырезки', 'вырезок') + ' · ' + plural(b.topics, 'тема', 'темы', 'тем') + ' · ' + b.pages + ' стр.</span>'
          + '<div class="prog"><i style="width:' + pct + '%"></i></div></span>' + (b.marked ? '<span class="pill">' + b.marked + '</span>' : '') + '</button>';
      }).join('<div style="height:8px"></div>') : empty('Книг пока нет');
    });
  }
  $('bList').addEventListener('click', function (e) { var c = e.target.closest('[data-b]'); if (c) { tap(); openBook(c.getAttribute('data-b')); } });
  // ---- книга ----
  var TABS = [['all', 'Все'], ['new', 'Непросмотренные'], ['t', 'Задания'], ['p', 'Темы'], ['mk', 'Отмеченные'], ['bm', 'Метки']];
  function drawTabs() {
    $('tabs').innerHTML = TABS.map(function (t) { return '<button class="chip' + (t[0] === tab ? ' on' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('');
  }
  $('tabs').addEventListener('click', function (e) {
    var c = e.target.closest('[data-tab]'); if (!c) return;
    tap(); tab = c.getAttribute('data-tab'); drawTabs(); regroup();
  });
  function drawMode() { [].forEach.call($('mode').children, function (b) { b.classList.toggle('on', b.getAttribute('data-m') === mode); }); }
  $('mode').addEventListener('click', function (e) {
    var c = e.target.closest('[data-m]'); if (!c) return;
    tap(); mode = c.getAttribute('data-m'); drawMode(); try { localStorage.setItem('rvmode', mode); } catch (e2) {}
    [].forEach.call(document.querySelectorAll('[data-pg]'), function (a) { a.textContent = mode === 'pack' ? 'пачкой' : 'страница'; });
  });
  function foldBadge() { var n = B.folders.length; $('bFold').innerHTML = I.folder + (n ? '<span class="bd">' + n + '</span>' : ''); }
  function openBook(id) {
    show('book'); tab = 'all'; drawTabs(); drawMode();
    $('bTitle').textContent = ''; $('bList2').innerHTML = '<div class="spin"></div>'; $('sentinel').innerHTML = ''; $('cont').classList.add('hide');
    api({ act: 'book', b: id }, function (d) {
      if (!d.ok) return;
      token = d.token; B = d; B.seen = new Set(d.seen || []); B.bm = new Set(d.bm || []);
      $('bTitle').textContent = d.title; $('bPdf').classList.toggle('hide', !d.pdf); foldBadge();
      regroup(true);
    });
  }
  function label(it) {
    if (it.t === 't') return '№' + it.n;
    return { h: 'начало темы', e: 'конец темы', q: 'вопросы ' + it.n, x: 'чтение ' + it.n, m: 'нет задания' }[it.t] || it.t;
  }
  function where(it) { return it.t === 't' || it.t === 'm' ? 'стр. ' + it.s : 'тема ' + it.para; }
  function gkey(it) { return it.t === 't' ? 's' + it.p : 'п' + it.para; }
  function filtered() {
    return B.items.filter(function (it) {
      return tab === 'all' || (tab === 't' ? it.t === 't' : tab === 'p' ? it.t !== 't' : tab === 'new' ? !B.seen.has(it.key) : tab === 'mk' ? !!B.marks[it.key] : B.bm.has(it.key));
    });
  }
  function firstUnseen() { for (var i = 0; i < B.items.length; i++) if (!B.seen.has(B.items[i].key)) return i; return -1; }
  function contBtn() {
    var i = firstUnseen();
    $('cont').classList.toggle('hide', i < 0);
    if (i >= 0) { var it = B.items[i]; $('cont').innerHTML = I.play + (B.seen.size ? 'Продолжить · ' : 'Начать · ') + where(it) + ', ' + label(it); }
  }
  function regroup(jump) {
    view = filtered(); groups = []; var last = null;
    view.forEach(function (it, i) {
      var k = gkey(it);
      if (!last || last.k !== k) { last = { k: k, title: it.t === 't' ? 'Стр. ' + it.s : 'Тема ' + it.para, page: it.p, idx: [] }; groups.push(last); }
      last.idx.push(i);
    });
    shown = 0; $('bList2').innerHTML = '';
    contBtn();
    if (!view.length) {
      $('sentinel').innerHTML = '';
      $('bList2').innerHTML = empty(!B.items.length ? 'В этой книге вырезок нет' : tab === 'new' ? 'Всё просмотрено' : tab === 'mk' ? 'Отмеченных нет' : tab === 'bm' ? 'Меток нет' : tab === 'p' ? 'Вырезок тем у этой книги нет' : 'Тут пусто');
      return;
    }
    var gi = 0;
    if (jump) { // открыли книгу — сразу к первой непросмотренной
      var fu = firstUnseen();
      if (fu > 0) for (var g = 0; g < groups.length; g++) if (groups[g].idx.indexOf(fu) >= 0) { gi = g; break; }
    }
    more(Math.max(12, gi + 3));
    if (gi > 0) { var el = $('bList2').children[gi]; if (el) setTimeout(function () { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); }, 30); }
  }
  function thumb(it, i) {
    var m = B.marks[it.key], f = m && fold(m.fd), sn = B.seen.has(it.key);
    return '<div class="th' + (sn ? ' seen' : '') + '" data-i="' + i + '"' + (f ? ' style="border-color:' + col(f) + '"' : '') + '><img loading="lazy" src="' + img(it.f) + '" alt=""><span class="n">' + esc(label(it)) + '</span>'
      + (sn ? '<span class="ok">' + I.check + '</span>' : '') + (B.bm.has(it.key) ? '<span class="fl">' + I.flag + '</span>' : '')
      + (f ? '<span class="f" style="background:' + col(f) + '">' + esc(f.name) + '</span>' : '') + '</div>';
  }
  function more(n) {
    var html = '', k = 0;
    n = n || 12;
    while (shown < groups.length && k < n) {
      var g = groups[shown++]; k++;
      html += '<div class="grp"><h3><span>' + esc(g.title) + '</span>' + (g.page ? '<a data-pg="' + g.page + '" data-gi="' + (shown - 1) + '">' + (mode === 'pack' ? 'пачкой' : 'страница') + '</a>' : '') + '</h3><div class="grid">'
        + g.idx.map(function (i) { return thumb(view[i], i); }).join('') + '</div></div>';
    }
    $('bList2').insertAdjacentHTML('beforeend', html);
    $('sentinel').innerHTML = shown < groups.length ? '<div class="spin"></div>' : '';
  }
  new IntersectionObserver(function (es) { if (es[0].isIntersecting && B && shown < groups.length && !$('book').classList.contains('hide')) more(); }, { rootMargin: '700px' }).observe($('sentinel'));
  function redrawGrid() { var y = window.scrollY, keep = shown; regroup(false); while (shown < keep && shown < groups.length) more(); window.scrollTo(0, y); }
  $('jump').addEventListener('change', function () {
    var s = parseInt($('jump').value, 10); if (!s || !B) return;
    var gi = -1;
    for (var i = 0; i < groups.length; i++) { var it = view[groups[i].idx[0]]; if (it.t === 't' && it.s >= s) { gi = i; break; } }
    if (gi < 0) return toast('Нет такой страницы среди вырезок');
    while (shown <= gi) more();
    var el = $('bList2').children[gi]; if (el) { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); }
    $('jump').blur();
  });
  function groupOf(i) { for (var g = 0; g < groups.length; g++) if (groups[g].idx.indexOf(i) >= 0) return g; return 0; }
  $('bList2').addEventListener('click', function (e) {
    var a = e.target.closest('[data-pg]');
    if (a) { tap(); var gi = Number(a.getAttribute('data-gi')); return mode === 'pack' ? openPack(gi) : openOne(view, groups[gi].idx[0], { pageOpen: true }); }
    var c = e.target.closest('[data-i]'); if (!c) return;
    tap(); var i = Number(c.getAttribute('data-i'));
    if (mode === 'pack') return openPack(groupOf(i));
    openOne(view, i);
  });
  $('cont').addEventListener('click', function () {
    tap(); var i = firstUnseen(); if (i < 0) return;
    if (tab !== 'all') { tab = 'all'; drawTabs(); regroup(false); }
    if (mode === 'pack') return openPack(groupOf(i));
    openOne(view, i);
  });
  $('bBack').addEventListener('click', function () { tap(); flushSeen(); sync(); home(); });
  $('bPdf').addEventListener('click', function () {
    tap(); if (!B) return;
    var url = location.origin + '/review/pdf?b=' + encodeURIComponent(B.id) + '&t=' + encodeURIComponent(token);
    try { if (tg.downloadFile) return tg.downloadFile({ url: url, file_name: (B.title || 'book').replace(/[\\\\/:*?"<>|]+/g, ' ') + '.pdf' }); } catch (e) {}
    tg.openLink(url);
  });
  // ---- страница книги (под вырезкой): листать, «нет задания» — ткнуть место ----
  function pageBox(box, st) {
    if (!st.open) { box.innerHTML = ''; box.onclick = null; return; }
    var p = st.p, s = p - B.offset;
    box.innerHTML = '<div class="pg"><div class="hd"><button data-pp="-1">' + I.left + '</button><b>Стр. ' + s + (st.miss ? ' · ткни, где задание' : '') + '</b><button data-pp="1">' + I.right + '</button></div>'
      + '<div class="page' + (st.miss ? ' miss' : '') + '"><img src="' + img(B.pages[p - 1]) + '" alt=""></div></div>';
    var pg = box.querySelector('.page');
    B.miss.filter(function (m) { return m.p === p; }).forEach(function (m) {
      var f = fold(m.fd), d = document.createElement('div');
      d.className = 'pdot'; d.style.left = (m.x * 100) + '%'; d.style.top = (m.y * 100) + '%'; d.style.background = col(f); d.textContent = f.name.slice(0, 2);
      d.setAttribute('data-mk', m.key); pg.appendChild(d);
    });
    box.onclick = function (e) {
      var b = e.target.closest('[data-pp]');
      if (b) { tap(); st.p = Math.max(1, Math.min(B.pages.length, st.p + Number(b.getAttribute('data-pp')))); return pageBox(box, st); }
      var dot = e.target.closest('[data-mk]');
      if (dot) {
        tap();
        var key = dot.getAttribute('data-mk'), m = B.miss.filter(function (x) { return x.key === key; })[0];
        return pick({ title: 'Нет задания · стр. ' + s, cur: m.fd, note: m.note, onPick: function (fd, note) {
          api({ act: 'mark', b: B.id, t: 'm', p: m.p, x: m.x, y: m.y, fd: fd, note: note }, function (d) { if (d.ok) { B.folders = d.folders; m.fd = d.fd; m.note = note; changed(); pageBox(box, st); foldBadge(); } });
        }, onUn: function () {
          api({ act: 'unmark', b: B.id, key: key }, function (d) { if (d.ok) { B.folders = d.folders; B.miss = B.miss.filter(function (x) { return x.key !== key; }); changed(); pageBox(box, st); foldBadge(); } });
        } });
      }
      if (!e.target.closest('.page')) return;
      var im = pg.querySelector('img');
      if (!st.miss) return zoom(im.src);
      var r = im.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      tap();
      var d2 = document.createElement('div'); d2.className = 'pdot new'; d2.style.left = (x * 100) + '%'; d2.style.top = (y * 100) + '%'; d2.textContent = '?'; pg.appendChild(d2);
      x = Math.round(x * 1000) / 1000; y = Math.round(y * 1000) / 1000;
      var pp = st.p;
      pick({ title: 'Нет задания · стр. ' + s, onClose: function () { d2.remove(); }, onPick: function (fd, note) {
        api({ act: 'mark', b: B.id, t: 'm', p: pp, x: x, y: y, fd: fd, note: note }, function (d) {
          if (!d.ok) return d2.remove();
          B.folders = d.folders; B.miss.push({ key: d.key, p: pp, x: x, y: y, fd: d.fd, note: note }); changed(); foldBadge();
          st.miss = false; if (st.onMiss) st.onMiss(); pageBox(box, st); toast('Записал: нет задания');
        });
      } });
    };
  }
  // ---- «не то»: комментарий (можно не писать) и папка ----
  function pick(o) {
    var pop = document.createElement('div'); pop.className = 'pop';
    var chips = B.folders.map(function (f) { return '<button class="fchip' + (o.cur === f.id ? ' cur' : '') + '" data-fd="' + esc(f.id) + '" style="background:' + col(f) + '">' + I.folder + esc(f.name) + '</button>'; }).join('');
    pop.innerHTML = '<div class="in"><h2><span>' + esc(o.title) + '</span><button class="ib" data-x="1">' + I.close + '</button></h2>'
      + '<textarea class="txt" maxlength="1000" placeholder="Что не так (можно не писать)"></textarea>'
      + '<div class="fchips">' + chips + '<button class="fchip add" data-fd="new">+ Новая папка</button></div>'
      + (o.cur ? '<button class="btn" data-un="1">Убрать отметку</button>' : '') + '</div>';
    var ta = pop.querySelector('textarea'); ta.value = o.note || '';
    function close() { pop.remove(); if (o.onClose) o.onClose(); }
    pop.addEventListener('click', function (e) {
      if (e.target === pop || e.target.closest('[data-x]')) { tap(); return close(); }
      if (e.target.closest('[data-un]')) { tap(); pop.remove(); return o.onUn && o.onUn(); }
      var c = e.target.closest('[data-fd]'); if (!c) return;
      tap(); pop.remove(); o.onPick(c.getAttribute('data-fd'), ta.value.trim());
    });
    body.appendChild(pop);
  }
  // ---- по одной ----
  var V = null;
  function openOne(list, i, o) {
    o = o || {};
    V = { list: list, i: i, folder: o.folder || null, pg: { open: !!o.pageOpen, miss: false, p: 1 } };
    $('one').classList.remove('hide'); drawOne(true);
  }
  function drawOne(first) {
    var it = V.list[V.i]; if (!it) return closeOne();
    if (it.t !== 'm') seen([it.key]);
    $('oTitle').textContent = where(it) + ' · ' + label(it);
    $('oBig').classList.toggle('hide', it.t === 'm');
    if (it.t !== 'm') $('oImg').src = img(it.f);
    $('oInfo').textContent = (V.i + 1) + ' из ' + V.list.length;
    var m = it.t === 'm' ? { fd: it.fd, note: it.note } : B.marks[it.key], f = m && fold(m.fd);
    $('oMark').innerHTML = f ? '<div class="mk"><span class="dot" style="background:' + col(f) + '"></span><span class="grow">Папка ' + esc(f.name) + (m.note ? '<i>' + esc(m.note) + '</i>' : '') + '</span><button data-ch="1">Изменить</button></div>' : '';
    $('oBad').textContent = f ? 'В другую папку' : 'Не то';
    $('oBad').disabled = it.t === 'm';
    $('oBm').classList.toggle('hide', it.t === 'm');
    $('oBm').innerHTML = B.bm.has(it.key) ? I.flag : I.flagO; $('oBm').classList.toggle('on', B.bm.has(it.key));
    $('oPrev').disabled = V.i === 0; $('oNext').disabled = V.i >= V.list.length - 1;
    $('oPg').disabled = $('oMiss').disabled = !(it.p > 0);
    V.pg.p = it.p || 1;
    V.pg.miss = false; $('oMiss').classList.remove('on'); $('oPg').classList.toggle('on', V.pg.open);
    pageBox($('oPage'), V.pg);
    $('oBody').scrollTop = 0;
  }
  function closeOne() {
    $('one').classList.add('hide'); flushSeen();
    if (V && V.folder) return openFolder(V.folder);
    if (B) redrawGrid();
  }
  $('oClose').addEventListener('click', function () { tap(); closeOne(); });
  $('oPrev').addEventListener('click', function () { if (V.i > 0) { tap(); V.i--; drawOne(); } });
  $('oNext').addEventListener('click', function () { if (V.i < V.list.length - 1) { tap(); V.i++; drawOne(); } });
  $('oBig').addEventListener('click', function () { zoom($('oImg').src); });
  $('oPg').addEventListener('click', function () {
    tap(); V.pg.open = !(V.pg.open && !V.pg.miss); V.pg.miss = false; V.pg.p = V.list[V.i].p || V.pg.p;
    $('oPg').classList.toggle('on', V.pg.open); $('oMiss').classList.remove('on'); pageBox($('oPage'), V.pg);
    if (V.pg.open) setTimeout(function () { $('oPage').scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
  });
  $('oMiss').addEventListener('click', function () {
    tap(); V.pg.open = true; V.pg.miss = !V.pg.miss;
    V.pg.onMiss = function () { $('oMiss').classList.remove('on'); };
    $('oMiss').classList.toggle('on', V.pg.miss); $('oPg').classList.add('on'); pageBox($('oPage'), V.pg);
    setTimeout(function () { $('oPage').scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
  });
  function markOne(it) {
    var m = B.marks[it.key];
    pick({ title: where(it) + ' · ' + label(it), cur: m && m.fd, note: m && m.note, onPick: function (fd, note) {
      api({ act: 'mark', b: B.id, key: it.key, fd: fd, note: note }, function (d) {
        if (!d.ok) return;
        B.folders = d.folders; B.marks[it.key] = { fd: d.fd, note: note }; changed(); foldBadge();
        toast('Папка ' + fold(d.fd).name);
        if (V.folder && d.fd !== V.folder) { V.list.splice(V.i, 1); if (V.i >= V.list.length) V.i--; if (!V.list.length) return closeOne(); }
        else if (!m && !V.folder && V.i < V.list.length - 1) V.i++;
        drawOne();
      });
    }, onUn: function () { unmarkOne(it); } });
  }
  function unmarkOne(it) {
    api({ act: 'unmark', b: B.id, key: it.key }, function (d) {
      if (!d.ok) return;
      B.folders = d.folders; delete B.marks[it.key]; if (it.t === 'm') B.miss = B.miss.filter(function (x) { return x.key !== it.key; });
      changed(); foldBadge();
      if (V.folder) { V.list.splice(V.i, 1); if (V.i >= V.list.length) V.i--; if (!V.list.length) return closeOne(); }
      drawOne();
    });
  }
  $('oBad').addEventListener('click', function () { tap(); markOne(V.list[V.i]); });
  $('oMark').addEventListener('click', function (e) {
    if (!e.target.closest('[data-ch]')) return;
    tap(); var it = V.list[V.i];
    if (it.t !== 'm') return markOne(it);
    pick({ title: 'Нет задания · ' + where(it), cur: it.fd, note: it.note, onPick: function (fd, note) {
      api({ act: 'mark', b: B.id, t: 'm', p: it.p, x: it.x, y: it.y, fd: fd, note: note }, function (d) { if (d.ok) { B.folders = d.folders; it.fd = d.fd; it.note = note; changed(); drawOne(); } });
    }, onUn: function () { unmarkOne(it); } });
  });
  function toggleBm(key, btn) {
    var on = !B.bm.has(key);
    api({ act: 'bm', b: B.id, key: key, on: on }, function (d) {
      if (!d.ok) return;
      B.bm = new Set(d.bm); btn.innerHTML = on ? I.flag : I.flagO; btn.classList.toggle('on', on);
      toast(on ? 'Метка поставлена' : 'Метка снята');
    });
  }
  $('oBm').addEventListener('click', function () { tap(); toggleBm(V.list[V.i].key, $('oBm')); });
  // ---- пачкой: все вырезки одной страницы (или темы) ----
  var K = null;
  function openPack(gi) {
    K = { gi: gi, sel: new Set(), pg: { open: false, miss: false, p: 1 } };
    $('pack').classList.remove('hide'); drawPack(true);
  }
  function packItems() { return groups[K.gi].idx.map(function (i) { return view[i]; }); }
  function badBtn() { $('kBad').textContent = K.sel.size ? 'Не то · ' + K.sel.size : 'Не то'; $('kBad').disabled = !K.sel.size; }
  function drawPack(first) {
    var g = groups[K.gi]; if (!g) return closePack();
    var items = packItems();
    seen(items.map(function (it) { return it.key; }));
    $('kTitle').textContent = g.title + ' · ' + items.length;
    $('kList').innerHTML = items.map(function (it, j) {
      var m = B.marks[it.key], f = m && fold(m.fd);
      return '<div class="card2' + (K.sel.has(it.key) ? ' sel' : '') + '" data-j="' + j + '"' + (f && !K.sel.has(it.key) ? ' style="border-color:' + col(f) + '"' : '') + '><img src="' + img(it.f) + '" alt=""><span class="n">' + esc(label(it)) + '</span>'
        + '<span class="ck">' + I.check + '</span><button class="zm" data-z="' + j + '">' + I.zoom + '</button>'
        + (f ? '<span class="f" style="background:' + col(f) + '">' + esc(f.name) + (m.note ? ' · ' + esc(m.note.slice(0, 60)) : '') + '</span>' : '') + '</div>';
    }).join('');
    var key0 = items[0].key;
    $('kBm').innerHTML = B.bm.has(key0) ? I.flag : I.flagO; $('kBm').classList.toggle('on', B.bm.has(key0));
    badBtn();
    $('kPrev').disabled = K.gi === 0; $('kNext').disabled = K.gi >= groups.length - 1;
    var p = g.page || items[0].p;
    $('kPg').disabled = $('kMiss').disabled = !(p > 0);
    if (first) { K.pg.p = p || 1; $('kBody').scrollTop = 0; }
    $('kPg').classList.toggle('on', K.pg.open); $('kMiss').classList.toggle('on', K.pg.miss);
    pageBox($('kPage'), K.pg);
  }
  function closePack() { $('pack').classList.add('hide'); flushSeen(); if (B) redrawGrid(); }
  $('kClose').addEventListener('click', function () { tap(); closePack(); });
  $('kPrev').addEventListener('click', function () { if (K.gi > 0) { tap(); K.gi--; K.sel.clear(); K.pg.miss = false; drawPack(true); } });
  $('kNext').addEventListener('click', function () { if (K.gi < groups.length - 1) { tap(); K.gi++; K.sel.clear(); K.pg.miss = false; drawPack(true); } });
  $('kList').addEventListener('click', function (e) {
    var items = packItems(), z = e.target.closest('[data-z]');
    if (z) { e.stopPropagation(); return zoom(img(items[Number(z.getAttribute('data-z'))].f)); }
    var c = e.target.closest('[data-j]'); if (!c) return;
    tap(); var it = items[Number(c.getAttribute('data-j'))];
    if (K.sel.has(it.key)) K.sel.delete(it.key); else K.sel.add(it.key);
    c.classList.toggle('sel', K.sel.has(it.key)); badBtn();
  });
  $('kBad').addEventListener('click', function () {
    if (!K.sel.size) return;
    tap(); var keys = Array.from(K.sel), one = keys.length === 1 && B.marks[keys[0]];
    pick({ title: groups[K.gi].title + ' · ' + plural(keys.length, 'вырезка', 'вырезки', 'вырезок'), cur: one && one.fd, note: one && one.note, onPick: function (fd, note) {
      api({ act: 'mark', b: B.id, keys: keys, fd: fd, note: note }, function (d) {
        if (!d.ok) return;
        B.folders = d.folders; (d.keys || keys).forEach(function (k) { B.marks[k] = { fd: d.fd, note: note }; });
        changed(); foldBadge(); K.sel.clear(); toast('Папка ' + fold(d.fd).name); drawPack();
      });
    }, onUn: function () {
      api({ act: 'unmark', b: B.id, keys: keys }, function (d) {
        if (!d.ok) return; B.folders = d.folders; keys.forEach(function (k) { delete B.marks[k]; }); changed(); foldBadge(); K.sel.clear(); drawPack();
      });
    } });
  });
  $('kPg').addEventListener('click', function () {
    tap(); K.pg.open = !(K.pg.open && !K.pg.miss); K.pg.miss = false; drawPack();
    if (K.pg.open) setTimeout(function () { $('kPage').scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
  });
  $('kMiss').addEventListener('click', function () {
    tap(); K.pg.open = true; K.pg.miss = !K.pg.miss; K.pg.onMiss = function () { $('kMiss').classList.remove('on'); }; drawPack();
    setTimeout(function () { $('kPage').scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50);
  });
  $('kBm').addEventListener('click', function () { tap(); toggleBm(packItems()[0].key, $('kBm')); });
  // ---- папки книги ----
  var FV = null, FV_LIST = [];
  function openFolders() {
    FV = null; $('folds').classList.remove('hide'); $('fEdit').classList.add('hide');
    $('fTitle').textContent = 'Папки';
    $('fBody').innerHTML = B.folders.length ? B.folders.map(function (f) {
      return '<div class="frow" data-f="' + esc(f.id) + '"><span class="sw" style="background:' + col(f) + '">' + I.folder + '</span><span class="grow"><b>' + esc(f.name) + '</b>'
        + '<i>' + plural(f.n, 'вырезка', 'вырезки', 'вырезок') + (f.note ? ' · ' + esc(f.note) : '') + '</i></span><button class="ib" data-e="' + esc(f.id) + '">' + I.pen + '</button></div>';
    }).join('') : empty('Папок пока нет');
  }
  function openFolder(fd) {
    FV = fd; var f = fold(fd);
    $('folds').classList.remove('hide'); $('fEdit').classList.remove('hide');
    $('fTitle').innerHTML = '<span style="color:' + col(f) + '">●</span> ' + esc(f.name);
    $('fBody').innerHTML = '<div class="spin"></div>';
    api({ act: 'folder', b: B.id, fd: fd }, function (d) {
      if (!d.ok) return;
      token = d.token; B.folders = d.folders; foldBadge(); f = fold(fd);
      FV_LIST = d.list || [];
      $('fBody').innerHTML = (f.note ? '<div class="mk"><span class="dot" style="background:' + col(f) + '"></span><span class="grow">' + esc(f.note) + '</span></div>' : '')
        + (FV_LIST.length ? '<div class="grid">' + FV_LIST.map(function (it, i) {
          return '<div class="th" data-fi="' + i + '"><img loading="lazy" src="' + img(it.f) + '" alt=""><span class="n">' + esc(where(it) + ' · ' + label(it)) + '</span>'
            + (it.note ? '<span class="f" style="background:rgba(0,0,0,.62)">' + esc(it.note) + '</span>' : '') + '</div>';
        }).join('') + '</div>' : empty('Папка пустая'));
    });
  }
  $('bFold').addEventListener('click', function () { tap(); openFolders(); });
  $('fClose').addEventListener('click', function () {
    tap(); if (FV) return openFolders();
    $('folds').classList.add('hide'); if (B) redrawGrid();
  });
  $('fBody').addEventListener('click', function (e) {
    var ed = e.target.closest('[data-e]'); if (ed) { tap(); e.stopPropagation(); return editFolder(ed.getAttribute('data-e')); }
    var r = e.target.closest('[data-f]'); if (r) { tap(); return openFolder(r.getAttribute('data-f')); }
    var t = e.target.closest('[data-fi]'); if (!t) return;
    tap(); $('folds').classList.add('hide');
    var list = FV_LIST.map(function (it) { return it.t === 'm' ? Object.assign({ fd: FV }, it) : (B.items.filter(function (x) { return x.key === it.key; })[0] || it); });
    var i = Number(t.getAttribute('data-fi'));
    openOne(list, i, { folder: FV, pageOpen: list[i].t === 'm' });
  });
  $('fEdit').addEventListener('click', function () { tap(); if (FV) editFolder(FV); });
  function editFolder(fd) {
    var f = fold(fd), color = f.color;
    var pop = document.createElement('div'); pop.className = 'pop';
    pop.innerHTML = '<div class="in"><h2><span>Папка</span><button class="ib" data-x="1">' + I.close + '</button></h2>'
      + '<input class="txt" maxlength="40" id="feName"><div class="swatches">' + Object.keys(COLORS).map(function (c) { return '<button data-c="' + c + '" style="background:' + COLORS[c] + '"' + (c === color ? ' class="on"' : '') + '></button>'; }).join('') + '</div>'
      + '<textarea class="txt" maxlength="1000" id="feNote" placeholder="Общий комментарий к папке"></textarea>'
      + '<button class="btn ok" data-s="1">Сохранить</button>' + (f.n ? '' : '<button class="btn bad" data-d="1">Удалить папку</button>') + '</div>';
    pop.querySelector('#feName').value = f.name; pop.querySelector('#feNote').value = f.note || '';
    pop.addEventListener('click', function (e) {
      if (e.target === pop || e.target.closest('[data-x]')) return pop.remove();
      var c = e.target.closest('[data-c]');
      if (c) { tap(); color = c.getAttribute('data-c'); [].forEach.call(pop.querySelectorAll('[data-c]'), function (b) { b.classList.toggle('on', b === c); }); return; }
      if (e.target.closest('[data-s]')) {
        tap();
        return api({ act: 'fedit', b: B.id, fd: fd, name: pop.querySelector('#feName').value, color: color, note: pop.querySelector('#feNote').value }, function (d) {
          if (!d.ok) return; B.folders = d.folders; changed(); pop.remove(); foldBadge(); if (FV) openFolder(FV); else openFolders();
        });
      }
      if (e.target.closest('[data-d]')) {
        tap();
        return api({ act: 'delfolder', b: B.id, fd: fd }, function (d) { if (!d.ok) return; B.folders = d.folders; changed(); pop.remove(); foldBadge(); openFolders(); });
      }
    });
    body.appendChild(pop);
  }
  // ---- приближение: двумя пальцами, двойное касание, тянуть ----
  function zoom(src) {
    var z = document.createElement('div'); z.className = 'zoom';
    z.innerHTML = '<img alt=""><button class="ib">' + I.close + '</button>';
    var im = z.querySelector('img'), s = 1, x = 0, y = 0, base = 1, pts = {}, start = null, lastTap = 0;
    function fit() {
      var W = z.clientWidth, H = z.clientHeight;
      base = Math.min(W / im.naturalWidth, H / im.naturalHeight);
      s = base; x = (W - im.naturalWidth * s) / 2; y = (H - im.naturalHeight * s) / 2; apply();
    }
    function clamp() {
      var W = z.clientWidth, H = z.clientHeight, w = im.naturalWidth * s, h = im.naturalHeight * s;
      x = w <= W ? (W - w) / 2 : Math.min(0, Math.max(W - w, x));
      y = h <= H ? (H - h) / 2 : Math.min(0, Math.max(H - h, y));
    }
    function apply() { clamp(); im.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')'; }
    function scaleAt(ns, cx, cy) { ns = Math.max(base, Math.min(base * 6, ns)); x = cx - (cx - x) * ns / s; y = cy - (cy - y) * ns / s; s = ns; apply(); }
    im.onload = fit; im.src = src;
    z.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.ib')) return;
      try { z.setPointerCapture(e.pointerId); } catch (e2) {}
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length === 1) {
        var now = Date.now();
        if (now - lastTap < 300) scaleAt(s > base * 1.2 ? base : base * 2.5, e.clientX, e.clientY);
        lastTap = now; start = { x: e.clientX - x, y: e.clientY - y };
      } else if (ids.length === 2) {
        var a = pts[ids[0]], b = pts[ids[1]];
        start = { d: Math.hypot(a.x - b.x, a.y - b.y), s: s };
      }
    });
    z.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length === 1 && start && start.x !== undefined) { x = e.clientX - start.x; y = e.clientY - start.y; apply(); }
      else if (ids.length === 2 && start && start.d) {
        var a = pts[ids[0]], b = pts[ids[1]];
        scaleAt(start.s * Math.hypot(a.x - b.x, a.y - b.y) / start.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    });
    function up(e) { delete pts[e.pointerId]; var ids = Object.keys(pts); start = ids.length === 1 ? { x: pts[ids[0]].x - x, y: pts[ids[0]].y - y } : null; }
    z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    z.addEventListener('wheel', function (e) { e.preventDefault(); scaleAt(s * (e.deltaY < 0 ? 1.15 : 0.87), e.clientX, e.clientY); }, { passive: false });
    z.querySelector('.ib').addEventListener('click', function () { z.remove(); });
    body.appendChild(z);
  }
  var q = new URLSearchParams(location.search);
  if (q.get('b')) openBook(q.get('b')); else home();
})();`;
