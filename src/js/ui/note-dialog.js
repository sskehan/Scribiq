// Editing one note: which sources it cites (with page numbers), an optional comment that
// prints after the citation, and an editorial note that never prints.

import { $, modal, confirmBox } from './common.js';
import { sourceForm } from './source-form.js';
import { sourceLabel } from '../cite/chicago.js';
import { renderChapterNotes } from '../cite/render.js';
import { pagesOf } from '../cite/retrail.js';
import { htmlToMarked, markedToHtml } from '../cite/textutil.js';
import { TYPE } from '../cite/types.js';
import { escapeHtml } from '../util.js';

// ---- new source ----
export async function newSourceDialog(book, initial = { type: 'book', fields: {} }, title = 'New source') {
  let form;
  let result = null;
  await modal({
    title, wide: true,
    body: '<div class="sf-host"></div>',
    onMount: (bd) => { form = sourceForm($('.sf-host', bd), initial, { lib: book.lib, citeOpts: book.citeOpts }); setTimeout(() => form.focus(), 30); },
    buttons: [
      { label: 'Cancel', value: null },
      {
        label: 'Add to library', kind: 'primary',
        action: async () => {
          const v = form.value();
          const dupe = book.lib.findDuplicate(v.type, v.fields);
          if (dupe && await confirmBox('Already in the library', `This looks the same as <b>${escapeHtml(sourceLabel(dupe).text)}</b>. Use that one instead of adding a copy?`, 'Use existing')) { result = dupe.id; return; }
          await book.beforeSourcesChange();
          result = book.lib.add(v.type, v.fields, 'manual').id;
        },
      },
    ],
  });
  return result;
}

// ---- edit an existing source ----
export async function editSourceDialog(book, src, usageCount = 0) {
  let form;
  let saved = false;
  await modal({
    title: 'Edit source', wide: true,
    body: `${usageCount ? `<div class="hint">Cited ${usageCount} time${usageCount > 1 ? 's' : ''}. Changes update every one of those notes.</div>` : ''}<div class="sf-host"></div>`,
    onMount: (bd) => { form = sourceForm($('.sf-host', bd), src, { lib: book.lib, citeOpts: book.citeOpts }); },
    buttons: [{ label: 'Cancel', value: null }, {
      label: 'Save', kind: 'primary',
      action: async () => { const v = form.value(); await book.beforeSourcesChange(); book.lib.update(src.id, v.type, v.fields); saved = true; },
    }],
  });
  return saved;
}

// ---- pick a source ----
export async function pickSource(book) {
  let picked = null;
  await modal({
    title: 'Choose a source', wide: true,
    body: `<div style="display:flex;gap:8px;margin-bottom:10px"><input id="ps-q" placeholder="Search by author, title, record, year" style="flex:1;padding:9px 11px;border:1px solid #C9C6BE;border-radius:8px">
      <button class="btn primary" id="ps-new">New source</button></div>
      <div id="ps-list" style="max-height:55vh;overflow-y:auto;border:1px solid var(--line);border-radius:10px"></div>`,
    buttons: [{ label: 'Cancel', value: null }],
    onMount: (bd, close) => {
      const all = book.lib.all();
      const draw = () => {
        const q = $('#ps-q', bd).value.toLowerCase().trim();
        const words = q.split(/\s+/).filter(Boolean);
        const rows = all.filter((s) => { const t = (sourceLabel(s).text + ' ' + JSON.stringify(s.fields)).toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 300);
        $('#ps-list', bd).innerHTML = rows.length
          ? rows.map((s) => `<button class="src-row" data-id="${s.id}"><span class="chip grey">${escapeHtml(sourceLabel(s).type)}</span> ${escapeHtml(sourceLabel(s).text)}</button>`).join('')
          : `<p class="help" style="padding:14px">${all.length ? 'No match. Try fewer words, or add a new source.' : 'The library is empty. Add a new source.'}</p>`;
        for (const b of bd.querySelectorAll('.src-row')) b.addEventListener('click', () => { picked = b.dataset.id; close(null); });
      };
      $('#ps-q', bd).addEventListener('input', draw);
      $('#ps-new', bd).addEventListener('click', async () => { const id = await newSourceDialog(book); if (id) { picked = id; close(null); } });
      draw();
      setTimeout(() => $('#ps-q', bd).focus(), 30);
    },
  });
  return picked;
}

// ---- the note itself ----
export async function noteDialog(book, ch, note) {
  const work = {
    cites: (note.cites || []).map((c) => ({ ...c })),
    comment: htmlToMarked(note.comment || ''),
    editorial: htmlToMarked(note.editorial || ''),
    commentOnly: !!note.commentOnly,
  };
  const draft = note.draft != null ? note.draft : (!(note.cites || []).length ? note.html : '');
  let saved = false;

  const rendered = () => {
    const copy = { ...ch, notes: ch.notes.map((n) => (n.id === note.id ? { ...n, cites: work.cites, comment: markedToHtml(work.comment), commentOnly: work.commentOnly && !work.cites.length } : n)) };
    return renderChapterNotes(copy, book.lib, book.citeOpts).notes.get(note.id);
  };
  const preview = () => {
    const r = rendered();
    return r ? `${r.num ? `<b>${r.num}.</b> ` : ''}${r.html || '<span class="help">Nothing yet</span>'}` : '';
  };

  await modal({
    title: 'Note', wide: true,
    body: `
      ${draft && String(draft).trim() ? `<p class="cap">As in your draft</p><div class="draft-box">${draft}</div>` : ''}
      <p class="cap" style="margin-top:14px">Sources cited</p>
      <div id="nd-cites"></div>
      <div id="nd-find" class="nd-find hidden">
        <div class="nd-find-bar"><input id="nd-q" placeholder="Find a source: author, title or year" aria-label="Find a source" autocomplete="off"><button class="btn" id="nd-new">New source</button></div>
        <div id="nd-list" class="nd-list"></div>
      </div>
      <button class="btn small" id="nd-add">+ Add another source</button>
      <details class="nd-info"><summary><span class="i">i</span> How notes work</summary>
        <ul><li><b>Choose a source, type the page, press Enter.</b> That's all a note needs.</li>
        <li><b>First time in a chapter:</b> the full note. <b>After that:</b> the short note. Scribiq decides, and changes them over if you move text or add a note earlier.</li>
        <li>Each new chapter starts again with a full note.</li>
        <li>Every source you cite goes in the bibliography by itself, when you export.</li></ul></details>
      <div class="field" style="margin-top:14px"><label for="nd-comment">Comment printed after the citation (optional). Use *asterisks* for italics.</label><textarea id="nd-comment" rows="2"></textarea></div>
      <label class="opt"><input type="checkbox" id="nd-only"> This note only explains; it cites no source</label>
      <div class="field" style="margin-top:8px"><label for="nd-ed">Editorial note to yourself (never printed)</label><textarea id="nd-ed" rows="2" class="ed-input"></textarea></div>
      <p class="cap" style="margin-top:14px">How this note prints here</p>
      <div class="preview" id="nd-preview" style="font-size:15px"></div>`,
    onMount: (bd) => {
      $('#nd-comment', bd).value = work.comment;
      $('#nd-ed', bd).value = work.editorial;
      $('#nd-only', bd).checked = work.commentOnly;
      const drawPreview = () => { $('#nd-preview', bd).innerHTML = preview(); drawKinds(); };
      const drawKinds = () => { // full or short, for each source in this note
        const info = rendered();
        bd.querySelectorAll('.cite-row .nd-kind').forEach((el) => {
          const k = info && info.num ? info.kinds[+el.dataset.i] : null;
          el.textContent = k === 'full' ? 'First time in this chapter: full note' : k === 'short' ? 'Used before in this chapter: short note' : '';
          el.className = `nd-kind${k ? ` ${k}` : ''}`;
        });
      };
      const save = () => { const b = [...bd.querySelectorAll('footer .btn.primary')].pop(); if (b) b.click(); };
      const finder = (open, focus = true) => {
        $('#nd-find', bd).classList.toggle('hidden', !open);
        $('#nd-add', bd).classList.toggle('hidden', open);
        if (open) { $('#nd-q', bd).value = ''; drawList(); if (focus) setTimeout(() => $('#nd-q', bd).focus(), 30); }
      };
      // A book or article kept as a record in ReTrail has the page it came from: offered, and easily typed over.
      // With several pages, they are listed to press instead.
      const pageFor = (id) => { const p = pagesOf(book.lib.get(id)); return p.length === 1 ? p[0] : ''; };
      const choose = (id) => {
        work.cites.push({ sourceId: id, locator: pageFor(id), prefix: '' });
        work.commentOnly = false; $('#nd-only', bd).checked = false;
        finder(false); drawCites();
        const locs = bd.querySelectorAll('.cite-row .loc'); locs[locs.length - 1].focus(); locs[locs.length - 1].select();
      };
      // Sources this chapter already uses come first, most recently cited at the top.
      const inChapter = [];
      for (const id of [...renderChapterNotes(ch, book.lib, book.citeOpts).order].reverse()) for (const c of (ch.notes.find((n) => n.id === id) || {}).cites || []) if (book.lib.get(c.sourceId) && !inChapter.includes(c.sourceId)) inChapter.push(c.sourceId);
      let top = null;
      const drawList = () => {
        const words = $('#nd-q', bd).value.toLowerCase().split(/\s+/).filter(Boolean);
        const all = book.lib.all();
        const hit = (s) => { const t = (sourceLabel(s).text + ' ' + JSON.stringify(s.fields)).toLowerCase(); return words.every((w) => t.includes(w)); };
        const here = inChapter.map((id) => book.lib.get(id)).filter((s) => s && hit(s));
        const rest = all.filter((s) => !inChapter.includes(s.id) && hit(s)).slice(0, 300);
        const rows = (list) => list.map((s) => `<button class="src-row" data-id="${s.id}"><span class="chip grey">${escapeHtml(sourceLabel(s).type)}</span> ${escapeHtml(sourceLabel(s).text)}</button>`).join('');
        top = (here[0] || rest[0] || {}).id || null;
        $('#nd-list', bd).innerHTML = here.length || rest.length
          ? `${here.length ? `<p class="cap nd-group">Already used in this chapter</p>${rows(here)}` : ''}${rest.length ? `${here.length ? '<p class="cap nd-group">All other sources</p>' : ''}${rows(rest)}` : ''}`
          : `<p class="help" style="padding:14px">${all.length ? 'No match. Try fewer words, or add a new source.' : 'No sources yet. Press New source, or import from ReTrail on the Sources screen.'}</p>`;
        for (const b of bd.querySelectorAll('#nd-list .src-row')) b.addEventListener('click', () => choose(b.dataset.id));
      };
      $('#nd-q', bd).addEventListener('input', drawList);
      $('#nd-q', bd).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (top && $('#nd-q', bd).value.trim()) choose(top); } });
      $('#nd-new', bd).addEventListener('click', async () => { const id = await newSourceDialog(book); if (id) choose(id); });
      const drawCites = () => {
        const box = $('#nd-cites', bd);
        box.innerHTML = '';
        work.cites.forEach((c, i) => {
          const src = book.lib.get(c.sourceId);
          const row = document.createElement('div');
          row.className = 'cite-row';
          row.innerHTML = `
            <button class="btn small src-btn" title="Change source">${src ? `<span class="chip grey">${escapeHtml(TYPE[src.type]?.label || '')}</span> ${escapeHtml(sourceLabel(src).text)}` : '<span class="chip red">Source deleted</span>'}</button>
            <input class="loc" placeholder="${src && src.type === 'newspaper' && src.fields.extra ? 'Page already filled in' : 'Page / folio / entry'}" value="${escapeHtml(c.locator || '')}" aria-label="Page or location">
            <input class="pre" placeholder="Before it, e.g. See" value="${escapeHtml(c.prefix || '')}" aria-label="Words before the citation">
            ${i > 0 ? '<button class="icon-btn up" aria-label="Move up" title="Move up">↑</button>' : ''}
            <button class="icon-btn rm" aria-label="Remove this source" title="Remove">✕</button>
            <span class="nd-kind" data-i="${i}" role="status"></span>
            ${pagesOf(src).length > 1 ? `<span class="nd-pages">Pages in ReTrail: ${pagesOf(src).map((p) => `<button class="btn small" data-page="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}</span>` : ''}`;
          for (const b of row.querySelectorAll('[data-page]')) b.addEventListener('click', () => { c.locator = b.dataset.page; row.querySelector('.loc').value = c.locator; row.querySelector('.loc').focus(); drawPreview(); });
          row.querySelector('.src-btn').addEventListener('click', async () => { const id = await pickSource(book); if (id) { c.sourceId = id; drawCites(); } });
          row.querySelector('.loc').addEventListener('input', (e) => { c.locator = e.target.value; drawPreview(); });
          row.querySelector('.pre').addEventListener('input', (e) => { c.prefix = e.target.value; drawPreview(); });
          for (const el of row.querySelectorAll('input')) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
          row.querySelector('.rm').addEventListener('click', () => { work.cites.splice(i, 1); drawCites(); if (!work.cites.length && !work.commentOnly) finder(true); });
          const up = row.querySelector('.up');
          if (up) up.addEventListener('click', () => { work.cites.splice(i - 1, 0, work.cites.splice(i, 1)[0]); drawCites(); });
          box.appendChild(row);
        });
        drawPreview();
      };
      $('#nd-comment', bd).addEventListener('input', (e) => { work.comment = e.target.value; drawPreview(); });
      $('#nd-ed', bd).addEventListener('input', (e) => { work.editorial = e.target.value; });
      $('#nd-only', bd).addEventListener('change', (e) => { work.commentOnly = e.target.checked; if (work.commentOnly) finder(false); else if (!work.cites.length) finder(true); drawPreview(); });
      $('#nd-add', bd).addEventListener('click', () => finder(true));
      drawCites();
      finder(!work.cites.length && !work.commentOnly);
    },
    buttons: [{ label: 'Cancel', value: null }, {
      label: 'Save note', kind: 'primary',
      action: () => {
        if (note.draft == null && !(note.cites || []).length) note.draft = note.html || '';
        note.cites = work.cites.filter((c) => c.sourceId);
        note.comment = markedToHtml(work.comment);
        note.editorial = markedToHtml(work.editorial);
        note.commentOnly = work.commentOnly && !note.cites.length;
        saved = true;
      },
    }],
  });
  return saved;
}
