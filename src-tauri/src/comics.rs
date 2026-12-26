//! Comic books: a zip or a folder of pictures, read page by page. RAR and 7z are unpacked first.

use crate::shell;
use image::{ImageFormat, ImageReader};
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::fs::{self, File};
use std::hash::{Hash, Hasher};
use std::io::{BufReader, Cursor, Read};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager, State};
use zip::ZipArchive;

const PICTURES: [&str; 8] = ["jpg", "jpeg", "jfif", "png", "webp", "gif", "bmp", "avif"];
const DAMAGED: &str = "Jhalak could not open this comic. It may be damaged.";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

enum Book {
    Zip { path: PathBuf, names: Vec<String> },
    Files(Vec<PathBuf>),
}

/// The books that are open. The page can only read pages of these.
#[derive(Default)]
pub struct Shelf(Mutex<HashMap<PathBuf, Arc<Book>>>);

fn is_picture(name: &str) -> bool {
    let file = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let known = |ext: &str| PICTURES.iter().any(|p| ext.eq_ignore_ascii_case(p));
    // Macs add their own small copies of every file
    !file.starts_with('.')
        && !name.starts_with("__MACOSX")
        && Path::new(file).extension().and_then(|e| e.to_str()).is_some_and(known)
}

/// Says whether a folder can be read as a comic.
pub fn has_pictures(folder: &Path) -> bool {
    fs::read_dir(folder).is_ok_and(|entries| {
        entries.flatten().any(|e| e.file_type().is_ok_and(|t| t.is_file()) && is_picture(&e.file_name().to_string_lossy()))
    })
}

/// Pictures in the folder, and below it when `deep`. Links are left alone.
fn gather(folder: &Path, deep: bool, found: &mut Vec<String>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_file() && is_picture(&entry.file_name().to_string_lossy()) {
            found.push(entry.path().to_string_lossy().into_owned());
        } else if kind.is_dir() && deep {
            gather(&entry.path(), deep, found);
        }
    }
}

fn in_folder(folder: &Path, deep: bool) -> Book {
    let mut found = Vec::new();
    gather(folder, deep, &mut found);
    found.sort_by(|a, b| shell::explorer_order(a, b));
    Book::Files(found.into_iter().map(PathBuf::from).collect())
}

fn archive(path: &Path) -> Option<ZipArchive<BufReader<File>>> {
    ZipArchive::new(BufReader::new(File::open(path).ok()?)).ok()
}

fn zipped(path: &Path) -> Option<Book> {
    let mut names: Vec<String> = archive(path)?.file_names().filter_map(Result::ok).filter(|n| is_picture(n)).map(String::from).collect();
    names.sort_by(|a, b| shell::explorer_order(a, b));
    Some(Book::Zip { path: path.to_owned(), names })
}

/// Unpacks a RAR or 7z book with the tar that comes with Windows.
fn unpack(app: &AppHandle, path: &Path) -> Option<PathBuf> {
    let mut hash = DefaultHasher::new();
    let about = path.metadata().ok()?;
    (path, about.len(), about.modified().ok()?).hash(&mut hash);
    let folder = unpacked(app)?.join(format!("{:016x}", hash.finish()));
    let done = folder.join(".done");
    if !done.exists() {
        fs::create_dir_all(&folder).ok()?;
        let tar = PathBuf::from(std::env::var_os("SystemRoot")?).join("System32").join("tar.exe");
        let status = Command::new(tar).arg("-xf").arg(path).arg("-C").arg(&folder).creation_flags(CREATE_NO_WINDOW).status();
        if !status.is_ok_and(|s| s.success()) {
            let _ = fs::remove_dir_all(&folder);
            return None;
        }
        File::create(done).ok()?;
    }
    Some(folder)
}

fn unpacked(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_cache_dir().ok()?.join("comics"))
}

/// Unpacked books are only kept while Jhalak runs.
pub fn clear_unpacked(app: &AppHandle) {
    if let Some(folder) = unpacked(app) {
        let _ = fs::remove_dir_all(folder);
    }
}

/// A folder or a zip. Many files named .cbr are zips as well.
fn readable(path: &Path) -> Option<Book> {
    if path.is_dir() {
        Some(in_folder(path, false))
    } else {
        zipped(path)
    }
}

fn dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    ImageReader::new(Cursor::new(bytes)).with_guessed_format().ok()?.into_dimensions().ok()
}

/// Width and height from the start of a picture, or a usual page shape when they cannot be read.
fn shape(mut read: impl FnMut(u64) -> Option<Vec<u8>>) -> (u32, u32) {
    let start = read(64 * 1024).and_then(|bytes| dimensions(&bytes));
    start.or_else(|| dimensions(&read(u64::MAX)?)).unwrap_or((2, 3))
}

fn head(source: impl Read, limit: u64) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    source.take(limit).read_to_end(&mut bytes).ok()?;
    Some(bytes)
}

impl Book {
    fn name(&self, index: usize) -> Option<String> {
        match self {
            Book::Zip { names, .. } => names.get(index).cloned(),
            Book::Files(files) => Some(files.get(index)?.to_string_lossy().into_owned()),
        }
    }

    fn page(&self, index: usize) -> Option<Vec<u8>> {
        match self {
            Book::Zip { path, names } => head(archive(path)?.by_name(names.get(index)?).ok()?, u64::MAX),
            Book::Files(files) => fs::read(files.get(index)?).ok(),
        }
    }

    fn shapes(&self) -> Option<Vec<(u32, u32)>> {
        Some(match self {
            Book::Zip { path, names } => {
                let mut zip = archive(path)?;
                names.iter().map(|name| shape(|limit| head(zip.by_name(name).ok()?, limit))).collect()
            }
            Book::Files(files) => files.iter().map(|file| shape(|limit| head(File::open(file).ok()?, limit))).collect(),
        })
    }
}

/// The size of every page of the book, in reading order.
#[tauri::command(async)]
pub fn open_comic(app: AppHandle, shelf: State<Shelf>, path: PathBuf) -> Result<Vec<(u32, u32)>, String> {
    let book = match readable(&path) {
        Some(book) => book,
        None => in_folder(&unpack(&app, &path).ok_or(DAMAGED)?, true),
    };
    let shapes = book.shapes().ok_or(DAMAGED)?;
    if shapes.is_empty() {
        return Err("There are no pictures in this comic.".into());
    }
    shelf.0.lock().unwrap().insert(path, Arc::new(book));
    Ok(shapes)
}

/// Answers `comic://<path>?p=<number>` with one page of an open book.
pub fn page(app: &AppHandle, path: &Path, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let index = request.uri().query().and_then(|q| q.split('&').find_map(|p| p.strip_prefix("p="))?.parse().ok());
    let book = app.state::<Shelf>().0.lock().unwrap().get(path).cloned();
    let found = book.zip(index).and_then(|(book, index)| Some((book.page(index)?, book.name(index)?)));
    let Some((bytes, name)) = found else {
        return Response::builder().status(404).body(Vec::new()).expect("valid response");
    };
    let ext = Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    let kind = match ext.as_str() {
        "jpg" | "jfif" => "jpeg",
        other => other,
    };
    Response::builder()
        .header("Content-Type", format!("image/{kind}"))
        .header("Cache-Control", "max-age=600")
        .body(bytes)
        .expect("valid response")
}

/// The top of the first page as a small JPEG, for the library.
pub fn cover(path: &Path, width: u32) -> Option<Vec<u8>> {
    let first = image::load_from_memory(&readable(path)?.page(0)?).ok()?;
    let height = first.height().min(first.width() * 3 / 2);
    let small = first.crop_imm(0, 0, first.width(), height).thumbnail(width, width * 3 / 2).to_rgb8();
    let mut jpeg = Cursor::new(Vec::new());
    small.write_to(&mut jpeg, ImageFormat::Jpeg).ok()?;
    Some(jpeg.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        image::RgbImage::new(width, height).write_to(&mut bytes, ImageFormat::Png).unwrap();
        bytes.into_inner()
    }

    #[test]
    fn a_zip_is_read_in_page_order() {
        let dir = std::env::temp_dir().join(format!("jhalak-comic-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("chapter 1.cbz");
        let mut zip = zip::ZipWriter::new(File::create(&path).unwrap());
        for (name, width) in [("10.png", 30), ("2.png", 20), ("notes.txt", 1), ("__MACOSX/1.png", 1), ("1.png", 10)] {
            zip.start_file(name, SimpleFileOptions::default()).unwrap();
            zip.write_all(&png(width, 40)).unwrap();
        }
        zip.finish().unwrap();
        let book = readable(&path).unwrap();
        assert_eq!(book.shapes().unwrap(), [(10, 40), (20, 40), (30, 40)]);
        assert_eq!(book.name(1).as_deref(), Some("2.png"));
        assert!(book.page(3).is_none());
        assert!(cover(&path, 8).is_some());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_folder_with_pictures_is_a_comic() {
        let dir = std::env::temp_dir().join(format!("jhalak-folder-{}", std::process::id()));
        fs::create_dir_all(dir.join("sub")).unwrap();
        assert!(!has_pictures(&dir));
        for name in ["b10.png", "b2.png", "sub/c.png"] {
            fs::write(dir.join(name), png(5, 5)).unwrap();
        }
        assert!(has_pictures(&dir));
        assert_eq!(in_folder(&dir, false).shapes().unwrap().len(), 2);
        assert_eq!(in_folder(&dir, true).shapes().unwrap().len(), 3);
        assert!(in_folder(&dir, false).name(0).unwrap().ends_with("b2.png"));
        fs::remove_dir_all(dir).unwrap();
    }
}
