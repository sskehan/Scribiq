// Offline suggestions: reads a draft note and proposes source records and citations.
// It only proposes. Every suggestion is shown beside the draft and confirmed by you.
// Notes it cannot read confidently become an "Other (typed by hand)" source, flagged.

import { htmlToMarked } from './textutil.js';
import { parseNames, autoShortTitle, parseDate } from './chicago.js';

const DATE_RX = /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s+\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4})\b/;
const ABBR = /(?:^|\s)(St|Mr|Mrs|Dr|Capt|Rev|Co|vs|no|nos|vol|vols|p|pp|fol|fols|Ltd|Jr|Sr|Esq|ed|eds|comp|trans|steno|ca|c|cf|s\.v|[A-Z])$/;

// Split on ; that is not inside ( ) “ ” or [ ].
export function splitTop(s, sep = ';') {
  const out = []; let depth = 0; let q = 0; let cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else if (ch === '“') q++;
    else if (ch === '”' && q > 0) q--;
    if (ch === sep && depth === 0 && q === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

// Pull out [bracketed editorial comments] of four or more words.
export function extractEditorial(text) {
  const editorial = [];
  const rest = text.replace(/\s*\[([^\[\]]{12,})\]\s*/g, (m, inner) => {
    if (inner.trim().split(/\s+/).length >= 4) { editorial.push(inner.trim()); return ' '; }
    return m;
  }).replace(/\s+([.,;])/g, '$1').replace(/\s+/g, ' ').trim();
  return { rest, editorial };
}

// Split off explanatory sentences after the citation: "…, 1846. Records the groom's father…"
export function splitComment(text) {
  const re = /\.\s+(?=[A-Z][a-z]{2,}\b)/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(0, m.index);
    if (ABBR.test(before)) continue;
    const after = text.slice(m.index + 1).trim();
    if (after.split(/\s+/).length >= 4) return { cite: before.trim(), comment: after };
  }
  return { cite: text.trim(), comment: '' };
}

const clean = (s) => String(s || '').replace(/^[,;\s]+|[,;.\s]+$/g, '').trim();

function namesToLines(s) {
  // "A. M. Belisario" / "Capt. H. Morin Humphreys" / "Crispin Gill and Jane Doe" -> "Surname, Given" lines
  return s.split(/\s+and\s+|,\s+(?=[A-Z][a-z]+\s+[A-Z])/).map((n) => {
    n = n.trim().replace(/^(Capt|Rev|Dr|Mr|Mrs|Sir|Lieut)\.?\s+/, '');
    const parts = n.split(/\s+/);
    if (parts.length < 2) return n;
    const fam = parts.pop();
    return `${fam}, ${parts.join(' ')}`;
  }).join('\n');
}

const isOrg = (s) => /\b(Office|Registry|Archives?|Library|Society|Council|Museum|Department|Editors|Board|Commission|Company|University|Government|Centre|Center)\b/.test(s);

function guessBook(t) {
  // Names, *Title*, extras (Place: Publisher, Year), locator
  const m = /^(?:(.+?),\s+)?\*([^*]+)\*(.*?)\(([^()]*\d{4}[^()]*)\)(?:,\s*(.+))?$/.exec(t);
  if (!m) return null;
  let [, who = '', title, mid, pub, loc = ''] = m;
  const f = { title: clean(title) };
  let role = '';
  const rm = /,?\s*(ed|eds|comp|comps|trans|steno)\.?$/.exec(who || '');
  if (rm) { role = rm[1]; who = who.slice(0, rm.index); }
  if (who) {
    if (/^(ed|comp)/.test(role)) { f.editors = namesToLines(clean(who)); f.edRole = role.startsWith('comp') ? 'comp' : 'ed'; }
    else f.authors = isOrg(who) ? clean(who) : namesToLines(clean(who));
  }
  const ed = /(\d+(?:st|nd|rd|th))\s+ed\./.exec(mid); if (ed) f.edition = ed[1];
  const vol = /vol\.\s*(\w+)/.exec(mid); if (vol) f.volume = vol[1];
  const pm = /^(?:([^:]+):\s*)?(.*?),?\s*(\d{4})\s*$/.exec(pub.trim());
  if (pm) { if (pm[1]) f.place = clean(pm[1]); if (pm[2]) f.publisher = clean(pm[2]); f.date = pm[3]; }
  const url = /(https?:\/\/\S+|\b(?:loc\.gov|www\.)\S+)/.exec(loc);
  if (url) { f.url = url[1].replace(/[).,]+$/, ''); loc = loc.replace(url[0], ''); }
  const auto = autoShortTitle(f.title);
  return { type: 'book', fields: f, locator: clean(loc), confidence: who ? 'good' : 'fair', auto };
}

// Book whose title is not in italics in the draft: Names, Title (Place: Publisher, Year), pages
function guessBookPlain(t) {
  if (t.includes('“') || t.includes('*')) return null;
  const m = /^([A-Z][A-Za-z.'’\- ]{2,60}?)(?:,\s*(ed|eds|comp|comps)\.)?,\s+([^()]{4,}?)\s+\(([^()]*\d{4}[^()]*)\)(?:,\s*(.+))?$/.exec(t);
  if (!m) return null;
  const [, who, role, title, pub, loc = ''] = m;
  const words = who.trim().split(/\s+/);
  if (/\d/.test(who) || words.length > 5 || !isOrg(who) && words.some((w) => /^[a-z]/.test(w) && !/^(de|van|von|der|la|le|du|da)$/.test(w))) return null;
  const f = { title: clean(title) };
  if (role) { f.editors = namesToLines(clean(who)); f.edRole = role.startsWith('comp') ? 'comp' : 'ed'; }
  else f.authors = isOrg(who) ? clean(who) : namesToLines(clean(who));
  const ed = /,\s*(\d+(?:st|nd|rd|th))\s+ed\.$/.exec(f.title); if (ed) { f.edition = ed[1]; f.title = f.title.slice(0, ed.index); }
  const pm = /^(?:([^:]+):\s*)?(.*?),?\s*(\d{4})\s*$/.exec(pub.trim());
  if (pm) { if (pm[1]) f.place = clean(pm[1]); if (pm[2]) f.publisher = clean(pm[2]); f.date = pm[3]; } else return null;
  return { type: 'book', fields: f, locator: clean(loc), confidence: 'fair' };
}

function guessQuoted(t) {
  // Names, “Title,” *Container* vol, no. issue (Date): pages   -> journal
  // Names, “Title,” in *Book*, ed. X (Pub, Year), pages        -> chapter
  // “Headline,” *Paper* (City), date, p. X                     -> newspaper
  // *Paper* (City), “Headline,” date                           -> newspaper (draft order)
  let m;
  if ((m = /^(?:(.+?),\s+)?“([^”]+?)[,.]?”\s+in\s+\*([^*]+)\*,?\s*(?:ed\.\s+([^(]+?))?\s*\(([^()]*\d{4}[^()]*)\)(?:,\s*(.+))?$/.exec(t))) {
    const [, who = '', title, book, eds = '', pub, loc = ''] = m;
    const f = { title: clean(title), container: clean(book) };
    if (who) f.authors = namesToLines(clean(who));
    if (eds) { f.editors = namesToLines(clean(eds)); f.edRole = 'ed'; }
    const pm = /^(?:([^:]+):\s*)?(.*?),?\s*(\d{4})\s*$/.exec(pub.trim());
    if (pm) { if (pm[1]) f.place = clean(pm[1]); if (pm[2]) f.publisher = clean(pm[2]); f.date = pm[3]; }
    return { type: 'chapter', fields: f, locator: clean(loc), confidence: 'good' };
  }
  if ((m = /^(?:(.+?),\s+)?“([^”]+?)[,.]?”\s+\*([^*]+)\*\s+(\d+)(?:,\s*no\.\s*(\w+))?\s*\(([^)]+)\)(?::\s*(.+))?$/.exec(t))) {
    const [, who = '', title, journal, vol, iss, date, loc = ''] = m;
    const f = { title: clean(title), container: clean(journal), volume: vol, date: clean(date) };
    if (iss) f.issue = iss;
    if (who) f.authors = namesToLines(clean(who));
    return { type: 'journal', fields: f, locator: clean(loc), confidence: 'good' };
  }
  if ((m = /^(?:(.+?),\s+)?“([^”]+?)[,.]?”\s*\(([^)]*?(?:diss|thesis)[^)]*)\)(?:,\s*(.+))?$/i.exec(t))) {
    const [, who = '', title, inner, loc = ''] = m;
    const parts = inner.split(',').map((x) => x.trim());
    const f = { title: clean(title), degree: parts[0], university: parts.slice(1, -1).join(', '), date: parts[parts.length - 1] };
    if (who) f.authors = namesToLines(clean(who));
    return { type: 'thesis', fields: f, locator: clean(loc), confidence: 'good' };
  }
  const date = DATE_RX.exec(t);
  if (date) {
    // newspaper, either order
    let mm;
    if ((mm = /^\*([^*]+)\*\s*(?:\(([^)]+)\))?,\s*“([^”]+?)[,.]?”\s*,?\s*(.*)$/.exec(t)) || (mm = /^“([^”]+?)[,.]?”\s*,?\s*\*([^*]+)\*\s*(?:\(([^)]+)\))?,?\s*(.*)$/.exec(t))) {
      const draftOrder = t.startsWith('*');
      const paper = draftOrder ? mm[1] : mm[2];
      const city = draftOrder ? mm[2] : mm[3];
      const head = draftOrder ? mm[3] : mm[1];
      const rest = mm[4] || '';
      const f = { title: clean(head), container: clean(paper), date: date[1] };
      if (city) f.place = clean(city);
      const loc = clean(rest.replace(date[0], '').replace(/^[,\s]+/, ''));
      return { type: 'newspaper', fields: f, locator: loc, confidence: 'good' };
    }
    if ((mm = /^\*([^*]+)\*\s*(?:\(([^)]+)\))?,\s*(.*)$/.exec(t))) {
      const f = { container: clean(mm[1]), date: date[1] };
      if (mm[2]) f.place = clean(mm[2]);
      const loc = clean(mm[3].replace(date[0], ''));
      return { type: 'newspaper', fields: f, locator: loc, confidence: 'fair' };
    }
  }
  return null;
}

function guessRecord(t) {
  const plain = t.replace(/\*/g, '');
  const date = DATE_RX.exec(plain);
  const parts = splitTop(plain, ',');
  if (/General Register Office|Registry of Births|Births, Deaths and Marriages|Registrar[- ]General/i.test(plain) && /(certificate|entry of (birth|death|marriage)|registration|index)/i.test(plain)) {
    const f = { jurisdiction: parts[0] };
    if (parts[1]) f.recordType = parts[1];
    if (parts[2]) f.persons = parts[2];
    if (date) f.date = date[1];
    const rest = parts.slice(3).filter((p) => !date || !p.includes(date[1]));
    if (rest.length) { f.district = rest.shift(); }
    if (rest.length) f.reference = rest.join(', ');
    return { type: 'vital', fields: f, locator: '', confidence: 'fair' };
  }
  if (/\bcensus\b/i.test(plain)) {
    const f = { jurisdiction: parts.find((p) => /census/i.test(p)) || parts[0] };
    const yr = /\b(1[78]\d\d|19[0-4]\d)\b/.exec(plain); if (yr) f.date = yr[1];
    const ref = parts.find((p) => /\b(HO|RG)\s*\d+/.test(p));
    if (ref) f.reference = parts.slice(parts.indexOf(ref)).filter((p) => !/National Archives|Kew/.test(p)).join(', ');
    if (/National Archives/.test(plain)) { f.repository = 'The National Archives'; f.repositoryPlace = 'Kew'; }
    return { type: 'census', fields: f, locator: '', confidence: 'fair' };
  }
  if (/^Parish of|\b(baptism|christening|burial) (register|entry)/i.test(plain)) {
    // the parish name runs until the part that names the register, e.g. "Parish of Charles, Plymouth (Devon, England)"
    let k = parts.findIndex((p, i) => i > 0 && /register|baptism|christening|burial|marriage|entry/i.test(p));
    if (k < 1) k = 1;
    const f = { parish: parts.slice(0, k).join(', ') };
    if (parts[k]) f.recordType = parts[k];
    if (date) f.date = date[1];
    const rest = parts.slice(k + 1).filter((p) => !date || !p.includes(date[1]));
    const isRef = (p) => /^(p|pp|no|nos|fol|fols|vol|entry|item|folio|page)\.?\s*\d/i.test(p);
    const who = rest.find((p) => !isRef(p));
    if (who) f.persons = who;
    const refs = rest.filter((p) => p !== who);
    if (refs.length) f.reference = refs.join(', ');
    return { type: 'parish', fields: f, locator: '', confidence: 'fair' };
  }
  const repoIdx = parts.findIndex((p) => /\b(National Archives|Public Record Office|State Records|State Library|Archives|PROV)\b/.test(p));
  if (repoIdx >= 0 && parts.length > 1) {
    const f = { repository: parts[repoIdx].replace(/\s*\((UK)\)/, '') };
    const others = parts.filter((_, i) => i !== repoIdx);
    const refIdx = others.findIndex((p) => /\b[A-Z]{1,5}\s?\d+(\/\d+)+/.test(p));
    if (refIdx >= 0) f.reference = others.splice(refIdx, 1)[0];
    if (date) { f.date = date[1]; const di = others.findIndex((p) => p.includes(date[1])); if (di >= 0) others.splice(di, 1); }
    f.description = others.join(', ');
    return { type: 'archival', fields: f, locator: '', confidence: 'fair' };
  }
  return null;
}

function guessPassenger(t) {
  const plain = t.replace(/\*/g, '');
  if (!/passenger|Schedule B|shipping list|ship's (list|manifest)/i.test(plain)) return null;
  const m = /^\*([^*]+)\*\s*(?:\((?:Master\s+)?([^)]+)\))?,?\s*(.*)$/i.exec(t);
  if (!m) return null;
  const parts = splitTop(m[3].replace(/\*/g, ''), ',');
  const f = { ship: clean(m[1]) };
  if (m[2]) f.master = clean(m[2].replace(/^Master\s+/i, ''));
  if (parts.length) f.recordType = parts.shift();
  const date = DATE_RX.exec(m[3]);
  if (date) { f.date = date[1]; }
  const rest = parts.filter((p) => !date || !p.includes(date[1]));
  const repo = rest.findIndex((p) => /National Archives|Public Record Office|PROV|State Records|Archives/.test(p));
  if (repo >= 0) f.repository = rest.splice(repo, 1)[0];
  if (rest.length) f.extra = rest.join(', ');
  return { type: 'passenger', fields: f, locator: '', confidence: 'fair' };
}

function guessWeb(t) {
  const url = /(https?:\/\/[^\s,;]+)/.exec(t);
  if (!url) return null;
  const plain = t.replace(/\*/g, '');
  const sv = /^(?:\*([^*]+)\*|([^,]+)),\s*s\.v\.\s*“([^”]+?)[,.]?”/.exec(t);
  const acc = /accessed\s+((?:[A-Za-z]+\s+\d{1,2},\s+\d{4})|[^,]+)/.exec(plain);
  const mod = /last modified\s+((?:[A-Za-z]+\s+\d{1,2},\s+\d{4})|[^,]+)/.exec(plain);
  if (sv) {
    const f = { container: clean(sv[1] || sv[2]), title: clean(sv[3]), url: url[1].replace(/[).,]+$/, '') };
    if (acc) f.accessed = clean(acc[1]); if (mod) f.modified = clean(mod[1]);
    return { type: 'reference', fields: f, locator: '', confidence: 'fair' };
  }
  const qm = /“([^”]+?)[,.]?”\s*,?\s*([^,]+)/.exec(t);
  if (qm) {
    const f = { title: clean(qm[1]), container: clean(qm[2].replace(/\*/g, '')), url: url[1].replace(/[).,]+$/, '') };
    if (acc) f.accessed = clean(acc[1]); if (mod) f.modified = clean(mod[1]);
    return { type: 'website', fields: f, locator: '', confidence: 'fair' };
  }
  return null;
}

// Shortened forms like "Belisario, Trial of Arthur Hodge, 185" matched to a known source.
function matchShort(t, known) {
  const plain = t.replace(/\*/g, '').replace(/[“”]/g, '');
  if (/\([^()]*\b\d{4}\)/.test(plain)) return null; // a place and year in brackets: a full note, not a short one
  const parts = splitTop(plain, ',');
  if (parts.length < 2 || parts.length > 4) return null;
  const [who, title, ...rest] = parts;
  const nt = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  for (const k of known) {
    const f = k.fields || {};
    const fams = [...parseNames(f.authors || f.editors || '').map((n) => (n.family || n.literal || '').toLowerCase()), f.container, f.publisher, f.jurisdiction].filter(Boolean).map((x) => String(x).toLowerCase());
    const shorts = [f.shortTitle, autoShortTitle(f.title || f.description || ''), f.title].filter(Boolean).map(nt);
    const famHit = fams.some((x) => x && nt(who).includes(nt(x)));
    const tt = nt(title);
    const titleHit = tt.length > 3 && shorts.some((s) => s && (tt.startsWith(s.slice(0, 18)) || s.startsWith(tt) || s.includes(tt)));
    if (famHit && titleHit) return { ref: k.ref, locator: rest.join(', ').trim(), shortForm: title.trim() };
  }
  return null;
}

// known: [{ref, fields}] sources seen so far (library + earlier suggestions)
export function suggestForNote(noteHtml, known = [], prevRef = null) {
  const marked = htmlToMarked(noteHtml).replace(/"([^"]+)"/g, '“$1”').replace(/\*\s*\*/g, ' ').replace(/\s+/g, ' ').trim();
  const { rest, editorial } = extractEditorial(marked);
  const parts = splitTop(rest, ';');
  const cites = [];
  let comment = '';
  parts.forEach((part, i) => {
    let text = part.replace(/\.$/, '').trim();
    if (i === parts.length - 1) {
      const sc = splitComment(part);
      text = sc.cite.replace(/\.$/, '');
      comment = sc.comment;
    }
    let prefix = '';
    const pm = /^(See also|See|Cf\.|Compare|On [^,]+, see|For [^,]+, see)\s+/i.exec(text);
    if (pm) { prefix = pm[0].trim(); text = text.slice(pm[0].length); }
    // "digital images, …" / "citing …" carries on the previous citation
    if (cites.length && /^[a-z]/.test(text)) {
      const last = cites[cites.length - 1];
      if (last.newSource) last.newSource.fields.extra = [last.newSource.fields.extra, text].filter(Boolean).join('; ');
      else last.locator = [last.locator, text].filter(Boolean).join('; ');
      return;
    }
    const ib = /^Ibid\.?(?:,\s*(.+))?$/i.exec(text);
    if (ib && (cites.length || prevRef)) {
      const ref = cites.length ? (cites[cites.length - 1].ref || null) : prevRef;
      if (ref) { cites.push({ ref, locator: (ib[1] || '').trim(), prefix }); return; }
    }
    const short = matchShort(text, known);
    if (short) { cites.push({ ref: short.ref, locator: short.locator, prefix, shortForm: short.shortForm }); return; }
    const g = guessWeb(text) || guessPassenger(text) || guessQuoted(text) || guessBook(text) || guessBookPlain(text) || guessRecord(text);
    if (g) { cites.push({ newSource: { type: g.type, fields: g.fields }, locator: g.locator, prefix, confidence: g.confidence }); return; }
    cites.push({ newSource: { type: 'other', fields: { fullNote: text } }, locator: '', prefix, confidence: 'low' });
  });
  return { cites, comment, editorial: editorial.join(' ') };
}

// A whole chapter -> proposal in the shared format used by the Claude route too.
// { sources: {T1:{type,fields}}, notes:[{noteId, cites:[{source, locator, prefix}], comment, editorial}] }
export function suggestForChapter(ch, lib) {
  const known = lib.all().map((s) => ({ ref: s.id, fields: s.fields }));
  const sources = {};
  const notes = [];
  let t = 0;
  let prevRef = null;
  for (const n of ch.notes || []) {
    if ((n.cites && n.cites.length) || n.commentOnly || !(n.html || '').trim()) continue;
    const s = suggestForNote(n.html, known, prevRef);
    const cites = s.cites.map((c) => {
      if (c.ref) {
        const tmp = sources[c.ref];
        if (tmp && c.shortForm && !tmp.fields.shortTitle && tmp.fields.title && tmp.fields.title.length > c.shortForm.length) tmp.fields.shortTitle = c.shortForm;
        return { source: c.ref, locator: c.locator, prefix: c.prefix };
      }
      const id = `T${++t}`;
      sources[id] = { ...c.newSource, confidence: c.confidence };
      known.push({ ref: id, fields: c.newSource.fields });
      return { source: id, locator: c.locator, prefix: c.prefix };
    });
    if (cites.length) prevRef = cites[cites.length - 1].source;
    notes.push({ noteId: n.id, cites, comment: s.comment, editorial: s.editorial });
  }
  return { sources, notes };
}
