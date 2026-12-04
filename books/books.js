// Книги: загрузка PDF через бота (обработка на GitHub), страницы и параграфы по запросу,
// страницы к домашке/проекту по кнопке «▶️ Начать».
import { esc, subjName, subjIc } from '../src/render.js';
import { todayISO, addDays } from '../src/time.js';
import { stem } from './stem.js';

const kb = (rows) => ({ inline_keyboard: rows });
const decorateFree = (m) => m;
const btn = (text, data) => ({ text, callback_data: data });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const CHANNEL_HELP = 'Как подключить канал:\n1. Создай закрытый канал (любое название, например «Книги»).\n'
  + '2. Канал → Управление → Администраторы → Добавить → найди этого бота.\n3. Оставь право «Публикация сообщений» и сохрани.\n'
  + 'Бот сам поймёт, что его добавили, и напишет сюда.';

export const BOOKS_LIMIT = 2 * 1024 ** 3; // 2 ГБ на все книги
// Версия обработки книг (book.py, rules.py, library.py). Поменял обработку — подними: после выкладки бот САМ
// перечитает все книги (тихо, одно сообщение в конце), владельцу не нужно жать «🔄 Обновить все книги».
export const BOOK_V = '05.12';
// Какие книги перечитать при этой версии (владелец, 30.11: «не запускай проверку всех книг, а только тех, с которыми
// следует поработать; все — только когда накопились задачи, и предупреждать меня»). Пусто — все книги.
// 29.11-t: упражнения-формулы — алгебра и геометрия. 30.11: конец темы без колонтитула — биология (жалоба «не то»);
// остальные книги получат это при следующем общем перечитывании.
export const BOOK_V_ONLY = ['mx1nlcstxo9', 'mx23o2lowcv'];
// каналов для картинок (основной + дополнительные): Telegram ограничивает скорость в каждом канале отдельно
export const MAX_CHANNELS = 10;
const TG_LIMIT = 20 * 1024 * 1024;        // столько бот может скачать из Telegram
const MAX_PAGES = 40;                     // больше за раз не присылаем

// Названия предметов: как предмет зовётся на сайте → как его можно писать
export const SUBJECT_ALIASES = [
  [/^алгеб/i, ['алгебра', 'алг', 'algebra']],
  [/^геом/i, ['геометрия', 'геом', 'geometriya']],
  [/^анг/i, ['английский', 'англ', 'английский язык', 'english', 'ingliz tili']],
  [/^рус/i, ['русский', 'рус', 'русский язык', 'rus tili']],
  [/^узб\.?\s*яз/i, ['узбекский', 'узб', 'узбекский язык', 'ona tili', "o'zbek tili"]],
  [/^лит/i, ['литература', 'лит', 'adabiyot']],
  [/^ист.*узб/i, ['история узбекистана', 'история узб', 'ист узб', "o'zbekiston tarixi"]],
  [/^вс/i, ['всемирная история', 'всемирная', 'всемир', 'история', 'ист', 'вс ист', 'jahon tarixi']],
  [/^геог/i, ['география', 'гео', 'geografiya']],
  [/^биол/i, ['биология', 'био', 'biologiya']],
  [/^физика/i, ['физика', 'fizika']],
  [/^хим/i, ['химия', 'хим', 'kimyo']],
  [/^информ/i, ['информатика', 'инфа', 'informatika']],
  [/^физ-?ра|^физк/i, ['физра', 'физкультура', 'физ-ра', 'jismoniy tarbiya']],
  [/^воспит/i, ['воспитание', 'воспит', 'tarbiya']],
  [/^ндп/i, ['ндп']],
  [/^огп/i, ['огп']],
  [/^уб$/i, ['уб']],
];

// точку между цифрами оставляем: «4.17» — номер задания
export const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ‘’`]/g, "'")
  .replace(/(\d)[.,](?=\d)/g, '$1\u0000').replace(/[_.,]+/g, ' ').replace(/\u0000/g, '.').replace(/\s+/g, ' ').trim();

// Номера заданий: «245», «4.17». Диапазон «10-30», «4.17-4.20» (или «4.17-20»).
const TNUM = '(\\d{1,4}(?:\\.\\d{1,3})?)';
const numKey = (n) => String(n).split('.').map(Number);
function inTaskRange(n, from, to) {
  const k = numKey(n), a = numKey(from), b = numKey(to ?? from);
  if (k.length !== a.length || k.length !== b.length) return false;
  const cmp = (x, y) => (x[0] - y[0]) || ((x[1] || 0) - (y[1] || 0));
  return cmp(k, a) >= 0 && cmp(k, b) <= 0;
}
function nextTaskNum(n) {
  const k = numKey(n);
  return k.length === 2 ? `${k[0]}.${k[1] + 1}` : String(k[0] + 1);
}
function taskTo(from, to) {
  if (!to) return from;
  if (from.includes('.') && !to.includes('.')) return `${from.split('.')[0]}.${to}`; // 4.17-20 → 4.20
  return to;
}

// ---------- запрос к книге в свободной форме ----------
// «рус стр 51», «стр 51 русский язык», «страница 51 рус», «п1-4», «стр 51, 53», «№1-2, 5-7»,
// «гл2 т1», «п24 вопросы, п25 вопросы», «стр 56 перо, стр 57 перо, дом 1-2, 5-7».
// Части через запятую наследуют то, что было раньше (книгу, страницу, значок, вид номера).
const KW = [
  ['page', /^(?:стр|страниц[аыуе]?|бет|bet|page|pages)$/, /^с$/],
  ['para', /^(?:пп?|пар|параграф\S*|тем[аыеу]|урок\S*|mavzu|dars)$/, /^т$/],
  ['ch', /^(?:гл|глав[аыеу]|раздел\S*|bob|qism|часть|част[иь])$/],
  ['task', /^(?:упр|упражнени\S*|задани\S*|задач\S*|зад|номер\S*|mashq|topshiriq\S*|н)$/, /^з$/],
];
const QWORD = /^(?:вопрос\S*|savol\S*)$/;
// Блоки-чтение темы (book.py: rules.NAMED): «п2 для размышления», «п3 сокровищница мудрости»
export const XBLOCKS = { think: 'Для размышления', wise: 'Сокровищница мудрости', vocab: 'Vocabulary' };
// «стр 24 vocab» (английский, 04.12): раздел VOCABULARY страницы — заголовок и упражнение со словами (book.py: vocab_crops)
const XWORD = [['think', /^(?:размышлен\S*|размышля\S*)$/], ['wise', /^(?:сокровищ\S*|мудрост\S*)$/], ['vocab', /^(?:vocab\S*|вокаб\S*|словар\S*)$/]];
const RANGE_WORD = /^(?:по|до)$/;
const STOP = new Set(['для', 'язык', 'яз', 'языку', 'тили', 'tili', 'книга', 'книги', 'книгу', 'книге', 'учебник', 'учебника', 'учебнике', 'по', 'из', 'в', 'на', 'и', 'а', 'с',
  'мне', 'дай', 'скинь', 'кинь', 'покажи', 'пришли', 'отправь', 'надо', 'нужно', 'нужна', 'нужен', 'пж', 'пожалуйста', 'плиз', 'please', 'задали', 'дз', 'домашка',
  'что', 'где', 'то', 'там', 'это', 'еще', 'ещё', 'тоже', 'плз', 'пжл', 'фото', 'скрин', 'сфоткай']);
const TOK = /(§|№|#)|(\d{1,4}(?:\.\d{1,3})?)(?:\s*[-–—]\s*(\d{1,4}(?:\.\d{1,3})?))?|([a-zа-я']+)/g;

function kwOf(word, nextIsNum) {
  for (const [kind, long, short] of KW) {
    if (long.test(word)) return kind;
    if (short && nextIsNum && short.test(word)) return kind;
  }
  return null;
}

// Запросы со значками по порядку слов: страница («стр 57», «страница 57», «с 57»), за ней значки («перо», «дом»),
// за значком — номера заданий с этим значком («дом 1-2, 5-7»). Значок до страницы — к следующей странице.
// → [{ from, to, icon, task?, taskTo? }] (пусто — значков в тексте нет)
// Кнопки под картинкой ответа: «👍» (нажата — «👍 ✓», ещё раз — снимается) и «❌ не то» (с подтверждением)
export const answerKb = (tok, liked) => kb([[btn(liked ? '👍 ✓' : '👍', `blk:${tok}`), btn('❌ не то', `bnt:${tok}`)]]);

export function iconQueries(text, isIcon, { hw = false } = {}) {
  const t0 = norm(text);
  // «п2 вопросы», «№5», «упр 3», «тема…» — не про значки; без «стр/страница» — тоже (30.11: «п2 вопросы узб» стало страницей 2).
  // В тексте домашки из дневника («стр 62 упр. ручка, дом») такие слова бывают — там их пропускаем (hw)
  if (!hw && /[§№]|(?:^|\s)(?:п|пар|параграф|тема|урок|упр|номер|задани[еяй]|задач[аи])\.?(?:\s|\d|$)/.test(t0)) return [];
  if (!/(?:^|\s)(?:стр|страниц[аеуы]?|с|bet|page)\.?(?:\s|\d)/.test(t0)) return [];
  const toks = [...t0.matchAll(/(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?|([a-zа-яё]+)/g)];
  const out = [];
  let page = null, pageKw = false, icon = null, waiting = [], iconTasks = false;
  const addIcon = (w) => {
    if (!page) { waiting.push(w); return; }
    icon = { from: page[0], to: page[1], icon: w };
    out.push(icon);
    iconTasks = false;
  };
  for (const m of toks) {
    if (m[3]) {
      const w = m[3];
      if (/^(?:стр|страниц[аеуы]?|с|bet|page)$/.test(w)) { pageKw = true; icon = null; continue; }
      if (isIcon(w)) { addIcon(w); continue; }
      continue; // предмет, «и», «упр» — пропускаем
    }
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (pageKw || (!icon && !page)) { // номер страницы
      page = [a, Math.max(a, Math.min(b, a + 10))];
      pageKw = false;
      icon = null;
      for (const w of waiting.splice(0)) addIcon(w);
      continue;
    }
    if (icon) { // номера заданий со значком: «дом 1-2, 5-7»
      const q = { from: icon.from, to: icon.to, icon: icon.icon, task: String(a), ...(b !== a ? { taskTo: String(b) } : {}) };
      if (!iconTasks) { Object.assign(icon, q); iconTasks = true; } else out.push(q);
      continue;
    }
    page = [a, Math.max(a, Math.min(b, a + 10))]; // «стр 51, 53» — ещё страница
  }
  return out;
}

// → { words: [{ w, part }], qs: [запросы] } или null. loose — разбор текста домашки: вопросы и значки не ищем
export function parseBookText(text, { loose = false } = {}) {
  const out = { words: [], qs: [] };
  const st = { kind: null, ctx: null, ch: null, iw: [], qn: false, xb: null };
  for (const [pi, raw] of String(text || '').split(/[,;\n]+/).entries()) {
    const t = norm(raw);
    if (!t) continue;
    const toks = [...t.matchAll(TOK)].map((m) => ({ sym: m[1], num: m[2], to: m[3], word: m[4], at: m.index, end: m.index + m[0].length }));
    let pend = null, ctxPending = false, ownCtx = false, words = [], qn = false, xb = null, rangeNext = false, since = 0;
    const loneTasks = []; // задания этой части без страницы — страница может прийти позже («№5 стр 51»)
    const partQs = [];
    for (let i = 0; i < toks.length; i++) {
      const k = toks[i];
      const next = toks[i + 1];
      if (k.sym) { pend = k.sym === '§' ? 'para' : 'task'; continue; }
      if (k.word) {
        const kw = kwOf(k.word, !!next?.num && next.at <= k.end + 1);
        if (kw) { pend = kw; continue; }
        if (!loose && QWORD.test(k.word)) { qn = true; continue; }
        const xw = loose ? null : XWORD.find(([, rx]) => rx.test(k.word));
        if (xw) { xb = xw[0]; continue; }
        if (RANGE_WORD.test(k.word) && next?.num && st.ctx && ['page', 'para'].includes(st.kind) && ctxPending) { rangeNext = true; continue; }
        if (STOP.has(k.word) || k.word.length < 2) continue;
        words.push(out.words.length);
        out.words.push({ w: k.word, part: pi });
        since++;
        continue;
      }
      // число
      let kind = pend;
      pend = null;
      // «92-стр», «18-§», «245-упр»
      if (!kind && next && (next.word || next.sym) && /^\s*[-–]?\s*$/.test(t.slice(k.end, next.at)) && t.slice(k.end, next.at).includes('-')) {
        const kk = next.sym ? (next.sym === '§' ? 'para' : 'task') : kwOf(next.word, false);
        if (kk) { kind = kk; i++; }
      }
      if (!kind && rangeNext) { // «с 5 по 10»
        rangeNext = false;
        if (st.kind === 'page') { st.ctx.to = Math.max(st.ctx.from, Math.min(Number(k.num), st.ctx.from + 60)); continue; }
        if (st.kind === 'para') { st.ctx.paraTo = st.ch && !k.num.includes('.') ? `${st.ch}.${k.num}` : k.num; continue; }
      }
      if (!kind && st.kind) {
        // «дом 1-2» после «стр 57 …» — номера заданий со значком; «стр 51, 53» — ещё страница
        // 01.12, владелец: «стр 86 26» — это стр. 86, задание 26 (а не стр. 26): второе число в той же части — задание
        if (['page', 'para'].includes(st.kind) && (ownCtx ? since || !loose : words.length)) kind = loose ? null : 'task';
        else kind = st.kind === 'ch' ? 'para' : st.kind;
      }
      if (!kind) continue; // просто число в тексте
      if (kind === 'page') {
        const from = Number(k.num.split('.')[0]);
        let to = k.to ? Number(k.to.split('.')[0]) : from;
        if (to < from || to - from > 60) to = from;
        st.ctx = { from, to }; st.ch = null; ctxPending = true; ownCtx = true; since = 0;
      } else if (kind === 'para') {
        const key = (n) => (st.ch && !n.includes('.') ? `${st.ch}.${n}` : n);
        st.ctx = { para: key(k.num), ...(k.to ? { paraTo: key(k.to) } : {}) };
        ctxPending = true; ownCtx = true; since = 0;
      } else if (kind === 'ch') {
        st.ch = k.num.split('.')[0];
        st.ctx = { chapter: st.ch }; ctxPending = true; ownCtx = true;
      } else {
        const q = { ...(st.ctx?.chapter ? {} : st.ctx || {}), task: k.num, ...(k.to ? { taskTo: taskTo(k.num, k.to) } : {}) };
        out.qs.push(q);
        partQs.push(q);
        if (!st.ctx || !ownCtx) loneTasks.push(q);
        ctxPending = false;
      }
      st.kind = kind;
    }
    // слова (значок) и «вопросы» действуют на эту часть и следующие, пока не появятся свои
    if (words.length) st.iw = words;
    if (qn || words.length || ownCtx) st.qn = qn;
    if (xb || words.length || ownCtx) st.xb = xb;
    if (ctxPending) {
      if (loneTasks.length && ownCtx) for (const q of loneTasks) Object.assign(q, st.ctx); // «№5 стр 51»
      else { const q = { ...st.ctx }; out.qs.push(q); partQs.push(q); }
    }
    for (const q of partQs) Object.assign(q, st.iw.length ? { iw: st.iw } : {}, st.qn ? { questions: true } : {}, st.xb ? { block: st.xb } : {});
  }
  if (!out.qs.length) return null;
  out.qs = out.qs.slice(0, 8);
  return out;
}

// Ссылки в тексте задания → список запросов к книге: «стр 51», «п18 №5», «упр 245», «92-стр»
export function parseRefs(text) {
  const r = parseBookText(text, { loose: true });
  return (r?.qs || []).map(({ iw, questions, block, ...q }) => q).slice(0, 6);
}

export const qCode = (q) => `${q.para ? `p${q.para}${q.paraTo ? `~${q.paraTo}` : ''}` : q.from ? `s${q.from}-${q.to}` : q.chapter ? `g${q.chapter}` : ''}`
  + `${q.task ? `t${q.task}${q.taskTo && q.taskTo !== q.task ? `_${q.taskTo}` : ''}` : ''}${q.questions ? 'q' : ''}${q.block ? `x${q.block}` : ''}${q.icon ? `i${q.icon.replace(/[^a-zа-я]/g, '').slice(0, 16)}` : ''}`;
export function qDecode(code) {
  const m = code.match(/^(?:p([\d.]+)(?:~([\d.]+))?|s(\d+)-(\d+)|g(\d+))?(?:t([\d.]+)(?:_([\d.]+))?)?(q)?(?:x(think|wise))?(?:i([a-zа-я]+))?$/);
  if (!m) return null;
  return { ...(m[1] ? { para: m[1] } : {}), ...(m[2] ? { paraTo: m[2] } : {}), ...(m[3] ? { from: +m[3], to: +m[4] } : {}), ...(m[5] ? { chapter: m[5] } : {}),
    ...(m[6] ? { task: m[6] } : {}), ...(m[7] ? { taskTo: m[7] } : {}), ...(m[8] ? { questions: true } : {}), ...(m[9] ? { block: m[9] } : {}), ...(m[10] ? { icon: m[10] } : {}) };
}

// «всемирная_история_10_класс.pdf» → «Всемирная история 10 класс»
export const prettyName = (n) => { const t = String(n || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(); return t ? t[0].toUpperCase() + t.slice(1) : 'Книга'; };
// Хранилище учебников (books/library.py): куда легла книга
export function shelfLine(l) {
  const file = esc(String(l.path || '').split('/').pop().replace(/\.pdf$/i, ''));
  const noYear = l.meta?.subject && !l.meta.year && ['added', 'exists', 'release'].includes(l.st) ? ' <i>(года в книге нет)</i>' : '';
  if (/\/Другое\//.test(l.path || '') && l.st !== 'error') return `${file} <i>(не школьный учебник — в папке «Другое»)</i>`;
  if (l.st === 'added') return file + noYear;
  if (l.st === 'exists') return `${file} <i>(уже было)</i>${noYear}`;
  if (l.st === 'release') return `${file} <i>(больше 95 МБ — в Releases → «Учебники»)</i>${noYear}`;
  if (l.st === 'sort') return `<i>в «Разобрать»: не узнал ${[!l.meta?.subject && 'предмет', !l.meta?.grade && 'класс', !l.meta?.year && 'год'].filter(Boolean).join(', ') || 'название'}</i>`;
  if (l.st === 'big') return '<i>не положил: больше 95 МБ</i>';
  return `<i>не положил: ${esc(String(l.note || 'ошибка').slice(0, 60))}</i>`;
}

// Отчёт о сжатии (books/compress): st done | small | none | kept | error
const SQUEEZE_NAMES = { same: 'повторы', junk: 'служебные данные', glyphs: 'буквы-контуры', round: 'векторы', cmyk: 'CMYK → обычные цвета', photo: 'фото', pack: 'пересжатие' };
const squeezeName = (id) => SQUEEZE_NAMES[id] || id;
// Проверять ли сжатие при повторной обработке: ещё ни разу, или прошлый раз проверка качества не пустила (её с тех пор поправили)
const needSqueeze = (b) => !b.squeeze || (b.squeeze.st === 'kept' && (b.squeeze.cv || 0) < SQUEEZE_CHECK_V);
const SQUEEZE_CHECK_V = 2; // версия проверки качества сжатия (2 — 29.11: сдвиг точки на пиксель не порча)

export function squeezeLine(q) {
  if (q.st === 'done') {
    const ways = (q.ways || []).filter((w) => w.b > 0).map((w) => squeezeName(w.id));
    return `<b>−${sizeMB(q.from - q.to)}</b> (${sizeMB(q.from)} → ${sizeMB(q.to)})${ways.length ? ` · ${esc(ways.join(', '))}` : ''}`;
  }
  if (q.new && (q.st === 'none' || q.st === 'small')) return '<i>пока не умею сжимать такое</i>';
  if (q.st === 'small') return `<i>не нужно: выиграл бы ~${sizeMB(q.guess || 0)}</i>`;
  if (q.st === 'none') return '<i>не нужно: книга уже компактная</i>';
  if (q.st === 'kept') return `<i>оставил как было: ${esc(q.note || '')}</i>`;
  return `<i>не вышло: ${esc(String(q.note || '').slice(0, 80))}</i>`;
}
const bookTwinHtml = (name, twin) => `<p><b>📚 Эта книга уже обрабатывается</b></p><p>${esc(prettyName(name))} — та же, что ${esc(prettyName(twin || ''))}, её я уже обрабатываю. Второй раз не загружаю.</p>`;
const bookDupHtml = (name, other) => `<p><b>📚 Эта книга уже есть</b></p><p>${esc(prettyName(name))} — та же, что ${bookIc(other)} <b>${bookTitle(other)}</b>. Второй раз не загружаю.</p>`;
const bookIc = (b) => (b.kind === 'collection' ? '📸' : (b.target?.type === 's' && subjIc(b.target.name)) || '📚');
const bookTitle = (b) => esc(b.target?.name || prettyName(b.name));
const plural = (n, one, few, many) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many; };
const PICS_HELP = '<b>Куда складывать картинки?</b>\nСоздай группу или канал, добавь меня туда (в канал — админом с «Публикацией сообщений») — '
  + 'и я сразу начну. Это место запомню, дальше картинки всех книг пойдут туда.';
// «🖼 Выгружаю картинки» — с процентами, пока идёт
const picsText = (job, ch, pct = null, what = '') => `🖼 <b>Выгружаю картинки</b> «${esc(job.label || prettyName(job.name))}»`
  + `${ch?.title ? ` в «${esc(ch.title)}»` : ''}${pct === null ? '' : ` · <b>${pct}%</b>\n${bar(pct, 100)}\n<i>${esc(what)}</i>`}\n\n`
  + 'По темам: одна картинка — фото с подписью «п24 · стр. 57», несколько на теме — набором. Когда закончу — это сообщение обновится.';
// «Принял» новой книги; с процентами — пока идёт обработка
const acceptText = (job, pct = null, what = '', channel = '') => (pct === null
  ? `📚 <b>Принял</b>${job.name ? ` «${esc(prettyName(job.name))}»` : ' книгу'}\n\n⏳ Обработка займёт 2–5 минут (большие книги — до 15). `
    + `Страницы складываю в канал${channel ? ` «${esc(channel)}»` : ''}. Когда будет готово — это сообщение обновится.`
  : `📚 <b>Обрабатываю</b>${job.name ? ` «${esc(prettyName(job.name))}»` : ' книгу'} · <b>${pct}%</b>\n${bar(pct, 100)}\n<i>${esc(what)}</i>\n\nКогда будет готово — это сообщение обновится.`);
const bar = (done, all) => { const n = all ? Math.round((done / all) * 10) : 0; return '▰'.repeat(n) + '▱'.repeat(10 - n); };

function sizeMB(b) {
  return b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(2).replace('.', ',')} ГБ` : `${(b / 1024 ** 2).toFixed(1).replace('.', ',')} МБ`;
}

// Предметы, для которых книг не бывает: физкультура, факультатив, УБ («урок будущего» / Kelajak soati)
const NO_BOOK = /физ[\s.-]*культ|физ-?ра|jismoniy|tarbiya\s*jism|факультатив|fakultativ|будущ|kelajak|^уб$/i;

export const bookMethods = {
  // ---------- куда можно привязать книгу ----------
  async bookTargets() {
    const out = [];
    const subjects = new Map();
    const today = todayISO();
    try {
      const { days } = await this.getDays(today, addDays(today, 13));
      for (const d of Object.values(days)) for (const l of d.lessons) if (!subjects.has(l.subjId)) subjects.set(l.subjId, l.subj);
    } catch { /* без сайта — только допы и проекты */ }
    for (const [id, name] of subjects) {
      const al = (SUBJECT_ALIASES.find(([re]) => re.test(name))?.[1]) || [];
      out.push({ type: 's', id, name: subjName(name), aliases: [...new Set([...al, norm(subjName(name)), norm(name)])] });
    }
    for (const [prefix, type] of [['dop:', 'd'], ['hobby:', 'h'], ['proj:', 'p']]) {
      for (const x of await this.listPrefix(prefix)) out.push({ type, id: x.id, name: x.name, aliases: [norm(x.name)] });
    }
    return out;
  },

  // Книги не из школьной программы (папка «Другое») и книги без предмета ищутся по своему названию (01.12, владелец:
  // «назвал Усманова „Математика“, пишу „математика п25“ — пишет „книги нет“»). Цель type 'b' — сама книга.
  titleTargets(books) {
    return books.filter((b) => b.kind !== 'collection' && (!b.target || /\/Другое\//.test(b.library?.path || ''))).map((b) => {
      const name = b.title || prettyName(b.name);
      const ws = (norm(name).match(/[a-zа-яёўқғҳ']+/g) || []).filter((w) => w.length >= 3 && !STOP.has(w) && !/^(?:класс|sinf|часть|части|qism|издание)$/.test(w));
      return ws.length ? { type: 'b', id: b.id, name, aliases: [ws.join(' ')] } : null;
    }).filter(Boolean);
  },

  // книги, которые подходят под цели (предмет, доп или сама книга)
  booksOf(books, hits) {
    return books.filter((b) => hits.some((t) => (t.type === 'b' ? b.id === t.id : b.target?.type === t.type && String(b.target.id) === String(t.id))));
  },

  // как книга называется в кнопках «Из какой книги?»
  bookLabel(b) { return b.target && !/\/Другое\//.test(b.library?.path || '') ? b.target.name : (b.title || prettyName(b.name)); },

  // Предметы из расписания, к которым ещё не привязана книга (без физкультуры, факультатива и «урока будущего» —
  // для них книг нет; владелец, 29.11)
  async subjectsWithoutBook(books) {
    const has = new Set(books.filter((b) => b.target?.type === 's').map((b) => String(b.target.id)));
    return (await this.bookTargets()).filter((t) => t.type === 's' && !has.has(String(t.id))
      && !t.aliases.concat(t.name).some((n) => NO_BOOK.test(n))).map((t) => t.name);
  },

  // Бота добавили (или убрали) в канал
  async onChannelMember(u) {
    const ch = u.chat, st = u.new_chat_member?.status;
    if (String(u.from?.id) !== this.owner) return;
    if (await this.onPicsChat(ch, st, u.new_chat_member)) return;
    if (ch.type !== 'channel') return; // группы — только для картинок
    const cur = await this.s.get('bookChannel');
    if (['administrator'].includes(st)) {
      if (u.new_chat_member.can_post_messages === false) {
        return void await this.reply(`📦 Меня добавили в «${esc(ch.title)}», но без права публиковать сообщения. Включи «Публикация сообщений» в правах бота.`);
      }
      if (cur && String(cur.id) !== String(ch.id)) { // уже есть основной — это дополнительный: картинки грузятся во все каналы разом, быстрее
        const extra = ((await this.s.get('bookExtra')) || []).filter((x) => String(x.id) !== String(ch.id));
        if (extra.length >= MAX_CHANNELS - 1) return void await this.reply(`📦 Каналов уже ${MAX_CHANNELS} — больше не нужно. Этот не подключил.`);
        extra.push({ id: ch.id, title: ch.title || 'канал' });
        await this.s.put('bookExtra', extra);
        return void await this.reply(`✅ Ещё один канал для картинок: «${esc(ch.title)}» (всего ${extra.length + 1} из ${MAX_CHANNELS}). Новые книги будут загружаться быстрее — Telegram ограничивает скорость в каждом канале отдельно.`);
      }
      await this.s.put('bookChannel', { id: ch.id, title: ch.title || 'канал' });
      await this.reply(`✅ Канал «${esc(ch.title)}» подключён — страницы книг будут складываться туда, в этот чат ничего не придёт.`);
      const waiting = (await this.s.get('bookWaiting')) || [];
      await this.s.delete('bookWaiting');
      for (const job of waiting) await this.startBook(job);
    } else if (['left', 'kicked', 'member', 'restricted'].includes(st) && ((await this.s.get('bookExtra')) || []).some((x) => String(x.id) === String(ch.id))) {
      await this.s.put('bookExtra', ((await this.s.get('bookExtra')) || []).filter((x) => String(x.id) !== String(ch.id)));
      await this.reply(`📦 Канал «${esc(ch.title)}» больше не используется для картинок.`);
    } else if (cur && String(cur.id) === String(ch.id) && ['left', 'kicked', 'member', 'restricted'].includes(st)) {
      await this.s.delete('bookChannel');
      await this.reply(`⚠️ Меня убрали из админов канала «${esc(ch.title)}». Уже загруженные книги работают, а для новых нужно снова добавить меня в канал.`);
    }
  },

  async books() {
    return (await this.listPrefix('book:')).filter((b) => b.pages?.length || b.kind === 'collection');
  },

  // ---------- картинки из книги (кнопка «🖼 Картинки» в карточке) ----------
  // 02.12, владелец: «отдельно создам группу/канал, он туда кидает… захожу в карточку книги и оттуда выгрузить
  // картинки… по одной и с темой (номер, а не название) или набором, если она на одной теме». Вырезает GitHub
  // (book.py, режим pics), сюда приходит только итог.
  async bookPicsStart(id, msgId = null) {
    const book = await this.s.get(`book:${id}`);
    if (!book || book.kind === 'collection') return void await this.reply('🖼 Книга не найдена.');
    const busy = await this.bookBusy('upload');
    if (busy) return void await this.reply(busy);
    if (await this.s.get(`bookjob:${id}`)) return void await this.reply('🖼 Эта книга сейчас обрабатывается — картинки выгружу, когда закончит. Нажми ещё раз чуть позже.');
    const ch = await this.s.get('bookPicsChannel');
    if (!ch) {
      await this.s.put('state', { step: 'bk_pics', book: id, at: Date.now() });
      return void await this.reply(`🖼 ${PICS_HELP}`, kb([[btn('✖ Отмена', 'bpn')]]));
    }
    const label = this.bookLabel(book);
    const job = { id, src: 'release', name: book.name, size: book.size, pics: true, label, at: Date.now(), tries: 0 };
    await this.s.put(`bookjob:${id}`, job);
    const r = await this.dispatchBook(job, ch);
    if (!r.ok) {
      await this.s.delete(`bookjob:${id}`);
      return void await this.reply(`⚠️ Не смог запустить: ${esc(r.error)}`);
    }
    const sent = msgId ? null : await this.reply(picsText(job, ch), kb([[btn('✖ Отменить', `bkx:${id}`)]]));
    const mid = msgId || sent?.result?.message_id;
    if (msgId) await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, parse_mode: 'HTML', text: picsText(job, ch), reply_markup: kb([[btn('✖ Отменить', `bkx:${id}`)]]) }).catch(() => {});
    if (mid) { // это сообщение потом покажет итог — «чистый чат» его не трогает
      if (this.tg.rec) this.tg.rec.ids = this.tg.rec.ids.filter((x) => x !== mid);
      await this.s.put(`bookjob:${id}`, { ...job, msgId: mid, ch: ch.title });
    }
  },

  // Бота добавили в группу/канал, пока ждём «куда складывать картинки» (state bk_pics, 30 мин) → это она
  async onPicsChat(ch, st, member) {
    const cur = await this.s.get('bookPicsChannel');
    if (cur && String(cur.id) === String(ch.id) && ['left', 'kicked'].includes(st)) {
      await this.s.delete('bookPicsChannel');
      await this.reply(`🖼 Меня убрали из «${esc(ch.title)}» — картинки туда больше не идут. Нажми «🖼 Картинки» в карточке книги, чтобы выбрать другое место.`);
      return true;
    }
    const wait = await this.s.get('state');
    if (wait?.step !== 'bk_pics' || Date.now() - (wait.at || 0) > 30 * 60e3) return false;
    if (!['administrator', 'member'].includes(st)) return false;
    if (ch.type === 'channel' && (st !== 'administrator' || member?.can_post_messages === false)) {
      await this.reply(`🖼 Меня добавили в «${esc(ch.title)}», но без права публиковать сообщения. Сделай меня админом с «Публикацией сообщений».`);
      return true;
    }
    await this.s.delete('state');
    await this.s.put('bookPicsChannel', { id: ch.id, title: ch.title || 'группа', type: ch.type });
    await this.reply(`✅ «${esc(ch.title)}» — сюда буду складывать картинки из книг.`);
    if (wait.book) await this.bookPicsStart(wait.book);
    return true;
  },

  // книги для запросов: во время имитации частей (/test) настоящая литература спрятана, демо-части видны
  async queryBooks() {
    const d = await this.s.get('partsDemo');
    const bs = await this.books();
    if (d && Date.now() - d.at > 3600e3) { await this.bookPartsDemoClean(); return bs.filter((b) => !b.demo); }
    return d ? bs.filter((b) => b.id !== d.hidden) : bs.filter((b) => !b.demo);
  },

  bookFor(books, type, id) {
    return books.find((b) => b.target?.type === type && String(b.target.id) === String(id));
  },

  // Предмет по названию файла: ищем знакомые слова. Возвращает цель или null.
  guessTarget(targets, fileName) {
    const n = ` ${norm(fileName.replace(/\.pdf$/i, '')).replace(/[()\[\]\d-]+/g, ' ')} `;
    // для каждой цели — самое длинное совпавшее название («история узбекистана» сильнее «истории»)
    const scored = targets.map((t) => ({
      t, len: Math.max(0, ...t.aliases.filter((a) => (a.length > 3 ? n.includes(a) : n.includes(` ${a} `))).map((a) => a.length)),
    })).filter((x) => x.len > 0);
    if (!scored.length) return null;
    const max = Math.max(...scored.map((x) => x.len));
    const best = scored.filter((x) => x.len === max);
    return best.length === 1 ? best[0].t : null;
  },

  // ---------- загрузка ----------
  async onDocument(m) {
    if (this.sandbox) return void await this.reply('🧪 В демо книги не загружаются — пришли PDF после выхода из демо.');
    if (this.lite) return void await this.reply('📚 Книги в этом боте не подключены.');
    const d = m.document;
    const name = d.file_name || 'книга.pdf';
    if (!/pdf/i.test(d.mime_type || '') && !/\.pdf$/i.test(name)) return void await this.reply('📚 Книги принимаю в PDF.');
    if (d.file_size > TG_LIMIT) {
      return void await this.reply(`📚 «${esc(name)}» весит ${sizeMB(d.file_size)} — Telegram не даёт ботам скачивать файлы больше 20 МБ.\n\n`
        + 'Загрузи её на Google Диск, открой доступ «Все, у кого есть ссылка» и пришли мне ссылку.');
    }
    await this.startBook({ src: 'tg', fileId: d.file_id, name, size: d.file_size || 0 });
  },

  // «Технические работы»: ИИ переделывает часть книг — она временно недоступна (флаг books.json в ветке status,
  // ставит и снимает ИИ: books/busy.py). part: upload — загрузка и обработка, query — «п24 рус», find — «найди …».
  async bookBusy(part) {
    if (this.lite || this.sandbox || !this.env.GH_TOKEN || !this.env.GH_REPO) return null;
    const now = Date.now();
    if (!this._busy || now - this._busy.at > 60 * 1000) { // спрашиваем GitHub не чаще раза в минуту
      let val = null;
      try {
        const r = await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/contents/books.json?ref=status`, {
          headers: { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github.raw+json', 'User-Agent': 'emaktab-bot' },
        });
        if (r.ok) val = JSON.parse(await r.text());
      } catch { val = null; }
      this._busy = { at: now, val };
    }
    const v = this._busy.val;
    if (!v?.on || (v.until && now > v.until) || !(v.parts || []).some((p) => p === part || p === 'all')) return null;
    return `🛠 <b>Книги: идут работы</b>\nИИ сейчас переделывает ${esc(v.why || 'эту часть книг')}, поэтому ${{ upload: 'загрузка и обработка книг', query: 'запросы по книгам', find: 'поиск по словам' }[part]} временно недоступны. Это ненадолго — попробуй чуть позже.`;
  },

  startBook(job) { return this.hourglass(() => this.startBookNow(job)); },

  async startBookNow(job) {
    const busy = await this.bookBusy('upload');
    if (busy) return void await this.reply(`${busy}\n\nКнигу пришли ещё раз, когда работы закончатся.`);
    if (!this.env.GH_TOKEN) {
      return void await this.reply('📚 Для книг нужен ключ GitHub (секрет GH_TOKEN) — его ещё нет.');
    }
    const channel = await this.s.get('bookChannel');
    if (!channel) {
      const waiting = (await this.s.get('bookWaiting')) || [];
      await this.s.put('bookWaiting', [...waiting, job].slice(-10));
      return void await this.reply(`📚 Книгу запомнил. Но сначала подключи канал — туда бот будет складывать страницы, чтобы ничего не падало в этот чат.\n\n${CHANNEL_HELP}\n\nКак только добавишь — сразу начну обработку.`);
    }
    const used = (await this.books()).reduce((s, b) => s + (b.size || 0), 0);
    if (job.size && used + job.size > BOOKS_LIMIT) {
      return void await this.reply(`📚 Не влезет: книги уже занимают ${sizeMB(used)} из 2 ГБ, а эта — ${sizeMB(job.size)}. Удали ненужную в ⚙️ Настройки → 📚 Книги.`);
    }
    const id = newId();
    await this.s.put(`bookjob:${id}`, { ...job, id, at: Date.now(), tries: 0 });
    const r = await this.dispatchBook({ ...job, id }, channel);
    if (!r.ok) {
      await this.s.delete(`bookjob:${id}`);
      return void await this.reply(`⚠️ Не смог запустить обработку на GitHub: ${esc(r.error)}`);
    }
    const r2 = await this.reply(acceptText(job, null, '', channel.title), kb([[btn('✖ Отменить', `bkx:${id}`)]]));
    const mid = r2?.result?.message_id;
    if (mid) { // это сообщение потом превратится в «Книга готова» — «чистый чат» его не трогает
      if (this.tg.rec) this.tg.rec.ids = this.tg.rec.ids.filter((x) => x !== mid);
      await this.s.put(`bookjob:${id}`, { ...(await this.s.get(`bookjob:${id}`)), msgId: mid });
    }
  },

  async dispatchBook(job, channel) {
    return this.ghDispatch('books.yml', {
      id: job.id, file_id: job.fileId || '', url: job.url || '', name: job.name || '',
      callback: (await this.s.get('origin')) || '', release: job.src === 'release' ? '1' : '',
      // основной канал и дополнительные (до 9): картинки грузятся во все разом
      chat: job.pics ? String(channel.id) // картинки — только в группу/канал для картинок
        : [channel.id, ...(channel.id ? ((await this.s.get('bookExtra')) || []).map((x) => x.id) : [])].map(String).join(','),
      ...(job.textOnly ? { text_only: '1' } : job.pics ? { text_only: 'pics' } : {}),
      ...(job.squeeze ? { squeeze: '1' } : {}), // повторная обработка: сжатие ещё ни разу не проверялось
      ...(job.year || job.part ? { year: `${job.year || ''}${job.part ? `|${job.part}` : ''}` } : {}), // год (если его нет в книге) и часть — указал владелец
    });
  },

  // Обработка, которая не ответила больше 45 минут (GitHub её отменил или она застряла), — запускаем снова, до 2 раз
  async recoverBookJobs() {
    if (this.lite) return;
    const channel = await this.s.get('bookChannel');
    if (!channel || !this.env.GH_TOKEN) return;
    for (const [key, job] of await this.s.list({ prefix: 'bookjob:' })) {
      if (Date.now() - Math.max(job.at || 0, job.seen || 0) < 45 * 60 * 1000) continue;
      if ((job.tries || 0) >= 2) {
        await this.s.delete(key);
        if (job.textOnly) {
          await this.reply(`⚠️ Текст «${esc(job.name || 'книги')}» для поиска так и не прочитался (GitHub не ответил).`, kb([[btn('🔄 Повторить', 'bsi')]]));
          continue;
        }
        if (job.pics) {
          await this.reply(`⚠️ Картинки «${esc(job.label || job.name || 'книги')}» так и не выгрузились (GitHub не ответил).`, kb([[btn('🔄 Повторить', `bpx:${job.id}`)]]));
          continue;
        }
        await this.s.put(`bookfail:${job.id}`, job);
        await this.reply(`❌ Книга${job.name ? ` «${esc(job.name)}»` : ''} так и не обработалась.`, kb([[btn('🔄 Повторить', `bre:${job.id}`)]]));
        continue;
      }
      const pc = job.pics ? await this.s.get('bookPicsChannel') : null;
      if (job.pics && !pc) { await this.s.delete(key); continue; }
      const r = await this.dispatchBook(job, pc || channel);
      if (r.ok) await this.s.put(key, { ...job, at: Date.now(), tries: (job.tries || 0) + 1 });
    }
  },

  async ghDispatch(workflow, inputs) {
    try {
      const res = await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/actions/workflows/${workflow}/dispatches`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json',
          'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main', inputs }),
      });
      if (res.status === 204 || res.ok) return { ok: true };
      if (res.status === 401) return { ok: false, error: 'ключ GitHub (GH_TOKEN) больше не работает — истёк или удалён. Создай новый и замени секрет GH_TOKEN.' };
      if (res.status === 403 || res.status === 404) return { ok: false, error: `у ключа GitHub не хватает прав (код ${res.status}) — нужны Actions и Contents «Read and write» для emaktab-schedule.` };
      const t = await res.text().catch(() => '');
      return { ok: false, error: `GitHub ответил ${res.status} ${t.slice(0, 150)}` };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },

  // Отменить идущую обработку: остановить запуск на GitHub (по имени «Книга <id>»), забыть задание.
  // Новая книга — убрать её файл из релиза, если уже успел загрузиться. Повторная — книга остаётся как была.
  async bookCancel(ids) {
    const api = `${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}`;
    const headers = { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot' };
    const jobs = (await Promise.all(ids.map((id) => this.s.get(`bookjob:${id}`)))).filter(Boolean);
    for (const j of jobs) await this.s.delete(`bookjob:${j.id}`); // сначала забыть: book.py спросит «жив ли» и сам остановится
    const titles = new Set(jobs.map((j) => `Книга ${j.id}`));
    let runs = [];
    const r = await this.http(`${api}/actions/workflows/books.yml/runs?per_page=100`, { headers }).catch(() => null);
    if (r?.ok) runs = ((await r.json()).workflow_runs || []).filter((x) => x.status !== 'completed' && titles.has(x.display_title));
    for (const x of runs) await this.http(`${api}/actions/runs/${x.id}/cancel`, { method: 'POST', headers }).catch(() => {});
    // PDF удаляется только у книги, которую прислали только что (её ещё нет в боте). Не у «Обработать заново», текста
    // для поиска и картинок: 02.12 отмена выгрузки картинок удалила PDF «Истории Узбекистана» (книга-то уже была)
    const fresh = jobs.filter((j) => !j.reprocess && !j.textOnly && !j.pics && j.src !== 'release');
    if (fresh.length) {
      const rel = await this.http(`${api}/releases/tags/books`, { headers }).catch(() => null);
      const assets = rel?.ok ? (await rel.json()).assets || [] : [];
      for (const j of fresh) for (const a of assets.filter((x) => x.name === `${j.id}.pdf`)) await this.ghDeleteAsset(a.id);
    }
    await this.logEv(`книги: отменил ${jobs.length}`);
    return { jobs, runs: runs.length };
  },

  async ghDeleteAsset(assetId) {
    if (!assetId || !this.env.GH_TOKEN) return;
    await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/releases/assets/${assetId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot' },
    }).catch(() => {});
  },

  // Один раз после обновления: убрать дубли в релизе «books» (28.11 две книги лежали дважды).
  // Файл без книги в боте — лишний. Одна книга в двух записях: оставляем привязанную к предмету (или новее);
  // если обе привязаны к разным — оставляем обе и говорим об этом. Файлы, которые ещё обрабатываются, не трогаем.
  async bookDupScan() {
    if (this.lite || this.sandbox || !this.env.GH_TOKEN || !this.env.GH_REPO || (await this.s.get('mig:bookDup'))) return null;
    const res = await this.http(`${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}/releases/tags/books`, {
      headers: { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot' },
    }).catch(() => null);
    if (res?.status === 404) { await this.s.put('mig:bookDup', true); return null; } // книг на GitHub нет
    if (!res?.ok) return null; // попробуем при следующем обновлении
    const assets = (await res.json()).assets || [];
    const busy = new Set((await this.listPrefix('bookjob:')).map((j) => `${j.id}.pdf`));
    const all = await this.listPrefix('book:'); // все записи (и без страниц) — чтобы не принять нужный файл за лишний
    const byAsset = new Map(all.filter((b) => b.asset).map((b) => [String(b.asset), b]));
    const gone = [], kept = [];
    let freed = 0;
    for (const a of assets) {
      if (byAsset.has(String(a.id)) || busy.has(a.name) || !/\.pdf$/.test(a.name)) continue; // <id>.fids.json — память загрузок
      await this.ghDeleteAsset(a.id);
      freed += a.size || 0;
      gone.push('файл без книги');
    }
    const groups = {};
    for (const a of assets) {
      const b = byAsset.get(String(a.id));
      if (b?.pages?.length && b.kind !== 'collection' && a.digest) (groups[a.digest] ||= []).push({ a, b });
    }
    for (const g of Object.values(groups)) {
      if (g.length < 2) continue;
      const tgt = g.filter((x) => x.b.target);
      if (new Set(tgt.map((x) => `${x.b.target.type}:${x.b.target.id}`)).size > 1) {
        kept.push(`${prettyName(g[0].b.name)} — для ${tgt.map((x) => x.b.target.name).join(' и ')}`);
        continue;
      }
      const keep = (tgt.length ? tgt : g).sort((x, y) => (y.b.at || 0) - (x.b.at || 0))[0];
      for (const x of g) {
        if (x === keep || (x.b.target && keep.b.target && x.b.target.id !== keep.b.target.id)) continue;
        await this.ghDeleteAsset(x.a.id);
        await this.s.delete(`book:${x.b.id}`);
        await this.dropBookSearch(x.b.id);
        freed += x.a.size || 0;
        gone.push(`копия «${prettyName(x.b.name)}»`);
      }
    }
    await this.s.put('mig:bookDup', true);
    if (gone.length || kept.length) {
      await this.tg.send(this.owner, `🧹 <b>Дубли книг</b>\n${gone.length ? `Убрал: ${esc(gone.join(', '))} — освободил ${sizeMB(freed)}.` : ''}`
        + `${kept.length ? `\nОставил обе (привязаны к разным): ${esc(kept.join('; '))}.` : ''}`);
    }
    return { gone, kept, freed };
  },

  // Ответ от GitHub: книга обработана
  async bookDone(data) {
    let job = await this.s.get(`bookjob:${data.id}`);
    // книгу уже сочли упавшей (её двойник отменили или GitHub сообщил об ошибке), а первая обработка жива и прислала результат — принимаем
    if (!job && data.kind !== 'alive' && data.ok !== false) {
      job = await this.s.get(`bookfail:${data.id}`);
      if (job && !data.kind) await this.s.delete(`bookfail:${data.id}`);
    }
    if (!job) return { ok: false, error: 'unknown job' };
    // «упала» от двойника, пока эта же книга шлёт проценты (последний отклик < 10 мин назад) — не верим
    if (data.ok === false && !data.kind && job.seen && Date.now() - job.seen < 10 * 60 * 1000 && /не уложилась по времени/.test(data.error || '')) {
      return { ok: true, ignored: true };
    }
    if (data.kind === 'alive') return { ok: true };
    if (data.kind === 'progress') { // book.py: «готово N%» — правим сообщение не чаще раза в 15 с
      const pct = Math.max(0, Math.min(99, Math.round(Number(data.pct) || 0))), what = String(data.what || '').slice(0, 40);
      // жива: recoverBookJobs считает «зависшей» по последнему отклику, а не по времени запуска (долгая книга не запускается второй раз)
      await this.s.put(`bookjob:${data.id}`, { ...((await this.s.get(`bookjob:${data.id}`)) || job), seen: Date.now() });
      if (job.batch) {
        const b = await this.s.get('bookBatch');
        if (b?.items?.[data.id]?.s === 'wait') {
          b.items[data.id] = { ...b.items[data.id], pct, what };
          const due = !b.shown || Date.now() - b.shown > 15000;
          if (due) b.shown = Date.now();
          await this.s.put('bookBatch', b);
          if (due) await this.batchShow(b);
        }
      } else if (job.msgId) {
        const due = !job.shown || Date.now() - job.shown > 15000;
        await this.s.put(`bookjob:${data.id}`, { ...job, seen: Date.now(), pct, what, ...(due ? { shown: Date.now() } : {}) });
        if (due) {
          await this.tg.call('editMessageText', { chat_id: this.owner, message_id: job.msgId, parse_mode: 'HTML',
            text: job.pics ? picsText(job, { title: job.ch }, pct, what) : acceptText(job, pct, what),
            reply_markup: kb([[btn('✖ Отменить', `bkx:${data.id}`)]]) }).catch(() => {});
        }
      }
      return { ok: true };
    } // book.py: «меня не отменили?» (нет задания — ответ выше: ok:false)
    if (data.kind === 'where') { // book.py: PDF пропал из релиза — где он в хранилище учебников
      const b = await this.s.get(`book:${data.id}`);
      return { ok: true, path: b?.library?.path || '' };
    }
    if (data.kind === 'picsinfo') { // book.py (картинки): темы и сдвиг страниц — для подписей «п24 · стр. 57»
      const b = await this.s.get(`book:${data.id}`);
      return { ok: true, paras: b?.paras || {}, offset: b?.offset || 0, label: b ? this.bookLabel(b) : '' };
    }
    if (data.kind === 'searchpart') { // текст и указатель для поиска приходят частями
      await this.saveSearchPart(data.id, data);
      return { ok: true };
    }
    if (data.kind === 'dup') { // GitHub нашёл ту же книгу (отпечаток совпал): есть ли она в боте?
      // одну и ту же книгу прислали дважды подряд (29.11: две «Алгебры» за секунду) — в релизе её ещё нет,
      // но первая уже обрабатывается с тем же отпечатком: вторую не обрабатываем
      const twin = data.sha && (await this.listPrefix('bookjob:')).find((j) => j.sha === data.sha && j.id !== data.id);
      if (twin) {
        await this.s.delete(`bookjob:${data.id}`);
        await this.showBookRich(job.msgId, bookTwinHtml(job.name, twin.name), kb([[btn('📚 Все книги', 'bkm')]]));
        await this.logEv(`книга уже обрабатывается: ${job.name || ''}`);
        return { ok: true, dup: true };
      }
      if (data.sha) await this.s.put(`bookjob:${data.id}`, { ...((await this.s.get(`bookjob:${data.id}`)) || job), sha: data.sha });
      const other = data.of ? await this.s.get(`book:${data.of}`) : null;
      if (!other?.pages?.length) return { ok: true, dup: false }; // файл остался без книги — обрабатываем как новую
      await this.s.delete(`bookjob:${data.id}`);
      await this.showBookRich(job.msgId, bookDupHtml(job.name, other), kb([[btn('📖 Открыть', `bo:${other.id}`), btn('📚 Все книги', 'bkm')]]));
      await this.logEv(`книга уже есть: ${job.name || ''}`);
      return { ok: true, dup: true };
    }
    await this.s.delete(`bookjob:${data.id}`);
    if (data.ok) await this.s.delete(`bookfail:${data.id}`);
    if (job.pics) return this.bookPicsDone(job, data);
    if (job.textOnly) { // только текст для поиска по словам
      const book = await this.s.get(`book:${data.id}`);
      if (data.ok && data.search && book) {
        await this.saveBookSearch(data.id, data.search);
        if (job.batch && (await this.batchMark(data.id, { s: 'ok' }))) return { ok: true };
        const left = (await this.listPrefix('bookjob:')).filter((j) => j.textOnly).length;
        await this.reply(`🔎 Поиск по словам готов: «${esc(book.target?.name || book.name)}».${left ? ` Ещё читаю: ${left}.` : '\nПиши, например: <code>найди клетка</code>'}`);
      } else if (!data.ok) {
        if (job.batch && (await this.batchMark(data.id, { s: 'fail', err: data.error }))) return { ok: true };
        await this.reply(`⚠️ Не получилось прочитать текст «${esc(book?.target?.name || book?.name || job.name || 'книги')}» для поиска: ${esc(String(data.error || '').slice(0, 200))}`,
          kb([[btn('🔄 Повторить', 'bsi')]]));
      }
      return { ok: true };
    }
    if (!data.ok) {
      if (job.batch && (await this.batchMark(data.id, { s: 'fail', err: data.error }))) return { ok: true };
      await this.s.put(`bookfail:${data.id}`, job);
      await this.reply(`❌ Не получилось обработать книгу${job.name ? ` «${esc(job.name)}»` : ''}: ${esc(String(data.error || '').slice(0, 300))}`,
        kb([[btn('🔄 Повторить', `bre:${data.id}`)]]));
      return { ok: true };
    }
    if (job.reprocess) {
      const old = await this.s.get(`book:${data.id}`);
      if (old) {
        const icons = (data.icons || []).map((ic, i) => ({ ...ic, names: old.icons?.[i]?.names || [] }));
        const upd = {
          ...old, pages: data.pages, offset: data.offset || 0, paras: data.paras || {}, tasks: data.tasks || {}, asset: data.asset || old.asset,
          taskKind: data.taskKind || 'numbers', paraKind: data.paraKind || 'para', icons, failedPages: data.failedPages || [], failedTasks: data.failedTasks || 0,
          paraCrops: data.paraCrops || {}, paraAlias: data.paraAlias || {}, structNotes: data.structNotes || 0, paraTitles: data.paraTitles || {},
          ...(data.squeeze ? { squeeze: { ...data.squeeze, cv: SQUEEZE_CHECK_V } } : {}), ...(data.sha && !old.sha ? { sha: data.sha } : {}),
          ...(data.squeeze?.st === 'done' && data.size ? { size: data.size } : {}), ...(data.fids ? { fids: data.fids } : {}),
          ...(data.title ? { title: data.title } : {}), ...(data.library ? { library: data.library } : {}),
          collage: data.collage || null, // «🖼 Коллаж тем»: [[тема, file_id], …] — квадратные карточки
          vocab: data.vocab || null, // разделы VOCABULARY: {стр: [file_id]} — «стр 24 vocab»
        };
        await this.s.put(`book:${data.id}`, upd);
        if (data.search) await this.saveBookSearch(data.id, data.search);
        if (!(job.batch && (await this.batchMark(data.id, { s: 'ok' })))) await this.tg.sendRich(this.owner, this.bookReadyHtml(upd, '🔄 Обработал заново'));
        if (icons.length && !icons.some((ic) => ic.names.length)) await this.askIconNames(data.id, 0);
        return { ok: true };
      }
    }
    const books = await this.books();
    const used = books.reduce((s, b) => s + (b.size || 0), 0);
    if (used + data.size > BOOKS_LIMIT) {
      await this.ghDeleteAsset(data.asset);
      await this.reply(`📚 Книга «${esc(data.name)}» не влезла в 2 ГБ (занято ${sizeMB(used)}, она — ${sizeMB(data.size)}). Удали ненужную и пришли снова.`);
      return { ok: true };
    }
    const book = {
      id: data.id, name: data.name || job.name || 'Книга', size: data.size, pages: data.pages,
      offset: data.offset || 0, paras: data.paras || {}, tasks: data.tasks || {}, asset: data.asset || null, at: Date.now(), target: null,
      taskKind: data.taskKind || 'numbers', paraKind: data.paraKind || 'para', icons: data.icons || [],
      failedPages: data.failedPages || [], failedTasks: data.failedTasks || 0, paraCrops: data.paraCrops || {}, paraAlias: data.paraAlias || {}, structNotes: data.structNotes || 0,
      paraTitles: data.paraTitles || {}, // названия тем — для «воспит тема семья»
      ...(data.sha ? { sha: data.sha } : {}), ...(data.squeeze ? { squeeze: { ...data.squeeze, cv: SQUEEZE_CHECK_V } } : {}), ...(data.library ? { library: data.library } : {}),
      ...(data.title ? { title: data.title } : {}), // «Русский язык - 10 класс (2022)» — по титулу, вместо имени файла
      ...(data.fids ? { fids: data.fids } : {}), // <id>.fids.json в релизе — какие картинки уже в Telegram (повторная обработка их не грузит)
      ...(data.collage ? { collage: data.collage } : {}), // «🖼 Коллаж тем»
      ...(data.vocab ? { vocab: data.vocab } : {}), // разделы VOCABULARY: {стр: [file_id]}
    };
    await this.s.put(`book:${book.id}`, book);
    if (data.search) await this.saveBookSearch(book.id, data.search);
    Object.assign(book, (await this.s.get(`book:${book.id}`)) || {});
    const targets = await this.bookTargets();
    const t = this.guessTarget(targets, book.name);
    const dup = t && this.bookFor(books, t.type, t.id);
    if (t && !dup) {
      book.target = { type: t.type, id: t.id, name: t.name };
      await this.s.put(`book:${book.id}`, book);
      await this.showBookRich(job.msgId, this.bookReadyHtml(book), kb([[btn('📚 Все книги', 'bkm')]])); // «Принял» превращается в карточку
      await this.logEv(`книга готова: ${book.name}`);
      await this.askIconNames(book.id, 0);
    } else {
      await this.s.put(`book:${book.id}`, book);
      await this.askBookTarget(book, targets, dup);
    }
    return { ok: true };
  },

  // Короткая сводка о книге: «📄 128 стр. · 📖 30 § · ✏️ 71 заданий»
  bookStats(b) {
    const paras = Object.keys(b.paras || {}).length;
    const tasks = Object.values(b.tasks || {}).reduce((n, v) => n + v.length, 0);
    return [`📄 ${b.pages.length} стр.`, paras ? `📖 ${paras} ${b.paraKind === 'toc' ? 'уроков' : '§'}` : '📖 параграфы не нашёл',
      ...(tasks ? [`✏️ ${tasks} ${plural(tasks, 'задание', 'задания', 'заданий')}`] : [])].join(' · ');
  },

  // «Книга готова» — та же карточка с заголовком
  bookReadyHtml(b, head = '✅ Книга готова') { return this.bookCardHtml(b, head); },

  async bookPicsDone(job, data) {
    const book = await this.s.get(`book:${data.id}`);
    const label = book ? this.bookLabel(book) : job.label || 'книга';
    let text, rows;
    if (!data.ok) {
      text = `⚠️ Картинки «${esc(label)}» не выгрузились: ${esc(String(data.error || '').slice(0, 200))}`;
      rows = [[btn('🔄 Повторить', `bpx:${data.id}`)]];
    } else {
      const pics = Array.isArray(data.pics) ? data.pics : [];
      await this.s.put(`bpic:${data.id}`, pics); // [[тема, страница, file_id]] — на будущее (запросы картинок)
      if (book) await this.s.put(`book:${data.id}`, { ...book, pics: pics.length, picsAt: Date.now() });
      const topics = new Set(pics.map((x) => x[0]).filter((x) => x != null)).size;
      text = pics.length
        ? `🖼 <b>Картинки «${esc(label)}»</b> — ${pics.length} шт.${topics ? ` из ${topics} ${plural(topics, 'темы', 'тем', 'тем')}` : ''} — в «${esc(job.ch || 'группе')}».`
        : `🖼 В «${esc(label)}» отдельных картинок не нашлось: страницы целиком — сканы, или рисунки нарисованы линиями, а не вставлены картинками.`;
      rows = [[btn('📖 Книга', `bo:${data.id}`), btn('🔁 Другая группа', 'bpc')]];
    }
    if (job.msgId) {
      const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: job.msgId, parse_mode: 'HTML', text, reply_markup: kb(rows) });
      if (r?.ok !== false) return { ok: true };
    }
    await this.reply(text, kb(rows));
    return { ok: true };
  },

  // ⏳ — отклик, пока бот долго думает: если ответа нет через hgMs (0,8 с), шлём «⏳»,
  // а когда настоящее сообщение ушло (fn закончилась) — убираем его. Быстрые ответы ⏳ не показывают.
  async hourglass(fn, ms = this.hgMs ?? 800) {
    let p = null;
    const t = setTimeout(() => { p = this.tg.send(this.owner, '⏳').catch(() => null); }, ms);
    try { return await fn(); } finally {
      clearTimeout(t);
      const id = p && (await p)?.result?.message_id;
      if (id) {
        if (this.tg.rec) this.tg.rec.ids = this.tg.rec.ids.filter((x) => x !== id);
        await this.tg.call('deleteMessage', { chat_id: this.owner, message_id: id }).catch(() => {});
      }
    }
  },

  // ---------- одно сообщение о ходе обработки (вместо отдельного про каждую книгу) ----------
  // kind: upd — «Обновить все книги», one — «Обработать заново», search — поиск по словам
  async batchStart(kind, ids, msgId) {
    const b = { kind, msgId: msgId || null, items: Object.fromEntries(ids.map((id) => [id, { s: 'wait' }])), at: Date.now() };
    await this.s.put('bookBatch', b);
    await this.batchShow(b);
  },

  async batchMark(id, patch) {
    const b = await this.s.get('bookBatch');
    if (!b?.items?.[id]) return false;
    b.items[id] = { ...b.items[id], ...patch };
    await this.s.put('bookBatch', b);
    await this.batchShow(b);
    if (b.kind === 'auto' && Object.values(b.items).every((it) => it.s !== 'wait')) await this.bookAutoDone();
    return true;
  },

  // Перечитать все книги на GitHub. → id запущенных
  async reprocessAll(channel, only = null) {
    const list = (await this.books()).filter((b) => b.kind !== 'collection' && b.asset && (!only || only.includes(b.id)));
    const ids = [];
    for (const book of list) {
      if (await this.s.get(`bookjob:${book.id}`)) continue; // уже идёт
      const job = { id: book.id, src: 'release', name: book.name, size: book.size, reprocess: true, batch: true, squeeze: needSqueeze(book), year: book.year, part: book.part, at: Date.now(), tries: 0 };
      await this.s.put(`bookjob:${book.id}`, job);
      if ((await this.dispatchBook(job, channel)).ok) ids.push(book.id);
      else await this.s.delete(`bookjob:${book.id}`);
    }
    return ids;
  },

  // После выкладки с новой версией обработки (BOOK_V) — бот сам перечитывает все книги, тихо.
  // Ход не показывается; в конце одно сообщение (и тогда же — что проверить в книгах).
  async bookAutoUpdate() {
    if (this.lite || this.sandbox || !this.env.GH_TOKEN) return false;
    if ((await this.s.get('bookV')) === BOOK_V) return false;
    const channel = await this.s.get('bookChannel');
    if (!channel) return false;
    await this.s.put('bookV', BOOK_V);
    const cur = await this.s.get('bookBatch');
    // прошлое перечитывание «ещё идёт» дольше 3 ч — оно зависло (ответ с GitHub потерялся), не ждём его (02.12)
    if (cur?.kind === 'auto' && Date.now() - (cur.at || 0) < 3 * 3600e3 && Object.values(cur.items || {}).some((it) => it.s === 'wait')) {
      // прошлое перечитывание ещё идёт (старой версией) — как закончится, сразу ещё раз новой; сообщение одно, в самом конце
      await this.s.put('bookBatch', { ...cur, again: true });
      return true;
    }
    const only = this.bookVOnly ?? BOOK_V_ONLY; // (проверки подменяют bookVOnly)
    const ids = await this.reprocessAll(channel, only.length ? only : null);
    if (!ids.length) return false;
    await this.s.put('bookBatch', { kind: 'auto', msgId: null, items: Object.fromEntries(ids.map((id) => [id, { s: 'wait' }])), at: Date.now() });
    return true;
  },

  // Все книги перечитались сами: убрать копии одной и той же книги, сказать итог, прислать «что проверить»
  async bookAutoDone() {
    let b = await this.s.get('bookBatch');
    if (b?.again) { // вышла новая версия, пока шло перечитывание — перечитать ещё раз, молча
      const channel = await this.s.get('bookChannel');
      const only = this.bookVOnly ?? BOOK_V_ONLY;
      const ids = channel ? await this.reprocessAll(channel, only.length ? only : null) : [];
      if (ids.length) {
        await this.s.put('bookBatch', { kind: 'auto', msgId: null, items: Object.fromEntries(ids.map((id) => [id, { s: 'wait' }])), at: Date.now() });
        return;
      }
      b = { ...b, again: false };
    }
    const twins = await this.bookTwinScan();
    if (b?.kind === 'auto') await this.s.put('bookBatch', { ...b, kind: 'autodone' });
    const { text, markup } = await this.batchHtml({ ...b, kind: 'auto' });
    await this.tg.send(this.owner, text + (twins.length ? `\n\n🗑 Убрал копии (такая же книга уже есть): ${twins.map((t) => `«${esc(t)}»`).join(', ')}` : ''), { reply_markup: markup });
    await this.announceChecks?.().catch(() => {});
  },

  // Одна и та же книга двумя записями (разные файлы — например, сжатый и нет): одинаковое название по титулу и число страниц.
  // Оставляем ту, где тем больше (лучше разобралась), при равенстве — старшую. → названия убранных
  async bookTwinScan() {
    const all = (await this.books()).filter((b) => b.title && b.pages?.length && b.kind !== 'collection');
    const groups = {};
    for (const b of all) (groups[`${b.title}|${b.pages.length}`] ||= []).push(b);
    const gone = [];
    for (const g of Object.values(groups)) {
      if (g.length < 2) continue;
      g.sort((x, y) => Object.keys(y.paras || {}).length - Object.keys(x.paras || {}).length || (x.at || 0) - (y.at || 0));
      for (const b of g.slice(1)) {
        if (await this.s.get(`bookjob:${b.id}`)) continue;
        await this.ghDeleteAsset(b.asset); await this.ghDeleteAsset(b.fids);
        await this.s.delete(`book:${b.id}`); await this.dropBookSearch(b.id);
        gone.push(prettyName(b.name));
      }
    }
    return gone;
  },

  async batchHtml(b) {
    const ids = Object.keys(b.items);
    const done = ids.filter((id) => b.items[id].s !== 'wait').length;
    const fin = done === ids.length;
    // общий процент: готовые — 100, идущие — сколько прислал book.py
    const pct = Math.round(ids.reduce((s, id) => s + (b.items[id].s === 'wait' ? (b.items[id].pct || 0) : 100), 0) / Math.max(1, ids.length));
    const books = b.fake || Object.fromEntries((await Promise.all(ids.map((id) => this.s.get(`book:${id}`)))).filter(Boolean).map((x) => [x.id, x]));
    if (b.kind === 'one' && fin) {
      const [id] = ids, it = b.items[id], book = books[id];
      if (it.s === 'stop') return { text: `✖ <b>Отменил</b>${book ? `\n\n${bookIc(book)} <b>${bookTitle(book)}</b> — осталась как была` : ''}`, markup: kb([[btn('◀ Книги', 'bkm')]]) };
      if (it.s === 'ok' && book) return { text: `🔄 <b>Обработал заново</b>\n\n${bookIc(book)} <b>${bookTitle(book)}</b>\n${this.bookStats(book)}`, markup: kb([[btn('📖 Карточка книги', `bo:${id}`), btn('◀ Книги', 'bkm')]]) };
      return { text: `❌ <b>Не получилось обработать заново</b>\n\n${esc(it.err || '')}`, markup: kb([[btn('🔄 Повторить', `brp:${id}`)], [btn('◀ Книги', 'bkm')]]) };
    }
    const title = { upd: ['🔄 Обновляю книги', '✅ Книги обновлены'], auto: ['🔄 Перечитываю книги', '✅ Книги перечитал сам — новая версия разбора'], one: ['🔄 Обрабатываю заново', ''], search: ['🔎 Читаю книги для поиска', '🔎 Поиск по словам готов'] }[b.kind] || ['⏳ Обработка', '✅ Готово'];
    const line = (id) => {
      const it = b.items[id], book = books[id];
      const name = book ? `${bookIc(book)} <b>${bookTitle(book)}</b>` : '📚 <b>Книга</b>';
      if (it.s === 'wait') return `⏳ ${name} · ${it.pct || 0}%${it.what ? ` <i>${esc(it.what)}</i>` : ''}`;
      if (it.s === 'fail') return `❌ ${name} — ${esc(String(it.err || 'ошибка').slice(0, 80))}`;
      if (it.s === 'stop') return `✖ ${name} — отменено`;
      return `✅ ${name}${b.kind === 'search' || !book ? '' : `\n      ${this.bookStats(book)}`}`;
    };
    const stopped = ids.some((id) => b.items[id].s === 'stop');
    const text = `<b>${fin ? (stopped ? '✖ Остановил' : title[1]) : title[0]}</b>${b.fake ? ' <i>(демо)</i>' : ''} · ${fin ? `${done} из ${ids.length}` : `${pct}%`}\n${bar(pct, 100)}\n\n${ids.map(line).join('\n')}`
      + (fin ? (b.kind === 'search' ? '\n\nПиши, например: <code>найди клетка</code>' : '') : '\n\n<i>Пока идёт обработка, старые версии работают. 3–10 минут.</i>');
    const failed = ids.filter((id) => b.items[id].s === 'fail').slice(0, 4);
    // в имитации «Повторить» повторяет имитацию (настоящих книг d1–d3 нет)
    const rows = fin ? [...failed.map((id) => [btn(`🔄 Повторить: ${books[id]?.target?.name || 'книга'}`.slice(0, 40), b.fake ? 'bkdr' : b.kind === 'search' ? 'bsi' : `brp:${id}`)]), [btn('◀ Книги', 'bkm')]]
      : b.fake ? [] : [[btn('✖ Отменить', 'bkx:b')]];
    return { text, markup: kb(rows) };
  },

  // Имитация для /test: «Книга готова» с отчётом о сжатии и «эта книга уже есть» (ничего не обрабатывается и не сохраняется)
  async bookSqueezeDemo() {
    const MB = 1024 * 1024;
    const fake = { id: 'demo', name: 'география_10_класс.pdf', size: 30 * MB, pages: Array(192).fill('x'), paras: Object.fromEntries(Array.from({ length: 28 }, (_, i) => [i + 1, [1, 2]])),
      tasks: {}, paraCrops: {}, search: { v: 3 }, target: { type: 's', id: 'demo', name: 'География' },
      squeeze: { st: 'done', from: 44.5 * MB, to: 30 * MB, ways: [{ id: 'cmyk', b: 9 * MB }, { id: 'photo', b: 4 * MB }, { id: 'same', b: 1.5 * MB }], new: true, failed: ['round'] } };
    await this.tg.sendRich(this.owner, this.bookReadyHtml(fake, '✅ Книга готова <i>(демо)</i>'));
    const real = (await this.books()).find((b) => b.kind !== 'collection');
    await this.tg.sendRich(this.owner, bookDupHtml('география 10 класс (копия).pdf', real || fake).replace('</b></p>', ' <i>(демо)</i></b></p>'),
      { reply_markup: kb([[...(real ? [btn('📖 Открыть', `bo:${real.id}`)] : []), btn('📚 Все книги', 'bkm')]]) });
  },

  // Имитация «🔄 Обновить все книги» для /test: придуманные книги, ничего не перечитывается
  async bookBatchDemo(msgId = null, retry = false) {
    const mk = (id, name, file, pages, paras, tasks) => ({ id, name: file, pages: Array(pages).fill('x'), paras: Object.fromEntries(Array.from({ length: paras }, (_, i) => [i + 1, [1, 2]])),
      tasks: { 5: Array(tasks).fill([1, 'x']) }, target: { type: 's', id, name } });
    const fake = { d1: mk('d1', 'ОГП', 'основы_государства_и_права_10_класс.pdf', 128, 30, 71), d2: mk('d2', 'Вс.истор', 'всемирная_история_10_класс.pdf', 180, 31, 90),
      d3: mk('d3', 'Химия', 'химия_10_класс.pdf', 160, 40, 120) };
    // retry — «Повторить: Химия»: две книги уже готовы, третья обрабатывается заново и получается
    const b = { kind: 'upd', fake, items: retry ? { d1: { s: 'ok' }, d2: { s: 'ok' }, d3: { s: 'wait' } } : { d1: { s: 'wait' }, d2: { s: 'wait' }, d3: { s: 'wait' } }, at: Date.now() };
    let { text, markup } = await this.batchHtml(b);
    let id = msgId;
    if (id) await this.tg.call('editMessageText', { chat_id: this.owner, message_id: id, text, parse_mode: 'HTML', reply_markup: markup });
    else id = (await this.tg.send(this.owner, text, { reply_markup: markup }))?.result?.message_id;
    const step = async (k, patch) => {
      await new Promise((ok) => setTimeout(ok, this.demoDelay ?? 1500));
      b.items[k] = patch;
      ({ text, markup } = await this.batchHtml(b));
      if (id) await this.tg.call('editMessageText', { chat_id: this.owner, message_id: id, text, parse_mode: 'HTML', reply_markup: markup });
    };
    if (retry) return step('d3', { s: 'ok' });
    await step('d1', { s: 'ok' });
    await step('d2', { s: 'ok' });
    await step('d3', { s: 'fail', err: 'не уложилась по времени (демо)' });
  },

  async batchShow(b) {
    if (b.kind === 'auto' || b.kind === 'autodone') return; // сам перечитывает — ход не показываем, итог шлёт bookAutoDone
    const { text, markup } = await this.batchHtml(b);
    if (b.msgId) {
      const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: b.msgId, text, parse_mode: 'HTML', reply_markup: markup });
      if (r?.ok !== false || /not modified/.test(r?.description || '')) return;
    }
    // сообщение удалили (чистый чат) — присылаем новое и дальше правим уже его
    const r = await this.tg.send(this.owner, text, { reply_markup: markup });
    const id = r?.result?.message_id;
    if (id) {
      if (this.tg.rec) this.tg.rec.ids = this.tg.rec.ids.filter((x) => x !== id);
      const cur = await this.s.get('bookBatch');
      if (cur && cur.at === b.at) await this.s.put('bookBatch', { ...cur, msgId: id });
    }
  },

  async askBookTarget(book, targets, dup) {
    const rows = [];
    const label = { s: '', d: '🎓 ', h: '🎯 ', p: '📂 ' };
    const list = targets.filter((t) => !dup || !(t.type === dup.target.type && String(t.id) === String(dup.target.id)));
    for (let i = 0; i < list.length; i += 2) {
      rows.push(list.slice(i, i + 2).map((t) => btn(`${label[t.type]}${t.name}`.slice(0, 30), `bk:${book.id}:${t.type}:${t.id}`)));
    }
    if (dup) rows.unshift([btn(`♻️ Заменить старую (${dup.target.name})`.slice(0, 40), `br:${book.id}:${dup.id}`)]);
    rows.push([btn('🗑 Не нужна', `bd:${book.id}`)]);
    const why = dup ? `По «${esc(dup.target.name)}» книга уже есть. Это замена или книга для другого (например, для допов)?`
      : 'Не понял по названию файла, к чему эта книга.';
    await this.reply(`📚 <b>${esc(book.name)}</b> готова (${book.pages.length} стр.).\n${why}`, kb(rows));
  },

  // ---------- запросы «рус стр 51», «инфа п18» ----------
  // «рус стр 51», «рус п18 №5», «англ курсы упр 12», «стр 51» (без предмета)
  // Какой предмет/доп назван: слова в любом порядке и по началу («всемир истор», «истор узб», «русский язык»).
  // → { hits, used: множество номеров слов, ушедших на название }
  // Какой предмет имеется в виду. Совпадения весят по-разному (30.11, владелец: «геом» — не география, «узб» — узбекский,
  // а не история Узбекистана): слово целиком — 3, начало слова названия — 2, слово длиннее названия («геом» ⊃ «гео») — 1;
  // название, совпавшее целиком (все его слова), — ещё +1
  matchTargets(targets, words) {
    let best = { n: 0, hits: [], used: new Set() };
    for (const t of targets) {
      let tb = { n: 0, used: new Set() };
      for (const alias of t.aliases) {
        const aw = alias.split(' ');
        const free = new Set(aw.keys());
        const used = new Set();
        let score = 0;
        words.forEach((w, i) => {
          const j = [...free].find((k) => aw[k] === w || (w.length >= 2 && aw[k].startsWith(w)) || (w.length >= 4 && w.startsWith(aw[k]) && aw[k].length >= 3));
          if (j === undefined) return;
          free.delete(j); used.add(i);
          score += aw[j] === w ? 3 : aw[j].startsWith(w) ? 2 : 1;
        });
        if (used.size && !free.size && !(aw.length === 1 && /^(?:история|ист)$/.test(aw[0]))) score += 1; // «история» — спросить, какая
        if (score > tb.n) tb = { n: score, used };
      }
      if (!tb.n) continue;
      if (tb.n > best.n) best = { n: tb.n, hits: [t], used: tb.used };
      else if (tb.n === best.n) best.hits.push(t);
    }
    return best;
  },

  onBookQuery(text) { return this.hourglass(() => this.bookQueryNow(text)); },

  async bookQueryNow(text) {
    if (this.lite) return false;
    // длинное сообщение (жалоба, комментарий с примером «п12») — это не запрос к книгам
    if (String(text).length > 160 || (String(text).match(/\S+/g) || []).length > 20) return false;
    this.bntRaw = String(text).slice(0, 160);
    if (await this.topicByTitle(text)) return true;
    // «лит ч2 п30», «лит 2 часть стр 5» — учебник из нескольких частей (кнопка «📘 Часть книги»)
    let wantPart = null;
    const PART_RX = /(?:^|\s)(?:ч|часть|части|qism)\.?\s*([1-4])(?=\s|$)|(?:^|\s)([1-4])\s*-?\s*(?:я\s+)?(?:ч|часть|qism)\.?(?=\s|$)/;
    const pm = norm(text).match(PART_RX);
    if (pm && (await this.queryBooks()).some((b) => b.part)) { wantPart = Number(pm[1] || pm[2]); text = norm(text).replace(PART_RX, ' '); }
    const P = parseBookText(text);
    if (!P) return false;
    const busy = await this.bookBusy('query');
    if (busy) { await this.reply(busy); return true; }
    this.bntText = text;
    const books = await this.queryBooks();
    const words = P.words.map((x) => x.w);
    if (!books.length) {
      if (!words.length) return false;
      await this.reply('📚 Книг пока нет. Пришли PDF прямо сюда (до 20 МБ) или ссылку на Google Диск.');
      return true;
    }
    let list = books, used = new Set();
    // названия значков: «вопросы», «для размышления» — это не значки, а блоки темы
    const notIcon = (w) => QWORD.test(w) || XWORD.some(([, rx]) => rx.test(w));
    const namesOf = (bs) => new Set(bs.flatMap((b) => (b.icons || []).flatMap((ic) => ic.names || [])).filter((n) => !notIcon(n)));
    let iconNames = namesOf(books);
    const isIcon = (w) => !notIcon(w) && [...iconNames].some((n) => n === w || (w.length >= 3 && (n.startsWith(w) || w.startsWith(n)))); // «до» — не «дом»
    if (words.length) {
      const m = this.matchTargets([...await this.bookTargets(), ...this.titleTargets(books)], words);
      const rest = words.filter((w, i) => !m.used.has(i));
      if (!m.hits.length && !rest.every(isIcon)) return false; // это не про книги
      if (m.hits.length) {
        used = m.used;
        list = this.booksOf(books, m.hits);
        if (!list.length) {
          await this.reply(`📚 По «${esc(m.hits[0].name)}» книги нет. Пришли PDF прямо сюда.`);
          return true;
        }
      }
    }
    // оставшиеся слова части — название значка. Значки разбираем отдельно, по порядку слов (русский 10, 30.11:
    // «страница 56, перо, страница 57, перо, страница 57, дом» и «стр 57 перо и дом» — каждый значок своим запросом)
    iconNames = namesOf(list); // значки — только у книг этого запроса (у узбекского их нет, «п2 вопросы узб» — тема)
    const iq = iconNames.size ? iconQueries(text, isIcon) : [];
    const qs = iq.length ? iq : P.qs.map(({ iw, ...q }) => {
      const ic = (iw || []).filter((i) => !used.has(i)).map((i) => words[i]).join(' ');
      return ic ? { ...q, icon: ic } : q;
    });
    // один учебник в нескольких частях (литература: часть 1 и часть 2) — ищем в нужной части
    const sameSubj = list.length > 1 && new Set(list.map((b) => `${b.target?.type}:${b.target?.id}`)).size === 1 && list.some((b) => b.part);
    if (wantPart && sameSubj) {
      const one = list.filter((b) => b.part === wantPart);
      if (!one.length) { await this.reply(`📚 Части ${wantPart} нет — есть: ${list.map((b) => b.part || '—').join(', ')}.`); return true; }
      list = one;
    } else if (sameSubj) {
      for (const q of qs.slice(0, 8)) {
        const has = list.filter((b) => this.bookHas(b, q));
        if (has.length === 1) { await this.sendBookQuery(has[0], q); continue; }
        const rows = (has.length ? has : list).slice(0, 4).map((b) => [btn(`📘 ${b.part ? `Часть ${b.part}` : (b.title || b.name)}`.slice(0, 40), `bq:${b.id}:${qCode(q)}`)]);
        await this.reply(`📚 ${esc(list[0].target?.name || '')}: в какой части?`, kb(rows));
      }
      return true;
    }
    if (list.length > 1 && qs.length === 1) { // «п25» без предмета — предлагаем только книги, где такое есть (01.12)
      const has = list.filter((b) => this.bookHas(b, qs[0]));
      if (has.length === 1) { await this.sendBookQueries(has[0], qs); return true; }
      if (has.length) list = has;
    }
    if (list.length > 1) {
      if (qs.length === 1) {
        const rows = list.slice(0, 16).map((b) => [btn(`📚 ${this.bookLabel(b)}`.slice(0, 40), `bq:${b.id}:${qCode(qs[0])}`)]);
        await this.reply('📚 Из какой книги?', kb(rows));
        return true;
      }
      await this.s.put('bqpend', { qs, at: Date.now() });
      const rows = list.slice(0, 16).map((b) => [btn(`📚 ${this.bookLabel(b)}`.slice(0, 40), `bqm:${b.id}`)]);
      await this.reply('📚 Из какой книги?', kb(rows));
      return true;
    }
    await this.sendBookQueries(list[0], qs);
    return true;
  },

  async sendBookQueries(book, qs) {
    for (const q of qs.slice(0, 8)) await this.sendBookQuery(book, q);
  },

  // «п5» в книге, где темы нумеруются заново в каждой главе: ключи «1.5», «2.5»…
  resolvePara(book, key) {
    if (!key || book.paras?.[key]) return key;
    if (book.paraAlias?.[key]) return book.paraAlias[key]; // «УРОК 1–2» — одна тема на два урока: п2 → п1
    if (key.includes('.')) return null;
    const m = Object.keys(book.paras || {}).filter((k) => k.endsWith(`.${key}`));
    if (m.length === 1) return m[0];
    return m.length ? { ask: m } : null;
  },

  // Есть ли в книге то, что спросили (для частей учебника): тема, страница, задание
  bookHas(book, q) {
    if (q.para) { const k = this.resolvePara(book, q.para); return typeof k === 'string' || !!k?.ask; }
    const isT = ([n]) => String(n) === String(q.task);
    if (q.task && q.from) return Array.from({ length: (q.to || q.from) - q.from + 1 }, (_, i) => book.tasks?.[q.from + i + (book.offset || 0)] || []).flat().some(isT);
    if (q.task) return Object.values(book.tasks || {}).some((l) => l.some(isT));
    if (q.from) return q.from + (book.offset || 0) <= (book.pages || []).length;
    return true;
  },

  // «воспит тема семья» — тема по словам из её названия (названия тем присылает book.py)
  async topicByTitle(text) {
    const ws = norm(text).match(/[a-zа-яёўқғҳ0-9']+/g) || [];
    const ti = ws.findIndex((w) => /^(?:тем[аеуы]|mavzu)$/.test(w));
    if (ti < 0 || ws.length > 8 || ws.some((w) => /^\d/.test(w))) return false;
    const rest = ws.filter((_, i) => i !== ti);
    const books = (await this.queryBooks()).filter((b) => Object.keys(b.paraTitles || {}).length);
    if (!books.length || !rest.length) return false;
    const m = this.matchTargets([...await this.bookTargets(), ...this.titleTargets(books)], rest);
    const list = m.hits.length ? this.booksOf(books, m.hits) : books;
    const want = rest.filter((w, i) => !m.used.has(i) && !STOP.has(w) && w.length >= 3).map(stem);
    if (!want.length || !list.length) return false;
    const busy = await this.bookBusy('query');
    if (busy) { await this.reply(busy); return true; }
    const hits = [];
    for (const b of list) {
      for (const [k, title] of Object.entries(b.paraTitles || {})) {
        const tw = (norm(title).match(/[a-zа-яёўқғҳ0-9']+/g) || []).map(stem);
        if (want.every((w) => tw.some((t) => t === w || t.startsWith(w) || (t.length >= 4 && w.startsWith(t))))) hits.push({ b, k, title });
      }
    }
    if (!hits.length) {
      if (!m.hits.length) return false; // ни предмета, ни темы — это не про книги
      await this.reply(`📚 Темы со словами «${esc(rest.filter((_, i) => !m.used.has(i)).join(' '))}» не нашёл${list.length === 1 ? ` в «${esc(list[0].title || list[0].target?.name || list[0].name)}»` : ''}.`);
      return true;
    }
    this.bntText = text;
    if (hits.length === 1) { await this.sendBookQuery(hits[0].b, { para: hits[0].k }); return true; }
    const lab = (h) => `${h.b.part ? `ч${h.b.part} ` : ''}${h.b.paraKind === 'toc' ? '' : '§'}${h.k} ${h.title}`;
    await this.reply('📚 Нашёл несколько тем:', kb(hits.slice(0, 10).map((h) => [btn(lab(h).slice(0, 40), `bq:${h.b.id}:${qCode({ para: h.k })}`)])));
    return true;
  },

  // Ответ по книге. Под одиночной картинкой — «👍» (вырезка чёткая, понравилась) и «❌ не то» (у альбома кнопок не бывает —
  // на него отвечают свайпом «не то» или «👍»). «Не то»: страницы целиком, можно дописать комментарий, отчёт для ИИ —
  // ветка checks: checks/books/wrong.md (запрос, как бот его понял, что прислал, комментарий) и сами картинки рядом.
  // Ошибка бывает и в обрезке, и в поиске (взял не ту вырезку) — поэтому в отчёте и запрос, и разбор.
  async sendBookQuery(book, q) {
    if (this.bntCtx || book.kind === 'collection') return this.sendBookQueryNow(book, q);
    const tok = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.bntCtx = { tok, msgs: [], sent: [] };
    try {
      return await this.sendBookQueryNow(book, q);
    } finally {
      const ctx = this.bntCtx;
      this.bntCtx = null;
      if (ctx.msgs.length) {
        await this.s.put(`bnt:${tok}`, { book: book.id, q, text: String(this.bntRaw || this.bntText || '').slice(0, 160), sent: ctx.sent.slice(0, 10), at: Date.now() });
        const map = (await this.s.get('bntmap')) || {};
        for (const id of ctx.msgs) map[id] = tok;
        const ids = Object.keys(map);
        const drop = ids.slice(0, Math.max(0, ids.length - 60));
        const left = new Set(ids.slice(drop.length).map((id) => map[id]));
        for (const id of drop) { if (!left.has(map[id])) await this.s.delete(`bnt:${map[id]}`); delete map[id]; }
        await this.s.put('bntmap', map);
      }
    }
  },

  async bookCall(method, payload) {
    const ctx = this.bntCtx;
    if (ctx && method === 'sendPhoto' && !payload.reply_markup) payload = { ...payload, reply_markup: answerKb(ctx.tok, false) };
    const r = await this.tg.call(method, payload);
    if (ctx && r?.ok) {
      ctx.msgs.push(...(Array.isArray(r.result) ? r.result : [r.result]).map((m) => m?.message_id).filter(Boolean));
      if (method === 'sendPhoto') ctx.sent.push({ fid: payload.photo, cap: payload.caption || '' });
      else for (const m of payload.media || []) ctx.sent.push({ fid: m.media, cap: m.caption || '' });
    }
    return r;
  },

  // Свайп-ответ на картинку/альбом из книги: «не то» или «👍»/«лайк»
  async bookWrongReply(text) {
    if (!this.replyTo) return false;
    const like = /^\s*(?:👍|лайк|класс|четко|чётко)(?![а-яё])/i.test(text);
    if (!like && !/^\s*(?:❌\s*)?не\s*то(?![а-яё])/i.test(text)) return false;
    const tok = ((await this.s.get('bntmap')) || {})[this.replyTo];
    if (!tok) return false;
    if (like) await this.bookLike(tok, null);
    else await this.bookWrong(tok, null);
    return true;
  },

  async bookWrong(tok, msgId) {
    const ctx = await this.s.get(`bnt:${tok}`);
    if (msgId) await this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: msgId, reply_markup: { inline_keyboard: [] } }).catch(() => {});
    if (!ctx) { await this.reply('📚 Это старый ответ — пришли запрос ещё раз.'); return; }
    const book = await this.s.get(`book:${ctx.book}`);
    if (!book) { await this.reply('📚 Этой книги уже нет.'); return; }
    if (ctx.done) return;
    const off = book.offset || 0;
    const pages = this.wrongPages(book, ctx.q);
    const ids = pages.map((p) => book.pages?.[p - 1]).filter(Boolean);
    const cap = `📄 ${book.title || book.target?.name || prettyName(book.name)} · целиком: стр. ${pages.map((p) => p - off).join(', ')}`;
    if (ids.length === 1) await this.tg.call('sendPhoto', { chat_id: this.owner, photo: ids[0], caption: cap });
    else if (ids.length) await this.tg.call('sendMediaGroup', { chat_id: this.owner, media: ids.map((f, i) => ({ type: 'photo', media: f, ...(i ? {} : { caption: cap }) })) });
    await this.s.put(`bnt:${tok}`, { ...ctx, done: true, wrongMsg: msgId || null });
    const log = (await this.s.get('bntlog')) || [];
    const e = { tok, at: Date.now(), book: book.id, title: book.title || book.target?.name || book.name, text: ctx.text, q: ctx.q,
      got: (ctx.sent || []).map((x) => x.cap).filter(Boolean).slice(0, 4), pages: pages.map((p) => p - off), pics: [] };
    // сами картинки, которые бот прислал, — рядом с отчётом (ИИ их смотрит)
    for (const [i, x] of (ctx.sent || []).slice(0, 4).entries()) {
      const path = `checks/books/wrong/${tok}-${i + 1}.jpg`;
      if ((await this.ghPutFile(path, await this.tg.fileBytes(x.fid).catch(() => null), 'Книги: «не то» — картинка')).ok) e.pics.push(path);
    }
    log.push(e);
    await this.s.put('bntlog', log.slice(-200));
    const g = await this.syncWrong(log.slice(-200));
    if (!g.ok) await this.logErr('«не то» → GitHub', new Error(g.error));
    await this.logEv(`книги: «не то» — ${ctx.text || qCode(ctx.q)}`);
    // комментарий — по желанию: следующее сообщение (или «Пропустить»)
    await this.s.put('state', { step: 'bk_wrong', tok, at: Date.now() });
    await this.reply(`✍️ Записал. Что не так? Напиши коротко — например: «прислал не то задание», «обрезано снизу»${ids.length ? '' : ' (и номер страницы, если знаешь)'}.`,
      kb([[btn('Пропустить', `bns:${tok}`), btn('↩️ Отменить «не то»', `bnu:${tok}`)]]));
  },

  // «↩️ Отменить «не то»» (02.12, владелец: «возможность отменить отправку не то»): строка уходит из отчёта и с GitHub
  // (вместе с картинками), под ответом снова кнопки
  async bookWrongUndo(tok, msgId) {
    const st = await this.s.get('state');
    if (st?.step === 'bk_wrong' && st.tok === tok) await this.s.delete('state');
    const log = (await this.s.get('bntlog')) || [];
    const e = log.find((x) => x.tok === tok);
    const rest = log.filter((x) => x.tok !== tok);
    await this.s.put('bntlog', rest);
    const g = await this.syncWrong(rest.slice(-200));
    for (const path of e?.pics || []) await this.ghDelFile(path, 'Книги: «не то» отменено').catch(() => {});
    const ctx = await this.s.get(`bnt:${tok}`);
    if (ctx) {
      await this.s.put(`bnt:${tok}`, { ...ctx, done: false });
      if (ctx.wrongMsg) await this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: ctx.wrongMsg, reply_markup: answerKb(tok, !!ctx.liked) }).catch(() => {});
    }
    if (msgId) await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: g.ok ? '↩️ «Не то» отменил — из отчёта убрал.' : `↩️ Отменил, но GitHub не ответил: ${g.error}` }).catch(() => {});
    await this.logEv('книги: «не то» отменено');
    return true;
  },

  async ghDelFile(path, message) {
    const api = this.env.GH_API || 'https://api.github.com', repo = this.env.GH_REPO, token = this.env.GH_TOKEN;
    if (!token || !repo) return { ok: false };
    const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json' };
    const cur = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}?ref=checks`, { headers: h });
    if (!cur.ok) return { ok: false };
    const { sha } = await cur.json();
    const del = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}`, { method: 'DELETE', headers: h, body: JSON.stringify({ message, sha, branch: 'checks' }) });
    return { ok: del.ok };
  },

  async onBookWrongComment(state, text) {
    await this.s.delete('state');
    // вместо комментария сразу новый запрос («лит ч1 п2») или прошло 10 минут — это не комментарий
    if ((String(text).length <= 30 && parseBookText(text)?.qs.length) || Date.now() - (state.at || 0) > 600e3) return this.onBookQuery(text);
    const log = (await this.s.get('bntlog')) || [];
    const e = [...log].reverse().find((x) => x.tok === state.tok);
    if (!e) return;
    e.comment = String(text).slice(0, 1000);
    await this.s.put('bntlog', log);
    const g = await this.syncWrong(log.slice(-200));
    await this.reply(g.ok ? '📝 Комментарий записал.' : `📝 Сохранил, но на GitHub не записал: ${esc(g.error)}`);
  },

  // /test: имитация учебника из двух частей (владелец, 30.11: «имитируйте, что я добавил, и как бот ответит») —
  // литература делится на «часть 1 (демо)» и «часть 2 (демо)» (те же картинки, темы пополам), бот отвечает на три запроса.
  // Демо-книги убираются после отметки пункта (clearTestJunk → bookPartsDemoClean). Файлы настоящей книги не трогаются.
  async bookPartsDemo() {
    const books = await this.books();
    const lit = books.find((b) => /литер/i.test(b.target?.name || b.title || '') && !b.demo && b.kind !== 'collection');
    if (!lit) { await this.reply('🧪 Для имитации нужна книга по литературе — её в боте нет.'); return; }
    await this.bookPartsDemoClean();
    const keys = Object.keys(lit.paras || {}).sort((x, y) => (lit.paras[x][0] - lit.paras[y][0]));
    if (keys.length < 4) { await this.reply('🧪 В книге по литературе мало тем для имитации.'); return; }
    const half = Math.ceil(keys.length / 2), k1 = keys.slice(0, half), k2 = keys.slice(half);
    const pick = (ks, o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => ks.includes(k)));
    const base = { ...lit, asset: null, fids: null, sha: null, library: null, squeeze: null, demo: true };
    const year = (lit.title || '').match(/\((\d{4})\)/)?.[1] || '';
    for (const [n, ks] of [[1, k1], [2, k2]]) {
      await this.s.put(`book:demo_p${n}`, { ...base, id: `demo_p${n}`, part: n, title: `Литература - 10 класс, часть ${n}${year ? ` (${year})` : ''} (демо)`,
        paras: pick(ks, lit.paras), paraCrops: pick(ks, lit.paraCrops), paraTitles: pick(ks, lit.paraTitles), at: Date.now() });
    }
    // настоящую книгу на время имитации прячем от запросов (иначе три книги на одном предмете)
    await this.s.put('partsDemo', { hidden: lit.id, at: Date.now() });
    const pg = Math.min(10, (lit.pages || []).length) - (lit.offset || 0);
    const tries = [[`лит п${k2[0]}`, `тема ${k2[0]} есть только во второй части — бот сам берёт её`],
      [`лит ч1 п${k1[0]}`, 'явно первая часть'], [`лит стр ${pg}`, 'страница есть в обеих частях — бот спрашивает, в какой']];
    for (const [t, why] of tries) {
      await this.reply(`🧪 Ты пишешь: <code>${esc(t)}</code> — ${why}`);
      this.msgId = 0;
      await this.onText(t);
    }
  },

  async bookPartsDemoClean() {
    const d = await this.s.get('partsDemo');
    for (const n of [1, 2]) await this.s.delete(`book:demo_p${n}`);
    if (d) await this.s.delete('partsDemo');
  },

  // «👍»: вырезка понравилась — в список «👍 Понравившиеся» (меню книг) и на GitHub (checks/books/likes.md)
  async bookLike(tok, msgId) {
    const ctx = await this.s.get(`bnt:${tok}`);
    if (!ctx) return 'Старый ответ';
    const mark = (liked) => msgId && this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: msgId, reply_markup: answerKb(tok, liked) }).catch(() => {});
    let likes = (await this.s.get('bklikes')) || [];
    if (ctx.liked) { // ещё раз — лайк снимается
      likes = likes.filter((l) => l.tok !== tok);
      await this.s.put('bklikes', likes);
      await this.s.put(`bnt:${tok}`, { ...ctx, liked: false });
      await mark(false);
      await this.syncLikes(likes);
      return '👍 Убрал';
    }
    await mark(true);
    const book = await this.s.get(`book:${ctx.book}`);
    for (const [i, x] of (ctx.sent || []).slice(0, 10).entries()) {
      const path = `checks/books/likes/${tok}-${i + 1}.jpg`;
      const up = await this.ghPutFile(path, await this.tg.fileBytes(x.fid).catch(() => null), 'Книги: 👍 — картинка');
      likes.push({ tok, at: Date.now(), book: ctx.book, title: book?.title || book?.target?.name || book?.name || '', text: ctx.text, q: ctx.q, fid: x.fid, cap: x.cap, pic: up.ok ? path : null });
    }
    await this.s.put('bklikes', likes.slice(-300));
    await this.s.put(`bnt:${tok}`, { ...ctx, liked: true });
    await this.syncLikes(likes.slice(-300));
    return '👍 Поставил';
  },

  // «👍 Понравившиеся» в меню книг — сами картинки альбомами по 10, подпись — книга и запрос
  async sendLikes() {
    const likes = (await this.s.get('bklikes')) || [];
    if (!likes.length) { await this.reply('👍 Пока пусто. Ставь 👍 под чётко обрезанными картинками из книг.'); return; }
    for (let i = 0; i < Math.min(likes.length, 50); i += 10) {
      const part = likes.slice(i, i + 10).map((l) => ({ type: 'photo', media: l.fid, caption: `👍 ${l.title}${l.text ? ` · «${l.text}»` : ''}`.slice(0, 200) }));
      if (part.length === 1) await this.tg.call('sendPhoto', { chat_id: this.owner, photo: part[0].media, caption: part[0].caption });
      else await this.tg.call('sendMediaGroup', { chat_id: this.owner, media: part });
    }
  },

  // Какие страницы прислать целиком вместо неудачной вырезки (номера PDF-страниц, до 10)
  wrongPages(book, q) {
    const off = book.offset || 0, n = (book.pages || []).length;
    const rng = (a, b) => Array.from({ length: Math.max(0, Math.min(b, a + 9, n) - a + 1) }, (_, i) => a + i);
    if (q.para) { const k = this.resolvePara(book, q.para); const r = typeof k === 'string' && book.paras?.[k]; if (r) return rng(r[0], r[1]); }
    if (q.from) return rng(q.from + off, (q.to || q.from) + off);
    if (q.task) return Object.entries(book.tasks || {}).filter(([, l]) => l.some(([x]) => String(x) === String(q.task))).map(([p]) => Number(p)).slice(0, 10);
    return [];
  },

  // как бот понял запрос — для отчёта (ошибка бывает в поиске, а не в обрезке)
  qText(q) {
    return [q.para && `тема ${q.para}${q.paraTo && q.paraTo !== q.para ? `–${q.paraTo}` : ''}`, q.from && `стр. ${q.from}${q.to && q.to !== q.from ? `–${q.to}` : ''}`,
      q.task && `№${q.task}${q.taskTo && q.taskTo !== q.task ? `–${q.taskTo}` : ''}`, q.icon && `значок «${q.icon}»`, q.questions && 'вопросы', q.block && XBLOCKS[q.block]]
      .filter(Boolean).join(', ') || JSON.stringify(q);
  },

  async ghPutFile(path, data, message) {
    const api = this.env.GH_API || 'https://api.github.com', repo = this.env.GH_REPO, token = this.env.GH_TOKEN;
    if (!token || !repo || !data) return { ok: false, error: 'нет данных' };
    const h = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json' };
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    try {
      const cur = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}?ref=checks`, { headers: h });
      const sha = cur.ok ? (await cur.json()).sha : undefined;
      const put = await this.http(`${api}/repos/${repo}/contents/${encodeURI(path)}`, {
        method: 'PUT', headers: h, body: JSON.stringify({ message, content: btoa(bin), branch: 'checks', ...(sha ? { sha } : {}) }),
      });
      return put.ok ? { ok: true } : { ok: false, error: `GitHub ${put.status}` };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },

  async syncWrong(log) {
    const when = (t) => new Date(t + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
    const cell = (x) => String(x || '').replace(/\|/g, '/').replace(/\n/g, ' ');
    const md = '# Книги: «❌ не то»\n\nВладелец нажал «❌ не то» под ответом (или ответил «не то» на альбом). Ошибка может быть и в обрезке, '
      + 'и в поиске (бот понял запрос не так или взял не ту вырезку) — сравни «запрос» и «как понял».\n'
      + 'ИИ (книжный чат): посмотри картинки, место в книге (`dev.py look <книга> <стр>`), почини, добавь учебный случай; разобранные строки можно удалить.\n\n'
      + '| Когда | Книга | Запрос | Как понял | Что прислал | Картинки | Комментарий |\n|---|---|---|---|---|---|---|\n'
      + log.map((e) => `| ${when(e.at)} | ${cell(e.title)} (\`${e.book}\`) | ${cell(e.text)} | ${cell(this.qText(e.q || {}))} | ${cell((e.got || []).join(' / '))} | `
        + `${(e.pics || []).map((p) => `[${p.split('/').pop()}](${p.replace('checks/books/', '')})`).join(' ') || `стр. ${(e.pages || []).join(', ')}`} | ${cell(e.comment)} |`).join('\n') + '\n';
    return this.ghPutFile('checks/books/wrong.md', md, 'Книги: «не то»');
  },

  async syncLikes(likes) {
    const when = (t) => new Date(t + 5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
    const cell = (x) => String(x || '').replace(/\|/g, '/').replace(/\n/g, ' ');
    const md = '# Книги: 👍 понравившиеся вырезки\n\nВладелец поставил 👍: так обрезано чётко. ИИ: это пример хорошей обрезки — не ломай такие места.\n\n'
      + '| Когда | Книга | Запрос | Подпись | Картинка |\n|---|---|---|---|---|\n'
      + likes.map((l) => `| ${when(l.at)} | ${cell(l.title)} | ${cell(l.text)} | ${cell(l.cap)} | ${l.pic ? `[картинка](${l.pic.replace('checks/books/', '')})` : '—'} |`).join('\n') + '\n';
    return this.ghPutFile('checks/books/likes.md', md, 'Книги: 👍');
  },

  // Задание: ищем по номеру среди страниц запроса (или по всей книге)
  async sendBookQueryNow(book, q) {
    const name = book.target?.name || book.name;
    if (book.kind === 'collection') return this.sendCollectionQuery(book, q);
    q = { ...q };
    if (q.icon && !(book.icons || []).length) delete q.icon;
    for (const f of ['para', 'paraTo']) {
      if (!q[f]) continue;
      const r = this.resolvePara(book, q[f]);
      if (r?.ask) {
        const rows = r.ask.slice(0, 8).map((k) => [btn(`Глава ${k.split('.')[0]}, тема ${k.split('.')[1]}`, `bq:${book.id}:${qCode({ ...q, [f]: k })}`)]);
        await this.reply(`📚 В книге «${esc(name)}» темы нумеруются в каждой главе заново. Из какой главы?`, kb(rows));
        return true;
      }
      if (r) q[f] = r;
    }
    if (q.icon) return this.sendIconTasks(book, q);
    if (q.block === 'vocab') return this.sendVocab(book, q);
    if (q.block && q.para) return this.sendReading(book, q);
    if (q.questions && q.para) return this.sendQuestions(book, q);
    if (!q.task) return this.sendBookPart(book, q);
    // «№18» без страницы: если такого задания в книге нет, а тема/параграф 18 есть — это он (так пишут в дневнике)
    if (!q.para && !q.from && !q.taskTo && book.paras?.[q.task]) {
      const hasTask = Object.values(book.tasks || {}).some((l) => l.some(([n]) => String(n) === String(q.task)));
      if (!hasTask || book.taskKind === 'icons') return this.sendBookPart(book, { para: String(q.task) });
    }
    if (book.taskKind === 'icons' && !q.para && !q.from) {
      await this.reply(`📚 В книге «${esc(name)}» задания без номеров. Укажи страницу: <code>стр 51 №3</code> (третье на странице)`
        + `${book.icons?.some((i) => i.names?.length) ? ` или значок: <code>стр 51 ${esc(book.icons.find((i) => i.names?.length).names[0])}</code>` : ''}.`);
      return false;
    }
    const r = (q.para || q.from) ? this.bookRange(book, q) : { from: 1, to: book.pages.length };
    if (!r) return this.sendBookPart(book, q); // скажет, что такой страницы/параграфа нет
    const found = [];
    for (let pg = r.from; pg <= r.to; pg++) {
      for (const [num, fid] of book.tasks?.[pg] || []) if (inTaskRange(num, q.task, q.taskTo)) found.push({ pg, fid, num: String(num) });
    }
    const range = q.taskTo && q.taskTo !== q.task;
    if (found.length === 1 || (found.length > 1 && (q.para || q.from || range))) {
      await this.sendTaskPhotos(found, name, range ? `№${q.task}–${q.taskTo}` : null, book.offset || 0);
      return true;
    }
    if (found.length > 1) {
      const paraOf = (pg) => Object.entries(book.paras || {}).find(([, [a, b]]) => pg >= a && pg <= b)?.[0];
      const rows = found.slice(0, 8).map((f) => {
        const p = paraOf(f.pg);
        return [btn(`${p ? `§${p}, ` : ''}стр. ${f.pg - (book.offset || 0)}`, `bq:${book.id}:k${q.task}-${f.pg}`)];
      });
      await this.reply(`📚 №${q.task} в книге «${esc(name)}» встречается несколько раз. В каком параграфе?`, kb(rows));
      return true;
    }
    if (q.para || q.from) {
      // на этих страницах нет — вдруг номер сквозной по всей книге
      const all = [];
      for (const [pg, list] of Object.entries(book.tasks || {})) for (const [num, fid] of list) if (num === q.task) all.push({ pg: Number(pg), fid, num: String(num) });
      if (all.length === 1 || (all.length > 1 && q.taskTo && q.taskTo !== q.task)) {
        await this.sendTaskPhotos(all, name, null, book.offset || 0);
        return true;
      }
      await this.reply(`📚 Задание №${q.task} отдельно не нашёл — вот страницы целиком.`);
      return this.sendBookPart(book, q);
    }
    await this.reply(`📚 Задание №${q.task} в книге «${esc(name)}» не нашёл. Уточни страницу или параграф: <code>стр 51 №${q.task}</code>.`);
    return false;
  },

  // Картинки заданий: одна — фото, несколько — альбомы по 10 (не больше 30 за раз)
  async sendTaskPhotos(found, name, title, offset) {
    const list = found.slice(0, 30);
    const cap = (f) => `📚 ${name} · №${f.num}${f.label ? ` (${f.label})` : f.pg ? ` (стр. ${f.pg - offset})` : ''}`;
    if (list.length === 1) {
      await this.bookCall('sendPhoto', { chat_id: this.owner, photo: list[0].fid, caption: cap(list[0]) });
      return;
    }
    for (let i = 0; i < list.length; i += 10) {
      const part = list.slice(i, i + 10);
      if (part.length === 1) { await this.bookCall('sendPhoto', { chat_id: this.owner, photo: part[0].fid, caption: cap(part[0]) }); continue; }
      await this.bookCall('sendMediaGroup', {
        chat_id: this.owner,
        media: part.map((f, k) => ({ type: 'photo', media: f.fid, ...(i === 0 && k === 0 ? { caption: `📚 ${name} · ${title || `№${part[0].num}…`}${found.length > 30 ? ' (первые 30)' : ''}` } : {}) })),
      });
    }
  },

  // ---------- задачник из фото ----------
  async sendCollectionQuery(book, q) {
    const name = book.target?.name || book.name;
    if (q.from && !q.task) {
      await this.reply(`📸 В задачнике «${esc(book.name)}» нет страниц — пиши номер задания: <code>№4.17</code> или <code>п3 №5</code>.`);
      return false;
    }
    const items = (book.items || []).filter((it) => (!q.para || String(it.p) === String(q.para)) && (!q.task || inTaskRange(it.n, q.task, q.taskTo)));
    if (!items.length) {
      await this.reply(`📸 В задачнике «${esc(book.name)}» нет ${q.task ? `№${q.task}${q.taskTo && q.taskTo !== q.task ? `–${q.taskTo}` : ''}` : ''}${q.para ? ` в п${q.para}` : ''}.`);
      return false;
    }
    if (q.task && !q.taskTo && !q.para && new Set(items.map((it) => it.p || '')).size > 1) {
      const rows = items.slice(0, 8).map((it) => [btn(`п${it.p || '—'} №${it.n}`, `bq:${book.id}:p${it.p}t${it.n}`)]);
      await this.reply(`📸 №${q.task} есть в нескольких параграфах. В каком?`, kb(rows));
      return true;
    }
    await this.sendTaskPhotos(items.map((it) => ({ fid: it.f, num: it.n, label: it.p ? `п${it.p}` : '' })), name, null, 0);
    return true;
  },

  async newCollection() {
    await this.s.put('state', { step: 'coll_name' });
    await this.reply('📸 Задачник из фото: шлёшь фото заданий, бот раскладывает их по номерам, потом <code>алг №4.17</code>, <code>алг п3 №5-10</code>.\n\nКак назовём? Например: <i>Усманов</i>');
  },

  async onCollectionName(text) {
    const id = newId();
    await this.s.put(`book:${id}`, { id, kind: 'collection', name: text.slice(0, 60), items: [], pages: [], paras: {}, tasks: {}, size: 0, at: Date.now(), target: null });
    await this.s.delete('state');
    const targets = await this.bookTargets();
    const label = { s: '', d: '🎓 ', h: '🎯 ', p: '📂 ' };
    const rows = [];
    for (let i = 0; i < targets.length; i += 2) {
      rows.push(targets.slice(i, i + 2).map((t) => btn(`${label[t.type]}${t.name}`.slice(0, 30), `bk:${id}:${t.type}:${t.id}`)));
    }
    await this.reply(`📸 «${esc(text)}» — к чему привязать? (по этому названию будешь искать)`, kb(rows));
  },

  async collectionAddMode(id) {
    const book = await this.s.get(`book:${id}`);
    if (!book) return;
    await this.s.put('state', { step: 'coll_add', book: id, next: null, para: null, group: null });
    await this.reply(`📸 Шли фото заданий в «${esc(book.name)}». В подписи — номер: <code>4.17</code>, <code>№245</code> или с параграфом <code>п3 №5</code>.\n`
      + 'Альбом: подпиши первое фото (например <code>10</code>) — остальные получат 11, 12, 13… Фото без подписи — следующий номер.',
    kb([[btn('✅ Готово', `bcd:${id}`)]]));
  },

  // Фото в режиме пополнения задачника. true — фото забрали.
  async onCollectionPhoto(m, state) {
    const book = await this.s.get(`book:${state.book}`);
    if (!book) { await this.s.delete('state'); return false; }
    const cap = norm(m.caption || '');
    let para = state.para, num = null;
    const pm = cap.match(/(?:^|\s)(?:п|пар|параграф|§|урок|тема)\s*(\d{1,3}(?:\.\d{1,2})?)/);
    if (pm) para = pm[1];
    const nm = cap.replace(pm?.[0] || '', ' ').match(new RegExp(`(?:№|упр|задание|з)?\\s*${TNUM}`));
    if (nm) num = nm[1];
    if (!num) num = state.next;
    if (!num) {
      await this.reply('📸 Какой это номер? Подпиши фото, например <code>4.17</code> или <code>№245</code>.');
      return true;
    }
    const items = (book.items || []).filter((it) => !(it.n === num && String(it.p || '') === String(para || '')));
    items.push({ n: num, p: para || null, f: m.photo.at(-1).file_id });
    await this.s.put(`book:${book.id}`, { ...book, items });
    const next = nextTaskNum(num);
    const group = m.media_group_id || null;
    await this.s.put('state', { ...state, next, para, group });
    // в альбоме отвечаем один раз, чтобы не засыпать чат
    if (!group || group !== state.group) {
      await this.reply(`✅ ${para ? `п${para} ` : ''}№${num}${group ? ' и дальше по порядку' : ''} · всего в задачнике: ${items.length}`, kb([[btn('✅ Готово', `bcd:${book.id}`)]]));
    }
    return true;
  },

  iconIndex(book, word) {
    const w = norm(word);
    const hit = (book.icons || []).findIndex((ic) => (ic.names || []).some((n) => n === w || n.startsWith(w) || w.startsWith(n)));
    return hit;
  },

  async sendIconTasks(book, q) {
    const name = book.target?.name || book.name;
    const t = this.iconIndex(book, q.icon);
    if (t < 0) {
      const known = (book.icons || []).flatMap((ic) => ic.names?.[0] ? [ic.names[0]] : []);
      await this.reply(`📚 Не знаю значок «${esc(q.icon)}».${known.length ? ` Знаю: ${known.map(esc).join(', ')}.` : ' Названия значков задаются в ⚙️ Настройки → 📚 Книги.'}`);
      return false;
    }
    const r = (q.para || q.from) ? this.bookRange(book, q) : null;
    if (!r) {
      await this.reply(`📚 Укажи страницу или урок: <code>стр 51 ${esc(q.icon)}</code>.`);
      return false;
    }
    const found = [];
    for (let pg = r.from; pg <= r.to; pg++) for (const [, fid, typ] of book.tasks?.[pg] || []) if (typ === t) found.push({ pg, fid });
    if (q.task && found.length) { // «дом 1-2» — первое и второе задание с домиком
      const a = Number(q.task), b = Number(q.taskTo || q.task);
      const pick = found.filter((f, i) => i + 1 >= a && i + 1 <= b);
      if (!pick.length) {
        await this.reply(`📚 На ${r.title} заданий со значком «${esc(q.icon)}» всего ${found.length}.`);
        return false;
      }
      found.splice(0, found.length, ...pick);
    }
    if (!found.length) {
      await this.reply(`📚 На ${r.title} нет заданий со значком «${esc(q.icon)}».`);
      return false;
    }
    if (found.length === 1) {
      await this.bookCall('sendPhoto', { chat_id: this.owner, photo: found[0].fid, caption: `📚 ${name} · ${q.icon} (стр. ${found[0].pg - (book.offset || 0)})` });
      return true;
    }
    await this.bookCall('sendMediaGroup', { chat_id: this.owner, media: found.slice(0, 10).map((f, k) => ({ type: 'photo', media: f.fid,
      ...(k === 0 ? { caption: `📚 ${name} · ${q.icon}${q.task ? ` ${q.task}${q.taskTo && q.taskTo !== q.task ? `–${q.taskTo}` : ''}` : ''} (${r.title})` } : {}) })) });
    return true;
  },

  // Названия значков заданий: бот показывает каждый и спрашивает, как ты его называешь
  async askIconNames(bookId, i) {
    const book = await this.s.get(`book:${bookId}`);
    if (!book?.icons?.length) return;
    if (i >= book.icons.length) {
      await this.s.delete('state');
      const ex = book.icons.find((x) => x.names?.length)?.names[0];
      await this.reply(`✅ Значки запомнил.${ex ? ` Теперь можно: <code>стр 51 ${esc(ex)}</code>.` : ''}`);
      return;
    }
    await this.s.put('state', { step: 'bk_icon', book: bookId, i });
    const ic = book.icons[i];
    await this.bookCall('sendPhoto', {
      chat_id: this.owner, photo: ic.fid,
      caption: `🏷 Значок ${i + 1} из ${book.icons.length} (заданий с ним: ${ic.count}). Как ты его называешь? Напиши слова через запятую, например: дом, домик`,
      reply_markup: decorateFree(kb([[btn('Пропустить', `bn:${bookId}:${i + 1}`)]])),
    });
  },

  // «📅 Год издания»: года в самой книге нет — владелец пишет его, книга перечитывается и ложится в хранилище с годом
  async onBookYear(state, text) {
    const y = Number((String(text).match(/(?:19|20)\d\d/) || [])[0]);
    if (!y || y > new Date().getFullYear() + 1) return void await this.reply('Напиши год числом, например <code>2022</code>.');
    await this.s.delete('state');
    const book = await this.s.get(`book:${state.book}`);
    if (!book) return void await this.reply('Книга не найдена.');
    await this.bookRetitle({ ...book, year: y }, `📅 Год ${y} записал.`);
  },

  // «📘 Часть»: учебник из нескольких частей (литература 10) — номер пишет владелец (на обложке его нет)
  async onBookPart(state, text) {
    const t = String(text).trim();
    if (!/^[0-4]$/.test(t)) return void await this.reply('Напиши номер части цифрой: <code>1</code>, <code>2</code>… или <code>0</code>, если книга одна.');
    await this.s.delete('state');
    const book = await this.s.get(`book:${state.book}`);
    if (!book) return void await this.reply('Книга не найдена.');
    const n = Number(t);
    await this.bookRetitle({ ...book, part: n || undefined }, n ? `📘 Записал: часть ${n}.` : '📘 Записал: книга без частей.');
  },

  // «✏️ Переименовать» (книга из «Другое»): файл в ветке library переносится под новым именем (одним коммитом,
  // без перекачивания PDF и без перечитывания книги), README хранилища — тоже; в боте — новое название
  async onBookName(state, text) {
    const name = String(text).replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (name.length < 2) return void await this.reply('Напиши название словами, например <code>Усманов. Сборник задач по алгебре</code>.');
    await this.s.delete('state');
    const book = await this.s.get(`book:${state.book}`);
    const from = book?.library?.path || '';
    if (!/\/Другое\//.test(from)) return void await this.reply('Книга не найдена в папке «Другое».');
    const to = `${from.slice(0, from.lastIndexOf('/') + 1)}${name}.pdf`;
    const r = to === from ? { ok: true } : await this.libraryRename(from, to);
    if (!r.ok) return void await this.reply(`⚠️ Не переименовал: ${esc(r.error)}`);
    book.title = name;
    book.name = `${name}.pdf`; // при «Обработать заново» книга ляжет в хранилище под этим же именем
    book.library = { ...book.library, path: to };
    await this.s.put(`book:${book.id}`, book);
    await this.logEv(`книга переименована: ${name}`);
    await this.reply(`✏️ Переименовал: <b>${esc(name)}</b> — и в боте, и в хранилище (Учебники/Другое).`, kb([[btn('📖 Открыть', `bo:${book.id}`), btn('📚 Все книги', 'bkm')]]));
  },

  async libraryRename(from, to) {
    const repo = `${this.env.GH_API || 'https://api.github.com'}/repos/${this.env.GH_REPO}`;
    const headers = { Authorization: `Bearer ${this.env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'emaktab-bot', 'Content-Type': 'application/json' };
    const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
    const call = async (path, method = 'GET', body) => {
      const res = await this.http(`${repo}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
      return res?.ok ? res.json() : res ? { error: res.status } : { error: 'нет связи' };
    };
    try {
      const ref = await call('/git/ref/heads/library');
      if (!ref?.object?.sha) return { ok: false, error: `хранилище недоступно (${ref?.error || 'нет ветки library'})` };
      const commit = await call(`/git/commits/${ref.object.sha}`);
      const file = await call(`/contents/${enc(from)}?ref=library`);
      if (!file?.sha) return { ok: false, error: 'файла книги нет в хранилище' };
      if ((await call(`/contents/${enc(to)}?ref=library`))?.sha) return { ok: false, error: 'книга с таким названием уже есть' };
      const tree = [{ path: to, mode: '100644', type: 'blob', sha: file.sha }, { path: from, mode: '100644', type: 'blob', sha: null }];
      const rd = await call('/contents/README.md?ref=library');
      if (rd?.content) { // в списке книг — новое название
        const text = new TextDecoder().decode(Uint8Array.from(atob(rd.content.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
        const stem = (p) => p.split('/').pop().replace(/\.pdf$/i, '');
        const fixed = text.replace(`| ${stem(from)} |`, `| ${stem(to)} |`);
        if (fixed !== text) tree.push({ path: 'README.md', mode: '100644', type: 'blob', content: fixed });
      }
      const t = await call('/git/trees', 'POST', { base_tree: commit.tree.sha, tree });
      const c = t?.sha && await call('/git/commits', 'POST', { message: `Хранилище: «${from.split('/').pop()}» → «${to.split('/').pop()}»`, tree: t.sha, parents: [ref.object.sha] });
      const u = c?.sha && await call('/git/refs/heads/library', 'PATCH', { sha: c.sha });
      return u?.object?.sha || u?.ref ? { ok: true } : { ok: false, error: `GitHub не принял (${t?.error || c?.error || u?.error || '?'})` };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  },

  // Новое название по шаблону («Литература - 10 класс, часть 1 (2022)») и перечитать: книга ляжет в хранилище под ним
  async bookRetitle(book, done) {
    const m = book.library?.meta || {};
    const year = m.year || book.year;
    if (m.subject && m.grade) book.title = `${m.subject} - ${m.grade} класс${book.part ? `, часть ${book.part}` : ''}${year ? ` (${year})` : ''}`;
    await this.s.put(`book:${book.id}`, book);
    const channel = await this.s.get('bookChannel');
    if (channel) {
      const job = { id: book.id, src: 'release', name: book.name, size: book.size, reprocess: true, batch: true, year: book.year, part: book.part || 0, at: Date.now(), tries: 0 };
      await this.s.put(`bookjob:${book.id}`, job);
      if ((await this.dispatchBook(job, channel)).ok) { await this.batchStart('one', [book.id], null); return; }
      await this.s.delete(`bookjob:${book.id}`);
    }
    await this.reply(done);
  },

  async onIconName(state, text) {
    const book = await this.s.get(`book:${state.book}`);
    if (book?.icons?.[state.i]) {
      book.icons[state.i].names = text.split(/[,;\n]/).map(norm).filter(Boolean).slice(0, 8);
      await this.s.put(`book:${book.id}`, book);
    }
    await this.askIconNames(state.book, state.i + 1);
  },

  // Номера PDF-страниц (с 1) для запроса
  bookRange(book, q) {
    const pw = (k) => (book.paraKind === 'toc' ? `урок ${k}` : `§${k}`);
    if (q.para) {
      const r = book.paras[q.para];
      if (!r) return null;
      if (q.paraTo && q.paraTo !== q.para) {
        const r2 = book.paras[q.paraTo];
        if (r2 && r2[1] >= r[0]) return { from: r[0], to: Math.min(r2[1], r[0] + MAX_PAGES - 1), title: `${pw(q.para)}–${q.paraTo}`, first: q.para, last: q.paraTo };
      }
      return { from: r[0], to: r[1], title: pw(q.para), first: q.para, last: q.para };
    }
    if (q.chapter) {
      const ks = Object.keys(book.paras || {}).filter((k) => k.startsWith(`${q.chapter}.`));
      if (!ks.length) return null;
      const from = Math.min(...ks.map((k) => book.paras[k][0])), to = Math.max(...ks.map((k) => book.paras[k][1]));
      return { from, to, title: `глава ${q.chapter}` };
    }
    const from = q.from + (book.offset || 0), to = q.to + (book.offset || 0);
    if (from < 1 || from > book.pages.length) return null;
    return { from, to: Math.min(to, book.pages.length), title: q.from === q.to ? `стр. ${q.from}` : `стр. ${q.from}–${q.to}` };
  },

  async sendBookPart(book, q) {
    const r = this.bookRange(book, q);
    const name = book.target?.name || book.name;
    if (!r) {
      await this.reply(q.para
        ? `📚 В книге «${esc(name)}» не нашёл ${book.paraKind === 'toc' ? 'урок' : '§'}${q.para}. Попробуй по страницам: <code>стр 51-53</code>.`
        : q.chapter ? `📚 В книге «${esc(name)}» глав не нашёл. Попробуй по страницам: <code>стр 51-53</code>.`
        : `📚 В книге «${esc(name)}» нет такой страницы (всего ${book.pages.length - (book.offset || 0)}).`);
      return false;
    }
    const missing = book.pages.slice(r.from - 1, r.to).map((fid, k) => (fid ? null : r.from + k - (book.offset || 0))).filter((x) => x !== null);
    if (missing.length) await this.reply(`⚠️ Страниц ${missing.join(', ')} нет — Telegram не принял их при загрузке книги.`);
    let ids = book.pages.slice(r.from - 1, r.to);
    // тема начинается/кончается посреди страницы — вместо целой страницы её часть (без чужой темы)
    const cr = book.paraCrops || {};
    if (r.first && cr[r.first]?.head && ids[0]) ids[0] = cr[r.first].head;
    if (r.last && cr[r.last]?.tail && ids.length > 1 && ids.at(-1)) ids[ids.length - 1] = cr[r.last].tail;
    ids = ids.filter(Boolean);
    if (!ids.length) return false;
    let note = '';
    if (ids.length > MAX_PAGES) { ids = ids.slice(0, MAX_PAGES); note = ` (первые ${MAX_PAGES})`; }
    for (let i = 0; i < ids.length; i += 10) {
      const media = ids.slice(i, i + 10).map((fid, k) => ({
        type: 'photo', media: fid, ...(i === 0 && k === 0 ? { caption: `📚 ${name} · ${r.title}${note}` } : {}),
      }));
      if (media.length === 1) await this.bookCall('sendPhoto', { chat_id: this.owner, photo: media[0].media, caption: media[0].caption });
      else await this.bookCall('sendMediaGroup', { chat_id: this.owner, media });
    }
    return true;
  },

  // «п24 вопросы» — только блок «Вопросы и задания» в конце темы
  async sendQuestions(book, q) {
    const name = book.target?.name || book.name;
    const r = this.bookRange(book, q);
    if (!r) return this.sendBookPart(book, q);
    const keys = q.paraTo && q.paraTo !== q.para
      ? Object.keys(book.paras).filter((k) => book.paras[k][0] >= r.from && book.paras[k][0] <= r.to) : [q.para];
    let sent = false;
    for (const k of keys.slice(0, 5)) {
      const fids = book.paraCrops?.[k]?.q || [];
      const cap = `📚 ${name} · ${book.paraKind === 'toc' ? `урок ${k}` : `§${k}`} · вопросы и задания`;
      if (!fids.length) continue;
      if (fids.length === 1) await this.bookCall('sendPhoto', { chat_id: this.owner, photo: fids[0], caption: cap });
      else await this.bookCall('sendMediaGroup', { chat_id: this.owner, media: fids.slice(0, 10).map((f, i) => ({ type: 'photo', media: f, ...(i === 0 ? { caption: cap } : {}) })) });
      sent = true;
    }
    if (sent) return true;
    await this.reply(book.paraAlias // есть только у книг, разобранных новой версией (29.11: правила, все блоки вопросов)
      ? `📚 В ${r.title} блока вопросов не нашёл — вот тема целиком.`
      : '📚 Эта книга разобрана старой версией — новые блоки вопросов она не знает. Обнови: ⚙️ → 📚 Книги → «🔄 Обновить все книги». Пока — тема целиком.');
    return this.sendBookPart(book, { ...q, questions: false });
  },

  // «п2 для размышления», «п3 сокровищница» — только эти блоки темы (рассказ, притча, изречения)
  // «стр 24 vocab», «п4 vocabulary» — разделы VOCABULARY этих страниц
  async sendVocab(book, q) {
    const name = book.target?.name || book.name;
    if (!book.vocab) {
      await this.reply(`📚 В книге «${esc(name)}» разделов Vocabulary нет.`);
      return false;
    }
    const r = (q.para || q.from) ? this.bookRange(book, q) : null;
    if (!r) return this.sendBookPart(book, q);
    const found = [];
    for (let pg = r.from; pg <= r.to; pg++) for (const fid of book.vocab[pg] || []) found.push({ pg, fid });
    if (!found.length) {
      await this.reply(`📚 В ${r.title} раздела Vocabulary нет.`);
      return false;
    }
    const off = book.offset || 0;
    for (let i = 0; i < found.length; i += 10) {
      const part = found.slice(i, i + 10);
      const cap = (f) => `📚 ${name} · стр. ${f.pg - off} · Vocabulary`;
      if (part.length === 1) await this.bookCall('sendPhoto', { chat_id: this.owner, photo: part[0].fid, caption: cap(part[0]) });
      else await this.bookCall('sendMediaGroup', { chat_id: this.owner, media: part.map((f, j) => ({ type: 'photo', media: f.fid, ...(j === 0 ? { caption: cap(f) } : {}) })) });
    }
    return true;
  },

  async sendReading(book, q) {
    const name = book.target?.name || book.name;
    const r = this.bookRange(book, q);
    if (!r) return this.sendBookPart(book, q);
    const label = XBLOCKS[q.block];
    const keys = q.paraTo && q.paraTo !== q.para
      ? Object.keys(book.paras).filter((k) => book.paras[k][0] >= r.from && book.paras[k][0] <= r.to) : [q.para];
    let sent = false;
    for (const k of keys.slice(0, 5)) {
      const fids = book.paraCrops?.[k]?.x?.[q.block] || [];
      if (!fids.length) continue;
      const cap = `📚 ${name} · ${book.paraKind === 'toc' ? `урок ${k}` : `§${k}`} · ${label}`;
      for (let i = 0; i < fids.length; i += 10) {
        const part = fids.slice(i, i + 10);
        if (part.length === 1) await this.bookCall('sendPhoto', { chat_id: this.owner, photo: part[0], caption: i ? undefined : cap });
        else await this.bookCall('sendMediaGroup', { chat_id: this.owner, media: part.map((f, j) => ({ type: 'photo', media: f, ...(i === 0 && j === 0 ? { caption: cap } : {}) })) });
      }
      sent = true;
    }
    if (sent) return true;
    const any = Object.values(book.paraCrops || {}).some((c) => c.x?.[q.block]?.length);
    await this.reply(any ? `📚 В ${r.title} блока «${label}» нет.` : `📚 В книге «${esc(name)}» блоков «${label}» не нашёл.`);
    return false;
  },

  // Страницы/задания по ссылкам в тексте задания (стр 51, п18, №5) из книги цели
  async sendPagesForText(type, id, text) {
    if (this.lite) return 'nobook';
    const st = await this.settings();
    if (st.bookPages === false) return 'off';
    const book = this.bookFor(await this.books(), type, id);
    if (!book) return 'nobook';
    const qs = parseRefs(text);
    if (!qs.length) return 'norefs';
    // «стр 62 ручка, дом» в тексте домашки — каждый значок своим запросом к своей странице (30.11, владелец: в обычном
    // запросе «дом» находился, а в домашке — нет: брался только первый значок для всех страниц)
    const names = (book.icons || []).flatMap((ic) => ic.names || []).filter((n) => !QWORD.test(n));
    const isIcon = (w) => names.some((n) => n === w || (w.length >= 3 && (n.startsWith(w) || w.startsWith(n))));
    const iq = names.length ? iconQueries(text, isIcon, { hw: true }) : [];
    this.bntRaw = `домашка: ${String(text).slice(0, 140)}`;
    let sent = false;
    for (const q of (iq.length ? iq : qs)) sent = (await this.sendBookQuery(book, q)) || sent;
    return sent ? 'sent' : 'none';
  },

  async projectPages(p) {
    const st = await this.settings();
    if (st.bookPages === false) return 'off';
    const book = this.bookFor(await this.books(), 'p', p.id);
    if (!book) return 'nobook';
    if (p.kind !== 'count') return 'norefs';
    const start = (p.fromPage || 1) + (p.done || 0);
    await this.sendBookPart(book, { from: start, to: start + Math.max(1, p.perDay || 1) - 1 });
    return 'sent';
  },

  // ---------- настройки ----------
  async booksMenu() {
    const books = await this.books();
    const used = books.reduce((s, b) => s + (b.size || 0), 0);
    const st = await this.settings();
    const lines = books.map((b) => (b.kind === 'collection'
      ? `• <b>${esc(b.target?.name || '—')}</b> — 📸 ${esc(b.name)}: ${(b.items || []).length} заданий`
      : `• <b>${esc(b.target?.name || '—')}</b> — ${b.pages.length} стр., ${sizeMB(b.size || 0)}${b.paraCrops ? '' : ' · <i>старая обработка</i>'}`));
    const ch = await this.s.get('bookChannel');
    const missing = await this.subjectsWithoutBook(books).catch(() => []);
    const text = `📚 <b>Книги на GitHub:</b> ${books.length} шт · ${sizeMB(used)} из 2 ГБ\n`
      + `📦 Канал для страниц: ${ch ? `«${esc(ch.title)}»${(await this.s.get('bookExtra'))?.length ? ` + ещё ${(await this.s.get('bookExtra')).length}` : ''}` : 'не подключён'}\n`
      + `${(await this.s.list({ prefix: 'bookjob:' })).size ? `⏳ В обработке: ${(await this.s.list({ prefix: 'bookjob:' })).size}\n` : ''}\n`
      + (lines.length ? lines.join('\n') : 'Пока пусто. Пришли PDF прямо в чат (до 20 МБ) или ссылку на Google Диск.')
      + (missing.length ? `\n\n📭 <b>Без книги:</b> ${missing.map(esc).join(', ')}` : '')
      + '\n\nСтраницы: <code>рус стр 51</code>, <code>стр 51, 53 русский</code>\nТемы: <code>инфа п18</code>, <code>п1-4</code>, <code>гл2 т1</code>, <code>п24 вопросы</code>'
      + '\nЗадания: <code>рус п18 №5</code>, <code>№1-2, 5-7</code>, <code>стр 57 дом 1-2</code>'
      + '\nПоиск по словам: <code>найди клетка</code>';
    const bIc = (b) => (b.kind === 'collection' ? '📸' : (b.target?.type === 's' && subjIc(b.target.name)) || '📚');
    const rows = books.map((b) => [btn(`${bIc(b)} ${b.target?.name || b.name}${b.kind === 'collection' ? ` · ${b.name}` : ''}`.slice(0, 40), `bo:${b.id}`)]);
    const plain = books.filter((b) => b.kind !== 'collection');
    if (plain.length) rows.push([btn(`🔄 Обновить все книги (${plain.length})`, 'brpa')]);
    rows.push([btn(`📖 Страницы при «Начать»: ${st.bookPages === false ? 'выкл' : 'вкл'}`, 'bt')]);
    const noSearch = books.filter((b) => b.kind !== 'collection' && (b.search?.v || 0) < 3).length;
    if (noSearch) rows.push([btn(`🔎 ${books.some((b) => b.search) ? 'Обновить' : 'Включить'} поиск по словам (${noSearch})`, 'bsi')]);
    const likes = ((await this.s.get('bklikes')) || []).length;
    if (likes) rows.push([btn(`👍 Понравившиеся (${likes})`, 'blkl')]);
    // окно «Вырезки»: владелец сам листает вырезки всех книг и кладёт плохие в папки (books/review.js)
    const base = (this.env.APP_URL || (await this.s.get('origin')) || '').replace(/\/$/, '');
    if (plain.length && base && !this.lite && !this.sandbox) rows.push([{ text: '🔍 Проверить вырезки', web_app: { url: `${base}/review` } }]);
    rows.push([btn('📸 Задачник из фото', 'bcn'), btn(ch ? '📦 Сменить канал' : '📦 Подключить канал', 'bch')]);
    rows.push([btn('◀ Настройки', 'sm:')]);
    return { text, markup: kb(rows) };
  },

  // Примеры запросов к этой книге: «рус стр 10», «рус п1», «рус №1»
  bookTries(b) {
    const paras = Object.keys(b.paras || {});
    const tasks = Object.values(b.tasks || {}).reduce((n, v) => n + v.length, 0);
    const ex = b.target?.type === 's' ? (SUBJECT_ALIASES.find(([, al]) => al.includes(norm(b.target.name)))?.[1]?.[1] || norm(b.target.name)) : norm(b.target?.name || '');
    return [`${ex} стр ${Math.min(10, b.pages.length)}`, ...(paras.length ? [`${ex} п${paras[0]}`] : []),
      ...(tasks ? [b.taskKind === 'icons' ? `${ex} стр ${Object.keys(b.tasks)[0] - (b.offset || 0)} №1` : `${ex} №${Object.values(b.tasks)[0][0][0]}`] : []),
      ...Object.keys(XBLOCKS).flatMap((x) => { // «п2 для размышления» — если такие блоки в книге есть
        const k = Object.keys(b.paraCrops || {}).find((p) => b.paraCrops[p].x?.[x]?.length);
        return k ? [`${ex} п${k} ${XBLOCKS[x].toLowerCase()}`] : [];
      })];
  },

  // Карточка книги — в том же стиле, что профиль: заголовок, таблица, примеры, предупреждения.
  // head — строка над карточкой («✅ Книга готова», «♻️ Заменил»…)
  bookCardHtml(b, head = '') {
    let h = head ? `<p><b>${head}</b></p>` : '';
    h += `<p><b>${bookIc(b)} ${bookTitle(b)}</b></p><p><i>${esc(b.title || prettyName(b.name))}</i></p>`;
    if (b.kind === 'collection') {
      const its = b.items || [];
      const paras = [...new Set(its.map((i) => i.p).filter(Boolean))];
      const rows = [['📸 Заданий из фото', `<b>${its.length}</b>`], ...(paras.length ? [['📖 Параграфы', paras.slice(0, 15).join(', ')]] : [])];
      return h + `<table bordered>${rows.map(([x, y]) => `<tr><td>${x}</td><td>${y}</td></tr>`).join('')}</table>`;
    }
    const paras = Object.keys(b.paras || {});
    const tasks = Object.values(b.tasks || {}).reduce((n, v) => n + v.length, 0);
    const rows = [
      ['📄 Страницы', `<b>${b.pages.length}</b>${b.offset ? ` <i>(в PDF сдвиг ${b.offset})</i>` : ''}`],
      [`📖 ${b.paraKind === 'toc' ? 'Уроки' : 'Параграфы'}`, paras.length ? `<b>${paras.length}</b> · §${paras[0]}–§${paras[paras.length - 1]}` : '<i>не нашёл</i>'],
      ['✏️ Задания', tasks ? `<b>${tasks}</b>${b.taskKind === 'icons' ? ' <i>(по значкам)</i>' : ''}` : '<i>не нашёл</i>'],
      ['🔎 Поиск по словам', b.search?.v ? 'есть' : '<i>нет</i>'],
      ['💾 Размер', sizeMB(b.size || 0)],
      ...(b.squeeze ? [['🗜 Сжатие', squeezeLine(b.squeeze)]] : []),
      ...(b.library ? [['🗂 Хранилище', shelfLine(b.library)]] : []),
      ...(b.icons?.length ? [['🏷 Значки', b.icons.map((x) => esc(x.names?.[0] || '—')).join(', ')]] : []),
    ];
    h += `<table bordered>${rows.map(([x, y]) => `<tr><td>${x}</td><td>${y}</td></tr>`).join('')}</table>`;
    const warn = [
      ...(b.paraCrops ? [] : ['Старая обработка — нажми «🔄 Обработать заново», чтобы заработали главы и «вопросы».']),
      ...(b.failedPages?.length ? [`Telegram не принял страницы: ${b.failedPages.slice(0, 20).join(', ')}${b.failedPages.length > 20 ? '…' : ''} — их бот прислать не сможет.`] : []),
      ...(b.failedTasks ? [`Не загрузились вырезанные задания: ${b.failedTasks} шт. — по ним бот пришлёт всю страницу.`] : []),
    ];
    // непонятное в разборе и в сжатии ИИ видит сам (журналы learn/, листы review) — в карточке не пишем (владелец, 29.11: «убери эту хуйню»)
    h += warn.map((w) => `<blockquote>⚠️ ${w}</blockquote>`).join('');
    h += `<details><summary>💡 Как спросить</summary><ul>${this.bookTries(b).map((t) => `<li><b>${esc(t)}</b></li>`).join('')}</ul></details>`;
    return h;
  },

  bookCard(b) {
    if (b.kind === 'collection') {
      return { html: this.bookCardHtml(b), markup: kb([[btn('📸 Добавить задания', `bca:${b.id}`)], [btn('🗑 Удалить', `bx:${b.id}`), btn('◀ Книги', 'bkm')]]) };
    }
    const rows = [];
    if (b.icons?.length) rows.push([btn('🏷 Названия значков', `bn:${b.id}:0`)]);
    const shelf = b.library?.meta?.subject && b.library.meta.grade; // школьный учебник: предмет и класс узнали
    if (shelf && !b.library.meta.year) rows.push([btn('📅 Год издания', `byr:${b.id}`)]); // в книге года нет
    if (b.collage) rows.push([btn('🖼 Коллаж тем', `bcl:${b.id}`)]);
    rows.push([btn(b.pics ? `🖼 Картинки (${b.pics}) — ещё раз` : '🖼 Картинки', `bpx:${b.id}`)]);
    if (shelf) rows.push([btn(b.part ? `📘 Часть ${b.part}` : '📘 Часть книги', `bpt:${b.id}`)]); // учебник из нескольких частей
    // не школьный учебник («Другое»): своё название (у школьных — шаблон «Название - N класс (год)», его не меняем)
    if (/\/Другое\//.test(b.library?.path || '')) rows.push([btn('✏️ Переименовать', `bmv:${b.id}`)]);
    rows.push([btn('🔄 Обработать заново', `brp:${b.id}`)]);
    rows.push([btn('🗑 Удалить', `bx:${b.id}`), btn('◀ Книги', 'bkm')]);
    return { html: this.bookCardHtml(b), markup: kb(rows) };
  },

  // Показать карточку в этом сообщении; не вышло (сообщение другого вида или удалено) — новым, старое убрать
  async showBookRich(msgId, html, markup) {
    if (msgId) {
      const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, rich_message: { html }, ...(markup ? { reply_markup: markup } : {}) });
      if (r?.ok !== false || /not modified/i.test(r?.description || '')) return r;
      await this.tg.deleteMany(this.owner, [msgId]).catch(() => {});
    }
    return this.tg.sendRich(this.owner, html, markup ? { reply_markup: markup } : {});
  },

  async onBookCallback(kind, a, b, c, msgId) {
    // правка сообщения; если не вышло (это была карточка-rich или сообщение удалено) — новое, старое убрать
    const editText = async (text, markup) => {
      const r = await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text, parse_mode: 'HTML', ...(markup ? { reply_markup: markup } : {}) });
      if (r?.ok !== false || /not modified/i.test(r?.description || '')) return r;
      if (msgId) await this.tg.deleteMany(this.owner, [msgId]).catch(() => {});
      return this.tg.send(this.owner, text, markup ? { reply_markup: markup } : {});
    };
    switch (kind) {
      case 'bk': { // привязать
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const t = (await this.bookTargets()).find((x) => x.type === b && String(x.id) === c);
        if (!t) return 'Не нашёл, к чему привязать';
        const old = this.bookFor(await this.books(), t.type, t.id);
        if (old && old.id !== book.id && book.kind !== 'collection' && old.kind !== 'collection') { await this.ghDeleteAsset(old.asset); await this.ghDeleteAsset(old.fids); await this.s.delete(`book:${old.id}`); await this.dropBookSearch(old.id); }
        book.target = { type: t.type, id: t.id, name: t.name };
        await this.s.put(`book:${a}`, book);
        if (book.kind === 'collection') {
          await editText(`📸 «${esc(book.name)}» → ${esc(t.name)}`);
          await this.collectionAddMode(book.id);
          return true;
        }
        await this.showBookRich(msgId, this.bookReadyHtml(book), kb([[btn('📚 Все книги', 'bkm')]]));
        await this.askIconNames(book.id, 0);
        return true;
      }
      case 'br': { // заменить старую
        const book = await this.s.get(`book:${a}`);
        const old = await this.s.get(`book:${b}`);
        if (!book || !old) return 'Книга не найдена';
        book.target = old.target;
        await this.ghDeleteAsset(old.asset);
        await this.s.delete(`book:${old.id}`);
        await this.s.put(`book:${a}`, book);
        await this.showBookRich(msgId, this.bookReadyHtml(book, '♻️ Заменил — книга готова'), kb([[btn('📚 Все книги', 'bkm')]]));
        await this.askIconNames(book.id, 0);
        return true;
      }
      case 'bd': case 'bx': { // удалить
        const book = await this.s.get(`book:${a}`);
        if (book) { await this.ghDeleteAsset(book.asset); await this.ghDeleteAsset(book.fids); await this.s.delete(`book:${a}`); await this.dropBookSearch(a); }
        if (kind === 'bd') { await editText('🗑 Книгу удалил.'); return true; }
        const s = await this.booksMenu();
        await editText(s.text, s.markup);
        return 'Удалено';
      }
      case 'bn': await this.askIconNames(a, Number(b) || 0); return true;
      case 'byr': // «📅 Год издания» — года в книге нет
        await this.s.put('state', { step: 'bk_year', book: a });
        await this.reply('📅 Напиши год издания этого учебника, например <code>2022</code> — в самой книге его нет. Книга получит название по шаблону и ляжет в хранилище с годом.');
        return true;
      case 'bmv': { // «✏️ Переименовать» — книга из «Другое»
        const book = await this.s.get(`book:${a}`);
        if (!/\/Другое\//.test(book?.library?.path || '')) { await this.reply('✏️ Переименовать можно только книгу из папки «Другое» — у школьных учебников название по шаблону.'); return true; }
        await this.s.put('state', { step: 'bk_name', book: a });
        await this.reply(`✏️ Как назвать книгу? Сейчас: <b>${esc(book.title || prettyName(book.name))}</b>.\nНапиши новое название — так она будет называться в боте и в хранилище (папка «Другое»).`);
        return true;
      }
      case 'bpt': { // «📘 Часть книги»
        const book = await this.s.get(`book:${a}`);
        await this.s.put('state', { step: 'bk_part', book: a });
        await this.reply(`📘 Какая это часть учебника? Напиши цифру: <code>1</code>, <code>2</code>…${book?.part ? ' или <code>0</code>, если книга одна' : ''}. На обложке номера нет — после этого книга получит название вроде «Литература - 10 класс, часть 1 (2022)» и так ляжет в хранилище.`);
        return true;
      }
      case 'bcl': { // «🖼 Коллаж тем» — квадратные карточки тем (делает book.py) альбомами по 10: в Telegram это сетка квадратов
        const book = await this.s.get(`book:${a}`);
        const cards = Array.isArray(book?.collage) ? book.collage : book?.collage ? [['', book.collage]] : [];
        if (!cards.length) { await this.reply('🖼 Коллажа у этой книги нет — он делается при обработке.'); return true; }
        const name = book.title || prettyName(book.name);
        for (let i = 0; i < cards.length; i += 10) {
          const part = cards.slice(i, i + 10);
          const cap = `🖼 ${name} · ${part[0][0] ? `темы ${part[0][0]}–${part.at(-1)[0]}` : 'темы'}`;
          if (part.length === 1) await this.bookCall('sendPhoto', { chat_id: this.owner, photo: part[0][1], caption: cap });
          else await this.bookCall('sendMediaGroup', { chat_id: this.owner, media: part.map(([, f], j) => ({ type: 'photo', media: f, ...(j ? {} : { caption: cap }) })) });
        }
        return true;
      }
      case 'bch': await this.reply(`📦 ${CHANNEL_HELP}`); return true;
      case 'bcn': await this.newCollection(); return true;
      case 'bca': await this.collectionAddMode(a); return true;
      case 'bcd': {
        await this.s.delete('state');
        const book = await this.s.get(`book:${a}`);
        await editText(`📸 «${esc(book?.name || '')}»: ${(book?.items || []).length} заданий. Добавить ещё — ⚙️ Настройки → 📚 Книги.`);
        return true;
      }
      case 'brp': case 'brpa': { // обработать заново / обновить все — пока идут работы, нельзя
        const busy = await this.bookBusy('upload');
        if (busy) { await this.reply(busy); return true; }
        return this.hourglass(() => this.onBookCallback(`${kind}!`, a, b, c, msgId));
      }
      case 'brp!': { // обработать заново (PDF уже в релизе)
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const channel = await this.s.get('bookChannel');
        if (!channel) { await this.reply(`📦 Сначала подключи канал.\n\n${CHANNEL_HELP}`); return true; }
        const job = { id: a, src: 'release', name: book.name, size: book.size, reprocess: true, batch: true, squeeze: needSqueeze(book), year: book.year, part: book.part, at: Date.now(), tries: 0 };
        await this.s.put(`bookjob:${a}`, job);
        const r = await this.dispatchBook(job, channel);
        if (!r.ok) { await this.s.delete(`bookjob:${a}`); await editText(`⚠️ Не смог запустить: ${esc(r.error)}`); return true; }
        await this.batchStart('one', [a], null); // отдельным сообщением: «чистый чат» его не удалит
        return true;
      }
      case 'bkx': { // ✖ Отменить: bkx:b — всё, что ещё идёт в общем сообщении; bkx:<id> — новая книга («Принял»)
        if (a === 'b') {
          const bb = await this.s.get('bookBatch');
          const wait = Object.keys(bb?.items || {}).filter((id) => bb.items[id].s === 'wait');
          await this.bookCancel(wait);
          const cur = await this.s.get('bookBatch');
          if (cur?.items) {
            for (const id of wait) if (cur.items[id]?.s === 'wait') cur.items[id] = { s: 'stop' };
            if (!cur.msgId && msgId) cur.msgId = msgId;
            await this.s.put('bookBatch', cur);
            await this.batchShow(cur);
          }
          return true;
        }
        const job = await this.s.get(`bookjob:${a}`);
        if (!job) { await editText('Обработка уже закончилась.'); return true; }
        await this.bookCancel([a]);
        if (job.pics) { await editText(`✖ <b>Отменил</b> выгрузку картинок «${esc(job.label || prettyName(job.name))}». Что уже ушло в группу — там и осталось.`, kb([[btn('📖 Книга', `bo:${a}`)]])); return true; }
        await editText(`✖ <b>Отменил</b>${job.name ? ` «${esc(prettyName(job.name))}»` : ''} — книга не загружена.`, kb([[btn('📚 Все книги', 'bkm')]]));
        return true;
      }
      case 'brpa!': { // обновить все книги разом (после новой версии обработки)
        const channel = await this.s.get('bookChannel');
        if (!channel) { await this.reply(`📦 Сначала подключи канал.\n\n${CHANNEL_HELP}`); return true; }
        const ids = await this.reprocessAll(channel);
        if (!ids.length) { await editText('⚠️ Не смог запустить обработку на GitHub.'); return true; }
        await this.batchStart('upd', ids, null);
        const s = await this.booksMenu();
        await editText(s.text, s.markup); // меню книг остаётся как было
        return true;
      }
      case 'bre': {
        const job = await this.s.get(`bookfail:${a}`);
        if (!job) return 'Уже нечего повторять';
        await this.s.delete(`bookfail:${a}`);
        await editText('🔄 Повторяю…');
        await this.startBook({ src: job.src, fileId: job.fileId, url: job.url, name: job.name, size: job.size });
        return true;
      }
      case 'bo': {
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const s = this.bookCard(book);
        await this.showBookRich(msgId, s.html, s.markup);
        return true;
      }
      case 'bkdr': await this.bookBatchDemo(msgId, true); return true; // «Повторить» в имитации
      case 'bkm': { // «◀ Книги» из карточки
        const s = await this.booksMenu();
        await editText(s.text, s.markup);
        return true;
      }
      case 'bt': {
        const st = await this.settings();
        await this.s.put('settings', { ...st, bookPages: st.bookPages === false });
        const s = await this.booksMenu();
        await editText(s.text, s.markup);
        return true;
      }
      case 'bqm': { // выбрали книгу для нескольких запросов сразу
        const book = await this.s.get(`book:${a}`);
        const pend = await this.s.get('bqpend');
        if (!book || !pend) return 'Запрос устарел — напиши ещё раз';
        await this.s.delete('bqpend');
        await editText(`📚 ${esc(book.target?.name || book.name)}`);
        await this.sendBookQueries(book, pend.qs);
        return true;
      }
      case 'bnt': // «❌ не то» — сначала спросить (нажал случайно — «Нет»)
        await this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: msgId,
          reply_markup: kb([[btn('✅ Да, не то', `bnty:${a}`), btn('↩️ Нет', `bntn:${a}`)]]) }).catch(() => {});
        return 'Точно не то? Что-то не так с картинкой или бот взял не ту?';
      case 'bnty': await this.bookWrong(a, msgId); return 'Записал';
      case 'bntn': // передумал — кнопки как были
        await this.tg.call('editMessageReplyMarkup', { chat_id: this.owner, message_id: msgId, reply_markup: answerKb(a, !!(await this.s.get(`bnt:${a}`))?.liked) }).catch(() => {});
        return 'Ок, отменил';
      case 'bns': await this.s.delete('state'); return 'Ок'; // «Пропустить» комментарий к «не то»
      case 'bpx': await this.bookPicsStart(a); return true; // «🖼 Картинки» в карточке
      case 'bpc': // «🔁 Другая группа» для картинок (прежняя остаётся, пока не добавили в новую)
        await this.s.put('state', { step: 'bk_pics', book: null, at: Date.now() });
        await this.reply(`🖼 ${PICS_HELP}`, kb([[btn('✖ Отмена', 'bpn')]]));
        return true;
      case 'bpn': await this.s.delete('state'); await editText('🖼 Ок, не выгружаю.'); return true;
      case 'bnu': await this.bookWrongUndo(a, msgId); return 'Отменил';
      case 'blk': return this.bookLike(a, msgId); // «👍» под ответом по книге
      case 'blkl': await this.sendLikes(); return true; // меню: «👍 Понравившиеся»
      case 'bq': { // выбрали книгу (или место задания) для запроса
        const book = await this.s.get(`book:${a}`);
        if (!book) return 'Книга не найдена';
        const k = b.match(/^k([\d.]+)-(\d+)$/);
        if (book.kind === 'collection') { const q = qDecode(b); if (q) await this.sendCollectionQuery(book, q); return true; }
        if (k) {
          const hit = (book.tasks?.[k[2]] || []).find(([n]) => String(n) === k[1]);
          if (hit) await this.bookCall('sendPhoto', { chat_id: this.owner, photo: hit[1], caption: `📚 ${book.target?.name || book.name} · №${k[1]} (стр. ${Number(k[2]) - (book.offset || 0)})` });
          return true;
        }
        const q = qDecode(b);
        if (!q) return true;
        await editText(`📚 ${esc(book.target?.name || book.name)}`);
        this.bntText = `${book.part ? `ч${book.part} ` : ''}${b}`;
        await this.sendBookQuery(book, q);
        return true;
      }
      default: return false;
    }
  },
};
