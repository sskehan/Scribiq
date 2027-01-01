// v0.8.0: ReTrail's records (certificates, registers, census, letters and the rest) as well as its references.
//   node tests/retrail-records.test.mjs
import fs from 'node:fs';
import { parseRetrailFile, toSource, planImport, applyPlan, replacedFields, pagesOf } from '../src/js/cite/retrail.js';
import { SourceLibrary } from '../src/js/cite/library.js';
import { tidyFields } from '../src/js/cite/tidy.js';
import { citeSource, bibEntry, end, sourceLabel } from '../src/js/cite/chicago.js';
import { lintText } from '../src/js/cite/chicago-check.js';
import { renderChapterNotes } from '../src/js/cite/render.js';
import { missingFields, TYPE } from '../src/js/cite/types.js';

let fails = 0; let n = 0; const ok = (what, pass, d = '') => { n++; if (!pass) { fails++; console.log(`FAIL ${what}\n  ${String(d).slice(0, 600)}`); } };
const text = fs.readFileSync(new URL('./fixtures/retrail-sources.json', import.meta.url), 'utf8'); const file = parseRetrailFile(text); const copy = (x) => JSON.parse(JSON.stringify(x));
const newLib = (s = []) => { const l = SourceLibrary.fromJSON({ sources: copy(s) }); l.tidy = (t, f) => tidyFields(t, f); return l; };
const pl = (h) => String(h ?? '(none)').replace(/<\/?em>/g, '*').replace(/&amp;/g, '&').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
const records = file.references.filter((r) => r.isRecord);
ok('records and references are both read', records.length > 15 && records.length < file.references.length);
for (const r of records) { // word for word as ReTrail has it
  const s = toSource(r); s.fields = tidyFields(s.type, s.fields); const got = [end(citeSource(s, 'full')), end(citeSource(s, 'short')), bibEntry(s)];
  [r.check.note, r.check.short, r.check.bib].forEach((w, i) => ok(`${r.record} ${i}`, pl(got[i]) === pl(w), `${pl(w)}\n  ${pl(got[i])}`));
  for (const g of got) ok(`${r.record} passes the Chicago check`, !lintText(g).length, g); ok('nothing reported missing', !missingFields(s).length); ok('has a name in lists', sourceLabel(s).text.length > 5);
}
// The certificates already in the library: the wrong page is put right, and the notes follow.
const gro = (id, persons, date, district, reference, recordType = 'certified copy of an entry in the Marriage Register') => ({ id, type: 'vital', fields: { jurisdiction: 'General Register Office (England and Wales)', recordType, persons, date, district, reference, shortTitle: 'x' }, evidence: { note: 'mine' } });
const old = [gro('m42', 'John Symonds Ellis and Bell Hetherington', '1842-08-30', 'Plymouth', 'September quarter 1842, vol. 9, p. 343'), gro('m46', 'Alan Stewart and Bell Ellis', '1846-01-05', 'The Parish Church, East Stonehouse', 'March quarter 1846, vol. 9, p. 343'),
  gro('d45', 'Mary Hetherington', '1845-03-10', 'East Stonehouse', 'March quarter 1845, vol. 9, p. 321', 'certified copy of an entry of death'), { id: 'bib', type: 'archival', fields: { description: 'Handwritten family records on "Christ coming to Judgment" engraving, extracted from Nuttall’s Family Bible (Liverpool, c. 1806)', repository: 'x' } }];
let lib = newLib(old); let rows = planImport(lib, file.references); const by = (id) => rows.find((r) => r.src && r.src.id === id);
ok('1846 is matched with 1846', by('m46')?.inc.fields.groPage === '555'); ok('1842 is matched with 1842, and with the certificate, not the church register', by('m42')?.inc.fields.groPage === '343' && by('m42').inc.type === 'vital'); ok('a death not in the file is left out of it', !by('d45')); ok('the Bible is offered', by('bib')?.status === 'match');
const ch = { html: '<p>a<sup class="nref" data-note="1"></sup>b<sup class="nref" data-note="2"></sup></p>', notes: [{ id: '1', cites: [{ sourceId: 'm46' }] }, { id: '2', cites: [{ sourceId: 'm46' }] }] };
const was = pl(renderChapterNotes(ch, lib).notes.get('1').html); applyPlan(lib, rows, new Map([[by('m42').ref.id, 'keep'], [by('m46').ref.id, 'replace']])); const m46 = lib.get('m46');
ok('replaced: the new page prints, the old one is gone from every box', /343/.test(was) && !JSON.stringify(m46.fields).includes('343') && pl(renderChapterNotes(ch, lib).notes.get('1').html).includes('09/555'), JSON.stringify(m46.fields));
ok('second use: ReTrail’s short note', pl(renderChapterNotes(ch, lib).notes.get('2').html) === 'Marriage certificate of Steuart and Ellis, 1846.', pl(renderChapterNotes(ch, lib).notes.get('2').html));
ok('same id, evidence kept', m46.evidence.note === 'mine'); ok('kept: not one letter of mine changed', JSON.stringify(lib.get('m42').fields) === JSON.stringify(old[0].fields)); ok('the one not in the file is untouched', JSON.stringify(lib.get('d45')) === JSON.stringify(old[2]));
rows = planImport(lib, file.references); ok('again: neither is asked about', [by('m42'), by('m46')].every((r) => r.status === 'here'));
const later = copy(file.references); { const r = later.find((x) => x.item?.gro?.page === '555'); r.item.gro.page = '556'; r.check.note = r.check.note.replace('555', '556'); } rows = planImport(lib, later); ok('corrected in ReTrail later: asked', by('m46').status === 'changed' && rows.filter((r) => r.status === 'changed').length === 1);
// The wording edited, or emptied, in Scribiq.
lib.update('m46', 'vital', { ...m46.fields, fullNote: 'My own words' }); rows = planImport(lib, later); ok('wording changed in both: asked', by('m46').status === 'both'); const noWords = { ...lib.get('m46').fields }; delete noWords.fullNote; ok('emptied: Scribiq words it itself', pl(citeSource({ type: 'vital', fields: noWords }, 'full')).includes('March quarter 1846, vol. 9, p. 555'));
ok('typed wording of an old source never survives a replacement by a worded book', !replacedFields({ type: 'other', fields: { fullNote: 'old', shortNote: 'old' } }, { type: 'book', fields: { title: 'T' } }).fields.fullNote);
// Everything in, twice. One reference is also a record.
lib = newLib(); rows = planImport(lib, file.references); ok('the same book as record and reference comes in once', rows.length === file.references.length - 1 && rows.filter((r) => r.also.length).length === 1 && !rows.some((r) => r.twin)); applyPlan(lib, rows, new Map(rows.map((r) => [r.ref.id, 'add']))); const size = lib.size; rows = planImport(lib, file.references); ok('twice: nothing to do', size === file.references.length - 1 && rows.every((r) => r.status === 'here')); ok('a book’s page is kept for its notes', [...lib.items.values()].some((s) => pagesOf(s).join() === '151'));
ok('every type is a real one', [...lib.items.values()].every((s) => TYPE[s.type]));
// The file from ReTrail v0.32.0 still works, and bad ones are refused.
ok('format 1 still read', parseRetrailFile(fs.readFileSync(new URL('./fixtures/retrail-references.json', import.meta.url), 'utf8')).references.length > 20);
const raw = JSON.parse(text); for (const [what, x] of [['format 3', { ...raw, format: 3 }], ['no records', { ...raw, records: undefined }], ['a record with no wording', { ...raw, records: [{ id: 'a', item: {} }] }], ['a record of no kind', { ...raw, records: [{ id: 'a', check: { note: 'x' } }] }], ['the same id twice', { ...raw, records: [raw.records[0], raw.records[0]] }]]) { let e; try { parseRetrailFile(JSON.stringify(x)); } catch (y) { e = y; } ok(`refused: ${what}`, e && /ReTrail/.test(e.message), e); }
console.log(fails ? `${fails} FAILED of ${n}` : `${n} checks passed`); if (fails) process.exitCode = 1;
