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
//  - Unsigned reference works are left out of the bibliography by default (bibReference).
//  - v0.7.0: books, articles, websites and newspapers follow the University of Queensland Library's
//    "Chicago 18th edition notes and bibliography", worded as ReTrail words them: a book from before
//    1900 gives its place, not its publisher; "n.d." for an undated one; a magazine is known by its
//    date; a web page with no author is listed by its title; each newspaper article has an entry.
//  - Dates follow the chosen style: "23 June 1869" (default) or "June 23, 1869".

import { TYPE, hasWording } from './types.js';
import { groReference } from './tidy.js';

export const DEFAULT_CITE_SETTINGS = {
  dateStyle: 'dmy',
  includePlace: false,
  bibNews: true,         // each newspaper article in the bibliography (until v0.7.0: bibNewspapers, off)
  bibReference: false,
  bibGroups: false,
  accessDates: 'needed', // 'needed': only when a source has no date (CMOS 13.15); 'always'
  recordShort: 'auto',   // 'auto': short notes for records built the same way every time; 'own': use typed short titles
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Typographer's quotes, apostrophes and Chicago ellipses (CMOS 6.9, 12.59).
export function typo(s) {
  return String(s ?? '')
    .replace(/(^|[\s(\[{—–-])"/g, '$1“').replace(/"/g, '”')
    .replace(/(^|[\s(\[{—–-])'/g, '$1‘').replace(/'/g, '’')
    .replace(/(\S)\s+-{1,2}\s+(?=\S)/g, '$1—')
    .replace(/\s*(?:\.\s?\.\s?\.|…)\s*/g, (m, off, str) => (off + m.length >= str.length ? '\u00a0.\u00a0.\u00a0.' : ' .\u00a0.\u00a0. '));
}
// *word* in a field = italics (e.g. a ship's name inside an article title)
export function rich(s) { return esc(typo(String(s ?? '').replace(/\*\s*\*/g, '').replace(/\s+([,.;:])(?=\s|$)/g, '$1').trim().replace(/\s*[,;:]+$/, ''))).replace(/\*([^*]+)\*/g, '<em>$1</em>'); }
// Italic title. A ship's name or other italic term inside stays italic (CMOS 18, 8.175).
function it(s) {
  if (!String(s ?? '').trim()) return '';
  return `<em>${rich(s).replace(/<\/?em>/g, '')}</em>`;
}
const plainEnd = (s) => String(s).replace(/(<\/?em>)+$/g, '');
// Quoted title; quotation marks inside it become single (CMOS 6.11).
function q(s) {
  if (!String(s ?? '').trim()) return '';
  return `“${rich(s).replace(/“/g, '‘').replace(/”/g, '’')}”`;
}

// Page numbers and other locators: en dash in ranges, Chicago's abbreviated second number
// (CMOS 9.64), and no "p."/"pp." before page numbers in published works (CMOS 14.53).
export function abbrevRange(a, b) {
  const A = +a; const B = +b;
  if (!(B > A) || /^0/.test(a) || /^0/.test(b)) return `${a}–${b}`;
  if (A < 100 || A % 100 === 0) return `${a}–${b}`;
  const sa = String(A).padStart(String(B).length, '0'); const sb = String(B);
  let k = sb.length;
  while (k > 1 && sa.slice(0, sb.length - (k - 1)) === sb.slice(0, sb.length - (k - 1))) k--;
  if (A % 100 >= 10) k = Math.max(k, 2);
  let tail = sb.slice(sb.length - k);
  if (A % 100 < 10) tail = tail.replace(/^0+(?=\d)/, '');
  if (tail.length < sb.length && +tail % 100 === 0) tail = sb; // 1496–1500, not 1496–500
  return `${a}–${tail}`;
}
export function locatorText(loc, published = true) {
  let s = String(loc ?? '').trim();
  if (!s) return '';
  if (published) s = s.replace(/^pp?\.\s*(?=\d)/i, '');
  s = s.replace(/\b(\d+)\s*[-–—]\s*(\d+)\b/g, (m, a, b) => abbrevRange(a, b));
  return s;
}

// Join with commas, respecting Chicago punctuation around quotes, ?/! and parentheses.
export function J(...parts) {
  const ps = parts.flat().filter((x) => x != null && String(x).trim() !== '').map((x) => String(x).trim());
  let out = '';
  for (const p of ps) {
    if (!out) { out = p; continue; }
    if (p.startsWith('(')) { out += ' ' + p; continue; }
    if (/’”$/.test(out)) {
      out = /[,?!;:.]’”$/.test(out) ? `${out} ${p}` : `${out.replace(/’”$/, ',’”')} ${p}`; // “‘Title,’”
    } else if (/”$/.test(out)) {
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
  s = String(s ?? '').replace(/(?:\s|&nbsp;|\u00a0|<br\s*\/?>)+$/g, '').trim();
  if (!s) return '';
  const bare = String(s).replace(/<[^>]+>/g, '').replace(/(?:\s|&nbsp;|\u00a0)+$/g, '');
  if (/\bn\.d\.\)$/.test(bare)) return s + '.'; // (Devon Books, n.d.).
  if (/[.?!][’”)\]]*$/.test(bare) && !/\([^)]*$/.test(bare)) return s;
  if (/’”$/.test(s)) return s.replace(/’”$/, '.’”');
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
      if (i > 0) {
        // "Hetherington, Richard, R.N.": what follows the given names goes after the surname in a note
        const [given, ...tail] = l.slice(i + 1).split(',').map((x) => x.trim()).filter(Boolean);
        return { family: l.slice(0, i).trim(), given: given || '', ...(tail.length ? { tail: tail.join(', ') } : {}) };
      }
      return { literal: l };
    });
}
const withTail = (n) => (n.tail ? `${/^(jr|sr|jnr|snr|ii|iii|iv)\.?$/i.test(n.tail) ? ' ' : ', '}${n.tail}` : '');
const nNote = (n) => esc(typo(n.literal ?? `${n.given} ${n.family}`.trim() + withTail(n)));
const nInv = (n) => esc(typo(n.literal ?? (n.given ? `${n.family}, ${n.given}` : n.family) + (n.tail ? `, ${n.tail}` : '')));
// "et al." typed as the last name: there are more people than are listed.
const isMore = (n) => /^et al\.?$/i.test(n.literal || '');
const andMore = (list) => list.length > 1 && isMore(list[list.length - 1]);
const nFam = (n) => esc(typo(n.literal ?? n.family));

export function namesNote(list) {
  if (!list.length) return '';
  if (list.length === 1) return nNote(list[0]);
  if (list.length === 2 && !andMore(list)) return `${nNote(list[0])} and ${nNote(list[1])}`;
  return `${nNote(list[0])} et al.`;
}
export function namesShort(list) {
  if (!list.length) return '';
  if (list.length === 1) return nFam(list[0]);
  if (list.length === 2 && !andMore(list)) return `${nFam(list[0])} and ${nFam(list[1])}`;
  return `${nFam(list[0])} et al.`;
}
export function namesBib(list) {
  if (!list.length) return '';
  if (list.length === 1) return nInv(list[0]);
  if (andMore(list) && list.length <= 7) return `${[nInv(list[0]), ...list.slice(1, -1).map(nNote)].join(', ')}, et al.`;
  // A name that isn't turned round (an organisation) takes no comma before "and".
  if (list.length === 2) return `${nInv(list[0])}${list[0].literal ? '' : ','} and ${nNote(list[1])}`;
  if (list.length <= 6) return `${nInv(list[0])}, ${list.slice(1, -1).map(nNote).join(', ')}, and ${nNote(list[list.length - 1])}`;
  return `${nInv(list[0])}, ${nNote(list[1])}, ${nNote(list[2])}, et al.`;
}
// all names written out (for "ed. A and B" style)
function namesAll(list) {
  if (andMore(list)) return `${list.slice(0, -1).map(nNote).join(', ')} et al.`;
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
const SMALL = new Set(['a', 'an', 'the', 'of', 'and', 'or', 'in', 'on', 'for', 'to', 'at', 'by', 'with', 'from', 'as', 'into', 'upon', 'like', 'its', 'his', 'her', 'their']);
// Short title (CMOS 13.32): the key words of the main title, no more than four, without an
// initial article, and never cut in the middle of a phrase. "Livy and the Pax Deum" -> "Livy";
// "King Lear and Its Folktale Analogues" -> "King Lear"; "A Curious Mind: The Secret…" -> "Curious Mind".
export function autoShortTitle(title) {
  let t = String(title ?? '').trim().replace(/\*([^*]+)\*/g, '$1');
  // A title that opens with a quotation keeps all of it: "That's What Being a Woman Is For": Opposition to …
  // -> That's What Being a Woman Is For (the guide's own example).
  const quoted = /^(?:["“]([^"”]+)["”]|['‘](.+?)['’](?=\s*:|$))\s*(?::|$)/.exec(t);
  if (quoted) return (quoted[1] || quoted[2]).trim().replace(/[:,;.]$/, '');
  t = t.split(/(?<=[:?!])\s|\s[—–-]{1,2}\s|—|,\s/)[0].replace(/[:?!]$/, '');
  t = t.replace(/^(A|An|The)\s+/i, '');
  const words = t.split(/\s+/).filter(Boolean);
  const bare = (w) => w.toLowerCase().replace(/[^a-z']/g, '');
  let out;
  if (words.length <= 4) out = words;
  else {
    // the longest run of up to four words that ends where a small word (and, of, the …) follows
    let best = 1;
    for (let n = 1; n <= 4; n++) if (!SMALL.has(bare(words[n - 1])) && SMALL.has(bare(words[n] || ''))) best = n;
    out = words.slice(0, best);
  }
  let res = out.join(' ').replace(/[,;.]$/, '');
  // keep quotation marks balanced
  const open = (res.match(/[‘“"']/g) || []).length; const close = (res.match(/[’”]/g) || []).length;
  if (/^[‘'"“]/.test(res) && open > close) res += /^[“"]/.test(res) ? '”' : '’';
  return res;
}
const PUBLISHED = new Set(['book', 'chapter', 'journal', 'newspaper', 'website', 'reference', 'thesis']);
const ORD = (n) => { const v = n % 100; return n + (v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')); };
// "2" or "2nd" or "Second edition" -> "2nd ed."; "rev." stays as typed
function editionText(e) {
  const t = String(e ?? '').trim();
  if (!t) return '';
  const words = { second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
  let m = /^(\d+)(?:st|nd|rd|th)?(?:\s*(?:ed\.?|edition))?$/i.exec(t);
  if (m) return `${ORD(+m[1])} ed.`;
  m = /^(second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?:\s+(?:ed\.?|edition))?$/i.exec(t);
  if (m) return `${ORD(words[m[1].toLowerCase()])} ed.`;
  return rich(t.replace(/\s*edition$/i, ' ed.').replace(/\bed$/, 'ed.')) + (/ed\.$|edition$/i.test(t.replace(/\s*edition$/i, ' ed.')) ? '' : ' ed.');
}
// Short form of a record, built the same way for every record (CMOS 13.32: short forms must be consistent).
function recordKind(f, type) {
  const rt = String(f.recordType || '').toLowerCase();
  const ev = /birth/.test(rt) ? 'Birth' : /baptism|christening/.test(rt) ? 'Baptism' : /marriage|banns/.test(rt) ? 'Marriage' : /burial|interment/.test(rt) ? 'Burial' : /death/.test(rt) ? 'Death' : '';
  if (type === 'vital' && ev) {
    if (/marine/.test(rt)) return `Marine register of ${ev.toLowerCase()}s`;
    if (/index/.test(rt)) return `${ev} index`;
    if (/certificate|certified|copy/.test(rt)) return `${ev} certificate`;
    if (/register|entry/.test(rt)) return `${ev} register entry`;
    return `${ev} record`;
  }
  if (type === 'parish' && ev) return `${ev} register entry`;
  return cap(rt) || '';
}
// A typed short title is used as given, less an initial article (CMOS 13.32).
function shortOf(f) { return f.shortTitle && f.shortTitle.trim() ? f.shortTitle.trim().replace(/^(A|An|The)\s+(?=\S)/, '') : autoShortTitle(f.title || f.description || ''); }
// Generic words that open a field are lower case inside a note: "digital copy held by …",
// "personal collection of …", "at sea" (CMOS 8.1: common nouns are not capitalised).
const GENERIC = /^(Personal|Private|Digital|Copy|Copies|Held|Letter|Unpublished|Original|Photocopy|Typescript|Manuscript|Transcript|Transcription|Image|Images|At|In|On|Entry|Folio|Page|Certified|Extract|Abstract|Microfilm|Scan|Scanned|Family)\b/;
const mid = (html) => String(html || '').replace(/^(Personal|Private|Family) Collection\b/, (w) => w.toLowerCase()).replace(GENERIC, (w) => w.toLowerCase());
// "n.d.": the book or page has no date of its own.
const isND = (s) => /^n\.?\s*d\.?$/i.test(String(s ?? '').trim());
// Publisher and year. Before 1900 the place stands in for the publisher (CMOS 14.31); with no publisher, so does it later on.
function imprint(f, o, T) {
  const year = yearOf(f.date) || (isND(f.date) ? 'n.d.' : '');
  if (+year && +year < 1900 && f.place) return J(T('place'), year);
  if (!f.publisher) return J(T('place'), year);
  const pub = J(T('publisher'), year);
  return o.includePlace && f.place ? `${T('place')}: ${pub}` : pub;
}
// A journal has a volume: 60, no. 4 (2014). A magazine doesn't, and is known by its date: February 2002.
function journalIssue(f, o, T) {
  const year = yearOf(f.date) || (isND(f.date) ? 'n.d.' : rich(f.date || ''));
  if (!f.volume && !f.issue) return J(it(f.container), isND(f.date) ? 'n.d.' : f.date ? formatDate(f.date, o.dateStyle) : '');
  return `${it(f.container)}${f.volume ? ` ${T('volume')}` : ''}${f.issue ? `, no. ${T('issue')}` : ''}${year ? ` (${year})` : ''}`;
}
// A newspaper's page is printed "p. 7", or "pp. 7–8".
const PAGEY = /^(?:pp?\.?\s*)?\d/i;
function newsPage(s) {
  const t = String(s ?? '').trim();
  if (!PAGEY.test(t)) return rich(locatorText(t, false));
  const bare = locatorText(t.replace(/^pp?\.?\s*/i, ''), true);
  return rich(`${/^\d+[–,]\s?\d/.test(bare) ? 'pp.' : 'p.'} ${bare}`);
}
export const isLetterToEditor = (src) => src.type === 'newspaper' && (src.fields || {}).newsKind === 'letter';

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
  const loc = locator ? rich(locatorText(locator, PUBLISHED.has(src.type))) : '';
  const pages = f.pages ? rich(locatorText(f.pages, true)) : '';
  const year = yearOf(f.date);
  const pubFacts = () => imprint(f, o, T);
  // The web address, or the database's name when there is no address.
  const online = () => (f.doi ? `https://doi.org/${esc(f.doi.replace(/^https?:\/\/doi\.org\//, ''))}` : f.url ? esc(f.url) : T('database'));
  const undated = !f.modified && (!f.date || isND(f.date));
  // Access dates only for sources with no date of their own (CMOS 13.15), unless set to always.
  const accessed = () => (f.accessed && (o.accessDates === 'always' || undated) ? `accessed ${D('accessed')}` : '');
  const autoShort = o.recordShort !== 'own';
  const short = kind === 'short';
  if (hasWording(src)) return J(rich(String((short && f.shortNote) || f.fullNote).replace(/[.\s]+$/, '')), loc);

  switch (src.type) {
    case 'book': {
      const lead = authors.length ? namesNote(authors) : editors.length ? `${namesNote(editors)}, ${roleShort(role, editors.length)}` : '';
      if (short) return J(authors.length ? namesShort(authors) : namesShort(editors), it(shortOf(f)), loc);
      return J(lead, it(f.title),
        authors.length && editors.length ? `${roleShort(role, 1)} ${namesNote(editors)}` : '',
        editionText(f.edition),
        f.volume ? `vol. ${T('volume')}` : '',
        pubFacts() ? `(${pubFacts()})` : '',
        loc, T('extra'), accessed(), online());
    }
    case 'chapter': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), `in ${it(f.container)}`,
        editors.length ? `${roleShort(role, 1)} ${namesNote(editors)}` : '',
        pubFacts() ? `(${pubFacts()})` : '', loc, T('extra'), accessed(), online());
    }
    case 'journal': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      let tail = journalIssue(f, o, T);
      if (loc) tail += f.volume || f.issue ? `: ${loc}` : `, ${loc}`;
      return J(namesNote(authors), q(f.title), tail, T('extra'), f.doi ? '' : accessed(), online());
    }
    case 'newspaper': {
      const letter = f.newsKind === 'letter';
      const what = letter ? (authors.length ? 'letter to the editor' : 'Letter to the editor') : '';
      const when = f.date ? (isND(f.date) ? 'n.d.' : D('date')) : '';
      const page = locator ? newsPage(locator) : '';
      if (short) return J(namesShort(authors), letter ? what : q(f.title ? shortOf(f) : ''), it(f.container), when, page);
      // The page typed in a note takes the place of the one kept with the source.
      const kept = f.extra && !(page && PAGEY.test(f.extra)) ? newsPage(f.extra) : '';
      return J(namesNote(authors), letter ? what : q(f.title), it(f.container) + (f.place ? ` (${T('place')})` : ''), when, page, kept,
        T('database'), f.accessed ? `accessed ${D('accessed')}` : '', f.url ? esc(f.url) : '');
    }
    case 'website': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), T('container'), T('publisher'),
        f.modified ? `last modified ${D('modified')}` : isND(f.date) ? '' : D('date'), accessed(), loc, online());
    }
    case 'reference': {
      if (!authors.length) {
        if (short) return J(it(f.container), `s.v. ${q(f.title)}`);
        return J(it(f.container), editionText(f.edition), `s.v. ${q(f.title)}`,
          f.modified ? `last modified ${D('modified')}` : '', accessed(), online());
      }
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), `in ${it(f.container)}`,
        editors.length ? `${roleShort(role, 1)} ${namesAll(editors)}` : '',
        pubFacts() ? `(${pubFacts()})` : '', loc, accessed(), online());
    }
    case 'thesis': {
      if (short) return J(namesShort(authors), q(shortOf(f)), loc);
      return J(namesNote(authors), q(f.title), `(${J(T('degree'), T('university'), year)})`, loc, online());
    }
    case 'archival': {
      if (short) return J(rich(shortOf(f)), D('date'), loc);
      return J(T('description'), D('date'), mid(T('reference')), loc, mid(T('collection')), mid(T('repository')), T('repositoryPlace'), mid(T('extra')), accessed(), online());
    }
    case 'vital': {
      if (short && autoShort) return J(recordKind(f, 'vital') || rich(f.shortTitle || ''), T('persons'), year || T('groYear'), loc);
      if (short) {
        // a short title that already names the people or the year stands alone
        const st = f.shortTitle || '';
        const self = st && (/\b\d{4}\b/.test(st) || String(f.persons || '').split(/[\s,&]+/).some((w) => w.length > 3 && st.includes(w)));
        return self ? J(rich(st), loc) : J(rich(st || f.recordType), T('persons'), year, loc);
      }
      return J(T('jurisdiction'), mid(T('recordType')), T('persons'), D('date'), mid(T('district')), esc(groReference(f)), mid(T('reference')), loc, mid(T('extra')), accessed(), online());
    }
    case 'census': {
      if (short && autoShort) return J(`${year ? year + ' ' : ''}census`.replace(/^census$/, 'Census'), T('district'), T('persons'), loc);
      if (short) return f.shortTitle ? J(rich(f.shortTitle), loc) : J(T('jurisdiction'), year, T('reference'), loc);
      // "1851 census of England, East Stonehouse, Devon, Bell Stewart household, HO 107/1880 …"
      const jur = String(f.jurisdiction || '').trim();
      const head = /census/i.test(jur) ? (year && !jur.includes(year) ? `${year} ${rich(jur.charAt(0).toLowerCase() + jur.slice(1))}` : rich(jur))
        : year ? `${year} census${jur ? ` of ${T('jurisdiction')}` : ''}` : J(T('jurisdiction'), 'census');
      return J(head, mid(T('district')), T('persons'), mid(T('reference')), loc, mid(T('repository')), T('repositoryPlace'), mid(T('extra')), accessed(), online());
    }
    case 'parish': {
      if (short && autoShort) return J(recordKind(f, 'parish') || rich(f.shortTitle || ''), T('persons'), year, loc);
      if (short) return f.shortTitle ? J(rich(f.shortTitle), T('persons'), year, loc) : J(T('parish'), T('recordType'), T('persons'), year, loc);
      return J(T('parish'), mid(T('recordType')), T('persons'), D('date'), mid(T('reference')), loc, mid(T('repository')), mid(T('extra')), accessed(), online());
    }
    case 'passenger': {
      const ship = it(f.ship) + (f.master ? ` (master ${T('master')})` : '');
      if (short && autoShort) return J(it(f.ship), T('recordType'), year, loc);
      if (short) return f.shortTitle ? J(rich(f.shortTitle), loc) : J(it(f.ship), T('recordType'), year, loc);
      return J(ship, T('recordType'), T('route'), D('date'), T('reference'), loc, T('collection'), T('repository'), T('repositoryPlace'), T('extra'), accessed(), online());
    }
    case 'probate': {
      if (short && autoShort) return J(T('persons'), T('recordType'), year, loc);
      if (short) return f.shortTitle ? J(rich(f.shortTitle), loc) : J(T('persons'), T('recordType'), year, loc);
      return J(T('persons'), mid(T('recordType')), D('date'), mid(T('district')), mid(T('reference')), loc, mid(T('repository')), T('repositoryPlace'), mid(T('extra')));
    }
    case 'letter': {
      const who = f.recipient ? `${namesNote(authors)} to ${T('recipient')}` : namesNote(authors);
      const recShort = rich(String(f.recipient || '').trim().split(/\s+/).pop());
      if (short) return J(f.recipient ? `${namesShort(authors)} to ${recShort}` : namesShort(authors), D('date'), loc);
      return J(who, mid(T('description')), D('date'), T('place'), loc, mid(T('collection')), mid(T('repository')), mid(T('held')), mid(T('extra')));
    }
    case 'interview': {
      if (short) return J(namesShort(authors), 'interview', D('date'));
      return J(namesNote(authors), f.interviewer ? `interview by ${T('interviewer')}` : 'interview', D('date'), T('place'), T('medium'), T('held'));
    }
    case 'image': {
      if (short) return J(namesShort(authors), it(shortOf(f)), loc);
      return J(namesNote(authors), it(f.title), T('medium'), D('date'), T('reference'), loc, T('collection'), T('repository'), T('repositoryPlace'), accessed(), online());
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
  const pubLine = () => imprint(f, o, T);
  const online = () => (f.doi ? `https://doi.org/${esc(f.doi.replace(/^https?:\/\/doi\.org\//, ''))}` : f.url ? esc(f.url) : T('database'));
  const undated = !f.modified && (!f.date || isND(f.date));
  if (hasWording(src) && f.bibliography) return end(rich(f.bibliography));
  const viewed = () => (f.accessed && !f.doi && (o.accessDates === 'always' || undated) ? `Accessed ${D('accessed')}` : '');

  switch (src.type) {
    case 'book':
      return S(authors.length ? namesBib(authors) : editors.length ? `${namesBib(editors)}, ${roleShort(role, editors.length)}` : '',
        it(f.title),
        authors.length && editors.length ? `${cap(roleLong(role))} ${namesAll(editors)}` : '',
        editionText(f.edition),
        f.volume ? `Vol. ${T('volume')}` : '', pubLine(), viewed(), online());
    case 'chapter':
      return S(namesBib(authors), q(f.title),
        J(`In ${it(f.container)}`, editors.length ? `${roleLong(role)} ${namesAll(editors)}` : ''),
        pubLine(), viewed(), online());
    case 'journal': {
      let tail = journalIssue(f, o, T);
      if (f.pages && (f.volume || f.issue)) tail += `: ${rich(locatorText(f.pages, true))}`;
      return S(namesBib(authors), q(f.title), tail, viewed(), online());
    }
    case 'newspaper':
      // Each article has its own entry, without its page.
      if (!o.bibNews) return null;
      return S(namesBib(authors), f.newsKind === 'letter' ? 'Letter to the editor' : q(f.title),
        J(it(f.container) + (f.place ? ` (${T('place')})` : ''), f.date ? (isND(f.date) ? 'n.d.' : D('date')) : ''), online());
    case 'website': {
      // With no author, listed by the page's title.
      return S(namesBib(authors), q(f.title), J(T('container'), T('publisher')), f.modified ? `Last modified ${D('modified')}` : isND(f.date) ? '' : D('date'), viewed(), online());
    }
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
      return S(T('jurisdiction'), year ? `${year} census` : 'Census', J(T('repository'), T('repositoryPlace')));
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
  const main = f.title || f.description || f.recordType || f.ship || (src.type === 'census' && f.persons ? 'Census' : '') || f.container || String(f.fullNote || '').slice(0, 80) || 'Untitled source';
  // A record is known by the people in it, not by the office that issued it.
  const who = a.length ? namesShort(a) : ['vital', 'parish', 'census', 'probate'].includes(src.type) && f.persons ? rich(f.persons).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&') : f.jurisdiction || f.parish || f.repository || f.container || '';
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
// CMOS 18 (8.160): articles; the conjunctions and, but, for, or, nor; "to" and "as"; and
// prepositions of four letters or fewer stay lower case. Prepositions of five or more letters
// (About, After, Among, Under …) are capitalised.
const LOWER = new Set(['a', 'an', 'the', 'and', 'but', 'for', 'or', 'nor', 'as', 'to', 'at', 'by', 'in', 'of', 'off', 'on', 'per', 'up', 'via', 'from', 'into', 'onto', 'upon', 'with', 'over', 'like', 'near', 'than', 'unto', 'down', 'past', 'till', 'vs', 'v']);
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
      // hyphenated: later parts capitalised unless they are small words (Run-of-the-Mill, Anti-Intellectual)
      out = out.replace(/-([a-z]+)/g, (m, wd) => '-' + (LOWER.has(wd) ? wd : wd.charAt(0).toUpperCase() + wd.slice(1)));
    }
    afterColon = /[:?!—]$/.test(w);
    return out;
  }).join('');
}
export function looksSentenceCase(s) {
  const words = String(s ?? '').split(/\s+/).slice(1).filter((w) => /^[a-z]{4,}/.test(w) && !LOWER.has(w.replace(/[^a-z]/g, '')));
  return words.length >= 2;
}
