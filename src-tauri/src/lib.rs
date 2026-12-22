mod files;
mod frames;
mod images;
mod pdf;
mod shell;
mod sizes;
mod windows_open;

use files::Kind;
use std::path::Path;
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager};

fn open_from_args(app: &AppHandle, args: &[String], cwd: &Path) {
    let files: Vec<_> = args
        .iter()
        .skip(1)
        .filter_map(|arg| windows_open::describe(cwd.join(arg)))
        .collect();

    if files.is_empty() {
        let _ = windows_open::open(app, None);
    }
    for file in files {
        let _ = windows_open::open(app, Some(file));
    }
}

/// Answers `thumb://<path>` with a small picture of a video or an image.
fn thumb(app: &AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let encoded = request.uri().path().trim_start_matches('/');
    let path = percent_encoding::percent_decode_str(encoded).decode_utf8_lossy();
    let path = Path::new(path.as_ref());
    let found = match Kind::of(path) {
        Some(Kind::Image) => shell::thumbnail(path, 192),
        Some(Kind::Video) => shell::thumbnail(path, 192).or_else(|| {
            let cache = app.path().app_cache_dir().ok()?.join("frames");
            Some((frames::thumbnail(&cache, path, 192)?, "image/jpeg"))
        }),
        _ => None,
    };
    match found {
        Some((bytes, mime)) => Response::builder()
            .header("Content-Type", mime)
            .header("Cache-Control", "max-age=3600")
            .body(bytes),
        None => Response::builder().status(404).body(Vec::new()),
    }
    .expect("valid response")
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            // Building a window inside this callback can deadlock on Windows
            let app = app.clone();
            std::thread::spawn(move || open_from_args(&app, &args, Path::new(&cwd)));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_libmpv::init())
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || responder.respond(thumb(&app, request)));
        })
        .manage(windows_open::Windows::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                let _ = sizes::save(window, windows_open::kind_in(window));
            }
        })
        .invoke_handler(tauri::generate_handler![
            files::delete_file,
            files::media_seconds,
            files::siblings,
            images::image_info,
            images::save_image_copy,
            pdf::open_link,
            pdf::unicode_font,
            pdf::write_pdf,
            windows_open::current_file,
            windows_open::open_files,
        ])
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            open_from_args(app.handle(), &args, &cwd);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("could not start Jhalak");
}
