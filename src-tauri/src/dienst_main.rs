//! The backend for the GTK version: no window, requests on stdin (see src/dienst.rs).

// Windows: no console window next to the app that starts it; the pipes it gets work as before.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tonuino_studio_lib::run_dienst();
}
