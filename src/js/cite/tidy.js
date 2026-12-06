// House style: small, predictable clean-ups applied whenever a source is saved, imported
// or created from a suggestion, so every record follows the same pattern.
//  - "Vol 9" / "Volume 9" -> "vol. 9"; "Page 343" -> "p. 343"; "Pages" -> "pp."; "Folio" -> "fol."; "No 38" -> "no. 38"
//  - GRO index references become quarter / year / volume / page fields
//  - record types start in lower case ("Certified copy…" -> "certified copy…")
//  - your own replacement rules, e.g. "General Register Office (GRO)" -> "General Register Office (England and Wales)"

export const DEFAULT_HOUSE = {
  replacements: [
    { find: 'General Register Office (GRO)', replace: 'General Register Office (England and Wales)' },
  ],
};

const QUARTERS = { mar: 'March', march: 'March', jun: 'June', june: 'June', sep: 'September', sept: 'September', september: 'September', dec: 'December', december: 'December' };
const NAME_FIELDS = ['jurisdiction', 'repository', 'publisher', 'collection', 'parish', 'district', 'repositoryPlace', 'university', 'container'];

export function tidyRef(s) {
  if (!s) return s;
  return String(s)
    .replace(/\bVolume\s+(?=\w)/gi, 'vol. ')
    .replace(/\b[Vv]ol\b\.?\s*(?=[0-9A-Za-z])/g, 'vol. ')
    .replace(/\bPages\s+(?=\d)/gi, 'pp. ')
    .replace(/\bPage\s+(?=\d)/gi, 'p. ')
    .replace(/\bpp\.?\s*(?=\d)/g, 'pp. ')
    .replace(/\bp\.?\s*(?=\d)/g, 'p. ')
    .replace(/\bFolios\s+(?=\d)/gi, 'fols. ')
    .replace(/\bFolio\s+(?=\d)/gi, 'fol. ')
    .replace(/\bfols\.?\s*(?=\d)/g, 'fols. ')
    .replace(/\bfol\.?\s*(?=\d)/g, 'fol. ')
    .replace(/\b(No|Number)\.?\s*(?=\d)/g, 'no. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// "1846, March Quarter, Vol 9, Page 343" / "March quarter 1846, vol. 9, p. 343" -> parts
export function parseGro(s) {
  const t = tidyRef(s || '');
  let m = /^(\d{4}),?\s*(Mar|March|Jun|June|Sep|Sept|September|Dec|December)\.?\s+[Qq]uarter,?\s*(.*)$/i.exec(t)
    || /^(Mar|March|Jun|June|Sep|Sept|September|Dec|December)\.?\s+[Qq]uarter,?\s*(\d{4}),?\s*(.*)$/i.exec(t);
  if (!m) return null;
  const yearFirst = /^\d{4}$/.test(m[1]);
  const year = yearFirst ? m[1] : m[2];
  const q = QUARTERS[(yearFirst ? m[2] : m[1]).toLowerCase()];
  const rest = m[3] || '';
  const vol = /vol\.\s*([0-9A-Za-z]+)/.exec(rest);
  const pg = /\bp\.\s*([0-9A-Za-z]+)/.exec(rest);
  const left = rest.replace(/vol\.\s*[0-9A-Za-z]+,?\s*/, '').replace(/\bp\.\s*[0-9A-Za-z]+,?\s*/, '').replace(/^[,\s]+|[,\s]+$/g, '');
  return { groQuarter: q, groYear: year, groVol: vol ? vol[1] : '', groPage: pg ? pg[1] : '', left };
}

export function groReference(f) {
  if (!f.groQuarter && !f.groYear && !f.groVol && !f.groPage) return '';
  const head = [f.groQuarter ? `${f.groQuarter} quarter` : '', f.groYear].filter(Boolean).join(' ');
  return [head, f.groVol ? `vol. ${f.groVol}` : '', f.groPage ? `p. ${f.groPage}` : ''].filter(Boolean).join(', ');
}

export function tidyFields(type, fields, house = DEFAULT_HOUSE) {
  const f = { ...fields };
  const rules = (house && house.replacements) || [];
  for (const k of NAME_FIELDS) {
    if (!f[k]) continue;
    for (const r of rules) if (r.find && String(f[k]).trim().toLowerCase() === r.find.trim().toLowerCase()) f[k] = r.replace;
  }
  if (f.reference) f.reference = tidyRef(f.reference);
  if (f.extra) f.extra = tidyRef(f.extra);
  if (f.recordType && /^[A-Z][a-z]/.test(f.recordType)) f.recordType = f.recordType.charAt(0).toLowerCase() + f.recordType.slice(1);
  if (type === 'vital' && f.reference && !f.groYear) {
    const g = parseGro(f.reference);
    if (g) {
      f.groQuarter = g.groQuarter; f.groYear = g.groYear;
      if (g.groVol) f.groVol = g.groVol;
      if (g.groPage) f.groPage = g.groPage;
      f.reference = g.left;
      if (!f.reference) delete f.reference;
    }
  }
  for (const k of Object.keys(f)) if (typeof f[k] === 'string') { f[k] = f[k].replace(/\s+$/g, ''); if (!f[k]) delete f[k]; }
  return f;
}

export function tidyLocator(s) { return tidyRef(s || ''); }

export function wouldTidy(src, house) {
  const t = tidyFields(src.type, src.fields || {}, house);
  return JSON.stringify(t) !== JSON.stringify(src.fields || {});
}
