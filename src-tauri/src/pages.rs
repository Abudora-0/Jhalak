//! The first page of a PDF as a picture, drawn by the PDF reader that comes with Windows.

use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::sync::Mutex;
use windows::core::HSTRING;
use windows::Data::Pdf::{PdfDocument, PdfPageRenderOptions};
use windows::Storage::StorageFile;
use windows::Storage::Streams::{DataReader, InMemoryRandomAccessStream};

fn render(path: &Path, width: u32) -> windows::core::Result<Vec<u8>> {
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path))?.join()?;
    let page = PdfDocument::LoadFromFileAsync(&file)?.join()?.GetPage(0)?;
    let options = PdfPageRenderOptions::new()?;
    options.SetDestinationWidth(width)?;
    let picture = InMemoryRandomAccessStream::new()?;
    page.RenderWithOptionsToStreamAsync(&picture, &options)?.join()?;
    let size = picture.Size()? as u32;
    let reader = DataReader::CreateDataReader(&picture.GetInputStreamAt(0)?)?;
    reader.LoadAsync(size)?.join()?;
    let mut bytes = vec![0; size as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

/// Pictures that take real work are made one at a time and kept for next time.
pub fn kept(cache: &Path, path: &Path, make: impl FnOnce() -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    let meta = path.metadata().ok()?;
    let mut hash = DefaultHasher::new();
    (path, meta.len(), meta.modified().ok()).hash(&mut hash);
    let saved = cache.join(format!("{:016x}", hash.finish()));
    if let Ok(bytes) = std::fs::read(&saved) {
        return Some(bytes);
    }
    // A library full of files must not take every core
    static TURN: Mutex<()> = Mutex::new(());
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    let bytes = make()?;
    let _ = std::fs::create_dir_all(cache).and_then(|()| std::fs::write(&saved, &bytes));
    Some(bytes)
}

/// A PNG of the first page. None for a file with a password.
pub fn first_page(path: &Path, width: u32) -> Option<Vec<u8>> {
    render(path, width).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Windows turns a PDF down without a table of where its objects are
    fn one_page() -> String {
        let objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]>>"];
        let mut pdf = String::from("%PDF-1.4\n");
        let mut table = String::from("xref\n0 4\n0000000000 65535 f \n");
        for (i, object) in objects.iter().enumerate() {
            table += &format!("{:010} 00000 n \n", pdf.len());
            pdf += &format!("{} 0 obj\n{object}\nendobj\n", i + 1);
        }
        let at = pdf.len();
        pdf + &table + &format!("trailer\n<</Root 1 0 R/Size 4>>\nstartxref\n{at}\n%%EOF")
    }

    #[test]
    fn a_first_page_becomes_a_picture() {
        let dir = std::env::temp_dir().join(format!("jhalak-pages-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let pdf = dir.join("one.pdf");
        std::fs::write(&pdf, one_page()).unwrap();
        let picture = kept(&dir.join("cache"), &pdf, || first_page(&pdf, 100)).expect("a picture");
        assert!(picture.starts_with(b"\x89PNG"));
        assert_eq!(kept(&dir.join("cache"), &pdf, || None), Some(picture));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
