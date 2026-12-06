// Before a finished export: everything still open in the book, chapter by chapter.

import { noteOrder } from './notes.js';
import { countStatuses } from './cite/render.js';
import { checkQuotes, inferences } from './cite/quotes.js';
import { chapterHeading } from './exporter.js';
import { chicagoCheck } from './cite/chicago-check.js';

export function preflight(book, voice) {
  const chapters = book.order.map((id) => book.chapter(id)).filter(Boolean);
  const rows = [
    { key: 'refs', level: 'red', label: 'Note numbers with no note, or pointing to a deleted note', fix: 'Open the chapter; problem notes show as “?”.' },
    { key: 'empty', level: 'red', label: 'Empty notes', fix: 'Type the note or remove its number.' },
    { key: 'gone', level: 'red', label: 'Notes citing a deleted source', fix: 'Link them to another source.' },
    { key: 'quotes', level: 'red', label: 'Quotations that do not match the source transcription', fix: 'See Quote check in the chapter.' },
    { key: 'chicago', level: 'red', label: 'Notes or source details that do not pass the Chicago 18th check', fix: 'Sources › Source check lists each one.' },
    { key: 'draft', level: 'amber', label: 'Notes not linked to a source (print as typed, not in the bibliography)', fix: 'Link notes to sources.' },
    { key: 'unused', level: 'amber', label: 'Notes not referenced in the text (left out of the book)', fix: 'Add the note number or delete the note.' },
    { key: 'inf', level: 'amber', label: 'Inference without a hedging word', fix: 'Add “probably”, “perhaps” or similar.' },
    { key: 'ai', level: 'amber', label: 'Paragraphs revised by Claude that you have not checked', fix: 'Read them, then Mark checked.' },
    { key: 'old', level: 'amber', label: 'Chapters revised under an older voice guide', fix: 'Run another pass, or leave as is.' },
    { key: 'ed', level: 'blue', label: 'Editorial notes (never printed)', fix: 'Resolve them, or leave them for later.' },
    { key: 'status', level: 'blue', label: 'Chapters not marked Final', fix: 'Set Status in the chapter panel.' },
  ];
  const count = Object.fromEntries(rows.map((r) => [r.key, { n: 0, chapters: [] }]));
  const add = (k, n, ch) => { if (n) { count[k].n += n; count[k].chapters.push(ch.id); } };
  for (const ch of chapters) {
    const o = noteOrder(ch.html || '', ch.notes || []);
    add('refs', o.missingRefs + o.brokenRefs.length, ch);
    add('empty', o.empty.length, ch);
    add('gone', (ch.notes || []).filter((n) => (n.cites || []).some((c) => !book.lib.get(c.sourceId))).length, ch);
    add('quotes', checkQuotes(ch, book.lib).filter((q) => q.status === 'mismatch').length, ch);
    add('draft', countStatuses(ch).draft, ch);
    add('unused', o.unused.length, ch);
    add('inf', inferences(ch.html || '').filter((x) => !x.hedged).length, ch);
    add('ai', (String(ch.html || '').match(/<(p|h2|blockquote) class="ai"/g) || []).length, ch);
    add('old', voice && ch.voiceVersion && ch.voiceVersion < voice.version ? 1 : 0, ch);
    add('ed', (String(ch.html || '').match(/class="ednote"/g) || []).length + (ch.notesEditorial || []).length, ch);
    add('status', ch.status === 'Final' ? 0 : 1, ch);
  }
  try {
    const cc = chicagoCheck(book);
    for (const n of cc.notes) if (n.rule !== 'draft' && n.rule !== 'empty') { const ch = book.chapter(n.chId); add('chicago', 1, ch); }
    for (const x of cc.sources) if (x.items.length) { count.chicago.n += x.items.length; }
  } catch (e) { /* the check never blocks an export */ }
  const list = rows.map((r) => ({ ...r, ...count[r.key], names: count[r.key].chapters.map((id) => { const ch = book.chapter(id); return ch.kind === 'chapter' ? `Ch ${ch.number}` : ch.title; }) }));
  return { rows: list, red: list.filter((r) => r.level === 'red' && r.n).length, amber: list.filter((r) => r.level === 'amber' && r.n).length, heading: chapterHeading };
}
