//! The files folder: where every file a phone sends that is no photo or video goes (`Downloads\From phone`), and
//! what the page *Files* lists. It is no library folder: nothing in it is indexed, and its files are named by their
//! names in it, which every operation checks before it touches one.

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};
use crate::model::{DeviceKind, FileEntry};
use crate::time::{self, LocalClock};
use crate::{files, platform};

/// The files of the folder itself, the newest first: no folders, nothing hidden, nothing on its way (the hidden
/// `.gallery-receiving`). A folder not made yet holds none.
pub(crate) fn list(folder: &Path, devices: &HashMap<PathBuf, DeviceKind>) -> io::Result<Vec<FileEntry>> {
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut clock = LocalClock::new();
    let mut listed: Vec<(i64, FileEntry)> = Vec::new();
    for entry in entries {
        let Ok(entry) = entry else {
            continue;
        };
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if platform::is_hidden(&name, &metadata) {
            continue;
        }
        let modified_ms = metadata.modified().map(time::system_time_ms).unwrap_or(0);
        // Windows keeps when a file was made in its folder: when it arrived. Elsewhere that may be unknown.
        let added_ms = metadata.created().map(time::system_time_ms).unwrap_or(modified_ms);
        let day = time::day_number(clock.wall_clock_ms(added_ms));
        let path = entry.path();
        listed.push((
            added_ms,
            FileEntry {
                kind: files::file_kind(&name),
                device: devices.get(&path).copied(),
                name,
                size_bytes: metadata.len(),
                added_at: time::rfc3339(added_ms),
                added_day: time::day_text(day),
                modified_at: time::rfc3339(modified_ms),
                stamp: modified_ms,
            },
        ));
    }
    listed.sort_by(|(a_added, a), (b_added, b)| {
        b_added
            .cmp(a_added)
            .then_with(|| crate::names::name_key(&a.name).cmp(&crate::names::name_key(&b.name)))
    });
    Ok(listed.into_iter().map(|(_, entry)| entry).collect())
}

/// The path of a file in the folder, by its name: a name alone (no folder, no `..`), of a file that is there.
pub(crate) fn path_of(folder: &Path, name: &str) -> Result<PathBuf> {
    let plain = !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', ':', '\0'])
        && Path::new(name).file_name().is_some_and(|file_name| file_name == name);
    if !plain {
        return Err(Error::Invalid(format!("{name:?} is no file name")));
    }
    let path = folder.join(name);
    match fs::symlink_metadata(&path) {
        Ok(metadata) if metadata.is_file() => Ok(path),
        _ => Err(Error::NotFound(format!("file {name} in {}", folder.display()))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_the_files_the_newest_first_without_folders_or_hidden_ones() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("Boarding pass.pdf"), b"%PDF-1.7").unwrap();
        fs::write(dir.path().join(".gallery-copy"), b"x").unwrap();
        fs::create_dir(dir.path().join(".gallery-receiving")).unwrap();
        fs::create_dir(dir.path().join("Older")).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(dir.path().join("Contacts.vcf"), b"BEGIN:VCARD").unwrap();
        let devices = HashMap::from([(dir.path().join("Contacts.vcf"), DeviceKind::Android)]);
        let files = list(dir.path(), &devices).unwrap();
        let names: Vec<&str> = files.iter().map(|file| file.name.as_str()).collect();
        assert_eq!(names, ["Contacts.vcf", "Boarding pass.pdf"]);
        assert_eq!(files[1].kind, crate::model::FileKind::Pdf);
        assert_eq!(files[1].size_bytes, 8);
        assert_eq!((files[0].device, files[1].device), (Some(DeviceKind::Android), None));
        assert_eq!(files[0].added_day.len(), "2026-11-29".len());
        assert!(list(&dir.path().join("not there"), &devices).unwrap().is_empty());
    }

    #[test]
    fn a_file_is_named_by_its_name_in_the_folder_alone() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("From phone");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("notes.txt"), b"n").unwrap();
        fs::write(dir.path().join("secret.txt"), b"s").unwrap();
        fs::create_dir(folder.join("sub")).unwrap();
        assert_eq!(path_of(&folder, "notes.txt").unwrap(), folder.join("notes.txt"));
        for name in ["../secret.txt", "..", ".", "", "sub", "sub/x", "C:\\x", "missing.txt"] {
            assert!(path_of(&folder, name).is_err(), "{name:?}");
        }
    }
}
