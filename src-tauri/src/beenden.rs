//! Quitting past the window, while something is being written: "Beenden" in the Dock, logging out or shutting down.
//! The window's own question (holdWindowOpen in src/platform/tauri) only sees its close button. The page says with
//! `beenden_halten` when it writes; then the app stays, and the question comes up. Windows also names the reason in
//! its list of programs that keep it from shutting down.
//! And the first size of the window: never bigger than the screen (a laptop with 1366x768 at 125 %).

use std::sync::{
    atomic::{AtomicBool, Ordering},
    OnceLock,
};

use tauri::{AppHandle, Manager, WebviewWindow, WindowEvent};

static HALTEN: AtomicBool = AtomicBool::new(false);
/// Windows is logging off or shutting down.
static SITZUNG_ENDET: AtomicBool = AtomicBool::new(false);
static APP: OnceLock<AppHandle> = OnceLock::new();

/// While `an`, quitting asks first.
#[tauri::command]
pub fn beenden_halten(window: WebviewWindow, an: bool) {
    HALTEN.store(an, Ordering::SeqCst);
    #[cfg(windows)]
    {
        let w = window.clone();
        // Windows takes the reason only from the thread that made the window.
        let _ = window.run_on_main_thread(move || win::grund(&w, an));
    }
    let _ = window;
}

/// Something is being written right now.
pub fn haelt_auf() -> bool {
    HALTEN.load(Ordering::SeqCst)
}

/// The app ends because Windows does: nothing new may start then.
pub fn sitzung_endet() -> bool {
    SITZUNG_ENDET.load(Ordering::SeqCst)
}

/// While something is written, the window closes only on the page's word (it then destroys the window itself), even
/// when the page does not listen to the close button yet.
pub fn fenster(event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        if HALTEN.load(Ordering::SeqCst) {
            api.prevent_close();
        }
    }
}

/// True: something is being written. The window then asks, as with its close button.
fn haelt() -> bool {
    if !HALTEN.load(Ordering::SeqCst) {
        return false;
    }
    if let Some(w) = APP.get().and_then(|a| a.get_webview_window("main")) {
        let _ = w.close();
    }
    true
}

/// Once the window is there, on the main thread.
pub fn einrichten(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let Some(window) = app.get_webview_window("main") else { return };
    if let Err(e) = einpassen(&window) {
        eprintln!("window size: {e}");
    }
    #[cfg(windows)]
    win::einrichten(&window);
    #[cfg(target_os = "macos")]
    mac::einrichten();
}

fn einpassen(window: &WebviewWindow) -> tauri::Result<()> {
    let Some(monitor) = window.current_monitor()? else { return Ok(()) };
    if window.is_maximized()? {
        return Ok(());
    }
    let (ecke, platz) = (monitor.work_area().position, monitor.work_area().size);
    let (aussen, innen) = (window.outer_size()?, window.inner_size()?);
    let Some((w, h)) = passend((platz.width, platz.height), (aussen.width, aussen.height), (innen.width, innen.height)) else { return Ok(()) };
    window.set_size(tauri::PhysicalSize::new(w, h))?;
    // Not `center()`: macOS resizes a moment later, and center() would still go by the old width.
    let (x, y) = mitte((platz.width, platz.height), (w + aussen.width.saturating_sub(innen.width), h + aussen.height.saturating_sub(innen.height)));
    window.set_position(tauri::PhysicalPosition::new(ecke.x + x, ecke.y + y))
}

/// Where the window's corner goes inside `platz`, never outside of it.
fn mitte(platz: (u32, u32), aussen: (u32, u32)) -> (i32, i32) {
    ((platz.0.saturating_sub(aussen.0) / 2) as i32, (platz.1.saturating_sub(aussen.1) / 2) as i32)
}

/// The inner size with which the whole window fits into `platz`; `None` when it does already.
fn passend(platz: (u32, u32), aussen: (u32, u32), innen: (u32, u32)) -> Option<(u32, u32)> {
    if aussen.0 <= platz.0 && aussen.1 <= platz.1 {
        return None;
    }
    let eine = |platz: u32, aussen: u32, innen: u32| innen.min(platz.saturating_sub(aussen.saturating_sub(innen))).max(1);
    Some((eine(platz.0, aussen.0, innen.0), eine(platz.1, aussen.1, innen.1)))
}

#[cfg(windows)]
mod win {
    use tauri::WebviewWindow;
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::Shutdown::{ShutdownBlockReasonCreate, ShutdownBlockReasonDestroy},
        UI::{
            Shell::{DefSubclassProc, SetWindowSubclass},
            WindowsAndMessaging::{WM_ENDSESSION, WM_QUERYENDSESSION},
        },
    };

    fn hwnd(window: &WebviewWindow) -> Option<HWND> {
        window.hwnd().ok().map(|h| h.0 as HWND)
    }

    pub fn grund(window: &WebviewWindow, an: bool) {
        let Some(h) = hwnd(window) else { return };
        let text: Vec<u16> = "Dudelino schreibt gerade.\0".encode_utf16().collect();
        unsafe {
            if an {
                ShutdownBlockReasonCreate(h, text.as_ptr());
            } else {
                ShutdownBlockReasonDestroy(h);
            }
        }
    }

    pub fn einrichten(window: &WebviewWindow) {
        let Some(h) = hwnd(window) else { return };
        unsafe { SetWindowSubclass(h, Some(nachricht), 1, 0) };
    }

    unsafe extern "system" fn nachricht(h: HWND, msg: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
        // FALSE: not now. Everything else goes on to the window as before.
        if msg == WM_QUERYENDSESSION && super::haelt() {
            return 0;
        }
        // wParam: whether it really ends, or another program has stopped it.
        if msg == WM_ENDSESSION {
            super::SITZUNG_ENDET.store(w != 0, std::sync::atomic::Ordering::SeqCst);
        }
        unsafe { DefSubclassProc(h, msg, w, l) }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::{
        ffi::class_addMethod,
        runtime::{AnyClass, AnyObject, Imp, Sel},
        sel, MainThreadMarker,
    };
    use objc2_app_kit::NSApplication;

    const CANCEL: usize = 0;
    const NOW: usize = 1;

    unsafe extern "C-unwind" fn should_terminate(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize {
        if super::haelt() { CANCEL } else { NOW }
    }

    /// Tauri's delegate has no applicationShouldTerminate:, which macOS asks before every quit; it gets one here.
    pub fn einrichten() {
        let Some(mtm) = MainThreadMarker::new() else { return };
        let app = NSApplication::sharedApplication(mtm);
        let Some(delegate) = app.delegate() else { return };
        let object: &AnyObject = delegate.as_ref();
        let class: *const AnyClass = object.class();
        let imp: Imp = unsafe { std::mem::transmute(should_terminate as unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize) };
        // Adds nothing if a later Tauri brings the method itself.
        let added = unsafe { class_addMethod(class.cast_mut(), sel!(applicationShouldTerminate:), imp, c"Q@:@".as_ptr()) };
        if !added.as_bool() {
            eprintln!("applicationShouldTerminate: is there already");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{mitte, passend};

    #[test]
    fn the_window_fits_the_screen() {
        assert_eq!(passend((1920, 1040), (1296, 859), (1280, 820)), None);
        // 1366x768 at 125 %, in pixels: the window would be 1600x1025.
        assert_eq!(passend((1366, 720), (1616, 1064), (1600, 1025)), Some((1350, 681)));
        assert_eq!(passend((1920, 800), (1296, 859), (1280, 820)), Some((1280, 761)));
    }

    #[test]
    fn the_window_stays_on_the_screen() {
        assert_eq!(mitte((1024, 658), (1024, 658)), (0, 0));
        assert_eq!(mitte((1920, 800), (1296, 800)), (312, 0));
        assert_eq!(mitte((800, 600), (900, 640)), (0, 0));
    }
}
