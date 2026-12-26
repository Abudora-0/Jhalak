use crate::{comics, shell};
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
    Comic,
    Document,
}

/// Files that are known by their whole name.
const NAMED: &[&str] = &[
    "dockerfile", "makefile", "license", "readme", ".gitignore", ".gitattributes", ".editorconfig", ".env",
];

impl Kind {
    pub fn of(path: &Path) -> Option<Self> {
        let name = path.file_name()?.to_str()?.to_ascii_lowercase();
        if NAMED.contains(&name.as_str()) {
            return Some(Self::Document);
        }
        let ext = path.extension()?.to_str()?.to_ascii_lowercase();
        match ext.as_str() {
            "mkv" | "mp4" | "webm" | "avi" | "mov" | "m4v" | "wmv" | "flv" | "mpg" | "mpeg"
            | "ts" | "mts" | "m2ts" | "3gp" | "ogv" => Some(Self::Video),
            "jpg" | "jpeg" | "jfif" | "png" | "gif" | "webp" | "avif" | "bmp" | "ico" | "svg"
            | "tif" | "tiff" | "heic" | "heif" => Some(Self::Image),
            "pdf" => Some(Self::Pdf),
            "cbz" | "cbr" | "cb7" | "zip" => Some(Self::Comic),
            "docx" | "docm" | "doc" | "xlsx" | "xls" | "xlsm" | "xlsb" | "ods" | "csv" | "tsv" | "md"
            | "markdown" | "txt" | "log" | "ini" | "cfg" | "conf" | "env" | "json" | "jsonc" | "xml"
            | "yml" | "yaml" | "toml" | "html" | "htm" | "css" | "scss" | "less" | "js" | "mjs" | "cjs"
            | "jsx" | "tsx" | "svelte" | "vue" | "py" | "rs" | "go" | "java" | "kt" | "c" | "h" | "cpp"
            | "hpp" | "cc" | "cs" | "php" | "rb" | "swift" | "dart" | "lua" | "r" | "sh" | "bash" | "ps1"
            | "psm1" | "bat" | "cmd" | "sql" | "gradle" | "properties" | "srt" | "vtt" => Some(Self::Document),
            _ => None,
        }
    }

    /// Like `of`, but looks inside a `.ts` file, which is more often TypeScript than video.
    pub fn of_file(path: &Path) -> Option<Self> {
        let ts = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("ts"));
        if ts && !is_transport_stream(path) {
            return Some(Self::Document);
        }
        Self::of(path)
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

/// A comic can be a folder of pictures. Its neighbours are the other chapters.
fn folders_with_pictures(path: &Path) -> Option<Vec<String>> {
    let mut paths: Vec<String> = std::fs::read_dir(path.parent()?)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| p.is_dir() && comics::has_pictures(p))
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    paths.sort_by(|a, b| shell::explorer_order(a, b));
    Some(paths)
}

#[tauri::command(async)]
pub fn siblings(app: AppHandle, path: PathBuf) -> Folder {
    let own = path.to_string_lossy().into_owned();
    let found = if path.is_dir() { folders_with_pictures(&path) } else { same_kind(&path) };
    let mut paths = found.unwrap_or_default();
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
        assert_eq!(Kind::of(Path::new("One Piece 1.CBZ")), Some(Kind::Comic));
        assert_eq!(Kind::of(Path::new("notes.TXT")), Some(Kind::Document));
        assert_eq!(Kind::of(Path::new("a/Dockerfile")), Some(Kind::Document));
        assert_eq!(Kind::of(Path::new("a/.gitignore")), Some(Kind::Document));
        assert_eq!(Kind::of(Path::new("setup.exe")), None);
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
        assert_eq!(Kind::of_file(&code), Some(Kind::Document));
        assert_eq!(Kind::of_file(&film), Some(Kind::Video));
        assert_eq!(same_kind(&film).unwrap().len(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn lists_one_kind_in_explorer_order() {
        let dir = std::env::temp_dir().join(format!("jhalak-list-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("folder.png")).unwrap();
        for name in ["img10.png", "img2.PNG", "img1.jpg", "clip.mkv", "a.exe"] {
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
