//! "Dienst": the same backend commands without a visible window, for the
//! GTK version of TonUINO Studio (GJS). It reads one request per line on
//! stdin and answers on stdout; events go out the same way.
//!
//! Request:  {"id":1,"cmd":"fs_list","args":{...}}              JSON arguments
//!           {"id":2,"cmd":"fs_write","raw":"<base64>","headers":{...}}  raw body
//! Answer:   \x1eD {"id":1,"ok":<json>}  or  {"id":1,"raw":"<base64>"}  or  {"id":1,"err":<json>}
//! Event:    \x1eD {"event":"volumes-changed","payload":<json>}
//!
//! The file dialogs live in the GTK app; it hands the chosen paths over with
//! dienst_pick_files / dienst_pick_folder / dienst_save, which allow them
//! like the native dialogs do (see pick.rs).

use crate::error::{CmdError, CmdResult};
use crate::pick::{walk, PickedFile, PickedFolder};
use crate::SharedState;
use base64::Engine;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponse, InvokeResponseBody};
use tauri::webview::InvokeRequest;
use tauri::{Listener, Manager, State};

/// Lines on stdout that belong to the protocol start with this; everything else is log output.
const MARK: &str = "\u{1e}D ";

fn send(out: &Arc<Mutex<std::io::Stdout>>, v: serde_json::Value) {
    let mut o = out.lock().unwrap();
    let _ = writeln!(o, "{MARK}{v}");
    let _ = o.flush();
}

fn picked(path: &Path) -> CmdResult<PickedFile> {
    let meta = std::fs::metadata(path).map_err(|e| CmdError::io(&e, path.display()))?;
    Ok(PickedFile {
        path: path.to_string_lossy().into_owned(),
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        size: meta.len(),
        relative_path: None,
    })
}

#[tauri::command]
pub fn dienst_pick_files(state: State<'_, SharedState>, paths: Vec<String>) -> CmdResult<Vec<PickedFile>> {
    let mut out = Vec::new();
    for p in paths {
        let path = PathBuf::from(p);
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
    let path = PathBuf::from(path);
    state.access.grant_tree(&path, write)?;
    let files = if write { None } else { Some(walk(&path, &extensions.unwrap_or_default())?) };
    Ok(PickedFolder {
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string_lossy().into_owned()),
        path: path.to_string_lossy().into_owned(),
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
    let paths: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    state.access.note_dropped(&paths);
}

pub fn serve(app: &tauri::AppHandle) {
    let out = Arc::new(Mutex::new(std::io::stdout()));
    for ev in [crate::volumes::EVENT_VOLUMES_CHANGED, crate::audio::EVENT_AUDIO_PROGRESS, crate::fsops::EVENT_COPY_PROGRESS, crate::player::EVENT_PLAYER] {
        let o = out.clone();
        app.listen_any(ev, move |e| {
            let payload: serde_json::Value = serde_json::from_str(e.payload()).unwrap_or(serde_json::Value::Null);
            send(&o, serde_json::json!({ "event": ev, "payload": payload }));
        });
    }
    let window = app.get_webview_window("main").expect("window main");
    // Never on screen: the GTK app is the only window (Audit 0.4.5, A1).
    let _ = window.hide();
    let key = app.invoke_key().to_string();
    let handle = app.clone();
    std::thread::spawn(move || {
        let stdin = std::io::stdin();
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            let Ok(req) = serde_json::from_str::<serde_json::Value>(&line) else { continue };
            let id = req["id"].clone();
            let cmd = req["cmd"].as_str().unwrap_or_default().to_string();
            let body = match req["raw"].as_str() {
                Some(b) => InvokeBody::Raw(base64::engine::general_purpose::STANDARD.decode(b).unwrap_or_default()),
                None => InvokeBody::Json(req.get("args").cloned().unwrap_or(serde_json::json!({}))),
            };
            let mut headers = tauri::http::HeaderMap::new();
            if let Some(h) = req["headers"].as_object() {
                for (k, v) in h {
                    if let (Ok(n), Some(Ok(val))) = (tauri::http::HeaderName::from_bytes(k.as_bytes()), v.as_str().map(tauri::http::HeaderValue::from_str)) {
                        headers.insert(n, val);
                    }
                }
            }
            let request = InvokeRequest {
                cmd,
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: "tauri://localhost".parse().unwrap(),
                body,
                headers,
                invoke_key: key.clone(),
            };
            let o = out.clone();
            let w = window.clone();
            std::thread::spawn(move || {
                let (tx, rx) = std::sync::mpsc::sync_channel(1);
                w.as_ref().clone().on_message(request, Box::new(move |_w, _c, r, _cb, _err| { let _ = tx.send(r); }));
                let answer = match rx.recv() {
                    Ok(InvokeResponse::Ok(InvokeResponseBody::Json(j))) => serde_json::json!({ "id": id, "ok": serde_json::from_str::<serde_json::Value>(&j).unwrap_or(serde_json::Value::Null) }),
                    Ok(InvokeResponse::Ok(InvokeResponseBody::Raw(b))) => serde_json::json!({ "id": id, "raw": base64::engine::general_purpose::STANDARD.encode(b) }),
                    Ok(InvokeResponse::Err(e)) => serde_json::json!({ "id": id, "err": e.0 }),
                    Err(_) => serde_json::json!({ "id": id, "err": "no answer" }),
                };
                send(&o, answer);
            });
        }
        // stdin closed: the GTK app is gone.
        handle.exit(0);
    });
}
