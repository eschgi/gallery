//! The timeline: every item shown, or an album's, sorted and grouped into days in one query, and with them, when what is
//! shown takes them, the other files of the library. Sorted by the date taken, the days are those of the wall clock
//! where each item was taken, and a file that is no photo or video goes by its date modified; by the date modified or
//! added, the PC's days; by name or size, one group.
//!
//! An item is shown once it is read (`read_state != 0`), or when it is kept online only and cannot be read. A search
//! narrows it to the items it finds (`search.rs`): its filters in the query, its words in each row's names. An album
//! and a search show items alone; a folder (the page *Folders*) what is in that folder itself.

use std::cmp::Ordering;

use rusqlite::{Connection, params_from_iter, types::Value};

use crate::error::Result;
use crate::files;
use crate::model::{
    AlbumRef, FileKind, ItemFacts, ItemKind, KindCounts, ShowFilter, SortField, SortOrder, Timeline, TimelineEntry,
    TimelineFile, TimelineGroup, TimelineQuery,
};
use crate::names::fold;
use crate::search::{self, Words};
use crate::time::{self, LocalClock};

/// What the timeline shows: what is read, and what is kept online only.
pub(crate) const SHOWN: &str = "(i.read_state != 0 or i.offline = 1)";

/// The aspect ratio until the metadata or the thumbnail tells: 4:3 for a photo, 16:9 for a video.
const PHOTO_ASPECT: u32 = 1333;
const VIDEO_ASPECT: u32 = 1778;

/// What an item or a file is sorted by, beside its id.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Key {
    Number(i64),
    Name(Vec<u8>),
}

/// An item, and its name and size where it shares one grid with files.
type ItemValue = (TimelineEntry, Option<ItemFacts>);

/// An item or a file in its place, with the wall clock its day is told by.
struct Sorted<T> {
    key: Key,
    id: i64,
    wall_clock_ms: i64,
    value: T,
}

pub(crate) fn timeline(connection: &Connection, query: &TimelineQuery) -> Result<Timeline> {
    let mut clock = LocalClock::new();
    let files = if query.show.shows_files() && query.album.is_none() && query.search.is_none() {
        files(connection, query, &mut clock)?
    } else {
        Vec::new()
    };
    let items = match query.show.items() {
        // The sort's own key is needed only to place items among files.
        Some(kind) => items(connection, query, kind, !files.is_empty(), &mut clock)?,
        None => Vec::new(),
    };
    let mut timeline = group(query, items, files);
    if query.album.is_none() && query.search.is_none() {
        timeline.counts = counts(connection, query.folder)?;
    }
    Ok(timeline)
}

/// How many of each kind the whole library holds, or a folder itself.
fn counts(connection: &Connection, folder: Option<i64>) -> Result<KindCounts> {
    let mut counts = KindCounts::default();
    let (items, files) = match folder {
        Some(_) => (
            format!("select i.kind, count(*) from item i where {SHOWN} and i.folder_id = ?1 group by i.kind"),
            "select kind, count(*) from file where folder_id = ?1 group by kind",
        ),
        None => (
            format!("select i.kind, count(*) from item i where {SHOWN} and ?1 is null group by i.kind"),
            "select kind, count(*) from file where ?1 is null group by kind",
        ),
    };
    let mut statement = connection.prepare_cached(&items)?;
    let mut rows = statement.query([folder])?;
    while let Some(row) = rows.next()? {
        let (kind, count): (u8, u32) = (row.get(0)?, row.get(1)?);
        if kind == 1 {
            counts.videos += count;
        } else {
            counts.photos += count;
        }
    }
    let mut statement = connection.prepare_cached(files)?;
    let mut rows = statement.query([folder])?;
    while let Some(row) = rows.next()? {
        let (kind, count): (String, u32) = (row.get(0)?, row.get(1)?);
        let kind: FileKind = files::kind_from_code(&kind);
        if ShowFilter::Documents.shows_file(kind) {
            counts.documents += count;
        } else if ShowFilter::Audio.shows_file(kind) {
            counts.audio += count;
        } else if ShowFilter::Archives.shows_file(kind) {
            counts.archives += count;
        } else {
            counts.other += count;
        }
    }
    Ok(counts)
}

/// The column a sort orders by.
fn sort_column(sort: SortField, table: &str) -> String {
    let column = match sort {
        SortField::Taken if table == "f" => "modified_at",
        SortField::Taken => "taken_local_ms",
        SortField::Modified => "modified_at",
        SortField::Added => "added_at",
        SortField::Name => "name_key",
        SortField::Size => "size_bytes",
    };
    format!("{table}.{column}")
}

fn items(
    connection: &Connection,
    query: &TimelineQuery,
    kind: Option<ItemKind>,
    keyed: bool,
    clock: &mut LocalClock,
) -> Result<Vec<Sorted<ItemValue>>> {
    let words = query
        .search
        .as_ref()
        .map(|filter| Words::new(&filter.text))
        .filter(|words| !words.is_empty());
    let column = sort_column(query.sort, "i");
    let mut sql = format!(
        "select i.id, i.aspect_milli, i.kind, i.duration_ms, i.taken_local_ms, i.modified_at, i.added_at, i.stamp, \
         {column}"
    );
    if words.is_some() {
        sql.push_str(", i.relative_path, i.camera_make, i.camera_model");
    }
    // By name or size among files, one grid names every tile.
    let facts = keyed && matches!(query.sort, SortField::Name | SortField::Size);
    let facts_at = if words.is_some() { 12 } else { 9 };
    if facts {
        sql.push_str(", i.file_name, i.size_bytes");
    }
    sql.push_str(" from item i");
    let mut parameters: Vec<Value> = Vec::new();
    let mut conditions = vec![SHOWN.to_string()];
    match query.album {
        Some(AlbumRef::Own { id }) => {
            sql.push_str(" join album_item a on a.item_id = i.id and a.album_id = ?");
            parameters.push(Value::Integer(id));
        }
        Some(AlbumRef::Folder { id }) => {
            conditions.push("i.folder_id = ?".into());
            parameters.push(Value::Integer(id));
        }
        None => {}
    }
    if let Some(folder) = query.folder {
        conditions.push("i.folder_id = ?".into());
        parameters.push(Value::Integer(folder));
    }
    match kind {
        Some(ItemKind::Photo) => conditions.push("i.kind = 0".into()),
        Some(ItemKind::Video) => conditions.push("i.kind = 1".into()),
        None => {}
    }
    if let Some(filter) = &query.search {
        if let Some(from) = &filter.from_day {
            conditions.push("i.taken_day >= ?".into());
            parameters.push(Value::Text(from.clone()));
        }
        if let Some(to) = &filter.to_day {
            conditions.push("i.taken_day <= ?".into());
            parameters.push(Value::Text(to.clone()));
        }
        if let Some(camera) = &filter.camera {
            conditions.push(format!("{} = ?", search::CAMERA));
            parameters.push(Value::Text(camera.clone()));
        }
        if let Some(extension) = &filter.extension {
            // `like` ignores the case of ASCII letters, which extensions are.
            conditions.push("i.file_name like ? escape '\\'".into());
            let escaped = extension.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
            parameters.push(Value::Text(format!("%.{escaped}")));
        }
    }
    let album_names = match words {
        Some(_) => search::album_names(connection)?,
        None => Default::default(),
    };
    sql.push_str(" where ");
    sql.push_str(&conditions.join(" and "));
    let direction = match query.order {
        SortOrder::Desc => "desc",
        SortOrder::Asc => "asc",
    };
    sql.push_str(&format!(" order by {column} {direction}, i.id {direction}"));

    let mut sorted = Vec::new();
    let mut statement = connection.prepare(&sql)?;
    let mut rows = statement.query(params_from_iter(parameters))?;
    while let Some(row) = rows.next()? {
        let id: i64 = row.get(0)?;
        if let Some(words) = &words {
            let relative_path: String = row.get(9)?;
            let make: Option<String> = row.get(10)?;
            let model: Option<String> = row.get(11)?;
            let mut found = fold(&relative_path);
            for camera in [make, model].into_iter().flatten() {
                found.push('\n');
                found.push_str(&fold(&camera));
            }
            if let Some(names) = album_names.get(&id) {
                found.push_str(names);
            }
            if !words.all_in(&found) {
                continue;
            }
        }
        let aspect: Option<u32> = row.get(1)?;
        let kind: u8 = row.get(2)?;
        let duration_ms: Option<u32> = row.get(3)?;
        let taken_local_ms: i64 = row.get(4)?;
        let stamp: i64 = row.get(7)?;
        let wall_clock_ms = match query.sort {
            SortField::Modified => clock.wall_clock_ms(row.get(5)?),
            SortField::Added => clock.wall_clock_ms(row.get(6)?),
            _ => taken_local_ms,
        };
        let key = match (keyed, query.sort) {
            (false, _) => Key::Number(0),
            (true, SortField::Name) => Key::Name(row.get(8)?),
            (true, _) => Key::Number(row.get(8)?),
        };
        let aspect = aspect.unwrap_or(if kind == 1 { VIDEO_ASPECT } else { PHOTO_ASPECT });
        let item_facts = if facts {
            Some((row.get(facts_at)?, row.get(facts_at + 1)?))
        } else {
            None
        };
        sorted.push(Sorted {
            key,
            id,
            wall_clock_ms,
            value: (
                (
                    id,
                    aspect,
                    kind,
                    if kind == 1 { duration_ms.unwrap_or(0) } else { 0 },
                    time::minute_of_day(wall_clock_ms),
                    stamp,
                ),
                item_facts,
            ),
        });
    }
    Ok(sorted)
}

/// The files that are no photo or video, of the kinds shown, in the sort's order.
fn files(connection: &Connection, query: &TimelineQuery, clock: &mut LocalClock) -> Result<Vec<Sorted<TimelineFile>>> {
    let column = sort_column(query.sort, "f");
    let mut sql = format!(
        "select f.id, f.kind, f.file_name, f.size_bytes, f.modified_at, f.added_at, f.stamp, f.folder_id, {column}
         from file f"
    );
    let mut parameters: Vec<Value> = Vec::new();
    if let Some(folder) = query.folder {
        sql.push_str(" where f.folder_id = ?");
        parameters.push(Value::Integer(folder));
    }
    let mut sorted = Vec::new();
    let mut statement = connection.prepare(&sql)?;
    let mut rows = statement.query(params_from_iter(parameters))?;
    while let Some(row) = rows.next()? {
        let kind: String = row.get(1)?;
        let kind = files::kind_from_code(&kind);
        if !query.show.shows_file(kind) {
            continue;
        }
        let id: i64 = row.get(0)?;
        let modified_at: i64 = row.get(4)?;
        let wall_clock_ms = match query.sort {
            SortField::Added => clock.wall_clock_ms(row.get(5)?),
            _ => clock.wall_clock_ms(modified_at),
        };
        let key = match query.sort {
            // Among items, whose date taken is a wall clock.
            SortField::Taken => Key::Number(wall_clock_ms),
            SortField::Name => Key::Name(row.get(8)?),
            _ => Key::Number(row.get(8)?),
        };
        sorted.push(Sorted {
            key,
            id,
            wall_clock_ms,
            value: (
                id,
                kind,
                row.get(2)?,
                row.get(3)?,
                time::minute_of_day(wall_clock_ms),
                row.get(6)?,
                row.get(7)?,
            ),
        });
    }
    let order = query.order;
    sorted.sort_by(|a, b| in_order(order, (&a.key, a.id), (&b.key, b.id)));
    Ok(sorted)
}

fn in_order(order: SortOrder, a: (&Key, i64), b: (&Key, i64)) -> Ordering {
    match order {
        SortOrder::Asc => a.cmp(&b),
        SortOrder::Desc => b.cmp(&a),
    }
}

/// Items and files merged in order and grouped: into days for a date, into one group for name and size, which then
/// tells their whole order.
fn group(query: &TimelineQuery, items: Vec<Sorted<ItemValue>>, files: Vec<Sorted<TimelineFile>>) -> Timeline {
    let grouped = matches!(query.sort, SortField::Taken | SortField::Modified | SortField::Added);
    let total = u32::try_from(items.len()).unwrap_or(u32::MAX);
    let file_total = u32::try_from(files.len()).unwrap_or(u32::MAX);
    let mixed = !items.is_empty() && !files.is_empty();
    let mut groups: Vec<TimelineGroup> = Vec::new();
    let mut current_day: Option<i64> = None;
    let mut items = items.into_iter().peekable();
    let mut files = files.into_iter().peekable();
    loop {
        let item_next = match (items.peek(), files.peek()) {
            (Some(item), Some(file)) => {
                in_order(query.order, (&item.key, item.id), (&file.key, file.id)) != Ordering::Greater
            }
            (Some(_), None) => true,
            (None, Some(_)) => false,
            (None, None) => break,
        };
        let wall_clock_ms = if item_next {
            items.peek().map(|item| item.wall_clock_ms)
        } else {
            files.peek().map(|file| file.wall_clock_ms)
        }
        .unwrap_or_default();
        if grouped {
            let day = time::day_number(wall_clock_ms);
            if current_day != Some(day) {
                current_day = Some(day);
                groups.push(TimelineGroup {
                    day: Some(time::day_text(day)),
                    items: Vec::new(),
                    files: Vec::new(),
                    sequence: None,
                    item_facts: Vec::new(),
                });
            }
        } else if groups.is_empty() {
            groups.push(TimelineGroup {
                day: None,
                items: Vec::new(),
                files: Vec::new(),
                sequence: mixed.then(String::new),
                item_facts: Vec::new(),
            });
        }
        let Some(group) = groups.last_mut() else {
            break;
        };
        if item_next {
            if let Some(Sorted {
                value: (entry, facts), ..
            }) = items.next()
            {
                group.items.push(entry);
                if let Some(sequence) = group.sequence.as_mut() {
                    sequence.push('i');
                    group.item_facts.extend(facts);
                }
            }
        } else if let Some(file) = files.next() {
            group.files.push(file.value);
            if let Some(sequence) = group.sequence.as_mut() {
                sequence.push('f');
            }
        }
    }
    Timeline {
        total,
        files: file_total,
        counts: KindCounts::default(),
        grouped,
        groups,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{FileKind, ShowFilter};

    fn sorted<T>(key: i64, id: i64, value: T) -> Sorted<T> {
        Sorted {
            key: Key::Number(key),
            id,
            wall_clock_ms: key,
            value,
        }
    }

    const DAY: i64 = 86_400_000;

    #[test]
    fn puts_files_among_items_by_the_sort_and_groups_them_into_days() {
        let query = TimelineQuery {
            show: ShowFilter::Everything,
            ..TimelineQuery::default()
        };
        let items = vec![
            sorted(3 * DAY, 1, ((1, 1333, 0, 0, 0, 1), None)),
            sorted(DAY + 5, 2, ((2, 1333, 0, 0, 0, 1), None)),
        ];
        let files = vec![
            sorted(2 * DAY, 7, (7, FileKind::Pdf, "a.pdf".to_string(), 1, 0, 1, 1)),
            sorted(DAY, 8, (8, FileKind::Audio, "b.m4a".to_string(), 1, 0, 1, 1)),
        ];
        let timeline = group(&query, items, files);
        assert_eq!((timeline.total, timeline.files), (2, 2));
        let days: Vec<(Option<String>, usize, usize)> = timeline
            .groups
            .iter()
            .map(|group| (group.day.clone(), group.items.len(), group.files.len()))
            .collect();
        assert_eq!(
            days,
            [
                (Some("1970-01-04".to_string()), 1, 0),
                (Some("1970-01-03".to_string()), 0, 1),
                (Some("1970-01-02".to_string()), 1, 1),
            ]
        );
        assert!(timeline.groups.iter().all(|group| group.sequence.is_none()));
    }

    #[test]
    fn tells_the_whole_order_of_one_group_by_name() {
        let query = TimelineQuery {
            sort: SortField::Name,
            order: SortOrder::Asc,
            show: ShowFilter::Everything,
            ..TimelineQuery::default()
        };
        let name = |name: &str, id: i64| Sorted {
            key: Key::Name(name.as_bytes().to_vec()),
            id,
            wall_clock_ms: 0,
            value: (),
        };
        let items: Vec<Sorted<ItemValue>> = ["b", "d"]
            .iter()
            .enumerate()
            .map(|(index, text)| {
                let named = name(text, index as i64);
                Sorted {
                    key: named.key,
                    id: named.id,
                    wall_clock_ms: 0,
                    value: ((named.id, 1333, 0, 0, 0, 1), Some((format!("{text}.jpg"), 1))),
                }
            })
            .collect();
        let files: Vec<Sorted<TimelineFile>> = ["a", "c", "e"]
            .iter()
            .enumerate()
            .map(|(index, text)| {
                let named = name(text, index as i64 + 10);
                Sorted {
                    key: named.key,
                    id: named.id,
                    wall_clock_ms: 0,
                    value: (named.id, FileKind::Other, text.to_string(), 1, 0, 1, 1),
                }
            })
            .collect();
        let timeline = group(&query, items, files);
        assert_eq!(timeline.groups.len(), 1);
        assert_eq!(timeline.groups[0].day, None);
        assert_eq!(timeline.groups[0].sequence.as_deref(), Some("fifif"));
        assert_eq!(
            timeline.groups[0].item_facts,
            [("b.jpg".to_string(), 1), ("d.jpg".to_string(), 1)]
        );
    }
}
