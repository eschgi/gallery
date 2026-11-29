//! The search: albums, items and the files of the files folder, by words and filters (`docs/architecture.md`,
//! *Search*). Words are compared with their case and accents folded (`names::fold`), each of them anywhere in what
//! is searched; the items' part runs in the timeline's query (`timeline.rs`), so that a search's page of results is a
//! timeline like any other.

use std::collections::HashMap;

use rusqlite::Connection;

use crate::error::Result;
use crate::files;
use crate::model::{AlbumList, AlbumSummary, CameraCount, ExtensionCount, FileEntry, MonthCount, SearchFilter};
use crate::names::fold;
use crate::timeline::SHOWN;

/// The words of a search, folded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Words(Vec<String>);

impl Words {
    pub(crate) fn new(text: &str) -> Words {
        Words(
            text.split_whitespace()
                .map(fold)
                .filter(|word| !word.is_empty())
                .collect(),
        )
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Whether every word is in the folded text.
    pub(crate) fn all_in(&self, folded: &str) -> bool {
        self.0.iter().all(|word| folded.contains(word.as_str()))
    }
}

/// Whether a filter looks for anything: words, days, a camera or an extension.
pub(crate) fn is_empty(filter: &SearchFilter) -> bool {
    Words::new(&filter.text).is_empty()
        && filter.from_day.is_none()
        && filter.to_day.is_none()
        && filter.camera.is_none()
        && filter.extension.is_none()
}

/// The albums whose names hold every word: one's own first, then those from folders, unless hidden. A filter of days,
/// a camera or an extension is for items and files, and finds no album.
pub(crate) fn albums(list: AlbumList, filter: &SearchFilter) -> Vec<AlbumSummary> {
    let words = Words::new(&filter.text);
    if words.is_empty()
        || filter.from_day.is_some()
        || filter.to_day.is_some()
        || filter.camera.is_some()
        || filter.extension.is_some()
    {
        return Vec::new();
    }
    list.own
        .into_iter()
        .chain(list.folders.into_iter().filter(|album| !album.hidden))
        .filter(|album| words.all_in(&fold(&album.name)))
        .collect()
}

/// The files whose names hold every word, added on the days and with the extension asked. No file has a camera.
pub(crate) fn files(listed: Vec<FileEntry>, filter: &SearchFilter) -> Vec<FileEntry> {
    let words = Words::new(&filter.text);
    if filter.camera.is_some() {
        return Vec::new();
    }
    listed
        .into_iter()
        .filter(|file| words.all_in(&fold(&file.name)))
        .filter(|file| {
            filter
                .extension
                .as_ref()
                .is_none_or(|extension| files::extension(&file.name) == extension.to_lowercase())
        })
        .filter(|file| filter.from_day.as_ref().is_none_or(|from| file.added_day >= *from))
        .filter(|file| filter.to_day.as_ref().is_none_or(|to| file.added_day <= *to))
        .collect()
}

/// The names of the albums of one's own each item is in, folded, for the words to be found in.
pub(crate) fn album_names(connection: &Connection) -> Result<HashMap<i64, String>> {
    let mut statement =
        connection.prepare_cached("select ai.item_id, a.name from album_item ai join album a on a.id = ai.album_id")?;
    let mut names: HashMap<i64, String> = HashMap::new();
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let (id, name): (i64, String) = (row.get(0)?, row.get(1)?);
        let folded = names.entry(id).or_default();
        folded.push('\n');
        folded.push_str(&fold(&name));
    }
    Ok(names)
}

/// What the items hold, for the search's suggestions: how many photos and videos, the months they were taken in, the
/// cameras and the extensions.
pub(crate) struct ItemOverview {
    pub photos: u32,
    pub videos: u32,
    pub months: Vec<MonthCount>,
    pub cameras: Vec<CameraCount>,
    pub extensions: HashMap<String, u32>,
}

/// The cameras the overview lists at most.
const CAMERAS_LISTED: usize = 50;

pub(crate) fn item_overview(connection: &Connection) -> Result<ItemOverview> {
    let (mut photos, mut videos) = (0u32, 0u32);
    let mut statement = connection.prepare(&format!(
        "select i.kind, count(*) from item i where {SHOWN} group by i.kind"
    ))?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let (kind, count): (u8, u32) = (row.get(0)?, row.get(1)?);
        if kind == 1 {
            videos = count;
        } else {
            photos = count;
        }
    }
    let mut statement = connection.prepare(&format!(
        "select substr(i.taken_day, 1, 7) as month, count(*) from item i where {SHOWN}
         group by month order by month desc"
    ))?;
    let months = statement
        .query_map([], |row| {
            Ok(MonthCount {
                month: row.get(0)?,
                count: row.get(1)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut statement = connection.prepare(&format!(
        "select {CAMERA} as camera, max(i.camera_make), count(*) as count from item i
         where {SHOWN} and camera is not null group by camera order by count desc, camera limit {CAMERAS_LISTED}"
    ))?;
    let cameras = statement
        .query_map([], |row| {
            Ok(CameraCount {
                camera: row.get(0)?,
                make: row.get(1)?,
                count: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut extensions: HashMap<String, u32> = HashMap::new();
    let mut statement = connection.prepare(&format!("select i.file_name from item i where {SHOWN}"))?;
    let mut rows = statement.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(0)?;
        let extension = files::extension(&name);
        if !extension.is_empty() {
            *extensions.entry(extension).or_default() += 1;
        }
    }
    Ok(ItemOverview {
        photos,
        videos,
        months,
        cameras,
        extensions,
    })
}

/// An item's camera as the search names it: its model, else its make.
pub(crate) const CAMERA: &str = "coalesce(nullif(i.camera_model, ''), nullif(i.camera_make, ''))";

/// The extensions of the items and of the files, the most used first.
pub(crate) fn extensions(items: HashMap<String, u32>, listed: &[FileEntry]) -> Vec<ExtensionCount> {
    let mut counts: HashMap<String, (u32, u32)> = items.into_iter().map(|(key, count)| (key, (count, 0))).collect();
    for file in listed {
        let extension = files::extension(&file.name);
        if !extension.is_empty() {
            counts.entry(extension).or_default().1 += 1;
        }
    }
    let mut extensions: Vec<ExtensionCount> = counts
        .into_iter()
        .map(|(extension, (items, files))| ExtensionCount {
            extension,
            items,
            files,
        })
        .collect();
    extensions.sort_by(|a, b| {
        (b.items + b.files)
            .cmp(&(a.items + a.files))
            .then_with(|| a.extension.cmp(&b.extension))
    });
    extensions
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{AlbumRef, FileKind};

    fn album(id: i64, name: &str, own: bool, hidden: bool) -> AlbumSummary {
        AlbumSummary {
            album: if own {
                AlbumRef::Own { id }
            } else {
                AlbumRef::Folder { id }
            },
            name: name.into(),
            item_count: 1,
            first_day: None,
            last_day: None,
            cover_item_id: None,
            cover_stamp: None,
            path: None,
            parent_path: None,
            changed_at: None,
            hidden,
        }
    }

    fn file(name: &str, day: &str) -> FileEntry {
        FileEntry {
            name: name.into(),
            size_bytes: 1,
            kind: files::file_kind(name),
            added_at: format!("{day}T10:00:00Z"),
            added_day: day.into(),
            modified_at: format!("{day}T10:00:00Z"),
            stamp: 1,
            device: None,
        }
    }

    fn text(text: &str) -> SearchFilter {
        SearchFilter {
            text: text.into(),
            ..SearchFilter::default()
        }
    }

    #[test]
    fn every_word_is_found_ignoring_case_and_accents() {
        let words = Words::new("  Über  ALPS ");
        assert!(words.all_in(&fold("2026/Alps weekend/über den Pass.jpg")));
        assert!(!words.all_in(&fold("2026/Alps weekend/IMG_1.jpg")));
        assert!(Words::new(" ").is_empty());
    }

    #[test]
    fn finds_albums_by_their_names_not_by_filters() {
        let list = AlbumList {
            own: vec![album(1, "Alps weekend", true, false), album(2, "Sea", true, false)],
            folders: vec![album(3, "Alps", false, false), album(4, "Alps hidden", false, true)],
        };
        let found: Vec<String> = albums(list.clone(), &text("alps"))
            .into_iter()
            .map(|album| album.name)
            .collect();
        assert_eq!(found, ["Alps weekend", "Alps"]);
        let with_a_month = SearchFilter {
            from_day: Some("2026-11-01".into()),
            ..text("alps")
        };
        assert!(albums(list, &with_a_month).is_empty());
    }

    #[test]
    fn finds_files_by_name_extension_and_day() {
        let listed = vec![
            file("Boarding pass.pdf", "2026-11-29"),
            file("Alps hut tour.gpx", "2026-11-14"),
            file("Scan_0012.PDF", "2026-11-02"),
        ];
        let names = |found: Vec<FileEntry>| found.into_iter().map(|file| file.name).collect::<Vec<_>>();
        assert_eq!(
            names(files(listed.clone(), &text("pdf"))),
            ["Boarding pass.pdf", "Scan_0012.PDF"]
        );
        let pdfs = SearchFilter {
            extension: Some("pdf".into()),
            from_day: Some("2026-11-10".into()),
            ..SearchFilter::default()
        };
        assert_eq!(names(files(listed.clone(), &pdfs)), ["Boarding pass.pdf"]);
        let camera = SearchFilter {
            camera: Some("iPhone 15 Pro".into()),
            ..SearchFilter::default()
        };
        assert!(files(listed.clone(), &camera).is_empty());
        assert_eq!(files(listed, &text("alps"))[0].kind, FileKind::Other);
    }

    #[test]
    fn counts_the_extensions_of_items_and_files_together() {
        let counted = extensions(
            HashMap::from([("heic".to_string(), 3), ("jpg".to_string(), 1)]),
            &[
                file("a.pdf", "2026-11-01"),
                file("b.pdf", "2026-11-01"),
                file("c.jpg", "2026-11-01"),
            ],
        );
        let listed: Vec<(&str, u32, u32)> = counted
            .iter()
            .map(|count| (count.extension.as_str(), count.items, count.files))
            .collect();
        assert_eq!(listed, [("heic", 3, 0), ("jpg", 1, 1), ("pdf", 0, 2)]);
    }
}
