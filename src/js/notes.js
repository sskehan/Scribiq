import { inferences, checkQuotes } from './cite/quotes.js';

// Note numbering: numbers come from the order references first appear in the text,
// so they always run 1, 2, 3… in reading order, whatever happens during editing.

export function noteOrder(html, notes) {
  const ids = [];
  const re = /data-note="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) if (!ids.includes(m[1])) ids.push(m[1]);
  const known = new Set(notes.map((n) => n.id));
  const order = ids.filter((id) => known.has(id));
  const number = new Map(order.map((id, i) => [id, i + 1]));
  const unused = notes.filter((n) => !number.has(n.id));
  const brokenRefs = ids.filter((id) => !known.has(id));
  const missingRefs = (html.match(/class="nref missing"/g) || []).length;
  const empty = notes.filter((n) => number.has(n.id) && !(n.cites && n.cites.length) && !n.commentOnly && !String(n.html || '').replace(/<[^>]+>/g, '').trim());
  return { order, number, unused, brokenRefs, missingRefs, empty };
}

// Issues to show for a chapter (plain words).
export function chapterIssues(ch, lib = null) {
  const o = noteOrder(ch.html || '', ch.notes || []);
  const issues = [];
  if (o.missingRefs) issues.push({ level: 'red', text: `${o.missingRefs} note number${o.missingRefs > 1 ? 's' : ''} in the text with no note` });
  if (o.brokenRefs.length) issues.push({ level: 'red', text: `${o.brokenRefs.length} note marker${o.brokenRefs.length > 1 ? 's' : ''} pointing to a deleted note` });
  if (o.empty.length) issues.push({ level: 'red', text: `${o.empty.length} empty note${o.empty.length > 1 ? 's' : ''} (note ${o.empty.map((n) => o.number.get(n.id)).join(', ')})` });
  if (o.unused.length) issues.push({ level: 'amber', text: `${o.unused.length} note${o.unused.length > 1 ? 's' : ''} not referenced in the text` });
  const drafts = (ch.notes || []).filter((n) => !(n.cites && n.cites.length) && !n.commentOnly).length;
  if (drafts) issues.push({ level: 'amber', text: `${drafts} note${drafts > 1 ? 's' : ''} not yet linked to a source`, kind: 'draft' });
  if (lib) {
    const gone = (ch.notes || []).filter((n) => (n.cites || []).some((c) => !lib.get(c.sourceId))).length;
    if (gone) issues.push({ level: 'red', text: `${gone} note${gone > 1 ? 's cite' : ' cites'} a deleted source` });
  }
  const inf = inferences(ch.html).filter((x) => !x.hedged).length;
  if (inf) issues.push({ level: 'amber', text: `${inf} inference${inf > 1 ? 's' : ''} without a hedging word (e.g. probably, perhaps, it seems)`, kind: 'inference' });
  if (lib) {
    const bad = checkQuotes(ch, lib).filter((q) => q.status === 'mismatch').length;
    if (bad) issues.push({ level: 'red', text: `${bad} quotation${bad > 1 ? 's do' : ' does'} not match the source's transcription`, kind: 'quote' });
  }
  const ai = (String(ch.html || '').match(/<(p|h2|blockquote) class="ai"/g) || []).length;
  if (ai) issues.push({ level: 'blue', text: `${ai} paragraph${ai > 1 ? 's' : ''} revised by Claude, not yet checked by you`, kind: 'ai' });
  const ed = (String(ch.html || '').match(/class="ednote"/g) || []).length + (ch.notesEditorial || []).length;
  if (ed) issues.push({ level: 'blue', text: `${ed} editorial note${ed > 1 ? 's' : ''} to resolve` });
  return issues;
}
