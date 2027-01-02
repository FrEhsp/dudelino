//! Only with the feature "proben" (never in a build for people): steps the
//! window through a list of commands, for the Mac on GitHub, where nothing
//! else can click in a WKWebView (.github/workflows/windows-mac.yml).
//!
//! DUDELINO_PROBE names a file with one step per line:
//!   wait <ms>       wait
//!   js <code>       run it in the page, its value goes to stderr
//!   shot <path>     picture of the whole screen (screencapture)
//!   osa <script>    AppleScript, e.g. a key for the front window
//!   fenster         where the window is, an error when it leaves the screen
//!   size <w> <h>    size of the window

use std::{sync::mpsc, time::Duration};
use tauri::{AppHandle, LogicalSize, Manager};

pub fn start(app: AppHandle) {
    let Ok(path) = std::env::var("DUDELINO_PROBE") else { return };
    let steps = std::fs::read_to_string(&path).expect("DUDELINO_PROBE");
    std::thread::spawn(move || {
        for line in steps.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
            let (what, arg) = line.split_once(' ').unwrap_or((line, ""));
            let Some(w) = app.get_webview_window("main") else {
                eprintln!("PROBE no window at: {line}");
                return;
            };
            match what {
                "wait" => std::thread::sleep(Duration::from_millis(arg.parse().unwrap_or(500))),
                "js" => {
                    let (tx, rx) = mpsc::channel();
                    let code = format!("(() => {{ try {{ return String((() => {{ {arg} }})()) }} catch (e) {{ return 'FEHLER ' + e }} }})()");
                    let _ = w.eval_with_callback(code, move |r| drop(tx.send(r)));
                    match rx.recv_timeout(Duration::from_secs(20)) {
                        Ok(r) => eprintln!("PROBE js {arg} -> {r}"),
                        Err(_) => eprintln!("PROBE js {arg} -> KEINE ANTWORT"),
                    }
                }
                "shot" => {
                    let ok = std::process::Command::new("/usr/sbin/screencapture").args(["-x", arg]).status().is_ok_and(|s| s.success());
                    eprintln!("PROBE shot {arg} {ok}");
                }
                "osa" => {
                    let out = std::process::Command::new("osascript").args(["-e", arg]).output();
                    eprintln!("PROBE osa {arg} -> {}", out.map_or_else(|e| e.to_string(), |o| format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)).trim().to_string()));
                }
                // The page cannot tell: in the web view screenX and outerWidth stay 0.
                "fenster" => {
                    let lage = || -> tauri::Result<String> {
                        let (o, g) = (w.outer_position()?, w.outer_size()?);
                        let Some(m) = w.current_monitor()? else { return Ok("FEHLER kein Bildschirm".into()) };
                        let (e, p) = (m.work_area().position, m.work_area().size);
                        let drin = o.x >= e.x && o.y >= e.y && o.x + g.width as i32 <= e.x + p.width as i32 && o.y + g.height as i32 <= e.y + p.height as i32;
                        Ok(format!("{}{o:?} {g:?} in {e:?} {p:?}", if drin { "" } else { "FEHLER Fenster ragt hinaus: " }))
                    };
                    eprintln!("PROBE fenster -> {}", lage().unwrap_or_else(|e| format!("FEHLER {e}")));
                }
                "size" => {
                    if let Some((b, h)) = arg.split_once(' ') {
                        let _ = w.set_size(LogicalSize::new(b.parse().unwrap_or(1280.0), h.parse().unwrap_or(820.0)));
                    }
                }
                _ => eprintln!("PROBE unknown step: {line}"),
            }
        }
        eprintln!("PROBE done");
        app.exit(0);
    });
}
