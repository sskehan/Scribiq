// Bridge to the Windows program's file layer (src-tauri/src/lib.rs).
// When opened in an ordinary browser (for testing), an in-memory stand-in is used instead.

const TAURI = typeof window !== 'undefined' ? window.__TAURI__ : null;
export const inApp = !!TAURI;

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s);
}

function makeApp() {
  const inv = (cmd, args) => TAURI.core.invoke(cmd, args);
  return {
    readText: (path) => inv('read_text', { path }),
    writeText: (path, contents) => inv('write_text', { path, contents }),
    readBytes: async (path) => b64ToBytes(await inv('read_bytes_b64', { path })),
    writeBytes: (path, bytes) => inv('write_bytes_b64', { path, data: bytesToB64(bytes) }),
    exists: (path) => inv('exists', { path }),
    makeDir: (path) => inv('make_dir', { path }),
    listDir: (path) => inv('list_dir', { path }),
    backupBook: (bookDir, backupRoot, folderName) => inv('backup_book', { bookDir, backupRoot, folderName }),
    copyFolder: (src, dst) => inv('copy_folder', { src, dst }),
    removeBackup: (path) => inv('remove_backup', { path }),
    removeSnapshot: (path) => inv('remove_snapshot', { path }),
    moveFile: (src, dst) => inv('move_file', { src, dst }),
    reveal: (path) => inv('reveal', { path }),
    copyInto: (src, dir) => inv('copy_into', { src, dir }),
    openPath: (path) => inv('open_path', { path }),
    readB64: (path) => inv('read_bytes_b64', { path }),
    pickFolder: (title) => TAURI.dialog.open({ directory: true, multiple: false, title }),
    pickDocx: () => TAURI.dialog.open({ multiple: false, title: 'Choose your Word draft', filters: [{ name: 'Word document', extensions: ['docx'] }] }),
    pickFile: ({ title, filters }) => TAURI.dialog.open({ multiple: false, title, filters }),
    onClose: (handler) => TAURI.window.getCurrentWindow().onCloseRequested(handler),
  };
}

// ---- in-memory stand-in for browser testing ----
function makeMemory() {
  const files = new Map(); // path -> string | Uint8Array
  const dirs = new Set(['/']);
  const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const parentOf = (p) => norm(p).split('/').slice(0, -1).join('/') || '/';
  const mk = (p) => { let cur = norm(p); while (cur && cur !== '/') { dirs.add(cur); cur = parentOf(cur); } };
  const copyTree = (src, dst) => {
    src = norm(src); dst = norm(dst);
    let n = 0;
    for (const [k, v] of [...files]) if (k.startsWith(src + '/')) { files.set(dst + k.slice(src.length), v); mk(parentOf(dst + k.slice(src.length))); n++; }
    mk(dst);
    return n;
  };
  if (typeof window !== "undefined") window.__memfs = { files, dirs };
  return {
    readText: async (p) => { const v = files.get(norm(p)); if (v == null) throw new Error('Not found: ' + p); return v; },
    writeText: async (p, c) => { mk(parentOf(p)); files.set(norm(p), c); },
    readBytes: async (p) => { const v = files.get(norm(p)); if (v == null) throw new Error('Not found: ' + p); return v; },
    writeBytes: async (p, b) => { mk(parentOf(p)); files.set(norm(p), b); },
    exists: async (p) => files.has(norm(p)) || dirs.has(norm(p)),
    makeDir: async (p) => mk(p),
    listDir: async (p) => {
      p = norm(p);
      const out = new Map();
      for (const k of files.keys()) if (k.startsWith(p + '/')) { const rest = k.slice(p.length + 1); const name = rest.split('/')[0]; out.set(name, { name, is_dir: rest.includes('/'), size: 1, modified: Date.now() }); }
      for (const d of dirs) if (d.startsWith(p + '/')) { const rest = d.slice(p.length + 1); const name = rest.split('/')[0]; if (!out.has(name)) out.set(name, { name, is_dir: true, size: 0, modified: Date.now() }); }
      return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
    },
    backupBook: async (bookDir, root, name) => ({ files: copyTree(bookDir, norm(root) + '/' + name), bytes: 0, path: norm(root) + '/' + name }),
    copyFolder: async (src, dst) => ({ files: copyTree(src, dst), bytes: 0, path: dst }),
    removeBackup: async (p) => { p = norm(p); for (const k of [...files.keys()]) if (k.startsWith(p + '/')) files.delete(k); for (const d of [...dirs]) if (d === p || d.startsWith(p + '/')) dirs.delete(d); },
    removeSnapshot: async (p) => { files.delete(norm(p)); },
    moveFile: async (s, d) => { const v = files.get(norm(s)); files.delete(norm(s)); mk(parentOf(d)); files.set(norm(d), v); },
    reveal: async () => {},
    copyInto: async (src, dir) => { const name = src.split(/[\\/]/).pop(); mk(dir); files.set(norm(dir) + '/' + name, files.get(norm(src)) || new Uint8Array([1])); return name; },
    openPath: async () => {},
    readB64: async (p) => { const v = files.get(norm(p)); if (!v) throw new Error('Not found'); if (typeof v === 'string') return btoa(v); let s = ''; for (const b of v) s += String.fromCharCode(b); return btoa(s); },
    pickFolder: async (title) => window.prompt(title || 'Folder path', '/Users/Shaun/Documents'),
    pickDocx: async () => window.__testDocxPath || window.prompt('Path of .docx (test mode)'),
    pickFile: async () => window.__testPickPath || window.prompt('Path of file (test mode)'),
    onClose: async () => {},
  };
}

export const fsx = inApp ? makeApp() : makeMemory();
