// The same source in the library twice: found here, and only ever merged when you say so.

import { likeness, isSameWork } from './retrail.js';
import { yearOf } from './chicago.js';

const score = (a, b) => Math.max(likeness(a, b), likeness(b, a));
const RECORDS = new Set(['vital', 'parish', 'census', 'probate', 'letter', 'archival', 'image']);

// Pairs that look like one source: [{ a, b }]. `a` is the one to keep unless you choose otherwise: ReTrail's if there is one, then the one cited most.
export function likelyCopies(lib, usage = new Map()) {
  const all = [...lib.items.values()];
  const exact = new Set(lib.possibleDuplicates().flatMap(([x, y]) => [`${x.id}|${y.id}`, `${y.id}|${x.id}`]));
  const out = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [x, y] = [all[i], all[j]];
      if ((x.notSame || []).includes(y.id) || (y.notSame || []).includes(x.id)) continue;
      // Two records that are separate in ReTrail are separate here. One book kept twice there is still one book.
      if (x.retrail && y.retrail && (RECORDS.has(x.type) || !isSameWork(x, y))) continue;
      const n = Math.max(score(x, y), exact.has(`${x.id}|${y.id}`) ? 3 : 0);
      // 2: alike, but the years differ. Worth asking only when one of them has no year.
      if (n < 2 || (n === 2 && (RECORDS.has(x.type) || (yearOf(x.fields.date) && yearOf(y.fields.date))))) continue;
      const cited = (s) => (usage.get(s.id) || []).length;
      const flip = !!y.retrail !== !!x.retrail ? !!y.retrail : cited(y) > cited(x);
      out.push({ a: flip ? y : x, b: flip ? x : y, score: n });
    }
  }
  return out.sort((p, q) => q.score - p.score);
}

// choices: [{ keep, drop }] or [{ different: [id, id] }]. Returns { merged, changed: chapter ids }.
export function mergeCopies(lib, choices, chapters) {
  const went = new Map(); const now = (id) => { while (went.has(id)) id = went.get(id); return id; };
  const changed = new Set(); let merged = 0;
  for (const c of choices) {
    if (c.different) {
      const [x, y] = c.different.map((id) => lib.get(now(id)));
      if (x && y && x !== y) { x.notSame = [...new Set([...(x.notSame || []), y.id])]; lib.dirty = true; }
      continue;
    }
    const keep = now(c.keep); const drop = now(c.drop);
    if (keep === drop || !lib.get(keep) || !lib.get(drop)) continue;
    for (const id of lib.merge(drop, keep, chapters)) changed.add(id);
    went.set(drop, keep); merged++;
  }
  return { merged, changed: [...changed] };
}

// Suggestions for draft notes: where a suggested source is one the library already has, cite that one instead of adding a copy.
export function useLibrary(proposal, lib, mapped = () => null) {
  const to = new Map();
  for (const [ref, s] of Object.entries(proposal.sources)) {
    if (lib.get(ref) || mapped(ref)) continue;
    const best = [...lib.items.values()].map((x) => ({ x, n: score(x, s) })).filter((m) => m.n >= 3).sort((p, q) => q.n - p.n || !!q.x.retrail - !!p.x.retrail)[0];
    if (best) to.set(ref, best.x.id);
  }
  for (const n of proposal.notes) for (const c of n.cites) if (to.has(c.source)) c.source = to.get(c.source);
  for (const ref of to.keys()) delete proposal.sources[ref];
  return to.size;
}
