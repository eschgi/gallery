//! gallery-core: Gallery's library without a UI.
//!
//! The library keeps the folders the user chose, the items found in them and all their subfolders, the albums and the
//! thumbnails, in two SQLite databases in its data folder (`docs/architecture.md`). It reads files and never writes
//! them: only [`Library::copy_items`] and [`Library::move_to_recycle_bin`] touch the disk, when the user asks.
//!
//! [`Library`] is the whole API the app uses. It is cheap to clone, and every method may be called from any thread.

pub mod error;
pub mod model;
pub mod platform;

use std::path::{Path, PathBuf};
use std::sync::Arc;

pub use error::{Error, ErrorCode, Result};
pub use model::*;

/// Receives what the library tells: its status while it indexes, and what changed. Called from the library's threads.
pub type EventSink = Arc<dyn Fn(LibraryEvent) + Send + Sync>;

/// Which thumbnail: the timeline's, or the viewer's preview of what the WebView cannot show itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ThumbnailSize {
    /// The short edge 360 px.
    Grid,
    /// The long edge 2560 px.
    Preview,
}

/// A thumbnail's bytes and their media type.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Thumbnail {
    pub bytes: Vec<u8>,
    pub mime_type: &'static str,
}

/// The library, kept in a data folder.
#[derive(Clone)]
pub struct Library {
    inner: Arc<Inner>,
}

struct Inner {}

impl Library {
    /// Opens the library in `data_dir`, creating `library.sqlite` and `thumbnails.sqlite` the first time and bringing
    /// their schema up to date. Nothing runs in the background until [`Library::start`].
    pub fn open(data_dir: &Path, events: EventSink) -> Result<Library> {
        let _ = (data_dir, events);
        let _ = Inner {};
        todo!()
    }

    /// The folder the library keeps its databases in.
    pub fn data_dir(&self) -> &Path {
        let _ = &self.inner;
        todo!()
    }

    /// Starts the background work: scans every library folder and all its subfolders, reads what is new or changed,
    /// removes what is gone, then makes the missing thumbnails, the newest first; and watches the folders while the
    /// setting is on. Reports its progress through the event sink.
    pub fn start(&self) {
        todo!()
    }

    /// Stops the background work, at exit.
    pub fn stop(&self) {
        todo!()
    }

    /// What the indexer is doing now.
    pub fn status(&self) -> IndexStatus {
        todo!()
    }

    /// Pauses or resumes the indexer at the user's request.
    pub fn set_paused(&self, paused: bool) -> IndexStatus {
        let _ = paused;
        todo!()
    }

    pub fn settings(&self) -> Result<Settings> {
        todo!()
    }

    /// Applies a change to the settings and returns them all. Turning watching on or off takes effect at once.
    pub fn update_settings(&self, patch: SettingsPatch) -> Result<Settings> {
        let _ = patch;
        todo!()
    }

    pub fn library_folders(&self) -> Result<Vec<LibraryFolderInfo>> {
        todo!()
    }

    /// Adds folders to the library and scans them. A folder already in the library, or inside one, adds nothing; a
    /// folder that contains library folders takes their place.
    pub fn add_library_folders(&self, paths: &[PathBuf]) -> Result<Vec<LibraryFolderInfo>> {
        let _ = paths;
        todo!()
    }

    /// Removes a folder from the library with its items, their thumbnails and their places in albums. No file is
    /// touched.
    pub fn remove_library_folder(&self, id: i64) -> Result<()> {
        let _ = id;
        todo!()
    }

    /// Scans one library folder again, or all of them.
    pub fn rescan(&self, library_folder_id: Option<i64>) -> Result<()> {
        let _ = library_folder_id;
        todo!()
    }

    /// Counts the photo and video files in a folder and all its subfolders, and the folders, for the first start.
    pub fn count_folder(path: &Path) -> Result<FolderCount> {
        let _ = path;
        todo!()
    }

    /// The timeline, or an album's items, sorted and grouped as asked.
    pub fn timeline(&self, query: &TimelineQuery) -> Result<Timeline> {
        let _ = query;
        todo!()
    }

    pub fn item_details(&self, id: i64) -> Result<ItemDetails> {
        let _ = id;
        todo!()
    }

    /// The item's file, for *Show in Explorer* and *Open in the default app*.
    pub fn item_path(&self, id: i64) -> Result<PathBuf> {
        let _ = id;
        todo!()
    }

    /// The albums of one's own and those from folders (none while the setting is off).
    pub fn albums(&self) -> Result<AlbumList> {
        todo!()
    }

    pub fn create_album(&self, name: &str, item_ids: &[i64]) -> Result<AlbumSummary> {
        let _ = (name, item_ids);
        todo!()
    }

    /// Adds items to an album of one's own; items already in it stay once.
    pub fn add_to_album(&self, album_id: i64, item_ids: &[i64]) -> Result<AlbumSummary> {
        let _ = (album_id, item_ids);
        todo!()
    }

    pub fn remove_from_album(&self, album_id: i64, item_ids: &[i64]) -> Result<()> {
        let _ = (album_id, item_ids);
        todo!()
    }

    pub fn rename_album(&self, album_id: i64, name: &str) -> Result<AlbumSummary> {
        let _ = (album_id, name);
        todo!()
    }

    /// Deletes an album of one's own. Its items and their files stay.
    pub fn delete_album(&self, album_id: i64) -> Result<()> {
        let _ = album_id;
        todo!()
    }

    /// Hides an album from a folder, or shows it again.
    pub fn set_folder_album_hidden(&self, folder_id: i64, hidden: bool) -> Result<()> {
        let _ = (folder_id, hidden);
        todo!()
    }

    /// Copies items' files into a folder. A name already there gets ` (2)`, ` (3)` before its extension; nothing is
    /// overwritten.
    pub fn copy_items(&self, item_ids: &[i64], destination: &Path) -> Result<CopyReport> {
        let _ = (item_ids, destination);
        todo!()
    }

    /// Moves items' files to the Recycle Bin (the trash elsewhere) and takes them out of the library. Returns how many
    /// were moved.
    pub fn move_to_recycle_bin(&self, item_ids: &[i64]) -> Result<u32> {
        let _ = item_ids;
        todo!()
    }

    /// An item's thumbnail, made now when it is missing. `None` when no decoder can read the file.
    pub fn thumbnail(&self, id: i64, size: ThumbnailSize) -> Result<Option<Thumbnail>> {
        let _ = (id, size);
        todo!()
    }

    pub fn thumbnail_cache(&self) -> Result<CacheInfo> {
        todo!()
    }

    /// Deletes every thumbnail; the indexer makes them again.
    pub fn clear_thumbnails(&self) -> Result<()> {
        todo!()
    }
}
