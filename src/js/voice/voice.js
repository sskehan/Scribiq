// The voice guide: one place that defines how the book sounds. Kept in voice.json in the
// book folder, versioned, and sent to Claude with every pass (and in the project pack).

import { fsx } from '../fsapi.js';
import { htmlToText, joinPath } from '../util.js';
import { chapterHeading } from '../exporter.js';

export const VOICE_FILE = 'voice.json';

export const DEFAULT_VOICE = {
  version: 1,
  savedAt: null,
  rules: [
    'Never invent facts. Everything stated as fact must come from the text or its sources.',
    'Mark inference plainly, with words such as "probably", "perhaps" or "it seems".',
    'Keep every citation attached to the claim it supports.',
    'Quote primary sources exactly, with their original spelling.',
    'Australian spelling.',
    'A plain, personal narrator voice. No stock phrases that sound machine-written.',
  ],
  style: [
    { label: 'Naming John Ellis Stewart', value: '' },
    { label: 'Place names', value: '' },
    { label: 'Dates in the text', value: 'e.g. 23 June 1869' },
    { label: 'Numbers', value: '' },
    { label: 'Money', value: '' },
    { label: 'Tense', value: '' },
  ],
  anchors: [],
  avoid: ['delve', 'tapestry', 'testament to', 'a stark reminder', 'navigate the complexities', 'in the realm of', 'it is worth noting', "it's worth noting", 'unwavering', 'embark on', 'a rich history', 'paints a picture', 'intricate dance', 'nestled', 'stands as a', 'serves as a reminder', 'little did he know', 'in conclusion'],
  history: [],
};

export async function loadVoice(book) {
  try {
    const v = JSON.parse(await fsx.readText(book.p(VOICE_FILE)));
    return { ...DEFAULT_VOICE, ...v };
  } catch (e) {
    return JSON.parse(JSON.stringify(DEFAULT_VOICE));
  }
}

export async function saveVoice(book, voice) {
  await fsx.writeText(book.p(VOICE_FILE), JSON.stringify(voice, null, 1));
  book.changedSinceBackup = true;
}

// Keep a copy of the current version, then move to the next.
export function newVersion(voice, note = '') {
  const { history, ...current } = voice;
  voice.history = [...(history || []), { ...current, note }];
  voice.version = (voice.version || 1) + 1;
  voice.savedAt = new Date().toISOString();
  return voice;
}

// ---- checks used by the review screen and the whole-book meter ----
const US = [
  ['color', 'colour'], ['colors', 'colours'], ['favor', 'favour'], ['favorite', 'favourite'], ['honor', 'honour'], ['honored', 'honoured'],
  ['labor', 'labour'], ['neighbor', 'neighbour'], ['neighbors', 'neighbours'], ['harbor', 'harbour'], ['behavior', 'behaviour'],
  ['center', 'centre'], ['theater', 'theatre'], ['meter', 'metre'], ['liter', 'litre'], ['fiber', 'fibre'],
  ['realize', 'realise'], ['realized', 'realised'], ['organize', 'organise'], ['organized', 'organised'], ['recognize', 'recognise'],
  ['recognized', 'recognised'], ['apologize', 'apologise'], ['emphasize', 'emphasise'], ['criticize', 'criticise'], ['memorize', 'memorise'],
  ['analyze', 'analyse'], ['paralyze', 'paralyse'], ['defense', 'defence'], ['offense', 'offence'], ['license', 'licence'],
  ['traveled', 'travelled'], ['traveling', 'travelling'], ['traveler', 'traveller'], ['canceled', 'cancelled'], ['modeled', 'modelled'],
  ['jewelry', 'jewellery'], ['gray', 'grey'], ['program', 'programme'], ['catalog', 'catalogue'], ['dialog', 'dialogue'],
  ['aluminum', 'aluminium'], ['mold', 'mould'], ['plow', 'plough'], ['skeptical', 'sceptical'], ['pajamas', 'pyjamas'],
];
const US_MAP = new Map(US);

export function findUS(text) {
  const out = [];
  for (const w of String(text).toLowerCase().match(/[a-z]+/g) || []) if (US_MAP.has(w)) out.push(`${w} → ${US_MAP.get(w)}`);
  return [...new Set(out)];
}

export function findAvoid(text, list) {
  const t = ` ${String(text).toLowerCase().replace(/[’']/g, "'")} `;
  return (list || []).filter((p) => p && t.includes(p.toLowerCase().replace(/[’']/g, "'")));
}

// ---- the Claude project pack ----
export function voiceGuideMarkdown(voice, bookTitle) {
  const style = voice.style.filter((s) => s.label && s.value).map((s) => `- **${s.label}:** ${s.value}`).join('\n') || '- (none set yet)';
  const anchors = voice.anchors.length ? voice.anchors.map((a, i) => `### Anchor ${i + 1}${a.from ? ` (from ${a.from})` : ''}\n\n${a.text}`).join('\n\n') : '(none chosen yet)';
  return `# Voice guide v${voice.version}: ${bookTitle}

These rules apply to every pass on every chapter.

## Rules
${voice.rules.map((r) => `- ${r}`).join('\n')}

## Style sheet
${style}

## Phrases never to use
${voice.avoid.map((a) => `- ${a}`).join('\n')}

## Voice anchors
Passages that show the voice to match. Imitate their rhythm, plainness and tone.

${anchors}
`;
}

export function summariesMarkdown(book) {
  const lines = book.order.map((id) => {
    const ch = book.chapter(id);
    const syn = (ch.synopsis || '').trim() || htmlToText(ch.html || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).slice(0, 2).join(' ');
    return `## ${chapterHeading(ch)}\n${syn}`;
  });
  return `# Chapter summaries: ${book.meta.title}\n\n${lines.join('\n\n')}\n`;
}

export function projectInstructions(voice) {
  return `You are helping me revise my narrative nonfiction family history book. Follow the attached voice guide (v${voice.version}) on every request.

When I paste a chapter for a pass:
- Never add facts, names, dates or numbers that are not already in the chapter.
- Keep every marker exactly as it is: note markers like [N3], inference markers {INF}…{/INF}, and editorial notes [[ED: …]].
- Keep every quotation exactly as written.
- Reply in the format the request asks for, starting with ===CHAPTER=== and ending with the NEEDS SOURCE list.
`;
}

export async function exportProjectPack(book, voice) {
  const dir = book.p('exports', 'Claude project pack');
  await fsx.makeDir(dir);
  await fsx.writeText(joinPath(dir, `1 Voice guide v${voice.version}.md`), voiceGuideMarkdown(voice, book.meta.title));
  await fsx.writeText(joinPath(dir, '2 Chapter summaries.md'), summariesMarkdown(book));
  await fsx.writeText(joinPath(dir, 'Project instructions (paste into the project).md'), projectInstructions(voice));
  return dir;
}
