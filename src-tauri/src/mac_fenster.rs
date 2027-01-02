//! Tells the page of the Mac app which macOS it runs on, before its first
//! script: src/desk/mac/nativ.ts then uses the system's menus, symbols and
//! controls, and the corners of macOS 26 or the ones before it.

use objc2_foundation::NSProcessInfo;
use tauri::{plugin::TauriPlugin, Wry};

pub fn init() -> TauriPlugin<Wry> {
    let version = NSProcessInfo::processInfo().operatingSystemVersion().majorVersion;
    tauri::plugin::Builder::new("mac-fenster")
        .js_init_script(format!("window.__DUDELINO_MAC__ = {{ version: {version} }};"))
        .build()
}
