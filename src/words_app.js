// Мини-приложение «Слова» (Telegram Mini App, адрес /words): профиль со статистикой и серией дней (как в Duolingo),
// задания на день, карточки (переворот), тест, написать, собери, на слух. Языки: английский, немецкий и др.
// Слова, интервалы и статистику хранит бот (src/words.js), упражнения идут здесь.
// «На слух» — голосом самого телефона (speechSynthesis): бесплатно. Подсказка перевода — переводчик Cloudflare.
// Значки — свои рисунки (SVG), без эмодзи.
import { THEME_CSS, TOGGLE_SVG } from './app.js';
import { TABS_CSS, tabsHtml, TABS_GO } from './study_app.js';
import { STYLE_JS, styleize } from './styles.js';

// ---- свои значки (рисуются цветом темы) ----
const I = {
  card: '<svg viewBox="0 0 32 32"><rect x="9" y="4" width="17" height="22" rx="4" fill="var(--accent)" opacity=".35"/><rect x="5" y="7" width="17" height="22" rx="4" fill="var(--accent)"/><path d="M10 15h7M10 20h4" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>',
  quiz: '<svg viewBox="0 0 32 32"><rect x="4" y="4" width="24" height="24" rx="6" fill="var(--accent)"/><path d="M9.5 16.5l4 4 9-9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  type: '<svg viewBox="0 0 32 32"><rect x="3" y="8" width="26" height="17" rx="4" fill="var(--accent)"/><g fill="#fff"><rect x="7" y="12" width="3" height="3" rx="1"/><rect x="12" y="12" width="3" height="3" rx="1"/><rect x="17" y="12" width="3" height="3" rx="1"/><rect x="22" y="12" width="3" height="3" rx="1"/><rect x="10" y="18" width="12" height="3" rx="1.5"/></g></svg>',
  build: '<svg viewBox="0 0 32 32"><rect x="3" y="11" width="11" height="11" rx="3" fill="var(--accent)"/><rect x="18" y="11" width="11" height="11" rx="3" fill="var(--accent)" opacity=".45"/><text x="8.5" y="20" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="9" fill="#fff">A</text><text x="23.5" y="20" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="9" fill="#fff">B</text><path d="M14.5 16.5h3" stroke="var(--accent)" stroke-width="2.4" stroke-linecap="round"/></svg>',
  sent: '<svg viewBox="0 0 32 32"><path d="M5 6h22a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3H14l-6 5v-5H5a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z" fill="var(--accent)"/><path d="M8 13h4M19 13h5M8 17.5h16" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M13.5 14.5h4" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="1.5 1.6"/></svg>',
  ear: '<svg viewBox="0 0 32 32"><path d="M5 12h5l7-6v20l-7-6H5z" fill="var(--accent)"/><path d="M21 11.5a6 6 0 0 1 0 9M24.5 8a11 11 0 0 1 0 16" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/></svg>',
  flame: '<svg viewBox="0 0 32 32"><path d="M16 3c1 5 7 8 7 15a7 7 0 0 1-14 0c0-4 2-6 3-8 0 3 1.5 4.5 3 5 0-5-1-8 1-12z" fill="#f0883e"/><path d="M16 17c.6 2.5 3 3.5 3 6a3 3 0 0 1-6 0c0-2 1.5-3 3-6z" fill="#ffd33d"/></svg>',
  trophy: '<svg viewBox="0 0 32 32"><path d="M10 5h12v7a6 6 0 0 1-12 0z" fill="#e3b341"/><path d="M10 7H6a4 4 0 0 0 4 6M22 7h4a4 4 0 0 1-4 6" fill="none" stroke="#e3b341" stroke-width="2.2"/><rect x="14.5" y="17" width="3" height="5" fill="#e3b341"/><rect x="10" y="22" width="12" height="4" rx="2" fill="#e3b341"/></svg>',
  book: '<svg viewBox="0 0 32 32"><path d="M5 7c4-1 8-1 11 2v17c-3-3-7-3-11-2z" fill="var(--accent)"/><path d="M27 7c-4-1-8-1-11 2v17c3-3 7-3 11-2z" fill="var(--accent)" opacity=".55"/></svg>',
  target: '<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="var(--accent)" opacity=".3"/><circle cx="16" cy="16" r="8" fill="var(--accent)" opacity=".6"/><circle cx="16" cy="16" r="4" fill="var(--accent)"/></svg>',
  bolt: '<svg viewBox="0 0 32 32"><path d="M18 3L7 18h7l-2 11 11-15h-7z" fill="#e3b341"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" fill="currentColor"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="var(--good)"/><path d="M7.5 12.5l3 3 6-6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  speaker: '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#fff"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>',
};

export const WORDS_HTML = styleize(`<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="referrer" content="no-referrer">
<title>Слова</title>
<script src="/theme.js?v=__V__"></script>
<script src="https://telegram.org/js/telegram-web-app.js" defer></script>
<style>
${THEME_CSS}
${TABS_CSS}
  .screen { gap: 14px; }
  #home { padding-bottom: 96px; } /* место под нижние вкладки окна «Учёба» */
  button, input, textarea { font-family: inherit; }
  svg { display: block; }
  .t-light .card, .t-light .mode, .t-light .tile2 { box-shadow: 0 1px 3px rgba(20,32,58,.1); }
  .bar { display: flex; align-items: center; gap: 12px; }
  .bar h1 { font-size: 21px; margin: 0; flex: 1; }
  .ib { width: 40px; height: 40px; border: 0; border-radius: 20px; background: var(--card); color: var(--text); cursor: pointer; display: flex; align-items: center; justify-content: center; flex: none; }
  .ib svg { width: 22px; height: 22px; }
  .me { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; border: 0; background: none; color: var(--text); padding: 0; cursor: pointer; text-align: left; }
  .ava { width: 44px; height: 44px; border-radius: 22px; background: var(--accent); color: #fff; font: 800 19px system-ui, sans-serif; display: flex; align-items: center; justify-content: center; flex: none; }
  .me b { display: block; font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .me small { color: var(--muted); font-size: 12px; }
  .fire { display: flex; align-items: center; gap: 4px; height: 40px; padding: 0 12px; border-radius: 20px; background: var(--card); font: 800 16px system-ui, sans-serif; color: var(--text); border: 0; cursor: pointer; }
  .fire .fl { width: 24px; height: 26px; } .fire.off { color: var(--muted); }
  .fire:not(.off) { box-shadow: 0 0 0 1px rgba(255,150,0,.35), 0 0 14px rgba(255,140,0,.25); }
  /* живой огонёк: слои пламени колышутся с разной скоростью, свечение пульсирует; потух — серый и неподвижный */
  .fl { display: inline-block; position: relative; overflow: visible; }
  .fl svg { width: 100%; height: 100%; overflow: visible; }
  .fl .fo, .fl .fm, .fl .fi { transform-box: fill-box; transform-origin: 50% 100%; }
  .fl.lit .fo { animation: flo 1.6s ease-in-out infinite; }
  .fl.lit .fm { animation: flm 1.1s ease-in-out infinite; }
  .fl.lit .fi { animation: fli .8s ease-in-out infinite; }
  .fl.lit svg { animation: glow 2.2s ease-in-out infinite; }
  .fl.dead svg { filter: grayscale(1) brightness(.75); opacity: .55; }
  @keyframes flo { 0%,100% { transform: scale(1,1) skewX(0); } 30% { transform: scale(.97,1.05) skewX(-2deg); } 65% { transform: scale(1.03,.97) skewX(2deg); } }
  @keyframes flm { 0%,100% { transform: scale(1,1) skewX(0); } 40% { transform: scale(1.04,.94) skewX(3deg); } 75% { transform: scale(.96,1.07) skewX(-3deg); } }
  @keyframes fli { 0%,100% { transform: scale(1); } 50% { transform: scale(.88,1.12); } }
  @keyframes glow { 0%,100% { filter: drop-shadow(0 0 3px rgba(255,150,0,.55)); } 50% { filter: drop-shadow(0 0 9px rgba(255,120,0,.85)); } }
  .fl .sp { position: absolute; bottom: 30%; width: 5px; height: 5px; border-radius: 50%; background: #ffc800; opacity: 0; }
  .fl.lit .sp { animation: spark 1.8s ease-out infinite; }
  .fl .sp:nth-child(2) { left: 30%; animation-delay: .3s; } .fl .sp:nth-child(3) { left: 62%; animation-delay: .9s; width: 4px; height: 4px; }
  .fl .sp:nth-child(4) { left: 46%; animation-delay: 1.4s; background: #ff9600; } .fl .sp:nth-child(5) { left: 20%; animation-delay: .6s; width: 3px; height: 3px; }
  @keyframes spark { 0% { opacity: 0; transform: translate(0, 0) scale(1); } 15% { opacity: 1; } 100% { opacity: 0; transform: translate(var(--dx, 6px), -70px) scale(.3); } }
  .fl .sp:nth-child(3), .fl .sp:nth-child(5) { --dx: -8px; }
  /* карточка серии */
  .streak { position: relative; overflow: hidden; display: flex; flex-direction: column; gap: 10px; }
  .streak.lit { background: radial-gradient(circle at 82% 42%, rgba(255,140,0,.38), transparent 58%), var(--card); box-shadow: inset 0 0 0 1px rgba(255,150,0,.35); }
  .streak.lit::after { content: ''; position: absolute; right: -10%; top: -20%; width: 70%; height: 140%; background: radial-gradient(circle, rgba(255,200,0,.22), transparent 60%); animation: halo 3s ease-in-out infinite; pointer-events: none; }
  .streak.lit .sk-n { color: #ff9600; text-shadow: 0 0 18px rgba(255,140,0,.55); }
  @keyframes halo { 0%,100% { opacity: .6; transform: scale(1); } 50% { opacity: 1; transform: scale(1.08); } }
  .sk-top { display: flex; align-items: center; justify-content: space-between; position: relative; z-index: 1; }
  .sk-n { font: 900 64px/1 system-ui, sans-serif; letter-spacing: -2px; }
  .sk-t { font-weight: 800; font-size: 18px; opacity: .92; }
  .streak:not(.lit) .sk-n, .streak:not(.lit) .sk-t { color: var(--muted); }
  .sk-fire { width: 96px; height: 110px; } .sk-fire .fl { width: 96px; height: 110px; }
  .sk-note { position: relative; z-index: 1; display: flex; align-items: center; gap: 10px; background: rgba(255,150,0,.14); border-radius: 14px; padding: 10px 12px; font-size: 14px; font-weight: 600; }
  .streak:not(.lit) .sk-note { background: var(--soft); }
  .sk-note button { margin-left: auto; border: 0; border-radius: 10px; padding: 8px 12px; font: 800 13px system-ui, sans-serif; background: #ff9600; color: #fff; cursor: pointer; white-space: nowrap; }
  .streak:not(.lit) .sk-note button { background: var(--accent); color: #fff; }
  .cal-h { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .cal-h button { border: 0; background: var(--soft); color: var(--text); width: 34px; height: 34px; border-radius: 10px; font-size: 18px; cursor: pointer; }
  .cal-h button:disabled { opacity: .3; }
  .cal-g { display: grid; grid-template-columns: repeat(7, 1fr); row-gap: 8px; margin-top: 6px; }
  .cd { position: relative; height: 38px; display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700; color: var(--muted); }
  .cd.fut { opacity: .35; }
  .cd.on::before { content: ''; position: absolute; top: 4px; bottom: 4px; left: 0; right: 0; background: rgba(255,150,0,.22); }
  .cd.on.s::before { left: 50%; } .cd.on.e::before { right: 50%; } .cd.on.s.e::before { display: none; }
  .cd.on span { position: relative; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff;
    background: radial-gradient(circle at 50% 35%, #ffc800, #ff9600 55%, #ff6a00); box-shadow: 0 0 10px rgba(255,140,0,.5); animation: pop .4s backwards; }
  .cd.today span { outline: 2px solid var(--text); outline-offset: 2px; border-radius: 50%; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; }
  .cd.today:not(.on) span { outline: 2px dashed #ff9600; color: #ff9600; }
  /* вспышка в конце занятия: огонь разгорается, число серии перещёлкивается */
  .ignite { position: relative; width: 140px; height: 150px; }
  .ignite .fl { width: 140px; height: 150px; animation: burst .9s cubic-bezier(.2,1.4,.4,1) backwards; }
  .ignite::before { content: ''; position: absolute; left: 50%; top: 55%; width: 20px; height: 20px; margin: -10px; border-radius: 50%; border: 3px solid #ff9600; opacity: 0; animation: ring 1s .25s ease-out; }
  @keyframes burst { 0% { transform: scale(0) translateY(40px); opacity: 0; } 60% { transform: scale(1.15); opacity: 1; } 100% { transform: scale(1); } }
  @keyframes ring { 0% { opacity: .9; transform: scale(1); } 100% { opacity: 0; transform: scale(9); } }
  .flip { display: inline-block; overflow: hidden; height: 64px; vertical-align: bottom; }
  .flip i { display: block; font: 900 64px/64px system-ui, sans-serif; font-style: normal; color: #ff9600; animation: roll .7s .7s cubic-bezier(.3,1.5,.5,1) forwards; }
  @keyframes roll { to { transform: translateY(-64px); } }
  .card { background: var(--card); border-radius: 20px; padding: 16px; }
  .lang { display: flex; align-items: center; gap: 10px; border: 0; background: var(--card); color: var(--text); border-radius: 14px; padding: 10px 14px; cursor: pointer; font: 600 15px system-ui, sans-serif; }
  .lang .code, .lcode { font: 800 12px system-ui, sans-serif; background: var(--accent); color: #fff; border-radius: 6px; padding: 3px 6px; letter-spacing: .04em; }
  .lang span:last-child { margin-left: auto; color: var(--muted); }
  .quests h3 { margin: 0 0 10px; font-size: 15px; display: flex; justify-content: space-between; }
  .quests h3 small { color: var(--muted); font-weight: 500; }
  .q { display: flex; align-items: center; gap: 10px; padding: 7px 0; }
  .q svg { width: 22px; height: 22px; flex: none; }
  .q .ring { width: 22px; height: 22px; border-radius: 11px; border: 2.5px solid var(--line); flex: none; }
  .q div { flex: 1; } .q span { font-size: 14px; }
  .pb { height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; margin-top: 5px; }
  .pb i { display: block; height: 100%; background: var(--good); width: 0; transition: width .5s; }
  .q em { font-style: normal; font-size: 12px; color: var(--muted); }
  .go { height: 54px; border: 0; border-radius: 14px; background: var(--accent); color: #fff; font: 700 17px system-ui, sans-serif; cursor: pointer; width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; transition: transform .1s; }
  .go svg { width: 20px; height: 20px; }
  .go:active { transform: scale(.98); } .go:disabled { opacity: .5; }
  .modes { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .mode { border: 0; border-radius: 16px; background: var(--card); color: var(--text); padding: 12px; text-align: left; cursor: pointer; font: 600 15px system-ui, sans-serif; display: flex; gap: 10px; align-items: center; transition: transform .1s; }
  .mode:active, .opt:active, .tile:active { transform: scale(.97); }
  .mode .ico { width: 40px; height: 40px; border-radius: 12px; background: var(--soft); display: flex; align-items: center; justify-content: center; flex: none; }
  .mode .ico svg { width: 28px; height: 28px; }
  .mode small { display: block; font-weight: 400; font-size: 12px; color: var(--muted); }
  .ghost { height: 48px; border: 2px solid var(--line); border-radius: 14px; background: transparent; color: var(--text); font: 600 15px system-ui, sans-serif; cursor: pointer; width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px; }
  .ghost svg { width: 18px; height: 18px; }
  .link { border: 0; background: none; color: var(--accent); font: 600 14px system-ui, sans-serif; cursor: pointer; padding: 6px; }
  .t-dark .link { color: var(--good); }
  .list { display: flex; flex-direction: column; }
  .item { display: flex; align-items: center; gap: 10px; padding: 10px 2px; border-bottom: 1px solid var(--line); }
  .item:last-child { border-bottom: 0; }
  .item div { flex: 1; min-width: 0; } .item b { display: block; overflow-wrap: break-word; } .item span { font-size: 13px; color: var(--muted); }
  .lvl { display: flex; gap: 3px; } .lvl u { width: 6px; height: 6px; border-radius: 3px; background: var(--line); } .lvl u.on { background: var(--good); }
  .del { width: 34px; height: 34px; border: 0; border-radius: 10px; background: transparent; color: var(--muted); cursor: pointer; display: flex; align-items: center; justify-content: center; }
  .del svg { width: 18px; height: 18px; }
  summary { cursor: pointer; font-weight: 600; list-style: none; display: flex; justify-content: space-between; }
  summary::-webkit-details-marker { display: none; }
  .fld label { display: block; font-size: 13px; color: var(--muted); font-weight: 600; margin: 0 0 6px; }
  .box { display: flex; align-items: center; height: 54px; border: 2px solid var(--line); border-radius: 14px; background: var(--field); padding: 0 14px; transition: border-color .15s; }
  .box:focus-within { border-color: var(--accent); }
  .box input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--text); font: 600 18px system-ui, sans-serif; outline: none; }
  .box input::placeholder { color: var(--muted); opacity: .75; font-weight: 500; }
  .alts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-size: 13px; color: var(--muted); }
  .alt { border: 1px dashed var(--line); border-radius: 10px; background: transparent; color: var(--muted); padding: 6px 10px; font: 500 14px system-ui, sans-serif; cursor: pointer; }
  .alt:active { transform: scale(.96); }
  /* Слова | Термины */
  .seg { display: flex; background: var(--card); border-radius: 14px; padding: 4px; gap: 4px; }
  .seg button { flex: 1; border: 0; border-radius: 10px; background: none; color: var(--muted); font: 700 15px system-ui, sans-serif; padding: 9px 0; cursor: pointer; transition: background .2s, color .2s; }
  .seg button.on { background: var(--accent); color: #fff; }
  .sbj { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
  .sbj button { border: 2px solid var(--line); border-radius: 12px; background: none; color: var(--text); font: 600 14px system-ui, sans-serif; padding: 6px 12px; white-space: nowrap; cursor: pointer; }
  .sbj button.on { border-color: var(--accent); background: var(--accent); color: #fff; }
  .tmr { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid var(--line); }
  .tmr:last-child { border-bottom: 0; } .tmr input { width: 20px; height: 20px; margin: 2px 0 0; accent-color: var(--good); flex: none; }
  .tmr b { display: block; } .tmr span { font-size: 14px; color: var(--muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { background: var(--soft); border-radius: 10px; padding: 6px 10px; font-size: 14px; animation: pop .3s; }
  textarea { width: 100%; min-height: 160px; border: 2px solid var(--line); border-radius: 14px; background: var(--field); color: var(--text); font: 16px/1.5 system-ui, sans-serif; padding: 12px; resize: vertical; outline: none; }
  textarea:focus { border-color: var(--accent); }
  .hint { font-size: 13px; color: var(--muted); }
  .msg { font-size: 14px; min-height: 20px; text-align: center; color: var(--warn); }
  .msg.bad { color: var(--bad); } .msg.good { color: var(--good); }
  .langs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .langs button { display: flex; align-items: center; gap: 10px; border: 2px solid transparent; background: var(--card); color: var(--text); border-radius: 14px; padding: 12px; cursor: pointer; font: 600 15px system-ui, sans-serif; text-align: left; }
  .langs button.on { border-color: var(--accent); }
  .langs small { display: block; color: var(--muted); font-weight: 400; font-size: 12px; }
  /* профиль */
  .hero { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 6px 0; }
  .hero .ava { width: 76px; height: 76px; border-radius: 38px; font-size: 32px; }
  .ava { overflow: hidden; } .ava img { width: 100%; height: 100%; object-fit: cover; display: block; animation: pop .3s; }
  .hero b { font-size: 20px; }
  .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .tile2 { background: var(--card); border-radius: 16px; padding: 12px; display: flex; gap: 10px; align-items: center; }
  .tile2 svg { width: 30px; height: 30px; flex: none; }
  .tile2 b { display: block; font-size: 20px; } .tile2 span { font-size: 12px; color: var(--muted); }
  .wd { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; font-size: 11px; color: var(--muted); text-align: center; }
  .lrow { display: flex; align-items: center; gap: 10px; padding: 6px 0; } .lrow span:nth-child(2) { flex: 1; } .lrow b { font-size: 15px; }
  /* занятие */
  .prog { flex: 1; height: 10px; border-radius: 5px; background: var(--line); overflow: hidden; }
  .prog div { height: 100%; background: var(--good); width: 0; transition: width .4s; border-radius: 5px; }
  .task { font-size: 13px; color: var(--muted); text-align: center; text-transform: uppercase; letter-spacing: .06em; }
  .big { font-weight: 700; text-align: center; overflow-wrap: break-word; word-break: normal; line-height: 1.2; }
  #stage > * { animation: rise .3s ease both; }
  @keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
  @keyframes pop { 0% { transform: scale(.85); opacity: 0; } 70% { transform: scale(1.05); } 100% { transform: scale(1); opacity: 1; } }
  .flip3d { perspective: 1200px; height: 240px; cursor: pointer; }
  .flip3d .inner { position: relative; height: 100%; transition: transform .55s cubic-bezier(.4,.2,.2,1); transform-style: preserve-3d; }
  .flip3d.on .inner { transform: rotateY(180deg); }
  .face { position: absolute; inset: 0; backface-visibility: hidden; -webkit-backface-visibility: hidden; border-radius: 20px; background: var(--card);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 16px; text-align: center; }
  .face.back { transform: rotateY(180deg); background: var(--accent); color: #fff; }
  .opts { display: flex; flex-direction: column; gap: 10px; }
  .sent { font-size: 21px; line-height: 1.5; text-align: center; font-weight: 600; padding: 22px 16px; }
  .gap { display: inline-block; min-width: 70px; border-bottom: 3px solid var(--accent); color: var(--accent); }
  .gap.f { border-color: var(--good); color: var(--good); animation: pop .3s; }
  .gap.x { border-color: var(--bad); color: var(--bad); }
  .str { color: var(--muted); font-size: 15px; text-align: center; animation: rise .3s; }
  .opt { min-height: 54px; border: 2px solid var(--line); border-radius: 14px; background: var(--card); color: var(--text); font: 600 17px system-ui, sans-serif; cursor: pointer; padding: 8px 12px; transition: transform .1s, background .15s, border-color .15s; }
  .opt.right, .tile.right { background: var(--good); border-color: var(--good); color: #fff; animation: pop .35s; }
  .opt.wrong { background: var(--bad); border-color: var(--bad); color: #fff; animation: shake .4s; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .no { background: var(--soft); color: var(--text); }
  .slots { display: flex; gap: 4px; justify-content: center; flex-wrap: nowrap; min-height: 46px; }
  .slot { border-bottom: 3px solid var(--line); font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; }
  .slot.f { border-color: var(--good); animation: pop .25s; }
  .tiles { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
  .tile { min-width: 46px; height: 50px; padding: 0 8px; border: 0; border-radius: 12px; background: var(--key); color: var(--text); font: 700 22px system-ui, sans-serif; cursor: pointer; transition: transform .1s, opacity .2s; }
  .tile.used { opacity: 0; pointer-events: none; }
  .shake { animation: shake .4s; }
  @keyframes shake { 20%,60% { transform: translateX(-8px); } 40%,80% { transform: translateX(8px); } }
  .say { width: 96px; height: 96px; border-radius: 48px; border: 0; background: var(--accent); margin: 8px auto; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .say svg { width: 48px; height: 48px; }
  .res { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .res b { font-size: 56px; display: block; }

</style>
</head>
<body>
<div id="home" class="screen hide">
  <div class="bar">
    <button class="me" id="toMe"><span class="ava" id="ava">?</span><span><b id="myName">Ты</b><small>профиль и статистика</small></span></button>
    <button class="fire off" id="fire"><span id="fireIc"></span><span id="fireN">0</span></button>
    <button class="tt ib" type="button" aria-label="Сменить тему">TOGGLE</button>
  </div>
  <div class="seg" id="seg"><button data-k="w">Слова</button><button data-k="t">Термины</button></div>
  <div class="sbj hide" id="sbj"></div>
  <button class="lang" id="langBtn"><span class="code" id="langCode">EN</span><span id="langName">Английский</span><span id="langCount"></span></button>
  <div class="card quests" id="quests"></div>
  <button class="go" id="goMix">${I.play}<span id="goTxt">Повторить</span></button>
  <div class="modes" id="modes"></div>
  <button class="ghost" id="toAdd">${I.plus}<span id="toAddT">Добавить слова</span></button>
  <details class="card" id="wl"><summary><span id="wlTitle">Все слова</span><span>▾</span></summary><div class="list" id="list"></div></details>
</div>
<div id="me" class="screen hide">
  <div class="bar"><button class="ib" id="meBack" aria-label="Назад">${I.back}</button><h1>Профиль</h1></div>
  <div class="hero"><span class="ava" id="ava2">?</span><b id="myName2">Ты</b></div>
  <div class="card streak" id="streak"></div>
  <div class="card"><div class="cal-h"><button id="calPrev" aria-label="Раньше">‹</button><b id="calT"></b><button id="calNext" aria-label="Позже">›</button></div>
    <div class="wd" id="wdays"></div><div class="cal-g" id="calG"></div></div>
  <div class="stats" id="stats"></div>
  <div class="card quests" id="quests2"></div>
  <div class="card"><b>Языки</b><div id="langStat" style="margin-top:6px"></div></div>
</div>
<div id="langs" class="screen hide">
  <div class="bar"><button class="ib" id="lgBack" aria-label="Назад">${I.back}</button><h1>Какой язык учим?</h1></div>
  <div class="langs" id="lgList"></div>
</div>
<div id="add" class="screen hide">
  <div class="bar"><button class="ib" id="addBack" aria-label="Назад">${I.back}</button><h1 id="addH">Новое слово</h1><span class="lcode" id="addCode">EN</span></div>
  <div class="card hide" id="tmAi" style="display:flex;flex-direction:column;gap:10px">
    <b>Из учебника или по теме — ИИ</b>
    <form id="tmF" class="box"><input id="tmQ" autocomplete="off" maxlength="200" placeholder="п24 био или Фотосинтез"></form>
    <button class="go" id="tmGo" type="button">${I.plus}Найти термины</button>
    <div class="list hide" id="tmAsk"></div>
    <div class="hide" id="tmRes"></div>
    <button class="go hide" id="tmAdd" type="button">Добавить выбранные</button>
  </div>
  <form id="one" class="card" style="display:flex;flex-direction:column;gap:12px">
    <div class="fld"><label for="aw" id="awLbl">Слово</label><div class="box"><input id="aw" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="60"></div></div>
    <div class="fld"><label for="atr" id="atrLbl">Перевод</label><div class="box"><input id="atr" autocomplete="off" maxlength="80"></div>
      <div class="alts hide" id="alts"></div></div>
    <div class="fld hide" id="asF"><label for="as">Предмет</label><div class="box"><input id="as" autocomplete="off" maxlength="40" list="sbjL"></div><datalist id="sbjL"></datalist></div>
    <button class="go" id="addGo" type="submit">${I.plus}Добавить</button>
  </form>
  <div class="msg" id="addMsg"></div>
  <div class="chips" id="justAdded"></div>
  <button class="link" id="bulkToggle">Вставить сразу списком</button>
  <div id="bulk" class="hide" style="display:flex;flex-direction:column;gap:10px">
    <textarea id="addText" placeholder="apple — яблоко&#10;table — стол&#10;cat — кошка"></textarea>
    <span class="hint" id="bulkHint">Каждое слово с новой строки: слово, тире, перевод.</span>
    <button class="go" id="bulkGo">Добавить список</button>
  </div>
</div>
<div id="play" class="screen hide">
  <div class="bar"><button class="ib" id="stop" aria-label="Закончить">${I.close}</button><div class="prog"><div id="progBar"></div></div><span class="hint" id="progTxt">1/10</span></div>
  <div id="stage" style="display:flex;flex-direction:column;gap:16px;flex:1"></div>
</div>
<div id="done" class="screen hide">
  <div class="card res" id="resCard"></div>
  <button class="go" id="again">${I.play}Ещё</button>
  <button class="ghost" id="toHome">Готово</button>
</div>
<div id="out" class="screen hide"><div class="msg bad" id="outMsg" style="margin-top:40px"></div></div>
${tabsHtml('words')}
<script src="/words.js?v=__V__" defer></script>
</body>
</html>`.replaceAll('TOGGLE', TOGGLE_SVG));

export const WORDS_JS = `(function () {
  var I = ${JSON.stringify(I)};
  var tg = window.Telegram && window.Telegram.WebApp;
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  // ---- тема (как в окнах входа и PIN) ----
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  var dark = saved ? saved === 'dark' : !(tg && tg.colorScheme === 'light');
  ${STYLE_JS}
  function paint() {
    document.documentElement.className = dark ? 't-dark' : 't-light';
    styApply(document.documentElement, styPick(dark)); // стиль окна — тот же, что выбран в окне «ИИ»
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
  var SCREENS = ['home', 'me', 'langs', 'add', 'play', 'done', 'out'];
  function show(id) { SCREENS.forEach(function (s) { $(s).classList.toggle('hide', s !== id); }); $('tabs').classList.toggle('hide', id !== 'home'); window.scrollTo(0, 0); }
  // нижние вкладки — общие с окном «Учёба»: остальные вкладки живут там
  ${TABS_GO}
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('[data-tab]'); if (b && b.getAttribute('data-tab') !== 'words') { tap(); goTab(b.getAttribute('data-tab')); } });
  function fail(t) { show('out'); $('outMsg').textContent = t; }
  if (!tg || !tg.initData) return fail('Это окно открывается только из Telegram — кнопкой «Слова» в боте.');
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
  var nrm = function (s) { return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[.,!?;:"«»()]/g, '').replace(/\\s+/g, ' ').trim(); };
  var shuffle = function (a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
  function close(a, b) { // одна опечатка в слове от 5 букв — засчитываем
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
    var i = 0; while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
  }
  // ---- языки ----
  var LANGS = {
    en: ['Английский', 'English', 'en-US', 'английски'], de: ['Немецкий', 'Deutsch', 'de-DE', 'немецки'], fr: ['Французский', 'Français', 'fr-FR', 'французски'],
    es: ['Испанский', 'Español', 'es-ES', 'испански'], it: ['Итальянский', 'Italiano', 'it-IT', 'итальянски'], tr: ['Турецкий', 'Türkçe', 'tr-TR', 'турецки'],
    uz: ['Узбекский', "O'zbek", 'uz-UZ', 'узбекски'], ko: ['Корейский', '한국어', 'ko-KR', 'корейски'], zh: ['Китайский', '中文', 'zh-CN', 'китайски'],
    ja: ['Японский', '日本語', 'ja-JP', 'японски'], ar: ['Арабский', 'العربية', 'ar-SA', 'арабски'],
  };
  var lang = 'en';
  try { var sl = localStorage.getItem('wlang'); if (LANGS[sl]) lang = sl; } catch (e) {}
  // термины (владелец, 04.12: «повторять их надо отдельно от слов») — свой «язык» 'tm', фильтр по предмету
  var kind = 'w', tsubj = '';
  try { if (localStorage.getItem('wkind') === 't') kind = 't'; } catch (e) {}
  if (/[?&](t=1|l=tm)/.test(location.search || '')) kind = 't';
  var T = function () { return kind === 't'; };
  var cur = function () { return T() ? 'tm' : lang; };
  var canSpeak = !!(window.speechSynthesis && window.SpeechSynthesisUtterance);
  function speak(text, lg) {
    if (!canSpeak || lg === 'tm') return;
    try { speechSynthesis.cancel(); var u = new SpeechSynthesisUtterance(text); u.lang = (LANGS[lg] || LANGS.en)[2]; u.rate = 0.9; speechSynthesis.speak(u); } catch (e) {}
  }
  // ---- данные ----
  var all = [], stat = { streak: 0, best: 0, day: { n: 0, ok: 0, add: 0 }, days: [], answers: 0, right: 0 }, today = '';
  var user = (tg.initDataUnsafe && tg.initDataUnsafe.user) || {};
  var name = user.first_name || 'Ты';
  // аватарка: фото профиля Telegram (бот берёт его сам и отдаёт окну), нет фото — первая буква имени. Держим сутки.
  var avaUrl = null;
  try { var av = JSON.parse(localStorage.getItem('ava') || 'null'); if (av && av.u === String(user.id) && Date.now() - av.at < 864e5) avaUrl = av.d; } catch (e) {}
  function setAva(id) { $(id).innerHTML = avaUrl ? '<img src="' + avaUrl + '" alt="">' : esc(name.charAt(0).toUpperCase()); }
  function loadAva() {
    if (avaUrl) return;
    fetch('/app/ava', { method: 'POST', headers: { 'X-Init-Data': tg.initData }, credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw 0; return r.blob(); })
      .then(function (b) {
        var fr = new FileReader();
        fr.onload = function () {
          avaUrl = fr.result; setAva('ava'); setAva('ava2');
          try { localStorage.setItem('ava', JSON.stringify({ u: String(user.id), at: Date.now(), d: avaUrl })); } catch (e) {}
        };
        fr.readAsDataURL(b);
      }).catch(function () {});
  }
  function words() { return all.filter(function (w) { return T() ? w.lang === 'tm' && (!tsubj || w.subj === tsubj) : w.lang === lang; }); }
  function fit(n) { return n > 140 ? 16 : n > 80 ? 18 : n > 24 ? 20 : n > 16 ? 24 : n > 10 ? 28 : 32; }
  // живой огонёк: lit — горит (сегодня занимался), иначе потух (серый)
  // у каждого огонька свои id градиентов: градиент из скрытого экрана браузер не рисует
  var fid = 0;
  function flame(lit, sparks) {
    var o = 'fgo' + (++fid), m = 'fgm' + fid;
    return '<span class="fl ' + (lit ? 'lit' : 'dead') + '"><svg viewBox="0 0 64 72">'
      + '<defs><linearGradient id="' + o + '" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff4b00"/><stop offset="1" stop-color="#ff9600"/></linearGradient>'
      + '<linearGradient id="' + m + '" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff9600"/><stop offset="1" stop-color="#ffc800"/></linearGradient></defs>'
      + '<path class="fo" fill="url(#' + o + ')" d="M32 2c3 11 17 17 19 33 2 16-8 34-19 35C20 71 10 60 11 45c1-9 6-13 8-19 1 7 4 10 7 11-1-13 0-23 6-35z"/>'
      + '<path class="fm" fill="url(#' + m + ')" d="M33 26c2 8 11 12 11 24 0 9-6 16-12 16s-12-6-12-14c0-6 4-9 6-13 0 4 2 6 4 7 0-8 0-13 3-20z"/>'
      + '<path class="fi" fill="#fff3b0" d="M32 46c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-5 3-7 1 2 2 3 3 3 0-3-1-5 0-7z"/>'
      + '</svg>' + (sparks ? '<i class="sp"></i><i class="sp"></i><i class="sp"></i><i class="sp"></i><i class="sp"></i>' : '') + '</span>';
  }
  function doneToday() { return !!(stat.day && stat.day.n); }
  function dayWord(n) { var a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'день' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'дня' : 'дней'; }
  // задания на день (как в Duolingo)
  function quests() {
    var d = stat.day || {};
    return [['Повтори 10 слов', d.n || 0, 10], ['8 верных ответов', d.ok || 0, 8], ['Добавь 3 новых слова', d.add || 0, 3]];
  }
  function questsHtml() {
    var q = quests(), done = q.filter(function (x) { return x[1] >= x[2]; }).length;
    return '<h3>Задания на сегодня <small>' + done + ' из ' + q.length + '</small></h3>' + q.map(function (x) {
      var ok = x[1] >= x[2], p = Math.min(100, Math.round(x[1] / x[2] * 100));
      return '<div class="q">' + (ok ? I.check : '<span class="ring"></span>') + '<div><span>' + x[0] + '</span><div class="pb"><i style="width:' + p + '%"></i></div></div><em>' + Math.min(x[1], x[2]) + '/' + x[2] + '</em></div>';
    }).join('');
  }
  var MODES = [
    ['card', 'Карточки', 'вспомни перевод'], ['quiz', 'Тест', '4 варианта'], ['sent', 'В предложении', 'вставь слово'],
    ['type', 'Написать', 'по переводу'], ['build', 'Собери', 'из букв'], ['ear', 'На слух', 'голос телефона'],
  ];
  var TMODES = { card: 'вспомни определение', quiz: '4 определения', type: 'по определению', build: 'из букв' };
  function home() {
    var subs = {}; all.forEach(function (w) { if (w.lang === 'tm' && w.subj) subs[w.subj] = (subs[w.subj] || 0) + 1; });
    if (tsubj && !subs[tsubj]) tsubj = '';
    var ws = words(), due = ws.filter(function (w) { return w.due <= today; }).length;
    [].forEach.call($('seg').children, function (b) { b.classList.toggle('on', b.getAttribute('data-k') === kind); });
    $('langBtn').classList.toggle('hide', T());
    var sk = Object.keys(subs).sort();
    $('sbj').classList.toggle('hide', !T() || !sk.length);
    $('sbj').innerHTML = T() && sk.length ? '<button data-s="" class="' + (tsubj ? '' : 'on') + '">Все</button>' + sk.map(function (k) { return '<button data-s="' + esc(k) + '" class="' + (k === tsubj ? 'on' : '') + '">' + esc(k) + ' · ' + subs[k] + '</button>'; }).join('') : '';
    $('sbjL').innerHTML = sk.map(function (k) { return '<option value="' + esc(k) + '">'; }).join('');
    $('toAddT').textContent = T() ? 'Добавить термины' : 'Добавить слова';
    setAva('ava'); $('myName').textContent = name;
    $('fireN').textContent = stat.streak; $('fire').classList.toggle('off', !doneToday());
    $('fireIc').innerHTML = flame(doneToday(), false);
    $('langCode').textContent = lang.toUpperCase(); $('langName').textContent = LANGS[lang][0];
    $('langCount').textContent = ws.length + ' сл.';
    $('quests').innerHTML = questsHtml();
    $('goTxt').textContent = !ws.length ? (T() ? 'Сначала добавь термины' : 'Сначала добавь слова') : due ? 'Пак на сегодня · ' + Math.min(due, 15) : 'Повторить';
    $('goMix').disabled = !ws.length;
    $('modes').innerHTML = MODES.filter(function (m) { return T() ? TMODES[m[0]] : m[0] !== 'ear' || canSpeak; }).map(function (m) {
      return '<button class="mode" data-m="' + m[0] + '"' + (ws.length ? '' : ' disabled') + '><span class="ico">' + I[m[0]] + '</span><span>' + m[1] + '<small>' + (T() ? TMODES[m[0]] : m[2]) + '</small></span></button>';
    }).join('');
    $('wlTitle').textContent = (T() ? 'Все термины (' : 'Все слова (') + ws.length + ')';
    $('list').innerHTML = ws.length ? ws.map(function (w) {
      var lv = ''; for (var i = 1; i <= 5; i++) lv += '<u class="' + (w.box >= i ? 'on' : '') + '"></u>';
      return '<div class="item"><div><b>' + esc(w.w) + '</b><span>' + esc(w.tr) + (T() && w.subj && !tsubj ? ' · ' + esc(w.subj) : '') + '</span></div><span class="lvl" title="как хорошо знаешь">' + lv + '</span>'
        + '<button class="del" data-id="' + w.id + '" aria-label="Удалить">' + I.del + '</button></div>';
    }).join('') : '<span class="hint">Пока пусто — нажми «' + (T() ? 'Добавить термины' : 'Добавить слова') + '».</span>';
    show('home');
  }
  var calMonth = null; // какой месяц показывает календарь серии ('2026-11')
  function profile() {
    setAva('ava2'); $('myName2').textContent = name;
    var learned = all.filter(function (w) { return w.box >= 5; }).length;
    var acc = stat.answers ? Math.round(stat.right / stat.answers * 100) : 0;
    // серия: огонь горит, если сегодня занимался; число «накручивается»
    var lit = doneToday(), n = stat.streak || 0;
    var note = lit ? 'Серия продлена — возвращайся завтра!'
      : n ? 'Позанимайся сегодня, чтобы огонь не потух' : 'Одно занятие в день — и огонь разгорится';
    $('streak').className = 'card streak' + (lit ? ' lit' : '');
    $('streak').innerHTML = '<div class="sk-top"><div><div class="sk-n" id="skN">0</div><div class="sk-t">' + dayWord(n) + ' подряд' + (lit ? '!' : '') + '</div></div>'
      + '<div class="sk-fire">' + flame(lit, lit) + '</div></div>'
      + '<div class="sk-note"><span>' + note + '</span>' + (lit ? '' : '<button id="skGo">Начать</button>') + '</div>';
    countUp($('skN'), n);
    if (!lit && $('skGo')) $('skGo').addEventListener('click', function () { if (words().length) start('mix', words().some(function (w) { return w.due <= today; })); });
    var t = [[I.trophy, stat.best, 'рекорд серии'], [I.book, learned + ' / ' + all.length, 'выучено слов'],
      [I.target, acc + '%', 'точность'], [I.bolt, (stat.day && stat.day.n) || 0, 'ответов сегодня'], [I.quiz, stat.answers, 'ответов всего'], [I.check, stat.days ? stat.days.filter(function (d) { return d.n; }).length : 0, 'дней с занятиями']];
    $('stats').innerHTML = t.map(function (x) { return '<div class="tile2">' + x[0] + '<div><b>' + x[1] + '</b><span>' + x[2] + '</span></div></div>'; }).join('');
    calMonth = today.slice(0, 7); cal();
    $('quests2').innerHTML = questsHtml();
    var by = {}; all.forEach(function (w) { by[w.lang] = (by[w.lang] || 0) + 1; });
    var ls = Object.keys(by);
    $('langStat').innerHTML = ls.length ? ls.map(function (l) { return '<div class="lrow"><span class="lcode">' + (l === 'tm' ? 'ТЕР' : l.toUpperCase()) + '</span><span>' + (l === 'tm' ? 'Термины' : LANGS[l][0]) + '</span><b>' + by[l] + '</b></div>'; }).join('') : '<span class="hint">Слов пока нет</span>';
    show('me');
  }
  function countUp(el, to) {
    var t0 = null, dur = Math.min(900, 200 + to * 40);
    function step(ts) { if (!t0) t0 = ts; var k = Math.min(1, (ts - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); }
    if (to > 0) requestAnimationFrame(step); else el.textContent = '0';
  }
  // календарь серии: дни с занятиями — огненные кружки, подряд идущие связаны полосой; сегодня обведён
  var MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  function cal() {
    var on = {}; (stat.days || []).forEach(function (d) { if (d.n) on[d.d] = true; });
    var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7) - 1;
    var first = new Date(Date.UTC(y, m, 1)), days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), lead = (first.getUTCDay() + 6) % 7;
    var iso = function (d) { return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10); };
    var cells = '';
    for (var i = 0; i < lead; i++) cells += '<div class="cd"></div>';
    for (var d = 1; d <= days; d++) {
      var k = iso(d), col = (lead + d - 1) % 7, c = 'cd';
      if (on[k]) {
        c += ' on';
        var prev = d > 1 ? iso(d - 1) : new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), next = iso(d + 1);
        if (!on[prev] || col === 0) c += ' s';
        if (!on[next] || col === 6 || d === days) c += ' e';
      }
      if (k === today) c += ' today'; else if (k > today) c += ' fut';
      cells += '<div class="' + c + '"><span>' + d + '</span></div>';
    }
    $('calT').textContent = MONTHS[m] + ' ' + y;
    $('wdays').innerHTML = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(function (x) { return '<span>' + x + '</span>'; }).join('');
    $('calG').innerHTML = cells;
    var oldest = (stat.days || []).reduce(function (a, d) { return d.d < a ? d.d : a; }, today).slice(0, 7);
    $('calPrev').disabled = calMonth <= oldest; $('calNext').disabled = calMonth >= today.slice(0, 7);
  }
  function shiftMonth(k) {
    var y = +calMonth.slice(0, 4), m = +calMonth.slice(5, 7) - 1 + k;
    calMonth = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7); cal(); tap();
  }
  function langs() {
    var by = {}; all.forEach(function (w) { by[w.lang] = (by[w.lang] || 0) + 1; });
    $('lgList').innerHTML = Object.keys(LANGS).map(function (l) {
      return '<button data-l="' + l + '" class="' + (l === lang ? 'on' : '') + '"><span class="lcode">' + l.toUpperCase() + '</span><span>' + LANGS[l][0] + '<small>' + LANGS[l][1] + (by[l] ? ' · ' + by[l] + ' сл.' : '') + '</small></span></button>';
    }).join('');
    show('langs');
  }
  function apply(d) { if (d && d.words) { all = d.words; today = d.today; stat = d.stat || stat; } }
  function load() {
    api({ act: 'list' }, function (d) {
      if (!d.ok) return fail(d.msg || 'Не получилось загрузить слова.');
      apply(d); home(); loadAva();
      // из сводки «🔤 Повторить слова» — сразу пак на сегодня (язык, где больше всего пора повторить)
      var q = location.search || '';
      if (/[?&]pack=1/.test(q) && !window.__packed) {
        window.__packed = true;
        var ql = (q.match(/[?&]l=([a-z]{2})/) || [])[1];
        if (ql && LANGS[ql]) { lang = ql; kind = 'w'; try { localStorage.setItem('wlang', lang); localStorage.setItem('wkind', 'w'); } catch (er) {} home(); }
        if (words().length) start('mix', words().some(function (w) { return w.due <= today; }));
      }
    });
  }
  $('calPrev').addEventListener('click', function () { shiftMonth(-1); }); $('calNext').addEventListener('click', function () { shiftMonth(1); });
  $('toMe').addEventListener('click', profile); $('fire').addEventListener('click', profile); $('meBack').addEventListener('click', home);
  $('langBtn').addEventListener('click', langs); $('lgBack').addEventListener('click', home);
  $('seg').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.getAttribute('data-k') === kind) return;
    kind = b.getAttribute('data-k'); tap(); try { localStorage.setItem('wkind', kind); } catch (er) {} home();
  });
  $('sbj').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; tsubj = b.getAttribute('data-s'); tap(); home(); });
  $('lgList').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    lang = b.getAttribute('data-l'); try { localStorage.setItem('wlang', lang); } catch (er) {}
    tap(); home();
  });
  $('modes').addEventListener('click', function (e) { var b = e.target.closest('.mode'); if (b && !b.disabled) start(b.getAttribute('data-m')); });
  $('goMix').addEventListener('click', function () { start('mix', words().some(function (w) { return w.due <= today; })); });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('.del'); if (!b) return;
    var w = all.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
    var go = function () { api({ act: 'del', id: w.id }, function (d) { if (d.ok) { apply(d); home(); $('wl').open = true; } }); };
    if (tg.showConfirm) tg.showConfirm('Удалить «' + w.w + '»?', function (ok) { if (ok) go(); }); else go();
  });
  // ---- добавить: слово + перевод (перевод подсказывает переводчик) ----
  // подсказка — серым внутри поля «Перевод» (как пустое поле), варианты — серыми кнопками под ним;
  // нажал вариант — он вписывается белым; «Добавить» с пустым полем берёт серую подсказку
  var sugTimer = null, lastAsk = '', sugg = '';
  function clearSugg() { sugg = ''; $('atr').value = ''; $('atr').placeholder = ''; $('alts').classList.add('hide'); $('alts').innerHTML = ''; }
  function openAdd() {
    $('addH').textContent = T() ? 'Новый термин' : 'Новое слово';
    $('addCode').textContent = T() ? 'ТЕР' : lang.toUpperCase(); $('awLbl').textContent = T() ? 'Термин' : 'Слово (' + LANGS[lang][0].toLowerCase() + ')';
    $('atrLbl').textContent = T() ? 'Определение' : 'Перевод';
    $('aw').maxLength = T() ? 80 : 60; $('atr').maxLength = T() ? 300 : 80;
    $('asF').classList.toggle('hide', !T()); $('as').value = tsubj;
    $('tmAi').classList.toggle('hide', !T()); $('tmRes').classList.add('hide'); $('tmAdd').classList.add('hide'); $('tmAsk').classList.add('hide'); $('tmQ').value = '';
    $('addText').placeholder = T() ? 'Фотосинтез — образование органических веществ на свету\\nХлорофилл — зелёный пигмент растений' : 'apple — яблоко\\ntable — стол\\ncat — кошка';
    $('bulkHint').textContent = T() ? 'Каждый термин с новой строки: термин, тире, определение.' : 'Каждое слово с новой строки: слово, тире, перевод.';
    $('aw').value = ''; clearSugg(); $('addMsg').textContent = ''; $('justAdded').innerHTML = '';
    show('add'); setTimeout(function () { $('aw').focus(); }, 50);
  }
  $('toAdd').addEventListener('click', openAdd);
  $('addBack').addEventListener('click', home);
  $('aw').addEventListener('input', function () {
    clearTimeout(sugTimer);
    var t = $('aw').value.trim();
    sugg = ''; $('atr').placeholder = ''; $('alts').classList.add('hide');
    if (t.length < 2 || T()) return;
    sugTimer = setTimeout(function () {
      lastAsk = t; $('atr').placeholder = 'ищу перевод…';
      api({ act: 'tr', text: t, lang: lang }, function (d) {
        if ($('aw').value.trim() !== lastAsk) return;
        if (!d.ok || !d.tr) { $('atr').placeholder = ''; return; }
        sugg = d.tr; $('atr').placeholder = d.tr;
        var alts = (d.alts || [d.tr]);
        $('alts').innerHTML = alts.length > 1 ? 'варианты: ' + alts.map(function (v) { return '<button type="button" class="alt">' + esc(v) + '</button>'; }).join('') : '';
        $('alts').classList.toggle('hide', alts.length < 2);
      });
    }, 450);
  });
  $('alts').addEventListener('click', function (e) { var b = e.target.closest('.alt'); if (b) { $('atr').value = b.textContent; tap(); } });
  $('aw').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('atr').focus(); } });
  $('one').addEventListener('submit', function (e) {
    e.preventDefault();
    var w = $('aw').value.trim(), t = $('atr').value.trim() || sugg;
    if (!w) return $('aw').focus();
    if (!t) { $('addMsg').className = 'msg'; $('addMsg').textContent = T() ? 'Напиши определение' : 'Напиши перевод'; return $('atr').focus(); }
    $('addGo').disabled = true;
    api({ act: 'add1', w: w, tr: t, lang: cur(), subj: T() ? $('as').value.trim() : '' }, function (d) {
      $('addGo').disabled = false;
      if (!d.ok) { $('addMsg').className = 'msg bad'; $('addMsg').textContent = d.msg || 'Ошибка'; hap('error'); return; }
      apply(d);
      $('addMsg').className = 'msg ' + (d.added ? 'good' : '');
      $('addMsg').textContent = d.added ? 'Добавлено!' : (T() ? 'Этот термин уже есть' : 'Это слово уже есть');
      if (d.added) { hap('success'); $('justAdded').insertAdjacentHTML('afterbegin', '<span class="chip"><b>' + esc(w) + '</b> — ' + esc(t) + '</span>'); }
      $('aw').value = ''; clearSugg(); $('aw').focus();
    });
  });
  $('bulkToggle').addEventListener('click', function () { $('bulk').classList.toggle('hide'); });
  $('bulkGo').addEventListener('click', function () {
    var t = $('addText').value.trim(); if (!t) return;
    $('bulkGo').disabled = true;
    api({ act: 'add', text: t, lang: cur(), subj: T() ? $('as').value.trim() : '' }, function (d) {
      $('bulkGo').disabled = false;
      if (!d.ok) { $('addMsg').className = 'msg bad'; $('addMsg').textContent = d.msg || 'Ошибка'; hap('error'); return; }
      apply(d); $('addText').value = ''; hap('success');
      $('addMsg').className = 'msg good'; $('addMsg').textContent = 'Добавлено: ' + d.added + (d.skipped ? ' (повторы пропустил: ' + d.skipped + ')' : '');
    });
  });
  // ---- термины из учебника или по теме: ИИ находит, ты отмечаешь нужные ----
  var found = [];
  function findTerms(bookId) {
    var q = $('tmQ').value.trim(); if (!q) return $('tmQ').focus();
    $('tmGo').disabled = true; $('tmAsk').classList.add('hide'); $('addMsg').className = 'msg'; $('addMsg').textContent = 'ИИ ищет термины… 10–30 секунд';
    api({ act: 'terms', text: q, subj: $('as').value.trim(), id: bookId || '' }, function (d) {
      $('tmGo').disabled = false; $('addMsg').textContent = '';
      if (d.ask) {
        $('tmAsk').innerHTML = '<span class="hint">Из какой книги?</span>' + d.ask.map(function (b) { return '<button class="ghost" data-b="' + esc(b.id) + '">' + esc(b.name) + '</button>'; }).join('');
        return $('tmAsk').classList.remove('hide');
      }
      if (!d.ok) { $('addMsg').className = 'msg bad'; $('addMsg').textContent = d.msg || 'Ошибка'; hap('error'); return; }
      found = d.list; if (d.subj && !$('as').value.trim()) $('as').value = d.subj;
      $('tmRes').innerHTML = (d.from ? '<span class="hint">Из: ' + esc(d.from) + '</span>' : '') + found.map(function (t, i) {
        return '<label class="tmr"><input type="checkbox" checked data-i="' + i + '"><div><b>' + esc(t.w) + '</b><span>' + esc(t.tr) + '</span></div></label>';
      }).join('');
      $('tmRes').classList.remove('hide'); $('tmAdd').classList.remove('hide'); $('tmAdd').disabled = false; hap('success');
    });
  }
  $('tmGo').addEventListener('click', function () { findTerms(); });
  $('tmF').addEventListener('submit', function (e) { e.preventDefault(); findTerms(); });
  $('tmAsk').addEventListener('click', function (e) { var b = e.target.closest('[data-b]'); if (b) findTerms(b.getAttribute('data-b')); });
  $('tmAdd').addEventListener('click', function () {
    var pick = [].filter.call($('tmRes').querySelectorAll('input'), function (x) { return x.checked; }).map(function (x) { return found[+x.getAttribute('data-i')]; });
    if (!pick.length) return;
    $('tmAdd').disabled = true;
    api({ act: 'addt', text: JSON.stringify(pick), lang: 'tm', subj: $('as').value.trim() }, function (d) {
      if (!d.ok) { $('tmAdd').disabled = false; $('addMsg').className = 'msg bad'; $('addMsg').textContent = d.msg || 'Ошибка'; return; }
      apply(d); hap('success'); $('tmRes').classList.add('hide'); $('tmAdd').classList.add('hide'); $('tmQ').value = '';
      $('addMsg').className = 'msg good'; $('addMsg').textContent = 'Добавлено: ' + d.added + (d.skipped ? ' (уже были: ' + d.skipped + ')' : '');
    });
  });
  // ---- занятие ----
  var ses = null;
  // пак на сегодня: только слова, которым пора (дольше всех ждут, чаще ошибался, слабее выучены — первыми)
  function packOf(ws) {
    return ws.filter(function (w) { return w.due <= today; }).sort(function (a, b) {
      return (a.due < b.due ? -1 : a.due > b.due ? 1 : 0) || (b.bad || 0) - (a.bad || 0) || a.box - b.box;
    }).slice(0, 15);
  }
  function start(mode, packOnly) {
    var ws = words(); if (!ws.length) return;
    var pool = packOf(ws);
    if (!packOnly && pool.length < 10) {
      pool = pool.concat(shuffle(ws.filter(function (w) { return pool.indexOf(w) < 0; })).sort(function (a, b) { return a.box - b.box; }));
      pool = pool.slice(0, 10);
    }
    pool = shuffle(pool);
    if (!pool.length) return home();
    ses = { mode: mode, list: pool, i: 0, good: 0, hadToday: !!(stat.day && stat.day.n) };
    if (mode !== 'sent') { show('play'); return next(); }
    // предложения придумывает ИИ один раз на слово (потом хранятся) — сначала просим недостающие
    show('play'); $('progBar').style.width = '0'; $('progTxt').textContent = '';
    $('stage').innerHTML = '<div class="task">Придумываю предложения…</div>';
    var need = pool.filter(function (w) { return !w.ex; }).map(function (w) { return w.id; });
    var go = function () {
      ses.list = pool.filter(gapOk);
      if (!ses.list.length) { $('stage').innerHTML = '<div class="msg bad">Не получилось придумать предложения — попробуй позже.</div>'; return; }
      next();
    };
    if (!need.length) return go();
    api({ act: 'ex', id: need }, function (d) {
      var ex = (d && d.ex) || {};
      all.forEach(function (x) { if (ex[x.id]) x.ex = ex[x.id]; });
      pool.forEach(function (x) { if (ex[x.id]) x.ex = ex[x.id]; });
      go();
    });
  }
  // в предложении есть само слово — его можно спрятать за пропуск
  function gapAt(w) { return w.ex && w.ex.s ? w.ex.s.toLowerCase().indexOf(w.w.toLowerCase()) : -1; }
  function gapOk(w) { return gapAt(w) >= 0; }
  function pick(w) {
    if (ses.mode !== 'mix') return ses.mode === 'build' && w.lang === 'tm' && w.w.length > 22 ? 'type' : ses.mode;
    var can = w.box === 0 ? ['card', 'quiz'] : w.box === 1 ? ['quiz', 'build'] : ['type', 'build', 'quiz'];
    if (w.lang === 'tm') return w.w.length > 22 ? (w.box ? ['quiz', 'type'] : ['card', 'quiz'])[Math.floor(Math.random() * 2)] : can[Math.floor(Math.random() * can.length)];
    if (canSpeak && w.box >= 1) can.push('ear');
    if (w.box >= 1 && gapOk(w)) can.push('sent');
    return can[Math.floor(Math.random() * can.length)];
  }
  function answer(w, ok) {
    if (ok) ses.good++;
    hap(ok ? 'success' : 'error');
    api({ act: 'res', id: w.id, ok: ok }, function (d) {
      if (!d || !d.ok) return;
      all.forEach(function (x) { if (x.id === w.id) { x.box = d.box; x.due = d.due; } });
      stat.answers = (stat.answers || 0) + 1; if (ok) stat.right = (stat.right || 0) + 1;
      if (d.day) {
        stat.day = d.day; stat.days = stat.days || [];
        var t = stat.days.filter(function (x) { return x.d === today; })[0];
        if (t) { t.n = d.day.n; t.ok = d.day.ok; } else stat.days.push({ d: today, n: d.day.n, ok: d.day.ok });
      }
      if (d.streak !== undefined) { stat.streak = d.streak; stat.best = Math.max(stat.best, d.streak); }
    });
  }
  function next() {
    if (ses.i >= ses.list.length) return finish();
    var w = ses.list[ses.i], st = $('stage');
    $('progBar').style.width = (ses.i / ses.list.length * 100) + '%';
    $('progTxt').textContent = (ses.i + 1) + '/' + ses.list.length;
    var kind = pick(w);
    var go = function () { ses.i++; next(); };
    var pool = words().filter(function (x) { return x.id !== w.id; });
    var others = function (field) { return shuffle(pool).slice(0, 3).map(function (x) { return x[field]; }); };
    var big = function (t) { return '<div class="card big" style="font-size:' + fit(t.length) + 'px">' + esc(t) + '</div>'; };
    if (kind === 'card') {
      st.innerHTML = '<div class="task">' + (w.lang === 'tm' ? 'Вспомни определение' : 'Вспомни перевод') + ' — нажми на карточку</div>'
        + '<div class="flip3d" id="fl"><div class="inner"><div class="face"><div class="big" style="font-size:' + fit(w.w.length) + 'px">' + esc(w.w) + '</div><span class="hint">нажми, чтобы перевернуть</span></div>'
        + '<div class="face back"><div class="big" style="font-size:' + fit(w.tr.length) + 'px">' + esc(w.tr) + '</div></div></div></div>'
        + '<div class="two" id="cb" style="visibility:hidden"><button class="go no" id="cn">Не помню</button><button class="go" id="cy">Помню</button></div>';
      speak(w.w, w.lang);
      $('fl').addEventListener('click', function () { $('fl').classList.toggle('on'); $('cb').style.visibility = 'visible'; tap(); });
      $('cn').addEventListener('click', function () { answer(w, false); go(); });
      $('cy').addEventListener('click', function () { answer(w, true); go(); });
    } else if (kind === 'quiz' || kind === 'ear') {
      var opts = shuffle([w.tr].concat(others('tr')));
      st.innerHTML = '<div class="task">' + (kind === 'ear' ? 'Послушай и выбери перевод' : w.lang === 'tm' ? 'Выбери определение' : 'Выбери перевод') + '</div>'
        + (kind === 'ear' ? '<button class="say" id="say" aria-label="Послушать ещё раз">' + I.speaker + '</button>' : big(w.w))
        + '<div class="opts">' + opts.map(function (o) { return '<button class="opt">' + esc(o) + '</button>'; }).join('') + '</div>';
      if (kind === 'ear') { speak(w.w, w.lang); $('say').addEventListener('click', function () { speak(w.w, w.lang); }); }
      var done = false;
      [].forEach.call(st.querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () {
          if (done) return; done = true;
          var ok = b.textContent === w.tr;
          b.classList.add(ok ? 'right' : 'wrong');
          if (!ok) [].forEach.call(st.querySelectorAll('.opt'), function (x) { if (x.textContent === w.tr) x.classList.add('right'); });
          answer(w, ok);
          if (kind === 'quiz') speak(w.w, w.lang);
          setTimeout(go, ok ? 700 : 1500);
        });
      });
    } else if (kind === 'sent') {
      var at = gapAt(w), sx = w.ex.s, wl = w.w.length;
      var words4 = shuffle([w.w].concat(others('w')));
      st.innerHTML = '<div class="task">Вставь слово</div>'
        + '<div class="card sent">' + esc(sx.slice(0, at)) + '<span class="gap" id="gp">&nbsp;</span>' + esc(sx.slice(at + wl)) + '</div>'
        + '<div class="opts">' + words4.map(function (o) { return '<button class="opt">' + esc(o) + '</button>'; }).join('') + '</div>';
      var answered = false;
      [].forEach.call(st.querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () {
          if (answered) return; answered = true;
          var ok = b.textContent === w.w;
          b.classList.add(ok ? 'right' : 'wrong');
          if (!ok) [].forEach.call(st.querySelectorAll('.opt'), function (x) { if (x.textContent === w.w) x.classList.add('right'); });
          $('gp').textContent = sx.slice(at, at + wl); $('gp').classList.add(ok ? 'f' : 'x');
          answer(w, ok); speak(sx, w.lang);
          st.insertAdjacentHTML('beforeend', (w.ex.t ? '<div class="str">' + esc(w.ex.t) + '</div>' : '') + '<button class="go" id="nx">Дальше</button>');
          $('nx').addEventListener('click', go);
        });
      });
    } else if (kind === 'type') {
      st.innerHTML = '<div class="task">' + (w.lang === 'tm' ? 'Напиши термин' : 'Напиши по-' + (LANGS[w.lang] || LANGS.en)[3]) + '</div>' + big(w.tr)
        + '<form id="tf" class="box"><input id="ti" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="' + (w.lang === 'tm' ? 'термин' : 'слово') + '"></form>'
        + '<div class="msg" id="tm"></div><button class="go" id="tgo">Проверить</button>';
      var inp = $('ti'), checked = false; setTimeout(function () { inp.focus(); }, 60);
      var check = function (e) {
        if (e) e.preventDefault();
        if (checked) return go();
        if (!inp.value.trim()) return;
        checked = true;
        var ok = close(nrm(inp.value), nrm(w.w));
        $('tm').className = 'msg ' + (ok ? 'good' : 'bad');
        $('tm').innerHTML = ok ? (nrm(inp.value) === nrm(w.w) ? 'Верно!' : 'Верно, но пишется: <b>' + esc(w.w) + '</b>') : 'Правильно: <b>' + esc(w.w) + '</b>';
        $('tgo').textContent = 'Дальше'; answer(w, ok); speak(w.w, w.lang);
      };
      $('tf').addEventListener('submit', check); $('tgo').addEventListener('click', check);
    } else { // build: буквы слова; клетки — всегда в одну строку (размер подгоняется под длину)
      var letters = Array.from(w.w), need = 0, missed = false;
      st.innerHTML = '<div class="task">' + (w.lang === 'tm' ? 'Собери термин' : 'Собери слово') + '</div>' + big(w.tr) + '<div class="slots" id="sl"></div>'
        + '<div class="tiles" id="tl">' + shuffle(letters.filter(function (c) { return c !== ' '; }))
          .map(function (c) { return '<button class="tile">' + esc(c.toLowerCase()) + '</button>'; }).join('') + '</div>';
      var avail = Math.min(st.clientWidth || 340, 440), n = letters.length;
      var size = Math.max(14, Math.min(36, Math.floor((avail - (n - 1) * 4) / n)));
      $('sl').innerHTML = letters.map(function (c) {
        return '<span class="slot" style="width:' + (c === ' ' ? Math.round(size * 0.45) : size) + 'px;height:' + Math.round(size * 1.25) + 'px;font-size:' + Math.round(size * 0.7) + 'px;' + (c === ' ' ? 'border-color:transparent' : '') + '"></span>';
      }).join('');
      var slots = st.querySelectorAll('.slot');
      var skip = function () { while (need < letters.length && letters[need] === ' ') need++; };
      skip();
      [].forEach.call(st.querySelectorAll('.tile'), function (b) {
        b.addEventListener('click', function () {
          if (b.textContent === letters[need].toLowerCase()) {
            slots[need].textContent = letters[need]; slots[need].classList.add('f'); b.classList.add('used'); need++; skip(); tap();
            if (need >= letters.length) { answer(w, !missed); speak(w.w, w.lang); setTimeout(go, 700); }
          } else {
            missed = true; $('tl').classList.remove('shake'); void $('tl').offsetWidth; $('tl').classList.add('shake'); hap('error');
          }
        });
      });
    }
  }
  function finish() {
    $('progBar').style.width = '100%';
    var p = ses.list.length ? ses.good / ses.list.length : 0;
    var newDay = !ses.hadToday; // первое занятие сегодня — серия выросла
    var sN = stat.streak || 1;
    $('resCard').innerHTML = (newDay ? '<div class="ignite">' + flame(true, true) + '</div>'
      + '<span class="flip"><i>' + (sN - 1) + '</i><i>' + sN + '</i></span><span style="font-weight:800">' + dayWord(sN) + ' подряд!</span>' : '')
      + '<span class="hint">Занятие окончено</span><b style="font-size:' + (newDay ? 36 : 56) + 'px">' + ses.good + '/' + ses.list.length + '</b>'
      + '<span>' + (p >= 0.9 ? 'Отлично!' : p >= 0.6 ? 'Хорошо, ошибки повторим завтра' : 'Ничего, слова с ошибками будут завтра снова') + '</span>';
    show('done'); if (newDay) hap('success');
  }
  $('stop').addEventListener('click', function () { home(); });
  $('again').addEventListener('click', function () { start(ses ? ses.mode : 'mix'); });
  $('toHome').addEventListener('click', home);
  load();
})();`;
