// Copy for Claude › paste the reply › review every change › merge only what you accept.

import { $, modal, confirmBox, toast } from './common.js';
import { PASSES, buildPassPrompt, parsePassReply, blocksOf, chapterToMarked } from '../voice/passes.js';
import { alignBlocks, wordDiffHtml, checkChange, plain } from '../voice/diff.js';
import { noteOrder } from '../notes.js';
import { chapterHeading } from '../exporter.js';
import { escapeHtml, htmlToText } from '../util.js';

const PENDING = 'pending-pass.json';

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

export async function openPass(ctx, chId) {
  const book = ctx.book();
  const ch = book.chapter(chId);
  if (!ch) return;
  await book.saveDirty();
  const voice = ctx.voice();
  let pending = null;
  try { pending = JSON.parse(await ctx.fsx.readText(book.p(PENDING))); } catch (e) { pending = null; }
  const canContinue = pending && pending.chapterId === ch.id && pending.baseHtml === ch.html;
  let chosen = 'flow';
  let result = null;
  await modal({
    title: `Copy for Claude · ${chapterHeading(ch)}`, wide: true,
    body: `
      ${canContinue ? `<div class="hint"><span>You have an unfinished <b>${escapeHtml(PASSES[pending.pass].label)}</b> review for this chapter.</span><button class="btn small primary" id="ps-cont">Continue reviewing</button></div>` : ''}
      <p class="cap">Pass</p>
      <div class="pass-grid">${Object.entries(PASSES).map(([k, p]) => `<label class="pass-opt ${k === chosen ? 'on' : ''}"><input type="radio" name="pass" value="${k}" ${k === chosen ? 'checked' : ''}> <b>${escapeHtml(p.label)}</b><span>${escapeHtml(p.blurb)}</span></label>`).join('')}</div>
      <label class="opt"><input type="checkbox" id="ps-nb" checked> Include the last paragraph of the previous chapter and the first of the next, for the joins</label>
      <ol class="steps">
        <li><button class="btn primary" id="ps-copy">Copy for Claude</button> <span class="help" id="ps-size"></span></li>
        <li>In Claude, open your book's project, start a <b>new chat</b>, paste and send.</li>
        <li>Copy Claude's whole reply and paste it here:</li>
      </ol>
      <textarea id="ps-reply" rows="7" style="width:100%;font:12px ui-monospace,Consolas,monospace;padding:8px;border:1px solid #C9C6BE;border-radius:8px" placeholder="Paste Claude's reply here"></textarea>
      <div id="ps-msg"></div>
      <p class="help">Voice guide v${voice.version}. Nothing changes in your chapter until you review and merge.</p>`,
    buttons: [{ label: 'Cancel', value: null }, {
      label: 'Check the reply', kind: 'primary',
      action: (bd) => {
        const text = $('#ps-reply', bd).value.trim();
        if (!text) { $('#ps-msg', bd).innerHTML = '<div class="issue amber">Paste Claude’s reply first.</div>'; return false; }
        const r = parsePassReply(text, ch, chosen);
        if (!r.ok) { $('#ps-msg', bd).innerHTML = `<div class="issue red">${r.problems.map(escapeHtml).join('<br>')}</div>`; return false; }
        result = { pass: chosen, reply: text, r };
      },
    }],
    onMount: (bd, close) => {
      const prompt = () => buildPassPrompt(ch, chosen, voice, book.lib, book.citeOpts, $('#ps-nb', bd).checked ? neighbours(book, ch) : {});
      const size = () => { $('#ps-size', bd).textContent = `about ${Math.round(prompt().length / 1000)}k characters`; };
      for (const r of bd.querySelectorAll('input[name=pass]')) r.addEventListener('change', () => {
        chosen = r.value;
        for (const l of bd.querySelectorAll('.pass-opt')) l.classList.toggle('on', l.querySelector('input').checked);
        size();
      });
      $('#ps-nb', bd).addEventListener('change', size);
      $('#ps-copy', bd).addEventListener('click', async () => { await copyText(prompt()); toast('Copied. Paste it into a new chat in your Claude project.'); });
      size();
      const c = $('#ps-cont', bd);
      if (c) c.addEventListener('click', () => { result = { pass: pending.pass, reply: pending.reply, r: parsePassReply(pending.reply, ch, pending.pass), decisions: pending.decisions }; close(null); });
    },
  });
  if (!result) return;
  if (!PASSES[result.pass].merge) return sourceCheckResults(ctx, ch, result.r);
  await review(ctx, ch, result);
}

// ---------------------------------------------------------------- Source check (list only)
async function sourceCheckResults(ctx, ch, r) {
  const book = ctx.book();
  const items = [...r.needs.map((t) => ({ t, kind: 'Needs a source' })), ...(r.inferenceAsFact || []).map((t) => ({ t, kind: 'Inference stated as fact' }))];
  await modal({
    title: `Source check · ${chapterHeading(ch)}`, wide: true,
    body: items.length ? `<p>${items.length} item${items.length > 1 ? 's' : ''} from Claude. Nothing in the chapter has been changed.</p>` + items.map((x, i) => `<div class="sc-row"><span class="chip ${x.kind.startsWith('Needs') ? 'red' : 'amber'}">${x.kind}</span> ${escapeHtml(x.t)} <button class="btn small" data-f="${i}">Find in text</button></div>`).join('')
      + '<p class="help" style="margin-top:12px">Add a note with a source, mark the passage as inference, or rewrite it. <b>Add to research notes</b> keeps this list with the chapter.</p>'
      : '<p>Claude found nothing that needs a source.</p>',
    buttons: [{ label: 'Close', value: null }, ...(items.length ? [{ label: 'Add to research notes', kind: 'primary', action: async () => {
      ch.research = `${(ch.research || '').trim()}\n\nSource check (${new Date().toLocaleDateString('en-AU')}):\n${items.map((x) => `- [${x.kind}] ${x.t}`).join('\n')}`.trim();
      book.touch(ch.id); await book.saveDirty(); ctx.refresh(); toast('Added to the chapter’s research notes.');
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
  const oldB = blocksOf(ch.html);
  const ops = alignBlocks(oldB, result.r.blocks);
  const { numOf } = chapterToMarked(ch);
  const checks = ops.map((o) => (o.type === 'same' ? [] : checkChange(o, { oldAll: ch.html, numOf, voice })));
  const decision = ops.map((o, i) => (result.decisions && result.decisions[i]) || (o.type === 'same' ? 'same' : 'open'));
  const persist = () => ctx.fsx.writeText(book.p(PENDING), JSON.stringify({ chapterId: ch.id, pass: result.pass, reply: result.reply, baseHtml: ch.html, decisions: decision, savedAt: new Date().toISOString() })).catch(() => {});
  persist();
  const changed = ops.map((o, i) => i).filter((i) => ops[i].type !== 'same');
  let merged = false;

  const draw = (bd) => {
    const open = changed.filter((i) => decision[i] === 'open').length;
    const acc = changed.filter((i) => decision[i] === 'accept').length;
    $('#rp-count', bd).textContent = `${changed.length} change${changed.length === 1 ? '' : 's'} · ${acc} accepted · ${open} to review`;
    const list = $('#rp-list', bd);
    list.innerHTML = changed.length ? '' : '<p>Claude’s version is the same as yours.</p>';
    for (const i of changed) {
      const o = ops[i];
      const w = checks[i];
      const card = document.createElement('div');
      card.className = `rp-card ${decision[i]}`;
      const label = o.type === 'change' ? 'Changed' : o.type === 'insert' ? 'Added by Claude' : 'Removed by Claude';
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
    const out = [];
    const tag = (b) => (result.pass === 'human' ? b.replace(/^(<(?:p|h2|blockquote)) class="ai"/, '$1') : b.replace(/^<(p|h2|blockquote)(?![^>]*class=)/, '<$1 class="ai"'));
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
    await book.snapshot(ch.id, `before Claude ${pass.label}`);
    ch.html = newHtml;
    if (changed.some((i) => decision[i] === 'accept')) ch.voiceVersion = voice.version;
    book.touch(ch.id);
    await book.saveDirty();
    await ctx.fsx.writeText(book.p(PENDING), 'null').catch(() => {});
    merged = true;
    return true;
  };

  await modal({
    title: `Review Claude's ${pass.label} · ${chapterHeading(ch)}`, wide: true,
    body: `
      ${result.r.problems.length ? `<div class="issue amber">${result.r.problems.map(escapeHtml).join('<br>')}</div>` : ''}
      <details class="rp-lists"><summary>Claude’s own lists (${result.r.changes.length} changes, ${result.r.needs.length} needing a source)</summary>
        ${result.r.changes.length ? `<p class="cap">Changes</p><ul>${result.r.changes.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : ''}
        ${result.r.needs.length ? `<p class="cap">Needs a source</p><ul>${result.r.needs.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : ''}</details>
      <div class="rv-bar"><span id="rp-count"></span><span class="grow"></span><button class="btn" id="rp-clean">Accept all with no problems</button></div>
      <div id="rp-list"></div>
      <p class="help">Your chapter is untouched until you press <b>Merge accepted changes</b>. A copy of the chapter is saved in Versions first. ${result.pass === 'human' ? 'Accepted paragraphs lose their “revised by Claude” tag.' : 'Accepted paragraphs are tagged “revised by Claude” until a Human pass or until you mark them checked.'}</p>`,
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
  else toast('Review saved. Copy for Claude › Continue reviewing picks it up again.', false, 5000);
}
