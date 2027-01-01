// The book's source library: sources.json in the book folder.
// Every note in every chapter points to sources here, so a correction made once
// updates every note that cites it.

import { newId } from '../util.js';
import { TYPE } from './types.js';
import { sourceLabel, yearOf, parseNames } from './chicago.js';

export const SOURCES_FILE = 'sources.json';

const norm = (s) => String(s ?? '').toLowerCase().replace(/\*/g, '').replace(/[“”"'‘’.,;:()\[\]–—-]/g, ' ').replace(/\s+/g, ' ').trim();

export function sourceKey(type, f) {
  const main = (type !== 'other' && f.fullNote) || f.title || f.description || [f.recordType, f.persons].filter(Boolean).join(' ') || f.ship || f.fullNote || f.container || '';
  const who = parseNames(f.authors).map((n) => n.literal || n.family).join(' ') || f.jurisdiction || f.parish || '';
  return [type, norm(who), norm(main), yearOf(f.date), norm(f.reference || '')].join('|');
}

export class SourceLibrary {
  constructor() {
    this.tidy = null; // set by the book: (type, fields) => fields in house style
    this.items = new Map();
    this.dirty = false;
    this.settings = {};
  }

  static fromJSON(obj) {
    const lib = new SourceLibrary();
    for (const s of (obj && obj.sources) || []) lib.items.set(s.id, s);
    return lib;
  }
  toJSON() { return { app: 'Scribiq', format: 1, sources: [...this.items.values()] }; }

  get size() { return this.items.size; }
  get(id) { return this.items.get(id) || null; }
  all() {
    return [...this.items.values()].sort((a, b) => sourceLabel(a).text.localeCompare(sourceLabel(b).text));
  }

  add(type, fields, origin = 'manual') {
    const now = new Date().toISOString();
    const clean = {};
    for (const [k, v] of Object.entries(fields || {})) if (v != null && String(v).trim() !== '') clean[k] = String(v).trim();
    const t = TYPE[type] ? type : 'other';
    const src = { id: newId('src'), type: t, fields: this.tidy ? this.tidy(t, clean) : clean, origin, createdAt: now, updatedAt: now };
    this.items.set(src.id, src);
    this.dirty = true;
    return src;
  }

  // Reuse an identical source instead of creating a duplicate.
  addOrReuse(type, fields, origin) {
    const dupe = this.findDuplicate(type, fields) || (this.tidy ? this.findDuplicate(type, this.tidy(type, fields)) : null);
    if (dupe) return { src: dupe, reused: true };
    return { src: this.add(type, fields, origin), reused: false };
  }

  findDuplicate(type, fields, exceptId = null) {
    const k = sourceKey(type, fields);
    for (const s of this.items.values()) if (s.id !== exceptId && sourceKey(s.type, s.fields) === k) return s;
    return null;
  }

  update(id, type, fields) {
    const s = this.items.get(id);
    if (!s) return null;
    const clean = {};
    for (const [k, v] of Object.entries(fields || {})) if (v != null && String(v).trim() !== '') clean[k] = String(v).trim();
    s.type = type; s.fields = this.tidy ? this.tidy(type, clean) : clean; s.updatedAt = new Date().toISOString();
    this.dirty = true;
    return s;
  }

  remove(id) { this.items.delete(id); this.dirty = true; }

  // srcId -> [{chapterId, noteId}]
  usage(chapters) {
    const map = new Map();
    for (const ch of chapters) for (const n of ch.notes || []) for (const c of n.cites || []) {
      if (!map.has(c.sourceId)) map.set(c.sourceId, []);
      map.get(c.sourceId).push({ chapterId: ch.id, noteId: n.id });
    }
    return map;
  }

  // Point every citation of `fromId` at `intoId`, then remove `fromId`. Returns chapters changed.
  merge(fromId, intoId, chapters) {
    const changed = [];
    const from = this.get(fromId);
    const into = this.get(intoId);
    if (from && into) { // keep transcriptions and evidence from the record being merged away
      if ((from.transcriptions || []).length) into.transcriptions = [...(into.transcriptions || []), ...from.transcriptions];
      if (from.evidence) into.evidence = { ...from.evidence, ...(into.evidence || {}) };
      // and its connection to ReTrail, so the next import knows it is here
      const also = [...(into.retrailAlso || []), ...(from.retrailAlso || [])];
      if (from.retrail) { if (into.retrail) also.push(from.retrail.id); else into.retrail = from.retrail; }
      if (also.length) into.retrailAlso = [...new Set(also)];
      // pages ReTrail has for either one
      const pages = [...(into.retrailPages || []), ...(from.retrailPages || []), (from.retrail || {}).page].filter(Boolean);
      if (pages.length) into.retrailPages = [...new Set(pages)];
    }
    for (const ch of chapters) {
      let hit = false;
      for (const n of ch.notes || []) for (const c of n.cites || []) if (c.sourceId === fromId) { c.sourceId = intoId; hit = true; }
      if (hit) changed.push(ch.id);
    }
    this.remove(fromId);
    return changed;
  }

  // Values already used for a field, for type-ahead lists (keeps names spelled the same way).
  suggestions(fieldKey) {
    const set = new Map();
    for (const s of this.items.values()) {
      const v = s.fields[fieldKey];
      if (v) set.set(v.toLowerCase(), v);
    }
    return [...set.values()].sort((a, b) => a.localeCompare(b));
  }

  // The same archive/place written different ways (e.g. "The National Archives" / "National Archives (UK)")
  spellingVariants() {
    const keys = ['repository', 'jurisdiction', 'publisher', 'collection', 'parish', 'repositoryPlace', 'university'];
    const out = [];
    for (const k of keys) {
      const vals = this.suggestions(k);
      const groups = new Map();
      for (const v of vals) {
        const g = norm(v).replace(/^the /, '').replace(/\b(uk|united kingdom|england)\b/g, '').replace(/\s+/g, ' ').trim();
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(v);
      }
      for (const [, vs] of groups) if (vs.length > 1) out.push({ field: k, values: vs });
    }
    return out;
  }

  // Sources with exactly the same title and year. copies.js finds the ones that are only alike.
  possibleDuplicates() {
    const seen = new Map();
    const out = [];
    for (const s of this.items.values()) {
      const f = s.fields;
      const k = [s.type, norm(f.title || f.description || f.fullNote || ''), yearOf(f.date)].join('|');
      if (k.split('|')[1].length < 4) continue;
      if (seen.has(k)) out.push([seen.get(k), s]); else seen.set(k, s);
    }
    return out;
  }
}
