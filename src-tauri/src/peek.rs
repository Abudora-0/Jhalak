//! The first lines of a document, for its card in the library.

use crate::docs;
use calamine::{Data, Reader};
use std::fs::File;
use std::io::Read;
use std::path::Path;

const LINES: usize = 16;
const CELLS: usize = 4;
const WIDE: usize = 80;
/// A spreadsheet has to be read whole, so a big one gets no preview.
const SHEET_LIMIT: u64 = 5 * 1024 * 1024;

/// Rows of text. Only a table has more than one cell in a row.
pub type Rows = Vec<Vec<String>>;

fn short(text: &str) -> String {
    text.chars().take(WIDE).collect()
}

fn start(source: impl Read, limit: u64) -> Option<String> {
    let mut bytes = Vec::new();
    source.take(limit).read_to_end(&mut bytes).ok()?;
    Some(docs::decode(&bytes))
}

/// The text of the paragraphs in Word's XML.
fn paragraphs(xml: &str) -> Rows {
    xml.split("</w:p>")
        .map(|paragraph| {
            let text: String = paragraph
                .split("<w:t")
                .skip(1)
                // `<w:tab/>` and `<w:tbl>` start the same way
                .filter(|rest| rest.starts_with('>') || rest.starts_with(' '))
                .filter_map(|rest| rest.split_once('>')?.1.split('<').next())
                .collect();
            text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
        })
        .filter(|line| !line.trim().is_empty())
        .take(LINES)
        .map(|line| vec![short(&line)])
        .collect()
}

fn word(path: &Path) -> Option<Rows> {
    let mut zip = zip::ZipArchive::new(File::open(path).ok()?).ok()?;
    let xml = start(zip.by_name("word/document.xml").ok()?, 256 * 1024)?;
    Some(paragraphs(&xml))
}

fn sheet(path: &Path) -> Option<Rows> {
    if path.metadata().ok()?.len() > SHEET_LIMIT {
        return None;
    }
    let mut book = calamine::open_workbook_auto(path).ok()?;
    let range = book.worksheet_range_at(0)?.ok()?;
    let rows = range.rows().take(LINES).map(|row| {
        row.iter()
            .take(CELLS)
            .map(|cell| match cell {
                Data::Float(n) => short(&format!("{}", (n * 100.0).round() / 100.0)),
                Data::DateTime(_) => String::new(),
                other => short(&other.to_string()),
            })
            .collect()
    });
    Some(rows.collect())
}

fn lines(path: &Path) -> Option<Rows> {
    let text = start(File::open(path).ok()?, 4096)?;
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let separator = match ext.as_str() {
        "csv" => Some(if text.lines().next()?.contains(';') { ';' } else { ',' }),
        "tsv" => Some('\t'),
        _ => None,
    };
    let markdown = matches!(ext.as_str(), "md" | "markdown");
    let rows = text.lines().take(LINES).map(|line| match separator {
        Some(at) => line.split(at).take(CELLS).map(|cell| short(cell.trim_matches('"'))).collect(),
        None if markdown => vec![short(line.trim_start_matches('#').trim_start())],
        None => vec![short(&line.replace('\t', "  "))],
    });
    Some(rows.collect())
}

#[tauri::command(async)]
pub fn peek(path: std::path::PathBuf) -> Option<Rows> {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    let rows = match ext.as_str() {
        "docx" | "docm" => word(&path),
        "xlsx" | "xls" | "xlsm" | "xlsb" | "ods" => sheet(&path),
        "doc" => None,
        _ => lines(&path),
    };
    rows.filter(|rows| rows.iter().flatten().any(|cell| !cell.trim().is_empty()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_of_a_paragraph_are_joined() {
        let xml = r#"<w:p><w:r><w:t>Week 5 </w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">plan &amp; risks</w:t></w:r></w:p><w:p></w:p><w:p><w:t>Next</w:t></w:p>"#;
        assert_eq!(paragraphs(xml), [["Week 5 plan & risks"], ["Next"]]);
    }

    #[test]
    fn a_csv_is_a_table() {
        let path = std::env::temp_dir().join(format!("jhalak-peek-{}.csv", std::process::id()));
        std::fs::write(&path, "\"Item\";Cost\nPaper;450\n").unwrap();
        assert_eq!(peek(path.clone()).unwrap(), [["Item", "Cost"], ["Paper", "450"]]);
        std::fs::remove_file(path).unwrap();
    }
}
