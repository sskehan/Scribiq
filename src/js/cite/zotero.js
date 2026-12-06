// Import from Zotero exports: CSL JSON (best), RIS, or BibTeX.
// In Zotero: select the items › right-click › Export Items… › choose "CSL JSON".

import { titleCase, looksSentenceCase, yearOf } from './chicago.js';

const NOBODY = /^(anon\.?|anonymous|unknown|n\.?\s?a\.?|various|\[?unknown\]?)$/i;
const ROLE_RX = /\s*\((compiler|comp\.?|editor|ed\.?|eds\.?|translator|trans\.?)\)\s*$/i;

// A Zotero name -> "Surname, Given" line, or null for Anon./Unknown. Also reports a role in brackets.
function oneName(n) {
  let text = n.literal != null ? String(n.literal).trim() : n.family ? `${n.family}${n.given ? ', ' + n.given : ''}` : '';
  let role = null;
  const rm = ROLE_RX.exec(text);
  if (rm) { role = /^comp/i.test(rm[1]) ? 'comp' : /^trans/i.test(rm[1]) ? 'trans' : 'ed'; text = text.slice(0, rm.index).trim(); }
  if (!text || NOBODY.test(text)) return { line: null, role };
  return { line: text, role };
}
function nameLines(list) {
  const out = { lines: [], role: null };
  for (const n of list || []) { const r = oneName(n); if (r.line) out.lines.push(r.line); if (r.role) out.role = r.role; }
  return out;
}
const ORDINAL = { first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th' };
function editionOf(s) {
  const m = /\b(\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+ed(?:ition|\.)?/i.exec(String(s || ''));
  return m ? (ORDINAL[m[1].toLowerCase()] || m[1]) : '';
}

// Zotero "Document"/"Manuscript" covers many kinds of record; sort them by genre and title.
function refineType(type, it) {
  if (type !== 'archival') return type;
  const g = `${it.genre || ''} ${it.title || ''}`;
  if (/certified copy of an entry|entry (of|in the) [^,]*(birth|death|marriage)|(birth|death|marriage) (certificate|register|registration)|\bGRO\b|General Register Office|Registry of Births|births, deaths and marriages/i.test(g)) return 'vital';
  if (/\bcensus\b/i.test(g)) return 'census';
  if (/\b(will|probate|testament)\b/i.test(g)) return 'probate';
  if (/\b(baptism|christening|burial|parish register)\b/i.test(g)) return 'parish';
  if (/passenger list|shipping list/i.test(g)) return 'passenger';
  if (/\bletter\b|correspondence/i.test(g)) return 'letter';
  if (/monograph|\bbook\b|printed|published|pamphlet|court report/i.test(it.genre || '')) return 'book';
  return 'archival';
}

const CSL_TYPES = {
  book: 'book', report: 'book', chapter: 'chapter', 'article-journal': 'journal', 'article-magazine': 'journal', article: 'journal',
  'article-newspaper': 'newspaper', webpage: 'website', 'post-weblog': 'website', post: 'website',
  'entry-encyclopedia': 'reference', 'entry-dictionary': 'reference', entry: 'reference', thesis: 'thesis',
  manuscript: 'archival', document: 'archival', letter: 'letter', 'personal_communication': 'letter', interview: 'interview',
  map: 'image', graphic: 'image', figure: 'image',
};

function cslNames(list) {
  return (list || []).map((n) => (n.literal ? n.literal : n.family ? `${n.family}${n.given ? ', ' + n.given : ''}` : '')).filter(Boolean).join('\n');
}
function cslDate(d) {
  if (!d) return '';
  if (d.raw) return d.raw;
  if (d.literal) return d.literal;
  const p = d['date-parts'] && d['date-parts'][0];
  if (!p) return '';
  return p.map((x, i) => (i ? String(x).padStart(2, '0') : String(x))).join('-');
}

function fromCsl(it) {
  const type = refineType(CSL_TYPES[it.type] || 'other', it);
  const f = {};
  const warnings = [];
  const set = (k, v) => { if (v != null && String(v).trim()) f[k] = String(v).trim(); };
  const au = nameLines(it.author);
  const ed = nameLines(it.editor || it['container-author']);
  const date = cslDate(it.issued) || cslDate(it['original-date']);
  const place1 = String(it['publisher-place'] || '').split(',')[0].trim();
  let title = String(it.title || '').trim();
  if (type === 'website' && title.includes(' | ')) title = title.split(' | ')[0].trim();
  const published = ['book', 'chapter', 'journal', 'thesis', 'reference'].includes(type);
  if (published && looksSentenceCase(title)) { title = titleCase(title); warnings.push('title put into title case'); }

  // a person given a role in brackets (e.g. "(compiler)") is an editor/compiler, not the author
  if (au.role && !ed.lines.length) { set('editors', au.lines.join('\n')); f.edRole = au.role; }
  else { set('authors', au.lines.join('\n')); set('editors', ed.lines.join('\n')); if (ed.lines.length) f.edRole = ed.role || 'ed'; }

  switch (type) {
    case 'vital': {
      delete f.authors; delete f.editors; delete f.edRole; // the registrar is not the author
      set('jurisdiction', it.publisher || it.archive);
      const cut = title.toLowerCase().lastIndexOf(' for ');
      if (cut > 0) {
        const rt = title.slice(0, cut).trim();
        set('recordType', rt.charAt(0).toLowerCase() + rt.slice(1));
        set('persons', title.slice(cut + 5).replace(/,\s*\d{4}\s*$/, '').trim());
      } else set('recordType', title);
      set('shortTitle', it['title-short']);
      set('date', date);
      const loc = String(it.archive_location || '');
      set('district', /registration district/i.test(loc) ? loc.replace(/^registration district of\s*/i, '') : (it['publisher-place'] || loc));
      set('reference', it['call-number']);
      set('url', it.URL);
      break;
    }
    case 'letter':
      set('description', title);
      set('date', date);
      set('held', it.archive);
      set('extra', it.archive_location);
      break;
    case 'newspaper':
      set('title', title); set('container', it['container-title']); set('place', place1);
      set('date', date); set('url', it.URL); set('accessed', cslDate(it.accessed));
      if (it.page) set('extra', `p. ${it.page}`);
      break;
    default:
      if (type === 'archival') set('description', title); else set('title', title);
      set('shortTitle', it['title-short'] && looksSentenceCase(it['title-short']) && published ? titleCase(it['title-short']) : it['title-short']);
      set('container', it['container-title']);
      set('publisher', it.publisher);
      set('place', it['publisher-place']);
      { // "Printed by Tertius Dunning (Middletown, Conn.)" -> publisher + place
        const pm = /^(?:printed|published)(?: and published)? by\s+(.+?)\s*\(([^)]+)\)\s*$/i.exec(f.publisher || '');
        if (pm) { f.publisher = pm[1]; if (!f.place) f.place = pm[2]; }
      }
      set('date', date);
      set('accessed', cslDate(it.accessed));
      set('volume', it.volume); set('issue', it.issue); set('pages', it.page);
      set('edition', it.edition || editionOf(it['collection-number']));
      set('url', it.URL); set('doi', it.DOI);
      if (!published && type !== 'website') {
        set('repository', it.archive);
        set('reference', it.archive_location || it['archive-location'] || it['call-number']);
        set('repositoryPlace', it['archive-place']);
        set('collection', it['collection-title']);
      }
      if (type === 'thesis') { set('degree', it.genre); set('university', it.publisher); delete f.publisher; }
      if (type === 'image') set('medium', it.genre || it.medium);
      if (type === 'interview') set('interviewer', nameLines(it.interviewer).lines.join('\n'));
      if (type === 'other') {
        f.fullNote = [au.lines.join('; '), title, it['container-title'], it.publisher, date].filter(Boolean).join(', ');
      }
  }

  if (f.shortTitle) f.shortTitle = f.shortTitle.replace(/[.\s]+$/, '');
  // dates that disagree with the year in the title (e.g. 1946 for an 1846 marriage)
  const ty = /\b(1[5-9]\d\d|20\d\d)\b/.exec(title);
  const dy = yearOf(date);
  if (ty && dy && ty[1] !== dy && Math.abs(+ty[1] - +dy) >= 10) warnings.push(`date ${dy} does not match ${ty[1]} in the title: check it in Zotero`);
  if (!date) warnings.push('no date');
  return { type, fields: f, zotero: it.id || '', warnings };
}

// ---- RIS ----
const RIS_TYPES = { BOOK: 'book', EBOOK: 'book', RPRT: 'book', CHAP: 'chapter', ECHAP: 'chapter', JOUR: 'journal', MGZN: 'journal', NEWS: 'newspaper', ELEC: 'website', WEB: 'website', ENCYC: 'reference', DICT: 'reference', THES: 'thesis', MANSCPT: 'archival', UNPB: 'archival', PCOMM: 'letter', MAP: 'image', ART: 'image' };
function parseRis(text) {
  const items = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9])  -\s?(.*)$/.exec(line);
    if (!m) continue;
    const [, tag, val] = m;
    if (tag === 'TY') { cur = { TY: val.trim() }; continue; }
    if (!cur) continue;
    if (tag === 'ER') { items.push(cur); cur = null; continue; }
    (cur[tag] = cur[tag] || []).push(val.trim());
  }
  return items.map((r) => {
    const type = RIS_TYPES[r.TY] || 'other';
    const g = (...tags) => { for (const t of tags) if (r[t] && r[t][0]) return r[t][0]; return ''; };
    const f = {};
    const set = (k, v) => { if (v) f[k] = v; };
    set('authors', [...(r.AU || []), ...(r.A1 || [])].join('\n'));
    set('editors', [...(r.A2 || []), ...(r.ED || [])].join('\n'));
    const title = g('TI', 'T1');
    if (type === 'archival') set('description', title); else set('title', title);
    set('container', g('T2', 'JO', 'JF', 'BT'));
    set('shortTitle', g('ST'));
    set('publisher', g('PB'));
    set('place', g('CY', 'PP'));
    set('date', g('DA', 'PY', 'Y1').replace(/\/+$/, '').replace(/\//g, '-'));
    set('volume', g('VL')); set('issue', g('IS')); set('edition', g('ET'));
    const sp = g('SP'); const ep = g('EP'); set('pages', sp && ep ? `${sp}–${ep}` : sp);
    set('url', g('UR')); set('doi', g('DO'));
    set('repository', g('AV', 'DP')); set('reference', g('AN', 'CN'));
    if (type === 'thesis') { set('university', f.publisher); delete f.publisher; set('degree', g('M3')); }
    if (type === 'other') f.fullNote = [f.authors, title, f.container, f.publisher, f.date].filter(Boolean).join(', ');
    return { type, fields: f, zotero: g('ID') };
  });
}

// ---- BibTeX ----
const BIB_TYPES = { book: 'book', inbook: 'chapter', incollection: 'chapter', article: 'journal', online: 'website', misc: 'website', phdthesis: 'thesis', mastersthesis: 'thesis', thesis: 'thesis', unpublished: 'archival', manual: 'book', techreport: 'book', report: 'book' };
function unbrace(s) {
  return String(s).replace(/\\textit\{([^}]*)\}/g, '*$1*').replace(/\\emph\{([^}]*)\}/g, '*$1*').replace(/\\&/g, '&').replace(/--/g, '–').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
}
function parseBibtex(text) {
  const items = [];
  const re = /@(\w+)\s*\{\s*([^,]*),/g;
  let m;
  while ((m = re.exec(text))) {
    let i = re.lastIndex; let depth = 1; const start = i;
    while (i < text.length && depth > 0) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++; }
    const body = text.slice(start, i - 1);
    const fields = {};
    const fr = /(\w+)\s*=\s*(\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g;
    let fm;
    while ((fm = fr.exec(body))) fields[fm[1].toLowerCase()] = unbrace(fm[3] ?? fm[4] ?? fm[5] ?? '');
    items.push({ kind: m[1].toLowerCase(), key: m[2], fields });
    re.lastIndex = i;
  }
  return items.map(({ kind, key, fields: b }) => {
    const type = BIB_TYPES[kind] || 'other';
    const f = {};
    const set = (k, v) => { if (v) f[k] = v; };
    const names = (s) => (s ? s.split(/\s+and\s+/).map((n) => n.trim()).join('\n') : '');
    set('authors', names(b.author));
    set('editors', names(b.editor));
    if (type === 'archival') set('description', b.title); else set('title', b.title);
    set('container', b.booktitle || b.journal || b.journaltitle);
    set('publisher', b.publisher);
    set('place', b.address || b.location);
    set('date', b.date || [b.year, b.month].filter(Boolean).join(' '));
    set('volume', b.volume); set('issue', b.number); set('pages', b.pages); set('edition', b.edition);
    set('url', b.url); set('doi', b.doi); set('accessed', b.urldate);
    if (type === 'thesis') { set('university', b.school || b.institution); set('degree', kind === 'phdthesis' ? 'PhD diss.' : kind === 'mastersthesis' ? 'MA thesis' : b.type); }
    if (type === 'other') f.fullNote = [b.author, b.title, b.howpublished, b.year].filter(Boolean).join(', ');
    return { type, fields: f, zotero: key };
  });
}

export function parseZoteroExport(text, fileName = '') {
  const t = text.trim();
  if (/\.json$/i.test(fileName) || t.startsWith('[') || t.startsWith('{')) {
    const data = JSON.parse(t);
    const arr = Array.isArray(data) ? data : data.items || [];
    return { format: 'CSL JSON', items: arr.map(fromCsl) };
  }
  if (/^TY  -/m.test(t)) return { format: 'RIS', items: parseRis(t) };
  if (/^\s*@\w+\s*\{/m.test(t)) return { format: 'BibTeX', items: parseBibtex(t) };
  throw new Error('This file is not a Zotero export Scribiq can read. In Zotero choose Export Items › CSL JSON.');
}
