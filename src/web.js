// Факты из Википедии для ИИ (владелец, 05.12: «если я прошу объяснение, например что такое алкены — даёшь ему инфу
// с поиска и он собственную тоже, но чтобы ничего не придумывал»). Бесплатно, без ключей: API Википедии.
// Возвращает выдержки (начало статьи) и ссылки — ИИ отвечает по ним, ссылки показываются под ответом.
const UA = 'ScheduleBot/1.0 (Telegram-бот для учёбы; github.com/tnt-cat)';

// «объясни, что такое алкены» → «алкены»
export function wikiQuery(q) {
  return String(q || '')
    .replace(/[?!.,:;«»"]/g, ' ')
    .replace(/(?<![а-яё])(ии|вопрос|пожалуйста|объясни(те)?|расскажи(те)?|опиши|поясни|скажи|кратко|подробно|простыми словами|что такое|что это|что значит|кто так(ой|ая|ие)|что за|про|о|об|мне|для|школьника|пожалуйста|почему|зачем|как работает|как устроен[аоы]?)(?![а-яё])/gi, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 120);
}

// похоже на вопрос «объясни / что такое / кто такой / почему…» — тогда стоит заглянуть в Википедию
export const wantsFacts = (q) => /(?<![а-яё])(что так|кто так|объясни|расскажи|опиши|поясни|почему|зачем|как работает|как устроен|что значит|определени|когда (был|произош|начал)|где наход|сколько|история)/i.test(String(q || ''));

async function api(lang, params, fetchFn) {
  const url = `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ format: 'json', utf8: '1', formatversion: '2', ...params });
  const r = await fetchFn(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } });
  if (!r.ok) throw new Error(`wiki ${r.status}`);
  return r.json();
}

// → [{ title, url, text, img: { u, w, h } | null }]
export async function wikiFacts(q, { lang = 'ru', n = 2, chars = 1800, fetchFn = (...a) => fetch(...a) } = {}) {
  const s = wikiQuery(q);
  if (s.length < 2) return [];
  try {
    const d = await api(lang, {
      action: 'query', generator: 'search', gsrsearch: s, gsrlimit: String(n), prop: 'extracts|info|pageimages',
      exintro: '1', explaintext: '1', exchars: String(chars), inprop: 'url', pithumbsize: '800',
    }, fetchFn);
    return (d?.query?.pages || []).sort((a, b) => (a.index || 0) - (b.index || 0))
      .filter((p) => p.extract && !/может означать|значения/i.test(p.extract.slice(0, 120)))
      .map((p) => ({ title: p.title, url: p.fullurl || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(p.title)}`, text: p.extract.trim(),
        img: p.thumbnail?.source ? { u: p.thumbnail.source, w: p.thumbnail.width, h: p.thumbnail.height } : null }));
  } catch (e) {
    console.log('wiki', e.message || e);
    return [];
  }
}

// картинка по запросу (для слайда): сначала русская Википедия, потом английская
export async function wikiImage(q, { fetchFn = (...a) => fetch(...a) } = {}) {
  for (const lang of ['ru', 'en']) {
    try {
      const d = await api(lang, { action: 'query', generator: 'search', gsrsearch: String(q).slice(0, 100), gsrlimit: '3', prop: 'pageimages', pithumbsize: '800' }, fetchFn);
      const p = (d?.query?.pages || []).sort((a, b) => (a.index || 0) - (b.index || 0)).find((x) => x.thumbnail?.source && !/\.svg/i.test(x.thumbnail.source) && x.thumbnail.width >= 200);
      if (p) return { u: p.thumbnail.source, w: p.thumbnail.width, h: p.thumbnail.height, title: p.title };
    } catch (e) { /* дальше */ }
  }
  return null;
}

// выдержки → кусок подсказки для ИИ
export function factsPrompt(facts) {
  if (!facts.length) return '';
  return '\n\nВЫДЕРЖКИ ИЗ ВИКИПЕДИИ (опирайся на них; от себя добавляй только то, в чём уверен; не выдумывай факты, даты и числа; '
    + 'если ответа нет и ты не уверен — так и скажи):\n' + facts.map((f, i) => `[${i + 1}] ${f.title}: ${f.text}`).join('\n\n');
}

// можно ли отдавать картинку через бота: только из хранилища Википедии
export const wikiImgOk = (u) => /^https:\/\/upload\.wikimedia\.org\/[\w%./()\-,]+$/i.test(String(u || ''));
