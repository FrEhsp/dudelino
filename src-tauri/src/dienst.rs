//! "Dienst": the same backend commands without a visible window, for the
//! GTK version of Dudelino (GJS). It reads one request per line on
//! stdin and answers on stdout; events go out the same way.
//!
//! Request:  {"id":1,"cmd":"fs_list","args":{...}}              JSON arguments
//!           {"id":2,"cmd":"fs_write","raw":"<base64>","headers":{...}}  raw body
//! Answer:   \x1eD {"id":1,"ok":<json>}  or  {"id":1,"raw":"<base64>"}  or  {"id":1,"err":<json>}
//! Event:    \x1eD {"event":"volumes-changed","payload":<json>}
//!
//! - Big raw bodies go through files in a folder both sides know (EXCHANGE_ENV,
//!   in memory), which is many times faster than base64 through the pipe:
//!   "rawDatei":"<path>" in place of "raw". Whoever reads the answer removes the
//!   file; the app also removes those of its requests. Without the folder, or
//!   when it is full, everything goes through the pipe.
//! - A line the service cannot read is answered with an error too ("id" null
//!   when none was found in it); it is never carried out in part.
//! - A lost answer: the app sends the same request with the same id again. The
//!   service never carries an id out twice; it repeats the answer, or stays
//!   silent while the command still runs. "ab":<n> in a request says that every
//!   id below n was answered and received, so those answers are forgotten.
//! - Commands that write run at the same time only for different places: for one
//!   path (and what lies below it) they run in the order they were sent.
//! - The end of the input quits the service. Writes that run are finished first
//!   (EXIT_WAIT at most), uploads nobody can finish any more are removed.
//!
//! The file dialogs live in the GTK app; it hands the chosen paths over with
//! dienst_pick_files / dienst_pick_folder / dienst_save, which allow them
//! like the native dialogs do (see pick.rs).

use crate::error::{CmdError, CmdResult};
use crate::pick::{walk, PickedFile, PickedFolder};
use crate::util::{name_text, path_from, path_text};
use crate::SharedState;
use base64::Engine;
use std::collections::BTreeMap;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponse, InvokeResponseBody};
use tauri::webview::InvokeRequest;
use tauri::{Listener, Manager, State};

/// Lines on stdout that belong to the protocol start with this; everything else is log output.
const MARK: &str = "\u{1e}D ";

/// Where the page of the hidden window lives, as Tauri names it on each system. Commands
/// "from" any other address count as a foreign page's and are all refused.
const PAGE: &str = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };

/// How long the end of the input waits for running writes, and then for cancelled copies.
const EXIT_WAIT: Duration = Duration::from_secs(30);
const CANCEL_WAIT: Duration = Duration::from_secs(3);

/// Answers kept for a repeated request when the app never says what it received.
const KEPT_ANSWERS: usize = 512;
const KEPT_BYTES: usize = 64 * 1024 * 1024;

/// The folder for big raw bodies, made by the app that starts the service.
const EXCHANGE_ENV: &str = "DUDELINO_AUSTAUSCH";
/// Raw bodies from this size on go through a file.
const EXCHANGE_FROM: usize = 32 * 1024;

fn exchange_dir() -> Option<&'static Path> {
    static DIR: OnceLock<Option<PathBuf>> = OnceLock::new();
    DIR.get_or_init(|| std::env::var_os(EXCHANGE_ENV).map(PathBuf::from).filter(|p| p.is_absolute() && p.is_dir())).as_deref()
}

/// A raw answer as a file; None: it goes through the pipe.
fn hand_over(dir: Option<&Path>, bytes: &[u8]) -> Option<String> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let dir = dir.filter(|_| bytes.len() >= EXCHANGE_FROM)?;
    let path = dir.join(format!("a{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    if std::fs::write(&path, bytes).is_err() {
        let _ = std::fs::remove_file(&path);
        return None;
    }
    Some(path.to_string_lossy().into_owned())
}

/// The bytes of a request that came as a file: only from the folder for it.
fn taken_over(dir: Option<&Path>, path: &str) -> CmdResult<Vec<u8>> {
    let p = Path::new(path);
    if dir.is_none() || p.parent() != dir {
        return Err(CmdError::not_allowed("rawDatei is not in the exchange folder"));
    }
    std::fs::read(p).map_err(|e| CmdError::io(&e, path))
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

fn send(out: &Mutex<std::io::Stdout>, line: &str) {
    let mut o = lock(out);
    let _ = writeln!(o, "{MARK}{line}");
    let _ = o.flush();
}

/* ------------------------------------------------------------ requests */

#[derive(Debug)]
struct Line {
    /// The id as JSON; Null when the line carries none.
    id: serde_json::Value,
    cmd: String,
    body: Body,
    headers: Vec<(String, String)>,
    /// Every id below this one was answered and received.
    received_below: Option<u64>,
}

#[derive(Debug)]
enum Body {
    Raw(Vec<u8>),
    Json(serde_json::Value),
}

/// The number after `"id":` in a line that is not valid JSON, so its answer finds the command.
fn id_in(text: &str) -> serde_json::Value {
    let digits = text.find("\"id\"").and_then(|at| {
        let rest = text[at + 4..].trim_start().strip_prefix(':')?.trim_start();
        rest.split(|c: char| !c.is_ascii_digit()).next()?.parse::<u64>().ok()
    });
    digits.map_or(serde_json::Value::Null, |n| n.into())
}

/// Reads one line; Err: the id to answer to (or Null) and what is wrong.
fn parse_line(bytes: &[u8], exchange: Option<&Path>) -> Result<Line, (serde_json::Value, CmdError)> {
    let text = std::str::from_utf8(bytes).map_err(|e| (id_in(&String::from_utf8_lossy(bytes)), CmdError::invalid(format!("request is not UTF-8: {e}"))))?;
    let mut req: serde_json::Value = serde_json::from_str(text).map_err(|e| (id_in(text), CmdError::invalid(format!("request is not JSON: {e}"))))?;
    let id = req["id"].clone();
    let Some(cmd) = req["cmd"].as_str().map(str::to_string) else { return Err((id, CmdError::invalid("request without a command"))) };
    let body = match req.get_mut("raw").map(serde_json::Value::take) {
        Some(serde_json::Value::String(b)) => match base64::engine::general_purpose::STANDARD.decode(b) {
            Ok(bytes) => Body::Raw(bytes),
            Err(e) => return Err((id, CmdError::invalid(format!("raw is not base64: {e}")))),
        },
        Some(_) => return Err((id, CmdError::invalid("raw is not a string"))),
        None if req.get("rawDatei").is_some() => match req["rawDatei"].as_str().ok_or_else(|| CmdError::invalid("rawDatei is not a string")).and_then(|p| taken_over(exchange, p)) {
            Ok(bytes) => Body::Raw(bytes),
            Err(e) => return Err((id, e)),
        },
        None => Body::Json(req.get_mut("args").map(serde_json::Value::take).unwrap_or(serde_json::json!({}))),
    };
    let headers = req["headers"].as_object().map(|h| h.iter().filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string()))).collect()).unwrap_or_default();
    Ok(Line { id, cmd, body, headers, received_below: req["ab"].as_u64() })
}

/* ------------------------------------------------------------- answers */

enum Known {
    /// Not seen before: carry it out.
    New,
    Running,
    Answered(Arc<str>),
    /// Answered, but the answer is not kept any more.
    Dropped,
}

/// What became of the ids of numbered requests.
#[derive(Default)]
struct Answers {
    /// None: still running or dropped (`dropped`).
    seen: BTreeMap<u64, Option<Arc<str>>>,
    dropped: BTreeMap<u64, ()>,
    bytes: usize,
}

impl Answers {
    fn ask(&mut self, id: u64) -> Known {
        if self.dropped.contains_key(&id) {
            return Known::Dropped;
        }
        match self.seen.get(&id) {
            Some(Some(a)) => Known::Answered(a.clone()),
            Some(None) => Known::Running,
            None => {
                self.seen.insert(id, None);
                Known::New
            }
        }
    }

    fn keep(&mut self, id: u64, answer: Arc<str>) {
        let Some(slot) = self.seen.get_mut(&id) else { return };
        self.bytes += answer.len();
        *slot = Some(answer);
        // An app that never says what it received: the oldest answers go, their ids stay known.
        while self.seen.len() > KEPT_ANSWERS || self.bytes > KEPT_BYTES {
            let Some((old, len)) = self.seen.iter().find(|(k, a)| **k != id && a.is_some()).map(|(k, a)| (*k, a.as_ref().map_or(0, |a| a.len()))) else { break };
            self.seen.remove(&old);
            self.bytes -= len;
            self.dropped.insert(old, ());
        }
        while self.dropped.len() > 20 * KEPT_ANSWERS {
            self.dropped.pop_first();
        }
    }

    fn received_below(&mut self, first: u64) {
        let open = self.seen.split_off(&first);
        let old = std::mem::replace(&mut self.seen, open);
        for (id, a) in old {
            match a {
                Some(a) => self.bytes -= a.len(),
                // Still running although the app thinks otherwise: not to be carried out again.
                None => {
                    self.seen.insert(id, None);
                }
            }
        }
        self.dropped = self.dropped.split_off(&first);
    }
}

/* --------------------------------------------------------------- order */

/// The places a command writes to. None: it writes nothing the end of the service has to wait for.
fn writes_to(line: &Line) -> Option<Vec<String>> {
    let arg = |key: &str| match &line.body {
        Body::Json(a) => a[key].as_str().map(place),
        Body::Raw(_) => None,
    };
    let header = |key: &str| line.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).and_then(|(_, v)| crate::util::percent_decode(v)).map(|p| place(&p));
    let places = match line.cmd.as_str() {
        "fs_write" | "fs_write_chunk" => vec![header("x-path")],
        "fs_write_finish" | "fs_write_abort" | "fs_mkdir" | "fs_remove" | "fs_temp_remove" | "print_pdf" => vec![arg("path")],
        "fs_rename" | "fs_copy" => vec![arg("from"), arg("to")],
        "fs_make_writable" => vec![arg("root")],
        "volume_eject" | "volume_fix_access" => vec![arg("mountPath")],
        "sources_cache_write" | "serial_write" | "nfc_write" => vec![],
        _ => return None,
    };
    Some(places.into_iter().flatten().collect())
}

/// A path as a key: one kind of separator, none at the end, no difference between
/// upper and lower case (FAT, Windows and macOS make none).
fn place(path: &str) -> String {
    path.replace('\\', "/").trim_end_matches('/').to_lowercase()
}

fn overlap(a: &str, b: &str) -> bool {
    let (short, long) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    long.strip_prefix(short).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

/// A write under way: its number and the paths it touches.
type Touched = (u64, Vec<String>);

/// The writes under way, in the order they were sent.
#[derive(Default)]
struct Order {
    list: Mutex<(u64, Vec<Touched>)>,
    changed: Condvar,
}

/// A place in the order, given up when dropped.
struct Turn {
    order: Arc<Order>,
    no: u64,
}

impl Order {
    /// Called by the one thread that reads the requests, so the order is that of the lines.
    fn enter(self: &Arc<Self>, places: Vec<String>) -> Turn {
        let mut l = lock(&self.list);
        l.0 += 1;
        let no = l.0;
        l.1.push((no, places));
        Turn { order: self.clone(), no }
    }

    /// Waits until nothing is under way; false after `max`.
    fn wait_empty(&self, max: Duration) -> bool {
        let until = Instant::now() + max;
        let mut l = lock(&self.list);
        while !l.1.is_empty() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            l = self.changed.wait_timeout(l, left).unwrap_or_else(|p| p.into_inner()).0;
        }
        true
    }
}

impl Turn {
    /// Waits for every earlier write to the same place, to a folder above it or to something below it.
    fn wait(&self) {
        let mut l = lock(&self.order.list);
        loop {
            let blocked = {
                let mine = l.1.iter().find(|(n, _)| *n == self.no).map(|(_, p)| p.as_slice()).unwrap_or(&[]);
                l.1.iter().take_while(|(n, _)| *n < self.no).any(|(_, p)| p.iter().any(|a| mine.iter().any(|b| overlap(a, b))))
            };
            if !blocked {
                return;
            }
            l = self.order.changed.wait(l).unwrap_or_else(|p| p.into_inner());
        }
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        lock(&self.order.list).1.retain(|(n, _)| *n != self.no);
        self.order.changed.notify_all();
    }
}

/* ------------------------------------------------------------ commands */

fn picked(path: &Path) -> CmdResult<PickedFile> {
    let meta = std::fs::metadata(path).map_err(|e| CmdError::io(&e, path.display()))?;
    Ok(PickedFile {
        path: path_text(path),
        name: path.file_name().map(name_text).unwrap_or_default(),
        size: meta.len(),
        relative_path: None,
    })
}

#[tauri::command]
pub fn dienst_pick_files(state: State<'_, SharedState>, paths: Vec<String>) -> CmdResult<Vec<PickedFile>> {
    let mut out = Vec::new();
    for p in paths {
        let path = path_from(&p);
        state.access.grant_file(&path, false)?;
        out.push(picked(&path)?);
    }
    Ok(out)
}

#[tauri::command]
pub fn dienst_pick_folder(state: State<'_, SharedState>, path: String, purpose: String, extensions: Option<Vec<String>>) -> CmdResult<PickedFolder> {
    let write = match purpose.as_str() {
        "card" => true,
        "import" => false,
        other => return Err(CmdError::invalid(format!("unknown purpose {other}"))),
    };
    let path = path_from(&path);
    state.access.grant_tree(&path, write)?;
    let files = if write { None } else { Some(walk(&path, &extensions.unwrap_or_default())?) };
    Ok(PickedFolder {
        name: path.file_name().map(name_text).unwrap_or_else(|| path.to_string_lossy().into_owned()),
        path: path_text(&path),
        files,
    })
}

#[tauri::command]
pub fn dienst_save(state: State<'_, SharedState>, path: String) -> CmdResult<String> {
    let path = PathBuf::from(path);
    state.access.grant_new_file(&path)?;
    Ok(path.to_string_lossy().into_owned())
}

/// Files dropped onto the GTK window: noted like a drop onto the WebView, then drop_resolve reads them.
#[tauri::command]
pub fn dienst_drop(state: State<'_, SharedState>, paths: Vec<String>) {
    let paths: Vec<PathBuf> = paths.iter().map(|p| path_from(p)).collect();
    state.access.note_dropped(&paths);
}

/// After a restart the app hands back the temp files it still uses (fs_temp_file, cd_read): only
/// existing files of the app's own folders.
#[tauri::command]
pub fn dienst_temp(state: State<'_, SharedState>, path: String) -> CmdResult<()> {
    let dir = std::fs::canonicalize(crate::fsops::temp_dir()).unwrap_or_else(|_| crate::fsops::temp_dir());
    let file = std::fs::canonicalize(&path).map_err(|e| CmdError::io(&e, &path))?;
    if !(file.starts_with(&dir) || crate::cd::is_ours(&file)) || !file.is_file() {
        return Err(CmdError::not_allowed("not a temp file"));
    }
    state.access.grant_file(&file, true).map(|_| ())
}

/* ------------------------------------------------------------- service */

/// Linux: room for whole pieces of a file in the pipes to the app, so neither side waits for the
/// other every 64 KB. Without the right to it the pipe stays as it is.
fn widen_pipes() {
    #[cfg(target_os = "linux")]
    for fd in [libc::STDIN_FILENO, libc::STDOUT_FILENO] {
        // SAFETY: plain syscall; on anything but a pipe it only fails.
        unsafe {
            libc::fcntl(fd, libc::F_SETPIPE_SZ, 1 << 20);
        }
    }
}

fn answer_json(id: &serde_json::Value, r: InvokeResponse, exchange: Option<&Path>) -> serde_json::Value {
    match r {
        InvokeResponse::Ok(InvokeResponseBody::Json(j)) => serde_json::json!({ "id": id, "ok": serde_json::from_str::<serde_json::Value>(&j).unwrap_or(serde_json::Value::Null) }),
        InvokeResponse::Ok(InvokeResponseBody::Raw(b)) if b.len() >= EXCHANGE_FROM && exchange.is_some() => match hand_over(exchange, &b) {
            Some(path) => serde_json::json!({ "id": id, "rawDatei": path }),
            None => answer_json(id, InvokeResponse::Ok(InvokeResponseBody::Raw(b)), None),
        },
        InvokeResponse::Ok(InvokeResponseBody::Raw(b)) => serde_json::json!({ "id": id, "raw": base64::engine::general_purpose::STANDARD.encode(b) }),
        InvokeResponse::Err(e) => serde_json::json!({ "id": id, "err": e.0 }),
    }
}

pub fn serve(app: &tauri::AppHandle) {
    widen_pipes();
    let out = Arc::new(Mutex::new(std::io::stdout()));
    for ev in [crate::volumes::EVENT_VOLUMES_CHANGED, crate::audio::EVENT_AUDIO_PROGRESS, crate::fsops::EVENT_COPY_PROGRESS, crate::player::EVENT_PLAYER, crate::cd::EVENT_CD_PROGRESS] {
        let o = out.clone();
        app.listen_any(ev, move |e| {
            let payload: serde_json::Value = serde_json::from_str(e.payload()).unwrap_or(serde_json::Value::Null);
            send(&o, &serde_json::json!({ "event": ev, "payload": payload }).to_string());
        });
    }
    let window = app.get_webview_window("main").expect("window main");
    // Never on screen: the GTK app is the only window.
    let _ = window.hide();
    let key = app.invoke_key().to_string();
    let handle = app.clone();
    std::thread::spawn(move || {
        let answers = Arc::new(Mutex::new(Answers::default()));
        let order = Arc::new(Order::default());
        let mut stdin = std::io::stdin().lock();
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match stdin.read_until(b'\n', &mut buf) {
                Ok(n) if n > 0 => {}
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                _ => break,
            }
            if buf.iter().all(u8::is_ascii_whitespace) {
                continue;
            }
            let line = match parse_line(&buf, exchange_dir()) {
                Ok(line) => line,
                Err((id, e)) => {
                    send(&out, &serde_json::json!({ "id": id, "err": e }).to_string());
                    continue;
                }
            };
            let no = line.id.as_u64();
            if let Some(no) = no {
                let mut a = lock(&answers);
                if let Some(first) = line.received_below {
                    a.received_below(first);
                }
                match a.ask(no) {
                    Known::New => {}
                    Known::Running => continue,
                    Known::Answered(text) => {
                        drop(a);
                        send(&out, &text);
                        continue;
                    }
                    Known::Dropped => {
                        drop(a);
                        send(&out, &serde_json::json!({ "id": no, "err": CmdError::other("the answer is not kept any more") }).to_string());
                        continue;
                    }
                }
            }
            let turn = writes_to(&line).map(|places| order.enter(places));
            let mut headers = tauri::http::HeaderMap::new();
            for (k, v) in &line.headers {
                if let (Ok(n), Ok(val)) = (tauri::http::HeaderName::from_bytes(k.as_bytes()), tauri::http::HeaderValue::from_str(v)) {
                    headers.insert(n, val);
                }
            }
            let request = InvokeRequest {
                cmd: line.cmd,
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: PAGE.parse().unwrap(),
                body: match line.body {
                    Body::Raw(b) => InvokeBody::Raw(b),
                    Body::Json(j) => InvokeBody::Json(j),
                },
                headers,
                invoke_key: key.clone(),
            };
            let (o, w, answers, id) = (out.clone(), window.clone(), answers.clone(), line.id);
            std::thread::spawn(move || {
                if let Some(t) = &turn {
                    t.wait();
                }
                let (tx, rx) = std::sync::mpsc::sync_channel(1);
                // A command that panics fails alone; the service and everybody else go on.
                let ran = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| w.as_ref().clone().on_message(request, Box::new(move |_w, _c, r, _cb, _err| { let _ = tx.send(r); }))));
                let answer = match ran.ok().and_then(|()| rx.recv().ok()) {
                    Some(r) => answer_json(&id, r, exchange_dir()),
                    None => serde_json::json!({ "id": id, "err": CmdError::other("the command stopped without an answer") }),
                };
                // The next write to this place may start; the order of the answers says nothing.
                drop(turn);
                let text: Arc<str> = answer.to_string().into();
                if let Some(no) = no {
                    lock(&answers).keep(no, text.clone());
                }
                send(&o, &text);
            });
        }
        // The input ended: the app is gone. What it asked to write is still written.
        let state = handle.state::<SharedState>().inner().clone();
        state.player.close_all();
        if !order.wait_empty(EXIT_WAIT) {
            state.copies.cancel_all();
            order.wait_empty(CANCEL_WAIT);
        }
        state.writes.discard_all();
        // The app that made it is gone.
        if let Some(dir) = exchange_dir() {
            let _ = std::fs::remove_dir_all(dir);
        }
        handle.exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(text: &str) -> Line {
        parse_line(text.as_bytes(), None).unwrap()
    }

    #[test]
    fn big_raw_bodies_go_through_files() {
        let dir = std::env::temp_dir().join(format!("dienst-austausch-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let big = vec![7u8; EXCHANGE_FROM];
        let raw = |b: &[u8]| InvokeResponse::Ok(InvokeResponseBody::Raw(b.to_vec()));
        let a = answer_json(&1.into(), raw(&big), Some(&dir));
        let path = a["rawDatei"].as_str().unwrap().to_string();
        assert_eq!(std::fs::read(&path).unwrap(), big);
        // Small ones, and all without the folder or when it is gone, through the pipe.
        assert!(answer_json(&1.into(), raw(&big[1..]), Some(&dir))["raw"].is_string());
        assert!(answer_json(&1.into(), raw(&big), None)["raw"].is_string());
        assert!(answer_json(&1.into(), raw(&big), Some(&dir.join("weg")))["raw"].is_string());
        // And back: only files of the folder.
        let ask = |p: &str| serde_json::json!({ "id": 5, "cmd": "fs_write", "rawDatei": p }).to_string();
        assert!(matches!(parse_line(ask(&path).as_bytes(), Some(&dir)).unwrap().body, Body::Raw(b) if b == big));
        assert_eq!(parse_line(ask("/etc/passwd").as_bytes(), Some(&dir)).unwrap_err().1.code, "not-allowed");
        assert_eq!(parse_line(ask(&path).as_bytes(), None).unwrap_err().1.code, "not-allowed");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_line_it_cannot_read_is_answered_and_not_carried_out() {
        let (id, e) = parse_line(br#"{"id":9998,"cmd":"fs_write","raw":"abc","headers":{}}"#, None).unwrap_err();
        assert_eq!((id, e.code), (9998.into(), "invalid-argument"));
        let (id, e) = parse_line(br#"{"id":9999,"cmd":"#, None).unwrap_err();
        assert_eq!((id, e.code), (9999.into(), "invalid-argument"));
        let (id, _) = parse_line(b"{\"id\": 9997,\"cmd\":\"x\",\"args\":{\"x\":\"\xff\"}}", None).unwrap_err();
        assert_eq!(id, 9997);
        assert_eq!(parse_line(b"rubbish", None).unwrap_err().0, serde_json::Value::Null);
        assert_eq!(parse_line(br#"{"id":3}"#, None).unwrap_err().0, 3);
        assert_eq!(parse_line(br#"{"id":4,"cmd":"x","raw":7}"#, None).unwrap_err().0, 4);
    }

    #[test]
    fn reads_arguments_and_raw_bodies() {
        let l = line(r#"{"id":1,"cmd":"fs_list","args":{"path":"/x"},"ab":1}"#);
        assert!(matches!(&l.body, Body::Json(j) if j["path"] == "/x"));
        assert_eq!((l.cmd.as_str(), l.received_below), ("fs_list", Some(1)));
        let l = line(r#"{"id":2,"cmd":"fs_write","raw":"YWJj","headers":{"x-path":"%2Fx"}}"#);
        assert!(matches!(&l.body, Body::Raw(b) if b == b"abc"));
        assert_eq!(l.headers, [("x-path".to_string(), "%2Fx".to_string())]);
        assert!(matches!(&line(r#"{"id":2,"cmd":"x"}"#).body, Body::Json(j) if j == &serde_json::json!({})));
    }

    #[test]
    fn repeats_an_answer_instead_of_running_twice() {
        let mut a = Answers::default();
        assert!(matches!(a.ask(1), Known::New));
        assert!(matches!(a.ask(1), Known::Running));
        a.keep(1, "one".into());
        assert!(matches!(a.ask(1), Known::Answered(t) if &*t == "one"));
        // What the app received is forgotten, what still runs is not.
        assert!(matches!(a.ask(2), Known::New));
        assert!(matches!(a.ask(3), Known::New));
        a.keep(3, "three".into());
        a.received_below(3);
        assert_eq!(a.bytes, 5);
        assert!(matches!(a.ask(2), Known::Running));
        assert!(matches!(a.ask(3), Known::Answered(_)));
    }

    #[test]
    fn answers_nobody_confirms_do_not_pile_up() {
        let mut a = Answers::default();
        for id in 0..(KEPT_ANSWERS as u64 + 10) {
            assert!(matches!(a.ask(id), Known::New));
            a.keep(id, "x".into());
        }
        assert_eq!(a.seen.len(), KEPT_ANSWERS);
        assert!(matches!(a.ask(0), Known::Dropped), "an old id is still not carried out again");
        let big: Arc<str> = "y".repeat(KEPT_BYTES).into();
        assert!(matches!(a.ask(9000), Known::New));
        a.keep(9000, big);
        assert_eq!(a.seen.len(), 1);
        assert!(matches!(a.ask(9000), Known::Answered(_)));
    }

    #[test]
    fn knows_where_a_command_writes() {
        assert_eq!(writes_to(&line(r#"{"id":1,"cmd":"fs_list","args":{"path":"/K"}}"#)), None);
        assert_eq!(writes_to(&line(r#"{"id":1,"cmd":"fs_mkdir","args":{"path":"/K/01/"}}"#)), Some(vec!["/k/01".into()]));
        assert_eq!(writes_to(&line(r#"{"id":1,"cmd":"fs_rename","args":{"from":"E:\\01\\A.mp3","to":"E:\\02"}}"#)), Some(vec!["e:/01/a.mp3".into(), "e:/02".into()]));
        assert_eq!(writes_to(&line(r#"{"id":1,"cmd":"fs_write_chunk","raw":"","headers":{"x-path":"%2FK%2F%C3%9C.mp3"}}"#)), Some(vec!["/k/ü.mp3".into()]));
        assert!(overlap("/k", "/k/01/001.mp3") && overlap("/k/01", "/k/01"));
        assert!(!overlap("/k/01", "/k/011") && !overlap("/k/01", "/k/02"));
    }

    #[test]
    fn writes_to_one_place_run_in_the_order_they_were_sent() {
        let order = Arc::new(Order::default());
        let log = Arc::new(Mutex::new(Vec::new()));
        // The first of each place is slow: without the order the later ones would overtake it.
        let threads: Vec<_> = [("/k/01/a", 60, "a1"), ("/k/01/a", 0, "a2"), ("/k/02", 0, "b"), ("/k/01", 0, "a3")]
            .into_iter()
            .map(|(p, ms, name)| {
                let (turn, log) = (order.enter(vec![p.to_string()]), log.clone());
                std::thread::spawn(move || {
                    turn.wait();
                    std::thread::sleep(Duration::from_millis(ms));
                    lock(&log).push(name);
                })
            })
            .collect();
        assert!(!order.wait_empty(Duration::from_millis(5)));
        assert!(order.wait_empty(Duration::from_secs(5)));
        for t in threads {
            t.join().unwrap();
        }
        assert_eq!(*lock(&log), ["b", "a1", "a2", "a3"]);
    }

    #[test]
    fn the_page_address_is_the_one_tauri_uses_here() {
        assert_eq!(PAGE, if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" });
        assert!(PAGE.parse::<tauri::Url>().is_ok());
    }
}
