//! Albums: the user's own (`album`), which list items without moving them, and those from folders, every folder that
//! holds at least one photo or video directly in it (`docs/architecture.md`, *Albums*).

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};

use crate::error::{Error, Result};
use crate::folders;
use crate::model::{AlbumLink, AlbumList, AlbumRef, AlbumSummary};
use crate::time;
use crate::timeline::SHOWN;

pub(crate) fn list(connection: &Connection, folder_albums: bool) -> Result<AlbumList> {
    let mut own = Vec::new();
    {
        let mut statement = connection.prepare_cached("select id from album order by changed_at desc, id desc")?;
        let ids: Vec<i64> = statement
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for id in ids {
            own.push(own_summary(connection, id)?);
        }
    }
    let folders = if folder_albums {
        folder_summaries(connection, None)?
    } else {
        Vec::new()
    };
    Ok(AlbumList { own, folders })
}

/// An album of one's own as its card shows it.
pub(crate) fn own_summary(connection: &Connection, id: i64) -> Result<AlbumSummary> {
    let summary = connection
        .prepare_cached(&format!(
            "select a.name, a.changed_at,
                 (select count(*) from album_item x join item i on i.id = x.item_id where x.album_id = a.id and {SHOWN}),
                 (select min(i.taken_day) from album_item x join item i on i.id = x.item_id
                     where x.album_id = a.id and {SHOWN}),
                 (select max(i.taken_day) from album_item x join item i on i.id = x.item_id
                     where x.album_id = a.id and {SHOWN}),
                 coalesce(a.cover_item_id,
                     (select i.id from album_item x join item i on i.id = x.item_id where x.album_id = a.id and {SHOWN}
                         order by i.taken_local_ms desc, i.id desc limit 1))
             from album a where a.id = ?1"
        ))?
        .query_row([id], |row| {
            let changed_at: i64 = row.get(1)?;
            Ok(AlbumSummary {
                album: AlbumRef::Own { id },
                name: row.get(0)?,
                item_count: row.get(2)?,
                first_day: row.get(3)?,
                last_day: row.get(4)?,
                cover_item_id: row.get(5)?,
                cover_stamp: None,
                path: None,
                parent_path: None,
                changed_at: Some(time::rfc3339(changed_at)),
                hidden: false,
            })
        })
        .optional()?;
    let mut summary = summary.ok_or_else(|| Error::NotFound(format!("album {id}")))?;
    summary.cover_stamp = cover_stamp(connection, summary.cover_item_id)?;
    Ok(summary)
}

fn cover_stamp(connection: &Connection, cover_item_id: Option<i64>) -> Result<Option<i64>> {
    let Some(id) = cover_item_id else {
        return Ok(None);
    };
    let stamp = connection
        .prepare_cached("select stamp from item where id = ?1")?
        .query_row([id], |row| row.get(0))
        .optional()?;
    Ok(stamp)
}

/// The albums from folders, the newest first (by the latest date taken in them); one folder's alone with `only`.
fn folder_summaries(connection: &Connection, only: Option<i64>) -> Result<Vec<AlbumSummary>> {
    let filter = if only.is_some() { "and f.id = ?1" } else { "" };
    let sql = format!(
        "select f.id, f.name, f.relative_path, l.path, f.hidden_as_album, count(i.id), min(i.taken_day),
             max(i.taken_day), max(i.taken_local_ms),
             (select c.id from item c where c.folder_id = f.id and (c.read_state != 0 or c.offline = 1)
                 order by c.taken_local_ms desc, c.id desc limit 1)
         from folder f
             join library_folder l on l.id = f.library_folder_id
             join item i on i.folder_id = f.id and {SHOWN}
         where 1 = 1 {filter}
         group by f.id
         order by max(i.taken_local_ms) desc, f.id desc"
    );
    let mut statement = connection.prepare_cached(&sql)?;
    let map = |row: &rusqlite::Row<'_>| {
        let relative: String = row.get(2)?;
        let root: String = row.get(3)?;
        let path = folders::absolute(Path::new(&root), &relative);
        Ok(AlbumSummary {
            album: AlbumRef::Folder { id: row.get(0)? },
            name: row.get(1)?,
            item_count: row.get(5)?,
            first_day: row.get(6)?,
            last_day: row.get(7)?,
            cover_item_id: row.get(9)?,
            cover_stamp: None,
            parent_path: path.parent().map(|parent| parent.to_string_lossy().into_owned()),
            path: Some(path.to_string_lossy().into_owned()),
            changed_at: None,
            hidden: row.get(4)?,
        })
    };
    let mut summaries: Vec<AlbumSummary> = match only {
        Some(id) => statement.query_map([id], map)?.collect::<rusqlite::Result<_>>()?,
        None => statement.query_map([], map)?.collect::<rusqlite::Result<_>>()?,
    };
    for summary in &mut summaries {
        summary.cover_stamp = cover_stamp(connection, summary.cover_item_id)?;
    }
    Ok(summaries)
}

fn valid_name(name: &str) -> Result<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::Invalid("an album needs a name".into()));
    }
    Ok(name.to_string())
}

pub(crate) fn create(connection: &mut Connection, name: &str, item_ids: &[i64]) -> Result<AlbumSummary> {
    let name = valid_name(name)?;
    let now = time::now_ms();
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    transaction.execute(
        "insert into album (name, created_at, changed_at) values (?1, ?2, ?2)",
        params![name, now],
    )?;
    let id = transaction.last_insert_rowid();
    insert_items(&transaction, id, item_ids, now)?;
    transaction.commit()?;
    own_summary(connection, id)
}

fn insert_items(connection: &Connection, album_id: i64, item_ids: &[i64], now: i64) -> Result<()> {
    let mut statement = connection.prepare_cached(
        "insert or ignore into album_item (album_id, item_id, added_at) select ?1, id, ?3 from item where id = ?2",
    )?;
    for id in item_ids {
        statement.execute(params![album_id, id, now])?;
    }
    Ok(())
}

fn ensure_exists(connection: &Connection, album_id: i64) -> Result<()> {
    let exists = connection
        .prepare_cached("select 1 from album where id = ?1")?
        .query_row([album_id], |_| Ok(()))
        .optional()?
        .is_some();
    if exists {
        Ok(())
    } else {
        Err(Error::NotFound(format!("album {album_id}")))
    }
}

pub(crate) fn add(connection: &mut Connection, album_id: i64, item_ids: &[i64]) -> Result<AlbumSummary> {
    let now = time::now_ms();
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    ensure_exists(&transaction, album_id)?;
    insert_items(&transaction, album_id, item_ids, now)?;
    transaction.execute("update album set changed_at = ?2 where id = ?1", params![album_id, now])?;
    transaction.commit()?;
    own_summary(connection, album_id)
}

pub(crate) fn remove(connection: &mut Connection, album_id: i64, item_ids: &[i64]) -> Result<()> {
    let now = time::now_ms();
    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    ensure_exists(&transaction, album_id)?;
    {
        let mut statement =
            transaction.prepare_cached("delete from album_item where album_id = ?1 and item_id = ?2")?;
        for id in item_ids {
            statement.execute(params![album_id, id])?;
        }
        let mut cover =
            transaction.prepare_cached("update album set cover_item_id = null where id = ?1 and cover_item_id = ?2")?;
        for id in item_ids {
            cover.execute(params![album_id, id])?;
        }
    }
    transaction.execute("update album set changed_at = ?2 where id = ?1", params![album_id, now])?;
    transaction.commit()?;
    Ok(())
}

pub(crate) fn rename(connection: &Connection, album_id: i64, name: &str) -> Result<AlbumSummary> {
    let name = valid_name(name)?;
    let changed = connection.execute(
        "update album set name = ?2, changed_at = ?3 where id = ?1",
        params![album_id, name, time::now_ms()],
    )?;
    if changed == 0 {
        return Err(Error::NotFound(format!("album {album_id}")));
    }
    own_summary(connection, album_id)
}

pub(crate) fn delete(connection: &Connection, album_id: i64) -> Result<()> {
    let changed = connection.execute("delete from album where id = ?1", [album_id])?;
    if changed == 0 {
        return Err(Error::NotFound(format!("album {album_id}")));
    }
    Ok(())
}

pub(crate) fn set_folder_hidden(connection: &Connection, folder_id: i64, hidden: bool) -> Result<()> {
    let changed = connection.execute(
        "update folder set hidden_as_album = ?2 where id = ?1",
        params![folder_id, hidden],
    )?;
    if changed == 0 {
        return Err(Error::NotFound(format!("folder {folder_id}")));
    }
    Ok(())
}

/// The albums an item is in, for its details: the album of its folder first (while albums from folders are on and
/// it is not hidden), then the user's own by name.
pub(crate) fn links(
    connection: &Connection,
    item_id: i64,
    folder_id: i64,
    folder_albums: bool,
) -> Result<Vec<AlbumLink>> {
    let mut links = Vec::new();
    if folder_albums {
        let folder = connection
            .prepare_cached("select name, hidden_as_album from folder where id = ?1")?
            .query_row([folder_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, bool>(1)?))
            })
            .optional()?;
        if let Some((name, false)) = folder {
            links.push(AlbumLink {
                album: AlbumRef::Folder { id: folder_id },
                name,
            });
        }
    }
    let mut statement = connection.prepare_cached(
        "select a.id, a.name from album_item x join album a on a.id = x.album_id where x.item_id = ?1
         order by a.name collate nocase, a.id",
    )?;
    let own = statement.query_map([item_id], |row| {
        Ok(AlbumLink {
            album: AlbumRef::Own { id: row.get(0)? },
            name: row.get(1)?,
        })
    })?;
    for link in own {
        links.push(link?);
    }
    Ok(links)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_is_needed() {
        assert!(matches!(valid_name("   "), Err(Error::Invalid(_))));
        assert_eq!(valid_name("  Alps ").unwrap(), "Alps");
    }

    #[test]
    fn one_folder_album() {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::db::Db::open(dir.path().join("library.sqlite"), crate::db::Kind::Library).unwrap();
        let connection = db.get().unwrap();
        assert!(folder_summaries(&connection, Some(1)).unwrap().is_empty());
    }
}
