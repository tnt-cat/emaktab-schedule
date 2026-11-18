// Этап 4: оценки — уведомления о новых, экран предмета, четверти, итог за год, прогноз.
import { markHtml, chip, chip5 } from './emoji.js';
import { esc, subjName } from './render.js';
import { todayISO, addDays, ddmm, MONTHS_GEN } from './time.js';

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
    s.marks = [...p.marks, ...s.marks];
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
    if (!force && cached && Date.now() - cached.at < fresh) return cached.q;
    try {
      let q = await this.fetchQuarter(ctx, period.id);
      if (number % 2 === 1 && q.subjects.some((s) => s.half)) {
        const prev = periods.find((p) => p.number === number - 1);
        if (prev) q = mergeHalf(q, await this.fetchQuarter(ctx, prev.id));
      }
      await this.s.put(key, { at: Date.now(), q });
      return q;
    } catch (e) {
      if (cached) return cached.q;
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
        return `<h3>${fmtMark(m)} ${esc(subjName(s.name))}</h3><p>${details.join(' · ')}</p>`;
      }
      const sc = score(s);
      const was = prevScores[s.id];
      const diff = sc != null && was != null && sc !== was ? ` (${sc > was ? '+' : ''}${sc - was})` : '';
      const details = [`🕓 ${fmtWhen(m)}`, esc(m.work)];
      if (sc) details.push(`баллы за ${s.half ? 'полугодие' : 'четверть'}: <b>${sc}</b>${diff}`);
      return `<h3>${fmtMark(m)} ${esc(subjName(s.name))}</h3><p>${details.join(' · ')}</p>`;
    }).join('');
    const r = await this.tg.sendRich(this.owner, `<h2>📝 ${fresh.length === 1 ? 'Новая оценка' : `Новые оценки (${fresh.length})`}</h2>${blocks}`,
      { reply_markup: kb([[btn('📝 Все оценки', 'gl:')]]) });
    // отмечаем оценки «увиденными» только если уведомление дошло — иначе пришлём при следующей проверке
    if (r?.ok) await saveSeen();
    await this.logEv(`новых оценок: ${fresh.length}`);
    return fresh.length;
  },

  // ---------- экраны ----------
  quarterTabs(prefix, number, current) {
    const row = [0, 1, 2, 3].filter((n) => n <= current).map((n) => btn(`${n === number ? '• ' : ''}${n + 1} чтв`, `${prefix}${n}`));
    return row;
  },

  async gradesList(number) {
    const current = await this.currentNumber();
    const n = number === '' || number === undefined ? current : Number(number);
    const q = await this.quarterByNumber(n);
    const subj = [...q.subjects].sort((a, b) => subjName(a.name).localeCompare(subjName(b.name), 'ru'));
    const rows = [];
    for (let i = 0; i < subj.length; i += 2) {
      rows.push(subj.slice(i, i + 2).map((s) => btn(`${subjName(s.name)}${s.half ? '*' : ''} · ${s.five ? fmtAvg(avg5(s)) : score(s) ?? '—'}`, `gs:${s.id}:${n}`)));
    }
    rows.push(this.quarterTabs('gl:', n, current));
    rows.push([btn('📅 Итог за год', 'gy')]);
    return { html: `<h2>📝 Оценки · ${n + 1} четверть</h2><p>Выбери предмет. Число — ${q.five ? 'средняя оценка' : 'баллы'}.</p>`, markup: kb(rows) };
  },

  async subjectScreen(subjId, number) {
    const current = await this.currentNumber();
    const n = Number(number);
    const q = await this.quarterByNumber(n);
    const s = q.subjects.find((x) => x.id === subjId);
    if (!s) return { html: '<p>Предмет не найден</p>', markup: kb([[btn('◀ Предметы', `gl:${n}`)]]) };
    let h = `<h2>📝 ${esc(subjName(s.name))}${s.half ? ' <i>(полугодие)</i>' : ''}</h2>`;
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
    const names = new Map();
    for (const q of qs) for (const s of q?.subjects || []) names.set(s.id, s.name);
    const head = qs.map((_, i) => `<th>${i + 1}</th>`).join('');
    const rows = [...names].sort((a, b) => subjName(a[1]).localeCompare(subjName(b[1]), 'ru')).map(([id, name]) => {
      const cells = qs.map((q) => {
        const s = q?.subjects.find((x) => x.id === id);
        if (!s) return '<td>—</td>';
        if (s.five) return `<td>${s.finalMark ? finalChip(s) : fmtAvg(avg5(s))}</td>`;
        const sc = score(s);
        const fm = s.finalMark ? ` <b>(${s.finalMark})</b>` : '';
        return `<td>${sc ?? '—'}${fm}</td>`;
      }).join('');
      return `<tr><td>${esc(subjName(name))}</td>${cells}</tr>`;
    }).join('');
    const ctx = await this.s.get('ctx');
    const h = `<h2>📅 Итог ${ctx ? `${ctx.studyYear}/${ctx.studyYear + 1}` : 'за год'}</h2>`
      + `<table bordered striped><tr><th>Предмет</th>${head}</tr>${rows}</table>`
      + (qs.some((q) => q?.five) ? '<p><i>Оценка за четверть, а пока её нет — средняя.</i></p>'
        : '<p><i>Число — баллы за четверть, в скобках — выставленная оценка.</i></p>');
    return { html: h, markup: kb([[btn('◀ Оценки', 'gl:')]]) };
  },

  async onGradeCallback(kind, a, b, msgId) {
    const edit = (s) => this.tg.editRich(this.owner, msgId, s.html, { reply_markup: s.markup });
    if (kind === 'gl') {
      const s = await this.gradesList(a);
      // «gl:» — вход (новое сообщение), «gl:N» — переключение четверти (правим это же сообщение)
      if (a !== '' && msgId) await edit(s); else await this.tg.sendRich(this.owner, s.html, { reply_markup: s.markup });
      return true;
    }
    if (kind === 'gs') { await edit(await this.subjectScreen(a, b)); return true; }
    if (kind === 'gy') {
      const s = await this.yearScreen();
      await this.tg.sendRich(this.owner, s.html, { reply_markup: s.markup });
      return true;
    }
    return false;
  },
};

export { toMark5, MONTHS_GEN, todayISO };
