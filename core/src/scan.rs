//! Scanning: what the library folders hold now, compared with the database by path, size and modified time
//! (`docs/architecture.md`, *The library*). A new photo or video is added and waits to be read, a changed one is read
//! again, a missing one leaves with its album entries. A file that turns up elsewhere with the size and modified time
//! of one that went, as when a folder or a file is renamed or moved, keeps its row: its albums, its metadata and its
//! thumbnail. Every other file is kept the same way in a table of its own, `file`, with what the folder tells of it.
//!
//! A scan first lists folders, then applies what it found in one transaction. A recursive scope lists a folder and
//! every folder below it; any other lists its folder and the folders below it that the database does not know yet,
//! which is what watching needs: a change in a folder scans that folder.

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior, params};

use crate::error::Result;
use crate::files::{self, ListedFile, Listing};
use crate::folders::{self, LibraryFolder};
use crate::model::ItemKind;
use crate::names;
use crate::taken::{self, Found};
use crate::time;

/// What to scan: a folder below a library folder, alone or with everything below it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct Scope {
    pub library_folder_id: i64,
    pub relative_dir: String,
    pub recursive: bool,
}

impl Scope {
    pub(crate) fn whole(library_folder_id: i64) -> Scope {
        Scope {
            library_folder_id,
            relative_dir: String::new(),
            recursive: true,
        }
    }
}

/// What a scan changed.
#[derive(Debug, Default)]
pub(crate) struct Outcome {
    /// Items or other files came, changed or went.
    pub items_changed: bool,
    pub folders_changed: bool,
    /// Items that left the library, whose thumbnails go too.
    pub removed_items: Vec<i64>,
    /// Items or other files are no longer where they were: deleted, or moved elsewhere.
    pub files_gone: bool,
    pub added: u32,
    pub moved: u32,
}

/// A folder as listed: its content, or `None` when it is gone.
struct Listed {
    library_folder_id: i64,
    relative: String,
    content: Option<Listing>,
}

/// An item, or another file, no longer where it was.
struct Vanished {
    id: i64,
    file_name: String,
    size: u64,
    modified_ms: i64,
    moved: bool,
}

/// A file not in the database yet.
struct NewFile {
    library_folder_id: i64,
    folder_id: i64,
    relative_dir: String,
    file: ListedFile,
}

/// Scans, calling `on_folder` with each folder it lists. Gives up without changing anything once `stop` is set.
pub(crate) fn scan(
    connection: &mut Connection,
    scopes: &[Scope],
    stop: &AtomicBool,
    on_folder: &mut dyn FnMut(&Path),
) -> Result<Outcome> {
    let mut outcome = Outcome::default();
    let mut scopes: Vec<&Scope> = scopes.iter().collect();
    scopes.sort_by_key(|scope| {
        (
            scope.library_folder_id,
            scope.relative_dir.matches('/').count(),
            !scope.recursive,
        )
    });

    // Listing, without holding the database.
    let mut library_folders: HashMap<i64, Option<LibraryFolder>> = HashMap::new();
    let mut listed: Vec<Listed> = Vec::new();
    let mut seen: HashSet<(i64, String)> = HashSet::new();
    let mut unreadable: Vec<(i64, String)> = Vec::new();
    let mut missing: HashMap<i64, bool> = HashMap::new();
    let mut whole: Vec<(i64, String)> = Vec::new();
    for scope in scopes {
        let library_folder = match library_folders.get(&scope.library_folder_id) {
            Some(known) => known.clone(),
            None => {
                let found = match folders::get(connection, scope.library_folder_id) {
                    Ok(found) => Some(found),
                    Err(crate::Error::NotFound(_)) => None,
                    Err(error) => return Err(error),
                };
                library_folders.insert(scope.library_folder_id, found.clone());
                found
            }
        };
        let Some(library_folder) = library_folder else {
            continue;
        };
        let present = library_folder.path.is_dir();
        missing.insert(library_folder.id, !present);
        if !present {
            continue;
        }
        if scope.recursive {
            whole.push((library_folder.id, scope.relative_dir.clone()));
        }
        let mut stack = vec![scope.relative_dir.clone()];
        while let Some(relative) = stack.pop() {
            if stop.load(Ordering::Relaxed) {
                return Ok(Outcome::default());
            }
            if !seen.insert((library_folder.id, relative.clone())) {
                continue;
            }
            let path = folders::absolute(&library_folder.path, &relative);
            on_folder(&path);
            match files::list(&path) {
                Ok(listing) => {
                    for name in &listing.folders {
                        let child = folders::join(&relative, name);
                        if scope.recursive || !folder_known(connection, library_folder.id, &child)? {
                            stack.push(child);
                        }
                    }
                    listed.push(Listed {
                        library_folder_id: library_folder.id,
                        relative,
                        content: Some(listing),
                    });
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound && !relative.is_empty() => {
                    listed.push(Listed {
                        library_folder_id: library_folder.id,
                        relative,
                        content: None,
                    });
                }
                Err(error) => {
                    log::warn!("could not list {}: {error}", path.display());
                    unreadable.push((library_folder.id, relative));
                }
            }
        }
    }

    let transaction = connection.transaction_with_behavior(TransactionBehavior::Immediate)?;
    for (&library_folder_id, &is_missing) in &missing {
        let changed = transaction.execute(
            "update library_folder set missing = ?2 where id = ?1 and missing != ?2",
            params![library_folder_id, is_missing],
        )?;
        outcome.folders_changed |= changed > 0;
    }
    let roots: HashMap<i64, PathBuf> = library_folders
        .into_iter()
        .filter_map(|(id, folder)| folder.map(|folder| (id, folder.path)))
        .collect();
    apply(&transaction, &roots, listed, &whole, &unreadable, &mut outcome)?;
    transaction.commit()?;
    Ok(outcome)
}

fn folder_known(connection: &Connection, library_folder_id: i64, relative: &str) -> Result<bool> {
    let known = connection
        .prepare_cached("select 1 from folder where library_folder_id = ?1 and relative_path = ?2")?
        .query_row(params![library_folder_id, relative], |_| Ok(()))
        .optional()?
        .is_some();
    Ok(known)
}

fn is_below_or_at(relative: &str, folder: &str) -> bool {
    folder.is_empty() || relative == folder || relative.strip_prefix(folder).is_some_and(|rest| rest.starts_with('/'))
}

fn apply(
    transaction: &Transaction<'_>,
    roots: &HashMap<i64, PathBuf>,
    listed: Vec<Listed>,
    whole: &[(i64, String)],
    unreadable: &[(i64, String)],
    outcome: &mut Outcome,
) -> Result<()> {
    let now = time::now_ms();
    let present: HashSet<(i64, &str)> = listed
        .iter()
        .filter(|entry| entry.content.is_some())
        .map(|entry| (entry.library_folder_id, entry.relative.as_str()))
        .collect();

    // The folders that are gone, with everything below them: those listed as gone, those a listed folder no longer
    // holds, and after a recursive scan those not found at all, but never one listed as there or one below a folder
    // that could not be listed.
    let mut gone: Vec<(i64, String)> = Vec::new();
    for entry in &listed {
        match &entry.content {
            None => gone.push((entry.library_folder_id, entry.relative.clone())),
            Some(listing) => {
                let Some(folder_id) = folder_id(transaction, entry.library_folder_id, &entry.relative)? else {
                    continue;
                };
                let on_disk: HashSet<&str> = listing.folders.iter().map(String::as_str).collect();
                let mut statement =
                    transaction.prepare_cached("select relative_path, name from folder where parent_id = ?1")?;
                let children: Vec<(String, String)> = statement
                    .query_map([folder_id], |row| Ok((row.get(0)?, row.get(1)?)))?
                    .collect::<rusqlite::Result<_>>()?;
                for (relative, name) in children {
                    if !on_disk.contains(name.as_str()) {
                        gone.push((entry.library_folder_id, relative));
                    }
                }
            }
        }
    }
    for (library_folder_id, scope) in whole {
        let mut statement =
            transaction.prepare_cached("select relative_path from folder where library_folder_id = ?1")?;
        let known: Vec<String> = statement
            .query_map([library_folder_id], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        for relative in known {
            if is_below_or_at(&relative, scope) && !present.contains(&(*library_folder_id, relative.as_str())) {
                gone.push((*library_folder_id, relative));
            }
        }
    }
    gone.retain(|(library_folder_id, relative)| {
        let listed_inside = present
            .iter()
            .any(|(id, listed)| id == library_folder_id && is_below_or_at(listed, relative));
        let below_unreadable = unreadable
            .iter()
            .any(|(id, folder)| id == library_folder_id && is_below_or_at(relative, folder));
        !listed_inside && !below_unreadable
    });
    gone.sort();
    gone.dedup();
    // Keep the outermost of nested gone folders.
    let mut outermost: Vec<(i64, String)> = Vec::new();
    for (library_folder_id, relative) in gone {
        if !outermost
            .iter()
            .any(|(id, outer)| *id == library_folder_id && is_below_or_at(&relative, outer))
        {
            outermost.push((library_folder_id, relative));
        }
    }

    let mut vanished: Vec<Vanished> = Vec::new();
    let mut vanished_files: Vec<Vanished> = Vec::new();
    for (library_folder_id, relative) in &outermost {
        collect_below(transaction, "item", *library_folder_id, relative, &mut vanished)?;
        collect_below(transaction, "file", *library_folder_id, relative, &mut vanished_files)?;
    }

    // The files of the folders listed.
    let mut folder_ids: HashMap<(i64, String), i64> = HashMap::new();
    let mut new_items: Vec<NewFile> = Vec::new();
    let mut new_files: Vec<NewFile> = Vec::new();
    for entry in listed {
        let Some(listing) = entry.content else {
            continue;
        };
        let Some(root) = roots.get(&entry.library_folder_id) else {
            continue;
        };
        let folder_id = ensure_folder(
            transaction,
            entry.library_folder_id,
            root,
            &entry.relative,
            &mut folder_ids,
            outcome,
        )?;
        let (items, others): (Vec<ListedFile>, Vec<ListedFile>) =
            listing.files.into_iter().partition(|file| file.item_kind().is_some());
        let mut statement = transaction
            .prepare_cached("select id, file_name, size_bytes, modified_at, offline from item where folder_id = ?1")?;
        let mut known: HashMap<String, (i64, u64, i64, bool)> = statement
            .query_map([folder_id], |row| {
                Ok((row.get(1)?, (row.get(0)?, row.get(2)?, row.get(3)?, row.get(4)?)))
            })?
            .collect::<rusqlite::Result<_>>()?;
        for file in items {
            match known.remove(&file.name) {
                Some((id, size, modified_ms, offline)) => {
                    if size != file.size || modified_ms != file.modified_ms {
                        transaction
                            .prepare_cached(
                                "update item set size_bytes = ?2, modified_at = ?3, offline = ?4, stamp = stamp + 1,
                                 pending_read = 1, thumbnail_state = 0
                             where id = ?1",
                            )?
                            .execute(params![id, file.size, file.modified_ms, file.offline])?;
                        outcome.items_changed = true;
                    } else if offline != file.offline {
                        transaction
                            .prepare_cached("update item set offline = ?2 where id = ?1")?
                            .execute(params![id, file.offline])?;
                        outcome.items_changed = true;
                    }
                }
                None => new_items.push(NewFile {
                    library_folder_id: entry.library_folder_id,
                    folder_id,
                    relative_dir: entry.relative.clone(),
                    file,
                }),
            }
        }
        for (file_name, (id, size, modified_ms, _)) in known {
            vanished.push(Vanished {
                id,
                file_name,
                size,
                modified_ms,
                moved: false,
            });
        }

        let mut statement = transaction
            .prepare_cached("select id, file_name, size_bytes, modified_at, offline from file where folder_id = ?1")?;
        let mut known: HashMap<String, (i64, u64, i64, bool)> = statement
            .query_map([folder_id], |row| {
                Ok((row.get(1)?, (row.get(0)?, row.get(2)?, row.get(3)?, row.get(4)?)))
            })?
            .collect::<rusqlite::Result<_>>()?;
        for file in others {
            match known.remove(&file.name) {
                Some((id, size, modified_ms, offline)) => {
                    if size != file.size || modified_ms != file.modified_ms || offline != file.offline {
                        transaction
                            .prepare_cached(
                                "update file set size_bytes = ?2, modified_at = ?3, offline = ?4,
                                     stamp = stamp + case when size_bytes = ?2 and modified_at = ?3 then 0 else 1 end
                                 where id = ?1",
                            )?
                            .execute(params![id, file.size, file.modified_ms, file.offline])?;
                        outcome.items_changed = true;
                    }
                }
                None => new_files.push(NewFile {
                    library_folder_id: entry.library_folder_id,
                    folder_id,
                    relative_dir: entry.relative.clone(),
                    file,
                }),
            }
        }
        for (file_name, (id, size, modified_ms, _)) in known {
            vanished_files.push(Vanished {
                id,
                file_name,
                size,
                modified_ms,
                moved: false,
            });
        }
    }

    outcome.files_gone |= !vanished.is_empty() || !vanished_files.is_empty();
    // A new file with the size and modified time of one that vanished is that one, moved.
    let mut matches = Matches::new(&vanished);
    for new in new_items {
        let relative_path = folders::join(&new.relative_dir, &new.file.name);
        if let Some(index) = matches.take(&vanished, &new.file) {
            let item = &mut vanished[index];
            item.moved = true;
            transaction
                .prepare_cached(
                    "update item set library_folder_id = ?2, folder_id = ?3, relative_path = ?4, file_name = ?5,
                         name_key = ?6, offline = ?7, pending_read = case when file_name = ?5 then pending_read else 1 end
                     where id = ?1",
                )?
                .execute(params![
                    item.id,
                    new.library_folder_id,
                    new.folder_id,
                    relative_path,
                    new.file.name,
                    names::name_key(&new.file.name),
                    new.file.offline
                ])?;
            outcome.moved += 1;
        } else {
            insert_item(transaction, &new, &relative_path, now)?;
            outcome.added += 1;
        }
        outcome.items_changed = true;
    }
    let mut matches = Matches::new(&vanished_files);
    for new in new_files {
        let relative_path = folders::join(&new.relative_dir, &new.file.name);
        if let Some(index) = matches.take(&vanished_files, &new.file) {
            let file = &mut vanished_files[index];
            file.moved = true;
            transaction
                .prepare_cached(
                    "update file set library_folder_id = ?2, folder_id = ?3, relative_path = ?4, file_name = ?5,
                         name_key = ?6, kind = ?7, offline = ?8
                     where id = ?1",
                )?
                .execute(params![
                    file.id,
                    new.library_folder_id,
                    new.folder_id,
                    relative_path,
                    new.file.name,
                    names::name_key(&new.file.name),
                    files::kind_code(new.file.kind),
                    new.file.offline
                ])?;
            outcome.moved += 1;
        } else {
            insert_file(transaction, &new, &relative_path, now)?;
            outcome.added += 1;
        }
        outcome.items_changed = true;
    }

    for item in vanished.iter().filter(|item| !item.moved) {
        transaction
            .prepare_cached("delete from item where id = ?1")?
            .execute([item.id])?;
        outcome.removed_items.push(item.id);
        outcome.items_changed = true;
    }
    for file in vanished_files.iter().filter(|file| !file.moved) {
        transaction
            .prepare_cached("delete from file where id = ?1")?
            .execute([file.id])?;
        outcome.items_changed = true;
    }
    for (library_folder_id, relative) in &outermost {
        let (from, to) = folders::below(relative);
        let removed = transaction
            .prepare_cached(
                "delete from folder where library_folder_id = ?1
                     and (relative_path = ?2 or (relative_path >= ?3 and relative_path < ?4))",
            )?
            .execute(params![library_folder_id, relative, from, to])?;
        outcome.folders_changed |= removed > 0;
    }
    Ok(())
}

fn folder_id(transaction: &Transaction<'_>, library_folder_id: i64, relative: &str) -> Result<Option<i64>> {
    let id = transaction
        .prepare_cached("select id from folder where library_folder_id = ?1 and relative_path = ?2")?
        .query_row(params![library_folder_id, relative], |row| row.get(0))
        .optional()?;
    Ok(id)
}

/// The row of a folder items were moved into, made with those of the folders it is in when they are missing.
pub(crate) fn folder_row(
    transaction: &Transaction<'_>,
    library_folder_id: i64,
    root: &Path,
    relative: &str,
) -> Result<i64> {
    ensure_folder(
        transaction,
        library_folder_id,
        root,
        relative,
        &mut HashMap::new(),
        &mut Outcome::default(),
    )
}

/// The folder's row, made with those of the folders it is in when they are missing.
fn ensure_folder(
    transaction: &Transaction<'_>,
    library_folder_id: i64,
    root: &Path,
    relative: &str,
    cache: &mut HashMap<(i64, String), i64>,
    outcome: &mut Outcome,
) -> Result<i64> {
    if let Some(id) = cache.get(&(library_folder_id, relative.to_string())) {
        return Ok(*id);
    }
    let parent_id = match folders::parent(relative) {
        Some(parent) => Some(ensure_folder(
            transaction,
            library_folder_id,
            root,
            parent,
            cache,
            outcome,
        )?),
        None => None,
    };
    let existing: Option<(i64, Option<i64>)> = transaction
        .prepare_cached("select id, parent_id from folder where library_folder_id = ?1 and relative_path = ?2")?
        .query_row(params![library_folder_id, relative], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .optional()?;
    let id =
        match existing {
            Some((id, current_parent)) => {
                if current_parent != parent_id {
                    transaction
                        .prepare_cached("update folder set parent_id = ?2 where id = ?1")?
                        .execute(params![id, parent_id])?;
                }
                id
            }
            None => {
                transaction
                .prepare_cached(
                    "insert into folder (library_folder_id, parent_id, relative_path, name) values (?1, ?2, ?3, ?4)",
                )?
                .execute(params![library_folder_id, parent_id, relative, folders::name(relative, root)])?;
                outcome.folders_changed = true;
                transaction.last_insert_rowid()
            }
        };
    cache.insert((library_folder_id, relative.to_string()), id);
    Ok(id)
}

/// Which vanished file a new one is, by its size and modified time, the same name first.
struct Matches {
    by_size_and_time: HashMap<(u64, i64), Vec<usize>>,
}

impl Matches {
    fn new(vanished: &[Vanished]) -> Matches {
        let mut by_size_and_time: HashMap<(u64, i64), Vec<usize>> = HashMap::new();
        for (index, file) in vanished.iter().enumerate() {
            by_size_and_time
                .entry((file.size, file.modified_ms))
                .or_default()
                .push(index);
        }
        Matches { by_size_and_time }
    }

    fn take(&mut self, vanished: &[Vanished], new: &ListedFile) -> Option<usize> {
        let candidates = self.by_size_and_time.get_mut(&(new.size, new.modified_ms))?;
        let position = candidates
            .iter()
            .position(|&index| vanished[index].file_name == new.name)
            .or(if candidates.is_empty() { None } else { Some(0) })?;
        Some(candidates.remove(position))
    }
}

/// The items, or the other files (`table`), in a folder and all the folders below it.
fn collect_below(
    transaction: &Transaction<'_>,
    table: &str,
    library_folder_id: i64,
    relative: &str,
    vanished: &mut Vec<Vanished>,
) -> Result<()> {
    let (from, to) = folders::below(relative);
    let mut statement = transaction.prepare_cached(&format!(
        "select id, file_name, size_bytes, modified_at from {table}
         where library_folder_id = ?1 and relative_path >= ?2 and relative_path < ?3"
    ))?;
    let items = statement.query_map(params![library_folder_id, from, to], |row| {
        Ok(Vanished {
            id: row.get(0)?,
            file_name: row.get(1)?,
            size: row.get(2)?,
            modified_ms: row.get(3)?,
            moved: false,
        })
    })?;
    for item in items {
        vanished.push(item?);
    }
    Ok(())
}

fn insert_file(transaction: &Transaction<'_>, new: &NewFile, relative_path: &str, now: i64) -> Result<()> {
    let file = &new.file;
    transaction
        .prepare_cached(
            "insert into file (library_folder_id, folder_id, relative_path, file_name, name_key, kind, size_bytes,
                 modified_at, added_at, offline)
             values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        )?
        .execute(params![
            new.library_folder_id,
            new.folder_id,
            relative_path,
            file.name,
            names::name_key(&file.name),
            files::kind_code(file.kind),
            file.size,
            file.modified_ms,
            now,
            file.offline,
        ])?;
    Ok(())
}

fn insert_item(transaction: &Transaction<'_>, new: &NewFile, relative_path: &str, now: i64) -> Result<()> {
    let file = &new.file;
    let kind = file.item_kind().unwrap_or(ItemKind::Photo);
    // Until the file is read, its date comes from its name or its modified time.
    let taken = taken::decide(&Found::default(), &file.name, file.modified_ms);
    let format = files::format_by_extension(&file.name);
    transaction
        .prepare_cached(
            "insert into item (library_folder_id, folder_id, relative_path, file_name, name_key, kind, format, mime_type,
                 size_bytes, modified_at, added_at, offline, taken_local, taken_local_ms, taken_offset_minutes,
                 taken_utc, taken_day, taken_source)
             values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
        )?
        .execute(params![
            new.library_folder_id,
            new.folder_id,
            relative_path,
            file.name,
            names::name_key(&file.name),
            kind_code(kind),
            format,
            files::mime_type(&format),
            file.size,
            file.modified_ms,
            now,
            file.offline,
            taken.local_text(),
            taken.local_ms(),
            taken.offset_minutes,
            taken.utc_ms,
            taken.day_text(),
            taken::source_code(taken.source),
        ])?;
    Ok(())
}

pub(crate) fn kind_code(kind: ItemKind) -> i64 {
    match kind {
        ItemKind::Photo => 0,
        ItemKind::Video => 1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn below_or_at() {
        assert!(is_below_or_at("a/b", "a"));
        assert!(is_below_or_at("a", "a"));
        assert!(is_below_or_at("a", ""));
        assert!(!is_below_or_at("ab", "a"));
        assert!(!is_below_or_at("a", "a/b"));
    }
}
