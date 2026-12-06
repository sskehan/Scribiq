// The family tree in a form the rest of the app can ask questions of.

import { parseGedcom, niceDate, dateKey } from './gedcom.js';

const lc = (s) => String(s || '').toLowerCase().replace(/[’']/g, "'").trim();
const TITLES = new Set(['mr', 'mrs', 'miss', 'ms', 'dr', 'rev', 'revd', 'captain', 'capt', 'lieutenant', 'lt', 'sergeant', 'sgt', 'sister', 'brother', 'father', 'mother', 'sir', 'lady', 'master', 'private', 'colonel', 'col', 'major', 'judge', 'old', 'young', 'little', 'widow', 'aunt', 'uncle', 'cousin']);

export class Tree {
  constructor(parsed, meta = {}) {
    Object.assign(this, parsed);
    this.meta = meta;
    this.index = new Map(); // "john stewart" -> [ids]
    this.surnameSet = new Set();
    for (const p of this.people.values()) {
      for (const key of this.nameKeys(p)) { if (!this.index.has(key)) this.index.set(key, []); if (!this.index.get(key).includes(p.id)) this.index.get(key).push(p.id); }
      for (const s of this.surnames(p)) if (s) this.surnameSet.add(lc(s));
    }
  }

  static fromGedcom(input, meta) { return new Tree(parseGedcom(input), meta); }

  get size() { return this.people.size; }
  person(id) { return this.people.get(id); }
  family(id) { return this.families.get(id); }

  name(p) {
    if (!p) return '?';
    const n = p.names[0];
    return `${n.given} ${n.surname}`.replace(/\s+/g, ' ').trim() || '(no name)';
  }

  // Birth surname, other recorded names, and (for women) husbands' surnames.
  surnames(p) {
    const out = new Set(p.names.map((n) => n.surname).filter(Boolean));
    if (p.sex !== 'M') for (const s of this.spouses(p)) if (s.person) out.add(s.person.names[0].surname);
    return [...out].filter(Boolean);
  }

  nameKeys(p) {
    const keys = new Set();
    for (const n of p.names) {
      const given = n.given.replace(/["“”]/g, '').split(/\s+/).filter(Boolean);
      if (!given.length) continue;
      for (const sur of [n.surname, ...(p.sex !== 'M' ? this.spouses(p).map((s) => s.person && s.person.names[0].surname) : [])].filter(Boolean)) {
        keys.add(lc(`${given.join(' ')} ${sur}`));
        keys.add(lc(`${given[0]} ${sur}`));
        if (given.length > 1) keys.add(lc(`${given.map((g) => g[0] + '.').join(' ')} ${sur}`)), keys.add(lc(`${given[0]} ${given.slice(1).map((g) => g[0] + '.').join(' ')} ${sur}`));
      }
    }
    return keys;
  }

  // ---- relatives ----
  spouses(p) {
    const out = [];
    for (const fid of p.fams || []) {
      const f = this.families.get(fid);
      if (!f) continue;
      const other = f.husb === p.id ? f.wife : f.husb;
      out.push({ family: f, person: other ? this.people.get(other) : null });
    }
    return out;
  }
  parents(p) {
    const f = this.families.get((p.famc || [])[0]);
    return f ? { family: f, father: this.people.get(f.husb) || null, mother: this.people.get(f.wife) || null } : { family: null, father: null, mother: null };
  }
  children(p) {
    return (p.fams || []).flatMap((fid) => (this.families.get(fid) || { chil: [] }).chil).map((id) => this.people.get(id)).filter(Boolean);
  }
  siblings(p) {
    const { family } = this.parents(p);
    return family ? family.chil.filter((id) => id !== p.id).map((id) => this.people.get(id)).filter(Boolean) : [];
  }

  // ---- events ----
  // The person's own events plus their marriages (with the spouse named).
  events(p) {
    const own = p.events.map((e) => ({ ...e, who: p }));
    const fam = this.spouses(p).flatMap((s) => s.family.events.map((e) => ({ ...e, who: p, spouse: s.person, family: s.family })));
    return [...own, ...fam].sort((a, b) => dateKey(a.date) - dateKey(b.date));
  }
  event(p, tags) { return p.events.find((e) => tags.includes(e.tag) && e.date && e.date.y) || p.events.find((e) => tags.includes(e.tag)) || null; }
  born(p) { return this.event(p, ['BIRT']) || this.event(p, ['CHR', 'BAPM']); }
  died(p) { return this.event(p, ['DEAT']) || this.event(p, ['BURI', 'CREM']); }
  birthYear(p) { const e = this.born(p); return e && e.date ? e.date.y : 0; }
  deathYear(p) { const e = this.died(p); return e && e.date ? e.date.y : 0; }
  lifespan(p) {
    const b = this.birthYear(p); const d = this.deathYear(p);
    return b || d ? `${b || '?'}–${d || ''}` : '';
  }
  label(p) { const l = this.lifespan(p); return l ? `${this.name(p)} (${l})` : this.name(p); }
  describe(e) { return [e.type, niceDate(e.date), e.place].filter(Boolean).join(', '); }

  // ---- finding people ----
  lookup(nameText) { return (this.index.get(lc(nameText)) || []).map((id) => this.people.get(id)); }

  // Best match for a name found in a record. year: the record's year, to choose between namesakes.
  findPerson(nameText, year = 0, opts = {}) {
    const clean = String(nameText || '').replace(/\(.*?\)/g, '').replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim();
    let toks = clean.split(' ').filter((t) => !TITLES.has(lc(t).replace(/\.$/, '')));
    if (toks.length < 2) return null;
    const exact = this.lookup(toks.join(' '));
    const cands = exact.length ? [...exact] : [...this.lookup(`${toks[0]} ${toks[toks.length - 1]}`)];
    if (!cands.length) {
      // "John S. Ellis" against "John Symonds Ellis"
      const first = lc(toks[0]); const last = lc(toks[toks.length - 1]);
      for (const p of this.people.values()) {
        if (!this.surnames(p).some((s) => lc(s) === last)) continue;
        const g = lc(p.names[0].given).split(/\s+/);
        if (g[0] === first || (first.length <= 2 && g[0][0] === first[0])) cands.push(p);
      }
    }
    if (!cands.length) return null;
    if (cands.length === 1 || !year) return cands[0];
    const fits = (p) => { const b = this.birthYear(p); const d = this.deathYear(p); let s = 0; if (b && b > year + (opts.event === 'BIRT' ? 1 : 0)) s += 50; if (d && d < year - 1 && !opts.afterDeath) s += 50; if (b && opts.event === 'BIRT') s += Math.abs(b - year); if (!b) s += 5; return s; };
    return cands.sort((a, b) => fits(a) - fits(b))[0];
  }

  // People named in a passage: [{ ids, text, index }]
  mentions(text) {
    const out = [];
    const re = /(?:\b(?:[A-Z][a-z’'-]+|[A-Z]\.)(?:\s+|(?=[A-Z]\.)))+(?:[A-Z][a-z’'-]+)/g;
    let m;
    while ((m = re.exec(text))) {
      const run = m[0];
      const toks = run.split(/\s+/);
      const at = [];
      let pos = 0;
      for (const t of toks) { pos = run.indexOf(t, pos); at.push(pos); pos += t.length; }
      let i = 0;
      while (i < toks.length - 1) {
        let hit = null;
        for (let j = toks.length - 1; j > i && !hit; j--) {
          const full = toks.slice(i, j + 1).join(' ');
          const ids = (this.index.get(lc(full)) || this.index.get(lc(`${toks[i]} ${toks[j]}`)) || []);
          if (ids.length) hit = { ids, text: full, index: m.index + at[i], end: j };
        }
        if (hit) { out.push(hit); i = hit.end + 1; } else i++;
      }
    }
    return out;
  }
}
