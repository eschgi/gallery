//! The timeline: every item shown, or an album's, sorted and grouped into days in one query. Sorted by the date taken,
//! the days are those of the wall clock where each item was taken; by the date modified or added, the PC's days; by
//! name or size, one group.
//!
//! An item is shown once it is read (`read_state != 0`), or when it is kept online only and cannot be read.

use rusqlite::{Connection, params_from_iter, types::Value};

use crate::error::Result;
use crate::model::{AlbumRef, ShowFilter, SortField, SortOrder, Timeline, TimelineEntry, TimelineGroup, TimelineQuery};
use crate::time::{self, LocalClock};

/// What the timeline shows: what is read, and what is kept online only.
pub(crate) const SHOWN: &str = "(i.read_state != 0 or i.offline = 1)";

/// The aspect ratio until the metadata or the thumbnail tells: 4:3 for a photo, 16:9 for a video.
const PHOTO_ASPECT: u32 = 1333;
const VIDEO_ASPECT: u32 = 1778;

pub(crate) fn timeline(connection: &Connection, query: &TimelineQuery) -> Result<Timeline> {
    let mut sql = String::from(
        "select i.id, i.aspect_milli, i.kind, i.duration_ms, i.taken_local_ms, i.modified_at, i.added_at, i.stamp
         from item i",
    );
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
