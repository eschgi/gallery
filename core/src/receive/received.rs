//! The files that arrived, newest last, kept in `received.json` for a week: the page *From phone* lists those still
//! there, and an upload finished already is answered as complete, so that a phone whose last answer got lost does not
//! send it again. A file deleted since keeps its entry for that answer; the page leaves it out.

use std::collections::{HashMap, HashSet, VecDeque};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::sessions::write_atomically;
use crate::model::{DeviceKind, FileKind, ReceivedPlace};
use crate::time;

const KEEP_MS: i64 = 7 * 24 * 3600 * 1000;
const KEEP_AT_MOST: usize = 2000;
/// How long the files found gone stay so before they are looked for again.
const GONE_FOR: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Received {
    /// The upload's id.
    pub id: String,
    /// The session that sent it.
    pub owner: String,
    pub device: DeviceKind,
    /// Its name in its folder, and where it is.
    pub name: String,
    pub path: PathBuf,
    pub size: u64,
    /// `photo` and `video` are an item's kinds too, as entries from before any file was taken say.
    pub kind: FileKind,
    #[serde(default)]
    pub place: ReceivedPlace,
    pub received_ms: i64,
    /// The folder held this very file already.
    pub duplicate: bool,
    pub batch: Option<String>,
}

pub(crate) struct ReceivedList {
    path: PathBuf,
    entries: Mutex<VecDeque<Received>>,
    /// The files no longer where they arrived, and when that was looked at.
    gone: Mutex<(Option<Instant>, HashSet<PathBuf>)>,
}

impl ReceivedList {
    pub(crate) fn open(dir: &Path) -> io::Result<ReceivedList> {
        std::fs::create_dir_all(dir)?;
        let path = dir.join("received.json");
        let entries: VecDeque<Received> = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|error| {
                log::warn!("the list of received files cannot be read, it starts anew: {error}");
                VecDeque::new()
            }),
            Err(error) if error.kind() == io::ErrorKind::NotFound => VecDeque::new(),
            Err(error) => return Err(error),
        };
        let list = ReceivedList {
            path,
            entries: Mutex::new(entries),
            gone: Mutex::new((None, HashSet::new())),
        };
        list.prune();
        Ok(list)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, VecDeque<Received>> {
        self.entries.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn add(&self, entry: Received) {
        let mut entries = self.lock();
        entries.push_back(entry);
        while entries.len() > KEEP_AT_MOST {
            entries.pop_front();
        }
        self.save(&entries);
    }

    /// Forgets what arrived more than a week ago.
    pub(crate) fn prune(&self) {
        let limit = time::now_ms().saturating_sub(KEEP_MS);
        let mut entries = self.lock();
        let before = entries.len();
        entries.retain(|entry| entry.received_ms >= limit);
        if entries.len() != before {
            self.save(&entries);
        }
    }

    fn save(&self, entries: &VecDeque<Received>) {
        let result = serde_json::to_vec(entries)
            .map_err(io::Error::other)
            .and_then(|json| write_atomically(&self.path, &json));
        if let Err(error) = result {
            log::warn!("the list of received files could not be saved: {error}");
        }
    }

    /// The size of an upload of `owner`'s that arrived.
    pub(crate) fn finished(&self, id: &str, owner: &str) -> Option<u64> {
        self.lock()
            .iter()
            .rev()
            .find(|entry| entry.id == id && entry.owner == owner)
            .map(|entry| entry.size)
    }

    /// The latest that arrived, the newest first.
    pub(crate) fn latest(&self, count: usize) -> Vec<Received> {
        self.lock().iter().rev().take(count).cloned().collect()
    }

    /// The files held for the user, the newest first.
    pub(crate) fn held(&self) -> Vec<Received> {
        self.lock()
            .iter()
            .rev()
            .filter(|entry| entry.place == ReceivedPlace::Held)
            .cloned()
            .collect()
    }

    /// An entry by its upload's id.
    pub(crate) fn get(&self, id: &str) -> Option<Received> {
        self.lock().iter().rev().find(|entry| entry.id == id).cloned()
    }

    /// Changes an entry, a held file the user kept, and saves the list.
    pub(crate) fn update(&self, id: &str, change: impl FnOnce(&mut Received)) {
        let mut entries = self.lock();
        if let Some(entry) = entries.iter_mut().rev().find(|entry| entry.id == id) {
            change(entry);
            self.save(&entries);
        }
        drop(entries);
        self.look_again();
    }

    /// The phone each file listed came from, by its path.
    pub(crate) fn devices(&self) -> HashMap<PathBuf, DeviceKind> {
        self.lock()
            .iter()
            .map(|entry| (entry.path.clone(), entry.device))
            .collect()
    }

    /// The files listed that are no longer there: deleted, or moved away. Looked at again after a few seconds, or
    /// sooner after [`ReceivedList::look_again`]; a file that just arrived counts as there.
    pub(crate) fn gone(&self) -> HashSet<PathBuf> {
        let mut gone = self.gone.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if gone.0.is_none_or(|at| at.elapsed() >= GONE_FOR) {
            let paths: Vec<PathBuf> = self.lock().iter().map(|entry| entry.path.clone()).collect();
            gone.1 = paths.into_iter().filter(|path| !path.is_file()).collect();
            gone.0 = Some(Instant::now());
        }
        gone.1.clone()
    }

    /// Files were deleted or moved: the next status looks again.
    pub(crate) fn look_again(&self) {
        self.gone.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).0 = None;
    }

    /// How many files arrived in the week kept, were kept rather than found in the folder already, and are still there.
    pub(crate) fn kept(&self) -> u32 {
        let gone = self.gone();
        let kept = self
            .lock()
            .iter()
            .filter(|entry| !entry.duplicate && !gone.contains(&entry.path))
            .count();
        u32::try_from(kept).unwrap_or(u32::MAX)
    }

    /// How many files of a batch arrived, and their bytes.
    pub(crate) fn in_batch(&self, owner: &str, batch: &str) -> (u32, u64) {
        self.lock()
            .iter()
            .filter(|entry| entry.owner == owner && entry.batch.as_deref() == Some(batch))
            .fold((0, 0), |(files, bytes), entry| (files + 1, bytes + entry.size))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: &str, owner: &str, batch: Option<&str>, received_ms: i64) -> Received {
        Received {
            id: id.into(),
            owner: owner.into(),
            device: DeviceKind::IPhone,
            name: format!("{id}.jpg"),
            path: PathBuf::from(format!("/pictures/{id}.jpg")),
            size: 100,
            kind: FileKind::Photo,
            place: ReceivedPlace::Library,
            received_ms,
            duplicate: false,
            batch: batch.map(str::to_string),
        }
    }

    #[test]
    fn keeps_what_arrived_for_a_week_and_answers_for_its_owner_only() {
        let dir = tempfile::tempdir().unwrap();
        let list = ReceivedList::open(dir.path()).unwrap();
        let now = time::now_ms();
        list.add(entry("old", "me", None, now - 8 * 24 * 3600 * 1000));
        list.add(entry("a", "me", Some("b1"), now));
        list.add(entry("b", "me", Some("b1"), now));
        list.add(entry("c", "other", Some("b1"), now));
        assert_eq!(list.finished("a", "me"), Some(100));
        assert_eq!(list.finished("a", "other"), None);
        assert_eq!(list.in_batch("me", "b1"), (2, 200));
        assert_eq!(
            list.latest(2).iter().map(|entry| entry.id.as_str()).collect::<Vec<_>>(),
            ["c", "b"]
        );

        let again = ReceivedList::open(dir.path()).unwrap();
        assert_eq!(again.finished("old", "me"), None, "a week later it is forgotten");
        assert_eq!(again.finished("b", "me"), Some(100));
    }

    #[test]
    fn a_file_deleted_since_is_not_counted_but_still_answered_for() {
        let dir = tempfile::tempdir().unwrap();
        let list = ReceivedList::open(dir.path()).unwrap();
        let (kept, deleted) = (dir.path().join("kept.jpg"), dir.path().join("deleted.jpg"));
        std::fs::write(&kept, b"k").unwrap();
        std::fs::write(&deleted, b"d").unwrap();
        for (id, path) in [("kept", &kept), ("deleted", &deleted)] {
            list.add(Received {
                path: path.clone(),
                ..entry(id, "me", None, time::now_ms())
            });
        }
        assert_eq!(list.kept(), 2);
        std::fs::remove_file(&deleted).unwrap();
        list.look_again();
        assert_eq!(list.kept(), 1);
        assert_eq!(list.gone(), HashSet::from([deleted]));
        assert_eq!(list.finished("deleted", "me"), Some(100));
    }

    #[test]
    fn reads_the_entries_from_before_any_file_was_taken() {
        let dir = tempfile::tempdir().unwrap();
        let json = format!(
            r#"[{{"id":"u1","owner":"s","device":"iPhone","name":"a.jpg","path":"/p/a.jpg","size":5,"kind":"video","receivedMs":{},"duplicate":false,"batch":null}}]"#,
            time::now_ms()
        );
        std::fs::write(dir.path().join("received.json"), json).unwrap();
        let list = ReceivedList::open(dir.path()).unwrap();
        let entry = list.get("u1").unwrap();
        assert_eq!((entry.kind, entry.place), (FileKind::Video, ReceivedPlace::Library));
    }
}
