// Презентация PowerPoint (.pptx) без библиотек: титульный слайд, слайды «заголовок + пункты», заметки докладчика.
// .pptx — это zip с XML-файлами (zip — из xlsx.js). Фигуры — обычные надписи (без заполнителей макета),
// так файл одинаково открывается в PowerPoint, Google Slides, WPS и LibreOffice.
import { zip } from './xlsx.js';

const enc = new TextEncoder();
const x = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

const W = 12192000, H = 6858000; // 16:9
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const C = { dark: '22272E', dark2: '2D333B', accent: '2F81F7', accent2: '57AB5A', text: '1F2328', muted: '6E7781', light: 'FFFFFF', soft: 'F3F6FA' };
const FONT = 'Arial';

const run = (t, { sz = 2000, b = false, color = C.text } = {}) => `<a:r><a:rPr lang="ru-RU" sz="${sz}"${b ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`
  + `<a:latin typeface="${FONT}"/><a:cs typeface="${FONT}"/></a:rPr><a:t>${x(t)}</a:t></a:r>`;

// надпись: paras — [{ t, sz, b, color, bullet, algn }]
function box(id, name, [ox, oy, cx, cy], paras, { anchor = 't', fill = null, fit = true } = {}) {
  const ps = paras.map((p) => `<a:p><a:pPr${p.algn ? ` algn="${p.algn}"` : ''}${p.bullet ? ' marL="342900" indent="-342900"' : ''}>`
    + (p.bullet ? `<a:spcBef><a:spcPts val="900"/></a:spcBef><a:buClr><a:srgbClr val="${C.accent}"/></a:buClr><a:buFont typeface="${FONT}"/><a:buChar char="•"/>` : '<a:buNone/>')
    + `</a:pPr>${run(p.t, p)}</a:p>`).join('');
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${x(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${ox}" y="${oy}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    + `${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : '<a:noFill/>'}</p:spPr>`
    + `<p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720" anchor="${anchor}">${fit ? '<a:normAutofit/>' : '<a:noAutofit/>'}</a:bodyPr><a:lstStyle/>${ps || '<a:p><a:endParaRPr lang="ru-RU"/></a:p>'}</p:txBody></p:sp>`;
}
function rect(id, [ox, oy, cx, cy], color) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Полоса ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${ox}" y="${oy}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>`
    + '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ru-RU"/></a:p></p:txBody></p:sp>';
}
const tree = (shapes) => '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
  + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + shapes + '</p:spTree>';
const slideXml = (bg, shapes) => `${HEAD}<p:sld ${NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>${tree(shapes)}</p:cSld>`
  + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';

function titleSlide(p) {
  const sub = p.from || p.subj || '';
  const sz = p.title.length > 70 ? 3600 : p.title.length > 40 ? 4400 : 5400;
  return slideXml(C.dark, rect(2, [0, H - 228600, W, 228600], C.accent)
    + rect(3, [762000, 2286000, 1371600, 76200], C.accent2)
    + box(4, 'Заголовок', [685800, 2514600, W - 1371600, 2286000], [{ t: p.title, sz, b: true, color: C.light }], { anchor: 't' })
    + (sub ? box(5, 'Подзаголовок', [685800, 4876800, W - 1371600, 685800], [{ t: sub, sz: 2000, color: 'ADBAC7' }]) : ''));
}

// размер шрифта, чтобы пункты влезли в рамку (в дюймах: 914400 EMU = 1 дюйм; ширина буквы Arial ≈ 0,52 кегля)
function fitSize(items, cx, cy) {
  const w = cx / 914400 - 0.5, h = cy / 914400 - 0.1;
  for (let sz = 24; sz >= 12; sz--) {
    const cpl = Math.max(10, Math.floor((w * 72) / (sz * 0.52)));
    const lines = items.reduce((a, t) => a + Math.ceil(String(t).length / cpl), 0);
    if ((lines * sz * 1.2 + items.length * 9) / 72 <= h) return sz * 100;
  }
  return 1200;
}

// картинка: вписать в рамку, сохранив пропорции
function pic(id, rid, [ox, oy, cx, cy], w, h) {
  const k = Math.min(cx / (w || 1), cy / (h || 1));
  const pw = Math.round((w || 1) * k), ph = Math.round((h || 1) * k);
  const px = ox + Math.round((cx - pw) / 2), py = oy + Math.round((cy - ph) / 2);
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Картинка ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
    + `<p:spPr><a:xfrm><a:off x="${px}" y="${py}"/><a:ext cx="${pw}" cy="${ph}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 4000"/></a:avLst></a:prstGeom></p:spPr></p:pic>`;
}

// слайд: заголовок, пункты; есть картинка — пункты слева, картинка справа (подпись «Википедия»)
function contentSlide(s, i, total, img) {
  const top = 1752600, bh = H - 2514600;
  const tw = img ? Math.round(W * 0.56) - 609600 : W - 1219200;
  const sz = fitSize(s.b, tw, bh);
  const iw = W - 609600 - (609600 + tw + 304800);
  return slideXml(C.light, rect(2, [0, 0, 152400, H], C.accent)
    + box(3, 'Заголовок', [609600, 381000, W - 1219200, 1066800], [{ t: s.t, sz: s.t.length > 60 ? 2800 : 3400, b: true, color: C.text }], { anchor: 'b' })
    + rect(4, [685800, 1524000, 914400, 50800], C.accent2)
    + box(5, 'Текст', [609600, top, tw, bh], s.b.map((t) => ({ t, sz, bullet: true, color: C.text })))
    + (img ? pic(7, 'rId3', [609600 + tw + 304800, top, iw, bh - 342900], img.w, img.h)
      + box(8, 'Подпись', [609600 + tw + 304800, top + bh - 342900, iw, 342900], [{ t: 'Изображение: Википедия', sz: 1000, color: C.muted, algn: 'r' }], { fit: false }) : '')
    + box(6, 'Номер', [W - 1828800, H - 609600, 1371600, 381000], [{ t: `${i} / ${total}`, sz: 1200, color: C.muted, algn: 'r' }], { fit: false }));
}

const notesXml = (text) => `${HEAD}<p:notes ${NS}><p:cSld>${tree(
  '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Образ слайда"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>'
  + `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Заметки"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>`
  + `<p:txBody><a:bodyPr/><a:lstStyle/><a:p>${run(text, { sz: 1200 })}</a:p></p:txBody></p:sp>`)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;

const THEME = (name) => `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${name}"><a:themeElements>`
  + '<a:clrScheme name="Учёба"><a:dk1><a:srgbClr val="1F2328"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="22272E"/></a:dk2><a:lt2><a:srgbClr val="F3F6FA"/></a:lt2>'
  + '<a:accent1><a:srgbClr val="2F81F7"/></a:accent1><a:accent2><a:srgbClr val="57AB5A"/></a:accent2><a:accent3><a:srgbClr val="E3B341"/></a:accent3><a:accent4><a:srgbClr val="F0883E"/></a:accent4>'
  + '<a:accent5><a:srgbClr val="986EE2"/></a:accent5><a:accent6><a:srgbClr val="E5534B"/></a:accent6><a:hlink><a:srgbClr val="2F81F7"/></a:hlink><a:folHlink><a:srgbClr val="986EE2"/></a:folHlink></a:clrScheme>'
  + `<a:fontScheme name="Учёба"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>`
  + '<a:fmtScheme name="Учёба"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
  + '<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>'
  + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
  + '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>'
  + '</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>';

const CLRMAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const MASTER = `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${tree('')}</p:cSld>${CLRMAP}`
  + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';
const LAYOUT = `${HEAD}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Пустой">${tree('')}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const NOTES_MASTER = `${HEAD}<p:notesMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${tree('')}</p:cSld>${CLRMAP}<p:notesStyle/></p:notesMaster>`;
const rels = (list) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('') + '</Relationships>';

// p = { title, subj, from, slides: [{ t, b: [], n }] }, pics = { номер слайда: { bytes, ext: jpeg|png, w, h } } → Uint8Array (.pptx)
export function buildPptx(p, pics = {}) {
  const slides = [titleSlide(p), ...p.slides.map((s, i) => contentSlide(s, i + 2, p.slides.length + 1, pics[i]))];
  const notes = [p.from ? `По материалу: ${p.from}` : '', ...p.slides.map((s) => s.n || '')];
  const n = slides.length;
  const files = [];
  const ct = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/>'
    + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
    + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
    + '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>'
    + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + '<Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>'
    + '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>'
    + '<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>'
    + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
    + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
    + slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
      + (notes[i] ? `<Override PartName="/ppt/notesSlides/notesSlide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>` : '')).join('');
  files.push(['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${ct}</Types>`]);
  files.push(['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
    + `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="ppt/presentation.xml"/>`
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
    + `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/></Relationships>`]);
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  files.push(['docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" `
    + 'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
    + `<dc:title>${x(p.title)}</dc:title><dc:creator>Schedule</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created>`
    + `<dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`]);
  files.push(['docProps/app.xml', `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Schedule</Application><Slides>${n}</Slides></Properties>`]);
  files.push(['ppt/presentation.xml', `${HEAD}<p:presentation ${NS} saveSubsetFonts="1">`
    + '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
    + `<p:notesMasterIdLst><p:notesMasterId r:id="rId${n + 2}"/></p:notesMasterIdLst>`
    + `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}</p:sldIdLst>`
    + `<p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/><p:defaultTextStyle/></p:presentation>`]);
  files.push(['ppt/_rels/presentation.xml.rels', rels([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
    ...slides.map((_, i) => [`rId${i + 2}`, 'slide', `slides/slide${i + 1}.xml`]),
    [`rId${n + 2}`, 'notesMaster', 'notesMasters/notesMaster1.xml'], [`rId${n + 3}`, 'theme', 'theme/theme1.xml'],
    [`rId${n + 4}`, 'presProps', 'presProps.xml'], [`rId${n + 5}`, 'viewProps', 'viewProps.xml'], [`rId${n + 6}`, 'tableStyles', 'tableStyles.xml']])]);
  files.push(['ppt/presProps.xml', `${HEAD}<p:presentationPr ${NS}/>`]);
  files.push(['ppt/viewProps.xml', `${HEAD}<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`]);
  files.push(['ppt/tableStyles.xml', `${HEAD}<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`]);
  files.push(['ppt/theme/theme1.xml', THEME('Учёба')]);
  files.push(['ppt/theme/theme2.xml', THEME('Заметки')]);
  files.push(['ppt/slideMasters/slideMaster1.xml', MASTER]);
  files.push(['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']])]);
  files.push(['ppt/slideLayouts/slideLayout1.xml', LAYOUT]);
  files.push(['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])]);
  files.push(['ppt/notesMasters/notesMaster1.xml', NOTES_MASTER]);
  files.push(['ppt/notesMasters/_rels/notesMaster1.xml.rels', rels([['rId1', 'theme', '../theme/theme2.xml']])]);
  slides.forEach((xml, i) => {
    files.push([`ppt/slides/slide${i + 1}.xml`, xml]);
    const im = i ? pics[i - 1] : null;
    files.push([`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
      ...(notes[i] ? [['rId2', 'notesSlide', `../notesSlides/notesSlide${i + 1}.xml`]] : []),
      ...(im ? [['rId3', 'image', `../media/image${i + 1}.${im.ext}`]] : [])])]);
    if (im) files.push([`ppt/media/image${i + 1}.${im.ext}`, im.bytes]);
    if (notes[i]) {
      files.push([`ppt/notesSlides/notesSlide${i + 1}.xml`, notesXml(notes[i])]);
      files.push([`ppt/notesSlides/_rels/notesSlide${i + 1}.xml.rels`, rels([['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'], ['rId2', 'slide', `../slides/slide${i + 1}.xml`]])]);
    }
  });
  return zip(files.map(([name, t]) => [name, typeof t === 'string' ? enc.encode(t) : t]));
}
