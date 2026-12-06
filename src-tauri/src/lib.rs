//! Scribiq's file layer. Everything that touches the disk goes through these commands.
//!
//! Safety rules:
//! - Every write goes to a temporary file first, is flushed to disk, then swapped in.
//!   A crash or power cut mid-save leaves the previous version intact.
//! - Backups are copied into a "... (in progress)" folder and only renamed to their
//!   final name once every file has been copied and checked.
//! - Deleting is only allowed for old backup folders and old snapshot files.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

fn err<E: std::fmt::Display>(context: &str, e: E) -> String {
    format!("{context}: {e}")
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| err("Could not create folder", e))?;
    }
    let file_name = path
        .file_name()
        .ok_or_else(|| "Invalid file name".to_string())?
        .to_string_lossy()
        .to_string();
    let tmp = path.with_file_name(format!("{file_name}.saving"));
    {
        let mut f = fs::File::create(&tmp).map_err(|e| err("Could not write file", e))?;
        f.write_all(bytes).map_err(|e| err("Could not write file", e))?;
        f.sync_all().map_err(|e| err("Could not flush file to disk", e))?;
    }
    // On Windows, rename replaces the existing file.
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        err("Could not finish saving", e)
    })?;
    Ok(())
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| err(&format!("Could not read {path}"), e))
}

#[tauri::command]
fn write_text(path: String, contents: String) -> Result<(), String> {
    atomic_write(Path::new(&path), contents.as_bytes())
}

#[tauri::command]
fn read_bytes_b64(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| err(&format!("Could not read {path}"), e))?;
    Ok(B64.encode(bytes))
}

#[tauri::command]
fn write_bytes_b64(path: String, data: String) -> Result<(), String> {
    let bytes = B64.decode(data).map_err(|e| err("Bad data", e))?;
    atomic_write(Path::new(&path), &bytes)
}

#[tauri::command]
fn exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
fn make_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| err("Could not create folder", e))
}

#[derive(Serialize)]
struct Entry {
    name: String,
    is_dir: bool,
    size: u64,
    modified: u64,
}

#[tauri::command]
fn list_dir(path: String) -> Result<Vec<Entry>, String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Ok(vec![]);
    }
    let mut out = vec![];
    for item in fs::read_dir(p).map_err(|e| err("Could not list folder", e))? {
        let item = item.map_err(|e| err("Could not list folder", e))?;
        let meta = match item.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        out.push(Entry {
            name: item.file_name().to_string_lossy().to_string(),
            is_dir: meta.is_dir(),
            size: meta.len(),
            modified,
        });
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

#[derive(Serialize)]
struct CopyResult {
    files: u64,
    bytes: u64,
    path: String,
}

fn copy_tree(src: &Path, dst: &Path, files: &mut u64, bytes: &mut u64) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| err("Could not create backup folder", e))?;
    for item in fs::read_dir(src).map_err(|e| err("Could not read book folder", e))? {
        let item = item.map_err(|e| err("Could not read book folder", e))?;
        let name = item.file_name();
        let name_s = name.to_string_lossy();
        if name_s.ends_with(".saving") {
            continue; // half-written temp file
        }
        let from = item.path();
        let to = dst.join(&name);
        let ft = item.file_type().map_err(|e| err("Could not read book folder", e))?;
        if ft.is_dir() {
            copy_tree(&from, &to, files, bytes)?;
        } else if ft.is_file() {
            let n = fs::copy(&from, &to).map_err(|e| err(&format!("Could not copy {name_s}"), e))?;
            let expected = item.metadata().map(|m| m.len()).unwrap_or(n);
            if n != expected {
                return Err(format!("Copy of {name_s} is incomplete"));
            }
            *files += 1;
            *bytes += n;
        }
    }
    Ok(())
}

/// Copies the whole book folder into `<backup_root>/<folder_name>`.
#[tauri::command]
fn backup_book(book_dir: String, backup_root: String, folder_name: String) -> Result<CopyResult, String> {
    let src = PathBuf::from(&book_dir);
    if !src.is_dir() {
        return Err("The book folder could not be found".into());
    }
    let root = PathBuf::from(&backup_root);
    fs::create_dir_all(&root).map_err(|e| err("Could not reach the backup folder", e))?;
    let final_dir = root.join(&folder_name);
    let partial = root.join(format!("{folder_name} (in progress)"));
    if partial.exists() {
        let _ = fs::remove_dir_all(&partial);
    }
    let mut files = 0;
    let mut bytes = 0;
    if let Err(e) = copy_tree(&src, &partial, &mut files, &mut bytes) {
        let _ = fs::remove_dir_all(&partial);
        return Err(e);
    }
    if final_dir.exists() {
        fs::remove_dir_all(&final_dir).map_err(|e| err("Could not replace older backup", e))?;
    }
    fs::rename(&partial, &final_dir).map_err(|e| err("Could not finish the backup", e))?;
    Ok(CopyResult { files, bytes, path: final_dir.to_string_lossy().to_string() })
}

/// Copies one backup folder's book back to a new folder (used by "Restore whole book").
#[tauri::command]
fn copy_folder(src: String, dst: String) -> Result<CopyResult, String> {
    let d = PathBuf::from(&dst);
    if d.exists() {
        return Err("That folder already exists".into());
    }
    let mut files = 0;
    let mut bytes = 0;
    copy_tree(Path::new(&src), &d, &mut files, &mut bytes)?;
    Ok(CopyResult { files, bytes, path: dst })
}

/// Deletes an old backup folder. Refuses anything that isn't a Scribiq backup.
#[tauri::command]
fn remove_backup(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    if !name.starts_with("Scribiq backup ") || !p.join("scribiq-book.json").exists() {
        return Err("Refused: not a Scribiq backup folder".into());
    }
    fs::remove_dir_all(&p).map_err(|e| err("Could not remove old backup", e))
}

/// Deletes an old snapshot file. Refuses anything outside a "snapshots" folder.
#[tauri::command]
fn remove_snapshot(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    let in_snapshots = p.components().any(|c| c.as_os_str() == "snapshots");
    let is_json = p.extension().map(|e| e == "json").unwrap_or(false);
    if !in_snapshots || !is_json {
        return Err("Refused: not a snapshot file".into());
    }
    fs::remove_file(&p).map_err(|e| err("Could not remove old snapshot", e))
}

/// Moves a file (used for Trash). Will not overwrite.
#[tauri::command]
fn move_file(src: String, dst: String) -> Result<(), String> {
    let d = PathBuf::from(&dst);
    if d.exists() {
        return Err("A file with that name already exists".into());
    }
    if let Some(parent) = d.parent() {
        fs::create_dir_all(parent).map_err(|e| err("Could not create folder", e))?;
    }
    fs::rename(&src, &d).map_err(|e| err("Could not move file", e))
}

/// Copies a file (e.g. a scan) into a folder of the book, never overwriting:
/// "scan.jpg" becomes "scan (2).jpg" if needed. Returns the file name used.
#[tauri::command]
fn copy_into(src: String, dir: String) -> Result<String, String> {
    let from = PathBuf::from(&src);
    if !from.is_file() {
        return Err("That file could not be found".into());
    }
    let folder = PathBuf::from(&dir);
    fs::create_dir_all(&folder).map_err(|e| err("Could not create folder", e))?;
    let name = from.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (name[..i].to_string(), name[i..].to_string()),
        _ => (name.clone(), String::new()),
    };
    let mut target = folder.join(&name);
    let mut n = 2;
    while target.exists() {
        target = folder.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    fs::copy(&from, &target).map_err(|e| err("Could not copy the file", e))?;
    Ok(target.file_name().unwrap().to_string_lossy().to_string())
}

/// Opens a file with its usual program (e.g. a PDF in the PDF reader).
#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let clean = path.replace('/', "\\");
        std::process::Command::new("explorer").raw_arg(format!("\"{}\"", clean)).spawn().map_err(|e| err("Could not open the file", e))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
    }
    Ok(())
}

/// Opens a folder in File Explorer, or selects a file in it.
#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // Explorer needs /select,"C:\path with spaces\file" written exactly like this;
        // the usual argument quoting ("/select,C:\...") sends it to Documents instead.
        let clean = path.replace('/', "\\");
        let p = Path::new(&clean);
        let mut cmd = std::process::Command::new("explorer");
        if p.is_file() {
            cmd.raw_arg(format!("/select,\"{}\"", clean));
        } else {
            cmd.raw_arg(format!("\"{}\"", clean));
        }
        cmd.spawn().map_err(|e| err("Could not open File Explorer", e))?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_text,
            write_text,
            read_bytes_b64,
            write_bytes_b64,
            exists,
            make_dir,
            list_dir,
            backup_book,
            copy_folder,
            remove_backup,
            remove_snapshot,
            move_file,
            reveal,
            copy_into,
            open_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running Scribiq");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("scribiq-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn safe_save_replaces_and_leaves_no_temp_file() {
        let d = tmp("save");
        let f = d.join("chapters").join("a.json");
        write_text(f.to_string_lossy().into(), "one".into()).unwrap();
        write_text(f.to_string_lossy().into(), "two".into()).unwrap();
        assert_eq!(read_text(f.to_string_lossy().into()).unwrap(), "two");
        assert!(!d.join("chapters").join("a.json.saving").exists());
    }

    #[test]
    fn backup_copies_everything_and_skips_temp_files() {
        let d = tmp("backup");
        let book = d.join("Book");
        fs::create_dir_all(book.join("chapters")).unwrap();
        fs::create_dir_all(book.join("snapshots").join("ch1")).unwrap();
        fs::write(book.join("scribiq-book.json"), "{}").unwrap();
        fs::write(book.join("chapters").join("ch1.json"), "text").unwrap();
        fs::write(book.join("chapters").join("ch1.json.saving"), "half").unwrap();
        fs::write(book.join("snapshots").join("ch1").join("v.json"), "old").unwrap();
        let root = d.join("QNAP");
        let r = backup_book(book.to_string_lossy().into(), root.to_string_lossy().into(), "Scribiq backup 2026-12-06 1700-00 Book".into()).unwrap();
        assert_eq!(r.files, 3);
        let out = root.join("Scribiq backup 2026-12-06 1700-00 Book");
        assert!(out.join("chapters").join("ch1.json").exists());
        assert!(!out.join("chapters").join("ch1.json.saving").exists());
        assert!(!root.join("Scribiq backup 2026-12-06 1700-00 Book (in progress)").exists());
        // pruning only removes real Scribiq backups
        assert!(remove_backup(book.to_string_lossy().into()).is_err());
        remove_backup(out.to_string_lossy().into()).unwrap();
        assert!(!out.exists());
    }

    #[test]
    fn snapshot_delete_is_restricted() {
        let d = tmp("snap");
        let ch = d.join("chapters").join("x.json");
        write_text(ch.to_string_lossy().into(), "keep".into()).unwrap();
        assert!(remove_snapshot(ch.to_string_lossy().into()).is_err());
        assert!(ch.exists());
        let s = d.join("snapshots").join("x").join("old.json");
        write_text(s.to_string_lossy().into(), "old".into()).unwrap();
        remove_snapshot(s.to_string_lossy().into()).unwrap();
        assert!(!s.exists());
    }

    #[test]
    fn copy_into_never_overwrites() {
        let d = tmp("copyinto");
        let f = d.join("scan.jpg");
        fs::write(&f, "x").unwrap();
        let dest = d.join("attachments").join("src1");
        assert_eq!(copy_into(f.to_string_lossy().into(), dest.to_string_lossy().into()).unwrap(), "scan.jpg");
        assert_eq!(copy_into(f.to_string_lossy().into(), dest.to_string_lossy().into()).unwrap(), "scan (2).jpg");
    }

    #[test]
    fn bytes_round_trip() {
        let d = tmp("bytes");
        let f = d.join("exports").join("b.docx");
        write_bytes_b64(f.to_string_lossy().into(), B64.encode([0u8, 1, 2, 250])).unwrap();
        assert_eq!(read_bytes_b64(f.to_string_lossy().into()).unwrap(), B64.encode([0u8, 1, 2, 250]));
    }
}
