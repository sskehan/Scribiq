// The chapter editor: title, text, and the chapter's notes in the panel beside it.
// Stored HTML is kept to a small, predictable set of tags so the Word export,
// the checks and later stages can rely on it.

import { escapeHtml, newId, wordCount, htmlToText } from './util.js';
import { noteOrder } from './notes.js';
import { renderChapterNotes } from './cite/render.js';

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'HR', 'UL', 'OL', 'LI', 'TABLE', 'TR', 'TD', 'TH', 'SECTION', 'ARTICLE', 'PRE']);
const INLINE = { EM: 'em', I: 'em', STRONG: 'strong', B: 'strong' };
const attrEsc = (s) => String(s).replace(/[^a-zA-Z0-9\-_]/g, '');

function inlineHtml(node, opt) {
  let out = '';
  for (const c of node.childNodes) {
    if (c.nodeType === 3) { out += escapeHtml(c.nodeValue.replace(/​/g, '').replace(/ /g, ' ')); continue; }
    if (c.nodeType !== 1) continue;
    const t = c.tagName;
    if (t === 'SUP' && c.classList.contains('nref')) {
      const id = c.getAttribute('data-note');
      if (id && (!opt.known || opt.known.has(id))) out += `<sup class="nref" data-note="${attrEsc(id)}"></sup>`;
      else if (!id && c.getAttribute('data-n')) out += `<sup class="nref missing" data-n="${attrEsc(c.getAttribute('data-n'))}"></sup>`;
      continue;
    }
    if (t === 'SUP') { const h = inlineHtml(c, opt); if (h) out += `<sup>${h}</sup>`; continue; }
    if (INLINE[t]) {
      const h = inlineHtml(c, opt);
      if (h.trim()) out += `<${INLINE[t]}>${h}</${INLINE[t]}>`; else out += h;
      continue;
    }
    if (t === 'SPAN' && c.classList.contains('inf')) {
      const h = inlineHtml(c, opt);
      if (h.trim()) out += `<span class="inf">${h}</span>`;
      continue;
    }
    if (t === 'SPAN') {
      // Word/Google paste: keep italic/bold expressed as styles
      const st = c.getAttribute('style') || '';
      let h = inlineHtml(c, opt);
      if (/font-style:\s*italic/i.test(st) && h.trim()) h = `<em>${h}</em>`;
      if (/font-weight:\s*(bold|[6-9]00)/i.test(st) && h.trim()) h = `<strong>${h}</strong>`;
      out += h;
      continue;
    }
    if (t === 'BR') { out += '<br>'; continue; }
    if (t === 'STYLE' || t === 'SCRIPT' || t === 'META' || t === 'TITLE' || t === 'HEAD') continue;
    if (BLOCK_TAGS.has(t)) { out += inlineHtml(c, opt) + ' '; continue; }
    out += inlineHtml(c, opt);
  }
  return out;
}

function hasBlockChild(el) {
  for (const c of el.children) if (BLOCK_TAGS.has(c.tagName)) return true;
  return false;
}

// Any HTML (editor DOM or pasted) -> the app's clean block list.
export function cleanBlocks(root, opt = {}) {
  const out = [];
  let loose = '';
  const flushLoose = () => { if (loose.replace(/<br>/g, '').trim()) out.push(`<p>${loose.trim()}</p>`); loose = ''; };
  for (const c of root.childNodes) {
    if (c.nodeType === 3) { loose += escapeHtml(c.nodeValue.replace(/​/g, '')); continue; }
    if (c.nodeType !== 1) continue;
    const t = c.tagName;
    if (!BLOCK_TAGS.has(t)) { loose += inlineHtml({ childNodes: [c] }, opt); continue; }
    flushLoose();
    if (t === 'HR') { out.push('<hr class="scene">'); continue; }
    if (t === 'DIV' && c.classList.contains('ednote')) {
      const h = inlineHtml(c, opt).trim();
      if (h) out.push(`<div class="ednote">${h}</div>`);
      continue;
    }
    if (hasBlockChild(c) && t !== 'LI') { out.push(...cleanBlocks(c, opt)); continue; }
    const h = inlineHtml(c, opt).trim();
    if (!h.replace(/<br>/g, '').trim() && !/<sup class="nref/.test(h)) continue;
    const ai = c.classList && c.classList.contains('ai') ? ' class="ai"' : '';
    if (/^H[1-6]$/.test(t)) out.push(`<h2${ai}>${h.replace(/<\/?(strong|em)>/g, '')}</h2>`);
    else if (t === 'BLOCKQUOTE') out.push(`<blockquote${ai}>${h}</blockquote>`);
    else out.push(`<p${ai}>${h}</p>`);
  }
  flushLoose();
  return out;
}

export function cleanInline(el, opt = {}) { return inlineHtml(el, opt).trim(); }

// ---------------------------------------------------------------------------

export class ChapterEditor {
  constructor(pageEl, { notesPanel, scroller, showNotes, onMoved, onChange, onFirstChange, onNotesChanged, confirm, getBook, editNote, onAnchor }) {
    this.onAnchor = onAnchor || (() => {});
    this.page = pageEl;
    this.notesPanel = notesPanel; // the scrolling panel that holds #notes-area
    this.scroller = scroller;
    this.showNotes = showNotes || (() => true); // opens the Notes tab; false when the panel is hidden (Focus mode)
    this.onMoved = onMoved || (() => {});
    this.quietUntil = 0;
    if (scroller) scroller.addEventListener('scroll', () => this.followText());
    this.getBook = getBook || (() => null);
    this.editNote = editNote || (() => {});
    this.confirm = confirm || (async () => true);
    this.onChange = onChange;
    this.onFirstChange = onFirstChange;
    this.onNotesChanged = onNotesChanged;
    this.ch = null;
    this.noteSig = '';
  }

  load(ch, { hint } = {}) {
    this.ch = ch;
    this.noteSig = '';
    this.firstDone = false;
    this.lastRange = null;
    const isChapter = ch.kind === 'chapter';
    this.page.innerHTML = `
      ${hint || ''}
      <div class="chap-label">${isChapter ? `CHAPTER ${ch.number ?? ''}` : 'FRONT MATTER'}</div>
      <input id="title" aria-label="Chapter title" spellcheck="true" lang="en-AU">
      <div id="body" class="manuscript" contenteditable="true" spellcheck="true" lang="en-AU" aria-label="Chapter text"></div>`;
    this.notesPanel.querySelector('#notes-area').innerHTML = '<div id="notes-list"></div><div class="notes-ed" id="notes-ed"></div>';
    this.notesPanel.scrollTop = 0;
    this.movedIn = new Map(); // notes that came with text from another chapter: id -> { from: chapter id, note }
    this.titleEl = this.page.querySelector('#title');
    this.body = this.page.querySelector('#body');
    this.notesList = this.notesPanel.querySelector('#notes-list');
    this.notesEd = this.notesPanel.querySelector('#notes-ed');
    this.titleEl.value = ch.title || '';
    this.body.innerHTML = ch.html && ch.html.trim() ? ch.html : '<p><br></p>';
    for (const s of this.body.querySelectorAll('sup.nref')) s.setAttribute('contenteditable', 'false');
    for (const p of this.body.querySelectorAll('p')) if (!p.textContent && !p.querySelector('br,sup')) p.innerHTML = '<br>';
    for (const el of this.body.querySelectorAll('.ai')) el.title = 'Revised by Claude. Read it, then press Mark checked.';
    document.execCommand('defaultParagraphSeparator', false, 'p');

    this.titleEl.addEventListener('input', () => { this.first(); ch.title = this.titleEl.value; this.onChange('title'); });
    this.titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.focusStart(); } });
    this.body.addEventListener('input', () => this.bodyChanged());
    this.body.addEventListener('paste', (e) => this.paste(e));
    this.body.addEventListener('click', (e) => {
      const ref = e.target.closest('sup.nref');
      if (ref) this.goToNote(ref.getAttribute('data-note'));
    });
    this.body.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.altKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); this.addNote(); }
      if (e.ctrlKey && e.altKey && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); this.command('inference'); }
      const k = (e.key || '').toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); }
      else if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'y') { e.preventDefault(); this.redo(); }
    });
    this.body.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo') { e.preventDefault(); this.undo(); }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); this.redo(); }
    });
    // Scribiq's own undo history, so every change (typing, notes, scene breaks,
    // editorial notes, inference marks) can be undone with Ctrl+Z.
    this.hist = [];
    this.hpos = -1;
    clearTimeout(this.histTimer);
    this.renderNotes(true);
    this.renderEditorial();
    this.recordNow();
  }

  first() { if (!this.firstDone) { this.firstDone = true; this.onFirstChange && this.onFirstChange(); } }

  focusStart() {
    this.body.focus();
    const r = document.createRange();
    r.setStart(this.body, 0); r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }

  serialize() {
    const known = new Set(this.ch.notes.map((n) => n.id));
    return cleanBlocks(this.body, { known }).join('\n');
  }

  bodyChanged() {
    this.first();
    for (const s of this.body.querySelectorAll('sup.nref:not([contenteditable])')) s.setAttribute('contenteditable', 'false');
    this.ch.html = this.serialize();
    this.renderNotes();
    this.onChange('body');
    if (!this.restoring) { clearTimeout(this.histTimer); this.histTimer = setTimeout(() => this.recordNow(), 700); }
  }

  // ---------- undo / redo ----------
  caretOffset() {
    const s = getSelection();
    if (!s.rangeCount || !this.body.contains(s.anchorNode)) return null;
    const r = document.createRange();
    r.setStart(this.body, 0);
    r.setEnd(s.anchorNode, s.anchorOffset);
    return r.toString().length;
  }
  setCaret(off) {
    if (off == null) return;
    const w = document.createTreeWalker(this.body, NodeFilter.SHOW_TEXT);
    let n; let left = off;
    while ((n = w.nextNode())) {
      if (left <= n.nodeValue.length) { const r = document.createRange(); r.setStart(n, left); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return; }
      left -= n.nodeValue.length;
    }
  }
  recordNow() {
    clearTimeout(this.histTimer);
    if (!this.body) return;
    // (the browser adds empty style="" marks after a paste; they aren't a change)
    const state = { html: this.body.innerHTML.replace(/ style=""/g, ''), notes: JSON.stringify(this.ch.notes || []), caret: this.caretOffset() };
    const cur = this.hist[this.hpos];
    if (cur && cur.html === state.html && cur.notes === state.notes) { cur.caret = state.caret; return; }
    this.hist = this.hist.slice(0, this.hpos + 1);
    this.hist.push(state);
    if (this.hist.length > 300) this.hist.shift();
    this.hpos = this.hist.length - 1;
  }
  applyHist(state) {
    this.restoring = true;
    this.body.innerHTML = state.html;
    // Notes: keep their latest wording; bring back deleted ones; drop ones added since.
    const then = JSON.parse(state.notes);
    const now = new Map((this.ch.notes || []).map((n) => [n.id, n]));
    this.ch.notes = then.map((n) => now.get(n.id) || n);
    this.syncMoved();
    this.body.focus();
    this.setCaret(state.caret);
    this.noteSig = '';
    this.bodyChanged();
    this.renderNotes(true);
    this.onNotesChanged && this.onNotesChanged();
    clearTimeout(this.histTimer);
    state.html = this.body.innerHTML; // as redrawn (note numbers), so redo stays available
    state.notes = JSON.stringify(this.ch.notes || []);
    this.restoring = false;
  }
  canUndo() { return this.hpos > 0 || (this.hist[this.hpos] && this.hist[this.hpos].html !== (this.body && this.body.innerHTML)); }
  canRedo() { return this.hpos < this.hist.length - 1; }
  undo() {
    this.recordNow();
    if (this.hpos <= 0) { this.onChange('message', 'Nothing more to undo in this chapter. Older copies are under Versions.'); return; }
    this.hpos--;
    this.applyHist(this.hist[this.hpos]);
  }
  redo() {
    this.recordNow();
    if (this.hpos >= this.hist.length - 1) return;
    this.hpos++;
    this.applyHist(this.hist[this.hpos]);
  }

  // ---------- notes ----------
  renderNotes(force = false) {
    const ch = this.ch;
    const o = noteOrder(ch.html, ch.notes);
    // number the markers in the text
    for (const s of this.body.querySelectorAll('sup.nref')) {
      const id = s.getAttribute('data-note');
      if (id) {
        const n = o.number.get(id);
        s.setAttribute('data-num', n ? String(n) : '?');
        s.classList.toggle('broken', !n);
        s.title = n ? `Note ${n}` : 'This note was deleted';
      }
    }
    const book = this.getBook();
    const rendered = book ? renderChapterNotes(ch, book.lib, book.citeOpts).notes : new Map();
    const sig = o.order.join(',') + '|' + o.unused.map((n) => n.id).join(',') + '|' + ch.notes.length + '|' +
      [...rendered.values()].map((r) => (r.status === 'draft' ? 'd' : r.status + r.html)).join('~');
    document.querySelector('#notes-count').textContent = `${o.order.length}${o.unused.length ? ` + ${o.unused.length} unused` : ''}`;
    if (!force && sig === this.noteSig) return;
    this.noteSig = sig;
    const byId = new Map(ch.notes.map((n) => [n.id, n]));
    const keepScroll = this.notesPanel.scrollTop;
    const rows = [
      ...o.order.map((id, i) => ({ n: byId.get(id), num: i + 1, used: true })),
      ...o.unused.map((n) => ({ n, num: null, used: false })),
    ];
    const keepFocus = document.activeElement && document.activeElement.closest && document.activeElement.closest('.note');
    const focusId = keepFocus ? keepFocus.dataset.id : null;
    this.notesList.innerHTML = rows.length ? '' : '<p class="help">No notes yet. Put the cursor where a note belongs and press <b>Add note</b>.</p>';
    for (const r of rows) {
      const info = rendered.get(r.n.id) || { status: 'draft', html: r.n.html };
      const linked = info.status !== 'draft';
      const row = document.createElement('div');
      row.className = 'note' + (r.used ? '' : ' unused') + (linked ? ' linked' : ' draftnote');
      row.dataset.id = r.n.id;
      row.innerHTML = `
        <span class="n" title="${r.used ? 'Show where this note is in the text' : 'Not referenced in the text'}">${r.used ? r.num + '.' : '—'}</span>
        <div class="txtwrap">
          ${linked ? `<div class="txt rendered" tabindex="0" title="Click to see it in the text. Double-click to change it."></div>` : '<div class="txt" contenteditable="true" spellcheck="true" lang="en-AU"></div>'}
          ${linked ? '' : '<div class="note-state">Not yet linked to a source</div>'}
          ${r.n.editorial ? `<div class="note-ed">${r.n.editorial}</div>` : ''}
        </div>
        <span class="tools">
          <button class="btn small ${linked ? '' : 'accent'}" data-act="link">${linked ? 'Edit' : 'Link to source'}</button>
          ${r.used ? '' : '<button class="btn small" data-act="place" title="Put a marker for this note at the cursor position you last used">Place in text</button>'}
          <button class="icon-btn" data-act="del" aria-label="Delete note" title="Delete this note">✕</button>
        </span>`;
      const txt = row.querySelector('.txt');
      txt.innerHTML = linked ? info.html : (r.n.html || '');
      if (linked) {
        txt.addEventListener('click', () => { if (r.used) { if (!String(getSelection())) this.goToRef(r.n.id); } else this.editNote(r.n.id); });
        txt.addEventListener('dblclick', () => this.editNote(r.n.id));
        txt.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.editNote(r.n.id); });
      } else {
        txt.addEventListener('input', () => {
          this.first();
          r.n.html = cleanInline(txt);
          this.onChange('note');
        });
        txt.addEventListener('paste', (e) => {
          e.preventDefault();
          const t = (e.clipboardData.getData('text/plain') || '').replace(/\s*\n\s*/g, ' ');
          document.execCommand('insertText', false, t);
        });
        txt.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
      }
      row.querySelector('[data-act="link"]').addEventListener('click', () => this.editNote(r.n.id));
      row.querySelector('.n').addEventListener('click', () => r.used && this.goToRef(r.n.id));
      row.querySelector('[data-act="del"]').addEventListener('click', async () => {
        if (r.used && !(await this.confirm(`Delete note ${r.num}?`, 'Its number is removed from the text too. The earlier version is kept in Versions if you need it back.'))) return;
        this.deleteNote(r.n.id, r.used);
      });
      const place = row.querySelector('[data-act="place"]');
      if (place) place.addEventListener('click', () => this.placeNote(r.n.id));
      this.notesList.appendChild(row);
    }
    this.notesPanel.scrollTop = keepScroll;
    this.markVisible();
    if (focusId) {
      const el = this.notesList.querySelector(`.note[data-id="${focusId}"] .txt`);
      if (el) { el.focus(); const s = getSelection(); s.selectAllChildren(el); s.collapseToEnd(); }
    }
    this.onNotesChanged && this.onNotesChanged();
  }

  renderEditorial() {
    const list = this.ch.notesEditorial || [];
    this.notesEd.innerHTML = list.length ? '<p class="cap" style="margin-top:18px">Editorial notes from the notes section (not printed)</p>' : '';
    list.forEach((h, i) => {
      const d = document.createElement('div');
      d.className = 'ed';
      d.contentEditable = 'true';
      d.innerHTML = h;
      d.addEventListener('input', () => { this.first(); this.ch.notesEditorial[i] = cleanInline(d); this.onChange('note'); });
      this.notesEd.appendChild(d);
    });
  }

  rememberCaret() {
    const s = getSelection();
    if (s.rangeCount && this.body.contains(s.anchorNode)) this.lastRange = s.getRangeAt(0).cloneRange();
  }

  restoreCaret() {
    const s = getSelection();
    if (s.rangeCount && this.body.contains(s.anchorNode)) return true;
    if (this.lastRange && this.body.contains(this.lastRange.startContainer)) {
      this.body.focus();
      s.removeAllRanges(); s.addRange(this.lastRange);
      return true;
    }
    return false;
  }

  insertRef(id) {
    if (!this.restoreCaret()) return false;
    document.execCommand('insertHTML', false, `<sup class="nref" data-note="${attrEsc(id)}" contenteditable="false"></sup>`);
    return true;
  }

  addNote() {
    this.recordNow();
    const id = newId('n');
    this.ch.notes.push({ id, html: '' });
    if (!this.insertRef(id)) {
      this.ch.notes.pop();
      return 'Click in the text where the note belongs first.';
    }
    this.bodyChanged();
    this.recordNow();
    setTimeout(() => this.editNote(id, true), 30);
    return null;
  }

  placeNote(id) {
    if (!this.insertRef(id)) { this.onChange('message', 'Click in the text where the note belongs, then press Place in text.'); return; }
    this.bodyChanged();
  }

  deleteNote(id, used) {
    this.recordNow();
    this.ch.notes = this.ch.notes.filter((n) => n.id !== id);
    if (used) for (const s of this.body.querySelectorAll(`sup.nref[data-note="${attrEsc(id)}"]`)) s.remove();
    this.ch.html = this.serialize();
    this.renderNotes(true);
    this.onChange('note');
    this.recordNow();
  }

  // The notes for the lines on screen are marked, and the panel keeps up as you scroll.
  visibleNotes() {
    if (!this.scroller || !this.body) return [];
    const box = this.scroller.getBoundingClientRect();
    return [...this.body.querySelectorAll('sup.nref[data-note]')].filter((s) => { const r = s.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; }).map((s) => s.getAttribute('data-note'));
  }
  markVisible() {
    const ids = new Set(this.visibleNotes());
    for (const el of this.notesList.querySelectorAll('.note')) el.classList.toggle('inview', ids.has(el.dataset.id));
    return ids;
  }
  followText() {
    if (this.following) return;
    this.following = requestAnimationFrame(() => {
      this.following = 0;
      if (!this.notesList || !this.notesList.isConnected || !this.notesPanel.clientHeight) return;
      const ids = this.markVisible();
      const busy = Date.now() < this.quietUntil || this.notesPanel.contains(document.activeElement) && document.activeElement.isContentEditable;
      const first = !busy && [...this.notesList.querySelectorAll('.note')].find((el) => ids.has(el.dataset.id));
      if (first) this.notesPanel.scrollTop += first.getBoundingClientRect().top - this.notesPanel.getBoundingClientRect().top - 10;
    });
  }

  goToNote(id) {
    if (!this.showNotes()) { if (this.ch.notes.some((n) => n.id === id)) this.editNote(id); return; }
    const el = this.notesList.querySelector(`.note[data-id="${attrEsc(id || '')}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400);
  }

  goToRef(id) {
    const el = this.body.querySelector(`sup.nref[data-note="${attrEsc(id)}"]`);
    if (!el) return;
    this.quietUntil = Date.now() + 1200; // the note just pressed stays where it is
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400);
  }

  // ---------- formatting ----------
  currentBlock() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    let n = s.anchorNode;
    if (!this.body.contains(n)) return null;
    while (n && n.parentNode !== this.body) n = n.parentNode;
    return n && n.nodeType === 1 ? n : null;
  }

  command(cmd) {
    if (cmd === 'undo') return this.undo();
    if (cmd === 'redo') return this.redo();
    this.recordNow();
    if (!this.restoreCaret()) { this.focusStart(); }
    switch (cmd) {
      case 'bold': document.execCommand('bold'); break;
      case 'italic': document.execCommand('italic'); break;
      case 'p': this.unEd(); document.execCommand('formatBlock', false, 'p'); break;
      case 'h2': this.unEd(); document.execCommand('formatBlock', false, 'h2'); break;
      case 'quote': this.unEd(); document.execCommand('formatBlock', false, 'blockquote'); break;
      case 'scene': {
        const b = this.currentBlock();
        const hr = document.createElement('hr'); hr.className = 'scene';
        const p = document.createElement('p'); p.innerHTML = '<br>';
        if (b) { b.after(hr); hr.after(p); } else { this.body.append(hr, p); }
        const r = document.createRange(); r.setStart(p, 0); r.collapse(true);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        break;
      }
      case 'ednote': {
        const b = this.currentBlock();
        if (!b) break;
        let el;
        if (b.classList && b.classList.contains('ednote')) { el = document.createElement('p'); }
        else { el = document.createElement('div'); el.className = 'ednote'; }
        el.innerHTML = b.innerHTML || '<br>';
        b.replaceWith(el);
        const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r);
        break;
      }
      case 'note': { const msg = this.addNote(); if (msg) this.onChange('message', msg); return; }
      case 'inference': { const msg = this.toggleInference(); if (msg) { this.onChange('message', msg); return; } break; }
      case 'anchor': {
        const sel = getSelection();
        const text = sel && this.body.contains(sel.anchorNode) ? sel.toString().replace(/\s+/g, ' ').trim() : '';
        if (text.split(' ').length < 15) { this.onChange('message', 'Select a passage of at least a few sentences that shows your voice, then press Voice anchor.'); return; }
        this.onAnchor(text);
        return;
      }
      case 'checked': {
        const b = this.currentBlock();
        if (!b || !b.classList || !b.classList.contains('ai')) { this.onChange('message', 'Put the cursor in a paragraph marked “revised by Claude” first.'); return; }
        b.classList.remove('ai');
        break;
      }
    }
    this.bodyChanged();
    this.recordNow();
  }

  // Mark the selected words as inference (not printed), or unmark if the cursor is in one.
  toggleInference() {
    const sel = getSelection();
    if (!sel.rangeCount || !this.body.contains(sel.anchorNode)) return 'Select the words that are your inference first.';
    let n = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode;
    const inside = n.closest && n.closest('span.inf');
    if (inside && this.body.contains(inside)) {
      const frag = document.createDocumentFragment();
      while (inside.firstChild) frag.appendChild(inside.firstChild);
      inside.replaceWith(frag);
      return null;
    }
    if (sel.isCollapsed) return 'Select the words that are your inference first.';
    const r = sel.getRangeAt(0);
    const div = document.createElement('div');
    div.appendChild(r.cloneContents());
    if (div.querySelector('p,h2,blockquote,div,hr')) return 'Select words within one paragraph.';
    document.execCommand('insertHTML', false, `<span class="inf">${div.innerHTML}</span>`);
    for (const s2 of this.body.querySelectorAll('sup.nref')) s2.setAttribute('contenteditable', 'false');
    return null;
  }

  unEd() {
    const b = this.currentBlock();
    if (b && b.classList && b.classList.contains('ednote')) {
      const p = document.createElement('p'); p.innerHTML = b.innerHTML; b.replaceWith(p);
      const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    }
  }

  // ---------- notes that travel with their text ----------
  // Pasted text from another chapter brings its notes: moved if the text was cut, copied if it was copied.
  // Every number in the text has a note of its own, so a copy inside one chapter gets its own note too.
  adoptNotes(root) {
    const book = this.getBook();
    const sel = getSelection();
    const range = sel.rangeCount && this.body.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    const inText = new Set([...this.body.querySelectorAll('sup.nref[data-note]')].filter((s) => !(range && !range.collapsed && range.intersectsNode(s))).map((s) => s.getAttribute('data-note')));
    const mine = new Map(this.ch.notes.map((n) => [n.id, n]));
    const done = { moved: 0, copied: 0, lost: 0, from: new Set() };
    const copyOf = (n) => { const c = JSON.parse(JSON.stringify(n)); c.id = newId('n'); return c; };
    for (const s of root.querySelectorAll('sup.nref[data-note]')) {
      const id = s.getAttribute('data-note');
      if (mine.has(id)) {
        if (inText.has(id)) { const c = copyOf(mine.get(id)); this.ch.notes.push(c); s.setAttribute('data-note', c.id); done.copied++; } else inText.add(id);
        continue;
      }
      const from = book && book.order.map((x) => book.chapter(x)).find((c) => c !== this.ch && (c.notes || []).some((n) => n.id === id));
      if (!from) { done.lost++; continue; }
      const note = from.notes.find((n) => n.id === id);
      const c = copyOf(note);
      this.ch.notes.push(c);
      s.setAttribute('data-note', c.id);
      inText.add(c.id);
      done.from.add(from);
      if (String(from.html || '').includes(`data-note="${id}"`)) { done.copied++; continue; }
      if (!this.movedIn.size || ![...this.movedIn.values()].some((m) => m.from === from.id)) book.snapshot(from.id, 'before moving notes').catch(() => {});
      from.notes = from.notes.filter((n) => n.id !== id);
      this.movedIn.set(c.id, { from: from.id, note });
      book.touch(from.id);
      done.moved++;
    }
    return done;
  }
  // After undo or redo: a note is in this chapter or back in the one it came from, never in neither.
  syncMoved() {
    const book = this.getBook();
    const here = new Set(this.ch.notes.map((n) => n.id));
    for (const [id, m] of this.movedIn) {
      const from = book && book.chapter(m.from);
      if (!from) continue;
      const there = from.notes.some((n) => n.id === m.note.id);
      if (here.has(id) && there && !String(from.html || '').includes(`data-note="${m.note.id}"`)) { from.notes = from.notes.filter((n) => n.id !== m.note.id); book.touch(from.id); }
      if (!here.has(id) && !there) { from.notes.push(m.note); book.touch(from.id); }
    }
  }

  paste(e) {
    e.preventDefault();
    this.recordNow();
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    let out = '';
    let notes = null;
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      this.first();
      notes = this.adoptNotes(doc.body);
      const known = new Set(this.ch.notes.map((n) => n.id));
      const blocks = cleanBlocks(doc.body, { known });
      out = blocks.length === 1 && blocks[0].startsWith('<p>') ? blocks[0].slice(3, -4) : blocks.join('');
    } else if (text) {
      const paras = text.replace(/\r/g, '').split(/\n\s*\n|\n/).map((t) => t.trim()).filter(Boolean);
      out = paras.length === 1 ? escapeHtml(paras[0]) : paras.map((t) => `<p>${escapeHtml(t)}</p>`).join('');
    }
    // Marked as fixed first: the browser throws away an empty number at the end of pasted text otherwise.
    out = out.replace(/<sup class="nref/g, '<sup contenteditable="false" class="nref');
    if (out) document.execCommand('insertHTML', false, out);
    for (const s of this.body.querySelectorAll('sup.nref')) s.setAttribute('contenteditable', 'false');
    this.bodyChanged();
    this.recordNow();
    if (notes && (notes.from.size || notes.lost)) this.onMoved(notes);
  }

  subheadings() {
    return [...this.body.querySelectorAll('h2')].map((h, i) => ({ i, text: h.textContent.trim() })).filter((h) => h.text);
  }

  scrollToSubheading(i) {
    const h = this.body.querySelectorAll('h2')[i];
    if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  stats() {
    const words = wordCount(htmlToText(this.ch.html || ''));
    return { words };
  }
}
