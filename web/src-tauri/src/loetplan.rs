//! The wiring plans (bs-loetplan, some 60 MB in 1600 files) lie beside the
//! program instead of inside it: the installer packs them to a fifth, and the
//! program starts with less to read. The page fetches them as
//! loetplan://localhost/<file> (Windows: http://loetplan.localhost/<file>).

use std::path::{Component, Path, PathBuf};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, Runtime, UriSchemeContext};

/// The file under `root` for a request path; None for anything that is not a plain name below it.
fn file_in(root: &Path, path: &str) -> Option<PathBuf> {
    let rel = Path::new(path.trim_start_matches('/'));
    if path.contains(['\\', ':', '%']) || rel.as_os_str().is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
        return None;
    }
    Some(root.join(rel))
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()) {
        Some("png") => "image/png",
        Some("json") => "application/json",
        _ => "application/octet-stream",
    }
}

pub fn serve<R: Runtime>(ctx: UriSchemeContext<'_, R>, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let file = ctx.app_handle().path().resource_dir().ok().and_then(|d| file_in(&d.join("bs-loetplan"), request.uri().path()));
    let found = file.and_then(|f| std::fs::read(&f).ok().map(|bytes| (mime(&f), bytes)));
    let answer = Response::builder().header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    match found {
        Some((kind, bytes)) => answer.header(header::CONTENT_TYPE, kind).body(bytes),
        None => answer.status(StatusCode::NOT_FOUND).body(Vec::new()),
    }
    .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_files_below_the_folder() {
        let root = Path::new("plans");
        assert_eq!(file_in(root, "/gesamt/schichten/A_mit_b.svgz"), Some(root.join("gesamt/schichten/A_mit_b.svgz")));
        for bad in ["", "/", "/../secret", "/a/../../b", "/C:/Windows/win.ini", "/a\\..\\b", "/%2e%2e/b"] {
            assert_eq!(file_in(root, bad), None, "{bad}");
        }
    }

    #[test]
    fn knows_the_kinds() {
        assert_eq!(mime(Path::new("a.png")), "image/png");
        assert_eq!(mime(Path::new("a.json")), "application/json");
        assert_eq!(mime(Path::new("a.svgz")), "application/octet-stream");
    }
}
