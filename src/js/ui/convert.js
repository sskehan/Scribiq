// "Link notes to sources": turns draft notes into citations of library sources.
// Suggestions come from the offline reader or from Claude (Pro, copy and paste).
// Nothing changes until you confirm each note, seeing your draft beside the Chicago 18th
// version and any words that would be lost.

import { $, modal, toast, busy, confirmBox } from './common.js';
import { sourceForm } from './source-form.js';
import { suggestForChapter } from '../cite/parse-note.js';
import { buildClaudePrompt, parseClaudeReply } from '../cite/claude-convert.js';
import { materialise, previewNote, applyNote } from '../cite/apply.js';
import { useLibrary } from '../cite/copies.js';
import { renderChapterNotes } from '../cite/render.js';
import { sourceLabel } from '../cite/chicago.js';
import { wordDiff, htmlToMarked } from '../cite/textutil.js';
import { TYPE } from '../cite/types.js';
import { chapterHeading } from '../exporter.js';
import { escapeHtml } from '../util.js';

const draftCount = (ch) => (ch.notes || []).filter((n) => !(n.cites && n.cites.length) && !n.commentOnly && (n.html || '').trim()).length;

// Merge per-chapter offline suggestions, keeping temp ids unique.
function combine(proposals) {
  const out = { sources: {}, notes: [] };
  proposals.forEach((p, i) => {
    const ren = {};
    for (const [k, v] of Object.entries(p.sources)) { const nk = `C${i + 1}${k}`; ren[k] = nk; out.sources[nk] = v; }
    for (const n of p.notes) out.notes.push({ ...n, cites: n.cites.map((c) => ({ ...c, source: ren[c.source] || c.source })) });
  });
  return out;
}

export async function openConvert(ctx, chapterId) {
  const book = ctx.book();
  const chapters = book.order.map((id) => book.chapter(id)).filter((c) => (c.notes || []).length);
  const withDrafts = chapters.filter((c) => draftCount(c));
  const start = chapterId && book.chapter(chapterId) && draftCount(book.chapter(chapterId)) ? chapterId : (withDrafts[0] || {}).id;
  const total = chapters.reduce((a, c) => a + (c.notes || []).length, 0);
  const left = chapters.reduce((a, c) => a + draftCount(c), 0);
  const pending = await book.loadPending();
  const pendingLeft = pending && pending.proposal ? pending.proposal.notes.filter((pn) => pending.state[pn.noteId] === 'todo' && isDraft(book, pn.noteId)).length : 0;
  if (!left && !pendingLeft) { toast('Every note in the book is linked.'); return; }

  await modal({
    title: 'Link notes to sources', wide: true,
    body: `
      <p><b>${total - left} of ${total}</b> notes linked. ${left} still draft text.</p>
      ${pendingLeft ? `<div class="hint"><span>You have <b>${pendingLeft}</b> unfinished suggestion${pendingLeft > 1 ? 's' : ''} from ${escapeHtml(pending.via || 'earlier')}.</span><button class="btn small primary" id="cv-cont">Continue checking</button><button class="btn small" id="cv-drop">Discard</button></div>` : ''}
      <p class="cap">Chapters</p>
      <div class="cv-list">${withDrafts.map((c) => `<label class="opt"><input type="checkbox" value="${c.id}" ${c.id === start ? 'checked' : ''}> ${escapeHtml(chapterHeading(c))} <span class="help">(${draftCount(c)} to link)</span></label>`).join('')}</div>
      <p class="help">For Ask Claude, one to three chapters at a time keeps the reply complete.</p>
      <div class="choices" style="margin-top:12px">
        <button class="choice" id="cv-claude"><b>Ask Claude to read the notes</b><span>Best for varied notes. Copy a prompt into your Claude project, paste the reply back. Uses your Pro plan.</span></button>
        <button class="choice" id="cv-offline"><b>Suggest from the notes (offline)</b><span>Quick. Reads standard book, newspaper and record citations; anything unclear is marked “typed by hand”.</span></button>
      </div>`,
    buttons: [{ label: 'Close', value: null }],
    onMount: (bd, close) => {
      const picked = () => [...bd.querySelectorAll('.cv-list input:checked')].map((i) => book.chapter(i.value)).filter(Boolean);
      const need = () => { const p = picked(); if (!p.length) toast('Tick at least one chapter.'); return p; };
      $('#cv-offline', bd).addEventListener('click', async () => {
        const chs = need(); if (!chs.length) return;
        const proposal = combine(chs.map((ch) => suggestForChapter(ch, book.lib)));
        close(null);
        await review(ctx, chs, proposal, [], 'offline suggestions');
      });
      $('#cv-claude', bd).addEventListener('click', async () => {
        const chs = need(); if (!chs.length) return;
        close(null);
        await askClaude(ctx, chs);
      });
      const cont = $('#cv-cont', bd);
      if (cont) cont.addEventListener('click', async () => {
        close(null);
        const chs = pending.chapterIds.map((id) => book.chapter(id)).filter(Boolean);
        await review(ctx, chs, pending.proposal, [], pending.via, pending);
      });
      const drop = $('#cv-drop', bd);
      if (drop) drop.addEventListener('click', async () => {
        if (!(await confirmBox('Discard the unfinished suggestions?', 'Notes you already confirmed stay linked. The rest stay as draft text.', 'Discard', 'danger'))) return;
        await book.savePending(null); close(null); openConvert(ctx, chapterId);
      });
    },
  });
}

function isDraft(book, noteId) {
  for (const id of book.order) {
    const n = (book.chapter(id).notes || []).find((x) => x.id === noteId);
    if (n) return !(n.cites && n.cites.length) && !n.commentOnly;
  }
  return false;
}

async function askClaude(ctx, chs) {
  const book = ctx.book();
  const prompt = buildClaudePrompt(chs, book.lib);
  const noteIds = new Set(chs.flatMap((ch) => (ch.notes || []).filter((n) => !(n.cites && n.cites.length) && !n.commentOnly && (n.html || '').trim()).map((n) => n.id)));
  let result = null;
  await modal({
    title: `Ask Claude · ${chs.length === 1 ? chapterHeading(chs[0]) : `${chs.length} chapters`}`, wide: true,
    body: `
      <ol class="steps">
        <li><button class="btn primary" id="ac-copy">Copy for Claude</button> <span class="help">${noteIds.size} notes, about ${Math.round(prompt.length / 1000)}k characters</span>${noteIds.size > 70 ? ' <span class="chip amber">That’s a lot for one reply; if Claude stops part-way, do fewer chapters.</span>' : ''}</li>
        <li>In Claude, open your book's project, start a <b>new chat</b>, paste and send.</li>
        <li>When Claude replies, use its copy button, then paste the whole reply here:</li>
      </ol>
      <textarea id="ac-reply" rows="8" style="width:100%;font:12px ui-monospace,Consolas,monospace;padding:8px;border:1px solid #C9C6BE;border-radius:8px" placeholder="Paste Claude's reply here"></textarea>
      <div id="ac-msg"></div>
      <details style="margin-top:10px"><summary class="help">See the prompt</summary><pre class="prompt">${escapeHtml(prompt)}</pre></details>`,
    buttons: [{ label: 'Cancel', value: null }, {
      label: 'Check the reply', kind: 'primary',
      action: (bd) => {
        const text = $('#ac-reply', bd).value.trim();
        if (!text) { $('#ac-msg', bd).innerHTML = '<div class="issue amber">Paste Claude’s reply first.</div>'; return false; }
        const r = parseClaudeReply(text, { noteIds, lib: book.lib });
        if (!r.proposal) { $('#ac-msg', bd).innerHTML = `<div class="issue red">${r.problems.map(escapeHtml).join('<br>')}</div>`; return false; }
        result = r;
      },
    }],
    onMount: (bd) => {
      $('#ac-copy', bd).addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(prompt); toast('Copied. Paste it into a new chat in your Claude project.'); }
        catch (e) { const ta = document.createElement('textarea'); ta.value = prompt; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Copied.'); }
      });
    },
  });
  if (result) await review(ctx, chs, result.proposal, [...result.problems, ...result.warnings], 'Claude');
}

// ---------------------------------------------------------------- review
async function review(ctx, chs, proposal, messages, via, saved = null) {
  const book = ctx.book();
  const lib = book.lib;
  const state = new Map(proposal.notes.map((pn) => [pn.noteId, saved && saved.state[pn.noteId] ? saved.state[pn.noteId] : 'todo'])); // todo | done | skipped
  for (const pn of proposal.notes) if (state.get(pn.noteId) === 'todo' && !isDraft(book, pn.noteId)) state.set(pn.noteId, 'done'); // linked meanwhile
  const chOf = new Map();
  for (const ch of chs) for (const n of ch.notes) chOf.set(n.id, ch);
  let snapped = false;
  // A suggested source that is already in the library is cited from there, not added again.
  const had = useLibrary(proposal, lib, (ref) => ((saved && saved.mapped) || {})[ref]);
  if (had) messages = [...messages, `${had} suggested source${had === 1 ? ' is' : 's are'} already in your library, so the library’s ${had === 1 ? 'one is' : 'ones are'} used. Check the wording below before you confirm.`];

  const renderAll = () => {
    // A copy of each chapter with every still-open proposal applied, so full/short forms are exact.
    const out = new Map();
    const tempLib = { get: (id) => lib.get(id) || (proposal.sources[id] ? { id, ...proposal.sources[id] } : null) };
    for (const ch of chs) {
      const copy = { ...ch, notes: ch.notes.map((n) => {
        const pn = proposal.notes.find((p) => p.noteId === n.id);
        if (pn && state.get(n.id) === 'todo') return previewNote(n, pn, proposal, lib).note;
        return n;
      }) };
      const r = renderChapterNotes(copy, tempLib, book.citeOpts).notes;
      for (const [id, v] of r) out.set(id, v);
    }
    return out;
  };

  const analyse = (pn, rendered) => {
    const ch = chOf.get(pn.noteId);
    const note = ch.notes.find((n) => n.id === pn.noteId);
    const r = rendered.get(pn.noteId) || { html: '', num: null };
    const srcs = pn.cites.map((c) => ({ ref: c.source, s: lib.get(resolver.mapped(c.source) || c.source) || proposal.sources[c.source], isNew: !lib.get(c.source) && !resolver.mapped(c.source) }));
    const printed = r.html;
    const d = wordDiff(note.html || '', `${printed} ${pn.editorial || ''}`);
    const fieldsText = srcs.map((x) => Object.values((x.s && x.s.fields) || {}).join(' ')).join(' ');
    const reallyLost = wordDiff(d.lost.join(' '), fieldsText).lost;
    const keptNotPrinted = d.lost.filter((w) => !reallyLost.includes(w));
    const handTyped = srcs.some((x) => x.s && x.s.type === 'other');
    const low = srcs.some((x) => x.s && x.s.confidence === 'low');
    const warn = reallyLost.length > 0 || handTyped || low || !srcs.length && !pn.commentOnly;
    return { ch, note, r, srcs, reallyLost, keptNotPrinted, handTyped, warn };
  };

  let closeFn = null;
  const draw = (bd) => {
    const rendered = renderAll();
    const list = $('#rv-list', bd);
    const todo = proposal.notes.filter((pn) => state.get(pn.noteId) === 'todo');
    const done = proposal.notes.filter((pn) => state.get(pn.noteId) === 'done').length;
    $('#rv-count', bd).textContent = `${done} confirmed · ${todo.length} to check`;
    list.innerHTML = '';
    for (const pn of proposal.notes) {
      const st = state.get(pn.noteId);
      const a = analyse(pn, rendered);
      const card = document.createElement('div');
      card.className = `rv-card ${st}`;
      if (st !== 'todo') {
        card.innerHTML = `<div class="rv-done">${st === 'done' ? '✓ Confirmed' : 'Skipped (left as draft text)'} · note ${a.r.num || '–'}</div>`;
        list.appendChild(card);
        continue;
      }
      card.innerHTML = `
        <div class="rv-top"><b>Note ${a.r.num || '–'}</b> <span class="help">${escapeHtml(chapterHeading(a.ch))}</span><span class="grow"></span>
          ${a.warn ? '<span class="chip amber">Check this one</span>' : '<span class="chip ok">Looks complete</span>'}</div>
        <div class="rv-cols">
          <div><p class="cap">As in your draft</p><div class="draft-box">${a.note.html || ''}</div></div>
          <div><p class="cap">Chicago 18th</p><div class="new-box">${a.r.html || '<span class="help">Nothing</span>'}</div>
            ${pn.editorial ? `<div class="note-ed" style="margin-top:6px">Editorial, not printed: ${escapeHtml(pn.editorial)}</div>` : ''}</div>
        </div>
        <div class="rv-srcs">${a.srcs.map((x, i) => `<div class="rv-src">
            <span class="chip ${x.isNew ? 'blue' : 'grey'}">${x.isNew ? 'New source' : 'In library'}</span>
            <span class="chip ${x.s && x.s.type === 'other' ? 'amber' : 'grey'}">${escapeHtml(x.s ? (TYPE[x.s.type]?.label || x.s.type) : '?')}</span>
            ${escapeHtml(x.s ? sourceLabel(x.s).text : 'missing')}
            ${proposal.sources[x.ref] ? `<button class="btn small" data-edit="${escapeHtml(x.ref)}">Edit source</button>` : ''}
            <input class="loc" data-i="${i}" value="${escapeHtml(pn.cites[i].locator || '')}" placeholder="Page / folio" aria-label="Page or location">
          </div>`).join('')}</div>
        ${a.reallyLost.length ? `<div class="issue red">Words in your draft missing from the new version: <b>${a.reallyLost.map(escapeHtml).join(', ')}</b></div>` : ''}
        ${a.keptNotPrinted.length ? `<div class="help">Kept in the source record but not printed (Chicago 18th): ${a.keptNotPrinted.map(escapeHtml).join(', ')}</div>` : ''}
        ${a.handTyped ? '<div class="issue amber">Part of this note is “typed by hand”: it prints as written, not built from fields. You can open the source later and fill in its fields.</div>' : ''}
        <div class="rv-fields">
          <label>Comment printed after the citation <input class="cm" value="${escapeHtml(pn.comment || '')}"></label>
          <label>Editorial (never printed) <input class="ed" value="${escapeHtml(pn.editorial || '')}"></label>
        </div>
        <div class="rv-actions"><button class="btn" data-skip>Skip</button><button class="btn primary" data-ok>Confirm</button></div>`;
      for (const inp of card.querySelectorAll('.loc')) inp.addEventListener('change', () => { pn.cites[+inp.dataset.i].locator = inp.value; persist(); draw(bd); });
      card.querySelector('.cm').addEventListener('change', (e) => { pn.comment = e.target.value; persist(); draw(bd); });
      card.querySelector('.ed').addEventListener('change', (e) => { pn.editorial = e.target.value; persist(); draw(bd); });
      for (const b of card.querySelectorAll('[data-edit]')) b.addEventListener('click', async () => {
        const ref = b.dataset.edit;
        let form;
        const ok = await modal({
          title: 'Edit source (applies to every note using it)', wide: true, body: '<div class="sf-host"></div>',
          onMount: (b2) => { form = sourceForm($('.sf-host', b2), proposal.sources[ref], { lib, citeOpts: book.citeOpts }); },
          buttons: [{ label: 'Cancel', value: false }, { label: 'Use these details', kind: 'primary', value: true }],
        });
        if (ok) {
          const v = form.value();
          proposal.sources[ref] = { ...v, confidence: 'good' };
          persist();
          const real = resolver.mapped(ref);
          if (real) { lib.update(real, v.type, v.fields); await book.saveDirty(); ctx.refresh(); }
          draw(bd);
        }
      });
      card.querySelector('[data-skip]').addEventListener('click', () => { state.set(pn.noteId, 'skipped'); persist(); draw(bd); });
      card.querySelector('[data-ok]').addEventListener('click', async () => { await confirmNotes([pn]); draw(bd); });
      list.appendChild(card);
    }
  };

  const resolver = materialise(proposal, lib, via === 'Claude' ? 'claude' : 'draft', saved ? saved.mapped || {} : {});
  const persist = async () => {
    const todo = [...state.values()].filter((v) => v === 'todo').length;
    await book.savePending(todo ? { via, savedAt: new Date().toISOString(), chapterIds: chs.map((c) => c.id), proposal, state: Object.fromEntries(state), mapped: resolver.map() } : null).catch(() => {});
  };
  async function confirmNotes(pns) {
    if (!snapped) {
      snapped = true;
      await book.snapshotSources('before linking notes');
      for (const ch of chs) await book.snapshot(ch.id, 'before linking notes');
    }
    for (const pn of pns) {
      const ch = chOf.get(pn.noteId);
      if (applyNote(ch, pn, resolver)) { state.set(pn.noteId, 'done'); book.touch(ch.id); }
    }
    await book.saveDirty();
    await persist();
    ctx.refresh();
  }

  await modal({
    title: `Check the suggestions (${via})`, wide: true,
    body: `
      ${messages.length ? `<div class="issue amber">${messages.map(escapeHtml).join('<br>')}</div>` : ''}
      <div class="rv-bar"><span id="rv-count"></span><span class="grow"></span><button class="btn" id="rv-rep">Confirm repeat citations</button><button class="btn" id="rv-all">Confirm all marked “Looks complete”</button></div>
      <div id="rv-list"></div>`,
    buttons: [{ label: 'Done', kind: 'primary', value: null }],
    onMount: (bd, close) => {
      closeFn = close;
      persist();
      $('#rv-rep', bd).addEventListener('click', async () => {
        // notes that only cite sources already in the library (e.g. "Gill, Plymouth, 145") and lose no words
        const rendered = renderAll();
        const rep = proposal.notes.filter((pn) => {
          if (state.get(pn.noteId) !== 'todo' || !pn.cites.length) return false;
          if (!pn.cites.every((c) => lib.get(c.source) || resolver.mapped(c.source))) return false;
          const a = analyse(pn, rendered);
          return !a.reallyLost.length && !a.handTyped;
        });
        if (!rep.length) { toast('No repeat citations to confirm yet. Confirm a source’s first (full) note, then try again.'); return; }
        await confirmNotes(rep);
        draw(bd);
        toast(`${rep.length} repeat citation${rep.length === 1 ? '' : 's'} confirmed.`);
      });
      $('#rv-all', bd).addEventListener('click', async () => {
        const rendered = renderAll();
        const ok = proposal.notes.filter((pn) => state.get(pn.noteId) === 'todo' && !analyse(pn, rendered).warn);
        if (!ok.length) { toast('Nothing left that looks complete. Check the rest one by one.'); return; }
        await confirmNotes(ok);
        draw(bd);
        toast(`${ok.length} note${ok.length === 1 ? '' : 's'} confirmed.`);
      });
      draw(bd);
    },
  });
  const leftNow = [...state.values()].filter((v) => v === 'todo').length;
  if (leftNow) toast(`${leftNow} suggestion${leftNow === 1 ? '' : 's'} saved for later. Use Link notes to sources › Continue checking.`, false, 6000);
}
