---
paths:
  - "core/**"
---

# The core

- `core/` is `gallery-core`: all Gallery knows and does, without a UI. `Library` (`src/lib.rs`) is its whole API and
  `src/model.rs` its values, which `ui/src/api/types.ts` mirrors field for field: a change to one is a change to the
  other, and to `app/src/commands.rs` where a command passes it on.
- The date taken has its rules in `src/taken.rs` alone, stored with their source; every other module reads `taken_*`
  from the database.
- The schema is `src/db/library/*.sql` and `src/db/thumbnails/*.sql`, applied in order and counted by
  `PRAGMA user_version`. Until the first release `001_initial.sql` changes in place; after it, a change is a new
  numbered file, and one that shipped is never edited.
- Files are read, never written: only `copy_items` (into the folder the user chose, never overwriting), `move_items`
  (renamed into it without replacing a file, or copied, flushed and the original removed across drives; the item keeps
  its row, and waits for the indexer's step through `Indexer::hold_files`), `move_to_recycle_bin` (the `trash` crate,
  on a thread of its own: it sets COM up apartment-threaded and panics on a thread that has it multithreaded, as one
  that asked for the network names has),
  receiving (`src/receive/finish.rs`, what a phone sends, as new files renamed without ever replacing one: photos and
  videos into the upload folder, programs, scripts and shortcuts (`files::HELD_EXTENSIONS`) into `<data>\receiving\held`
  until `keep_received` moves one into the files folder or `discard_received` to the Recycle Bin, every other file into
  the files folder; all but photos and videos marked from elsewhere, `platform::mark_from_elsewhere`), the files
  folder's own operations (`copy_files`, `move_files`, `recycle_files`, each checking the name through
  `files_folder::path_of`) and `save_video_frame` (`src/frame.rs`, a new JPEG beside the video, `create_new` under a
  free name) touch the disk. Converted videos go into `videos\` in the data folder alone (`src/video/cache.rs`).
- Videos (`src/video/`): the core tells a video's codecs (`bmff::read_tracks`, and Media Foundation on Windows) and
  whether the system decodes it; the WebView decides what it plays as it is (`canPlayType` in the UI). Converting is
  `platform::convert_video` behind `video::Preparations`, one at a time, which takes the converter as a function so
  that its tests run anywhere. Media Foundation is loaded with `LoadLibraryExW` when first needed, never linked
  (`src/platform/media_foundation.rs`): its functions through `GetProcAddress`, its objects through their COM
  interfaces, so that Gallery starts on a Windows N without it. Its tests build an MJPEG AVI byte by byte and run on
  Windows (CI).
- Receiving is `src/receive/`: the tus protocol (`tus.rs`, after tus-rs: the data file's size is the offset, a PATCH
  that fails keeps nothing), the HTTP server and its guard (`server.rs`: private peers, `Host`, `Origin`, sessions, the
  password, the limits), finishing (`finish.rs`) and what lasts in `<data>\receiving` (`sessions.rs`, `received.rs`,
  `store.rs`). It runs a tokio runtime of its own while it is on. `tests/receive.rs` drives the real server over
  loopback.
- Windows neither cuts back a file opened to append nor flushes one opened only to read: a file to be cut or flushed is
  opened to write (the data file at its offset).
- The core speaks no language: a failure is an `Error` with its `ErrorCode`, a state an enum; the UI words them.
- `Library::set_quiet_indexing` runs the indexer's thread and its workers at the system's background priority
  (`platform::background_thread`, Windows' background mode): for a Gallery started with Windows, until its window
  opens. A thread switches itself only: the indexer's between steps, a worker when a batch starts it.
- Windows' calls live in `src/platform/windows.rs` (the Shell's thumbnails, the power state, the network addresses and
  names through IP Helper and the Network List Manager, free space, a rename that never replaces) and
  `src/platform/media_foundation.rs` (reading and converting videos), Linux's and macOS's in `src/platform/unix.rs`,
  and `src/platform/mod.rs` chooses. The Shell is asked for thumbnails only (`SIIGBF_THUMBNAILONLY`): otherwise a file
  it has none of gets its type's icon. The WLAN API is not used: it asks for the location since Windows 11 24H2. Lint
  them for Windows:
  `cargo clippy -p gallery-core --target x86_64-pc-windows-gnu --all-targets -- -D warnings` (MinGW).
- The tests write their files byte by byte (`tests/common/`), with no binary fixtures; `tests/performance.rs` holds a
  library of 100,000 items to its time limits, in a debug build too.
- Decoding runs under `catch_unwind`, so that a decoder that panics fails one file and not the app: the release
  profile must never set `panic = "abort"`.
- The files folder (`src/files_folder.rs`) is listed from the disk each time, never indexed; `received.json` keeps a
  week of what arrived for the protocol's answers, and the status leaves out what is no longer there
  (`ReceivedList::gone`, looked at again every few seconds or after `look_again`).
- The search (`src/search.rs`) folds words as names sort (`names::fold`) and runs its items' part in the timeline's own
  query (`TimelineQuery::search`): filters in SQL, words in Rust. It reads no language; the UI turns words into filters.
