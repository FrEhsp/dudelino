//! The Rust part of Dudelino: the commands behind `src/platform/tauri`. The programs for Windows and Mac use it
//! with a window, the Linux app as a background service (feature "dienst").

mod access;
mod audio;
#[cfg(any(windows, target_os = "macos"))]
mod beenden;
#[cfg(all(feature = "quellen", feature = "dienst"))]
mod dienst;
mod cd;
mod chapters;
mod error;
mod framing;
mod fsops;
mod http;
#[cfg(any(windows, target_os = "macos", test))]
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
mod loetplan;
mod loudness;
mod mp3;
// The Mac app: menu bar, SF Symbols, and which macOS it is (src/desk/mac).
#[cfg(target_os = "macos")]
mod mac_fenster;
#[cfg(windows)]
mod win_fenster;
#[cfg(feature = "proben")]
mod proben;
#[cfg(target_os = "macos")]
mod mac_menue;
#[cfg(target_os = "macos")]
mod mac_symbole;
mod nfc;
mod opus;
mod pick;
// "Anhören": the computer's own player (symphonia and cpal), not the WebView's.
mod player;
// "Drucken": the PDF of the sheets to CUPS in its real size, or to the PDF program.
mod print;
mod resample;
#[cfg(target_os = "linux")]
mod screenrate;
mod serial;
// The computer's own voice for spoken track titles (an extra of the settings page).
mod speech;
// The list of "Entdecken" built on the user's computer: HTTPS to a fixed
// list of hosts (feature "quellen", on by default).
#[cfg(feature = "quellen")]
mod provider_page;
#[cfg(feature = "quellen")]
mod sources_net;
// The cover search at iTunes, Deezer and MusicBrainz with the app's own
// User-Agent: HTTPS to the services' hosts only (same TLS as sources_net).
#[cfg(feature = "quellen")]
mod cover_net;
mod util;
// "Jetzt aktualisieren"; its checks are tested on Linux too.
#[cfg(any(windows, target_os = "macos", test))]
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
mod update;
mod volumes;

use std::sync::Arc;
use std::sync::Mutex;
use tauri::Manager;
use tauri::{DragDropEvent, WebviewEvent, WindowEvent};

/// State shared by all commands.
#[derive(Default)]
pub struct AppState {
    pub access: access::AccessControl,
    pub volumes: Mutex<Vec<volumes::VolumeDto>>,
    pub writes: fsops::WriteSessions,
    pub copies: fsops::CopyJobs,
    pub serial: serial::SerialPorts,
    pub audio: audio::AudioState,
    pub mp3: mp3::Mp3State,
    pub player: player::PlayerState,
    pub cd: cd::CdState,
}

pub type SharedState = Arc<AppState>;

fn note_drop<R: tauri::Runtime>(app: &tauri::AppHandle<R>, event: &DragDropEvent) {
    if let DragDropEvent::Drop { paths, .. } = event {
        app.state::<SharedState>().access.note_dropped(paths);
    }
}

/// Opens a link in the default browser (http, https and mailto only).
#[tauri::command]
fn open_external(app: tauri::AppHandle, url: String) -> error::CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://") || lower.starts_with("mailto:")) {
        return Err(error::CmdError::not_allowed(format!("refusing to open {url}")));
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| error::CmdError::other(e.to_string()))
}

/// The extra "Selbst aufnehmen" records from the microphone in the page.
/// The window may use it without asking (the user started the recording);
/// camera and everything else stay as the WebView decides.
fn permission_for(kind: tauri::webview::PermissionKind) -> tauri::webview::PermissionResponse {
    use tauri::webview::{PermissionKind, PermissionResponse};
    match kind {
        PermissionKind::Microphone => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

/// Two settings of WebKitGTK the app changes on Linux. The app has no
/// webkit2gtk crate of its own, so it calls the C functions of the library
/// the window already loaded. `view` is the webkit2gtk::WebView of the
/// window: a pointer to its GObject, nothing else.
///
/// - "enable-media-stream": getUserMedia stays off without it ("Selbst
///   aufnehmen").
/// - The feature "PreferPageRenderingUpdatesNear60FPS" (on by default): the
///   page draws at about 60 frames per second even on a 120 Hz screen, so
///   scrolling looks rougher there than in other programs. Off, it follows
///   the screen.
///
/// It also lets GTK paint as often as the screen does (see `screenrate`).
#[cfg(target_os = "linux")]
fn tune_webview<V>(view: V) {
    use std::ffi::{c_char, c_void, CStr};
    if std::mem::size_of::<V>() != std::mem::size_of::<*mut c_void>() {
        return;
    }
    type GetSettings = unsafe extern "C" fn(*mut c_void) -> *mut c_void;
    type SetBool = unsafe extern "C" fn(*mut c_void, i32);
    type AllFeatures = unsafe extern "C" fn() -> *mut c_void;
    type ListLength = unsafe extern "C" fn(*mut c_void) -> usize;
    type ListGet = unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void;
    type ListUnref = unsafe extern "C" fn(*mut c_void);
    type Identifier = unsafe extern "C" fn(*mut c_void) -> *const c_char;
    type SetFeature = unsafe extern "C" fn(*mut c_void, *mut c_void, i32);
    // SAFETY: V is a GObject wrapper of pointer size (checked above), so its
    // bits are the WebKitWebView pointer; `view` keeps its reference until
    // the end. All symbols come from the loaded libwebkit2gtk with the
    // signatures of its API: webkit_web_view_get_settings returns a borrowed
    // WebKitSettings*, the setters take a gboolean, the feature list (since
    // 2.42; missing symbols skip the step) is owned until
    // webkit_feature_list_unref, and its features and identifiers are
    // borrowed from it.
    unsafe {
        let sym = |name: &CStr| libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr());
        let widget: *mut c_void = std::mem::transmute_copy(&view);
        let get = sym(c"webkit_web_view_get_settings");
        if widget.is_null() || get.is_null() {
            return;
        }
        let settings = std::mem::transmute::<*mut c_void, GetSettings>(get)(widget);
        if settings.is_null() {
            return;
        }
        screenrate::follow_screen(widget);
        let media = sym(c"webkit_settings_set_enable_media_stream");
        if !media.is_null() {
            std::mem::transmute::<*mut c_void, SetBool>(media)(settings, 1);
        }
        let (all, len, item, unref, ident, set) = (
            sym(c"webkit_settings_get_all_features"),
            sym(c"webkit_feature_list_get_length"),
            sym(c"webkit_feature_list_get"),
            sym(c"webkit_feature_list_unref"),
            sym(c"webkit_feature_get_identifier"),
            sym(c"webkit_settings_set_feature_enabled"),
        );
        if [all, len, item, unref, ident, set].iter().any(|p| p.is_null()) {
            return;
        }
        let list = std::mem::transmute::<*mut c_void, AllFeatures>(all)();
        if list.is_null() {
            return;
        }
        for i in 0..std::mem::transmute::<*mut c_void, ListLength>(len)(list) {
            let feature = std::mem::transmute::<*mut c_void, ListGet>(item)(list, i);
            let id = if feature.is_null() { std::ptr::null() } else { std::mem::transmute::<*mut c_void, Identifier>(ident)(feature) };
            if !id.is_null() && CStr::from_ptr(id) == c"PreferPageRenderingUpdatesNear60FPS" {
                std::mem::transmute::<*mut c_void, SetFeature>(set)(settings, feature, 0);
                break;
            }
        }
        std::mem::transmute::<*mut c_void, ListUnref>(unref)(list);
    }
    drop(view);
}

/// All commands, plus `extra` (the ones of optional cargo features).
macro_rules! app_handlers {
    ($($extra:tt)*) => {
        tauri::generate_handler![
            open_external,
            volumes::volumes_list,
            volumes::volumes_refresh,
            volumes::volume_info,
            volumes::volume_eject,
            volumes::volume_fix_access,
            fsops::fs_list,
            fsops::fs_list_many,
            fsops::fs_read,
            fsops::fs_read_range,
            fsops::fs_write,
            fsops::fs_write_chunk,
            fsops::fs_write_finish,
            fsops::fs_write_abort,
            fsops::fs_mkdir,
            fsops::fs_remove,
            fsops::fs_rename,
            fsops::fs_exists,
            fsops::fs_stat,
            fsops::fs_make_writable,
            fsops::fs_crc32,
            fsops::fs_copy,
            fsops::fs_copy_cancel,
            fsops::fs_temp_file,
            fsops::fs_temp_remove,
            pick::dialog_pick_files,
            pick::dialog_pick_folder,
            pick::dialog_save,
            pick::drop_resolve,
            pick::downloads_recent,
            pick::workcopy_folder,
            pick::trash_folder,
            serial::serial_list,
            serial::serial_open,
            serial::serial_write,
            serial::serial_read,
            serial::serial_set_signals,
            serial::serial_discard,
            serial::serial_close,
            serial::serial_diagnose,
            serial::serial_setup_access,
            nfc::nfc_list_readers,
            nfc::nfc_wait_card,
            nfc::nfc_read,
            nfc::nfc_write,
            nfc::nfc_diagnose,
            audio::audio_analyze,
            audio::audio_cancel,
            audio::audio_pcm_open,
            audio::audio_pcm_read,
            audio::audio_pcm_close,
            mp3::audio_mp3_open,
            mp3::audio_mp3_read,
            mp3::audio_mp3_close,
            cd::cd_look,
            cd::cd_read,
            cd::cd_cancel,
            cd::cd_remove,
            cd::cd_eject,
            player::player_warm,
            player::player_load,
            player::player_load_data,
            player::player_queue,
            player::player_play,
            player::player_pause,
            player::player_seek,
            player::player_volume,
            player::player_close,
            player::player_close_all,
            http::http_plain,
            speech::speech_voice,
            speech::speech_say,
            print::print_printers,
            print::print_pdf,
            print::print_paper,
            #[cfg(any(windows, target_os = "macos"))]
            beenden::beenden_halten,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_moeglich,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_laden,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_abbrechen,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_einspielen,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_beim_beenden,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_versuch,
            #[cfg(any(windows, target_os = "macos"))]
            update::update_getaktet,
            #[cfg(target_os = "macos")]
            mac_menue::mac_menue_stand,
            #[cfg(target_os = "macos")]
            mac_symbole::mac_symbole,
            $($extra)*
        ]
    };
}

pub fn run() {
    type Handlers = Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync>;
    #[cfg(feature = "quellen")]
    let handlers: Handlers = Box::new(app_handlers!(
        sources_net::sources_fetch,
        sources_net::sources_cache_read,
        sources_net::sources_cache_write,
        cover_net::cover_fetch,
        provider_page::provider_page,
    ));
    #[cfg(not(feature = "quellen"))]
    let handlers: Handlers = Box::new(app_handlers!());
    let state: SharedState = Arc::new(AppState::default());
    let builder = tauri::Builder::default();
    // Must be the first plugin: a second start only brings the open window to the front.
    #[cfg(any(windows, target_os = "macos"))]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin({
            use tauri_plugin_window_state::{Builder, StateFlags};
            Builder::default().with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED).with_filter(|label| label == "main").build()
        });
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        // A provider's page in a window of its own (provider_page.rs) gets nothing.
        .on_permission_request(|webview, kind| if webview.label() == "main" { permission_for(kind) } else { tauri::webview::PermissionResponse::Deny });
    let builder = builder
        .on_window_event(|window, event| {
            // The window with a provider's page (provider_page.rs) holds up nothing and stops nothing.
            if window.label() != "main" {
                return;
            }
            #[cfg(any(windows, target_os = "macos"))]
            beenden::fenster(event);
            match event {
                WindowEvent::DragDrop(e) => note_drop(window.app_handle(), e),
                // Nothing plays on once the window is gone.
                WindowEvent::Destroyed => window.app_handle().state::<SharedState>().player.close_all(),
                _ => {}
            }
        })
        // A page loaded anew (reload, measuring mode) has no player any more: its sound stops.
        .on_page_load(|webview, payload| {
            if webview.label() == "main" && payload.event() == tauri::webview::PageLoadEvent::Started {
                webview.app_handle().state::<SharedState>().player.close_all();
            }
        })
        .on_webview_event(|webview, event| {
            if let WebviewEvent::DragDrop(e) = event {
                note_drop(webview.app_handle(), e);
            }
        });
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(mac_fenster::init()).menu(mac_menue::bauen).on_menu_event(mac_menue::geklickt);
    #[cfg(windows)]
    let builder = builder.plugin(win_fenster::init());
    #[cfg(any(windows, target_os = "macos"))]
    let builder = builder.register_uri_scheme_protocol("loetplan", loetplan::serve).manage(update::UpdateState::default());
    builder
        .setup(|app| {
            volumes::start_watcher(app.handle().clone());
            cd::start(std::process::id());
            #[cfg(any(windows, target_os = "macos"))]
            beenden::einrichten(app.handle());
            #[cfg(feature = "proben")]
            proben::start(app.handle().clone());
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.with_webview(|w| tune_webview(w.inner()));
            }
            Ok(())
        })
        .invoke_handler(handlers)
        .build(tauri::generate_context!())
        .expect("error while running Dudelino")
        .run(|app, event| {
            // The sound stops and the output closes with the app.
            if let tauri::RunEvent::Exit = event {
                app.state::<SharedState>().player.shutdown();
                cd::finish();
                #[cfg(any(windows, target_os = "macos"))]
                update::at_exit(app);
            }
        });
}

/// The backend without a visible window, for the GTK version (see dienst.rs).
#[cfg(all(feature = "quellen", feature = "dienst"))]
pub fn run_dienst() {
    let state: SharedState = Arc::new(AppState::default());
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .setup(|app| {
            // No second icon in the Dock next to the app this service belongs to.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            volumes::start_watcher(app.handle().clone());
            // The files belong to the app that started the service: started again, it finds them.
            #[cfg(unix)]
            cd::start(std::os::unix::process::parent_id());
            #[cfg(not(unix))]
            cd::start(std::process::id());
            dienst::serve(app.handle());
            Ok(())
        })
        .invoke_handler(app_handlers!(
            sources_net::sources_fetch,
            sources_net::sources_cache_read,
            sources_net::sources_cache_write,
            cover_net::cover_fetch,
            dienst::dienst_pick_files,
            dienst::dienst_pick_folder,
            dienst::dienst_save,
            dienst::dienst_drop,
            dienst::dienst_temp,
        ))
        .build(tauri::generate_context!("tauri.dienst.conf.json"))
        .expect("error while running the Dudelino service")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<SharedState>().player.shutdown();
                cd::finish();
            }
        });
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::path::Path;

    fn read_json(path: &Path) -> serde_json::Value {
        let text = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
        serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
    }

    /// Permissions granted to the main window: by every file in `capabilities/`,
    /// unless tauri.conf.json picks its own list (app.security.capabilities).
    fn main_window_permissions() -> HashSet<String> {
        let root = Path::new(env!("CARGO_MANIFEST_DIR"));
        let mut caps = Vec::new();
        for entry in std::fs::read_dir(root.join("capabilities")).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                caps.push(read_json(&path));
            }
        }
        let conf = read_json(&root.join("tauri.conf.json"));
        if let Some(picked) = conf["app"]["security"]["capabilities"].as_array().filter(|list| !list.is_empty()) {
            // Each entry names a file's capability or writes one out in place.
            let named: HashSet<&str> = picked.iter().filter_map(|c| c.as_str()).collect();
            caps.retain(|c| c["identifier"].as_str().is_some_and(|id| named.contains(id)));
            caps.extend(picked.iter().filter(|c| c.is_object()).cloned());
        }
        let mut granted = HashSet::new();
        for cap in caps {
            let windows = cap["windows"].as_array().cloned().unwrap_or_default();
            if !windows.iter().any(|w| w == "main" || w == "*") {
                continue;
            }
            for p in cap["permissions"].as_array().unwrap() {
                let id = p.as_str().or_else(|| p["identifier"].as_str()).unwrap();
                granted.insert(id.to_string());
            }
        }
        granted
    }

    #[test]
    fn links_that_leave_the_app_may_open_the_browser() {
        // The opener plugin's script cancels every click on an <a target="_blank">
        // that the page does not handle itself (the store links under "Mit dem
        // Handy") and hands the URL to plugin:opener|open_url instead. Without
        // these permissions the ACL refuses that call, and the links silently do
        // nothing.
        let granted = main_window_permissions();
        let has = |p: &str| granted.contains(p) || granted.contains("opener:default");
        assert!(has("opener:allow-open-url"), "open_url is not allowed: {granted:?}");
        assert!(has("opener:allow-default-urls"), "no web address is in scope for open_url: {granted:?}");
    }
}
