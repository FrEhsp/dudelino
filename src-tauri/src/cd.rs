//! Audio CDs: what lies in the drive, and its titles as sound files.
//!
//! Commands: cd_look, cd_read, cd_cancel, cd_remove, cd_eject. Event: cd-progress.
//!
//! - Linux: the kernel's CD-ROM ioctls (linux/cdrom.h). Windows: IOCTL_CDROM_RAW_READ
//!   (ntddcdrm.h). macOS: the system shows an audio CD as a folder of AIFF files
//!   (cddafs) with its table of contents in ".TOC.plist"; those files are read.
//! - A title becomes a WAV file in the app's own folder (`cd_dir`); converting it is the
//!   usual way of every other file. The files go when the app no longer needs them
//!   (cd_remove), when it quits, and at the next start at the latest.
//! - Only the sound tracks of ordinary audio CDs are read, the plain way the drive offers.
//!   Nothing here gets around a copy protection: a disc that does not let itself be read
//!   this way is reported as unreadable.
//! - Scratches: a stretch the drive cannot read is asked for again sector by sector; what
//!   stays unreadable becomes silence of the same length and is counted (`bad`).
//!
//! DUDELINO_CD_PROBE=<folder> (only with the feature "proben"): a made-up drive. The folder holds "toc.txt" (one line
//! per track: start sector, "audio" or "data"; last line: end, "leadout"), "sound.raw" (the
//! sectors from 0 on) and maybe "bad.txt" (unreadable sectors, one or "from-to" per line).
//! Without "toc.txt" the drive is empty. "langsam.txt" holds milliseconds to wait per read.

use crate::error::{blocking, CmdError, CmdResult};
use crate::SharedState;
use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, State};

pub const EVENT_CD_PROGRESS: &str = "cd-progress";

/// Bytes of a sector: 588 samples, 16 bit, stereo.
const SECTOR: usize = 2352;
/// Sectors per second.
const PER_SEC: u32 = 75;
/// Sectors per read: below the 64 KB that every adapter takes at once.
const CHUNK: u32 = 24;
/// The pause before a second session (data of an "enhanced" CD): lead-out, lead-in and pregap.
const SESSION_GAP: u32 = 11_400;
/// After so many unreadable sectors in a row only every CHUNK-th is tried.
const DEEP: u32 = 10;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

#[derive(Default)]
pub struct CdState {
    /// One thing at a time: a drive that reads and is asked for something else only gets slower.
    disc: Mutex<()>,
    cancelled: Mutex<HashSet<String>>,
    /// The disc read last, and the time its damage has cost.
    lost: Mutex<(String, Duration)>,
}

/* ------------------------------------------------- table of contents */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Track {
    no: u8,
    /// First sector, and the one after the last (sector 0 is the first after the two seconds of lead-in pause).
    start: u32,
    end: u32,
    audio: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Toc {
    tracks: Vec<Track>,
}

impl Toc {
    /// From the starts as the drive lists them and the end of the disc.
    fn new(starts: &[(u8, u32, bool)], leadout: u32) -> Option<Toc> {
        let mut tracks = Vec::with_capacity(starts.len());
        for (i, &(no, start, audio)) in starts.iter().enumerate() {
            let next = starts.get(i + 1);
            let mut end = next.map_or(leadout, |n| n.1);
            // Sound, then data: the data lies in a second session, and the gap before it cannot be read.
            if audio && next.is_some_and(|n| !n.2) && end.saturating_sub(start) > SESSION_GAP {
                end -= SESSION_GAP;
            }
            if end < start || no == 0 || no > 99 {
                return None;
            }
            tracks.push(Track { no, start, end, audio });
        }
        (!tracks.is_empty()).then_some(Toc { tracks })
    }

    /// The tracks up to the last one with sound: what MusicBrainz counts (data of a second session is left out).
    fn counted(&self) -> &[Track] {
        let last = self.tracks.iter().rposition(|t| t.audio).map_or(0, |i| i + 1);
        &self.tracks[..last]
    }

    /// "1+6+95462+150+15363+…": first and last track, end and starts, counted from the
    /// beginning of the lead-in pause, as MusicBrainz wants it (`toc=`).
    fn line(&self) -> String {
        let t = self.counted();
        let (Some(first), Some(last)) = (t.first(), t.last()) else { return String::new() };
        let mut s = format!("{}+{}+{}", first.no, last.no, last.end + 150);
        for x in t {
            s.push_str(&format!("+{}", x.start + 150));
        }
        s
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CdTrackDto {
    pub no: u8,
    pub sec: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CdDiscDto {
    /// Names the disc (see Toc::line); cd_read wants it back.
    pub toc: String,
    /// Only the tracks with sound.
    pub tracks: Vec<CdTrackDto>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CdStatus {
    /// A disc with sound (`disc`).
    Audio,
    /// A disc without sound, or none the drive can make out.
    Data,
    Empty,
    /// Just put in, the drive is not ready yet.
    Loading,
    /// This account may not use the drive.
    Denied,
    /// Another program holds it.
    Busy,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CdDriveDto {
    pub id: String,
    pub name: String,
    pub status: CdStatus,
    pub disc: Option<CdDiscDto>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CdLookDto {
    pub drives: Vec<CdDriveDto>,
    /// Free space where the titles are kept until they are on the SD card.
    pub free_bytes: Option<u64>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CdFileDto {
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Seconds that could not be read and are silent now.
    pub bad_sec: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressDto<'a> {
    job: &'a str,
    done: u32,
    total: u32,
    bad: u32,
}

/* ------------------------------------------------------------- drives */

/// A disc in a drive, open for reading.
trait Disc {
    fn toc(&mut self) -> Result<Toc, CdStatus>;
    /// Fills `out` (whole sectors) from sector `at` on; 16 bit little endian.
    fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()>;
    /// False once the disc is out.
    fn there(&mut self) -> bool;
}

/// A drive that stumbled over a scratch may need a moment before it answers again.
fn gone(disc: &mut dyn Disc) -> bool {
    (0..4).all(|i| {
        std::thread::sleep(Duration::from_millis(i * 300));
        !disc.there()
    })
}

struct Drive {
    id: String,
    name: String,
}

fn probe_dir() -> Option<PathBuf> {
    if !cfg!(any(test, feature = "proben")) {
        return None;
    }
    std::env::var_os("DUDELINO_CD_PROBE").filter(|v| !v.is_empty()).map(PathBuf::from)
}

fn drives() -> Vec<Drive> {
    match probe_dir() {
        Some(_) => vec![Drive { id: "probe".into(), name: "Probelaufwerk".into() }],
        None => platform::drives(),
    }
}

fn open(id: &str) -> Result<Box<dyn Disc>, CdStatus> {
    if let Some(dir) = probe_dir() {
        return if id == "probe" { Ok(Box::new(Probe::new(&dir)?)) } else { Err(CdStatus::Empty) };
    }
    // Only drives from our own list, never a path from the page.
    if !platform::drives().iter().any(|d| d.id == id) {
        return Err(CdStatus::Empty);
    }
    platform::open(id)
}

fn status_error(s: CdStatus) -> CmdError {
    CmdError::new(
        match s {
            CdStatus::Denied => "permission",
            CdStatus::Busy | CdStatus::Loading => "busy",
            CdStatus::Audio | CdStatus::Data | CdStatus::Empty => "disc-gone",
        },
        format!("CD drive: {s:?}"),
    )
}

fn look(id: &str) -> (CdStatus, Option<CdDiscDto>) {
    let toc = match open(id).and_then(|mut d| d.toc()) {
        Ok(t) => t,
        Err(s) => return (s, None),
    };
    let tracks: Vec<CdTrackDto> = toc.tracks.iter().filter(|t| t.audio && t.end > t.start).map(|t| CdTrackDto { no: t.no, sec: f64::from(t.end - t.start) / f64::from(PER_SEC) }).collect();
    if tracks.is_empty() {
        return (CdStatus::Data, None);
    }
    (CdStatus::Audio, Some(CdDiscDto { toc: toc.line(), tracks }))
}

/* ------------------------------------------------------------ reading */

enum Stop {
    Cancelled,
    Gone,
    /// So damaged that it used up all the patience.
    Hopeless,
    Sink(CmdError),
}

/// What damage may cost in one title, and once it has cost DISC_PATIENCE on the whole disc.
/// A failed try can take a drive several seconds: without an end a scratched CD would take all day.
const PATIENCE: Duration = Duration::from_secs(6 * 60);
const DISC_PATIENCE: Duration = Duration::from_secs(15 * 60);
const LITTLE_PATIENCE: Duration = Duration::from_secs(60);

/// Reads the sectors `from..to` in order into `sink`; returns how many stayed unreadable (silent).
/// `lost` grows by the time damage costs. After a third of `patience` damaged pieces are no longer
/// tried sector by sector, after all of it the title is given up.
#[allow(clippy::too_many_arguments)]
fn read_sound(
    disc: &mut dyn Disc,
    from: u32,
    to: u32,
    patience: Duration,
    lost: &mut Duration,
    cancelled: &dyn Fn() -> bool,
    progress: &mut dyn FnMut(u32, u32),
    sink: &mut dyn FnMut(&[u8]) -> CmdResult<()>,
) -> Result<u32, Stop> {
    let mut buf = vec![0u8; CHUNK as usize * SECTOR];
    let (mut at, mut bad, mut row) = (from, 0u32, 0u32);
    while at < to {
        if cancelled() {
            return Err(Stop::Cancelled);
        }
        let n = CHUNK.min(to - at);
        let part = &mut buf[..n as usize * SECTOR];
        let began = Instant::now();
        if disc.read(at, part).is_ok() {
            row = 0;
        } else if *lost > patience / 3 {
            part.fill(0);
            bad += n;
            if gone(disc) {
                return Err(Stop::Gone);
            }
            *lost += began.elapsed();
        } else {
            for i in 0..n {
                if cancelled() {
                    return Err(Stop::Cancelled);
                }
                let one = &mut part[i as usize * SECTOR..(i as usize + 1) * SECTOR];
                // Deep in a damaged stretch every try takes seconds: only the first sector of each piece.
                let tries = if row < DEEP { 4 } else { u32::from(i == 0) };
                if (0..tries).any(|_| disc.read(at + i, one).is_ok()) {
                    row = 0;
                    continue;
                }
                one.fill(0);
                if gone(disc) {
                    return Err(Stop::Gone);
                }
                bad += 1;
                row += 1;
            }
            *lost += began.elapsed();
        }
        if *lost > patience {
            return Err(Stop::Hopeless);
        }
        sink(part).map_err(Stop::Sink)?;
        at += n;
        progress(at - from, bad);
    }
    Ok(bad)
}

fn wav_header(bytes: u32) -> [u8; 44] {
    let mut h = [0u8; 44];
    h[0..4].copy_from_slice(b"RIFF");
    h[4..8].copy_from_slice(&(bytes + 36).to_le_bytes());
    h[8..16].copy_from_slice(b"WAVEfmt ");
    h[16..20].copy_from_slice(&16u32.to_le_bytes());
    h[20..22].copy_from_slice(&1u16.to_le_bytes());
    h[22..24].copy_from_slice(&2u16.to_le_bytes());
    h[24..28].copy_from_slice(&44_100u32.to_le_bytes());
    h[28..32].copy_from_slice(&176_400u32.to_le_bytes());
    h[32..34].copy_from_slice(&4u16.to_le_bytes());
    h[34..36].copy_from_slice(&16u16.to_le_bytes());
    h[36..40].copy_from_slice(b"data");
    h[40..44].copy_from_slice(&bytes.to_le_bytes());
    h
}

/* -------------------------------------------------------------- files */

/// Whose files these are: the app that shows the window. The GTK app's service may be
/// started again in between; its files stay then.
static OWNER: AtomicU32 = AtomicU32::new(0);
static COUNTER: AtomicU64 = AtomicU64::new(0);

fn owner() -> u32 {
    match OWNER.load(Ordering::Relaxed) {
        0 => std::process::id(),
        n => n,
    }
}

/// A CD is up to 800 MB. On Linux the temp folder often lies in memory, so the files go to the user's cache.
pub fn cd_dir() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        let absolute = |v: &str| std::env::var_os(v).map(PathBuf::from).filter(|p| p.is_absolute());
        if let Some(cache) = absolute("XDG_CACHE_HOME").or_else(|| absolute("HOME").map(|h| h.join(".cache"))) {
            return cache.join("dudelino-cd");
        }
    }
    crate::fsops::temp_dir().join("cd")
}

fn made_dir() -> CmdResult<PathBuf> {
    let dir = cd_dir();
    let mut b = fs::DirBuilder::new();
    b.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
    b.create(&dir).map_err(|e| CmdError::io(&e, dir.display()))?;
    Ok(dir)
}

/// The owner in "cd-<pid>-<n>.wav".
fn owner_of(name: &str) -> Option<u32> {
    name.strip_prefix("cd-")?.strip_suffix(".wav")?.split_once('-')?.0.parse().ok()
}

fn alive(pid: u32) -> bool {
    #[cfg(target_os = "linux")]
    return Path::new(&format!("/proc/{pid}")).exists();
    // One window per account there (single instance): whoever else wrote files is gone.
    #[cfg(not(target_os = "linux"))]
    return pid == std::process::id();
}

fn remove_files(dir: &Path, which: impl Fn(u32, Duration) -> bool) {
    let Ok(list) = fs::read_dir(dir) else { return };
    for e in list.flatten() {
        let Some(pid) = e.file_name().to_str().and_then(owner_of) else { continue };
        let age = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).unwrap_or_default();
        if which(pid, age) {
            let _ = fs::remove_file(e.path());
        }
    }
}

/// At the start: `app` owns the files written from now on; what earlier runs left behind goes.
pub fn start(app: u32) {
    OWNER.store(app, Ordering::Relaxed);
    let _ = std::thread::Builder::new().name("cd-leftovers".into()).spawn(move || {
        let days = Duration::from_secs(3 * 24 * 3600);
        remove_files(&cd_dir(), |pid, age| pid != app && (!alive(pid) || age > days));
    });
}

/// At the end: nobody needs this app's files any more.
pub fn finish() {
    let me = owner();
    remove_files(&cd_dir(), |pid, _| pid == me);
}

/* ----------------------------------------------------------- commands */

/// The CD drives and what lies in them.
#[tauri::command]
pub async fn cd_look(state: State<'_, SharedState>) -> CmdResult<CdLookDto> {
    let st = state.inner().clone();
    blocking(move || {
        let _one = lock(&st.cd.disc);
        let drives: Vec<CdDriveDto> = drives()
            .into_iter()
            .map(|d| {
                let (status, disc) = look(&d.id);
                CdDriveDto { id: d.id, name: d.name, status, disc }
            })
            .collect();
        let free_bytes = if drives.iter().any(|d| d.disc.is_some()) { made_dir().ok().and_then(|d| crate::volumes::platform::info_for_path(&d).free_bytes) } else { None };
        Ok(CdLookDto { drives, free_bytes })
    })
    .await
}

/// Reads one title into a WAV file. `toc` is the disc the page shows; `job` names the work for
/// cd-progress and cd_cancel.
#[tauri::command]
pub async fn cd_read(app: AppHandle, state: State<'_, SharedState>, drive: String, toc: String, track: u8, job: String) -> CmdResult<CdFileDto> {
    let st = state.inner().clone();
    blocking(move || {
        let _one = lock(&st.cd.disc);
        let cancelled = || lock(&st.cd.cancelled).contains(&job);
        let out = (|| {
            let mut disc = open(&drive).map_err(status_error)?;
            let found = disc.toc().map_err(status_error)?;
            if found.line() != toc {
                return Err(CmdError::new("disc-changed", "another disc is in the drive"));
            }
            let t = *found.tracks.iter().find(|t| t.no == track && t.audio).ok_or_else(|| CmdError::new("not-found", format!("no sound track {track}")))?;
            let path = made_dir()?.join(format!("cd-{}-{}.wav", owner(), COUNTER.fetch_add(1, Ordering::Relaxed) + started()));
            let before = lock(&st.cd.lost).clone();
            let before = if before.0 == toc { before.1 } else { Duration::ZERO };
            let mut lost = Duration::ZERO;
            let r = write_track(disc.as_mut(), t, &path, if before > DISC_PATIENCE { LITTLE_PATIENCE } else { PATIENCE }, &mut lost, &cancelled, &mut |done, bad| {
                let _ = app.emit(EVENT_CD_PROGRESS, ProgressDto { job: &job, done, total: t.end - t.start, bad });
            });
            *lock(&st.cd.lost) = (toc.clone(), before + lost);
            let bad = r.inspect_err(|_| {
                let _ = fs::remove_file(&path);
            })?;
            st.access.grant_file(&path, true)?;
            Ok(CdFileDto {
                size: fs::metadata(&path).map_err(|e| CmdError::io(&e, path.display()))?.len(),
                name: path.file_name().map(crate::util::name_text).unwrap_or_default(),
                path: crate::util::path_text(&path),
                bad_sec: f64::from(bad) / f64::from(PER_SEC),
            })
        })();
        lock(&st.cd.cancelled).remove(&job);
        out
    })
    .await
}

/// Milliseconds since 1970 at the first call: names stay different when the service starts again.
fn started() -> u64 {
    static AT: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
    *AT.get_or_init(|| SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64))
}

fn write_track(disc: &mut dyn Disc, t: Track, path: &Path, patience: Duration, lost: &mut Duration, cancelled: &dyn Fn() -> bool, tell: &mut dyn FnMut(u32, u32)) -> CmdResult<u32> {
    let context = |e: io::Error| CmdError::io(&e, path.display());
    let sectors = t.end - t.start;
    let mut f = BufWriter::with_capacity(1 << 20, File::create(path).map_err(context)?);
    f.write_all(&wav_header(sectors * SECTOR as u32)).map_err(context)?;
    let mut last = Instant::now();
    let r = read_sound(
        disc,
        t.start,
        t.end,
        patience,
        lost,
        cancelled,
        &mut |done, bad| {
            if done == sectors || last.elapsed() >= Duration::from_millis(250) {
                last = Instant::now();
                tell(done, bad);
            }
        },
        &mut |bytes| f.write_all(bytes).map_err(context),
    );
    let unreadable = || CmdError::new("unreadable", format!("track {} cannot be read", t.no));
    let bad = match r {
        Ok(n) => n,
        Err(Stop::Hopeless) => return Err(unreadable()),
        Err(Stop::Cancelled) => return Err(CmdError::new("cancelled", "stopped")),
        Err(Stop::Gone) => return Err(CmdError::new("disc-gone", "the disc is out")),
        Err(Stop::Sink(e)) => return Err(e),
    };
    f.flush().map_err(context)?;
    // More silence than sound is no title.
    if bad > sectors / 2 {
        return Err(unreadable());
    }
    Ok(bad)
}

/// Stops cd_read `job`, also one that has not begun yet.
#[tauri::command]
pub fn cd_cancel(state: State<'_, SharedState>, job: String) {
    lock(&state.cd.cancelled).insert(job);
}

/// Deletes a file of cd_read; nothing else.
#[tauri::command]
pub async fn cd_remove(state: State<'_, SharedState>, path: String) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        let p = crate::util::path_from(&path);
        if !is_ours(&p) {
            return Err(CmdError::not_allowed("not a file of the CD reader"));
        }
        st.audio.close_under(&p);
        st.mp3.close_under(&p);
        fs::remove_file(&p).or_else(|e| if e.kind() == io::ErrorKind::NotFound { Ok(()) } else { Err(e) }).map_err(|e| CmdError::io(&e, &path))
    })
    .await
}

/// A file cd_read made: right name, right folder.
pub fn is_ours(p: &Path) -> bool {
    let (Some(dir), Some(name)) = (p.parent(), p.file_name().and_then(|n| n.to_str())) else { return false };
    owner_of(name).is_some() && matches!((fs::canonicalize(dir), fs::canonicalize(cd_dir())), (Ok(a), Ok(b)) if a == b)
}

#[tauri::command]
pub async fn cd_eject(state: State<'_, SharedState>, drive: String) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        let _one = lock(&st.cd.disc);
        if probe_dir().is_some() {
            return Ok(());
        }
        if !platform::drives().iter().any(|d| d.id == drive) {
            return Err(CmdError::new("not-found", "no such drive"));
        }
        platform::eject(&drive)
    })
    .await
}

/* ------------------------------------------------- the made-up drive */

struct Probe {
    dir: PathBuf,
    sound: File,
    bad: Vec<(u32, u32)>,
    wait: Duration,
}

impl Probe {
    fn new(dir: &Path) -> Result<Self, CdStatus> {
        let bad = fs::read_to_string(dir.join("bad.txt")).unwrap_or_default();
        let bad = bad.lines().filter_map(|l| {
            let (a, b) = l.trim().split_once('-').unwrap_or((l.trim(), l.trim()));
            Some((a.parse().ok()?, b.parse().ok()?))
        });
        Ok(Probe {
            bad: bad.collect(),
            wait: Duration::from_millis(fs::read_to_string(dir.join("langsam.txt")).ok().and_then(|t| t.trim().parse().ok()).unwrap_or(0)),
            sound: File::open(dir.join("sound.raw")).map_err(|_| CdStatus::Empty)?,
            dir: dir.to_path_buf(),
        })
    }
}

impl Disc for Probe {
    fn toc(&mut self) -> Result<Toc, CdStatus> {
        let text = fs::read_to_string(self.dir.join("toc.txt")).map_err(|_| CdStatus::Empty)?;
        let rows: Vec<(u32, &str)> = text.lines().filter_map(|l| l.trim().split_once(' ').and_then(|(a, b)| Some((a.parse().ok()?, b.trim())))).collect();
        let (leadout, tracks) = rows.split_last().ok_or(CdStatus::Data)?;
        let starts: Vec<(u8, u32, bool)> = tracks.iter().enumerate().map(|(i, (at, kind))| (i as u8 + 1, *at, *kind == "audio")).collect();
        Toc::new(&starts, leadout.0).ok_or(CdStatus::Data)
    }

    fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()> {
        use std::io::{Read, Seek, SeekFrom};
        std::thread::sleep(self.wait);
        let end = at + (out.len() / SECTOR) as u32;
        if self.bad.iter().any(|(a, b)| *a < end && *b >= at) || !self.there() {
            return Err(io::Error::other("scratch"));
        }
        self.sound.seek(SeekFrom::Start(u64::from(at) * SECTOR as u64))?;
        self.sound.read_exact(out)
    }

    fn there(&mut self) -> bool {
        self.dir.join("toc.txt").exists()
    }
}

/* -------------------------------------------------------------- Linux */

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::OpenOptionsExt;

    // linux/cdrom.h
    const CDROMREADTOCHDR: libc::Ioctl = 0x5305;
    const CDROMREADTOCENTRY: libc::Ioctl = 0x5306;
    const CDROMEJECT: libc::Ioctl = 0x5309;
    const CDROMREADAUDIO: libc::Ioctl = 0x530e;
    const CDROM_DRIVE_STATUS: libc::Ioctl = 0x5326;
    const CDROM_LOCKDOOR: libc::Ioctl = 0x5329;
    const CDROM_LBA: u8 = 1;
    const CDROM_LEADOUT: u8 = 0xaa;
    const CDROM_DATA_TRACK: u8 = 4;
    const CDSL_CURRENT: libc::c_int = libc::c_int::MAX;

    #[repr(C)]
    struct TocHeader {
        first: u8,
        last: u8,
    }

    #[repr(C)]
    struct TocEntry {
        track: u8,
        /// ADR in the lower half, control in the upper one (bit field of a little endian machine).
        adr_ctrl: u8,
        format: u8,
        lba: i32,
        datamode: u8,
    }

    #[repr(C)]
    struct ReadAudio {
        lba: i32,
        format: u8,
        frames: i32,
        buf: *mut u8,
    }

    pub struct Cd(File);

    impl Cd {
        fn open(id: &str) -> io::Result<Cd> {
            // Without O_NONBLOCK an empty drive cannot be opened (and a tray might close).
            fs::OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK | libc::O_CLOEXEC).open(id).map(Cd)
        }

        /// SAFETY: `arg` must be what the request expects.
        unsafe fn ask<T>(&self, request: libc::Ioctl, arg: T) -> io::Result<libc::c_int> {
            let r = libc::ioctl(self.0.as_raw_fd(), request, arg);
            if r < 0 { Err(io::Error::last_os_error()) } else { Ok(r) }
        }

        fn entry(&self, track: u8) -> io::Result<TocEntry> {
            let mut e = TocEntry { track, adr_ctrl: 0, format: CDROM_LBA, lba: 0, datamode: 0 };
            // SAFETY: cdrom_tocentry, filled by the kernel.
            unsafe { self.ask(CDROMREADTOCENTRY, &mut e as *mut TocEntry)? };
            Ok(e)
        }

        fn state(&self) -> Option<CdStatus> {
            // SAFETY: takes a number.
            match unsafe { self.ask(CDROM_DRIVE_STATUS, CDSL_CURRENT) } {
                Ok(1 | 2) => Some(CdStatus::Empty),
                Ok(3) => Some(CdStatus::Loading),
                // A disc is in, or the drive does not tell: the table of contents will show.
                _ => None,
            }
        }
    }

    impl Disc for Cd {
        fn toc(&mut self) -> Result<Toc, CdStatus> {
            if let Some(s) = self.state() {
                return Err(s);
            }
            let read = || -> io::Result<Option<Toc>> {
                let mut h = TocHeader { first: 0, last: 0 };
                // SAFETY: cdrom_tochdr, filled by the kernel.
                unsafe { self.ask(CDROMREADTOCHDR, &mut h as *mut TocHeader)? };
                let mut starts = Vec::new();
                for no in h.first..=h.last {
                    let e = self.entry(no)?;
                    starts.push((no, e.lba.max(0) as u32, (e.adr_ctrl >> 4) & CDROM_DATA_TRACK == 0));
                }
                Ok(Toc::new(&starts, self.entry(CDROM_LEADOUT)?.lba.max(0) as u32))
            };
            match read() {
                Ok(Some(t)) => Ok(t),
                Ok(None) => Err(CdStatus::Data),
                Err(e) => Err(match e.raw_os_error() {
                    Some(libc::ENOMEDIUM | libc::ENXIO | libc::ENODEV) => CdStatus::Empty,
                    Some(libc::EBUSY) => CdStatus::Busy,
                    Some(libc::EACCES | libc::EPERM) => CdStatus::Denied,
                    _ => CdStatus::Data,
                }),
            }
        }

        fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()> {
            let mut r = ReadAudio { lba: at as i32, format: CDROM_LBA, frames: (out.len() / SECTOR) as i32, buf: out.as_mut_ptr() };
            // SAFETY: cdrom_read_audio; `buf` holds `frames` whole sectors.
            unsafe { self.ask(CDROMREADAUDIO, &mut r as *mut ReadAudio) }.map(|_| ())
        }

        fn there(&mut self) -> bool {
            self.state().is_none() && self.entry(CDROM_LEADOUT).is_ok()
        }
    }

    #[cfg(test)]
    pub fn layout() -> [usize; 9] {
        use std::mem::{offset_of, size_of};
        [
            size_of::<TocHeader>(),
            size_of::<TocEntry>(),
            offset_of!(TocEntry, format),
            offset_of!(TocEntry, lba),
            offset_of!(TocEntry, datamode),
            size_of::<ReadAudio>(),
            offset_of!(ReadAudio, format),
            offset_of!(ReadAudio, frames),
            offset_of!(ReadAudio, buf),
        ]
    }

    pub fn drives() -> Vec<Drive> {
        let Ok(list) = fs::read_dir("/sys/block") else { return Vec::new() };
        let mut out: Vec<Drive> = list
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| n.strip_prefix("sr").is_some_and(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit())))
            .map(|n| {
                let text = |what: &str| fs::read_to_string(format!("/sys/block/{n}/device/{what}")).unwrap_or_default().trim().to_string();
                let name = format!("{} {}", text("vendor"), text("model"));
                Drive { id: format!("/dev/{n}"), name: if name.trim().is_empty() { n } else { name.trim().to_string() } }
            })
            .collect();
        out.sort_by(|a, b| a.id.cmp(&b.id));
        out
    }

    pub fn open(id: &str) -> Result<Box<dyn Disc>, CdStatus> {
        Cd::open(id).map(|c| Box::new(c) as Box<dyn Disc>).map_err(|e| match e.raw_os_error() {
            Some(libc::EACCES | libc::EPERM) => CdStatus::Denied,
            Some(libc::EBUSY) => CdStatus::Busy,
            _ => CdStatus::Empty,
        })
    }

    pub fn eject(id: &str) -> CmdResult<()> {
        let cd = Cd::open(id).map_err(|e| CmdError::io(&e, id))?;
        // SAFETY: both take a number. The door is often locked while the disc is mounted or was read.
        let out = || unsafe {
            let _ = cd.ask(CDROM_LOCKDOOR, 0 as libc::c_int);
            cd.ask(CDROMEJECT, 0 as libc::c_int)
        };
        let Err(e) = out() else { return Ok(()) };
        // EBUSY: someone else has the drive open. Mostly that is the desktop, which shows every audio CD as a folder.
        if e.raw_os_error() == Some(libc::EBUSY) {
            if let Some(name) = id.strip_prefix("/dev/") {
                let _ = std::process::Command::new("gio").args(["mount", "-u", &format!("cdda://{name}/")]).stdin(std::process::Stdio::null()).output();
                if out().is_ok() {
                    return Ok(());
                }
            }
        }
        Err(CmdError::io(&e, id))
    }
}

/* ------------------------------------------------------------ Windows */

#[cfg(windows)]
mod platform {
    use super::*;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, GENERIC_READ, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{CreateFileW, GetDriveTypeW, GetLogicalDrives, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
    use windows_sys::Win32::System::IO::DeviceIoControl;

    const DRIVE_CDROM: u32 = 5;
    // ntddcdrm.h and ntddstor.h
    const IOCTL_CDROM_READ_TOC: u32 = 0x0002_4000;
    const IOCTL_CDROM_RAW_READ: u32 = 0x0002_403e;
    const IOCTL_STORAGE_CHECK_VERIFY: u32 = 0x002d_4800;
    const IOCTL_STORAGE_MEDIA_REMOVAL: u32 = 0x002d_4804;
    const IOCTL_STORAGE_EJECT_MEDIA: u32 = 0x002d_4808;
    /// TRACK_MODE_TYPE: sound.
    const CDDA: u32 = 2;
    /// CDROM_TOC: length (2), first and last track, 100 entries of 8 bytes.
    const TOC_BYTES: usize = 804;

    /// RAW_READ_INFO. DiskOffset counts in sectors of 2048 bytes, whatever is read.
    #[repr(C)]
    struct RawRead {
        offset: i64,
        sectors: u32,
        mode: u32,
    }

    pub struct Cd(HANDLE);

    impl Drop for Cd {
        fn drop(&mut self) {
            // SAFETY: opened by CreateFileW, closed once.
            unsafe { CloseHandle(self.0) };
        }
    }

    impl Cd {
        fn open(id: &str) -> io::Result<Cd> {
            let name: Vec<u16> = std::ffi::OsStr::new(&format!(r"\\.\{id}")).encode_wide().chain([0]).collect();
            // SAFETY: a zero-terminated name; no security attributes or template.
            let h = unsafe { CreateFileW(name.as_ptr(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, std::ptr::null(), OPEN_EXISTING, 0, std::ptr::null_mut()) };
            if h == INVALID_HANDLE_VALUE { Err(io::Error::last_os_error()) } else { Ok(Cd(h)) }
        }

        fn ask(&self, code: u32, input: &[u8], out: &mut [u8]) -> io::Result<u32> {
            let mut got = 0u32;
            // SAFETY: both buffers are as long as said, the call waits until it is done.
            let ok = unsafe {
                DeviceIoControl(
                    self.0,
                    code,
                    if input.is_empty() { std::ptr::null() } else { input.as_ptr().cast() },
                    input.len() as u32,
                    if out.is_empty() { std::ptr::null_mut() } else { out.as_mut_ptr().cast() },
                    out.len() as u32,
                    &mut got,
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(got) }
        }

        fn disc(&self) -> Result<(), CdStatus> {
            self.ask(IOCTL_STORAGE_CHECK_VERIFY, &[], &mut []).map(|_| ()).map_err(|e| status(&e))
        }
    }

    fn status(e: &io::Error) -> CdStatus {
        match e.raw_os_error() {
            Some(5) => CdStatus::Denied,
            Some(32 | 33 | 170) => CdStatus::Busy,
            // MEDIA_CHANGED, BUS_RESET: a new disc, ask again. BECOMING_READY arrives as NOT_READY like an empty drive.
            Some(1110 | 1111) => CdStatus::Loading,
            Some(21 | 1112 | 1167 | 55 | 2) => CdStatus::Empty,
            _ => CdStatus::Data,
        }
    }

    impl Disc for Cd {
        fn toc(&mut self) -> Result<Toc, CdStatus> {
            // The first question after a change only reports the change.
            let _ = self.disc();
            self.disc()?;
            let mut b = [0u8; TOC_BYTES];
            let got = self.ask(IOCTL_CDROM_READ_TOC, &[], &mut b).map_err(|e| status(&e))? as usize;
            super::toc_of_windows(&b[..got.min(TOC_BYTES)]).ok_or(CdStatus::Data)
        }

        fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()> {
            let r = RawRead { offset: i64::from(at) * 2048, sectors: (out.len() / SECTOR) as u32, mode: CDDA };
            // SAFETY: a plain struct without padding, seen as its bytes.
            let input = unsafe { std::slice::from_raw_parts((&r as *const RawRead).cast::<u8>(), std::mem::size_of::<RawRead>()) };
            let got = self.ask(IOCTL_CDROM_RAW_READ, input, out)?;
            if got as usize == out.len() { Ok(()) } else { Err(io::ErrorKind::UnexpectedEof.into()) }
        }

        fn there(&mut self) -> bool {
            self.disc().is_ok()
        }
    }

    pub fn drives() -> Vec<Drive> {
        // SAFETY: no arguments.
        let mask = unsafe { GetLogicalDrives() };
        (0..26u8)
            .filter(|i| mask & (1 << i) != 0)
            .map(|i| char::from(b'A' + i))
            .filter(|c| {
                let root: Vec<u16> = format!("{c}:\\\0").encode_utf16().collect();
                // SAFETY: a zero-terminated root path.
                unsafe { GetDriveTypeW(root.as_ptr()) == DRIVE_CDROM }
            })
            .map(|c| Drive { id: format!("{c}:"), name: format!("CD-Laufwerk {c}:") })
            .collect()
    }

    pub fn open(id: &str) -> Result<Box<dyn Disc>, CdStatus> {
        Cd::open(id).map(|c| Box::new(c) as Box<dyn Disc>).map_err(|e| status(&e))
    }

    pub fn eject(id: &str) -> CmdResult<()> {
        let cd = Cd::open(id).map_err(|e| CmdError::io(&e, id))?;
        // PREVENT_MEDIA_REMOVAL { FALSE }
        let _ = cd.ask(IOCTL_STORAGE_MEDIA_REMOVAL, &[0], &mut []);
        cd.ask(IOCTL_STORAGE_EJECT_MEDIA, &[], &mut []).map(|_| ()).map_err(|e| CmdError::io(&e, id))
    }
}

/// CDROM_TOC as Windows hands it out (addresses as minute, second, frame).
#[cfg(any(windows, test))]
fn toc_of_windows(b: &[u8]) -> Option<Toc> {
    let (first, last) = (*b.get(2)?, *b.get(3)?);
    if first == 0 || last < first {
        return None;
    }
    let mut starts = Vec::new();
    for i in 0..=usize::from(last - first) + 1 {
        let e = b.get(4 + 8 * i..12 + 8 * i)?;
        let at = (u32::from(e[5]) * 60 + u32::from(e[6])) * PER_SEC + u32::from(e[7]);
        starts.push((e[2], at.saturating_sub(150), e[1] & 4 == 0));
    }
    let (no, leadout, _) = starts.pop()?;
    (no == 0xaa).then(|| Toc::new(&starts, leadout)).flatten()
}

/* -------------------------------------------------------------- macOS */

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use std::process::Command;

    /// The folders audio CDs are mounted at.
    pub fn drives() -> Vec<Drive> {
        let Ok(list) = fs::read_dir("/Volumes") else { return Vec::new() };
        let mut out: Vec<Drive> = list
            .flatten()
            .filter(|e| is_cddafs(&e.path()))
            .map(|e| Drive { id: e.path().to_string_lossy().into_owned(), name: e.file_name().to_string_lossy().into_owned() })
            .collect();
        out.sort_by(|a, b| a.id.cmp(&b.id));
        // Whether there is a drive at all does not show here: without a CD there is one that is empty.
        if out.is_empty() {
            out.push(Drive { id: String::new(), name: "CD-Laufwerk".into() });
        }
        out
    }

    fn is_cddafs(p: &Path) -> bool {
        use std::os::unix::ffi::OsStrExt;
        let Ok(c) = std::ffi::CString::new(p.as_os_str().as_bytes()) else { return false };
        // SAFETY: a zero-terminated path and a struct the call fills.
        unsafe {
            let mut s: libc::statfs = std::mem::zeroed();
            libc::statfs(c.as_ptr(), &mut s) == 0 && std::ffi::CStr::from_ptr(s.f_fstypename.as_ptr()) == c"cddafs"
        }
    }

    pub fn open(id: &str) -> Result<Box<dyn Disc>, CdStatus> {
        if id.is_empty() {
            return Err(CdStatus::Empty);
        }
        Ok(Box::new(Folder { dir: PathBuf::from(id), toc: None, files: Vec::new(), open: None }))
    }

    pub fn eject(id: &str) -> CmdResult<()> {
        let out = Command::new("/usr/sbin/diskutil").args(["eject", id]).output().map_err(|e| CmdError::io(&e, "diskutil"))?;
        if out.status.success() { Ok(()) } else { Err(CmdError::new("busy", String::from_utf8_lossy(&out.stderr).trim().to_string())) }
    }
}

/// An audio CD as macOS shows it: a folder with one AIFF file per title and ".TOC.plist".
#[cfg(any(target_os = "macos", test))]
struct Folder {
    dir: PathBuf,
    toc: Option<Toc>,
    /// Track number, file, and where its sound begins, how long it is, whether it is big endian.
    files: Vec<(u8, PathBuf, SoundAt)>,
    open: Option<(u8, File)>,
}

#[cfg(any(target_os = "macos", test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct SoundAt {
    at: u64,
    len: u64,
    big: bool,
}

/// The number a file name begins with: "1 Titel.aiff".
#[cfg(any(target_os = "macos", test))]
fn leading_number(name: &str) -> Option<u8> {
    let digits = name.len() - name.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    name[..digits].parse().ok().filter(|n| (1..=99).contains(n))
}

/// Finds the sound in an AIFF or AIFF-C file (16 bit stereo, as cddafs makes them).
#[cfg(any(target_os = "macos", test))]
fn sound_in_aiff(f: &mut (impl io::Read + io::Seek)) -> io::Result<SoundAt> {
    use std::io::SeekFrom;
    let wrong = || io::Error::new(io::ErrorKind::InvalidData, "not 16 bit stereo AIFF");
    let mut head = [0u8; 12];
    f.read_exact(&mut head)?;
    if &head[..4] != b"FORM" || (&head[8..] != b"AIFF" && &head[8..] != b"AIFC") {
        return Err(wrong());
    }
    let (mut at, mut big, mut known) = (12u64, true, false);
    loop {
        f.seek(SeekFrom::Start(at))?;
        let mut c = [0u8; 8];
        f.read_exact(&mut c)?;
        let len = u64::from(u32::from_be_bytes([c[4], c[5], c[6], c[7]]));
        match &c[..4] {
            b"COMM" => {
                let mut b = vec![0u8; len.min(64) as usize];
                f.read_exact(&mut b)?;
                if b.len() < 18 || b[..2] != [0, 2] || b[6..8] != [0, 16] {
                    return Err(wrong());
                }
                big = match b.get(18..22) {
                    None | Some(b"NONE" | b"twos") => true,
                    Some(b"sowt") => false,
                    _ => return Err(wrong()),
                };
                known = true;
            }
            b"SSND" if known => {
                let mut b = [0u8; 8];
                f.read_exact(&mut b)?;
                let skip = u64::from(u32::from_be_bytes([b[0], b[1], b[2], b[3]]));
                return Ok(SoundAt { at: at + 16 + skip, len: len.saturating_sub(8 + skip), big });
            }
            _ => {}
        }
        at += 8 + len + (len & 1);
    }
}

/// The starts in ".TOC.plist" (XML): per track its number ("Point"), first sector and whether
/// it is data; then the end of the session with sound.
#[cfg(any(target_os = "macos", test))]
fn toc_of_plist(text: &str) -> Option<Toc> {
    fn number(part: &str, key: &str) -> Option<u32> {
        let rest = part.split_once(&format!("<key>{key}</key>"))?.1;
        rest.split_once("<integer>")?.1.split_once("</integer>")?.0.trim().parse().ok()
    }
    let mut starts = Vec::new();
    let mut leadout = None;
    for session in text.split("<key>First Track</key>").skip(1) {
        leadout = number(session, "Leadout Block").or(leadout);
        // One <dict> per track inside "Track Array".
        for d in session.split_once("<key>Track Array</key>").map_or("", |(_, r)| r).split("<dict>").skip(1) {
            let d = d.split("</dict>").next().unwrap_or("");
            let data = d.split_once("<key>Data</key>").is_some_and(|(_, r)| r.trim_start().starts_with("<true"));
            // Points above 99 (0xa0 and so on) are no tracks.
            if let (Some(no @ 1..=99), Some(at)) = (number(d, "Point"), number(d, "Start Block")) {
                starts.push((no as u8, at, !data));
            }
        }
    }
    // Counted from the beginning of the lead-in pause; a list that starts at 0 already is as we count.
    let shift = if starts.first()?.1 >= 150 { 150 } else { 0 };
    starts.iter_mut().for_each(|s| s.1 = s.1.saturating_sub(shift));
    Toc::new(&starts, leadout?.saturating_sub(shift))
}

#[cfg(any(target_os = "macos", test))]
impl Folder {
    fn find(&mut self) -> io::Result<Toc> {
        self.files.clear();
        for e in fs::read_dir(&self.dir)?.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let sound = name.to_ascii_lowercase();
            if name.starts_with('.') || !(sound.ends_with(".aiff") || sound.ends_with(".aif") || sound.ends_with(".aifc")) {
                continue;
            }
            let Some(no) = leading_number(&name) else { continue };
            let mut f = File::open(e.path())?;
            let mut sound = sound_in_aiff(&mut f)?;
            sound.len = sound.len.min(f.metadata()?.len().saturating_sub(sound.at));
            self.files.push((no, e.path(), sound));
        }
        self.files.sort_by_key(|f| f.0);
        let listed = fs::read_to_string(self.dir.join(".TOC.plist")).ok().and_then(|t| toc_of_plist(&t));
        // The list belongs to these files when the titles are as long, give or take two seconds.
        // What it says beyond the end of a file cannot be read.
        let sectors = |f: &(u8, PathBuf, SoundAt)| (f.2.len / SECTOR as u64) as u32;
        if let Some(mut t) = listed {
            let mut sound: Vec<&mut Track> = t.tracks.iter_mut().filter(|t| t.audio).collect();
            if sound.len() == self.files.len() && sound.iter().zip(&self.files).all(|(t, f)| t.no == f.0 && (t.end - t.start).abs_diff(sectors(f)) <= 2 * PER_SEC) {
                for (t, f) in sound.iter_mut().zip(&self.files) {
                    t.end = t.end.min(t.start + sectors(f));
                }
                return Ok(t);
            }
        }
        // Without a list: one made of the lengths. MusicBrainz will hardly know it.
        eprintln!("CD: .TOC.plist missing or unlike the files");
        let mut at = 0;
        let mut starts = Vec::new();
        for f in &self.files {
            starts.push((f.0, at, true));
            at += sectors(f);
        }
        Toc::new(&starts, at).ok_or_else(|| io::ErrorKind::NotFound.into())
    }
}

#[cfg(any(target_os = "macos", test))]
impl Disc for Folder {
    fn toc(&mut self) -> Result<Toc, CdStatus> {
        let t = self.find().map_err(|e| if e.kind() == io::ErrorKind::PermissionDenied { CdStatus::Denied } else { CdStatus::Data })?;
        self.toc = Some(t.clone());
        Ok(t)
    }

    fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()> {
        use std::io::{Read, Seek, SeekFrom};
        let gone = || io::Error::from(io::ErrorKind::NotFound);
        let t = self.toc.as_ref().and_then(|t| t.tracks.iter().find(|t| t.audio && at >= t.start && at < t.end)).ok_or_else(gone)?;
        let (_, path, s) = self.files.iter().find(|f| f.0 == t.no).ok_or_else(gone)?;
        if self.open.as_ref().is_none_or(|o| o.0 != t.no) {
            self.open = Some((t.no, File::open(path)?));
        }
        let (_, f) = self.open.as_mut().ok_or_else(gone)?;
        f.seek(SeekFrom::Start(s.at + u64::from(at - t.start) * SECTOR as u64))?;
        f.read_exact(out)?;
        if s.big {
            out.chunks_exact_mut(2).for_each(|b| b.swap(0, 1));
        }
        Ok(())
    }

    fn there(&mut self) -> bool {
        self.files.first().is_some_and(|f| f.1.exists())
    }
}

#[cfg(not(any(target_os = "linux", windows, target_os = "macos")))]
mod platform {
    use super::*;
    pub fn drives() -> Vec<Drive> {
        Vec::new()
    }
    pub fn open(_: &str) -> Result<Box<dyn Disc>, CdStatus> {
        Err(CdStatus::Empty)
    }
    pub fn eject(_: &str) -> CmdResult<()> {
        Err(CmdError::new("unsupported", "no CD drives here"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("tonuino-cd-{tag}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// The example of MusicBrainz' description of its disc IDs.
    const EXAMPLE: &str = "1+6+95462+150+15363+32314+46592+63414+80489";

    fn example() -> Vec<(u8, u32, bool)> {
        [0, 15213, 32164, 46442, 63264, 80339].iter().enumerate().map(|(i, s)| (i as u8 + 1, *s, true)).collect()
    }

    #[test]
    fn names_a_disc_the_way_musicbrainz_does() {
        let t = Toc::new(&example(), 95312).unwrap();
        assert_eq!(t.line(), EXAMPLE);
        assert_eq!(t.tracks[5], Track { no: 6, start: 80339, end: 95312, audio: true });
    }

    #[test]
    fn leaves_the_data_of_an_enhanced_cd_out() {
        let mut s = example();
        s.push((7, 95312 + SESSION_GAP, false));
        let t = Toc::new(&s, 200_000).unwrap();
        assert_eq!(t.line(), EXAMPLE);
        assert!(!t.tracks[6].audio);
        // Data first (a game with music): the sound keeps its numbers and its full length.
        let t = Toc::new(&[(1, 0, false), (2, 20_000, true), (3, 30_000, true)], 40_000).unwrap();
        assert_eq!((t.tracks[1].start, t.tracks[2].end), (20_000, 40_000));
        assert!(Toc::new(&[], 5).is_none());
        assert!(Toc::new(&[(1, 10, true)], 5).is_none());
    }

    #[test]
    fn reads_the_list_of_windows() {
        let mut b = vec![0u8, 0, 1, 6];
        let msf = |lba: u32| {
            let n = lba + 150;
            [0, (n / 75 / 60) as u8, (n / 75 % 60) as u8, (n % 75) as u8]
        };
        for (no, at, _) in example() {
            b.extend_from_slice(&[0, 0x10, no, 0]);
            b.extend_from_slice(&msf(at));
        }
        b.extend_from_slice(&[0, 0x10, 0xaa, 0]);
        b.extend_from_slice(&msf(95312));
        assert_eq!(toc_of_windows(&b).unwrap().line(), EXAMPLE);
        // Cut short, or without the end: no list.
        assert!(toc_of_windows(&b[..b.len() - 1]).is_none());
        assert!(toc_of_windows(&b[..3]).is_none());
        // Control bit 2 (in the lower half here): data.
        b[4 + 1] = 0x14;
        assert!(!toc_of_windows(&b).unwrap().tracks[0].audio);
    }

    struct Fake {
        bad: Vec<u32>,
        /// Sectors that can be read only at the n-th try.
        stubborn: std::collections::HashMap<u32, u32>,
        reads: u32,
        out_after: u32,
    }
    impl Disc for Fake {
        fn toc(&mut self) -> Result<Toc, CdStatus> {
            unreachable!()
        }
        fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()> {
            self.reads += 1;
            for i in 0..(out.len() / SECTOR) as u32 {
                let s = at + i;
                if let Some(n) = self.stubborn.get_mut(&s).filter(|n| **n > 0) {
                    *n -= 1;
                    return Err(io::Error::other("again"));
                }
                if self.bad.contains(&s) || !self.there() {
                    return Err(io::Error::other("scratch"));
                }
                out[i as usize * SECTOR..(i as usize + 1) * SECTOR].fill((s % 250 + 1) as u8);
            }
            Ok(())
        }
        fn there(&mut self) -> bool {
            self.reads <= self.out_after
        }
    }

    fn sound_of(f: &mut Fake, from: u32, to: u32) -> (Result<u32, Stop>, Vec<u8>) {
        let mut out = Vec::new();
        let r = read_sound(f, from, to, Duration::from_secs(100), &mut Duration::default(), &|| false, &mut |_, _| {}, &mut |b| {
            out.extend_from_slice(b);
            Ok(())
        });
        (r, out)
    }

    #[test]
    fn a_scratch_costs_only_its_own_sectors() {
        let mut f = Fake { bad: vec![110, 111], stubborn: [(130, 3)].into(), reads: 0, out_after: u32::MAX };
        let (r, out) = sound_of(&mut f, 100, 200);
        assert!(matches!(r, Ok(2)));
        assert_eq!(out.len(), 100 * SECTOR);
        for s in 100..200u32 {
            let want = if s == 110 || s == 111 { 0 } else { (s % 250 + 1) as u8 };
            assert!(out[(s - 100) as usize * SECTOR..][..SECTOR].iter().all(|b| *b == want), "sector {s}");
        }
    }

    #[test]
    fn a_long_damaged_stretch_is_crossed_quickly_and_read_again_behind_it() {
        let mut f = Fake { bad: (1000..4000).collect(), stubborn: Default::default(), reads: 0, out_after: u32::MAX };
        let (r, out) = sound_of(&mut f, 0, 5000);
        let Ok(bad) = r else { panic!("stopped") };
        assert!((3000..3000 + 2 * CHUNK).contains(&bad), "{bad}");
        assert_eq!(out.len(), 5000 * SECTOR);
        assert!(out[4100 * SECTOR..].iter().all(|b| *b != 0));
        assert!(f.reads < 600, "{} reads", f.reads);
    }

    /// One bad sector in every piece, each try slow: a scratch from the middle to the edge.
    #[test]
    fn a_scratch_across_the_whole_disc_does_not_take_all_day() {
        struct Slow(u32);
        impl Disc for Slow {
            fn toc(&mut self) -> Result<Toc, CdStatus> {
                unreachable!()
            }
            fn read(&mut self, at: u32, out: &mut [u8]) -> io::Result<()> {
                if (at..at + (out.len() / SECTOR) as u32).any(|s| s % 20 == 7) {
                    self.0 += 1;
                    std::thread::sleep(Duration::from_millis(2));
                    return Err(io::Error::other("scratch"));
                }
                Ok(())
            }
            fn there(&mut self) -> bool {
                true
            }
        }
        let (mut d, mut lost) = (Slow(0), Duration::ZERO);
        let r = read_sound(&mut d, 0, 300_000, Duration::from_millis(90), &mut lost, &|| false, &mut |_, _| {}, &mut |_| Ok(()));
        assert!(matches!(r, Err(Stop::Hopeless)));
        assert!(d.0 < 60, "{}", d.0);
        // With an end in sight the title is read, damaged pieces as silence.
        let (mut d, mut lost) = (Slow(0), Duration::from_millis(0));
        let r = read_sound(&mut d, 0, 240, Duration::from_secs(60), &mut lost, &|| false, &mut |_, _| {}, &mut |_| Ok(()));
        assert!(matches!(r, Ok(12)));
    }

    #[test]
    fn stops_when_the_disc_is_out_or_nobody_wants_it() {
        let mut f = Fake { bad: vec![], stubborn: Default::default(), reads: 0, out_after: 3 };
        assert!(matches!(sound_of(&mut f, 0, 5000).0, Err(Stop::Gone)));
        let mut f = Fake { bad: vec![], stubborn: Default::default(), reads: 0, out_after: u32::MAX };
        assert!(matches!(read_sound(&mut f, 0, 500, PATIENCE, &mut Duration::default(), &|| true, &mut |_, _| {}, &mut |_| Ok(())), Err(Stop::Cancelled)));
    }

    fn aiff(kind: &[u8; 4], sound: &[u8]) -> Vec<u8> {
        let mut comm = vec![0, 2];
        comm.extend_from_slice(&((sound.len() / 4) as u32).to_be_bytes());
        comm.extend_from_slice(&[0, 16, 0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]);
        if kind == b"AIFC" {
            comm.extend_from_slice(b"sowt\0\0");
        }
        let mut b = Vec::new();
        let chunk = |b: &mut Vec<u8>, id: &[u8; 4], body: &[u8]| {
            b.extend_from_slice(id);
            b.extend_from_slice(&(body.len() as u32).to_be_bytes());
            b.extend_from_slice(body);
        };
        chunk(&mut b, b"COMM", &comm);
        // cddafs fills the first sector up through SSND's offset.
        let pad = SECTOR - 12 - b.len() - 16;
        let mut s = (pad as u32).to_be_bytes().to_vec();
        s.extend_from_slice(&[0; 4]);
        s.resize(8 + pad, 0);
        s.extend_from_slice(sound);
        chunk(&mut b, b"SSND", &s);
        let mut out = b"FORM".to_vec();
        out.extend_from_slice(&(b.len() as u32 + 4).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(&b);
        out
    }

    const PLIST: &str = r#"<?xml version="1.0"?><plist version="1.0"><dict><key>Format 0x02 TOC Data</key><data>AA==</data>
<key>Sessions</key><array><dict><key>First Track</key><integer>1</integer><key>Last Track</key><integer>2</integer>
<key>Leadout Block</key><integer>190</integer><key>Session Number</key><integer>1</integer><key>Session Type</key><integer>0</integer>
<key>Track Array</key><array>
<dict><key>Data</key><false/><key>Point</key><integer>1</integer><key>Pre-Emphasis Enabled</key><false/><key>Session Number</key><integer>1</integer><key>Start Block</key><integer>150</integer></dict>
<dict><key>Data</key><false/><key>Point</key><integer>2</integer><key>Session Number</key><integer>1</integer><key>Start Block</key><integer>175</integer></dict>
</array></dict></array></dict></plist>"#;

    #[test]
    fn reads_the_folder_macos_shows_for_a_cd() {
        let d = TempDir::new("mac");
        let one: Vec<u8> = (0..25 * SECTOR).map(|i| (i % 251) as u8).collect();
        let two: Vec<u8> = (0..15 * SECTOR).map(|i| (i % 241) as u8).collect();
        fs::write(d.0.join("1 Erster Titel.aiff"), aiff(b"AIFC", &one)).unwrap();
        // Big endian: the samples come out turned around.
        fs::write(d.0.join("2 10 kleine Fische.aiff"), aiff(b"AIFF", &two)).unwrap();
        fs::write(d.0.join("._1 Erster Titel.aiff"), b"x").unwrap();
        fs::write(d.0.join(".TOC.plist"), PLIST).unwrap();
        let mut f = Folder { dir: d.0.clone(), toc: None, files: Vec::new(), open: None };
        let t = f.toc().unwrap();
        assert_eq!(t.line(), "1+2+190+150+175");
        let mut out = Vec::new();
        let Ok(0) = read_sound(&mut f, 0, 25, PATIENCE, &mut Duration::default(), &|| false, &mut |_, _| {}, &mut |b| { out.extend_from_slice(b); Ok(()) }) else { panic!() };
        assert_eq!(out, one);
        out.clear();
        let Ok(0) = read_sound(&mut f, 25, 40, PATIENCE, &mut Duration::default(), &|| false, &mut |_, _| {}, &mut |b| { out.extend_from_slice(b); Ok(()) }) else { panic!() };
        assert_eq!((out[0], out[1], out.len()), (two[1], two[0], two.len()));
        // Without the list the lengths of the files are enough.
        fs::remove_file(d.0.join(".TOC.plist")).unwrap();
        assert_eq!(f.toc().unwrap().line(), "1+2+190+150+175");
        fs::remove_file(d.0.join("1 Erster Titel.aiff")).unwrap();
        assert!(!f.there());
    }

    #[test]
    fn makes_wav_files_any_reader_takes_and_cleans_up() {
        let d = TempDir::new("wav");
        let path = d.0.join("cd-1-1.wav");
        let mut f = Fake { bad: vec![], stubborn: Default::default(), reads: 0, out_after: u32::MAX };
        let mut told = Vec::new();
        let bad = write_track(&mut f, Track { no: 1, start: 0, end: 150, audio: true }, &path, PATIENCE, &mut Duration::default(), &|| false, &mut |d, b| told.push((d, b))).unwrap();
        assert_eq!((bad, told.last()), (0, Some(&(150, 0))));
        let a = crate::audio::analyze_file(&path, &std::sync::atomic::AtomicBool::new(false), |_| {}).unwrap();
        assert_eq!((a.header.sample_rate, a.header.channels, a.header.duration_sec), (44100, 2, 2.0));
        let mut f = Fake { bad: (0..150).collect(), stubborn: Default::default(), reads: 0, out_after: u32::MAX };
        let e = write_track(&mut f, Track { no: 1, start: 0, end: 150, audio: true }, &path, PATIENCE, &mut Duration::default(), &|| false, &mut |_, _| {}).unwrap_err();
        assert_eq!(e.code, "unreadable");

        fs::write(d.0.join("cd-77-5.wav"), b"x").unwrap();
        fs::write(d.0.join("cd-77-5.txt"), b"x").unwrap();
        remove_files(&d.0, |pid, _| pid == 77);
        let mut left: Vec<String> = fs::read_dir(&d.0).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["cd-1-1.wav", "cd-77-5.txt"]);
        assert!(!is_ours(&path) && !is_ours(Path::new("/etc/passwd")) && !is_ours(&cd_dir().join("../cd-1-1.wav")));
    }

    #[test]
    #[cfg(all(target_os = "linux", target_pointer_width = "64"))]
    fn the_kernel_structures_are_the_kernels() {
        // linux/cdrom.h, on every 64 bit machine.
        assert_eq!(platform::layout(), [2, 12, 2, 4, 8, 24, 4, 8, 16]);
    }
}
