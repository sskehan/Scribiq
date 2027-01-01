// Turns a chapter's notes into printed note text, in reading order.
// A note is either:
//   linked   - one or more citations of sources in the library (+ optional comment)
//   comment  - a purely explanatory note with no source (marked on purpose)
//   draft    - text carried over from the Word draft, not yet linked to a source

import { citeSource, end, rich } from './chicago.js';
import { noteOrder } from '../notes.js';

export function noteStatus(n) {
  if (n.cites && n.cites.length) return 'linked';
  if (n.commentOnly) return 'comment';
  return 'draft';
}

function capFirst(html) {
  return html.replace(/^((?:<[^>]+>)*)([a-z])/, (m, tags, ch) => tags + ch.toUpperCase());
}

// Returns Map(noteId -> {num, html, status}) plus the reading order.
export function renderChapterNotes(ch, lib, opts = {}) {
  const o = noteOrder(ch.html || '', ch.notes || []);
  const byId = new Map((ch.notes || []).map((n) => [n.id, n]));
  const seen = new Set();
  const out = new Map();
  const render = (n, num) => {
    const status = noteStatus(n);
    let html = '';
    const kinds = []; // for each source cited: 'full' the first time in the chapter, 'short' after that
    if (status === 'linked') {
      const parts = n.cites.map((c) => {
        const src = lib.get(c.sourceId);
        if (!src) { kinds.push(null); return '<span class="missing-src">[source deleted]</span>'; }
        const kind = seen.has(src.id) ? 'short' : 'full';
        seen.add(src.id);
        kinds.push(kind);
        const s = citeSource(src, kind, c.locator, opts);
        return c.prefix ? `${rich(c.prefix)} ${s}` : s;
      });
      html = end(parts.join('; '));
      if (n.comment && n.comment.trim()) html += ' ' + end(n.comment.trim());
      html = capFirst(html);
    } else if (status === 'comment') {
      html = end((n.comment || '').trim());
    } else {
      html = (n.html || '').trim();
    }
    out.set(n.id, { num, html, status, kinds });
  };
  o.order.forEach((id, i) => render(byId.get(id), i + 1));
  for (const n of o.unused) render(n, null);
  return { notes: out, order: o.order, unused: o.unused };
}

export function countStatuses(ch) {
  const c = { linked: 0, comment: 0, draft: 0 };
  for (const n of ch.notes || []) c[noteStatus(n)]++;
  return c;
}
