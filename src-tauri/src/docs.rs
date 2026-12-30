//! Word, Excel, Markdown and code files, for reading only.

use calamine::{Data, Reader, Sheets};
use serde::Serialize;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, WebviewWindow};
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::{SHOpenWithDialog, OAIF_ALLOW_REGISTRATION, OAIF_EXEC, OPENASINFO};

/// Text past this is left out, so a huge log still opens at once.
const TEXT_LIMIT: u64 = 2 * 1024 * 1024;
const WORD_LIMIT: u64 = 100 * 1024 * 1024;
const ROWS: usize = 5000;
const COLUMNS: usize = 200;

#[derive(Serialize)]
pub struct Text {
    text: String,
    cut: bool,
}

/// UTF-8 or UTF-16 by their marks. Anything else that is not UTF-8 is taken as Latin-1.
pub fn decode(bytes: &[u8]) -> String {
    let wide = |rest: &[u8], unit: fn([u8; 2]) -> u16| {
        String::from_utf16_lossy(&rest.chunks_exact(2).map(|c| unit([c[0], c[1]])).collect::<Vec<_>>())
    };
    match bytes {
        [0xff, 0xfe, rest @ ..] => wide(rest, u16::from_le_bytes),
        [0xfe, 0xff, rest @ ..] => wide(rest, u16::from_be_bytes),
        _ => {
            let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
            std::str::from_utf8(bytes).map_or_else(|_| bytes.iter().map(|&b| b as char).collect(), Into::into)
        }
    }
}

/// Office and Markdown files are read on white, everything else like in a code editor.
pub fn is_paper(path: &Path) -> bool {
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    ["docx", "docm", "doc", "xlsx", "xls", "xlsm", "xlsb", "ods", "csv", "tsv", "md", "markdown"].contains(&ext.as_str())
}

/// True for a file of an unknown type that can still be read.
pub fn looks_like_text(path: &Path) -> bool {
    let mut start = Vec::new();
    let read = File::open(path).and_then(|file| file.take(8192).read_to_end(&mut start));
    read.is_ok() && (start.starts_with(b"\xff\xfe") || !start.contains(&0))
}

#[tauri::command(async)]
pub fn read_text(path: PathBuf) -> Result<Text, String> {
    let file = File::open(&path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    file.take(TEXT_LIMIT + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    let cut = bytes.len() as u64 > TEXT_LIMIT;
    if cut {
        // Ends on a whole line, and not in half a character
        let end = bytes[..TEXT_LIMIT as usize].iter().rposition(|&b| b == b'\n');
        bytes.truncate(end.map_or(TEXT_LIMIT as usize, |at| at + 1));
    }
    Ok(Text { text: decode(&bytes), cut })
}

#[tauri::command(async)]
pub fn read_word(path: PathBuf) -> Result<Response, String> {
    let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if size > WORD_LIMIT {
        return Err("This document is too large to show here".into());
    }
    std::fs::read(path).map(Response::new).map_err(|e| e.to_string())
}

#[derive(Serialize, Debug, PartialEq, Default)]
pub struct Cell {
    t: String,
    /// Numbers and dates sit on the right
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    n: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    b: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    bg: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    fg: Option<String>,
}

#[derive(Serialize)]
pub struct Sheet {
    name: String,
    rows: Vec<Vec<Option<Cell>>>,
    /// Row, column, rows covered, columns covered
    merges: Vec<[u32; 4]>,
    cut: bool,
}

/// A number the way its Excel format code shows it, for the common codes.
fn shown(value: f64, code: &str) -> String {
    let plain = || {
        let text = format!("{value:.10}");
        let text = text.trim_end_matches('0').trim_end_matches('.');
        if text == "-0" { "0".into() } else { text.into() }
    };
    if code.is_empty() || code.eq_ignore_ascii_case("general") || code == "@" {
        return plain();
    }
    // Positive, negative and zero can each have their own part
    let mut parts = vec![String::new()];
    let mut quoted = false;
    for c in code.chars() {
        quoted ^= c == '"';
        if c == ';' && !quoted {
            parts.push(String::new());
        } else {
            parts.last_mut().unwrap().push(c);
        }
    }
    let (part, value_shown) = match parts.len() {
        1 => (&parts[0], value),
        2 => (&parts[usize::from(value < 0.0)], value.abs()),
        _ if value == 0.0 => (&parts[2], 0.0),
        _ => (&parts[usize::from(value < 0.0)], value.abs()),
    };

    let (mut before, mut digits, mut after) = (String::new(), String::new(), String::new());
    let mut percent = false;
    let mut chars = part.chars().peekable();
    while let Some(c) = chars.next() {
        let literal: String = match c {
            '0' | '#' | '?' => {
                digits.push(c);
                continue;
            }
            '.' | ',' if !digits.is_empty() => {
                digits.push(c);
                continue;
            }
            '"' => chars.by_ref().take_while(|&c| c != '"').collect(),
            '\\' => chars.next().into_iter().collect(),
            // A space the width of the next character, and a character repeated to fill
            '_' | '*' => {
                chars.next();
                continue;
            }
            '[' => {
                let inside: String = chars.by_ref().take_while(|&c| c != ']').collect();
                inside.strip_prefix('$').map(|s| s.split('-').next().unwrap_or("").into()).unwrap_or_default()
            }
            '%' => {
                percent = true;
                "%".into()
            }
            'E' | 'e' | '/' if !digits.is_empty() => return plain(),
            _ => c.into(),
        };
        if digits.is_empty() { before.push_str(&literal) } else { after.push_str(&literal) }
    }
    if digits.is_empty() {
        return format!("{before}{after}").trim().into();
    }

    let mut number = value_shown * if percent { 100.0 } else { 1.0 };
    // Commas after the last digit count in thousands
    let scaled = digits.len() - digits.trim_end_matches(',').len();
    number /= 1000f64.powi(scaled as i32);
    let digits = digits.trim_end_matches(',');
    let (whole, fraction) = digits.split_once('.').unwrap_or((digits, ""));
    let needed = fraction.matches('0').count();
    let most = fraction.len().min(12);
    // Excel rounds a half up, where Rust would round it to even
    let unit = 10f64.powi(most as i32);
    let mut text = format!("{:.most$}", (number.abs() * unit).round() / unit);
    while text.contains('.') && text.len() - text.find('.').unwrap() - 1 > needed && text.ends_with('0') {
        text.pop();
    }
    let (int, rest) = text.split_once('.').map_or((text.as_str(), None), |(i, r)| (i, Some(r)));
    // "??" and "#" leave a zero blank
    let blank = number == 0.0 && !whole.contains('0') && needed == 0;
    let int = if blank { "" } else { int };
    let mut int = format!("{int:0>width$}", width = whole.matches('0').count());
    if whole.contains(',') {
        let mut at = int.len();
        while at > 3 {
            at -= 3;
            int.insert(at, ',');
        }
    }
    let rest = rest.filter(|r| !r.is_empty()).map(|r| format!(".{r}")).unwrap_or_default();
    let minus = if number < 0.0 && text.chars().any(|c| ('1'..='9').contains(&c)) { "-" } else { "" };
    format!("{minus}{before}{int}{rest}{after}").trim().into()
}

fn date(value: &calamine::ExcelDateTime) -> String {
    let (y, mo, d, h, mi, s, _) = value.to_ymd_hms_milli();
    let time = if s == 0 { format!("{h:02}:{mi:02}") } else { format!("{h:02}:{mi:02}:{s:02}") };
    if value.is_duration() {
        let total = (value.as_f64() * 86400.0).round() as i64;
        format!("{}:{:02}:{:02}", total / 3600, total / 60 % 60, total % 60)
    } else if value.as_f64() < 1.0 {
        time
    } else if (h, mi, s) == (0, 0, 0) {
        format!("{y:04}-{mo:02}-{d:02}")
    } else {
        format!("{y:04}-{mo:02}-{d:02} {time}")
    }
}

fn cell(value: &Data, style: Option<&calamine::Style>) -> Option<Cell> {
    let code = style.and_then(|s| s.number_format.as_ref()).map_or("", |f| f.format_code.as_str());
    let (t, n) = match value {
        Data::Empty => (String::new(), false),
        Data::Float(f) => (shown(*f, code), true),
        Data::Int(i) => (shown(*i as f64, code), true),
        Data::DateTime(d) => (date(d), true),
        other => (other.to_string(), false),
    };
    let colour = |c: calamine::Color| format!("#{:02x}{:02x}{:02x}", c.red, c.green, c.blue);
    let out = Cell {
        t,
        n,
        b: style.and_then(|s| s.font.as_ref()).is_some_and(|f| f.is_bold()),
        bg: style.and_then(|s| s.fill.as_ref()).filter(|f| f.is_visible()).and_then(|f| f.get_color()).map(colour),
        fg: style.and_then(|s| s.font.as_ref()).and_then(|f| f.color).filter(|c| !c.is_black()).map(colour),
    };
    (out != Cell::default()).then_some(out)
}

#[tauri::command(async)]
pub fn read_workbook(path: PathBuf) -> Result<Vec<Sheet>, String> {
    let failed = |e: &dyn std::fmt::Display| format!("This spreadsheet could not be read: {e}");
    let mut book: Sheets<BufReader<File>> = calamine::open_workbook_auto(&path).map_err(|e| failed(&e))?;
    let mut sheets = Vec::new();
    for name in book.sheet_names() {
        // A chart on a sheet of its own has no cells
        let Ok(range) = book.worksheet_range(&name) else { continue };
        let styles = match &mut book {
            Sheets::Xlsx(x) => x.worksheet_style(&name).ok(),
            _ => None,
        };
        let merged = match &mut book {
            Sheets::Xlsx(x) => x.merge_cells_by_sheet_name(&name).ok(),
            Sheets::Xls(x) => x.merge_cells_by_sheet_name(&name).ok(),
            _ => None,
        };
        let (first_row, first_column) = range.start().unwrap_or_default();
        let (last_row, last_column) = range.end().unwrap_or_default();
        let height = if range.is_empty() { 0 } else { last_row as usize + 1 };
        let width = if range.is_empty() { 0 } else { last_column as usize + 1 };
        // Rows and columns start at A1, as in Excel, even when the first ones are empty
        let rows = (0..height.min(ROWS) as u32)
            .map(|r| {
                (0..width.min(COLUMNS) as u32)
                    .map(|c| {
                        let value = (r >= first_row && c >= first_column)
                            .then(|| range.get_value((r, c)))
                            .flatten()
                            .unwrap_or(&Data::Empty);
                        cell(value, styles.as_ref().and_then(|s| s.get((r, c))))
                    })
                    .collect()
            })
            .collect();
        let merges = merged
            .unwrap_or_default()
            .iter()
            .map(|d| [d.start.0, d.start.1, d.end.0 - d.start.0 + 1, d.end.1 - d.start.1 + 1])
            .collect();
        sheets.push(Sheet { name, rows, merges, cut: height > ROWS || width > COLUMNS });
    }
    Ok(sheets)
}

/// Changes whenever the file is saved again, so an open window can follow an editor.
#[tauri::command(async)]
pub fn stamp(path: PathBuf) -> String {
    std::fs::metadata(path)
        .map(|m| format!("{:?} {}", m.modified().ok(), m.len()))
        .unwrap_or_default()
}

/// Lets the page show the pictures a Markdown file points at, when they sit in its folder.
#[tauri::command(async)]
pub fn document_pictures(app: AppHandle, path: PathBuf, sources: Vec<String>) -> Vec<Option<PathBuf>> {
    let folder = path.parent().and_then(|p| p.canonicalize().ok());
    sources
        .iter()
        .map(|source| {
            let folder = folder.as_ref()?;
            let found = folder.join(source.replace('/', "\\")).canonicalize().ok()?;
            let picture = found.starts_with(folder) && crate::files::Kind::of(&found) == Some(crate::files::Kind::Image);
            picture.then_some(())?;
            // The same spelling the page asks with: without the \\?\ that canonicalize adds
            let text = found.to_string_lossy();
            let found = PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text));
            app.asset_protocol_scope().allow_file(&found).ok()?;
            Some(found)
        })
        .collect()
}

/// Windows' own "Open with" box, for editing in Word, Excel or a code editor.
#[tauri::command(async)]
pub fn open_with(window: WebviewWindow, path: PathBuf) -> Result<(), String> {
    let owner = window.hwnd().map_err(|e| e.to_string())?;
    let file = HSTRING::from(path.as_path());
    let info = OPENASINFO {
        pcszFile: PCWSTR(file.as_ptr()),
        pcszClass: PCWSTR::null(),
        oaifInFlags: OAIF_ALLOW_REGISTRATION | OAIF_EXEC,
    };
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let shown = SHOpenWithDialog(Some(owner), &info);
        if com {
            CoUninitialize();
        }
        // Closing the box without picking is not a failure
        match shown {
            Err(e) if e.code().0 as u32 != 0x8007_04c7 => Err(e.message()),
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_follow_their_format() {
        for (value, code, text) in [
            (1234.5, "General", "1234.5"),
            (3.0, "", "3"),
            (0.1 + 0.2, "General", "0.3"),
            (1234567.0, "#,##0", "1,234,567"),
            (1234.5, "#,##0.00", "1,234.50"),
            (-1234.0, "#,##0", "-1,234"),
            (0.256, "0%", "26%"),
            (0.256, "0.00%", "25.60%"),
            (1500.0, "\"Rs \"#,##0", "Rs 1,500"),
            (1500.0, "[$$-409]#,##0.00", "$1,500.00"),
            (-5.0, "#,##0;(#,##0)", "(5)"),
            (-5.0, "#,##0;[Red]-#,##0", "-5"),
            (0.0, "_(* #,##0.00_);_(* (#,##0.00);_(* \"-\"??_);_(@_)", "-"),
            (1500.0, "_(* #,##0.00_);_(* (#,##0.00);_(* \"-\"??_);_(@_)", "1,500.00"),
            (2_500_000.0, "#,##0,,\"M\"", "3M"),
            (7.0, "000", "007"),
            (12.0, "0.00E+00", "12"),
            (-0.001, "0.00", "0.00"),
        ] {
            assert_eq!(shown(value, code), text, "{value} as {code}");
        }
    }

    #[test]
    fn reads_the_usual_encodings() {
        assert_eq!(decode(b"\xef\xbb\xbfhi"), "hi");
        assert_eq!(decode(b"\xff\xfeh\0i\0"), "hi");
        assert_eq!(decode(b"caf\xe9"), "caf\u{e9}");
        assert_eq!(decode("سلام".as_bytes()), "سلام");
    }

    #[test]
    fn knows_text_from_other_files() {
        let dir = std::env::temp_dir().join(format!("jhalak-text-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.conf7"), "key = value\n").unwrap();
        std::fs::write(dir.join("a.bin"), [1u8, 0, 2]).unwrap();
        assert!(looks_like_text(&dir.join("a.conf7")));
        assert!(!looks_like_text(&dir.join("a.bin")));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
