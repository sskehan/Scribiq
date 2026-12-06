// Shared screen helpers: toasts, busy overlay, dialogs.
import { escapeHtml } from '../util.js';

export const $ = (sel, root = document) => root.querySelector(sel);

export function toast(msg, bad = false, ms = 3800) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), ms);
}

export function busy(text) {
  if (text) { $('#busy-text').textContent = text; $('#busy').classList.remove('hidden'); }
  else $('#busy').classList.add('hidden');
}

// modal({title, body (html), wide, buttons:[{label, kind, value, close}]}) -> Promise(value)
export function modal({ title, body, wide = false, buttons = [{ label: 'Close', value: null }], onMount }) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    const bd = document.createElement('div');
    bd.className = 'backdrop';
    bd.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <header><h2>${escapeHtml(title)}</h2><button class="icon-btn" data-x aria-label="Close">✕</button></header>
      <div class="mbody">${body}</div>
      <footer></footer></div>`;
    const foot = bd.querySelector('footer');
    const close = (v) => { bd.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    for (const b of buttons) {
      const el = document.createElement('button');
      el.className = `btn ${b.kind || ''} ${b.left ? 'left' : ''}`;
      el.textContent = b.label;
      el.addEventListener('click', async () => {
        if (b.action) { const keep = await b.action(bd); if (keep === false) return; }
        close(b.value);
      });
      foot.appendChild(el);
    }
    if (!buttons.length) foot.remove();
    bd.querySelector('[data-x]').addEventListener('click', () => close(null));
    const onKey = (e) => { if (e.key === 'Escape' && root.lastElementChild === bd) { e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', onKey);
    root.appendChild(bd);
    if (onMount) onMount(bd, close);
    const firstBtn = foot && foot.querySelector('.btn.primary');
    if (firstBtn) firstBtn.focus();
  });
}

export const confirmBox = (title, text, okLabel = 'OK', kind = 'primary') =>
  modal({ title, body: `<p>${text}</p>`, buttons: [{ label: 'Cancel', value: false }, { label: okLabel, kind, value: true }] });

