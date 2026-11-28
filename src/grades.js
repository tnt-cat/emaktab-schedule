// Этап 4: оценки — уведомления о новых, экран предмета, четверти, итог за год, прогноз.
import { markHtml, chip, chip5, tablesOk } from './emoji.js';
import { subjIc, subjLabel } from './render.js';
import { esc, subjName } from './render.js';
import { todayISO, addDays, ddmm, MONTHS_GEN } from './time.js';
import { compactQuarter, isPrimary, isHiddenSubject } from './emaktab.js';
import { xlsx } from './xlsx.js';

const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const HOUR = 3600 * 1000;

// Шкала: 86+ → «5», 71–85 → «4», 56–70 → «3», ниже → «2» (сверено с оценками сайта)
const GRADES = [[86, 5], [71, 4], [56, 3], [0, 2]];
const toMark5 = (score) => GRADES.find(([min]) => score >= min)[1];

const fmtMark = markHtml;
const score = (s) => (s.five ? null : s.siteScore ?? (s.score || null));
// начальная школа: вместо баллов — средняя оценка, как на сайте («4,83»)
const avg5 = (s) => (s.avg == null ? null : Math.round(s.avg * 100) / 100);
const fmtAvg = (v) => (v == null ? '—' : String(v).replace('.', ','));
const finalChip = (s) => (s.finalMark ? chip5(String(s.finalMark)) : '');
const PARSER = 2; // версия разбора оценок: сменилась — старые оценки не считаем новыми

function mergeHalf(cur, prev) {
  for (const s of cur.subjects) {
    const p = prev.subjects.find((x) => x.id === s.id);
    if (!s.half || !p) continue;
    // оценки прошлой четверти помечаем: они не «новые», даже если бот их ещё не видел
    s.marks = [...p.marks.map((m) => ({ ...m, prev: true })), ...s.marks];
    s.absences = [...(p.absences || []), ...(s.absences || [])];
    s.simpleCount += p.simpleCount;
    s.testSum += p.testSum;
    const simple = s.marks.filter((m) => !m.test).map((m) => m.v);
    s.avg = simple.length ? simple.reduce((a, b) => a + b, 0) / simple.length : null;
    s.score = Math.round((simple.length >= 4 ? s.avg : 0) + s.testSum);
  }
  return cur;
}

export const gradeMethods = {
  // Четверть по номеру (0–3). Полугодовым предметам во 2-й/4-й добавляются оценки 1-й/3-й.
  async quarterByNumber(number, { force = false } = {}) {
    const ctx = await this.context();
    const periods = ctx.periods || [];
    const period = periods.find((p) => p.number === number);
    if (!period) return null;
    const key = `q${PARSER}:${period.id}`;
    const cached = await this.s.get(key);
    const fresh = period.isDefault ? 2 * HOUR : 24 * HOUR;
    const visible = (q) => (q?.subjects ? { ...q, subjects: q.subjects.filter((x) => !isHiddenSubject(x.name)) } : q); // сохранённое раньше — без скрытых предметов
    if (!force && cached && Date.now() - cached.at < fresh) return visible(cached.q);
    try {
      let q = await this.fetchQuarter(ctx, period.id);
      if (number % 2 === 1 && q.subjects.some((s) => s.half)) {
        const prev = periods.find((p) => p.number === number - 1);
        if (prev) q = mergeHalf(q, await this.fetchQuarter(ctx, prev.id));
      }
      await this.s.put(key, { at: Date.now(), q });
      return q;
    } catch (e) {
      if (cached) return visible(cached.q);
      throw e;
    }
  },

  async currentNumber() {
    const ctx = await this.context();
    return (ctx.periods || []).find((p) => p.isDefault)?.number ?? 0;
  },

  // ---------- уведомления о новых оценках ----------
  async checkGrades({ notify = true } = {}) {
    await this.loadEmoji();
    const number = await this.currentNumber();
    const q = await this.quarterByNumber(number, { force: true });
    if (!q) return 0;
    const seen = new Set((await this.s.get('seenMarks')) || []);
    // разбор оценок поменялся (например, «5-» и «4/5+» раньше пропускались) — не шлём их как новые
    const reparse = (await this.s.get('marksParser')) !== PARSER;
    if (reparse) await this.s.put('marksParser', PARSER);
    const first = seen.size === 0 || reparse;
    const fresh = [];
    for (const s of q.subjects) {
      for (const m of s.marks) {
        if (!m.id || seen.has(m.id)) continue;
        seen.add(m.id);
        // оценки прошлой четверти (полугодовые предметы) и выставленные до начала четверти — не новые
        if (m.prev || (q.start && m.date && m.date < q.start)) continue;
        fresh.push({ s, m });
      }
    }
    const prevScores = (await this.s.get('lastScores')) || {};
    const saveSeen = async () => {
      await this.s.put('seenMarks', [...seen]);
      await this.s.put('lastScores', Object.fromEntries(q.subjects.map((x) => [x.id, x.five ? avg5(x) : score(x)])));
    };
    if (first || !fresh.length || !notify) { await saveSeen(); return first ? 0 : fresh.length; }

    // точное время выставления есть в дневнике (createdDate, время UTC)
    const when = {};
    try {
      const today = todayISO();
      const days = await this.fetchRange(addDays(today, -14), today);
      for (const d of Object.values(days)) for (const l of d.lessons) for (const mk of l.marks) if (mk.id && mk.at) when[mk.id] = mk.at;
    } catch (e) {
      console.log('marks time error', e);
    }
    const fmtWhen = (m) => {
      const at = when[m.id];
      if (at) {
        const local = new Date(Date.parse(`${at.slice(0, 19)}Z`) + 5 * 3600000).toISOString();
        return `${ddmm(local.slice(0, 10))} в ${local.slice(11, 16)}`;
      }
      return m.date ? ddmm(m.date) : '';
    };
    // каждая оценка — отдельным блоком: заголовок (значок + предмет) и строка с деталями
    const blocks = fresh.map(({ s, m }) => {
      if (s.five) {
        const a = avg5(s);
        const was = prevScores[s.id];
        const diff = a != null && was != null && a !== was ? ` (было ${fmtAvg(was)})` : '';
        const details = [`🕓 ${fmtWhen(m)}`, esc(m.work)];
        if (a != null) details.push(`средняя: <b>${fmtAvg(a)}</b>${diff}`);
        return `<p><b>${fmtMark(m)} ${esc(subjLabel(s.name))}</b></p><p>${details.join(' · ')}</p>`;
      }
      const sc = score(s);
      const was = prevScores[s.id];
      const diff = sc != null && was != null && sc !== was ? ` (${sc > was ? '+' : ''}${sc - was})` : '';
      const details = [`🕓 ${fmtWhen(m)}`, esc(m.work)];
      if (sc) details.push(`баллы за ${s.half ? 'полугодие' : 'четверть'}: <b>${sc}</b>${diff}`);
      return `<p><b>${fmtMark(m)} ${esc(subjLabel(s.name))}</b></p><p>${details.join(' · ')}</p>`;
    }).join('');
    const r = await this.tg.sendRich(this.owner, `<p><b>📝 ${fresh.length === 1 ? 'Новая оценка' : `Новые оценки (${fresh.length})`}</b></p>${blocks}`,
      { reply_markup: kb([[btn('📝 Все оценки', 'gl:')]]) });
    // отмечаем оценки «увиденными» только если уведомление дошло — иначе пришлём при следующей проверке
    if (r?.ok) await saveSeen();
    await this.logEv(`новых оценок: ${fresh.length}`);
    return fresh.length;
  },

  // ---------- экраны ----------
  quarterTabs(prefix, number, current) {
    // номер четверти — своей иконкой (1️⃣ → значок «1»), выбранная — с точкой
    const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];
    const row = [0, 1, 2, 3].filter((n) => n <= current).map((n) => btn(`${n === number ? '• ' : ''}${NUM[n]} чтв`, `${prefix}${n}`));
    return row;
  },

  async gradesList(number) {
    const current = await this.currentNumber();
    const n = number === '' || number === undefined ? current : Number(number);
    const q = await this.quarterByNumber(n);
    if (!q) return { html: `<h2>📝 Оценки · ${n + 1} четверть</h2><p>Этой четверти в дневнике нет.</p>`, markup: kb([this.quarterTabs('gl:', n, current), [btn('◀ Профиль', 'pf')]]) };
    const subj = [...q.subjects].sort((a, b) => subjName(a.name).localeCompare(subjName(b.name), 'ru'));
    const rows = [];
    for (let i = 0; i < subj.length; i += 2) {
      rows.push(subj.slice(i, i + 2).map((s) => btn(`${subjLabel(s.name)}${s.half ? '*' : ''} · ${s.five ? fmtAvg(avg5(s)) : score(s) ?? '—'}`, `gs:${s.id}:${n}`)));
    }
    rows.push(this.quarterTabs('gl:', n, current));
    rows.push([btn('📅 Итог за год', 'gy'), btn('◀ Профиль', 'pf')]);
    return { html: `<h2>📝 Оценки · ${n + 1} четверть</h2><p>Выбери предмет. Число — ${q.five ? 'средняя оценка' : 'баллы'}.</p>`, markup: kb(rows) };
  },

  async subjectScreen(subjId, number) {
    const current = await this.currentNumber();
    const n = Number(number);
    const q = await this.quarterByNumber(n);
    const s = q?.subjects.find((x) => x.id === subjId);
    if (!s) return { html: '<p>Предмет не найден</p>', markup: kb([[btn('◀ Предметы', `gl:${n}`)]]) };
    let h = `<h2>${subjIc(s.name) || '📝'} ${esc(subjName(s.name))}${s.half ? ' <i>(полугодие)</i>' : ''}</h2>`;
    if (s.marks.length) {
      const list = [...s.marks].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      h += '<ul>' + list.map((m) => `<li>${fmtMark(m)} ${esc(m.work)} · ${m.date ? ddmm(m.date) : '—'}</li>`).join('') + '</ul>';
    } else h += '<p>Оценок пока нет.</p>';

    if (s.five) {
      const rows5 = [['Средняя', s.avg != null ? `${fmtAvg(avg5(s))} (${s.simpleCount} оц.)` : '—']];
      if (s.finalMark) rows5.push([`За ${n + 1} четверть`, finalChip(s)]);
      h += `<table bordered>${rows5.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;
      if (s.marks.some((m) => m.parts.length > 1 || /[+-]/.test(m.label))) {
        h += '<p><i>Плюс и минус на среднюю не влияют, «4/5» — это две оценки: 4 и 5 (так считает сайт).</i></p>';
      }
      if (s.absences?.length) {
        const names = { Б: 'по болезни', П: 'по причине' };
        h += `<details><summary>🏥 Пропуски (${s.absences.length})</summary><ul>`
          + s.absences.map((x) => `<li>${chip(x.v)} ${names[x.v] || esc(x.v)} · ${x.date ? ddmm(x.date) : ''}</li>`).join('') + '</ul></details>';
      }
      return { html: h, markup: kb([this.quarterTabs(`gs:${subjId}:`, n, current), [btn('◀ Предметы', `gl:${n}`)]]) };
    }

    const sc = score(s);
    const rows = [
      ['Средняя', s.avg !== null ? `${s.avg.toFixed(2)} (${s.simpleCount} оц.)` : '—'],
      ['Контрольные', s.testSum ? String(s.testSum) : '—'],
      ['Баллы', sc ?? '—'],
    ];
    if (s.mark5 || s.finalMark) rows.push(['Оценка', String(s.finalMark ?? s.mark5)]);
    h += `<table bordered>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;

    // прогноз
    const tips = [];
    if (s.simpleCount < 4) tips.push(`Нужно ещё ${4 - s.simpleCount} оц., иначе средняя не пойдёт в баллы.`);
    if (!s.half && sc) {
      const now5 = toMark5(sc);
      const next = GRADES.slice().reverse().find(([min, g]) => g > now5 && min > sc);
      tips.push(`Сейчас ${sc} → «${now5}».` + (next ? ` До «${next[1]}» (${next[0]}) не хватает ${next[0] - sc} б.` : ''));
    }
    if (tips.length) h += `<p>🔮 ${tips.join(' ')}</p>`;

    if (s.absences?.length) {
      const names = { Б: 'болел', П: 'по причине' };
      h += `<details><summary>🏥 Пропуски (${s.absences.length})</summary><ul>`
        + s.absences.map((x) => `<li>${chip(x.v)} ${names[x.v] || esc(x.v)} · ${x.date ? ddmm(x.date) : ''}</li>`).join('') + '</ul></details>';
    }
    return {
      html: h,
      markup: kb([this.quarterTabs(`gs:${subjId}:`, n, current), [btn('◀ Предметы', `gl:${n}`)]]),
    };
  },

  async yearScreen() {
    const current = await this.currentNumber();
    const qs = [];
    for (let n = 0; n <= current; n++) qs.push(await this.quarterByNumber(n));
    // значков оценок 2–5 нет — загрузить наборы заново (раньше один сбой Telegram оставлял цифры)
    if (!this.emo?.[3] && this.emo?.[0]) { await this.s.delete('emojiMap'); await this.loadEmoji(); }
    this.useEmoji?.();
    const names = new Map();
    for (const q of qs) for (const s of q?.subjects || []) names.set(s.id, s.name);
    const head = qs.map((_, i) => `<th>${i + 1}</th>`).join('');
    const rows = [...names].sort((a, b) => subjName(a[1]).localeCompare(subjName(b[1]), 'ru')).map(([id, name]) => {
      const cells = qs.map((q) => {
        const s = q?.subjects.find((x) => x.id === id);
        if (!s) return '<td>—</td>';
        if (s.five) return `<td>${s.finalMark ? finalChip(s) : fmtAvg(avg5(s))}</td>`;
        const sc = score(s);
        // выставленная за четверть оценка — значком (если в таблицах значки работают), иначе в скобках
        const fm = s.finalMark ? (tablesOk() && /^[1-5]$/.test(String(s.finalMark)) ? ` ${chip5(String(s.finalMark))}` : ` <b>(${s.finalMark})</b>`) : '';
        return `<td>${sc ?? '—'}${fm}</td>`;
      }).join('');
      return `<tr><td>${esc(subjLabel(name))}</td>${cells}</tr>`;
    }).join('');
    const ctx = await this.s.get('ctx');
    const h = `<h2>📅 Итог ${ctx ? `${ctx.studyYear}/${ctx.studyYear + 1}` : 'за год'}</h2>`
      + `<table bordered striped><tr><th>Предмет</th>${head}</tr>${rows}</table>`
      + (qs.some((q) => q?.five) ? '<p><i>Оценка за четверть, а пока её нет — средняя.</i></p>'
        : `<p><i>Число — баллы за четверть, ${tablesOk() ? 'значок' : 'в скобках'} — выставленная оценка.</i></p>`);
    return { html: h, markup: kb([[btn('◀ Оценки', 'gl:0'), btn('◀ Профиль', 'pf')]]) };
  },

  // ---------- выгрузка оценок в Excel: по годам и четвертям ----------
  async exportCtx() {
    let ctx = await this.context();
    if (!ctx.years) ctx = await this.context({ force: true });
    return ctx;
  },

  yearLabel(y) {
    const cls = y.name ? `${y.name}${/класс/i.test(y.name) ? '' : ' класс'}` : 'Класс';
    return `${cls}${y.year ? ` · ${y.year}/${String(y.year + 1).slice(2)}` : ''}`;
  },

  async exportYears() {
    const ctx = await this.exportCtx();
    return (ctx.years || []).map((y, i) => ({ i, label: this.yearLabel(y), periods: y.periods.map((p) => p.number).sort((a, b) => a - b) }));
  },

  // Четверть любого года. Прошлые годы не меняются — храним навсегда, текущий — обновляем раз в 2 часа.
  async quarterOf(ctx, y, p) {
    const key = `qx${PARSER}:${y.schoolId}:${y.groupId}:${p.id}`;
    const cached = await this.s.get(key);
    if (cached && (!y.current || Date.now() - cached.at < 2 * HOUR)) return cached.q;
    const json = await this.withSession(() => this.em.api(`/api/v2/marks/school/${y.schoolId}/person/${y.personId || ctx.personId}`, { groupId: y.groupId, periodId: p.id }));
    const q = compactQuarter(json, { five: isPrimary(y.name) });
    await this.s.put(key, { at: Date.now(), q });
    return q;
  },

  // sel — номер года в списке или 'all'; quarter — 'a' (весь год) или номер четверти 0–3
  async exportGrades(sel, quarter) {
    const ctx = await this.exportCtx();
    const years = sel === 'all' ? ctx.years || [] : [(ctx.years || [])[Number(sel)]].filter(Boolean);
    if (!years.length) return { error: 'Год не найден — открой выгрузку заново.' };
    const cur = await this.currentNumber().catch(() => 3);
    const sheets = [];
    let partial = false;
    for (const y of years) {
      const five = isPrimary(y.name);
      const periods = [...y.periods].sort((a, b) => a.number - b.number)
        .filter((p) => (quarter === 'a' || p.number === Number(quarter)) && !(y.current && p.number > cur));
      const data = [];
      for (const p of periods) {
        try {
          data.push({ p, q: await this.quarterOf(ctx, y, p) });
        } catch (e) {
          if (e?.constructor?.name === 'AuthBlocked') throw e;
          console.log('export quarter', e.stack || e);
          partial = true;
          break;
        }
      }
      if (data.length) sheets.push(this.exportSheet(ctx, y, data, five));
      if (partial) break;
    }
    if (!sheets.length) return { error: partial ? 'Сайт не ответил — попробуй чуть позже.' : 'За выбранное время оценок нет.' };
    const one = years.length === 1 ? years[0] : null;
    const name = one ? `Оценки ${one.name || ''}${quarter === 'a' ? '' : ` ${Number(quarter) + 1} чтв`}`.trim() : 'Оценки';
    return { bytes: xlsx(sheets), name: `${name.replace(/[\\/:*?"<>|]/g, '-')}.xlsx`, partial, count: sheets.length, total: years.length };
  },

  exportSheet(ctx, y, data, five) {
    const H = (v) => ({ v, s: 2 });
    const date = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
    const rows = [[{ v: `${ctx.name} — ${this.yearLabel(y)}`, s: 3 }], [y.school || ctx.school || ''], []];
    // итоги по предметам
    const subj = new Map();
    for (const { q } of data) for (const s of q.subjects) if (!subj.has(s.id)) subj.set(s.id, s.name);
    const list = [...subj].sort((a, b) => subjName(a[1]).localeCompare(subjName(b[1]), 'ru'));
    rows.push([{ v: 'Итоги', s: 1 }]);
    rows.push([H('Предмет'), ...data.flatMap(({ p }) => [H(`${p.number + 1} чтв — ${five ? 'средняя' : 'баллы'}`), H(`${p.number + 1} чтв — оценка`)])]);
    for (const [id, nm] of list) {
      rows.push([subjName(nm), ...data.flatMap(({ q }) => {
        const s = q.subjects.find((x) => x.id === id);
        if (!s) return ['', ''];
        const v = five ? avg5(s) : score(s);
        const fin = s.finalMark ?? s.mark5;
        const fv = fin == null || fin === '' ? '' : Number.isFinite(Number(fin)) ? Number(fin) : String(fin);
        return [v ?? '', fv];
      })]);
    }
    // все оценки
    rows.push([], [{ v: 'Все оценки', s: 1 }]);
    rows.push([H('Четверть'), H('Предмет'), H('Дата'), H('Работа'), H('Оценка'), ...(five ? [] : [H('Из')])]);
    for (const { p, q } of data) {
      for (const s of [...q.subjects].sort((a, b) => subjName(a.name).localeCompare(subjName(b.name), 'ru'))) {
        for (const m of [...s.marks].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
          rows.push([`${p.number + 1} чтв`, subjName(s.name), date(m.date), m.work || '',
            five ? m.label : m.v, ...(five ? [] : [m.test ? m.max ?? '' : ''])]);
        }
      }
    }
    // пропуски
    rows.push([], [{ v: 'Пропуски', s: 1 }]);
    rows.push([H('Четверть'), H('По болезни (Б)'), H('По причине (П)'), H('Без причины'), H('Опоздания')]);
    for (const { p, q } of data) {
      const sum = (k) => q.subjects.reduce((a, s) => a + (s[k] || 0), 0);
      rows.push([`${p.number + 1} чтв`, sum('ill'), sum('reason'), sum('other'), sum('late')]);
    }
    return { name: this.yearLabel(y).replace(' · ', ' ').replace('/', '-'), cols: [22, 20, 14, 28, 12, 10, 14, 14, 14, 14], rows };
  },

  exportYearsScreen(years, prefix) {
    const rows = years.map((y) => [btn(`📒 ${y.label}`, `${prefix}y:${y.i}`)]);
    if (years.length > 1) rows.unshift([btn('📚 Все годы сразу', `${prefix}q:all:a`)]);
    return { text: `📥 <b>Скачать оценки</b> (Excel)\n\nВыбери год.${years.length > 1 ? '' : '\n<i>Сайт отдаёт только этот год.</i>'}`, rows };
  },

  exportQuarterScreen(y, prefix) {
    const rows = [[btn('📅 Весь год', `${prefix}q:${y.i}:a`)], y.periods.map((n) => btn(`${n + 1} чтв`, `${prefix}q:${y.i}:${n}`))];
    return { text: `📥 <b>${esc(y.label)}</b>\n\nВесь год или одну четверть?`, rows };
  },

  async sendExport(chatId, r) {
    if (r.error) return this.tg.send(chatId, `⚠️ ${esc(r.error)}`);
    const note = r.partial ? `\n⚠️ Собрал ${r.count} из ${r.total} — сайт устал. Нажми ещё раз: готовое запомнено, докачаю остальное.` : '';
    return this.tg.sendFileBytes(chatId, r.bytes, r.name, `📥 Оценки в Excel${note}`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  },

  async onGradeCallback(kind, a, b, msgId) {
    // выгрузка своих оценок: xp → год → четверть
    if (kind === 'xp' || kind === 'xy' || kind === 'xq') {
      const send = (sc) => (msgId && kind !== 'xp'
        ? this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: kb(sc.rows) })
        : this.tg.send(this.owner, sc.text, { reply_markup: kb(sc.rows) }));
      const years = await this.exportYears();
      if (kind === 'xp') {
        const sc = this.exportYearsScreen(years, 'x');
        if (msgId) await this.tg.call('editMessageText', { chat_id: this.owner, message_id: msgId, text: sc.text, parse_mode: 'HTML', reply_markup: kb([...sc.rows, [btn('◀ Профиль', 'pf')]]) })
          .then((r) => (r?.ok === false ? this.tg.send(this.owner, sc.text, { reply_markup: kb([...sc.rows, [btn('◀ Профиль', 'pf')]]) }) : r));
        else await send(sc);
        return true;
      }
      if (kind === 'xy') {
        const y = years[Number(a)];
        if (y) await send({ ...this.exportQuarterScreen(y, 'x'), rows: [...this.exportQuarterScreen(y, 'x').rows, [btn('◀ Годы', 'xp')]] });
        return true;
      }
      await this.tg.send(this.owner, '⏳ Собираю оценки…');
      await this.sendExport(this.owner, await this.exportGrades(a, b));
      return true;
    }
    const edit = (s) => this.tg.editRich(this.owner, msgId, s.html, { reply_markup: s.markup });
    // переходы внутри профиля — в этом же сообщении, у каждого экрана есть «◀ Назад»
    const show = async (s) => { if (msgId) await edit(s); else await this.tg.sendRich(this.owner, s.html, { reply_markup: s.markup }); };
    if (kind === 'pf') { await show({ html: await this.profileScreen(), markup: this.profileMarkup() }); return true; }
    if (kind === 'gl') {
      const s = await this.gradesList(a === '' ? '' : a);
      await show(s);
      return true;
    }
    if (kind === 'gs') { await edit(await this.subjectScreen(a, b)); return true; }
    if (kind === 'gy') { await show(await this.yearScreen()); return true; }
    return false;
  },
};

export { toMark5, MONTHS_GEN, todayISO };
