// The Whole book tab of the Voice screen: the voice meter for every chapter, repeated
// phrases, how John is named, chapters revised under an older guide, and the Claude audit.

import { $, modal, toast } from './common.js';
import { measureBook } from '../voice/meter.js';
import { buildAuditParts, parseAuditReply, AUDIT_FILE } from '../voice/audit.js';
import { chapterHeading } from '../exporter.js';
import { fsx } from '../fsapi.js';
import { escapeHtml, niceTime } from '../util.js';
import { openWordContext } from './word-context.js';

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
}

export async function loadAudit(book) {
  try { const a = JSON.parse(await fsx.readText(book.p(AUDIT_FILE))); return a && a.findings ? a : null; } catch (e) { return null; }
}
const saveAudit = (book, a) => fsx.writeText(book.p(AUDIT_FILE), JSON.stringify(a, null, 1));

const short = (ch) => (ch.kind === 'chapter' ? `${ch.number}. ${ch.title}` : ch.title);
const cut = (s, n = 140) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function createBookCheck(ctx) {
  // ctx: { book(), voice(), openAt(chId, text) }
  let audit = null;
  let open = null; // chapter id whose details are shown

  async function render(root) {
    const book = ctx.book();
    const voice = ctx.voice();
    audit = await loadAudit(book);
    const r = measureBook(book, voice);
    const name = (id) => short(book.chapter(id) || { title: '?' });
    const t = r.totals;
    const card = (n, label, lvl = '') => `<div class="bc-stat ${lvl}"><b>${n}</b><span>${label}</span></div>`;
    root.innerHTML = `
      <div class="bc-stats">
        ${card(t.words.toLocaleString('en-AU'), 'words of narrative')}
        ${card(r.avgMed.toFixed(1), 'words per sentence (typical chapter)')}
        ${card(t.ai, 'paragraphs revised by Claude, not yet checked', t.ai ? 'blue' : '')}
        ${card(t.old, `chapters revised under an older guide (now v${voice.version})`, t.old ? 'amber' : '')}
        ${card(t.avoid + t.us, 'avoided phrases and US spellings', t.avoid + t.us ? 'amber' : '')}
        ${card(t.unhedged, 'inferences without a hedging word', t.unhedged ? 'amber' : '')}
      </div>
      <div class="card-s" id="bc-audit"></div>
      <div class="card-s">
        <p class="cap">Every chapter</p>
        <p class="help">Measured on your own narrative only (quotations and editorial notes are left out). <span class="chip amber">Amber</span> means well above the book's typical figure. Click a chapter to see the sentences behind its numbers.</p>
        <table class="bc-table"><thead><tr><th>Chapter</th><th>Words</th><th title="Average words per sentence">Sentence</th><th title="Sentences of 40 words or more">Long</th><th title="Sentences with a passive verb">Passive</th><th title="Avoided phrases and US spellings">Style</th><th title="Inference without a hedging word">Inference</th><th title="Paragraphs revised by Claude, not yet checked">Claude</th><th>Voice guide</th></tr></thead>
        <tbody>${r.per.map((m) => {
          const ch = book.chapter(m.id);
          const vg = !m.voiceVersion ? '<span class="help">no pass</span>' : m.flags.voice ? `<span class="chip amber">v${m.voiceVersion}, now v${voice.version}</span>` : `<span class="chip ok">v${m.voiceVersion}</span>`;
          const style = m.avoid.length + m.us.length;
          return `<tr data-ch="${m.id}" class="${open === m.id ? 'open' : ''}"><td>${escapeHtml(short(ch))}</td><td>${m.words.toLocaleString('en-AU')}</td>
            <td class="${m.flags.avg}">${m.sentences ? m.avg.toFixed(1) : '–'}</td><td>${m.long.length || ''}</td>
            <td class="${m.flags.passive}">${m.sentences ? Math.round(m.passivePct) + '%' : '–'}</td>
            <td class="${style ? 'amber' : ''}">${style || ''}</td><td class="${m.unhedged ? 'amber' : ''}">${m.unhedged || ''}</td>
            <td class="${m.ai ? 'blue' : ''}">${m.ai || ''}</td><td>${vg}</td></tr>
            ${open === m.id ? `<tr class="bc-detail"><td colspan="9">${detail(m)}</td></tr>` : ''}`;
        }).join('')}</tbody></table>
      </div>
      <div class="vv-body bc-two">
        <div class="card-s"><p class="cap">How ${escapeHtml(r.subject || 'the subject')} is named</p>
          ${r.naming ? `<p class="help">Across the whole book. Your style sheet rule: <i>${escapeHtml(((voice.style || []).find((s) => /^naming/i.test(s.label)) || {}).value || 'not set yet')}</i></p>
            <table class="bc-mini">${Object.entries(r.naming).map(([k, v]) => `<tr><td>${v ? `<button class="link" data-prev="${escapeHtml(k)}">${escapeHtml(k)}</button>` : escapeHtml(k)}</td><td>${v}</td></tr>`).join('')}</table>
            <p class="help">The surname alone also counts other Stewarts, so read it as a rough guide.</p>`
          : '<p class="help">Add a style sheet row called “Naming” followed by the full name (for example “Naming John Ellis Stewart”) to see this.</p>'}
        </div>
        <div class="card-s"><p class="cap">Look up a word or name</p><p class="help">See every use in the whole book, in its sentence, and change one or all of them.</p><div style="display:flex;gap:6px"><input id="bc-lookup" placeholder="A word, name or phrase" style="flex:1"><button class="btn small" id="bc-lookup-go">Look up</button></div></div>
        <div class="card-s"><p class="cap">Phrases repeated across chapters</p>
          ${r.repeated.length ? `<p class="help">Used three or more times, in more than one chapter. Names of people, places and societies are left out.</p>${r.repeated.map((e, i) => `<div class="bc-rep"><b>“${escapeHtml(e.phrase)}”</b> <span class="help">${e.count} times · ${e.chapters.map((id) => escapeHtml(name(id))).join('; ')}</span> <button class="link" data-prev="${escapeHtml(e.phrase)}">Preview in context</button> <button class="link" data-rep="${i}">Find</button></div>`).join('')}`
          : '<p class="help">No phrase is repeated often enough to flag.</p>'}
        </div>
      </div>`;

    for (const tr of root.querySelectorAll('tr[data-ch]')) tr.addEventListener('click', () => { open = open === tr.dataset.ch ? null : tr.dataset.ch; render(root); });
    for (const b of root.querySelectorAll('[data-rep]')) b.addEventListener('click', () => {
      const e = r.repeated[+b.dataset.rep];
      const id = e.chapters[0];
      ctx.openAt(id, findOriginal(r.per.find((m) => m.id === id), e.phrase) || e.phrase);
    });
    for (const b of root.querySelectorAll('[data-prev]')) b.addEventListener('click', (ev) => { ev.stopPropagation(); openWordContext(ctx, b.dataset.prev); });
    const lk = () => { const v = $('#bc-lookup', root).value.trim(); if (v) openWordContext(ctx, v); };
    $('#bc-lookup-go', root).addEventListener('click', lk);
    $('#bc-lookup', root).addEventListener('keydown', (e) => { if (e.key === 'Enter') lk(); });
    for (const b of root.querySelectorAll('[data-find]')) b.addEventListener('click', (ev) => { ev.stopPropagation(); ctx.openAt(b.dataset.chid, b.dataset.find); });
    drawAudit(root, r);
  }

  function findOriginal(m, phrase) {
    if (!m) return '';
    const re = new RegExp(phrase.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]")).join('[\\s,;:]+'), 'i');
    for (const s of m.sents) { const x = re.exec(s); if (x) return x[0]; }
    return '';
  }

  function detail(m) {
    const find = (s) => `<button class="link" data-chid="${m.id}" data-find="${escapeHtml(s.slice(0, 60))}">Find</button>`;
    const list = (title, items) => (items.length ? `<p class="cap">${title}</p><ul>${items.join('')}</ul>` : '');
    const out = [
      list('Longest sentences', m.long.slice(0, 5).map((x) => `<li><b>${x.n} words.</b> ${escapeHtml(cut(x.s, 180))} ${find(x.s)}</li>`)),
      list('Passive verbs', m.passive.slice(0, 8).map((x) => `<li><i>${escapeHtml(x.hits.join(', '))}</i>: ${escapeHtml(cut(x.s))} ${find(x.s)}</li>`)),
      list('Avoided phrases', m.avoid.map((x) => `<li><b>${escapeHtml(x.phrase)}</b>: ${escapeHtml(cut(x.s))} ${x.s ? find(x.s) : ''}</li>`)),
      list('US spellings', m.us.map((x) => `<li><b>${escapeHtml(x.pair)}</b>: ${escapeHtml(cut(x.s))} ${x.s ? find(x.s) : ''}</li>`)),
      m.naming ? `<p class="cap">Naming in this chapter</p><p>${Object.entries(m.naming).filter(([, v]) => v).map(([k, v]) => `${escapeHtml(k)} ${v}`).join(' · ') || 'Not named'}</p>` : '',
    ].join('');
    return `<div class="bc-det">${out || '<p class="help">Nothing to show for this chapter.</p>'}</div>`;
  }

  function drawAudit(root, r) {
    const box = $('#bc-audit', root);
    const book = ctx.book();
    const voice = ctx.voice();
    const head = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><p class="cap" style="margin:0">Voice audit with Claude</p><span class="grow"></span>
      ${audit ? '<button class="btn small" id="bc-clear">Clear results</button>' : ''}<button class="btn small tb-claude" id="bc-run">${audit ? 'Run the audit again' : 'Audit the whole book with Claude'}</button></div>`;
    if (!audit) {
      box.innerHTML = `${head}<p class="help" style="margin-top:8px">Claude reads the whole book against your voice guide and lists passages that drift from the voice, facts or names that disagree between chapters, repetition, and guesses stated as fact. Nothing in your chapters is changed; you get a checklist.</p>`;
    } else {
      const all = [...audit.findings, ...audit.across];
      const done = all.filter((f) => f.done).length;
      const edited = Object.entries(audit.stamps || {}).filter(([id, at]) => { const ch = book.chapter(id); return ch && ch.updatedAt > at; }).map(([id]) => id);
      const stale = [];
      if (audit.voiceVersion !== voice.version) stale.push(`it was run under voice guide v${audit.voiceVersion}; the guide is now v${voice.version}`);
      if (edited.length) stale.push(`${edited.length} chapter${edited.length > 1 ? 's have' : ' has'} been edited since`);
      const byCh = new Map();
      audit.findings.forEach((f, i) => { if (!byCh.has(f.chId)) byCh.set(f.chId, []); byCh.get(f.chId).push(i); });
      const kindLvl = { VOICE: 'blue', CONSISTENCY: 'red', REPETITION: 'grey', INFERENCE: 'amber' };
      box.innerHTML = `${head}
        <p class="help" style="margin-top:6px">Run ${escapeHtml(niceTime(new Date(audit.savedAt)))} under voice guide v${audit.voiceVersion} · ${done} of ${all.length} dealt with</p>
        ${stale.length ? `<div class="issue amber">Out of date: ${stale.join(', and ')}. Run the audit again when you're ready.</div>` : ''}
        ${audit.summary ? `<p class="bc-sum">${escapeHtml(audit.summary)}</p>` : ''}
        <label class="opt"><input type="checkbox" id="bc-hide" ${audit.hideDone ? 'checked' : ''}> Hide items dealt with</label>
        ${audit.across.length ? `<p class="cap">Across the book</p>${audit.across.map((f, i) => (audit.hideDone && f.done ? '' : `<div class="bc-f ${f.done ? 'done' : ''}"><label><input type="checkbox" data-ad="${i}" ${f.done ? 'checked' : ''}> ${escapeHtml(f.problem)}</label> <span class="help">${escapeHtml(f.chapters)}</span></div>`)).join('')}` : ''}
        ${[...byCh.entries()].filter(([, ix]) => !audit.hideDone || ix.some((i) => !audit.findings[i].done)).map(([id, ix]) => {
          const ch = book.chapter(id);
          return `<p class="cap">${escapeHtml(ch ? chapterHeading(ch) : 'A deleted chapter')}${edited.includes(id) ? ' <span class="chip amber">edited since</span>' : ''}</p>` + ix.map((i) => {
            const f = audit.findings[i];
            if (audit.hideDone && f.done) return '';
            return `<div class="bc-f ${f.done ? 'done' : ''}"><input type="checkbox" data-fd="${i}" ${f.done ? 'checked' : ''} aria-label="Dealt with">
              <div>${f.kind ? `<span class="chip ${kindLvl[f.kind] || 'grey'}">${f.kind.toLowerCase()}</span>` : ''}${f.quote ? `<q>${escapeHtml(f.quote)}</q> ` : ''}${escapeHtml(f.problem)}${f.suggestion ? `<div class="help">Suggestion: ${escapeHtml(f.suggestion)}</div>` : ''}</div>
              ${f.quote && ch ? `<button class="btn small" data-chid="${id}" data-find="${escapeHtml(f.quote)}">Find</button>` : ''}</div>`;
          }).join('');
        }).join('')}`;
      for (const c of box.querySelectorAll('[data-fd]')) c.addEventListener('change', async () => { audit.findings[+c.dataset.fd].done = c.checked; await saveAudit(book, audit); drawAudit(root, r); });
      for (const c of box.querySelectorAll('[data-ad]')) c.addEventListener('change', async () => { audit.across[+c.dataset.ad].done = c.checked; await saveAudit(book, audit); drawAudit(root, r); });
      $('#bc-hide', box).addEventListener('change', async (e) => { audit.hideDone = e.target.checked; await saveAudit(book, audit); drawAudit(root, r); });
      for (const b of box.querySelectorAll('[data-find]')) b.addEventListener('click', () => ctx.openAt(b.dataset.chid, b.dataset.find));
      $('#bc-clear', box).addEventListener('click', async () => {
        const ok = await modal({ title: 'Clear the audit results?', body: '<p>The checklist is removed. Your chapters are not affected.</p>', buttons: [{ label: 'Cancel', value: false }, { label: 'Clear', kind: 'danger', value: true }] });
        if (!ok) return;
        await fsx.writeText(book.p(AUDIT_FILE), 'null'); audit = null; drawAudit(root, r);
      });
    }
    $('#bc-run', box).addEventListener('click', () => runAudit(root));
  }

  async function runAudit(root) {
    const book = ctx.book();
    const voice = ctx.voice();
    await book.saveDirty();
    let per = 10000;
    let parsed = null;
    let replyText = '';
    await modal({
      title: 'Audit the whole book with Claude', wide: true,
      body: `
        <p>Claude reads every chapter against your voice guide (v${voice.version}) and sends back a checklist. Your chapters are not changed.</p>
        <p class="cap">How to send it</p>
        <label class="opt"><input type="radio" name="au-size" value="10000" checked> In parts of about 10,000 words (recommended)</label>
        <label class="opt"><input type="radio" name="au-size" value="0"> All in one message</label>
        <ol class="steps">
          <li>In Claude, open your book's project and start a <b>new chat</b>.</li>
          <li>Copy each part in turn, paste it into that same chat and send it. Claude replies “RECEIVED” to each part except the last.</li>
          <li><div id="au-parts" class="au-parts"></div></li>
          <li>After the last part, copy Claude's whole reply and paste it here:</li>
        </ol>
        <textarea id="au-reply" rows="7" style="width:100%;font:12px ui-monospace,Consolas,monospace;padding:8px;border:1px solid #C9C6BE;border-radius:8px" placeholder="Paste Claude's reply to the last part"></textarea>
        <div id="au-msg"></div>
        <p class="help">If Claude stops part-way through its reply, type <b>continue</b> in Claude, then paste both pieces here together.</p>`,
      buttons: [{ label: 'Cancel', value: null }, { label: 'Check the reply', kind: 'primary', action: (bd) => {
        replyText = $('#au-reply', bd).value.trim();
        if (!replyText) { $('#au-msg', bd).innerHTML = '<div class="issue amber">Paste Claude’s reply first.</div>'; return false; }
        const p = parseAuditReply(replyText, book);
        if (!p.ok) { $('#au-msg', bd).innerHTML = `<div class="issue red">${p.problems.map(escapeHtml).join('<br>')}</div>`; return false; }
        parsed = p;
      } }],
      onMount: (bd) => {
        const draw = () => {
          const parts = buildAuditParts(book, voice, per);
          $('#au-parts', bd).innerHTML = parts.map((p, i) => `<button class="btn ${i === 0 ? 'primary' : ''}" data-part="${i}">Copy part ${i + 1} of ${parts.length}</button> <span class="help">${p.words.toLocaleString('en-AU')} words · ${p.chapters.length} chapter${p.chapters.length > 1 ? 's' : ''}</span>`).join('<br>');
          for (const b of bd.querySelectorAll('[data-part]')) b.addEventListener('click', async () => {
            const i = +b.dataset.part;
            await copyText(parts[i].text);
            b.textContent = `✓ Copied part ${i + 1} of ${parts.length}`; b.classList.remove('primary');
            const next = bd.querySelector(`[data-part="${i + 1}"]`); if (next) next.classList.add('primary');
            toast(i < parts.length - 1 ? `Part ${i + 1} copied. Paste it into Claude, send, then copy the next part.` : 'Last part copied. Paste it into Claude and send; then paste Claude’s reply below.', false, 5000);
          });
        };
        for (const r of bd.querySelectorAll('input[name=au-size]')) r.addEventListener('change', () => { per = +r.value; draw(); });
        draw();
      },
    });
    if (!parsed) return;
    const stamps = {};
    for (const id of book.order) { const ch = book.chapter(id); if (ch) stamps[id] = ch.updatedAt || ''; }
    audit = { savedAt: new Date().toISOString(), voiceVersion: voice.version, stamps, findings: parsed.findings, across: parsed.across, summary: parsed.summary, hideDone: false, reply: replyText };
    await saveAudit(book, audit);
    toast(`${parsed.findings.length + parsed.across.length} item${parsed.findings.length + parsed.across.length === 1 ? '' : 's'} from Claude's audit.${parsed.problems.length ? ' ' + parsed.problems[0] : ''}`, !!parsed.problems.length, 6000);
    render(root);
  }

  return { render };
}
