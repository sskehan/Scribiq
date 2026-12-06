// Small shared helpers. No dependencies.

export function newId(prefix = 'x') {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rnd}`;
}

export function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Timestamp safe for file names: 2026-12-06 1705-32
export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

export function parseStamp(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d)(\d\d)(?:-(\d\d))?/.exec(s);
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

export function niceTime(d) {
  if (!d) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today ${time}`;
  if (d.toDateString() === y.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })} ${time}`;
}

export function wordCount(text) {
  const m = String(text).match(/[A-Za-z0-9À-ɏ’'\-]+/g);
  return m ? m.length : 0;
}

// Plain text from an HTML string (works in browser and in tests without a DOM).
export function htmlToText(html) {
  return String(html)
    .replace(/<sup[^>]*class="nref"[^>]*>.*?<\/sup>/g, '')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/(p|h2|h3|div|blockquote|li)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

export function safeFileName(s) {
  return String(s).replace(/[\\/:*?"<>|#&']/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); return fn(...args); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export function joinPath(...parts) {
  // Windows-friendly join that also works for forward-slash paths.
  const sep = parts.some((p) => String(p).includes('\\')) ? '\\' : '/';
  return parts
    .filter((p) => p !== '' && p != null)
    .map((p, i) => {
      let s = String(p);
      if (i > 0) s = s.replace(/^[\\/]+/, '');
      if (i < parts.length - 1) s = s.replace(/[\\/]+$/, '');
      return s;
    })
    .join(sep);
}

export function baseName(p) {
  return String(p).split(/[\\/]/).filter(Boolean).pop() || '';
}
