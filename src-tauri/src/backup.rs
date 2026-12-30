use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use chrono::Local;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupConfig {
    pub backup_enabled: bool,
    pub backup_folder: String,
    pub backup_interval_minutes: u64,
    pub backup_only_on_change: bool,
    pub backup_keep_count: u32,
}

impl Default for BackupConfig {
    fn default() -> Self {
        Self {
            backup_enabled: false,
            backup_folder: String::new(),
            backup_interval_minutes: 10,
            backup_only_on_change: true,
            backup_keep_count: 10,
        }
    }
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct BackupStatus {
    pub last_backup: Option<String>,
    pub last_backup_size: Option<u64>,
}

pub struct BackupState {
    pub config: Mutex<BackupConfig>,
    pub status: Mutex<BackupStatus>,
    pub dirty: AtomicBool,
}

impl BackupState {
    pub fn new(config: BackupConfig) -> Self {
        Self {
            config: Mutex::new(config),
            status: Mutex::new(BackupStatus::default()),
            dirty: AtomicBool::new(false),
        }
    }
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Resolve app data dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Create app data dir: {e}"))?;
    Ok(dir.join("hyji_config.json"))
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Resolve app data dir: {e}"))?;
    Ok(dir.join("hyji.db"))
}

pub fn load_config(app: &AppHandle) -> BackupConfig {
    match config_path(app).and_then(|p| {
        if p.exists() {
            fs::read_to_string(&p).map_err(|e| e.to_string())
        } else {
            Err("config missing".into())
        }
    }) {
        Ok(text) => serde_json::from_str::<BackupConfig>(&text).unwrap_or_default(),
        Err(_) => BackupConfig::default(),
    }
}

pub fn save_config(app: &AppHandle, cfg: &BackupConfig) -> Result<(), String> {
    let path = config_path(app)?;
    let text = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(())
}

fn same_file(a: &Path, b: &Path) -> bool {
    matches!((fs::canonicalize(a), fs::canonicalize(b)), (Ok(a), Ok(b)) if a == b)
}

fn sibling(path: &Path, suffix: &str) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(suffix);
    PathBuf::from(s)
}

/// Writes the whole database as one self-contained file. The library runs in
/// WAL mode: recent changes sit in `hyji.db-wal`, so copying `hyji.db` alone
/// (as HYJI did before 3.7) could miss them. `dest` only appears once complete.
fn snapshot(src: &Connection, dest: &Path) -> Result<(), String> {
    let tmp = sibling(dest, ".tmp");
    let _ = fs::remove_file(&tmp);
    src.busy_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())?;
    let target = tmp.to_str().ok_or("The path is not valid Unicode.")?;
    let written = src
        .execute("VACUUM INTO ?1", [target])
        .map_err(|e| e.to_string())
        .and_then(|_| fs::rename(&tmp, dest).map_err(|e| e.to_string()));
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written
}

fn open_existing(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(|e| e.to_string())
}

/// Opens a backup without touching it or leaving files next to it.
fn open_backup(path: &Path) -> Result<Connection, String> {
    let wal = sibling(path, "-wal");
    if fs::metadata(&wal).map(|m| m.len() > 0).unwrap_or(false) {
        return open_existing(path); // a raw copy of the data folder, WAL included
    }
    let mut uri = String::from("file:");
    let text = path.to_str().ok_or("The path is not valid Unicode.")?.replace('\\', "/");
    if !text.starts_with('/') {
        uri.push('/');
    } else if text.starts_with("//") {
        uri.push_str("//"); // network share: file:////server/share
    }
    for c in text.chars() {
        match c {
            '%' => uri.push_str("%25"),
            '?' => uri.push_str("%3f"),
            '#' => uri.push_str("%23"),
            c => uri.push(c),
        }
    }
    uri.push_str("?immutable=1");
    Connection::open_with_flags(
        uri,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_URI | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| e.to_string())
}

/// Number of papers, or why the file cannot be a HYJI library.
fn check_library(db: &Connection) -> Result<u32, String> {
    let state: String = db
        .query_row("PRAGMA quick_check(1)", [], |r| r.get(0))
        .map_err(|_| "it is not a SQLite database.".to_string())?;
    if state != "ok" {
        return Err(format!("the database is damaged ({state})."));
    }
    let tables: u32 = db
        .query_row(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('papers', 'projects', 'annotations')",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if tables != 3 {
        return Err("it is not a HYJI database.".into());
    }
    db.query_row("SELECT count(*) FROM papers", [], |r| r.get(0))
        .map_err(|e| e.to_string())
}

/// Replaces `live` with `backup`. Nothing is touched until the backup has been
/// checked and written out next to the live file.
fn restore_into(live: &Path, backup: &Path) -> Result<(), String> {
    let incoming = sibling(live, ".incoming");
    {
        let src = open_backup(backup)?;
        check_library(&src)?;
        snapshot(&src, &incoming)?;
    }
    let result = (|| {
        if live.exists() {
            let keep = live.with_file_name("hyji-before-restore.db");
            let db = open_existing(live)?;
            // A damaged library must still be replaceable: keep its raw file.
            if snapshot(&db, &keep).is_err() {
                fs::copy(live, &keep).map_err(|e| e.to_string())?;
            }
            // Fold the WAL in, so the old library stays whole if a step below fails.
            let _ = db.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
        }
        // A leftover WAL would be replayed onto the restored file.
        for suffix in ["-wal", "-shm"] {
            let side = sibling(live, suffix);
            if side.exists() {
                fs::remove_file(&side).map_err(|e| format!("The database is still in use: {e}"))?;
            }
        }
        fs::rename(&incoming, live).map_err(|e| e.to_string())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&incoming);
    }
    result
}

fn rotate_backups(folder: &Path, keep: u32) {
    let entries = match fs::read_dir(folder) {
        Ok(e) => e,
        Err(_) => return,
    };
    let mut backups: Vec<(PathBuf, std::time::SystemTime)> = entries
        .filter_map(|e| e.ok())
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .starts_with("hyji_backup_")
        })
        .filter(|e| {
            e.file_name()
                .to_string_lossy()
                .ends_with(".db")
        })
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            let t = m.modified().ok()?;
            Some((e.path(), t))
        })
        .collect();
    backups.sort_by(|a, b| b.1.cmp(&a.1)); // newest first
    for (path, _) in backups.into_iter().skip(keep as usize) {
        let _ = fs::remove_file(path);
    }
}

pub fn perform_backup(app: &AppHandle) -> Result<(String, u64), String> {
    let cfg: BackupConfig = app
        .state::<BackupState>()
        .config
        .lock()
        .map_err(|e| format!("config lock: {e}"))?
        .clone();

    if cfg.backup_folder.trim().is_empty() {
        return Err("Backup folder is not set.".into());
    }

    let folder = PathBuf::from(&cfg.backup_folder);
    fs::create_dir_all(&folder).map_err(|e| format!("Create backup folder: {e}"))?;

    let src = db_path(app)?;
    if !src.exists() {
        return Err("Database file not found.".into());
    }

    let stamp = Local::now().format("%Y-%m-%d_%H%M%S").to_string();
    let dest = folder.join(format!("hyji_backup_{stamp}.db"));
    // Cleared first: a change made while the snapshot is written counts for the next one.
    let state = app.state::<BackupState>();
    state.dirty.store(false, Ordering::Relaxed);
    if let Err(e) = open_existing(&src).and_then(|db| snapshot(&db, &dest)) {
        state.dirty.store(true, Ordering::Relaxed);
        return Err(format!("Copy db: {e}"));
    }
    let size = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);

    rotate_backups(&folder, cfg.backup_keep_count.max(1));

    let iso = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
    {
        if let Ok(mut s) = state.status.lock() {
            s.last_backup = Some(iso.clone());
            s.last_backup_size = Some(size);
        }
    }

    Ok((iso, size))
}

/// Final safety net: if auto-backup is enabled and the DB changed since the
/// last backup, take one more backup as the app exits (the 60s loop may not
/// have fired yet).
pub fn backup_on_exit(app: &AppHandle) {
    let state = app.state::<BackupState>();
    let cfg: BackupConfig = match state.config.lock() {
        Ok(g) => g.clone(),
        Err(_) => return,
    };
    if !cfg.backup_enabled || cfg.backup_folder.trim().is_empty() {
        return;
    }
    if !state.dirty.load(Ordering::Relaxed) {
        return;
    }
    if let Err(e) = perform_backup(app) {
        eprintln!("[hyji backup on exit] {e}");
    }
}

pub fn spawn_backup_loop(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last_run = std::time::Instant::now()
            .checked_sub(Duration::from_secs(60 * 60 * 24))
            .unwrap_or_else(std::time::Instant::now);
        loop {
            std::thread::sleep(Duration::from_secs(60));

            let cfg: BackupConfig = match app.state::<BackupState>().config.lock() {
                Ok(g) => g.clone(),
                Err(_) => continue,
            };

            if !cfg.backup_enabled || cfg.backup_folder.trim().is_empty() {
                continue;
            }

            let interval = Duration::from_secs(cfg.backup_interval_minutes.max(1) * 60);
            if last_run.elapsed() < interval {
                continue;
            }

            let dirty = app.state::<BackupState>().dirty.load(Ordering::Relaxed);
            if cfg.backup_only_on_change && !dirty {
                continue;
            }

            match perform_backup(&app) {
                Ok(_) => {
                    last_run = std::time::Instant::now();
                }
                Err(e) => eprintln!("[hyji backup] {e}"),
            }
        }
    });
}

// ── Commands ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn get_backup_config(state: State<'_, BackupState>) -> BackupConfig {
    state.config.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn set_backup_config(
    app: AppHandle,
    state: State<'_, BackupState>,
    config: BackupConfig,
) -> Result<(), String> {
    if let Ok(mut g) = state.config.lock() {
        *g = config.clone();
    }
    save_config(&app, &config)
}

#[tauri::command]
pub fn get_backup_status(state: State<'_, BackupState>) -> BackupStatus {
    state.status.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn mark_db_dirty(state: State<'_, BackupState>) {
    state.dirty.store(true, Ordering::Relaxed);
}

#[tauri::command(async)]
pub fn backup_database_to(app: AppHandle, path: String) -> Result<(), String> {
    let (src, dest) = (db_path(&app)?, PathBuf::from(path));
    if same_file(&src, &dest) {
        return Err("Choose another file than HYJI's own database.".into());
    }
    snapshot(&open_existing(&src)?, &dest)
}

#[tauri::command(async)]
pub fn inspect_backup(path: String) -> Result<u32, String> {
    check_library(&open_backup(Path::new(&path))?)
}

#[tauri::command(async)]
pub fn restore_database(app: AppHandle, path: String) -> Result<(), String> {
    let (live, backup) = (db_path(&app)?, PathBuf::from(path));
    if same_file(&live, &backup) {
        return Err("This is HYJI's own database.".into());
    }
    restore_into(&live, &backup)
}

#[tauri::command(async)]
pub fn trigger_manual_backup(app: AppHandle) -> Result<BackupStatus, String> {
    let (when, size) = perform_backup(&app)?;
    Ok(BackupStatus {
        last_backup: Some(when),
        last_backup_size: Some(size),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("hyji-backup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    /// WAL-mode library whose rows are still in the -wal file.
    fn library(path: &Path, papers: u32) -> Connection {
        let db = Connection::open(path).unwrap();
        db.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
             CREATE TABLE projects(id TEXT); CREATE TABLE annotations(id TEXT); CREATE TABLE papers(id TEXT);
             CREATE VIRTUAL TABLE pdf_fts USING fts5(body, tokenize='trigram');",
        )
        .unwrap();
        for i in 0..papers {
            db.execute("INSERT INTO papers VALUES (?1)", [i.to_string()]).unwrap();
        }
        db
    }

    fn count(path: &Path) -> u32 {
        check_library(&open_backup(path).unwrap()).unwrap()
    }

    #[test]
    fn snapshot_includes_changes_still_in_the_wal() {
        let d = dir("wal");
        let live = library(&d.join("hyji.db"), 7);
        let out = d.join("백업 #1 100%.db");
        snapshot(&open_existing(&d.join("hyji.db")).unwrap(), &out).unwrap();
        assert_eq!(count(&out), 7);
        // What the pre-3.7 backup did: the main file alone has none of it.
        fs::copy(d.join("hyji.db"), d.join("raw.db")).unwrap();
        assert!(check_library(&open_backup(&d.join("raw.db")).unwrap()).is_err());
        drop(live);
    }

    #[test]
    fn restore_replaces_the_library_and_keeps_the_old_one() {
        let d = dir("restore");
        drop(library(&d.join("other.db"), 3));
        let live = d.join("hyji.db");
        drop(library(&live, 5));
        // A crash leaves a WAL behind; it must not leak into the restored file.
        fs::write(d.join("hyji.db-wal"), b"stale").unwrap();
        restore_into(&live, &d.join("other.db")).unwrap();
        assert_eq!(count(&live), 3);
        assert_eq!(count(&d.join("hyji-before-restore.db")), 5);
        assert!(!d.join("hyji.db-wal").exists());
    }

    #[test]
    fn a_wrong_file_changes_nothing() {
        let d = dir("wrong");
        let live = d.join("hyji.db");
        drop(library(&live, 2));
        fs::write(d.join("notes.db"), b"this is not a database at all, just text").unwrap();
        drop(Connection::open(d.join("foreign.db")).unwrap().execute_batch("CREATE TABLE t(a)"));
        assert!(restore_into(&live, &d.join("notes.db")).is_err());
        assert!(restore_into(&live, &d.join("foreign.db")).is_err());
        assert_eq!(count(&live), 2);
        assert!(!d.join("hyji-before-restore.db").exists());
    }
}
