//! Tells the page of the Windows app, before its first script, whether the
//! window has Mica, the material of Windows 11 (windowEffects in
//! tauri.windows.conf.json): the navigation then lets it through
//! (src/desk/win/stil.css). Windows 10 has none and gets a plain ground.

use tauri::{plugin::TauriPlugin, Wry};
use windows_sys::{Wdk::System::SystemServices::RtlGetVersion, Win32::System::SystemInformation::OSVERSIONINFOW};

/// The first build of Windows 11 where DWMWA_SYSTEMBACKDROP_TYPE works (22H2).
const MICA_AB: u32 = 22621;

fn build_number() -> u32 {
    let mut v = OSVERSIONINFOW { dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32, ..unsafe { std::mem::zeroed() } };
    // Never fails according to its documentation; 0 then means "no Mica".
    unsafe { RtlGetVersion(&mut v) };
    v.dwBuildNumber
}

/// WebView2 runs this before the parser has made the <html> element.
const MICA: &str = "(() => { const an = () => { const h = document.documentElement; if (h) h.classList.add('mica'); return !!h; };
if (!an()) new MutationObserver((_, o) => { if (an()) o.disconnect(); }).observe(document, { childList: true }); })();";

pub fn init() -> TauriPlugin<Wry> {
    let script = if build_number() >= MICA_AB { MICA } else { "" };
    tauri::plugin::Builder::new("win-fenster").js_init_script(script.to_string()).build()
}
