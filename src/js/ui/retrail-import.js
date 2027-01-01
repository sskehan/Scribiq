// "Import from ReTrail" on the Sources screen: shows what is new, and asks before replacing anything.

import { $, modal, toast } from './common.js';
import { parseRetrailFile, planImport, applyPlan, replacedFields } from '../cite/retrail.js';
import { citeSource, end } from '../cite/chicago.js';
import { TYPE, FIELDS, WORDING } from '../cite/types.js';
import { fsx } from '../fsapi.js';
import { escapeHtml } from '../util.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const ASK = {
  match: { chip: 'Already in Scribiq', text: 'This looks like a source you already have. Replace it with ReTrail’s?' },
  changed: { chip: 'Changed in ReTrail', text: 'You changed this in ReTrail. Replace the one here?' },
  both: { chip: 'Changed in both', text: 'You changed this in ReTrail and in Scribiq. Replace the one here?' },
};

// Resolves true when something was imported.
export async function retrailImport(ctx) {
  const book = ctx.book();
  const lib = book.lib;
  const path = await fsx.pickFile({ title: 'Choose the file from ReTrail', filters: [{ name: 'ReTrail sources', extensions: ['json'] }] });
  if (!path) return false;
  let file;
  try { file = parseRetrailFile(await fsx.readText(path)); } catch (e) {
    const why = /ReTrail|damaged|Scribiq/.test(e.message || '') ? e.message : 'Scribiq could not open that file.';
    await modal({ title: 'Could not read that file', body: `<p>${escapeHtml(why)}</p><p class="help">Nothing was changed. In ReTrail: open <b>Records</b> and press <b>Save for Scribiq</b>.</p>` });
    return false;
  }
  const rows = planImport(lib, file.references);
  const use = lib.usage(book.order.map((id) => book.chapter(id)));
  const prints = (s) => end(citeSource(s, 'full', '', book.citeOpts));
  const fresh = rows.filter((r) => r.status === 'new');
  const waiting = rows.filter((r) => r.ref.isRecord && /\[[^\]]+\]/.test(r.ref.check.note)).length;
  const ask = rows.filter((r) => ASK[r.status]);
  const here = rows.filter((r) => r.status === 'here');
  const inFile = new Set(file.references.map((r) => r.id));
  const gone = file.all ? lib.all().filter((s) => s.retrail && ![s.retrail.id, ...(s.retrailAlso || [])].some((id) => inFile.has(id))) : [];

  const together = rows.reduce((a, r) => a + r.also.length, 0);
  const joined = (r) => (r.also.length ? ` <span class="help">(${r.also.length + 1} entries in ReTrail, kept as one source here)</span>` : '');

  const askHtml = (r, i) => {
    const after = replacedFields(r.src, r.inc);
    const cited = (use.get(r.src.id) || []).length;
    const wording = !WORDING.some((k) => r.inc.fields[k]) ? '' : `<div class="rt-short"><b>Short note:</b> ${end(citeSource({ type: r.inc.type, fields: after.fields }, 'short', '', book.citeOpts))}</div>`;
    const was = r.src.type === r.inc.type ? '' : ` It becomes a ${escapeHtml((TYPE[r.inc.type].label).toLowerCase())}.`;
    return `<div class="rt-row todo" data-row="${i}">
      <span class="chip amber">${ASK[r.status].chip}</span> <b>${ASK[r.status].text}</b>
      <div class="rt-two"><div><p class="cap">In Scribiq now</p>${prints(r.src)}</div><div><p class="cap">After replacing</p>${prints({ type: r.inc.type, fields: after.fields })}${wording}</div></div>
      <p class="help">${cited ? `Cited ${plural(cited, 'time')}. Those notes stay linked and use whichever you choose.` : 'Not cited yet.'}${was}${after.kept.length ? ` ReTrail has nothing for ${after.kept.map((k) => escapeHtml(FIELDS[k].label.toLowerCase())).join(', ')}, so yours is kept.` : ''}${joined(r)}</p>
      <div class="rt-pick" role="radiogroup" aria-label="What to do">
        <label><input type="radio" name="rt-${i}" value="replace"> Replace it</label>
        <label><input type="radio" name="rt-${i}" value="keep"> Keep Scribiq’s</label>
        ${r.status === 'match' ? `<label><input type="radio" name="rt-${i}" value="add"> They’re different: add as new</label>` : ''}
      </div></div>`;
  };
  const choices = new Map();
  const body = `
    <p>${plural(file.references.length, 'source')} in the file: <b>${fresh.length} new</b>, <b>${ask.length} to decide</b>, ${here.length} already here with nothing to do.${together ? ` ${plural(together, 'entry').replace(/entrys$/, 'entries')} for a book or article already in the list ${together === 1 ? 'is' : 'are'} joined to it.` : ''}</p>
    ${ask.length ? `<h3>Already in Scribiq: replace?</h3>${ask.length > 1 ? '<p><button class="btn small" id="rt-all">Replace all of these</button></p>' : ''}${ask.map(askHtml).join('')}` : ''}
    ${fresh.length ? `<h3>New</h3>${fresh.map((r, i) => `<label class="rt-new"><input type="checkbox" data-new="${i}" ${r.twin ? '' : 'checked'}> <span>${r.twin ? '<span class="chip amber">Looks like another one in this list</span>' : ''}<span class="chip grey">${escapeHtml(TYPE[r.inc.type].label)}</span> ${prints(r.inc)}${joined(r)}</span></label>`).join('')}` : ''}
    ${waiting ? `<p class="help" style="margin-top:10px">${plural(waiting, 'record')} ${waiting === 1 ? 'has' : 'have'} a gap in [brackets]. Fill it in, in ReTrail, then save and import again.</p>` : ''}
    ${here.length ? `<details style="margin-top:14px"><summary>Already here (${here.length})</summary>${here.map((r) => `<div class="rt-new"><span>${prints(r.src)}${r.merged ? ' <span class="help">(merged into this one)</span>' : r.mine ? ' <span class="help">(you changed it here; yours is kept)</span>' : ''}</span></div>`).join('')}</details>` : ''}
    ${gone.length ? `<p class="help" style="margin-top:14px">${plural(gone.length, 'source')} from ReTrail ${gone.length === 1 ? 'isn’t' : 'aren’t'} in this file, so may have been removed there. ${gone.length === 1 ? 'It is' : 'They are'} left as ${gone.length === 1 ? 'it is' : 'they are'} here.</p>` : ''}
    <details class="nd-info"><summary><span class="i">i</span> What this does</summary><ul>
      <li>Only sources in the ReTrail file come across. Your other Scribiq sources aren’t touched.</li>
      <li>Certificates, registers, census returns and letters print with ReTrail’s wording, so both apps agree.</li>
      <li>A book or article with several entries in ReTrail comes in once. The pages are offered when you cite it.</li>
      <li>Nothing is replaced unless you choose <b>Replace it</b>. Anything you leave undecided stays as it is, and you are asked next time.</li>
      <li>Evidence notes, transcriptions and scans stay with the source.</li>
      <li>A copy of the library is kept first, in <b>Versions</b> on the Sources screen.</li></ul></details>`;
  const nothing = !fresh.length && !ask.length;
  const ok = await modal({
    title: 'Import from ReTrail', wide: true, body,
    buttons: nothing ? [{ label: 'Close', kind: 'primary', value: rows.some((r) => r.relink) }] : [{ label: 'Cancel', value: false }, {
      label: 'Import', kind: 'primary', value: true,
      action: (bd) => {
        for (const c of bd.querySelectorAll('[data-new]')) if (c.checked) choices.set(fresh[+c.dataset.new].ref.id, 'add');
        ask.forEach((r, i) => { const c = bd.querySelector(`input[name="rt-${i}"]:checked`); if (c) choices.set(r.ref.id, c.value); });
      },
    }],
    onMount: (bd) => {
      const all = $('#rt-all', bd);
      const mark = () => ask.forEach((r, i) => bd.querySelector(`[data-row="${i}"]`).classList.toggle('todo', !bd.querySelector(`input[name="rt-${i}"]:checked`)));
      if (all) all.addEventListener('click', () => { for (const el of bd.querySelectorAll('.rt-pick input[value="replace"]')) el.checked = true; mark(); });
      for (const el of bd.querySelectorAll('.rt-pick input')) el.addEventListener('change', mark);
    },
  });
  if (!ok || (!choices.size && !rows.some((r) => r.relink))) return false;
  await book.snapshotSources('before ReTrail import');
  const done = applyPlan(lib, rows, choices);
  await book.saveSources();
  const left = ask.filter((r) => !choices.has(r.ref.id)).length;
  if (!nothing) toast(`Added ${done.added}, replaced ${done.replaced}, kept yours for ${done.kept}.${left ? ` ${left} left undecided.` : ''}`, false, 6000);
  return true;
}
