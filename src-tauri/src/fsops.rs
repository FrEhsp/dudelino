//! File operations on the SD card and on picked folders.
//!
//! All paths are absolute and checked against the allow-list in `access.rs`.
//! Listings keep the order the OS returns: on FAT that is the on-disk
//! directory order, which is what the DFPlayer plays, so it is diagnostic
//! information and must not be sorted here.

use crate::access::Access;
use crate::error::{blocking, CmdError, CmdResult};
use crate::util::{body_bytes, header, header_u64, CancelFlags};
use crate::SharedState;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::{Request, Response};
use tauri::{AppHandle, Emitter, State};

pub const EVENT_COPY_PROGRESS: &str = "copy-progress";
/// Upper bound for one read call; the bridge reads big files in chunks.
const MAX_READ: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryDto {
    pub name: String,
    pub kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified: Option<u64>,
    /// Set (true) only for write-protected entries: the FAT read-only attribute.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read_only: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatDto {
    pub kind: &'static str,
    pub size: u64,
    pub modified: Option<u64>,
    pub read_only: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CopyProgress<'a> {
    copy_id: &'a str,
    copied: u64,
    total: u64,
}

/// Suffix of the file a replacement is written to before it takes the old
/// file's place. The app's health check treats leftovers as junk.
pub const PARTIAL_SUFFIX: &str = ".tonuino-tmp";

/// "<name>.tonuino-tmp" next to `path`.
fn partial_path(path: &Path) -> PathBuf {
    let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(PARTIAL_SUFFIX);
    path.with_file_name(name)
}

/// Suffix of the empty marker next to a new file while it is written in
/// place. Left behind (card pulled), it tells the app's scan that the file
/// is cut off (src/core/tonuino/sd.ts OPEN_SUFFIX).
pub const OPEN_SUFFIX: &str = ".tonuino-open";

/// "<name>.tonuino-open" next to `path`.
fn open_marker(path: &Path) -> PathBuf {
    let mut name = path.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(OPEN_SUFFIX);
    path.with_file_name(name)
}

/// Brings the entries of `dir` (new, renamed and removed files) to the device. Flushing a file
/// does not: without this a card pulled right after "done" may still show the old names.
/// Windows writes the entries of a removable FAT drive at once and flushes no folders.
pub fn sync_dir(dir: &Path) -> CmdResult<()> {
    #[cfg(unix)]
    {
        let synced = File::open(dir).and_then(|d| match d.sync_all() {
            // macOS: not every filesystem knows F_FULLFSYNC, which sync_all asks for.
            #[cfg(target_os = "macos")]
            Err(_) => {
                use std::os::unix::io::AsRawFd;
                // SAFETY: plain syscall on a valid descriptor.
                if unsafe { libc::fsync(d.as_raw_fd()) } == 0 { Ok(()) } else { Err(std::io::Error::last_os_error()) }
            }
            r => r,
        });
        match synced {
            // Folders that cannot be read or flushed at all (some FUSE and network drives): nothing to do about it.
            Err(e) if matches!(e.raw_os_error(), Some(libc::EINVAL | libc::ENOTSUP | libc::ENOSYS | libc::EACCES | libc::EPERM | libc::EBADF)) => Ok(()),
            r => r.map_err(|e| CmdError::io(&e, dir.display())),
        }
    }
    #[cfg(not(unix))]
    {
        let _ = dir;
        Ok(())
    }
}

/// `sync_dir` of the folder `path` lies in.
fn sync_parent(path: &Path) -> CmdResult<()> {
    path.parent().map_or(Ok(()), sync_dir)
}

/// A file being written. A new file is written in place, so it keeps its spot
/// in the FAT directory order; an empty marker made right after it (so it
/// comes later in the order) says it is not complete yet. An existing file is
/// never truncated: the new content goes to a partial file next to it and
/// replaces it only once it is complete and flushed. A failed write (full
/// card, card pulled) therefore never costs the old content, e.g. the catalog
/// or all covers, and never leaves a cut-off file that looks complete.
pub struct Upload {
    file: File,
    target: PathBuf,
    partial: Option<PathBuf>,
    marker: Option<PathBuf>,
}

impl Upload {
    pub fn create(target: &Path) -> CmdResult<Upload> {
        let partial = target.is_file().then(|| partial_path(target));
        let path = partial.as_deref().unwrap_or(target);
        let file = File::create(path).map_err(|e| CmdError::io(&e, path.display()))?;
        // Best effort: without a marker the write still works, it is only not flagged when cut off.
        let marker = partial.is_none().then(|| open_marker(target)).filter(|m| File::create(m).is_ok());
        Ok(Upload { file, target: target.to_path_buf(), partial, marker })
    }

    fn written(&self) -> &Path {
        self.partial.as_deref().unwrap_or(&self.target)
    }

    pub fn write_all(&mut self, data: &[u8]) -> CmdResult<()> {
        self.file.write_all(data).map_err(|e| CmdError::io(&e, self.written().display()))
    }

    pub fn write_at(&mut self, offset: u64, data: &[u8]) -> CmdResult<()> {
        self.file.seek(SeekFrom::Start(offset)).map_err(|e| CmdError::io(&e, self.written().display()))?;
        self.write_all(data)
    }

    /// Flushes the data to the device, then puts a replacement in place.
    /// On failure nothing half written stays behind, and the old file is kept.
    pub fn finish(self) -> CmdResult<()> {
        let Upload { file, target, partial, marker } = self;
        let written = partial.clone().unwrap_or_else(|| target.clone());
        let synced = flush(&file);
        drop(file);
        let result = synced.map_err(|e| CmdError::io(&e, written.display())).and_then(|()| match &partial {
            Some(p) => patient_rename(p, &target).map_err(|e| CmdError::io(&e, target.display())),
            None => Ok(()),
        });
        if result.is_err() {
            let _ = fs::remove_file(&written);
        }
        // Complete or gone: no marker either way. A file written anew also drops one an earlier, cut-off write left.
        let _ = fs::remove_file(marker.unwrap_or_else(|| open_marker(&target)));
        // Once per file, after the last change of the folder: its entry, its size and the marker's end.
        result.and_then(|()| sync_parent(&target))
    }

    /// Gives up: removes what this upload wrote, never the old file.
    pub fn abort(self) {
        let written = self.written().to_path_buf();
        drop(self.file);
        let _ = fs::remove_file(written);
        if let Some(m) = self.marker {
            let _ = fs::remove_file(m);
        }
    }
}

/// Waits until the data is on the device. Some places cannot do that: on
/// macOS a network drive refuses F_FULLFSYNC, which is what `sync_all` asks
/// for there. The file is complete all the same (a backup on a NAS).
fn flush(file: &File) -> std::io::Result<()> {
    match file.sync_all() {
        Err(e) if cannot_flush(&e) => {
            // As far as the system goes there: handed over to the drive.
            #[cfg(target_os = "macos")]
            unsafe {
                libc::fsync(std::os::fd::AsRawFd::as_raw_fd(file));
            }
            Ok(())
        }
        r => r,
    }
}

fn cannot_flush(e: &std::io::Error) -> bool {
    #[cfg(unix)]
    return matches!(e.raw_os_error(), Some(c) if c == libc::ENOTSUP || c == libc::EOPNOTSUPP || c == libc::EINVAL || c == libc::ENOTTY || c == libc::ENOSYS);
    #[cfg(not(unix))]
    return e.kind() == std::io::ErrorKind::Unsupported;
}

/// A rename that waits for programs which only look: on Windows a virus
/// scanner or the search index opens a file right after it was written, and
/// for that moment the rename fails with "access denied" or "in use".
fn patient_rename(from: &Path, to: &Path) -> std::io::Result<()> {
    retry_while(|e| cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33)), || fs::rename(from, to))
}

/// Tries again for about 1.5 s while `again` says the error may pass.
fn retry_while(again: impl Fn(&std::io::Error) -> bool, mut run: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    for wait in [20, 50, 100, 200, 400, 800] {
        match run() {
            Err(e) if again(&e) => std::thread::sleep(Duration::from_millis(wait)),
            r => return r,
        }
    }
    run()
}

type UploadSlot = Arc<Mutex<Option<Upload>>>;

/// Open chunked uploads, keyed by canonical path of the target.
#[derive(Default)]
pub struct WriteSessions {
    open: Mutex<HashMap<PathBuf, UploadSlot>>,
}

/// A chunk or a finish for an upload that is no longer open: it was ended
/// (card ejected, file removed or written again), so the rest must not land
/// in whatever file is there now.
fn upload_gone(path: &Path) -> CmdError {
    CmdError::new("io", format!("{}: the upload was interrupted", path.display()))
}

impl WriteSessions {
    fn take(&self, path: &Path) -> Option<Upload> {
        let slot = self.open.lock().ok()?.remove(path)?;
        let upload = slot.lock().ok()?.take();
        upload
    }

    fn get(&self, path: &Path) -> Option<UploadSlot> {
        self.open.lock().ok()?.get(path).cloned()
    }

    fn put(&self, path: PathBuf, upload: Upload) -> UploadSlot {
        let slot = Arc::new(Mutex::new(Some(upload)));
        if let Ok(mut open) = self.open.lock() {
            open.insert(path, slot.clone());
        }
        slot
    }

    /// One chunk. Offset 0 starts the file (see `Upload`); an upload started
    /// again at 0 drops what the earlier attempt wrote.
    pub fn chunk(&self, path: &Path, offset: u64, data: &[u8]) -> CmdResult<()> {
        let slot = if offset == 0 {
            self.discard(path);
            self.put(path.to_path_buf(), Upload::create(path)?)
        } else {
            self.get(path).ok_or_else(|| upload_gone(path))?
        };
        let mut guard = slot.lock().map_err(|_| CmdError::other("upload lock poisoned"))?;
        let upload = guard.as_mut().ok_or_else(|| upload_gone(path))?;
        upload.write_at(offset, data)
    }

    pub fn finish(&self, path: &Path) -> CmdResult<()> {
        self.take(path).ok_or_else(|| upload_gone(path))?.finish()
    }

    /// Ends an upload and removes what it wrote. True if there was one.
    pub fn discard(&self, path: &Path) -> bool {
        match self.take(path) {
            Some(upload) => {
                upload.abort();
                true
            }
            None => false,
        }
    }

    /// Like `discard`; without an open upload (the service was started again
    /// in the middle) only what the cut-off one left behind goes: its partial
    /// file, or a new file that still has its marker. A file without a marker
    /// is never touched: it may be the old content.
    pub fn abort(&self, path: &Path) {
        if !self.discard(path) {
            let _ = fs::remove_file(partial_path(path));
            let marker = open_marker(path);
            if marker.is_file() {
                let _ = fs::remove_file(path);
                let _ = fs::remove_file(marker);
            }
        }
    }

    /// Ends every upload (the app is gone): nobody can finish them any more.
    pub fn discard_all(&self) {
        let keys: Vec<PathBuf> = self.open.lock().map(|o| o.keys().cloned().collect()).unwrap_or_default();
        for k in keys {
            self.discard(&k);
        }
    }

    /// Ends every upload below `root` (before ejecting a card). An upload cut
    /// off like this is incomplete, so it is dropped like a failed one.
    pub fn close_under(&self, root: &Path) {
        let root = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        let keys: Vec<PathBuf> = match self.open.lock() {
            Ok(open) => open.keys().filter(|k| k.starts_with(&root)).cloned().collect(),
            Err(_) => return,
        };
        for k in keys {
            self.discard(&k);
        }
    }
}

/// Cancel flags of running copies.
#[derive(Default)]
pub struct CopyJobs {
    jobs: CancelFlags,
}

impl CopyJobs {
    pub fn cancel_all(&self) {
        self.jobs.cancel_all();
    }
}

fn millis(t: std::io::Result<SystemTime>) -> Option<u64> {
    t.ok()?.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

fn kind_of(meta: &fs::Metadata) -> Option<&'static str> {
    if meta.is_dir() {
        Some("directory")
    } else if meta.is_file() {
        Some("file")
    } else {
        None
    }
}

/// The FAT read-only attribute: missing write permission on Linux and
/// Windows, the "locked" flag on macOS.
fn is_protected(meta: &fs::Metadata) -> bool {
    #[cfg(target_os = "macos")]
    if std::os::macos::fs::MetadataExt::st_flags(meta) & libc::UF_IMMUTABLE != 0 {
        return true;
    }
    meta.permissions().readonly()
}

/// Reading a folder. macOS asks the first time whether the app may use
/// removable media; after "Nicht erlauben" every look fails with EPERM
/// (missing rights in the file system would be EACCES).
fn list_error(e: &std::io::Error, dir: &Path) -> CmdError {
    #[cfg(target_os = "macos")]
    if e.raw_os_error() == Some(libc::EPERM) {
        return CmdError::new("privacy", format!("{}: {e}", dir.display()));
    }
    CmdError::io(e, dir.display())
}

pub fn list_dir(dir: &Path) -> CmdResult<Vec<DirEntryDto>> {
    let rd = fs::read_dir(dir).map_err(|e| list_error(&e, dir))?;
    let mut out = Vec::new();
    for entry in rd {
        let entry = entry.map_err(|e| CmdError::io(&e, dir.display()))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let meta = match entry.file_type() {
            // Follow symlinks (picked folders on ext4); skip broken ones.
            Ok(ft) if ft.is_symlink() => match fs::metadata(entry.path()) {
                Ok(m) => m,
                Err(_) => continue,
            },
            _ => match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            },
        };
        let Some(kind) = kind_of(&meta) else { continue };
        out.push(DirEntryDto {
            name,
            kind,
            size: (kind == "file").then_some(meta.len()),
            modified: millis(meta.modified()),
            read_only: is_protected(&meta).then_some(true),
        });
    }
    Ok(out)
}

pub fn read_range(path: &Path, start: u64, length: u64) -> CmdResult<Vec<u8>> {
    if length > MAX_READ {
        return Err(CmdError::invalid(format!("read of {length} bytes is too large")));
    }
    let mut f = File::open(path).map_err(|e| CmdError::io(&e, path.display()))?;
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    let length = length.min(size.saturating_sub(start));
    let mut buf = vec![0u8; length as usize];
    if length > 0 {
        f.seek(SeekFrom::Start(start)).map_err(|e| CmdError::io(&e, path.display()))?;
        f.read_exact(&mut buf).map_err(|e| CmdError::io(&e, path.display()))?;
    }
    Ok(buf)
}

/// Writes a whole file and flushes it; an existing file is replaced only by
/// complete new content (see `Upload`).
pub fn write_whole(path: &Path, data: &[u8]) -> CmdResult<()> {
    let mut upload = Upload::create(path)?;
    if let Err(e) = upload.write_all(data) {
        upload.abort();
        return Err(e);
    }
    upload.finish()
}

/// True when both paths name the same existing file (e.g. a case-only rename on FAT).
fn same_file(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (fs::metadata(a), fs::metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    }
}

/// Renames without ever replacing another file silently.
pub fn rename_no_clobber(from: &Path, to: &Path) -> CmdResult<()> {
    fs::symlink_metadata(from).map_err(|e| CmdError::io(&e, from.display()))?;
    if fs::symlink_metadata(to).is_ok() && !same_file(from, to) {
        return Err(CmdError::new("exists", format!("{} already exists", to.display())));
    }
    patient_rename(from, to).map_err(|e| CmdError::io(&e, format!("{} -> {}", from.display(), to.display())))?;
    // On the card before "done": what comes next may delete the file this one takes the place of.
    sync_parent(to)?;
    if from.parent() != to.parent() {
        sync_parent(from)?;
    }
    Ok(())
}

/// Creates a folder (with `recursive` also those above it) and brings its entry to the device.
/// An existing folder is fine.
fn make_dir(p: &Path, recursive: bool) -> CmdResult<()> {
    let missing: Vec<&Path> = p.ancestors().take_while(|a| !a.exists()).collect();
    let result = if recursive { fs::create_dir_all(p) } else { fs::create_dir(p) };
    match result {
        Ok(()) => missing.into_iter().try_for_each(sync_parent),
        Err(_) if p.is_dir() => Ok(()),
        Err(_) if p.exists() => Err(CmdError::new("not-a-directory", format!("{} is a file", p.display()))),
        Err(e) => Err(CmdError::io(&e, p.display())),
    }
}

/// Removes a file or folder, and brings that to the device.
fn remove(p: &Path, is_dir: bool, recursive: bool) -> CmdResult<()> {
    let result = match (is_dir, recursive) {
        (true, true) => fs::remove_dir_all(p),
        (true, false) => fs::remove_dir(p),
        (false, _) => fs::remove_file(p),
    };
    result.map_err(|e| CmdError::io(&e, p.display()))?;
    sync_parent(p)
}

/// What a copy took from the original: its bytes and their CRC-32, so nobody reads the original once more for it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Copied {
    pub bytes: u64,
    pub crc32: u32,
}

/// Lets go of what the system still holds of a file, so that the next read
/// really comes from the card. Without it the check after copying reads the
/// same memory the copy went through, and a card that takes nothing (forum
/// 8916, 9697) passes. Only whole pages already on the card are
/// dropped: the copy has synced them before. Nothing is lost if it fails.
#[cfg(target_os = "linux")]
fn read_from_device(f: &File) {
    use std::os::fd::AsRawFd;
    // SAFETY: the descriptor belongs to `f`, and the call touches no memory of ours.
    unsafe { libc::posix_fadvise(f.as_raw_fd(), 0, 0, libc::POSIX_FADV_DONTNEED) };
}

#[cfg(not(target_os = "linux"))]
fn read_from_device(_f: &File) {}

/// Continues the CRC-32 `crc` (0 at the start) over up to `length` bytes of a
/// file from `start` on. Reads in small pieces: a long audio book is never
/// held in memory.
fn crc_range(path: &Path, start: u64, length: u64, crc: u32) -> CmdResult<Copied> {
    let mut f = File::open(path).map_err(|e| CmdError::io(&e, path.display()))?;
    if start == 0 {
        read_from_device(&f);
    }
    f.seek(SeekFrom::Start(start)).map_err(|e| CmdError::io(&e, path.display()))?;
    let mut sum = crc32fast::Hasher::new_with_initial(crc);
    let mut buf = vec![0u8; length.min(1 << 20) as usize];
    let mut done = 0u64;
    while done < length {
        let want = (length - done).min(buf.len() as u64) as usize;
        match f.read(&mut buf[..want]) {
            Ok(0) => break,
            Ok(n) => {
                sum.update(&buf[..n]);
                done += n as u64;
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(e) => return Err(CmdError::io(&e, path.display())),
        }
    }
    Ok(Copied { bytes: done, crc32: sum.finalize() })
}

fn copy_file(
    from: &Path,
    to: &Path,
    cancel: &AtomicBool,
    mut progress: impl FnMut(u64, u64),
) -> CmdResult<Copied> {
    let mut src = File::open(from).map_err(|e| CmdError::io(&e, from.display()))?;
    let total = src.metadata().map(|m| m.len()).unwrap_or(0);
    let mut dst = Upload::create(to)?;
    let result = (|| {
        let mut buf = vec![0u8; 1024 * 1024];
        let mut copied = 0u64;
        let mut sum = crc32fast::Hasher::new();
        let mut last = Instant::now();
        loop {
            if cancel.load(Ordering::Relaxed) {
                return Err(CmdError::new("cancelled", "copy cancelled"));
            }
            let n = src.read(&mut buf).map_err(|e| CmdError::io(&e, from.display()))?;
            if n == 0 {
                break;
            }
            dst.write_all(&buf[..n])?;
            sum.update(&buf[..n]);
            copied += n as u64;
            if last.elapsed() >= Duration::from_millis(100) {
                progress(copied, total);
                last = Instant::now();
            }
        }
        Ok(Copied { bytes: copied, crc32: sum.finalize() })
    })();
    // A cancelled or failed copy leaves nothing half written, and an older file stays as it was.
    let copied = match result {
        Ok(n) => n,
        Err(e) => {
            dst.abort();
            return Err(e);
        }
    };
    dst.finish()?;
    progress(copied.bytes, total);
    Ok(copied)
}

/* ------------------------------------------------------------ commands */

#[tauri::command]
pub async fn fs_list(state: State<'_, SharedState>, path: String) -> CmdResult<Vec<DirEntryDto>> {
    let st = state.inner().clone();
    blocking(move || list_dir(&st.access.check(&path, Access::Read)?)).await
}

/// Several folders below `path` in one answer, in the order of `names`; null for one that cannot be listed (the
/// caller asks for it alone and gets the reason). Reading a card asked for each folder by itself before: two
/// round trips each, about a hundred for a full card.
#[tauri::command]
pub async fn fs_list_many(state: State<'_, SharedState>, path: String, names: Vec<String>) -> CmdResult<Vec<Option<Vec<DirEntryDto>>>> {
    let st = state.inner().clone();
    blocking(move || {
        st.access.check(&path, Access::Read)?;
        if names.iter().any(|n| !plain_name(n)) {
            return Err(CmdError::invalid("not a folder name"));
        }
        Ok(at_once(&names, |name| list_dir(&st.access.check(&Path::new(&path).join(name).to_string_lossy(), Access::Read)?)))
    })
    .await
}

fn plain_name(name: &str) -> bool {
    let mut parts = Path::new(name).components();
    matches!((parts.next(), parts.next()), (Some(std::path::Component::Normal(n)), None) if n == name)
}

/// A few at a time: most of it is waiting for the card.
const LISTS_AT_ONCE: usize = 4;

fn at_once<T: Send>(names: &[String], list: impl Fn(&str) -> CmdResult<T> + Sync) -> Vec<Option<T>> {
    let next = std::sync::atomic::AtomicUsize::new(0);
    let out: Vec<std::sync::Mutex<Option<T>>> = names.iter().map(|_| std::sync::Mutex::new(None)).collect();
    std::thread::scope(|scope| {
        for _ in 0..LISTS_AT_ONCE.min(names.len()) {
            scope.spawn(|| loop {
                let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let Some(name) = names.get(i) else { break };
                if let Ok(mut slot) = out[i].lock() {
                    *slot = list(name).ok();
                }
            });
        }
    });
    out.into_iter().map(|m| m.into_inner().ok().flatten()).collect()
}

#[tauri::command]
pub async fn fs_read(state: State<'_, SharedState>, path: String) -> CmdResult<Response> {
    let st = state.inner().clone();
    blocking(move || {
        let p = st.access.check(&path, Access::Read)?;
        let size = fs::metadata(&p).map_err(|e| CmdError::io(&e, &path))?.len();
        Ok(Response::new(read_range(&p, 0, size)?))
    })
    .await
}

#[tauri::command]
pub async fn fs_read_range(state: State<'_, SharedState>, path: String, start: u64, length: u64) -> CmdResult<Response> {
    let st = state.inner().clone();
    blocking(move || Ok(Response::new(read_range(&st.access.check(&path, Access::Read)?, start, length)?))).await
}

/// Raw body = file content; header `x-path` = URI-encoded absolute path.
/// Creates or replaces the file, writes it and flushes it to the device. An
/// existing file is only replaced by the complete new content.
#[tauri::command]
pub async fn fs_write(state: State<'_, SharedState>, request: Request<'_>) -> CmdResult<()> {
    let st = state.inner().clone();
    let path = header(&request, "x-path")?;
    let data = body_bytes(&request)?;
    blocking(move || {
        let p = st.access.check(&path, Access::Write)?;
        st.writes.discard(&p);
        write_whole(&p, &data)
    })
    .await
}

/// One chunk of a big upload. Headers: `x-path`, `x-offset`. Offset 0 starts
/// the upload; an existing file stays as it is until `fs_write_finish`.
#[tauri::command]
pub async fn fs_write_chunk(state: State<'_, SharedState>, request: Request<'_>) -> CmdResult<()> {
    let st = state.inner().clone();
    let path = header(&request, "x-path")?;
    let offset = header_u64(&request, "x-offset")?;
    let data = body_bytes(&request)?;
    blocking(move || st.writes.chunk(&st.access.check(&path, Access::Write)?, offset, &data)).await
}

/// Flushes a chunked upload and puts it in place of an older file.
#[tauri::command]
pub async fn fs_write_finish(state: State<'_, SharedState>, path: String) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || st.writes.finish(&st.access.check(&path, Access::Write)?)).await
}

/// Cancels a chunked upload and removes what it wrote. An older file at the
/// path stays untouched.
#[tauri::command]
pub async fn fs_write_abort(state: State<'_, SharedState>, path: String) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        st.writes.abort(&st.access.check(&path, Access::Write)?);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn fs_mkdir(state: State<'_, SharedState>, path: String, recursive: Option<bool>) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        make_dir(&st.access.check(&path, Access::Write)?, recursive.unwrap_or(false))
    })
    .await
}

#[tauri::command]
pub async fn fs_remove(state: State<'_, SharedState>, path: String, recursive: Option<bool>) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        let p = st.access.check(&path, Access::Write)?;
        if st.access.is_protected_root(&p) {
            return Err(CmdError::not_allowed(format!("{path} is a card or a picked folder")));
        }
        let had_upload = st.writes.discard(&p);
        let meta = match fs::symlink_metadata(&p) {
            // The upload was a new file, and discarding it removed it already.
            Err(e) if had_upload && e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            meta => meta.map_err(|e| CmdError::io(&e, &path))?,
        };
        remove(&p, meta.is_dir(), recursive.unwrap_or(false))
    })
    .await
}

#[tauri::command]
pub async fn fs_rename(state: State<'_, SharedState>, from: String, to: String) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        let a = st.access.check(&from, Access::Write)?;
        let b = st.access.check(&to, Access::Write)?;
        if st.access.is_protected_root(&a) {
            return Err(CmdError::not_allowed(format!("{from} is a card or a picked folder")));
        }
        rename_no_clobber(&a, &b)
    })
    .await
}

#[tauri::command]
pub async fn fs_exists(state: State<'_, SharedState>, path: String) -> CmdResult<bool> {
    let st = state.inner().clone();
    blocking(move || Ok(fs::metadata(st.access.check(&path, Access::Read)?).is_ok())).await
}

#[tauri::command]
pub async fn fs_stat(state: State<'_, SharedState>, path: String) -> CmdResult<StatDto> {
    let st = state.inner().clone();
    blocking(move || {
        let p = st.access.check(&path, Access::Read)?;
        let meta = fs::metadata(&p).map_err(|e| CmdError::io(&e, &path))?;
        Ok(StatDto {
            kind: kind_of(&meta).unwrap_or("other"),
            size: meta.len(),
            modified: millis(meta.modified()),
            read_only: is_protected(&meta),
        })
    })
    .await
}

/// Clears the write protection of one entry; true when it had one.
pub(crate) fn clear_read_only(path: &Path) -> CmdResult<bool> {
    let meta = fs::metadata(path).map_err(|e| CmdError::io(&e, path.display()))?;
    if !is_protected(&meta) {
        return Ok(false);
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::ffi::OsStrExt;
        let flags = std::os::macos::fs::MetadataExt::st_flags(&meta) & !libc::UF_IMMUTABLE;
        let c = std::ffi::CString::new(path.as_os_str().as_bytes()).map_err(|_| CmdError::invalid("path contains NUL"))?;
        // SAFETY: valid NUL-terminated path.
        if unsafe { libc::chflags(c.as_ptr(), flags as _) } != 0 {
            return Err(CmdError::io(&std::io::Error::last_os_error(), path.display()));
        }
    }
    let mut perms = meta.permissions();
    if !perms.readonly() {
        return Ok(true);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Owner write only: on FAT this clears the read-only attribute.
        perms.set_mode(perms.mode() | 0o200);
    }
    #[cfg(not(unix))]
    #[allow(clippy::permissions_set_readonly_false)]
    perms.set_readonly(false);
    fs::set_permissions(path, perms).map_err(|e| CmdError::io(&e, path.display()))?;
    Ok(true)
}

/// Clears write protection below `dir`, at most `depth` levels deep; counts what changed.
fn clear_read_only_below(dir: &Path, depth: u32, changed: &mut u32) -> CmdResult<()> {
    for entry in fs::read_dir(dir).map_err(|e| CmdError::io(&e, dir.display()))?.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let p = entry.path();
        if clear_read_only(&p)? {
            *changed += 1;
        }
        if ft.is_dir() && depth > 0 {
            clear_read_only_below(&p, depth - 1, changed)?;
        }
    }
    Ok(())
}

/// Removes the write protection (FAT read-only attribute) of the given
/// entries below a card, or of everything on it up to three levels deep when
/// `paths` is empty. Returns how many entries changed.
#[tauri::command]
pub async fn fs_make_writable(state: State<'_, SharedState>, root: String, paths: Vec<String>) -> CmdResult<u32> {
    let st = state.inner().clone();
    blocking(move || {
        let base = st.access.check(&root, Access::Write)?;
        let mut changed = 0;
        if paths.is_empty() {
            clear_read_only_below(&base, 3, &mut changed)?;
            return Ok(changed);
        }
        for rel in paths {
            if rel.split(['/', '\\']).any(|part| part.is_empty() || part == "." || part == "..") {
                return Err(CmdError::invalid(format!("bad path {rel}")));
            }
            let p = st.access.check(&base.join(&rel).to_string_lossy(), Access::Write)?;
            if clear_read_only(&p)? {
                changed += 1;
            }
        }
        Ok(changed)
    })
    .await
}

/// The CRC-32 of part of a file, going on from `crc` (0 at the start): checks a copy
/// without its bytes passing through the WebView. A big file goes piece by piece.
#[tauri::command]
pub async fn fs_crc32(state: State<'_, SharedState>, path: String, start: u64, length: u64, crc: u32) -> CmdResult<Copied> {
    let st = state.inner().clone();
    blocking(move || crc_range(&st.access.check(&path, Access::Read)?, start, length, crc)).await
}

/// Copies a file natively (no bytes through the WebView), flushes it and
/// emits `copy-progress` {copyId, copied, total}. Returns the bytes copied and their CRC-32.
#[tauri::command]
pub async fn fs_copy(
    app: AppHandle,
    state: State<'_, SharedState>,
    from: String,
    to: String,
    copy_id: Option<String>,
) -> CmdResult<Copied> {
    let st = state.inner().clone();
    blocking(move || {
        let a = st.access.check(&from, Access::Read)?;
        let b = st.access.check(&to, Access::Write)?;
        if a == b {
            return Err(CmdError::invalid("source and target are the same file"));
        }
        let id = copy_id.unwrap_or_default();
        let cancel = if id.is_empty() { Arc::new(AtomicBool::new(false)) } else { st.copies.jobs.register(&id) };
        let result = copy_file(&a, &b, &cancel, |copied, total| {
            if !id.is_empty() {
                let _ = app.emit(EVENT_COPY_PROGRESS, CopyProgress { copy_id: &id, copied, total });
            }
        });
        if !id.is_empty() {
            st.copies.jobs.finish(&id);
        }
        result
    })
    .await
}

#[tauri::command]
pub fn fs_copy_cancel(state: State<'_, SharedState>, copy_id: String) {
    state.copies.jobs.cancel(&copy_id);
}

/* ---------------------------------------------------------- temp files */

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// The app's folder for temp files. On Unix every account shares the system
/// temp folder, so each user gets a folder of their own (`private_temp_dir`).
pub fn temp_dir() -> PathBuf {
    #[cfg(unix)]
    {
        // SAFETY: geteuid has no preconditions and cannot fail.
        let uid = unsafe { libc::geteuid() };
        std::env::temp_dir().join(format!("tonuino-studio-{uid}"))
    }
    #[cfg(not(unix))]
    std::env::temp_dir().join("tonuino-studio")
}

/// `temp_dir()`, created if needed and closed to other accounts. In the
/// shared temp folder another account could create the folder first and then
/// read or swap the files the app puts there.
pub(crate) fn private_temp_dir() -> CmdResult<PathBuf> {
    let dir = temp_dir();
    #[cfg(unix)]
    {
        // SAFETY: geteuid has no preconditions and cannot fail.
        make_private_dir(&dir, unsafe { libc::geteuid() })?;
    }
    #[cfg(not(unix))]
    fs::create_dir_all(&dir).map_err(|e| CmdError::io(&e, dir.display()))?;
    Ok(dir)
}

/// Creates `dir` with mode 0700. An existing one is used only when it is a
/// real folder (not a link) of `owner`, and is closed to everybody else.
#[cfg(unix)]
fn make_private_dir(dir: &Path, owner: u32) -> CmdResult<()> {
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
    fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e| CmdError::io(&e, dir.display()))?;
    let meta = fs::symlink_metadata(dir).map_err(|e| CmdError::io(&e, dir.display()))?;
    if !meta.is_dir() || meta.uid() != owner {
        return Err(CmdError::not_allowed(format!("{} belongs to another account", dir.display())));
    }
    if meta.mode() & 0o077 != 0 {
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| CmdError::io(&e, dir.display()))?;
    }
    Ok(())
}

/// Creates an empty temp file (e.g. to analyse audio that only exists in
/// memory) and grants read/write access to it.
#[tauri::command]
pub async fn fs_temp_file(state: State<'_, SharedState>, extension: Option<String>) -> CmdResult<String> {
    let st = state.inner().clone();
    blocking(move || {
        let dir = private_temp_dir()?;
        let ext: String = extension.unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric()).take(8).collect();
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let n = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let name = if ext.is_empty() {
            format!("tmp-{}-{nanos}-{n}", std::process::id())
        } else {
            format!("tmp-{}-{nanos}-{n}.{ext}", std::process::id())
        };
        let path = dir.join(name);
        File::create(&path).map_err(|e| CmdError::io(&e, path.display()))?;
        st.access.grant_file(&path, true)?;
        Ok(path.to_string_lossy().into_owned())
    })
    .await
}

#[tauri::command]
pub async fn fs_temp_remove(state: State<'_, SharedState>, path: String) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        let p = st.access.check(&path, Access::Write)?;
        let dir = fs::canonicalize(temp_dir()).map_err(|e| CmdError::io(&e, "temp dir"))?;
        if !p.starts_with(&dir) {
            return Err(CmdError::not_allowed("not a temp file"));
        }
        st.audio.close_under(&p);
        st.mp3.close_under(&p);
        fs::remove_file(&p).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e) }).map_err(|e| CmdError::io(&e, &path))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("tonuino-fsops-{tag}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(fs::canonicalize(&dir).unwrap())
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn lists_several_folders_in_order() {
        let names: Vec<String> = (0..40).map(|i| format!("{i:02}")).collect();
        let got = at_once(&names, |n| if n == "07" { Err(CmdError::invalid("gone")) } else { Ok(n.to_string()) });
        assert_eq!(got.len(), 40);
        for (i, g) in got.iter().enumerate() {
            assert_eq!(g.as_deref(), (i != 7).then_some(names[i].as_str()));
        }
        assert!(plain_name("01") && plain_name("mp3"));
        for bad in ["", ".", "..", "a/b", "/etc", "01/", "../x"] {
            assert!(!plain_name(bad), "{bad}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn temp_folder_is_private_to_this_user() {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        // SAFETY: geteuid has no preconditions.
        let me = unsafe { libc::geteuid() };
        assert!(temp_dir().ends_with(format!("tonuino-studio-{me}")), "one folder per account");
        let tmp = TempDir::new("private");
        let dir = tmp.0.join("tonuino-studio");
        make_private_dir(&dir, me).unwrap();
        assert_eq!(fs::metadata(&dir).unwrap().mode() & 0o777, 0o700);
        // A folder of this user that others may enter is closed first.
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o777)).unwrap();
        make_private_dir(&dir, me).unwrap();
        assert_eq!(fs::metadata(&dir).unwrap().mode() & 0o777, 0o700);
        // A folder another account made beforehand is not used, nor a link.
        assert_eq!(make_private_dir(&dir, me.wrapping_add(1)).unwrap_err().code, "not-allowed");
        let link = tmp.0.join("link");
        std::os::unix::fs::symlink(&dir, &link).unwrap();
        assert_eq!(make_private_dir(&link, me).unwrap_err().code, "not-allowed");
    }

    #[test]
    fn waits_for_a_scanner_but_not_for_a_real_refusal() {
        use std::io::{Error, ErrorKind};
        let mut calls = 0;
        let passed = retry_while(|e| e.kind() == ErrorKind::PermissionDenied, || {
            calls += 1;
            if calls < 3 { Err(Error::from(ErrorKind::PermissionDenied)) } else { Ok(()) }
        });
        assert!(passed.is_ok() && calls == 3);
        let mut calls = 0;
        let refused = retry_while(|e| e.kind() == ErrorKind::PermissionDenied, || {
            calls += 1;
            Err(Error::from(ErrorKind::NotFound))
        });
        assert_eq!((refused.unwrap_err().kind(), calls), (ErrorKind::NotFound, 1));
    }

    #[cfg(unix)]
    #[test]
    fn a_place_that_cannot_flush_is_no_failed_write() {
        use std::io::Error;
        assert!(cannot_flush(&Error::from_raw_os_error(libc::ENOTSUP)));
        assert!(!cannot_flush(&Error::from_raw_os_error(libc::EIO)), "a pulled card is");
        assert!(!cannot_flush(&Error::from_raw_os_error(libc::ENOSPC)));
        // A real refusal: /dev/null has nothing to flush to (EINVAL; macOS says ENODEV, as for a pulled card).
        #[cfg(target_os = "linux")]
        flush(&File::options().write(true).open("/dev/null").unwrap()).unwrap();
    }

    #[test]
    fn lists_without_sorting_and_with_kinds() {
        let tmp = TempDir::new("list");
        fs::create_dir(tmp.0.join("01")).unwrap();
        fs::write(tmp.0.join("tonuino-studio.json"), b"{}").unwrap();
        let entries = list_dir(&tmp.0).unwrap();
        // Same order as the OS returns it.
        let os_order: Vec<String> = fs::read_dir(&tmp.0).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert_eq!(entries.iter().map(|e| e.name.clone()).collect::<Vec<_>>(), os_order);
        let dir = entries.iter().find(|e| e.name == "01").unwrap();
        assert_eq!(dir.kind, "directory");
        assert_eq!(dir.size, None);
        let file = entries.iter().find(|e| e.name == "tonuino-studio.json").unwrap();
        assert_eq!((file.kind, file.size), ("file", Some(2)));
        assert!(file.modified.unwrap() > 1_600_000_000_000);
    }

    #[test]
    fn reports_and_clears_write_protection() {
        let tmp = TempDir::new("ro");
        fs::create_dir(tmp.0.join("01")).unwrap();
        let f = tmp.0.join("01/001.mp3");
        fs::write(&f, b"x").unwrap();
        let mut p = fs::metadata(&f).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&f, p).unwrap();
        let entries = list_dir(&tmp.0.join("01")).unwrap();
        assert_eq!(entries[0].read_only, Some(true));
        assert_eq!(list_dir(&tmp.0).unwrap()[0].read_only, None, "writable entries carry no flag");
        let mut changed = 0;
        clear_read_only_below(&tmp.0, 3, &mut changed).unwrap();
        assert_eq!(changed, 1);
        assert!(!fs::metadata(&f).unwrap().permissions().readonly());
        assert!(!clear_read_only(&f).unwrap(), "nothing left to clear");
    }

    #[test]
    fn reads_ranges_and_clamps_at_eof() {
        let tmp = TempDir::new("range");
        let p = tmp.0.join("a.bin");
        write_whole(&p, &(0u8..100).collect::<Vec<_>>()).unwrap();
        assert_eq!(read_range(&p, 10, 5).unwrap(), vec![10, 11, 12, 13, 14]);
        assert_eq!(read_range(&p, 95, 50).unwrap(), vec![95, 96, 97, 98, 99]);
        assert!(read_range(&p, 200, 10).unwrap().is_empty());
        assert_eq!(read_range(&tmp.0.join("missing"), 0, 1).unwrap_err().code, "not-found");
    }

    #[test]
    fn rename_never_clobbers() {
        let tmp = TempDir::new("rename");
        let a = tmp.0.join("001.mp3");
        let b = tmp.0.join("002.mp3");
        fs::write(&a, b"a").unwrap();
        fs::write(&b, b"b").unwrap();
        assert_eq!(rename_no_clobber(&a, &b).unwrap_err().code, "exists");
        assert_eq!(fs::read(&b).unwrap(), b"b");
        let c = tmp.0.join("003.mp3");
        rename_no_clobber(&a, &c).unwrap();
        assert!(!a.exists() && c.exists());
        assert_eq!(rename_no_clobber(&a, &tmp.0.join("x")).unwrap_err().code, "not-found");
    }

    /// The check after copying must read the card, not what the system still has in memory.
    #[cfg(target_os = "linux")]
    #[test]
    fn checks_the_device_not_the_memory() {
        use std::os::fd::AsRawFd;
        /// How many pages of the file are in memory.
        fn held(f: &File, len: usize) -> usize {
            let pages = len.div_ceil(4096);
            let mut seen = vec![0u8; pages];
            // SAFETY: maps the file read-only, asks about exactly that range and unmaps it again.
            unsafe {
                let at = libc::mmap(std::ptr::null_mut(), len, libc::PROT_READ, libc::MAP_SHARED, f.as_raw_fd(), 0);
                assert_ne!(at, libc::MAP_FAILED);
                assert_eq!(libc::mincore(at, len, seen.as_mut_ptr()), 0);
                libc::munmap(at, len);
            }
            seen.iter().filter(|p| **p & 1 == 1).count()
        }
        // Not in the temp folder: where that lives in memory (tmpfs), there is no device to read from.
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(format!(".pruefung-{}.bin", std::process::id()));
        let len = 1 << 20;
        fs::write(&path, vec![7u8; len]).unwrap();
        let f = File::open(&path).unwrap();
        f.sync_all().unwrap();
        let before = held(&f, len);
        read_from_device(&f);
        let after = held(&f, len);
        fs::remove_file(&path).unwrap();
        assert!(before > 200, "{before}");
        assert_eq!(after, 0);
    }

    #[test]
    fn copies_with_progress_and_cancel() {
        let tmp = TempDir::new("copy");
        let src = tmp.0.join("src.bin");
        let data: Vec<u8> = (0..3_000_000u32).map(|i| (i % 251) as u8).collect();
        fs::write(&src, &data).unwrap();
        let dst = tmp.0.join("dst.bin");
        let mut last = (0, 0);
        let done = copy_file(&src, &dst, &AtomicBool::new(false), |c, t| last = (c, t)).unwrap();
        let n = done.bytes;
        assert_eq!(done.crc32, crc32fast::hash(&fs::read(&src).unwrap()));
        // The same from the copy, in one go and in pieces.
        assert_eq!(crc_range(&dst, 0, u64::MAX, 0).unwrap(), done);
        let half = crc_range(&dst, 0, n / 2, 0).unwrap();
        assert_eq!(crc_range(&dst, half.bytes, n, half.crc32).unwrap(), Copied { bytes: n - half.bytes, crc32: done.crc32 });
        assert_eq!(n, data.len() as u64);
        assert_eq!(last, (n, n));
        assert_eq!(fs::read(&dst).unwrap(), data);

        let dst2 = tmp.0.join("cancelled.bin");
        let err = copy_file(&src, &dst2, &AtomicBool::new(true), |_, _| {}).unwrap_err();
        assert_eq!(err.code, "cancelled");
        assert!(!dst2.exists(), "partial copies are removed");
    }

    #[test]
    fn write_sessions_close_under_root() {
        let tmp = TempDir::new("sessions");
        let p = tmp.0.join("big.mp3");
        let old = tmp.0.join("old.mp3");
        fs::write(&old, b"old").unwrap();
        let sessions = WriteSessions::default();
        sessions.chunk(&p, 0, b"abc").unwrap();
        sessions.chunk(&old, 0, b"new").unwrap();
        assert!(sessions.get(&p).is_some());
        sessions.close_under(&tmp.0);
        assert!(sessions.get(&p).is_none());
        // Cut off means incomplete: the new file goes, the old one stays as it was.
        assert!(!p.exists());
        assert_eq!(fs::read(&old).unwrap(), b"old");
        assert!(!partial_path(&old).exists());
    }

    #[test]
    fn replaces_a_file_only_with_complete_content() {
        let tmp = TempDir::new("replace");
        let p = tmp.0.join("tonuino-studio.json");
        fs::write(&p, b"old catalog").unwrap();
        let mut upload = Upload::create(&p).unwrap();
        upload.write_all(b"new").unwrap();
        // Until the new content is complete, the old file is untouched.
        assert_eq!(fs::read(&p).unwrap(), b"old catalog");
        upload.finish().unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"new");
        assert!(!partial_path(&p).exists());

        write_whole(&p, b"newer").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"newer");
        assert_eq!(list_dir(&tmp.0).unwrap().len(), 1, "no partial file stays behind");
    }

    #[test]
    fn chunked_upload_replaces_on_finish() {
        let tmp = TempDir::new("chunks");
        let p = tmp.0.join("001.mp3");
        fs::write(&p, b"old").unwrap();
        let sessions = WriteSessions::default();
        sessions.chunk(&p, 0, b"abc").unwrap();
        sessions.chunk(&p, 3, b"def").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"old");
        sessions.finish(&p).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"abcdef");
        assert!(!partial_path(&p).exists());

        let n = tmp.0.join("002.mp3");
        sessions.chunk(&n, 0, b"abc").unwrap();
        sessions.chunk(&n, 3, b"def").unwrap();
        sessions.finish(&n).unwrap();
        assert_eq!(fs::read(&n).unwrap(), b"abcdef");
    }

    #[test]
    fn aborted_upload_keeps_the_old_file() {
        let tmp = TempDir::new("abort");
        let p = tmp.0.join("covers.json");
        fs::write(&p, b"all covers").unwrap();
        let sessions = WriteSessions::default();
        sessions.chunk(&p, 0, b"half").unwrap();
        sessions.abort(&p);
        assert_eq!(fs::read(&p).unwrap(), b"all covers");
        assert!(!partial_path(&p).exists());

        // The bridge also aborts when the very first chunk never arrived.
        sessions.abort(&p);
        assert_eq!(fs::read(&p).unwrap(), b"all covers");

        let n = tmp.0.join("new.mp3");
        sessions.chunk(&n, 0, b"half").unwrap();
        sessions.abort(&n);
        assert!(!n.exists(), "a new file that was not finished goes away");
    }

    #[test]
    fn marks_a_new_file_until_it_is_complete() {
        let tmp = TempDir::new("marker");
        let n = tmp.0.join("002.mp3");
        let sessions = WriteSessions::default();
        sessions.chunk(&n, 0, b"half").unwrap();
        assert!(open_marker(&n).exists(), "while it is written, the marker says so");
        sessions.finish(&n).unwrap();
        assert!(!open_marker(&n).exists());
        // A card pulled mid-write leaves file and marker; writing the file again clears the marker.
        fs::write(open_marker(&n), b"").unwrap();
        write_whole(&n, b"whole").unwrap();
        assert!(!open_marker(&n).exists());
        assert_eq!(list_dir(&tmp.0).unwrap().len(), 1);
        // Replacing goes through the partial file: no marker needed, none made.
        let upload = Upload::create(&n).unwrap();
        assert!(!open_marker(&n).exists());
        upload.abort();
        // A new file given up goes with its marker.
        let m = tmp.0.join("003.mp3");
        sessions.chunk(&m, 0, b"half").unwrap();
        sessions.abort(&m);
        assert!(!m.exists() && !open_marker(&m).exists());
    }

    #[test]
    fn an_abort_after_a_restart_removes_only_what_was_cut_off() {
        let tmp = TempDir::new("abort-restart");
        // Left by the service before: a new file with its marker, a replacement next to the old file.
        let n = tmp.0.join("002.mp3");
        fs::write(&n, b"half").unwrap();
        fs::write(open_marker(&n), b"").unwrap();
        let old = tmp.0.join("001.mp3");
        fs::write(&old, b"old").unwrap();
        fs::write(partial_path(&old), b"half").unwrap();
        let sessions = WriteSessions::default();
        sessions.abort(&n);
        sessions.abort(&old);
        assert_eq!(list_dir(&tmp.0).unwrap().iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["001.mp3"]);
        assert_eq!(fs::read(&old).unwrap(), b"old");
    }

    #[test]
    fn uploads_nobody_can_finish_leave_nothing_behind() {
        let tmp = TempDir::new("discard-all");
        let sessions = WriteSessions::default();
        sessions.chunk(&tmp.0.join("a.mp3"), 0, b"half").unwrap();
        sessions.chunk(&tmp.0.join("b.mp3"), 0, b"half").unwrap();
        sessions.discard_all();
        assert!(list_dir(&tmp.0).unwrap().is_empty());
    }

    #[test]
    fn makes_and_removes_folders() {
        let tmp = TempDir::new("mkdir");
        let deep = tmp.0.join("a/b/c");
        assert_eq!(make_dir(&deep, false).unwrap_err().code, "not-found");
        make_dir(&deep, true).unwrap();
        make_dir(&deep, false).unwrap();
        fs::write(deep.join("x"), b"x").unwrap();
        assert_eq!(make_dir(&deep.join("x"), false).unwrap_err().code, "not-a-directory");
        assert_eq!(remove(&tmp.0.join("a"), true, false).unwrap_err().code, "not-empty");
        remove(&tmp.0.join("a"), true, true).unwrap();
        assert!(list_dir(&tmp.0).unwrap().is_empty());
        // Folders that are gone (card pulled) are an error, not "done". Windows flushes no folders.
        #[cfg(unix)]
        assert_eq!(sync_dir(&tmp.0.join("a")).unwrap_err().code, "not-found");
    }

    #[test]
    fn interrupted_upload_does_not_write_into_the_old_file() {
        let tmp = TempDir::new("gone");
        let p = tmp.0.join("001.mp3");
        fs::write(&p, b"old content").unwrap();
        let sessions = WriteSessions::default();
        sessions.chunk(&p, 0, b"new").unwrap();
        sessions.close_under(&tmp.0);
        assert_eq!(sessions.chunk(&p, 3, b"xyz").unwrap_err().code, "io");
        assert_eq!(sessions.finish(&p).unwrap_err().code, "io");
        assert_eq!(fs::read(&p).unwrap(), b"old content");
        assert!(!partial_path(&p).exists());
    }

    #[test]
    fn cancelled_copy_keeps_an_existing_target() {
        let tmp = TempDir::new("copy-keep");
        let src = tmp.0.join("src.bin");
        fs::write(&src, vec![7u8; 3_000_000]).unwrap();
        let dst = tmp.0.join("dst.bin");
        fs::write(&dst, b"old").unwrap();
        let err = copy_file(&src, &dst, &AtomicBool::new(true), |_, _| {}).unwrap_err();
        assert_eq!(err.code, "cancelled");
        assert_eq!(fs::read(&dst).unwrap(), b"old");
        assert!(!partial_path(&dst).exists());
        copy_file(&src, &dst, &AtomicBool::new(false), |_, _| {}).unwrap();
        assert_eq!(fs::read(&dst).unwrap().len(), 3_000_000);
        assert!(!partial_path(&dst).exists());
    }
}
