// Stage 6 checks: the book against the tree, chapters against each other, the tree against
// itself, and your research (sources and cited facts) against what is in webtrees.

import { parseGedDate, niceDate, gedDate, dateKey, MONTH_NAMES } from './gedcom.js';
import { citeSource } from '../cite/chicago.js';
import { chapterHeading } from '../exporter.js';
import { sentences } from '../voice/meter.js';

const MONTHS = Object.fromEntries(MONTH_NAMES.slice(1).flatMap((m, i) => [[m.toLowerCase(), i + 1], [m.slice(0, 3).toLowerCase(), i + 1]]));
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const strip = (h) => decode(String(h || '').replace(/<[^>]+>/g, ''));
const lc = (s) => String(s || '').toLowerCase();

export const EVENT_WORDS = [
  { tag: 'BIRT', re: /\b(?:was|were)?\s*born\b/i, label: 'Birth' },
  { tag: 'CHR', re: /\b(?:baptised|baptized|christened)\b/i, label: 'Baptism' },
  { tag: 'MARR', re: /(?<!\b(?:twice|once|newly|recently|never|un)\s?)\b(?:married|wed)\b/i, label: 'Marriage' },
  { tag: 'DEAT', re: /\bdied\b/i, label: 'Death' },
  { tag: 'BURI', re: /\b(?:buried|interred)\b/i, label: 'Burial' },
];
const TAG_GROUP = { BIRT: ['BIRT'], CHR: ['CHR', 'BAPM'], BAPM: ['CHR', 'BAPM'], MARR: ['MARR'], DEAT: ['DEAT'], BURI: ['BURI', 'CREM'], PROB: ['PROB', 'WILL'], CENS: ['CENS', 'RESI'], EMIG: ['EMIG', 'IMMI', 'ARVL', 'DPRT', 'EVEN'] };
export const TAG_LABEL = { BIRT: 'Birth', CHR: 'Baptism', BAPM: 'Baptism', MARR: 'Marriage', DEAT: 'Death', BURI: 'Burial', PROB: 'Probate', CENS: 'Census', EMIG: 'Emigration or voyage' };

// Dates written in prose: "23 June 1869", "June 1869", "1849".
export function datesIn(text) {
  const out = [];
  const re = /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(1[5-9]\d\d)\b|\b(1[5-9]\d\d)\b/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[4]) {
      if (/\d[–-]$/.test(text.slice(Math.max(0, m.index - 2), m.index)) || /^[–-]\d/.test(text.slice(m.index + 4, m.index + 6))) continue; // a range like 1846–1848
      out.push({ y: +m[4], m: 0, d: 0, qual: '', index: m.index, text: m[0] });
    } else out.push({ y: +m[3], m: MONTHS[m[2].toLowerCase().slice(0, m[2].toLowerCase() === 'sept' ? 3 : undefined)] || MONTHS[m[2].toLowerCase().slice(0, 3)], d: m[1] ? +m[1] : 0, qual: '', index: m.index, text: m[0] });
  }
  return out;
}

// Do two dates disagree? Allows for "about", "between", and missing day or month.
export function datesDiffer(a, b) {
  if (!a || !b || !a.y || !b.y) return false;
  const span = (d) => (d.qual === 'between' ? [d.y, d.y2] : d.qual === 'about' ? [d.y - 2, d.y + 2] : d.qual === 'before' ? [0, d.y] : d.qual === 'after' ? [d.y, 9999] : [d.y, d.y]);
  const [a1, a2] = span(a); const [b1, b2] = span(b);
  if (a2 < b1 || b2 < a1) return true;
  if (a.qual || b.qual) return false;
  if (a.y !== b.y) return true;
  if (a.m && b.m && a.m !== b.m) return true;
  if (a.m && b.m && a.d && b.d && a.d !== b.d) return true;
  return false;
}

// ---------------------------------------------------------------- book facts
// Sentences in your narrative that date a life event of someone in the tree.
export function bookFacts(book, tree) {
  const facts = [];
  for (const id of book.order) {
    const ch = book.chapter(id);
    if (!ch) continue;
    const noteById = new Map((ch.notes || []).map((n) => [n.id, n]));
    for (const block of String(ch.html || '').split('\n')) {
      if (!/^<(p|h2)\b/.test(block.trim())) continue;
      const marked = decode(block.replace(/<sup[^>]*data-note="([^"]+)"[^>]*>.*?<\/sup>/g, '⟦$1⟧').replace(/<[^>]+>/g, ''))
        .replace(/([.!?][”"’']?)\s*((?:⟦[^⟧]+⟧\s*)+)/g, (m, p, ids) => `${ids.replace(/\s+/g, '')}${p} `);
      for (const raw of sentences(marked)) {
        const noteIds = [...raw.matchAll(/⟦([^⟧]+)⟧/g)].map((x) => x[1]);
        const s = raw.replace(/\s*⟦[^⟧]+⟧/g, '').trim();
        const dates = datesIn(s);
        if (!dates.length) continue;
        const ms = tree.mentions(s);
        if (!ms.length) continue;
        const verbs = EVENT_WORDS.map((ev) => ({ ev, vm: ev.re.exec(s) })).filter((x) => x.vm);
        for (const { ev, vm } of verbs) {
          const vAt = vm.index + vm[0].length;
          const before = ms.filter((x) => x.index < vm.index && vm.index - x.index < 160);
          const who = before.length ? before[before.length - 1] : ms.find((x) => x.index >= vAt && x.index - vAt < 40);
          if (!who) continue;
          let date = dates.length === 1 ? (Math.abs(dates[0].index - vm.index) < 160 ? dates[0] : null)
            : (dates.find((d) => d.index > vm.index && d.index - vAt < 60) || [...dates].reverse().find((d) => d.index < vm.index && vm.index - d.index < 100));
          if (!date) continue;
          // With one date and several events ("born on …, and baptised on Christmas Eve"), the date belongs to the nearest.
          if (verbs.length > 1) {
            const endOf = (o) => o.vm.index + o.vm[0].length;
            const lead = verbs.filter((o) => endOf(o) <= date.index && date.index - endOf(o) < 60).pop();
            const dist = (o) => (date.index >= endOf(o) ? date.index - endOf(o) : Math.abs(o.vm.index - date.index - date.text.length));
            const owner = lead || verbs.slice().sort((a, b) => dist(a) - dist(b))[0];
            if (owner.vm !== vm) continue;
          }
          const year = date.y;
          const person = who.ids.length > 1 ? tree.findPerson(who.text, year, { event: ev.tag }) : tree.person(who.ids[0]);
          if (!person) continue;
          const after = ms.filter((x) => x.index > vm.index && x !== who);
          const spouse = ev.tag === 'MARR' && after.length ? (after[0].ids.length > 1 ? tree.findPerson(after[0].text, year) : tree.person(after[0].ids[0])) : null;
          const cites = noteIds.flatMap((nid) => ((noteById.get(nid) || {}).cites || []).map((c) => c.sourceId));
          facts.push({ chId: id, sentence: s, quote: s.slice(Math.min(who.index, date.index), Math.max(who.index + who.text.length, date.index + date.text.length, vm.index + vm[0].length)).slice(0, 160), person, spouse, tag: ev.tag, date, noteIds, cites, hedged: /\b(probably|perhaps|possibly|likely|apparently|seems|may have|might|must have|about|around|almost certainly|between|c\.)/i.test(s) || /\{INF\}|class="inf"/.test(block) });
        }
      }
    }
  }
  return facts;
}

function treeEventsFor(tree, person, tag, spouse = null) {
  const group = TAG_GROUP[tag] || [tag];
  if (tag === 'MARR') {
    return tree.spouses(person).filter((s) => !spouse || (s.person && s.person.id === spouse.id)).flatMap((s) => s.family.events.filter((e) => group.includes(e.tag)).map((e) => ({ ...e, family: s.family, spouse: s.person })));
  }
  return person.events.filter((e) => group.includes(e.tag));
}

// ---------------------------------------------------------------- date checks
export function dateChecks(book, tree, facts = bookFacts(book, tree)) {
  const issues = [];
  const name = (p) => tree.name(p);
  // 1. Book against tree
  for (const f of facts) {
    const evs = treeEventsFor(tree, f.person, f.tag, f.spouse);
    const dated = evs.filter((e) => e.date && e.date.y);
    if (dated.length && dated.every((e) => datesDiffer(f.date, e.date))) {
      issues.push({ key: `bt:${f.chId}:${f.person.id}:${f.tag}:${f.date.y}`, level: 'red', kind: 'Book and tree disagree', chId: f.chId, quote: f.quote,
        text: `${TAG_LABEL[f.tag]} of ${name(f.person)}: the book says ${niceDate(f.date)}; your tree says ${dated.map((e) => niceDate(e.date)).join(' or ')}.` });
    }
  }
  // 2. Chapter against chapter
  const groups = new Map();
  for (const f of facts) { const k = `${f.person.id}:${f.tag}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
  for (const [k, fs] of groups) {
    const chs = new Set(fs.map((f) => f.chId));
    if (chs.size < 2) continue;
    const first = fs[0];
    const odd = fs.filter((f) => f.chId !== first.chId && datesDiffer(f.date, first.date));
    if (!odd.length) continue;
    const list = [first, ...odd].map((f) => `${niceDate(f.date)} (${chapterHeading(book.chapter(f.chId))})`);
    issues.push({ key: `cc:${k}`, level: 'red', kind: 'Chapters disagree', chId: odd[0].chId, quote: odd[0].quote, text: `${TAG_LABEL[first.tag]} of ${name(first.person)} is given as ${list.join(', and ')}.` });
  }
  // 3. Ages in the text
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const toNum = (w) => { if (/^\d+$/.test(w)) return +w; const p = lc(w).split(/[-\s]/); let n = 0; for (const x of p) { if (NUM[x] == null) return null; n += NUM[x]; } return n; };
  const ageRe = /\b(?:aged|at the age of|age)\s+([a-z]+(?:-[a-z]+)?|\d{1,3})\b|\b([a-z]+(?:-[a-z]+)?|\d{1,3})[- ]years?[- ]old\b/gi;
  for (const id of book.order) {
    const ch = book.chapter(id);
    for (const block of String(ch.html || '').split('\n')) {
      if (!/^<p\b/.test(block.trim())) continue;
      for (const s of sentences(strip(block.replace(/<sup[^>]*>.*?<\/sup>/g, '')))) {
        let m;
        ageRe.lastIndex = 0;
        while ((m = ageRe.exec(s))) {
          const age = toNum(m[1] || m[2]);
          if (age == null || age > 110) continue;
          const dates = datesIn(s);
          if (dates.length !== 1) continue;
          const ms = tree.mentions(s).filter((x) => x.index < m.index);
          if (!ms.length) continue;
          const who = ms[ms.length - 1];
          const p = who.ids.length > 1 ? tree.findPerson(who.text, dates[0].y) : tree.person(who.ids[0]);
          const b = p && tree.born(p);
          if (!b || !b.date || !b.date.y || b.date.qual) continue;
          const calc = dates[0].y - b.date.y;
          if (Math.abs(calc - age) > 1) issues.push({ key: `age:${id}:${p.id}:${age}:${dates[0].y}`, level: 'amber', kind: 'Age does not fit', chId: id, quote: s.slice(who.index, Math.min(s.length, m.index + m[0].length)).slice(0, 160), text: `${tree.name(p)} is said to be ${age} in ${dates[0].y}, but the tree has ${tree.describe(b)}, which makes ${calc - 1 >= 0 ? `${calc - 1} or ${calc}` : calc}.` });
        }
      }
    }
  }
  return issues;
}

// Dates in the tree that cannot all be right.
export function treeChecks(tree) {
  const out = [];
  const y = (e) => (e && e.date && e.date.y && !['before', 'after'].includes(e.date.qual) ? e.date : null);
  const add = (p, text, level = 'amber') => out.push({ key: `tr:${p.id}:${text}`, level, kind: 'Tree dates', personId: p.id, text: `${tree.label(p)}: ${text}` });
  for (const p of tree.people.values()) {
    const b = y(tree.event(p, ['BIRT'])) || y(tree.event(p, ['CHR', 'BAPM']));
    const d = y(tree.event(p, ['DEAT']));
    const bu = y(tree.event(p, ['BURI', 'CREM']));
    if (b && d && dateKey(d) < dateKey(b) && datesDiffer(b, d)) add(p, `died (${niceDate(d)}) before being born (${niceDate(b)}).`, 'red');
    if (d && bu && dateKey(bu) < dateKey(d) && datesDiffer(d, bu)) add(p, `buried (${niceDate(bu)}) before dying (${niceDate(d)}).`, 'red');
    if (b && d && d.y - b.y > 105) add(p, `lived ${d.y - b.y} years (${b.y}–${d.y}). Is one date wrong?`);
    for (const s of tree.spouses(p)) {
      const mar = y(s.family.events.find((e) => e.tag === 'MARR'));
      if (mar && b && mar.y - b.y < 14) add(p, `married in ${mar.y}, aged about ${mar.y - b.y}.`);
      if (mar && d && dateKey(mar) > dateKey(d) && datesDiffer(mar, d)) add(p, `married (${niceDate(mar)}) after dying (${niceDate(d)}).`, 'red');
    }
    for (const c of tree.children(p)) {
      const cb = y(tree.event(c, ['BIRT'])) || y(tree.event(c, ['CHR', 'BAPM']));
      if (!cb) continue;
      if (b && cb.y - b.y < 14) add(p, `${cb.y - b.y < 0 ? 'born after' : `only ${cb.y - b.y} when`} ${tree.name(c)} was born (${cb.y}).`, cb.y - b.y < 0 ? 'red' : 'amber');
      if (b && p.sex === 'F' && cb.y - b.y > 52) add(p, `aged ${cb.y - b.y} when ${tree.name(c)} was born (${cb.y}).`);
      if (d && p.sex === 'F' && dateKey(cb) > dateKey(d) && datesDiffer(cb, d)) add(p, `died (${niceDate(d)}) before her child ${tree.name(c)} was born (${niceDate(cb)}).`, 'red');
      if (d && p.sex === 'M' && cb.y - d.y > 1) add(p, `died (${niceDate(d)}) more than a year before his child ${tree.name(c)} was born (${niceDate(cb)}).`, 'red');
    }
  }
  return out;
}

// The same place written more than one way.
export function placeIndex(tree) {
  const places = new Map();
  const note = (place, p, e) => {
    if (!place) return;
    if (!places.has(place)) places.set(place, { place, people: new Set(), events: 0 });
    const x = places.get(place); x.people.add(p.id); x.events++;
  };
  for (const p of tree.people.values()) for (const e of tree.events(p)) note(e.place, p, e);
  const norm = (s) => lc(s).replace(/[^a-z0-9]+/g, '');
  const first = (s) => lc(s.split(',')[0]).replace(/[^a-z0-9]+/g, '');
  const byNorm = new Map(); const byFirst = new Map();
  for (const x of places.values()) {
    const n = norm(x.place); if (!byNorm.has(n)) byNorm.set(n, []); byNorm.get(n).push(x);
    const f = first(x.place); if (!byFirst.has(f)) byFirst.set(f, []); byFirst.get(f).push(x);
  }
  const variants = [];
  const seen = new Set();
  for (const g of byNorm.values()) if (g.length > 1) { variants.push({ kind: 'spelling', places: g.map((x) => x.place) }); g.forEach((x) => seen.add(x.place)); }
  for (const g of byFirst.values()) {
    const rest = g.filter((x) => !seen.has(x.place));
    if (rest.length > 1) variants.push({ kind: 'detail', places: rest.map((x) => x.place) });
  }
  return { places: [...places.values()].map((x) => ({ ...x, people: [...x.people] })).sort((a, b) => a.place.localeCompare(b.place)), variants };
}

// ---------------------------------------------------------------- research not in the tree
const PRIMARY = new Set(['vital', 'parish', 'probate', 'census', 'passenger']);
function sourceEvent(src) {
  const f = src.fields || {};
  const rt = lc(`${f.recordType || ''} ${src.type}`);
  if (src.type === 'census') return 'CENS';
  if (src.type === 'passenger') return 'EMIG';
  if (src.type === 'probate' || /probate|will|administration/.test(rt)) return 'PROB';
  if (/birth/.test(rt)) return 'BIRT';
  if (/baptism|christening/.test(rt)) return 'CHR';
  if (/marriage|banns/.test(rt)) return 'MARR';
  if (/burial|interment/.test(rt)) return 'BURI';
  if (/death/.test(rt)) return 'DEAT';
  return null;
}
function sourceDate(src) {
  const f = src.fields || {};
  const iso = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(f.date || '');
  if (iso) return { y: +iso[1], m: iso[2] ? +iso[2] : 0, d: iso[3] ? +iso[3] : 0, qual: '' };
  if (f.date) { const d = datesIn(f.date)[0]; if (d) return d; }
  if (f.groYear) return { y: +f.groYear, m: 0, d: 0, qual: '' };
  const y = /\b(1[5-9]\d\d)\b/.exec(`${f.reference || ''} ${f.shortTitle || ''}`);
  return y ? { y: +y[1], m: 0, d: 0, qual: 'about' } : null;
}
const sourcePlace = (src) => { const f = src.fields || {}; return f.district || f.parish || f.place || ''; };
const splitPersons = (s) => String(s || '').split(/\s*(?:;|\band\b|&)\s*/).map((x) => x.trim()).filter(Boolean);

// Does one of the tree's citations look like this source?
function citesMatch(tree, cites, src) {
  const f = src.fields || {};
  const words = (s) => new Set(lc(s).match(/[a-z0-9]+/g) || []);
  const mine = words(`${f.shortTitle || ''} ${f.recordType || ''} ${f.persons || ''} ${f.ship || ''}`);
  for (const c of cites) {
    const s = tree.sources.get(c.id) || {};
    const t = `${s.title || ''} ${c.page || ''} ${c.text || ''}`;
    if (f.groVol && f.groPage && new RegExp(`\\b${f.groVol}\\b`, 'i').test(t) && new RegExp(`\\b${f.groPage}\\b`).test(t)) return true;
    if (f.reference && lc(t).includes(lc(f.reference))) return true;
    const theirs = words(t);
    const common = [...mine].filter((w) => w.length > 3 && theirs.has(w)).length;
    if (common >= 3) return true;
  }
  return false;
}

export function webtreesText(tree, g) {
  const lines = [`Person: ${g.person ? tree.label(g.person) : g.name}`];
  if (g.tag) lines.push(`Add fact: ${TAG_LABEL[g.tag]}${g.spouseName ? ` (with ${g.spouseName})` : ''}`);
  if (g.date && g.date.y) lines.push(`Date: ${gedDate(g.date)}`);
  if (g.place) lines.push(`Place: ${g.place}`);
  if (g.citation) lines.push(`Source: ${g.citation}`);
  if (g.page) lines.push(`Citation details: ${g.page}`);
  return lines.join('\n');
}

export function evidenceGaps(book, tree, facts = bookFacts(book, tree)) {
  const gaps = [];
  const cite = (src) => strip(citeSource(src, 'full', '', book.citeOpts || {})).replace(/\.$/, '') + '.';
  const page = (src) => { const f = src.fields || {}; return [f.groYear && `${f.groYear}${f.groQuarter ? ' ' + f.groQuarter + ' quarter' : ''}`, f.district, f.groVol && `vol. ${f.groVol}`, f.groPage && `p. ${f.groPage}`, f.reference].filter(Boolean).join(', '); };
  const usedIn = (srcId) => book.order.filter((id) => (book.chapter(id).notes || []).some((n) => (n.cites || []).some((c) => c.sourceId === srcId)));
  // 1. Primary records in your source library
  for (const src of book.lib.all()) {
    if (!PRIMARY.has(src.type)) continue;
    const tag = sourceEvent(src);
    if (!tag) continue;
    const date = sourceDate(src);
    const place = sourcePlace(src);
    let names = splitPersons((src.fields || {}).persons);
    if (src.type === 'passenger') names = [...new Set(facts.filter((f) => f.cites.includes(src.id)).map((f) => tree.name(f.person)))];
    if (src.type === 'passenger' && !names.length) {
      // People named in sentences that cite the voyage
      for (const id of usedIn(src.id)) for (const n of book.chapter(id).notes || []) if ((n.cites || []).some((c) => c.sourceId === src.id)) {
        const sent = (String(book.chapter(id).html).split(`data-note="${n.id}"`)[0].split(/[.!?]\s/).pop() || '');
        for (const m of tree.mentions(strip(sent))) names.push(m.text);
      }
      names = [...new Set(names)];
    }
    const base = { srcId: src.id, source: src, citation: cite(src), chapters: usedIn(src.id), tag, date, place, page: page(src) };
    const people = names.map((n) => ({ n, p: tree.findPerson(n, date ? date.y : 0, { event: tag, afterDeath: tag === 'PROB' || tag === 'BURI' }) }));
    for (const { n, p } of people) {
      const key = `src:${src.id}:${tag}:${lc(n)}`;
      if (!p) { gaps.push({ ...base, key, status: 'person', name: n, level: 'red', text: `${n} is not in your tree.` }); continue; }
      const spouse = tag === 'MARR' ? (people.find((x) => x.p && x.p !== p) || {}).p || null : null;
      const evs = treeEventsFor(tree, p, tag, spouse);
      const near = tag === 'CENS' || tag === 'EMIG' || tag === 'PROB' ? evs.filter((e) => !date || !e.date || !e.date.y || Math.abs(e.date.y - date.y) <= 1) : evs;
      if (tag === 'MARR' && spouse && people.indexOf(people.find((x) => x.p === p)) > people.indexOf(people.find((x) => x.p === spouse))) continue; // the couple once
      const g = { ...base, key, person: p, name: n, spouseName: spouse ? tree.name(spouse) : '' };
      if (!near.length) { gaps.push({ ...g, status: 'event', level: 'red', text: `${TAG_LABEL[tag]}${spouse ? ` with ${tree.name(spouse)}` : ''}${date ? `, ${niceDate(date)}` : ''} is not in your tree.` }); continue; }
      const e = near[0];
      if (date && e.date && e.date.y && datesDiffer(date, e.date)) gaps.push({ ...g, status: 'date', level: 'red', text: `${TAG_LABEL[tag]}: the record says ${niceDate(date)}; your tree says ${niceDate(e.date)}.` });
      else if (date && date.d && e.date && !e.date.d && date.y === e.date.y) gaps.push({ ...g, status: 'detail', level: 'amber', text: `${TAG_LABEL[tag]}: the tree has ${niceDate(e.date)}; the record gives the full date, ${niceDate(date)}.` });
      if (place && !e.place) gaps.push({ ...g, key: key + ':place', status: 'place', level: 'amber', text: `${TAG_LABEL[tag]} has no place in your tree; the record gives ${place}.` });
      const cites = (e.cites || []);
      if (!cites.length) gaps.push({ ...g, key: key + ':src', status: 'source', level: 'amber', text: `${TAG_LABEL[tag]} is in your tree, but no source is attached to it.` });
      else if (!citesMatch(tree, cites, src)) gaps.push({ ...g, key: key + ':src', status: 'source', level: 'blue', text: `${TAG_LABEL[tag]} has a source in your tree, but not this one.` });
    }
  }
  // 2. Dated facts in the book that the tree does not have
  for (const f of facts) {
    const evs = treeEventsFor(tree, f.person, f.tag, f.spouse);
    if (evs.length) {
      const dated = evs.filter((e) => e.date && e.date.y);
      if (f.date.d && dated.length && dated.every((e) => !e.date.d && e.date.y === f.date.y)) {
        const src = f.cites.map((id) => book.lib.get(id)).filter(Boolean)[0];
        gaps.push({ key: `fact:${f.chId}:${f.person.id}:${f.tag}:detail`, status: 'detail', level: 'amber', person: f.person, name: tree.name(f.person), tag: f.tag, date: f.date, chapters: [f.chId], chId: f.chId, quote: f.quote, citation: src ? cite(src) : '', srcId: src ? src.id : null,
          text: `${TAG_LABEL[f.tag]}: the book gives ${niceDate(f.date)}; your tree has only ${niceDate(dated[0].date)}.` });
      }
      continue;
    }
    if (f.hedged) continue;
    const src = f.cites.map((id) => book.lib.get(id)).filter(Boolean)[0];
    if (src && PRIMARY.has(src.type) && sourceEvent(src) === f.tag) continue; // already listed from the source
    gaps.push({ key: `fact:${f.chId}:${f.person.id}:${f.tag}`, status: 'event', level: src ? 'red' : 'amber', person: f.person, name: tree.name(f.person), tag: f.tag, date: f.date, spouseName: f.spouse ? tree.name(f.spouse) : '', chapters: [f.chId], chId: f.chId, quote: f.quote, citation: src ? cite(src) : '', srcId: src ? src.id : null,
      text: `${TAG_LABEL[f.tag]}${f.spouse ? ` with ${tree.name(f.spouse)}` : ''}, ${niceDate(f.date)}, is in the book${src ? ' with a source' : ' (no source in its note)'} but not in your tree.` });
  }
  // 3. People named in the book who are not in the tree (surname known to the tree)
  for (const u of unknownPeople(book, tree)) gaps.push({ key: `who:${lc(u.name)}`, status: 'person', level: 'amber', name: u.name, chapters: u.chapters, chId: u.chapters[0], quote: u.name, text: `${u.name} is named ${u.count} time${u.count > 1 ? 's' : ''} in the book but is not in your tree.` });
  // de-duplicate
  const seen = new Set();
  return gaps.filter((g) => (seen.has(g.key) ? false : (seen.add(g.key), true)));
}

const NOT_GIVEN = new Set('the a an on in at of and but for from to by with as his her their its this that these those when while after before since during into upon over under mr mrs miss dr rev captain capt lieutenant sergeant sister brother father mother sir lady master old young little widow aunt uncle cousin saint st street road lane place church hall hill house park square terrace row bridge river north south east west new port fort mount lake bay county parish register general office england scotland ireland wales australia victoria london devon cornwall plymouth monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december chapter part volume notes'.split(' '));

export function unknownPeople(book, tree) {
  const found = new Map();
  const lower = new Set();
  const givens = new Set([...tree.people.values()].flatMap((p) => p.names.flatMap((n) => lc(n.given).split(/\s+/))));
  for (const id of book.order) for (const w of strip(book.chapter(id).html).match(/\b[a-z][a-z’'-]+\b/g) || []) lower.add(w);
  const re = /\b([A-Z][a-z’'-]+)((?:\s+(?:[A-Z][a-z’'-]+|[A-Z]\.))*)\s+([A-Z][a-z’'-]+)\b/g;
  for (const id of book.order) {
    const ch = book.chapter(id);
    const text = String(ch.html || '').split('\n').filter((b) => /^<(p|h2|blockquote)\b/.test(b.trim())).map((b) => strip(b.replace(/<sup[^>]*>.*?<\/sup>/g, ''))).join('\n');
    let m;
    while ((m = re.exec(text))) {
      const sur = m[3];
      if (!tree.surnameSet.has(lc(sur))) continue;
      const given = m[1];
      if (NOT_GIVEN.has(lc(given)) || tree.surnameSet.has(lc(given)) || (lower.has(lc(given)) && !givens.has(lc(given)))) continue;
      if (/^\s+(Street|Road|Lane|Place|Church|Hall|House|Terrace|Society|Company|Bros|Brothers|Estate)\b/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 12))) continue;
      const full = `${given}${m[2]} ${sur}`.replace(/\s+/g, ' ');
      if (tree.lookup(full).length || tree.lookup(`${given} ${sur}`).length || tree.findPerson(full)) continue;
      const k = lc(`${given} ${sur}`);
      if (!found.has(k)) found.set(k, { name: full, count: 0, chapters: [] });
      const x = found.get(k); x.count++; if (!x.chapters.includes(id)) x.chapters.push(id);
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------- timeline
// Events for the main person and close family, with the chapter that covers each year.
export function timeline(book, tree, rootId) {
  const root = tree.person(rootId);
  if (!root) return [];
  const { father, mother } = tree.parents(root);
  const circle = new Map();
  const addP = (p, rel) => { if (p && !circle.has(p.id)) circle.set(p.id, rel); };
  addP(root, ''); addP(father, 'father'); addP(mother, 'mother');
  const sx = (p, f, m, x) => (p && p.sex === 'F' ? f : p && p.sex === 'M' ? m : x);
  for (const s of tree.spouses(root)) addP(s.person, sx(s.person, 'wife', 'husband', 'spouse'));
  for (const c of tree.children(root)) addP(c, sx(c, 'daughter', 'son', 'child'));
  for (const s of tree.siblings(root)) addP(s, sx(s, 'sister', 'brother', 'sibling'));
  for (const par of [father, mother].filter(Boolean)) for (const s of tree.spouses(par)) { addP(s.person, par === mother ? "mother's husband" : "father's wife"); for (const c of tree.children(par)) addP(c, c === root ? '' : sx(c, 'half-sister', 'half-brother', 'half-sibling')); }
  const ranges = book.order.map((id) => { const ch = book.chapter(id); const m = /\((?:[A-Za-z]+\s+)?(1[5-9]\d\d)(?:\s*[–-]\s*(?:[A-Za-z]+\s+)?(1[5-9]\d\d))?(s)?\)/.exec(ch.title || ''); return m ? { id, a: +m[1], b: m[2] ? +m[2] : m[3] ? +m[1] + 9 : +m[1] } : null; }).filter(Boolean);
  const rows = [];
  const seen = new Set();
  for (const [pid, rel] of circle) {
    const p = tree.person(pid);
    for (const e of tree.events(p)) {
      if (!e.date || !e.date.y) continue;
      const k = e.family ? `${e.family.id}:${e.tag}` : `${pid}:${e.tag}:${e.date.y}`;
      if (seen.has(k)) continue; seen.add(k);
      rows.push({ person: p, rel, e, chapters: ranges.filter((r) => e.date.y >= r.a && e.date.y <= r.b).map((r) => r.id) });
    }
  }
  return rows.sort((a, b) => dateKey(a.e.date) - dateKey(b.e.date));
}

export { parseGedDate, niceDate, gedDate };
