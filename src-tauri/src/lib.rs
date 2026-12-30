mod comics;
mod docs;
mod files;
mod frames;
mod images;
mod pages;
mod pdf;
mod peek;
mod player;
mod shell;
mod sizes;
mod update;
mod wic;
mod windows_open;

use files::Kind;
use std::path::{Path, PathBuf};
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

fn open_from_args(app: &AppHandle, args: &[String], cwd: &Path) {
    let paths: Vec<_> = args.iter().skip(1).map(|arg| cwd.join(arg)).collect();
    let files: Vec<_> = paths.iter().cloned().filter_map(windows_open::describe).collect();

    if files.is_empty() {
        let _ = match paths.first() {
            Some(path) => windows_open::refuse(app, path),
            None => windows_open::open(app, None, None),
        };
    }
    for file in files {
        let _ = windows_open::open(app, Some(file), None);
    }
}

fn path_in(request: &Request<Vec<u8>>) -> PathBuf {
    let encoded = request.uri().path().trim_start_matches('/');
    percent_encoding::percent_decode_str(encoded).decode_utf8_lossy().into_owned().into()
}

/// Answers `picture://<path>` with a PNG of an image the page cannot read by itself.
fn picture(app: &AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = path_in(&request);
    let origin = request.headers().get("Origin").cloned();
    let mut reply = Response::builder().header("Cache-Control", "no-cache");
    if let Some(origin) = origin {
        reply = reply.header("Access-Control-Allow-Origin", origin);
    }
    // The page may only read what was opened, the same as for every other image
    let allowed = app.asset_protocol_scope().is_allowed(&path);
    match allowed.then(|| images::for_page(&path)) {
        Some(Ok(png)) => reply.header("Content-Type", "image/png").body(png),
        _ => reply.status(404).body(Vec::new()),
    }
    .expect("valid response")
}

/// Answers `thumb://<path>` with a small picture of a file for the lists.
fn thumb(app: &AppHandle, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = &path_in(&request);
    let kind = if path.is_dir() { Some(Kind::Comic) } else { Kind::of_file(path) };
    let cache = app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir().join("jhalak"));
    let found = match kind {
        Some(Kind::Comic) => pages::kept(&cache.join("covers"), path, || comics::cover(path, 192)).map(|jpeg| (jpeg, "image/jpeg")),
        Some(Kind::Pdf) => pages::kept(&cache.join("pages"), path, || pages::first_page(path, 360)).map(|png| (png, "image/png")),
        Some(Kind::Image) => shell::thumbnail(path, 192),
        Some(Kind::Video) => shell::thumbnail(path, 192).or_else(|| Some((frames::thumbnail(&cache.join("frames"), path, 192)?, "image/jpeg"))),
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
    // A second launch hands its file to the first one, which may then come to the front
    let _ = unsafe { AllowSetForegroundWindow(ASFW_ANY) };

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
        .register_asynchronous_uri_scheme_protocol("picture", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || responder.respond(picture(&app, request)));
        })
        .register_asynchronous_uri_scheme_protocol("comic", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let path = path_in(&request);
                responder.respond(comics::page(&app, &path, &request));
            });
        })
        .manage(comics::Shelf::default())
        .manage(windows_open::Windows::default())
        .manage(player::Players::default())
        .manage(update::Pending::default())
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { .. } => {
                let _ = sizes::save(window, windows_open::kind_in(window));
            }
            WindowEvent::Focused(true) => window.state::<windows_open::Windows>().used(window.label()),
            WindowEvent::Destroyed => {
                window.state::<windows_open::Windows>().forget(window.label());
                window.state::<player::Players>().forget(window.label());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            comics::open_comic,
            docs::document_pictures,
            docs::open_with,
            docs::read_text,
            docs::read_word,
            docs::read_workbook,
            docs::stamp,
            files::delete_file,
            files::file_exists,
            files::media_seconds,
            files::siblings,
            images::image_info,
            images::image_problem,
            images::save_image_copy,
            peek::peek,
            pdf::open_link,
            pdf::unicode_font,
            pdf::write_file,
            player::start_player,
            update::check_update,
            update::install_update,
            windows_open::close_tab,
            windows_open::current_tabs,
            windows_open::move_to_window,
            windows_open::now_showing,
            windows_open::open_library,
            windows_open::open_files,
            windows_open::set_active,
            windows_open::show_in_folder,
        ])
        .setup(|app| {
            comics::clear_unpacked(app.handle());
            let args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            open_from_args(app.handle(), &args, &cwd);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not start Jhalak")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                update::run_pending(app);
            }
        });
}
