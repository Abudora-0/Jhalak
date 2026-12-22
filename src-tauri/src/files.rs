use crate::shell;
use serde::Serialize;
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
            "mkv" | "mp4" | "webm" | "avi" | "mov" => Some(Self::Video),
            "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" | "svg" => Some(Self::Image),
            "pdf" => Some(Self::Pdf),
            _ => None,
        }
    }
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
        .filter(|p| Kind::of(p) == Some(kind))
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    paths.sort_by(|a, b| shell::explorer_order(a, b));
    Some(paths)
}

#[tauri::command(async)]
pub fn siblings(app: AppHandle, path: PathBuf) -> Folder {
    let own = path.to_string_lossy().into_owned();
    let paths = same_kind(&path).unwrap_or_default();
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
    match paths.iter().position(|p| p.eq_ignore_ascii_case(&own)) {
        Some(index) => Folder { paths, index },
        None => Folder { paths: vec![own], index: 0 },
    }
}

#[tauri::command(async)]
pub fn media_seconds(path: PathBuf) -> Option<f64> {
    shell::seconds(&path)
}

#[tauri::command(async)]
pub fn delete_file(path: PathBuf) -> Result<(), String> {
    if Kind::of(&path) != Some(Kind::Image) {
        return Err("Only images can be deleted from Jhalak".into());
    }
    shell::recycle(&path)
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
