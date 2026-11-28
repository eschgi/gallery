# Gallery

A simple viewer for the photos and videos on your PC: everything in one timeline, grouped by day, newest first. One
click on a day selects all of it, to put it into an album or copy it somewhere. Gallery reads your folders where they
are and never changes a file.

**Status: design.** The mockups and the decisions are done; the code comes next.

## What it does

- **Timeline**: photos and videos in justified rows under their day, sorted by the date they were taken (from their
  EXIF or QuickTime data), or by date modified, date added, name or size. A scrubber jumps through the years.
- **Select a day with one click**, or single items, a range, or everything; then add them to an album, copy them to a
  folder, show them in Explorer or move them to the Recycle Bin.
- **Albums**: your own, and one for each folder with photos or videos, found by themselves. A search finds them by
  name, folder or date when there are many. No album moves a file.
- **Viewer** for photos and videos, with the details: when it was taken and where that date came from, the camera, the
  file, the location.
- **Background indexing** of the chosen folders and all their subfolders, with thumbnails made on the fly and kept in
  one file, the newest and what is on screen first; new files and folders show up by themselves.
- **Themes**: Graphite, Onyx, Charcoal, Midnight and Paper, or the same as Windows, each in six accent colours.
- **English, German and Italian**, as Windows speaks or as chosen in Settings, with dates and numbers written as Windows'
  region writes them.
- **Private**: no account, no cloud, no network requests at all.

## How it is built

A [Tauri 2](https://v2.tauri.app) app: a Rust core (scanning, metadata, SQLite, thumbnails) and a React UI on the
WebView2 that Windows 10 and 11 normally have, so the whole program is some 10 to 20 MB. Installed from a ZIP with a
PowerShell script, for the current user, without admin rights.

- [docs/architecture.md](docs/architecture.md): the stack, what else was weighed, and how the library, dates,
  thumbnails and the timeline work.
- [docs/ui.md](docs/ui.md): the screens, the keys, the themes and the words, with a link to the mockups.
- [docs/installation.md](docs/installation.md): the ZIP and what `install.ps1` does.
