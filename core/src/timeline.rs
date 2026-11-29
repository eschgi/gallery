//! The timeline: every item shown, or an album's, sorted and grouped into days in one query. Sorted by the date taken,
//! the days are those of the wall clock where each item was taken; by the date modified or added, the PC's days; by
//! name or size, one group.
//!
//! An item is shown once it is read (`read_state != 0`), or when it is kept online only and cannot be read. A search
//! narrows it to the items it finds (`search.rs`): its filters in the query, its words in each row's names.

use rusqlite::{Connection, params_from_iter, types::Value};

use crate::error::Result;
use crate::model::{AlbumRef, ShowFilter, SortField, SortOrder, Timeline, TimelineEntry, TimelineGroup, TimelineQuery};
use crate::names::fold;
use crate::search::{self, Words};
use crate::time::{self, LocalClock};

/// What the timeline shows: what is read, and what is kept online only.
pub(crate) const SHOWN: &str = "(i.read_state != 0 or i.offline = 1)";

/// The aspect ratio until the metadata or the thumbnail tells: 4:3 for a photo, 16:9 for a video.
const PHOTO_ASPECT: u32 = 1333;
const VIDEO_ASPECT: u32 = 1778;

pub(crate) fn timeline(connection: &Connection, query: &TimelineQuery) -> Result<Timeline> {
    let words = query
        .search
        .as_ref()
        .map(|filter| Words::new(&filter.text))
        .filter(|words| !words.is_empty());
    let mut sql = String::from(
        "select i.id, i.aspect_milli, i.kind, i.duration_ms, i.taken_local_ms, i.modified_at, i.added_at, i.stamp",
    );
    if words.is_some() {
        sql.push_str(", i.relative_path, i.camera_make, i.camera_model");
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
    match query.show {
        ShowFilter::All => {}
        ShowFilter::Photos => conditions.push("i.kind = 0".into()),
        ShowFilter::Videos => conditions.push("i.kind = 1".into()),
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
    let column = match query.sort {
        SortField::Taken => "i.taken_local_ms",
        SortField::Modified => "i.modified_at",
        SortField::Added => "i.added_at",
        SortField::Name => "i.name_key",
        SortField::Size => "i.size_bytes",
    };
    let direction = match query.order {
        SortOrder::Desc => "desc",
        SortOrder::Asc => "asc",
    };
    sql.push_str(&format!(" order by {column} {direction}, i.id {direction}"));

    let grouped = matches!(query.sort, SortField::Taken | SortField::Modified | SortField::Added);
    let mut clock = LocalClock::new();
    let mut groups: Vec<TimelineGroup> = Vec::new();
    let mut current_day: Option<i64> = None;
    let mut total = 0u32;
    let mut statement = connection.prepare(&sql)?;
    let mut rows = statement.query(params_from_iter(parameters))?;
    while let Some(row) = rows.next()? {
        let id: i64 = row.get(0)?;
        if let Some(words) = &words {
            let relative_path: String = row.get(8)?;
            let make: Option<String> = row.get(9)?;
            let model: Option<String> = row.get(10)?;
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
        let aspect = aspect.unwrap_or(if kind == 1 { VIDEO_ASPECT } else { PHOTO_ASPECT });
        let entry: TimelineEntry = (
            id,
            aspect,
            kind,
            if kind == 1 { duration_ms.unwrap_or(0) } else { 0 },
            time::minute_of_day(wall_clock_ms),
            stamp,
        );
        total += 1;
        if grouped {
            let day = time::day_number(wall_clock_ms);
            if current_day != Some(day) {
                current_day = Some(day);
                groups.push(TimelineGroup {
                    day: Some(time::day_text(day)),
                    items: Vec::new(),
                });
            }
        } else if groups.is_empty() {
            groups.push(TimelineGroup {
                day: None,
                items: Vec::new(),
            });
        }
        if let Some(group) = groups.last_mut() {
            group.items.push(entry);
        }
    }
    Ok(Timeline { total, grouped, groups })
}
