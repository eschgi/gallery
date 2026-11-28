//! Watching the library folders (`notify`, `ReadDirectoryChangesW` on Windows): what changes is handed on after a
//! short pause, so that a folder being copied is scanned once rather than for every file.

use std::path::PathBuf;
use std::time::Duration;

use notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{Config, DebounceEventResult, Debouncer, NoCache, new_debouncer_opt};

use crate::error::{Error, Result};
use crate::folders;

const PAUSE: Duration = Duration::from_millis(1500);

/// What the watcher hands on.
pub(crate) enum Change {
    /// These paths changed.
    Paths(Vec<PathBuf>),
    /// The system lost track of what changed: everything is scanned again.
    Rescan,
}

pub(crate) struct Watcher {
    debouncer: Debouncer<RecommendedWatcher, NoCache>,
    watched: Vec<PathBuf>,
}

impl Watcher {
    pub(crate) fn new(on_change: impl Fn(Change) + Send + 'static) -> Result<Watcher> {
        let config = Config::default().with_timeout(PAUSE);
        // No cache of file ids: it would walk every library folder at the start, and the scan finds renamed and moved
        // files by itself.
        let debouncer = new_debouncer_opt::<_, RecommendedWatcher, NoCache>(
            config,
            move |result: DebounceEventResult| match result {
                Ok(events) => {
                    if events.iter().any(|event| event.need_rescan()) {
                        on_change(Change::Rescan);
                        return;
                    }
                    let paths: Vec<PathBuf> = events.into_iter().flat_map(|event| event.event.paths).collect();
                    if !paths.is_empty() {
                        on_change(Change::Paths(paths));
                    }
                }
                Err(errors) => {
                    for error in errors {
                        log::warn!("watching: {error}");
                    }
                }
            },
            NoCache,
        )
        .map_err(|error| Error::Other(format!("cannot watch folders: {error}")))?;
        Ok(Watcher {
            debouncer,
            watched: Vec::new(),
        })
    }

    /// Watches these folders and no others.
    pub(crate) fn watch(&mut self, wanted: &[PathBuf]) {
        let wanted_keys: Vec<String> = wanted.iter().map(|path| folders::key(path)).collect();
        let mut kept = Vec::new();
        for path in std::mem::take(&mut self.watched) {
            if wanted_keys.contains(&folders::key(&path)) {
                kept.push(path);
            } else if let Err(error) = self.debouncer.unwatch(&path) {
                log::warn!("could not stop watching {}: {error}", path.display());
            }
        }
        self.watched = kept;
        for path in wanted {
            let key = folders::key(path);
            if self.watched.iter().any(|watched| folders::key(watched) == key) {
                continue;
            }
            match self.debouncer.watch(path, RecursiveMode::Recursive) {
                Ok(()) => self.watched.push(path.clone()),
                // A folder not there (a disconnected drive) is watched once a scan finds it again.
                Err(error) => log::warn!("could not watch {}: {error}", path.display()),
            }
        }
    }

    pub(crate) fn watched(&self) -> &[PathBuf] {
        &self.watched
    }

    pub(crate) fn stop(self) {
        self.debouncer.stop();
    }
}
