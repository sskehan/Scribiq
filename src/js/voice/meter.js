// The whole-book voice meter: plain measurements of every chapter, worked out in the app
// (no Claude needed). Quotations and editorial notes are left out, so only your own
// narrative is measured.

import { findUS, findAvoid } from './voice.js';
import { inferences } from '../cite/quotes.js';

const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

// Your own narrative only: paragraphs and subheadings, without quotations or editorial notes.
export function narrativeText(html) {
  const blocks = String(html || '').split('\n').filter((b) => /^<(p|h2)\b/.test(b.trim()));
  return blocks.map((b) => decode(b.replace(/<sup[^>]*>.*?<\/sup>/g, '').replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ''))).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// Split into sentences without breaking on common abbreviations or initials.
const ABBR = /\b(Mr|Mrs|Ms|Dr|St|Rev|Capt|Lt|Col|Gen|Sgt|Jr|Sr|No|vol|pp|p|c|ca|cf|e\.g|i\.e|etc|Co|Ltd|Bros|Wm|Jas|Geo|Thos|Chas|Jno|Esq|[A-Z])\.$/;
export function sentences(paragraph) {
  const parts = String(paragraph).split(/(?<=[.!?][”"’']?)\s+(?=[“"‘']?[A-Z0-9])/);
  const out = [];
  for (const p of parts) {
    if (out.length && ABBR.test(out[out.length - 1])) out[out.length - 1] += ' ' + p;
    else out.push(p);
  }
  return out.map((s) => s.trim()).filter((s) => /[A-Za-z]/.test(s));
}

const words = (s) => String(s).match(/[A-Za-z0-9][A-Za-z0-9’'-]*/g) || [];

// "was taken", "were sent", "had been seen". Common genealogy verbs (born, married,
// buried, baptised, christened) are left out: they read naturally in the passive.
const IRREG = 'made|given|taken|known|seen|built|sent|found|held|left|brought|told|written|kept|paid|sold|bought|caught|taught|thought|led|lost|shown|done|said|put|set|cut|hit|shut|spent|struck|sunk|sworn|thrown|torn|worn|chosen|driven|forgotten|frozen|hidden|ridden|risen|shaken|spoken|stolen|beaten|bound|ground|hung|laid|meant|met|read|run|sought|split|spread|stood|understood|won|wound';
const SKIP = new Set(['born', 'married', 'buried', 'baptised', 'baptized', 'christened', 'named', 'called', 'aged', 'used', 'supposed', 'based', 'interested', 'tired', 'pleased', 'surprised', 'concerned', 'involved', 'related', 'situated', 'located', 'dressed', 'engaged', 'employed', 'educated', 'qualified', 'determined', 'worried', 'scared', 'excited', 'satisfied', 'prepared', 'convinced', 'unmarried', 'deceased', 'listed', 'recorded', 'registered']);
const PASSIVE = new RegExp(`\\b(?:am|is|are|was|were|be|been|being)\\s+(?:(?:not|never|also|then|later|soon|probably|perhaps|often|still|already|quickly|finally|eventually)\\s+)?([a-z]+ed|${IRREG})\\b`, 'gi');
export function passives(sentence) {
  const out = [];
  let m;
  PASSIVE.lastIndex = 0;
  while ((m = PASSIVE.exec(sentence))) if (!SKIP.has(m[1].toLowerCase())) out.push(m[0]);
  return out;
}

// The person the book is about, from the style sheet row "Naming …", else the book title.
export function subjectName(voice, title) {
  const row = (voice && voice.style || []).find((s) => /^naming\s+/i.test(s.label || ''));
  const name = row ? row.label.replace(/^naming\s+/i, '').trim() : String(title || '').trim();
  const parts = name.split(/\s+/).filter((w) => /^[A-Z]/.test(w));
  return parts.length >= 2 ? parts : null;
}

// How the subject is named: full name, first + last, first only, surname only, initials.
export function namingForms(text, parts) {
  if (!parts) return null;
  const first = parts[0];
  const last = parts[parts.length - 1];
  const full = parts.join(' ');
  const t = ` ${text} `;
  const count = (re) => (t.match(re) || []).length;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fullN = count(new RegExp(`\\b${esc(full)}\\b`, 'g'));
  const fl = parts.length > 2 ? count(new RegExp(`\\b${esc(first)} ${esc(last)}\\b`, 'g')) : 0;
  const firstOnly = count(new RegExp(`\\b${esc(first)}\\b(?!\\s+(?:${parts.slice(1).map(esc).join('|')})\\b)`, 'g'));
  const lastOnly = count(new RegExp(`(?<!\\b(?:${parts.slice(0, -1).map(esc).join('|')})\\s)\\b${esc(last)}\\b`, 'g'));
  const initials = count(new RegExp(`\\b${parts.slice(0, -1).map((p) => p[0] + '\\.\\s?').join('')}${esc(last)}\\b`, 'g'));
  return { [full]: fullN, ...(parts.length > 2 ? { [`${first} ${last}`]: fl } : {}), [first]: firstOnly, [last]: lastOnly, [`${parts.slice(0, -1).map((p) => p[0] + '.').join(' ')} ${last}`]: initials };
}

const STOP = new Set('a an the and or but of in on at to for from by with as is was were be been had has have he she it his her its they their them this that these those which who whom what when where there then than so not no into upon over after before about would could should may might will shall did do does i we you our my me him us one all any some more most such only also very'.split(' '));

export function measureChapter(ch, voice, opts = {}) {
  const paras = narrativeText(ch.html);
  const text = paras.join('\n');
  const sents = paras.flatMap(sentences);
  const lens = sents.map((s) => words(s).length);
  const wc = lens.reduce((a, b) => a + b, 0);
  const pas = sents.map((s) => ({ s, hits: passives(s) })).filter((x) => x.hits.length);
  const long = sents.map((s, i) => ({ s, n: lens[i] })).filter((x) => x.n >= (opts.longAt || 40)).sort((a, b) => b.n - a.n);
  const avoid = findAvoid(text, voice.avoid).map((p) => ({ phrase: p, s: sents.find((s) => findAvoid(s, [p]).length) || '' }));
  const us = findUS(text).map((pair) => { const w = pair.split(' → ')[0]; return { pair, s: sents.find((s) => new RegExp(`\\b${w}\\b`, 'i').test(s)) || '' }; });
  const ai = (String(ch.html || '').match(/<(p|h2|blockquote) class="ai"/g) || []).length;
  const inf = inferences(ch.html || '');
  return {
    id: ch.id,
    words: wc,
    sentences: sents.length,
    avg: sents.length ? wc / sents.length : 0,
    long,
    passive: pas,
    passivePct: sents.length ? (100 * pas.length) / sents.length : 0,
    avoid,
    us,
    ai,
    inference: inf.length,
    unhedged: inf.filter((x) => !x.hedged).length,
    naming: namingForms(text, opts.subject),
    voiceVersion: ch.voiceVersion || 0,
    sents,
  };
}

// Phrases of four or five words used three or more times, in two or more chapters.
export function repeatedPhrases(chMeasures, minCount = 3) {
  const grams = new Map();
  for (const m of chMeasures) {
    for (const s of m.sents) {
      const orig = words(s);
      const w = orig.map((x) => x.toLowerCase().replace(/’/g, "'"));
      for (const n of [4, 5]) {
        for (let i = 0; i + n <= w.length; i++) {
          const g = w.slice(i, i + n);
          const ci = g.map((x, j) => j).filter((j) => !STOP.has(g[j]) && !/^\d+$/.test(g[j]));
          if (ci.length < 2) continue;
          if (ci.every((j) => /^[A-Z]/.test(orig[i + j]))) continue; // a name (people, places, societies)
          const k = g.join(' ');
          let e = grams.get(k);
          if (!e) grams.set(k, (e = { phrase: k, n, count: 0, chapters: new Set(), example: s }));
          e.count++;
          e.chapters.add(m.id);
        }
      }
    }
  }
  const hits = [...grams.values()].filter((e) => e.count >= minCount && e.chapters.size >= 2);
  const five = hits.filter((e) => e.n === 5);
  const cand = [...five, ...hits.filter((e) => e.n === 4 && !five.some((f) => f.phrase.includes(e.phrase) && f.count >= e.count - 1))]
    .sort((a, b) => b.count - a.count || b.n - a.n);
  // Overlapping runs of the same phrase ("for the prevention of", "the prevention of cruelty") count once.
  const tri = (p) => { const w = p.split(' '); const out = []; for (let i = 0; i + 3 <= w.length; i++) out.push(w.slice(i, i + 3).join(' ')); return out; };
  const keep = [];
  for (const e of cand) {
    const t = tri(e.phrase);
    if (keep.some((k) => k.count >= e.count - 2 && tri(k.phrase).some((x) => t.includes(x)))) continue;
    keep.push(e);
  }
  return keep.slice(0, 30).map((e) => ({ ...e, chapters: [...e.chapters] }));
}

const median = (arr) => { const a = arr.filter((x) => x > 0).sort((x, y) => x - y); if (!a.length) return 0; const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

export function measureBook(book, voice) {
  const subject = subjectName(voice, book.meta.title);
  const chapters = book.order.map((id) => book.chapter(id)).filter(Boolean);
  const per = chapters.map((ch) => measureChapter(ch, voice, { subject }));
  const counted = per.filter((m) => m.words >= 150);
  const avgMed = median(counted.map((m) => m.avg));
  const pasMed = median(counted.map((m) => m.passivePct));
  for (const m of per) {
    m.flags = {
      avg: m.words >= 150 && avgMed && m.avg > avgMed * 1.25 ? 'amber' : '',
      passive: m.words >= 150 && m.passivePct > Math.max(pasMed * 1.6, pasMed + 5) ? 'amber' : '',
      voice: m.voiceVersion && m.voiceVersion < voice.version ? 'amber' : '',
    };
  }
  const totals = { words: per.reduce((a, m) => a + m.words, 0), avoid: per.reduce((a, m) => a + m.avoid.length, 0), us: per.reduce((a, m) => a + m.us.length, 0), ai: per.reduce((a, m) => a + m.ai, 0), unhedged: per.reduce((a, m) => a + m.unhedged, 0), old: per.filter((m) => m.flags.voice).length };
  // How the subject is named, across the book
  let naming = null;
  if (subject) {
    naming = {};
    for (const m of per) for (const [k, v] of Object.entries(m.naming || {})) naming[k] = (naming[k] || 0) + v;
  }
  return { per, avgMed, pasMed, totals, repeated: repeatedPhrases(per), naming, subject: subject ? subject.join(' ') : '' };
}
