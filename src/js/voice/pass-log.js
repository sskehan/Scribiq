// The pass log: every Claude pass, Source check and check of your own text, kept in the book
// folder as passlog.json. Each entry records when it was run, its status, and the decision
// taken on each change, so changes you have not confirmed stay visible until you decide.
//
//   status  open       changes waiting for your decision (not confirmed)
//           merged     you merged it; undecided changes were kept as they were
//           discarded  you dropped it from the list (the chapter was not changed)
//           done       a Source check (nothing to merge)
//
// The pure functions take the log array; the ensure/add/update functions read and write the file.

import { PASSES } from './passes.js';

const FILE = 'passlog.json';
const cache = new WeakMap();

export function makeEntry({ chapterId, pass, reply, r = {}, baseHtml = null, now = new Date().toISOString() }) {
  const merge = !!PASSES[pass].merge;
  return {
    id: `${now.replace(/\D/g, '')}-${Math.random().toString(36).slice(2, 7)}`,
    chapterId,
    pass,
    label: PASSES[pass].label,
    status: merge ? 'open' : 'done',
    createdAt: now,
    updatedAt: now,
    reply,
    needs: r.needs || [],
    inference: r.inferenceAsFact || [],
    changes: r.changes || [],
    baseHtml: merge ? baseHtml : null,
    decisions: [],
  };
}

export function patchEntry(log, id, patch, now = new Date().toISOString()) {
  const e = log.find((x) => x.id === id);
  if (!e) return null;
  Object.assign(e, patch, { updatedAt: now });
  return e;
}

// Newest first.
export function entriesFor(log, chapterId) {
  return log.filter((e) => e.chapterId === chapterId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

// A saved review can only be continued if the chapter still reads as it did when the pass ran.
export function isCurrent(e, ch) {
  return e.baseHtml == null || e.baseHtml === ch.html;
}

export function countDecisions(e) {
  const d = e.decisions || [];
  return { accepted: d.filter((x) => x === 'accept').length, kept: d.filter((x) => x === 'reject').length, open: d.filter((x) => x === 'open').length };
}

export function unconfirmed(log, chapterId) {
  return log.filter((e) => e.status === 'open' && (chapterId == null || e.chapterId === chapterId));
}

export function fmtWhen(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// ---------- file ----------

export async function ensureLog(fsx, book) {
  if (cache.has(book)) return cache.get(book);
  let log = [];
  try {
    const v = JSON.parse(await fsx.readText(book.p(FILE)));
    if (Array.isArray(v)) log = v;
  } catch (e) { log = []; }
  // Earlier versions kept one pending review in pending-pass.json; move it into the log once.
  let legacy = null;
  try { legacy = JSON.parse(await fsx.readText(book.p('pending-pass.json'))); } catch (e) { legacy = null; }
  if (legacy && legacy.chapterId && legacy.reply && PASSES[legacy.pass] && !log.some((x) => x.legacySavedAt === legacy.savedAt)) {
    const e = makeEntry({ chapterId: legacy.chapterId, pass: legacy.pass, reply: legacy.reply, baseHtml: legacy.baseHtml, now: legacy.savedAt || new Date().toISOString() });
    e.decisions = legacy.decisions || [];
    e.legacySavedAt = legacy.savedAt || null;
    log.unshift(e);
    await save(fsx, book, log);
    await fsx.writeText(book.p('pending-pass.json'), 'null').catch(() => {});
  }
  cache.set(book, log);
  return log;
}

async function save(fsx, book, log) {
  cache.set(book, log);
  await fsx.writeText(book.p(FILE), JSON.stringify(log, null, 1));
  // Lets the chapter's Voice panel update its count of unconfirmed passes.
  if (typeof document !== 'undefined') document.dispatchEvent(new Event('passlog-changed'));
}

export async function addEntry(fsx, book, entry) {
  const log = await ensureLog(fsx, book);
  log.unshift(entry);
  await save(fsx, book, log);
  return entry;
}

export async function updateEntry(fsx, book, id, patch) {
  const log = await ensureLog(fsx, book);
  const e = patchEntry(log, id, patch);
  if (e) await save(fsx, book, log);
  return e;
}

export function forgetBook(book) { cache.delete(book); }
