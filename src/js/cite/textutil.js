// Conversions between the app's note HTML and plain text with *italics*.

export function htmlToMarked(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/<\/?(em|i)>/g, '*')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function markedToHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .trim();
}

export function htmlToPlain(html) { return htmlToMarked(html).replace(/\*/g, ''); }

// Words in the draft that do not appear in the new version (and vice versa).
const STOP = new Set(['the', 'of', 'and', 'a', 'an', 'in', 'to', 'for', 'on', 'at', 'by', 'p', 'pp', 'no', 'vol', 'see', 'also', 'ed', 'eds', 'comp']);
function tokens(s) {
  return htmlToPlain(s)
    .toLowerCase()
    .replace(/[“”"‘’'`]/g, '')
    .replace(/[–—-]/g, ' ')
    .split(/[^a-z0-9À-ɏ/]+/)
    .filter((t) => t && !STOP.has(t));
}
export function wordDiff(beforeHtml, afterHtml) {
  const after = new Map();
  for (const t of tokens(afterHtml)) after.set(t, (after.get(t) || 0) + 1);
  const lost = [];
  for (const t of tokens(beforeHtml)) {
    const n = after.get(t) || 0;
    if (n > 0) after.set(t, n - 1); else lost.push(t);
  }
  const added = [];
  for (const [t, n] of after) for (let i = 0; i < n; i++) added.push(t);
  return { lost, added };
}
