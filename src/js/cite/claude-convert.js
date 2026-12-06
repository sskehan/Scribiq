// "Ask Claude to read these notes": builds a prompt to paste into Claude (Pro plan, no API),
// and strictly checks the reply before anything is shown for confirmation.

import { TYPES, TYPE, FIELDS } from './types.js';
import { htmlToMarked } from './textutil.js';
import { sourceLabel } from './chicago.js';
import { chapterHeading } from '../exporter.js';

export function buildClaudePrompt(chapters, lib) {
  const typeLines = TYPES.map((t) => `${t.id} (${t.label}): ${t.fields.join(', ')}`).join('\n');
  const existing = lib.all().map((s) => `${s.id} | ${sourceLabel(s).type} | ${sourceLabel(s).text}`).join('\n') || '(none yet)';
  // up to two finished records of each type, so Claude follows the author's own style
  const byType = new Map();
  for (const s of lib.all()) {
    if (s.type === 'other') continue;
    if (!byType.has(s.type)) byType.set(s.type, []);
    if (byType.get(s.type).length < 2) byType.get(s.type).push(s);
  }
  const examples = [...byType.values()].flat().map((s) => JSON.stringify({ type: s.type, fields: s.fields })).join('\n');
  const noteBlocks = chapters.map((ch) => {
    const lines = (ch.notes || [])
      .filter((n) => !(n.cites && n.cites.length) && !n.commentOnly && (n.html || '').trim())
      .map((n, i) => `[${n.id}] ${htmlToMarked(n.html)}`);
    return `### ${chapterHeading(ch)}\n${lines.join('\n')}`;
  }).join('\n\n');

  return `Please convert the endnotes below, from my family history book, into structured source records. My writing app (Scribiq) will format every note and the bibliography itself in Chicago Manual of Style 18th edition style from your fields, so you only need to read and sort the information. Do not format citations.

RULES
1. Never invent or look anything up. Every value must come from the note text. If something is not in the note, leave that field out.
2. Copy spelling, capitals, numbers and dates exactly as written. Do not add italics; the app adds them. Only mark *italics* inside a field for a word that is italic within a title (e.g. a ship's name in an article title).
3. Create each distinct source once, with an id like "S1", "S2". Point every note that cites it to that id, including shortened forms (e.g. "Gill, Plymouth, 145" points to the Gill book).
4. If a source matches one in EXISTING SOURCES, use that id (e.g. "src-…") instead of creating a new one.
5. Page, folio, image or entry numbers that belong to one particular note go in "locator", not in the source.
6. Words such as "See" or "Cf." before a citation go in "prefix".
7. Explanatory sentences that are not part of the citation go in "comment" (they still print after the citation).
8. Square-bracketed notes to the author, such as "[Supply the full citation…]", go in "editorial" (never printed). Keep their wording.
9. A note that only explains and cites no source: "cites": [] and "commentOnly": true.
10. If you are unsure how to structure a citation, use type "other" with "fullNote" holding the citation exactly as written.
11. Reply with a single JSON code block and nothing else. Include every note id listed below exactly once.

SOURCE TYPES AND THEIR FIELDS (use only these field names)
${typeLines}

FIELD FORMATS
- authors, editors: one person per line as "Surname, Given names" (separate lines with \\n). An organisation as written.
- edRole: "ed", "comp" or "trans".
- shortTitle: only if the notes use a particular short form (e.g. "Trial of Arthur Hodge").
- dates: as written in the note.
- General Register Office certificates: put the index quarter, year, volume and page in groQuarter (March, June, September or December), groYear, groVol and groPage; other numbers in reference.

${examples ? `EXAMPLES OF MY FINISHED RECORDS (copy their style: wording of authorities, record types, how references are written)
${examples}

` : ''}EXISTING SOURCES
${existing}

REPLY FORMAT
\`\`\`json
{
  "sources": {
    "S1": { "type": "book", "fields": { "authors": "Gill, Crispin", "title": "Plymouth: A New History", "publisher": "Devon Books", "place": "Tiverton", "date": "1993" } }
  },
  "notes": [
    { "id": "n-example", "cites": [ { "source": "S1", "locator": "145–60", "prefix": "" } ], "comment": "", "editorial": "", "commentOnly": false }
  ]
}
\`\`\`

NOTES TO CONVERT (each starts with its id in square brackets)
${noteBlocks}
`;
}

function extractJson(text) {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fence ? fence[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  return JSON.parse(body);
}

const str = (v) => (Array.isArray(v) ? v.join('\n') : v == null ? '' : String(v)).trim();

// Returns { proposal, problems:[], warnings:[] }. problems = could not use; warnings = fixed or worth a look.
export function parseClaudeReply(text, { noteIds, lib }) {
  const problems = [];
  const warnings = [];
  let data;
  try { data = extractJson(text); } catch (e) {
    return { proposal: null, problems: ['The reply is not valid JSON. Ask Claude to "reply with only the JSON code block" and paste again.'], warnings };
  }
  const sources = {};
  for (const [key, s] of Object.entries(data.sources || {})) {
    if (!s || typeof s !== 'object') { problems.push(`Source ${key} is empty.`); continue; }
    let type = s.type;
    if (!TYPE[type]) { warnings.push(`Source ${key} had an unknown type "${type}" and was set to Other.`); type = 'other'; }
    const allowed = new Set(TYPE[type].fields);
    const fields = {};
    for (const [k, v] of Object.entries(s.fields || {})) {
      const val = str(v);
      if (!val) continue;
      if (allowed.has(k)) fields[k] = val;
      else if (FIELDS[k]) warnings.push(`Source ${key}: “${FIELDS[k].label}” does not belong to ${TYPE[type].label} and was left out (${val}).`);
      else warnings.push(`Source ${key}: unknown field "${k}" left out (${val}).`);
    }
    if (type === 'other' && !fields.fullNote) { problems.push(`Source ${key} has no text.`); continue; }
    sources[key] = { type, fields };
  }
  const notes = [];
  const seen = new Set();
  for (const n of data.notes || []) {
    const id = n.id || n.noteId;
    if (!noteIds.has(id)) { warnings.push(`Claude returned a note id that wasn't sent (${id}); ignored.`); continue; }
    if (seen.has(id)) { warnings.push(`Note ${id} came back twice; the first was used.`); continue; }
    seen.add(id);
    const cites = [];
    for (const c of n.cites || []) {
      const ref = c.source;
      if (!sources[ref] && !lib.get(ref)) { problems.push(`A note points to source "${ref}", which isn't in the reply or the library. That note was left for you.`); cites.length = 0; break; }
      cites.push({ source: ref, locator: str(c.locator), prefix: str(c.prefix) });
    }
    if (!cites.length && !n.commentOnly && (n.cites || []).length) continue;
    notes.push({ noteId: id, cites, comment: str(n.comment), editorial: str(n.editorial), commentOnly: !!n.commentOnly && !cites.length });
  }
  const missing = [...noteIds].filter((id) => !seen.has(id));
  if (missing.length) warnings.push(`${missing.length} note${missing.length > 1 ? 's were' : ' was'} not in the reply and stay${missing.length > 1 ? '' : 's'} as draft text.`);
  return { proposal: { sources, notes }, problems, warnings };
}
