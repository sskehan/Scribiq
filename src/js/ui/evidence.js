// Stage 3 on the Sources screen: evidence notes and transcriptions (with scans) for a source.
// Neither is ever printed. Transcriptions are what quotations in the text are checked against.

import { $, confirmBox, toast } from './common.js';
import { fsx } from '../fsapi.js';
import { escapeHtml, debounce, newId, joinPath } from '../util.js';

export const EVIDENCE = {
  form: { label: 'What you have', options: ['', 'Original document', 'Certified copy', 'Image or photocopy of the original', 'Transcript', 'Abstract or extract', 'Index entry', 'Published (book, article, website)', 'Family tradition or memory'] },
  informant: { label: 'Information is', options: ['', 'Firsthand (informant was present)', 'Secondhand (informant was not present)', 'Mixed', 'Unknown', 'Not applicable'] },
  trust: { label: 'How far you trust it', options: ['', 'High', 'Moderate', 'Low', 'Unresolved conflict'] },
};

export function evidencePanel(container, src, book, onChange) {
  const ev = { ...(src.evidence || {}) };
  container.innerHTML = `
    <p class="cap">Evidence (not printed)</p>
    <div class="ev-grid">
      ${Object.entries(EVIDENCE).map(([k, d]) => `<div class="field"><label for="ev-${k}">${escapeHtml(d.label)}</label><select id="ev-${k}" data-ev="${k}">${d.options.map((o) => `<option ${ev[k] === o ? 'selected' : ''} value="${escapeHtml(o)}">${escapeHtml(o || '—')}</option>`).join('')}</select></div>`).join('')}
      <div class="field"><label for="ev-viewed">Where and when you viewed it</label><input id="ev-viewed" data-ev="viewed" value="${escapeHtml(ev.viewed || '')}" placeholder="e.g. viewed at Blaxland Library, 8 July 2026"></div>
    </div>
    <div class="field"><label for="ev-note">Notes on reliability and conflicts with other sources</label><textarea id="ev-note" data-ev="note" rows="2" placeholder="e.g. age given as 28; the census says 26">${escapeHtml(ev.note || '')}</textarea></div>`;
  const save = debounce(async () => {
    await book.beforeSourcesChange();
    src.evidence = { ...ev };
    for (const k of Object.keys(src.evidence)) if (!src.evidence[k]) delete src.evidence[k];
    src.updatedAt = new Date().toISOString();
    book.lib.dirty = true;
    await book.saveSources();
    if (onChange) onChange();
  }, 700);
  for (const el of container.querySelectorAll('[data-ev]')) {
    el.addEventListener('input', () => { ev[el.dataset.ev] = el.value; save(); });
    el.addEventListener('change', () => { ev[el.dataset.ev] = el.value; save(); });
  }
}

const IMG = /\.(jpe?g|png|gif|webp|bmp)$/i;
const mime = (n) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }[n.split('.').pop().toLowerCase()] || 'application/octet-stream');

export function transcriptionsPanel(container, src, book, onChange) {
  const list = () => (src.transcriptions = src.transcriptions || []);
  const save = debounce(async () => {
    await book.beforeSourcesChange();
    src.updatedAt = new Date().toISOString();
    book.lib.dirty = true;
    await book.saveSources();
    if (onChange) onChange();
  }, 700);
  const dirOf = () => book.p('attachments', src.id);

  const draw = () => {
    container.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;margin-top:18px"><p class="cap" style="margin:0">Transcriptions and scans (not printed)</p><span class="grow"></span>
        <button class="btn small" id="tr-add">+ Add transcription</button></div>
      <p class="help">Type the document word for word, keeping its spelling. Quotations in your chapters that cite this source are checked against it.</p>
      <div id="tr-list"></div>`;
    const box = $('#tr-list', container);
    if (!list().length) box.innerHTML = '<p class="help">None yet.</p>';
    list().forEach((t, i) => {
      const card = document.createElement('div');
      card.className = 'tr-card';
      card.innerHTML = `
        <div style="display:flex;gap:8px;align-items:center">
          <input class="tr-label" value="${escapeHtml(t.label || '')}" placeholder="Label, e.g. Page 1, Entry 38" aria-label="Label">
          <button class="btn small tr-attach">Attach scan or photo</button>
          <button class="icon-btn tr-del" aria-label="Delete this transcription" title="Delete">✕</button>
        </div>
        <textarea class="tr-text" rows="6" placeholder="Exact transcription" aria-label="Transcription">${escapeHtml(t.text || '')}</textarea>
        <div class="tr-files"></div>`;
      card.querySelector('.tr-label').addEventListener('input', (e) => { t.label = e.target.value; save(); });
      card.querySelector('.tr-text').addEventListener('input', (e) => { t.text = e.target.value; save(); });
      card.querySelector('.tr-del').addEventListener('click', async () => {
        if ((t.text || '').trim() && !(await confirmBox('Delete this transcription?', 'Attached files stay in the book folder. The library’s earlier version is kept in Versions.', 'Delete', 'danger'))) return;
        list().splice(i, 1); save(); draw();
      });
      card.querySelector('.tr-attach').addEventListener('click', async () => {
        const path = await fsx.pickFile({ title: 'Choose a scan, photo or PDF', filters: [{ name: 'Images and PDFs', extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'pdf'] }] });
        if (!path) return;
        try {
          const name = await fsx.copyInto(path, dirOf());
          (t.files = t.files || []).push({ name });
          save(); draw();
          toast('Copied into the book folder, so it is backed up with the book.');
        } catch (e) { toast(`Could not attach: ${e}`, true); }
      });
      const files = card.querySelector('.tr-files');
      for (const [fi, fobj] of (t.files || []).entries()) {
        const fp = joinPath(dirOf(), fobj.name);
        const el = document.createElement('div');
        el.className = 'tr-file';
        el.innerHTML = `${IMG.test(fobj.name) ? '<img alt="" class="tr-thumb">' : '<span class="tr-doc">PDF</span>'}<span class="tr-name">${escapeHtml(fobj.name)}</span>
          <button class="btn small tr-open">Open</button><button class="link tr-rm">Remove</button>`;
        el.querySelector('.tr-open').addEventListener('click', () => fsx.openPath(fp));
        el.querySelector('.tr-rm').addEventListener('click', () => { t.files.splice(fi, 1); save(); draw(); });
        if (IMG.test(fobj.name)) fsx.readB64(fp).then((b64) => { el.querySelector('img').src = `data:${mime(fobj.name)};base64,${b64}`; }).catch(() => {});
        files.appendChild(el);
      }
      box.appendChild(card);
    });
    $('#tr-add', container).addEventListener('click', () => { list().push({ id: newId('tr'), label: '', text: '', files: [] }); save(); draw(); });
  };
  draw();
}
