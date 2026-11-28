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
- Files are read, never written: only `copy_items` (into the folder the user chose, never overwriting) and
  `move_to_recycle_bin` (the `trash` crate) touch the disk.
- The core speaks no language: a failure is an `Error` with its `ErrorCode`, a state an enum; the UI words them.
- Windows' calls live in `src/platform/windows.rs` (the Shell's thumbnails, the power state), with the other platforms'
  stand-ins in `src/platform/mod.rs`. Lint them for Windows:
  `cargo clippy -p gallery-core --target x86_64-pc-windows-gnu --all-targets -- -D warnings` (MinGW).
- The tests write their files byte by byte (`tests/common/`), with no binary fixtures; `tests/performance.rs` holds a
  library of 100,000 items to its time limits, in a debug build too.
- Decoding runs under `catch_unwind`, so that a decoder that panics fails one file and not the app: the release
  profile must never set `panic = "abort"`.
