# Jhalak for Android: plan

One offline app that opens PDF, Word, PowerPoint, Excel, Markdown, code and text,
pictures, video and comics, with no ads, no accounts and no INTERNET permission.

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
| Old .ppt | own renderer on SheetJS's OLE reader, with WMF and EMF drawn on a canvas | |
| Old .doc | own text extractor on SheetJS's OLE reader | |
| Markdown | marked, DOMPurify, highlight.js | MIT, Apache-2.0/MPL-2.0, BSD-3 |
| Code and text | CodeMirror 6 | MIT |
| Pictures | WebView; HEIC through Android's decoder | |
| Video | androidx.media3 | Apache-2.0 |
| Comics .cbz | Android's zip and image readers, own reader page | |
| Fonts | Readex Pro, Gloock, Righteous for the wordmark; Carlito in place of Calibri | OFL-1.1 |

Each viewer is its own chunk, so opening one type never loads another's engine.

## Files

- **Own picker:** a folder browser with recents. It needs Android's "All files
  access", asked for on the first screen. Without it, the system picker still
  works and opens one file at a time.
- **Browsing:** pictures and videos show as a grid of thumbnails, made by
  Android and cached. Folders can be pinned to the first screen (pin button
  or long press). Files sort by newest, name or size, and can be searched by
  name through Android's media index.
- **Reading:** documents have find in file, share, and reopen where they
  were left.
- **Deleting:** from the open file's menu, the video player, or a long press on
  a file in a list. It always asks first, in a native dialog the page cannot
  answer. From Android 11 the file goes to the trash for 30 days; Android 10
  has no trash, so there it says the file is gone for good.
- **Comics:** a CBZ or a folder of pictures. Three modes: long strip (webtoon,
  manhwa, manhua), manga (right to left) and pages (left to right). Long strips
  are picked by the shape of the pages, the choice is kept per series. Only the
  pages near the screen are loaded. CBR (RAR) is not read.
- **Library:** the first screen has Comics, Documents, Pictures and Videos from
  the whole phone, pinned folders, and the last unfinished file to continue.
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
  transitions or embedded media. In .pptx, charts show as a placeholder, and some
  SmartArt and WordArt will be missing.
- **Old .ppt:** slide backgrounds, master designs, text, bullets, shapes,
  pictures and tables are drawn. Charts and SmartArt show as the picture
  PowerPoint saved with them. 3D effects, pattern fills, bent WordArt, soft
  shadows and some rarer shapes are simplified or missing. A file that cannot be
  drawn shows its text.
- **Word:** fonts are substituted by Android's, so line and page breaks can move.
- **Excel:** values, formats of numbers, merged cells and column widths. No
  colours, fonts, charts or pictures. Formulas show their last saved result.
  Very large sheets are cut off with a notice.
- **Old .doc:** text only, no layout or pictures. Old .xls is a full grid like
  .xlsx.
- **Pictures:** no TIFF.
- **Video:** depends on the phone's decoders. No WMV. ASS subtitles show without
  their styling.
- **PDF:** view only for now (no highlight, sign or form filling).

## Milestones

1. Project, shell, own picker, recents, "Open with".
2. PDF, Markdown, code and text with Edit, Word, Excel, pictures.
3. Video player with gestures (brightness, volume, seek).
4. PowerPoint and old Office text. Debug APK tested on the emulator.
5. After a first try on a phone: thumbnail grid, pinned folders, a
   compact video player, search, find in file, share, reading position.
   Comic reader and library.
   1.1.0: delete and trash, old PowerPoint drawn, lists and comics loaded in
   the background.
   Later: PDF tools (highlight, sign, fill forms), picture editing, CBR.
6. Release: signed APK, third-party licence notices inside the app.
   Later: shrunk build.

## Building

```powershell
cd android
.\build.ps1
```

The script sets `JAVA_HOME`, `ANDROID_HOME` and the cache folders for that run
only, builds the page into the app's assets and makes the debug APK. `.\release.ps1`
makes the signed one; it asks for the password of the signing key, which lives
outside the project.
