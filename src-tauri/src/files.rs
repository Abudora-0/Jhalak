use crate::shell;
use serde::Serialize;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Video,
    Image,
    Pdf,
}

impl Kind {
    pub fn of(path: &Path) -> Option<Self> {
        let ext = path.extension()?.to_str()?.to_ascii_lowercase();
        match ext.as_str() {
            "mkv" | "mp4" | "webm" | "avi" | "mov" | "m4v" | "wmv" | "flv" | "mpg" | "mpeg"
            | "ts" | "mts" | "m2ts" | "3gp" | "ogv" => Some(Self::Video),
            "jpg" | "jpeg" | "jfif" | "png" | "gif" | "webp" | "avif" | "bmp" | "ico" | "svg"
            | "tif" | "tiff" | "heic" | "heif" => Some(Self::Image),
            "pdf" => Some(Self::Pdf),
            _ => None,
        }
    }

    /// Like `of`, but looks inside a `.ts` file, which is more often TypeScript than video.
    pub fn of_file(path: &Path) -> Option<Self> {
        let kind = Self::of(path)?;
        let ts = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("ts"));
        (!ts || is_transport_stream(path)).then_some(kind)
    }
}

/// Every packet of a transport stream is 188 bytes long and starts with the same byte.
fn is_transport_stream(path: &Path) -> bool {
    let mut start = [0; 189];
    let read = File::open(path).and_then(|mut file| file.read_exact(&mut start));
    read.is_ok() && start[0] == 0x47 && start[188] == 0x47
}

#[derive(Serialize)]
pub struct Folder {
    paths: Vec<String>,
    index: usize,
}

fn same_kind(path: &Path) -> Option<Vec<String>> {
    let kind = Kind::of(path)?;
    let mut paths: Vec<String> = std::fs::read_dir(path.parent()?)
        .ok()?
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| !t.is_dir()))
        .map(|entry| entry.path())
        .filter(|p| Kind::of_file(p) == Some(kind))
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    paths.sort_by(|a, b| shell::explorer_order(a, b));
    Some(paths)
}

#[tauri::command(async)]
pub fn siblings(app: AppHandle, path: PathBuf) -> Folder {
    let own = path.to_string_lossy().into_owned();
    let mut paths = same_kind(&path).unwrap_or_default();
    // A file that was removed elsewhere keeps its place until the window moves on
    if !paths.iter().any(|p| p.eq_ignore_ascii_case(&own)) {
        paths.push(own.clone());
        paths.sort_by(|a, b| shell::explorer_order(a, b));
    }
    if Kind::of(&path) == Some(Kind::Image) {
        if let Some(folder) = path.parent() {
            let _ = app.asset_protocol_scope().allow_directory(folder, false);
        }
    }
    if Kind::of(&path) == Some(Kind::Pdf) {
        for file in &paths {
            let _ = app.asset_protocol_scope().allow_file(file);
        }
    }
    let index = paths.iter().position(|p| p.eq_ignore_ascii_case(&own)).unwrap_or_default();
    Folder { paths, index }
}

#[tauri::command(async)]
pub fn file_exists(path: PathBuf) -> bool {
    path.exists()
}

#[tauri::command(async)]
pub fn media_seconds(path: PathBuf) -> Option<f64> {
    shell::seconds(&path)
}

/// Says whether there was still something to delete.
#[tauri::command(async)]
pub fn delete_file(path: PathBuf) -> Result<bool, String> {
    if Kind::of(&path) != Some(Kind::Image) {
        return Err("Only images can be deleted from Jhalak".into());
    }
    if !path.exists() {
        return Ok(false);
    }
    shell::recycle(&path).map(|()| true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kind_ignores_case_and_rejects_unknown() {
        assert_eq!(Kind::of(Path::new("a/B.MKV")), Some(Kind::Video));
        assert_eq!(Kind::of(Path::new("photo.JPeG")), Some(Kind::Image));
        assert_eq!(Kind::of(Path::new("x.pdf")), Some(Kind::Pdf));
        assert_eq!(Kind::of(Path::new("notes.txt")), None);
        assert_eq!(Kind::of(Path::new("noext")), None);
    }

    #[test]
    fn typescript_is_not_a_video() {
        let dir = std::env::temp_dir().join(format!("jhalak-ts-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (code, film) = (dir.join("main.ts"), dir.join("film.TS"));
        std::fs::write(&code, "Generated".repeat(40)).unwrap();
        let mut packets = vec![0u8; 188 * 3];
        packets.iter_mut().step_by(188).for_each(|b| *b = 0x47);
        std::fs::write(&film, packets).unwrap();
        assert_eq!(Kind::of_file(&code), None);
        assert_eq!(Kind::of_file(&film), Some(Kind::Video));
        assert_eq!(same_kind(&film).unwrap().len(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn lists_one_kind_in_explorer_order() {
        let dir = std::env::temp_dir().join(format!("jhalak-list-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("folder.png")).unwrap();
        for name in ["img10.png", "img2.PNG", "img1.jpg", "clip.mkv", "a.txt"] {
            std::fs::write(dir.join(name), "").unwrap();
        }
        let names: Vec<_> = same_kind(&dir.join("img1.jpg"))
            .unwrap()
            .iter()
            .map(|p| Path::new(p).file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["img1.jpg", "img2.PNG", "img10.png"]);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
