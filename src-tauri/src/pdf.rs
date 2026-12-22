use crate::files::Kind;
use crate::images::write_safely;
use std::io::Write;
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};

/// Saves the bytes in the request body. The page only calls this after the user picked where.
#[tauri::command(async)]
pub fn write_pdf(request: Request) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("No data to save".into());
    };
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .ok_or("No file name")?;
    let path = PathBuf::from(
        percent_encoding::percent_decode_str(path)
            .decode_utf8()
            .map_err(|e| e.to_string())?
            .as_ref(),
    );
    if Kind::of(&path) != Some(Kind::Pdf) || !bytes.starts_with(b"%PDF-") {
        return Err("The name must end in .pdf".into());
    }
    write_safely(&path, |out| out.write_all(bytes).map_err(|e| e.to_string()))
}

/// Segoe UI covers the scripts that PDF's built-in Helvetica cannot, Urdu included.
#[tauri::command(async)]
pub fn unicode_font() -> Result<Response, String> {
    let windows = std::env::var_os("WINDIR").ok_or("Windows folder not found")?;
    std::fs::read(PathBuf::from(windows).join("Fonts\\segoeui.ttf"))
        .map(Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn open_link(url: String) -> Result<(), String> {
    let lower = url.to_ascii_lowercase();
    if !["https://", "http://", "mailto:"].iter().any(|s| lower.starts_with(s)) {
        return Err("Only web and mail links can be opened".into());
    }
    crate::shell::open_url(&url)
}
