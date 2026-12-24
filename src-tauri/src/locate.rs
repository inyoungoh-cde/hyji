//! Keeping papers attached to their PDFs when files or folders are renamed or
//! moved outside HYJI (3.6).
//!
//! A path is only where a file was last seen. What identifies it is
//!   1. the file system's own id (volume serial + file index): survives any
//!      rename or move of the file or of a folder above it on the same volume,
//!      and leads straight to the current path (`OpenFileById`);
//!   2. a content fingerprint (size + sampled SHA-256): survives moves across
//!      volumes and copies, but has to be searched for.
//! Policy (what is applied silently, what is asked) lives in lib/relocate.ts.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet, VecDeque};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf, Prefix};
use std::time::{Duration, Instant, UNIX_EPOCH};

const SAMPLE: u64 = 256 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    /// Hex strings: a 64-bit id does not fit a JS number.
    pub volume: String,
    pub file_id: String,
    pub size: u64,
    /// ms since epoch
    pub mtime: i64,
    /// Empty for folders.
    pub fingerprint: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckItem {
    pub key: String,
    pub path: String,
    #[serde(default)]
    pub is_dir: bool,
    pub identity: Option<Identity>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub key: String,
    /// ok      — where it was, unchanged
    /// changed — where it was; `identity` is new (first sight, or edited)
    /// moved   — found by id at `path`
    /// trashed — in the Recycle Bin
    /// offline — its drive / share is not connected
    /// missing — none of the above
    pub status: &'static str,
    pub path: String,
    pub identity: Option<Identity>,
    /// With `changed`: the path now holds a different file while the one we
    /// knew lives on here — either an editor's save-by-replace or two files
    /// that swapped names. The caller compares contents.
    pub original: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Want {
    pub key: String,
    pub path: String,
    pub size: Option<u64>,
    pub fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    pub key: String,
    pub path: String,
    /// Same bytes (fingerprint), as opposed to just the same file name.
    pub exact: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub matches: Vec<Match>,
    /// The time budget ran out before every folder was visited.
    pub truncated: bool,
}

// ── Windows file ids ──

#[cfg(windows)]
mod sys {
    use std::fs::{File, OpenOptions};
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::{AsRawHandle, FromRawHandle};
    use std::path::{Path, PathBuf};
    use windows_sys::Win32::Foundation::{HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::*;

    const SHARE_ALL: u32 = FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE;

    /// Attribute-only handle; works on folders and on files others have open.
    fn open(path: &Path) -> Option<File> {
        OpenOptions::new()
            .access_mode(FILE_READ_ATTRIBUTES)
            .share_mode(SHARE_ALL)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
            .open(path)
            .ok()
    }

    fn handle_ids(f: &File) -> Option<(u32, u64)> {
        let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
        let ok = unsafe { GetFileInformationByHandle(f.as_raw_handle() as HANDLE, &mut info) };
        (ok != 0).then(|| {
            (
                info.dwVolumeSerialNumber,
                (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow),
            )
        })
    }

    pub fn ids(path: &Path) -> Option<(u32, u64)> {
        handle_ids(&open(path)?)
    }

    fn wide(p: &Path) -> Vec<u16> {
        p.as_os_str().encode_wide().chain([0]).collect()
    }

    /// Local drives only: probing a dead network drive can block for ages.
    pub fn local_roots() -> Vec<PathBuf> {
        let mask = unsafe { GetLogicalDrives() };
        (0..26u8)
            .filter(|i| mask & (1 << i) != 0)
            .map(|i| PathBuf::from(format!("{}:\\", (b'A' + i) as char)))
            // 2 = DRIVE_REMOVABLE, 3 = DRIVE_FIXED
            .filter(|r| matches!(unsafe { GetDriveTypeW(wide(r).as_ptr()) }, 2 | 3))
            .collect()
    }

    /// NTFS/ReFS ids carry a sequence number and are not reused for another
    /// file; FAT/exFAT ids are directory slots and prove nothing by themselves.
    pub fn stable_ids(root: &Path) -> bool {
        let mut fs = [0u16; 32];
        let ok = unsafe {
            GetVolumeInformationW(
                wide(root).as_ptr(),
                std::ptr::null_mut(),
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                fs.as_mut_ptr(),
                fs.len() as u32,
            )
        };
        let name = String::from_utf16_lossy(&fs);
        ok != 0 && matches!(name.trim_end_matches('\0'), "NTFS" | "ReFS")
    }

    pub fn path_by_id(root: &Path, id: u64) -> Option<PathBuf> {
        let hint = open(root)?;
        let desc = FILE_ID_DESCRIPTOR {
            dwSize: std::mem::size_of::<FILE_ID_DESCRIPTOR>() as u32,
            Type: FileIdType,
            Anonymous: FILE_ID_DESCRIPTOR_0 { FileId: id as i64 },
        };
        let h = unsafe {
            OpenFileById(
                hint.as_raw_handle() as HANDLE,
                &desc,
                FILE_READ_ATTRIBUTES,
                SHARE_ALL,
                std::ptr::null(),
                FILE_FLAG_BACKUP_SEMANTICS,
            )
        };
        if h == INVALID_HANDLE_VALUE {
            return None;
        }
        let file = unsafe { File::from_raw_handle(h as _) };
        let mut buf = vec![0u16; 1024];
        loop {
            let n = unsafe {
                GetFinalPathNameByHandleW(
                    file.as_raw_handle() as HANDLE,
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    0,
                )
            } as usize;
            if n == 0 {
                return None;
            }
            if n < buf.len() {
                let s = std::ffi::OsString::from_wide(&buf[..n]);
                return Some(PathBuf::from(super::plain(&s.to_string_lossy())));
            }
            buf.resize(n + 1, 0);
        }
    }
}

#[cfg(not(windows))]
mod sys {
    use std::path::{Path, PathBuf};
    pub fn ids(_: &Path) -> Option<(u32, u64)> { None }
    pub fn local_roots() -> Vec<PathBuf> { Vec::new() }
    pub fn stable_ids(_: &Path) -> bool { false }
    pub fn path_by_id(_: &Path, _: u64) -> Option<PathBuf> { None }
}

/// `\\?\C:\x` → `C:\x`, `\\?\UNC\srv\share` → `\\srv\share`.
fn plain(p: &str) -> String {
    if let Some(rest) = p.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else {
        p.strip_prefix(r"\\?\").unwrap_or(p).to_string()
    }
}

fn root_of(path: &Path) -> Option<PathBuf> {
    match path.components().next()? {
        Component::Prefix(p) => {
            let mut root = PathBuf::from(p.as_os_str());
            root.push("\\");
            Some(root)
        }
        _ => None,
    }
}

fn is_trashed(path: &Path) -> bool {
    path.components()
        .any(|c| c.as_os_str().eq_ignore_ascii_case("$Recycle.Bin"))
}

fn is_pdf(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
}

// ── Identity ──

pub fn fingerprint(path: &Path) -> std::io::Result<String> {
    let mut f = std::fs::File::open(path)?;
    let size = f.metadata()?.len();
    let mut h = Sha256::new();
    if size <= SAMPLE * 3 {
        std::io::copy(&mut f, &mut h)?;
    } else {
        // Head (title page objects), middle, tail (xref, trailer, document
        // ID): enough to tell PDFs apart without reading a 260 MB volume.
        for at in [0, size / 2, size - SAMPLE] {
            f.seek(SeekFrom::Start(at))?;
            std::io::copy(&mut (&mut f).take(SAMPLE), &mut h)?;
        }
    }
    let hex: String = h.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect();
    Ok(format!("1:{size}:{hex}"))
}

/// `known` is reused when id, size and mtime all still agree (no re-hash).
fn identify(path: &Path, is_dir: bool, known: Option<&Identity>) -> Option<Identity> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.is_dir() != is_dir {
        return None;
    }
    let (vol, id) = sys::ids(path).unwrap_or((0, 0));
    let mut out = Identity {
        volume: format!("{vol:x}"),
        file_id: format!("{id:x}"),
        size: if is_dir { 0 } else { meta.len() },
        mtime: if is_dir {
            0
        } else {
            meta.modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as i64)
        },
        fingerprint: String::new(),
    };
    if !is_dir {
        out.fingerprint = match known {
            Some(k)
                if (&k.volume, &k.file_id, k.size, k.mtime)
                    == (&out.volume, &out.file_id, out.size, out.mtime)
                    && !k.fingerprint.is_empty() =>
            {
                k.fingerprint.clone()
            }
            _ => fingerprint(path).ok()?,
        };
    }
    Some(out)
}

struct Volumes {
    /// Local drives by serial, so a USB disk that came back under another
    /// letter is still recognised.
    by_serial: Vec<(u32, PathBuf)>,
    online: HashMap<PathBuf, bool>,
}

impl Volumes {
    fn new() -> Self {
        let by_serial = sys::local_roots()
            .into_iter()
            .filter_map(|r| sys::ids(&r).map(|(v, _)| (v, r)))
            .collect();
        Self { by_serial, online: HashMap::new() }
    }

    /// Asked once per drive/share: every lookup on a dead share can time out.
    fn is_online(&mut self, path: &Path) -> bool {
        let Some(root) = root_of(path) else { return true };
        *self.online.entry(root).or_insert_with_key(|r| r.exists())
    }

    fn follow(&self, known: &Identity, is_dir: bool) -> Option<PathBuf> {
        let vol = u32::from_str_radix(&known.volume, 16).ok()?;
        let id = u64::from_str_radix(&known.file_id, 16).ok()?;
        if id == 0 {
            return None;
        }
        self.by_serial.iter().filter(|(v, _)| *v == vol).find_map(|(_, root)| {
            let p = sys::path_by_id(root, id)?;
            if p.is_dir() != is_dir {
                return None;
            }
            let trusted = sys::stable_ids(root)
                || (!is_dir && fingerprint(&p).is_ok_and(|f| f == known.fingerprint));
            trusted.then_some(p)
        })
    }
}

pub fn check(items: &[CheckItem]) -> Vec<CheckResult> {
    let mut vols = Volumes::new();
    items
        .iter()
        .map(|item| {
            let path = Path::new(&item.path);
            let known = item.identity.as_ref();
            let result = |status, path: String, identity, original| CheckResult {
                key: item.key.clone(),
                status,
                path,
                identity,
                original,
            };
            let same = |status| result(status, item.path.clone(), None, None);

            let online = vols.is_online(path);
            if online {
                if let Some(now) = identify(path, item.is_dir, known) {
                    if known == Some(&now) {
                        return same("ok");
                    }
                    let original = known
                        .filter(|k| {
                            !item.is_dir
                                && (&k.volume, &k.file_id) != (&now.volume, &now.file_id)
                                && k.fingerprint != now.fingerprint
                        })
                        .and_then(|k| vols.follow(k, false))
                        .filter(|p| is_pdf(p) && !is_trashed(p))
                        .map(|p| p.to_string_lossy().into_owned());
                    return result("changed", item.path.clone(), Some(now), original);
                }
                // Exists but unreadable (locked, no permission) is not "gone".
                if path.exists() {
                    return same("ok");
                }
            }
            match known.and_then(|k| vols.follow(k, item.is_dir)) {
                Some(p) if is_trashed(&p) => same("trashed"),
                Some(p) if item.is_dir || is_pdf(&p) => {
                    let id = identify(&p, item.is_dir, known);
                    result("moved", p.to_string_lossy().into_owned(), id, None)
                }
                _ if !online => same("offline"),
                _ => same("missing"),
            }
        })
        .collect()
}

// ── Search ──

/// Where to look when the caller names no folder: the closest folder above
/// the old location that still exists. Never a whole system drive or user
/// profile — there, only the folders people keep documents in.
fn default_roots(wants: &[Want]) -> Vec<PathBuf> {
    let home = std::env::var_os("USERPROFILE").map(PathBuf::from);
    let system = std::env::var_os("SystemDrive")
        .map(|d| PathBuf::from(format!("{}\\", d.to_string_lossy())));
    let mut roots = Vec::new();
    for w in wants {
        let path = Path::new(&w.path);
        // Shares are searched only when the user points at them.
        let local = matches!(path.components().next(),
            Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)));
        let Some(dir) = path.ancestors().skip(1).find(|a| local && a.is_dir()) else { continue };
        let broad = home.as_deref().is_some_and(|h| h.starts_with(dir))
            || system.as_deref() == Some(dir);
        if broad {
            if let Some(h) = &home {
                roots.extend(["Downloads", "Documents", "Desktop"].map(|d| h.join(d)));
            }
        } else {
            roots.push(dir.to_path_buf());
        }
    }
    roots
}

fn skip_dir(name: &str) -> bool {
    name.starts_with('$')
        || ["node_modules", ".git", "AppData", "Windows", "System Volume Information"]
            .iter()
            .any(|s| name.eq_ignore_ascii_case(s))
}

#[cfg(windows)]
fn cloud_only(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    // RECALL_ON_DATA_ACCESS | OFFLINE: reading would download the file.
    meta.file_attributes() & (0x0040_0000 | 0x1000) != 0
}
#[cfg(not(windows))]
fn cloud_only(_: &std::fs::Metadata) -> bool { false }

pub fn search(roots: &[PathBuf], wants: &[Want], budget: Duration) -> SearchResult {
    let started = Instant::now();
    let mut by_name: HashMap<String, Vec<&Want>> = HashMap::new();
    let mut by_size: HashMap<u64, Vec<&Want>> = HashMap::new();
    for w in wants {
        if let Some(n) = Path::new(&w.path).file_name() {
            by_name.entry(n.to_string_lossy().to_lowercase()).or_default().push(w);
        }
        if let (Some(size), Some(_)) = (w.size, &w.fingerprint) {
            by_size.entry(size).or_default().push(w);
        }
    }

    let mut queue: VecDeque<PathBuf> = roots.iter().cloned().collect();
    let mut seen = HashSet::new();
    let mut matches = Vec::new();
    while let Some(dir) = queue.pop_front() {
        if started.elapsed() > budget {
            return SearchResult { matches, truncated: true };
        }
        if !seen.insert(dir.to_string_lossy().to_lowercase()) {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for e in entries.flatten() {
            // Junctions and symlinks count as symlink: not followed, no loops.
            let Ok(kind) = e.file_type() else { continue };
            let name = e.file_name().to_string_lossy().into_owned();
            if kind.is_dir() {
                if !skip_dir(&name) {
                    queue.push_back(e.path());
                }
                continue;
            }
            let path = e.path();
            if !kind.is_file() || !is_pdf(&path) {
                continue;
            }
            let Ok(meta) = e.metadata() else { continue };
            let mut exact = HashSet::new();
            if let Some(ws) = by_size.get(&meta.len()).filter(|_| !cloud_only(&meta)) {
                if let Ok(fp) = fingerprint(&path) {
                    exact.extend(
                        ws.iter()
                            .filter(|w| w.fingerprint.as_deref() == Some(&fp))
                            .map(|w| w.key.as_str()),
                    );
                }
            }
            let named = by_name.get(&name.to_lowercase()).into_iter().flatten();
            let keys: HashSet<&str> =
                exact.iter().copied().chain(named.map(|w| w.key.as_str())).collect();
            for key in keys {
                matches.push(Match {
                    key: key.to_string(),
                    path: path.to_string_lossy().into_owned(),
                    exact: exact.contains(key),
                });
            }
        }
    }
    SearchResult { matches, truncated: false }
}

// ── Commands ──

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn check_files(items: Vec<CheckItem>) -> Result<Vec<CheckResult>, String> {
    blocking(move || check(&items)).await
}

/// `roots` empty = search around the old locations.
#[tauri::command]
pub async fn search_files(roots: Vec<String>, wants: Vec<Want>) -> Result<SearchResult, String> {
    blocking(move || {
        let roots = if roots.is_empty() {
            default_roots(&wants)
        } else {
            roots.into_iter().map(PathBuf::from).collect()
        };
        search(&roots, &wants, Duration::from_secs(20))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    struct Tmp(PathBuf);
    impl Tmp {
        fn new(name: &str) -> Self {
            let d = std::env::temp_dir().join(format!("hyji-locate-{}-{name}", std::process::id()));
            let _ = fs::remove_dir_all(&d);
            fs::create_dir_all(&d).unwrap();
            // Final paths come back in long form; %TEMP% may be 8.3.
            Tmp(PathBuf::from(plain(&fs::canonicalize(&d).unwrap().to_string_lossy())))
        }
        fn file(&self, rel: &str, body: &str) -> PathBuf {
            let p = self.0.join(rel);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(&p, body).unwrap();
            p
        }
    }
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn item(p: &Path, is_dir: bool, identity: Option<Identity>) -> CheckItem {
        CheckItem { key: "k".into(), path: p.to_string_lossy().into(), is_dir, identity }
    }
    fn one(p: &Path, id: &Identity) -> CheckResult {
        check(&[item(p, false, Some(id.clone()))]).remove(0)
    }
    fn first(p: &Path) -> Identity {
        let r = check(&[item(p, false, None)]).remove(0);
        assert_eq!(r.status, "changed");
        r.identity.unwrap()
    }
    fn assert_moved(old: &Path, id: &Identity, new: &Path) {
        let r = one(old, id);
        assert_eq!((r.status, Path::new(&r.path)), ("moved", new));
        assert_eq!(r.identity.unwrap().fingerprint, fingerprint(new).unwrap());
    }

    #[test]
    fn follows_every_kind_of_rename_and_move() {
        let t = Tmp::new("moves");
        let old = t.file("논문/round1/a.pdf", "alpha");
        let id = first(&old);
        assert_eq!(one(&old, &id).status, "ok");

        // file renamed
        let p = t.0.join("논문/round1/새 이름.pdf");
        fs::rename(&old, &p).unwrap();
        assert_moved(&old, &id, &p);
        // file moved to another folder
        fs::create_dir_all(t.0.join("other")).unwrap();
        let q = t.0.join("other/b.pdf");
        fs::rename(&p, &q).unwrap();
        assert_moved(&old, &id, &q);
        // containing folder renamed
        fs::rename(t.0.join("other"), t.0.join("+other")).unwrap();
        assert_moved(&old, &id, &t.0.join("+other/b.pdf"));
        // folder moved into another one and renamed, and the file edited
        fs::create_dir_all(t.0.join("deep/er")).unwrap();
        fs::rename(t.0.join("+other"), t.0.join("deep/er/x")).unwrap();
        fs::write(t.0.join("deep/er/x/b.pdf"), "alpha, annotated").unwrap();
        assert_moved(&old, &id, &t.0.join("deep/er/x/b.pdf"));
        // deleted for good
        fs::remove_file(t.0.join("deep/er/x/b.pdf")).unwrap();
        assert_eq!(one(&old, &id).status, "missing");
    }

    #[test]
    fn follows_folders() {
        let t = Tmp::new("dirs");
        let d = t.0.join("lib");
        fs::create_dir(&d).unwrap();
        let id = check(&[item(&d, true, None)]).remove(0).identity;
        fs::rename(&d, t.0.join("library")).unwrap();
        let r = check(&[item(&d, true, id)]).remove(0);
        assert_eq!((r.status, Path::new(&r.path)), ("moved", t.0.join("library").as_path()));
    }

    #[test]
    fn reports_edits_and_swaps() {
        let t = Tmp::new("swap");
        let a = t.file("a.pdf", "alpha");
        let id = first(&a);
        // edited in place
        fs::write(&a, "alpha 2").unwrap();
        let r = one(&a, &id);
        assert_eq!((r.status, r.original), ("changed", None));
        // another file took the name; ours lives on elsewhere
        fs::rename(&a, t.0.join("c.pdf")).unwrap();
        t.file("a.pdf", "beta");
        let r = one(&a, &id);
        assert_eq!(r.status, "changed");
        assert_eq!(r.original.as_deref().map(Path::new), Some(t.0.join("c.pdf").as_path()));
    }

    #[test]
    fn unplugged_drive_is_offline() {
        let used = sys::local_roots();
        let free = ('A'..='Z').rev().map(|c| PathBuf::from(format!("{c}:\\")))
            .find(|r| !used.contains(r) && !r.exists()).unwrap();
        assert_eq!(check(&[item(&free.join("x.pdf"), false, None)])[0].status, "offline");
    }

    #[test]
    fn searches_by_content_and_name() {
        let t = Tmp::new("search");
        let big = "x".repeat(900 * 1024);
        t.file("new/renamed.pdf", &big);
        t.file("new/deep/Same Name.PDF", "other content");
        t.file("node_modules/same name.pdf", "ignored");
        let old = t.0.join("gone/same name.pdf");
        let want = Want {
            key: "k".into(),
            path: old.to_string_lossy().into(),
            size: Some(big.len() as u64),
            fingerprint: Some(fingerprint(&t.0.join("new/renamed.pdf")).unwrap()),
        };
        let r = search(&default_roots(&[want.clone()]), &[want], Duration::from_secs(10));
        let mut got: Vec<_> = r.matches.iter()
            .map(|m| (Path::new(&m.path).strip_prefix(&t.0).unwrap().to_string_lossy().into_owned(), m.exact))
            .collect();
        got.sort();
        assert_eq!(got, [("new\\deep\\Same Name.PDF".to_string(), false), ("new\\renamed.pdf".to_string(), true)]);
    }
}
