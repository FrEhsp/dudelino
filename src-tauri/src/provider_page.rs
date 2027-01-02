//! The page of a title that only ARD Sounds has, in a window of the app ("Bei ARD Sounds laden").
//!
//! The family clicks the page's own button "Herunterladen", as in the browser. The page hands out the file by opening
//! its address; the window hands that address back, and the app loads it like any other title of "Entdecken"
//! (sources_net.rs, the same list of hosts). Nothing is read from the page and nothing is clicked for the family.
//!
//! The page is a foreign one: no capability names this window and Tauri refuses commands from remote addresses, it gets
//! no microphone, keeps no data (incognito), and further windows of it open in the browser.
//!
//! Command: provider_page.

use crate::error::{CmdError, CmdResult};
use std::sync::{mpsc, Arc, Mutex};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const LABEL: &str = "anbieter";

/// Only the page of one episode of ARD Sounds.
fn page_url(url: &str) -> CmdResult<Url> {
    match Url::parse(url) {
        Ok(u) if u.scheme() == "https" && u.host_str() == Some("www.ardsounds.de") && u.port().is_none() && u.path().starts_with("/episode/") => Ok(u),
        _ => Err(CmdError::not_allowed(format!("refusing to show {url}"))),
    }
}

/// The address of a sound file: what the button "Herunterladen" opens.
fn is_file(u: &Url) -> bool {
    let path = u.path().to_ascii_lowercase();
    u.scheme() == "https" && (path.ends_with(".mp3") || path.ends_with(".m4a"))
}

/// Shows the page until its button hands out a file (the answer) or the window is closed (None).
#[tauri::command]
pub async fn provider_page(app: AppHandle, url: String, title: String) -> CmdResult<Option<String>> {
    let page = page_url(&url)?;
    if let Some(old) = app.get_webview_window(LABEL) {
        let _ = old.set_focus();
        return Ok(None);
    }
    let (tx, rx) = mpsc::channel::<Option<String>>();
    // The first answer counts; after it the window goes.
    let done: Arc<dyn Fn(Option<String>) + Send + Sync> = {
        let (tx, app) = (Mutex::new(Some(tx)), app.clone());
        Arc::new(move |file| {
            let Some(tx) = tx.lock().ok().and_then(|mut t| t.take()) else { return };
            let _ = tx.send(file);
            // Not from inside the page's own event: WebView2 does not take a window away there.
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(w) = app.get_webview_window(LABEL) {
                    let _ = w.destroy();
                }
            });
        })
    };
    let (by_link, by_window, by_download, closed) = (done.clone(), done.clone(), done.clone(), done);
    let browser = app.clone();
    let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(page))
        .title(title)
        .inner_size(900.0, 700.0)
        .min_inner_size(420.0, 420.0)
        .center()
        .incognito(true)
        .on_navigation(move |u| {
            if is_file(u) {
                by_link(Some(u.to_string()));
                return false;
            }
            matches!(u.scheme(), "https" | "about" | "blob" | "data")
        })
        .on_new_window(move |u, _| {
            if is_file(&u) {
                by_window(Some(u.to_string()));
            } else {
                let _ = crate::open_external(browser.clone(), u.to_string());
            }
            NewWindowResponse::Deny
        })
        .on_download(move |_, event| {
            if let DownloadEvent::Requested { url, .. } = event {
                if url.scheme() == "https" {
                    by_download(Some(url.to_string()));
                }
            }
            false
        });
    if let Some(main) = app.get_webview_window("main") {
        builder = builder.parent(&main).map_err(|e| CmdError::other(e.to_string()))?;
    }
    let window = builder.build().map_err(|e| CmdError::other(e.to_string()))?;
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            closed(None);
        }
    });
    tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or(None)).await.map_err(|e| CmdError::other(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_episodes_of_ard_sounds() {
        assert!(page_url("https://www.ardsounds.de/episode/urn:ard:episode:14f81dea3b4e6d91/").is_ok());
        for bad in ["http://www.ardsounds.de/episode/x/", "https://www.ardsounds.de/", "https://www.ardsounds.de.example.org/episode/x", "https://www.ardsounds.de:444/episode/x", "file:///episode/x", "x"] {
            assert!(page_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_file_is_a_sound_file() {
        let is = |s: &str| is_file(&Url::parse(s).unwrap());
        assert!(is("https://rbprogressivedl-a.akamaihd.net/a/b.mp3?download=true"));
        assert!(!is("https://www.ardsounds.de/episode/b/"));
        assert!(!is("http://rbprogressivedl-a.akamaihd.net/a/b.mp3"));
    }
}
