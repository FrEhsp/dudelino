//! "Jetzt aktualisieren" in the Windows and the Mac app: loads the newest release from GitHub and puts it in place of
//! this one. The page names nothing but "go": address, file and checksum are looked up here.
//!
//! What is installed is exactly the file of the release: GitHub names the SHA-256 of every file in the same answer that
//! names its address, and a file that differs is deleted, never started. This trusts the GitHub account of the project
//! and HTTPS, there is no signature of our own on top.
//!
//! The loading is done by curl, which Windows (since 10, 1803) and macOS bring along: it asks the system for its
//! certificates. Where that does not work, the page offers the download page instead.
//!
//! Nothing starts while something is being written (`beenden::haelt_auf`).

use crate::error::{CmdError, CmdResult};
use serde::{Deserialize, Serialize};
use std::{
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64},
        Mutex,
    },
    time::Duration,
};

const API: &str = "https://api.github.com/repos/FrEhsp/dudelino/releases/latest";
const DOWNLOADS: &str = "https://github.com/FrEhsp/dudelino/releases/download/";
/// The names stay the same in every release (.github/workflows/release.yml).
const FILE: &str = if cfg!(windows) { "Dudelino-Windows.exe" } else { "Dudelino-Mac.dmg" };
/// No package is near this: a wrong size in the answer must not fill the disk.
const MAX_SIZE: u64 = 600 * 1024 * 1024;

#[derive(Default)]
pub struct UpdateState {
    /// Loaded and checked, waiting to be installed.
    ready: Mutex<Option<Package>>,
    busy: AtomicBool,
    /// Counts the cancels: a load ends once one has come after its start, also while it still waits for another.
    cancels: AtomicU64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Package {
    version: String,
    file: PathBuf,
    size: u64,
    sha256: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Asset {
    version: String,
    url: String,
    size: u64,
    sha256: String,
}

#[derive(Clone, Serialize)]
pub struct Progress {
    done: u64,
    total: u64,
}

#[derive(Deserialize)]
struct ApiRelease {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    assets: Vec<ApiAsset>,
}

#[derive(Deserialize)]
struct ApiAsset {
    name: String,
    size: u64,
    digest: Option<String>,
    browser_download_url: String,
}

/// Where to ask, where the files must lie, and which version this is. Only the test program (feature "proben") can be
/// pointed elsewhere.
struct Source {
    api: String,
    downloads: String,
    current: String,
    protocol: &'static str,
}

fn source() -> Source {
    #[cfg(feature = "proben")]
    if let Ok(base) = std::env::var("DUDELINO_UPDATE") {
        return Source {
            api: format!("{base}/latest"),
            downloads: format!("{base}/"),
            current: std::env::var("DUDELINO_UPDATE_VON").unwrap_or_else(|_| "0.0.1".into()),
            protocol: "=http,https",
        };
    }
    Source { api: API.into(), downloads: DOWNLOADS.into(), current: env!("CARGO_PKG_VERSION").into(), protocol: "=https" }
}

/// "v0.6.4" as numbers; `None` for anything else, so a beta is never installed.
fn numbers(version: &str) -> Option<Vec<u64>> {
    let v: Vec<u64> = version.strip_prefix('v').unwrap_or(version).split('.').map(|n| n.parse().ok()).collect::<Option<_>>()?;
    (v.len() == 3).then_some(v)
}

fn changed(detail: impl Into<String>) -> CmdError {
    CmdError::new("update-altered", detail)
}

/// The package in GitHub's answer. An answer without a checksum is not good enough.
fn find_asset(json: &[u8], file: &str, downloads: &str, current: &str) -> CmdResult<Asset> {
    let r: ApiRelease = serde_json::from_slice(json).map_err(|e| CmdError::new("bad-response", e.to_string()))?;
    let (Some(new), Some(old)) = (numbers(&r.tag_name), numbers(current)) else {
        return Err(CmdError::new("bad-response", format!("version {}", r.tag_name)));
    };
    if r.draft || r.prerelease || new <= old {
        return Err(CmdError::new("update-none", format!("{} is not newer than {current}", r.tag_name)));
    }
    let a = r.assets.into_iter().find(|a| a.name == file).ok_or_else(|| CmdError::new("update-none", format!("no {file} in {}", r.tag_name)))?;
    let sha256 = a.digest.as_deref().and_then(|d| d.strip_prefix("sha256:")).map(str::to_ascii_lowercase).unwrap_or_default();
    if sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(changed(format!("no checksum for {file}")));
    }
    if a.browser_download_url != format!("{downloads}{}/{file}", r.tag_name) {
        return Err(changed(format!("unexpected address {}", a.browser_download_url)));
    }
    if a.size == 0 || a.size > MAX_SIZE {
        return Err(changed(format!("unexpected size {}", a.size)));
    }
    Ok(Asset { version: r.tag_name.trim_start_matches('v').to_string(), url: a.browser_download_url, size: a.size, sha256 })
}

fn sha256(path: &Path) -> std::io::Result<(u64, String)> {
    let mut f = std::fs::File::open(path)?;
    let mut hash = ring::digest::Context::new(&ring::digest::SHA256);
    let (mut buf, mut size) = (vec![0u8; 1 << 20], 0u64);
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        size += n as u64;
    }
    Ok((size, hash.finish().as_ref().iter().map(|b| format!("{b:02x}")).collect()))
}

fn check(file: &Path, size: u64, sum: &str) -> CmdResult<()> {
    let (n, s) = sha256(file).map_err(|e| CmdError::io(&e, "reading the update"))?;
    if n != size || s != sum {
        return Err(changed(format!("{n} bytes with {s}, not {size} with {sum}")));
    }
    Ok(())
}

/// A program of the system by its full path, so nothing of the same name elsewhere is started; without a console window.
fn system(name: &str) -> Command {
    #[cfg(windows)]
    let mut c = {
        use std::os::windows::process::CommandExt;
        let root = std::env::var_os("SystemRoot").map_or_else(|| PathBuf::from("C:\\Windows"), PathBuf::from);
        let mut c = Command::new(root.join("System32").join(format!("{name}.exe")));
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        c
    };
    #[cfg(not(windows))]
    let mut c = Command::new(format!("/usr/bin/{name}"));
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    c
}

fn curl(url: &str, to: &Path, max: u64, protocol: &str) -> CmdResult<Child> {
    system("curl")
        // -q first: no .curlrc of the user.
        .args(["-q", "--fail", "--silent", "--location", "--max-redirs", "5", "--connect-timeout", "20", "--speed-limit", "500", "--speed-time", "60"])
        .args(["--proto", protocol, "--proto-redir", protocol, "--user-agent", "Dudelino", "--max-filesize", &max.to_string(), "--output"])
        .arg(to)
        .args(["--url", url])
        .spawn()
        .map_err(|e| CmdError::io(&e, "curl"))
}

fn wait(mut child: Child, cancelled: &dyn Fn() -> bool, mut look: impl FnMut()) -> CmdResult<()> {
    loop {
        if cancelled() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(CmdError::new("cancelled", "update"));
        }
        if let Some(s) = child.try_wait().map_err(|e| CmdError::io(&e, "curl"))? {
            return match s.code() {
                Some(0) => Ok(()),
                Some(c @ (22 | 63)) => Err(CmdError::new("bad-response", format!("curl {c}"))),
                Some(23) => Err(CmdError::new("no-space", "curl 23")),
                c => Err(CmdError::new("unreachable", format!("curl {c:?}"))),
            };
        }
        look();
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// Removes the folders in `parent` whose names begin with `prefix`. There is only one Dudelino at a time, so none is in use.
fn remove_all(parent: &Path, prefix: &str) {
    for e in std::fs::read_dir(parent).into_iter().flatten().flatten() {
        if e.file_name().to_string_lossy().starts_with(prefix) && e.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = std::fs::remove_dir_all(e.path());
        }
    }
}

/// A folder of its own, only for this download: what else lies in the download folder must not reach the installer.
fn folder() -> CmdResult<PathBuf> {
    let base = std::env::temp_dir();
    // What earlier updates left behind (the setup of Windows cannot delete itself).
    remove_all(&base, "Dudelino-Update-");
    for n in 0..100u32 {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
        let dir = base.join(format!("Dudelino-Update-{}-{t:x}-{n}", std::process::id()));
        match std::fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(CmdError::io(&e, "folder for the update")),
        }
    }
    Err(CmdError::other("no folder for the update"))
}

fn load(src: &Source, dir: &Path, cancelled: &dyn Fn() -> bool, mut progress: impl FnMut(Progress)) -> CmdResult<Package> {
    let answer = dir.join("release.json");
    wait(curl(&src.api, &answer, 4 * 1024 * 1024, src.protocol)?, cancelled, || {})?;
    let json = std::fs::read(&answer).map_err(|e| CmdError::io(&e, "answer"))?;
    let a = find_asset(&json, FILE, &src.downloads, &src.current)?;
    let file = dir.join(FILE);
    progress(Progress { done: 0, total: a.size });
    wait(curl(&a.url, &file, a.size, src.protocol)?, cancelled, || {
        let done = std::fs::metadata(&file).map_or(0, |m| m.len());
        progress(Progress { done: done.min(a.size), total: a.size });
    })?;
    check(&file, a.size, &a.sha256)?;
    Ok(Package { version: a.version, file, size: a.size, sha256: a.sha256 })
}

fn discard(p: &Package) {
    if let Some(dir) = p.file.parent() {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[cfg(any(windows, target_os = "macos"))]
mod commands {
    use super::*;
    use crate::{beenden, error::blocking};
    use std::sync::atomic::Ordering;
    use tauri::{ipc::Channel, AppHandle, Manager};

    /// Whether this copy can be replaced: installed, and in a place the user may write to.
    #[tauri::command]
    pub fn update_moeglich() -> bool {
        place().is_ok()
    }

    /// Loads and checks the newest version, and says which it is.
    #[tauri::command]
    pub async fn update_laden(app: AppHandle, on_progress: Channel<Progress>) -> CmdResult<String> {
        blocking(move || {
            let state = app.state::<UpdateState>();
            let before = state.cancels.load(Ordering::SeqCst);
            // One at a time. A cancelled one needs a moment to end.
            let mut tries = 0;
            while state.busy.swap(true, Ordering::SeqCst) {
                tries += 1;
                if tries > 20 {
                    return Err(CmdError::new("busy", "update"));
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            let cancelled = || state.cancels.load(Ordering::SeqCst) != before;
            let result = place().and_then(|_| folder()).and_then(|dir| {
                load(&source(), &dir, &cancelled, |p| drop(on_progress.send(p))).inspect_err(|_| drop(std::fs::remove_dir_all(&dir)))
            });
            let result = result.map(|p| {
                let version = p.version.clone();
                if let Some(old) = state.ready.lock().unwrap().replace(p) {
                    discard(&old);
                }
                version
            });
            state.busy.store(false, Ordering::SeqCst);
            result
        })
        .await
    }

    /// Stops loading, or forgets what was loaded.
    #[tauri::command]
    pub fn update_abbrechen(app: AppHandle) {
        let state = app.state::<UpdateState>();
        state.cancels.fetch_add(1, Ordering::SeqCst);
        let old = state.ready.lock().unwrap().take();
        if let Some(p) = old {
            discard(&p);
        }
    }

    /// Puts the loaded version in place of this one, ends the app and starts the new one.
    #[tauri::command]
    pub async fn update_einspielen(app: AppHandle) -> CmdResult<()> {
        blocking(move || {
            let state = app.state::<UpdateState>();
            if beenden::haelt_auf() {
                return Err(CmdError::new("busy", "something is being written"));
            }
            let Some(p) = state.ready.lock().unwrap().take() else {
                return Err(CmdError::other("nothing loaded"));
            };
            // Once more, right before it is used.
            let result = check(&p.file, p.size, &p.sha256).and_then(|()| install(&p));
            match &result {
                Ok(()) => app.exit(0),
                // Stays loaded: the page tries again once the writing is done.
                Err(e) if e.code == "busy" => *state.ready.lock().unwrap() = Some(p),
                Err(_) => discard(&p),
            }
            result
        })
        .await
    }

    /// The folder of the installed program: with the uninstaller of our setup next to it.
    #[cfg(windows)]
    fn place() -> CmdResult<PathBuf> {
        let exe = std::env::current_exe().map_err(|e| CmdError::io(&e, "place"))?;
        let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
        if dir.join("uninstall.exe").is_file() {
            Ok(dir)
        } else {
            Err(CmdError::not_allowed("not installed by the setup"))
        }
    }

    /// The setup itself, with the switches Tauri's own updater uses: only a progress bar (/P), start again (/R), keep
    /// shortcuts and settings (/UPDATE). It waits for nobody, so this program ends right after.
    #[cfg(windows)]
    fn install(p: &Package) -> CmdResult<()> {
        // Again: something may have begun to write while the file was checked.
        if beenden::haelt_auf() {
            return Err(CmdError::new("busy", "something is being written"));
        }
        Command::new(&p.file).args(["/P", "/R", "/UPDATE"]).spawn().map(drop).map_err(|e| CmdError::io(&e, "setup"))
    }

    /// The app's bundle. Started from the dmg, or from the hidden read-only place macOS uses for freshly loaded apps, it
    /// cannot be replaced.
    #[cfg(target_os = "macos")]
    fn place() -> CmdResult<PathBuf> {
        use std::os::unix::ffi::OsStrExt;
        let exe = std::env::current_exe().and_then(|e| e.canonicalize()).map_err(|e| CmdError::io(&e, "place"))?;
        let app = exe.ancestors().nth(3).filter(|a| a.extension().is_some_and(|e| e == "app"));
        let Some(app) = app else { return Err(CmdError::not_allowed("no app bundle")) };
        let writable = |p: &Path| std::ffi::CString::new(p.as_os_str().as_bytes()).is_ok_and(|c| unsafe { libc::access(c.as_ptr(), libc::W_OK) } == 0);
        if app.components().any(|c| c.as_os_str() == "AppTranslocation") || !writable(app) || !app.parent().is_some_and(writable) {
            return Err(CmdError::not_allowed("this place is read-only"));
        }
        Ok(app.to_path_buf())
    }

    #[cfg(target_os = "macos")]
    fn run(cmd: &mut Command, what: &str) -> CmdResult<()> {
        match cmd.status() {
            Ok(s) if s.success() => Ok(()),
            Ok(s) => Err(CmdError::other(format!("{what}: {s}"))),
            Err(e) => Err(CmdError::io(&e, what)),
        }
    }

    #[cfg(target_os = "macos")]
    fn install(p: &Package) -> CmdResult<()> {
        use std::os::unix::process::CommandExt;
        let app = place()?;
        let parent = app.parent().unwrap_or(Path::new("/")).to_path_buf();
        let pid = std::process::id();
        let (new, old) = (parent.join(format!(".Dudelino-neu-{pid}.app")), parent.join(format!(".Dudelino-alt-{pid}.app")));
        let dir = p.file.parent().unwrap_or(Path::new("/")).to_path_buf();
        for left in [".Dudelino-neu-", ".Dudelino-alt-"] {
            remove_all(&parent, left);
        }
        let mount = dir.join("dmg");
        std::fs::create_dir_all(&mount).map_err(|e| CmdError::io(&e, "mount point"))?;
        run(system("hdiutil").args(["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint"]).arg(&mount).arg(&p.file), "hdiutil")?;
        // Beside the app, so that the change itself is only two renames.
        let copied = run(system("ditto").arg(mount.join("Dudelino.app")).arg(&new), "ditto").and_then(|()| right_app(&new, &p.version));
        let _ = system("hdiutil").args(["detach", "-force"]).arg(&mount).status();
        let swapped = copied.and_then(|()| {
            if beenden::haelt_auf() {
                return Err(CmdError::new("busy", "something is being written"));
            }
            // macOS may forbid it (App Management under Privacy & Security); then nothing has changed.
            std::fs::rename(&app, &old).map_err(|e| CmdError::new("update-place", e.to_string()))?;
            std::fs::rename(&new, &app).map_err(|e| {
                let _ = std::fs::rename(&old, &app);
                CmdError::io(&e, "moving the new app")
            })
        });
        if let Err(e) = swapped {
            let _ = std::fs::remove_dir_all(&new);
            return Err(e);
        }
        // Waits for this program to end: a second one would only bring this window forward (one window at a time).
        // `open` right after that can fail, or do nothing, while macOS still counts the old one as running (seen on
        // macOS 15 and 26): so again until the new one runs.
        let start = Command::new("/bin/sh")
            .args(["-c", "n=0; while kill -0 \"$1\" 2>/dev/null && [ $n -lt 300 ]; do sleep 0.2; n=$((n+1)); done; n=0; while [ $n -lt 20 ]; do /usr/bin/open \"$2\"; sleep 1; ps -axo comm= | grep -qF \"$2/Contents/MacOS/\" && break; n=$((n+1)); done; rm -rf \"$3\" \"$4\"", "sh"])
            .arg(pid.to_string())
            .args([&app, &old, &dir])
            .process_group(0)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            // The test program shows what `open` says.
            .stderr(if cfg!(feature = "proben") { Stdio::inherit() } else { Stdio::null() })
            .spawn();
        start.map(drop).map_err(|e| {
            // Back to the old one: without the restart nothing has changed.
            let _ = std::fs::rename(&app, &new);
            let _ = std::fs::rename(&old, &app);
            let _ = std::fs::remove_dir_all(&new);
            CmdError::io(&e, "restart")
        })
    }

    /// The copy is Dudelino in the version the release names, and whole.
    #[cfg(target_os = "macos")]
    fn right_app(app: &Path, version: &str) -> CmdResult<()> {
        let info = |key: &str| {
            let out = system("plutil").args(["-extract", key, "raw", "-o", "-"]).arg(app.join("Contents/Info.plist")).stdout(Stdio::piped()).output();
            out.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default()
        };
        if info("CFBundleIdentifier") != "de.tonuino.dudelino" || info("CFBundleShortVersionString") != version {
            return Err(changed("another app in the dmg"));
        }
        run(system("codesign").args(["--verify", "--deep", "--strict"]).arg(app), "codesign").map_err(|e| changed(e.detail))
    }
}
#[cfg(any(windows, target_os = "macos"))]
pub use commands::*;

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Write, net::TcpListener};

    const SUM: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    fn answer(tag: &str, base: &str, digest: &str, size: u64) -> String {
        format!(r#"{{"tag_name":"{tag}","assets":[{{"name":"other","size":1,"digest":null,"browser_download_url":"{base}{tag}/other"}},{{"name":"{FILE}","size":{size},"digest":{digest},"browser_download_url":"{base}{tag}/{FILE}"}}]}}"#)
    }

    fn code(json: &str, current: &str) -> &'static str {
        find_asset(json.as_bytes(), FILE, DOWNLOADS, current).err().map_or("ok", |e| e.code)
    }

    #[test]
    fn takes_only_a_newer_release_with_a_checksum_from_the_right_place() {
        let good = format!("\"sha256:{SUM}\"");
        let a = find_asset(answer("v0.10.0", DOWNLOADS, &good, 3).as_bytes(), FILE, DOWNLOADS, "0.6.4").unwrap();
        assert_eq!((a.version.as_str(), a.size, a.sha256.as_str()), ("0.10.0", 3, SUM));
        assert_eq!(code(&answer("v0.6.4", DOWNLOADS, &good, 3), "0.6.4"), "update-none");
        assert_eq!(code(&answer("v0.6.3", DOWNLOADS, &good, 3), "0.6.4"), "update-none");
        assert_eq!(code(&answer("v0.7.0-beta", DOWNLOADS, &good, 3), "0.6.4"), "bad-response");
        assert_eq!(code(&answer("v0.7.0", DOWNLOADS, "null", 3), "0.6.4"), "update-altered");
        assert_eq!(code(&answer("v0.7.0", DOWNLOADS, "\"md5:1234\"", 3), "0.6.4"), "update-altered");
        assert_eq!(code(&answer("v0.7.0", DOWNLOADS, &good, MAX_SIZE + 1), "0.6.4"), "update-altered");
        for base in ["https://github.com/other/dudelino/releases/download/", "http://github.com/FrEhsp/dudelino/releases/download/"] {
            assert_eq!(code(&answer("v0.7.0", base, &good, 3), "0.6.4"), "update-altered");
        }
        assert_eq!(code("{\"message\":\"rate limit\"}", "0.6.4"), "bad-response");
    }

    /// Not `folder()`: that clears away the others, and tests run side by side.
    fn own(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dudelino-probe-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Answers `/latest` with `json` and everything else with `file`.
    fn serve(json: impl Fn(&str) -> String, file: &'static [u8]) -> String {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        let json = json(&format!("{base}/"));
        std::thread::spawn(move || {
            for mut s in l.incoming().flatten() {
                let mut buf = [0u8; 2048];
                let n = s.read(&mut buf).unwrap_or(0);
                let body = if String::from_utf8_lossy(&buf[..n]).starts_with("GET /latest ") { json.as_bytes() } else { file };
                let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = s.write_all(body);
            }
        });
        base
    }

    fn try_load(json: impl Fn(&str) -> String, file: &'static [u8], cancel: bool) -> CmdResult<Vec<u8>> {
        let base = serve(json, file);
        let src = Source { api: format!("{base}/latest"), downloads: format!("{base}/"), current: "0.6.4".into(), protocol: "=http" };
        let dir = own("load");
        let r = load(&src, &dir, &|| cancel, |_| {}).map(|p| std::fs::read(&p.file).unwrap());
        std::fs::remove_dir_all(dir).unwrap();
        r
    }

    #[test]
    fn a_changed_file_is_refused() {
        let good = |base: &str| answer("v0.7.0", base, &format!("\"sha256:{SUM}\""), 3);
        assert_eq!(try_load(good, b"abc", false).unwrap(), b"abc");
        assert_eq!(try_load(good, b"abd", false).unwrap_err().code, "update-altered");
        assert_eq!(try_load(good, b"ab", false).unwrap_err().code, "update-altered");
        // Longer than announced: curl stops at the size.
        assert_eq!(try_load(good, b"abcabcabc", false).unwrap_err().code, "bad-response");
        assert_eq!(try_load(good, b"abc", true).unwrap_err().code, "cancelled");
    }

    #[test]
    fn plain_http_is_refused_by_the_real_source() {
        let base = serve(|_| String::new(), b"abc");
        let dir = own("http");
        let r = wait(curl(&base, &dir.join("x"), 10, source().protocol).unwrap(), &|| false, || {});
        std::fs::remove_dir_all(dir).unwrap();
        assert!(r.is_err());
    }
}
