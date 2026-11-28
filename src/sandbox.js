// Демо-режим для /test: тот же бот, но с ненастоящим дневником (расписание, домашка, оценки придуманы).
// Живёт в отдельной ячейке «sandbox» — твои данные и вход в eMaktab не трогаются.
import { todayISO, addDays, weekday, unixMidnight, isoFromUnix } from './time.js';

const SUBJ = [
  [1, 'Алгебра'], [2, 'Рус.яз'], [3, 'Анг.яз'], [4, 'Физика'], [5, 'Химия'], [6, 'Биолог'],
  [7, 'География'], [8, 'Вс.истор'], [9, 'Информатика'], [10, 'Литер'], [11, 'физ-ра'],
];
const NAME = Object.fromEntries(SUBJ);
// пн…сб
const WEEK = [[1, 2, 3, 4, 11], [5, 6, 10, 1, 8], [2, 7, 9, 3, 4], [1, 5, 2, 6, 10], [7, 4, 9, 3, 8], [11, 2, 1, 5]];
const HW = ['стр 51 упр 3', '§12 читать, ответить на вопросы', '№245, №247', 'выучить слова unit 4', 'конспект темы', 'стр 88-89 пересказ', 'задачи 3.14-3.16'];
const QUARTERS = [
  [101, 1, '2026-09-02', '2026-10-31'], [102, 2, '2026-11-09', '2026-12-27'],
  [103, 3, '2027-01-11', '2027-03-20'], [104, 4, '2027-03-30', '2027-05-25'],
];
const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

export const SANDBOX_EXIT = '⏹ Выйти из демо';

export class FakeEmaktab {
  constructor(storage) { this.s = storage; this.site = 'https://demo.emaktab'; }
  async state() { return (await this.s.get('demo:state')) || { marks: [], swaps: {} }; }
  async loadJar() {} async saveJar() {} async clearJar() {}
  async softLogin() { return true; } async doLogin() { return true; } async submitLogin() { return true; }
  async captchaImage() { return null; }

  periods() {
    const t = todayISO();
    const cur = QUARTERS.find(([, , a, b]) => t >= a && t <= b) || QUARTERS.find(([, , a]) => t < a) || QUARTERS[3];
    return QUARTERS.map(([id, number, a]) => ({ id, number, name: `${number} четверть`, isDefault: id === cur[0], start: a }));
  }

  async context() {
    return {
      personId: 'demo', schoolId: 1, groupId: 1, name: 'Демо Ученик', school: 'Школа №1 (демо)', className: '8-А', studyYear: 2026,
      periods: this.periods().map(({ start, ...p }) => p), holidays: [],
      years: [{ schoolId: 1, personId: 'demo', school: 'Школа №1 (демо)', groupId: 1, name: '8-А', year: 2026, current: true, periods: this.periods().map(({ id, name, number }) => ({ id, name, number })) }],
    };
  }

  async rawContext() { return { demo: true, ...(await this.context()) }; }

  lessons(iso, st) {
    const wd = weekday(iso);
    if (wd > 5) return [];
    return WEEK[wd].map((id, i) => {
      const sw = st.swaps[iso]?.[i + 1];
      const sid = sw || id;
      const h = hash(`${iso}${i}`);
      const start = 8 * 60 + i * 50;
      let hw = HW[h % HW.length];
      if (sid === 5 && h % 3 === 0) hw = 'СОР №2 — повторить §10–14';
      if (sid === 4 && h % 4 === 1) hw = 'лабораторная работа №3, взять линейку';
      return { n: i + 1, sid, start, hw, theme: `Тема ${(h % 30) + 1}` };
    });
  }

  async api(path, params = {}) {
    const st = await this.state();
    const t = todayISO();
    if (path === '/api/v2/marks/diary') {
      const from = isoFromUnix(Number(params.startDate)), to = isoFromUnix(Number(params.finishDate));
      const days = [];
      for (let iso = from; iso <= to; iso = addDays(iso, 1)) {
        days.push({
          date: unixMidnight(iso), sorSochs: [],
          lessons: this.lessons(iso, st).map((l) => ({
            id: `L${iso}${l.n}`, number: l.n, subject: { id: l.sid, name: NAME[l.sid] },
            hours: { startHour: Math.floor(l.start / 60), startMinute: String(l.start % 60).padStart(2, '0'), endHour: Math.floor((l.start + 45) / 60), endMinute: String((l.start + 45) % 60).padStart(2, '0') },
            isCanceled: false, theme: l.theme, homework: { text: l.hw, isCompleted: false },
            workMarks: [
              ...(iso < t && hash(iso + l.n) % 3 === 0 ? [{ workName: 'Ответ на уроке', marks: [{ id: `m${iso}${l.n}`, value: String(6 + (hash(iso + l.sid) % 5)), createdDate: `${iso}T05:30:00` }] }] : []),
              ...st.marks.filter((m) => m.date === iso && m.subjId === l.sid).map((m) => ({ workName: m.work, marks: [{ id: m.id, value: String(m.value), createdDate: m.at }] })),
            ],
          })),
        });
      }
      return { days };
    }
    // четверть: оценки по предметам
    const per = QUARTERS.find(([id]) => String(id) === String(params.periodId)) || QUARTERS[1];
    const [, , a, b] = per;
    const subjects = SUBJ.map(([id, name]) => {
      const works = [];
      for (let iso = a; iso <= b && iso < t; iso = addDays(iso, 1)) {
        this.lessons(iso, st).forEach((l) => {
          if (l.sid === id && hash(iso + l.n) % 3 === 0) works.push({ name: 'Ответ на уроке', date: unixMidnight(iso), marks: [{ id: `m${iso}${l.n}`, value: String(6 + (hash(iso + l.sid) % 5)) }] });
        });
      }
      if (id % 2 && a < t) works.push({ name: 'СОР', date: unixMidnight(addDays(a, 20)), maxMarkValue: 25, marks: [{ id: `s${a}${id}`, value: String(15 + (id % 9)), type: 'VariableUpperBoundary' }] });
      for (const m of st.marks.filter((x) => x.subjId === id && x.date >= a && x.date <= b)) {
        works.push({ name: m.work, date: unixMidnight(m.date), ...(m.max ? { maxMarkValue: m.max } : {}), marks: [{ id: m.id, value: String(m.value) }] });
      }
      return { id, name, works, lessonLogEntries: id === 6 ? [{ value: 'Б', date: unixMidnight(addDays(a, 10)) }] : [], recommendedMarks: {}, finalWorks: [] };
    });
    return { periodId: per[0], dateStart: unixMidnight(a), dateFinish: unixMidnight(b), subjects };
  }
}

// Действия демо-режима (вызывает основной бот из меню /test)
export const sandboxMethods = {
  async sandboxEnter(tableMode = 0) {
    await this.s.put('ownerTables', Number(tableMode) || 0); // значки в таблицах — как у владельца
    await this.s.delete('emojiMap');
    // в демо значки всегда включены (раньше могли выключить кнопкой «🎨 Значки оценок» — и в демо шли цифры)
    const dst = await this.settings();
    if (dst.emoji === false) await this.s.put('settings', { ...dst, emoji: true });
    if (!(await this.s.get('demo:ready'))) {
      await this.s.put('settings', { ...(await this.settings()), ui: 'new' });
      await this.check({ notify: false }).catch((e) => console.log('demo check', e));
      await this.s.put('demo:ready', true);
    }
    await this.sendKeyboard(`🎭 <b>Демо</b> — придуманный дневник, твои данные не трогаются. Выход — «${SANDBOX_EXIT}».`);
  },

  async sandboxAction(op) {
    const st = (await this.s.get('demo:state')) || { marks: [], swaps: {} };
    const t = todayISO();
    if (op === 'mark') {
      const ls = this.em.lessons(t, st);
      const l = ls[Math.floor(Math.random() * Math.max(1, ls.length))] || { sid: 1 };
      const test = Math.random() < 0.3;
      st.marks.push({ id: `x${Date.now()}`, subjId: l.sid, date: t, value: test ? 20 : 7 + Math.floor(Math.random() * 4), max: test ? 25 : null, work: test ? 'СОР' : 'Ответ на уроке', at: new Date().toISOString().slice(0, 19) });
      await this.s.put('demo:state', st);
      const n = await this.checkGrades({ notify: true });
      if (!n) await this.reply('🧪 Оценка добавлена, но уведомление не пришло — проверь, это ошибка.');
      return;
    }
    if (op === 'sched') {
      let iso = addDays(t, 1);
      while (weekday(iso) > 5) iso = addDays(iso, 1);
      const day = st.swaps[iso] || {};
      day[2] = day[2] ? null : 9;
      st.swaps[iso] = day;
      await this.s.put('demo:state', st);
      const n = await this.check({ notify: true });
      if (!n) await this.reply('🧪 Расписание поменял, но сообщение не пришло — проверь, это ошибка.');
      return;
    }
    if (op === 'digest') return this.sendDigest({ auto: false });
    if (op === 'packa' || op === 'packb') { // сжатие оценок: профиль демо стопкой / точками
      await this.s.put('settings', { ...(await this.settings()), pack: op.slice(-1) });
      await this.loadEmoji();
      await this.tg.sendRich(this.owner, await this.profileScreen(), { reply_markup: this.profileMarkup() });
      return;
    }
  },

  // Выход из демо: убрать из чата всё, что прислал демо-бот
  async sandboxCleanup({ keepKeyboard = false } = {}) {
    const kbId = await this.s.get('kbMsg');
    const ids = ((await this.s.get('demo:sent')) || []).filter((id) => !(keepKeyboard && id === kbId));
    await this.tg.deleteMany(this.owner, ids);
    await this.s.put('demo:sent', keepKeyboard && kbId ? [kbId] : []);
    await this.s.put('screens', []);
    if (!keepKeyboard) await this.s.delete('kbMsg');
  },
};
