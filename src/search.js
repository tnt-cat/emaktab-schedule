// Поиск «когда русский» (уроки, допы, хобби). Поиск по словам в книгах — books/find.js.
import { esc, subjName, subjIc } from './render.js';
import { todayISO, localHM, addDays, weekday, mondayOf, ddmm, WD_SHORT, WEEKDAYS, shortHuman, parseDateQuery } from './time.js';

// корень русского слова → как он пишется в узбекских названиях предметов
const STEM_UZ = { истор: ['tarix'], литер: ['adabiy'], матем: ['matem'], геогр: ['geogr'], биоло: ['biolo'], физик: ['fizik'], химия: ['kimyo'] };
import { SUBJECT_ALIASES, norm } from '../books/books.js';

// расстояние Левенштейна (для опечаток: «руский» → «русский»)
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

// насколько запрос похож на название: 3 — точно, 2 — начало слова, 1 — с опечаткой, 0 — нет
export function nameScore(q, aliases) {
  let best = 0;
  for (const a of aliases) {
    if (!a) continue;
    if (a === q) return 3;
    if ((q.length >= 2 && a.startsWith(q)) || (a.length >= 3 && q.startsWith(a))) best = Math.max(best, 2);
    else if (q.length >= 5 && lev(q, a.slice(0, q.length)) <= 1) best = Math.max(best, 1);
    // по отдельным словам названия: «история узб» → «узб»
    for (const t of a.split(/[\s\-.]+/)) if (t.length >= 3 && q.length >= 3 && (t.startsWith(q) || q.startsWith(t))) best = Math.max(best, 2);
  }
  return best;
}

const ordinal = (n) => `${n}-й`;
const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });


export const searchMethods = {
  // ---------------- «когда …» ----------------
  parseWhen(text) {
    const m = norm(text).match(/^(?:а\s+)?когда\s+(?:у\s+(?:меня|нас)\s+|будет\s+|следующ\S*\s+|ближайш\S*\s+)*(.+?)\??$/);
    return m ? m[1].replace(/^(урок|предмет)\s+/, '').trim() : null;
  },

  // «когда …»: карточка предмета (или допа/хобби) с ближайшими уроками и кнопкой на день
  async whenSearch(q) {
    const today = todayISO();
    const now = localHM();
    let days = {};
    let stale = false;
    if (!this.nosite) {
      try {
        ({ days, stale } = await this.getDays(today, addDays(mondayOf(today), 13)));
      } catch { /* без сайта — только допы и хобби */ }
    }
    const subjects = new Map();
    for (const iso of Object.keys(days).sort()) for (const l of days[iso].lessons || []) if (!subjects.has(l.subjId || l.subj)) subjects.set(l.subjId || l.subj, l.subj);
    const found = [];
    for (const [id, name] of subjects) {
      const al = SUBJECT_ALIASES.find(([re]) => re.test(name))?.[1] || [];
      const sc = nameScore(q, [...al, norm(subjName(name)), norm(name)]);
      if (sc) found.push({ type: 's', id, name: subjName(name), raw: name, sc });
    }
    for (const [prefix, type] of [['dop:', 'd'], ['hobby:', 'h']]) {
      for (const x of await this.listPrefix(prefix)) {
        const sc = nameScore(q, [norm(x.name)]);
        if (sc) found.push({ type, id: x.id, name: x.name, x, sc });
      }
    }
    if (!found.length) {
      const names = [...subjects.values()].map(subjName);
      return { html: `<p>🔎 Не нашёл «${esc(q)}» ни в расписании, ни в допах.</p>${names.length ? `<p>Предметы: ${names.map(esc).join(', ')}</p>` : ''}`, markup: null };
    }
    const top = Math.max(...found.map((f) => f.sc));
    const list = found.filter((f) => f.sc === top).slice(0, 3);
    const cards = list.map((f) => (f.type === 's' ? this.whenLesson(f, days, today, now) : this.whenExtra(f, today, now)));
    const rows = cards.flatMap((c) => c.rows || []);
    return {
      html: cards.map((c) => c.html).join('') + (stale ? '<p><i>⚠️ Сайт сейчас недоступен — расписание из сохранённого.</i></p>' : ''),
      markup: rows.length ? kb(rows) : null,
    };
  },

  // «через 2 дня», «завтра», «сегодня», «через 40 мин»
  untilText(iso, start, today, now) {
    const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
    if (iso === today) {
      const d = toMin(start) - toMin(now);
      if (d <= 0) return 'идёт сейчас';
      return d < 60 ? `через ${d} мин` : `через ${Math.floor(d / 60)} ч ${d % 60 ? `${d % 60} мин` : ''}`.trim();
    }
    const n = Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
    if (n === 1) return 'завтра';
    const w = n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дня' : 'дней';
    return `через ${n} ${w}`;
  },

  whenLesson(f, days, today, now) {
    const icon = subjIc(f.raw || f.name) || '📚';
    const next = [];
    for (const iso of Object.keys(days).filter((d) => d >= today).sort()) {
      for (const l of days[iso].lessons || []) {
        if ((l.subjId || l.subj) !== f.id) continue;
        if (iso === today && l.end <= now) continue;
        next.push({ iso, l });
      }
    }
    let h = `<p><b>${icon} ${esc(f.name)}</b></p>`;
    const rows = [];
    const first = next.find((x) => !x.l.canceled);
    if (first) {
      const { iso, l } = first;
      h += `<blockquote>📆 <b>${shortHuman(iso)}, ${l.n}-й урок</b> · ${l.start}–${l.end} · ${this.untilText(iso, l.start, today, now)}</blockquote>`;
      rows.push([btn(`📆 Расписание: ${WEEKDAYS[weekday(iso)].toLowerCase()}, ${ddmm(iso)}`, `d:${iso}`)]);
    } else h += '<p>В ближайшие две недели уроков нет.</p>';
    const rest = next.filter((x) => x !== first).slice(0, 4);
    if (rest.length) {
      h += '<p><b>Дальше</b></p><table bordered>' + rest.map(({ iso, l }) => `<tr><td>${WD_SHORT[weekday(iso)]}, ${ddmm(iso)}</td>`
        + `<td>${l.n}-й урок</td><td>${l.canceled ? '<s>отменён</s>' : `${l.start}–${l.end}`}</td></tr>`).join('') + '</table>';
    }
    // каждую неделю — по последней известной неделе с уроками в этот день
    const byWd = new Map();
    for (const iso of Object.keys(days).sort()) {
      const ls = days[iso].lessons || [];
      if (!ls.length) continue;
      byWd.set(weekday(iso), ls.filter((l) => (l.subjId || l.subj) === f.id && !l.canceled).map((l) => l.n));
    }
    const pattern = [...byWd].filter(([, n]) => n.length).sort((a, b) => a[0] - b[0])
      .map(([wd, n]) => `${WD_SHORT[wd]} — ${n.map(ordinal).join(' и ')}`);
    if (pattern.length) h += `<p>🗓 <b>Каждую неделю:</b> ${pattern.join(' · ')}</p>`;
    // по неделе урок должен быть раньше ближайшего, а на сайте его нет — говорим прямо, что там
    const usual = new Set([...byWd].filter(([, n]) => n.length).map(([wd]) => wd));
    const gaps = [];
    for (let d = today; first && d < first.iso; d = addDays(d, 1)) {
      if (!usual.has(weekday(d))) continue;
      const ls = days[d]?.lessons;
      if (d === today && (ls || []).some((l) => (l.subjId || l.subj) === f.id)) continue; // сегодня уже прошёл
      const why = !days[d] ? 'сайт не отдал расписание' : !ls?.length ? 'по сайту уроков нет' : (ls.find((l) => (l.subjId || l.subj) === f.id)?.canceled ? 'урок отменён' : 'по сайту этого урока нет');
      gaps.push(`${WD_SHORT[weekday(d)]}, ${ddmm(d)} — ${why}`);
    }
    if (gaps.length) h += `<p><i>⚠️ ${gaps.join('; ')}.</i></p>`;
    return { html: h, rows };
  },

  whenExtra(f, today, now) {
    const x = f.x;
    const icon = f.type === 'd' ? '🎓' : '🎯';
    let next = null;
    for (let i = 0; i < 14 && !next; i++) {
      const iso = addDays(today, i);
      if (x.days.includes(weekday(iso)) && !(i === 0 && x.end <= now)) next = iso;
    }
    let h = `<p><b>${icon} ${esc(x.name)}</b></p>`;
    const rows = [];
    if (next) {
      h += `<blockquote>📆 <b>${shortHuman(next)}</b> · ${x.start}–${x.end} · ${this.untilText(next, x.start, today, now)}</blockquote>`;
      rows.push([btn(`📆 Расписание: ${WEEKDAYS[weekday(next)].toLowerCase()}, ${ddmm(next)}`, `d:${next}`)]);
    }
    h += `<p>🗓 <b>Каждую неделю:</b> ${x.days.map((d) => WD_SHORT[d]).join(', ')} · ${x.start}–${x.end}</p>`;
    return { html: h, rows };
  },

  // ---------- «домашка русский стр 57»: своя домашка на следующий урок ----------
  parseHwAdd(text) {
    const m = String(text || '').trim().match(/^(?:домашк[аиуе]|дз|д\/з|задали)\s*[:,—-]?\s+(.{2,500})$/is);
    return m ? m[1].trim() : null;
  },

  // предметы с ближайших двух недель → [{id, name}]
  async hwSubjects() {
    const today = todayISO();
    const { days } = await this.getDays(today, addDays(today, 13));
    const map = new Map();
    for (const iso of Object.keys(days).sort()) for (const l of days[iso].lessons || []) if (l.subjId && !map.has(l.subjId)) map.set(l.subjId, l.subj);
    return { days, list: [...map].map(([id, name]) => ({ id, name })) };
  },

  // «рус лит стр 5» → предмет «Русская литература» и текст «стр 5». Берём самое длинное начало (1–3 слова),
  // каждое слово которого — начало слова в названии предмета (или его сокращении).
  pickHwSubject(rest, list) {
    const words = norm(rest).split(/\s+/);
    const raw = rest.trim().split(/\s+/);
    const fits = (qs, alias) => {
      const ts = alias.split(/[\s\-.]+/).filter(Boolean);
      let j = 0;
      for (const q of qs) {
        while (j < ts.length && !(ts[j].startsWith(q) && q.length >= 2)) j++;
        if (j >= ts.length) return false;
        j++;
      }
      return true;
    };
    for (let k = Math.min(3, words.length); k >= 1; k--) {
      const qs = words.slice(0, k);
      // одно слово — ещё и по корню: «история» → и «Вс.истор», и «Истор.Узб.» (и узбекское «tarixi»)
      const stem = k === 1 && qs[0].length >= 5 ? qs[0].slice(0, 5) : null;
      const stems = stem ? [stem, ...(STEM_UZ[stem] || [])] : [];
      const hit = list.filter((s) => {
        const al = [...(SUBJECT_ALIASES.find(([re]) => re.test(s.name))?.[1] || []), norm(subjName(s.name)), norm(s.name)];
        return al.some((a) => a === qs.join(' ') || fits(qs, a) || (stems.length && a.split(/[\s\-.']+/).some((t) => stems.some((x) => t.startsWith(x)))));
      });
      if (hit.length) return { hit, text: raw.slice(k).join(' ') };
    }
    // опечатка в одном слове: «руский стр 57»
    const one = list.filter((s) => nameScore(words[0], [norm(subjName(s.name)), norm(s.name)]) === 1);
    return one.length ? { hit: one, text: raw.slice(1).join(' ') } : null;
  },

  nextLesson(days, subjId) {
    const today = todayISO();
    for (const iso of Object.keys(days).sort()) {
      if (iso <= today) continue;
      const l = (days[iso].lessons || []).find((x) => String(x.subjId) === String(subjId) && !x.canceled);
      if (l) return { iso, l };
    }
    return null;
  },

  async onHwText(text) {
    const rest = this.parseHwAdd(text);
    if (!rest) return false;
    const help = 'Пиши так: <code>домашка русский стр 57</code> — запишу на следующий урок.';
    if (this.nosite) return void await this.reply(`✍️ Записать домашку — кнопкой «➕ Записать домашку».`, kb([[btn('➕ Записать домашку', 'hn:')]])) || true;
    let got;
    try { got = await this.hwSubjects(); } catch (e) { return void await this.reply('⚠️ Не получилось открыть расписание — попробуй кнопкой «➕ Записать домашку».', kb([[btn('➕ Записать домашку', 'hn:')]])) || true; }
    const pick = this.pickHwSubject(rest, got.list);
    if (!pick && parseDateQuery(rest, todayISO())) return void await this.showDay(parseDateQuery(rest, todayISO())) || true; // «домашка на завтра» — это про день, а не запись
    if (!pick) return void await this.reply(`🤔 Не понял, какой предмет. ${help}`, kb([[btn('➕ Записать домашку', 'hn:')]])) || true;
    if (pick.hit.length > 1) {
      // «история стр 5»: узб. или всемирная — спросим
      await this.s.put('state', { step: 'hw_pick', text: pick.text.slice(0, 500) });
      return void await this.reply(`✍️ Какой предмет?${pick.text ? ` Задание: <i>${esc(pick.text)}</i>` : ''}`,
        kb([...pick.hit.slice(0, 6).map((s) => [btn(subjName(s.name), `hz:${s.id}`)]), [btn('✖️ Отмена', 'hc')]])) || true;
    }
    return this.hwQuickSave(pick.hit[0].id, pick.text, got.days);
  },

  // записать текст на следующий урок предмета
  async hwQuickSave(subjId, text, days) {
    if (!days) ({ days } = await this.hwSubjects());
    const nx = this.nextLesson(days, subjId);
    if (!nx) return void await this.reply('Ближайших уроков по этому предмету не нашёл (на 2 недели вперёд).') || true;
    if (!text) { // «домашка история» — предмет есть, задания нет: спросим, что задали (на следующий урок)
      const s = await this.addHwAskText(nx.iso, nx.l.n);
      return void await this.reply(s.text, s.markup) || true;
    }
    await this.createOwnHw({ date: nx.iso, n: nx.l.n, subj: nx.l.subj, subjId }, text.slice(0, 500), [],
      `✍️ <b>${esc(subjName(nx.l.subj))}</b>, ${shortHuman(nx.iso)} — <i>${esc(text.slice(0, 200))}</i>`);
    return true;
  },
};
