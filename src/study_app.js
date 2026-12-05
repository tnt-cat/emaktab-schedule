// Мини-приложение «Учёба» (Telegram Mini App, адрес /study): работа с ИИ в одном окне.
// Владелец, 04.12: «одно окно, где можешь выбрать тесты перед СОР/СОЧ, конспекты посмотреть, с ИИ поработать —
// создать конспект, создать презентацию». Вкладки: ИИ · Конспекты · Презентации · Тесты.
// Данные и запросы к ИИ — на стороне бота (src/study.js). Значки — свои рисунки (SVG), без эмодзи.
// Окна входа и PIN (вход в eMaktab, /pult) — отдельные (src/app.js), это окно их не трогает.
import { THEME_CSS, TOGGLE_SVG, SEC_HEADERS } from './app.js';
import { THINK_HTML, STYLE_JS, styleize } from './styles.js';

// фото конспектов показываются через blob: — разрешаем их в окне «Учёба»
// картинки слайдов — из хранилища Википедии
export const STUDY_HEADERS = { ...SEC_HEADERS, 'Content-Security-Policy': SEC_HEADERS['Content-Security-Policy'].replace("img-src 'self' data:", "img-src 'self' data: blob: https://upload.wikimedia.org") };

// ИИ думает — анимация по стилю окна (styles.js: искра, точки, кольцо, шар, курсор…).
// Владелец, 05.12: «карандаш ужасно выглядит… посмотри анимации ИИ-чатов», «изменение цвета означает изменение анимаций».
const THINK = THINK_HTML;
const I = {
  ai: '<svg viewBox="0 0 32 32"><path class="sb" d="M14 4l2.4 6.6L23 13l-6.6 2.4L14 22l-2.4-6.6L5 13l6.6-2.4z" stroke-linejoin="round"/><path class="sb" d="M24 18l1.2 3.3 3.3 1.2-3.3 1.2L24 27l-1.2-3.3-3.3-1.2 3.3-1.2z" opacity=".6" stroke-linejoin="round"/></svg>',
  note: '<svg viewBox="0 0 32 32"><rect class="sb" x="6" y="3" width="20" height="26" rx="4"/><path class="sd" d="M11 10h10M11 15h10M11 20h6" stroke-width="2.4" stroke-linecap="round"/></svg>',
  pres: '<svg viewBox="0 0 32 32"><rect class="sb" x="3" y="5" width="26" height="17" rx="3"/><path class="sl" d="M16 22v5M11 28h10" stroke-width="2.4" stroke-linecap="round"/><path class="sd" d="M8 17l5-5 4 3 6-6" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  quiz: '<svg viewBox="0 0 32 32"><rect class="sb" x="4" y="4" width="24" height="24" rx="6"/><path class="sd" d="M9.5 16.5l4 4 9-9" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  terms: '<svg viewBox="0 0 32 32"><rect class="sb" x="9" y="4" width="17" height="22" rx="4" opacity=".4"/><rect class="sb" x="5" y="7" width="17" height="22" rx="4"/><text class="st" x="13.5" y="22" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="12">Аа</text></svg>',
  photo: '<svg viewBox="0 0 32 32"><path class="sb" d="M4 11a3 3 0 0 1 3-3h3l2-3h8l2 3h3a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" stroke-linejoin="round"/><circle class="sd" cx="16" cy="17" r="5.5" stroke-width="2.6"/></svg>',
  exam: '<svg viewBox="0 0 32 32"><rect class="sb" x="5" y="6" width="22" height="22" rx="4"/><path class="sd" d="M5 12h22" stroke-width="2"/><path class="sl" d="M11 3v6M21 3v6" stroke-width="2.6" stroke-linecap="round"/><path class="sd" d="M11 20l3 3 7-7" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-3-6z" fill="currentColor"/></svg>',
  read: '<svg viewBox="0 0 24 24"><path d="M4 5h11M4 9h16M4 13h16M4 17h9" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  sum: '<svg viewBox="0 0 24 24"><path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="currentColor"/></svg>',
  compose: '<svg viewBox="0 0 24 24"><path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M17.6 3.4a2 2 0 0 1 2.9 2.9L12 14.8l-3.6.8.8-3.6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.6 7.6 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.6-1.5l2.4 1 2-3.4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="var(--good)"/><path d="M7.5 12.5l3 3 6-6" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// Нижние вкладки — общие для «Учёбы» и «Слов» (владелец, 05.12: «слова туда просил добавить» — одно окно).
// «Слова» — своя страница /words: переход между ними — без истории (location.replace), с плавной сменой.
const TAB_IC = {
  words: '<svg viewBox="0 0 32 32"><rect class="sb" x="9" y="4" width="17" height="22" rx="4" opacity=".4"/><rect class="sb" x="5" y="7" width="17" height="22" rx="4"/><text class="st" x="13.5" y="22" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="12">Аа</text></svg>',
};
export const TABS_CSS = `  .tabs { position: fixed; left: 0; right: 0; bottom: 0; display: flex; justify-content: center; background: var(--card); border-top: 1px solid var(--line); padding: 6px 4px calc(6px + env(safe-area-inset-bottom)); z-index: 5; }
  .tabs div { display: flex; width: 100%; max-width: 480px; }
  .tab { flex: 1; min-width: 0; border: 0; background: none; color: var(--muted); font: 600 10.5px system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 4px 0; cursor: pointer; white-space: nowrap; }
  .tab svg { width: 26px; height: 26px; opacity: .75; }
  .tab.on svg { opacity: 1; }
  @view-transition { navigation: auto; }
`;
export const tabsHtml = (on) => '<nav class="tabs' + (on === 'words' ? '' : ' hide') + '" id="tabs"><div>'
  + [['home', I.ai, 'ИИ'], ['words', TAB_IC.words, 'Слова'], ['notes', I.note, 'Конспекты'], ['press', I.pres, 'Презентации'], ['tests', I.quiz, 'Тесты']]
    .map(([k, ic, t]) => `<button class="tab${k === on ? ' on' : ''}" data-tab="${k}">${ic}${t}</button>`).join('') + '</div></nav>';
// переход на вкладку другой страницы (из «Слов» в «Учёбу» и обратно)
export const TABS_GO = "function goTab(k){ if (k === 'words') location.replace('/words'); else location.replace('/study' + (k === 'home' ? '' : '?tab=' + k)); }";

export const STUDY_HTML = styleize(`<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="referrer" content="no-referrer">
<title>Учёба</title>
<script src="/theme.js?v=__V__"></script>
<script src="https://telegram.org/js/telegram-web-app.js" defer></script>
<style>
${THEME_CSS}
  .screen { gap: 14px; padding-bottom: 96px; }
  button, input, textarea { font-family: inherit; }
  svg { display: block; }
  .t-light .card, .t-light .act, .t-light .row { box-shadow: 0 1px 3px rgba(20,32,58,.1); }
  .bar { display: flex; align-items: center; gap: 12px; min-height: 44px; }
  .bar h1 { font-size: 22px; margin: 0; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ib { width: 40px; height: 40px; border: 0; border-radius: 20px; background: var(--card); color: var(--text); cursor: pointer; display: flex; align-items: center; justify-content: center; flex: none; }
  .ib svg { width: 22px; height: 22px; }
  .card { background: var(--card); border-radius: 20px; padding: 16px; }
  .card h3 { margin: 0 0 10px; font-size: 15px; display: flex; justify-content: space-between; align-items: center; }
  .card h3 small { color: var(--muted); font-weight: 500; font-size: 12px; }
  .lim { display: flex; gap: 8px; }
  .pill { flex: 1; border: 2px solid transparent; border-radius: 14px; background: var(--soft); color: var(--text); padding: 8px 10px; text-align: left; cursor: pointer; font: 600 13px system-ui, sans-serif; }
  .pill b { display: block; font-size: 20px; } .pill.on { border-color: var(--accent); } .pill.ro { cursor: default; }
  .pill small { color: var(--muted); font-weight: 500; }
  .acts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .act { border: 0; border-radius: 16px; background: var(--card); color: var(--text); padding: 14px 12px; text-align: left; cursor: pointer; font: 700 15px system-ui, sans-serif; display: flex; gap: 10px; align-items: center; transition: transform .1s; }
  .act:active, .row:active, .opt:active, .go:active { transform: scale(.97); }
  .act .ico { width: 42px; height: 42px; border-radius: 12px; background: var(--soft); display: flex; align-items: center; justify-content: center; flex: none; }
  .act .ico svg { width: 28px; height: 28px; }
  .act small { display: block; font-weight: 400; font-size: 12px; color: var(--muted); }
  .act.wide { grid-column: 1 / -1; }
  .list { display: flex; flex-direction: column; gap: 8px; }
  .row { display: flex; align-items: center; gap: 12px; background: var(--card); border: 0; border-radius: 16px; padding: 12px 14px; color: var(--text); text-align: left; cursor: pointer; width: 100%; font: 15px system-ui, sans-serif; transition: transform .1s; }
  .row .ico { width: 36px; height: 36px; flex: none; } .row .ico svg { width: 36px; height: 36px; }
  .row div { flex: 1; min-width: 0; } .row b { display: block; overflow-wrap: anywhere; } .row span { font-size: 13px; color: var(--muted); }
  .row em { font-style: normal; font-weight: 800; font-size: 14px; color: var(--good); white-space: nowrap; }
  .row .chev { width: 18px; height: 18px; color: var(--muted); flex: none; }
  .ex { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line); }
  .ex:last-child { border-bottom: 0; }
  /* метка контрольной: мягкая заливка + цветной текст, у всех одна ширина (владелец, 05.12: в дневной теме «выглядят ужасно») */
  .ex .k { font: 800 11px system-ui, sans-serif; border-radius: 8px; padding: 5px 0; width: 50px; text-align: center; flex: none; letter-spacing: .02em; }
  .t-dark .ex .k { background: rgba(218,170,63,.16); color: #daaa3f; } .t-dark .ex .k.soch { background: rgba(244,112,103,.16); color: #f47067; } .t-dark .ex .k.kr { background: rgba(176,131,240,.16); color: #b083f0; }
  .t-light .ex .k { background: #fff4d6; color: #8a5a00; } .t-light .ex .k.soch { background: #ffe3e1; color: #c62828; } .t-light .ex .k.kr { background: #efe7ff; color: #6a3fc0; }
  .ex div { flex: 1; min-width: 0; } .ex b { display: block; font-size: 15px; } .ex span { font-size: 12px; color: var(--muted); display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sm { border: 0; border-radius: 10px; padding: 8px 12px; font: 700 13px system-ui, sans-serif; background: var(--accent); color: #fff; cursor: pointer; white-space: nowrap; flex: none; }
  .sm.alt { background: var(--soft); color: var(--text); }
  .empty { color: var(--muted); font-size: 14px; text-align: center; padding: 18px 8px; }
  .go { height: 54px; border: 0; border-radius: 14px; background: var(--accent); color: #fff; font: 700 17px system-ui, sans-serif; cursor: pointer; width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; transition: transform .1s; }
  .go svg { width: 20px; height: 20px; } .go:disabled { opacity: .5; }
  .ghost { height: 48px; border: 2px solid var(--line); border-radius: 14px; background: transparent; color: var(--text); font: 600 15px system-ui, sans-serif; cursor: pointer; width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px; }
  .ghost svg { width: 18px; height: 18px; } .ghost.bad { color: var(--bad); border-color: transparent; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .fld label { display: block; font-size: 13px; color: var(--muted); font-weight: 600; margin: 0 0 6px; }
  .box { display: flex; align-items: center; min-height: 54px; border: 2px solid var(--line); border-radius: 14px; background: var(--field); padding: 0 14px; transition: border-color .15s; }
  .box:focus-within { border-color: var(--accent); }
  .box input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--text); font: 600 17px system-ui, sans-serif; outline: none; }
  .box input::placeholder { color: var(--muted); opacity: .75; font-weight: 500; }
  .hint { font-size: 13px; color: var(--muted); }
  .msg { font-size: 14px; min-height: 20px; text-align: center; color: var(--warn); }
  .msg.bad { color: var(--bad); } .msg.good { color: var(--good); }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { border: 2px solid var(--line); border-radius: 12px; background: transparent; color: var(--text); padding: 8px 14px; font: 700 15px system-ui, sans-serif; cursor: pointer; }
  .chip.on { border-color: var(--accent); background: var(--accent); color: #fff; }
  /* нижние вкладки */
${TABS_CSS}  /* ожидание ИИ */
  .wait { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; z-index: 20; padding: 30px; }
  .wait .card { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; max-width: 320px; animation: pop .3s; }
  .typing.big { padding: 4px 0; } .typing.big .th { font-size: 60px; }
  @keyframes spin { 50% { transform: rotate(180deg) scale(1.12); } 100% { transform: rotate(360deg); } }
  @keyframes pop { 0% { transform: scale(.85); opacity: 0; } 70% { transform: scale(1.04); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
  @keyframes shake { 20%,60% { transform: translateX(-8px); } 40%,80% { transform: translateX(8px); } }
  .screen > * { animation: rise .25s ease both; }
  /* вкладка «Тесты»: итоги, работа над ошибками, что повторить */
  .stats3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .st3 { background: var(--card); border-radius: 16px; padding: 12px 10px; text-align: center; }
  .st3 b { display: block; font-size: 24px; line-height: 1.1; } .st3 span { font-size: 12px; color: var(--muted); }
  .st3.warn b { color: var(--bad); }
  .go.fix { background: linear-gradient(135deg, var(--bad), var(--warn)); height: auto; min-height: 58px; padding: 8px 16px; text-align: left; justify-content: flex-start; gap: 12px; line-height: 1.25; }
  .go.fix svg { width: 28px; height: 28px; flex: none; }
  .go.fix small { font-weight: 500; opacity: .85; font-size: 13px; }
  .grp { margin: 6px 2px 8px; font: 700 13px system-ui, sans-serif; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; display: flex; justify-content: space-between; }
  .qrow { display: block; width: 100%; text-align: left; background: var(--card); border: 0; border-radius: 16px; padding: 12px 14px; color: var(--text); cursor: pointer; margin-bottom: 8px; font: 15px system-ui, sans-serif; transition: transform .1s; }
  .qrow:active { transform: scale(.98); }
  .qrow .t { display: flex; align-items: center; gap: 8px; } .qrow .t b { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .qrow .pc { font-weight: 800; font-size: 15px; } .qrow .sub { font-size: 12px; color: var(--muted); margin-top: 3px; }
  .pbar { height: 8px; border-radius: 4px; background: var(--line); margin-top: 8px; overflow: hidden; }
  .pbar i { display: block; height: 100%; border-radius: 4px; transition: width .6s ease; }
  .chipx { font: 800 10.5px system-ui, sans-serif; padding: 3px 7px; border-radius: 7px; background: var(--soft); color: var(--muted); white-space: nowrap; }
  /* контрольные: видно 5, остальные — листать внутри карточки */
  .soonList { position: relative; overflow-y: auto; overscroll-behavior: contain; }
  .soonList.fade { -webkit-mask-image: linear-gradient(to bottom, #000 82%, transparent); mask-image: linear-gradient(to bottom, #000 82%, transparent); }
  .more { display: flex; align-items: center; justify-content: center; gap: 4px; width: 100%; border: 0; background: none; color: var(--muted); font: 600 13px system-ui, sans-serif; padding: 8px 0 0; cursor: pointer; }
  .more svg { width: 16px; height: 16px; }
  /* шестерёнка: вид вкладки ИИ */
  .sheet { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 25; display: flex; align-items: flex-end; justify-content: center; }
  .sheet .card { width: 100%; max-width: 480px; border-radius: 22px 22px 0 0; padding: 18px 16px calc(18px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 10px; animation: up .25s ease; }
  @keyframes up { from { transform: translateY(40px); opacity: 0; } to { transform: none; opacity: 1; } }
  .sheet h3 { margin: 0 0 4px; font-size: 17px; }
  .opt2 { display: flex; gap: 12px; align-items: flex-start; text-align: left; border: 2px solid var(--line); border-radius: 16px; background: transparent; color: var(--text); padding: 12px 14px; cursor: pointer; font: 15px system-ui, sans-serif; }
  .opt2.on { border-color: var(--accent); } .opt2.sty svg { width: 22px; height: 22px; flex: none; color: var(--accent); }
  .opt2 i { width: 22px; height: 22px; border-radius: 11px; border: 2px solid var(--line); flex: none; margin-top: 1px; }
  .opt2.on i { border: 7px solid var(--accent); }
  .opt2 b { display: block; margin-bottom: 2px; } .opt2 span { font-size: 13px; color: var(--muted); }
  /* выбор модели в чате */
  .ttl { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
  .ttl h1 { font-size: 19px; }
  .msel { border: 0; background: none; color: var(--muted); font: 600 13px system-ui, sans-serif; padding: 2px 0; display: flex; align-items: center; gap: 3px; cursor: pointer; }
  .msel svg { width: 14px; height: 14px; }
  .mmenu { position: fixed; top: 64px; left: 64px; z-index: 26; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 6px; min-width: 230px; box-shadow: 0 10px 30px rgba(0,0,0,.3); animation: pop .2s; }
  .mmenu button { display: flex; gap: 10px; align-items: center; width: 100%; border: 0; background: none; color: var(--text); text-align: left; padding: 10px; border-radius: 10px; cursor: pointer; font: 15px system-ui, sans-serif; }
  .mmenu button.on { background: var(--soft); }
  .mmenu b { display: block; } .mmenu span { font-size: 12px; color: var(--muted); } .mmenu em { margin-left: auto; font-style: normal; font-weight: 800; }
  /* чат с ИИ */
  #chat { padding-bottom: 0; min-height: 100%; }
  .msgs { display: flex; flex-direction: column; gap: 10px; flex: 1; padding-bottom: 90px; }
  .bub { max-width: 88%; padding: 10px 14px; border-radius: 18px; font-size: 15px; line-height: 1.45; overflow-wrap: anywhere; animation: rise .25s; }
  .bub.u { align-self: flex-end; background: var(--accent); color: #fff; border-bottom-right-radius: 6px; white-space: pre-wrap; }
  .bub.a { align-self: flex-start; background: var(--card); border-bottom-left-radius: 6px; }
  .bub.a h4 { margin: 8px 0 4px; font-size: 15px; } .bub.a p { margin: 4px 0; } .bub.a ul { margin: 4px 0; padding-left: 18px; }
  .bub small { display: block; margin-top: 6px; color: var(--muted); font-size: 11px; }
  .bub.a .bk { display: block; color: var(--muted); font-size: 12px; font-style: italic; margin-bottom: 4px; }
  .bub.err { background: transparent; border: 2px dashed var(--line); color: var(--bad); }
  /* ИИ думает: искра поворачивается и «дышит», вокруг ходит маленькая, надпись с бегущим бликом */
  .typing { display: flex; align-items: center; gap: 10px; padding: 10px 14px; }
  .typing .th { font-size: 28px; }
  .shim { font-size: 14px; font-weight: 600; white-space: nowrap; background: linear-gradient(90deg, var(--muted) 0 35%, var(--text) 50%, var(--muted) 65% 100%);
    background-size: 250% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; animation: shim 1.9s linear infinite; }
  @keyframes shim { 0% { background-position: 100% 0; } 100% { background-position: -150% 0; } }
  @media (prefers-reduced-motion: reduce) { .shim { animation-duration: 6s !important; } }
  .hello { text-align: center; color: var(--muted); font-size: 14px; padding: 24px 10px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .hello svg { width: 54px; height: 54px; }
  .hello .chips { justify-content: center; }
  .chip.q { font-weight: 600; font-size: 14px; padding: 7px 12px; }
  /* работы ИИ в фоне — полоска над вкладками, можно уйти на любую вкладку */
  .jobs { position: fixed; left: 0; right: 0; bottom: var(--trayB, 76px); z-index: 7; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 0 10px; pointer-events: none; }
  .job { pointer-events: auto; width: 100%; max-width: 460px; display: flex; align-items: center; gap: 10px; background: var(--card); border: 1px solid var(--line); border-radius: 16px;
    padding: 8px 10px 8px 12px; box-shadow: 0 6px 22px rgba(0,0,0,.22); animation: rise .25s; }
  .job .th { font-size: 24px; margin: 0 1px; }
  .job > div { flex: 1; min-width: 0; } .job b { display: block; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .job small { display: block; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .job .shim { font-size: 12px; font-weight: 500; }
  .job.err small { color: var(--bad); white-space: normal; }
  .job .jo { border: 0; border-radius: 12px; background: var(--accent); color: #fff; font: 700 13px system-ui, sans-serif; padding: 8px 12px; cursor: pointer; flex: none; }
  .job .jx { border: 0; background: none; color: var(--muted); width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex: none; }
  .job .jx svg, .job .ji svg { width: 18px; height: 18px; } .job .ji { flex: none; display: flex; } .job .ji svg { width: 24px; height: 24px; }
  .step { display: flex; align-items: center; gap: 10px; }
  .step button { width: 46px; height: 46px; border-radius: 14px; border: 2px solid var(--line); background: transparent; color: var(--text); font: 700 22px system-ui, sans-serif; cursor: pointer; }
  .step input { width: 74px; height: 46px; text-align: center; border: 2px solid var(--line); border-radius: 14px; background: var(--field); color: var(--text); font: 800 20px system-ui, sans-serif; outline: none; -moz-appearance: textfield; }
  .step input::-webkit-inner-spin-button { -webkit-appearance: none; }
  .lens { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .len { border: 2px solid var(--line); border-radius: 14px; background: transparent; color: var(--text); padding: 10px 6px; text-align: center; cursor: pointer; font: 700 15px system-ui, sans-serif; }
  .len small { display: block; font-weight: 500; font-size: 11px; color: var(--muted); margin-top: 2px; }
  .len.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .srcs { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; color: var(--muted); align-items: center; }
  .srcs button { border: 1px solid var(--line); border-radius: 10px; background: transparent; color: var(--accent); font: 600 12px system-ui, sans-serif; padding: 3px 8px; cursor: pointer; }
  .slide .simg { display: block; width: 100%; max-height: 170px; object-fit: cover; border-radius: 8px; margin: 0 0 3%; background: #eef1f4; }
  .slide .scap { font-size: 9px; color: #6e7781; margin-top: 2%; }
  .composer { position: fixed; left: 0; right: 0; bottom: 0; background: var(--bg); padding: 8px 12px calc(10px + env(safe-area-inset-bottom)); z-index: 6; }
  .composer form { display: flex; gap: 8px; align-items: flex-end; max-width: 480px; margin: 0 auto; }
  .composer textarea { flex: 1; min-height: 46px; max-height: 140px; resize: none; border: 2px solid var(--line); border-radius: 23px; background: var(--field); color: var(--text); font: 16px/1.35 system-ui, sans-serif; padding: 11px 16px; outline: none; }
  .composer textarea:focus { border-color: var(--accent); }
  .composer button { width: 46px; height: 46px; border-radius: 23px; border: 0; background: var(--accent); color: #fff; flex: none; display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .composer button svg { width: 20px; height: 20px; } .composer button:disabled { opacity: .5; }
  .act.chat { width: 100%; background: var(--accent); color: var(--acct); } .act.chat small { color: color-mix(in srgb, var(--acct) 80%, transparent); }
  .act.chat .ico { background: color-mix(in srgb, var(--acct) 18%, transparent); } .act.chat .ico .sb { fill: var(--acct); stroke: none; }
  /* выбор стиля окна: у каждой плитки свой стиль (атрибуты как у body) */
  .stg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .stp { border: 0; padding: 0; background: none; color: var(--text); text-align: left; cursor: pointer; display: flex; flex-direction: column; gap: 6px; font: 600 13px system-ui, sans-serif; }
  .stp > b { display: flex; align-items: center; gap: 6px; font-size: 13px; }
  .stp > b svg { width: 18px; height: 18px; flex: none; }
  .stv { position: relative; overflow: hidden; isolation: isolate; height: 176px; border-radius: 18px; padding: 10px; display: flex; flex-direction: column; gap: 7px;
    background: var(--bgimg, none), var(--bg); color: var(--text); font-family: var(--font); outline: 2px solid var(--line); outline-offset: -2px; }
  .stp.on .stv { outline: 3px solid var(--good); outline-offset: 0; }
  .stv::before { content: ''; position: absolute; inset: var(--deco-in, 0); z-index: -1; background: var(--deco, none); animation: var(--deco-an, none); filter: var(--deco-f, none); }
  .stv::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: var(--crt, none); }
  .stc { background: var(--card); border-radius: 12px; padding: 7px; display: flex; gap: 7px; align-items: center; }
  .stc svg { width: 22px; height: 22px; flex: none; } .stc i { display: block; height: 6px; border-radius: 3px; background: var(--muted); opacity: .5; margin: 3px 0; }
  .stc span { flex: 1; } .stc i + i { width: 60%; }
  .stb { background: var(--accent); color: var(--acct); border-radius: 10px; padding: 6px 9px; font: 700 12px var(--font); }
  .str { display: flex; align-items: center; gap: 7px; } .str .th { font-size: 20px; } .str .shim { font-size: 11px; }
  .stt { margin: auto -10px -10px; display: flex; padding: 5px 4px 6px; background: var(--tabbg, var(--card)); border-top: 1px solid var(--line); }
  .stt .tab { font-size: 8.5px; gap: 2px; padding: 2px 0; cursor: inherit; } .stt .tab svg { width: 17px; height: 17px; }
  .sh { margin: 6px 0 0; font-size: 17px; }
  /* конспект */
  .meta { font-size: 13px; color: var(--muted); }
  .doc { font-size: 16px; line-height: 1.55; overflow-wrap: anywhere; }
  .doc h4 { margin: 14px 0 6px; font-size: 17px; } .doc h4:first-child { margin-top: 0; }
  .doc p { margin: 6px 0; } .doc ul { margin: 6px 0; padding-left: 20px; } .doc li { margin: 3px 0; }
  .thumbs { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
  .thumb { width: 84px; height: 110px; border-radius: 12px; background: var(--soft); flex: none; border: 0; padding: 0; cursor: pointer; overflow: hidden; display: flex; align-items: center; justify-content: center; color: var(--muted); }
  .thumb img { width: 100%; height: 100%; object-fit: cover; } .thumb svg { width: 26px; height: 26px; }
  .tools { display: flex; gap: 8px; flex-wrap: wrap; }
  .tool { border: 0; border-radius: 12px; background: var(--soft); color: var(--text); padding: 9px 12px; font: 700 14px system-ui, sans-serif; cursor: pointer; display: flex; align-items: center; gap: 6px; }
  .tool svg { width: 18px; height: 18px; } .tool.main { background: var(--accent); color: #fff; }
  .viewer { position: fixed; inset: 0; background: #000; z-index: 30; display: flex; align-items: center; justify-content: center; overflow: auto; }
  .viewer img { max-width: 100%; max-height: 100%; } .viewer .ib { position: fixed; top: 14px; right: 14px; }
  /* слайды */
  .deck { position: relative; touch-action: pan-y; }
  .slide { aspect-ratio: 16 / 9; border-radius: 14px; overflow: hidden; position: relative; background: #fff; color: #1f2328; box-shadow: 0 4px 18px rgba(0,0,0,.25); }
  .slide.title { background: #22272e; color: #fff; display: flex; flex-direction: column; justify-content: center; padding: 6% 7%; }
  .slide.title::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3.3%; background: #2f81f7; }
  .slide.title i { display: block; width: 12%; height: 1.2%; min-height: 3px; background: #57ab5a; margin-bottom: 4%; }
  .slide.title b { font-size: clamp(17px, 6vw, 30px); line-height: 1.15; } .slide.title span { margin-top: 4%; font-size: clamp(10px, 2.6vw, 13px); color: #adbac7; }
  .slide.body { padding: 5% 7% 4% 8%; display: flex; flex-direction: column; aspect-ratio: auto; min-height: calc((min(100vw, 480px) - 32px) * .5625); padding-bottom: 28px; }
  .slide.body::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 1.3%; background: #2f81f7; }
  .slide.body b { font-size: clamp(13px, 4.2vw, 21px); line-height: 1.15; } .slide.body i { display: block; width: 8%; height: 3px; background: #57ab5a; margin: 2.5% 0 3%; }
  .slide.body ul { margin: 0; padding-left: 1.1em; font-size: clamp(12px, 3.5vw, 15px); line-height: 1.35; }
  .slide.body li { margin: 0 0 4px; }
  .slide.body li::marker { color: #2f81f7; } .slide .no { position: absolute; right: 3%; bottom: 3%; font-size: 10px; color: #6e7781; }
  .dnav { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .dnav span { font-weight: 700; color: var(--muted); font-size: 14px; }
  .dots { display: flex; gap: 5px; justify-content: center; flex-wrap: wrap; } .dots u { width: 7px; height: 7px; border-radius: 4px; background: var(--line); } .dots u.on { background: var(--accent); width: 18px; }
  .say { font-size: 15px; } .say small { display: block; color: var(--muted); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; }
  /* тест */
  .prog { flex: 1; height: 10px; border-radius: 5px; background: var(--line); overflow: hidden; }
  .prog div { height: 100%; background: var(--good); width: 0; transition: width .4s; border-radius: 5px; }
  .q { font-size: 19px; font-weight: 700; line-height: 1.35; }
  .opts { display: flex; flex-direction: column; gap: 10px; }
  .opt { min-height: 54px; border: 2px solid var(--line); border-radius: 14px; background: var(--card); color: var(--text); font: 600 16px system-ui, sans-serif; cursor: pointer; padding: 10px 14px; text-align: left; transition: transform .1s, background .15s; }
  .opt.right { background: var(--good); border-color: var(--good); color: #fff; animation: pop .35s; }
  .opt.wrong { background: var(--bad); border-color: var(--bad); color: #fff; animation: shake .4s; }
  .why { background: var(--soft); border-radius: 14px; padding: 12px 14px; font-size: 15px; animation: rise .3s; }
  .res { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 6px; }
  .res b { font-size: 60px; line-height: 1; } .res .ring { width: 140px; height: 140px; }
  .miss { border-left: 4px solid var(--bad); padding: 8px 12px; margin: 8px 0; background: var(--soft); border-radius: 0 12px 12px 0; font-size: 14px; }
  .miss b { display: block; margin-bottom: 4px; } .miss span { color: var(--good); font-weight: 700; }
  /* термины */
  .tm { display: flex; gap: 10px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid var(--line); cursor: pointer; }
  .tm:last-child { border-bottom: 0; }
  .tm input { width: 22px; height: 22px; margin: 2px 0 0; accent-color: var(--good); flex: none; }
  .tm b { display: block; } .tm span { font-size: 14px; color: var(--muted); }
</style>
</head>
<body>
<div id="home" class="screen hide">
  <div class="bar"><h1>Учёба</h1><button class="ib" id="gear" type="button" aria-label="Вид вкладки">${I.gear}</button><button class="tt ib" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <div class="card" id="limCard"><h3>Режим ИИ <small>новые — в 05:00</small></h3><div class="lim" id="lim"></div></div>
  <button class="act chat" data-act="chat"><span class="ico">${I.ai}</span><span>Чат с ИИ<small>помнит 6 последних вопросов</small></span></button>
  <div class="acts" id="acts"></div>
  <div class="card hide" id="soonCard"><h3>Ближайшие контрольные <small id="soonN"></small></h3><div class="soonList" id="soon"></div><button class="more hide" id="soonMore" data-more="soon"></button></div>
</div>
<div id="notes" class="screen hide">
  <div class="bar"><h1>Конспекты</h1><button class="tt ib" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <div class="two"><button class="ghost" data-make="note">${I.plus}От ИИ</button><button class="ghost" data-photo="1">${I.plus}Фото тетради</button></div>
  <div class="list" id="noteList"></div>
</div>
<div id="press" class="screen hide">
  <div class="bar"><h1>Презентации</h1><button class="tt ib" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <button class="ghost" data-make="pres">${I.plus}Новая презентация</button>
  <div class="list" id="presList"></div>
</div>
<div id="tests" class="screen hide">
  <div class="bar"><h1>Тесты</h1><button class="tt ib" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <div class="stats3" id="tStats"></div>
  <button class="go fix hide" id="tFix"></button>
  <button class="ghost" data-make="quiz">${I.plus}Новый тест по теме</button>
  <div id="quizList"></div>
</div>
<div id="chat" class="screen hide">
  <div class="bar"><button class="ib" id="chBack" aria-label="Назад">${I.back}</button><div class="ttl"><h1>Чат с ИИ</h1><button class="msel" id="mSel" type="button"></button></div><button class="ib" id="chNew" aria-label="Новый чат">${I.compose}</button><button class="tt ib" type="button" aria-label="Сменить тему">TOGGLE</button></div>
  <div class="msgs" id="msgs"></div>
  <div class="composer hide" id="composer"><form id="chForm"><textarea id="chIn" rows="1" maxlength="1500" placeholder="Спроси что-нибудь…"></textarea><button id="chGo" aria-label="Отправить">${I.send}</button></form></div>
</div>
<div id="make" class="screen hide">
  <div class="bar"><button class="ib" id="mkBack" aria-label="Назад">${I.back}</button><h1 id="mkTitle">Конспект</h1></div>
  <div class="card" id="mkFrom" style="display:none"></div>
  <form id="mkForm" style="display:flex;flex-direction:column;gap:14px">
    <div class="fld" id="mkTopicF"><label for="mkTopic" id="mkLbl">Тема или параграф</label><div class="box"><input id="mkTopic" autocomplete="off" maxlength="200"></div>
      <div class="hint" id="mkHint" style="margin-top:6px"></div></div>
    <div class="fld"><label for="mkSubj">Предмет <span style="font-weight:400">(можно пусто)</span></label><div class="box"><input id="mkSubj" autocomplete="off" maxlength="40" list="subjList"></div></div>
    <div class="fld hide" id="mkLen"><label>Какой конспект</label><div class="lens" id="lens"></div></div>
    <div class="fld hide" id="mkCnt"><label for="cntIn">Сколько слайдов</label><div class="step"><button type="button" data-d="-1" aria-label="Меньше">−</button>
      <input id="cntIn" type="number" inputmode="numeric" min="3" max="20" value="8"><button type="button" data-d="1" aria-label="Больше">+</button>
      <span class="hint">от 3 до 20<br>титульный — сам</span></div></div>
    <button class="go" id="mkGo" type="submit">${I.ai}<span id="mkGoT">Создать</span></button>
  </form>
  <div class="msg" id="mkMsg"></div>
  <div class="list hide" id="mkAsk"></div>
</div>
<div id="note" class="screen hide">
  <div class="bar"><button class="ib" id="ntBack" aria-label="Назад">${I.back}</button><h1 id="ntTitle"></h1></div>
  <div class="meta" id="ntMeta"></div>
  <div class="thumbs hide" id="ntThumbs"></div>
  <div class="tools" id="ntTools"></div>
  <div class="card hide" id="ntSum"></div>
  <div class="card doc" id="ntText"></div>
  <button class="ghost bad" id="ntDel">${I.del}Удалить конспект</button>
</div>
<div id="presv" class="screen hide">
  <div class="bar"><button class="ib" id="pvBack" aria-label="Назад">${I.back}</button><h1 id="pvTitle"></h1></div>
  <div class="deck" id="deck"></div>
  <div class="dnav"><button class="ib" id="pvPrev" aria-label="Назад">${I.back}</button><div class="dots" id="pvDots"></div><button class="ib" id="pvNext" aria-label="Дальше">${I.next}</button></div>
  <div class="card say hide" id="pvSay"></div>
  <button class="go" id="pvSend">${I.send}Прислать .pptx в чат</button>
  <div class="msg" id="pvMsg"></div>
  <button class="ghost bad" id="pvDel">${I.del}Удалить презентацию</button>
</div>
<div id="play" class="screen hide">
  <div class="bar"><button class="ib" id="qStop" aria-label="Закончить">${I.close}</button><div class="prog"><div id="qBar"></div></div><span class="hint" id="qTxt"></span></div>
  <div id="stage" style="display:flex;flex-direction:column;gap:16px"></div>
</div>
<div id="done" class="screen hide">
  <div class="card res" id="resCard"></div>
  <div class="card hide" id="resMiss"></div>
  <button class="go" id="qAgain">Пройти ещё раз</button>
  <button class="ghost" id="qHome">Готово</button>
</div>
<div id="terms" class="screen hide">
  <div class="bar"><button class="ib" id="tmBack" aria-label="Назад">${I.back}</button><h1>Термины</h1></div>
  <div class="meta" id="tmFrom"></div>
  <div class="card" id="tmList"></div>
  <div class="fld"><label for="tmSubj">Предмет</label><div class="box"><input id="tmSubj" autocomplete="off" maxlength="40" list="subjList"></div></div>
  <button class="go" id="tmGo">${I.plus}<span id="tmGoT">Добавить в «Слова»</span></button>
  <div class="msg" id="tmMsg"></div>
  <button class="ghost hide" id="tmOpen">Открыть «Слова» → Термины</button>
</div>
<div id="style" class="screen hide">
  <div class="bar"><button class="ib" id="stBack" aria-label="Назад">${I.back}</button><h1>Стиль окна</h1></div>
  <div class="hint">Днём и ночью — свой стиль, солнце/луна переключает между ними. Стиль общий для «ИИ» и «Слов».</div>
  <h2 class="sh">Днём</h2><div class="stg" id="stDay"></div>
  <h2 class="sh">Ночью</h2><div class="stg" id="stNight"></div>
</div>
<div id="out" class="screen hide"><div class="msg bad" id="outMsg" style="margin-top:40px"></div></div>
${tabsHtml('home')}
<div class="jobs" id="jobs"></div>
<div class="sheet hide" id="sheet"><div class="card" id="sheetBox"></div></div>
<div class="mmenu hide" id="mMenu"></div>
<div class="wait hide" id="wait"><div class="card"><div class="typing big">${THINK}</div><b id="waitT" class="shim" style="font-size:16px">ИИ думает…</b><span class="hint" id="waitS">обычно 10–40 секунд</span></div></div>
<div class="viewer hide" id="viewer"><img id="vImg" alt=""><button class="ib" id="vClose" aria-label="Закрыть">${I.close}</button></div>
<input type="file" id="file" accept="image/*" multiple class="hide">
<datalist id="subjList"></datalist>
<script src="/study.js?v=__V__" defer></script>
</body>
</html>`.replaceAll('TOGGLE', TOGGLE_SVG));

// Скрипт окна. Пишется без шаблонных строк JS (весь текст — String.raw), подставляется только набор значков.
const JS = String.raw`(function () {
  var I = __ICONS__, THINK = __THINK__;
  var tg = window.Telegram && window.Telegram.WebApp;
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  var saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  var dark = saved ? saved === 'dark' : !(tg && tg.colorScheme === 'light');
  __STYLE_JS__
  function paint() {
    document.documentElement.className = dark ? 't-dark' : 't-light';
    styApply(document.documentElement, styPick(dark)); // стиль окна: днём свой, ночью свой
    var bg = getComputedStyle(body).getPropertyValue('--bg').trim();
    try { if (tg && tg.setHeaderColor) { tg.setHeaderColor(bg); tg.setBackgroundColor(bg); } } catch (e) {}
  }
  paint();
  // смена темы/стиля кругом от кнопки (как в Telegram)
  function circle(el, flip) {
    var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return flip();
    var end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.startViewTransition(flip).ready.then(function () {
      document.documentElement.animate({ clipPath: ['circle(0px at ' + x + 'px ' + y + 'px)', 'circle(' + end + 'px at ' + x + 'px ' + y + 'px)'] },
        { duration: 600, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
    }).catch(function () {});
  }
  [].forEach.call(document.querySelectorAll('.tt'), function (b) {
    b.addEventListener('click', function (e) {
      circle(e.currentTarget, function () { dark = !dark; paint(); try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (er) {} if (cur === 'style') drawStyles(); });
    });
  });
  // ---- выбор стиля окна (шестерёнка → «Стиль окна», или из ⚙️ Настроек бота) ----
  var SI = { ai: I.ai, note: I.note, pres: I.pres, quiz: I.quiz };
  function drawStyles() {
    var sel = { d: 'std', n: 'std' };
    try { sel.d = localStorage.getItem('sday') || 'std'; sel.n = localStorage.getItem('snight') || 'std'; } catch (e) {}
    var tile = function (s, isDay) {
      var on = (isDay ? sel.d : sel.n) === s.id;
      return '<button class="stp' + (on ? ' on' : '') + '" type="button" data-pick="' + s.id + '" data-day="' + (isDay ? 1 : 0) + '">'
        + '<span class="stv ' + (isDay ? 't-light' : 't-dark') + '" data-sty="' + s.id + '" data-ico="' + s.ic + '">'
        + '<span class="stc">' + SI.note + '<span><i></i><i></i></span></span>'
        + '<span class="str"><span class="stb">Чат с ИИ</span></span>'
        + '<span class="str">' + THINK.replace('class="th"', 'class="th" data-k="' + s.k + '"') + '<span class="shim">Думаю…</span></span>'
        + '<span class="stt" data-tb="' + s.tb + '"><span class="tab on">' + SI.ai + 'ИИ</span><span class="tab">' + SI.note + 'Конспекты</span><span class="tab">' + SI.quiz + 'Тесты</span></span>'
        + '</span><b>' + (on ? I.check : '') + esc(s.name) + '</b></button>';
    };
    $('stDay').innerHTML = STY.filter(function (s) { return s.day !== false; }).map(function (s) { return tile(s, true); }).join('');
    $('stNight').innerHTML = STY.filter(function (s) { return s.day !== true; }).map(function (s) { return tile(s, false); }).join('');
  }
  function openStyles() { drawStyles(); show('style'); }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-pick]'); if (!b) return;
    var isDay = b.getAttribute('data-day') === '1', id = b.getAttribute('data-pick');
    tap();
    circle(b, function () {
      try { localStorage.setItem(isDay ? 'sday' : 'snight', id); localStorage.setItem('theme', isDay ? 'light' : 'dark'); } catch (er) {}
      dark = !isDay; paint(); drawStyles();
    });
  });
  var SCREENS = ['home', 'chat', 'notes', 'press', 'tests', 'make', 'note', 'presv', 'play', 'done', 'terms', 'style', 'out'];
  __TABS_GO__
  var TABS = { home: 1, notes: 1, press: 1, tests: 1 };
  var cur = 'home', tab = 'home';
  function show(id) {
    SCREENS.forEach(function (s) { $(s).classList.toggle('hide', s !== id); });
    cur = id; if (TABS[id]) tab = id;
    $('tabs').classList.toggle('hide', !TABS[id]);
    $('composer').classList.toggle('hide', id !== 'chat');
    document.documentElement.style.setProperty('--trayB', TABS[id] ? 'calc(74px + env(safe-area-inset-bottom))' : id === 'chat' ? 'calc(76px + env(safe-area-inset-bottom))' : 'calc(14px + env(safe-area-inset-bottom))');
    [].forEach.call(document.querySelectorAll('#tabs .tab'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    window.scrollTo(0, 0);
    if (D && id === 'home') setTimeout(function () { fitSoon('soon'); }, 0);
  }
  function fail(t) { show('out'); $('tabs').classList.add('hide'); $('outMsg').textContent = t; }
  if (!tg || !tg.initData) return fail('Это окно открывается только из Telegram — кнопкой «Учёба» в боте.');
  tg.ready(); tg.expand();
  var hap = function (k) { try { if (tg.HapticFeedback) tg.HapticFeedback.notificationOccurred(k); } catch (e) {} };
  var tap = function () { try { if (tg.HapticFeedback) tg.HapticFeedback.selectionChanged(); } catch (e) {} };
  var esc = function (t) { var d = document.createElement('div'); d.textContent = t == null ? '' : String(t); return d.innerHTML; };
  function api(data, done, m) {
    data.initData = tg.initData; data.m = m || 'study';
    fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), credentials: 'omit' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d && d.done && !d.ok) return fail(d.msg || 'Нет доступа.'); done(d || { ok: false }); })
      .catch(function () { done({ ok: false, msg: 'Нет связи с ботом. Попробуй ещё раз.' }); });
  }
  var waiting = false;
  function wait(on, t, s) {
    waiting = on; $('wait').classList.toggle('hide', !on);
    if (on) { $('waitT').textContent = t || 'ИИ думает…'; $('waitS').textContent = s || 'обычно 10–40 секунд'; }
  }
  function days(ts) { var d = new Date(ts); return ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function ask(text, yes) { if (tg.showConfirm) tg.showConfirm(text, function (ok) { if (ok) yes(); }); else if (confirm(text)) yes(); }
  // мини-разметка ответа ИИ: «## заголовок», «- пункт», **жирный**
  function md(t) {
    var out = '', list = false;
    String(t || '').split('\n').forEach(function (line) {
      var l = line.trim(), m;
      var inl = function (s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>'); };
      if (!l) { if (list) { out += '</ul>'; list = false; } return; }
      if ((m = l.match(/^#{1,4}\s*(.+)$/))) { if (list) { out += '</ul>'; list = false; } out += '<h4>' + inl(m[1]) + '</h4>'; return; }
      if ((m = l.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/))) { if (!list) { out += '<ul>'; list = true; } out += '<li>' + inl(m[1]) + '</li>'; return; }
      if (list) { out += '</ul>'; list = false; }
      out += '<p>' + inl(l) + '</p>';
    });
    return out + (list ? '</ul>' : '');
  }
  // ---- чат с ИИ: история — в окне (последние 6 вопросов и ответов уходят ИИ вместе с вопросом) ----
  var CH = { at: 0, m: [] }, chBusy = false, chPhase = 'Думаю…', chT = [];
  try { var cs = JSON.parse(localStorage.getItem('aichat') || 'null'); if (cs && cs.m && Date.now() - cs.at < 30 * 60 * 1000) CH = cs; } catch (e) {}
  function chSave() { CH.at = Date.now(); try { localStorage.setItem('aichat', JSON.stringify({ at: CH.at, m: CH.m.slice(-40) })); } catch (e) {} }
  var SAMPLES = ['Объясни теорему Пифагора', 'Расскажи 11 тему по огп', 'Что такое фотосинтез?', 'Помоги составить план сочинения'];
  function chDraw(scroll) {
    var html = CH.m.map(function (x) {
      if (x.r === 'u') return '<div class="bub u">' + esc(x.t) + '</div>';
      if (x.r === 'e') return '<div class="bub a err">' + esc(x.t) + '</div>';
      return '<div class="bub a">' + (x.b ? '<span class="bk">' + esc(x.b) + '</span>' : '') + md(x.t) + srcs(x.s) + (x.f ? '<small>' + esc(x.f) + '</small>' : '') + '</div>';
    }).join('');
    if (!CH.m.length) html = '<div class="hello">' + I.ai + '<b style="color:var(--text);font-size:17px">Спроси что-нибудь</b>Я помню последние 6 вопросов и ответов.'
      + (D && !D.lite ? ' Могу по учебнику: «расскажи 11 тему по огп».' : '') + '<div class="chips">'
      + SAMPLES.filter(function (q) { return !(D && D.lite) || !/огп/.test(q); }).map(function (q) { return '<button class="chip q" data-q="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div></div>';
    if (chBusy) html += '<div class="bub a typing">' + THINK + '<span class="shim">' + esc(chPhase) + '</span></div>';
    $('msgs').innerHTML = html;
    if (scroll !== false) setTimeout(function () { window.scrollTo(0, document.body.scrollHeight); }, 30);
  }
  function openChat() { show('chat'); mLabel(); chDraw(); }
  function chSend(q) {
    q = String(q || '').trim(); if (!q || chBusy) return;
    var hist = [];
    CH.m.forEach(function (x) { if (x.r === 'u') hist.push({ role: 'user', content: x.t.slice(0, 600) }); else if (x.r === 'a') hist.push({ role: 'assistant', content: x.t.slice(0, 600) }); });
    CH.m.push({ r: 'u', t: q }); chBusy = true; $('chGo').disabled = true; $('chIn').value = ''; grow();
    // что ИИ сейчас делает — меняется, пока ждём ответа
    var book = /(?:^|[^а-яё])(?:стр|с\.|п|§|упр|тем[аеуы]?|параграф)\s*\.?\s*\d/i.test(q) && D && !D.lite;
    var wiki = /(что так|кто так|объясни|расскажи|опиши|поясни|почему|зачем|как работает|как устроен|что значит|определени)/i.test(q);
    chPhase = book ? 'Открываю учебник…' : wiki ? 'Ищу в Википедии…' : 'Думаю…';
    chT.forEach(clearTimeout);
    chT = [setTimeout(function () { chPhase = 'Думаю…'; if (chBusy) chDraw(false); }, 2600), setTimeout(function () { chPhase = 'Пишу ответ…'; if (chBusy) chDraw(false); }, 7000)];
    chDraw();
    api({ act: 'chat', text: q, hist: JSON.stringify(hist.slice(-12)) }, function (d) {
      chBusy = false; $('chGo').disabled = false; chT.forEach(clearTimeout);
      if (!d.ok) { CH.m.push({ r: 'e', t: d.msg || 'ИИ не ответил — попробуй ещё раз.' }); hap('error'); }
      else {
        CH.m.push({ r: 'a', t: d.text, b: d.book || '', s: d.src && d.src.length ? d.src : null, f: d.free ? '' : (MODEL[d.model] || '') + ' · осталось сегодня: ' + d.left });
        if (D && d.model && d.left != null) { D.ai[d.model] = d.left; home(); mLabel(); }
      }
      chSave(); chDraw();
    });
  }
  // источники ответа (Википедия) — кнопки, открываются в браузере
  function srcs(list) {
    if (!list || !list.length) return '';
    return '<div class="srcs">Источник:' + list.map(function (x) { return '<button type="button" data-url="' + esc(x.u) + '">Википедия · ' + esc(x.t) + '</button>'; }).join('') + '</div>';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-url]'); if (!b) return;
    var u = b.getAttribute('data-url'); if (!/^https:\/\/[a-z]+\.wikipedia\.org\//.test(u)) return;
    try { tg.openLink(u); } catch (er) { window.open(u, '_blank'); }
  });
  function grow() { var t = $('chIn'); t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight + 4) + 'px'; }
  $('chIn').addEventListener('input', grow);
  $('chIn').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); chSend($('chIn').value); } });
  $('chForm').addEventListener('submit', function (e) { e.preventDefault(); chSend($('chIn').value); });
  $('msgs').addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b) chSend(b.getAttribute('data-q')); });
  $('chBack').addEventListener('click', function () { show('home'); });
  $('chNew').addEventListener('click', function () {
    if (!CH.m.length || chBusy) return;
    ask('Начать новый чат? Этот ИИ забудет.', function () { CH = { at: 0, m: [] }; try { localStorage.removeItem('aichat'); } catch (e) {} chDraw(); });
  });
  // ---- данные ----
  var D = null;
  function apply(d) { if (d && d.notes) { D = d; if (d.jobs) setJobs(d.jobs); } }
  // ---- работы ИИ в фоне: окно не ждёт, можно уходить на другие вкладки ----
  var JOBS = [], jTimer = null, jKnown = {};
  var JK = { note: 'Конспект', pres: 'Презентация', quiz: 'Тест', ocr: 'Фото тетради', sum: 'Кратко о конспекте' };
  var JDO = { note: 'ИИ пишет конспект…', pres: 'ИИ делает слайды…', quiz: 'ИИ составляет вопросы…', ocr: 'ИИ читает фото…', sum: 'ИИ пересказывает…' };
  var JOK = { note: 'Конспект готов', pres: 'Презентация готова', quiz: 'Тест готов', ocr: 'Фото прочитано', sum: 'Пересказ готов' };
  function mmss(ms) { var t = Math.max(0, Math.round(ms / 1000)); return Math.floor(t / 60) + ':' + ('0' + t % 60).slice(-2); }
  function setJobs(list) {
    var fresh = false;
    (list || []).forEach(function (j) {
      if (jKnown[j.id] === 'run' && j.st !== 'run') { fresh = true; hap(j.st === 'done' ? 'success' : 'error'); jobDone(j); }
      jKnown[j.id] = j.st;
    });
    JOBS = list || []; drawJobs();
    if (fresh) refresh();
    var run = JOBS.some(function (j) { return j.st === 'run'; });
    if (run && !jTimer) jTimer = setInterval(pollJobs, 2500);
    if (!run && jTimer) { clearInterval(jTimer); jTimer = null; }
  }
  function pollJobs() { api({ act: 'jobs' }, function (d) { if (d.ok) setJobs(d.jobs); }); }
  function drawJobs() {
    document.body.style.paddingBottom = JOBS.length ? (JOBS.length * 62) + 'px' : '';
    $('jobs').innerHTML = JOBS.map(function (j) {
      if (j.st === 'run') return '<div class="job">' + THINK + '<div><b>' + esc(JK[j.kind] + (j.title ? ' · ' + j.title : '')) + '</b><span class="shim">' + esc(JDO[j.kind] || 'ИИ работает…') + ' ' + mmss(Date.now() - j.at) + '</span></div></div>';
      if (j.st === 'done') return '<div class="job"><span class="ji">' + I.check + '</span><div><b>' + esc(JOK[j.kind] || 'Готово') + '</b><small>' + esc(j.title) + '</small></div>'
        + (j.open ? '<button class="jo" data-jopen="' + j.id + '">Открыть</button>' : '') + '<button class="jx" data-jx="' + j.id + '" aria-label="Убрать">' + I.close + '</button></div>';
      return '<div class="job err"><div><b>' + esc(JK[j.kind] + (j.title ? ' · ' + j.title : '')) + '</b><small>' + esc(j.msg || 'Не получилось') + '</small></div><button class="jx" data-jx="' + j.id + '" aria-label="Убрать">' + I.close + '</button></div>';
    }).join('');
  }
  setInterval(function () { if (JOBS.some(function (j) { return j.st === 'run'; })) drawJobs(); }, 1000);
  function jobSeen(id) { JOBS = JOBS.filter(function (j) { return j.id !== id; }); drawJobs(); api({ act: 'jseen', id: id }, function () {}); }
  // работа закончилась, а ты смотришь этот же конспект — показать сразу
  function jobDone(j) {
    if (j.st === 'done' && cur === 'note' && N && j.open && j.open.note === N.id) { loadNote(N.id); jobSeen(j.id); }
  }
  $('jobs').addEventListener('click', function (e) {
    var x = e.target.closest('[data-jx]'); if (x) { tap(); return jobSeen(x.getAttribute('data-jx')); }
    var o = e.target.closest('[data-jopen]'); if (!o) return;
    var j = JOBS.filter(function (k) { return k.id === o.getAttribute('data-jopen'); })[0]; if (!j || !j.open) return;
    tap(); jobSeen(j.id);
    if (j.open.note) loadNote(j.open.note); else if (j.open.pres) loadPres(j.open.pres); else if (j.open.quiz) loadQuiz(j.open.quiz);
  });
  function addJob(j) { jKnown[j.id] = 'run'; setJobs(JOBS.concat([j])); }
  // обновить списки, не трогая открытый экран
  function refresh() { api({ act: 'home' }, function (d) { if (d.ok) { apply(d); fillSubj(); render(); } }); }
  function load(after) {
    api({ act: 'home' }, function (d) {
      if (!d.ok) return fail(d.msg || 'Не получилось открыть «Учёбу».');
      apply(d); fillSubj(); render(); if (after) after(); else show(cur === 'out' ? 'home' : cur);
    });
  }
  function fillSubj() {
    var seen = {};
    (D.exams || []).concat(D.notes || [], D.pres || [], D.quizzes || []).forEach(function (x) { if (x.subj) seen[x.subj] = 1; });
    $('subjList').innerHTML = Object.keys(seen).map(function (s) { return '<option value="' + esc(s) + '">'; }).join('');
  }
  function render() { home(); notes(); press(); tests(); }
  function refit() { if (cur === 'home') setTimeout(function () { fitSoon('soon'); }, 0); }
  var MODEL = { fast: 'Быстрая', smart: 'Умная' };
  // вид вкладки ИИ (шестерёнка): всё здесь — или кнопки разошлись по своим вкладкам, тут только чат и контрольные
  var layout = 'all';
  try { if (localStorage.getItem('aiLayout') === 'split') layout = 'split'; } catch (e) {}
  function openSheet() {
    var O = [['all', 'Всё на вкладке ИИ', 'Режим ИИ, чат, кнопки (конспект, презентация, тест, термины, фото) и ближайшие контрольные'],
      ['split', 'Кнопки по вкладкам', 'Здесь только чат и контрольные. Конспект и фото — в «Конспектах», презентация — в «Презентациях», тест — в «Тестах», термины — в «Словах», модель — в чате']];
    $('sheetBox').innerHTML = '<h3>Вкладка ИИ</h3>' + O.map(function (o) { return '<button class="opt2' + (o[0] === layout ? ' on' : '') + '" data-lay="' + o[0] + '"><i></i><div><b>' + o[1] + '</b><span>' + o[2] + '</span></div></button>'; }).join('')
      + '<h3>Стиль окна</h3><button class="opt2 sty" data-sty-open="1">' + I.gear + '<div><b>' + esc(styPick(dark).name) + '</b><span>24 стиля: днём и ночью свой — фон, иконки, анимации</span></div></button>';
    $('sheet').classList.remove('hide');
  }
  $('gear').addEventListener('click', function () { tap(); openSheet(); });
  $('sheet').addEventListener('click', function (e) {
    var b = e.target.closest('[data-lay]');
    if (b) { layout = b.getAttribute('data-lay'); try { localStorage.setItem('aiLayout', layout); } catch (er) {} tap(); home(); }
    if (e.target.closest('[data-sty-open]')) { tap(); openStyles(); }
    $('sheet').classList.add('hide');
  });
  // выбор модели в чате
  function mLabel() { $('mSel').innerHTML = (MODEL[D.model] || '') + ' · осталось ' + D.ai[D.model] + I.down; }
  $('mSel').addEventListener('click', function (e) {
    e.stopPropagation(); tap();
    if (!$('mMenu').classList.contains('hide')) return $('mMenu').classList.add('hide');
    var DESC = { fast: 'отвечает быстро', smart: 'точнее, лучше по-русски' };
    $('mMenu').innerHTML = ['fast', 'smart'].map(function (m) { return '<button class="' + (m === D.model ? 'on' : '') + '" data-m="' + m + '"><div><b>' + MODEL[m] + '</b><span>' + DESC[m] + '</span></div><em>' + D.ai[m] + '</em></button>'; }).join('');
    var r = $('mSel').getBoundingClientRect();
    $('mMenu').style.top = (r.bottom + 6) + 'px'; $('mMenu').style.left = Math.max(8, r.left) + 'px';
    $('mMenu').classList.remove('hide');
  });
  $('mMenu').addEventListener('click', function (e) {
    var b = e.target.closest('[data-m]'); $('mMenu').classList.add('hide'); if (!b) return;
    var m = b.getAttribute('data-m'); if (m === D.model) return;
    api({ act: 'model', text: m }, function (d) { if (d.ok) { apply(d); home(); mLabel(); } });
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('#mMenu')) $('mMenu').classList.add('hide'); });
  // контрольные: видно 5, остальные листаются внутри карточки
  function fitSoon(id) {
    var el = $(id), more = $('soonMore'), rs = el.children;
    el.style.maxHeight = ''; el.classList.remove('fade');
    if (rs.length <= 5 || !el.offsetParent) { more.classList.add('hide'); return; }
    el.style.maxHeight = (rs[5].offsetTop - rs[0].offsetTop) + 'px';
    var upd = function () {
      var end = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
      el.classList.toggle('fade', !end);
      var left = Math.max(0, Math.round((el.scrollHeight - el.scrollTop - el.clientHeight) / (rs[1].offsetTop - rs[0].offsetTop)));
      more.innerHTML = end ? 'это все' : 'ещё ' + left + ' — листай' + I.down;
    };
    el.onscroll = upd; upd(); more.classList.remove('hide');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-more]'); if (!b) return;
    var el = $(b.getAttribute('data-more'));
    el.scrollBy({ top: el.clientHeight - 20, behavior: 'smooth' });
  });
  function home() {
    var a = D.ai;
    $('limCard').classList.toggle('hide', layout === 'split');
    $('acts').classList.toggle('hide', layout === 'split');
    $('lim').innerHTML = ['fast', 'smart'].map(function (m) {
      return '<button class="pill' + (D.model === m ? ' on' : '') + '" data-model="' + m + '"><small>' + MODEL[m] + '</small><b>' + a[m] + '</b><small>из ' + a.limits[m] + '</small></button>';
    }).join('') + '<div class="pill ro"><small>Работы</small><b>' + a.gen + '</b><small>из ' + a.limits.gen + '</small></div>'
      + '<div class="pill ro"><small>Фото</small><b>' + a.photo + '</b><small>из ' + a.limits.photo + '</small></div>';
    soon('soon', 'soonCard'); refit();
    $('soonN').textContent = D.exams.length ? D.exams.length + '' : '';
    var A = [['note', 'Конспект', 'по теме или параграфу'], ['pres', 'Презентация', 'слайды + .pptx'], ['quiz', 'Тест', 'варианты ответа'],
      ['terms', 'Термины', 'в «Слова»'], ['photo', 'Фото тетради', 'ИИ прочитает конспект']];
    $('acts').innerHTML = A.map(function (x, i) {
      return '<button class="act' + (i === A.length - 1 ? ' wide' : '') + '" data-act="' + x[0] + '"><span class="ico">' + I[x[0]] + '</span><span>' + x[1] + '<small>' + x[2] + '</small></span></button>';
    }).join('');
  }
  function soon(id, card) {
    var ex = D.exams || [];
    $(card).classList.toggle('hide', !ex.length);
    $(id).innerHTML = ex.map(function (e) {
      return '<div class="ex"><span class="k' + (e.kind === 'СОЧ' ? ' soch' : e.kind === 'СОР' ? '' : ' kr') + '">' + esc(e.kind === 'Контрольная' ? 'Контр.' : e.kind) + '</span><div><b>' + esc(e.subj) + '</b><span>' + esc(e.human) + (e.note ? ' · ' + esc(e.note) : '') + '</span></div>'
        + (e.quiz ? '<button class="sm alt" data-quiz="' + e.quiz + '">Пройти тест</button>' : '<button class="sm" data-exam="' + esc(e.id) + '">Тест</button>') + '</div>';
    }).join('');
  }
  function rows(list, kind, sub) {
    return list.map(function (x) {
      return '<button class="row" data-' + kind + '="' + x.id + '"><span class="ico">' + I[kind === 'open' ? 'note' : kind] + '</span><div><b>' + esc(x.title) + '</b><span>' + sub(x) + '</span></div>'
        + (kind === 'quiz' && x.best >= 0 ? '<em>' + x.best + '/' + x.n + '</em>' : '') + '<span class="chev">' + I.next + '</span></button>';
    }).join('');
  }
  function notes() {
    $('noteList').innerHTML = D.notes.length ? rows(D.notes, 'open', function (n) {
      return [n.subj, n.kind === 'photo' ? 'фото: ' + n.photos + (n.hasText ? ' · прочитано' : '') : 'от ИИ', days(n.at)].filter(Boolean).map(esc).join(' · ');
    }) : '<div class="empty">Конспектов пока нет. Попроси ИИ или сфотографируй тетрадь.</div>';
  }
  function press() {
    $('presList').innerHTML = D.pres.length ? rows(D.pres, 'pres', function (p) { return [p.subj, p.n + ' слайдов', days(p.at)].filter(Boolean).map(esc).join(' · '); })
      : '<div class="empty">Презентаций пока нет.</div>';
  }
  // «Тесты» (владелец, 05.12: «сделай по-другому, а то контрольные и на главной есть») — итоги, работа над ошибками,
  // тесты разделены: «Повторить» (меньше 70% или не проходил) и «Готов» (лучший результат от 70%)
  function tests() {
    var Q = D.quizzes, done = Q.filter(function (x) { return x.tries; });
    var pct = function (x) { return x.best >= 0 && x.n ? Math.round(x.best / x.n * 100) : -1; };
    var avg = done.length ? Math.round(done.reduce(function (a, x) { return a + pct(x); }, 0) / done.length) : 0;
    var miss = Q.reduce(function (a, x) { return a + (x.miss || 0); }, 0);
    $('tStats').innerHTML = '<div class="st3"><b>' + Q.length + '</b><span>тестов</span></div><div class="st3"><b>' + (done.length ? avg + '%' : '—') + '</b><span>средний лучший</span></div>'
      + '<div class="st3' + (miss ? ' warn' : '') + '"><b>' + miss + '</b><span>ошибок к разбору</span></div>';
    $('tFix').classList.toggle('hide', !miss);
    $('tFix').innerHTML = I.check.replace('var(--good)', 'rgba(255,255,255,.25)') + '<span>Работа над ошибками · ' + miss + '<br><small>только вопросы, где ошибся, — без ИИ</small></span>';
    var row = function (x) {
      var p = pct(x), col = p >= 90 ? 'var(--good)' : p >= 70 ? 'var(--accent)' : p >= 0 ? 'var(--warn)' : 'var(--line)';
      var ex = (D.exams || []).filter(function (e) { return e.id === x.exam; })[0];
      return '<button class="qrow" data-quiz="' + x.id + '"><div class="t"><b>' + esc(x.title) + '</b>' + (ex ? '<span class="chipx">' + esc(ex.kind) + ' ' + esc(ex.date.slice(8) + '.' + ex.date.slice(5, 7)) + '</span>' : '')
        + '<span class="pc" style="color:' + col + '">' + (p >= 0 ? p + '%' : 'новый') + '</span></div>'
        + '<div class="sub">' + [x.subj, x.n + ' вопросов', x.tries ? 'попыток: ' + x.tries : 'ещё не проходил', x.miss ? 'ошибок: ' + x.miss : ''].filter(Boolean).map(esc).join(' · ') + '</div>'
        + '<div class="pbar"><i style="width:' + Math.max(0, p) + '%;background:' + col + '"></i></div></button>';
    };
    var todo = Q.filter(function (x) { return pct(x) < 70; }), ok = Q.filter(function (x) { return pct(x) >= 70; });
    $('quizList').innerHTML = !Q.length ? '<div class="empty">Тестов пока нет. На вкладке ИИ у ближайших контрольных есть кнопка «Тест» — ИИ составит вопросы по теме.</div>'
      : (todo.length ? '<div class="grp"><span>Повторить</span><span>' + todo.length + '</span></div>' + todo.map(row).join('') : '')
        + (ok.length ? '<div class="grp"><span>Готов к контрольной</span><span>' + ok.length + '</span></div>' + ok.map(row).join('') : '');
  }
  $('tFix').addEventListener('click', function () {
    if (waiting) return;
    api({ act: 'mist' }, function (d) { if (d.ok && d.quiz.qs.length) startQuiz(d.quiz); });
  });
  // ---- создать (конспект, презентация, тест, термины) ----
  var MK = {
    note: ['Конспект от ИИ', 'Создать конспект', 'ИИ пишет конспект…'], pres: ['Презентация', 'Создать презентацию', 'ИИ делает слайды…'],
    quiz: ['Тест', 'Составить тест', 'ИИ составляет вопросы…'], terms: ['Термины', 'Найти термины', 'ИИ ищет термины…'],
  };
  var mk = null, cnt = 8, len = 'mid';
  try { cnt = Math.max(3, Math.min(20, +localStorage.getItem('slides') || 8)); len = localStorage.getItem('nlen') || 'mid'; } catch (e) {}
  var LENS = [['short', 'Кратко', '~1 стр.'], ['mid', 'Средний', '~2 стр.'], ['full', 'Полный', '3–4 стр.']];
  function openMake(kind, opt) {
    mk = { kind: kind, noteId: opt && opt.noteId, exam: opt && opt.exam, back: cur };
    $('mkTitle').textContent = MK[kind][0]; $('mkGoT').textContent = MK[kind][1];
    $('mkMsg').textContent = ''; $('mkAsk').classList.add('hide'); $('mkAsk').innerHTML = '';
    $('mkTopic').value = (opt && opt.topic) || ''; $('mkSubj').value = (opt && opt.subj) || '';
    $('mkTopicF').classList.toggle('hide', !!mk.noteId);
    $('mkFrom').style.display = opt && opt.from ? '' : 'none'; $('mkFrom').innerHTML = opt && opt.from ? '<span class="hint">По материалу</span><br><b>' + esc(opt.from) + '</b>' : '';
    $('mkLbl').textContent = kind === 'pres' ? 'Тема презентации' : kind === 'quiz' ? 'Тема или параграфы контрольной' : 'Тема или параграф';
    $('mkHint').textContent = D.lite ? 'Например: Фотосинтез, Великий шёлковый путь' : 'По учебнику: п24 био, стр 51 рус, п20-24 ист — или просто тема словами';
    $('mkTopic').placeholder = kind === 'pres' ? 'Например: Вода в природе' : (D.lite ? 'Фотосинтез' : 'п24 био');
    $('mkCnt').classList.toggle('hide', kind !== 'pres'); $('cntIn').value = cnt;
    $('mkLen').classList.toggle('hide', kind !== 'note');
    $('lens').innerHTML = LENS.map(function (l) { return '<button type="button" class="len' + (l[0] === len ? ' on' : '') + '" data-len="' + l[0] + '">' + l[1] + '<small>' + l[2] + '</small></button>'; }).join('');
    show('make');
    if (!mk.noteId && !$('mkTopic').value) setTimeout(function () { $('mkTopic').focus(); }, 60);
  }
  // число слайдов — своё (3–20): кнопки − / + или ввести
  function setCnt(n) { cnt = Math.max(3, Math.min(20, Math.round(n) || 8)); $('cntIn').value = cnt; try { localStorage.setItem('slides', cnt); } catch (e) {} }
  $('mkCnt').addEventListener('click', function (e) { var b = e.target.closest('[data-d]'); if (!b) return; tap(); setCnt(cnt + +b.getAttribute('data-d')); });
  $('cntIn').addEventListener('change', function () { setCnt(+$('cntIn').value); });
  $('lens').addEventListener('click', function (e) {
    var b = e.target.closest('[data-len]'); if (!b) return; tap(); len = b.getAttribute('data-len');
    try { localStorage.setItem('nlen', len); } catch (er) {}
    [].forEach.call($('lens').children, function (x) { x.classList.toggle('on', x === b); });
  });
  $('mkBack').addEventListener('click', function () { show(mk && TABS[mk.back] ? mk.back : tab); });
  function doMake(bookId) {
    var t = $('mkTopic').value.trim();
    if (!t && !mk.noteId && !mk.exam) { $('mkMsg').className = 'msg'; $('mkMsg').textContent = 'Напиши тему'; return $('mkTopic').focus(); }
    var act = { note: 'nmake', pres: 'pmake', quiz: 'qmake', terms: 'terms' }[mk.kind];
    if (mk.kind === 'pres') setCnt(+$('cntIn').value);
    var q = { act: act, text: t, subj: $('mkSubj').value.trim(), n: cnt, len: len, noteId: mk.noteId || '', exam: mk.exam || '', bookId: bookId || '' };
    $('mkMsg').textContent = '';
    // термины — быстро, ждём здесь; остальное ИИ делает в фоне
    if (mk.kind === 'terms') wait(true, MK.terms[2]);
    else { $('mkGo').disabled = true; $('mkMsg').className = 'msg'; $('mkMsg').textContent = 'Отправляю…'; }
    api(q, function (d) {
      wait(false); $('mkGo').disabled = false; $('mkMsg').textContent = '';
      if (d.ask) { // по запросу подходит несколько книг — какую?
        $('mkAsk').innerHTML = '<span class="hint">Из какой книги?</span>' + d.ask.map(function (b) { return '<button class="row" data-book="' + esc(b.id) + '"><span class="ico">' + I.note + '</span><div><b>' + esc(b.name) + '</b></div></button>'; }).join('');
        $('mkAsk').classList.remove('hide'); return;
      }
      if (!d.ok) { $('mkMsg').className = 'msg bad'; $('mkMsg').textContent = d.msg || 'Ошибка'; hap('error'); return; }
      if (mk.kind === 'terms') { hap('success'); return openTerms(d); }
      if (d.job) { tap(); addJob(d.job); show(mk && TABS[mk.back] ? mk.back : tab); }
    });
  }
  $('mkForm').addEventListener('submit', function (e) { e.preventDefault(); if (!waiting && !$('mkGo').disabled) doMake(); });
  $('mkAsk').addEventListener('click', function (e) { var b = e.target.closest('[data-book]'); if (b) { $('mkAsk').classList.add('hide'); doMake(b.getAttribute('data-book')); } });
  // ---- главная: нажатия ----
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act],[data-make],[data-photo],[data-exam],[data-quiz],[data-open],[data-pres],[data-model],[data-tab]');
    if (!b || waiting) return;
    if (b.hasAttribute('data-tab')) { tap(); var tb = b.getAttribute('data-tab'); return tb === 'words' ? goTab('words') : show(tb); }
    if (b.getAttribute('data-act') === 'chat') { tap(); return openChat(); }
    if (b.hasAttribute('data-model')) {
      var m = b.getAttribute('data-model'); if (m === D.model) return;
      tap(); return api({ act: 'model', text: m }, function (d) { if (d.ok) { apply(d); home(); } });
    }
    var a = b.getAttribute('data-act') || b.getAttribute('data-make');
    if (a === 'photo' || b.hasAttribute('data-photo')) { upNote = null; return $('file').click(); }
    if (a) return openMake(a);
    if (b.hasAttribute('data-exam')) {
      var ex = D.exams.filter(function (x) { return x.id === b.getAttribute('data-exam'); })[0];
      return openMake('quiz', { exam: ex.id, topic: ex.note, subj: ex.subj, from: ex.kind + ' · ' + ex.subj + ' · ' + ex.human });
    }
    if (b.hasAttribute('data-quiz')) return loadQuiz(b.getAttribute('data-quiz'));
    if (b.hasAttribute('data-open')) return loadNote(b.getAttribute('data-open'));
    if (b.hasAttribute('data-pres')) return loadPres(b.getAttribute('data-pres'));
  });
  // ---- фото тетради: сжать в окне и отправить ----
  var upNote = null;
  function shrink(file, done) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(function (b) { done(b); }, 'image/jpeg', 0.82);
    };
    img.onerror = function () { URL.revokeObjectURL(url); done(null); };
    img.src = url;
  }
  function upload(blob, note, done) {
    var q = '?note=' + encodeURIComponent(note || '');
    fetch('/app/up' + q, { method: 'POST', headers: { 'X-Init-Data': tg.initData, 'Content-Type': 'image/jpeg' }, body: blob, credentials: 'omit' })
      .then(function (r) { return r.json(); }).then(done).catch(function () { done({ ok: false, msg: 'Нет связи с ботом.' }); });
  }
  $('file').addEventListener('change', function () {
    var files = [].slice.call($('file').files || [], 0, 10); $('file').value = '';
    if (!files.length) return;
    var note = upNote, i = 0, last = null;
    wait(true, 'Загружаю фото…', '1 из ' + files.length);
    var step = function () {
      if (i >= files.length) { wait(false); return last ? load(function () { openNote(last, true); }) : null; }
      $('waitS').textContent = (i + 1) + ' из ' + files.length;
      shrink(files[i++], function (b) {
        if (!b) return step();
        upload(b, note, function (d) {
          if (!d.ok) { wait(false); hap('error'); if (tg.showAlert) tg.showAlert(d.msg || 'Не получилось загрузить фото.'); return last ? load(function () { openNote(last); }) : null; }
          last = d.note; note = d.note.id; step();
        });
      });
    };
    step();
  });
  // ---- конспект ----
  var N = null, imgs = {};
  function loadNote(id) { api({ act: 'note', id: id }, function (d) { if (d.ok) openNote(d.note); }); }
  function photo(id, el) {
    if (imgs[id]) { el.innerHTML = '<img src="' + imgs[id] + '" alt="">'; return; }
    fetch('/app/img?id=' + encodeURIComponent(id), { method: 'POST', headers: { 'X-Init-Data': tg.initData }, credentials: 'omit' })
      .then(function (r) { if (!r.ok) throw 0; return r.blob(); })
      .then(function (b) { imgs[id] = URL.createObjectURL(b); el.innerHTML = '<img src="' + imgs[id] + '" alt="">'; })
      .catch(function () {});
  }
  function openNote(n, autoRead) {
    N = n;
    $('ntTitle').textContent = n.title;
    $('ntMeta').textContent = [n.subj, n.kind === 'photo' ? 'свой конспект' : 'от ИИ', days(n.at)].filter(Boolean).join(' · ');
    var ph = n.photos || [];
    $('ntThumbs').classList.toggle('hide', n.kind !== 'photo');
    $('ntThumbs').innerHTML = ph.map(function (p) { return '<button class="thumb" data-img="' + p + '"></button>'; }).join('') + '<button class="thumb" id="ntAdd" aria-label="Добавить фото">' + I.plus + '</button>';
    [].forEach.call($('ntThumbs').querySelectorAll('[data-img]'), function (el) { photo(el.getAttribute('data-img'), el); });
    var text = n.text || n.ocr || '';
    var unread = n.kind === 'photo' && ph.length && !n.ocrDone;
    var T = [];
    if (unread) T.push(['read', 'Прочитать фото', 1]);
    if (text) { T.push(['sum', n.sum ? 'Кратко ещё раз' : 'Кратко', !unread]); T.push(['quiz', 'Тест', 0]); T.push(['terms', 'Термины', 0]); T.push(['pres', 'Презентация', 0]); }
    $('ntTools').innerHTML = T.map(function (t) { return '<button class="tool' + (t[2] ? ' main' : '') + '" data-tool="' + t[0] + '">' + (I[t[0]] || '') + t[1] + '</button>'; }).join('');
    $('ntSum').classList.toggle('hide', !n.sum);
    $('ntSum').innerHTML = n.sum ? '<div class="doc"><h4>Кратко</h4>' + md(n.sum) + '</div>' : '';
    $('ntText').innerHTML = text ? (n.kind === 'photo' ? '<h4>Текст с фото</h4>' : '') + md(text) + srcs(n.src)
      : '<div class="empty">' + (ph.length ? 'Нажми «Прочитать фото» — ИИ перепишет текст с фото, потом можно «Кратко», тест или термины.' : 'Добавь фото страниц.') + '</div>';
    show('note');
    if (autoRead && unread) noteRead();
  }
  // прочитать фото / кратко — в фоне: результат появится сам, пока можно уйти на другие вкладки
  function noteJob(act) {
    if (JOBS.some(function (j) { return j.st === 'run' && j.title === N.title && (j.kind === 'ocr' || j.kind === 'sum'); })) return;
    api({ act: act, id: N.id }, function (d) {
      if (!d.ok) { hap('error'); if (tg.showAlert) tg.showAlert(d.msg || 'Не получилось.'); return; }
      tap(); addJob(d.job);
    });
  }
  function noteRead() { noteJob('nocr'); }
  $('ntTools').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tool]'); if (!b || waiting) return;
    var t = b.getAttribute('data-tool');
    if (t === 'read') return noteRead();
    if (t === 'sum') return noteJob('nsum');
    openMake(t, { noteId: N.id, subj: N.subj, from: 'Конспект · ' + N.title });
  });
  $('ntThumbs').addEventListener('click', function (e) {
    var b = e.target.closest('.thumb'); if (!b) return;
    if (b.id === 'ntAdd') { upNote = N.id; return $('file').click(); }
    var id = b.getAttribute('data-img'); if (!imgs[id]) return;
    $('vImg').src = imgs[id]; $('viewer').classList.remove('hide');
  });
  $('vClose').addEventListener('click', function () { $('viewer').classList.add('hide'); });
  $('viewer').addEventListener('click', function (e) { if (e.target.id === 'viewer') $('viewer').classList.add('hide'); });
  $('ntBack').addEventListener('click', function () { show('notes'); });
  $('ntDel').addEventListener('click', function () { ask('Удалить конспект «' + N.title + '»?', function () { api({ act: 'ndel', id: N.id }, function (d) { if (d.ok) { apply(d); render(); show('notes'); } }); }); });
  // ---- презентация ----
  var P = null, si = 0;
  function loadPres(id) { api({ act: 'pres', id: id }, function (d) { if (d.ok) openPres(d.pres); }); }
  function openPres(p) { P = p; si = 0; $('pvTitle').textContent = p.title; $('pvMsg').innerHTML = srcs(p.src); drawSlide(); show('presv'); }
  function drawSlide() {
    var total = P.slides.length + 1, html;
    if (si === 0) html = '<div class="slide title"><i></i><b>' + esc(P.title) + '</b>' + (P.from || P.subj ? '<span>' + esc(P.from || P.subj) + '</span>' : '') + '</div>';
    else {
      var s = P.slides[si - 1];
      var im = s.img && /^https:\/\/upload\.wikimedia\.org\//.test(s.img.u);
      html = '<div class="slide body' + (im ? ' wimg' : '') + '"><b>' + esc(s.t) + '</b><i></i>' + (im ? '<img class="simg" src="' + esc(s.img.u) + '" alt="" referrerpolicy="no-referrer">' : '')
        + '<ul>' + s.b.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' + (im ? '<span class="scap">Изображение: Википедия</span>' : '') + '<span class="no">' + (si + 1) + ' / ' + total + '</span></div>';
    }
    $('deck').innerHTML = html;
    $('pvDots').innerHTML = Array(total + 1).join('.').split('').map(function (_, i) { return '<u class="' + (i === si ? 'on' : '') + '"></u>'; }).join('');
    var note = si ? P.slides[si - 1].n : '';
    $('pvSay').classList.toggle('hide', !note); $('pvSay').innerHTML = note ? '<small>Что сказать</small>' + esc(note) : '';
    $('pvPrev').disabled = si === 0; $('pvNext').disabled = si === total - 1;
  }
  function go(k) { var t = P.slides.length + 1; var n = Math.max(0, Math.min(t - 1, si + k)); if (n !== si) { si = n; tap(); drawSlide(); } }
  $('pvPrev').addEventListener('click', function () { go(-1); }); $('pvNext').addEventListener('click', function () { go(1); });
  var sx = null;
  $('deck').addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
  $('deck').addEventListener('touchend', function (e) { if (sx === null) return; var dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); });
  $('deck').addEventListener('click', function (e) { var r = $('deck').getBoundingClientRect(); go(e.clientX - r.left > r.width / 2 ? 1 : -1); });
  $('pvBack').addEventListener('click', function () { show('press'); });
  $('pvSend').addEventListener('click', function () {
    if (waiting) return;
    $('pvSend').disabled = true; $('pvMsg').className = 'msg'; $('pvMsg').textContent = 'Отправляю…';
    api({ act: 'psend', id: P.id }, function (d) {
      $('pvSend').disabled = false;
      $('pvMsg').className = 'msg ' + (d.ok ? 'good' : 'bad');
      $('pvMsg').textContent = d.ok ? 'Файл .pptx в чате с ботом' : (d.msg || 'Не получилось');
      hap(d.ok ? 'success' : 'error');
    });
  });
  $('pvDel').addEventListener('click', function () { ask('Удалить презентацию?', function () { api({ act: 'pdel', id: P.id }, function (d) { if (d.ok) { apply(d); render(); show('press'); } }); }); });
  // ---- тест ----
  var Q = null, qi = 0, good = 0, miss = [];
  function loadQuiz(id) { api({ act: 'quiz', id: id }, function (d) { if (d.ok) startQuiz(d.quiz); }); }
  var missIdx = [], fixed = [];
  function startQuiz(x) { Q = x; qi = 0; good = 0; miss = []; missIdx = []; fixed = []; show('play'); qNext(); }
  function qNext() {
    if (qi >= Q.qs.length) return qDone();
    var q = Q.qs[qi], st = $('stage');
    $('qBar').style.width = (qi / Q.qs.length * 100) + '%'; $('qTxt').textContent = (qi + 1) + '/' + Q.qs.length;
    st.innerHTML = '<div class="hint">' + esc(q.title ? 'Ошибка из теста · ' + q.title : Q.title) + '</div><div class="q">' + esc(q.q) + '</div><div class="opts">'
      + q.o.map(function (o, i) { return '<button class="opt" data-i="' + i + '">' + esc(o) + '</button>'; }).join('') + '</div>';
    var answered = false;
    st.querySelector('.opts').addEventListener('click', function (e) {
      var b = e.target.closest('.opt'); if (!b || answered) return; answered = true;
      var i = +b.getAttribute('data-i'), ok = i === q.a;
      b.classList.add(ok ? 'right' : 'wrong'); hap(ok ? 'success' : 'error');
      if (!ok) { st.querySelectorAll('.opt')[q.a].classList.add('right'); miss.push(q); missIdx.push(qi); } else { good++; if (q.from) fixed.push(q.from); }
      st.insertAdjacentHTML('beforeend', (q.e ? '<div class="why">' + esc(q.e) + '</div>' : '') + '<button class="go" id="qNx">' + (qi + 1 < Q.qs.length ? 'Дальше' : 'Итог') + '</button>');
      $('qNx').addEventListener('click', function () { qi++; qNext(); });
    });
  }
  function qDone() {
    $('qBar').style.width = '100%';
    var n = Q.qs.length, p = n ? good / n : 0, mark = p >= 0.9 ? 'Отлично — к контрольной готов' : p >= 0.7 ? 'Хорошо, повтори ошибки' : p >= 0.5 ? 'Средне — стоит повторить тему' : 'Тему надо повторить';
    var r = 54, c = 2 * Math.PI * r;
    $('resCard').innerHTML = '<svg class="ring" viewBox="0 0 140 140"><circle cx="70" cy="70" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="12"/>'
      + '<circle cx="70" cy="70" r="' + r + '" fill="none" stroke="' + (p >= 0.7 ? 'var(--good)' : p >= 0.5 ? 'var(--warn)' : 'var(--bad)') + '" stroke-width="12" stroke-linecap="round" transform="rotate(-90 70 70)" stroke-dasharray="' + c + '" stroke-dashoffset="' + c + '" id="arc" style="transition:stroke-dashoffset 1s ease"/>'
      + '<text x="70" y="80" text-anchor="middle" font-size="30" font-weight="800" fill="currentColor">' + good + '/' + n + '</text></svg><span>' + mark + '</span>';
    setTimeout(function () { var a = $('arc'); if (a) a.style.strokeDashoffset = c * (1 - p); }, 60);
    $('resMiss').classList.toggle('hide', !miss.length);
    $('resMiss').innerHTML = miss.length ? '<b>Ошибки — повтори</b>' + miss.map(function (q) { return '<div class="miss"><b>' + esc(q.q) + '</b>Правильно: <span>' + esc(q.o[q.a]) + '</span></div>'; }).join('') : '';
    show('done'); hap(p >= 0.7 ? 'success' : 'warning');
    if (Q.id === 'mist') api({ act: 'qfix', list: JSON.stringify(fixed) }, function (d) { if (d.ok) { apply(d); render(); } });
    else api({ act: 'qres', id: Q.id, score: good, list: JSON.stringify(missIdx) }, function () { load(function () {}); });
  }
  $('qStop').addEventListener('click', function () { ask('Закончить тест? Результат не сохранится.', function () { show('tests'); }); });
  $('qAgain').addEventListener('click', function () { if (Q.id === 'mist') api({ act: 'mist' }, function (d) { if (d.ok && d.quiz.qs.length) startQuiz(d.quiz); else show('tests'); }); else startQuiz(Q); });
  $('qHome').addEventListener('click', function () { show('tests'); });
  // ---- термины → «Слова» ----
  var TM = null;
  function openTerms(d) {
    TM = d.list;
    $('tmFrom').textContent = d.from ? 'Из: ' + d.from : '';
    $('tmSubj').value = d.subj || $('mkSubj').value || '';
    $('tmList').innerHTML = TM.map(function (t, i) { return '<label class="tm"><input type="checkbox" checked data-i="' + i + '"><div><b>' + esc(t.w) + '</b><span>' + esc(t.tr) + '</span></div></label>'; }).join('');
    $('tmMsg').textContent = ''; $('tmGo').disabled = false; $('tmOpen').classList.add('hide');
    show('terms');
  }
  $('tmBack').addEventListener('click', function () { show(mk && TABS[mk.back] ? mk.back : 'home'); });
  $('tmGo').addEventListener('click', function () {
    var pick = [].filter.call($('tmList').querySelectorAll('input'), function (x) { return x.checked; }).map(function (x) { return TM[+x.getAttribute('data-i')]; });
    if (!pick.length) { $('tmMsg').className = 'msg'; $('tmMsg').textContent = 'Отметь хотя бы один термин'; return; }
    $('tmGo').disabled = true;
    api({ act: 'addt', text: JSON.stringify(pick), lang: 'tm', subj: $('tmSubj').value.trim() }, function (d) {
      if (!d.ok) { $('tmGo').disabled = false; $('tmMsg').className = 'msg bad'; $('tmMsg').textContent = d.msg || 'Ошибка'; return; }
      hap('success'); $('tmMsg').className = 'msg good';
      $('tmMsg').textContent = 'Добавлено: ' + d.added + (d.skipped ? ' (уже были: ' + d.skipped + ')' : '');
      $('tmOpen').classList.remove('hide');
    }, 'words');
  });
  $('tmOpen').addEventListener('click', function () { location.href = '/words?t=1'; });
  // из бота «🎯 Тест к контрольной» — сразу вкладка «Тесты»
  var startTab = ((location.search || '').match(/[?&]tab=(notes|press|tests|chat|style)/) || [])[1] || 'home';
  $('stBack').addEventListener('click', function () { tap(); show(tab); });
  load(function () { if (startTab === 'chat') openChat(); else if (startTab === 'style') openStyles(); else show(startTab); });
})();`;

export const STUDY_JS = JS.replace('__ICONS__', JSON.stringify(I)).replace('__THINK__', JSON.stringify(THINK)).replace('__TABS_GO__', TABS_GO).replace('__STYLE_JS__', STYLE_JS);
