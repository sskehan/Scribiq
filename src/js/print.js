// The finished book as a print-ready web page. Scribiq saves it in the exports folder and
// opens it in your web browser, which turns it into a PDF (Print › Save as PDF).
// Page size, margins, page numbers and chapter breaks are set with print CSS.

import { noteOrder } from './notes.js';
import { renderChapterNotes } from './cite/render.js';
import { bibliographyFor, chapterBibliography, bibPlace, chapterHeading, PAGE_SIZES } from './exporter.js';
import { bibSortKey } from './cite/chicago.js';
import { escapeHtml } from './util.js';

const mm = (twips) => `${(twips / 56.6929).toFixed(1)}mm`;

// The chapter's own HTML, cleaned for print: editorial notes out, note numbers linked.
function bodyForPrint(html, number, ci) {
  return String(html || '')
    .replace(/<div class="ednote"[\s\S]*?<\/div>/g, '')
    .replace(/<sup class="nref"[^>]*data-note="([^"]+)"[^>]*><\/sup>/g, (m, id) => {
      const n = number.get(id);
      return n ? `<sup class="nref"><a href="#n${ci}-${n}" id="r${ci}-${n}">${n}</a></sup>` : '';
    })
    .replace(/<sup class="nref[^"]*"[^>]*>.*?<\/sup>/g, '')
    .replace(/ class="ai"/g, '')
    .replace(/<span class="inf">([\s\S]*?)<\/span>/g, '$1')
    .replace(/<hr class="scene"\s*\/?>/g, '<p class="scene">❖</p>');
}

export function buildPrintHtml(meta, chapters, lib, opts) {
  // opts: { author, cite, bibliography, finished: { page, font, sizePt, contents, rightHand } }
  const fin = opts.finished || {};
  const place = bibPlace(opts);
  const size = PAGE_SIZES[fin.page] || PAGE_SIZES.a4;
  const [t, b, inside, outside] = size.m;
  const font = fin.font || 'Palatino Linotype';
  const pt = fin.sizePt || 11;
  const breakBefore = fin.rightHand ? 'right' : 'page';
  const parts = [];
  parts.push(`<section class="title-page"><h1 class="book-title">${escapeHtml(meta.title || 'Untitled')}</h1>${opts.author ? `<p class="author">${escapeHtml(opts.author)}</p>` : ''}</section>`);
  if (fin.contents) {
    parts.push(`<section class="contents"><h2 class="contents-h">Contents</h2><ol class="toc">${chapters.map((ch, ci) => `<li><a href="#c${ci}">${escapeHtml(chapterHeading(ch))}</a></li>`).join('')}${place.back ? '<li><a href="#bib">Bibliography</a></li>' : ''}</ol></section>`);
  }
  let unresolved = 0;
  chapters.forEach((ch, ci) => {
    const o = noteOrder(ch.html || '', ch.notes || []);
    unresolved += o.missingRefs + o.brokenRefs.length;
    const rendered = renderChapterNotes(ch, lib, opts.cite || {});
    const notes = o.order.map((id, i) => `<li id="n${ci}-${i + 1}" value="${i + 1}">${rendered.notes.get(id).html} <a class="back" href="#r${ci}-${i + 1}" aria-label="Back to the text">↩</a></li>`).join('');
    const own = place.chapters ? chapterBibliography(ch, lib, opts.cite || {}) : [];
    parts.push(`<section class="chapter" id="c${ci}"><h1 class="ch-head">${ch.kind === 'chapter' ? `<span class="ch-num">Chapter ${ch.number}</span>${escapeHtml(ch.title)}` : escapeHtml(ch.title)}</h1>
      <div class="body">${bodyForPrint(ch.html, o.number, ci)}</div>
      ${notes ? `<div class="notes"><h3>Notes</h3><ol>${notes}</ol></div>` : ''}
      ${own.length ? `<div class="notes"><h3>Bibliography</h3>${own.map((e) => `<p class="bib">${e}</p>`).join('')}</div>` : ''}</section>`);
  });
  if (place.back) {
    const bib = bibliographyFor(chapters, lib, opts.cite || {});
    const list = (arr) => arr.map((e) => `<p class="bib">${e}</p>`).join('');
    const body = (opts.cite || {}).bibGroups
      ? `${bib.primary.length ? `<h3>Archival and primary sources</h3>${list(bib.primary)}` : ''}${bib.published.length ? `<h3>Published sources</h3>${list(bib.published)}` : ''}`
      : list([...bib.primary, ...bib.published].sort((a, c) => bibSortKey(a).localeCompare(bibSortKey(c))));
    parts.push(`<section class="chapter" id="bib"><h1 class="ch-head">Bibliography</h1>${body}</section>`);
  }
  const css = `
@page { size: ${mm(size.w)} ${mm(size.h)}; margin: ${mm(t)} ${mm(outside)} ${mm(b)} ${mm(inside)};
  @bottom-center { content: counter(page); font: ${pt - 2}pt '${font}', serif; } }
@page :left { margin-left: ${mm(outside)}; margin-right: ${mm(inside)}; }
@page :right { margin-left: ${mm(inside)}; margin-right: ${mm(outside)}; }
@page :first { @bottom-center { content: none; } }
@page blank { @bottom-center { content: none; } }
html { font: ${pt}pt/1.42 '${font}', 'Palatino Linotype', Georgia, serif; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; }
a { color: inherit; text-decoration: none; }
.title-page { height: ${mm(size.h - t - b - 200)}; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page: blank; }
.book-title { font-size: 2.4em; font-weight: normal; margin: 0 0 .6em; }
.author { font-size: 1.25em; margin: 0; }
.contents { break-before: page; page: blank; }
.contents-h, .ch-head { text-align: center; font-weight: normal; font-size: 1.6em; margin: 3.2em 0 1.8em; }
.toc { list-style: none; padding: 0; } .toc li { margin: 0 0 .55em; }
.chapter { break-before: ${breakBefore}; }
.ch-num { display: block; font-size: .6em; letter-spacing: .14em; text-transform: uppercase; margin-bottom: .6em; }
.body p { margin: 0; text-indent: 1.5em; text-align: justify; hyphens: auto; orphans: 2; widows: 2; }
.body h1 + p, .body h2 + p, .body p:first-child, .body blockquote + p, .body .scene + p { text-indent: 0; }
.body h2 { font-size: 1.05em; font-weight: bold; margin: 1.4em 0 .5em; break-after: avoid; }
.body blockquote { margin: .8em 2em; font-size: .95em; text-align: left; }
.body blockquote p { text-indent: 0; }
.scene { text-align: center !important; text-indent: 0 !important; margin: .9em 0 !important; }
sup.nref { font-size: .65em; line-height: 0; }
.notes { margin-top: 2em; font-size: .85em; line-height: 1.35; }
.notes .bib { font-size: 1em; }
.notes h3, .chapter > h3 { break-after: avoid; font-size: 1em; font-weight: bold; margin: 1.2em 0 .5em; }
.notes ol { padding-left: 2em; margin: 0; } .notes li { margin: 0 0 .35em; padding-left: .3em; }
.notes .back { font-size: .8em; color: #777; }
.bib { margin: 0 0 .55em; padding-left: 2em; text-indent: -2em; font-size: .92em; }
.screen-note { font: 14px/1.5 'Segoe UI', system-ui, sans-serif; background: #1F3A5F; color: #fff; padding: 14px 20px; position: sticky; top: 0; display: flex; gap: 14px; align-items: center; z-index: 2; }
.screen-note button { font: inherit; background: #A9844A; color: #fff; border: 0; border-radius: 6px; padding: 7px 14px; cursor: pointer; }
@media screen { body { background: #ECE8E1; } .page-col { max-width: ${mm(size.w)}; margin: 24px auto; background: #fff; padding: ${mm(t)} ${mm(outside)} ${mm(b)} ${mm(inside)}; box-shadow: 0 2px 12px rgba(0,0,0,.15); } .chapter { margin-top: 4em; border-top: 1px dashed #ccc; } }
@media print { .screen-note { display: none; } }`;
  const html = `<!DOCTYPE html>
<html lang="en-AU"><head><meta charset="utf-8"><title>${escapeHtml(meta.title || 'Book')}</title><style>${css}</style></head>
<body>
<div class="screen-note"><span>To make the PDF: press <b>Ctrl+P</b>, choose <b>Save as PDF</b> (or <b>Microsoft Print to PDF</b>), set <b>Margins</b> to <b>Default</b> and untick <b>Headers and footers</b>.</span><button onclick="print()">Print / Save as PDF</button></div>
<div class="page-col">
${parts.join('\n')}
</div>
<script>addEventListener('load', function () { setTimeout(function () { print(); }, 400); });</script>
</body></html>`;
  return { html, unresolved };
}
