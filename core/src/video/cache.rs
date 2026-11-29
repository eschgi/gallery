//! The copies of videos converted for the WebView, in `videos\` in the data folder: one MP4 file for each version of
//! an item (`<item>-<stamp>.mp4`), up to a limit, beyond which the copies played longest ago go. A copy on its way is a
//! file of its own (`.partial.mp4`), put in place once it is whole.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use crate::model::VideoCacheInfo;

/// The most the copies take: about two hours of 4K video at the rate Gallery converts it, or twenty of 1080p.
pub(crate) const LIMIT_BYTES: u64 = 10 * 1024 * 1024 * 1024;

const PARTIAL: &str = ".partial.mp4";

pub(crate) struct VideoCache {
    dir: PathBuf,
    limit: u64,
}

impl VideoCache {
    pub(crate) fn new(data_dir: &Path) -> VideoCache {
        VideoCache::with_limit(data_dir, LIMIT_BYTES)
    }

    pub(crate) fn with_limit(data_dir: &Path, limit: u64) -> VideoCache {
        VideoCache {
            dir: data_dir.join("videos"),
            limit,
        }
    }

    pub(crate) fn dir(&self) -> &Path {
        &self.dir
    }

    fn copy_path(&self, item_id: i64, stamp: i64) -> PathBuf {
        self.dir.join(format!("{item_id}-{stamp}.mp4"))
    }

    /// Where a conversion writes its copy until it is whole; each conversion its own, so that one stopped and one
    /// started again never write into the same file.
    pub(crate) fn partial_path(&self, item_id: i64, stamp: i64, conversion: u64) -> io::Result<PathBuf> {
        fs::create_dir_all(&self.dir)?;
        Ok(self.dir.join(format!("{item_id}-{stamp}-{conversion}{PARTIAL}")))
    }

    /// The copy made of this version of the item, marked as played now.
    pub(crate) fn ready(&self, item_id: i64, stamp: i64) -> Option<PathBuf> {
        let path = self.copy_path(item_id, stamp);
        let file = File::options().write(true).open(&path).ok()?;
        let _ = file.set_modified(SystemTime::now());
        Some(path)
    }

    /// Puts a whole copy in place, and removes the item's copies of its earlier versions and, beyond the limit, the
    /// copies played longest ago.
    pub(crate) fn keep(&self, partial: &Path, item_id: i64, stamp: i64) -> io::Result<PathBuf> {
        let path = self.copy_path(item_id, stamp);
        fs::rename(partial, &path)?;
        let earlier = format!("{item_id}-");
        let mut copies = self.copies();
        copies.retain(|copy| {
            let name = file_name(&copy.path);
            if copy.path != path && name.starts_with(&earlier) && !name.ends_with(PARTIAL) {
                let _ = fs::remove_file(&copy.path);
                false
            } else {
                true
            }
        });
        let mut total: u64 = copies.iter().map(|copy| copy.bytes).sum();
        copies.sort_by_key(|copy| copy.modified);
        for copy in &copies {
            if total <= self.limit {
                break;
            }
            if copy.path != path && fs::remove_file(&copy.path).is_ok() {
                total -= copy.bytes;
            }
        }
        Ok(path)
    }

    pub(crate) fn info(&self) -> VideoCacheInfo {
        let copies = self.copies();
        VideoCacheInfo {
            bytes: copies.iter().map(|copy| copy.bytes).sum(),
            videos: u32::try_from(copies.len()).unwrap_or(u32::MAX),
            limit_bytes: self.limit,
        }
    }

    /// Removes every copy. One playing just now goes once the WebView lets it go.
    pub(crate) fn clear(&self) -> io::Result<()> {
        for copy in self.copies() {
            fs::remove_file(&copy.path)?;
        }
        Ok(())
    }

    /// Removes what conversions cut off by the end of the program left.
    pub(crate) fn remove_partials(&self) {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return;
        };
        for entry in entries.flatten() {
            if file_name(&entry.path()).ends_with(PARTIAL) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    /// The whole copies.
    fn copies(&self) -> Vec<Copy> {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter_map(|entry| {
                let path = entry.path();
                let name = file_name(&path);
                if !name.ends_with(".mp4") || name.ends_with(PARTIAL) {
                    return None;
                }
                let metadata = entry.metadata().ok()?;
                Some(Copy {
                    bytes: metadata.len(),
                    modified: metadata.modified().unwrap_or(SystemTime::UNIX_EPOCH),
                    path,
                })
            })
            .collect()
    }
}

struct Copy {
    path: PathBuf,
    bytes: u64,
    modified: SystemTime,
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    fn write(cache: &VideoCache, item_id: i64, stamp: i64, bytes: usize, conversion: u64) -> PathBuf {
        let partial = cache.partial_path(item_id, stamp, conversion).unwrap();
        fs::write(&partial, vec![0; bytes]).unwrap();
        partial
    }

    fn age(path: &Path, seconds: u64) {
        let file = File::options().write(true).open(path).unwrap();
        file.set_modified(SystemTime::now() - Duration::from_secs(seconds))
            .unwrap();
    }

    #[test]
    fn keeps_a_copy_for_each_version_and_finds_it_again() {
        let dir = tempfile::tempdir().unwrap();
        let cache = VideoCache::with_limit(dir.path(), 1000);
        assert_eq!(cache.ready(7, 1), None);
        let partial = write(&cache, 7, 1, 100, 1);
        // A copy on its way is not counted.
        assert_eq!(cache.info().videos, 0);
        let kept = cache.keep(&partial, 7, 1).unwrap();
        assert!(!partial.exists());
        assert_eq!(cache.ready(7, 1).as_deref(), Some(kept.as_path()));
        assert_eq!(cache.ready(7, 2), None);
        // The file changed: its new version's copy replaces the old one.
        let partial = write(&cache, 7, 2, 120, 2);
        let newer = cache.keep(&partial, 7, 2).unwrap();
        assert!(!kept.exists() && newer.exists());
        // An item whose id begins alike keeps its own.
        let partial = write(&cache, 70, 1, 10, 3);
        cache.keep(&partial, 70, 1).unwrap();
        assert_eq!(
            cache.info(),
            VideoCacheInfo {
                bytes: 130,
                videos: 2,
                limit_bytes: 1000
            }
        );
    }

    #[test]
    fn beyond_the_limit_the_copies_played_longest_ago_go() {
        let dir = tempfile::tempdir().unwrap();
        let cache = VideoCache::with_limit(dir.path(), 250);
        for item in 1..=3 {
            let partial = write(&cache, item, 1, 100, item as u64);
            let kept = cache.keep(&partial, item, 1).unwrap();
            age(&kept, 1000 - item as u64 * 100);
        }
        // Three of 100 bytes over a limit of 250: the oldest, item 1, went when item 3 came.
        assert_eq!(cache.info().videos, 2);
        assert_eq!(cache.ready(1, 1), None);
        // Played again, item 2 is the newest; item 3 goes when item 4 comes.
        assert!(cache.ready(2, 1).is_some());
        let partial = write(&cache, 4, 1, 100, 4);
        cache.keep(&partial, 4, 1).unwrap();
        assert!(cache.ready(2, 1).is_some());
        assert_eq!(cache.ready(3, 1), None);
        assert!(cache.ready(4, 1).is_some());
        // A copy larger than the limit is kept all the same, alone.
        let partial = write(&cache, 5, 1, 400, 5);
        cache.keep(&partial, 5, 1).unwrap();
        assert_eq!(cache.info().videos, 1);
        assert!(cache.ready(5, 1).is_some());
    }

    #[test]
    fn clears_and_removes_what_was_cut_off() {
        let dir = tempfile::tempdir().unwrap();
        let cache = VideoCache::with_limit(dir.path(), 1000);
        let partial = write(&cache, 1, 1, 10, 1);
        cache.keep(&partial, 1, 1).unwrap();
        let cut_off = write(&cache, 2, 1, 10, 2);
        cache.remove_partials();
        assert!(!cut_off.exists());
        cache.clear().unwrap();
        assert_eq!(cache.info().videos, 0);
        // Without a folder yet, nothing to tell or clear.
        let empty = VideoCache::with_limit(&dir.path().join("none"), 1000);
        assert_eq!(empty.info().bytes, 0);
        empty.clear().unwrap();
    }
}
