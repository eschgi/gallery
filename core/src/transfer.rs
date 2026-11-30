//! A copy or a move as it goes: how far it is, in files and bytes, told to whoever watches it, and a stop it heeds
//! between files and between the chunks of one. What a stop cuts short is undone: a file half copied goes again, and so
//! does a folder copied, or moved to another drive, only in part, so that it stays whole where it was.

use std::cell::Cell;
use std::fs;
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use crate::model::TransferProgress;
use crate::platform;

/// The files and the bytes of what is to be copied or moved.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Measure {
    pub files: u32,
    pub bytes: u64,
}

impl Measure {
    /// A file's, or a folder's with everything in it; links are not followed, as the copy does not follow them. What
    /// cannot be read counts nothing.
    pub fn of(path: &Path) -> Measure {
        let Ok(metadata) = fs::symlink_metadata(path) else {
            return Measure::default();
        };
        if metadata.is_file() {
            return Measure {
                files: 1,
                bytes: metadata.len(),
            };
        }
        let mut measure = Measure::default();
        if metadata.is_dir() {
            let mut folders = vec![path.to_path_buf()];
            while let Some(folder) = folders.pop() {
                let Ok(entries) = fs::read_dir(&folder) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let Ok(file_type) = entry.file_type() else {
                        continue;
                    };
                    if file_type.is_dir() {
                        folders.push(entry.path());
                    } else if file_type.is_file() {
                        measure.files = measure.files.saturating_add(1);
                        measure.bytes += entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
                    }
                }
            }
        }
        measure
    }

    pub fn plus(self, other: Measure) -> Measure {
        Measure {
            files: self.files.saturating_add(other.files),
            bytes: self.bytes.saturating_add(other.bytes),
        }
    }
}

static NEVER: AtomicBool = AtomicBool::new(false);

fn nobody(_: TransferProgress) {}

/// What a copy or a move answers to: a stop, which the user sets from another thread, and an observer told how far it
/// is after each chunk and each file. It lives on the thread that copies.
pub struct Transfer<'a> {
    stop: &'a AtomicBool,
    observer: &'a dyn Fn(TransferProgress),
    progress: Cell<TransferProgress>,
    /// What the things done so far measured, whatever became of each.
    settled: Cell<Measure>,
}

impl<'a> Transfer<'a> {
    pub fn new(stop: &'a AtomicBool, observer: &'a dyn Fn(TransferProgress)) -> Transfer<'a> {
        Transfer {
            stop,
            observer,
            progress: Cell::new(TransferProgress::default()),
            settled: Cell::new(Measure::default()),
        }
    }

    /// One that nobody watches and nothing stops.
    pub fn unwatched() -> Transfer<'static> {
        Transfer::new(&NEVER, &nobody)
    }

    /// Whether the user has stopped it.
    pub fn stopped(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }

    pub fn progress(&self) -> TransferProgress {
        self.progress.get()
    }

    fn update(&self, change: impl FnOnce(&mut TransferProgress)) {
        let mut progress = self.progress.get();
        change(&mut progress);
        self.progress.set(progress);
        (self.observer)(progress);
    }

    /// What is to be done, told before it starts.
    pub(crate) fn expect(&self, measure: Measure) {
        self.update(|progress| {
            progress.files_total = progress.files_total.saturating_add(measure.files);
            progress.bytes_total = progress.bytes_total.saturating_add(measure.bytes);
        });
    }

    /// Bytes of the file being copied.
    fn advance(&self, bytes: u64) {
        self.update(|progress| progress.bytes_done = progress.bytes_done.saturating_add(bytes));
    }

    /// A file copied.
    pub(crate) fn file_done(&self) {
        self.update(|progress| progress.files_done = progress.files_done.saturating_add(1));
    }

    /// One thing of those expected is done, whatever became of it (copied, renamed at once, already there, failed):
    /// the progress reaches at least all that the things done so far measured.
    pub(crate) fn settle(&self, measure: Measure) {
        let settled = self.settled.get().plus(measure);
        self.settled.set(settled);
        self.reach(settled);
    }

    fn reach(&self, done: Measure) {
        let current = self.progress.get();
        if current.files_done < done.files || current.bytes_done < done.bytes {
            self.update(|progress| {
                progress.files_done = progress.files_done.max(done.files);
                progress.bytes_done = progress.bytes_done.max(done.bytes);
            });
        }
    }

    /// Copies a file's bytes to a path, telling how far it is and heeding the stop: on Windows with the system's own
    /// copy, which brings its alternate streams (the Mark of the Web) and attributes along, as Explorer's does.
    pub(crate) fn copy(&self, source: &Path, target: &Path) -> io::Result<()> {
        if self.stopped() {
            return Err(stopped());
        }
        let reported = Cell::new(0u64);
        let mut watch = |done: u64| {
            if done > reported.get() {
                self.advance(done - reported.get());
                reported.set(done);
            }
            !self.stopped()
        };
        platform::copy_file_watched(source, target, &mut watch).map_err(
            |error| {
                if self.stopped() { stopped() } else { error }
            },
        )
    }
}

/// The error a stop ends a copy with.
pub(crate) fn stopped() -> io::Error {
    io::Error::new(io::ErrorKind::Interrupted, "stopped")
}

/// Whether an error is the stop's.
pub(crate) fn is_stop(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::Interrupted
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn measures_a_folder_with_everything_in_it() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("a/b")).unwrap();
        fs::write(root.path().join("a/one.txt"), b"12345").unwrap();
        fs::write(root.path().join("a/b/two.txt"), b"1234567").unwrap();
        assert_eq!(Measure::of(&root.path().join("a")), Measure { files: 2, bytes: 12 });
        assert_eq!(
            Measure::of(&root.path().join("a/one.txt")),
            Measure { files: 1, bytes: 5 }
        );
        assert_eq!(Measure::of(&root.path().join("gone")), Measure::default());
    }

    #[test]
    fn copies_a_file_telling_its_bytes_and_stops_when_asked() {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("big.bin");
        fs::write(&source, vec![7u8; 3 * 1024 * 1024]).unwrap();
        let stop = AtomicBool::new(false);
        let seen = RefCell::new(Vec::new());
        let observer = |progress: TransferProgress| seen.borrow_mut().push(progress.bytes_done);
        let transfer = Transfer::new(&stop, &observer);
        transfer.copy(&source, &root.path().join("copy.bin")).unwrap();
        assert_eq!(transfer.progress().bytes_done, 3 * 1024 * 1024);
        assert_eq!(fs::read(root.path().join("copy.bin")).unwrap().len(), 3 * 1024 * 1024);
        assert!(!seen.borrow().is_empty());

        stop.store(true, Ordering::Relaxed);
        let error = transfer.copy(&source, &root.path().join("again.bin")).unwrap_err();
        assert!(is_stop(&error));
    }
}
