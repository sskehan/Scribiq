// The Sources screen: the whole library, where each source is cited, Zotero import,
// merging duplicates, and the whole-book source check.

import { $, modal, confirmBox, toast, busy } from './common.js';
import { sourceForm } from './source-form.js';
import { newSourceDialog } from './note-dialog.js';
import { sourceLabel, citeSource, end } from '../cite/chicago.js';
import { TYPES, TYPE, FIELDS, missingFields } from '../cite/types.js';
import { parseZoteroExport } from '../cite/zotero.js';
import { retrailImport } from './retrail-import.js';
import { copiesDialog } from './copies-dialog.js';
import { likelyCopies } from '../cite/copies.js';
import { wouldTidy } from '../cite/tidy.js';
import { evidencePanel, transcriptionsPanel } from './evidence.js';
import { countStatuses } from '../cite/render.js';
import { chapterIssues } from '../notes.js';
import { chicagoCheck } from '../cite/chicago-check.js';
import { chapterHeading } from '../exporter.js';
import { renderChapterNotes } from '../cite/render.js';
import { fsx } from '../fsapi.js';
import { escapeHtml, niceTime } from '../util.js';

export function createSourcesView(ctx) {
  // ctx: { book(), root, openChapterAtNote(chId, noteId), openConvert(chId), refresh() }
  const root = ctx.root;
  let selected = null;
  let filter = { q: '', type: '', notCited: false };
  let form = null;

  const usage = () => ctx.book().lib.usage(ctx.book().order.map((id) => ctx.book().chapter(id)));

  function render() {
    const book = ctx.book();
    const lib = book.lib;
    const use = usage();
    root.innerHTML = `
      <div class="sv-head">
        <h1>Sources <span class="chip grey">${lib.size}</span></h1>
        <span class="help" id="sv-progress"></span>
        <span class="grow"></span>
        <button class="btn" id="sv-convert">Link notes to sources</button>
        <button class="btn" id="sv-check">Source check</button>
        <button class="btn" id="sv-retrail">Import from ReTrail</button>
        <button class="btn" id="sv-zotero">Import from Zotero</button>
        <button class="btn" id="sv-versions">Versions</button>
        <button class="btn primary" id="sv-new">New source</button>
      </div>
      <div id="sv-copies"></div>
      <div class="sv-body">
        <div class="sv-list">
          <div class="sv-filters">
            <input id="sv-q" placeholder="Search sources" value="${escapeHtml(filter.q)}" aria-label="Search sources">
            <select id="sv-type" aria-label="Type"><option value="">All types</option>${TYPES.map((t) => `<option value="${t.id}" ${filter.type === t.id ? 'selected' : ''}>${escapeHtml(t.label)}</option>`).join('')}</select>
            <label class="opt" style="padding:0"><input type="checkbox" id="sv-nc" ${filter.notCited ? 'checked' : ''}> Not cited</label>
          </div>
          <div id="sv-items"></div>
        </div>
        <div class="sv-detail" id="sv-detail"></div>
      </div>`;
    {
      const tot = book.order.map((id) => countStatuses(book.chapter(id))).reduce((a, c) => ({ l: a.l + c.linked + c.comment, t: a.t + c.linked + c.comment + c.draft }), { l: 0, t: 0 });
      $('#sv-progress', root).textContent = tot.t ? `Notes linked: ${tot.l} of ${tot.t}` : '';
    }
    const copies = likelyCopies(lib, use).length;
    if (copies) {
      $('#sv-copies', root).innerHTML = `<div class="hint sv-copies"><span><b>${copies} pair${copies === 1 ? '' : 's'} of sources look${copies === 1 ? 's' : ''} like the same source twice.</b> Merging them keeps your notes linked.</span><button class="btn small primary" id="sv-cp">Check for copies</button></div>`;
      $('#sv-cp', root).addEventListener('click', () => copiesDialog(ctx).then((done) => { if (done) { selected = null; ctx.refresh(); render(); } }));
    }
    $('#sv-new', root).addEventListener('click', async () => { const id = await newSourceDialog(book); if (id) { await book.saveSources(); selected = id; render(); } });
    $('#sv-convert', root).addEventListener('click', () => ctx.openConvert(null));
    $('#sv-check', root).addEventListener('click', () => sourceCheck(ctx));
    $('#sv-retrail', root).addEventListener('click', () => retrailImport(ctx).then((done) => { if (done) { ctx.refresh(); render(); } }));
    $('#sv-zotero', root).addEventListener('click', () => zoteroImport(ctx).then(render));
    $('#sv-versions', root).addEventListener('click', () => libraryVersions(ctx).then(render));
    $('#sv-q', root).addEventListener('input', (e) => { filter.q = e.target.value; drawList(); });
    $('#sv-type', root).addEventListener('change', (e) => { filter.type = e.target.value; drawList(); });
    $('#sv-nc', root).addEventListener('change', (e) => { filter.notCited = e.target.checked; drawList(); });

    function drawList() {
      const words = filter.q.toLowerCase().split(/\s+/).filter(Boolean);
      const rows = lib.all().filter((s) => {
        if (filter.type && s.type !== filter.type) return false;
        if (filter.notCited && use.has(s.id)) return false;
        const t = (sourceLabel(s).text + ' ' + JSON.stringify(s.fields)).toLowerCase();
        return words.every((w) => t.includes(w));
      });
      $('#sv-items', root).innerHTML = rows.length ? rows.map((s) => {
        const n = (use.get(s.id) || []).length;
        const miss = missingFields(s).length;
        return `<button class="sv-item ${s.id === selected ? 'active' : ''}" data-id="${s.id}">
          <span class="t">${escapeHtml(sourceLabel(s).text)}</span>
          <span class="m">${escapeHtml(sourceLabel(s).type)} · ${n ? `cited ${n}×` : '<span style="color:var(--red-d)">not cited</span>'}${s.retrail ? ' · from ReTrail' : ''}${s.type === 'other' ? ' · <span style="color:var(--amber)">typed by hand</span>' : ''}${miss ? ' · <span style="color:var(--amber)">details missing</span>' : ''}</span></button>`;
      }).join('') : `<p class="help" style="padding:14px">${lib.size ? 'No sources match.' : 'No sources yet. Link your notes to sources, import from ReTrail or Zotero, or add one.'}</p>`;
      for (const b of root.querySelectorAll('.sv-item')) b.addEventListener('click', () => { selected = b.dataset.id; drawList(); drawDetail(); });
    }

    function drawDetail() {
      const box = $('#sv-detail', root);
      const src = selected && lib.get(selected);
      if (!src) { box.innerHTML = '<div class="empty-state" style="padding:60px 20px"><p>Choose a source to see it, change it, or see where it is cited.</p></div>'; return; }
      const cites = use.get(src.id) || [];
      box.innerHTML = `
        ${src.retrail ? '<div class="hint">This source is connected to ReTrail. You can change it here; the next import asks before replacing what you changed.</div>' : ''}
        <div class="sv-form"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0">
          <button class="btn primary" id="sd-save">Save changes</button>
          <button class="btn" id="sd-like">New source like this</button>
          <button class="btn" id="sd-merge">Merge into another source…</button>
          <button class="btn danger" id="sd-del">Delete</button>
        </div>
        <div id="sd-ev" class="sd-box"></div>
        <div id="sd-tr" class="sd-box"></div>
        <p class="cap" style="margin-top:18px">Cited in</p>
        <div id="sd-cited">${cites.length ? '' : '<p class="help">Not cited anywhere yet.</p>'}</div>`;
      form = sourceForm($('.sv-form', box), src, { lib, citeOpts: book.citeOpts });
      evidencePanel($('#sd-ev', box), src, book, () => ctx.refresh && ctx.refreshQuiet && ctx.refreshQuiet());
      transcriptionsPanel($('#sd-tr', box), src, book, () => ctx.refreshQuiet && ctx.refreshQuiet());
      const cbox = $('#sd-cited', box);
      const byCh = new Map();
      for (const u of cites) { if (!byCh.has(u.chapterId)) byCh.set(u.chapterId, []); byCh.get(u.chapterId).push(u.noteId); }
      for (const [chId, noteIds] of byCh) {
        const ch = book.chapter(chId);
        if (!ch) continue;
        const r = renderChapterNotes(ch, lib, book.citeOpts).notes;
        for (const nid of [...new Set(noteIds)]) {
          const num = r.get(nid) && r.get(nid).num;
          const b = document.createElement('button');
          b.className = 'btn small';
          b.style.margin = '0 6px 6px 0';
          b.textContent = `${chapterHeading(ch).slice(0, 40)} · note ${num || '–'}`;
          b.addEventListener('click', () => ctx.openChapterAtNote(chId, nid));
          cbox.appendChild(b);
        }
      }
      $('#sd-save', box).addEventListener('click', async () => {
        const v = form.value();
        const dupe = lib.findDuplicate(v.type, v.fields, src.id);
        if (dupe && await confirmBox('Same as another source', `This now matches <b>${escapeHtml(sourceLabel(dupe).text)}</b>. Merge the two so every note uses one record?`, 'Merge')) {
          await book.beforeSourcesChange();
          const changed = lib.merge(src.id, dupe.id, book.order.map((id) => book.chapter(id)));
          for (const id of changed) book.touch(id);
          selected = dupe.id;
        } else {
          await book.beforeSourcesChange();
          lib.update(src.id, v.type, v.fields);
        }
        await book.saveDirty();
        toast(cites.length ? `Saved. ${cites.length} note${cites.length > 1 ? 's' : ''} updated.` : 'Saved.');
        ctx.refresh(); render();
      });
      $('#sd-like', box).addEventListener('click', async () => {
        // keep the pattern (type, authority, archive, record type…), clear what belongs to this one record
        const keep = { ...src.fields };
        for (const k of ['persons', 'date', 'reference', 'groYear', 'groVol', 'groPage', 'groQuarter', 'title', 'shortTitle', 'description', 'url', 'accessed', 'modified', 'pages', 'fullNote', 'shortNote', 'bibliography', 'recipient']) delete keep[k];
        const id = await newSourceDialog(book, { type: src.type, fields: keep }, 'New source like this');
        if (id) { await book.saveSources(); selected = id; render(); }
      });
      $('#sd-merge', box).addEventListener('click', async () => {
        const others = lib.all().filter((s) => s.id !== src.id && s.type === src.type);
        const options = (others.length ? others : lib.all().filter((s) => s.id !== src.id)).map((s) => `<option value="${s.id}">${escapeHtml(sourceLabel(s).text)}</option>`).join('');
        let into = null;
        const ok = await modal({
          title: 'Merge into another source',
          body: `<p>Every note citing this source will cite the one you choose instead, and this record is removed.</p><select id="mg" style="width:100%;padding:8px">${options}</select>`,
          buttons: [{ label: 'Cancel', value: false }, { label: 'Merge', kind: 'primary', value: true, action: (bd) => { into = $('#mg', bd).value; } }],
        });
        if (!ok || !into) return;
        await book.beforeSourcesChange();
        const changed = lib.merge(src.id, into, book.order.map((id) => book.chapter(id)));
        for (const id of changed) book.touch(id);
        await book.saveDirty();
        selected = into; toast('Merged.'); ctx.refresh(); render();
      });
      $('#sd-del', box).addEventListener('click', async () => {
        if (cites.length) { modal({ title: 'Still cited', body: `<p>This source is cited ${cites.length} time${cites.length > 1 ? 's' : ''}. Merge it into another source, or change those notes first.</p>` }); return; }
        if (!(await confirmBox('Delete this source?', 'It is not cited anywhere. A copy stays in the library’s Versions.', 'Delete', 'danger'))) return;
        await book.beforeSourcesChange();
        lib.remove(src.id); await book.saveSources(); selected = null; render();
      });
    }
    drawList();
    drawDetail();
  }

  return { render, select: (id) => { selected = id; render(); } };
}

// ---------------------------------------------------------------- Zotero
async function zoteroImport(ctx) {
  const book = ctx.book();
  const path = await fsx.pickFile({ title: 'Choose your Zotero export', filters: [{ name: 'Zotero export (CSL JSON, RIS, BibTeX)', extensions: ['json', 'ris', 'bib', 'txt'] }] });
  if (!path) return;
  let parsed;
  try { parsed = parseZoteroExport(await fsx.readText(path), path); } catch (e) { modal({ title: 'Could not read that file', body: `<p>${escapeHtml(String(e.message || e))}</p><p class="help">In Zotero: select the items, right-click, <b>Export Items…</b>, choose <b>CSL JSON</b>.</p>` }); return; }
  const items = parsed.items.map((it) => ({ ...it, dupe: book.lib.findDuplicate(it.type, it.fields) }));
  const fresh = items.filter((i) => !i.dupe).length;
  const rows = items.map((it, i) => `<tr><td><input type="checkbox" data-i="${i}" ${it.dupe ? '' : 'checked'} aria-label="Import this item"></td><td>${escapeHtml(TYPE[it.type]?.label || it.type)}</td><td>${end(citeSource(it, 'full', '', book.citeOpts))}</td><td>${it.dupe ? '<span class="chip amber">Already in library</span>' : it.type === 'other' ? '<span class="chip amber">Typed by hand</span>' : '<span class="chip ok">New</span>'}${(it.warnings || []).map((w) => `<span class="chip ${/does not match/.test(w) ? 'red' : 'grey'}">${escapeHtml(w)}</span>`).join('')}</td></tr>`).join('');
  const dateProblems = items.filter((it) => (it.warnings || []).some((w) => /does not match/.test(w))).length;
  let chosen = [];
  const ok = await modal({
    title: `Import from Zotero (${parsed.format})`, wide: true,
    body: `<p>${items.length} items found, ${fresh} new. Each is shown as it will print in Chicago 18th style. Untick anything you don't want.</p>
      ${dateProblems ? `<div class="issue red">${dateProblems} item${dateProblems > 1 ? 's have a date' : ' has a date'} that doesn't match the year in its title. Import them and correct the date on the Sources screen, or fix them in Zotero first.</div>` : ''}
      <div style="max-height:55vh;overflow-y:auto;border:1px solid var(--line);border-radius:10px"><table class="grid"><thead><tr><th></th><th>Type</th><th>First note</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`,
    buttons: [{ label: 'Cancel', value: false }, { label: 'Import ticked', kind: 'primary', value: true, action: (bd) => { chosen = [...bd.querySelectorAll('[data-i]:checked')].map((c) => items[+c.dataset.i]); } }],
  });
  if (!ok || !chosen.length) return;
  await book.snapshotSources('before Zotero import');
  let added = 0;
  for (const it of chosen) { const r = book.lib.addOrReuse(it.type, it.fields, 'zotero'); if (!r.reused) added++; }
  await book.saveSources();
  toast(`Imported ${added} source${added === 1 ? '' : 's'} from Zotero.`);
}

// ---------------------------------------------------------------- library versions
async function libraryVersions(ctx) {
  const book = ctx.book();
  const snaps = await book.listSnapshots('_sources').catch(() => []);
  await modal({
    title: 'Versions of the source library',
    body: snaps.length ? snaps.slice(0, 30).map((s) => `<div class="ver"><span class="when">${escapeHtml(niceTime(s.when))}<br><span class="why">${escapeHtml(s.reason)}</span></span><button class="btn small" data-f="${escapeHtml(s.file)}">Restore</button></div>`).join('') : '<p class="help">A copy of the library is saved before each import, conversion, or editing session.</p>',
    onMount: (bd, close) => {
      for (const b of bd.querySelectorAll('[data-f]')) b.addEventListener('click', async () => {
        if (!(await confirmBox('Restore this version of the library?', 'The current library is kept as a version first. Notes that cite sources added since then will show “source deleted” until linked again.', 'Restore'))) return;
        await book.restoreSourcesSnapshot(b.dataset.f);
        close(null); ctx.refresh(); toast('Library restored.');
      });
    },
  });
}

// ---------------------------------------------------------------- source check
export async function sourceCheck(ctx) {
  const book = ctx.book();
  const lib = book.lib;
  const chapters = book.order.map((id) => book.chapter(id));
  const use = lib.usage(chapters);
  const sec = [];
  // Chicago 18th
  const cc = chicagoCheck(book);
  const noteItems = cc.notes.filter((n) => n.rule !== 'draft');
  const draftN = cc.notes.filter((n) => n.rule === 'draft').length;
  const srcN = cc.sources.reduce((a, x) => a + x.items.length, 0);
  const clean = !noteItems.length && !srcN && !draftN;
  sec.push(`<h3>Chicago 18th check ${clean ? '<span class="chip ok">every note and bibliography entry passes</span>' : `<span class="chip ${noteItems.some((n) => n.level === 'red') ? 'red' : 'amber'}">${noteItems.length + srcN} to fix</span>`}</h3>
    <p class="help">Checked ${cc.counts.checked} notes and the ${cc.counts.sources} sources they cite. Notes linked to sources are written by Scribiq to the 18th edition; this check confirms the finished text and lists what only you can fix in a source's details.${draftN ? ` <b>${draftN} note${draftN > 1 ? 's are' : ' is'} not linked yet</b> and print exactly as typed, so ${draftN > 1 ? 'they are' : 'it is'} not guaranteed to follow Chicago.` : ''}</p>`);
  if (noteItems.length) {
    const byCh = new Map();
    for (const n of noteItems) { if (!byCh.has(n.chId)) byCh.set(n.chId, []); byCh.get(n.chId).push(n); }
    sec.push(`<details open><summary>${noteItems.length} in notes</summary>${[...byCh.entries()].map(([id, arr]) => `<div class="chk-row"><b>${escapeHtml(chapterHeading(book.chapter(id)))}</b><div>${arr.map((n) => `<div class="cc-item"><span class="chip ${n.level}">note ${n.num ?? '?'}</span> ${escapeHtml(n.text)}</div>`).join('')}</div><div class="chk-act"><button class="btn small" data-open="${id}" data-note="${arr[0].noteId}">Open</button></div></div>`).join('')}</details>`);
  }
  if (srcN) {
    sec.push(`<details open><summary>${srcN} in source details</summary>${cc.sources.map((x, i) => `<div class="chk-src"><button class="link" data-src="${x.id}">${escapeHtml(sourceLabel(x.src).text)}</button>${x.items.map((it, j) => `<div class="cc-item">${escapeHtml(it.text)}${it.fix ? ` <button class="btn small" data-fix="${i}:${j}">Use this</button>` : ''}</div>`).join('')}</div>`).join('')}
      ${cc.sources.some((x) => x.items.some((it) => it.fix)) ? '<p><button class="btn small" id="cc-fixall">Put every suggested title into title case</button></p>' : ''}</details>`);
  }
  // notes
  const chRows = chapters.map((ch) => ({ ch, issues: chapterIssues(ch, lib) })).filter((r) => r.issues.some((i) => i.level !== 'blue'));
  const draftTotal = chapters.reduce((a, ch) => a + (ch.notes || []).filter((n) => !(n.cites && n.cites.length) && !n.commentOnly).length, 0);
  sec.push(`<h3>Notes ${draftTotal ? `<span class="chip amber">${draftTotal} not yet linked</span>` : '<span class="chip ok">all linked</span>'}</h3>`);
  sec.push(chRows.length ? chRows.map((r) => `<div class="chk-row"><b>${escapeHtml(chapterHeading(r.ch))}</b><div>${r.issues.filter((i) => i.level !== 'blue').map((i) => `<span class="chip ${i.level}">${escapeHtml(i.text)}</span>`).join('')}</div>
    <div class="chk-act"><button class="btn small" data-open="${r.ch.id}">Open</button>${r.issues.some((i) => i.kind === 'draft') ? `<button class="btn small accent" data-link="${r.ch.id}">Link notes</button>` : ''}</div></div>`).join('') : '<p class="help">No note problems.</p>');
  // sources
  const notCited = lib.all().filter((s) => !use.has(s.id));
  const missing = lib.all().filter((s) => missingFields(s).length);
  const typed = lib.all().filter((s) => s.type === 'other');
  const dupes = likelyCopies(lib, use).map((p) => [p.a, p.b]);
  const variants = lib.spellingVariants();
  const untidy = lib.all().filter((s) => wouldTidy(s, book.house));
  sec.push('<h3>Sources</h3>');
  const list = (arr, fn) => arr.slice(0, 40).map(fn).join('') + (arr.length > 40 ? `<p class="help">…and ${arr.length - 40} more (filter them on the Sources screen).</p>` : '');
  sec.push(`<details ${notCited.length ? '' : 'open'}><summary>${notCited.length} not cited anywhere</summary>${list(notCited, (s) => `<div class="chk-src"><button class="link" data-src="${s.id}">${escapeHtml(sourceLabel(s).text)}</button></div>`)}</details>`);
  sec.push(`<details><summary>${missing.length} with details missing</summary>${list(missing, (s) => `<div class="chk-src"><button class="link" data-src="${s.id}">${escapeHtml(sourceLabel(s).text)}</button> <span class="help">needs ${missingFields(s).map((k) => FIELDS[k].label.toLowerCase()).join(', ')}</span></div>`)}</details>`);
  sec.push(`<details><summary>${typed.length} typed by hand (not built from fields)</summary>${list(typed, (s) => `<div class="chk-src"><button class="link" data-src="${s.id}">${escapeHtml(sourceLabel(s).text)}</button></div>`)}</details>`);
  sec.push(`<details ${dupes.length ? 'open' : ''}><summary>${dupes.length} likely cop${dupes.length === 1 ? 'y' : 'ies'} of the same source ${dupes.length ? '<button class="btn small" id="chk-copies">Check for copies</button>' : ''}</summary>${list(dupes, ([a, b]) => `<div class="chk-src"><button class="link" data-src="${a.id}">${escapeHtml(sourceLabel(a).text)}</button> and <button class="link" data-src="${b.id}">${escapeHtml(sourceLabel(b).text)}</button></div>`)}</details>`);
  sec.push(`<details ${untidy.length ? 'open' : ''}><summary>${untidy.length} not yet in house style ${untidy.length ? '<button class="btn small" id="chk-tidy">Tidy all</button>' : ''}</summary>${list(untidy, (s) => `<div class="chk-src"><button class="link" data-src="${s.id}">${escapeHtml(sourceLabel(s).text)}</button></div>`)}</details>`);
  sec.push(`<details ${variants.length ? 'open' : ''}><summary>${variants.length} name${variants.length === 1 ? '' : 's'} spelled more than one way</summary>${variants.map((v, i) => `<div class="chk-src"><span class="help">${escapeHtml(FIELDS[v.field].label)}:</span> ${v.values.map((x) => `“${escapeHtml(x)}”`).join(' / ')} <button class="btn small" data-var="${i}">Make them the same</button></div>`).join('')}</details>`);

  await modal({
    title: 'Source check', wide: true, body: `<div class="chk">${sec.join('')}</div>`,
    onMount: (bd, close) => {
      for (const b of bd.querySelectorAll('[data-open]')) b.addEventListener('click', () => { close(null); ctx.openChapterAtNote(b.dataset.open, b.dataset.note || null); });
      const applyFix = async (list) => {
        await book.snapshotSources('before title case');
        for (const [i, j] of list) { const x = cc.sources[i]; const it = x.items[j]; const s = lib.get(x.id); s.fields[it.fix.field] = it.fix.value; s.updatedAt = new Date().toISOString(); }
        lib.dirty = true; await book.saveSources();
        close(null); toast(`${list.length} title${list.length === 1 ? '' : 's'} changed to title case. The library's earlier version is in Versions.`); ctx.refresh();
      };
      for (const b of bd.querySelectorAll('[data-fix]')) b.addEventListener('click', () => applyFix([b.dataset.fix.split(':').map(Number)]));
      const fa = bd.querySelector('#cc-fixall');
      if (fa) fa.addEventListener('click', () => applyFix(cc.sources.flatMap((x, i) => x.items.map((it, j) => (it.fix ? [i, j] : null)).filter(Boolean))));
      for (const b of bd.querySelectorAll('[data-link]')) b.addEventListener('click', () => { close(null); ctx.openConvert(b.dataset.link); });
      for (const b of bd.querySelectorAll('[data-src]')) b.addEventListener('click', () => { close(null); ctx.showSource(b.dataset.src); });
      const cb = bd.querySelector('#chk-copies');
      if (cb) cb.addEventListener('click', (e) => { e.preventDefault(); close(null); copiesDialog(ctx).then((done) => { if (done) ctx.refresh(); }); });
      const tb = bd.querySelector('#chk-tidy');
      if (tb) tb.addEventListener('click', async (e) => {
        e.preventDefault();
        await book.snapshotSources('before tidy all');
        for (const s of untidy) lib.update(s.id, s.type, s.fields); // update() applies house style
        await book.saveSources();
        close(null); toast(`${untidy.length} source${untidy.length === 1 ? '' : 's'} tidied. The library's earlier version is in Versions.`); ctx.refresh();
      });
      for (const b of bd.querySelectorAll('[data-var]')) b.addEventListener('click', async () => {
        const v = variants[+b.dataset.var];
        let pick = null;
        const ok = await modal({
          title: 'Use one spelling everywhere',
          body: `<p>Every source using any of these will be changed to the one you choose.</p>${v.values.map((x, i) => `<label class="opt"><input type="radio" name="vv" value="${i}" ${i === 0 ? 'checked' : ''}> ${escapeHtml(x)}</label>`).join('')}`,
          buttons: [{ label: 'Cancel', value: false }, { label: 'Change', kind: 'primary', value: true, action: (b2) => { pick = v.values[+b2.querySelector('input[name=vv]:checked').value]; } }],
        });
        if (!ok) return;
        await book.beforeSourcesChange();
        let n = 0;
        for (const s of lib.all()) if (v.values.includes(s.fields[v.field]) && s.fields[v.field] !== pick) { s.fields[v.field] = pick; s.updatedAt = new Date().toISOString(); n++; }
        lib.dirty = true; await book.saveSources();
        close(null); toast(`${n} source${n === 1 ? '' : 's'} changed.`); ctx.refresh();
      });
    },
  });
}
