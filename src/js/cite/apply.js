// Applying a confirmed proposal (from the offline reader or from Claude) to the book.
// Only the notes you confirm are changed. The note's original draft text is kept on
// the note (n.draft) so you can always see what it said before.

import { markedToHtml } from './textutil.js';

// Turn temp ids into real sources (reusing identical ones already in the library).
export function materialise(proposal, lib, origin = 'draft', initial = {}) {
  const map = { ...initial };
  return {
    mapped(ref) { return map[ref] && lib.get(map[ref]) ? map[ref] : null; },
    map() { return { ...map }; },
    resolve(ref) {
      if (lib.get(ref)) return ref;
      if (map[ref] && lib.get(map[ref])) return map[ref];
      const s = proposal.sources[ref];
      if (!s) return null;
      const { src } = lib.addOrReuse(s.type, s.fields, origin);
      map[ref] = src.id;
      return src.id;
    },
  };
}

// Preview: what the note would become (no changes made).
export function previewNote(note, pn, proposal, lib) {
  const tempLib = {
    get: (id) => lib.get(id) || (proposal.sources[id] ? { id, ...proposal.sources[id] } : null),
  };
  const n = {
    ...note,
    cites: pn.cites.map((c) => ({ sourceId: c.source, locator: c.locator || '', prefix: c.prefix || '' })),
    comment: markedToHtml(pn.comment || ''),
    editorial: markedToHtml(pn.editorial || ''),
    commentOnly: !!pn.commentOnly,
  };
  return { note: n, lib: tempLib };
}

export function applyNote(ch, pn, resolver) {
  const n = (ch.notes || []).find((x) => x.id === pn.noteId);
  if (!n) return false;
  const cites = [];
  for (const c of pn.cites) {
    const id = resolver.resolve(c.source);
    if (!id) return false;
    cites.push({ sourceId: id, locator: c.locator || '', prefix: c.prefix || '' });
  }
  if (n.draft == null) n.draft = n.html || '';
  n.cites = cites;
  n.comment = markedToHtml(pn.comment || '');
  n.editorial = markedToHtml(pn.editorial || '');
  n.commentOnly = !!pn.commentOnly && !cites.length;
  return true;
}
