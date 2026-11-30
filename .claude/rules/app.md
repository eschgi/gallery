---
paths:
  - "app/**"
---

# The app

- `app/` is the Tauri shell around gallery-core: it opens the library (`setup` in `src/lib.rs`), answers the UI's
  commands (`src/commands.rs`, each on the blocking pool through `with_library`), forwards the core's events
  (`index-status`, `library-changed`, `receive-status`; `close-requested` the first time the window closes into the
  notification area; `transfer-progress` for a copy or a move the UI follows, `src/transfers.rs`, which also stops one
  and keeps what was last dropped from Explorer for `copy_dropped` and `move_dropped`) and serves thumbnails over
  `thumb` (`src/thumbnail_protocol.rs`: `/<item id>`, and `/file/<id>` for a file that is no photo or video). It sets up
  receiving (`src/receiving.rs`: the port, 27330 or 27331 in a development build, the default upload folder and files
  folder, `Pictures\From phone` and `Downloads\From phone` in the UI's language, the phone's page from the program's own
  files) and keeps the icon in the notification area (`src/tray.rs`). What Gallery does belongs in the core; a command
  only passes it on.
- A new command: its method in `ui/src/api/backend.ts` and `tauriBackend.ts`, its answer in `ui/src/api/mock.ts`, the
  command in `src/commands.rs` and in `generate_handler!`. The UI passes camelCase arguments (`itemIds`), the command
  takes them snake_case (`item_ids`); a failure leaves as `CommandError { code, message }`.
- The window is made by `make_main_window` from `tauri.conf.json`'s `main` (`"create": false`), so that the WebView
  keeps its data in the library's folder: settings the config can hold go there, the rest into the builder. `setup`
  makes it, except when Windows started Gallery (`--background`): then `show_main_window` makes it the first time it is
  wanted, on a thread of its own, as on Windows a WebView cannot be made while the main loop handles an event.
- Starting with Windows (`src/autostart.rs`) is the current user's startup entry `Gallery` in `HKCU\...\Run`, whose
  registry calls live in `src/platform/windows.rs`: Settings shows what Windows' *Startup apps* says
  (`StartupApproved\Run`), and turning it on in Gallery clears Windows' switch. A portable copy, a development build
  and a data folder from `GALLERY_DATA_DIR` do not offer it; `uninstall.ps1` removes the entry.
- The WebView gets the app's commands and `core:default`, `core:window:allow-set-theme`, `core:window:allow-show` and
  `core:window:allow-set-fullscreen` (`capabilities/main.json`), no plugin's permissions: the opener's functions are
  called from Rust, and the plugin is not registered.
- The asset protocol serves originals only below library folders (`allow_originals`), allowed at start and as a folder
  is added, and the converted videos in the data folder (`Library::converted_videos_dir`), allowed at start.
- Videos: `video_info`, `prepare_video` (its progress as the event `video-progress`), `cancel_video_preparation`,
  `video_cache`, `clear_video_cache`; `save_video_frame` takes the JPEG as the request's raw body
  (`tauri::ipc::Request`) and the item and the moment in its headers (`item-id`, `position-ms`), so that a frame of 4K
  is not sent as JSON; `open_codec_page` opens the Microsoft Store at an extension's page, or Settings at Windows'
  optional features, by fixed addresses, never one from the UI.
- Windows' own calls live in `src/platform/windows.rs` behind `#[cfg(windows)]`, with the other platforms' stand-ins in
  `src/platform/mod.rs`. Lint them for Windows before pushing:
  `cargo clippy -p gallery --target x86_64-pc-windows-gnu --all-targets -- -D warnings` (MinGW); CI builds with MSVC.
- The only words the app shows itself are `src/startup.rs`'s, when Gallery cannot start, and `src/words.rs`'s, the tray's
  menu and the upload folder's name, in English, German and Italian; everything else the UI words.
- A release build runs a single instance: starting Gallery again shows the window, and `Gallery.exe --quit` (the
  installation scripts' way, as closing the window only hides it) ends the one running before this process opens
  anything. A development build keeps its data in `%LOCALAPPDATA%\Gallery Development` and allows a second instance; the
  variable `GALLERY_DATA_DIR` names another data folder (`src/data_dir.rs`).
