// Sources from ReTrail: its references, and (v0.8.0) its records. Reads the file made by its "Save for Scribiq" button, and works out what is new,
// what has changed and what may already be in the library. Nothing here changes the library until applyPlan().
//
// Each source that came from ReTrail (or was connected to it) carries `retrail`: { id, updated, type, fields }.
// `fields` is what ReTrail sent last time, in house style, so a change made in Scribiq can be told from one made in ReTrail.

import { TYPE, WORDING, fieldsOf } from './types.js';
import { parseNames, parseDate, formatDate, yearOf, citeSource, bibEntry, end } from './chicago.js';
import { parseGro } from './tidy.js';

export const RETRAIL_FORMAT = 2; // 1: references only (ReTrail v0.32.0)
const str = (x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');

// ---------- the file ----------
export function parseRetrailFile(text) {
  let d;
  try { d = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { throw new Error('This file is damaged or isn’t a ReTrail file. Save it again in ReTrail with Save for Scribiq.'); }
  if (!d || typeof d !== 'object' || d.app !== 'ReTrail' || d.kind !== 'scribiq-references' || !Array.isArray(d.references)) throw new Error('This isn’t a file made by ReTrail’s Save for Scribiq button.');
  if (!Number.isInteger(d.format) || d.format < 1) throw new Error('This file is damaged. Save it again in ReTrail with Save for Scribiq.');
  if (d.format > RETRAIL_FORMAT) throw new Error('This file was made by a newer ReTrail than this Scribiq can read. Update Scribiq first.');
  const records = d.format > 1 ? d.records : [];
  const broken = () => new Error('This file is damaged: one of its sources can’t be read. Save it again in ReTrail with Save for Scribiq.');
  if (!Array.isArray(records)) throw broken();
  const seen = new Set();
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const once = (r) => { if (!isObject(r) || !str(r.id) || seen.has(r.id)) throw broken(); seen.add(r.id); };
  for (const r of d.references) { once(r); if (!str(r.title) || !KINDS[r.kind]) throw broken(); }
  for (const r of records) { once(r); if (!isObject(r.check) || !str(r.check.note) || (r.printed ? !KINDS[r.printed.kind] : !isObject(r.item))) throw broken(); }
  // One list: a record is a row with `check` and either `printed` (a book, article, website or newspaper) or `item`.
  return { references: [...d.references, ...records.map((r) => ({ ...r, isRecord: true }))], all: d.all === true, version: str(d.version), saved: str(d.saved) };
}

// ---------- ReTrail's boxes -> Scribiq's ----------
const KINDS = { Book: 1, 'Journal or magazine article': 1, Website: 1, 'Newspaper article': 1 };

// "Surname, Given" on each line; a name to be printed just as it is goes in {braces}.
function nameLines(list) {
  const out = (Array.isArray(list) ? list : []).map((n) => {
    if (str(n.whole)) return `{${str(n.whole)}}`;
    return [str(n.family), str(n.given), str(n.tail)].filter(Boolean).join(', ');
  }).filter(Boolean);
  return out.join('\n');
}
const dateText = (s) => { const t = str(s); if (/^n\.?\s*d\.?$/i.test(t)) return 'n.d.'; return parseDate(t) ? formatDate(t) : t; };

// "2nd ed., vol. 2" -> an edition and a volume
export function editionAndVolume(s) {
  const t = str(s);
  const m = /(?:^|[,;]\s*|\s)vol(?:ume|s)?\b\.?\s*([^,;]+)/i.exec(t);
  const edition = (m ? t.slice(0, m.index) + t.slice(m.index + m[0].length) : t).replace(/^[,;\s]+|[,;\s]+$/g, '');
  return { volume: m ? m[1].trim() : '', edition: /^(1|1st|first)(\s*(ed\.?|edn\.?|edition))?$/i.test(edition) || /^[-–—]+$/.test(edition) ? '' : edition.replace(/\s*edn\.?$/i, ' ed.') };
}
// "60, no. 4", "vol. 60 no 4", "60(4)" -> volume 60, issue 4
export function volumeAndIssue(s) {
  const t = str(s).replace(/^vol(?:ume|s)?\b\.?\s*|^v\.\s*/i, '');
  let m = /^(\d+|[ivxlc]+)\s*(?:,?\s*(?:nos?|num(?:ber)?|issue|iss)\b\.?\s*(\S.*)|\(([^()]+)\))$/i.exec(t);
  if (m) return { volume: m[1], issue: str(m[2] || m[3]).replace(/^(?:nos?|issue)\b\.?\s*/i, '') };
  m = /^(?:nos?|num(?:ber)?|issue|iss)\b\.?\s*(\S.*)$/i.exec(t);
  return m ? { volume: '', issue: m[1] } : { volume: t, issue: '' };
}

// A record. Books, articles, websites and newspapers are worded by Scribiq when that comes out the same as ReTrail; anything
// else prints ReTrail's own wording, with its details kept beside it.
const same = (a, b) => { const p = (h) => String(h ?? '').replace(/<\/?em>/g, '*').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\u00a0/g, ' ').trim(); return p(a) === p(b); };
function recordSource(ref) {
  const wording = { fullNote: str(ref.check.note), shortNote: str(ref.check.short), bibliography: str(ref.check.bib) };
  const s = ref.printed ? toSource(ref.printed) : itemSource(ref.item);
  if (ref.printed && same(end(citeSource(s, 'full')), wording.fullNote) && same(bibEntry(s), wording.bibliography)) return s;
  for (const k of WORDING) if (wording[k]) s.fields[k] = wording[k];
  return s;
}
// Who wrote a letter or took a photograph: one person, "Surname, Given", when that is plain; otherwise as typed.
const oneName = (n) => { const w = str(n).split(' '); return !str(n) ? '' : w.length > 1 && w.length < 5 && !/[,;()]|\band\b/.test(n) ? `${w[w.length - 1]}, ${w.slice(0, -1).join(' ')}` : `{${str(n)}}`; };
function itemSource(x) {
  const v = (k) => str(x[k]); const date = dateText(x.date);
  const held = { repository: v('repository'), repositoryPlace: v('repositoryPlace'), url: v('url'), accessed: dateText(x.retrieved_on) };
  const g = x.gro && typeof x.gro === 'object' ? { groQuarter: str(x.gro.quarter), groYear: str(x.gro.year), groVol: str(x.gro.volume), groPage: str(x.gro.page) } : {};
  const [type, f] = {
    certificate: () => ['vital', { jurisdiction: v('authority'), recordType: v('recordType'), persons: v('persons'), date, district: v('place'), reference: v('reference'), ...g }],
    register: () => ['parish', { parish: v('parish'), recordType: v('recordType'), persons: v('persons'), date, reference: v('reference'), ...held }],
    census: () => ['census', { jurisdiction: v('authority'), date, district: v('place'), persons: v('persons'), reference: v('reference'), ...held }],
    letter: () => ['letter', { authors: oneName(x.writer), recipient: v('recipient'), date, place: v('place'), collection: v('collection'), repository: v('repository') }],
    will: () => ['probate', { persons: v('persons'), recordType: 'will', date, reference: v('reference'), ...held }],
    photograph: () => ['image', { authors: oneName(x.writer), title: v('title'), medium: 'photograph', date, reference: v('reference'), collection: v('collection'), ...held }],
  }[x.kind]?.() || ['archival', { description: v('title'), date, reference: v('reference'), collection: v('collection'), ...held }];
  return { type, fields: Object.fromEntries(TYPE[type].fields.filter((k) => f[k]).map((k) => [k, f[k]])) };
}

export function toSource(ref) {
  if (ref.isRecord) return recordSource(ref);
  const d = ref.details && typeof ref.details === 'object' ? ref.details : {};
  const v = (k) => str(d[k]);
  const f = { authors: nameLines(ref.authors), editors: nameLines(ref.editors), shortTitle: v('short_title'), date: dateText(v('pub_date')), url: str(ref.url), accessed: dateText(ref.retrieved_on), database: v('provider') };
  const title = str(ref.title); const item = v('item_title');
  let type;
  if (ref.kind === 'Book') {
    const chapter = item && item.toLowerCase() !== title.toLowerCase();
    type = chapter ? 'chapter' : 'book';
    Object.assign(f, { title: chapter ? item : title, container: chapter ? title : '', publisher: v('publisher'), place: v('pub_place') });
    const ev = editionAndVolume(d.column);
    if (chapter) f.extra = [ev.edition, ev.volume && `vol. ${ev.volume}`].filter(Boolean).join(', '); else Object.assign(f, ev);
  } else if (ref.kind === 'Website') {
    type = 'website';
    Object.assign(f, { title: item, container: title, database: '' });
  } else if (ref.kind === 'Newspaper article') {
    type = 'newspaper';
    const page = str(ref.page).replace(/^p(age|ages|p)?\.?\s*(?=\d)/i, '');
    Object.assign(f, { title: item, container: title, place: v('pub_place'), newsKind: ref.letter ? 'letter' : '', extra: [page && (/^\d/.test(page) ? `p. ${page}` : page), v('column')].filter(Boolean).join(', ') });
  } else {
    type = 'journal';
    Object.assign(f, { title: item, container: title, pages: v('article_pages').replace(/^pp?\.?\s*(?=\d)/i, ''), ...volumeAndIssue(d.volume) });
    const doi = /^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i.exec(f.url);
    if (doi) { f.doi = doi[1]; f.url = ''; }
  }
  const fields = {};
  for (const k of TYPE[type].fields) if (f[k]) fields[k] = f[k];
  return { type, fields };
}

// ---------- comparing ----------
const flat = (x) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[“”"'‘’*]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9\n]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(a|an|the) /, '');
const DATES = new Set(['date', 'accessed', 'modified']);
function sameValue(k, a, b) {
  const x = String(a ?? '').trim(); const y = String(b ?? '').trim();
  if (x === y) return true;
  if (DATES.has(k)) { const p = parseDate(x); const q = parseDate(y); return !!p && !!q && p.y === q.y && (p.m || 0) === (q.m || 0) && (p.d || 0) === (q.d || 0); }
  const tidyQuotes = (s) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  return tidyQuotes(x) === tidyQuotes(y);
}
const sameFields = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameValue(k, a[k], b[k]));
const address = (u) => String(u || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/#.*$/, '').replace(/\/+$/, '');
const doiOf = (f) => String(f.doi || '').trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
const people = (f) => parseNames([f.authors, f.editors].filter(Boolean).join('\n')).map((n) => flat(n.family || n.literal)).filter(Boolean);
const sharePeople = (a, b) => { const x = people(a); const y = people(b); return !x.length || !y.length || x.some((p) => y.includes(p)); };
const main = (t) => flat(String(t || '').split(/[:;]\s/)[0]);
// A long title cut short with dots: "… Arthur Hodge, Esquire . . . for the Murder of …". Every piece has to be in the other, in order.
const DOTS = /\[?\s*(?:(?:\.\s*){3,}|…)\s*\]?/;
function cutShort(a, b) {
  if (!DOTS.test(String(a || ''))) return false;
  const pieces = String(a).split(new RegExp(DOTS.source, 'g')).map(flat).filter(Boolean);
  const whole = ` ${flat(String(b || '').replace(new RegExp(DOTS.source, 'g'), ' '))} `;
  if (pieces.join(' ').length < 12) return false;
  let at = 0;
  return pieces.every((p, i) => { const j = whole.indexOf(` ${p} `, at); if (j < 0 || (i === 0 && j !== 0)) return false; at = j + p.length + 1; return true; });
}
export const alike = (a, b) => { const x = flat(a); const y = flat(b); if (!x || !y) return false; if (cutShort(a, b) || cutShort(b, a)) return true; return x === y || main(a) === main(b) || (Math.min(x.length, y.length) > 11 && (x.startsWith(y) || y.startsWith(x))); };

// What a record is about, so a marriage is never matched with a death.
const eventOf = (s) => { const t = `${(s.fields || {}).recordType || ''}`.toLowerCase(); return s.type === 'census' ? 'census' : s.type === 'probate' ? 'will' : /marriage|banns/.test(t) ? 'marriage' : /baptism|christening/.test(t) ? 'baptism' : /birth/.test(t) ? 'birth' : /burial|interment/.test(t) ? 'burial' : /death/.test(t) ? 'death' : ''; };
const nameWords = (x) => new Set(flat(x).split(' ').filter((w) => w.length > 2 && !['and', 'the'].includes(w)));
const shared = (a, b) => { const y = nameWords(b); return [...nameWords(a)].filter((w) => y.has(w)).length; };
const COMMON = new Set(['family', 'record', 'records', 'certificate', 'register', 'letter', 'copy', 'digital', 'image', 'photograph', 'handwritten', 'from', 'with', 'collection', 'extracted', 'history', 'page', 'pages', 'papers', 'about']);
function recordLikeness(s, inc) {
  const a = s.fields || {}; const b = inc.fields; const loose = new Set(['archival', 'image', 'letter']);
  if (s.type === inc.type && ['vital', 'parish', 'census', 'probate'].includes(s.type)) {
    if (eventOf(s) !== eventOf(inc)) return 0;
    const who = shared(a.persons, b.persons); const x = parseDate(a.date); const y = parseDate(b.date);
    if (!who) return 0;
    if (x && y && x.d && y.d) return sameValue('date', a.date, b.date) ? 5 : who > 1 && x.y === y.y ? 2 : 0;
    return yearOf(a.date) && yearOf(a.date) === yearOf(b.date) && who > 1 ? 3 : 0;
  }
  if (s.type === 'letter' && inc.type === 'letter') return sharePeople(a, b) && !!people(a).length && yearOf(a.date) === yearOf(b.date) && !!yearOf(b.date) ? 3 : 0;
  if (loose.has(s.type) && loose.has(inc.type)) {
    const words = (f) => new Set(flat(`${f.title || ''} ${f.description || ''} ${f.shortTitle || ''}`).split(' ').map((w) => (w.length > 5 ? w.replace(/s$/, '') : w)).filter((w) => w.length > 3 && !COMMON.has(w)));
    const x = words(a); const y = words(b); const n = [...x].filter((w) => y.has(w)).length;
    return n > 1 && n >= Math.min(x.size, y.size) / 2 ? 1 : 0;
  }
  return 0;
}
const RECORD_TYPES = new Set(['vital', 'parish', 'census', 'probate', 'letter', 'archival', 'image']);

const ONLINE = new Set(['website', 'reference', 'newspaper', 'journal']);

// Certainly one book or article, not just alike: the same title, people, year, volume and edition. Newspapers and web pages are
// left out: two letters to an editor can share a heading, a paper and a day.
export function isSameWork(a, b) {
  if (a.type !== b.type || !['book', 'chapter', 'journal'].includes(a.type)) return false;
  const x = a.fields || {}; const y = b.fields || {};
  if (!x.title || !y.title || !alike(x.title, y.title) || likeness(a, b) < 3) return false;
  const digits = (s) => String(s || '').replace(/\D/g, '');
  return people(x).length > 0 && people(y).length > 0 && sharePeople(x, y) && yearOf(x.date) === yearOf(y.date) && digits(x.volume) === digits(y.volume) && digits(x.edition) === digits(y.edition);
}

// Could these be the same source? 0 = no. Only ever a question put to you, never acted on by itself.
export function likeness(s, inc) {
  const a = s.fields || {}; const b = inc.fields;
  if (RECORD_TYPES.has(inc.type)) return recordLikeness(s, inc);
  if (s.type === 'other') { // typed by hand: the title and a name both have to be in it
    const t = flat(a.fullNote); const title = main(b.title || b.container);
    return title.length > 7 && t.includes(title) && people(b).some((p) => t.includes(p)) ? 1 : 0;
  }
  // One web page kept as two kinds of source, e.g. a web page and an encyclopedia entry.
  if (s.type !== inc.type) return ONLINE.has(s.type) && ONLINE.has(inc.type) && a.url && address(a.url) === address(b.url) && alike(a.title, b.title) ? 4 : 0;
  const sameUrl = (a.url && address(a.url) === address(b.url)) || (doiOf(a) && doiOf(a) === doiOf(b));
  if (inc.type === 'newspaper') {
    if ((a.newsKind || '') !== (b.newsKind || '') && !sameUrl) return 0;
    if (sameUrl) return 5;
    return flat(a.container) === flat(b.container) && sameValue('date', a.date, b.date) && !!b.date && (alike(a.title, b.title) || (!a.title && !b.title)) ? 4 : 0;
  }
  const title = alike(a.title, b.title);
  if (sameUrl && (title || inc.type !== 'chapter')) return 5;
  if (!title || !sharePeople(a, b)) return 0;
  if (inc.type === 'website') return flat(a.container) === flat(b.container) ? 3 : 0;
  if (inc.type !== 'book' && !alike(a.container, b.container)) return 0;
  const vol = (x) => String(x.volume || '').replace(/\D/g, '');
  if (vol(a) !== vol(b) && vol(a) && vol(b)) return 0;
  return yearOf(a.date) === yearOf(b.date) ? 3 : 2;
}

// ---------- the plan ----------
// status: new | match (already here, not connected) | changed (in ReTrail) | both (changed in both) | here (nothing to do)
export function planImport(lib, references) {
  const linked = new Map();
  const also = new Map();
  for (const s of lib.items.values()) {
    if (s.retrail && s.retrail.id) linked.set(s.retrail.id, s);
    for (const id of s.retrailAlso || []) also.set(id, s);
  }
  const taken = new Set();
  const read = references.map((ref) => { const raw = toSource(ref); return { ref, inc: { type: raw.type, fields: lib.tidy ? lib.tidy(raw.type, raw.fields) : raw.fields } }; });
  // One book with several records in ReTrail comes in once. The one already connected leads; otherwise a reference before a record.
  const known = (x) => linked.has(x.ref.id) || also.has(x.ref.id);
  const leads = []; const joined = new Map(); // leading id -> the others
  for (const x of [...read].sort((p, q) => known(q) - known(p) || !!p.ref.isRecord - !!q.ref.isRecord)) {
    const lead = known(x) ? null : leads.find((l) => isSameWork(l.inc, x.inc));
    if (!lead) { leads.push(x); continue; }
    joined.set(lead.ref.id, [...(joined.get(lead.ref.id) || []), x.ref]);
  }
  const rows = read.filter((x) => leads.includes(x)).map(({ ref, inc }) => {
    const more = joined.get(ref.id) || [];
    const row = { ref, inc, src: null, status: 'new', also: more };
    const s = linked.get(ref.id);
    if (!s) {
      if (also.has(ref.id)) return { ...row, src: also.get(ref.id), status: 'here', merged: true, relink: more.length > 0 };
      return row;
    }
    const base = s.retrail;
    const inReTrail = inc.type !== base.type || !sameFields(inc.fields, base.fields || {});
    const mine = s.type !== base.type || Object.keys(base.fields || {}).some((k) => !sameValue(k, s.fields[k], base.fields[k]));
    const equal = s.type === inc.type && Object.keys(inc.fields).every((k) => sameValue(k, s.fields[k], inc.fields[k]));
    return { ...row, src: s, mine, status: !inReTrail ? 'here' : equal && mine ? 'here' : mine ? 'both' : 'changed', relink: (inReTrail && equal && mine) || more.length > 0 };
  });
  // Is an unconnected source the same one? The best match first, and each source is offered once.
  const pairs = [];
  rows.forEach((row, i) => { if (row.status === 'new') for (const s of lib.items.values()) { if (s.retrail) continue; const score = likeness(s, row.inc); if (score) pairs.push({ i, s, score }); } });
  pairs.sort((a, b) => b.score - a.score);
  for (const { i, s } of pairs) {
    const row = rows[i];
    if (row.status !== 'new' || taken.has(s.id)) continue;
    taken.add(s.id);
    const same = s.type === row.inc.type && sameFields(s.fields, row.inc.fields);
    Object.assign(row, { src: s, status: same ? 'here' : 'match', relink: same });
  }
  // The same newspaper article or book can be both a record and a reference in ReTrail: pointed out, and not ticked.
  rows.forEach((row, i) => { if (row.status === 'new') { const j = rows.findIndex((x, n) => n !== i && (x.status !== 'new' || n < i) && !RECORD_TYPES.has(row.inc.type) && likeness({ type: x.inc.type, fields: x.inc.fields }, row.inc) >= 3); if (j >= 0) row.twin = true; } });
  return rows;
}

// What the source would hold after "Replace". ReTrail's details win. A detail ReTrail leaves blank is kept, unless it came
// from ReTrail and has since been taken out there.
export function replacedFields(src, inc) {
  const base = (src.retrail && src.retrail.fields) || {};
  const fields = {}; const kept = [];
  for (const k of fieldsOf(inc.type)) {
    if (inc.fields[k]) fields[k] = inc.fields[k];
    else if (WORDING.includes(k) && inc.type !== 'other') continue; // never one source's details with another's wording
    else if (k === 'shortTitle' && inc.fields.shortNote) continue; // ReTrail's short note takes its place
    else if (src.fields[k] && !(base[k] && sameValue(k, base[k], src.fields[k]))) { fields[k] = src.fields[k]; kept.push(k); }
  }
  // An old GRO reference typed as one line gives way to ReTrail's quarter, year, volume and page.
  if (inc.fields.groPage && !inc.fields.reference && fields.reference) {
    const old = parseGro(fields.reference);
    if (old && old.left) fields.reference = old.left; else if (old) { delete fields.reference; kept.splice(kept.indexOf('reference'), 1); }
  }
  // One or the other: a DOI address takes the place of the same article's web address.
  if (inc.fields.doi && !inc.fields.url && fields.url) { delete fields.url; kept.splice(kept.indexOf('url'), 1); }
  return { fields, kept };
}

const link = (row) => ({ id: row.ref.id, updated: str(row.ref.updated), type: row.inc.type, fields: { ...row.inc.fields }, ...(pageOf(row.ref) ? { page: pageOf(row.ref) } : {}) });
// The other records of the same book: remembered, so they aren't offered again, with the pages they used.
function join(src, row) {
  if (!row.also || !row.also.length) return;
  src.retrailAlso = [...new Set([...(src.retrailAlso || []), ...row.also.map((r) => r.id)])];
  addPages(src, row.also.map(pageOf));
}
// Every page ReTrail has for a source: the one on its own record, then the rest.
export const pagesOf = (src) => [...new Set([((src && src.retrail) || {}).page, ...((src && src.retrailPages) || [])].filter(Boolean))];
export function addPages(src, pages) {
  const all = [...new Set([...(src.retrailPages || []), ...pages.filter(Boolean)])];
  if (all.length) src.retrailPages = all;
}
// The page a book or article was used for, when it is a record: offered when you cite it.
const pageOf = (ref) => (ref.printed && (ref.printed.kind === 'Book' || /^Journal/.test(ref.printed.kind)) ? str(ref.printed.page) : '');

// choices: Map(reference id -> 'add' | 'replace' | 'keep' | 'skip'). Anything not chosen is left alone.
export function applyPlan(lib, rows, choices) {
  const done = { added: 0, replaced: 0, kept: 0 };
  for (const row of rows) {
    const c = choices.get(row.ref.id);
    if (row.status === 'here') { if (row.relink) { if (!row.merged) row.src.retrail = link(row); join(row.src, row); lib.dirty = true; } continue; }
    if (c === 'add' && (row.status === 'new' || row.status === 'match')) {
      const s = lib.add(row.inc.type, row.inc.fields, 'retrail');
      s.retrail = link(row); join(s, row); done.added++;
    } else if (c === 'replace' && row.src) {
      lib.update(row.src.id, row.inc.type, replacedFields(row.src, row.inc).fields);
      row.src.retrail = link(row); join(row.src, row); done.replaced++;
    } else if (c === 'keep' && row.src) { // connected, so it isn't asked again until ReTrail's details change
      row.src.retrail = link(row); join(row.src, row); lib.dirty = true; done.kept++;
    }
  }
  return done;
}
