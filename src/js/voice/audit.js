// The whole-book voice audit: the book goes to Claude (in parts if it is long), Claude
// reports drift, inconsistencies between chapters and repetition, and the app turns the
// reply into a checklist. Nothing in the chapters is changed.

import { chapterToMarked } from './passes.js';
import { chapterHeading } from '../exporter.js';

export const AUDIT_FILE = 'audit.json';

function chapterForAudit(ch) {
  const t = chapterToMarked(ch).text
    .replace(/\[N\d+\]/g, '')
    .replace(/\[\[ED:[\s\S]*?\]\]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return `### ${chapterHeading(ch)}\n\n${t}`;
}

const countWords = (s) => (String(s).match(/\S+/g) || []).length;

// Groups whole chapters into parts of roughly `perPart` words (0 = everything in one).
export function buildAuditParts(book, voice, perPart = 0) {
  const chs = book.order.map((id) => book.chapter(id)).filter(Boolean);
  const texts = chs.map((ch) => ({ ch, t: chapterForAudit(ch) }));
  const groups = [];
  let cur = [];
  let n = 0;
  for (const x of texts) {
    const w = countWords(x.t);
    if (perPart && cur.length && n + w > perPart) { groups.push(cur); cur = []; n = 0; }
    cur.push(x); n += w;
  }
  if (cur.length) groups.push(cur);
  const total = groups.length;
  const contents = chs.map((ch) => `- ${chapterHeading(ch)}`).join('\n');
  const task = `Audit the whole book against the voice guide (v${voice.version}) in this project. Do not rewrite anything. Find:
1. VOICE: passages that drift from the voice guide: stock or machine-sounding phrases, over-written or purple sentences, sudden changes of tone or register, a narrator who sounds unlike the rest of the book.
2. CONSISTENCY: the same person, place, ship, date, age, number or event given differently in different chapters; names spelled differently; John Ellis Stewart named inconsistently; Australian spelling not used.
3. REPETITION: facts, explanations, images or phrases repeated across chapters.
4. INFERENCE: guesses stated as fact. Text between {INF} and {/INF} is already marked as inference.

Reply in exactly this format and nothing else:
===AUDIT===
CHAPTER: <the chapter heading exactly as given after ###>
- "<exact words copied from that chapter, 5 to 15 words>" | <VOICE, CONSISTENCY, REPETITION or INFERENCE>: <the problem> | <a suggestion>
(one CHAPTER block for each chapter with findings; leave out chapters with none)
ACROSS THE BOOK:
- <a problem that spans chapters> | <the chapters involved>
SUMMARY:
<two or three sentences on how consistent the voice is overall>
===END===
Quote the exact words so I can find them. Report only real problems; at most 8 per chapter, the most important first.`;
  return groups.map((g, i) => {
    const body = g.map((x) => x.t).join('\n\n');
    const head = total === 1
      ? `WHOLE-BOOK VOICE AUDIT: ${book.meta.title}\n\nThe chapters are below, in order.\n\nContents:\n${contents}\n\n${task}\n\n=== THE BOOK ===\n\n`
      : i === 0
        ? `WHOLE-BOOK VOICE AUDIT: ${book.meta.title}. PART 1 OF ${total}\n\nI will send the book in ${total} parts. For now, read this part and reply only with: RECEIVED PART 1. Do not comment until I send part ${total}.\n\nContents:\n${contents}\n\n=== PART 1 OF ${total} ===\n\n`
        : i < total - 1
          ? `PART ${i + 1} OF ${total}. Read it and reply only with: RECEIVED PART ${i + 1}.\n\n=== PART ${i + 1} OF ${total} ===\n\n`
          : `PART ${total} OF ${total}, the last part. You now have the whole book.\n\n${task}\n\n=== PART ${total} OF ${total} ===\n\n`;
    return { text: head + body, chapters: g.map((x) => x.ch.id), words: g.reduce((a, x) => a + countWords(x.t), 0) };
  });
}

const norm = (s) => String(s).toLowerCase().replace(/[‘’“”"'.,:;!?()—–-]/g, ' ').replace(/\s+/g, ' ').trim();

function matchChapter(label, chs) {
  const l = norm(label.replace(/^#+\s*/, ''));
  let hit = chs.find((ch) => norm(chapterHeading(ch)) === l);
  if (hit) return hit;
  const num = /^chapter\s+(\d+)\b/.exec(l);
  if (num) { hit = chs.find((ch) => ch.kind === 'chapter' && ch.number === +num[1]); if (hit) return hit; }
  return chs.find((ch) => norm(ch.title) && (l.includes(norm(ch.title)) || norm(ch.title).includes(l))) || null;
}

export function parseAuditReply(reply, book) {
  const problems = [];
  const chs = book.order.map((id) => book.chapter(id)).filter(Boolean);
  let text = String(reply).replace(/\r/g, '');
  const a = text.indexOf('===AUDIT===');
  if (a < 0) {
    if (/RECEIVED PART/i.test(text)) return { ok: false, problems: ['This is Claude’s reply to an earlier part. Send the remaining parts, then paste the reply to the last part.'] };
    problems.push('The reply has no ===AUDIT=== line. Reading it anyway.');
  } else text = text.slice(a + 11);
  const e = text.indexOf('===END===');
  if (e >= 0) text = text.slice(0, e); else problems.push('The reply has no ===END=== line, so it may be cut short. Ask Claude to “continue”, then paste the whole reply.');
  const findings = [];
  const across = [];
  let summary = '';
  let mode = null;
  let ch = null;
  let label = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^\*\*(.*)\*\*$/, '$1');
    if (!line) continue;
    let m;
    if ((m = /^CHAPTER\s*:\s*(.+?)\**$/i.exec(line))) {
      mode = 'ch';
      ch = matchChapter(m[1], chs);
      label = m[1].replace(/\*+/g, '').trim();
      if (!ch) problems.push(`Could not match “${m[1]}” to a chapter. Its findings are listed under the book as a whole.`);
      continue;
    }
    if (/^ACROSS THE BOOK\s*:?$/i.test(line)) { mode = 'across'; continue; }
    if (/^SUMMARY\s*:?/i.test(line)) { mode = 'sum'; summary += line.replace(/^SUMMARY\s*:?\s*/i, ''); continue; }
    if (mode === 'sum') { summary += (summary ? ' ' : '') + line; continue; }
    const item = line.replace(/^[-*•]\s*/, '');
    if (item === line && !/^["“]/.test(line)) continue;
    if (/^none\.?$/i.test(item)) continue;
    const parts = item.split(/\s+\|\s+/);
    if (mode === 'ch' && ch) {
      const q = /^["“](.+?)["”]/.exec(parts[0]);
      const issue = parts.length > 1 ? parts[1] : parts[0].replace(/^["“].+?["”]\s*/, '');
      const km = /^(VOICE|CONSISTENCY|REPETITION|INFERENCE)\s*:\s*/i.exec(issue);
      findings.push({ chId: ch.id, quote: q ? q[1] : '', kind: km ? km[1].toUpperCase() : '', problem: km ? issue.slice(km[0].length) : issue, suggestion: parts.slice(2).join(' | '), done: false });
    } else if (mode === 'ch') {
      across.push({ problem: parts.join(' — '), chapters: label, done: false });
    } else if (mode === 'across') {
      across.push({ problem: parts[0], chapters: parts.slice(1).join(' | '), done: false });
    }
  }
  if (!findings.length && !across.length && !summary) return { ok: false, problems: [...problems, 'Nothing could be read from the reply. Check that you pasted Claude’s answer to the last part.'] };
  return { ok: true, problems, findings, across, summary: summary.trim() };
}
