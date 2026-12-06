// The book on disk:
//   scribiq-book.json        title, chapter order, settings, last backup
//   chapters/<id>.json     one file per chapter (text, notes, synopsis, research notes)
//   snapshots/<id>/...     earlier versions of each chapter
//   trash/                 deleted chapters (restorable)
//   exports/               Word copies
// Every write goes through the program's safe-save (temp file, then swap).

import { fsx } from './fsapi.js';
import { joinPath, newId, stamp, parseStamp } from './util.js';
import { SourceLibrary, SOURCES_FILE } from './cite/library.js';
import { DEFAULT_CITE_SETTINGS } from './cite/chicago.js';
import { DEFAULT_HOUSE, tidyFields } from './cite/tidy.js';

export const BOOK_FILE = 'scribiq-book.json';
const FORMAT = 1;

export const DEFAULT_SETTINGS = {
  backupDir: '',
  backupDir2: '',
  backupEveryMins: 60,
  keepDays: 30,
  snapshotEveryMins: 10,
  cite: { ...DEFAULT_CITE_SETTINGS },
  house: { ...DEFAULT_HOUSE },
};

export class Book {
  constructor(dir, meta) {
    this.dir = dir;
    this.meta = meta;
    this.chapters = new Map();
    this.dirty = new Set();
    this.changedSinceSnapshot = new Set();
    this.changedSinceBackup = false;
    this.listeners = new Set();
    this.saveState = { ok: true, saving: false, error: '', lastSaved: null };
    this.retryTimer = null;
    this.lib = new SourceLibrary();
    this.libSnappedThisSession = false;
    this.attachTidy();
  }

  attachTidy() { this.lib.tidy = (type, fields) => tidyFields(type, fields, this.meta.settings.house); }
  get house() { return this.meta.settings.house || DEFAULT_HOUSE; }

  get citeOpts() { return { ...DEFAULT_CITE_SETTINGS, ...(this.meta.settings.cite || {}) }; }

  p(...parts) { return joinPath(this.dir, ...parts); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  static async isBookFolder(dir) { return fsx.exists(joinPath(dir, BOOK_FILE)); }

  static async create(dir, { title, author, backupDir }) {
    await fsx.makeDir(dir);
    if (await fsx.exists(joinPath(dir, BOOK_FILE))) throw new Error('There is already a book in that folder. Use "Open a book" instead.');
    const meta = {
      app: 'Scribiq', format: FORMAT, id: newId('book'), title, author: author || '',
      createdAt: new Date().toISOString(), binder: [],
      settings: { ...DEFAULT_SETTINGS, backupDir: backupDir || '' },
      lastBackup: null,
    };
    const b = new Book(dir, meta);
    for (const sub of ['chapters', 'snapshots', 'trash', 'exports']) await fsx.makeDir(b.p(sub));
    await b.saveMeta();
    await b.saveSources();
    return b;
  }

  static async open(dir) {
    const meta = JSON.parse(await fsx.readText(joinPath(dir, BOOK_FILE)));
    if (meta.app !== 'Scribiq') throw new Error('That folder does not hold a Scribiq book.');
    meta.settings = { ...DEFAULT_SETTINGS, ...(meta.settings || {}) };
    meta.settings.cite = { ...DEFAULT_CITE_SETTINGS, ...(meta.settings.cite || {}) };
    meta.settings.house = meta.settings.house && Array.isArray(meta.settings.house.replacements) ? meta.settings.house : { ...DEFAULT_HOUSE };
    const b = new Book(dir, meta);
    if (await fsx.exists(b.p(SOURCES_FILE))) {
      b.lib = SourceLibrary.fromJSON(JSON.parse(await fsx.readText(b.p(SOURCES_FILE))));
      b.attachTidy();
    }
    const problems = [];
    for (const id of meta.binder) {
      try {
        b.chapters.set(id, JSON.parse(await fsx.readText(b.p('chapters', `${id}.json`))));
      } catch (e) {
        problems.push(id);
      }
    }
    if (problems.length) {
      // keep the binder honest: a missing chapter file is reported, not silently dropped
      b.missing = problems;
    }
    return b;
  }

  get order() { return this.meta.binder.filter((id) => this.chapters.has(id)); }
  chapter(id) { return this.chapters.get(id); }

  async saveMeta() {
    await fsx.writeText(this.p(BOOK_FILE), JSON.stringify(this.meta, null, 1));
    this.changedSinceBackup = true;
  }

  newChapter({ kind = 'chapter', number = null, title = 'Untitled chapter', html = '<p></p>', notes = [], notesEditorial = [], notesHeading = '' } = {}) {
    const now = new Date().toISOString();
    return {
      id: newId(kind === 'chapter' ? 'ch' : 'fm'), kind, number, title, html, notes, notesEditorial, notesHeading,
      synopsis: '', research: '', status: 'Draft', createdAt: now, updatedAt: now,
    };
  }

  async addChapter(ch, afterId = null) {
    this.chapters.set(ch.id, ch);
    const i = afterId ? this.meta.binder.indexOf(afterId) : -1;
    if (i >= 0) this.meta.binder.splice(i + 1, 0, ch.id); else this.meta.binder.push(ch.id);
    await this.writeChapter(ch);
    await this.saveMeta();
    this.emit('binder');
  }

  // Called on every edit. Saving happens a moment later (see App).
  touch(id) {
    const ch = this.chapters.get(id);
    if (!ch) return;
    ch.updatedAt = new Date().toISOString();
    this.dirty.add(id);
    this.changedSinceSnapshot.add(id);
    this.changedSinceBackup = true;
    this.journal(ch);
    this.saveState.saving = true;
    this.emit('dirty');
  }

  // Crash safety: unsaved text is also kept inside the program until it reaches the disk.
  journalKey() { return `scribiq.journal.${this.meta.id}.${this.dir}`; }
  journal(ch) {
    try {
      const j = JSON.parse(localStorage.getItem(this.journalKey()) || '{}');
      j[ch.id] = ch;
      localStorage.setItem(this.journalKey(), JSON.stringify(j));
    } catch (e) { /* storage full or unavailable: the disk save still happens */ }
  }
  clearJournal(id) {
    try {
      const j = JSON.parse(localStorage.getItem(this.journalKey()) || '{}');
      delete j[id];
      localStorage.setItem(this.journalKey(), JSON.stringify(j));
    } catch (e) { /* ignore */ }
  }
  async recoverJournal() {
    let j = {};
    try { j = JSON.parse(localStorage.getItem(this.journalKey()) || '{}'); } catch (e) { return []; }
    const recovered = [];
    for (const [id, saved] of Object.entries(j)) {
      const onDisk = this.chapters.get(id);
      if (onDisk && saved.updatedAt > onDisk.updatedAt) {
        await this.snapshot(id, 'before recovery');
        this.chapters.set(id, saved);
        await this.writeChapter(saved);
        recovered.push(saved.title);
      }
      this.clearJournal(id);
    }
    return recovered;
  }

  // ---------- sources ----------
  async saveSources() {
    await fsx.writeText(this.p(SOURCES_FILE), JSON.stringify(this.lib.toJSON(), null, 1));
    this.lib.dirty = false;
    this.changedSinceBackup = true;
  }

  // A copy of the whole source library, kept in snapshots/_sources.
  async snapshotSources(reason = 'version') {
    const name = `${stamp()} ${reason.replace(/[^a-z0-9 \-]/gi, '')}.json`;
    await fsx.writeText(this.p('snapshots', '_sources', name), JSON.stringify(this.lib.toJSON()));
  }

  // Call before changing sources; keeps one "before" copy per session.
  async beforeSourcesChange() {
    if (!this.libSnappedThisSession) { this.libSnappedThisSession = true; await this.snapshotSources('before editing sources'); }
  }

  async restoreSourcesSnapshot(file) {
    await this.snapshotSources('before restore');
    const data = JSON.parse(await fsx.readText(this.p('snapshots', '_sources', file)));
    this.lib = SourceLibrary.fromJSON(data);
    this.attachTidy();
    await this.saveSources();
  }

  // ---------- unfinished "link notes" suggestions ----------
  async savePending(obj) { await fsx.writeText(this.p('pending-links.json'), JSON.stringify(obj || null)); }
  async loadPending() {
    try { return JSON.parse(await fsx.readText(this.p('pending-links.json'))); } catch (e) { return null; }
  }

  async writeChapter(ch) {
    await fsx.writeText(this.p('chapters', `${ch.id}.json`), JSON.stringify(ch, null, 1));
  }

  async saveDirty() {
    if (this.lib.dirty) {
      try { await this.saveSources(); } catch (e) { this.saveState = { ...this.saveState, ok: false, error: String(e) }; this.emit('status'); return false; }
    }
    if (!this.dirty.size) { this.saveState.saving = false; return true; }
    const ids = [...this.dirty];
    this.saveState.saving = true;
    this.emit('status');
    try {
      for (const id of ids) {
        const ch = this.chapters.get(id);
        if (ch) await this.writeChapter(ch);
        this.dirty.delete(id);
        this.clearJournal(id);
      }
      this.saveState = { ok: true, saving: false, error: '', lastSaved: new Date() };
      clearTimeout(this.retryTimer);
      this.emit('status');
      return true;
    } catch (e) {
      this.saveState = { ...this.saveState, ok: false, saving: false, error: String(e) };
      this.emit('status');
      clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => this.saveDirty(), 5000);
      return false;
    }
  }

  // ---------- versions ----------
  async snapshot(id, reason = 'version') {
    const ch = this.chapters.get(id);
    if (!ch) return null;
    const name = `${stamp()} ${reason.replace(/[^a-z0-9 \-]/gi, '')}.json`;
    await fsx.writeText(this.p('snapshots', id, name), JSON.stringify(ch));
    this.changedSinceSnapshot.delete(id);
    return name;
  }

  async listSnapshots(id) {
    const items = await fsx.listDir(this.p('snapshots', id));
    return items
      .filter((e) => !e.is_dir && e.name.endsWith('.json'))
      .map((e) => {
        const when = parseStamp(e.name);
        const reason = e.name.replace(/^\d{4}-\d\d-\d\d \d{4}(-\d\d)? ?/, '').replace(/\.json$/, '') || 'version';
        return { file: e.name, when, reason };
      })
      .filter((s) => s.when)
      .sort((a, b) => b.when - a.when);
  }

  async readSnapshot(id, file) { return JSON.parse(await fsx.readText(this.p('snapshots', id, file))); }

  async restoreSnapshot(id, file) {
    const old = await this.readSnapshot(id, file);
    await this.snapshot(id, 'before restore');
    old.id = id;
    old.updatedAt = new Date().toISOString();
    this.chapters.set(id, old);
    await this.writeChapter(old);
    this.changedSinceBackup = true;
    this.emit('binder');
    return old;
  }

  // Keep every version from the last 7 days; older ones thin to one a day, and after 90 days one a week.
  async pruneSnapshots() {
    const now = Date.now();
    const DAY = 86400000;
    for (const id of [...this.meta.binder, '_sources']) {
      const snaps = await this.listSnapshots(id);
      const keepKeys = new Set();
      for (const s of snaps) { // newest first
        const age = now - s.when.getTime();
        if (age < 7 * DAY) continue;
        const key = age < 90 * DAY ? s.when.toDateString() : `w${Math.floor(s.when.getTime() / (7 * DAY))}`;
        if (keepKeys.has(key)) await fsx.removeSnapshot(this.p('snapshots', id, s.file)).catch(() => {});
        else keepKeys.add(key);
      }
    }
  }

  // ---------- binder ----------
  async move(id, targetId, before) {
    const b = this.meta.binder.filter((x) => x !== id);
    let i = b.indexOf(targetId);
    if (i < 0) return;
    if (!before) i += 1;
    b.splice(i, 0, id);
    this.meta.binder = b;
    await this.saveMeta();
    this.emit('binder');
  }

  async trash(id) {
    const ch = this.chapters.get(id);
    if (!ch) return;
    await this.saveDirty();
    await this.snapshot(id, 'before delete');
    await fsx.moveFile(this.p('chapters', `${id}.json`), this.p('trash', `${stamp()} ${id}.json`));
    this.chapters.delete(id);
    this.meta.binder = this.meta.binder.filter((x) => x !== id);
    await this.saveMeta();
    this.emit('binder');
  }

  async listTrash() {
    const items = await fsx.listDir(this.p('trash'));
    const out = [];
    for (const e of items.filter((x) => x.name.endsWith('.json'))) {
      try {
        const ch = JSON.parse(await fsx.readText(this.p('trash', e.name)));
        out.push({ file: e.name, ch, when: parseStamp(e.name) });
      } catch (err) { /* unreadable file: skip */ }
    }
    return out.sort((a, b) => (b.when || 0) - (a.when || 0));
  }

  async restoreFromTrash(file) {
    const ch = JSON.parse(await fsx.readText(this.p('trash', file)));
    if (this.chapters.has(ch.id)) ch.id = newId(ch.kind === 'chapter' ? 'ch' : 'fm');
    await fsx.moveFile(this.p('trash', file), this.p('trash', 'restored', file));
    await this.addChapter(ch);
    return ch;
  }
}
