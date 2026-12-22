//! Remembers the window size for each kind of file.

use crate::files::Kind;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, Window};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Size {
    pub width: f64,
    pub height: f64,
    pub maximized: bool,
}

const DEFAULT: Size = Size { width: 1280.0, height: 800.0, maximized: false };
pub const MIN: (f64, f64) = (640.0, 420.0);

fn key(kind: Option<Kind>) -> &'static str {
    match kind {
        Some(Kind::Video) => "video",
        Some(Kind::Image) => "image",
        Some(Kind::Pdf) => "pdf",
        None => "empty",
    }
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("windows.json"))
}

fn read(app: &AppHandle) -> HashMap<String, Size> {
    file(app)
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Keeps a saved size inside the screen, which may have changed since.
fn fit(size: Size, screen: Option<(f64, f64)>) -> Size {
    let (w, h) = screen.unwrap_or((f64::MAX, f64::MAX));
    Size {
        width: size.width.min(w).max(MIN.0),
        height: size.height.min(h).max(MIN.1),
        ..size
    }
}

pub fn load(app: &AppHandle, kind: Option<Kind>) -> Size {
    let screen = app.primary_monitor().ok().flatten().map(|m| {
        let area = m.work_area().size.to_logical::<f64>(m.scale_factor());
        (area.width, area.height)
    });
    fit(read(app).get(key(kind)).copied().unwrap_or(DEFAULT), screen)
}

pub fn save(window: &Window, kind: Option<Kind>) -> Option<()> {
    // Full screen and the mini player are temporary shapes
    if window.is_fullscreen().ok()? || window.is_always_on_top().ok()? || window.is_minimized().ok()? {
        return None;
    }
    let app = window.app_handle();
    let mut all = read(app);
    let maximized = window.is_maximized().ok()?;
    let entry = all.entry(key(kind).into()).or_insert(DEFAULT);
    entry.maximized = maximized;
    if !maximized {
        let size = window.inner_size().ok()?.to_logical::<f64>(window.scale_factor().ok()?);
        entry.width = size.width.round();
        entry.height = size.height.round();
    }
    let path = file(app)?;
    std::fs::create_dir_all(path.parent()?).ok()?;
    std::fs::write(path, serde_json::to_vec_pretty(&all).ok()?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saved_size_fits_the_screen() {
        let saved = Size { width: 2400.0, height: 300.0, maximized: true };
        let fitted = fit(saved, Some((1366.0, 728.0)));
        assert_eq!(fitted, Size { width: 1366.0, height: 420.0, maximized: true });
        assert_eq!(fit(DEFAULT, None), DEFAULT);
    }
}
