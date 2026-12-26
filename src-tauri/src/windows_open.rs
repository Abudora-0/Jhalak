use crate::files::Kind;
use crate::{comics, docs, sizes};
use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::utils::config::Color;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window};

/// The first list is what Tauri passes by default. The rest keeps the engine off the network.
const ENGINE: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
    --disable-background-networking --disable-component-update --disable-domain-reliability";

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

impl Windows {
    /// Notes the file under a new label, or returns the window that already shows it.
    fn claim(&self, file: &OpenFile) -> Result<String, String> {
        let mut files = self.files.lock().unwrap();
        let shown = files.iter().find(|(_, open)| open.path.eq_ignore_ascii_case(&file.path));
        if let Some((label, _)) = shown {
            return Err(label.clone());
        }
        let label = self.label();
        files.insert(label.clone(), file.clone());
        Ok(label)
    }

    fn label(&self) -> String {
        format!("view-{}", self.next.fetch_add(1, Ordering::Relaxed))
    }

    pub fn forget(&self, label: &str) {
        self.files.lock().unwrap().remove(label);
    }
}

pub fn describe(path: PathBuf) -> Option<OpenFile> {
    // Some programs pass forward slashes, which neither the page nor Explorer expects
    let path: PathBuf = path.components().collect();
    let kind = if path.is_dir() {
        comics::has_pictures(&path).then_some(Kind::Comic)?
    } else if path.is_file() {
        Kind::of_file(&path).or_else(|| docs::looks_like_text(&path).then_some(Kind::Document))?
    } else {
        return None;
    };
    Some(OpenFile {
        kind,
        name: path.file_name()?.to_string_lossy().into_owned(),
        path: path.to_string_lossy().into_owned(),
    })
}

/// An empty window that says which file could not be opened.
pub fn refuse(app: &AppHandle, path: &Path) -> tauri::Result<()> {
    let name = path.file_name().unwrap_or(path.as_os_str()).to_string_lossy();
    let name = utf8_percent_encode(&name, NON_ALPHANUMERIC);
    build(app, app.state::<Windows>().label(), None, &format!("index.html#{name}"))
}

pub fn open(app: &AppHandle, file: Option<OpenFile>) -> tauri::Result<()> {
    let state = app.state::<Windows>();
    let Some(file) = file else {
        return build(app, state.label(), None, "index.html");
    };
    let label = match state.claim(&file) {
        Ok(label) => label,
        Err(open) => {
            // A window that is still being built comes to the front by itself
            if let Some(window) = app.get_webview_window(&open) {
                window.unminimize()?;
                window.set_focus()?;
                window.emit_to(&open, "reopened", ())?;
            }
            return Ok(());
        }
    };
    let result = build(app, label.clone(), Some(file), "index.html");
    if result.is_err() {
        state.forget(&label);
    }
    result
}

fn build(app: &AppHandle, label: String, file: Option<OpenFile>, page: &str) -> tauri::Result<()> {
    let kind = file.as_ref().map(|f| f.kind);
    let video = file.as_ref().filter(|f| f.kind == Kind::Video).map(|f| f.path.clone());
    // Office and Markdown pages are light, code is dark
    let light = file.as_ref().is_some_and(|f| docs::is_paper(Path::new(&f.path)));
    let title = file.as_ref().map_or("Jhalak", |f| &f.name).to_owned();

    if let Some(file) = file {
        if matches!(file.kind, Kind::Image | Kind::Pdf) {
            app.asset_protocol_scope().allow_file(&file.path)?;
        }
    }

    let size = sizes::load(app, kind);
    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(page.into()))
        .title(title)
        .inner_size(size.width, size.height)
        .min_inner_size(sizes::MIN.0, sizes::MIN.1)
        .browser_accelerator_keys(false)
        // Without this the page is not told about a pinch. The page itself never zooms.
        .zoom_hotkeys_enabled(true)
        .additional_browser_args(ENGINE)
        .maximized(size.maximized)
        .decorations(false)
        .shadow(true);

    let builder = match sizes::place(app, size, app.webview_windows().len()) {
        Some((x, y)) => builder.position(x, y),
        None => builder.center(),
    };

    // mpv draws behind the page, so only video windows are transparent
    let builder = match kind {
        Some(Kind::Video) => builder.transparent(true),
        Some(Kind::Pdf) => builder.background_color(Color(0xef, 0xed, 0xf6, 0xff)),
        Some(Kind::Document) if light => builder.background_color(Color(0xef, 0xed, 0xf6, 0xff)),
        _ => builder.background_color(Color(0x12, 0x0a, 0x24, 0xff)),
    };
    builder.build()?.set_focus()?;
    if let Some(path) = video {
        let app = app.clone();
        // The page reports a failure when it asks for the engine
        std::thread::spawn(move || crate::player::start(&app, &label, &path));
    }
    Ok(())
}

pub fn kind_in(window: &Window) -> Option<Kind> {
    let state = window.state::<Windows>();
    let files = state.files.lock().unwrap();
    files.get(window.label()).map(|f| f.kind)
}

/// Brings up the library: the window that shows it already, or a new one.
#[tauri::command(async)]
pub fn open_library(app: AppHandle, state: State<Windows>) -> Result<(), String> {
    let found = app.webview_windows().into_iter().find(|(label, _)| !state.files.lock().unwrap().contains_key(label));
    let shown = match found {
        Some((_, window)) => window.unminimize().and_then(|()| window.set_focus()),
        None => open(&app, None),
    };
    shown.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn current_file(window: WebviewWindow, state: State<Windows>) -> Option<OpenFile> {
    state.files.lock().unwrap().get(window.label()).cloned()
}

/// Keeps track of the file after the page moves to another one in the folder.
#[tauri::command]
pub fn now_showing(window: WebviewWindow, state: State<Windows>, path: PathBuf) {
    if let Some(file) = describe(path) {
        state.files.lock().unwrap().insert(window.label().into(), file);
    }
}

#[tauri::command(async)]
pub fn show_in_folder(window: WebviewWindow, state: State<'_, Windows>) -> Result<(), String> {
    match current_file(window, state) {
        Some(file) => crate::shell::show_in_folder(Path::new(&file.path)),
        None => Ok(()),
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_claimed_once() {
        let file = |path: &str| OpenFile { path: path.into(), name: String::new(), kind: Kind::Pdf };
        let windows = Windows::default();
        let first = windows.claim(&file("C:\\a\\One.pdf")).unwrap();
        assert_eq!(windows.claim(&file("c:\\A\\one.PDF")), Err(first.clone()));
        assert!(windows.claim(&file("C:\\a\\two.pdf")).is_ok());
        windows.forget(&first);
        assert!(windows.claim(&file("C:\\a\\One.pdf")).is_ok());
    }

    #[test]
    fn forward_slashes_are_turned() {
        let dir = std::env::temp_dir().join(format!("jhalak-slash-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a photo.jpg");
        std::fs::write(&file, "").unwrap();
        let typed = file.to_string_lossy().replace('\\', "/");
        assert_eq!(describe(typed.into()).unwrap().path, file.to_string_lossy());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
