// The Chicago 18th check: every note and bibliography entry in the book, checked against
// the rules Scribiq applies, plus the things only you can fix in a source's details.
// Notes linked to sources are written by the formatter and follow the rules by construction;
// this check proves it on the actual text, and finds what the formatter cannot know.

import { renderChapterNotes } from './render.js';
import { citeSource, bibEntry, titleCase, end } from './chicago.js';
import { missingFields, hasWording, TYPE } from './types.js';
import { noteOrder } from '../notes.js';
import { chapterHeading } from '../exporter.js';

const plain = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const noUrls = (t) => t.replace(/https?:\/\/\S+?(?=[.,;]?(?:\s|$))/g, 'URL');
const PUBLISHED = new Set(['book', 'chapter', 'journal', 'newspaper', 'website', 'reference', 'thesis']);
const NEEDS_PAGE = new Set(['book', 'chapter', 'journal']);

// Punctuation and typography rules for a finished note or bibliography entry.
export function lintText(html, { draft = false } = {}) {
  const t = noUrls(plain(html)).trim();
  const out = [];
  if (!t) return [{ rule: 'empty', text: 'The note is empty.' }];
  if (!/[.?!][’”)]*$/.test(t)) out.push({ rule: 'end', text: 'Does not end with a full stop.' });
  if (/\b(ibid|op\. cit|loc\. cit|idem)\b/i.test(t)) out.push({ rule: 'ibid', text: '“Ibid.” and similar are not used in the 18th edition; use a shortened note.' });
  if (/["']/.test(t.replace(/\b\w'\w/g, ''))) out.push({ rule: 'quotes', text: 'Straight quotation marks or apostrophes (" or \') instead of curly ones.' });
  if (/(?<![\w/])\d+-\d+(?![\w/])/.test(t)) out.push({ rule: 'range', text: 'A hyphen in a number range; Chicago uses an en dash (172–73).' });
  const near = (re) => { const m = re.exec(t.replace(/\u00a0/g, ' ')); return m ? ` near “${t.slice(Math.max(0, m.index - 18), m.index + m[0].length + 12).trim()}”` : ''; };
  const PUNCT = /,,|;;|(?<![. ])\.\.(?!\.)|,\.|\s[,;:](?!\S*\/)|(?<!\.)\s\.(?! \.)|\(\s|\s\)|\s{2,}|\*/;
  if (PUNCT.test(t.replace(/\u00a0/g, ' '))) out.push({ rule: 'punct', text: `Doubled or misplaced punctuation or spacing${near(PUNCT)}.` });
  if (/[”’][.,](?!\w)/.test(t)) out.push({ rule: 'quote-punct', text: `A full stop or comma outside a closing quotation mark; Chicago puts it inside${near(/[”’][.,](?!\w)/)}.` });
  if (draft && /\b(pp?\.)\s*\d/.test(t) && !/\b(vol|fol|no)\./.test(t)) out.push({ rule: 'page-abbr', text: '“p.” or “pp.” before page numbers; Chicago notes give the numbers alone for books and articles.' });
  return out;
}

export function chicagoCheck(book) {
  const lib = book.lib;
  const opts = book.citeOpts || {};
  const notes = [];
  const sources = new Map(); // id -> [{rule, text, fix?}]
  const addSrc = (id, item) => { if (!sources.has(id)) sources.set(id, []); if (!sources.get(id).some((x) => x.rule === item.rule)) sources.get(id).push(item); };
  let linked = 0; let drafts = 0; let comments = 0; let checked = 0;
  const used = new Set();

  for (const id of book.order) {
    const ch = book.chapter(id);
    if (!ch) continue;
    const r = renderChapterNotes(ch, lib, opts);
    const byId = new Map((ch.notes || []).map((n) => [n.id, n]));
    const o = noteOrder(ch.html || '', ch.notes || []);
    // ambiguous short forms within a chapter
    const shortOf = new Map();
    for (const nid of o.order) {
      const n = byId.get(nid);
      const rn = r.notes.get(nid);
      if (!n || !rn) continue;
      checked++;
      if (rn.status === 'linked') linked++; else if (rn.status === 'comment') comments++; else drafts++;
      const add = (rule, text, level = 'amber') => notes.push({ chId: id, noteId: nid, num: rn.num, rule, text, level, status: rn.status, html: rn.html });
      // Draft notes are counted, not picked over: linking them rewrites them in Chicago style.
      if (rn.status === 'draft') { add('draft', 'Not linked to a source, so it prints exactly as typed and is not checked against Chicago.', 'amber'); if (!plain(rn.html).trim()) add('empty', 'The note is empty.', 'red'); continue; }
      for (const l of lintText(rn.html)) add(l.rule, l.text, 'red');
      for (const c of n.cites || []) {
        const src = lib.get(c.sourceId);
        if (!src) { add('deleted', 'Cites a deleted source.', 'red'); continue; }
        used.add(src.id);
        if (NEEDS_PAGE.has(src.type) && !String(c.locator || '').trim()) add('no-page', `No page number for ${TYPE[src.type].label.toLowerCase()} “${plain(citeSource(src, 'short', '', opts)).slice(0, 60)}”. Chicago notes cite the specific pages.`, 'amber');
        const key = plain(citeSource(src, 'short', '', opts)).toLowerCase();
        if (shortOf.has(key) && shortOf.get(key) !== src.id) add('ambiguous', `Two different sources have the same shortened note (“${plain(citeSource(src, 'short', '', opts))}”). Give one a different short title.`, 'red');
        else shortOf.set(key, src.id);
      }
    }
  }

  // sources cited in the book
  for (const id of used) {
    const src = lib.get(id);
    const f = src.fields || {};
    for (const k of missingFields(src)) addSrc(id, { rule: 'missing', text: `Missing ${k}.` });
    if (src.type === 'other') addSrc(id, { rule: 'typed', text: 'Typed by hand, so Scribiq cannot check it. Choose the right type and fill in the fields.' });
    if (hasWording(src) && /\[[^\]]+\]/.test(f.fullNote) && !/https?:\S*\[/.test(f.fullNote)) addSrc(id, { rule: 'gap', text: 'May have a gap in [brackets]: fill it in, in ReTrail, and import again.' });
    if (PUBLISHED.has(src.type) && !hasWording(src)) {
      for (const k of ['title', 'container']) {
        const v = String(f[k] || '').trim();
        if (v && /[a-z]/.test(v) && titleCase(v) !== v) addSrc(id, { rule: `case-${k}`, text: `${k === 'title' ? 'Title' : 'Title of the larger work'} is not in Chicago title case. Suggested: “${titleCase(v).replace(/\*/g, '')}”.`, fix: { field: k, value: titleCase(v) } });
      }
      const st = String(f.shortTitle || '').trim();
      if (st && st.replace(/^(A|An|The)\s+/i, '').split(/\s+/).length > 4) addSrc(id, { rule: 'short-long', text: `Short title “${st}” is longer than four words.` });
    }
    if (!hasWording(src)) for (const line of String(f.authors || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
      if (!line.includes(',') && !/^\{.*\}$/.test(line) && /^[A-Z][\w.'’-]*(\s+[A-Z][\w.'’-]*)+$/.test(line) && !/\b(Society|Office|Council|Committee|Department|Archives|Library|Museum|Company|Ltd|Inc|Board|Government|University|Centre|Center)\b/.test(line)) {
        addSrc(id, { rule: 'name-order', text: `Author “${line}” is not written as “Family, Given”, so the bibliography cannot put the surname first.` });
      }
    }
    if (!hasWording(src) && f.accessed && !f.url && !f.doi) addSrc(id, { rule: 'accessed-no-url', text: 'Has an access date but no URL.' });
    if ((f.url || f.doi) && !f.date && !f.modified && !f.accessed && PUBLISHED.has(src.type)) addSrc(id, { rule: 'need-accessed', text: 'Online, with no date of publication: Chicago asks for an access date (CMOS 13.15).' });
    const be = bibEntry(src, opts);
    if (be) for (const l of lintText(be)) addSrc(id, { rule: `bib-${l.rule}`, text: `Bibliography entry: ${l.text}` });
    for (const l of lintText(end(citeSource(src, 'full', '', opts)))) addSrc(id, { rule: `note-${l.rule}`, text: `Full note: ${l.text}` });
  }
  const srcList = [...sources.entries()].map(([id, items]) => ({ id, src: lib.get(id), items }));
  const red = notes.filter((n) => n.level === 'red').length;
  return { notes, sources: srcList, counts: { checked, linked, drafts, comments, red, amber: notes.length - red + srcList.reduce((a, s) => a + s.items.length, 0), sources: used.size }, heading: chapterHeading };
}
