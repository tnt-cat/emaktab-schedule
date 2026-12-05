// Стили окон «ИИ» и «Слова» (владелец, 05.12: «это должны быть отдельные стили, а не перекрашивание… может даже отдельные
// иконки… изменение цвета означает изменение анимаций»; потом: «можно все 24 добавить» и «почему иконки нижних кнопок
// у всех одинаковые, а не по стилю»). У стиля: цвета, фон (у некоторых живой), рамки и тени, скругления, шрифт,
// вид иконок (ic), вид нижних вкладок (tb), анимация «ИИ думает» (k). «Стандарт» — прежний вид (серый ночью, синий днём).
// Выбор хранится в окне (localStorage sday / snight) — общий для «ИИ» и «Слов». Окна PIN/входа и книжные — не трогаем.
//
// ic:  fill — залитые значки · line — контур · duo — контур + лёгкая заливка · mono — цветом текста · block — с чёрной
//      обводкой (нео-брутал) · glow — светящийся контур
// tb:  plain — только цвет · pill — подложка под значком · line — полоска сверху · dot — точка под подписью ·
//      block — вкладка в рамке с тенью · glow — свечение
// k:   spark · dots · wave · bars · ring · orb · cursor · scan · blob · orbit · ripple · glitch
const FONT = '-apple-system, system-ui, "Segoe UI", Roboto, sans-serif';
const STAR = 'polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%)';

export const STYLES = [
  // ---------- день ----------
  { id: 'orange', name: 'Апельсин', day: true, k: 'spark', ic: 'duo', tb: 'pill', bg: '#FBF7F1', card: '#FFFFFF', text: '#2A2118', muted: '#7D6E5F', acc: '#C95F22', acct: '#FFFFFF',
    bd: '1px solid #EFE4D6', sh: '0 1px 2px rgba(60,40,20,.06)', rk: 1, tf: 'Georgia, serif' },
  { id: 'paper', name: 'Бумага', day: true, k: 'ripple', ic: 'line', tb: 'line', bg: '#F3ECDC', card: '#FBF6EA', text: '#2B2A26', muted: '#6A6355', acc: '#2C4A8A', acct: '#FFFFFF',
    bgimg: 'radial-gradient(rgba(120,100,60,.08) 1px, transparent 1px) 0 0/6px 6px', bd: '1px solid #D8CCB2', sh: 'none', rk: .35, font: 'Georgia, serif', tf: 'Georgia, serif' },
  { id: 'brutal', name: 'Нео-брутал', day: true, k: 'bars', ic: 'block', tb: 'block', bg: '#FFF6E0', card: '#FFFFFF', text: '#111111', muted: '#444444', acc: '#FFC93C', acct: '#111111',
    bd: '2.5px solid #111', sh: '4px 4px 0 #111', rk: .55, tf: 'ui-monospace, Menlo, monospace',
    extra: ' .go, .sm, .composer button, .chip.on { border: 2.5px solid #111; box-shadow: 3px 3px 0 #111; } :is(.go, .sm, .act, .row, .chip):active { transform: translate(3px, 3px); box-shadow: 0 0 0 #111; }' },
  { id: 'glass', name: 'Стекло', day: true, k: 'orb', ic: 'duo', tb: 'pill', bg: '#EEF0FF', card: 'rgba(255,255,255,.55)', text: '#1E2340', muted: '#525877', acc: '#4F5FF0', acct: '#FFFFFF',
    bd: '1px solid rgba(255,255,255,.85)', sh: '0 8px 24px rgba(60,70,160,.10)', blur: 'blur(14px)', rk: 1.15, tabbg: 'rgba(255,255,255,.6)',
    deco: 'radial-gradient(30% 30% at 30% 30%, #FFC6E5, transparent), radial-gradient(35% 35% at 70% 40%, #BFD4FF, transparent), radial-gradient(35% 35% at 45% 75%, #DCCBFF, transparent)',
    decoIn: '-40%', decoAn: 'st-drift 14s ease-in-out infinite alternate' },
  { id: 'notebook', name: 'Тетрадь', day: true, k: 'dots', ic: 'line', tb: 'line', bg: '#FFFFFF', card: 'rgba(255,255,255,.9)', text: '#1F2A44', muted: '#4F5B77', acc: '#2B59C3', acct: '#FFFFFF',
    bgimg: 'linear-gradient(90deg, transparent 10px, rgba(220,60,60,.4) 10px, rgba(220,60,60,.4) 12px, transparent 12px), linear-gradient(rgba(80,130,200,.15) 1px, transparent 1px) 0 0/18px 18px, linear-gradient(90deg, rgba(80,130,200,.15) 1px, transparent 1px) 0 0/18px 18px',
    bd: '1.5px dashed #8FAAD3', sh: 'none', rk: .25, font: '"Trebuchet MS", system-ui, sans-serif', tf: '"Trebuchet MS", system-ui, sans-serif' },
  { id: 'minimal', name: 'Минимал', day: true, k: 'wave', ic: 'mono', tb: 'dot', bg: '#FFFFFF', card: '#FFFFFF', text: '#111111', muted: '#666666', acc: '#111111', acct: '#FFFFFF',
    bd: '1px solid #E5E5E5', sh: 'none', rk: .65 },
  { id: 'mint', name: 'Мята', day: true, k: 'blob', ic: 'fill', tb: 'pill', bg: '#ECF7F1', card: '#FFFFFF', text: '#12352A', muted: '#4A6A5E', acc: '#1F8A68', acct: '#FFFFFF',
    bd: '0', sh: '0 6px 18px rgba(30,120,90,.10)', rk: 1.35, font: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', tf: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif' },
  { id: 'nordic', name: 'Скандинавия', day: true, k: 'scan', ic: 'line', tb: 'dot', bg: '#EFEBE4', card: '#F8F6F2', text: '#2E3430', muted: '#5E655F', acc: '#4F6F58', acct: '#FFFFFF',
    bd: '1px solid #DDD5C9', sh: 'none', rk: .8, font: '"Avenir Next", Avenir, system-ui, sans-serif', tf: '"Avenir Next", Avenir, system-ui, sans-serif' },
  { id: 'neumo', name: 'Неоморфизм', day: true, k: 'ring', ic: 'duo', tb: 'pill', bg: '#E4E8EE', card: '#E4E8EE', text: '#33394A', muted: '#5A6274', acc: '#3F66A0', acct: '#FFFFFF',
    bd: '0', sh: '6px 6px 12px #C3C8D0, -6px -6px 12px #FFFFFF', rk: 1.1, tabbg: '#E4E8EE' },
  { id: 'journal', name: 'Журнал', day: true, k: 'cursor', ic: 'mono', tb: 'line', bg: '#FFFFFF', card: '#FFFFFF', text: '#111111', muted: '#555555', acc: '#C81D35', acct: '#FFFFFF',
    bd: '0', sh: 'inset 0 3px 0 #111', rk: 0, tf: 'Georgia, "Times New Roman", serif',
    extra: ' h1 { letter-spacing: -.02em; } .card h3, .sec h2 { text-transform: uppercase; letter-spacing: .06em; font-size: 12px; }' },
  { id: 'lavender', name: 'Лаванда', day: true, k: 'orbit', ic: 'duo', tb: 'pill', bg: '#F6F2FF', card: '#FFFFFF', text: '#2A2140', muted: '#5F5579', acc: '#6E3FE0', acct: '#FFFFFF',
    bgimg: 'linear-gradient(180deg, #F1EAFF, #FCFAFF 60%)', bd: '1px solid #E6DCFA', sh: '0 4px 14px rgba(110,70,200,.08)', rk: 1.05 },
  { id: 'terra', name: 'Терракота', day: true, k: 'blob', ic: 'fill', tb: 'dot', bg: '#F5ECE1', card: '#FFF9F2', text: '#3A2A20', muted: '#68554A', acc: '#A9471F', acct: '#FFFFFF',
    bd: '1px solid #E6D2BD', sh: 'none', rk: 1, tf: 'Georgia, serif',
    extra: ' :is(.card, .act, .row, .go, .job, .bub.a) { border-radius: 22px 8px 22px 8px; }' },
  // ---------- ночь ----------
  { id: 'graphite', name: 'Графит и оранж', day: false, k: 'spark', ic: 'duo', tb: 'pill', bg: '#1F1E1C', card: '#2A2826', text: '#F0EBE3', muted: '#ABA398', acc: '#E8834A', acct: '#1F1E1C',
    bd: '1px solid #3A3733', sh: 'none', rk: 1, tf: 'Georgia, serif' },
  { id: 'midnight', name: 'Полночь', day: false, k: 'ring', ic: 'glow', tb: 'glow', bg: '#0B1020', card: '#121A30', text: '#E6F1FF', muted: '#93A3C2', acc: '#3FD0FF', acct: '#04121C',
    bgimg: 'radial-gradient(120% 50% at 50% 0%, rgba(63,208,255,.14), transparent 60%)', bd: '1px solid #22304F', sh: 'none', rk: .9,
    extra: ' .go, .act.chat { box-shadow: 0 0 18px rgba(63,208,255,.35); }' },
  { id: 'terminal', name: 'Терминал', day: false, k: 'cursor', ic: 'line', tb: 'line', bg: '#040804', card: '#0A130A', text: '#B9F5B9', muted: '#76B676', acc: '#39E46A', acct: '#031003',
    bd: '1px solid #1F3D1F', sh: 'none', rk: .1, font: 'ui-monospace, Menlo, monospace', tf: 'ui-monospace, Menlo, monospace',
    crt: 'repeating-linear-gradient(0deg, rgba(0,0,0,.22) 0 1px, transparent 1px 3px)', extra: ' body { text-shadow: 0 0 6px rgba(57,228,106,.2); }' },
  { id: 'aurora', name: 'Аврора', day: false, k: 'orb', ic: 'duo', tb: 'glow', bg: '#0E0F1A', card: 'rgba(22,24,44,.62)', text: '#EDEBFF', muted: '#A8A6C8', acc: '#6FE8C0', acct: '#06201A',
    bd: '1px solid rgba(255,255,255,.08)', sh: 'none', blur: 'blur(14px)', rk: 1.15, tabbg: 'rgba(14,15,26,.7)',
    deco: 'radial-gradient(30% 22% at 30% 20%, rgba(111,232,192,.42), transparent), radial-gradient(35% 25% at 70% 30%, rgba(140,90,255,.38), transparent), radial-gradient(30% 20% at 50% 80%, rgba(60,140,255,.24), transparent)',
    decoIn: '-30%', decoAn: 'st-drift 12s ease-in-out infinite alternate', decoF: 'blur(10px)' },
  { id: 'cosmos', name: 'Космос', day: false, k: 'orbit', ic: 'glow', tb: 'glow', bg: '#07061A', card: '#12102B', text: '#ECE9FF', muted: '#A49FCF', acc: '#A78BFA', acct: '#140B33',
    bd: '1px solid #2A2558', sh: 'none', rk: 1,
    deco: 'radial-gradient(1.2px 1.2px at 20px 30px, #fff, transparent) 0 0/330px 200px, radial-gradient(1px 1px at 90px 120px, #fff, transparent) 0 0/330px 200px, radial-gradient(1.4px 1.4px at 160px 60px, #fff, transparent) 0 0/330px 200px, radial-gradient(1px 1px at 250px 160px, #fff, transparent) 0 0/330px 200px, radial-gradient(1.2px 1.2px at 300px 40px, #fff, transparent) 0 0/330px 200px',
    decoAn: 'st-twinkle 3s ease-in-out infinite alternate' },
  { id: 'oled', name: 'OLED', day: false, k: 'dots', ic: 'mono', tb: 'dot', bg: '#000000', card: '#0D0D0D', text: '#FFFFFF', muted: '#9A9A9A', acc: '#FFFFFF', acct: '#000000',
    bd: '1px solid #1E1E1E', sh: 'none', rk: .75 },
  { id: 'cyber', name: 'Кибер', day: false, k: 'glitch', ic: 'glow', tb: 'line', bg: '#0D0221', card: '#160A33', text: '#F5F0FF', muted: '#B7A6DA', acc: '#00E5FF', acct: '#0D0221',
    bd: '1px solid #FF2E88', sh: 'none', rk: 0, tf: 'ui-monospace, Menlo, monospace',
    extra: ' :is(.card, .act, .row, .go, .job) { clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }' },
  { id: 'forest', name: 'Лес', day: false, k: 'blob', ic: 'fill', tb: 'pill', bg: '#0F1A14', card: '#16251C', text: '#E4F1E8', muted: '#97B3A0', acc: '#7BC88F', acct: '#0C1A11',
    bd: '1px solid #24392C', sh: 'none', rk: 1.15, font: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', tf: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif' },
  { id: 'gold', name: 'Уголь и золото', day: false, k: 'scan', ic: 'line', tb: 'line', bg: '#121212', card: '#1A1A1A', text: '#EDE6D6', muted: '#A79C86', acc: '#D4AF6A', acct: '#16120A',
    bd: '1px solid #4A3E26', sh: 'none', rk: .25, tf: 'Georgia, serif', extra: ' .go { background: linear-gradient(135deg, #E9C987, #B8914A); }' },
  { id: 'choco', name: 'Шоколад', day: false, k: 'wave', ic: 'fill', tb: 'pill', bg: '#1E1512', card: '#2A1E19', text: '#F3E7DC', muted: '#BFA897', acc: '#E3A16F', acct: '#24160F',
    bd: '0', sh: '0 6px 16px rgba(0,0,0,.35)', rk: 1.05 },
  { id: 'deep', name: 'Глубина', day: false, k: 'ripple', ic: 'duo', tb: 'glow', bg: '#03141A', card: '#0B2F3A', text: '#DDF6FF', muted: '#8FBFCE', acc: '#3EC6E0', acct: '#03141A',
    bgimg: 'linear-gradient(180deg, #082A34, #03141A 70%)', bd: '1px solid #12485A', sh: 'none', rk: .95,
    deco: 'radial-gradient(circle at 40px 40px, rgba(120,220,255,.22) 3px, transparent 4px) 0 0/330px 180px, radial-gradient(circle at 200px 120px, rgba(120,220,255,.18) 5px, transparent 6px) 0 0/330px 180px, radial-gradient(circle at 280px 60px, rgba(120,220,255,.16) 2px, transparent 3px) 0 0/330px 180px',
    decoIn: '0 0 -100% 0', decoAn: 'st-rise 14s linear infinite' },
  { id: 'ink', name: 'Чернила', day: false, k: 'bars', ic: 'line', tb: 'dot', bg: '#1B1F2A', card: '#232836', text: '#E8EAF0', muted: '#A2A9BC', acc: '#8FB3FF', acct: '#121725',
    bd: '1.5px dashed #46506B', sh: 'none', rk: .5, font: 'Georgia, serif', tf: 'Georgia, serif' },
];
export const STYLE_IDS = new Set(['std', ...STYLES.map((s) => s.id)]);

// «Стандарт» — как было: цвета из .t-dark / .t-light (app.js)
const BASE = `
  /* у каждого стиля все переменные свои: превью стиля внутри окна с другим стилем ничего не наследует */
  :root, [data-sty="std"] { --font: ${FONT}; --tf: var(--font); --rk: 1; --acct: #fff; --bd: 0; --sh: none; --blur: none; --bgimg: none;
    --deco: none; --deco-in: 0; --deco-an: none; --deco-f: none; --crt: none; --tabbg: var(--card); }
  body { font-family: var(--font); background: var(--bgimg, none), var(--bg); }
  h1, h2 { font-family: var(--tf); }
  body::before { content: ''; position: fixed; inset: var(--deco-in, 0); z-index: -1; pointer-events: none; background: var(--deco, none); animation: var(--deco-an, none); filter: var(--deco-f, none); }
  body::after { content: ''; position: fixed; inset: 0; z-index: 60; pointer-events: none; background: var(--crt, none); }
  [data-sty]:not([data-sty="std"]) :is(.card, .act, .row, .ib, .tt, .bub.a, .job, .qrow, .mmenu, .st3, .fire, .lang, .mode, .seg, .tile2, .face, .stc, .key:not(.ghost)) {
    border: var(--bd); box-shadow: var(--sh); -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur); }
  [data-sty]:not([data-sty="std"]) form .row { border: 0; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; } /* строка «Запомнить пароль» в окне входа */
  .tabs { background: var(--tabbg, var(--card)); -webkit-backdrop-filter: var(--blur); backdrop-filter: var(--blur); }
  @keyframes st-drift { from { transform: translate(-6%, -4%) rotate(0); } to { transform: translate(6%, 5%) rotate(20deg); } }
  @keyframes st-twinkle { from { opacity: .35; } to { opacity: 1; } }
  @keyframes st-rise { from { transform: translateY(0); } to { transform: translateY(-50%); } }
`;

// значки: .sb — основа, .sd — детали (линии поверх основы), .sl — линии вне основы, .st — буквы.
// Вид задаётся числами (переменные наследуются от ближайшего — превью стиля внутри окна с другим стилем не путается),
// а цвет берётся на месте: у неактивной вкладки --accent приглушён.
//   --m: 100% — цветом текста (mono) · --f: сколько заливки · --k: 100% — чёрная обводка (брутал) · --w: 100% — детали цветом
//   текста на акценте (залитые) · --sw: толщина контура · --g: 100% — свечение
const ICONS = `
  :root, [data-ico="fill"] { --m: 0%; --f: 100%; --k: 0%; --w: 100%; --sw: 0; --g: 0%; }
  [data-ico="line"] { --m: 0%; --f: 0%; --k: 0%; --w: 0%; --sw: 2.2; --g: 0%; }
  [data-ico="glow"] { --m: 0%; --f: 0%; --k: 0%; --w: 0%; --sw: 2.2; --g: 100%; }
  [data-ico="duo"] { --m: 0%; --f: 22%; --k: 0%; --w: 0%; --sw: 2; --g: 0%; }
  [data-ico="mono"] { --m: 100%; --f: 0%; --k: 0%; --w: 0%; --sw: 2.2; --g: 0%; }
  [data-ico="block"] { --m: 0%; --f: 100%; --k: 100%; --w: 0%; --sw: 2.4; --g: 0%; }
  .sb { --c: color-mix(in srgb, currentColor var(--m), var(--accent)); fill: color-mix(in srgb, var(--c) var(--f), transparent);
    stroke: color-mix(in srgb, #111 var(--k), var(--c)); stroke-width: var(--sw); }
  :is(.sd, .sl, .st) { --c: color-mix(in srgb, currentColor var(--m), var(--accent)); }
  .sd { fill: none; stroke: color-mix(in srgb, #111 var(--k), color-mix(in srgb, var(--acct) var(--w), var(--c))); }
  .st { fill: color-mix(in srgb, #111 var(--k), color-mix(in srgb, var(--acct) var(--w), var(--c))); }
  .sl { fill: none; stroke: color-mix(in srgb, #111 var(--k), var(--c)); }
  :is(.ico, .tab, .ib, .stc) svg { filter: drop-shadow(0 0 4px color-mix(in srgb, var(--accent) var(--g), transparent)); }
`;

// нижние вкладки: неактивные — приглушённые, активная — по стилю
const TABS = `
  .tab:not(.on) { --accent: var(--muted); --acct: var(--card); }
  .tab svg { transition: transform .2s, filter .2s; } .tab.on svg { transform: translateY(-1px); }
  .tab.on { color: var(--text); }
  :is(html[data-tbs="pill"] .tabs, .stt[data-tb="pill"]) .tab svg { box-sizing: content-box; padding: 3px 12px; border-radius: 14px; }
  :is(html[data-tbs="pill"] .tabs, .stt[data-tb="pill"]) .tab.on svg { background: color-mix(in srgb, var(--accent) 18%, transparent); }
  :is(html[data-tbs="line"] .tabs, .stt[data-tb="line"]) .tab { position: relative; } :is(html[data-tbs="line"] .tabs, .stt[data-tb="line"]) .tab.on::before { content: ''; position: absolute; top: -7px; left: 22%; right: 22%; height: 3px; border-radius: 0 0 3px 3px; background: var(--accent); }
  :is(html[data-tbs="dot"] .tabs, .stt[data-tb="dot"]) .tab.on::after { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--accent); margin-top: -1px; }
  :is(html[data-tbs="block"] .tabs, .stt[data-tb="block"]) .tab.on { background: var(--card); border: 2px solid #111; box-shadow: 3px 3px 0 #111; border-radius: 10px; margin: 0 2px; }
  :is(html[data-tbs="glow"] .tabs, .stt[data-tb="glow"]) .tab.on svg { filter: drop-shadow(0 0 6px var(--accent)); } :is(html[data-tbs="glow"] .tabs, .stt[data-tb="glow"]) .tab.on { color: var(--accent); }
`;

// «ИИ думает»: <span class="th"><i></i><i></i><i></i></span>, размер — font-size (1em)
const THINK = `
  .th { position: relative; display: inline-block; width: 1em; height: 1em; font-size: 26px; flex: none; }
  .th i { position: absolute; display: none; }
  .th:is([data-k="spark"], html[data-thk="spark"] :not([data-k])) i:nth-child(1) { display: block; inset: .12em; background: var(--accent); clip-path: ${STAR}; animation: th-sp 2.8s cubic-bezier(.65,0,.35,1) infinite; }
  .th:is([data-k="spark"], html[data-thk="spark"] :not([data-k])) i:nth-child(2) { display: block; width: .3em; height: .3em; left: .35em; top: -.08em; background: var(--accent); opacity: .7; clip-path: ${STAR}; transform-origin: .15em .58em; animation: th-spin 2.8s linear infinite; }
  .th:is([data-k="spark"], html[data-thk="spark"] :not([data-k])) i:nth-child(3) { display: block; inset: 0; border-radius: 50%; background: var(--accent); opacity: .15; animation: th-pulse 2.8s ease-in-out infinite; }
  .th:is([data-k="dots"], [data-k="wave"], html:is([data-thk="dots"], [data-thk="wave"]) :not([data-k])) i { display: block; width: .23em; height: .23em; border-radius: 50%; background: var(--accent); top: .38em; animation: th-bounce 1.2s ease-in-out infinite; }
  .th:is([data-k="wave"], html[data-thk="wave"] :not([data-k])) i { animation-name: th-fade; width: .2em; height: .2em; }
  .th:is([data-k="dots"], [data-k="wave"], html:is([data-thk="dots"], [data-thk="wave"]) :not([data-k])) i:nth-child(1) { left: .04em; } .th:is([data-k="dots"], [data-k="wave"], html:is([data-thk="dots"], [data-thk="wave"]) :not([data-k])) i:nth-child(2) { left: .38em; animation-delay: .15s; }
  .th:is([data-k="dots"], [data-k="wave"], html:is([data-thk="dots"], [data-thk="wave"]) :not([data-k])) i:nth-child(3) { left: .73em; animation-delay: .3s; }
  .th:is([data-k="bars"], html[data-thk="bars"] :not([data-k])) i { display: block; width: .19em; bottom: .15em; height: .62em; background: var(--accent); border-radius: .08em; transform-origin: bottom; animation: th-bar 1s ease-in-out infinite; }
  .th:is([data-k="bars"], html[data-thk="bars"] :not([data-k])) i:nth-child(1) { left: .12em; } .th:is([data-k="bars"], html[data-thk="bars"] :not([data-k])) i:nth-child(2) { left: .42em; animation-delay: .15s; } .th:is([data-k="bars"], html[data-thk="bars"] :not([data-k])) i:nth-child(3) { left: .73em; animation-delay: .3s; }
  .th:is([data-k="ring"], html[data-thk="ring"] :not([data-k])) i:nth-child(1) { display: block; inset: .08em; border-radius: 50%; border: .12em solid color-mix(in srgb, var(--accent) 22%, transparent); border-top-color: var(--accent); animation: th-spin .9s linear infinite; box-shadow: 0 0 .38em color-mix(in srgb, var(--accent) 40%, transparent); }
  .th:is([data-k="orb"], html[data-thk="orb"] :not([data-k])) i:nth-child(1) { display: block; inset: .08em; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #fff, var(--accent) 55%, transparent 72%); animation: th-orb 2.4s ease-in-out infinite; }
  .th:is([data-k="cursor"], html[data-thk="cursor"] :not([data-k])) i:nth-child(1) { display: block; left: .3em; top: .15em; width: .38em; height: .7em; background: var(--accent); animation: th-blink 1s steps(1) infinite; }
  .th:is([data-k="scan"], html[data-thk="scan"] :not([data-k])) i:nth-child(1) { display: block; left: 0; right: 0; top: .46em; height: .08em; background: color-mix(in srgb, var(--accent) 25%, transparent); }
  .th:is([data-k="scan"], html[data-thk="scan"] :not([data-k])) i:nth-child(2) { display: block; top: .35em; height: .3em; width: .38em; border-radius: .15em; background: var(--accent); box-shadow: 0 0 .38em var(--accent); animation: th-scan 1.6s ease-in-out infinite alternate; }
  .th:is([data-k="blob"], html[data-thk="blob"] :not([data-k])) i:nth-child(1) { display: block; inset: .12em; background: var(--accent); animation: th-blob 3s ease-in-out infinite; }
  .th:is([data-k="orbit"], html[data-thk="orbit"] :not([data-k])) i:nth-child(1) { display: block; left: .38em; top: .38em; width: .23em; height: .23em; border-radius: 50%; background: var(--accent); }
  .th:is([data-k="orbit"], html[data-thk="orbit"] :not([data-k])) i:nth-child(n+2) { display: block; left: .42em; top: 0; width: .19em; height: .19em; border-radius: 50%; background: var(--accent); transform-origin: .095em .5em; animation: th-spin 1.4s linear infinite; }
  .th:is([data-k="orbit"], html[data-thk="orbit"] :not([data-k])) i:nth-child(3) { animation-duration: 2.3s; opacity: .55; }
  .th:is([data-k="ripple"], html[data-thk="ripple"] :not([data-k])) i { display: block; inset: 0; border-radius: 50%; border: .08em solid var(--accent); animation: th-ripple 1.8s ease-out infinite; }
  .th:is([data-k="ripple"], html[data-thk="ripple"] :not([data-k])) i:nth-child(2) { animation-delay: .6s; } .th:is([data-k="ripple"], html[data-thk="ripple"] :not([data-k])) i:nth-child(3) { animation-delay: 1.2s; }
  .th:is([data-k="glitch"], html[data-thk="glitch"] :not([data-k])) i { display: block; left: .08em; right: .08em; height: .19em; }
  .th:is([data-k="glitch"], html[data-thk="glitch"] :not([data-k])) i:nth-child(1) { top: .19em; background: #FF2E88; animation: th-gl .9s steps(2) infinite; }
  .th:is([data-k="glitch"], html[data-thk="glitch"] :not([data-k])) i:nth-child(2) { top: .42em; background: var(--accent); animation: th-gl .7s steps(2) infinite reverse; }
  .th:is([data-k="glitch"], html[data-thk="glitch"] :not([data-k])) i:nth-child(3) { top: .65em; background: #fff; opacity: .7; animation: th-gl 1.1s steps(3) infinite; }
  @keyframes th-sp { 0% { transform: rotate(0) scale(.82); } 50% { transform: rotate(90deg) scale(1.06); } 100% { transform: rotate(180deg) scale(.82); } }
  @keyframes th-spin { to { transform: rotate(360deg); } }
  @keyframes th-pulse { 0%, 100% { transform: scale(.7); opacity: .08; } 50% { transform: scale(1.1); opacity: .22; } }
  @keyframes th-bounce { 0%, 60%, 100% { transform: translateY(0); } 30% { transform: translateY(-.23em); } }
  @keyframes th-fade { 0%, 60%, 100% { opacity: .25; transform: scale(.8); } 30% { opacity: 1; transform: scale(1.15); } }
  @keyframes th-bar { 0%, 100% { transform: scaleY(.3); } 50% { transform: scaleY(1); } }
  @keyframes th-orb { 0%, 100% { transform: scale(.8); filter: hue-rotate(0); } 50% { transform: scale(1.08); filter: hue-rotate(40deg); } }
  @keyframes th-blink { 50% { opacity: 0; } }
  @keyframes th-scan { from { left: 0; } to { left: .62em; } }
  @keyframes th-blob { 0%, 100% { border-radius: 50% 40% 55% 45%; transform: scale(.85) rotate(0); } 50% { border-radius: 40% 55% 45% 55%; transform: scale(1.05) rotate(40deg); } }
  @keyframes th-ripple { from { transform: scale(.2); opacity: 1; } to { transform: scale(1); opacity: 0; } }
  @keyframes th-gl { 0% { transform: translateX(0); } 50% { transform: translateX(.12em); } 100% { transform: translateX(-.12em); } }
  @media (prefers-reduced-motion: reduce) { .th i, body::before { animation-duration: 6s !important; } }
`;
export const THINK_HTML = '<span class="th" aria-hidden="true"><i></i><i></i><i></i></span>';

const v = (k, x) => (x == null ? '' : `${k}: ${x}; `);
function styleRule(s) {
  const mix = (p) => `color-mix(in srgb, ${s.text} ${p}%, ${s.card.startsWith('rgba') ? s.bg : s.card})`;
  return `  [data-sty="${s.id}"] { ${v('--bg', s.bg)}${v('--card', s.card)}${v('--text', s.text)}${v('--muted', s.muted)}${v('--accent', s.acc)}${v('--icon', s.acc)}${v('--acct', s.acct)}`
    + `--field: ${mix(5)}; --line: ${mix(18)}; --soft: ${mix(9)}; --key: ${mix(9)}; `
    + `${v('--bd', s.bd)}${v('--sh', s.sh)}${v('--blur', s.blur || 'none')}${v('--rk', s.rk)}${v('--font', s.font || FONT)}${v('--tf', s.tf || s.font || FONT)}${v('--bgimg', s.bgimg || 'none')}`
    + `${v('--deco', s.deco || 'none')}${v('--deco-in', s.decoIn || '0')}${v('--deco-an', s.decoAn || 'none')}${v('--deco-f', s.decoF || 'none')}${v('--crt', s.crt || 'none')}${v('--tabbg', s.tabbg || 'var(--card)')}}\n`
    + (s.extra ? s.extra.split(/(?<=\})/).filter((x) => x.trim()).map((r) => {
      const [sel, body] = [r.slice(0, r.indexOf('{')).trim(), r.slice(r.indexOf('{'))];
      return `  ${sel === 'body' ? `html[data-sty="${s.id}"] body` : `[data-sty="${s.id}"] :is(${sel})`} ${body.trim()}\n`;
    }).join('') : '');
}
export const STYLE_CSS = BASE + ICONS + TABS + THINK + STYLES.map(styleRule).join('');

// данные для окна: какой стиль ставит какие атрибуты
export const STYLE_META = [{ id: 'std', name: 'Стандарт', day: null, k: 'spark', ic: 'fill', tb: 'plain' }, ...STYLES]
  .map((s) => ({ id: s.id, name: s.name, day: s.day, k: s.k, ic: s.ic, tb: s.tb }));

// Стили окна в CSS страницы: скругления — по множителю стиля (--rk), шрифт — стиля (--font),
// текст на акцентном фоне — цветом стиля (--acct: у жёлтого/белого/неонового акцента он тёмный)
export function styleize(html) {
  return html.replace(/<style>([\s\S]*?)<\/style>/, (m, css) => '<style>' + css
    .replace(/((?:border(?:-[a-z]+)*-radius)\s*:\s*)([^;}]+)/g, (x, p, val) => p + val.replace(/(\d*\.?\d+)px/g, 'calc($1px * var(--rk, 1))'))
    .replace(/system-ui, sans-serif/g, 'var(--font)')
    .replace(/\{[^{}]*\}/g, (r) => (/background:\s*var\(--accent\)/.test(r) ? r.replace(/color:\s*#fff\b/g, 'color: var(--acct)') : r))
    + STYLE_CSS + '</style>');
}

// Код окна: применить стиль (атрибуты на body и на превью). Тема день/ночь: у каждой свой выбранный стиль.
export const STYLE_JS = `
  var STY = ${JSON.stringify(STYLE_META)};
  function styDark() { var t = null; try { t = localStorage.getItem('theme'); } catch (e) {} var tg = window.Telegram && window.Telegram.WebApp;
    return t ? t === 'dark' : !(tg && tg.colorScheme === 'light') && !(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches && !tg); }
  function styOf(id) { for (var i = 0; i < STY.length; i++) if (STY[i].id === id) return STY[i]; return STY[0]; }
  function styPick(dark) { var id = 'std'; try { id = localStorage.getItem(dark ? 'snight' : 'sday') || 'std'; } catch (e) {} var s = styOf(id); return s.day === (dark ? true : false) ? STY[0] : s; }
  function styApply(el, s) { el.setAttribute('data-sty', s.id); el.setAttribute('data-thk', s.k); el.setAttribute('data-ico', s.ic); el.setAttribute('data-tbs', s.tb); }
`;

// /theme.js — первым в <head> каждого окна: тема и стиль ставятся на <html> ДО первой отрисовки.
// Иначе при переходе ИИ ↔ Слова сначала рисовалась тёмная «заготовка», а потом нужный стиль — мелькал тёмный экран.
export const THEME_BOOT_JS = `(function () {${STYLE_JS}
  var d = document.documentElement, dark = styDark();
  d.className = dark ? 't-dark' : 't-light';
  styApply(d, styPick(dark));
})();`;
