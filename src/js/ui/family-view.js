// The Family screen: your webtrees tree beside the book. Missing from your tree, date
// checks, people, places and a timeline. Scribiq only reads the tree; it never changes it.

import { $, modal, toast, busy } from './common.js';
import { importGedcom, saveFamilyState } from '../family/store.js';
import { bookFacts, dateChecks, treeChecks, placeIndex, evidenceGaps, timeline, webtreesText } from '../family/checks.js';
import { niceDate } from '../family/gedcom.js';
import { subjectName } from '../voice/meter.js';
import { sourceLabel } from '../cite/chicago.js';
import { chapterHeading } from '../exporter.js';
import { fsx } from '../fsapi.js';
import { escapeHtml, niceTime, htmlToText } from '../util.js';

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
}

const STATUS = {
  person: { label: 'Not in tree', lvl: 'red', group: 'missing' },
  event: { label: 'Not in tree', lvl: 'red', group: 'missing' },
  date: { label: 'Disagrees', lvl: 'red', group: 'date' },
  detail: { label: 'More detail', lvl: 'amber', group: 'detail' },
  place: { label: 'More detail', lvl: 'amber', group: 'detail' },
  source: { label: 'Source not attached', lvl: 'amber', group: 'source' },
};
const GROUPS = [['all', 'Everything'], ['missing', 'Not in your tree'], ['date', 'Dates disagree'], ['detail', 'More detail to add'], ['source', 'Sources to attach']];

export function createFamilyView(ctx) {
  let tab = 'gaps';
  let filter = 'all';
  let hideDone = true;
  let personId = '';
  let search = '';
  let cache = null; // computed results for the current tree and book

  const fam = () => ctx.family();
  const book = () => ctx.book();
  const chName = (id) => { const ch = book().chapter(id); return ch ? (ch.kind === 'chapter' ? `Ch ${ch.number}` : ch.title) : '?'; };

  function compute() {
    const { tree } = fam();
    const facts = bookFacts(book(), tree);
    cache = { facts, gaps: evidenceGaps(book(), tree, facts), dates: dateChecks(book(), tree, facts), treeIssues: treeChecks(tree), places: placeIndex(tree) };
    // Who is named in which chapter
    const named = new Map();
    for (const id of book().order) {
      const text = htmlToText(book().chapter(id).html || '');
      for (const m of tree.mentions(text)) for (const pid of m.ids.length === 1 ? m.ids : [tree.findPerson(m.text)?.id].filter(Boolean)) {
        if (!named.has(pid)) named.set(pid, new Map());
        named.get(pid).set(id, (named.get(pid).get(id) || 0) + 1);
      }
    }
    cache.named = named;
    return cache;
  }

  function rootId() {
    const { tree, state } = fam();
    if (state.rootId && tree.person(state.rootId)) return state.rootId;
    const parts = subjectName(ctx.voice(), book().meta.title);
    const p = parts && tree.findPerson(parts.join(' '));
    return p ? p.id : (cache && [...cache.named.entries()].sort((a, b) => [...b[1].values()].reduce((x, y) => x + y, 0) - [...a[1].values()].reduce((x, y) => x + y, 0))[0] || [''])[0];
  }

  async function doImport() {
    const path = await fsx.pickFile({ title: 'Choose the GEDCOM file exported from webtrees', filters: [{ name: 'GEDCOM family tree', extensions: ['ged', 'GED'] }] });
    if (!path) return;
    busy('Reading your family tree…');
    try {
      const f = fam();
      const tree = await importGedcom(book(), path, f.state);
      ctx.setFamily({ tree, state: f.state });
      cache = null;
      busy(null);
      toast(`Read ${tree.size.toLocaleString('en-AU')} people and ${tree.families.size.toLocaleString('en-AU')} families from ${f.state.fileName}.`, false, 6000);
      render();
    } catch (e) { busy(null); modal({ title: 'Could not read the tree', body: `<p>${escapeHtml(String(e.message || e))}</p>` }); }
  }

  function render() {
    const root = ctx.root;
    const f = fam();
    if (!f.tree) {
      root.innerHTML = `<div class="sv-head"><h1>Family</h1></div>
        <div class="fv-empty card-s">
          <h2>Bring in your family tree from webtrees</h2>
          <p>Scribiq reads a copy of your tree and checks it against the book. It never changes your tree; webtrees stays the master.</p>
          <ol class="steps" style="line-height:1.8">
            <li>In webtrees, open your tree and go to <b>Control panel › Family trees</b>, then <b>Export</b> beside your tree (or use <b>Download</b> on the tree's menu).</li>
            <li>Choose <b>GEDCOM</b> (not a ZIP with media). To leave out living relatives, choose the privacy option <b>Visitor</b> or <b>Member</b>.</li>
            <li>Save the <b>.ged</b> file, then press the button below and choose it.</li>
          </ol>
          <button class="btn primary" id="fv-import">Import GEDCOM from webtrees</button>
          <p class="help">When you update webtrees, export again and use <b>Update from webtrees</b>. Things you've ticked off are kept.</p>
        </div>`;
      $('#fv-import', root).addEventListener('click', doImport);
      return;
    }
    if (!cache) compute();
    const tabs = [['gaps', 'Missing from your tree'], ['dates', 'Date checks'], ['people', 'People'], ['places', 'Places'], ['timeline', 'Timeline']];
    const open = (arr) => arr.filter((x) => !f.state.done[x.key]).length;
    const counts = { gaps: open(cache.gaps), dates: open([...cache.dates, ...cache.treeIssues]) + cache.places.variants.filter((v) => !f.state.done['pl:' + v.places.join('|')]).length };
    root.innerHTML = `<div class="sv-head"><h1>Family</h1>
        <div class="vv-tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}${counts[k] ? ` <span class="tabn">${counts[k]}</span>` : ''}</button>`).join('')}</div>
        <span class="grow"></span>
        <span class="help">${f.tree.size.toLocaleString('en-AU')} people · ${escapeHtml(f.state.fileName || 'tree.ged')}${f.state.importedAt ? ` · ${escapeHtml(niceTime(new Date(f.state.importedAt)))}` : ''}</span>
        <button class="btn" id="fv-update">Update from webtrees</button></div>
      <div class="bc-body" id="fv-body"></div>`;
    for (const b of root.querySelectorAll('[data-tab]')) b.addEventListener('click', () => { tab = b.dataset.tab; render(); });
    $('#fv-update', root).addEventListener('click', doImport);
    const body = $('#fv-body', root);
    ({ gaps: drawGaps, dates: drawDates, people: drawPeople, places: drawPlaces, timeline: drawTimeline })[tab](body);
  }

  async function setDone(key, v) {
    const f = fam();
    if (v) f.state.done[key] = new Date().toISOString(); else delete f.state.done[key];
    await saveFamilyState(book(), f.state);
  }

  const findBtn = (chId, quote) => (chId && quote ? `<button class="btn small" data-chid="${chId}" data-find="${escapeHtml(quote.slice(0, 80))}">Find in book</button>` : '');
  function wireCommon(body) {
    for (const b of body.querySelectorAll('[data-find]')) b.addEventListener('click', () => ctx.openAt(b.dataset.chid, b.dataset.find));
    for (const b of body.querySelectorAll('[data-src]')) b.addEventListener('click', () => ctx.showSource(b.dataset.src));
    for (const b of body.querySelectorAll('[data-person]')) b.addEventListener('click', (e) => { e.preventDefault(); personId = b.dataset.person; tab = 'people'; render(); });
    for (const b of body.querySelectorAll('[data-open]')) b.addEventListener('click', () => ctx.openAt(b.dataset.open, ''));
  }

  // ------------------------------------------------------------ Missing from your tree
  function drawGaps(body) {
    const { tree, state } = fam();
    const all = cache.gaps;
    const shown = all.filter((g) => (filter === 'all' || STATUS[g.status].group === filter) && (!hideDone || !state.done[g.key]));
    const byPerson = new Map();
    for (const g of shown) { const k = g.person ? g.person.id : `name:${g.name}`; if (!byPerson.has(k)) byPerson.set(k, []); byPerson.get(k).push(g); }
    const n = (grp) => all.filter((g) => (grp === 'all' || STATUS[g.status].group === grp) && !state.done[g.key]).length;
    const done = all.filter((g) => state.done[g.key]).length;
    body.innerHTML = `
      <div class="card-s">
        <p style="margin:0 0 6px"><b>Is your research in webtrees?</b> Scribiq has compared every birth, baptism, marriage, death, burial, census, probate and voyage record in your sources, and every dated life event in the book, with your tree.</p>
        <p class="help" style="margin:0">Work through the list in webtrees: <b>Copy for webtrees</b> gives you the person, fact, date (in the form webtrees wants), place and the source citation. Tick each one off when it's done, then <b>Update from webtrees</b> to confirm. ${done ? `${done} ticked off so far.` : ''}</p>
      </div>
      <div class="fv-filters">${GROUPS.map(([k, l]) => `<button class="fchip ${filter === k ? 'on' : ''}" data-filter="${k}">${l} <b>${n(k)}</b></button>`).join('')}
        <span class="grow"></span><label class="opt" style="margin:0"><input type="checkbox" id="fv-hide" ${hideDone ? 'checked' : ''}> Hide ticked off</label>
        <button class="btn small" id="fv-copyall">Copy the list</button></div>
      ${!all.length ? '<div class="issue ok">Everything Scribiq can check is already in your tree, with matching dates and sources attached.</div>' : !shown.length ? '<p class="help">Nothing to show with these settings.</p>' : ''}
      ${[...byPerson.entries()].map(([k, gs]) => {
        const p = gs[0].person;
        return `<div class="card-s fv-person"><div class="fv-ph">${p ? `<a href="#" data-person="${p.id}">${escapeHtml(tree.label(p))}</a>` : `<b>${escapeHtml(gs[0].name)}</b> <span class="chip red">not in your tree</span>`}</div>
          ${gs.map((g) => {
            const st = STATUS[g.status];
            const i = all.indexOf(g);
            const src = g.srcId && book().lib.get(g.srcId);
            return `<div class="fv-gap ${state.done[g.key] ? 'done' : ''}">
              <input type="checkbox" data-done="${i}" ${state.done[g.key] ? 'checked' : ''} aria-label="Done in webtrees">
              <div class="grow"><span class="chip ${g.level === 'blue' ? 'blue' : st.lvl}">${st.label}</span> ${escapeHtml(g.text)}
                <div class="help">${src ? `From <a href="#" data-src="${src.id}">${escapeHtml(sourceLabel(src))}</a>` : g.citation ? '' : 'From the book'}${g.chapters && g.chapters.length ? ` · ${g.chapters.map(chName).map(escapeHtml).join(', ')}` : ''}</div></div>
              <div class="fv-acts">${g.status !== 'source' || g.citation ? `<button class="btn small primary" data-copy="${i}">Copy for webtrees</button>` : ''}${findBtn(g.chId, g.quote)}</div></div>`;
          }).join('')}</div>`;
      }).join('')}`;
    for (const b of body.querySelectorAll('[data-filter]')) b.addEventListener('click', () => { filter = b.dataset.filter; drawGaps(body); });
    $('#fv-hide', body).addEventListener('change', (e) => { hideDone = e.target.checked; drawGaps(body); });
    for (const c of body.querySelectorAll('[data-done]')) c.addEventListener('change', async () => { await setDone(all[+c.dataset.done].key, c.checked); render(); });
    for (const b of body.querySelectorAll('[data-copy]')) b.addEventListener('click', async () => { await copyText(webtreesText(tree, all[+b.dataset.copy])); toast('Copied. In webtrees, open the person and use Add a fact (or Add a source citation).', false, 5000); });
    $('#fv-copyall', body).addEventListener('click', async () => {
      const text = shown.filter((g) => !state.done[g.key]).map((g) => `${STATUS[g.status].label.toUpperCase()}: ${g.text}\n${webtreesText(tree, g)}`).join('\n\n');
      await copyText(`To add to webtrees (${book().meta.title})\n\n${text}`);
      toast('The list is copied. Paste it into a note or email to work through.');
    });
    wireCommon(body);
  }

  // ------------------------------------------------------------ Date checks
  function drawDates(body) {
    const { state } = fam();
    const row = (x, i, kind) => `<div class="fv-gap ${state.done[x.key] ? 'done' : ''}"><input type="checkbox" data-dk="${escapeHtml(x.key)}" ${state.done[x.key] ? 'checked' : ''} aria-label="Dealt with">
      <div class="grow"><span class="chip ${x.level}">${escapeHtml(x.kind)}</span> ${escapeHtml(x.text)}${x.chId ? `<div class="help">${escapeHtml(chapterHeading(book().chapter(x.chId)))}</div>` : ''}</div>
      <div class="fv-acts">${findBtn(x.chId, x.quote)}${x.personId ? `<button class="btn small" data-person="${x.personId}">Open person</button>` : ''}</div></div>`;
    const vis = (arr) => arr.filter((x) => !hideDone || !state.done[x.key]);
    const pv = cache.places.variants.map((v) => ({ key: 'pl:' + v.places.join('|'), ...v })).filter((v) => !hideDone || !state.done[v.key]);
    body.innerHTML = `
      <div class="fv-filters"><span class="help">The book against your tree, chapter against chapter, ages, and dates in the tree that can't all be right. You decide which side is correct.</span><span class="grow"></span><label class="opt" style="margin:0"><input type="checkbox" id="fv-hide" ${hideDone ? 'checked' : ''}> Hide ticked off</label></div>
      <div class="card-s"><p class="cap">The book</p>${vis(cache.dates).map(row).join('') || '<div class="issue ok">The dates in the book agree with the tree and with each other.</div>'}</div>
      <div class="card-s"><p class="cap">Your tree</p>${vis(cache.treeIssues).map(row).join('') || '<div class="issue ok">No impossible dates found in the tree.</div>'}</div>
      <div class="card-s"><p class="cap">Places written more than one way in your tree</p>${pv.length ? pv.map((v) => `<div class="fv-gap ${state.done[v.key] ? 'done' : ''}"><input type="checkbox" data-dk="${escapeHtml(v.key)}" ${state.done[v.key] ? 'checked' : ''} aria-label="Dealt with"><div class="grow"><span class="chip ${v.kind === 'spelling' ? 'amber' : 'grey'}">${v.kind === 'spelling' ? 'Spelling' : 'Detail'}</span> ${v.places.map((p) => `“${escapeHtml(p)}”`).join(' · ')}</div></div>`).join('') + '<p class="help">“Detail” means the same town is sometimes written with county and country, sometimes without. webtrees has <b>Control panel › Manage family trees › Update place names</b> to make them the same.</p>' : '<div class="issue ok">Every place is written the same way each time.</div>'}</div>`;
    $('#fv-hide', body).addEventListener('change', (e) => { hideDone = e.target.checked; drawDates(body); });
    for (const c of body.querySelectorAll('[data-dk]')) c.addEventListener('change', async () => { await setDone(c.dataset.dk, c.checked); render(); });
    wireCommon(body);
  }

  // ------------------------------------------------------------ People
  function drawPeople(body) {
    const { tree } = fam();
    const inBook = [...cache.named.keys()];
    const list = (search ? [...tree.people.values()].filter((p) => tree.name(p).toLowerCase().includes(search.toLowerCase())) : inBook.map((id) => tree.person(id)).filter(Boolean))
      .sort((a, b) => (a.names[0].surname + a.names[0].given).localeCompare(b.names[0].surname + b.names[0].given)).slice(0, 400);
    if (!personId || !tree.person(personId)) personId = rootId() || (list[0] && list[0].id) || '';
    const p = tree.person(personId);
    body.innerHTML = `<div class="fv-people">
      <div class="card-s fv-list"><input id="fv-search" placeholder="Search all ${tree.size.toLocaleString('en-AU')} people" value="${escapeHtml(search)}">
        <p class="help">${search ? `${list.length} found` : `${inBook.length} people named in the book`}</p>
        ${list.map((x) => `<a href="#" class="fv-li ${x.id === personId ? 'on' : ''}" data-person="${x.id}">${escapeHtml(tree.name(x))}<span>${escapeHtml(tree.lifespan(x))}</span></a>`).join('')}</div>
      <div class="card-s fv-detail">${p ? personHtml(p) : '<p class="help">Choose a person.</p>'}</div></div>`;
    const s = $('#fv-search', body);
    s.addEventListener('input', () => { search = s.value; const pos = s.selectionStart; drawPeople(body); const n = $('#fv-search', body); n.focus(); n.setSelectionRange(pos, pos); });
    const mk = $('#fv-root', body);
    if (mk) mk.addEventListener('click', async () => { const f = fam(); f.state.rootId = personId; await saveFamilyState(book(), f.state); toast(`${tree.name(p)} is now the main person for the timeline.`); drawPeople(body); });
    wireCommon(body);
  }

  function personHtml(p) {
    const { tree } = fam();
    const link = (x) => (x ? `<a href="#" data-person="${x.id}">${escapeHtml(tree.label(x))}</a>` : '<span class="help">not recorded</span>');
    const { father, mother } = tree.parents(p);
    const ch = cache.named.get(p.id);
    const gaps = cache.gaps.filter((g) => g.person && g.person.id === p.id && !fam().state.done[g.key]);
    return `<h2 class="fv-name">${escapeHtml(tree.name(p))} <span class="help">${escapeHtml(tree.lifespan(p))}</span></h2>
      ${rootId() === p.id ? '<span class="chip ok">Main person for the timeline</span>' : '<button class="btn small" id="fv-root">Make this the main person</button>'}
      ${gaps.length ? `<div class="issue amber" style="margin-top:10px">${gaps.length} thing${gaps.length > 1 ? 's' : ''} from your research ${gaps.length > 1 ? 'are' : 'is'} not yet in the tree for this person. See <b>Missing from your tree</b>.</div>` : ''}
      <p class="cap" style="margin-top:14px">Life events in the tree</p>
      <table class="bc-mini fv-ev">${tree.events(p).map((e) => `<tr><td>${escapeHtml(e.type)}${e.spouse ? ` (${escapeHtml(tree.name(e.spouse))})` : ''}${e.value ? `: ${escapeHtml(e.value)}` : ''}</td><td>${escapeHtml(niceDate(e.date))}</td><td>${escapeHtml(e.place)}</td><td>${e.cites.length ? `<span class="chip ok">${e.cites.length} source${e.cites.length > 1 ? 's' : ''}</span>` : '<span class="chip grey">no source</span>'}</td></tr>`).join('') || '<tr><td class="help">No events recorded.</td></tr>'}</table>
      <p class="cap">Family</p>
      <p>Father: ${link(father)}<br>Mother: ${link(mother)}</p>
      ${tree.spouses(p).map((s) => `<p>Married: ${link(s.person)}${s.family.events.find((e) => e.tag === 'MARR') ? ` · ${escapeHtml(niceDate(s.family.events.find((e) => e.tag === 'MARR').date))}` : ''}<br>Children: ${s.family.chil.map((c) => link(tree.person(c))).join(', ') || '<span class="help">none recorded</span>'}</p>`).join('')}
      <p class="cap">In the book</p>
      ${ch ? [...ch.entries()].map(([id, n]) => `<button class="btn small" data-open="${id}">${escapeHtml(chapterHeading(book().chapter(id)))} · ${n}×</button>`).join(' ') : '<p class="help">Not named in the book by full name.</p>'}`;
  }

  // ------------------------------------------------------------ Places
  function drawPlaces(body) {
    const { tree } = fam();
    const texts = book().order.map((id) => ({ id, t: htmlToText(book().chapter(id).html || '') }));
    const inBook = (place) => { const town = place.split(',')[0].trim(); return town.length > 2 ? texts.filter((x) => x.t.includes(town)).map((x) => x.id) : []; };
    const rows = cache.places.places.map((x) => ({ ...x, chapters: inBook(x.place) })).sort((a, b) => b.chapters.length - a.chapters.length || a.place.localeCompare(b.place));
    body.innerHTML = `<div class="card-s"><p class="cap">Places in your tree</p><p class="help">${rows.length} places. Those named in the book come first. Variants are listed under <b>Date checks</b>.</p>
      <table class="bc-table"><thead><tr><th>Place</th><th>Events</th><th>People</th><th>In the book</th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td>${escapeHtml(x.place)}</td><td>${x.events}</td><td>${x.people.slice(0, 4).map((id) => `<a href="#" data-person="${id}">${escapeHtml(tree.name(tree.person(id)))}</a>`).join(', ')}${x.people.length > 4 ? ` and ${x.people.length - 4} more` : ''}</td><td>${x.chapters.map((id) => `<button class="link" data-open="${id}">${escapeHtml(chName(id))}</button>`).join(' ')}</td></tr>`).join('')}</tbody></table></div>`;
    wireCommon(body);
  }

  // ------------------------------------------------------------ Timeline
  function drawTimeline(body) {
    const { tree } = fam();
    const rid = rootId();
    const rows = timeline(book(), tree, rid);
    body.innerHTML = `<div class="card-s"><p class="cap">Timeline: ${rid ? escapeHtml(tree.label(tree.person(rid))) : 'choose a main person under People'} and close family</p>
      <p class="help">From your tree. The chapter column uses the years in your chapter titles. <span class="chip red">differs</span> means the book dates it differently.</p>
      <table class="bc-table fv-tl"><thead><tr><th>Year</th><th>Date</th><th>Event</th><th>Who</th><th>Place</th><th>Chapter</th></tr></thead><tbody>
      ${rows.map((r) => {
        const tag = r.e.tag === 'BAPM' ? 'CHR' : r.e.tag;
        const differs = cache.dates.some((d) => d.key.startsWith('bt:') && d.key.includes(`:${r.person.id}:${tag}:`));
        return `<tr class="${r.rel ? '' : 'me'}"><td>${r.e.date.y}</td><td>${escapeHtml(niceDate(r.e.date))}</td><td>${escapeHtml(r.e.type)}${r.e.spouse ? ` (with ${escapeHtml(tree.name(r.e.spouse))})` : ''}${differs ? ' <span class="chip red">differs</span>' : ''}</td>
          <td><a href="#" data-person="${r.person.id}">${escapeHtml(tree.name(r.person))}</a>${r.rel ? ` <span class="help">${escapeHtml(r.rel)}</span>` : ''}</td><td>${escapeHtml(r.e.place)}</td>
          <td>${r.chapters.map((id) => `<button class="link" data-open="${id}">${escapeHtml(chName(id))}</button>`).join(' ')}</td></tr>`;
      }).join('') || '<tr><td colspan="6" class="help">No dated events for this person and family.</td></tr>'}</tbody></table></div>`;
    wireCommon(body);
  }

  return {
    render: () => { cache = null; render(); },
    showPerson: (id) => { personId = id; tab = 'people'; cache = null; render(); },
  };
}
