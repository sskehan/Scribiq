// Copy for Claude › paste the reply › review every change › merge only what you accept.
// Your own text can be compared the same way. Every check is written to the pass log when it is
// checked (see voice/pass-log.js), so unconfirmed changes survive closing the window and are
// listed in Pass history until you merge them or discard them.

import { $, modal, confirmBox, toast } from './common.js';
import { PASSES, buildPassPrompt, parsePassReply, parseOwnText, citedSourceLines, blocksOf, chapterToMarked } from '../voice/passes.js';
import { alignBlocks, wordDiffHtml, checkChange, plain } from '../voice/diff.js';
import { ensureLog, addEntry, updateEntry, makeEntry, entriesFor, isCurrent, countDecisions, fmtWhen } from '../voice/pass-log.js';
import { noteOrder } from '../notes.js';
import { chapterHeading } from '../exporter.js';
import { escapeHtml, htmlToText } from '../util.js';

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
}

function neighbours(book, ch) {
  const ord = book.order;
  const i = ord.indexOf(ch.id);
  const lastPara = (c) => (c ? htmlToText(blocksOf(c.html).filter((b) => b.startsWith('<p')).slice(-1)[0] || '').trim() : '');
  const firstPara = (c) => (c ? htmlToText(blocksOf(c.html).find((b) => b.startsWith('<p')) || '').trim() : '');
  return { before: lastPara(book.chapter(ord[i - 1])), after: firstPara(book.chapter(ord[i + 1])) };
}

// Rebuild a logged reply into a review result.
function resultFrom(e, ch) {
  const r = e.pass === 'mine' ? parseOwnText(e.reply, ch) : parsePassReply(e.reply, ch, e.pass);
  return { pass: e.pass, reply: e.reply, r, decisions: e.decisions || [], entryId: e.id };
}

export async function openPass(ctx, chId, resumeId = null) {
  const book = ctx.book();
  const ch = book.chapter(chId);
  if (!ch) return;
  await book.saveDirty();
  const voice = ctx.voice();
  const log = await ensureLog(ctx.fsx, book);
  const pending = entriesFor(log, ch.id).find((e) => e.status === 'open' && isCurrent(e, ch));

  if (resumeId) {
    const e = log.find((x) => x.id === resumeId);
    if (e && e.status === 'open' && isCurrent(e, ch)) return review(ctx, ch, resultFrom(e, ch));
    toast('That review is no longer open for this chapter.');
    return;
  }

  let chosen = 'flow';
  let result = null;
  await modal({
    title: `Copy for Claude · ${chapterHeading(ch)}`, wide: true,
    body: `
      ${pending ? `<div class="hint"><span>You have an unconfirmed <b>${escapeHtml(pending.label)}</b> from ${escapeHtml(fmtWhen(pending.createdAt))}.</span><button class="btn small primary" id="ps-cont">Continue reviewing</button></div>` : ''}
      <p class="cap">Pass</p>
      <div class="pass-grid">${Object.entries(PASSES).map(([k, p]) => `<label class="pass-opt ${k === chosen ? 'on' : ''}"><input type="radio" name="pass" value="${k}" ${k === chosen ? 'checked' : ''}> <b>${escapeHtml(p.label)}</b><span>${escapeHtml(p.blurb)}</span></label>`).join('')}</div>
      <div id="ps-ai">
        <label class="opt"><input type="checkbox" id="ps-nb" checked> Include the last paragraph of the previous chapter and the first of the next, for the joins</label>
        <ol class="steps">
          <li><button class="btn primary" id="ps-copy">Copy for Claude</button> <span class="help" id="ps-size"></span></li>
          <li>In Claude, open your book's project, start a <b>new chat</b>, paste and send.</li>
          <li>Copy Claude's whole reply and paste it below.</li>
        </ol>
      </div>
      <div id="ps-mine-help" class="help" style="display:none">Paste a paragraph, several paragraphs or a whole chapter. Scribiq compares it with the chapter now, change by change. Keep note markers such as [N3] where the notes belong.</div>
      <textarea id="ps-reply" rows="7" style="width:100%;font:12px ui-monospace,Consolas,monospace;padding:8px;border:1px solid #C9C6BE;border-radius:8px" placeholder="Paste Claude's reply here"></textarea>
      <div id="ps-msg"></div>
      <p class="help">Voice guide v${voice.version}. Nothing changes in your chapter until you review and merge. Every check is kept in Pass history.</p>`,
    buttons: [{ label: 'Cancel', value: null }, {
      label: 'Check the reply', kind: 'primary',
      action: (bd) => {
        const text = $('#ps-reply', bd).value.trim();
        if (!text) { $('#ps-msg', bd).innerHTML = `<div class="issue amber">${chosen === 'mine' ? 'Paste your text first.' : 'Paste Claude’s reply first.'}</div>`; return false; }
        if (chosen === 'mine') {
          const r = parseOwnText(text, ch);
          if (!r.ok) { $('#ps-msg', bd).innerHTML = `<div class="issue red">${r.problems.map(escapeHtml).join('<br>')}</div>`; return false; }
          result = { pass: 'mine', reply: text, r };
          return undefined;
        }
        const r = parsePassReply(text, ch, chosen);
        if (!r.ok) { $('#ps-msg', bd).innerHTML = `<div class="issue red">${r.problems.map(escapeHtml).join('<br>')}</div>`; return false; }
        result = { pass: chosen, reply: text, r };
        return undefined;
      },
    }],
    onMount: (bd, close) => {
      const mine = () => chosen === 'mine';
      const prompt = () => (mine() ? '' : buildPassPrompt(ch, chosen, voice, book.lib, book.citeOpts, $('#ps-nb', bd).checked ? neighbours(book, ch) : {}));
      const size = () => { $('#ps-size', bd).textContent = `about ${Math.round(prompt().length / 1000)}k characters`; };
      const setMode = () => {
        $('#ps-ai', bd).style.display = mine() ? 'none' : '';
        $('#ps-mine-help', bd).style.display = mine() ? '' : 'none';
        $('#ps-reply', bd).placeholder = mine() ? 'Paste your text here' : "Paste Claude's reply here";
        size();
      };
      for (const r of bd.querySelectorAll('input[name=pass]')) r.addEventListener('change', () => {
        chosen = r.value;
        for (const l of bd.querySelectorAll('.pass-opt')) l.classList.toggle('on', l.querySelector('input').checked);
        setMode();
      });
      $('#ps-nb', bd).addEventListener('change', size);
      $('#ps-copy', bd).addEventListener('click', async () => { await copyText(prompt()); toast('Copied. Paste it into a new chat in your Claude project.'); });
      setMode();
      const c = $('#ps-cont', bd);
      if (c) c.addEventListener('click', () => { result = resultFrom(pending, ch); close(null); });
    },
  });
  if (!result) return;
  if (!result.entryId) {
    // Logged when checked, so the pass is kept even if this window is closed without merging.
    const entry = await addEntry(ctx.fsx, book, makeEntry({ chapterId: ch.id, pass: result.pass, reply: result.reply, r: result.r, baseHtml: ch.html }));
    result.entryId = entry.id;
  }
  if (!PASSES[result.pass].merge) return sourceCheckResults(ctx, ch, result.r, result.entryId);
  await review(ctx, ch, result);
}

// ---------------------------------------------------------------- Pass history
export async function openPassHistory(ctx, chId) {
  const book = ctx.book();
  const ch = book.chapter(chId);
  if (!ch) return;
  const log = await ensureLog(ctx.fsx, book);
  const list = entriesFor(log, ch.id);
  await modal({
    title: `Pass history · ${chapterHeading(ch)}`, wide: true,
    body: list.length
      ? `<p class="help">Every pass on this chapter, newest first. <b>Not confirmed</b> means changes you have not yet accepted, kept or merged.</p>${list.map((e) => historyRow(e, ch)).join('')}`
      : '<p>No passes on this chapter yet. Run one from Copy for Claude, or compare your own text there.</p>',
    buttons: [{ label: 'Close', value: null }],
    onMount: (bd, close) => {
      for (const b of bd.querySelectorAll('[data-cont]')) b.addEventListener('click', () => { close(null); openPass(ctx, ch.id, b.dataset.cont); });
      for (const b of bd.querySelectorAll('[data-discard]')) b.addEventListener('click', async () => {
        const e = list.find((x) => x.id === b.dataset.discard);
        if (!e) return;
        if (!(await confirmBox('Discard this pass?', `${e.label} from ${fmtWhen(e.createdAt)} will be removed from this list. Your chapter is not changed.`, 'Discard', 'danger'))) return;
        await updateEntry(ctx.fsx, book, e.id, { status: 'discarded', discardedAt: new Date().toISOString() });
        close(null); toast('Discarded.'); openPassHistory(ctx, ch.id);
      });
    },
  });
}

function historyRow(e, ch) {
  const cur = isCurrent(e, ch);
  const d = countDecisions(e);
  let chip; let detail;
  if (e.status === 'open') {
    chip = cur ? '<span class="chip amber">Not confirmed</span>' : '<span class="chip red">Not confirmed · chapter changed since</span>';
    detail = `${d.accepted} accepted · ${d.kept} kept · ${d.open} to decide`;
  } else if (e.status === 'merged') {
    chip = '<span class="chip ok">Merged</span>';
    detail = `${d.accepted} accepted · ${d.kept} kept${d.open ? ` · ${d.open} not decided, kept as they were` : ''} · merged ${escapeHtml(fmtWhen(e.mergedAt))}`;
  } else if (e.status === 'discarded') {
    chip = '<span class="chip grey">Discarded</span>';
    detail = 'Removed from the list. The chapter was not changed.';
  } else if (e.pass === 'source') {
    chip = '<span class="chip grey">Checked</span>';
    detail = `${(e.needs || []).length} need${(e.needs || []).length === 1 ? 's' : ''} a source · ${(e.inference || []).length} inference${(e.inference || []).length === 1 ? '' : 's'} stated as fact${e.noted ? ' · added to research notes' : ''}`;
  } else {
    chip = '<span class="chip grey">Checked</span>';
    detail = 'No changes. The text matched the chapter.';
  }
  const acts = [];
  if (e.status === 'open' && cur) acts.push(`<button class="btn small primary" data-cont="${escapeHtml(e.id)}">Continue reviewing</button>`);
  if (e.status === 'open') acts.push(`<button class="btn small" data-discard="${escapeHtml(e.id)}">Discard</button>`);
  return `<div class="ph-row ${e.status}">
    <div class="ph-top"><b>${escapeHtml(fmtWhen(e.createdAt))}</b><span>${escapeHtml(e.label)}</span>${chip}</div>
    <div class="help">${detail}</div>
    ${acts.length ? `<div class="ph-act">${acts.join('')}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------- Source check (list only)
async function sourceCheckResults(ctx, ch, r, entryId) {
  const book = ctx.book();
  const items = [...r.needs.map((t) => ({ t, kind: 'Needs a source' })), ...(r.inferenceAsFact || []).map((t) => ({ t, kind: 'Inference stated as fact' }))];
  const cited = citedSourceLines(ch, book.lib, book.citeOpts);
  const ack = cited.length
    ? `<details class="ack"><summary>${cited.length} source${cited.length === 1 ? '' : 's'} already in this chapter’s notes (acknowledged, not asked for again)</summary><ul>${cited.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul></details>`
    : '';
  await modal({
    title: `Source check · ${chapterHeading(ch)}`, wide: true,
    body: (items.length
      ? `<p>${items.length} item${items.length > 1 ? 's' : ''} from Claude. Nothing in the chapter has been changed.</p>` + items.map((x, i) => `<div class="sc-row"><span class="chip ${x.kind.startsWith('Needs') ? 'red' : 'amber'}">${x.kind}</span> ${escapeHtml(x.t)} <button class="btn small" data-f="${i}">Find in text</button></div>`).join('')
        + '<p class="help" style="margin-top:12px">Add a note with a source, mark the passage as inference, or rewrite it. <b>Add to research notes</b> keeps this list with the chapter.</p>'
      : '<p>Claude found nothing that needs a source.</p>') + ack,
    buttons: [{ label: 'Close', value: null }, ...(items.length ? [{ label: 'Add to research notes', kind: 'primary', action: async () => {
      ch.research = `${(ch.research || '').trim()}\n\nSource check (${new Date().toLocaleDateString('en-AU')}):\n${items.map((x) => `- [${x.kind}] ${x.t}`).join('\n')}`.trim();
      book.touch(ch.id); await book.saveDirty();
      await updateEntry(ctx.fsx, book, entryId, { noted: true });
      ctx.refresh(); toast('Added to the chapter’s research notes.');
    } }] : [])],
    onMount: (bd, close) => {
      for (const b of bd.querySelectorAll('[data-f]')) b.addEventListener('click', () => {
        const m = /“([^”]+)”|"([^"]+)"/.exec(items[+b.dataset.f].t);
        close(null);
        if (m) ctx.findInText(m[1] || m[2]);
      });
    },
  });
}

// ---------------------------------------------------------------- review and merge
async function review(ctx, ch, result) {
  const book = ctx.book();
  const voice = ctx.voice();
  const pass = PASSES[result.pass];
  const own = result.pass === 'mine';
  const oldB = blocksOf(ch.html);
  const ops = alignBlocks(oldB, result.r.blocks);
  const { numOf } = chapterToMarked(ch);
  const checks = ops.map((o) => (o.type === 'same' ? [] : checkChange(o, { oldAll: ch.html, numOf, voice })));
  const decision = ops.map((o, i) => (result.decisions && result.decisions[i]) || (o.type === 'same' ? 'same' : 'open'));
  // Every decision is written to the pass log at once, so a closed window loses nothing.
  const persist = () => { updateEntry(ctx.fsx, book, result.entryId, { decisions: decision.slice() }).catch(() => {}); };
  persist();
  const changed = ops.map((o, i) => i).filter((i) => ops[i].type !== 'same');
  // Nothing to confirm: record the check as done so it is not listed as unconfirmed.
  if (!changed.length) updateEntry(ctx.fsx, book, result.entryId, { status: 'done' }).catch(() => {});
  let merged = false;

  const draw = (bd) => {
    const open = changed.filter((i) => decision[i] === 'open').length;
    const acc = changed.filter((i) => decision[i] === 'accept').length;
    $('#rp-count', bd).textContent = `${changed.length} change${changed.length === 1 ? '' : 's'} · ${acc} accepted · ${open} to review`;
    const list = $('#rp-list', bd);
    list.innerHTML = changed.length ? '' : `<p>${own ? 'Your text is the same as the chapter.' : 'Claude’s version is the same as yours.'}</p>`;
    for (const i of changed) {
      const o = ops[i];
      const w = checks[i];
      const card = document.createElement('div');
      card.className = `rp-card ${decision[i]}`;
      const label = o.type === 'change' ? 'Changed' : o.type === 'insert' ? 'Added' : 'Removed';
      const body = o.type === 'change' ? wordDiffHtml(o.a, o.b) : o.type === 'insert' ? `<ins>${escapeHtml(plain(o.b))}</ins>` : `<del>${escapeHtml(plain(o.a))}</del>`;
      card.innerHTML = `
        <div class="rp-top"><b>${label}</b><span class="grow"></span>
          ${w.length ? w.map((x) => `<span class="chip ${x.level}">${escapeHtml(x.text)}</span>`).join('') : '<span class="chip ok">No problems found</span>'}</div>
        <div class="rp-text">${body}</div>
        <div class="rp-actions">${decision[i] === 'open'
          ? '<button class="btn small" data-r>Keep mine</button><button class="btn small primary" data-a>Accept</button>'
          : `<span class="help">${decision[i] === 'accept' ? '✓ Accepted' : 'Kept yours'}</span><button class="link" data-u>Undo</button>`}</div>`;
      const a = card.querySelector('[data-a]'); if (a) a.addEventListener('click', () => { decision[i] = 'accept'; persist(); draw(bd); });
      const r = card.querySelector('[data-r]'); if (r) r.addEventListener('click', () => { decision[i] = 'reject'; persist(); draw(bd); });
      const u = card.querySelector('[data-u]'); if (u) u.addEventListener('click', () => { decision[i] = 'open'; persist(); draw(bd); });
      list.appendChild(card);
    }
  };

  const doMerge = async () => {
    const undecided = changed.filter((i) => decision[i] === 'open').length;
    if (undecided && !(await confirmBox('Some changes are not decided', `${undecided} change${undecided > 1 ? 's are' : ' is'} not decided. ${undecided > 1 ? 'They' : 'It'} will be kept as they were in your chapter. Merge anyway?`, 'Merge anyway', 'danger'))) return false;
    const keepPlain = result.pass === 'human' || own;
    const tag = (b) => (keepPlain ? b.replace(/^(<(?:p|h2|blockquote)) class="ai"/, '$1') : b.replace(/^<(p|h2|blockquote)(?![^>]*class=)/, '<$1 class="ai"'));
    const out = [];
    ops.forEach((o, i) => {
      const d = decision[i];
      if (o.type === 'same') out.push(o.a);
      else if (o.type === 'change') out.push(d === 'accept' ? tag(o.b) : o.a);
      else if (o.type === 'insert') { if (d === 'accept') out.push(tag(o.b)); }
      else if (o.type === 'delete') { if (d !== 'accept') out.push(o.a); }
    });
    const newHtml = out.join('\n');
    const before = noteOrder(ch.html, ch.notes).order;
    const after = new Set(noteOrder(newHtml, ch.notes).order);
    const lost = before.filter((id) => !after.has(id));
    if (lost.length && !(await confirmBox('Some notes would lose their place', `${lost.length} note${lost.length > 1 ? 's' : ''} would no longer be referenced in the text (they stay in the chapter's notes, marked “not referenced”). Merge anyway?`, 'Merge anyway', 'danger'))) return false;
    const snap = await book.snapshot(ch.id, own ? 'before my text' : `before Claude ${pass.label}`);
    ch.html = newHtml;
    if (!own && changed.some((i) => decision[i] === 'accept')) ch.voiceVersion = voice.version;
    book.touch(ch.id);
    await book.saveDirty();
    await updateEntry(ctx.fsx, book, result.entryId, { status: 'merged', mergedAt: new Date().toISOString(), decisions: decision.slice(), snapshot: snap || null });
    merged = true;
    return true;
  };

  await modal({
    title: own ? 'Compare your text' : `Review Claude's ${pass.label}`, wide: true,
    body: `
      ${result.r.problems.length ? `<div class="issue amber">${result.r.problems.map(escapeHtml).join('<br>')}</div>` : ''}
      ${own ? '' : `<details class="rp-lists"><summary>Claude’s own lists (${result.r.changes.length} changes, ${result.r.needs.length} needing a source)</summary>
        ${result.r.changes.length ? `<p class="cap">Changes</p><ul>${result.r.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : ''}
        ${result.r.needs.length ? `<p class="cap">Needs a source</p><ul>${result.r.needs.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : ''}</details>`}
      <div class="rv-bar"><span id="rp-count"></span><span class="grow"></span><button class="btn" id="rp-clean">Accept all with no problems</button></div>
      <div id="rp-list"></div>
      <p class="help">Your chapter is untouched until you press <b>Merge accepted changes</b>. A copy of the chapter is saved in Versions first. ${own ? 'Accepted paragraphs stay as you wrote them, untagged.' : result.pass === 'human' ? 'Accepted paragraphs lose their “revised by Claude” tag.' : 'Accepted paragraphs are tagged “revised by Claude” until a Human pass or until you mark them checked.'} Changes not decided are kept as they were.</p>`,
    buttons: [{ label: 'Close (review later)', value: null }, { label: 'Merge accepted changes', kind: 'primary', action: async () => { const ok = await doMerge(); return ok; } }],
    onMount: (bd) => {
      $('#rp-clean', bd).addEventListener('click', () => {
        let n = 0;
        for (const i of changed) if (decision[i] === 'open' && !checks[i].length) { decision[i] = 'accept'; n++; }
        persist(); draw(bd);
        toast(n ? `${n} change${n === 1 ? '' : 's'} accepted. Review the rest one by one.` : 'Every remaining change has something to check.');
      });
      draw(bd);
    },
  });
  if (merged) { ctx.reopen(ch.id); toast('Merged. The chapter before this pass is in Versions.'); }
  else toast('Review saved. It stays in Pass history until you merge or discard it.', false, 5000);
}
