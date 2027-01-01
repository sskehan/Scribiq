// Scribiq - Stages 1-6 (family tree from webtrees added): writing and safety; sources in Chicago 18th style; evidence, transcriptions and quote checks.

import { fsx, inApp } from './fsapi.js';
import { Book } from './book.js';
import { Backups } from './backup.js';
import { ChapterEditor } from './editor.js';
import { importDocx } from './importer.js';
import { buildDocx, chapterHeading, PAGE_SIZES, BOOK_FONTS } from './exporter.js';
import { buildPrintHtml } from './print.js';
import { preflight } from './preflight.js';
import { chapterIssues, noteOrder } from './notes.js';
import { $, toast, busy, modal, confirmBox } from './ui/common.js';
import { noteDialog } from './ui/note-dialog.js';
import { createSourcesView, sourceCheck } from './ui/sources-view.js';
import { openConvert } from './ui/convert.js';
import { countStatuses } from './cite/render.js';
import { checkQuotes, inferences } from './cite/quotes.js';
import { loadVoice, saveVoice } from './voice/voice.js';
import { createVoiceView } from './ui/voice-view.js';
import { openPass, openPassHistory } from './ui/pass-review.js';
import { ensureLog, unconfirmed } from './voice/pass-log.js';
import { createFamilyView } from './ui/family-view.js';
import { loadFamily } from './family/store.js';
import { escapeHtml, debounce, joinPath, stamp, safeFileName, niceTime, wordCount, htmlToText, baseName } from './util.js';

const VERSION = '0.8.1';

const ICONS = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/></svg>',
};

const app = {
  book: null,
  backups: null,
  editor: null,
  currentId: null,
  sessionSnapped: new Set(),
  lastSnapAt: new Map(),
};

// ---------------------------------------------------------------- status
function renderStatus() {
  const el = $('#status');
  const b = app.book;
  if (!b) return;
  const s = b.saveState;
  const bk = app.backups.status();
  let text; let cls = '';
  if (!s.ok) { text = 'Not saved, retrying…'; cls = 'bad'; }
  else if (s.saving || b.dirty.size) { text = 'Saving…'; cls = 'saving'; }
  else text = 'Saved';
  if (app.backups.running) text += ' · Backing up…';
  else {
    text += ' · ' + bk.text;
    if (bk.level === 'bad') cls = 'bad';
  }
  el.className = cls;
  $('#status-text').textContent = text;
  el.title = !s.ok ? `Could not save: ${s.error}` : (app.backups.state && !app.backups.state.ok ? `Backup problem: ${app.backups.state.error}` : 'Everything saves automatically. Click for backups and settings.');
}

// ---------------------------------------------------------------- binder
function renumber() {
  let n = 0;
  for (const id of app.book.order) {
    const ch = app.book.chapter(id);
    if (ch.kind === 'chapter') {
      n++;
      if (ch.number !== n) { ch.number = n; app.book.touch(id); }
    }
  }
}

function renderBinder() {
  const list = $('#binder-list');
  list.innerHTML = '';
  for (const id of app.book.order) {
    const ch = app.book.chapter(id);
    const issues = chapterIssues(ch, app.book.lib);
    const lvl = issues.find((i) => i.level === 'red') ? 'red' : issues.find((i) => i.level === 'amber') ? 'amber' : issues.find((i) => i.level === 'blue') ? 'blue' : '';
    const item = document.createElement('div');
    item.className = 'bitem' + (id === app.currentId ? ' active' : '');
    item.draggable = true;
    item.dataset.id = id;
    item.tabIndex = 0;
    item.setAttribute('role', 'button');
    const oldVoice = app.voice && ch.voiceVersion && ch.voiceVersion < app.voice.version;
    item.innerHTML = `<span class="num">${ch.kind === 'chapter' ? ch.number : '·'}</span><span class="t">${escapeHtml(ch.title || 'Untitled')}</span>${oldVoice ? `<span class="vflag" title="Revised under voice guide v${ch.voiceVersion}; the guide is now v${app.voice.version}">v${ch.voiceVersion}</span>` : ''}${lvl ? `<span class="flag ${lvl}" title="${escapeHtml(issues.map((i) => i.text).join('\n'))}"></span>` : ''}`;
    item.addEventListener('click', () => openChapter(id));
    item.addEventListener('keydown', (e) => { if (e.key === 'Enter') openChapter(id); });
    item.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; });
    item.addEventListener('dragover', (e) => {
      e.preventDefault();
      const r = item.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      item.classList.toggle('drop-before', before); item.classList.toggle('drop-after', !before);
    });
    item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
    item.addEventListener('drop', async (e) => {
      e.preventDefault();
      const before = item.classList.contains('drop-before');
      item.classList.remove('drop-before', 'drop-after');
      const moving = e.dataTransfer.getData('text/plain');
      if (moving && moving !== id) {
        await app.book.move(moving, id, before);
        renumber();
        await app.book.saveDirty();
        renderBinder();
        if (app.currentId) $('.chap-label').textContent = labelFor(app.book.chapter(app.currentId));
      }
    });
    list.appendChild(item);
    if (id === app.currentId && app.editor) {
      for (const h of app.editor.subheadings()) {
        const s = document.createElement('div');
        s.className = 'subhead';
        s.textContent = h.text;
        s.addEventListener('click', () => app.editor.scrollToSubheading(h.i));
        list.appendChild(s);
      }
    }
  }
  if (app.book.missing && app.book.missing.length) {
    const warn = document.createElement('div');
    warn.className = 'issue red';
    warn.style.margin = '10px 4px';
    warn.textContent = `${app.book.missing.length} chapter file(s) could not be read. Restore them from Settings › Backups.`;
    list.appendChild(warn);
  }
}

const labelFor = (ch) => (ch.kind === 'chapter' ? `CHAPTER ${ch.number}` : 'FRONT MATTER');

// ---------------------------------------------------------------- side panel: Notes and Details
function showTab(name) {
  const notes = name !== 'details';
  $('#side-notes').classList.toggle('hidden', !notes);
  $('#side-details').classList.toggle('hidden', notes);
  $('#tab-notes').setAttribute('aria-selected', String(notes));
  $('#tab-details').setAttribute('aria-selected', String(!notes));
  localStorage.setItem('scribiq.sidetab', notes ? 'notes' : 'details');
  if (notes && app.editor && app.editor.body) app.editor.followText();
}

// The chapter's checks, and a dot on the Details tab when there is something to fix.
function drawIssues() {
  const ch = app.book.chapter(app.currentId);
  const box = $('#i-issues');
  if (!ch || !box) return;
  const issues = chapterIssues(ch, app.book.lib);
  box.innerHTML = issues.length ? issues.map((i) => `<div class="issue ${i.level}">${escapeHtml(i.text)}</div>`).join('') : '<div class="issue ok">No problems found</div>';
  const lvl = ['red', 'amber'].find((l) => issues.some((i) => i.level === l)) || '';
  $('#details-flag').className = `flag ${lvl}`;
  $('#details-flag').title = lvl ? 'Something to check in this chapter' : '';
}

async function renderInspector() {
  const ch = app.book.chapter(app.currentId);
  const el = $('#side-details');
  if (!ch) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <div class="field"><label for="i-status">Status</label>
      <select id="i-status">${['Draft', 'Revised', 'Final'].map((s) => `<option ${ch.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
    <div><p class="cap">Checks</p><div id="i-issues"></div></div>
    <div id="i-voice"></div>
    <div id="i-people"></div>
    <div id="i-quotes"></div>
    <div class="field"><label for="i-syn">Synopsis</label><textarea id="i-syn" rows="3" placeholder="A line or two on what this chapter covers">${escapeHtml(ch.synopsis || '')}</textarea></div>
    <div class="field"><label for="i-res">Research notes (private, never exported)</label><textarea id="i-res" rows="5" placeholder="Leads, questions, things to check">${escapeHtml(ch.research || '')}</textarea></div>
    <div>
      <p class="cap">Chapter</p>
      <label class="opt"><input type="checkbox" id="i-kind" ${ch.kind === 'chapter' ? 'checked' : ''}> Numbered chapter (untick for Preface, Introduction…)</label>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
        <button class="btn small" id="i-up">Move up</button><button class="btn small" id="i-down">Move down</button>
        <button class="btn small danger" id="i-del">Delete chapter</button>
      </div>
    </div>
    <div><p class="cap">Versions of this chapter</p><div id="i-vers"><p class="help">Loading…</p></div></div>`;
  const touch = () => { app.book.touch(ch.id); scheduleSave(); };
  drawIssues();
  drawLinkButton();
  drawVoiceBox();
  drawPeopleBox();
  drawQuoteCheck();
  $('#i-status').addEventListener('change', (e) => { ch.status = e.target.value; touch(); });
  $('#i-syn').addEventListener('input', (e) => { ch.synopsis = e.target.value; touch(); });
  $('#i-res').addEventListener('input', (e) => { ch.research = e.target.value; touch(); });
  $('#i-kind').addEventListener('change', async (e) => {
    ch.kind = e.target.checked ? 'chapter' : 'front';
    if (ch.kind === 'front') ch.number = null;
    touch(); renumber(); await app.book.saveDirty(); renderBinder();
    $('.chap-label').textContent = labelFor(ch);
  });
  const shift = async (d) => {
    const ord = app.book.order; const i = ord.indexOf(ch.id); const j = i + d;
    if (j < 0 || j >= ord.length) return;
    await app.book.move(ch.id, ord[j], d < 0);
    renumber(); await app.book.saveDirty(); renderBinder();
    $('.chap-label').textContent = labelFor(ch);
  };
  $('#i-up').addEventListener('click', () => shift(-1));
  $('#i-down').addEventListener('click', () => shift(1));
  $('#i-del').addEventListener('click', async () => {
    if (!(await confirmBox('Delete this chapter?', `“${escapeHtml(ch.title)}” goes to the Trash. You can bring it back from the Trash at any time.`, 'Move to Trash', 'danger'))) return;
    const ord = app.book.order; const i = ord.indexOf(ch.id);
    await app.book.trash(ch.id);
    renumber(); await app.book.saveDirty();
    const next = app.book.order[Math.max(0, i - 1)];
    if (next) openChapter(next); else showEmpty();
    renderBinder();
    toast('Chapter moved to the Trash.');
  });
  renderVersions();
}

async function renderVersions() {
  const box = $('#i-vers');
  if (!box) return;
  const id = app.currentId;
  const snaps = await app.book.listSnapshots(id).catch(() => []);
  if (id !== app.currentId || !$('#i-vers')) return;
  if (!snaps.length) { box.innerHTML = '<p class="help">Versions are saved automatically as you write.</p>'; return; }
  box.innerHTML = snaps.slice(0, 12).map((s) => `<div class="ver"><span class="when">${escapeHtml(niceTime(s.when))}<br><span class="why">${escapeHtml(s.reason)}</span></span><button class="btn small" data-f="${escapeHtml(s.file)}">View</button></div>`).join('')
    + (snaps.length > 12 ? `<p class="help">${snaps.length - 12} older versions are kept too.</p>` : '');
  for (const b of box.querySelectorAll('button[data-f]')) b.addEventListener('click', () => viewVersion(id, b.dataset.f));
}

async function viewVersion(id, file) {
  const old = await app.book.readSnapshot(id, file);
  const o = noteOrder(old.html || '', old.notes || []);
  const words = wordCount(htmlToText(old.html || ''));
  const body = `<p class="help">${escapeHtml(chapterHeading(old))} · ${words} words · ${o.order.length} notes</p>
    <div class="preview">${(old.html || '').replace(/<sup class="nref"[^>]*><\/sup>/g, (m) => { const id2 = /data-note="([^"]+)"/.exec(m); return `<sup>${id2 ? o.number.get(id2[1]) || '?' : '?'}</sup>`; })}</div>
    <p class="help">Restoring keeps your current text as a version too, so you can always switch back.</p>`;
  const ok = await modal({ title: 'Earlier version', wide: true, body, buttons: [{ label: 'Close', value: false }, { label: 'Restore this version', kind: 'primary', value: true }] });
  if (!ok) return;
  await app.book.saveDirty();
  const restored = await app.book.restoreSnapshot(id, file);
  renumber();
  await app.book.saveDirty();
  openChapter(restored.id);
  toast('Version restored. Your previous text is kept in Versions.');
}

// Quotations in this chapter, checked against the cited sources' transcriptions.
function drawQuoteCheck() {
  const box = $('#i-quotes');
  const ch = app.book && app.book.chapter(app.currentId);
  if (!box || !ch) return;
  const qs = checkQuotes(ch, app.book.lib);
  const infs = inferences(ch.html);
  if (!qs.length && !infs.length) { box.innerHTML = ''; return; }
  const label = { ok: ['ok', 'Matches the transcription'], mismatch: ['red', 'Does not match'], none: ['grey', 'No transcription yet'], nosource: ['grey', 'Note not linked to a source'], nonote: ['grey', 'No note after it'] };
  box.innerHTML = `${qs.length ? `<p class="cap">Quotations (${qs.length})</p>` + qs.map((q, i) => `<button class="qrow" data-q="${i}"><span class="chip ${label[q.status][0]}">${label[q.status][1]}</span><span class="qtext">“${escapeHtml(q.text.slice(0, 70))}${q.text.length > 70 ? '…' : ''}”</span>${q.status === 'mismatch' ? `<span class="qmiss">Not found: “${escapeHtml(String(q.missing).slice(0, 60))}”</span>` : ''}</button>`).join('') : ''}
    ${infs.length ? `<p class="cap" style="margin-top:12px">Inferences (${infs.length})</p>` + infs.map((x, i) => `<button class="qrow" data-i="${i}"><span class="chip ${x.hedged ? 'ok' : 'amber'}">${x.hedged ? 'Hedged' : 'No hedging word'}</span><span class="qtext">${escapeHtml(x.text.slice(0, 70))}</span></button>`).join('') : ''}`;
  const jump = (text) => {
    const body = $('#body');
    if (!body) return;
    const probe = text.slice(0, 30);
    const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const i = n.nodeValue.indexOf(probe.slice(0, Math.min(probe.length, n.nodeValue.length)));
      if (n.nodeValue.includes(probe) || (probe.length > 12 && n.nodeValue.includes(probe.slice(0, 12)))) {
        const el = n.parentElement; el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); return;
      }
    }
  };
  for (const b of box.querySelectorAll('[data-q]')) b.addEventListener('click', () => findInText(qs[+b.dataset.q].text));
  for (const b of box.querySelectorAll('[data-i]')) b.addEventListener('click', () => findInText(infs[+b.dataset.i].text));
}

// People from the family tree named in this chapter.
function drawPeopleBox() {
  const box = $('#i-people');
  const ch = app.book && app.book.chapter(app.currentId);
  if (!box || !ch) return;
  const tree = app.family && app.family.tree;
  if (!tree) { box.innerHTML = ''; return; }
  const seen = new Map();
  for (const m of tree.mentions(htmlToText(ch.html || ''))) {
    const p = m.ids.length === 1 ? tree.person(m.ids[0]) : tree.findPerson(m.text);
    if (p) seen.set(p.id, (seen.get(p.id) || 0) + 1);
  }
  const list = [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  box.innerHTML = `<p class="cap">People in this chapter</p>${list.length ? list.map(([id, n]) => `<a href="#" class="ppl" data-pid="${escapeHtml(id)}">${escapeHtml(tree.name(tree.person(id)))}<span>${escapeHtml(tree.lifespan(tree.person(id)))}</span></a>`).join('') : '<p class="help">No one from your tree is named in full yet.</p>'}`;
  for (const a of box.querySelectorAll('[data-pid]')) a.addEventListener('click', (e) => { e.preventDefault(); showView('family'); familyView.showPerson(a.dataset.pid); });
}

// Count the passes on this chapter that are not yet confirmed (from the pass log).
function refreshPassChip() {
  const ch = app.book && app.book.chapter(app.currentId);
  if (!ch) return;
  ensureLog(fsx, app.book).then((log) => {
    const el = $('#i-hist-n');
    if (!el || app.currentId !== ch.id) return;
    const n = unconfirmed(log, ch.id).length;
    el.innerHTML = n ? ` <span class="chip amber">${n} not confirmed</span>` : '';
  }).catch(() => {});
}
document.addEventListener('passlog-changed', refreshPassChip);

function drawVoiceBox() {
  const box = $('#i-voice');
  const ch = app.book && app.book.chapter(app.currentId);
  if (!box || !ch || !app.voice) return;
  const ai = (String(ch.html || '').match(/<(p|h2|blockquote) class="ai"/g) || []).length;
  const v = app.voice.version;
  const state = !ch.voiceVersion ? '<span class="chip grey">No Claude pass yet</span>' : ch.voiceVersion === v ? `<span class="chip ok">Revised under voice guide v${v}</span>` : `<span class="chip amber">Revised under v${ch.voiceVersion}; guide is now v${v}</span>`;
  box.innerHTML = `<p class="cap">Voice</p><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${state}<button class="btn small tb-claude" id="i-claude">Copy for Claude</button><button class="btn small" id="i-history">Pass history<span id="i-hist-n"></span></button>${ai ? `<button class="btn small" id="i-allchecked">Mark ${ai} as checked</button>` : ''}</div>`;
  $('#i-claude').addEventListener('click', () => openPass(passCtx, ch.id));
  $('#i-history').addEventListener('click', () => openPassHistory(passCtx, ch.id));
  refreshPassChip();
  const all = $('#i-allchecked');
  if (all) all.addEventListener('click', async () => {
    if (!(await confirmBox('Mark all as checked?', `This removes the “revised by Claude” tag from ${ai} paragraph${ai > 1 ? 's' : ''} in this chapter. Do it once you have read them yourself.`, 'Mark checked'))) return;
    ch.html = ch.html.replace(/<(p|h2|blockquote) class="ai"/g, '<$1');
    app.book.touch(ch.id); await app.book.saveDirty(); openChapter(ch.id);
  });
}

function drawLinkButton() {
  const box = $('#i-link');
  const ch = app.book && app.book.chapter(app.currentId);
  if (!box || !ch) return;
  const c = countStatuses(ch);
  box.innerHTML = c.draft ? `<button class="btn small accent" id="i-linkbtn" style="margin-bottom:8px">Link ${c.draft} note${c.draft > 1 ? 's' : ''} to sources</button>` : '';
  const b = $('#i-linkbtn');
  if (b) b.addEventListener('click', () => openConvert(viewCtx, ch.id));
}

// ---------------------------------------------------------------- views
let sourcesView = null;
const viewCtx = {
  book: () => app.book,
  root: null,
  openChapterAtNote: (chId, noteId) => {
    showView('write');
    openChapter(chId);
    if (noteId) setTimeout(() => { app.editor.goToRef(noteId); app.editor.goToNote(noteId); }, 60);
  },
  openConvert: (chId) => openConvert(viewCtx, chId || app.currentId),
  showSource: (id) => { showView('sources'); sourcesView.select(id); },
  refresh: () => refreshAll(),
  refreshQuiet: () => { renderBinder(); },
};

let voiceView = null;
let familyView = null;
let currentView = 'write';
const openAt = (chId, text) => { showView('write'); openChapter(chId); if (text) setTimeout(() => findInText(text), 150); };
function showView(v) {
  currentView = v;
  const other = v !== 'write';
  $('#sources-view').classList.toggle('hidden', v !== 'sources');
  $('#voice-view').classList.toggle('hidden', v !== 'voice');
  $('#family-view').classList.toggle('hidden', v !== 'family');
  $('#btn-family').textContent = v === 'family' ? 'Back to writing' : 'Family';
  for (const id of ['#binder', '#centre', '#inspector', '#split-left', '#split-right']) $(id).classList.toggle('hidden', other);
  $('#btn-sources').textContent = v === 'sources' ? 'Back to writing' : 'Sources';
  $('#btn-voice').textContent = v === 'voice' ? 'Back to writing' : 'Voice';
  $('#btn-simple').classList.toggle('hidden', other);
  if (v === 'sources') { if (!sourcesView) { viewCtx.root = $('#sources-view'); sourcesView = createSourcesView(viewCtx); } sourcesView.render(); }
  if (v === 'family') { if (!familyView) familyView = createFamilyView({ book: () => app.book, voice: () => app.voice, family: () => app.family, setFamily: (f) => { app.family = f; }, root: $('#family-view'), openAt, showSource: (id) => { showView('sources'); sourcesView.select(id); } }); familyView.render(); }
  if (v === 'voice') { if (!voiceView) voiceView = createVoiceView({ book: () => app.book, voice: () => app.voice, root: $('#voice-view'), refresh: () => refreshAll(), openAt, changed: () => { if (app.currentId) openChapter(app.currentId); refreshAll(); if (voiceView) voiceView.render(); } }); voiceView.render(); }
}
const inSources = () => currentView === 'sources';

const passCtx = {
  book: () => app.book,
  voice: () => app.voice,
  fsx,
  refresh: () => refreshAll(),
  reopen: (id) => openChapter(id),
  findInText: (t) => findInText(t),
};

// Scroll to a passage in the open chapter and flash it.
function findInText(text) {
  const body = $('#body');
  if (!body || !text) return;
  const probe = String(text).replace(/\s+/g, ' ').trim().slice(0, 30);
  const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n.nodeValue.includes(probe) || (probe.length > 12 && n.nodeValue.includes(probe.slice(0, 12)))) {
      const el = n.parentElement; el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); return true;
    }
  }
  toast('Could not find that exact wording in the chapter.');
  return false;
}

function refreshAll() {
  if (!app.book) return;
  if (app.editor && app.currentId && app.editor.ch) app.editor.renderNotes(true);
  renderBinder();
  const ch = app.book.chapter(app.currentId);
  if (ch && $('#i-issues')) {
    drawIssues();
    drawLinkButton();
    drawVoiceBox();
    drawQuoteCheck();
    renderVersions();
  }
  renderWordbar();
  renderStatus();
  if (inSources() && sourcesView) sourcesView.render();
}

async function editNote(id, isNew = false) {
  const ch = app.book.chapter(app.currentId);
  const n = ch && ch.notes.find((x) => x.id === id);
  if (!n) return;
  const saved = await noteDialog(app.book, ch, n);
  if (saved) {
    app.book.touch(ch.id);
    await app.book.saveDirty();
  } else if (isNew && !(n.cites || []).length && !(n.html || '').trim() && !n.commentOnly) {
    app.editor.deleteNote(id, true); // a new note that was cancelled: take its marker out again
  }
  if (app.book.lib.dirty) await app.book.saveSources();
  refreshAll();
  if (saved && !document.body.classList.contains('simple')) app.editor.goToNote(id);
}

// ---------------------------------------------------------------- editor
const scheduleSave = debounce(async () => {
  await app.book.saveDirty();
  renderStatus();
}, 900);

const refreshSide = debounce(() => {
  renderBinder();
  const ch = app.book.chapter(app.currentId);
  if (ch && $('#i-issues')) {
    drawIssues();
    drawLinkButton();
    drawVoiceBox();
    drawQuoteCheck();
  }
  renderWordbar();
}, 700);

function renderWordbar() {
  const ch = app.book.chapter(app.currentId);
  if (!ch) { $('#wordbar').innerHTML = ''; return; }
  const words = wordCount(htmlToText(ch.html || ''));
  let total = 0;
  for (const id of app.book.order) total += wordCount(htmlToText(app.book.chapter(id).html || ''));
  const o = noteOrder(ch.html || '', ch.notes || []);
  $('#wordbar').innerHTML = `<span>${words.toLocaleString('en-AU')} words in this chapter</span><span>${o.order.length} notes</span><span>${total.toLocaleString('en-AU')} words in the book</span><span style="margin-left:auto">Spelling: English (Australia)</span>`;
}

function hintHtml() {
  if (localStorage.getItem('scribiq.hint.editor')) return '';
  return `<div class="hint" id="hint-editor"><span>Everything saves as you type, and earlier versions are kept automatically (see <b>Details</b> on the right). Your notes are on the right: click a number to see its note, or a note to see its place in the text.</span><button class="btn small" id="hint-ok">Got it</button></div>`;
}

function openChapter(id) {
  const ch = app.book.chapter(id);
  if (!ch) return;
  if (app.editor && app.currentId && app.currentId !== id) app.book.saveDirty();
  app.currentId = id;
  localStorage.setItem(`scribiq.last.${app.book.meta.id}`, id);
  $('#centre').classList.remove('hidden');
  app.editor.load(ch, { hint: hintHtml() });
  $('.chap-label').textContent = labelFor(ch);
  const ok = $('#hint-ok');
  if (ok) ok.addEventListener('click', () => { localStorage.setItem('scribiq.hint.editor', '1'); $('#hint-editor').remove(); });
  $('#scroller').scrollTop = 0;
  renderBinder();
  renderInspector();
  renderWordbar();
}

function showEmpty() {
  app.currentId = null;
  $('#page').innerHTML = `<div class="empty-state"><h2>Your book is ready</h2><p>Import your Word draft, or add a first chapter.</p>
    <p><button class="btn primary big" id="e-import">Import Word draft</button> <button class="btn big" id="e-add">Add a chapter</button></p></div>`;
  $('#e-import').addEventListener('click', startImport);
  $('#e-add').addEventListener('click', addChapter);
  $('#side-details').innerHTML = '';
  $('#notes-area').innerHTML = '';
  $('#i-link').innerHTML = '';
  $('#notes-count').textContent = '';
  $('#wordbar').innerHTML = '';
  if (app.book) renderBinder();
}

async function addChapter() {
  const ch = app.book.newChapter({ title: 'New chapter' });
  await app.book.addChapter(ch, app.currentId);
  renumber();
  await app.book.saveDirty();
  openChapter(ch.id);
  setTimeout(() => { const t = $('#title'); t.focus(); t.select(); }, 30);
}

// ---------------------------------------------------------------- import
async function startImport() {
  const path = await fsx.pickDocx();
  if (!path) return;
  busy('Reading your Word draft…');
  let result;
  try {
    const bytes = await fsx.readBytes(path);
    result = await importDocx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), { JSZip: window.JSZip, DOMParser: window.DOMParser });
  } catch (e) {
    busy(null);
    modal({ title: 'Could not read that file', body: `<p>${escapeHtml(String(e.message || e))}</p><p class="help">Save it in Word as a .docx file and try again.</p>` });
    return;
  } finally { busy(null); }
  const { sections, warnings } = result;
  if (!sections.length) { modal({ title: 'Nothing found', body: '<p>No chapters were found in that file.</p>' }); return; }

  const tot = sections.reduce((a, s) => ({ words: a.words + s.check.words, notes: a.notes + s.check.notes, refs: a.refs + s.check.refs }), { words: 0, notes: 0, refs: 0 });
  const problems = sections.reduce((a, s) => a + s.check.missing.length + s.check.unused.length + s.check.dupes.length + s.check.blanks.length + (s.check.outOfOrder ? 1 : 0), 0);
  const rows = sections.map((s) => {
    const c = s.check; const chips = [];
    if (c.missing.length) chips.push(`<span class="chip red">Note number${c.missing.length > 1 ? 's' : ''} ${c.missing.join(', ')} in the text but not in the notes</span>`);
    if (c.blanks.length) chips.push(`<span class="chip red">Note ${c.blanks.join(', ')} is empty</span>`);
    if (c.unused.length) chips.push(`<span class="chip amber">Note${c.unused.length > 1 ? 's' : ''} ${c.unused.join(', ')} never referenced in the text</span>`);
    if (c.dupes.length) chips.push(`<span class="chip red">Note number ${c.dupes.join(', ')} used twice in the notes list</span>`);
    if (c.outOfOrder) chips.push('<span class="chip amber">Note numbers out of order in the text: they will be renumbered in reading order</span>');
    if (c.editorial) chips.push(`<span class="chip blue">${c.editorial} editorial note${c.editorial > 1 ? 's' : ''} kept, marked “not printed”</span>`);
    if (!chips.length) chips.push('<span class="chip ok">All notes linked</span>');
    return `<tr><td>${s.kind === 'chapter' ? s.number : '·'}</td><td>${escapeHtml(s.title)}</td><td>${c.words.toLocaleString('en-AU')}</td><td>${c.notes}</td><td>${chips.join('')}</td></tr>`;
  }).join('');
  const existing = app.book.order.length;
  const body = `
    <p>Your Word file has not been changed. Nothing is added to the book until you press <b>Finish import</b>.</p>
    <p><span class="chip grey">${sections.length} sections</span><span class="chip grey">${tot.words.toLocaleString('en-AU')} words</span><span class="chip grey">${tot.notes} notes</span><span class="chip ${problems ? 'amber' : 'ok'}">${problems ? `${problems} thing${problems > 1 ? 's' : ''} to check` : 'No problems found'}</span></p>
    ${warnings.length ? `<div class="issue amber">${warnings.map(escapeHtml).join('<br>')}</div>` : ''}
    ${existing ? `<div class="issue amber">This book already has ${existing} chapter${existing > 1 ? 's' : ''}. The imported sections will be added after them.</div>` : ''}
    <div style="max-height:52vh;overflow-y:auto;border:1px solid var(--line);border-radius:10px">
    <table class="grid"><thead><tr><th>Ch</th><th>Title</th><th>Words</th><th>Notes</th><th>Check</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="help">Problems are kept exactly as they are in your draft and shown in each chapter's Checks so you can fix them. Nothing is guessed.</p>`;
  const go = await modal({ title: 'Check the import', wide: true, body, buttons: [{ label: 'Cancel', value: false }, { label: 'Finish import', kind: 'primary', value: true }] });
  if (!go) return;
  busy('Adding chapters…');
  try {
    let firstId = null;
    for (const s of sections) {
      const ch = app.book.newChapter({ kind: s.kind, number: s.number, title: s.title, html: s.html, notes: s.notes, notesEditorial: s.notesEditorial, notesHeading: s.notesHeading });
      ch.importedFrom = baseName(path);
      app.book.chapters.set(ch.id, ch);
      app.book.meta.binder.push(ch.id);
      await app.book.writeChapter(ch);
      await app.book.snapshot(ch.id, 'as imported');
      if (!firstId) firstId = ch.id;
    }
    await app.book.saveMeta();
    renumber();
    await app.book.saveDirty();
    busy(null);
    openChapter(firstId);
    toast(`Imported ${sections.length} sections. A copy of each is saved in Versions as “as imported”.`, false, 6000);
    if (app.backups.configured) app.backups.run('after import').then(renderStatus);
  } catch (e) {
    busy(null);
    modal({ title: 'Import stopped', body: `<p>${escapeHtml(String(e))}</p><p class="help">Anything already added is saved. Nothing in your Word file was changed.</p>` });
  }
}

// ---------------------------------------------------------------- export
async function startExport() {
  await app.book.saveDirty();
  const chapters = app.book.order.map((id) => app.book.chapter(id));
  if (!chapters.length) { toast('There is nothing to export yet.'); return; }
  const withIssues = chapters.filter((c) => chapterIssues(c, app.book.lib).some((i) => i.level === 'red'));
  const drafts = chapters.reduce((a, c) => a + countStatuses(c).draft, 0);
  const pf = preflight(app.book, app.voice);
  const fin0 = { page: 'royal', font: 'Palatino Linotype', sizePt: 11, contents: true, rightHand: true, ...(app.book.meta.finish || {}) };
  const kinds = [
    ['draft', 'Draft for review', 'Word file on A4, double-spaced feel, with the option of editorial notes. For reading and marking up.'],
    ['word', 'Finished book (Word)', 'Book page size and font, contents page, page numbers, chapters on a new page. Ready for a printer or self-publishing.'],
    ['pdf', 'Finished book (PDF)', 'The same layout, opened in your web browser to save as a PDF.'],
  ];
  const body = `
    <div class="pass-grid x-kinds">${kinds.map(([k, l, d], i) => `<label class="pass-opt ${i === 0 ? 'on' : ''}"><input type="radio" name="x-kind" value="${k}" ${i === 0 ? 'checked' : ''}> <b>${l}</b><span>${d}</span></label>`).join('')}</div>
    <div class="field" style="margin:12px 0"><label for="x-author">Author name for the title page</label><input id="x-author" value="${escapeHtml(app.book.meta.author || '')}"></div>
    <div id="x-draft">
      <p class="cap">Notes</p>
      <label class="opt"><input type="radio" name="x-mode" value="endnotes" checked> Word endnotes, numbered from 1 in each chapter and printed at the end of that chapter (Chicago 18th)</label>
      <label class="opt"><input type="radio" name="x-mode" value="list"> Typed list at the end of each chapter (for programs other than Word)</label>
      <label class="opt"><input type="checkbox" id="x-ed"> Include editorial notes and unreferenced notes</label>
    </div>
    <div id="x-fin" class="hidden">
      <div class="x-fin-grid">
        <div class="field"><label for="x-page">Page size</label><select id="x-page">${Object.entries(PAGE_SIZES).map(([k, v]) => `<option value="${k}" ${fin0.page === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}</select></div>
        <div class="field"><label for="x-font">Font</label><select id="x-font">${BOOK_FONTS.map((f) => `<option ${fin0.font === f ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
        <div class="field"><label for="x-size">Text size</label><select id="x-size">${[10.5, 11, 11.5, 12].map((n) => `<option value="${n}" ${fin0.sizePt === n ? 'selected' : ''}>${n} pt</option>`).join('')}</select></div>
      </div>
      <label class="opt"><input type="checkbox" id="x-toc" ${fin0.contents ? 'checked' : ''}> Contents page</label>
      <label class="opt"><input type="checkbox" id="x-right" ${fin0.rightHand ? 'checked' : ''}> Start each chapter on a right-hand page, as printed books do</label>
      <p class="help" id="x-fin-help"></p>
      <p class="cap">Before you publish</p>
      ${pf.rows.filter((r) => r.n).length ? pf.rows.filter((r) => r.n).map((r) => `<div class="pf-row"><span class="chip ${r.level}">${r.n}</span><div><b>${escapeHtml(r.label)}</b><div class="help">${escapeHtml(r.names.slice(0, 8).join(', '))}${r.names.length > 8 ? ` and ${r.names.length - 8} more` : ''} · ${escapeHtml(r.fix)}</div></div></div>`).join('')
        : '<div class="issue ok">Everything is ready: every note is linked, checked and in place.</div>'}
      ${pf.red ? '<p class="help">You can still export; red items show as “?” or print as they are.</p>' : ''}
    </div>
    <div class="field" style="margin:12px 0"><label for="x-bib">Bibliography (the list of sources cited)</label><select id="x-bib">${[['chapter', 'At the end of each chapter, after its notes'], ['back', 'One list at the back of the book'], ['both', 'Both'], ['none', 'None']].map(([k, l]) => `<option value="${k}" ${(app.book.meta.bibPlace || 'chapter') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div id="x-draftwarn">
    ${drafts ? `<div class="issue amber">${drafts} note${drafts > 1 ? 's are' : ' is'} not yet linked to a source. ${drafts > 1 ? 'They print' : 'It prints'} exactly as typed in your draft and ${drafts > 1 ? 'are' : 'is'} not in the bibliography.</div>` : '<div class="issue ok">Every note is linked to a source.</div>'}
    ${withIssues.length ? `<div class="issue amber">${withIssues.length} chapter${withIssues.length > 1 ? 's have' : ' has'} note problems (shown with “?”): ${withIssues.map((c) => escapeHtml(chapterHeading(c))).join(', ')}.</div>` : ''}</div>
    <p class="help">Saved in the book's <b>exports</b> folder.</p>`;
  let opts = null;
  let kind = 'draft';
  const ok = await modal({ title: 'Export the book', wide: true, body, buttons: [{ label: 'Cancel', value: false }, { label: 'Export', kind: 'primary', value: true, action: (bd) => {
    kind = bd.querySelector('input[name=x-kind]:checked').value;
    opts = { author: $('#x-author', bd).value.trim(), bibliography: $('#x-bib', bd).value, cite: app.book.citeOpts };
    if (kind === 'draft') Object.assign(opts, { includeEditorial: $('#x-ed', bd).checked, notesMode: bd.querySelector('input[name=x-mode]:checked').value });
    else opts.finished = { page: $('#x-page', bd).value, font: $('#x-font', bd).value, sizePt: +$('#x-size', bd).value, contents: $('#x-toc', bd).checked, rightHand: $('#x-right', bd).checked };
  } }], onMount: (bd) => {
    const sync = () => {
      const k = bd.querySelector('input[name=x-kind]:checked').value;
      for (const l of bd.querySelectorAll('.x-kinds .pass-opt')) l.classList.toggle('on', l.querySelector('input').checked);
      $('#x-draft', bd).classList.toggle('hidden', k !== 'draft');
      $('#x-fin', bd).classList.toggle('hidden', k === 'draft');
      $('#x-draftwarn', bd).classList.toggle('hidden', k !== 'draft');
      $('#x-fin-help', bd).innerHTML = k === 'word'
        ? 'Notes are real Word endnotes at the end of each chapter. When you open the file, Word asks to <b>update fields</b>: choose <b>Yes</b> to fill in the contents page numbers.'
        : 'Scribiq opens the book in your web browser with the print window. Choose <b>Save as PDF</b>. Page numbers are already set and each chapter starts on a new page (web browsers can’t force a right-hand page; the Word export can). The contents page lists the chapters; for page numbers in the contents, export to Word and use <b>File › Save as › PDF</b> there.';
    };
    for (const r of bd.querySelectorAll('input[name=x-kind]')) r.addEventListener('change', sync);
    sync();
  } });
  if (!ok) return;
  if (opts.author !== app.book.meta.author) app.book.meta.author = opts.author;
  if (opts.finished) app.book.meta.finish = opts.finished;
  app.book.meta.bibPlace = opts.bibliography;
  await app.book.saveMeta();
  const title = safeFileName(app.book.meta.title);
  if (kind === 'pdf') {
    try {
      const { html } = buildPrintHtml(app.book.meta, chapters, app.book.lib, opts);
      const path = app.book.p('exports', `${title} for PDF ${stamp()}.html`);
      await fsx.writeText(path, html);
      await fsx.openPath(path);
      await modal({ title: 'Opening in your web browser', body: `<p>The finished book has opened in your web browser, with the print window.</p><ol class="steps"><li>For <b>Destination</b> (or Printer), choose <b>Save as PDF</b>.</li><li>Under <b>More settings</b>, set <b>Margins</b> to <b>Default</b> and untick <b>Headers and footers</b>.</li><li>Press <b>Save</b>, and save the PDF in your book's exports folder.</li></ol><p class="help">If nothing opened, double-click this file:</p><p class="savedpath">${escapeHtml(path)}</p>`, buttons: [{ label: 'Show in folder', left: true, action: () => { fsx.reveal(path); return false; } }, { label: 'Open it again', action: () => { fsx.openPath(path); return false; } }, { label: 'Done', kind: 'primary', value: true }] });
    } catch (e) { modal({ title: 'Export failed', body: `<p>${escapeHtml(String(e))}</p>` }); }
    return;
  }
  busy('Building the Word file…');
  try {
    const { data } = await buildDocx(app.book.meta, chapters, app.book.lib, opts, window.JSZip);
    const label = opts.finished ? 'FINISHED ' : opts.includeEditorial ? 'DRAFT ' : '';
    const name = `${title} ${label}${stamp()}.docx`;
    const path = app.book.p('exports', name);
    await fsx.writeBytes(path, data);
    busy(null);
    await savedFileDialog('Word file saved', path, 'Open in Word');
  } catch (e) {
    busy(null);
    modal({ title: 'Export failed', body: `<p>${escapeHtml(String(e))}</p>` });
  }
}

// Where an exported file went, with buttons to open it or show it in File Explorer.
async function savedFileDialog(title, path, openLabel) {
  await modal({
    title,
    body: `<p>Saved in your book's <b>exports</b> folder:</p><p class="savedpath">${escapeHtml(path)}</p><p class="help">Everything you export is kept there, inside your book folder (${escapeHtml(app.book.dir)}).</p>`,
    buttons: [
      { label: 'Show in folder', left: true, action: () => { fsx.reveal(path); return false; } },
      { label: 'Copy the location', action: async () => { try { await navigator.clipboard.writeText(path); toast('Location copied.'); } catch (e) { /* ignore */ } return false; } },
      { label: openLabel, kind: 'primary', action: () => { fsx.openPath(path); } },
    ],
  });
}

// ---------------------------------------------------------------- backups & settings
async function backupNow() {
  if (!app.backups.configured) { openSettings(); toast('Choose a backup folder first.'); return; }
  renderStatus();
  const r = await app.backups.run('manual');
  renderStatus();
  if (r.ok) toast(`Backed up ${r.files} files to ${r.path}`, false, 5000);
  else toast(`Backup failed: ${r.error}`, true, 8000);
}

async function openSettings() {
  const s = app.book.meta.settings;
  const st = app.backups.state;
  const body = `
    <div class="field" style="margin-bottom:10px"><label for="s-title">Book title</label><input id="s-title" value="${escapeHtml(app.book.meta.title)}"></div>
    <div class="field" style="margin-bottom:16px"><label for="s-author">Author</label><input id="s-author" value="${escapeHtml(app.book.meta.author || '')}"></div>
    <p class="cap">Book folder</p>
    <div class="pathbox" style="margin-bottom:16px"><div class="path">${escapeHtml(app.book.dir)}</div><button class="btn" id="s-openbook">Open in File Explorer</button><button class="btn" id="s-switch">Switch book…</button></div>
    <p class="cap">Backups</p>
    <div class="pathbox"><div class="path ${s.backupDir ? '' : 'empty'}" id="s-b1">${escapeHtml(s.backupDir || 'Not chosen yet')}</div><button class="btn" id="s-pick1">Choose</button></div>
    <p class="help" style="margin-bottom:10px">Pick a folder on the QNAP, e.g. a mapped drive or \\\\QNAP\\Backups.</p>
    <div class="pathbox"><div class="path ${s.backupDir2 ? '' : 'empty'}" id="s-b2">${escapeHtml(s.backupDir2 || 'Second place (optional), e.g. OneDrive')}</div><button class="btn" id="s-pick2">Choose</button><button class="btn" id="s-clear2">Clear</button></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px">
      <div class="field"><label for="s-every">Back up</label><select id="s-every">${[[30, 'Every 30 minutes'], [60, 'Every hour'], [120, 'Every 2 hours']].map(([v, l]) => `<option value="${v}" ${s.backupEveryMins == v ? 'selected' : ''}>${l} and on close</option>`).join('')}</select></div>
      <div class="field"><label for="s-keep">Keep backups for</label><select id="s-keep">${[14, 30, 90, 365].map((v) => `<option value="${v}" ${s.keepDays == v ? 'selected' : ''}>${v} days</option>`).join('')}</select></div>
    </div>
    <p class="help">${st ? (st.ok ? `Last backup: ${escapeHtml(niceTime(new Date(st.at)))}, ${st.files} files.` : `<span style="color:var(--red-d)">Last backup failed ${escapeHtml(niceTime(new Date(st.at)))}: ${escapeHtml(st.error)}</span>`) : 'No backup yet.'} The newest 5 backups are always kept.</p>
    <p class="cap" style="margin-top:18px">Citations (Chicago 18th)</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div class="field"><label for="c-date">Dates</label><select id="c-date"><option value="dmy" ${s.cite.dateStyle === 'dmy' ? 'selected' : ''}>23 June 1869</option><option value="mdy" ${s.cite.dateStyle === 'mdy' ? 'selected' : ''}>June 23, 1869</option></select></div>
    </div>
    <label class="opt"><input type="checkbox" id="c-place" ${s.cite.includePlace ? 'checked' : ''}> Include place of publication, e.g. (Tiverton: Devon Books, 1993). Optional in the 18th edition.</label>
    <label class="opt"><input type="checkbox" id="c-news" ${s.cite.bibNews !== false ? 'checked' : ''}> List newspaper articles in the bibliography</label>
    <label class="opt"><input type="checkbox" id="c-groups" ${s.cite.bibGroups ? 'checked' : ''}> Split the bibliography into archival and published sources</label>
    <label class="opt"><input type="checkbox" id="c-access" ${s.cite.accessDates === 'always' ? 'checked' : ''}> Always print access dates for online sources (normally only for newspapers, and sources with no date)</label>
    <label class="opt"><input type="checkbox" id="c-recshort" ${s.cite.recordShort === 'own' ? 'checked' : ''}> Use my own short titles for certificates, registers, census and probate records (otherwise Scribiq builds them the same way every time)</label>
    <p class="cap" style="margin-top:18px">House style for sources</p>
    <div class="field"><label for="h-rules">Always write these names the same way. One per line: <i>as written</i> =&gt; <i>use instead</i></label>
      <textarea id="h-rules" rows="3" placeholder="General Register Office (GRO) => General Register Office (England and Wales)">${escapeHtml((s.house && s.house.replacements || []).map((r) => `${r.find} => ${r.replace}`).join('\n'))}</textarea></div>
    <p class="help">Applied whenever a source is saved or imported. Scribiq also writes "vol.", "p.", "pp.", "fol." and "no." the same way everywhere, and splits GRO index references into quarter, year, volume and page. Use <b>Source check › Tidy all</b> to apply this to sources already in the library.</p>
    <p class="cap" style="margin-top:18px">Restore from a backup</p>
    <div id="s-list"><p class="help">Loading…</p></div>
    <p class="help" style="margin-top:14px">Scribiq ${VERSION}</p>`;
  const pending = { ...s };
  await modal({
    title: 'Settings and backups', body,
    buttons: [{ label: 'Back up now', left: true, action: async () => { await save(); await backupNow(); return false; } }, { label: 'Done', kind: 'primary', value: true, action: () => save() }],
    onMount: async (bd) => {
      $('#s-openbook', bd).addEventListener('click', () => fsx.reveal(app.book.dir));
      $('#s-switch', bd).addEventListener('click', () => { bd.querySelector('[data-x]').click(); setTimeout(switchBook, 50); });
      $('#s-pick1', bd).addEventListener('click', async () => { const p = await fsx.pickFolder('Choose the backup folder'); if (p) { pending.backupDir = p; $('#s-b1', bd).textContent = p; $('#s-b1', bd).classList.remove('empty'); } });
      $('#s-pick2', bd).addEventListener('click', async () => { const p = await fsx.pickFolder('Choose a second backup folder'); if (p) { pending.backupDir2 = p; $('#s-b2', bd).textContent = p; $('#s-b2', bd).classList.remove('empty'); } });
      $('#s-clear2', bd).addEventListener('click', () => { pending.backupDir2 = ''; $('#s-b2', bd).textContent = 'Second place (optional), e.g. OneDrive'; $('#s-b2', bd).classList.add('empty'); });
      const list = await app.backups.list().catch(() => []);
      $('#s-list', bd).innerHTML = list.length ? list.slice(0, 8).map((b) => `<div class="ver"><span class="when">${escapeHtml(niceTime(b.when))}</span><button class="btn small" data-p="${escapeHtml(b.path)}">Restore as a copy</button></div>`).join('') : '<p class="help">No backups found in the backup folder yet.</p>';
      for (const btn of bd.querySelectorAll('[data-p]')) btn.addEventListener('click', () => restoreBackup(btn.dataset.p));
    },
  });
  async function save() {
    const bd = $('#modal-root .backdrop:last-child');
    if (!bd) return;
    app.book.meta.title = $('#s-title', bd).value.trim() || app.book.meta.title;
    app.book.meta.author = $('#s-author', bd).value.trim();
    pending.backupEveryMins = +$('#s-every', bd).value;
    pending.keepDays = +$('#s-keep', bd).value;
    pending.house = { replacements: $('#h-rules', bd).value.split('\n').map((l) => l.split('=>')).filter((p) => p.length === 2 && p[0].trim() && p[1].trim()).map((p) => ({ find: p[0].trim(), replace: p[1].trim() })) };
    pending.cite = { ...pending.cite, dateStyle: $('#c-date', bd).value, includePlace: $('#c-place', bd).checked, bibNews: $('#c-news', bd).checked, bibGroups: $('#c-groups', bd).checked, accessDates: $('#c-access', bd).checked ? 'always' : 'needed', recordShort: $('#c-recshort', bd).checked ? 'own' : 'auto' };
    app.book.meta.settings = pending;
    await app.book.saveMeta();
    $('#booktitle').innerHTML = `${escapeHtml(app.book.meta.title)} <span class="caret">▾</span>`;
    renderStatus();
    refreshAll();
  }
}

async function restoreBackup(path) {
  const parent = app.book.dir.replace(/[\\/][^\\/]+[\\/]?$/, '');
  const dst = joinPath(parent, `${baseName(app.book.dir)} (restored ${stamp()})`);
  const ok = await confirmBox('Restore as a copy?', `The backup is copied to a new book folder:<br><b>${escapeHtml(dst)}</b><br><br>Your current book is not changed. You can open the copy, check it, and keep whichever you want.`, 'Restore copy');
  if (!ok) return;
  busy('Restoring…');
  try {
    await fsx.copyFolder(path, dst);
    busy(null);
    $('#modal-root').innerHTML = '';
    if (await confirmBox('Restored', `The copy is ready. Open it now?`, 'Open the copy')) await openBookAt(dst);
  } catch (e) { busy(null); toast(`Restore failed: ${e}`, true, 8000); }
}

async function openTrash() {
  const items = await app.book.listTrash();
  const body = items.length
    ? items.map((t) => `<div class="ver"><span class="when">${escapeHtml(chapterHeading(t.ch))}<br><span class="why">Deleted ${escapeHtml(niceTime(t.when))}</span></span><button class="btn small" data-f="${escapeHtml(t.file)}">Restore</button></div>`).join('')
    : '<p class="help">The Trash is empty.</p>';
  await modal({
    title: 'Trash', body,
    onMount: (bd, close) => {
      for (const b of bd.querySelectorAll('[data-f]')) b.addEventListener('click', async () => {
        const ch = await app.book.restoreFromTrash(b.dataset.f);
        renumber(); await app.book.saveDirty();
        close(null); openChapter(ch.id); toast('Chapter restored to the end of the book. Drag it where it belongs.');
      });
    },
  });
}

function openHelp() {
  modal({
    title: 'Quick guide', wide: false,
    body: `
    <p><b>Saving.</b> There is no Save button. Your writing saves about a second after you stop typing. The pill at the top right says <i>Saved</i>, and turns red if anything goes wrong.</p>
    <p><b>Versions.</b> Every chapter keeps earlier versions: when you start editing it, every ${app.book.meta.settings.snapshotEveryMins} minutes while you write, and whenever you press <b>Save version</b>. Open one from <b>Details</b> on the right to compare or restore.</p>
    <p><b>Backups.</b> The whole book is copied to your backup folder (e.g. the QNAP) every hour while you work and when you close Scribiq. <b>Back up now</b> does it straight away. Settings › Restore brings back any backup as a separate copy.</p>
    <p><b>Notes.</b> Put the cursor where a note belongs and press <b>Add note</b> (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd>). Numbers follow reading order automatically. Your notes are in the <b>Notes</b> tab on the right and keep up as you scroll. Click a number to see its note, or a note to see its place in the text. Press <b>Edit</b>, or double-click a note, to change it.</p>
    <p><b>Moving text.</b> Cut and paste text anywhere, including into another chapter. Its notes go with it, and every note is renumbered.</p>
    <p><b>Sources.</b> Every note can point to sources in your library (<b>Sources</b> at the top). Scribiq writes the note in Chicago 18th style: a full note the first time a source is cited in a chapter, a shortened note after that. Correct a source once and every note using it updates.</p>
    <p><b>Citing a source.</b> Press <b>Add note</b>, choose the source, type the page and press <kbd>Enter</kbd>. Sources already used in the chapter are at the top of the list.</p>
    <p><b>Sources from ReTrail.</b> In ReTrail, open Records and press <b>Save for Scribiq</b>. Here, open <b>Sources</b> and press <b>Import from ReTrail</b>. You see what is new, and are asked before anything is replaced. If the Sources screen says two sources look the same, press <b>Check for copies</b>.</p>
    <p><b>Linking your draft's notes.</b> Press <b>Link notes to sources</b> (right-hand panel, or on the Sources screen). Choose <b>Ask Claude</b> to have Claude read a chapter's notes (copy, paste into your Claude project, paste the reply back), or the offline suggestions. Every note is shown beside your draft before you confirm it.</p>
    <p><b>Inference.</b> Select words that are your interpretation and press <b>Inference</b> (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>I</kbd>). Nothing changes in print; Scribiq checks the sentence carries a word like <i>probably</i>, <i>perhaps</i> or <i>it seems</i>, so the reader can tell.</p>
    <p><b>Quotations.</b> Add a transcription to a source (Sources screen). Every quotation in your chapters that cites that source is then checked letter for letter; see <b>Details</b> on the right.</p>
    <p><b>Claude passes.</b> Press <b>Claude</b> in the toolbar, choose a pass (Flow, Human, AI check or Source check), copy, paste into a new chat in your Claude project, then paste the reply back. Every change is shown word by word with checks (lost notes, changed quotations, new names or numbers, US spelling, phrases you avoid). Only what you accept is merged, and a copy of the chapter is saved in Versions first.</p>
    <p><b>Voice guide.</b> <b>Voice</b> at the top holds your rules, style sheet, phrases to avoid and voice anchors (select a passage you like and press <b>Voice anchor</b>). Export the project pack to keep your Claude project in step.</p>
    <p><b>Editorial notes.</b> Amber boxes are your notes to yourself. They are never printed unless you export a draft copy.</p>
    <p><b>Focus mode</b> (<kbd>Ctrl</kbd>+<kbd>.</kbd>) hides the side panels.</p>
    <p><b>Chapters.</b> Drag chapters in the left panel to reorder. Numbers update by themselves. Deleted chapters go to the Trash.</p>`,
  });
}

// ---------------------------------------------------------------- open / create
async function openBookAt(dir) {
  busy('Opening your book…');
  try {
    if (app.backups) app.backups.stop();
    const book = await Book.open(dir);
    app.book = book;
    sourcesView = null;
    voiceView = null;
    familyView = null;
    app.voice = await loadVoice(book);
    app.family = await loadFamily(book);
    showView('write');
    app.backups = new Backups(book);
    localStorage.setItem('scribiq.lastBook', dir);
    rememberBook(dir, book.meta.title);
    const recovered = await book.recoverJournal();
    book.pruneSnapshots().catch(() => {});
    book.on((what) => { if (what === 'status' || what === 'dirty') renderStatus(); });
    showWorkspace();
    const last = localStorage.getItem(`scribiq.last.${book.meta.id}`);
    const first = book.order.includes(last) ? last : book.order[0];
    if (first) openChapter(first); else showEmpty();
    renderStatus();
    app.backups.start();
    if (recovered.length) modal({ title: 'Recovered your latest writing', body: `<p>Scribiq closed before these chapters reached the disk last time. The text has been recovered:</p><p><b>${recovered.map(escapeHtml).join('<br>')}</b></p><p class="help">The older saved copy is kept in Versions as “before recovery”.</p>` });
    if (!app.backups.configured) toast('Tip: choose a backup folder in Settings so your book is copied to the QNAP.', false, 7000);
  } catch (e) {
    showWelcome(`Could not open the book at ${dir}: ${e.message || e}`);
  } finally { busy(null); }
}

function showWorkspace() {
  $('#screen-root').innerHTML = '';
  $('#topbar').classList.remove('hidden');
  $('#workspace').classList.remove('hidden');
  $('#booktitle').innerHTML = `${escapeHtml(app.book.meta.title)} <span class="caret">▾</span>`;
  if (localStorage.getItem('scribiq.simple') === '1') document.body.classList.add('simple');
}

// ---------------------------------------------------------------- several books
function recentBooks() {
  try { return JSON.parse(localStorage.getItem('scribiq.recent') || '[]'); } catch (e) { return []; }
}
function rememberBook(dir, title) {
  const list = recentBooks().filter((b) => b.dir !== dir);
  list.unshift({ dir, title, at: new Date().toISOString() });
  localStorage.setItem('scribiq.recent', JSON.stringify(list.slice(0, 12)));
}
function forgetBook(dir) {
  localStorage.setItem('scribiq.recent', JSON.stringify(recentBooks().filter((b) => b.dir !== dir)));
}

// Save and back up the open book, then leave it.
async function closeCurrentBook() {
  if (!app.book) return true;
  busy('Saving and backing up this book…');
  try {
    await app.book.saveDirty();
    if (app.backups && app.backups.configured && app.book.changedSinceBackup !== false) await app.backups.run('switch').catch(() => {});
  } finally { busy(null); }
  if (app.backups) app.backups.stop();
  app.book = null; app.currentId = null;
  return true;
}

async function pickBookFolder() {
  const dir = await fsx.pickFolder('Choose your book folder');
  if (!dir) return null;
  if (!(await Book.isBookFolder(dir))) { toast('That folder does not hold a Scribiq book. Choose the folder that contains scribiq-book.json.', true, 7000); return null; }
  return dir;
}

async function switchBook() {
  const others = recentBooks().filter((b) => !app.book || b.dir !== app.book.dir);
  let choice = null;
  await modal({
    title: 'Your books', wide: false,
    body: `<p class="help">Each book is its own folder, with its own chapters, sources, voice guide, family tree and backups. Scribiq saves and backs up this book before switching.</p>
      ${app.book ? `<div class="bk-row cur"><div><b>${escapeHtml(app.book.meta.title)}</b><div class="help">${escapeHtml(app.book.dir)}</div></div><span class="chip ok">Open now</span></div>` : ''}
      ${others.map((b, i) => `<div class="bk-row"><div><b>${escapeHtml(b.title || 'Untitled')}</b><div class="help">${escapeHtml(b.dir)}</div></div><button class="link" data-forget="${i}" title="Remove from this list (the book itself is not touched)">Remove</button><button class="btn small primary" data-open="${i}">Open</button></div>`).join('')}`,
    buttons: [
      { label: 'Open a book folder…', left: true, action: async () => { const d = await pickBookFolder(); if (!d) return false; choice = { open: d }; } },
      { label: 'Start a new book', action: () => { choice = { setup: true }; } },
      { label: 'Close', kind: 'primary', value: null },
    ],
    onMount: (bd, close) => {
      for (const b of bd.querySelectorAll('[data-open]')) b.addEventListener('click', () => { choice = { open: others[+b.dataset.open].dir }; close(null); });
      for (const b of bd.querySelectorAll('[data-forget]')) b.addEventListener('click', () => { forgetBook(others[+b.dataset.forget].dir); b.closest('.bk-row').remove(); });
    },
  });
  if (!choice || (choice.open && app.book && choice.open === app.book.dir)) return;
  if (choice.open && !(await Book.isBookFolder(choice.open).catch(() => false))) { toast('That book is no longer where it was. Use Open a book folder… to find it.', true, 7000); return; }
  await closeCurrentBook();
  if (choice.setup) { $('#topbar').classList.add('hidden'); $('#workspace').classList.add('hidden'); showSetup(); }
  else await openBookAt(choice.open);
}

function showWelcome(message = '') {
  $('#topbar').classList.add('hidden');
  $('#workspace').classList.add('hidden');
  $('#screen-root').innerHTML = `<div class="screen"><div class="welcome">
    <h1>Welcome to Scribiq</h1>
    <p class="lead">A writing desk for your family history book.</p>
    ${message ? `<div class="issue red">${escapeHtml(message)}</div>` : ''}
    <div class="choices">
      <button class="choice" id="w-new"><b>Start a new book</b><span>Set up a book folder and backups, then import your Word draft.</span></button>
      <button class="choice" id="w-open"><b>Open a book</b><span>Choose a folder that already holds a Scribiq book.</span></button>
    </div>
    ${recentBooks().length ? `<p class="cap" style="margin-top:22px">Recent books</p>${recentBooks().map((b, i) => `<button class="bk-row bk-btn" data-recent="${i}"><div><b>${escapeHtml(b.title || 'Untitled')}</b><div class="help">${escapeHtml(b.dir)}</div></div><span class="btn small">Open</span></button>`).join('')}` : ''}
    ${inApp ? '' : '<p class="help" style="margin-top:18px">Test mode: running in a browser, nothing is written to disk.</p>'}
  </div></div>`;
  $('#w-new').addEventListener('click', showSetup);
  for (const b of document.querySelectorAll('[data-recent]')) b.addEventListener('click', async () => {
    const r = recentBooks()[+b.dataset.recent];
    if (await Book.isBookFolder(r.dir).catch(() => false)) openBookAt(r.dir);
    else showWelcome(`“${r.title}” is no longer at ${r.dir}. Use Open a book to find it.`);
  });
  $('#w-open').addEventListener('click', async () => {
    const dir = await fsx.pickFolder('Choose your book folder');
    if (!dir) return;
    if (!(await Book.isBookFolder(dir))) { showWelcome('That folder does not hold a Scribiq book. Choose the folder that contains scribiq-book.json.'); return; }
    openBookAt(dir);
  });
}

function showSetup() {
  const st = { parent: '', backup: '' };
  $('#screen-root').innerHTML = `<div class="screen"><div class="welcome">
    <h1>Set up your book</h1>
    <p class="lead">Three steps, once. You can change the backup folder later in Settings.</p>
    <div class="step"><div class="no">1</div><div class="body">
      <label for="f-title">Book title</label><input type="text" id="f-title" placeholder="John Ellis Stewart">
      <label for="f-author" style="margin-top:12px">Your name (for the title page)</label><input type="text" id="f-author" placeholder="Your name">
    </div></div>
    <div class="step"><div class="no">2</div><div class="body">
      <span class="lbl">Where to keep the book</span>
      <div class="pathbox"><div class="path empty" id="f-parent">Choose a folder on this PC, e.g. Documents</div><button class="btn" id="f-pick">Choose</button></div>
      <p class="help" id="f-final">Scribiq makes a folder for the book inside the one you choose.</p>
    </div></div>
    <div class="step"><div class="no">3</div><div class="body">
      <span class="lbl">Backup folder</span>
      <div class="pathbox"><div class="path empty" id="f-backup">Choose a folder on the QNAP</div><button class="btn" id="f-pickb">Choose</button></div>
      <p class="help">The whole book is copied here every hour while you work and when you close Scribiq. Use a different drive from the book, e.g. the QNAP.</p>
    </div></div>
    <div id="f-err"></div>
    <div style="display:flex;gap:10px;justify-content:flex-end;border-top:1px solid var(--line-2);padding-top:18px">
      <button class="btn" id="f-back">Back</button><button class="btn primary big" id="f-create">Create book</button>
    </div>
  </div></div>`;
  const finalPath = () => joinPath(st.parent, safeFileName($('#f-title').value.trim() || 'My book'));
  const upd = () => { if (st.parent) $('#f-final').innerHTML = `The book will be kept in <b>${escapeHtml(finalPath())}</b>`; };
  $('#f-title').addEventListener('input', upd);
  $('#f-pick').addEventListener('click', async () => { const p = await fsx.pickFolder('Where should the book be kept?'); if (p) { st.parent = p; $('#f-parent').textContent = p; $('#f-parent').classList.remove('empty'); upd(); } });
  $('#f-pickb').addEventListener('click', async () => { const p = await fsx.pickFolder('Choose the backup folder'); if (p) { st.backup = p; $('#f-backup').textContent = p; $('#f-backup').classList.remove('empty'); } });
  $('#f-back').addEventListener('click', () => showWelcome());
  $('#f-create').addEventListener('click', async () => {
    const title = $('#f-title').value.trim();
    const err = (m) => { $('#f-err').innerHTML = `<div class="issue red">${escapeHtml(m)}</div>`; };
    if (!title) return err('Give the book a title.');
    if (!st.parent) return err('Choose where to keep the book.');
    if (st.backup && finalPath().toLowerCase().startsWith(st.backup.toLowerCase())) return err('The backup folder should not be inside the book folder. Choose another place, ideally the QNAP.');
    try {
      const dir = finalPath();
      if (await Book.isBookFolder(dir)) return err('There is already a book in that folder. Go back and choose “Open a book”.');
      await Book.create(dir, { title, author: $('#f-author').value.trim(), backupDir: st.backup });
      await openBookAt(dir);
      if (!st.backup) toast('No backup folder chosen yet. Add one in Settings.', true, 7000);
    } catch (e) { err(String(e.message || e)); }
  });
  $('#f-title').focus();
}

// ---------------------------------------------------------------- panel widths
// Drag the handles either side of the text to resize the chapter list and the details panel.
const PANELS = {
  left: { el: '#binder', key: 'scribiq.w.left', def: 260, min: 180, max: 520 },
  right: { el: '#inspector', key: 'scribiq.w.right', def: 350, min: 260, max: 620 },
};
function setWidth(side, w) {
  const p = PANELS[side];
  const v = Math.round(Math.max(p.min, Math.min(p.max, w)));
  $(p.el).style.width = `${v}px`;
  localStorage.setItem(p.key, String(v));
}
function wireSplitters() {
  for (const side of ['left', 'right']) {
    const p = PANELS[side];
    const saved = +localStorage.getItem(p.key);
    $(p.el).style.width = `${saved || p.def}px`;
    const handle = $(`#split-${side}`);
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('dragging');
      document.body.classList.add('resizing');
      const move = (ev) => {
        const w = side === 'left' ? ev.clientX - $(p.el).getBoundingClientRect().left : $(p.el).getBoundingClientRect().right - ev.clientX;
        setWidth(side, w);
      };
      const up = () => { handle.classList.remove('dragging'); document.body.classList.remove('resizing'); handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
    handle.addEventListener('dblclick', () => setWidth(side, p.def));
    handle.addEventListener('keydown', (e) => {
      const cur = $(p.el).getBoundingClientRect().width;
      const step = e.shiftKey ? 48 : 16;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setWidth(side, side === 'left' ? cur - step : cur + step); }
      if (e.key === 'ArrowRight') { e.preventDefault(); setWidth(side, side === 'left' ? cur + step : cur - step); }
    });
  }
}

// ---------------------------------------------------------------- wiring
function wire() {
  wireSplitters();
  showTab(localStorage.getItem('scribiq.sidetab') || 'notes');
  $('#tab-notes').addEventListener('click', () => showTab('notes'));
  $('#tab-details').addEventListener('click', () => showTab('details'));
  $('#btn-add').innerHTML = ICONS.plus;
  $('#btn-settings').innerHTML = ICONS.gear;
  $('#btn-help').innerHTML = ICONS.help;
  $('#btn-add').addEventListener('click', addChapter);
  $('#booktitle').addEventListener('click', switchBook);
  $('#btn-import').addEventListener('click', startImport);
  $('#btn-export').addEventListener('click', startExport);
  $('#btn-backup').addEventListener('click', backupNow);
  $('#btn-settings').addEventListener('click', openSettings);
  $('#status').addEventListener('click', openSettings);
  $('#btn-help').addEventListener('click', openHelp);
  $('#btn-trash').addEventListener('click', openTrash);
  $('#btn-sources').addEventListener('click', () => showView(currentView === 'sources' ? 'write' : 'sources'));
  $('#btn-voice').addEventListener('click', () => showView(currentView === 'voice' ? 'write' : 'voice'));
  $('#btn-family').addEventListener('click', () => showView(currentView === 'family' ? 'write' : 'family'));
  const toggleSimple = () => { document.body.classList.toggle('simple'); localStorage.setItem('scribiq.simple', document.body.classList.contains('simple') ? '1' : '0'); };
  $('#btn-simple').addEventListener('click', toggleSimple);
  $('#btn-snapshot').addEventListener('click', async () => {
    if (!app.currentId) return;
    await app.book.saveDirty();
    await app.book.snapshot(app.currentId, 'saved by you');
    renderVersions();
    toast('Version saved.');
  });
  for (const b of document.querySelectorAll('#toolbar [data-cmd]')) {
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the text
    b.addEventListener('click', () => {
      if (!app.editor || !app.currentId) return;
      if (b.dataset.cmd === 'claude') { openPass(passCtx, app.currentId); return; }
      app.editor.command(b.dataset.cmd);
    });
  }
  document.addEventListener('selectionchange', () => app.editor && app.editor.body && app.editor.rememberCaret());
  document.addEventListener('keydown', async (e) => {
    if (!app.book) return;
    if (e.ctrlKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); await app.book.saveDirty(); renderStatus(); toast('Saved.'); }
    if (e.ctrlKey && e.key === '.') { e.preventDefault(); toggleSimple(); }
  });

  app.editor = new ChapterEditor($('#page'), {
    notesPanel: $('#side-notes'),
    scroller: $('#scroller'),
    showNotes: () => { if (document.body.classList.contains('simple')) return false; showTab('notes'); return true; },
    onMoved: ({ moved, copied, lost, from }) => {
      const n = moved + copied;
      const where = [...from].map((c) => (c.kind === 'chapter' ? `Chapter ${c.number}` : c.title)).join(' and ');
      if (from.size) toast(`${n} note${n === 1 ? '' : 's'} ${moved ? 'moved' : 'copied'} with the text from ${where}.`, false, 5000);
      if (lost) toast(`${lost} note number${lost === 1 ? '' : 's'} in that text ${lost === 1 ? 'has' : 'have'} no note in this book, so ${lost === 1 ? 'it was' : 'they were'} left out.`, true, 9000);
    },
    onFirstChange: () => {
      const id = app.currentId;
      if (!app.sessionSnapped.has(id)) { app.sessionSnapped.add(id); app.lastSnapAt.set(id, Date.now()); app.book.snapshot(id, 'before editing').then(renderVersions).catch(() => {}); }
    },
    onChange: (what, msg) => {
      if (what === 'message') { toast(msg); return; }
      app.book.touch(app.currentId);
      scheduleSave();
      refreshSide();
      renderStatus();
    },
    onNotesChanged: () => {},
    confirm: (title, text) => confirmBox(title, escapeHtml(text), 'Delete note', 'danger'),
    getBook: () => app.book,
    editNote: (id, isNew) => editNote(id, isNew),
    onAnchor: async (text) => {
      const ch = app.book.chapter(app.currentId);
      app.voice.anchors.push({ id: `a-${Date.now().toString(36)}`, text, from: chapterHeading(ch) });
      await saveVoice(app.book, app.voice);
      toast(`Added as voice anchor ${app.voice.anchors.length}. See it on the Voice screen.`);
    },
  });

  // versions every N minutes while writing
  setInterval(async () => {
    if (!app.book) return;
    const every = (app.book.meta.settings.snapshotEveryMins || 10) * 60 * 1000;
    for (const id of [...app.book.changedSinceSnapshot]) {
      if (Date.now() - (app.lastSnapAt.get(id) || 0) >= every) {
        await app.book.saveDirty();
        await app.book.snapshot(id, 'every 10 minutes').catch(() => {});
        app.lastSnapAt.set(id, Date.now());
        if (id === app.currentId) renderVersions();
      }
    }
  }, 60 * 1000);

  // closing: save, then back up, then close
  fsx.onClose(async () => {
    if (!app.book) return;
    try {
      busy('Saving…');
      await app.book.saveDirty();
      if (app.backups.configured && app.book.changedSinceBackup) {
        busy('Backing up before closing…');
        await Promise.race([app.backups.run('on close'), new Promise((r) => setTimeout(r, 120000))]);
      }
    } catch (e) { /* never trap the window open */ }
  });
  window.addEventListener('beforeunload', () => { if (app.book) app.book.saveDirty(); });
}

async function start() {
  wire();
  const last = localStorage.getItem('scribiq.lastBook');
  if (last && (await Book.isBookFolder(last).catch(() => false))) await openBookAt(last);
  else showWelcome(last ? 'Your last book could not be found where it was. Open it from its new location.' : '');
}

window.__scribiq = app; // for troubleshooting
start();
