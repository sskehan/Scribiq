// Stage 3 checks on the chapter text:
//  - inference passages must carry a hedging word ("probably", "it seems"…), since the
//    marking itself never prints
//  - quotations are checked letter for letter against the transcriptions of the sources
//    cited for them

const HEDGES = [
  'probably', 'perhaps', 'likely', 'unlikely', 'possibly', 'possible', 'presumably', 'might', 'must have',
  'could have', 'would have', 'should have', 'seems', 'seemed', 'seem', 'appears', 'appeared', 'apparently',
  'suggests', 'suggest', 'suggested', 'almost certainly', 'doubtless', 'no doubt', 'conceivably', 'plausibly',
  'i suspect', 'i think', 'i believe', 'imagine', 'surely', 'evidently', 'it is likely', 'in all likelihood',
  'one can assume', 'we can assume', 'can only guess', 'guess', 'speculate', 'perhaps', 'maybe', 'reasonable to',
];

const decode = (s) => String(s).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const strip = (h) => decode(String(h).replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ''));

export function hasHedge(text) {
  const t = ` ${String(text).toLowerCase().replace(/[’']/g, "'")} `;
  if (/[^a-z]may\s+(?!\d)[a-z]/.test(t)) return true; // "may have", not the month "May 1849"
  return HEDGES.some((h) => new RegExp(`[^a-z]${h.replace(/ /g, '\\s+')}[^a-z]`).test(t));
}

// Each marked inference: its text, and whether its sentence carries a hedge.
export function inferences(html) {
  const out = [];
  for (const block of String(html || '').split('\n')) {
    const re = /<span class="inf">([\s\S]*?)<\/span>/g;
    let m;
    const plainBlock = strip(block);
    while ((m = re.exec(block))) {
      const text = strip(m[1]).trim();
      if (!text) continue;
      // the sentence that contains the inference
      const at = plainBlock.indexOf(text);
      let start = at < 0 ? 0 : plainBlock.lastIndexOf('. ', at) + 1;
      let endIdx = at < 0 ? plainBlock.length : plainBlock.indexOf('. ', at + text.length);
      if (endIdx < 0) endIdx = plainBlock.length;
      const sentence = plainBlock.slice(start, endIdx + 1);
      out.push({ text, hedged: hasHedge(sentence) });
    }
  }
  return out;
}

// Quotations: “…” of four words or more, and block quotes. Each with the note(s) that follow it.
export function findQuotes(html) {
  const out = [];
  for (const block of String(html || '').split('\n')) {
    const isBlock = block.startsWith('<blockquote');
    // mark note references so we know which note follows the quote
    const marked = decode(block.replace(/<sup class="nref[^"]*" data-note="([^"]+)"><\/sup>/g, '\u0001$1\u0002').replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, ''));
    const refsAfter = (pos) => {
      const ids = [];
      const re = /\u0001([^\u0002]+)\u0002/g;
      re.lastIndex = pos;
      const m = re.exec(marked);
      if (m) ids.push(m[1]);
      return ids;
    };
    const clean = (s) => s.replace(/\u0001[^\u0002]*\u0002/g, '').trim();
    if (isBlock) {
      const text = clean(marked).replace(/^[“"]|[”"]$/g, '');
      if (text.split(/\s+/).length >= 4) out.push({ text, noteIds: [...new Set((marked.match(/\u0001([^\u0002]+)\u0002/g) || []).map((x) => x.slice(1, -1)))], block: true });
      continue;
    }
    const re = /“([^”]+)”/g;
    let m;
    while ((m = re.exec(marked))) {
      const text = clean(m[1]);
      if (text.split(/\s+/).length < 4) continue;
      const inside = (m[1].match(/\u0001([^\u0002]+)\u0002/g) || []).map((x) => x.slice(1, -1));
      out.push({ text, noteIds: inside.length ? inside : refsAfter(m.index + m[0].length), block: false });
    }
  }
  return out;
}

const norm = (s) => String(s).replace(/[“”"]/g, '"').replace(/[‘’']/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

// Does the quote appear in the transcription? Ellipses and [square-bracket insertions] are gaps.
export function quoteMatches(quote, transcript) {
  const t = norm(transcript);
  const frags = norm(quote).split(/\s*(?:\.\.\.|…|\[[^\]]*\])\s*/).map((f) => f.replace(/^[,.;:\s]+|[,.;:\s]+$/g, '')).filter((f) => f.length);
  let pos = 0;
  for (const f of frags) {
    const i = t.indexOf(f, pos);
    if (i < 0) return { ok: false, missing: f };
    pos = i + f.length;
  }
  return { ok: true };
}

// Check every quote in a chapter against the sources its note cites.
export function checkQuotes(ch, lib) {
  const notes = new Map((ch.notes || []).map((n) => [n.id, n]));
  return findQuotes(ch.html).map((q) => {
    const srcs = q.noteIds.flatMap((id) => ((notes.get(id) || {}).cites || []).map((c) => lib && lib.get(c.sourceId)).filter(Boolean));
    const trans = srcs.flatMap((s) => (s.transcriptions || []).filter((t) => (t.text || '').trim()).map((t) => ({ src: s, t })));
    if (!q.noteIds.length) return { ...q, status: 'nonote' };
    if (!srcs.length) return { ...q, status: 'nosource' };
    if (!trans.length) return { ...q, status: 'none', srcs };
    let firstMiss = null;
    for (const x of trans) {
      const r = quoteMatches(q.text, x.t.text);
      if (r.ok) return { ...q, status: 'ok', srcs, matchedIn: x };
      if (!firstMiss) firstMiss = r.missing;
    }
    return { ...q, status: 'mismatch', srcs, missing: firstMiss };
  });
}
