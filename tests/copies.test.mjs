// v0.8.1: a title cut short with dots, one book with several ReTrail records, likely copies, and suggestions for draft notes.
//   node tests/copies.test.mjs
import { planImport, applyPlan, alike, pagesOf } from '../src/js/cite/retrail.js';
import { SourceLibrary } from '../src/js/cite/library.js';
import { likelyCopies, mergeCopies, useLibrary } from '../src/js/cite/copies.js';
import { suggestForChapter } from '../src/js/cite/parse-note.js';
import { renderChapterNotes } from '../src/js/cite/render.js';
import { tidyFields } from '../src/js/cite/tidy.js';

let fails = 0; let n = 0; const ok = (what, pass, d = '') => { n++; if (!pass) { fails++; console.log(`FAIL ${what}\n  ${JSON.stringify(d)}`); } };
const newLib = () => { const l = new SourceLibrary(); l.tidy = (t, f) => tidyFields(t, f); return l; };
const pl = (h) => String(h).replace(/<\/?em>/g, '*');
const LONG = "A Report of the Trial of Arthur Hodge, Esquire, (Late One of the Members of His Majesty's Council for the Virgin-Islands) at the Island of Tortola, on the 25th April, 1811, and Adjourned to the 29th of the Same Month, for the Murder of His Negro Man Slave Named Prosper";
const CUT = 'A Report of the Trial of Arthur Hodge, Esquire . . . for the Murder of His Negro Man Slave Named Prosper';
const ref = { id: 'r1', kind: 'Book', title: LONG, authors: [{ family: 'Belisario', given: 'A. M.' }], details: { pub_date: '1812', pub_place: 'Middletown, CT', short_title: 'Trial of Arthur Hodge' }, url: 'https://www.loc.gov/item/97152675/' };
const rec = (id, page) => ({ id, isRecord: true, record: `Belisario ${page}`, printed: { ...ref, id: undefined, page }, check: { note: 'x', short: 'x', bib: 'x' } });
const draft = { authors: 'Belisario, A. M.', title: CUT, place: 'Middletown, Conn.', date: '1812', url: 'http://www.loc.gov/resource/llst.064' };
const all = (rows, c) => new Map(rows.map((r) => [r.ref.id, c]));

ok('dots: alike, either way round', alike(CUT, LONG) && alike(LONG, CUT) && alike(CUT.replace(' . . . ', '… '), LONG) && alike(CUT.replace('. . .', '[...]'), LONG));
ok('dots: pieces missing, out of order or too short are not', !alike('A Report of the Trial of Arthur Hodge . . . for Piracy', LONG) && !alike('For the Murder of His Negro Man . . . Report of the Trial', LONG) && !alike('A Report . . .', LONG) && !alike('. . .', LONG));

// The old one from the draft is recognised, and replaced in place.
let lib = newLib(); const old = lib.add('book', draft, 'draft'); let rows = planImport(lib, [ref]);
ok('the draft’s Belisario is matched', rows[0].status === 'match' && rows[0].src === old, rows[0].status);
applyPlan(lib, rows, all(rows, 'replace'));
const ch = { id: 'c1', html: [1, 2, 3].map((i) => `<sup class="nref" data-note="n${i}"></sup>`).join(''), notes: [['', 1], ['172-173', 2], ['185-186', 3]].map(([locator, i]) => ({ id: `n${i}`, cites: [{ sourceId: old.id, locator }] })) };
ok('its notes use ReTrail’s', pl(renderChapterNotes(ch, lib).notes.get('n2').html) === 'Belisario, *Trial of Arthur Hodge*, 172–73.', renderChapterNotes(ch, lib).notes.get('n2').html);

// One book, a reference and three records: one source.
const many = [rec('p2', '2'), rec('p3', '3'), ref, rec('p4', '4'), rec('p4b', '4')];
lib = newLib(); rows = planImport(lib, many); ok('one row, led by the reference', rows.length === 1 && rows[0].ref.id === 'r1' && rows[0].also.length === 4);
applyPlan(lib, rows, all(rows, 'add')); ok('one source, with every page', lib.size === 1 && pagesOf([...lib.items.values()][0]).sort().join() === '2,3,4', [...lib.items.values()]);
rows = planImport(lib, many); ok('again: nothing to do', rows.every((r) => r.status === 'here')); applyPlan(lib, rows, new Map()); ok('again: still one', lib.size === 1);
rows = planImport(lib, [...many, rec('p9', '9')]); ok('a record added later joins it', rows.every((r) => r.status === 'here') && rows.some((r) => r.relink)); applyPlan(lib, rows, new Map());
ok('with its page', lib.size === 1 && pagesOf([...lib.items.values()][0]).includes('9')); ok('and then it is quiet', planImport(lib, [...many, rec('p9', '9')]).every((r) => r.status === 'here' && !r.relink));
const ed2 = { ...ref, id: 'r2', details: { ...ref.details, pub_date: '1830' } }; const other = { ...ref, id: 'r3', authors: [{ family: 'Smith', given: 'J.' }] }; const vol2 = { ...ref, id: 'r4', details: { ...ref.details, column: 'vol. 2' } };
{ const r = planImport(newLib(), [ref, ed2, other, vol2]); ok('another year, author or volume stays separate', r.length === 4, r.map((x) => [x.ref.id, x.inc.fields, x.also.map((y) => y.id)])); }
const letter = (id, family) => ({ id, kind: 'Newspaper article', title: 'The Age', authors: [{ family, given: 'X.' }], details: { item_title: 'Cruelty to Animals', pub_date: '23 June 1874' } });
ok('two articles under one heading stay separate', planImport(newLib(), [letter('a', 'Smith'), letter('b', 'Tunks')]).length === 2);

// Both already here (what 0.8.0 did): found, and merged only when chosen.
lib = newLib(); const mine = lib.add('book', draft, 'draft'); const theirs = lib.add('book', { authors: 'Belisario, A. M.', title: LONG, place: 'Middletown, CT', date: '1812', shortTitle: 'Trial of Arthur Hodge' }, 'retrail'); theirs.retrail = { id: 'r1', type: 'book', fields: { ...theirs.fields } };
lib.add('book', { authors: 'Gill, Crispin', title: 'Plymouth', date: '1993' }); lib.add('book', { authors: 'Gill, Crispin', title: 'Plymouth', date: '1966' });
for (const x of ch.notes) x.cites[0].sourceId = mine.id;
let pairs = likelyCopies(lib, lib.usage([ch])); ok('one pair, ReTrail’s first; two editions are not copies', pairs.length === 1 && pairs[0].a === theirs && pairs[0].b === mine, pairs);
mergeCopies(lib, [{ different: [mine.id, theirs.id] }], [ch]); ok('marked different: not asked again, even after saving', likelyCopies(SourceLibrary.fromJSON(JSON.parse(JSON.stringify(lib.toJSON())))).length === 0 && lib.size === 4);
delete mine.notSame; const res = mergeCopies(lib, [{ keep: theirs.id, drop: mine.id }], [ch]);
ok('merged: notes follow, pages kept', res.merged === 1 && res.changed.join() === 'c1' && lib.size === 3 && ch.notes.every((x) => x.cites[0].sourceId === theirs.id) && ch.notes[1].cites[0].locator === '172-173');
lib = newLib(); const three = [1, 2, 3].map(() => lib.add('book', draft)); pairs = likelyCopies(lib); ok('three alike: three pairs', pairs.length === 3);
mergeCopies(lib, pairs.map((p) => ({ keep: p.a.id, drop: p.b.id })), []); ok('all merged into one', lib.size === 1, three.length);
lib = newLib(); for (const id of ['x', 'y']) { const s = lib.add('vital', { recordType: 'certified copy of an entry of death', persons: 'John Ellis', date: '3 May 1844' }); s.retrail = { id, type: 'vital', fields: {} }; } ok('two records separate in ReTrail are left alone', !likelyCopies(lib).length);

// A draft note for something already in the library cites the library's.
lib = newLib(); const keep = lib.add('book', { authors: 'Belisario, A. M.', title: LONG, date: '1812' }); const page = lib.add('website', { authors: '{The Editors of Encyclopaedia Britannica}', title: 'Yeoman', container: 'Encyclopaedia Britannica', date: '13 December 2024', url: 'https://www.britannica.com/topic/yeoman' });
const dc = { notes: [{ id: 'd1', html: `A. M. Belisario, <em>${CUT}</em> (Middletown, Conn., 1812), 12.` }, { id: 'd2', html: 'The Editors of Encyclopaedia Britannica, "Yeoman," <em>Encyclopaedia Britannica</em>, last modified December 13, 2024, https://www.britannica.com/topic/yeoman, accessed 8 July 2026.' }, { id: 'd3', html: 'Jane Doe, <em>Something New</em> (London, 1900), 4.' }] };
const prop = suggestForChapter(dc, lib); const had = useLibrary(prop, lib);
ok('two found in the library, the new one still new', had === 2 && prop.notes[0].cites[0].source === keep.id && prop.notes[0].cites[0].locator === '12' && prop.notes[1].cites[0].source === page.id && Object.keys(prop.sources).length === 1, prop);

console.log(fails ? `${fails} FAILED of ${n}` : `${n} checks passed`); if (fails) process.exitCode = 1;
