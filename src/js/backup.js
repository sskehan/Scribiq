// Backup copies of the whole book folder, to one or two other places (e.g. the QNAP).
// A backup is a plain folder "Scribiq backup 2026-12-06 1400-00 <title>" you can open
// in File Explorer. Old backups are removed after the keep period, but the newest 5 are
// always kept.

import { fsx } from './fsapi.js';
import { stamp, parseStamp, safeFileName, joinPath } from './util.js';

export class Backups {
  constructor(book) {
    this.book = book;
    this.running = false;
    this.state = book.meta.lastBackup || null; // {at, ok, error, path, files}
    this.timer = null;
  }

  get settings() { return this.book.meta.settings; }
  get configured() { return !!this.settings.backupDir; }

  status() {
    if (!this.configured) return { level: 'warn', text: 'Backups not set up' };
    if (!this.state) return { level: 'warn', text: 'Not backed up yet' };
    if (!this.state.ok) return { level: 'bad', text: 'Backup failed' };
    return { level: 'ok', text: `Backed up ${new Date(this.state.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` };
  }

  start() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.maybeRun(), 60 * 1000);
  }
  stop() { clearInterval(this.timer); }

  async maybeRun() {
    if (!this.configured || this.running || !this.book.changedSinceBackup) return;
    const last = this.state && this.state.ok ? new Date(this.state.at).getTime() : 0;
    const due = Date.now() - last >= (this.settings.backupEveryMins || 60) * 60 * 1000;
    // a failed backup is retried every 10 minutes
    const retry = this.state && !this.state.ok && Date.now() - new Date(this.state.at).getTime() > 10 * 60 * 1000;
    if (due || retry) await this.run('scheduled');
  }

  folderName() { return `Scribiq backup ${stamp()} ${safeFileName(this.book.meta.title)}`.trim(); }

  async run(reason = 'manual') {
    if (!this.configured) return { ok: false, error: 'Choose a backup folder in Settings first.' };
    if (this.running) return { ok: false, error: 'A backup is already running.' };
    this.running = true;
    this.book.emit('status');
    const name = this.folderName();
    const results = [];
    try {
      await this.book.saveDirty();
      for (const root of [this.settings.backupDir, this.settings.backupDir2].filter(Boolean)) {
        try {
          const r = await fsx.backupBook(this.book.dir, root, name);
          results.push({ root, ok: true, files: r.files, path: r.path });
          await this.prune(root).catch(() => {});
        } catch (e) {
          results.push({ root, ok: false, error: String(e) });
        }
      }
      const main = results[0];
      const ok = results.every((r) => r.ok);
      this.state = {
        at: new Date().toISOString(), ok, reason,
        error: ok ? '' : results.filter((r) => !r.ok).map((r) => `${r.root}: ${r.error}`).join('; '),
        path: main && main.path, files: main && main.files,
      };
      if (ok) this.book.changedSinceBackup = false;
      this.book.meta.lastBackup = this.state;
      // record the result in the book file (not counted as a change needing another backup)
      await this.book.saveMeta().catch(() => {});
      if (ok) this.book.changedSinceBackup = false;
      return this.state;
    } finally {
      this.running = false;
      this.book.emit('status');
    }
  }

  async list(root = this.settings.backupDir) {
    if (!root) return [];
    const items = await fsx.listDir(root).catch(() => []);
    return items
      .filter((e) => e.is_dir && e.name.startsWith('Scribiq backup ') && !e.name.endsWith('(in progress)'))
      .map((e) => ({ name: e.name, path: joinPath(root, e.name), when: parseStamp(e.name.slice('Scribiq backup '.length)) }))
      .filter((b) => b.when)
      .sort((a, b) => b.when - a.when);
  }

  async prune(root) {
    const all = await this.list(root);
    const cutoff = Date.now() - (this.settings.keepDays || 30) * 86400000;
    const old = all.slice(5).filter((b) => b.when.getTime() < cutoff);
    for (const b of old) await fsx.removeBackup(b.path).catch(() => {});
  }
}
