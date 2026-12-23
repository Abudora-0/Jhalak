//! Things Windows Explorer already knows: thumbnails, media length and name order.

use image::{codecs, ExtendedColorType, ImageEncoder};
use std::cmp::Ordering;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::sync::Mutex;
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
    DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::Storage::EnhancedStorage::PKEY_Media_Duration;
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Shell::PropertiesSystem::{
    IPropertyStore, SHGetPropertyStoreFromParsingName, GPS_DEFAULT,
};
use windows::Win32::UI::Shell::{
    ILCreateFromPathW, ILFree, IShellItemImageFactory, SHCreateItemFromParsingName,
    SHFileOperationW, SHOpenFolderAndSelectItems, ShellExecuteW,
    StrCmpLogicalW,
    FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_WANTNUKEWARNING, FO_DELETE,
    SHFILEOPSTRUCTW, SIIGBF_BIGGERSIZEOK,
    SIIGBF_THUMBNAILONLY,
};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

/// Keeps COM alive on this thread for as long as it is held.
pub struct Com(bool);

impl Com {
    pub fn start() -> Self {
        Self(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok())
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() }
        }
    }
}

pub fn explorer_order(a: &str, b: &str) -> Ordering {
    let (a, b) = (HSTRING::from(a), HSTRING::from(b));
    unsafe { StrCmpLogicalW(PCWSTR(a.as_ptr()), PCWSTR(b.as_ptr())) }.cmp(&0)
}

pub fn seconds(path: &Path) -> Option<f64> {
    let _com = Com::start();
    let store: IPropertyStore =
        unsafe { SHGetPropertyStoreFromParsingName(&HSTRING::from(path), None, GPS_DEFAULT) }.ok()?;
    let value = unsafe { store.GetValue(&PKEY_Media_Duration) }.ok()?;
    let ticks = u64::try_from(&value).ok()?;
    Some(ticks as f64 / 10_000_000.0)
}

/// An encoded thumbnail and its MIME type, from the same cache Explorer uses.
pub fn thumbnail(path: &Path, size: i32) -> Option<(Vec<u8>, &'static str)> {
    // One at a time: a long filmstrip must not start dozens of decoders
    static TURN: Mutex<()> = Mutex::new(());
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    let _com = Com::start();

    let factory: IShellItemImageFactory =
        unsafe { SHCreateItemFromParsingName(&HSTRING::from(path), None) }.ok()?;
    let bitmap = unsafe {
        factory.GetImage(SIZE { cx: size, cy: size }, SIIGBF_THUMBNAILONLY | SIIGBF_BIGGERSIZEOK)
    }
    .ok()?;
    let pixels = read_bitmap(bitmap);
    let _ = unsafe { DeleteObject(bitmap.into()) };
    let (width, height, bgra) = pixels?;
    encode(width, height, bgra)
}

fn read_bitmap(bitmap: HBITMAP) -> Option<(u32, u32, Vec<u8>)> {
    let mut info = BITMAP::default();
    let size = std::mem::size_of::<BITMAP>() as i32;
    if unsafe { GetObjectW(bitmap.into(), size, Some((&raw mut info).cast())) } == 0 {
        return None;
    }
    let (width, height) = (info.bmWidth, info.bmHeight);
    let mut header = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height, // negative means top row first
            biPlanes: 1,
            biBitCount: 32,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut data = vec![0u8; width as usize * height as usize * 4];
    let rows = unsafe {
        let dc = GetDC(None);
        let rows = GetDIBits(
            dc,
            bitmap,
            0,
            height as u32,
            Some(data.as_mut_ptr().cast()),
            &mut header,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, dc);
        rows
    };
    (rows == height).then_some((width as u32, height as u32, data))
}

fn encode(width: u32, height: u32, bgra: Vec<u8>) -> Option<(Vec<u8>, &'static str)> {
    let mut out = Vec::new();
    // Opaque bitmaps often come back with every alpha byte set to 0
    let see_through =
        bgra.chunks_exact(4).any(|p| p[3] != 0) && bgra.chunks_exact(4).any(|p| p[3] != 255);
    if see_through {
        let rgba: Vec<u8> = bgra
            .chunks_exact(4)
            .flat_map(|p| {
                // Windows premultiplies colour by alpha, PNG does not
                let undo = |c: u8| match p[3] {
                    0 => 0,
                    a => (c as u32 * 255 / a as u32).min(255) as u8,
                };
                [undo(p[2]), undo(p[1]), undo(p[0]), p[3]]
            })
            .collect();
        codecs::png::PngEncoder::new(&mut out)
            .write_image(&rgba, width, height, ExtendedColorType::Rgba8)
            .ok()?;
        return Some((out, "image/png"));
    }
    let rgb: Vec<u8> = bgra.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0]]).collect();
    codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82)
        .write_image(&rgb, width, height, ExtendedColorType::Rgb8)
        .ok()?;
    Some((out, "image/jpeg"))
}

/// Moves a file to the Recycle Bin. Windows asks first if it would have to delete it for good.
pub fn recycle(path: &Path) -> Result<(), String> {
    let _com = Com::start();
    // The list of names ends with an extra zero
    let from: Vec<u16> = path.as_os_str().encode_wide().chain([0, 0]).collect();
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_WANTNUKEWARNING | FOF_NOERRORUI).0 as u16,
        ..Default::default()
    };
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || op.fAnyOperationsAborted.as_bool() || path.exists() {
        return Err("The file could not be moved to the Recycle Bin".into());
    }
    Ok(())
}

pub fn open_url(url: &str) -> Result<(), String> {
    let _com = Com::start();
    let url = HSTRING::from(url);
    let result = unsafe { ShellExecuteW(None, w!("open"), &url, None, None, SW_SHOWNORMAL) };
    // Anything up to 32 is an error code
    if result.0 as usize <= 32 {
        return Err("The link could not be opened".into());
    }
    Ok(())
}

/// Opens the folder in Explorer with the file selected.
pub fn show_in_folder(path: &Path) -> Result<(), String> {
    let _com = Com::start();
    let failed = |_| "The folder could not be opened".to_string();
    unsafe {
        let item = ILCreateFromPathW(&HSTRING::from(path));
        if item.is_null() {
            return Err("This file is no longer there".into());
        }
        let result = SHOpenFolderAndSelectItems(item, None, 0);
        ILFree(Some(item));
        result.map_err(failed)
    }
}
