# Jhalak for Android: plan

One offline app that opens PDF, Word, PowerPoint, Excel, Markdown, code and text,
pictures and video, with no ads, no accounts and no INTERNET permission.

## Stack

| Part | Choice |
|---|---|
| Shell, file access, "Open with" | Native Kotlin, no UI framework |
| Documents and pictures | One WebView showing a bundled Svelte 5 + TypeScript page |
| Video | Native player on AndroidX Media3 (ExoPlayer) |
| Build | Gradle 9.9.2, Android Gradle plugin 9.5.2, JDK 21, npm + Vite |

`minSdk 29` (Android 10), `targetSdk 36`, application id `dev.jhalak.android`.

Why not Tauri, as on Windows: everything that is hard on a phone (opening files
from other apps, storage permission, a good player with gestures) would have to
be written in Kotlin anyway, and the Rust layer would add nothing but build time
and size. The design tokens, fonts, logo, icons and document libraries carry
over from the Windows app. Nothing under `src/` is imported: what is reused is
copied, so the two apps can change independently.

Why a native player and not `<video>`: Media3 plays MKV, AVI and transport
streams, uses the hardware decoders, and can switch audio and subtitle tracks.

## Libraries

| Format | Library | Licence |
|---|---|---|
| PDF | pdfjs-dist (PDF.js) | Apache-2.0 |
| Word .docx | docx-preview, JSZip | Apache-2.0, MIT |
| Excel .xlsx .xls .xlsm .xlsb .ods .csv | SheetJS CE 0.20.3, from cdn.sheetjs.com (the npm copy is old and has known holes) | Apache-2.0 |
| PowerPoint .pptx | own renderer on JSZip (the ready-made preview library is closed source) | MIT |
| Old .doc and .ppt | own text extractor on SheetJS's OLE reader | |
| Markdown | marked, DOMPurify, highlight.js | MIT, Apache-2.0/MPL-2.0, BSD-3 |
| Code and text | CodeMirror 6 | MIT |
| Pictures | WebView; HEIC through Android's decoder | |
| Video | androidx.media3 | Apache-2.0 |
| Fonts | Readex Pro, Gloock; Carlito in place of Calibri | OFL-1.1 |

Each viewer is its own chunk, so opening one type never loads another's engine.

## Files

- **Own picker:** a folder browser with recents. It needs Android's "All files
  access", asked for on the first screen. Without it, the system picker still
  works and opens one file at a time.
- **Open with:** `VIEW` intents for all the types above. Each file opened from
  another app gets its own screen, and Back returns to that app.
- **Safety:** everything opens read-only. Text, code and Markdown have an Edit
  button. Saving asks: a copy (default) or overwrite. Both write a temp file
  first and rename it. A file another app handed over without a real path can
  only be saved as a copy.
- The page only loads bundled files. A strict Content Security Policy and
  DOMPurify keep scripts inside a document from running, and all navigation is
  blocked.

## What will be approximate

- **PowerPoint:** layout, fonts and effects are close, not exact. No animations,
  transitions or embedded media. Charts show as a placeholder, and some SmartArt
  and WordArt will be missing.
- **Word:** fonts are substituted by Android's, so line and page breaks can move.
- **Excel:** values, formats of numbers, merged cells and column widths. No
  colours, fonts, charts or pictures. Formulas show their last saved result.
  Very large sheets are cut off with a notice.
- **Old .doc and .ppt:** text only, no layout or pictures. Old .xls is a full
  grid like .xlsx.
- **Pictures:** no TIFF.
- **Video:** depends on the phone's decoders. No WMV. ASS subtitles show without
  their styling.
- **PDF:** view only for now (no highlight, sign or form filling).

## Milestones

1. Project, shell, own picker, recents, "Open with".
2. PDF, Markdown, code and text with Edit, Word, Excel, pictures.
3. Video player with gestures (brightness, volume, seek).
4. PowerPoint and old Office text. Debug APK tested on the emulator.
5. Next, after the owner has tried it on a phone: fixes, search in PDF and
   Word, PDF tools (highlight, sign, fill forms), picture editing.
6. Release (needs the owner's OK): signing key, shrunk build,
   third-party licence notices inside the app, size check.

## Building

```powershell
cd "D:\Code\Personal Projects\Jhalak\android"
.\build.ps1
```

The script sets `JAVA_HOME`, `ANDROID_HOME` and the cache folders for that run
only, builds the page into the app's assets and makes the debug APK.
