//! Video thumbnails from libmpv, for the formats Windows cannot read by itself.

use libloading::{Library, Symbol};
use std::ffi::{c_char, c_int, c_void, CString};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::ptr::null;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const EVENT_SHUTDOWN: c_int = 1;
const EVENT_END_FILE: c_int = 7;

/// The start of `mpv_event`, which is all that is read here.
#[repr(C)]
struct Event {
    id: c_int,
}

fn cache_file(cache: &Path, video: &Path) -> Option<PathBuf> {
    let meta = video.metadata().ok()?;
    let mut hash = DefaultHasher::new();
    (video, meta.len(), meta.modified().ok()).hash(&mut hash);
    Some(cache.join(format!("{:016x}.jpg", hash.finish())))
}

/// A JPEG of a frame near the start of the video, kept in `cache` for next time.
pub fn thumbnail(cache: &Path, video: &Path, width: i32) -> Option<Vec<u8>> {
    let saved = cache_file(cache, video)?;
    if let Ok(bytes) = std::fs::read(&saved) {
        return Some(bytes);
    }
    // Each frame takes a decoder of its own, so they are taken one at a time
    static TURN: Mutex<()> = Mutex::new(());
    let _turn = TURN.lock().unwrap_or_else(|e| e.into_inner());
    let work = saved.with_extension("work");
    std::fs::create_dir_all(&work).ok()?;
    let _ = unsafe { grab(video, &work, width) };
    let bytes = std::fs::read(work.join("00000001.jpg")).ok();
    let _ = std::fs::remove_dir_all(&work);
    let bytes = bytes?;
    let _ = std::fs::write(&saved, &bytes);
    Some(bytes)
}

unsafe fn grab(video: &Path, out: &Path, width: i32) -> Result<(), libloading::Error> {
    let exe = std::env::current_exe().unwrap_or_default();
    let mpv = Library::new(exe.with_file_name("lib").join("libmpv-2.dll"))?;
    let create: Symbol<unsafe extern "C" fn() -> *mut c_void> = mpv.get(b"mpv_create")?;
    let set: Symbol<unsafe extern "C" fn(*mut c_void, *const c_char, *const c_char) -> c_int> =
        mpv.get(b"mpv_set_option_string")?;
    let start: Symbol<unsafe extern "C" fn(*mut c_void) -> c_int> = mpv.get(b"mpv_initialize")?;
    let command: Symbol<unsafe extern "C" fn(*mut c_void, *const *const c_char) -> c_int> =
        mpv.get(b"mpv_command")?;
    let wait: Symbol<unsafe extern "C" fn(*mut c_void, f64) -> *const Event> =
        mpv.get(b"mpv_wait_event")?;
    let destroy: Symbol<unsafe extern "C" fn(*mut c_void)> = mpv.get(b"mpv_terminate_destroy")?;

    let text = |s: &str| CString::new(s).unwrap_or_default();
    let handle = create();
    if handle.is_null() {
        return Ok(());
    }
    let folder = out.to_string_lossy();
    let scale = format!("scale={width}:-2");
    for (name, value) in [
        ("vo", "image"),
        ("vo-image-format", "jpg"),
        ("vo-image-outdir", folder.as_ref()),
        ("vf", scale.as_str()),
        ("frames", "1"),
        ("start", "10%"),
        ("hr-seek", "no"),
        ("aid", "no"),
        ("sid", "no"),
        ("config", "no"),
        ("ytdl", "no"),
        ("load-scripts", "no"),
    ] {
        set(handle, text(name).as_ptr(), text(value).as_ptr());
    }
    if start(handle) >= 0 {
        let (load, file) = (text("loadfile"), text(&video.to_string_lossy()));
        command(handle, [load.as_ptr(), file.as_ptr(), null()].as_ptr());
        let limit = Instant::now() + Duration::from_secs(6);
        while Instant::now() < limit {
            if matches!((*wait(handle, 0.5)).id, EVENT_SHUTDOWN | EVENT_END_FILE) {
                break;
            }
        }
    }
    destroy(handle);
    Ok(())
}
