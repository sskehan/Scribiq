// Chicago Manual of Style, 18th edition: notes and bibliography.
// One formatter builds every full note, shortened note and bibliography entry from a
// source's fields, so the whole book follows the same rules.
//
// Rules applied (CMOS 18):
//  - First citation of a source in each chapter: full note. Later citations: shortened note
//    (author + short title of up to four words + locator). "Ibid." is never used.
//  - Notes: one or two authors named; three or more = first author et al.
//    Bibliography: up to six named; seven or more = first three et al. First author inverted.
//  - Place of publication is optional in the 18th edition and left out by default
//    (setting: includePlace).
//  - Commas and full stops go inside closing quotation marks; no comma after a title
//    ending in ? or !.
//  - Newspaper articles and unsigned reference works are left out of the bibliography by
//    default, as Chicago advises (settings: bibNewspapers, bibReference).
//  - Dates follow the chosen style: "23 June 1869" (default) or "June 23, 1869".

import { TYPE } from './types.js';
import { groReference } from './tidy.js';

export const DEFAULT_CITE_SETTINGS = {
  dateStyle: 'dmy',
  includePlace: false,
  bibNewspapers: false,
  bibReference: false,
  bibGroups: false,
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// *word* in a field = italics (e.g. a ship's name inside an article title)
export function rich(s) { return esc(String(s ?? '').trim()).replace(/\*([^*]+)\*/g, '<em>$1</em>'); }
function it(s) {
  if (!String(s ?? '').trim()) return '';
  // italics inside an italic title switch back to roman
  return `<em>${rich(s).replace(/<em>(.*?)<\/em>/g, '</em>$1<em>')}</em>`.replace(/<em><\/em>/g, '');
}
const plainEnd = (s) => String(s).replace(/(<\/?em>)+$/g, '');
function q(s) {
  if (!String(s ?? '').trim()) return '';
  return `“${rich(s)}”`;
}

// Join with commas, respecting Chicago punctuation around quotes, ?/! and parentheses.
export function J(...parts) {
  const ps = parts.flat().filter((x) => x != null && String(x).trim() !== '').map((x) => String(x).trim());
  let out = '';
  for (const p of ps) {
    if (!out) { out = p; continue; }
    if (p.startsWith('(')) { out += ' ' + p; continue; }
    if (/”$/.test(out)) {
      if (/[,?!;:]”$/.test(out)) out = `${out} ${p}`;
      else if (/\.”$/.test(out)) out = `${out.replace(/\.”$/, '.,”')} ${p}`; // abbreviation: St.,”
      else out = `${out.replace(/”$/, ',”')} ${p}`;
    } else if (/[?!]$/.test(plainEnd(out))) out += ' ' + p;
    else out += ', ' + p;
  }
  return out;
}

// End a note or bibliography sentence with a full stop, inside a closing quote.
export function end(s) {
  s = String(s ?? '').trim();
  if (!s) return '';
  const bare = plainEnd(s);
  if (/[.?!]$/.test(bare) || /[.?!]”$/.test(bare)) return s;
  if (/”$/.test(s)) return s.replace(/”$/, '.”');
  return s + '.';
}
const S = (...parts) => parts.flat().filter((p) => p && String(p).trim()).map(end).join(' ');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

// ---------------- names ----------------
export function parseNames(text) {
  return String(text ?? '')
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const lit = /^\{(.*)\}$/.exec(l);
      if (lit) return { literal: lit[1] };
      const i = l.indexOf(',');
      if (i > 0) return { family: l.slice(0, i).trim(), given: l.slice(i + 1).trim() };
      return { literal: l };
    });
}
const nNote = (n) => esc(n.literal ?? `${n.given} ${n.family}`.trim());
const nInv = (n) => esc(n.literal ?? (n.given ? `${n.family}, ${n.given}` : n.family));
const nFam = (n) => esc(n.literal ?? n.family);

export function namesNote(list) {
  if (!list.length) return '';
  if (list.length === 1) return nNote(list[0]);
  if (list.length === 2) return `${nNote(list[0])} and ${nNote(list[1])}`;
  return `${nNote(list[0])} et al.`;
}
export function namesShort(list) {
  if (!list.length) return '';
  if (list.length === 1) return nFam(list[0]);
  if (list.length === 2) return `${nFam(list[0])} and ${nFam(list[1])}`;
  return `${nFam(list[0])} et al.`;
}
export function namesBib(list) {
  if (!list.length) return '';
  if (list.length === 1) return nInv(list[0]);
  if (list.length === 2) return `${nInv(list[0])}, and ${nNote(list[1])}`;
  if (list.length <= 6) return `${nInv(list[0])}, ${list.slice(1, -1).map(nNote).join(', ')}, and ${nNote(list[list.length - 1])}`;
  return `${nInv(list[0])}, ${nNote(list[1])}, ${nNote(list[2])}, et al.`;
}
// all names written out (for "ed. A and B" style)
function namesAll(list) {
  if (list.length <= 2) return list.map(nNote).join(' and ');
  return `${list.slice(0, -1).map(nNote).join(', ')}, and ${nNote(list[list.length - 1])}`;
}
const ROLE = { ed: ['ed.', 'eds.', 'edited by'], comp: ['comp.', 'comps.', 'compiled by'], trans: ['trans.', 'trans.', 'translated by'] };
const roleShort = (r, n) => (ROLE[r] || ROLE.ed)[n > 1 ? 1 : 0];
const roleLong = (r) => (ROLE[r] || ROLE.ed)[2];

// ---------------- dates ----------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function monthIdx(s) {
  const k = String(s).toLowerCase().slice(0, 3);
  const i = MONTHS.findIndex((m) => m.toLowerCase().startsWith(k));
  return i >= 0 ? i + 1 : 0;
}
export function parseDate(s) {
  s = String(s ?? '').trim();
  if (!s) return null;
  let m;
  if ((m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s))) return { y: +m[1], m: +m[2], d: m[3] ? +m[3] : null };
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\.?,?\s+(\d{4})$/.exec(s)) && monthIdx(m[2])) return { y: +m[3], m: monthIdx(m[2]), d: +m[1] };
  if ((m = /^([A-Za-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s)) && monthIdx(m[1])) return { y: +m[3], m: monthIdx(m[1]), d: +m[2] };
  if ((m = /^([A-Za-z]+)\.?,?\s+(\d{4})$/.exec(s)) && monthIdx(m[1])) return { y: +m[2], m: monthIdx(m[1]), d: null };
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return { y: +m[3], m: +m[2], d: +m[1] }; // Australian d/m/y
  if ((m = /^(\d{4})$/.exec(s))) return { y: +m[1], m: null, d: null };
  return null;
}
export function formatDate(s, style = 'dmy') {
  const p = parseDate(s);
  if (!p) return esc(String(s ?? '').trim());
  if (!p.m) return String(p.y);
  const mon = MONTHS[p.m - 1];
  if (!p.d) return `${mon} ${p.y}`;
  return style === 'mdy' ? `${mon} ${p.d}, ${p.y}` : `${p.d} ${mon} ${p.y}`;
}
export function yearOf(s) {
  const p = parseDate(s);
  if (p) return String(p.y);
  const m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(String(s ?? ''));
  return m ? m[1] : '';
}

// ---------------- short titles ----------------
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'in', 'on', 'for', 'to', 'at', 'by', 'with', 'from']);
export function autoShortTitle(title) {
  let t = String(title ?? '').trim().replace(/\*([^*]+)\*/g, '$1');
  t = t.split(/[:?!]\s/)[0];
  t = t.replace(/^(A|An|The)\s+/i, '');
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length <= 4) return t.replace(/[,;]$/, '');
  let out = words.slice(0, 4);
  while (out.length > 1 && SMALL.has(out[out.length - 1].toLowerCase().replace(/[^a-z]/g, ''))) out.pop();
  return out.join(' ').replace(/[,;]$/, '');
}
function shortOf(f) { return f.shortTitle && f.shortTitle.trim() ? f.shortTitle.trim() : autoShortTitle(f.title || f.description || ''); }

// ---------------- the formatter ----------------
// kind: 'full' | 'short' ; returns HTML (with <em>) without the final full stop.
export function citeSource(src, kind, locator = '', opts = {}) {
  const o = { ...DEFAULT_CITE_SETTINGS, ...opts };
  const f = src.fields || {};
  const D = (k) => (f[k] ? formatDate(f[k], o.dateStyle) : '');
  const T = (k) => (f[k] ? rich(f[k]) : '');
  const authors = parseNames(f.authors);
  const editors = parseNames(f.editors);
  const role = f.edRole || 'ed';
  const loc = locator ? rich(locator) : '';
  const year = yearOf(f.date);
  const pubFacts = (yr = year) => {
    const pub = J(T('publisher'), yr);
    return o.includePlace && f.place ? `${T('place')}: ${pub}` : pub;
  };
  const online = () => [f.doi ? `https://doi.org/${esc(f.doi.replace(/^https?:\/\/doi\.org\//, ''))}` : '', !f.doi && f.url ? esc(f.url) : ''];
  const accessed = () => (f.accessed ? `accessed ${D('accessed')}` : '');
  const short = kind === 'short';

  switch (src.type) {
    case 'book': {
      const lead = authors.length ? namesNote(authors) : editors.length ? `${namesNote(editors)}, ${roleShort(role, editors.length)}` : '';
      if (short) return J(authors.length ? namesShort(authors) : namesShort(editors), it(shortOf(f)), loc);
      return J(lead, it(f.title),
        authors.length && editors.length ? `${roleShort(role, 1)} ${namesAll(editors)}` : '',
        f.edition ? `${rich(f.edition)}${/ed\.?$/i.test(f.edition) ? '' : ' ed.'}` : '',
        f.volume ? `vol. ${T('volume')}` : '',
        pubFacts() ? `(${pubFacts()})` : '',
        loc, T('extra'), online(), accessed());
    }
    case 'chapter': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), `in ${it(f.container)}`,
        editors.length ? `${roleShort(role, 1)} ${namesAll(editors)}` : '',
        pubFacts() ? `(${pubFacts()})` : '', loc || T('pages'), T('extra'), online());
    }
    case 'journal': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      let tail = it(f.container);
      if (f.volume) tail += ` ${T('volume')}`;
      if (f.issue) tail += `${f.volume ? ',' : ''} no. ${T('issue')}`;
      if (f.date) tail += ` (${D('date')})`;
      const pg = loc || T('pages');
      if (pg) tail += `: ${pg}`;
      return J(namesNote(authors), q(f.title), tail, T('extra'), online(), f.doi ? '' : accessed());
    }
    case 'newspaper': {
      if (short) {
        return f.title ? J(namesShort(authors), q(shortOf(f)), loc) : J(it(f.container), D('date'), loc);
      }
      return J(namesNote(authors), q(f.title), it(f.container) + (f.place ? ` (${T('place')})` : ''), D('date'), loc, T('extra'), online(), accessed());
    }
    case 'website': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), T('container'), T('publisher'),
        f.modified ? `last modified ${D('modified')}` : D('date'), accessed(), loc, online());
    }
    case 'reference': {
      if (!authors.length) {
        if (short) return J(it(f.container), `s.v. ${q(f.title)}`);
        return J(it(f.container), f.edition ? `${rich(f.edition)} ed.` : '', `s.v. ${q(f.title)}`,
          f.modified ? `last modified ${D('modified')}` : '', accessed(), online());
      }
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), `in ${it(f.container)}`,
        editors.length ? `${roleShort(role, 1)} ${namesAll(editors)}` : '',
        pubFacts() ? `(${pubFacts()})` : '', loc, online(), accessed());
    }
    case 'thesis': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), `(${J(T('degree'), T('university'), year)})`, loc, online());
    }
    case 'archival': {
      if (short) return J(rich(shortOf(f)), D('date'), loc);
      return J(T('description'), D('date'), T('reference'), loc, T('collection'), T('repository'), T('repositoryPlace'), T('extra'), online(), accessed());
    }
    case 'vital': {
      if (short) {
        // a short title that already names the people or the year stands alone
        const st = f.shortTitle || '';
        const self = st && (/\b\d{4}\b/.test(st) || String(f.persons || '').split(/[\s,&]+/).some((w) => w.length > 3 && st.includes(w)));
        return self ? J(rich(st), loc) : J(rich(st || f.recordType), T('persons'), year, loc);
      }
      return J(T('jurisdiction'), T('recordType'), T('persons'), D('date'), T('district'), esc(groReference(f)), T('reference'), loc, T('extra'), online(), accessed());
    }
    case 'census': {
      if (short) return f.shortTitle ? J(rich(f.shortTitle), loc) : J(T('jurisdiction'), year, T('reference'), loc);
      return J(T('jurisdiction'), D('date'), T('district'), T('persons'), T('reference'), loc, T('repository'), T('repositoryPlace'), T('extra'), online(), accessed());
    }
    case 'parish': {
      if (short) return f.shortTitle ? J(rich(f.shortTitle), T('persons'), year, loc) : J(T('parish'), T('recordType'), T('persons'), year, loc);
      return J(T('parish'), T('recordType'), T('persons'), D('date'), T('reference'), loc, T('repository'), T('extra'), online(), accessed());
    }
    case 'passenger': {
      const ship = it(f.ship) + (f.master ? ` (master ${T('master')})` : '');
      if (short) return f.shortTitle ? J(rich(f.shortTitle), loc) : J(it(f.ship), T('recordType'), year, loc);
      return J(ship, T('recordType'), T('route'), D('date'), T('reference'), loc, T('collection'), T('repository'), T('repositoryPlace'), T('extra'), online(), accessed());
    }
    case 'probate': {
      if (short) return f.shortTitle ? J(rich(f.shortTitle), loc) : J(T('persons'), T('recordType'), year, loc);
      return J(T('persons'), T('recordType'), D('date'), T('district'), T('reference'), loc, T('repository'), T('repositoryPlace'), T('extra'));
    }
    case 'letter': {
      const who = f.recipient ? `${namesNote(authors)} to ${T('recipient')}` : namesNote(authors);
      if (short) return J(f.recipient ? `${namesShort(authors)} to ${T('recipient')}` : namesShort(authors), D('date'), loc);
      return J(who, T('description'), D('date'), T('place'), loc, T('collection'), T('repository'), T('held'), T('extra'));
    }
    case 'interview': {
      if (short) return J(namesShort(authors), 'interview', D('date'));
      return J(namesNote(authors), f.interviewer ? `interview by ${T('interviewer')}` : 'interview', D('date'), T('place'), T('medium'), T('held'));
    }
    case 'image': {
      if (short) return J(namesShort(authors), it(shortOf(f)), loc);
      return J(namesNote(authors), it(f.title), T('medium'), D('date'), T('reference'), loc, T('collection'), T('repository'), T('repositoryPlace'), online(), accessed());
    }
    default: { // other: typed by hand
      const typed = short && f.shortNote ? f.shortNote : f.fullNote;
      return J(rich(String(typed || '').replace(/[.\s]+$/, '')), loc);
    }
  }
}

// Bibliography entry (HTML) or null if Chicago leaves this kind of source out.
export function bibEntry(src, opts = {}) {
  const o = { ...DEFAULT_CITE_SETTINGS, ...opts };
  const f = src.fields || {};
  const D = (k) => (f[k] ? formatDate(f[k], o.dateStyle) : '');
  const T = (k) => (f[k] ? rich(f[k]) : '');
  const authors = parseNames(f.authors);
  const editors = parseNames(f.editors);
  const role = f.edRole || 'ed';
  const year = yearOf(f.date);
  const pubLine = () => {
    const pub = J(T('publisher'), year);
    return o.includePlace && f.place ? `${T('place')}: ${pub}` : pub;
  };
  const online = () => (f.doi ? `https://doi.org/${esc(f.doi.replace(/^https?:\/\/doi\.org\//, ''))}` : f.url ? esc(f.url) : '');

  switch (src.type) {
    case 'book':
      return S(authors.length ? namesBib(authors) : editors.length ? `${namesBib(editors)}, ${roleShort(role, editors.length)}` : '',
        it(f.title),
        authors.length && editors.length ? `${cap(roleLong(role))} ${namesAll(editors)}` : '',
        f.edition ? `${rich(f.edition)}${/ed\.?$/i.test(f.edition) ? '' : ' ed'}` : '',
        f.volume ? `Vol. ${T('volume')}` : '', pubLine(), online());
    case 'chapter':
      return S(namesBib(authors), q(f.title),
        J(`In ${it(f.container)}`, editors.length ? `${roleLong(role)} ${namesAll(editors)}` : '', T('pages')),
        pubLine(), online());
    case 'journal': {
      let tail = it(f.container);
      if (f.volume) tail += ` ${T('volume')}`;
      if (f.issue) tail += `${f.volume ? ',' : ''} no. ${T('issue')}`;
      if (f.date) tail += ` (${D('date')})`;
      if (f.pages) tail += `: ${T('pages')}`;
      return S(namesBib(authors), q(f.title), tail, online());
    }
    case 'newspaper':
      if (!o.bibNewspapers) return null;
      return authors.length ? S(namesBib(authors), q(f.title), J(it(f.container) + (f.place ? ` (${T('place')})` : ''), D('date')), online())
        : S(it(f.container) + (f.place ? ` (${T('place')})` : ''));
    case 'website':
      return S(namesBib(authors), q(f.title), J(T('container'), T('publisher')),
        f.modified ? `Last modified ${D('modified')}` : D('date'), f.accessed ? `Accessed ${D('accessed')}` : '', online());
    case 'reference':
      if (!authors.length && !o.bibReference) return null;
      if (!authors.length) return S(it(f.container), pubLine(), online());
      return S(namesBib(authors), q(f.title), J(`In ${it(f.container)}`, editors.length ? `${roleLong(role)} ${namesAll(editors)}` : ''), pubLine(), online());
    case 'thesis':
      return S(namesBib(authors), q(f.title), J(T('degree'), T('university'), year), online());
    case 'archival':
      return f.collection ? S(T('collection'), J(T('repository'), T('repositoryPlace'))) : S(J(T('repository'), T('repositoryPlace')), T('reference'));
    case 'vital':
      return S(T('jurisdiction'), cap(rich(f.recordType || '')));
    case 'census':
      return S(J(T('jurisdiction'), year), J(T('repository'), T('repositoryPlace')));
    case 'parish':
      return S(T('parish'), cap(rich(f.recordType || '')), T('repository'));
    case 'passenger':
      return f.repository ? S(J(T('repository'), T('repositoryPlace')), f.collection ? T('collection') : J(it(f.ship), T('recordType'), year))
        : S(J(it(f.ship), T('recordType'), year));
    case 'probate':
      return f.repository ? S(J(T('repository'), T('repositoryPlace')), cap(rich(f.recordType || ''))) : S(T('persons'), cap(rich(f.recordType || '')), year);
    case 'letter':
      if (f.collection || f.repository) return S(T('collection'), J(T('repository'), T('repositoryPlace')));
      return S(namesBib(authors), J(f.recipient ? `${T('description') || 'Letter'} to ${T('recipient')}` : T('description'), D('date')), cap(rich(f.held || '')));
    case 'interview':
      return S(namesBib(authors), f.interviewer ? `Interview by ${T('interviewer')}` : 'Interview', J(T('place'), D('date')), cap(rich(f.held || '')));
    case 'image':
      return S(namesBib(authors), it(f.title), J(T('medium'), D('date')), J(T('collection'), T('repository'), T('repositoryPlace')), online());
    default:
      return f.bibliography ? end(rich(f.bibliography)) : null;
  }
}

// A one-line label for lists and pickers.
export function sourceLabel(src) {
  const f = src.fields || {};
  const t = TYPE[src.type];
  const a = parseNames(f.authors);
  const main = f.title || f.description || f.recordType || f.ship || f.container || String(f.fullNote || '').slice(0, 80) || 'Untitled source';
  const who = a.length ? namesShort(a) : f.jurisdiction || f.parish || f.repository || f.container || '';
  const yr = yearOf(f.date);
  const lab = [who, String(main).replace(/\*/g, ''), yr].filter(Boolean).join(' · ');
  return { text: lab, type: t ? t.label : src.type };
}

// Sort key for the bibliography: ignore a leading "The"/"A", quotes and italics.
export function bibSortKey(html) {
  return String(html).replace(/<[^>]+>/g, '').replace(/^[“"‘']+/, '').replace(/^(The|A|An)\s+/i, '').toLowerCase();
}

// Chicago title case (CMOS 18 "title case"): capitalise major words; lower-case articles,
// prepositions, coordinating conjunctions, "to" and "as" unless first, last or after a colon.
const LOWER = new Set(['a', 'an', 'the', 'and', 'but', 'for', 'or', 'nor', 'so', 'yet', 'as', 'to', 'at', 'by', 'in', 'of', 'off', 'on', 'per', 'up', 'via', 'from', 'into', 'onto', 'upon', 'with', 'within', 'without', 'over', 'under', 'between', 'among', 'about', 'after', 'before', 'during', 'through', 'toward', 'towards', 'against', 'like', 'near', 'than', 'unto', 'versus', 'vs']);
export function titleCase(s) {
  const words = String(s ?? '').split(/(\s+)/);
  const idx = words.map((w, i) => (/\S/.test(w) ? i : -1)).filter((i) => i >= 0);
  const first = idx[0], last = idx[idx.length - 1];
  let afterColon = false;
  return words.map((w, i) => {
    if (!/\S/.test(w)) return w;
    const core = w.replace(/^[^A-Za-z\u00C0-\u024F]+|[^A-Za-z\u00C0-\u024F]+$/g, '');
    const lower = core.toLowerCase();
    let out = w;
    const keep = /[A-Z].*[A-Z]|^[A-Z]{2,}$|[a-z][A-Z]/.test(core); // McCarron, HMS, iPhone
    if (!keep) {
      const cap = i === first || i === last || afterColon || !LOWER.has(lower);
      out = cap ? w.replace(core, core.charAt(0).toUpperCase() + core.slice(1)) : w.replace(core, lower);
      out = out.replace(/-([a-z])/g, (m, c) => '-' + c.toUpperCase());
    }
    afterColon = /[:?!—]$/.test(w);
    return out;
  }).join('');
}
export function looksSentenceCase(s) {
  const words = String(s ?? '').split(/\s+/).slice(1).filter((w) => /^[a-z]{4,}/.test(w) && !LOWER.has(w.replace(/[^a-z]/g, '')));
  return words.length >= 2;
}
