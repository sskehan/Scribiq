// Claude passes on a chapter (Flow, Human, AI check, Source check).
// The chapter goes out as plain text with markers that must come back unchanged:
//   [N3]            a note reference (note 3 in reading order)
//   {INF}…{/INF}    words you marked as inference
//   [[ED: …]]       an editorial note paragraph
//   ## Heading, > quotation, * * * scene break, *italics*
// The reply is turned back into the chapter's own HTML, and compared paragraph by paragraph.

import { noteOrder } from '../notes.js';
import { renderChapterNotes } from '../cite/render.js';
import { chapterHeading } from '../exporter.js';
import { escapeHtml } from '../util.js';
import { hasHedge } from '../cite/quotes.js';
import { findUS, findAvoid } from './voice.js';
import { citeSource } from '../cite/chicago.js';

export const PASSES = {
  mine: {
    label: 'My own text',
    blurb: 'Paste a paragraph or a whole chapter you wrote. It is compared with the chapter change by change.',
    task: '',
    merge: true,
  },
  flow: {
    label: 'Flow pass',
    blurb: 'Smoother sentences and joins between paragraphs. Same facts, same order.',
    task: 'Improve the flow: clearer sentences, better transitions between paragraphs, less repetition. Keep every fact, the order of the evidence, and the meaning of each sentence. Make the smallest changes that do the job.',
    merge: true,
  },
  human: {
    label: 'Human pass',
    blurb: 'Makes it sound like you: plain, personal, varied sentences.',
    task: 'Make the prose sound like the author, following the voice guide and its anchors: a plain, personal narrator, varied sentence length, no stock or machine-sounding phrasing. Do not add facts or change what is claimed.',
    merge: true,
  },
  ai: {
    label: 'AI check',
    blurb: 'Finds and fixes phrases that sound machine-written. Minimal changes.',
    task: 'Find phrases, patterns and clichés that sound machine-written (over-smooth transitions, grand summaries, triplets, "testament to"-style phrasing) and rewrite only those, as plainly as possible. Leave everything else exactly as it is.',
    merge: true,
  },
  source: {
    label: 'Source check',
    blurb: 'Lists claims that need a source. Does not change the text.',
    task: 'Do not rewrite anything. List every claim of fact that has no note marker and needs one, and every place where an inference is stated as fact. A sentence that already carries a note marker is sourced: do not list it, and do not suggest a source for it. The sources under SOURCES ALREADY IN THIS CHAPTER are acknowledged; do not ask for them again.',
    merge: false,
  },
};

const decode = (s) => String(s).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// ---------- chapter -> marked text ----------
function inlineToMarked(html, numOf) {
  return decode(String(html)
    .replace(/<sup class="nref" data-note="([^"]+)"><\/sup>/g, (m, id) => `[N${numOf.get(id) || '?'}]`)
    .replace(/<sup class="nref missing"[^>]*><\/sup>/g, '[N?]')
    .replace(/<span class="inf">/g, '{INF}').replace(/<\/span>/g, '{/INF}')
    .replace(/<\/?strong>/g, '**').replace(/<\/?em>/g, '*')
    .replace(/<br\s*\/?>/g, ' ')
    .replace(/<[^>]+>/g, ''))
    .replace(/\*\*\*\*/g, '').replace(/(^|[^*])\*\*(?!\*)/g, '$1**')
    .trim();
}

export function blocksOf(html) { return String(html || '').split('\n').filter((b) => b.trim()); }

export function blockToMarked(block, numOf) {
  const inner = block.replace(/^<(p|h2|blockquote|div)[^>]*>/, '').replace(/<\/(p|h2|blockquote|div)>$/, '');
  if (block.startsWith('<hr')) return '* * *';
  if (block.startsWith('<h2')) return `## ${inlineToMarked(inner, numOf)}`;
  if (block.startsWith('<blockquote')) return `> ${inlineToMarked(inner, numOf)}`;
  if (block.startsWith('<div class="ednote"')) return `[[ED: ${inlineToMarked(inner, numOf)}]]`;
  return inlineToMarked(inner, numOf);
}

export function chapterToMarked(ch) {
  const o = noteOrder(ch.html || '', ch.notes || []);
  const numOf = o.number;
  const idOf = new Map([...numOf.entries()].map(([id, n]) => [n, id]));
  const text = blocksOf(ch.html).map((b) => blockToMarked(b, numOf)).join('\n\n');
  return { text, numOf, idOf };
}

// ---------- marked text -> chapter HTML ----------
function markedInline(s, idOf, problems) {
  let h = escapeHtml(s.trim());
  h = h.replace(/\{INF\}([\s\S]*?)\{\/INF\}/g, '<span class="inf">$1</span>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  h = h.replace(/\s*\[N(\d+|\?)\]/g, (m, n) => {
    const id = idOf.get(+n);
    if (!id) { problems.push(`Claude added a note marker [N${n}] that doesn't exist; it was removed.`); return ''; }
    return `<sup class="nref" data-note="${id}"></sup>`;
  });
  return h;
}

export function markedToBlocks(text, idOf, problems = []) {
  const paras = String(text).replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/\n/g, ' ').trim()).filter(Boolean);
  return paras.map((p) => {
    if (/^(\*\s*\*\s*\*|❖)$/.test(p)) return '<hr class="scene">';
    let m;
    if ((m = /^\[\[ED:\s*([\s\S]*)\]\]$/.exec(p))) return `<div class="ednote">${markedInline(m[1], idOf, problems)}</div>`;
    if ((m = /^##\s+(.*)$/.exec(p))) return `<h2>${markedInline(m[1], idOf, problems).replace(/<\/?(em|strong)>/g, '')}</h2>`;
    if ((m = /^>\s?(.*)$/.exec(p))) return `<blockquote>${markedInline(m[1], idOf, problems)}</blockquote>`;
    return `<p>${markedInline(p, idOf, problems)}</p>`;
  });
}

// Sources the chapter's notes already cite, in short form, for the Source check to acknowledge.
export function citedSourceLines(ch, lib, opts = {}) {
  const seen = new Map();
  for (const n of ch.notes || []) for (const c of n.cites || []) {
    const s = lib.get(c.sourceId);
    if (s && !seen.has(s.id)) seen.set(s.id, decode(citeSource(s, 'short', '', opts).replace(/<[^>]+>/g, '')).trim());
  }
  return [...seen.values()];
}

// ---------- prompt ----------
export function buildPassPrompt(ch, passKey, voice, lib, citeOpts, neighbours = {}) {
  const pass = PASSES[passKey];
  const { text } = chapterToMarked(ch);
  const rendered = renderChapterNotes(ch, lib, citeOpts);
  const noteLines = rendered.order.map((id) => { const r = rendered.notes.get(id); return `[N${r.num}] ${decode(r.html.replace(/<[^>]+>/g, ''))}`; }).join('\n');
  const cited = passKey === 'source' ? citedSourceLines(ch, lib, citeOpts) : [];
  const anchors = voice.anchors.slice(0, 3).map((a, i) => `Anchor ${i + 1}: ${a.text}`).join('\n\n');
  const style = voice.style.filter((s) => s.value).map((s) => `- ${s.label}: ${s.value}`).join('\n');
  const replyFormat = pass.merge
    ? `REPLY FORMAT (exactly this, nothing before it):
===CHAPTER===
(the whole chapter, revised, paragraphs separated by a blank line, every marker kept)
===END===
CHANGES:
- (one line per change you made)
NEEDS SOURCE:
- "exact words from the chapter" — why it needs a source (or "- none")`
    : `REPLY FORMAT (exactly this, nothing before it):
NEEDS SOURCE:
- "exact words from the chapter" — why it needs a source
INFERENCE STATED AS FACT:
- "exact words from the chapter" — suggested hedge (or "- none")`;

  return `${pass.label.toUpperCase()} · ${chapterHeading(ch)} · voice guide v${voice.version}

TASK
${pass.task}

RULES (always)
${voice.rules.map((r) => `- ${r}`).join('\n')}
- Keep every marker exactly as it is and where it belongs: note markers like [N3], inference markers {INF}…{/INF}, editorial notes [[ED: …]], headings starting "## ", quotations starting "> ", scene breaks "* * *".
- Keep every quotation (words inside quotation marks, and "> " paragraphs) exactly as written.
- Do not add names, dates, numbers, places or events that are not already in the chapter.
- Use *asterisks* for italics, as in the text.
${style ? `\nSTYLE SHEET\n${style}\n` : ''}${voice.avoid.length ? `\nNEVER USE THESE PHRASES\n${voice.avoid.join('; ')}\n` : ''}${anchors ? `\nVOICE ANCHORS (match this voice)\n${anchors}\n` : ''}
${neighbours.before ? `END OF THE PREVIOUS CHAPTER (for continuity only; do not return it)\n${neighbours.before}\n\n` : ''}${neighbours.after ? `START OF THE NEXT CHAPTER (for continuity only; do not return it)\n${neighbours.after}\n\n` : ''}${cited.length ? `SOURCES ALREADY IN THIS CHAPTER (acknowledged; do not ask for them again)\n${cited.map((s) => `- ${s}`).join('\n')}\n\n` : ''}NOTES (for reference only; do not return them)
${noteLines || '(none)'}

${replyFormat}

THE CHAPTER
${text}
`;
}

// ---------- your own text ----------
// Paragraphs are split on blank lines; if there are none, each line is a paragraph.
// Note markers such as [N3] must be kept, or the notes would lose their place.
export function parseOwnText(text, ch) {
  const problems = [];
  const t = String(text).replace(/\r/g, '');
  const norm = /\n\s*\n/.test(t) ? t : t.split('\n').join('\n\n');
  const { idOf } = chapterToMarked(ch);
  const blocks = markedToBlocks(norm, idOf, problems);
  const had = (String(ch.html || '').match(/data-note="/g) || []).length;
  const have = (t.match(/\[N\d+\]/g) || []).length;
  if (had && !have) problems.push('Your text has no note markers such as [N3], so the chapter’s notes would lose their place when you merge. Put the markers back where the notes belong.');
  if (!blocks.length) problems.push('There is no text to compare yet.');
  return { ok: blocks.length > 0, blocks, needs: [], changes: [], inferenceAsFact: [], problems: [...new Set(problems)] };
}

// ---------- reply ----------
export function parsePassReply(reply, ch, passKey) {
  const problems = [];
  const r = String(reply).replace(/\r/g, '');
  const listAfter = (label) => {
    const m = new RegExp(`${label}:\\s*\\n([\\s\\S]*?)(?:\\n[A-Z][A-Z ]+:\\s*\\n|$)`).exec(r);
    if (!m) return [];
    return m[1].split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter((l) => l && !/^none\.?$/i.test(l));
  };
  const needs = listAfter('NEEDS SOURCE');
  const inferenceAsFact = listAfter('INFERENCE STATED AS FACT');
  const changes = listAfter('CHANGES');
  if (!PASSES[passKey].merge) return { ok: true, needs, inferenceAsFact, changes, blocks: null, problems };
  const m = /===CHAPTER===\s*\n([\s\S]*?)\n\s*===END===/.exec(r);
  if (!m) return { ok: false, problems: ['The reply has no ===CHAPTER=== … ===END=== section. Ask Claude to “reply in the exact format requested”, then paste again.'] };
  const { idOf } = chapterToMarked(ch);
  const blocks = markedToBlocks(m[1], idOf, problems);
  return { ok: true, blocks, needs, changes, inferenceAsFact, problems: [...new Set(problems)] };
}
