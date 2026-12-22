use crate::files::Kind;
use crate::sizes;
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::utils::config::Color;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window};

#[derive(Clone, Serialize)]
pub struct OpenFile {
    pub path: String,
    pub name: String,
    pub kind: Kind,
}

/// The file shown in each window, by window label.
#[derive(Default)]
pub struct Windows {
    files: Mutex<HashMap<String, OpenFile>>,
    next: AtomicUsize,
}

pub fn describe(path: PathBuf) -> Option<OpenFile> {
    if !path.is_file() {
        return None;
    }
    Some(OpenFile {
        kind: Kind::of(&path)?,
        name: path.file_name()?.to_string_lossy().into_owned(),
        path: path.to_string_lossy().into_owned(),
    })
}

pub fn open(app: &AppHandle, file: Option<OpenFile>) -> tauri::Result<()> {
    let state = app.state::<Windows>();
    let label = format!("view-{}", state.next.fetch_add(1, Ordering::Relaxed));
    let kind = file.as_ref().map(|f| f.kind);
    let title = file.as_ref().map_or("Jhalak", |f| &f.name).to_owned();

    if let Some(file) = file {
        if file.kind != Kind::Video {
            app.asset_protocol_scope().allow_file(&file.path)?;
        }
        state.files.lock().unwrap().insert(label.clone(), file);
    }

    let size = sizes::load(app, kind);
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::default())
        .title(title)
        .inner_size(size.width, size.height)
        .min_inner_size(sizes::MIN.0, sizes::MIN.1)
        .center()
        .maximized(size.maximized)
        .decorations(false)
        .shadow(true);

    // mpv draws behind the page, so only video windows are transparent
    let builder = match kind {
        Some(Kind::Video) => builder.transparent(true),
        Some(Kind::Pdf) => builder.background_color(Color(0xef, 0xed, 0xf6, 0xff)),
        _ => builder.background_color(Color(0x12, 0x0a, 0x24, 0xff)),
    };
    builder.build()?;
    Ok(())
}

pub fn kind_in(window: &Window) -> Option<Kind> {
    let state = window.state::<Windows>();
    let files = state.files.lock().unwrap();
    files.get(window.label()).map(|f| f.kind)
}

#[tauri::command]
pub fn current_file(window: WebviewWindow, state: State<Windows>) -> Option<OpenFile> {
    state.files.lock().unwrap().get(window.label()).cloned()
}

/// Opens each file in its own window and returns the ones that are not supported.
#[tauri::command(async)]
pub fn open_files(
    app: AppHandle,
    window: WebviewWindow,
    state: State<Windows>,
    paths: Vec<PathBuf>,
) -> Vec<String> {
    let mut refused = Vec::new();
    let mut opened = false;
    for path in paths {
        match describe(path.clone()) {
            Some(file) => opened |= open(&app, Some(file)).is_ok(),
            None => refused.push(path.to_string_lossy().into_owned()),
        }
    }
    // An empty window has done its job once a file opens
    if opened && !state.files.lock().unwrap().contains_key(window.label()) {
        let _ = window.close();
    }
    refused
}
