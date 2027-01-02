//! The menu bar of the Mac app, in German: Dudelino, Ablage, Bearbeiten,
//! Darstellung, Fenster, Hilfe.
//!
//! The page does the work (src/desk/mac/system.tsx): a click sends its name
//! as the event "mac-menue", and the page answers with what cannot be done
//! right now (`mac_menue_stand`), which the menu then shows grey, and with
//! what is on (view, order, sidebar), which gets the check mark.
//!
//! Keys: WebKit offers every ⌘ key to the page first and passes it on to the
//! menu bar only when the page did not take it. So ⌘Z, ⌘A and ⌘C work on the
//! sticker sheet and in the track list although they stand here too. "Rückgängig"
//! and "Alles auswählen" are items of our own, not the system's: chosen with
//! the mouse they must reach the page's lists as well, not only text fields.

use std::{collections::HashMap, sync::Mutex};

use objc2::MainThreadMarker;
use objc2_app_kit::{NSApplication, NSEventModifierFlags};
use objc2_foundation::NSString;
use tauri::menu::{
    CheckMenuItem, IsMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID,
    WINDOW_SUBMENU_ID,
};
use tauri::{AppHandle, Emitter, Manager, Wry};

/// Marks our items: the page's context menus report here too, with ids of their own.
const PREFIX: &str = "dudelino:";

const REITER: [(&str, &str, &str); 4] = [
    ("reiter:box", "Meine Box", "Cmd+1"),
    ("reiter:sticker", "Sticker drucken", "Cmd+2"),
    ("reiter:werkstatt", "Werkstatt", "Cmd+3"),
    ("reiter:entdecken", "Entdecken", "Cmd+4"),
];
/// The tools of the workshop, by their names in src/bs (an empty name is a line between them).
const WERKZEUGE: [(&str, &str); 14] = [
    ("einstellen", "Box einstellen"),
    ("ansagen", "Systemansagen"),
    ("spezialkarten", "Spezialkarten"),
    ("beschriften", "Tasten beschriften"),
    ("", ""),
    ("loetplan", "Lötplan"),
    ("firmware", "Firmware aufspielen"),
    ("testen", "Box testen"),
    ("", ""),
    ("pruefen", "SD-Karte prüfen"),
    ("sichern", "Sichern und umziehen"),
    ("viele", "Viele Karten auf einmal"),
    ("inhaltsliste", "Inhaltsliste"),
    ("drucker", "Drucker einrichten"),
];

/// How the shelf looks and its order (names as in src/bs/regalsuche.ts and src/features/box/shelfView.ts).
const ANSICHTEN: [(&str, &str); 2] = [("ansicht:sticker", "Als Symbole"), ("ansicht:liste", "Als Liste")];
const SORTIERUNGEN: [(&str, &str); 3] =
    [("sortieren:nummer", "Nummer"), ("sortieren:name", "Name"), ("sortieren:neu", "Zuletzt hinzugefügt")];

/// The items by name, to grey them out and to check them.
struct Punkte {
    einzeln: HashMap<String, MenuItem<Wry>>,
    haken: HashMap<String, CheckMenuItem<Wry>>,
    werkzeuge: Submenu<Wry>,
    sortieren: Submenu<Wry>,
    /// What the page said is on.
    an: Mutex<Vec<String>>,
}

impl Punkte {
    fn haken_setzen(&self) {
        let an = self.an.lock().unwrap();
        for (id, item) in &self.haken {
            let _ = item.set_checked(an.iter().any(|a| a == id));
        }
        if let Some(item) = self.einzeln.get("seitenleiste") {
            let da = an.iter().any(|a| a == "seitenleiste");
            let _ = item.set_text(if da { "Seitenleiste ausblenden" } else { "Seitenleiste einblenden" });
        }
    }
}

struct Bau<'a> {
    app: &'a AppHandle,
    einzeln: HashMap<String, MenuItem<Wry>>,
    haken: HashMap<String, CheckMenuItem<Wry>>,
}

type Punkt = Box<dyn IsMenuItem<Wry>>;

impl Bau<'_> {
    fn punkt(&mut self, id: &str, text: &str, taste: Option<&str>) -> tauri::Result<Punkt> {
        let item = MenuItem::with_id(self.app, format!("{PREFIX}{id}"), text, true, taste)?;
        self.einzeln.insert(id.to_string(), item.clone());
        Ok(Box::new(item))
    }
    fn haken(&mut self, id: &str, text: &str) -> tauri::Result<Punkt> {
        let item = CheckMenuItem::with_id(self.app, format!("{PREFIX}{id}"), text, true, false, None::<&str>)?;
        self.haken.insert(id.to_string(), item.clone());
        Ok(Box::new(item))
    }
    fn linie(&self) -> tauri::Result<Punkt> {
        Ok(Box::new(PredefinedMenuItem::separator(self.app)?))
    }
    fn menue(&self, id: &str, text: &str, punkte: &[Punkt]) -> tauri::Result<Submenu<Wry>> {
        let refs: Vec<&dyn IsMenuItem<Wry>> = punkte.iter().map(|p| p.as_ref()).collect();
        Submenu::with_id_and_items(self.app, id, text, true, &refs)
    }
}

/// Builds the menu bar (tauri::Builder::menu).
pub fn bauen(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let mut b = Bau { app, einzeln: HashMap::new(), haken: HashMap::new() };

    let dudelino = [
        b.punkt("ueber", "Über Dudelino", None)?,
        b.linie()?,
        b.punkt("einstellungen", "Einstellungen …", Some("Cmd+,"))?,
        b.linie()?,
        Box::new(PredefinedMenuItem::services(app, Some("Dienste"))?),
        b.linie()?,
        Box::new(PredefinedMenuItem::hide(app, Some("Dudelino ausblenden"))?),
        Box::new(PredefinedMenuItem::hide_others(app, Some("Andere ausblenden"))?),
        Box::new(PredefinedMenuItem::show_all(app, Some("Alle einblenden"))?),
        b.linie()?,
        // Not the system's own item: that one ends the app without asking about unsaved work.
        b.punkt("beenden", "Dudelino beenden", Some("Cmd+Q"))?,
    ];

    let mut werkzeuge = Vec::new();
    for (name, titel) in WERKZEUGE {
        werkzeuge.push(if name.is_empty() { b.linie()? } else { b.punkt(&format!("werkzeug:{name}"), titel, None)? });
    }
    let werkzeuge = b.menue("dudelino:werkzeuge", "Werkstatt", &werkzeuge)?;

    let ablage = [
        b.punkt("oeffnen", "SD-Karte öffnen …", None)?,
        b.punkt("hinzufuegen", "Titel hinzufügen …", Some("Cmd+O"))?,
        b.linie()?,
        b.punkt("schliessen", "Fenster schließen", Some("Cmd+W"))?,
        b.punkt("speichern", "Änderungen speichern", Some("Cmd+S"))?,
        b.linie()?,
        b.punkt("karte", "Karte einrichten …", None)?,
        Box::new(werkzeuge.clone()),
        b.linie()?,
        b.punkt("auswerfen", "SD-Karte auswerfen", Some("Cmd+E"))?,
        b.linie()?,
        b.punkt("drucken", "Drucken …", Some("Cmd+P"))?,
    ];

    let bearbeiten = [
        b.punkt("widerrufen", "Widerrufen", Some("Cmd+Z"))?,
        b.punkt("wiederholen", "Wiederholen", Some("Cmd+Shift+Z"))?,
        b.linie()?,
        Box::new(PredefinedMenuItem::cut(app, Some("Ausschneiden"))?),
        Box::new(PredefinedMenuItem::copy(app, Some("Kopieren"))?),
        Box::new(PredefinedMenuItem::paste(app, Some("Einsetzen"))?),
        b.punkt("alles", "Alles auswählen", Some("Cmd+A"))?,
        b.linie()?,
        b.punkt("suchen", "Suchen …", Some("Cmd+F"))?,
    ];

    let mut darstellung = Vec::new();
    for (id, titel, taste) in REITER {
        darstellung.push(b.punkt(id, titel, Some(taste))?);
    }
    darstellung.push(b.linie()?);
    for (id, titel) in ANSICHTEN {
        darstellung.push(b.haken(id, titel)?);
    }
    let mut sortieren = Vec::new();
    for (id, titel) in SORTIERUNGEN {
        sortieren.push(b.haken(id, titel)?);
    }
    let sortieren = b.menue("dudelino:sortieren", "Sortieren nach", &sortieren)?;
    darstellung.push(Box::new(sortieren.clone()));
    darstellung.push(b.linie()?);
    darstellung.push(b.punkt("seitenleiste", "Seitenleiste ausblenden", Some("Ctrl+Cmd+S"))?);
    darstellung.push(Box::new(PredefinedMenuItem::fullscreen(app, Some("Vollbildmodus"))?));

    let fenster: [Punkt; 4] = [
        Box::new(PredefinedMenuItem::minimize(app, Some("Im Dock ablegen"))?),
        Box::new(PredefinedMenuItem::maximize(app, Some("Zoomen"))?),
        b.linie()?,
        Box::new(PredefinedMenuItem::bring_all_to_front(app, Some("Alle nach vorne bringen"))?),
    ];

    let hilfe = [
        b.punkt("hilfe", "Dudelino-Hilfe", None)?,
        b.punkt("kuerzel", "Tastenkürzel", None)?,
    ];

    let bar = Menu::with_items(
        app,
        &[
            &b.menue("dudelino:app", "Dudelino", &dudelino)?,
            &b.menue("dudelino:ablage", "Ablage", &ablage)?,
            &b.menue("dudelino:bearbeiten", "Bearbeiten", &bearbeiten)?,
            &b.menue("dudelino:darstellung", "Darstellung", &darstellung)?,
            // Tauri makes these two the system's own window and help menu (open windows, search field).
            &b.menue(WINDOW_SUBMENU_ID, "Fenster", &fenster)?,
            &b.menue(HELP_SUBMENU_ID, "Hilfe", &hilfe)?,
        ],
    )?;
    app.manage(Punkte { einzeln: b.einzeln, haken: b.haken, werkzeuge, sortieren, an: Mutex::default() });
    Ok(bar)
}

/// A click in the menu bar (tauri::Builder::on_menu_event).
pub fn geklickt(app: &AppHandle, event: MenuEvent) {
    let Some(name) = event.id().as_ref().strip_prefix(PREFIX) else { return };
    // macOS turns the check mark over by itself: back to what the page said, which tells if that changes.
    if let Some(punkte) = app.try_state::<Punkte>() {
        if punkte.haken.contains_key(name) {
            punkte.haken_setzen();
        }
    }
    match name {
        // Both like the red button: the page is asked first and may keep the window open.
        "beenden" | "schliessen" => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
        }
        _ => {
            let _ = app.emit("mac-menue", name);
        }
    }
}

/// What the page cannot do right now: these items turn grey, all others are on.
/// "reiter", "ansicht", "sortieren" and "werkzeuge" stand for whole groups. `an`: what gets a check mark.
#[tauri::command]
pub fn mac_menue_stand(app: AppHandle, aus: Vec<String>, an: Vec<String>) {
    let Some(punkte) = app.try_state::<Punkte>() else { return };
    kuerzel_fragezeichen();
    let weg = |id: &str| aus.iter().any(|a| a == id);
    for (id, item) in &punkte.einzeln {
        let _ = item.set_enabled(!(weg(id) || id.starts_with("reiter:") && weg("reiter")));
    }
    for (id, item) in &punkte.haken {
        let _ = item.set_enabled(!id.split(':').next().is_some_and(weg));
    }
    let _ = punkte.werkzeuge.set_enabled(!weg("werkzeuge"));
    let _ = punkte.sortieren.set_enabled(!weg("sortieren"));
    *punkte.an.lock().unwrap() = an;
    punkte.haken_setzen();
}

/// "Dudelino-Hilfe" shows ⌘?, which the page listens to: Tauri only knows keys by their place on a US keyboard, and "?"
/// is a character on another key elsewhere.
fn kuerzel_fragezeichen() {
    let Some(mtm) = MainThreadMarker::new() else { return };
    let Some(bar) = NSApplication::sharedApplication(mtm).mainMenu() else { return };
    let text = |t: &str| NSString::from_str(t);
    let Some(item) =
        bar.itemWithTitle(&text("Hilfe")).and_then(|h| h.submenu()).and_then(|m| m.itemWithTitle(&text("Dudelino-Hilfe")))
    else {
        return;
    };
    item.setKeyEquivalent(&text("?"));
    item.setKeyEquivalentModifierMask(NSEventModifierFlags::Command);
}
