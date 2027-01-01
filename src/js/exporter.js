// Builds a Word .docx from the book. Pure logic: JSZip is passed in.
// Notes: real Word endnotes, restarting at 1 in each chapter and printed at the end of
// that chapter (each chapter is its own Word section). Or, as a fallback, a typed
// numbered list at the end of each chapter. A bibliography after each chapter's notes, at the
// back of the book, or both.

import { noteOrder } from './notes.js';
import { renderChapterNotes } from './cite/render.js';
import { bibEntry, bibSortKey } from './cite/chicago.js';
import { TYPE } from './cite/types.js';

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
    .replace(/&amp;/g, '&');
}

// Tiny tokenizer for the app's own (already cleaned) HTML.
function tokens(html) {
  const out = [];
  const re = /<\/?([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[3] != null) out.push({ text: decodeEntities(m[3]) });
    else out.push({ tag: m[1].toLowerCase(), close: m[0].startsWith('</'), attrs: m[2] || '', self: /\/>$/.test(m[0]) });
  }
  return out;
}

function run(text, f) {
  if (!text) return '';
  const rpr = [];
  if (f.b) rpr.push('<w:b/>');
  if (f.i) rpr.push('<w:i/>');
  if (f.sup) rpr.push('<w:vertAlign w:val="superscript"/>');
  if (f.hl) rpr.push('<w:highlight w:val="yellow"/>');
  const r = rpr.length ? `<w:rPr>${rpr.join('')}</w:rPr>` : '';
  return text.split('\n').map((part, i) => (i ? '<w:r><w:br/></w:r>' : '') + (part ? `<w:r>${r}<w:t xml:space="preserve">${xmlEsc(part)}</w:t></w:r>` : '')).join('');
}

function para(style, runsXml, extraPPr = '') {
  return `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extraPPr}</w:pPr>${runsXml}</w:p>`;
}

// Convert one chapter body to WordprocessingML paragraphs.
function bodyToXml(html, numberOf, opts, refRun) {
  const out = [];
  let block = null; // {style, runs:[]}
  let f = { b: 0, i: 0, sup: 0 };
  const flush = () => {
    if (block) {
      const r = block.runs.join('');
      if (r || block.keepEmpty) out.push(para(block.style, r, block.ppr || ''));
    }
    block = null;
  };
  const ensure = () => { if (!block) block = { style: 'BodyText', runs: [] }; };
  let skipDepth = 0; // inside ednote when excluded
  const stack = [];
  for (const t of tokens(html)) {
    if (t.text != null) {
      if (skipDepth) continue;
      if (!t.text.trim() && !block) continue;
      ensure();
      block.runs.push(run(t.text, { b: f.b > 0, i: f.i > 0, sup: f.sup > 0, hl: opts.includeEditorial && f.inf > 0 }));
      continue;
    }
    const tag = t.tag;
    if (!t.close) {
      if (tag === 'div' && /ednote/.test(t.attrs)) {
        stack.push('ednote');
        flush();
        if (!opts.includeEditorial) { skipDepth++; continue; }
        block = { style: 'EditorNote', runs: [] };
        continue;
      }
      if (skipDepth) { if (tag === 'div') stack.push('div'); continue; }
      if (tag === 'p') { flush(); block = { style: 'BodyText', runs: [] }; }
      else if (tag === 'h2' || tag === 'h3') { flush(); block = { style: 'Heading2', runs: [] }; }
      else if (tag === 'blockquote') { flush(); block = { style: 'Quote', runs: [] }; }
      else if (tag === 'div') { stack.push('div'); }
      else if (tag === 'hr') { flush(); out.push(para('SceneBreak', run('❖', {}))); }
      else if (tag === 'br') { ensure(); block.runs.push('<w:r><w:br/></w:r>'); }
      else if (tag === 'em' || tag === 'i') f.i++;
      else if (tag === 'strong' || tag === 'b') f.b++;
      else if (tag === 'span') { const inf = /class="inf"/.test(t.attrs); stack.push(inf ? 'inf' : 'span'); if (inf) f.inf = (f.inf || 0) + 1; }
      else if (tag === 'sup') {
        const id = /data-note="([^"]+)"/.exec(t.attrs);
        if (id) {
          const n = numberOf.get(id[1]);
          ensure();
          block.runs.push(refRun ? refRun(id[1], n) : run(n ? String(n) : '?', { sup: true }));
          if (!t.self) stack.push('nref');
          f.supSkip = (f.supSkip || 0) + 1;
          continue;
        }
        if (/nref missing/.test(t.attrs)) { ensure(); block.runs.push(run('?', { sup: true })); f.supSkip = (f.supSkip || 0) + 1; continue; }
        f.sup++;
      }
    } else {
      if (tag === 'div') {
        const top = stack.pop();
        if (top === 'ednote') { if (skipDepth) skipDepth--; else flush(); }
        continue;
      }
      if (skipDepth) continue;
      if (tag === 'p' || tag === 'h2' || tag === 'h3' || tag === 'blockquote') flush();
      else if (tag === 'span') { if (stack.pop() === 'inf') f.inf = Math.max(0, (f.inf || 0) - 1); }
      else if (tag === 'em' || tag === 'i') f.i = Math.max(0, f.i - 1);
      else if (tag === 'strong' || tag === 'b') f.b = Math.max(0, f.b - 1);
      else if (tag === 'sup') {
        if (f.supSkip) f.supSkip--; else f.sup = Math.max(0, f.sup - 1);
      }
    }
  }
  flush();
  // note-ref sups have empty content in our HTML; text inside a nref sup (if any) would have
  // been printed as superscript, so strip stray duplicates is unnecessary.
  return out.join('');
}

function inlineToRuns(html) {
  // For note text: inline formatting only
  let f = { b: 0, i: 0, sup: 0 };
  let r = '';
  for (const t of tokens(html)) {
    if (t.text != null) { r += run(t.text, { b: f.b > 0, i: f.i > 0, sup: f.sup > 0 }); continue; }
    const d = t.close ? -1 : 1;
    if (t.tag === 'em' || t.tag === 'i') f.i = Math.max(0, f.i + d);
    else if (t.tag === 'strong' || t.tag === 'b') f.b = Math.max(0, f.b + d);
    else if (t.tag === 'sup') f.sup = Math.max(0, f.sup + d);
    else if (t.tag === 'br' && !t.close) r += '<w:r><w:br/></w:r>';
  }
  return r;
}

export function chapterHeading(ch) {
  if (ch.kind === 'chapter') return `Chapter ${ch.number} — ${ch.title}`;
  return ch.title;
}

const STYLES_TEMPLATE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="@FONT@" w:hAnsi="@FONT@" w:eastAsia="@FONT@" w:cs="@FONT@"/><w:sz w:val="@SZ@"/><w:szCs w:val="@SZ@"/><w:lang w:val="en-AU"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="@LINE@" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="BodyText"><w:name w:val="Body Text"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="0"/><w:ind w:firstLine="567"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/><w:spacing w:before="2400" w:after="480"/></w:pPr><w:rPr><w:sz w:val="56"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="1200" w:after="480"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="BodyText"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/><w:spacing w:before="120" w:after="120"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="SceneBreak"><w:name w:val="Scene Break"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:before="240" w:after="240"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="NotesHeading"><w:name w:val="Notes Heading"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="480" w:after="120"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="NoteText"><w:name w:val="Note Text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:ind w:left="567" w:hanging="567"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="EndnoteText"><w:name w:val="endnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:ind w:left="567" w:hanging="567"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="EndnoteReference"><w:name w:val="endnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Bibliography"><w:name w:val="Bibliography"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="auto"/><w:ind w:left="567" w:hanging="567"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="ContentsHeading"><w:name w:val="Contents Heading"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="1200" w:after="480"/><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="@TOCTAB@"/></w:tabs><w:spacing w:after="120"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="EditorNote"><w:name w:val="Editor Note"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="FFF3D6"/><w:spacing w:before="120" w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;


function styles(font, sizePt, line, textWidth) {
  return STYLES_TEMPLATE.replace(/@FONT@/g, xmlEsc(font)).replace(/@SZ@/g, String(Math.round(sizePt * 2))).replace(/@LINE@/g, String(line)).replace(/@TOCTAB@/g, String(textWidth));
}

// Page sizes for the finished book (twentieths of a point). Margins: top, bottom, inside, outside.
export const PAGE_SIZES = {
  a4: { label: 'A4 (210 × 297 mm)', w: 11906, h: 16838, m: [1440, 1440, 1440, 1440] },
  royal: { label: 'Royal (156 × 234 mm), a common size for history books', w: 8844, h: 13266, m: [1077, 1077, 1134, 907] },
  demy: { label: 'Demy (138 × 216 mm)', w: 7824, h: 12246, m: [964, 964, 1020, 794] },
  b5: { label: 'B5 (176 × 250 mm)', w: 9979, h: 14173, m: [1134, 1134, 1191, 964] },
  trade: { label: 'US trade (6 × 9 in)', w: 8640, h: 12960, m: [1077, 1077, 1134, 907] },
};
export const BOOK_FONTS = ['Palatino Linotype', 'Georgia', 'Garamond', 'Book Antiqua', 'Times New Roman', 'Cambria'];

const ENDNOTE_PR = '<w:endnotePr><w:pos w:val="sectEnd"/><w:numFmt w:val="decimal"/><w:numRestart w:val="eachSect"/></w:endnotePr>';
function pageXml(size) {
  const [t, b, inside, outside] = size.m;
  return `<w:pgSz w:w="${size.w}" w:h="${size.h}"/><w:pgMar w:top="${t}" w:right="${outside}" w:bottom="${b}" w:left="${inside}" w:header="567" w:footer="567" w:gutter="0"/>`;
}
// sectPr for the section that ends here. o: { start: 'nextPage'|'oddPage', footer, fmt, restart }
function sectPr(page, o = {}) {
  return `<w:sectPr>${o.footer ? '<w:footerReference w:type="default" r:id="rIdFtr"/>' : ''}<w:type w:val="${o.start || 'nextPage'}"/>${ENDNOTE_PR}${page}${o.fmt || o.restart ? `<w:pgNumType${o.fmt ? ` w:fmt="${o.fmt}"` : ''}${o.restart ? ' w:start="1"' : ''}/>` : ''}</w:sectPr>`;
}
const sectBreak = (page, o) => `<w:p><w:pPr>${sectPr(page, o)}</w:pPr></w:p>`;
const FOOTER = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;

// Bibliography entries (HTML) for every source cited in these chapters.
export function bibliographyFor(chapters, lib, citeOpts = {}) {
  const used = new Set();
  for (const ch of chapters) for (const n of ch.notes || []) for (const c of n.cites || []) used.add(c.sourceId);
  const groups = { primary: new Map(), published: new Map() };
  let left = 0;
  for (const id of used) {
    const src = lib.get(id);
    if (!src) continue;
    const e = bibEntry(src, citeOpts);
    if (!e) { left++; continue; }
    const g = (TYPE[src.type] || TYPE.other).group;
    groups[g].set(e, bibSortKey(e));
  }
  const sorted = (m) => [...m.entries()].sort((a, b) => a[1].localeCompare(b[1])).map((x) => x[0]);
  return { primary: sorted(groups.primary), published: sorted(groups.published), leftOut: left };
}

// Where the bibliography goes: 'chapter', 'back', 'both' or 'none'. (true and false: as before v0.7.0.)
export function bibPlace(opts) {
  const b = opts.bibliography;
  const where = b === false || b === 'none' ? 'none' : b === 'chapter' || b === 'both' ? b : 'back';
  return { chapters: where === 'chapter' || where === 'both', back: where === 'back' || where === 'both' };
}
const sortedBib = (bib) => [...bib.primary, ...bib.published].sort((a, b) => bibSortKey(a).localeCompare(bibSortKey(b)));
// One chapter's own list: only the sources its printed notes cite.
export function chapterBibliography(ch, lib, citeOpts = {}) {
  const printed = new Set(noteOrder(ch.html || '', ch.notes || []).order);
  return sortedBib(bibliographyFor([{ notes: (ch.notes || []).filter((n) => printed.has(n.id)) }], lib, citeOpts));
}

export async function buildDocx(book, chapters, lib, opts, JSZip) {
  // opts: { author, includeEditorial, notesMode: 'endnotes'|'list', bibliography: 'chapter'|'back'|'both'|'none', cite: {...} }
  const citeOpts = opts.cite || {};
  const mode = opts.notesMode || 'endnotes';
  const place = bibPlace(opts);
  const fin = opts.finished || null; // { page, font, sizePt, contents, rightHand }
  if (fin) opts = { ...opts, includeEditorial: false };
  const size = PAGE_SIZES[(fin && fin.page) || 'a4'] || PAGE_SIZES.a4;
  const page = pageXml(size);
  const chStart = fin && fin.rightHand ? 'oddPage' : 'nextPage';
  const firstChapter = chapters.findIndex((c) => c.kind === 'chapter');
  const parts = [];
  const endnotes = [];
  let nextId = 1;
  let unresolved = 0;
  let draftNotes = 0;

  parts.push(para('Title', run(book.title || 'Untitled', {})));
  if (opts.author) parts.push(para('Subtitle', run(opts.author, {})));
  // Title page: no page number. Front matter: roman numerals. Chapters: 1, 2, 3 …
  parts.push(sectBreak(page, {}));
  if (fin && fin.contents) {
    parts.push(para('ContentsHeading', run('Contents', {})));
    const entries = chapters.map(chapterHeading).concat(place.back ? ['Bibliography'] : []);
    // A Word contents field: Word fills in the page numbers when the file is opened.
    parts.push(`<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-1" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(entries[0], {})}</w:p>`);
    entries.slice(1).forEach((e, i) => parts.push(`<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr>${run(e, {})}${i === entries.length - 2 ? '<w:r><w:fldChar w:fldCharType="end"/></w:r>' : ''}</w:p>`));
    if (entries.length === 1) parts.push('<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>');
    parts.push(sectBreak(page, fin ? { footer: true, fmt: 'lowerRoman', restart: true, start: chStart } : {}));
  }

  const noteHtml = (r, n) => {
    let h = r ? r.html : '';
    if (opts.includeEditorial && n && n.editorial && n.editorial.trim()) h += ` <em>[Editorial: ${n.editorial.trim()}]</em>`;
    return h;
  };

  let lastSect = fin ? { footer: true, start: chStart, fmt: 'decimal' } : {};
  chapters.forEach((ch, ci) => {
    parts.push(para('Heading1', run(chapterHeading(ch), {})));
    const rendered = renderChapterNotes(ch, lib, citeOpts);
    const o = noteOrder(ch.html || '', ch.notes || []);
    unresolved += o.missingRefs + o.brokenRefs.length;
    const byId = new Map((ch.notes || []).map((n) => [n.id, n]));
    for (const id of o.order) if (rendered.notes.get(id).status === 'draft') draftNotes++;
    const placed = new Set();
    const refRun = mode === 'endnotes' ? (noteId, num) => {
      if (!num) return run('?', { sup: true });
      if (placed.has(noteId)) return run(String(num), { sup: true }); // same note cited again
      placed.add(noteId);
      const wid = nextId++;
      const r = rendered.notes.get(noteId);
      endnotes.push(`<w:endnote w:id="${wid}"><w:p><w:pPr><w:pStyle w:val="EndnoteText"/></w:pPr><w:r><w:endnoteRef/></w:r><w:r><w:t xml:space="preserve">.\t</w:t></w:r>${inlineToRuns(noteHtml(r, byId.get(noteId)))}</w:p></w:endnote>`);
      return `<w:r><w:rPr><w:rStyle w:val="EndnoteReference"/></w:rPr><w:endnoteReference w:id="${wid}"/></w:r>`;
    } : null;
    parts.push(bodyToXml(ch.html || '', o.number, opts, refRun));
    if (o.order.length) {
      parts.push(para('NotesHeading', run('Notes', {})));
      if (mode === 'list') {
        o.order.forEach((id, i) => parts.push(para('NoteText', run(`${i + 1}.\t`, {}) + inlineToRuns(noteHtml(rendered.notes.get(id), byId.get(id))))));
      }
    }
    if (opts.includeEditorial) {
      for (const e of ch.notesEditorial || []) parts.push(para('EditorNote', inlineToRuns(e)));
      for (const n of rendered.unused) parts.push(para('EditorNote', run('[Not referenced in the text] ', { i: true }) + inlineToRuns(rendered.notes.get(n.id).html)));
    }
    let sec = !fin ? {} : {
      footer: true, start: chStart,
      fmt: ci < firstChapter ? 'lowerRoman' : 'decimal',
      restart: ci === firstChapter || (ci === 0 && !fin.contents),
    };
    const own = place.chapters ? chapterBibliography(ch, lib, citeOpts) : [];
    if (own.length) {
      // Word prints a chapter's endnotes where its section ends, so its bibliography is a section of its own,
      // carrying straight on down the same page.
      if (mode === 'endnotes') { parts.push(sectBreak(page, sec)); sec = { ...sec, start: 'continuous', restart: false }; }
      parts.push(para('NotesHeading', run('Bibliography', {})));
      for (const e of own) parts.push(para('Bibliography', inlineToRuns(e)));
    }
    if (ci < chapters.length - 1 || place.back) parts.push(sectBreak(page, sec));
    else lastSect = sec;
  });

  if (place.back) {
    const bib = bibliographyFor(chapters, lib, citeOpts);
    parts.push(para('Heading1', run('Bibliography', {})));
    const list = (arr) => arr.forEach((e) => parts.push(para('Bibliography', inlineToRuns(e))));
    if (citeOpts.bibGroups) {
      if (bib.primary.length) { parts.push(para('Heading2', run('Archival and primary sources', {}))); list(bib.primary); }
      if (bib.published.length) { parts.push(para('Heading2', run('Published sources', {}))); list(bib.published); }
    } else list(sortedBib(bib));
  }

  const finalSect = sectPr(page, place.back && fin ? { footer: true, start: chStart, fmt: 'decimal' } : lastSect);
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${parts.join('')}${finalSect}</w:body></w:document>`;
  const endnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:endnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:endnote><w:endnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:endnote>${endnotes.join('')}</w:endnotes>`;
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${fin && fin.contents ? '<w:updateFields w:val="true"/>' : ''}${fin ? '<w:mirrorMargins/>' : ''}<w:defaultTabStop w:val="567"/><w:endnotePr><w:pos w:val="sectEnd"/><w:numFmt w:val="decimal"/><w:numRestart w:val="eachSect"/><w:endnote w:id="-1"/><w:endnote w:id="0"/></w:endnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/>${fin ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes" Target="endnotes.xml"/>${fin ? '<Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>`);
  if (fin) zip.file('word/footer1.xml', FOOTER);
  const textWidth = size.w - size.m[2] - size.m[3];
  zip.file('word/styles.xml', fin ? styles(fin.font || 'Palatino Linotype', fin.sizePt || 11, 276, textWidth) : styles('Times New Roman', 12, 360, textWidth));
  zip.file('word/settings.xml', settings);
  zip.file('word/endnotes.xml', endnotesXml);
  zip.file('word/document.xml', doc);
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEsc(book.title || '')}</dc:title><dc:creator>${xmlEsc(opts.author || '')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`);
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { data, unresolved, draftNotes };
}
