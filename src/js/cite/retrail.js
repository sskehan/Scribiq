// References from ReTrail: reads the file made by its "Save for Scribiq" button, and works out what is new,
// what has changed and what may already be in the library. Nothing here changes the library until applyPlan().
//
// Each source that came from ReTrail (or was connected to it) carries `retrail`: { id, updated, type, fields }.
// `fields` is what ReTrail sent last time, in house style, so a change made in Scribiq can be told from one made in ReTrail.

import { TYPE } from './types.js';
import { parseNames, parseDate, formatDate, yearOf } from './chicago.js';

export const RETRAIL_FORMAT = 1;
const str = (x) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '');

// ---------- the file ----------
export function parseRetrailFile(text) {
  let d;
  try { d = JSON.parse(String(text).replace(/^\uFEFF/, '')); } catch (e) { throw new Error('This file is damaged or isn’t a ReTrail file. Save it again in ReTrail with Save for Scribiq.'); }
  if (!d || typeof d !== 'object' || d.app !== 'ReTrail' || d.kind !== 'scribiq-references' || !Array.isArray(d.references)) throw new Error('This isn’t a file made by ReTrail’s Save for Scribiq button.');
  if (!Number.isInteger(d.format) || d.format < 1) throw new Error('This file is damaged. Save it again in ReTrail with Save for Scribiq.');
  if (d.format > RETRAIL_FORMAT) throw new Error('This file was made by a newer ReTrail than this Scribiq can read. Update Scribiq first.');
  const seen = new Set();
  for (const r of d.references) {
    if (!r || typeof r !== 'object' || !str(r.id) || !str(r.title) || !KINDS[r.kind] || seen.has(r.id)) throw new Error('This file is damaged: one of its references can’t be read. Save it again in ReTrail with Save for Scribiq.');
    seen.add(r.id);
  }
  return { references: d.references, all: d.all === true, version: str(d.version), saved: str(d.saved) };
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

export function toSource(ref) {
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
const alike = (a, b) => { const x = flat(a); const y = flat(b); if (!x || !y) return false; return x === y || main(a) === main(b) || (Math.min(x.length, y.length) > 11 && (x.startsWith(y) || y.startsWith(x))); };

// Could these be the same source? 0 = no. Only ever a question put to you, never acted on by itself.
export function likeness(s, inc) {
  const a = s.fields || {}; const b = inc.fields;
  if (s.type === 'other') { // typed by hand: the title and a name both have to be in it
    const t = flat(a.fullNote); const title = main(b.title || b.container);
    return title.length > 7 && t.includes(title) && people(b).some((p) => t.includes(p)) ? 1 : 0;
  }
  if (s.type !== inc.type) return 0;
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
  const rows = references.map((ref) => {
    const raw = toSource(ref);
    const inc = { type: raw.type, fields: lib.tidy ? lib.tidy(raw.type, raw.fields) : raw.fields };
    const row = { ref, inc, src: null, status: 'new' };
    const s = linked.get(ref.id);
    if (!s) {
      if (also.has(ref.id)) return { ...row, src: also.get(ref.id), status: 'here', merged: true };
      return row;
    }
    const base = s.retrail;
    const inReTrail = inc.type !== base.type || !sameFields(inc.fields, base.fields || {});
    const mine = s.type !== base.type || Object.keys(base.fields || {}).some((k) => !sameValue(k, s.fields[k], base.fields[k]));
    const equal = s.type === inc.type && Object.keys(inc.fields).every((k) => sameValue(k, s.fields[k], inc.fields[k]));
    return { ...row, src: s, mine, status: !inReTrail ? 'here' : equal && mine ? 'here' : mine ? 'both' : 'changed', relink: inReTrail && equal && mine };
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
  return rows;
}

// What the source would hold after "Replace". ReTrail's details win. A detail ReTrail leaves blank is kept, unless it came
// from ReTrail and has since been taken out there.
export function replacedFields(src, inc) {
  const base = (src.retrail && src.retrail.fields) || {};
  const fields = {}; const kept = [];
  for (const k of TYPE[inc.type].fields) {
    if (inc.fields[k]) fields[k] = inc.fields[k];
    else if (src.fields[k] && !(base[k] && sameValue(k, base[k], src.fields[k]))) { fields[k] = src.fields[k]; kept.push(k); }
  }
  // One or the other: a DOI address takes the place of the same article's web address.
  if (inc.fields.doi && !inc.fields.url && fields.url) { delete fields.url; kept.splice(kept.indexOf('url'), 1); }
  return { fields, kept };
}

const link = (row) => ({ id: row.ref.id, updated: str(row.ref.updated), type: row.inc.type, fields: { ...row.inc.fields } });

// choices: Map(reference id -> 'add' | 'replace' | 'keep' | 'skip'). Anything not chosen is left alone.
export function applyPlan(lib, rows, choices) {
  const done = { added: 0, replaced: 0, kept: 0 };
  for (const row of rows) {
    const c = choices.get(row.ref.id);
    if (row.status === 'here') { if (row.relink && !row.merged) { row.src.retrail = link(row); lib.dirty = true; } continue; }
    if (c === 'add' && (row.status === 'new' || row.status === 'match')) {
      const s = lib.add(row.inc.type, row.inc.fields, 'retrail');
      s.retrail = link(row); done.added++;
    } else if (c === 'replace' && row.src) {
      lib.update(row.src.id, row.inc.type, replacedFields(row.src, row.inc).fields);
      row.src.retrail = link(row); done.replaced++;
    } else if (c === 'keep' && row.src) { // connected, so it isn't asked again until ReTrail's details change
      row.src.retrail = link(row); lib.dirty = true; done.kept++;
    }
  }
  return done;
}
