// Reads a GEDCOM file (as exported from webtrees) into plain objects. Read-only: Scribiq
// never writes to your tree.

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
export const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const GED_MON = ['', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// "23 JUN 1869", "ABT 1849", "BET 1846 AND 1848", "BEF MAR 1844", "FROM 1850 TO 1860", "(text)"
export function parseGedDate(s) {
  const text = String(s || '').trim();
  if (!text) return null;
  const up = text.toUpperCase().replace(/@#D[A-Z ]+@\s*/g, '');
  const one = (t) => {
    const m = /^(?:(\d{1,2})\s+)?(?:([A-Z]{3})\s+)?(\d{3,4})(?:\/\d{2})?$/.exec(t.trim());
    if (!m) return null;
    return { y: +m[3], m: m[2] ? MONTHS[m[2]] || 0 : 0, d: m[1] ? +m[1] : 0 };
  };
  let m;
  if ((m = /^(?:BET|FROM)\s+(.+?)\s+(?:AND|TO)\s+(.+)$/.exec(up))) {
    const a = one(m[1]); const b = one(m[2]);
    if (a && b) return { ...a, y2: b.y, qual: 'between', text };
  }
  if ((m = /^(ABT|EST|CAL|BEF|AFT|FROM|TO|INT)\s+(.+)$/.exec(up))) {
    const a = one(m[2].replace(/\s*\(.*\)$/, ''));
    if (a) return { ...a, qual: { ABT: 'about', EST: 'about', CAL: 'about', BEF: 'before', AFT: 'after', FROM: 'from', TO: 'to', INT: '' }[m[1]], text };
  }
  const a = one(up);
  if (a) return { ...a, qual: '', text };
  const y = /\b(1[5-9]\d\d|20\d\d)\b/.exec(up);
  return y ? { y: +y[1], m: 0, d: 0, qual: 'about', text } : { y: 0, m: 0, d: 0, qual: '', text };
}

// Plain English: "23 June 1869", "about 1849", "between 1846 and 1848".
export function niceDate(dt) {
  if (!dt) return '';
  if (!dt.y) return dt.text || '';
  const core = `${dt.d ? dt.d + ' ' : ''}${dt.m ? MONTH_NAMES[dt.m] + ' ' : ''}${dt.y}`;
  if (dt.qual === 'between') return `between ${core} and ${dt.y2}`;
  return dt.qual ? `${dt.qual} ${core}` : core;
}

// For typing into webtrees: "23 JUN 1869".
export function gedDate(dt) {
  if (!dt || !dt.y) return '';
  return `${dt.d ? dt.d + ' ' : ''}${dt.m ? GED_MON[dt.m] + ' ' : ''}${dt.y}`;
}

// Sortable number: 1849.0611 for 11 June 1849.
export const dateKey = (dt) => (dt && dt.y ? dt.y + (dt.m || 6) / 100 + (dt.d || 15) / 10000 : 0);

function decode(bytes) {
  if (typeof bytes === 'string') return bytes;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
}

// Turn the lines into a tree of {tag, value, xref, kids}.
function parseLines(text) {
  const roots = [];
  const stack = [];
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    const m = /^\s*(\d+)\s+(@[^@]+@\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/.exec(raw);
    if (!m) continue;
    const level = +m[1];
    const node = { tag: m[3].toUpperCase(), value: m[4] || '', xref: m[2] ? m[2].trim() : '', kids: [] };
    if (node.tag === 'CONC' || node.tag === 'CONT') {
      const parent = stack[level - 1];
      if (parent) parent.value += (node.tag === 'CONT' ? '\n' : '') + node.value;
      continue;
    }
    stack.length = level;
    if (level === 0) roots.push(node); else if (stack[level - 1]) stack[level - 1].kids.push(node);
    stack[level] = node;
  }
  return roots;
}

const kid = (n, tag) => n.kids.find((k) => k.tag === tag);
const kids = (n, tag) => n.kids.filter((k) => k.tag === tag);
const val = (n, tag) => { const k = n && kid(n, tag); return k ? k.value.trim() : ''; };

export const EVENT_TAGS = {
  BIRT: 'Birth', CHR: 'Baptism', BAPM: 'Baptism', DEAT: 'Death', BURI: 'Burial', CREM: 'Cremation', MARR: 'Marriage', DIV: 'Divorce', ENGA: 'Engagement', MARB: 'Marriage banns',
  RESI: 'Residence', CENS: 'Census', OCCU: 'Occupation', EMIG: 'Emigration', IMMI: 'Immigration', NATU: 'Naturalisation', PROB: 'Probate', WILL: 'Will', EDUC: 'Education', RELI: 'Religion', EVEN: 'Event', FACT: 'Fact', GRAD: 'Graduation', RETI: 'Retirement', ARVL: 'Arrival', DPRT: 'Departure',
};

function readEvent(n) {
  const cites = kids(n, 'SOUR').map((s) => ({ id: s.value.startsWith('@') ? s.value.trim() : '', page: val(s, 'PAGE'), text: s.value.startsWith('@') ? val(s, 'TEXT') || val(kid(s, 'DATA') || { kids: [] }, 'TEXT') : s.value }));
  return {
    tag: n.tag,
    type: n.tag === 'EVEN' || n.tag === 'FACT' ? val(n, 'TYPE') || EVENT_TAGS[n.tag] : EVENT_TAGS[n.tag],
    value: n.value && n.value !== 'Y' ? n.value.trim() : '',
    date: parseGedDate(val(n, 'DATE')),
    place: val(n, 'PLAC'),
    note: val(n, 'NOTE'),
    cites,
  };
}

// "John Ellis /Stewart/" -> { given: 'John Ellis', surname: 'Stewart' }
function readName(v) {
  const m = /^(.*?)\/(.*?)\/(.*)$/.exec(v || '');
  if (!m) return { given: (v || '').trim(), surname: '', suffix: '' };
  return { given: m[1].trim(), surname: m[2].trim(), suffix: m[3].trim() };
}

export function parseGedcom(input) {
  const roots = parseLines(decode(input));
  const people = new Map();
  const families = new Map();
  const sources = new Map();
  let head = {};
  for (const r of roots) {
    if (r.tag === 'HEAD') head = { source: val(r, 'SOUR'), date: val(r, 'DATE'), file: val(r, 'FILE') };
    else if (r.tag === 'INDI') {
      const names = kids(r, 'NAME').map((n) => {
        const nm = readName(n.value);
        if (!nm.given && val(n, 'GIVN')) nm.given = val(n, 'GIVN');
        if (!nm.surname && val(n, 'SURN')) nm.surname = val(n, 'SURN');
        return { ...nm, type: val(n, 'TYPE').toLowerCase() };
      });
      const events = r.kids.filter((k) => EVENT_TAGS[k.tag]).map(readEvent);
      people.set(r.xref, {
        id: r.xref,
        names: names.length ? names : [{ given: '', surname: '', suffix: '' }],
        sex: val(r, 'SEX'),
        events,
        famc: kids(r, 'FAMC').map((k) => k.value.trim()),
        fams: kids(r, 'FAMS').map((k) => k.value.trim()),
        cites: kids(r, 'SOUR').map((s) => ({ id: s.value.trim(), page: val(s, 'PAGE') })),
        living: false,
      });
    } else if (r.tag === 'FAM') {
      families.set(r.xref, {
        id: r.xref,
        husb: val(r, 'HUSB'),
        wife: val(r, 'WIFE'),
        chil: kids(r, 'CHIL').map((k) => k.value.trim()),
        events: r.kids.filter((k) => EVENT_TAGS[k.tag]).map(readEvent),
      });
    } else if (r.tag === 'SOUR') {
      sources.set(r.xref, { id: r.xref, title: val(r, 'TITL') || val(r, 'ABBR'), author: val(r, 'AUTH'), publ: val(r, 'PUBL'), text: val(r, 'TEXT') });
    }
  }
  return { head, people, families, sources };
}
