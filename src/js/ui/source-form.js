// The form for one source: type, the fields that type needs, and live Chicago previews.

import { TYPES, TYPE, FIELDS, WORDING, hasWording, missingFields } from '../cite/types.js';
import { citeSource, bibEntry, end, titleCase } from '../cite/chicago.js';
import { escapeHtml } from '../util.js';

let listSeq = 0;

export function sourceForm(container, { type = 'book', fields = {} } = {}, { lib, citeOpts, onChange } = {}) {
  const state = { type, fields: { ...fields } };
  const uid = ++listSeq;

  const typeOptions = ['primary', 'published'].map((g) => `<optgroup label="${g === 'primary' ? 'Records and archives' : 'Published'}">${TYPES.filter((t) => t.group === g).map((t) => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join('')}</optgroup>`).join('');

  container.innerHTML = `
    <div class="sf">
      <div class="field" style="margin-bottom:12px"><label for="sf-type-${uid}">Type of source</label>
        <select id="sf-type-${uid}" class="sf-type">${typeOptions}</select></div>
      <div class="sf-fields"></div>
      <div class="sf-preview">
        <p class="cap" style="margin-top:14px">How it prints (Chicago 18th)</p>
        <div class="pv"><span class="pv-l">First note in a chapter</span><div class="pv-full"></div></div>
        <div class="pv"><span class="pv-l">Later notes</span><div class="pv-short"></div></div>
        <div class="pv"><span class="pv-l">Bibliography</span><div class="pv-bib"></div></div>
        <div class="sf-missing"></div>
      </div>
    </div>`;
  const sel = container.querySelector('.sf-type');
  sel.value = TYPE[state.type] ? state.type : 'other';

  const renderFields = () => {
    const t = TYPE[state.type] || TYPE.other;
    const box = container.querySelector('.sf-fields');
    const wording = hasWording(state) ? WORDING : [];
    const row = (k) => {
      const d = FIELDS[k];
      const id = `sf-${uid}-${k}`;
      const v = state.fields[k] || '';
      const req = t.required.includes(k) ? ' <span class="req" title="Needed">*</span>' : '';
      let input;
      if (d.kind === 'names') input = `<textarea id="${id}" data-k="${k}" rows="2" placeholder="Surname, Given names">${escapeHtml(v)}</textarea>`;
      else if (d.kind === 'long') input = `<textarea id="${id}" data-k="${k}" rows="3">${escapeHtml(v)}</textarea>`;
      else if (d.kind === 'select') input = `<select id="${id}" data-k="${k}">${d.options.map(([ov, ol]) => `<option value="${ov}" ${v === ov ? 'selected' : ''}>${escapeHtml(ol)}</option>`).join('')}</select>`;
      else {
        const list = d.list && lib ? lib.suggestions(k) : [];
        const lid = list.length ? `dl-${uid}-${k}` : '';
        input = `<input id="${id}" data-k="${k}" value="${escapeHtml(v)}" ${lid ? `list="${lid}"` : ''} autocomplete="off">${lid ? `<datalist id="${lid}">${list.map((x) => `<option value="${escapeHtml(x)}">`).join('')}</datalist>` : ''}`;
      }
      const tc = ['title', 'container', 'shortTitle'].includes(k) && ['book', 'chapter', 'journal', 'thesis', 'reference', 'website', 'newspaper', 'image'].includes(state.type)
        ? `<button type="button" class="link tc" data-tc="${k}" title="Capitalise as Chicago title case">Title case</button>` : '';
      return `<div class="field sf-row"><label for="${id}">${escapeHtml(d.label)}${req} ${tc}</label>${input}${d.hint ? `<div class="help">${escapeHtml(d.hint)}</div>` : ''}</div>`;
    };
    box.innerHTML = (wording.length ? `<p class="cap sf-wide">Wording from ReTrail: this is what prints</p>${wording.map(row).join('')}<p class="help sf-wide">To change how a note prints, change it here, or in ReTrail and import again. To use Scribiq's own wording instead, empty these boxes.</p><p class="cap sf-wide" style="margin-top:16px">Details: kept for searching and the family tree checks</p>` : '') + t.fields.map(row).join('');
    for (const b of box.querySelectorAll('[data-tc]')) b.addEventListener('click', (e) => {
      e.preventDefault();
      const k = b.dataset.tc;
      const el = box.querySelector(`[data-k="${k}"]`);
      el.value = titleCase(el.value); state.fields[k] = el.value; update();
    });
    for (const el of box.querySelectorAll('[data-k]')) {
      el.addEventListener('input', () => { state.fields[el.dataset.k] = el.value; update(); });
      el.addEventListener('change', () => { state.fields[el.dataset.k] = el.value; update(); });
    }
    update();
  };

  const update = () => {
    const src = { type: state.type, fields: state.fields };
    const o = citeOpts || {};
    container.querySelector('.pv-full').innerHTML = end(citeSource(src, 'full', '', o)) || '<span class="help">Fill in the fields</span>';
    container.querySelector('.pv-short').innerHTML = end(citeSource(src, 'short', '', o)) || '';
    const b = bibEntry(src, o);
    container.querySelector('.pv-bib').innerHTML = b || '<span class="help">Chicago leaves this kind of source out of the bibliography.</span>';
    const miss = missingFields(src);
    container.querySelector('.sf-missing').innerHTML = miss.length ? `<div class="issue amber">Still needed: ${miss.map((k) => escapeHtml(FIELDS[k].label)).join(', ')}</div>` : '';
    if (onChange) onChange(src);
  };

  sel.addEventListener('change', () => { state.type = sel.value; renderFields(); });
  renderFields();

  return {
    value: () => {
      const t = TYPE[state.type] || TYPE.other;
      const f = {};
      for (const k of hasWording(state) ? [...t.fields, ...WORDING] : t.fields) if (state.fields[k] && String(state.fields[k]).trim()) f[k] = String(state.fields[k]).trim();
      return { type: state.type, fields: f };
    },
    focus: () => { const el = container.querySelector('.sf-fields [data-k]'); if (el) el.focus(); },
  };
}
