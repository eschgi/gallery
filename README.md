# Shoebox

> [!WARNING]
> **Shoebox is in early development and has not reached version 1.0.0.**
>
> Until the 1.0.0 release:
> - **Updates may not install smoothly.** A new version can require manual steps, such as setting up its data folder
>   again.
> - **Bugs are to be expected.** Features may be incomplete or behave unexpectedly.
> - **The structure can change considerably** between versions, including the database and the settings, without a
>   migration path.
>
> Shoebox reads your files where they are and changes one only when you ask, but keep your own copies of anything you
> can't afford to lose. See also [eschgi/share](https://github.com/eschgi/share), which is in early development too.

A simple viewer for the photos and videos on your PC: everything in one timeline, grouped by day, newest first. One
click on a day selects all of it, to put it into an album, copy it or move it somewhere. Shoebox reads your folders
where they are and changes a file only when you ask: copied, moved or put in the Recycle Bin.

![The timeline](docs/screenshots/timeline.jpg)

## What it does

- **Timeline**: photos and videos in justified rows under their day, or under their month for an overview, sorted by the
  date they were taken (from their EXIF or QuickTime data), or by date modified, date added, name or size. A scrubber
  jumps through the years.
- **Select a day with one click**, or a whole month when grouped by month, single items, a range, or everything; then
  add them to an album, copy or move them to a folder, show them in Explorer or move them to the Recycle Bin. Moved
  within your folders, they keep their albums.
- **Albums**: your own, and one for each folder with photos or videos, found by themselves. A search finds them by
  name, folder or date when there are many. No album moves a file.
- **Viewer** for photos and videos, with the details: when it was taken and where that date came from, the camera, the
  file, the location.
- **Video player** with its speed, repeat, the time or the time left, a frame under the pointer on the track, keyboard
  shortcuts, and *Save this frame as a photo*, beside the video. Videos the window cannot play as they are (old
  cameras' AVI and MTS, WMV, MKV, MPEG, HEVC without the graphics card's decoder) are converted once with Windows' own
  codecs, and where Windows lacks one, Shoebox says which of Microsoft's extensions plays them.
- **Slideshow and full screen**: play a day, an album, a selection or everything, full screen, with the seconds per
  photo and shuffle; F11 fills the screen with Shoebox anywhere.
- **From your phone**: turn on *Receive*, scan the code on the page *From phone* with the phone's camera and choose
  photos and videos. They arrive as they are, in full size, in an upload folder of the library, and show up in the
  timeline. The phone needs no app, only the same network as the PC: its hotspot, or your Wi-Fi; a password, off at
  first, keeps other phones out. With its window closed, Shoebox waits in the notification area and goes on receiving;
  with *Start with Windows* on, it does so from sign-in, without its window.
- **Background indexing** of the chosen folders and all their subfolders, with thumbnails made on the fly and kept in
  one file, the newest and what is on screen first; new files and folders show up by themselves.
- **Themes**: Graphite, Onyx, Charcoal, Midnight and Paper, or the same as Windows, each in six accent colours.
- **English, German and Italian**, as Windows speaks or as chosen in Settings, with dates and numbers written as Windows'
  region writes them.
- **Private**: no account, no cloud, no network requests at all. Receiving from your phone answers on your own network
  alone, and only while it is on.

| A day selected, in German | The viewer and its details |
| --- | --- |
| ![A day selected](docs/screenshots/selected-day-de.jpg) | ![The viewer](docs/screenshots/viewer.jpg) |
| **Albums, your own and from folders** | **A slideshow** |
| ![Albums](docs/screenshots/albums.jpg) | ![A slideshow](docs/screenshots/slideshow.jpg) |
| **Show: every kind of file, with how many** | **Shoebox's own menu on a right-click** |
| ![The menu Show](docs/screenshots/show.jpg) | ![Shoebox's menu](docs/screenshots/menu.jpg) |
| **Folders: every folder, with all its files** | **A folder dragged onto another** |
| ![Folders](docs/screenshots/folders.jpg) | ![A folder dragged](docs/screenshots/drag.jpg) |
| **A long move, with how far it is and Stop** | **Settings › Clicks and selection** |
| ![A long move](docs/screenshots/transfer.jpg) | ![Clicks and selection](docs/screenshots/settings-clicks.jpg) |
| **From phone** | **The phone's page, in German and English** |
| ![From phone](docs/screenshots/from-phone.jpg) | ![The phone's page](docs/screenshots/phone.jpg) |

## Installing

Shoebox runs on 64-bit Windows 10 and 11. Unzip `Shoebox-<version>-windows-x64.zip`, right-click `install.ps1` and choose
*Run with PowerShell*: it installs Shoebox for you alone, without admin rights, with a Start menu shortcut and an entry
under *Settings → Apps* to remove it. Or keep it portable on a USB stick. Shoebox was called Gallery in its first
version: installing it on a PC that has Gallery replaces it and keeps its library and albums. [docs/installation.md](docs/installation.md)
has the details.

## How it is built

A [Tauri 2](https://v2.tauri.app) app: a Rust core (scanning, metadata, SQLite, thumbnails) and a React UI on the
WebView2 that Windows 10 and 11 normally have, so the whole program is some 10 to 20 MB.

```
core/        shoebox-core: the library, its database, the date taken, albums, the timeline, thumbnails, receiving
app/         the Tauri app: the window, the commands and events the UI uses, the thumbnail protocol, the tray icon
ui/          the React UI (TypeScript, Vite), with a mock backend to run it in a browser; and the phone's page
packaging/   install.ps1, uninstall.ps1 and package.ps1, which builds the release ZIP
```

```sh
npm ci                          # once, at the root
cargo test --workspace          # the core and the app
npm test --workspace ui         # the UI
npm run dev:mock --workspace ui # the UI in a browser on a made-up library: http://localhost:27320
npx tauri dev                   # in app/: the app itself
```

- [docs/architecture.md](docs/architecture.md): the stack, what else was weighed, and how the library, dates,
  thumbnails and the timeline work.
- [docs/ui.md](docs/ui.md): the screens, the keys, the themes and the words.
- [docs/installation.md](docs/installation.md): the ZIP, what `install.ps1` does, and building the ZIP.

## License

Shoebox is under the [MIT License](LICENSE), Copyright (c) 2026 Stefan Eschgfäller. The release ZIP carries it in
`LICENSES.txt`, followed by the open-source components Shoebox ships and their licenses.
