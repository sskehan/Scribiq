// Pass log and own-text comparison. Run: node --experimental-default-type=module tests/pass-log.test.mjs
import assert from 'node:assert/strict';
import { makeEntry, patchEntry, entriesFor, isCurrent, countDecisions, unconfirmed, ensureLog, addEntry, updateEntry } from '../src/js/voice/pass-log.js';
import { parseOwnText, citedSourceLines, chapterToMarked, blocksOf } from '../src/js/voice/passes.js';
import { alignBlocks } from '../src/js/voice/diff.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok  ', name); };

const ch = {
  id: 'c1', html: '<p>Hello there.<sup class="nref" data-note="n1"></sup></p>\n<p>Second paragraph.</p>',
  notes: [{ id: 'n1', cites: [] }],
};

ok('merge passes start open, source checks start done', () => {
  assert.equal(makeEntry({ chapterId: 'c1', pass: 'human', reply: 'x', baseHtml: ch.html, now: '2026-12-09T10:00:00.000Z' }).status, 'open');
  assert.equal(makeEntry({ chapterId: 'c1', pass: 'mine', reply: 'x', baseHtml: ch.html, now: '2026-12-09T10:00:00.000Z' }).status, 'open');
  const s = makeEntry({ chapterId: 'c1', pass: 'source', reply: 'x', r: { needs: ['a'] }, now: '2026-12-09T10:00:00.000Z' });
  assert.equal(s.status, 'done');
  assert.deepEqual(s.needs, ['a']);
  assert.equal(s.baseHtml, null);
});

ok('entries are kept newest first, per chapter, with the time they were checked', () => {
  const log = [
    makeEntry({ chapterId: 'c1', pass: 'flow', reply: 'a', baseHtml: ch.html, now: '2026-12-09T09:00:00.000Z' }),
    makeEntry({ chapterId: 'c2', pass: 'flow', reply: 'b', baseHtml: ch.html, now: '2026-12-09T11:00:00.000Z' }),
    makeEntry({ chapterId: 'c1', pass: 'ai', reply: 'c', baseHtml: ch.html, now: '2026-12-09T10:00:00.000Z' }),
  ];
  const mine = entriesFor(log, 'c1');
  assert.deepEqual(mine.map((e) => e.reply), ['c', 'a']);
  assert.equal(unconfirmed(log).length, 3);
  assert.equal(unconfirmed(log, 'c1').length, 2);
});

ok('decisions are counted; undecided ones are reported', () => {
  const e = makeEntry({ chapterId: 'c1', pass: 'mine', reply: 'x', baseHtml: ch.html });
  e.decisions = ['same', 'accept', 'reject', 'open', 'open'];
  assert.deepEqual(countDecisions(e), { accepted: 1, kept: 1, open: 2 });
});

ok('a saved review is continued only while the chapter is unchanged', () => {
  const e = makeEntry({ chapterId: 'c1', pass: 'human', reply: 'x', baseHtml: ch.html });
  assert.equal(isCurrent(e, ch), true);
  assert.equal(isCurrent(e, { ...ch, html: ch.html + '<p>New.</p>' }), false);
});

ok('patchEntry updates status and time; unknown ids change nothing', () => {
  const log = [makeEntry({ chapterId: 'c1', pass: 'flow', reply: 'a', baseHtml: ch.html, now: '2026-12-09T09:00:00.000Z' })];
  const e = patchEntry(log, log[0].id, { status: 'merged', mergedAt: '2026-12-09T12:00:00.000Z' }, '2026-12-09T12:00:01.000Z');
  assert.equal(e.status, 'merged');
  assert.equal(e.updatedAt, '2026-12-09T12:00:01.000Z');
  assert.equal(patchEntry(log, 'nope', { status: 'discarded' }), null);
});

// In-memory book folder with the same read/write surface as the app's file layer.
function memBook() {
  const files = new Map();
  const fsx = {
    readText: async (p) => { if (!files.has(p)) throw new Error('Not found: ' + p); return files.get(p); },
    writeText: async (p, c) => { files.set(p, c); },
  };
  return { files, fsx, book: { p: (f) => `/book/${f}` } };
}

await (async () => {
  const { files, fsx, book } = memBook();
  const log = await ensureLog(fsx, book);
  assert.deepEqual(log, []);
  const e = await addEntry(fsx, book, makeEntry({ chapterId: 'c1', pass: 'mine', reply: 'my words', baseHtml: ch.html }));
  await updateEntry(fsx, book, e.id, { decisions: ['accept'] });
  assert.ok(files.has('/book/passlog.json'), 'log written to passlog.json');
  // A fresh load (as after restarting the app) sees the same entry.
  const { fsx: fsx2, book: book2 } = { fsx, book: { p: book.p } };
  const again = JSON.parse(files.get('/book/passlog.json'));
  assert.equal(again[0].reply, 'my words');
  assert.deepEqual(again[0].decisions, ['accept']);
  console.log('     (log holds', again.length, 'entry; reloaded decisions', again[0].decisions.join(','), ')');
  void fsx2; void book2;
})().then(() => { n++; console.log('ok   log is written to passlog.json and reloads'); });

await (async () => {
  const { files, fsx, book } = memBook();
  files.set('/book/pending-pass.json', JSON.stringify({ chapterId: 'c1', pass: 'human', reply: 'old review', baseHtml: ch.html, decisions: ['open'], savedAt: '2026-12-08T08:00:00.000Z' }));
  const log = await ensureLog(fsx, book);
  assert.equal(log.length, 1);
  assert.equal(log[0].status, 'open');
  assert.equal(log[0].reply, 'old review');
  assert.equal(files.get('/book/pending-pass.json'), 'null', 'old pending review cleared once moved');
  await ensureLog(fsx, book);
  assert.equal(JSON.parse(files.get('/book/passlog.json')).length, 1, 'not imported twice');
  n++; console.log('ok   an earlier single pending review is moved into the log once');
})();

ok('own text: blank-line paragraphs compare equal to the chapter itself', () => {
  const r = parseOwnText('Hello there.[N1]\n\nSecond paragraph.', ch);
  assert.equal(r.ok, true);
  assert.equal(r.blocks.length, 2);
  assert.equal(r.blocks[1], '<p>Second paragraph.</p>');
  assert.equal(r.problems.length, 0, 'no warning when markers are kept');
});

ok('own text: single line breaks become separate paragraphs', () => {
  const r = parseOwnText('First line.\nSecond line.\nThird line.', ch);
  assert.equal(r.blocks.length, 3);
});

ok('own text: warns when the note markers are dropped', () => {
  const r = parseOwnText('Hello there.\n\nSecond paragraph.', ch);
  assert.equal(r.ok, true);
  assert.ok(r.problems.some((p) => /note markers/.test(p)));
});

ok('own text: empty input is not accepted', () => {
  assert.equal(parseOwnText('   \n  ', ch).ok, false);
});

ok('own text: markers in the chapter round-trip', () => {
  const { text } = chapterToMarked(ch);
  assert.match(text, /\[N1\]/);
});

ok('source check: sources already cited in the notes are listed as acknowledged', () => {
  const src = { id: 's1', type: 'book', fields: { authors: 'Stewart, John Ellis', title: 'Life on the Land', date: '1901', publisher: 'Test Press', place: 'Sydney' } };
  const lib = { get: (id) => (id === 's1' ? src : null) };
  const c2 = { ...ch, notes: [{ id: 'n1', cites: [{ sourceId: 's1', locator: '12' }] }, { id: 'n2', cites: [{ sourceId: 's1' }] }] };
  const lines = citedSourceLines(c2, lib, {});
  assert.equal(lines.length, 1, 'a source cited twice is listed once');
  assert.match(lines[0], /Life on the Land/);
  assert.doesNotMatch(lines[0], /<[a-z]/i);
});

ok('pasting the chapter back shows no changes, including quoted paragraphs', () => {
  const c = { id: 'c3', html: '<h2>One</h2>\n<p>He said "stay" and left.</p>\n<blockquote>"Stay where you are," he said.</blockquote>', notes: [] };
  const { text } = chapterToMarked(c);
  const ops = alignBlocks(blocksOf(c.html), parseOwnText(text, c).blocks);
  assert.deepEqual(ops.map((o) => o.type), ['same', 'same', 'same']);
});

ok('one edited sentence shows as exactly one change', () => {
  const c = { id: 'c4', html: '<p>The river ran high that winter and nobody could cross it.</p>\n<p>Second paragraph about the orchard.</p>', notes: [] };
  const edited = chapterToMarked(c).text.replace('nobody could cross it', 'no one could cross it');
  const ops = alignBlocks(blocksOf(c.html), parseOwnText(edited, c).blocks);
  assert.deepEqual(ops.map((o) => o.type), ['change', 'same']);
});

console.log(`\n${n} checks passed`);
