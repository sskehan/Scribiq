// Look up a word, name or phrase across the whole book, see each use in its sentence,
// and change one use or all of them. Only the chapter text is searched and changed: notes
// and source details are left alone. A copy of each chapter is saved in Versions first.

import { $, modal, toast } from './common.js';
import { chapterHeading } from '../exporter.js';
import { escapeHtml } from '../util.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function termRegex(term) {
  const body = esc(String(term).trim()).replace(/\s+/g, '\\s+').replace(/['’]/g, "['’]");
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu');
}

// Walk the text of one chapter. Each match inside a single piece of text is reported in
// order; `replacer(index, matchedText)` may return new text to put in its place.
// Blocks that do not change keep their exact stored form.
export function scanChapter(html, term, replacer = null) {
  const lines = String(html || '').split('\n');
  const found = [];
  let idx = 0;
  const out = lines.map((line) => {
    if (!line.trim()) return line;
    const tpl = document.createElement('template');
    tpl.innerHTML = line;
    const blockText = tpl.content.textContent;
    const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
    const nodes = []; let n; let off = 0;
    while ((n = walker.nextNode())) { nodes.push({ node: n, start: off }); off += n.nodeValue.length; }
    let edited = false;
    for (const { node, start } of nodes) {
      const re = termRegex(term);
      let m;
      const parts = []; let last = 0; let nodeEdited = false;
      while ((m = re.exec(node.nodeValue))) {
        const at = start + m.index;
        found.push({ idx, match: m[0], before: blockText.slice(Math.max(0, at - 110), at), after: blockText.slice(at + m[0].length, at + m[0].length + 110) });
        const rep = replacer ? replacer(idx, m[0]) : null;
        parts.push(node.nodeValue.slice(last, m.index), rep == null ? m[0] : rep);
        if (rep != null) nodeEdited = true;
        last = m.index + m[0].length;
        idx++;
      }
      if (nodeEdited) { node.nodeValue = parts.join('') + node.nodeValue.slice(last); edited = true; }
    }
    if (!edited) return line;
    const wrap = document.createElement('div');
    wrap.appendChild(tpl.content);
    return wrap.innerHTML;
  });
  return { found, html: out.join('\n') };
}

export function findInBook(book, term) {
  const hits = [];
  if (!String(term).trim()) return hits;
  for (const id of book.order) {
    const ch = book.chapter(id);
    if (!ch) continue;
    for (const f of scanChapter(ch.html, term).found) hits.push({ chId: id, ...f });
  }
  return hits;
}

// For a lower-case search (a common word), keep a capital where the word began a sentence.
// A search typed with capitals (a name) is replaced exactly as typed.
function matchCase(newText, old) {
  if (!newText || !old) return newText;
  if (old === old.toUpperCase() && old.length > 1) return newText;
  return /^\p{Lu}/u.test(old) && /^\p{Ll}/u.test(newText) ? newText[0].toUpperCase() + newText.slice(1) : newText;
}

export async function changeInBook(book, hits, term, newText, which) {
  const byCh = new Map();
  for (const h of hits) if (!which || which.has(`${h.chId}:${h.idx}`)) { if (!byCh.has(h.chId)) byCh.set(h.chId, new Set()); byCh.get(h.chId).add(h.idx); }
  let n = 0;
  for (const [id, set] of byCh) {
    const ch = book.chapter(id);
    const r = scanChapter(ch.html, term, (i, m) => (set.has(i) ? (term === String(term).toLowerCase() ? matchCase(newText, m) : newText) : null));
    if (r.html === ch.html) continue;
    await book.snapshot(id, `before changing ${String(term).slice(0, 24)}`);
    ch.html = r.html;
    book.touch(id);
    n += set.size;
  }
  await book.saveDirty();
  return n;
}

export async function openWordContext(ctx, term) {
  const book = ctx.book();
  let changed = 0;
  let current = String(term || '').trim();
  const drawInto = (bd, close) => {
    const hits = findInBook(book, current);
    const chapters = [...new Set(hits.map((h) => h.chId))];
    $('#wc-body', bd).innerHTML = hits.length ? `
      <p class="help">${hits.length} use${hits.length === 1 ? '' : 's'} in ${chapters.length} chapter${chapters.length === 1 ? '' : 's'}. Chapter text only; notes are not changed. Words inside bold or italic runs that split the phrase are not found.</p>
      <div class="wc-change"><input id="wc-new" placeholder="Change to…" aria-label="Change to"><button class="btn primary" id="wc-all">Change all ${hits.length}</button></div>
      ${chapters.map((id) => `<div class="wc-ch"><b>${escapeHtml(chapterHeading(book.chapter(id)))}</b>${hits.filter((h) => h.chId === id).map((h) => `<div class="wc-hit"><div class="wc-ctx">…${escapeHtml(h.before)}<mark>${escapeHtml(h.match)}</mark>${escapeHtml(h.after)}…</div><div class="wc-act"><button class="btn small" data-open="${id}" data-m="${escapeHtml(h.match)}">Open</button><button class="btn small" data-one="${id}:${h.idx}">Change this one</button></div></div>`).join('')}</div>`).join('')}`
      : '<p>Not found in the chapter text.</p>';
    const val = () => $('#wc-new', bd).value;
    const go = async (which, label) => {
      const t = val().trim();
      if (!t) { $('#wc-new', bd).focus(); toast('Type what to change it to.', true); return; }
      const n = await changeInBook(book, hits, current, t, which);
      changed += n;
      toast(`${n} ${label} changed to “${t}”. The earlier chapter text is in Versions.`);
      if (which === null) current = t;
      drawInto(bd, close);
    };
    const all = $('#wc-all', bd); if (all) all.addEventListener('click', () => go(null, 'use' + (hits.length === 1 ? '' : 's')));
    for (const b of bd.querySelectorAll('[data-one]')) b.addEventListener('click', () => go(new Set([b.dataset.one]), 'use'));
    for (const b of bd.querySelectorAll('[data-open]')) b.addEventListener('click', () => { close(null); ctx.openAt(b.dataset.open, b.dataset.m); });
  };
  await modal({
    title: `In context · “${current}”`, wide: true,
    body: '<div id="wc-body"></div>',
    buttons: [{ label: 'Close', value: null }],
    onMount: (bd, close) => drawInto(bd, close),
  });
  if (changed && ctx.changed) ctx.changed();
}
