// "Check for copies" on the Sources screen: sources that look like the same one twice, merged only as you choose.

import { modal, toast } from './common.js';
import { likelyCopies, mergeCopies } from '../cite/copies.js';
import { citeSource, end } from '../cite/chicago.js';

// Resolves true when something changed.
export async function copiesDialog(ctx) {
  const book = ctx.book();
  const lib = book.lib;
  const chapters = () => book.order.map((id) => book.chapter(id));
  const use = lib.usage(chapters());
  const pairs = likelyCopies(lib, use);
  if (!pairs.length) { toast('No likely copies found.'); return false; }
  const prints = (s, kind) => end(citeSource(s, kind, '', book.citeOpts));
  const side = (s) => {
    const n = (use.get(s.id) || []).length;
    return `<div><p class="cap">${s.retrail ? 'From ReTrail' : 'In Scribiq'} · ${n ? `cited ${n}×` : 'not cited'}</p>${prints(s, 'full')}<div class="rt-short"><b>Short note:</b> ${prints(s, 'short')}</div></div>`;
  };
  const name = (p, s) => (!!p.a.retrail !== !!p.b.retrail ? (s.retrail ? 'Keep ReTrail’s' : 'Keep Scribiq’s') : s === p.a ? 'Keep the left one' : 'Keep the right one');
  const row = (p, i) => `<div class="rt-row todo" data-row="${i}">
      <div class="rt-two">${side(p.a)}${side(p.b)}</div>
      <div class="rt-pick" role="radiogroup" aria-label="What to do">
        <label><input type="radio" name="cp-${i}" value="a"> ${name(p, p.a)}</label>
        <label><input type="radio" name="cp-${i}" value="b"> ${name(p, p.b)}</label>
        <label><input type="radio" name="cp-${i}" value="no"> They’re different sources</label>
      </div></div>`;
  let choices = [];
  const ok = await modal({
    title: 'Check for copies', wide: true,
    body: `<p>Each pair looks like the same source twice. Choose the one to keep. Notes citing the other will use it, with their page numbers unchanged.</p>${pairs.map(row).join('')}
      <p class="help">Evidence and transcriptions from both are kept. Anything you leave undecided stays as it is. A copy of the library is kept first, in <b>Versions</b>.</p>`,
    buttons: [{ label: 'Cancel', value: false }, {
      label: 'Merge chosen', kind: 'primary', value: true,
      action: (bd) => {
        choices = pairs.map((p, i) => {
          const c = bd.querySelector(`input[name="cp-${i}"]:checked`);
          if (!c) return null;
          return c.value === 'no' ? { different: [p.a.id, p.b.id] } : c.value === 'a' ? { keep: p.a.id, drop: p.b.id } : { keep: p.b.id, drop: p.a.id };
        }).filter(Boolean);
        if (!choices.length) { toast('Choose what to do with at least one pair.'); return false; }
        return true;
      },
    }],
    onMount: (bd) => { for (const el of bd.querySelectorAll('.rt-pick input')) el.addEventListener('change', () => el.closest('.rt-row').classList.remove('todo')); },
  });
  if (!ok || !choices.length) return false;
  await book.snapshotSources('before merging copies');
  const { merged, changed } = mergeCopies(lib, choices, chapters());
  for (const id of changed) book.touch(id);
  await book.saveDirty();
  const apart = choices.filter((c) => c.different).length;
  toast(`${merged} merged.${apart ? ` ${apart} marked as different, and won’t be asked about again.` : ''}`, false, 5000);
  return true;
}
