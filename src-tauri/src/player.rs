//! Starts the video engine while the window is still loading, so a video does not wait for both in turn.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_libmpv::{MpvConfig, MpvExt};

/// Shared with the page, which listens for the same properties.
const ENGINE: &str = include_str!("../../src/video/engine.json");

type Started = Arc<OnceLock<Result<(), String>>>;

#[derive(Default)]
pub struct Players(Mutex<HashMap<String, Started>>);

impl Players {
    fn slot(&self, label: &str) -> Started {
        self.0.lock().unwrap().entry(label.into()).or_default().clone()
    }

    pub fn forget(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }
}

fn config(app: &AppHandle) -> Result<MpvConfig, String> {
    let mut config: MpvConfig = serde_json::from_str(ENGINE).map_err(|e| e.to_string())?;
    // Without a cache the graphics code is rebuilt at every start
    if let Ok(cache) = app.path().app_cache_dir() {
        let dir = cache.join("shaders").to_string_lossy().into_owned();
        config.initial_options.insert("gpu-shader-cache-dir".into(), json!(dir));
    }
    Ok(config)
}

/// Starts the engine for a window and loads its video, paused. Later calls wait for the first.
pub fn start(app: &AppHandle, label: &str, path: &str) -> Result<(), String> {
    app.state::<Players>()
        .slot(label)
        .get_or_init(|| {
            let mpv = app.mpv();
            mpv.init(config(app)?, label).map_err(|e| e.to_string())?;
            // Closed while the engine was starting: it would go on in a window of its own
            if app.get_webview_window(label).is_none() {
                let _ = mpv.destroy(label);
                return Err("the window was closed".into());
            }
            let args: Vec<Value> = vec![json!(path)];
            mpv.command("loadfile", &args, label).map_err(|e| e.to_string())
        })
        .clone()
}

#[tauri::command(async)]
pub fn start_player(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let windows = app.state::<crate::windows_open::Windows>();
    let file = crate::windows_open::current_file(window.clone(), windows).ok_or("there is no video to play")?;
    start(&app, window.label(), &file.path)
}
