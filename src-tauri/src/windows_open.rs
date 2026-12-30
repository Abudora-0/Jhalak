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

/// The files of one window, each in its own tab. A window with none shows the library.
#[derive(Clone, Default, Serialize)]
pub struct Tabs {
    pub files: Vec<OpenFile>,
    pub active: usize,
}

impl Tabs {
    fn position(&self, path: &str) -> Option<usize> {
        self.files.iter().position(|f| f.path.eq_ignore_ascii_case(path))
    }

    fn current(&self) -> Option<&OpenFile> {
        self.files.get(self.active)
    }

    fn remove(&mut self, path: &str) -> Option<OpenFile> {
        let at = self.position(path)?;
        let file = self.files.remove(at);
        if self.active > at || self.active >= self.files.len() {
            self.active = self.active.saturating_sub(1);
        }
        Some(file)
    }

    /// The video engine draws behind a window of its own, so videos get no tabs.
    fn takes_tabs(&self) -> bool {
        self.files.iter().all(|f| f.kind != Kind::Video)
    }
}

#[derive(Default)]
struct Opened {
    windows: HashMap<String, Tabs>,
    /// Window labels, the one used last at the end.
    recent: Vec<String>,
}

#[derive(Debug, PartialEq)]
enum Place {
    /// The window shows the file in a tab, old or new.
    Window(String),
    New(String),
}

#[derive(Default)]
pub struct Windows {
    opened: Mutex<Opened>,
    next: AtomicUsize,
}

impl Windows {
    /// Decides where a file goes and notes it there, in one step so two launches cannot cross.
    fn place(&self, file: &OpenFile, from: Option<&str>) -> Place {
        let mut opened = self.opened.lock().unwrap();
        let Opened { windows, recent } = &mut *opened;
        for (label, tabs) in windows.iter_mut() {
            if let Some(at) = tabs.position(&file.path) {
                tabs.active = at;
                return Place::Window(label.clone());
            }
        }
        if file.kind != Kind::Video {
            let takes = |label: &&str| windows.get(*label).is_some_and(Tabs::takes_tabs);
            let host = from.filter(takes).or_else(|| recent.iter().rev().map(String::as_str).find(takes));
            if let Some(label) = host.map(str::to_owned) {
                let tabs = windows.get_mut(&label).expect("the host is open");
                tabs.files.push(file.clone());
                tabs.active = tabs.files.len() - 1;
                return Place::Window(label);
            }
        }
        let label = self.label();
        windows.insert(label.clone(), Tabs { files: vec![file.clone()], active: 0 });
        recent.push(label.clone());
        Place::New(label)
    }

    /// A new window for the library, or for a file that leaves its tab.
    fn add(&self, file: Option<OpenFile>) -> String {
        let label = self.label();
        let mut opened = self.opened.lock().unwrap();
        opened.windows.insert(label.clone(), Tabs { files: file.into_iter().collect(), active: 0 });
        opened.recent.push(label.clone());
        label
    }

    fn label(&self) -> String {
        format!("view-{}", self.next.fetch_add(1, Ordering::Relaxed))
    }

    fn tabs(&self, label: &str) -> Tabs {
        self.opened.lock().unwrap().windows.get(label).cloned().unwrap_or_default()
    }

    fn change(&self, label: &str, change: impl FnOnce(&mut Tabs)) {
        if let Some(tabs) = self.opened.lock().unwrap().windows.get_mut(label) {
            change(tabs);
        }
    }

    /// The file of the tab in front.
    pub fn shown(&self, label: &str) -> Option<OpenFile> {
        self.tabs(label).current().cloned()
    }

    pub fn used(&self, label: &str) {
        let mut opened = self.opened.lock().unwrap();
        if opened.windows.contains_key(label) {
            opened.recent.retain(|l| l != label);
            opened.recent.push(label.into());
        }
    }

    pub fn forget(&self, label: &str) {
        let mut opened = self.opened.lock().unwrap();
        opened.windows.remove(label);
        opened.recent.retain(|l| l != label);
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
    let label = app.state::<Windows>().add(None);
    build(app, label, None, &format!("index.html#{name}"))
}

/// Shows a file in a tab or a new window. `from` is the window that asked.
pub fn open(app: &AppHandle, file: Option<OpenFile>, from: Option<&str>) -> tauri::Result<()> {
    let state = app.state::<Windows>();
    let Some(file) = file else {
        return build(app, state.add(None), None, "index.html");
    };
    match state.place(&file, from) {
        Place::Window(label) => {
            allow(app, &file)?;
            // A window that is still being built asks for its tabs and comes to the front by itself
            if let Some(window) = app.get_webview_window(&label) {
                window.unminimize()?;
                window.set_focus()?;
                window.emit_to(&label, "show", &file.path)?;
            }
            Ok(())
        }
        Place::New(label) => build_or_forget(app, label, file),
    }
}

fn build_or_forget(app: &AppHandle, label: String, file: OpenFile) -> tauri::Result<()> {
    let result = build(app, label.clone(), Some(file), "index.html");
    if result.is_err() {
        app.state::<Windows>().forget(&label);
    }
    result
}

/// The page may read the files of these kinds itself.
fn allow(app: &AppHandle, file: &OpenFile) -> tauri::Result<()> {
    if matches!(file.kind, Kind::Image | Kind::Pdf) {
        app.asset_protocol_scope().allow_file(&file.path)?;
    }
    Ok(())
}

fn build(app: &AppHandle, label: String, file: Option<OpenFile>, page: &str) -> tauri::Result<()> {
    let kind = file.as_ref().map(|f| f.kind);
    let video = file.as_ref().filter(|f| f.kind == Kind::Video).map(|f| f.path.clone());
    // Office and Markdown pages are light, code is dark
    let light = file.as_ref().is_some_and(|f| docs::is_paper(Path::new(&f.path)));
    let title = file.as_ref().map_or("Jhalak", |f| &f.name).to_owned();

    if let Some(file) = &file {
        allow(app, file)?;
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
    window.state::<Windows>().shown(window.label()).map(|f| f.kind)
}

/// Brings up the library: the window that shows it already, or a new one.
#[tauri::command(async)]
pub fn open_library(app: AppHandle, state: State<Windows>) -> Result<(), String> {
    let found = app.webview_windows().into_iter().find(|(label, _)| state.tabs(label).files.is_empty());
    let shown = match found {
        Some((_, window)) => window.unminimize().and_then(|()| window.set_focus()),
        None => open(&app, None, None),
    };
    shown.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn current_tabs(window: WebviewWindow, state: State<Windows>) -> Tabs {
    state.tabs(window.label())
}

#[tauri::command]
pub fn set_active(window: WebviewWindow, state: State<Windows>, path: String) {
    state.change(window.label(), |tabs| tabs.active = tabs.position(&path).unwrap_or(tabs.active));
}

/// Keeps track of the file after a tab moves to another one in the folder.
#[tauri::command(async)]
pub fn now_showing(window: WebviewWindow, state: State<'_, Windows>, from: String, to: PathBuf) {
    if let Some(file) = describe(to) {
        state.change(window.label(), |tabs| {
            if let Some(at) = tabs.position(&from) {
                tabs.files[at] = file;
            }
        });
    }
}

#[tauri::command]
pub fn close_tab(window: WebviewWindow, state: State<Windows>, path: String) {
    state.change(window.label(), |tabs| {
        tabs.remove(&path);
    });
}

#[tauri::command(async)]
pub fn move_to_window(app: AppHandle, window: WebviewWindow, state: State<Windows>, path: String) -> Result<(), String> {
    let mut moved = None;
    state.change(window.label(), |tabs| moved = tabs.remove(&path));
    let Some(file) = moved else { return Ok(()) };
    let label = state.add(Some(file.clone()));
    build_or_forget(&app, label, file).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn show_in_folder(window: WebviewWindow, state: State<'_, Windows>) -> Result<(), String> {
    match state.shown(window.label()) {
        Some(file) => crate::shell::show_in_folder(Path::new(&file.path)),
        None => Ok(()),
    }
}

/// Opens each file, in a tab of this window where it can, and returns the unsupported ones.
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
            Some(file) => opened |= open(&app, Some(file), Some(window.label())).is_ok(),
            None => refused.push(path.to_string_lossy().into_owned()),
        }
    }
    // An empty window has done its job once a file opens elsewhere
    if opened && state.tabs(window.label()).files.is_empty() {
        let _ = window.close();
    }
    refused
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, kind: Kind) -> OpenFile {
        OpenFile { path: path.into(), name: String::new(), kind }
    }

    #[test]
    fn files_share_a_window_and_videos_do_not() {
        let windows = Windows::default();
        let Place::New(first) = windows.place(&file("C:\\a\\One.pdf", Kind::Pdf), None) else { panic!("no window") };
        let shown = Place::Window(first.clone());
        assert_eq!(windows.place(&file("c:\\A\\one.PDF", Kind::Pdf), None), shown);
        assert_eq!(windows.place(&file("C:\\a\\two.png", Kind::Image), None), shown);
        assert_eq!(windows.tabs(&first).files.len(), 2);

        let Place::New(video) = windows.place(&file("C:\\a\\film.mp4", Kind::Video), Some(&first)) else { panic!("no window") };
        windows.used(&video);
        assert_eq!(windows.place(&file("C:\\a\\three.pdf", Kind::Pdf), Some(&video)), shown);
        assert_eq!(windows.tabs(&first).active, 2);
    }

    #[test]
    fn closing_a_tab_keeps_the_others_in_place() {
        let mut tabs = Tabs { files: ["a", "b", "c"].map(|p| file(p, Kind::Pdf)).to_vec(), active: 2 };
        tabs.remove("a");
        assert_eq!(tabs.current().unwrap().path, "c");
        tabs.remove("c");
        assert_eq!(tabs.current().unwrap().path, "b");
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
