// Reads a Word .docx draft and splits it into chapters, notes and editorial notes.
// Pure logic: JSZip and DOMParser are passed in, so the same code is tested outside the app.
//
// What it recognises (built around Shaun's draft, but tolerant of variations):
//  - A chapter starts at "Chapter N — Title" (any style), or any Heading 1 (Preface, Introduction…).
//  - "Notes — Chapter N" / "References — Chapter N" starts that chapter's notes.
//  - Notes are typed "1.<tab>…", or a Word numbered list, or real Word footnotes/endnotes.
//  - Superscript numbers in the text are note references ("8", "12,13", "3–5").
//  - A paragraph wholly in [square brackets] is an editorial note, kept but marked.
//  - Heading 2/3, or a short all-bold line, is a section heading. A lone ❖ / * * * is a scene break.

import { escapeHtml, newId, wordCount, htmlToText } from './util.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const RX_CHAPTER = /^chapter\s+(\d+)\s*[—–:\-]\s*(\S.*)$/i;
const RX_NOTES = /^(notes|references|endnotes|sources)\b\s*(?:[—–:\-]\s*(?:chapter\s+\d+.*)?)?$/i;
const RX_TYPED_NUM = /^\s*(\d{1,3})\.[\s ]*\t?[\s ]*/;
const RX_SCENE = /^\s*(❖|\*\s*\*\s*\*|\*|#|~|§|⁂|—\s*—\s*—)\s*$/;
const RX_EDITORIAL = /^\s*\[[\s\S]*\][.)]?\s*$/;

function kids(el, name) {
  const out = [];
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (!name || n.localName === name)) out.push(n);
  }
  return out;
}
function kid(el, name) { return kids(el, name)[0] || null; }
function attr(el, name) {
  if (!el) return null;
  return el.getAttributeNS(W, name) ?? el.getAttribute('w:' + name);
}
function isOn(el) {
  if (!el) return false;
  const v = attr(el, 'val');
  return v == null || !/^(0|false|off|none)$/i.test(v);
}

function readStyles(xml) {
  const map = {};
  if (!xml) return map;
  for (const s of Array.from(xml.getElementsByTagNameNS(W, 'style'))) {
    const id = attr(s, 'styleId');
    const nm = kid(s, 'name');
    if (id) map[id] = nm ? attr(nm, 'val') : id;
  }
  return map;
}

function hasAncestor(el, names, stopAt) {
  for (let p = el.parentNode; p && p !== stopAt; p = p.parentNode) {
    if (p.nodeType === 1 && names.includes(p.localName)) return true;
  }
  return false;
}

// Turn a <w:p> into { style, num, segs:[{t,b,i,sup,fn}] }
function readParagraph(p, styles) {
  const pPr = kid(p, 'pPr');
  let style = 'Normal';
  let num = false;
  if (pPr) {
    const ps = kid(pPr, 'pStyle');
    if (ps) style = styles[attr(ps, 'val')] || attr(ps, 'val');
    num = !!kid(pPr, 'numPr');
  }
  const segs = [];
  const runs = Array.from(p.getElementsByTagNameNS(W, 'r')).filter((r) => !hasAncestor(r, ['del', 'moveFrom'], p));
  for (const r of runs) {
    const rPr = kid(r, 'rPr');
    const b = rPr ? isOn(kid(rPr, 'b')) : false;
    const i = rPr ? isOn(kid(rPr, 'i')) : false;
    const va = rPr ? kid(rPr, 'vertAlign') : null;
    const sup = va ? attr(va, 'val') === 'superscript' : false;
    for (const c of kids(r)) {
      const ln = c.localName;
      if (ln === 't') segs.push({ t: c.textContent, b, i, sup });
      else if (ln === 'tab') segs.push({ t: '\t', b, i, sup });
      else if (ln === 'br' || ln === 'cr') segs.push({ t: '\n', b, i, sup });
      else if (ln === 'noBreakHyphen') segs.push({ t: '-', b, i, sup });
      else if (ln === 'softHyphen') { /* skip */ }
      else if (ln === 'footnoteReference' || ln === 'endnoteReference') {
        segs.push({ t: '', fn: (ln === 'footnoteReference' ? 'f' : 'e') + attr(c, 'id') });
      }
    }
  }
  // merge neighbours with identical formatting
  const merged = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && !s.fn && !last.fn && last.b === s.b && last.i === s.i && last.sup === s.sup) last.t += s.t;
    else merged.push({ ...s });
  }
  const text = merged.map((s) => s.t).join('');
  return { style, num, segs: merged, text, allBold: merged.length > 0 && merged.every((s) => s.fn || !s.t.trim() || s.b) };
}

// Superscript text -> list of note numbers, or null if it isn't a note reference.
export function parseRefNumbers(t) {
  const s = t.replace(/\s+/g, '');
  if (!/^\d{1,3}([,–\-]\d{1,3})*$/.test(s)) return null;
  const out = [];
  for (const part of s.split(',')) {
    const m = /^(\d+)[–\-](\d+)$/.exec(part);
    if (m) {
      const a = +m[1], b = +m[2];
      if (b >= a && b - a < 30) for (let k = a; k <= b; k++) out.push(k);
      else out.push(a, b);
    } else out.push(+part);
  }
  return out;
}

function segsToHtml(segs, opts = {}) {
  // opts.refs: collect note refs -> returns html with placeholders <sup class="nref" data-n="8">
  let html = '';
  for (const s of segs) {
    if (s.fn) {
      html += `<sup class="nref" data-fn="${s.fn}"></sup>`;
      continue;
    }
    let t = s.t;
    if (opts.stripTabs) t = t.replace(/\t/g, ' ');
    if (s.sup) {
      const nums = opts.refs ? parseRefNumbers(t) : null;
      if (nums) {
        html += nums.map((n) => `<sup class="nref" data-n="${n}"></sup>`).join('');
        continue;
      }
      html += `<sup>${escapeHtml(t)}</sup>`;
      continue;
    }
    let h = escapeHtml(t).replace(/\n/g, '<br>');
    if (s.i) h = `<em>${h}</em>`;
    if (s.b) h = `<strong>${h}</strong>`;
    html += h;
  }
  // tidy: merge adjacent identical tags
  return html.replace(/<\/em><em>/g, '').replace(/<\/strong><strong>/g, '').replace(/\t/g, ' ');
}

function stripPrefix(segs, chars) {
  // remove the first `chars` characters of text from the segment list
  const out = [];
  let left = chars;
  for (const s of segs) {
    if (left <= 0 || s.fn) { out.push(s); continue; }
    if (s.t.length <= left) { left -= s.t.length; continue; }
    out.push({ ...s, t: s.t.slice(left) });
    left = 0;
  }
  return out;
}

function readNotesPart(xml, kind, styles) {
  // Real Word footnotes/endnotes: id -> html
  const map = {};
  if (!xml) return map;
  const tag = kind === 'f' ? 'footnote' : 'endnote';
  for (const n of Array.from(xml.getElementsByTagNameNS(W, tag))) {
    const id = attr(n, 'id');
    const type = attr(n, 'type');
    if (type && type !== 'normal') continue;
    const paras = Array.from(n.getElementsByTagNameNS(W, 'p')).map((p) => readParagraph(p, styles));
    const html = paras
      .map((p) => segsToHtml(p.segs.filter((s) => !s.fn && !(s.sup && /^\s*\d*\s*$/.test(s.t))), { stripTabs: true }).trim())
      .filter(Boolean)
      .join('<br>');
    map[kind + id] = html;
  }
  return map;
}

export async function readDocx(arrayBuffer, { JSZip, DOMParser }) {
  const zip = await JSZip.loadAsync(arrayBuffer);
  const parse = async (name) => {
    const f = zip.file(name);
    if (!f) return null;
    return new DOMParser().parseFromString(await f.async('string'), 'application/xml');
  };
  const doc = await parse('word/document.xml');
  if (!doc) throw new Error('This does not look like a Word .docx file.');
  const styles = readStyles(await parse('word/styles.xml'));
  const foot = readNotesPart(await parse('word/footnotes.xml'), 'f', styles);
  const end = readNotesPart(await parse('word/endnotes.xml'), 'e', styles);
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const paras = Array.from(body.getElementsByTagNameNS(W, 'p'))
    .filter((p) => !hasAncestor(p, ['txbxContent'], body))
    .map((p) => readParagraph(p, styles));
  return { paras, wordNotes: { ...foot, ...end } };
}

function headingLevel(style) {
  const m = /^heading\s*(\d)/i.exec(style || '');
  if (m) return +m[1];
  if (/^title$/i.test(style)) return 1;
  return 0;
}

// Split paragraphs into sections. Returns { sections, warnings }.
export function splitBook({ paras, wordNotes }) {
  const sections = [];
  const warnings = [];
  let cur = null;
  let mode = 'body';
  let autoNum = 0;
  let lastNote = null;

  const startSection = (kind, number, title, headingText) => {
    cur = {
      id: newId(kind === 'chapter' ? 'ch' : 'fm'),
      kind, number, title, headingText,
      blocks: [], notes: [], notesEditorial: [], notesHeading: '',
    };
    sections.push(cur);
    mode = 'body';
    autoNum = 0;
    lastNote = null;
  };

  for (const p of paras) {
    const text = p.text.replace(/ /g, ' ').trim();
    const lvl = headingLevel(p.style);
    const chap = RX_CHAPTER.exec(text);
    const isNotesHead = text.length < 80 && RX_NOTES.test(text) && (lvl > 0 || p.allBold || /chapter/i.test(text) || /^(notes|references|endnotes)$/i.test(text));

    if (chap && text.length <= 160) {
      startSection('chapter', +chap[1], chap[2].trim(), text);
      continue;
    }
    if (lvl === 1 && text && !isNotesHead) {
      startSection('front', null, text, text);
      continue;
    }
    if (!cur) {
      if (!text) continue;
      startSection('front', null, 'Opening pages', '');
    }
    if (isNotesHead) {
      mode = 'notes';
      cur.notesHeading = text;
      autoNum = 0;
      continue;
    }

    if (mode === 'notes') {
      if (!text) {
        // Word numbers an empty list line, so it still takes a number (unless notes are typed "1.")
        if (p.num && !cur.typedNotes) { autoNum++; cur.notes.push({ id: newId('n'), orig: autoNum, html: '', blank: true }); }
        continue;
      }
      if (RX_EDITORIAL.test(text)) {
        cur.notesEditorial.push(segsToHtml(p.segs, { stripTabs: true }).trim());
        lastNote = null;
        continue;
      }
      if (lvl >= 2) { // a heading after the notes: back to body
        mode = 'body';
      } else {
        const typed = RX_TYPED_NUM.exec(p.text.replace(/^\s+/, ''));
        let n = null; let segs = p.segs;
        if (typed) {
          n = +typed[1];
          cur.typedNotes = true;
          const lead = p.text.length - p.text.replace(/^\s+/, '').length;
          segs = stripPrefix(p.segs, lead + typed[0].length);
          autoNum = n;
        } else if (p.num) {
          n = ++autoNum;
        }
        const html = segsToHtml(segs, { stripTabs: true }).trim();
        if (n != null) {
          lastNote = { id: newId('n'), orig: n, html };
          cur.notes.push(lastNote);
        } else if (lastNote) {
          lastNote.html += '<br>' + html; // continuation paragraph of a note
        } else {
          cur.notesEditorial.push(html);
        }
        continue;
      }
    }

    // ---- body ----
    if (!text) continue;
    if (RX_SCENE.test(text)) { cur.blocks.push('<hr class="scene">'); continue; }
    if (RX_EDITORIAL.test(text)) {
      cur.blocks.push(`<div class="ednote">${segsToHtml(p.segs, { stripTabs: true }).trim()}</div>`);
      continue;
    }
    if (lvl >= 2 || (p.allBold && text.length < 100 && !/[.?!:;,]$/.test(text) && !/^\[/.test(text))) {
      cur.blocks.push(`<h2>${escapeHtml(text)}</h2>`);
      continue;
    }
    const isQuote = /quote/i.test(p.style);
    const inner = segsToHtml(p.segs, { refs: true }).trim();
    cur.blocks.push(isQuote ? `<blockquote>${inner}</blockquote>` : `<p>${inner}</p>`);
  }

  // ---- resolve note references ----
  for (const s of sections) {
    const byNum = new Map();
    const dupes = new Set();
    for (const n of s.notes) {
      if (byNum.has(n.orig)) dupes.add(n.orig); else byNum.set(n.orig, n);
    }
    const missing = new Set();
    let html = s.blocks.join('\n');
    // Word's own footnotes/endnotes become chapter notes
    html = html.replace(/<sup class="nref" data-fn="([fe]\d+)"><\/sup>/g, (m, key) => {
      const note = { id: newId('n'), orig: null, html: wordNotes[key] || '', fromWord: true };
      s.notes.push(note);
      return `<sup class="nref" data-note="${note.id}"></sup>`;
    });
    const seen = [];
    html = html.replace(/<sup class="nref" data-n="(\d+)"><\/sup>/g, (m, num) => {
      const n = byNum.get(+num);
      seen.push(+num);
      if (!n) { missing.add(+num); return `<sup class="nref missing" data-n="${num}"></sup>`; }
      n.used = true;
      return `<sup class="nref" data-note="${n.id}"></sup>`;
    });
    s.html = html;
    // an empty note nobody points to is just a stray blank line: drop it
    s.notes = s.notes.filter((n) => !(n.blank && !n.used));
    const unused = s.notes.filter((n) => !n.used && !n.fromWord).map((n) => n.orig);
    const blanks = s.notes.filter((n) => n.blank).map((n) => n.orig);
    let outOfOrder = false;
    let maxSoFar = 0;
    const firstSeen = [];
    for (const n of seen) if (!firstSeen.includes(n)) firstSeen.push(n);
    for (const n of firstSeen) { if (n < maxSoFar) outOfOrder = true; maxSoFar = Math.max(maxSoFar, n); }
    const nums = s.notes.filter((n) => n.orig != null).map((n) => n.orig).sort((a, b) => a - b);
    const gaps = [];
    for (let k = 1; k <= (nums[nums.length - 1] || 0); k++) if (!byNum.has(k)) gaps.push(k);

    s.notes = s.notes.map(({ id, orig, html }) => ({ id, orig, html }));
    delete s.typedNotes;
    s.check = {
      words: wordCount(htmlToText(s.html)),
      notes: s.notes.length,
      refs: seen.length,
      missing: [...missing].sort((a, b) => a - b),
      unused,
      dupes: [...dupes],
      gaps,
      blanks,
      outOfOrder,
      editorial: (s.html.match(/class="ednote"/g) || []).length + s.notesEditorial.length,
    };
    delete s.blocks;
  }

  // chapter numbering check
  const nums = sections.filter((s) => s.kind === 'chapter').map((s) => s.number);
  for (let i = 1; i < nums.length; i++) {
    if (nums[i] !== nums[i - 1] + 1) warnings.push(`Chapter ${nums[i - 1]} is followed by Chapter ${nums[i]}.`);
  }
  return { sections, warnings };
}

export async function importDocx(arrayBuffer, libs) {
  const parsed = await readDocx(arrayBuffer, libs);
  return splitBook(parsed);
}
