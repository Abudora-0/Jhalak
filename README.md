<p align="center">
  <img src="public/logo.svg" width="120" alt="Jhalak logo">
</p>

<h1 align="center">Jhalak</h1>

<p align="center">
  A lightweight Windows viewer for video, images, PDF, comics, documents and code.<br>
  The window shows the controls for the file you opened, and nothing else.
</p>

<p align="center">
  <a href="https://github.com/Abudora-0/Jhalak/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Abudora-0/Jhalak?style=flat-square&color=7cf0c4&labelColor=120a24"></a>
  <a href="LICENSE"><img alt="PolyForm Noncommercial license" src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-cdbcff?style=flat-square&labelColor=120a24"></a>
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-ffc3e1?style=flat-square&labelColor=120a24">
  <img alt="Offline, no telemetry" src="https://img.shields.io/badge/network-offline-7cf0c4?style=flat-square&labelColor=120a24">
  <img alt="Tauri 2, Rust, Svelte 5" src="https://img.shields.io/badge/built%20with-Tauri%202%20%C2%B7%20Rust%20%C2%B7%20Svelte%205-cdbcff?style=flat-square&labelColor=120a24">
</p>

<p align="center">
  <a href="https://jhalak-teal.vercel.app">Website</a> ·
  <a href="https://jhalak-teal.vercel.app/docs">Docs</a> ·
  <a href="https://jhalak-teal.vercel.app/download">Download</a> ·
  <a href="https://github.com/Abudora-0/Jhalak/issues">Report a bug</a>
</p>

<p align="center">
  <b>English</b> |
  <a href="translations/README.ur.md">اردو</a> |
  <a href="translations/README.hi.md">हिन्दी</a> |
  <a href="translations/README.es.md">Español</a> |
  <a href="translations/README.zh-CN.md">简体中文</a> |
  <a href="translations/README.ar.md">العربية</a> |
  <a href="translations/README.fr.md">Français</a> |
  <a href="translations/README.pt-BR.md">Português</a>
</p>

Open a video and Jhalak is a player. Open a photo and it is a photo viewer with a crop tool. Open a PDF and it turns light, with a toolbar for marking up and signing. There are no modes to pick from first: files you open share the window as tabs, and each tab has the controls for its own file.

The name means "glimpse" in Urdu and Hindi.

## Screenshots

| Video | Photo |
| --- | --- |
| ![Jhalak with a video open](site/img/video.webp) | ![Jhalak with a photo open](site/img/photo.webp) |
| **Photo editing** | **PDF** |
| ![Jhalak's photo editing screen](site/img/edit.webp) | ![Jhalak with a PDF open](site/img/pdf.webp) |

## Download

[Download the installer](https://jhalak-teal.vercel.app/download). It runs on Windows 10 and 11.

There is also an early [Android app](https://jhalak-teal.vercel.app/android). Its code is in `android/`.

| | |
| --- | --- |
| Installer | 36 MB |
| Installed | 107 MB, most of it the video library |
| Memory with a photo open | about 120 MB |
| Memory with a PDF open | about 150 MB |
| Memory with a 1080p video paused | about 260 MB |

Memory is for version 1.0.0 on a laptop with 8 GB, and includes the WebView2 processes Jhalak starts.

The installer is not code signed, so SmartScreen may say "Windows protected your PC". Check that the file came from this repository, then choose More info and Run anyway. You can also [build it from source](#build-from-source).

## Features

### Every file

- Open by double-click, by dropping a file on the window, or with <kbd>Ctrl</kbd>+<kbd>O</kbd>. The installer adds Jhalak to "Open with" and to Default apps in Windows settings.
- Files share the window as tabs. A tab can be moved to a window of its own, and every video gets one.
- Go to the previous or next file of the same kind in the folder.
- Window size is remembered.
- The window Jhalak starts with is a library of what you opened lately, with a picture or the first lines of each file and the page or time you reached. It can be turned off.
- A short guide on the first run. The gear in the title bar has Settings, with Check for updates, which downloads and installs a new version for you.
- Show the file in Explorer, and press <kbd>F1</kbd> for the shortcuts of the open file.

### Video: MKV, MP4, M4V, WebM, AVI, MOV, WMV, FLV, MPG, MPEG, TS, MTS, M2TS, 3GP, OGV

- Play, pause, seek, chapters and speed
- Volume up to 130% for quiet videos
- Drag on the picture to seek, or up and down for brightness and volume, and hold for double speed
- Picture settings: brightness, contrast, color, zoom, fill the window and rotate
- Subtitles from inside the file or from a separate one
- Choice of audio track
- Resumes where you stopped
- Repeat the whole video or a part of it
- Subtitle size, and timing for subtitles and sound
- Playlist of the videos in the folder, which can play one after another or stop after each
- Screenshot of the current frame
- Mini player and full screen

### Images: JPG, JFIF, PNG, GIF, WebP, AVIF, HEIC, HEIF, TIFF, BMP, ICO, SVG

- Fit, zoom with a pinch or the wheel, pan, rotate and flip
- Photo only: the controls get out of the way and the photo takes the whole window
- Filmstrip of the folder and a details panel, both of which can be hidden
- Slideshow of the folder
- Copy the picture, or print it
- Delete to the Recycle Bin, after asking
- Edit mode: crop (free, 1:1, 4:3, 16:9, 3:2, 9:16), rotate, flip, resize, brightness, contrast, saturation and warmth, with undo and redo

Editing works on every format in the list except SVG and ICO. Scripts inside an SVG never run.

HEIC, HEIF and TIFF are read by the decoders in Windows. HEIC photos from an iPhone also need the HEVC Video Extensions from the Microsoft Store, and Jhalak says so when they are missing. Of a TIFF with several sheets, the first one is shown.

### Comics and manga: CBZ, CBR, CB7, ZIP and folders of pictures

- Manhwa, manhua and webtoons as one long strip, with scrolling by itself at your speed
- Manga one page or two at a time, right to left or left to right
- Fit, zoom, space between pages, background colour and dimmed pages
- Previous and next chapter from the same folder, and it opens where you stopped
- Any folder of pictures can be read this way. From a picture, press <kbd>C</kbd>

### Word, Excel, Markdown and code

- Word (DOCX), Excel (XLSX, XLS, XLSB, ODS), CSV, Markdown, and text and code files open in a moment, for reading
- Sheets keep their number formats, merged cells and colours, with tabs for each sheet
- Code is coloured, with line numbers and line wrap
- Search, zoom, copy, and **Open with** when you want to edit
- A file you save in another app is reloaded when you come back

Jhalak does not edit these files. Word pages can differ a little from Word, and the old `.doc` format cannot be shown.

### PDF

- Page thumbnails, contents, zoom and search
- Full screen reading, one page at a time
- Opens on the page where you stopped
- Dark pages for reading at night
- Print, with your marks and form values
- Edit a line of text: click it and type what it should say
- Highlight, add text and draw
- Sign with a drawn signature or an image of one
- Fill in forms
- Rotate and remove pages, reorder them by dragging their thumbnails, and merge in other PDF files
- Save some of the pages as a new PDF, or one page as a picture
- Open files that have a password, which they keep when saved

An edited line is covered and written again on top of it, in a plain font. The old words stay inside the file, so this does not hide anything private. Jhalak does not cut or convert video.

## How it works

<p align="center">
  <img src=".github/how-it-works.svg" alt="Jhalak opens a video, an image or a PDF with the engine it needs, shows only the controls for that file, and saves through a temporary file.">
</p>

Jhalak looks at the file you opened and loads only the part it needs:

1. Video goes to libmpv, the engine behind the mpv player. It draws the picture and decodes the sound, and the controls sit on top.
2. Images are shown by the window itself. Edits are worked out in Rust when you save.
3. PDF pages are drawn by PDF.js. Your marks, signatures and form values are written into the file by a second library, pdf-lib, when you save.
4. A saved file is written under a temporary name and renamed once it is complete, so a crash cannot leave half a file.

Window size, reading position and the point where a video stopped are remembered on your PC.

## Keyboard shortcuts

| Where | Key | What it does |
| --- | --- | --- |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>O</kbd> | Open a file |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> | Open a folder of comic pages |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>E</kbd> | Show the file in Explorer |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>L</kbd> | Library of recent files |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd> | Next or previous tab |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>W</kbd> | Close the tab |
| Everywhere | <kbd>Ctrl</kbd>+<kbd>,</kbd> | Settings, updates and the guide |
| Everywhere | <kbd>F1</kbd> | List the shortcuts |
| Video | <kbd>Space</kbd> | Play or pause |
| Video | <kbd>Left</kbd> / <kbd>Right</kbd> | Back or forward 5 seconds |
| Video | <kbd>J</kbd> / <kbd>L</kbd> | Back or forward 10 seconds |
| Video | <kbd>Up</kbd> / <kbd>Down</kbd> | Volume |
| Video | <kbd>M</kbd> | Mute |
| Video | <kbd>-</kbd> / <kbd>=</kbd> | Darker or brighter |
| Video | <kbd>Z</kbd> / <kbd>O</kbd> | Fill the window, or rotate the picture |
| Video | <kbd>0</kbd> to <kbd>9</kbd> | Jump to that tenth of the video |
| Video | <kbd>[</kbd> / <kbd>]</kbd> | Slower or faster |
| Video | <kbd>Backspace</kbd> | Normal speed |
| Video | <kbd>,</kbd> / <kbd>.</kbd> | One frame back or forward, while paused |
| Video | <kbd>R</kbd> | Repeat a part: first press marks the start, second the end, third turns it off |
| Video | <kbd>G</kbd> / <kbd>H</kbd> | Subtitles earlier or later |
| Video | <kbd>C</kbd> / <kbd>A</kbd> | Next subtitle or audio track |
| Video | <kbd>N</kbd> / <kbd>B</kbd> | Next or previous video in the folder |
| Video | <kbd>P</kbd> | Playlist |
| Video | <kbd>S</kbd> | Screenshot, saved to Pictures |
| Video | <kbd>I</kbd> | Mini player |
| Video | <kbd>F</kbd> | Full screen |
| Image | <kbd>Left</kbd> / <kbd>Right</kbd> | Previous or next image in the folder |
| Image | <kbd>+</kbd> / <kbd>-</kbd> | Zoom in or out |
| Image | <kbd>0</kbd> | Fit to the window |
| Image | <kbd>1</kbd> | Actual size |
| Image | <kbd>R</kbd> | Rotate |
| Image | <kbd>F</kbd> | Flip |
| Image | <kbd>I</kbd> | Show or hide details |
| Image | <kbd>T</kbd> | Show or hide the photo strip |
| Image | <kbd>H</kbd> | Only the photo, inside the window |
| Image | <kbd>E</kbd> | Edit |
| Image | <kbd>F5</kbd> | Slideshow. <kbd>Space</kbd> pauses it |
| Image | <kbd>Ctrl</kbd>+<kbd>C</kbd> | Copy the picture |
| Image | <kbd>Ctrl</kbd>+<kbd>P</kbd> | Print |
| Image | <kbd>F11</kbd> | Full screen |
| Image | <kbd>Delete</kbd> | Move to the Recycle Bin, after asking |
| Image editing | Arrow keys | Move the crop frame, or ten times as far with <kbd>Shift</kbd> |
| Image editing | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> | Undo or redo |
| Image editing | <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save a copy |
| Image editing | <kbd>Esc</kbd> | Cancel |
| PDF | <kbd>Ctrl</kbd>+<kbd>F</kbd> | Search |
| PDF | <kbd>Ctrl</kbd>+<kbd>G</kbd> | Go to a page |
| PDF | <kbd>D</kbd> | Dark pages |
| PDF | <kbd>Ctrl</kbd>+<kbd>P</kbd> | Print |
| PDF | <kbd>Ctrl</kbd>+<kbd>S</kbd> | Save |
| PDF | <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> | Save pages as a new PDF |
| PDF | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> | Undo or redo |
| PDF | <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>Ctrl</kbd>+<kbd>-</kbd> | Zoom in or out |
| PDF | <kbd>Ctrl</kbd>+<kbd>0</kbd> | 100% |
| PDF | <kbd>W</kbd> | Fit the width, then the whole page |
| PDF | <kbd>F11</kbd> | Full screen |
| PDF | <kbd>Space</kbd>, arrow keys | Scroll |
| PDF | <kbd>PageUp</kbd> / <kbd>PageDown</kbd> | Previous or next page |
| PDF | <kbd>Ctrl</kbd>+<kbd>PageUp</kbd> / <kbd>Ctrl</kbd>+<kbd>PageDown</kbd> | Previous or next PDF in the folder |
| PDF | <kbd>Delete</kbd> | Remove the selected mark |
| PDF | <kbd>Alt</kbd>+<kbd>Up</kbd> / <kbd>Alt</kbd>+<kbd>Down</kbd> | Move the focused page thumbnail |
| PDF | <kbd>Esc</kbd> | Put the tool away |
| Documents | <kbd>Ctrl</kbd>+<kbd>F</kbd> | Search |
| Documents | <kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> | Zoom in, out or back to 100% |
| Documents | <kbd>W</kbd> | Wrap long lines |
| Documents | <kbd>Ctrl</kbd>+<kbd>PageUp</kbd> / <kbd>PageDown</kbd> | Previous or next file |
| Comic | <kbd>Left</kbd> / <kbd>Right</kbd> | Previous or next page |
| Comic | <kbd>Space</kbd> | Read on, with <kbd>Shift</kbd> go back |
| Comic | <kbd>1</kbd> / <kbd>2</kbd> / <kbd>3</kbd> | Strip, one page, two pages |
| Comic | <kbd>D</kbd> | Right to left or left to right |
| Comic | <kbd>W</kbd> | Change the fit |
| Comic | <kbd>+</kbd> / <kbd>-</kbd> / <kbd>0</kbd> | Zoom in, out or back to 100% |
| Comic | <kbd>A</kbd> | Scroll by itself |
| Comic | <kbd>[</kbd> / <kbd>]</kbd> | Scroll slower or faster |
| Comic | <kbd>B</kbd> / <kbd>N</kbd> | Previous or next chapter |
| Comic | <kbd>F</kbd> | Full screen |

## Your files

- An original is never overwritten unless you choose that. Image edits are saved as a copy. The first time you save a PDF, Jhalak asks whether to save a copy, which is the default, or overwrite the file.
- A saved photo keeps its date, camera and exposure. Its location is left out.
- A page you remove from a PDF is taken out of the saved file completely. Entries in its contents list that led there stay, with nowhere to go.
- A file is written under a temporary name first and renamed when it is complete.
- Closing a window with unsaved changes brings up a warning.

## Privacy

Jhalak works offline. It has no accounts and no telemetry, and its fonts and libraries are bundled with it. The one time it goes online is when you press Check for updates: it asks GitHub for the latest release, and downloads it if you choose to update. The download is compared with the SHA-256 GitHub publishes before it is run.

The library is a list kept on your PC. You can remove files from it, empty it or turn it off.

## Build from source

You need Windows, Rust (stable), a current version of Node.js, and the WebView2 runtime.

```
npm install
npm run mpv            # fetch the libmpv files into src-tauri/lib
npm run tauri dev      # run with hot reload
npm run tauri build    # release build
npm run check          # type check
npm test               # unit tests
npm run fixtures       # sample files for the app tests, needs ffmpeg
npm run test:app       # drives the release build in real windows
```

## Project layout

```
src          Svelte interface, with a folder each for video, image, pdf, comic and doc
src-tauri    Rust side: windows, files, image editing
scripts      helper scripts for building and testing
tests        unit tests
site         landing page and guide
```

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to send one, and the [code of conduct](CODE_OF_CONDUCT.md) applies to everyone taking part. Please report security problems the way [SECURITY.md](SECURITY.md) describes.

## License

Jhalak is released under the [PolyForm Noncommercial License 1.0.0](LICENSE). You can use, change and share it for free for noncommercial purposes. Selling it or using it commercially is not allowed. The parts it is built on keep their own:

| Part | Used for | License |
| --- | --- | --- |
| [mpv](https://mpv.io) (libmpv, LGPL build) | Video playback | LGPL 2.1 or later |
| [libmpv-wrapper](https://github.com/nini22P/libmpv-wrapper) | Connects libmpv to the app | LGPL 2.1 |
| [tauri-plugin-libmpv](https://github.com/nini22P/tauri-plugin-libmpv) | Connects libmpv to the app | MPL 2.0 |
| [PDF.js](https://mozilla.github.io/pdf.js/) | Showing PDF pages | Apache 2.0 |
| [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) | Writing PDF files | MIT |
| [Tauri](https://tauri.app) | Window and system access | MIT or Apache 2.0 |
| [Svelte](https://svelte.dev) | Interface | MIT |
| [Righteous](https://github.com/google/fonts/tree/main/ofl/righteous), [Gloock](https://github.com/duartp/gloock) and [Readex Pro](https://github.com/ThomasJockin/readexpro) | Fonts | SIL Open Font License 1.1 |
