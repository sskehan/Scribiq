// Source types for a family history book, and the fields each one asks for.
// Every note and bibliography entry is built from these fields by chicago.js.

export const FIELDS = {
  authors:   { label: 'Author(s)', kind: 'names', hint: 'One per line, "Surname, Given names". An organisation on its own line as written.' },
  editors:   { label: 'Editor(s) or compiler(s)', kind: 'names', hint: 'One per line, "Surname, Given names".' },
  edRole:    { label: 'They are the', kind: 'select', options: [['ed', 'editor(s)'], ['comp', 'compiler(s)'], ['trans', 'translator(s)']] },
  title:     { label: 'Title', kind: 'text' },
  shortTitle:{ label: 'Short title', kind: 'text', hint: 'Used in later notes. Leave blank to use the first few key words of the title.' },
  container: { label: 'Published in', kind: 'text' },
  edition:   { label: 'Edition', kind: 'text', hint: 'e.g. 2nd' },
  volume:    { label: 'Volume', kind: 'text' },
  issue:     { label: 'Issue / number', kind: 'text' },
  pages:     { label: 'Page range of the whole item', kind: 'text', hint: 'e.g. 145–60' },
  publisher: { label: 'Publisher', kind: 'text', list: true },
  place:     { label: 'Place', kind: 'text', list: true },
  date:      { label: 'Date', kind: 'date', hint: 'e.g. 23 June 1869, June 1869 or 1869' },
  url:       { label: 'Web address (URL)', kind: 'url' },
  doi:       { label: 'DOI', kind: 'text' },
  accessed:  { label: 'Date accessed', kind: 'date', hint: 'Optional in Chicago 18th' },
  modified:  { label: 'Last modified', kind: 'date' },
  description:{ label: 'Item description', kind: 'text', hint: 'What the document is, e.g. "Certificate of service, Richard Hetherington"' },
  reference: { label: 'Reference / call number', kind: 'text', hint: 'e.g. ADM 196/4/527, fol. 15. For GRO certificates use the GRO index boxes; put other numbers (e.g. entry no., certificate serial) here.' },
  collection:{ label: 'Collection or series', kind: 'text', list: true },
  repository:{ label: 'Archive or repository', kind: 'text', list: true },
  repositoryPlace: { label: 'Archive location', kind: 'text', list: true, hint: 'e.g. Kew; Melbourne' },
  jurisdiction: { label: 'Issuing authority', kind: 'text', list: true, hint: 'e.g. General Register Office (England and Wales)' },
  recordType:{ label: 'Record type', kind: 'text', list: true, hint: 'e.g. certified copy of an entry of marriage' },
  persons:   { label: 'Person(s) named', kind: 'text' },
  district:  { label: 'Place or registration district', kind: 'text', list: true },
  parish:    { label: 'Parish', kind: 'text', list: true, hint: 'e.g. Parish of Charles, Plymouth (Devon, England)' },
  ship:      { label: 'Ship', kind: 'text' },
  master:    { label: 'Master', kind: 'text' },
  route:     { label: 'Voyage', kind: 'text', hint: 'e.g. Plymouth to Melbourne' },
  degree:    { label: 'Degree', kind: 'text', hint: 'e.g. PhD diss., MA thesis' },
  university:{ label: 'University', kind: 'text', list: true },
  recipient: { label: 'Recipient', kind: 'text' },
  interviewer:{ label: 'Interviewed by', kind: 'text' },
  medium:    { label: 'Format', kind: 'text', hint: 'e.g. photograph; map; audio recording' },
  groQuarter:{ label: 'GRO index: quarter', kind: 'select', options: [['', '—'], ['March', 'March'], ['June', 'June'], ['September', 'September'], ['December', 'December']] },
  groYear:   { label: 'GRO index: year', kind: 'text' },
  groVol:    { label: 'GRO index: volume', kind: 'text', hint: 'e.g. 9 or 5b' },
  groPage:   { label: 'GRO index: page', kind: 'text' },
  database:  { label: 'Database or online collection', kind: 'text', list: true, hint: 'e.g. Trove; ProQuest Ebook Central. For a book or journal it prints only when there is no web address.' },
  newsKind:  { label: 'What it is', kind: 'select', options: [['', 'Article'], ['letter', 'Letter to the editor']] },
  held:      { label: 'Held by', kind: 'text', hint: 'Leave blank if in an archive. e.g. in the author\'s possession' },
  extra:     { label: 'Extra detail printed at the end', kind: 'text', hint: 'e.g. digital image, Ancestry.com.au' },
  fullNote:  { label: 'Full note (typed)', kind: 'long' },
  shortNote: { label: 'Short note (typed)', kind: 'long' },
  bibliography: { label: 'Bibliography entry (typed)', kind: 'long' },
};

// group: 'primary' (archival and original records) or 'published'
export const TYPES = [
  { id: 'book', label: 'Book', group: 'published', fields: ['authors', 'editors', 'edRole', 'title', 'shortTitle', 'edition', 'volume', 'publisher', 'place', 'date', 'extra', 'database', 'url', 'accessed'], required: ['title'] },
  { id: 'chapter', label: 'Chapter in an edited book', group: 'published', fields: ['authors', 'title', 'shortTitle', 'container', 'editors', 'edRole', 'pages', 'publisher', 'place', 'date', 'extra', 'database', 'url', 'accessed'], required: ['title', 'container'] },
  { id: 'journal', label: 'Journal article', group: 'published', fields: ['authors', 'title', 'shortTitle', 'container', 'volume', 'issue', 'date', 'pages', 'extra', 'database', 'doi', 'url', 'accessed'], required: ['title', 'container', 'date'] },
  { id: 'newspaper', label: 'Newspaper article', group: 'published', fields: ['newsKind', 'authors', 'title', 'shortTitle', 'container', 'place', 'date', 'extra', 'database', 'url', 'accessed'], required: ['container', 'date'] },
  { id: 'website', label: 'Web page', group: 'published', fields: ['authors', 'title', 'shortTitle', 'container', 'publisher', 'date', 'modified', 'accessed', 'url'], required: ['title', 'url'] },
  { id: 'reference', label: 'Dictionary or encyclopedia entry', group: 'published', fields: ['authors', 'title', 'container', 'edition', 'editors', 'edRole', 'publisher', 'place', 'date', 'modified', 'accessed', 'url'], required: ['title', 'container'] },
  { id: 'thesis', label: 'Thesis or dissertation', group: 'published', fields: ['authors', 'title', 'shortTitle', 'degree', 'university', 'date', 'url'], required: ['title', 'university'] },
  { id: 'archival', label: 'Archival record', group: 'primary', fields: ['description', 'shortTitle', 'date', 'reference', 'collection', 'repository', 'repositoryPlace', 'extra', 'url', 'accessed'], required: ['description', 'repository'] },
  { id: 'vital', label: 'Birth, death or marriage record', group: 'primary', fields: ['jurisdiction', 'recordType', 'shortTitle', 'persons', 'date', 'district', 'groQuarter', 'groYear', 'groVol', 'groPage', 'reference', 'extra', 'url', 'accessed'], required: ['jurisdiction', 'recordType', 'persons'] },
  { id: 'census', label: 'Census', group: 'primary', fields: ['jurisdiction', 'date', 'district', 'persons', 'shortTitle', 'reference', 'repository', 'repositoryPlace', 'extra', 'url', 'accessed'], required: ['jurisdiction', 'date'] },
  { id: 'parish', label: 'Parish register', group: 'primary', fields: ['parish', 'recordType', 'shortTitle', 'persons', 'date', 'reference', 'repository', 'extra', 'url', 'accessed'], required: ['parish', 'recordType'] },
  { id: 'passenger', label: 'Passenger list or shipping record', group: 'primary', fields: ['ship', 'master', 'recordType', 'shortTitle', 'route', 'date', 'reference', 'collection', 'repository', 'repositoryPlace', 'extra', 'url', 'accessed'], required: ['ship', 'recordType'] },
  { id: 'probate', label: 'Will or probate record', group: 'primary', fields: ['persons', 'recordType', 'shortTitle', 'date', 'district', 'reference', 'repository', 'repositoryPlace', 'extra'], required: ['persons', 'recordType'] },
  { id: 'letter', label: 'Letter or personal document', group: 'primary', fields: ['authors', 'recipient', 'description', 'date', 'place', 'collection', 'repository', 'held', 'extra'], required: ['authors'] },
  { id: 'interview', label: 'Interview or conversation', group: 'primary', fields: ['authors', 'interviewer', 'date', 'place', 'medium', 'held'], required: ['authors', 'date'] },
  { id: 'image', label: 'Photograph, map or image', group: 'primary', fields: ['authors', 'title', 'medium', 'date', 'reference', 'collection', 'repository', 'repositoryPlace', 'url', 'accessed'], required: ['title'] },
  { id: 'other', label: 'Other (typed by hand)', group: 'published', fields: ['fullNote', 'shortNote', 'bibliography'], required: ['fullNote'] },
];

// A record from ReTrail (a certificate, register, census, letter and so on) brings its finished wording with it, in these
// three boxes, and prints exactly that. Any type but 'other' can have them; they show in the form only when filled in.
export const WORDING = ['fullNote', 'shortNote', 'bibliography'];
export const hasWording = (src) => src.type !== 'other' && !!String((src.fields || {}).fullNote || '').trim();
export const fieldsOf = (type) => { const t = TYPE[type] || TYPE.other; return t.id === 'other' ? t.fields : [...t.fields, ...WORDING]; };

export const TYPE = Object.fromEntries(TYPES.map((t) => [t.id, t]));

export function missingFields(src) {
  const t = TYPE[src.type] || TYPE.other;
  const f = src.fields || {};
  if (hasWording(src)) return [];
  return t.required.filter((k) => !String(f[k] || '').trim());
}
