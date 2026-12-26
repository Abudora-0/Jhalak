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
        Some(Kind::Comic) => "comic",
        Some(Kind::Document) => "document",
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

/// Left, top, width and height of the main screen without the taskbar.
fn screen(app: &AppHandle) -> Option<[f64; 4]> {
    let monitor = app.primary_monitor().ok()??;
    let at = monitor.work_area().position.to_logical::<f64>(monitor.scale_factor());
    let area = monitor.work_area().size.to_logical::<f64>(monitor.scale_factor());
    Some([at.x, at.y, area.width, area.height])
}

/// The first window goes in the middle. Later ones step aside, so none hides another.
fn step_aside(size: Size, [left, top, width, height]: [f64; 4], others: usize) -> (f64, f64) {
    let step = (others % 6) as f64 * 32.0;
    let along = |room: f64| (room.max(0.0) / 2.0 + step).min(room.max(0.0));
    (left + along(width - size.width), top + along(height - size.height))
}

pub fn place(app: &AppHandle, size: Size, others: usize) -> Option<(f64, f64)> {
    Some(step_aside(size, screen(app)?, others))
}

pub fn load(app: &AppHandle, kind: Option<Kind>) -> Size {
    let screen = screen(app).map(|[_, _, width, height]| (width, height));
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

    #[test]
    fn windows_step_aside_but_stay_on_screen() {
        let area = [0.0, 0.0, 1536.0, 816.0];
        assert_eq!(step_aside(DEFAULT, area, 0), (128.0, 8.0));
        assert_eq!(step_aside(DEFAULT, area, 1), (160.0, 16.0));
        assert_eq!(step_aside(DEFAULT, area, 5), (256.0, 16.0));
        assert_eq!(step_aside(DEFAULT, [10.0, 0.0, 800.0, 600.0], 2), (10.0, 0.0));
    }
}
