// v0.7.0: importing ReTrail's "Save for Scribiq" file: the two apps' wording, new, changed, connected, merged, and bad files.
//   node tests/retrail-import.test.mjs
import fs from 'node:fs';
import { parseRetrailFile, toSource, planImport, applyPlan, replacedFields } from '../src/js/cite/retrail.js';
import { SourceLibrary } from '../src/js/cite/library.js';
import { tidyFields } from '../src/js/cite/tidy.js';
import { citeSource, bibEntry, end } from '../src/js/cite/chicago.js';
import { lintText } from '../src/js/cite/chicago-check.js';
import { renderChapterNotes } from '../src/js/cite/render.js';
import { chapterBibliography } from '../src/js/exporter.js';

let fails = 0; let n = 0;
const ok = (what, pass, detail = '') => { n++; if (!pass) { fails++; console.log(`FAIL ${what}\n  ${String(detail).slice(0, 500)}`); } };
const text = fs.readFileSync(new URL('./fixtures/retrail-references.json', import.meta.url), 'utf8');
const file = parseRetrailFile(text);
const copy = (x) => JSON.parse(JSON.stringify(x));
const newLib = (sources = []) => { const l = SourceLibrary.fromJSON({ sources: copy(sources) }); l.tidy = (t, f) => tidyFields(t, f); return l; };

// 1. Both apps word it the same. Short titles Scribiq works out for itself may differ for a long title with no short title of its own.
const pl = (h) => String(h ?? '(none)').replace(/<\/?em>/g, '*').replace(/&amp;/g, '&').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
const LONG = new Set(['History of the British Colonies', 'Australian Journal of Politics and History']);
for (const r of file.references) {
  const s = toSource(r); s.fields = tidyFields(s.type, s.fields);
  const got = { note: end(citeSource(s, 'full')), short: end(citeSource(s, 'short')), bib: bibEntry(s) };
  for (const k of ['note', 'short', 'bib']) { if (!(k === 'short' && LONG.has(r.title))) ok(`${r.title} ${k}`, pl(got[k]) === pl(r.check[k]), `${pl(r.check[k])}\n  ${pl(got[k])}`); ok(`${r.title} ${k} passes the Chicago check`, !lintText(got[k]).length, got[k]); }
}

// 2. Into an empty library, then again.
const add = (rows) => new Map(rows.filter((r) => r.status === 'new').map((r) => [r.ref.id, 'add']));
let lib = newLib(); let rows = planImport(lib, file.references);
ok('all new', rows.every((r) => r.status === 'new'), rows.map((r) => r.status));
applyPlan(lib, rows, add(rows)); ok('all added', lib.size === file.references.length);
const notes = JSON.stringify(lib.toJSON()); rows = planImport(lib, file.references);
ok('again: nothing to do', rows.every((r) => r.status === 'here')); applyPlan(lib, rows, new Map()); ok('again: nothing doubled or changed', JSON.stringify(lib.toJSON()) === notes);
ok('no notes came across', !/SECRET|"notes"/.test(notes));

// 3. Changed in ReTrail; in Scribiq; in both.
const gillRef = file.references.find((r) => /Plymouth: A New/.test(r.title));
const find = (l) => [...l.items.values()].find((s) => s.retrail && s.retrail.id === gillRef.id);
const changedRefs = copy(file.references); changedRefs.find((r) => r.id === gillRef.id).details.pub_date = '1966';
rows = planImport(lib, changedRefs); ok('only the one changed is offered', rows.filter((r) => r.status === 'changed').length === 1 && rows.filter((r) => r.status !== 'here').length === 1);
const before = copy(find(lib)); applyPlan(lib, rows, new Map()); ok('undecided: left alone', find(lib).fields.date === '1993');
ok('undecided: asked again', planImport(lib, changedRefs).some((r) => r.status === 'changed'));
find(lib).evidence = { note: 'mine' }; find(lib).fields.extra = 'my own detail';
rows = planImport(lib, changedRefs); applyPlan(lib, rows, new Map([[gillRef.id, 'replace']]));
ok('replaced: same id, evidence and my own detail kept', find(lib).id === before.id && find(lib).fields.date === '1966' && find(lib).evidence.note === 'mine' && find(lib).fields.extra === 'my own detail', JSON.stringify(find(lib)));
ok('replaced: then quiet', planImport(lib, changedRefs).every((r) => r.status === 'here'));
lib.update(find(lib).id, 'book', { ...find(lib).fields, publisher: 'Mine' }); rows = planImport(lib, changedRefs);
ok('changed only in Scribiq: not offered', rows.every((r) => r.status === 'here') && rows.find((r) => r.ref.id === gillRef.id).mine);
const again = copy(changedRefs); again.find((r) => r.id === gillRef.id).details.pub_date = '1970'; rows = planImport(lib, again);
ok('changed in both: asked', rows.find((r) => r.ref.id === gillRef.id).status === 'both'); applyPlan(lib, rows, new Map([[gillRef.id, 'keep']]));
ok('kept mine: unchanged, and not asked again', find(lib).fields.publisher === 'Mine' && find(lib).fields.date === '1966' && planImport(lib, again).every((r) => r.status === 'here'));
const blank = copy(again); delete blank.find((r) => r.id === gillRef.id).details.publisher; const row = planImport(lib, blank).find((r) => r.ref.id === gillRef.id);
ok('a detail taken out in ReTrail that I had changed is kept', replacedFields(row.src, row.inc).fields.publisher === 'Mine');

// 4. Connecting an old source: every note citing it keeps its number and uses the new details.
const old = [{ id: 'src-old', type: 'book', fields: { authors: 'Gill, C.', title: 'Plymouth', publisher: 'David & Charles', edition: '2nd', date: '1993' }, origin: 'zotero', transcriptions: [{ id: 't', text: 'x' }] },
  { id: 'src-arg', type: 'newspaper', fields: { title: 'Society for the Prevention of Cruelty to Animals', container: 'Argus', place: 'Melbourne', date: '1871-07-05', extra: 'p. 6' }, origin: 'zotero' },
  { id: 'src-other', type: 'vital', fields: { jurisdiction: 'GRO', recordType: 'certificate', persons: 'A' } }];
lib = newLib(old); rows = planImport(lib, file.references); const m = rows.filter((r) => r.status === 'match').map((r) => r.src.id).sort();
ok('finds the two it already has', JSON.stringify(m) === JSON.stringify(['src-arg', 'src-old']), JSON.stringify(m));
const ch = { html: '<p>a<sup class="nref" data-note="n1"></sup> b<sup class="nref" data-note="n2"></sup> c<sup class="nref" data-note="n3"></sup></p>', notes: [{ id: 'n1', cites: [{ sourceId: 'src-old', locator: '5' }] }, { id: 'n2', cites: [{ sourceId: 'src-arg' }] }, { id: 'n3', cites: [{ sourceId: 'src-old', locator: '9' }] }] };
applyPlan(lib, rows, new Map(rows.filter((r) => r.status === 'match').map((r) => [r.ref.id, 'replace'])));
let r = renderChapterNotes(ch, lib); ok('its notes follow', pl(r.notes.get('n1').html).startsWith('Crispin Gill, *Plymouth: A New History*, 2nd ed. (Devon Books, 1993), 5') && pl(r.notes.get('n3').html) === 'Gill, *Plymouth*, 9.' && r.notes.get('n3').num === 3, pl(r.notes.get('n1').html));
ok('full then short', r.notes.get('n1').kinds[0] === 'full' && r.notes.get('n3').kinds[0] === 'short');
ok('transcription kept; other source untouched', lib.get('src-old').transcriptions.length === 1 && JSON.stringify(lib.get('src-other')) === JSON.stringify(old[2]));
ok('chapter bibliography: each source once, in order', chapterBibliography(ch, lib).map(pl).map((x) => x.slice(0, 8)).join('|') === 'Gill, Cr|"Society', chapterBibliography(ch, lib).map(pl).join('\n'));
ok('an unprinted note is left out of it', chapterBibliography({ ...ch, html: '<p>a<sup class="nref" data-note="n2"></sup></p>' }, lib).length === 1);
lib = newLib(old); rows = planImport(lib, file.references); applyPlan(lib, rows, new Map(rows.filter((x) => x.status === 'match').map((x) => [x.ref.id, 'add'])));
ok('"They’re different": both kept', lib.get('src-old').fields.publisher === 'David & Charles' && lib.size === 5);

// 5. Merging a connected source, either way round, then importing again.
for (const flip of [false, true]) {
  lib = newLib(); rows = planImport(lib, [gillRef]); applyPlan(lib, rows, add(rows)); const mine = lib.add('book', { title: 'Something else' }); const g = find(lib);
  if (flip) lib.merge(mine.id, g.id, []); else lib.merge(g.id, mine.id, []);
  ok(`merged (${flip}): not added again`, lib.size === 1 && planImport(lib, [gillRef]).every((x) => x.status !== 'new'));
}
lib = newLib(); rows = planImport(lib, file.references.slice(0, 2)); applyPlan(lib, rows, add(rows)); { const [a, b] = [...lib.items.values()]; lib.merge(a.id, b.id, []); ok('two connected ones merged: neither added again', planImport(lib, file.references.slice(0, 2)).every((x) => x.status === 'here')); }

// 6. Files that must be refused, in plain words.
const bad = (what, t) => { let e = null; try { parseRetrailFile(t); } catch (x) { e = x; } ok(`refused: ${what}`, e && /ReTrail|Scribiq/.test(e.message), e && e.message); };
bad('not JSON', 'hello'); bad('cut short', text.slice(0, 900)); bad('another app', JSON.stringify([{ type: 'book' }])); bad('null', 'null');
bad('newer', JSON.stringify({ ...JSON.parse(text), format: 2 })); bad('no id', JSON.stringify({ ...JSON.parse(text), references: [{ kind: 'Book', title: 'x' }] })); bad('unknown kind', JSON.stringify({ ...JSON.parse(text), references: [{ id: '1', kind: 'Blog', title: 'x' }] })); bad('same id twice', JSON.stringify({ ...JSON.parse(text), references: [gillRef, gillRef] }));
ok('a byte-order mark is fine', parseRetrailFile(`\uFEFF${text}`).references.length === file.references.length);

console.log(fails ? `${fails} FAILED of ${n}` : `${n} checks passed`); if (fails) process.exitCode = 1;
