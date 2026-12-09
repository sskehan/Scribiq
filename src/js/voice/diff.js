// Comparing the chapter with Claude's version: paragraphs are paired up, then each changed
// paragraph is compared word by word and checked for things that must not change.

import { escapeHtml } from '../util.js';
import { hasHedge, findQuotes } from '../cite/quotes.js';
import { findUS, findAvoid } from './voice.js';

const decode = (s) => String(s).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export const plain = (h) => decode(String(h).replace(/<sup class="nref[^>]*><\/sup>/g, '').replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const words = (s) => plain(s).toLowerCase().match(/[a-z0-9À-ɏ’']+/g) || [];
const kind = (b) => (b.startsWith('<hr') ? 'hr' : b.startsWith('<h2') ? 'h2' : b.startsWith('<blockquote') ? 'q' : b.startsWith('<div class="ednote"') ? 'ed' : 'p');

function similarity(a, b) {
  if (a === b) return 1;
  if (kind(a) !== kind(b)) return 0;
  const A = new Set(words(a)); const B = new Set(words(b));
  if (!A.size && !B.size) return 1;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.max(A.size, B.size);
}

// Two paragraphs are the same if they differ only in how a character is written
// (a plain " in the chapter comes back as &quot; from the marked text).
const decodeEntities = (h) => String(h).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export function sameHtml(a, b) { return a === b || decodeEntities(a) === decodeEntities(b); }

// Pair old and new paragraphs (longest common subsequence on similar paragraphs).
export function alignBlocks(oldB, newB) {
  const n = oldB.length; const m = newB.length;
  const S = [];
  for (let i = 0; i < n; i++) { S.push(new Float64Array(m)); for (let j = 0; j < m; j++) S[i][j] = similarity(oldB[i], newB[j]); }
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const pair = S[i][j] >= 0.4 ? dp[i + 1][j + 1] + 1 + S[i][j] : -1;
    dp[i][j] = Math.max(pair, dp[i + 1][j], dp[i][j + 1]);
  }
  const ops = [];
  let i = 0; let j = 0;
  while (i < n && j < m) {
    if (S[i][j] >= 0.4 && dp[i][j] === dp[i + 1][j + 1] + 1 + S[i][j]) {
      ops.push({ type: sameHtml(oldB[i], newB[j]) ? 'same' : 'change', a: oldB[i], b: newB[j] }); i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'delete', a: oldB[i] }); i++; }
    else { ops.push({ type: 'insert', b: newB[j] }); j++; }
  }
  while (i < n) ops.push({ type: 'delete', a: oldB[i++] });
  while (j < m) ops.push({ type: 'insert', b: newB[j++] });
  return ops;
}

// Word-level comparison, shown as struck-out and underlined words.
export function wordDiffHtml(aHtml, bHtml) {
  const tok = (s) => plain(s).match(/\S+\s*/g) || []; // words keep their trailing space, so changed runs stay together
  const A = tok(aHtml); const B = tok(bHtml);
  const n = A.length; const m = B.length;
  if (n * m > 400000) return `<del>${escapeHtml(plain(aHtml))}</del> <ins>${escapeHtml(plain(bHtml))}</ins>`;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0; let j = 0; let out = '';
  const flush = (cls, buf) => (buf ? (cls ? `<${cls}>${escapeHtml(buf)}</${cls}>` : escapeHtml(buf)) : '');
  let del = ''; let ins = '';
  const emit = () => { out += flush('del', del) + flush('ins', ins); del = ''; ins = ''; };
  while (i < n && j < m) {
    if (A[i] === B[j]) { emit(); out += escapeHtml(A[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { del += A[i++]; }
    else { ins += B[j++]; }
  }
  while (i < n) del += A[i++];
  while (j < m) ins += B[j++];
  emit();
  return out;
}

const refsOf = (h) => (String(h).match(/data-note="([^"]+)"/g) || []).map((x) => x.slice(11, -1));
const infsOf = (h) => (String(h).match(/<span class="inf">/g) || []).length;

// Checks on one change. `ctx` = { oldAll (whole old chapter html), numOf (noteId -> number), voice }
export function checkChange(op, ctx) {
  const warn = [];
  const a = op.a || ''; const b = op.b || '';
  const ra = refsOf(a); const rb = refsOf(b);
  const lost = ra.filter((id) => !rb.includes(id));
  const added = rb.filter((id) => !ra.includes(id));
  if (op.type !== 'insert') for (const id of lost) warn.push({ level: 'red', text: `Note ${ctx.numOf.get(id) || '?'} is missing from this paragraph` });
  for (const id of added) warn.push({ level: 'amber', text: `Note ${ctx.numOf.get(id) || '?'} has moved here` });
  // quotations must not change
  if (op.type !== 'insert') {
    const before = findQuotes(a).map((q) => q.text);
    const after = plain(b);
    for (const q of before) if (!after.includes(q.replace(/\s+/g, ' ').trim())) warn.push({ level: 'red', text: `Quotation changed: “${q.slice(0, 60)}${q.length > 60 ? '…' : ''}”` });
    if (kind(a) === 'q' && kind(b) !== 'q' && op.type === 'change') warn.push({ level: 'red', text: 'A block quotation was turned into ordinary text' });
  }
  // inference
  if (infsOf(a) > infsOf(b)) warn.push({ level: 'amber', text: 'Inference marking removed' });
  if (infsOf(a) && !hasHedge(plain(b)) && hasHedge(plain(a))) warn.push({ level: 'amber', text: 'The hedging word (probably, perhaps…) is gone: inference may now read as fact' });
  // new facts: numbers and capitalised names that appear nowhere in the old chapter
  const oldText = ` ${plain(ctx.oldAll)} `;
  const fresh = [];
  for (const m of plain(b).matchAll(/(?:^|[\s(“"])((?:\d[\d,./–-]*\d|\d)|(?:[A-Z][a-z’']+(?:\s+[A-Z][a-z’']+)*))/g)) {
    const t = m[1];
    if (/^\d$/.test(t)) continue;
    if (!oldText.includes(t) && !/^(The|A|An|In|On|At|By|For|But|And|It|He|She|They|His|Her|Their|This|That|These|Those|When|Where|What|Which|Whether|While|With|From|After|Before|As|If|So|Yet|Then|There|Here|Even|Still|Only|Such|Each|Both|No|Not|Nor|Or|We|I|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Of|To|Its|Our|My|Your|Some|Many|Most|All|Any|Every|Over|Under|Within|Without|Through|Though|Although|Because|Since|Until|Once|Perhaps|Probably|Whatever|Whoever)$/.test(t)) fresh.push(t);
  }
  if (fresh.length) warn.push({ level: 'amber', text: `New names or numbers not elsewhere in the chapter: ${[...new Set(fresh)].slice(0, 6).join(', ')}. Check they are true.` });
  const us = findUS(plain(b)).filter((x) => !findUS(plain(a)).includes(x));
  if (us.length) warn.push({ level: 'amber', text: `US spelling: ${us.join(', ')}` });
  const av = findAvoid(plain(b), ctx.voice.avoid).filter((x) => !findAvoid(plain(a), ctx.voice.avoid).includes(x));
  if (av.length) warn.push({ level: 'amber', text: `Phrase on your avoid list: ${av.join(', ')}` });
  if (op.type === 'delete' && plain(a).split(' ').length > 8) warn.push({ level: 'amber', text: 'Claude removed this whole paragraph' });
  if (op.type === 'insert') warn.push({ level: 'amber', text: 'New paragraph added by Claude' });
  return warn;
}
