// Import from Zotero exports: CSL JSON (best), RIS, or BibTeX.
// In Zotero: select the items › right-click › Export Items… › choose "CSL JSON".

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
  const type = CSL_TYPES[it.type] || 'other';
  const f = {};
  const set = (k, v) => { if (v != null && String(v).trim()) f[k] = String(v).trim(); };
  set('authors', cslNames(it.author));
  set('editors', cslNames(it.editor || it['container-author']));
  if (it.editor && !it.author && type === 'book') f.edRole = 'ed';
  if (type === 'archival') set('description', it.title); else set('title', it.title);
  set('shortTitle', it['title-short'] || it.shortTitle);
  set('container', it['container-title']);
  set('publisher', it.publisher);
  set('place', it['publisher-place']);
  set('date', cslDate(it.issued));
  set('accessed', cslDate(it.accessed));
  set('volume', it.volume); set('issue', it.issue); set('pages', it.page); set('edition', it.edition);
  set('url', it.URL); set('doi', it.DOI);
  set('repository', it.archive);
  set('reference', it.archive_location || it['archive-location'] || it['call-number']);
  set('repositoryPlace', it['archive-place']);
  set('collection', it['collection-title']);
  if (type === 'thesis') { set('degree', it.genre); set('university', it.publisher); delete f.publisher; }
  if (type === 'image') set('medium', it.genre || it.medium);
  if (type === 'letter') set('recipient', cslNames(it.recipient));
  if (type === 'interview') set('interviewer', cslNames(it.interviewer));
  if (type === 'other') {
    f.fullNote = [cslNames(it.author).split('\n').join('; '), it.title, it['container-title'], it.publisher, cslDate(it.issued)].filter(Boolean).join(', ');
  }
  return { type, fields: f, zotero: it.id || '' };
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
