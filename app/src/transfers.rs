//! Copies and moves the UI can follow and stop: each runs under an id the UI gives it, `stop_transfer` stops it, and
//! `transfer-progress` events tell the UI how far it is, a few times a second. Also what was last dropped onto the window
//! from Explorer, which the UI copies into the folder it was dropped on: the WebView names the folder by its id, never a
//! path of its own.

use std::cell::Cell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use shoebox_core::{Transfer, TransferProgress};
use tauri::{AppHandle, Emitter};

/// The event that tells the UI how far a transfer is (`ui/src/api/tauriBackend.ts`).
pub(crate) const TRANSFER_PROGRESS_EVENT: &str = "transfer-progress";

/// How often a transfer tells how far it is, at most; its end is always told.
const PROGRESS_EVERY: Duration = Duration::from_millis(120);

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    id: u32,
    progress: TransferProgress,
}

#[derive(Default)]
pub(crate) struct Transfers {
    running: Mutex<HashMap<u32, Arc<AtomicBool>>>,
    dropped: Mutex<Vec<PathBuf>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Transfers {
    /// Runs `work` with a transfer the UI can stop by `id` and follow by its events; with no id, with one nobody
    /// watches.
    pub(crate) fn run<T>(&self, app: &AppHandle, id: Option<u32>, work: impl FnOnce(&Transfer) -> T) -> T {
        let Some(id) = id else {
            return work(&Transfer::unwatched());
        };
        let stop = Arc::new(AtomicBool::new(false));
        lock(&self.running).insert(id, stop.clone());
        let told = Cell::new(None::<Instant>);
        let observer = |progress: TransferProgress| {
            let now = Instant::now();
            let done = progress.files_done >= progress.files_total && progress.bytes_done >= progress.bytes_total;
            if done || told.get().is_none_or(|at| now.duration_since(at) >= PROGRESS_EVERY) {
                told.set(Some(now));
                if let Err(error) = app.emit(TRANSFER_PROGRESS_EVENT, ProgressEvent { id, progress }) {
                    log::warn!("could not tell how far transfer {id} is: {error}");
                }
            }
        };
        let result = work(&Transfer::new(&stop, &observer));
        lock(&self.running).remove(&id);
        result
    }

    /// Stops the transfer the UI started under this id: it stops between files, and keeps what it did so far.
    pub(crate) fn stop(&self, id: u32) {
        if let Some(stop) = lock(&self.running).get(&id) {
            stop.store(true, Ordering::Relaxed);
        }
    }

    /// What was just dropped onto the window from Explorer.
    pub(crate) fn dropped(&self, paths: Vec<PathBuf>) {
        *lock(&self.dropped) = paths;
    }

    /// What was dropped last, once.
    pub(crate) fn take_dropped(&self) -> Vec<PathBuf> {
        std::mem::take(&mut *lock(&self.dropped))
    }
}
