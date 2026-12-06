// The Voice screen: rules, style sheet, voice anchors, avoid list, versions, project pack.

import { $, modal, confirmBox, toast } from './common.js';
import { saveVoice, newVersion, exportProjectPack } from '../voice/voice.js';
import { fsx } from '../fsapi.js';
import { escapeHtml, debounce, niceTime, newId } from '../util.js';
import { createBookCheck } from './book-check.js';

export function createVoiceView(ctx) {
  // ctx: { book(), voice(), root, refresh(), openAt(chId, text) }
  const root = ctx.root;
  const save = debounce(async () => { await saveVoice(ctx.book(), ctx.voice()); }, 600);
  const check = createBookCheck(ctx);
  let tab = 'guide';
  const tabs = () => `<div class="vv-tabs" role="tablist"><button role="tab" data-tab="guide" class="${tab === 'guide' ? 'on' : ''}">Voice guide</button><button role="tab" data-tab="book" class="${tab === 'book' ? 'on' : ''}">Whole book</button></div>`;
  const wireTabs = () => { for (const b of root.querySelectorAll('[data-tab]')) b.addEventListener('click', async () => { tab = b.dataset.tab; if (tab === 'book') await save.flush(); render(); }); };

  async function renderBook() {
    const v = ctx.voice();
    root.innerHTML = `<div class="sv-head"><h1>Whole book <span class="chip grey">voice guide v${v.version}</span></h1>${tabs()}<span class="grow"></span><button class="btn" id="bc-refresh">Measure again</button></div><div class="bc-body" id="bc-root"><p class="help">Measuring…</p></div>`;
    wireTabs();
    $('#bc-refresh', root).addEventListener('click', () => renderBook());
    await check.render($('#bc-root', root));
  }

  function render() {
    if (tab === 'book') return renderBook();
    const v = ctx.voice();
    root.innerHTML = `
      <div class="sv-head">
        <h1>Voice guide <span class="chip grey">v${v.version}</span></h1>${tabs()}
        <span class="help">${v.savedAt ? `Saved as v${v.version} ${escapeHtml(niceTime(new Date(v.savedAt)))}` : 'Changes save as you type.'}</span>
        <span class="grow"></span>
        <button class="btn" id="vv-history">Earlier versions</button>
        <button class="btn" id="vv-new">Save as new version</button>
        <button class="btn primary" id="vv-pack">Export Claude project pack</button>
      </div>
      <div class="vv-body">
        <section class="vv-col">
          <div class="card-s"><p class="cap">Rules (one per line)</p>
            <textarea id="vv-rules" rows="8">${escapeHtml(v.rules.join('\n'))}</textarea></div>
          <div class="card-s"><p class="cap">Style sheet</p>
            <div id="vv-style"></div><button class="btn small" id="vv-addstyle">+ Add a row</button></div>
          <div class="card-s"><p class="cap">Never use these phrases</p>
            <div id="vv-avoid" class="chips"></div>
            <div style="display:flex;gap:6px;margin-top:8px"><input id="vv-avoid-in" placeholder="Add a phrase" style="flex:1"><button class="btn small" id="vv-avoid-add">Add</button></div></div>
        </section>
        <section class="vv-col">
          <div class="card-s"><p class="cap">Voice anchors: passages Claude imitates</p>
            <p class="help">In a chapter, select a passage you're happy with and press <b>Voice anchor</b> in the toolbar. Three to five is ideal.</p>
            <div id="vv-anchors"></div></div>
          <div class="card-s"><p class="cap">Using it with Claude</p>
            <ol class="steps" style="line-height:1.7">
              <li><b>Export Claude project pack</b> (top right). It saves three files in your book's <i>exports</i> folder.</li>
              <li>In Claude, open your book's project. Add <i>Voice guide</i> and <i>Chapter summaries</i> to the project's files, and paste <i>Project instructions</i> into the project's instructions.</li>
              <li>Whenever you save a new version of the guide, export the pack again and replace the files.</li>
            </ol></div>
        </section>
      </div>`;
    wireTabs();
    $('#vv-rules', root).addEventListener('input', (e) => { v.rules = e.target.value.split('\n').map((x) => x.trim()).filter(Boolean); save(); });
    const drawStyle = () => {
      $('#vv-style', root).innerHTML = v.style.map((s, i) => `<div class="vv-row"><input data-i="${i}" data-k="label" value="${escapeHtml(s.label)}" placeholder="e.g. Naming John"><input data-i="${i}" data-k="value" value="${escapeHtml(s.value)}" placeholder="Your rule"><button class="icon-btn" data-rm="${i}" aria-label="Remove row">✕</button></div>`).join('');
      for (const el of root.querySelectorAll('#vv-style input')) el.addEventListener('input', () => { v.style[+el.dataset.i][el.dataset.k] = el.value; save(); });
      for (const b of root.querySelectorAll('#vv-style [data-rm]')) b.addEventListener('click', () => { v.style.splice(+b.dataset.rm, 1); save(); drawStyle(); });
    };
    drawStyle();
    $('#vv-addstyle', root).addEventListener('click', () => { v.style.push({ label: '', value: '' }); drawStyle(); });
    const drawAvoid = () => {
      $('#vv-avoid', root).innerHTML = v.avoid.map((a, i) => `<span class="chip red">${escapeHtml(a)} <button class="link" data-a="${i}" aria-label="Remove ${escapeHtml(a)}">✕</button></span>`).join('');
      for (const b of root.querySelectorAll('[data-a]')) b.addEventListener('click', () => { v.avoid.splice(+b.dataset.a, 1); save(); drawAvoid(); });
    };
    drawAvoid();
    const addAvoid = () => { const el = $('#vv-avoid-in', root); const t = el.value.trim(); if (t && !v.avoid.includes(t)) { v.avoid.push(t); save(); drawAvoid(); } el.value = ''; };
    $('#vv-avoid-add', root).addEventListener('click', addAvoid);
    $('#vv-avoid-in', root).addEventListener('keydown', (e) => { if (e.key === 'Enter') addAvoid(); });
    const drawAnchors = () => {
      $('#vv-anchors', root).innerHTML = v.anchors.length ? v.anchors.map((a, i) => `<div class="anchor"><div class="help">${escapeHtml(a.from || '')}</div><div class="anchor-text">${escapeHtml(a.text)}</div><button class="link" data-x="${i}">Remove</button></div>`).join('') : '<p class="help">No anchors yet.</p>';
      for (const b of root.querySelectorAll('[data-x]')) b.addEventListener('click', () => { v.anchors.splice(+b.dataset.x, 1); save(); drawAnchors(); });
    };
    drawAnchors();
    $('#vv-new', root).addEventListener('click', async () => {
      let note = '';
      const ok = await modal({
        title: `Save as voice guide v${v.version + 1}`,
        body: `<p>Chapters revised under v${v.version} will show as “revised under an older guide”, so you can see which need another pass.</p><div class="field"><label for="vn">What changed (optional)</label><input id="vn"></div>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Save new version', kind: 'primary', value: true, action: (bd) => { note = $('#vn', bd).value; } }],
      });
      if (!ok) return;
      await save.flush();
      newVersion(v, note);
      await saveVoice(ctx.book(), v);
      toast(`Voice guide v${v.version} saved. Export the project pack again for Claude.`, false, 6000);
      render(); ctx.refresh();
    });
    $('#vv-history', root).addEventListener('click', () => {
      const h = (v.history || []).slice().reverse();
      modal({ title: 'Earlier versions', body: h.length ? h.map((x) => `<div class="ver"><span class="when"><b>v${x.version}</b>${x.note ? ` · ${escapeHtml(x.note)}` : ''}<br><span class="why">${x.rules.length} rules, ${x.anchors.length} anchors, ${x.avoid.length} avoided phrases</span></span></div>`).join('') : '<p class="help">No earlier versions yet.</p>' });
    });
    $('#vv-pack', root).addEventListener('click', async () => {
      await save.flush();
      try { const dir = await exportProjectPack(ctx.book(), v); await modal({ title: 'Claude project pack saved', body: `<p>Three files are in this folder:</p><p class="savedpath">${escapeHtml(dir)}</p>`, buttons: [{ label: 'Done', value: true }, { label: 'Open the folder', kind: 'primary', action: () => { fsx.reveal(dir); } }] }); }
      catch (e) { toast(`Could not export: ${e}`, true); }
    });
  }
  return { render, showTab: (t) => { tab = t; render(); } };
}
