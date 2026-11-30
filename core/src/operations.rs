//! The operations that touch the disk, each only when the user asks: copying files and folders into a folder, moving
//! them into one, renaming them, making a folder, and moving them to the Recycle Bin. None of them ever replaces a file.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};
use crate::folders;
use crate::model::CopyReport;
use crate::platform;

/// Copies files into a folder. A name already there gets ` (2)`, ` (3)` before its extension; nothing is overwritten,
/// and a copy keeps its file's modified time. Returns the report and the copies made.
pub(crate) fn copy_files(sources: &[PathBuf], destination: &Path) -> Result<(CopyReport, Vec<PathBuf>)> {
    if !destination.is_dir() {
        return Err(Error::NotFound(format!("folder {}", destination.display())));
    }
    let mut copies = Vec::new();
    let mut failed = 0;
    for source in sources {
        match copy_file(source, destination) {
            Ok(copy) => copies.push(copy),
            Err(error) => {
                log::warn!(
                    "could not copy {} to {}: {error}",
                    source.display(),
                    destination.display()
                );
                failed += 1;
            }
        }
    }
    let copied = u32::try_from(copies.len()).unwrap_or(u32::MAX);
    Ok((
        CopyReport {
            copied,
            failed,
            destination: destination.to_string_lossy().into_owned(),
        },
        copies,
    ))
}

fn copy_file(source: &Path, destination: &Path) -> io::Result<PathBuf> {
    copy_into(source, destination, false)
}

/// Copies a file to a path that must be free, keeping its modified time; `flush` writes it to the disk first.
fn copy_to_path(source: &Path, target: &Path, flush: bool) -> io::Result<()> {
    let modified = fs::metadata(source)?.modified()?;
    let reserved = OpenOptions::new().write(true).create_new(true).open(target)?;
    drop(reserved);
    let copied = fs::copy(source, target).and_then(|_| {
        let copy = File::options().write(true).open(target)?;
        copy.set_modified(modified)?;
        if flush { copy.sync_all() } else { Ok(()) }
    });
    if let Err(error) = copied {
        let _ = fs::remove_file(target);
        return Err(error);
    }
    Ok(())
}

/// The names a folder may take in a folder, in order: its own, then ` (2)`, ` (3)`.
fn folder_names(name: &str) -> impl Iterator<Item = String> + '_ {
    (1..10_000).map(move |number| match number {
        1 => name.to_string(),
        _ => format!("{name} ({number})"),
    })
}

/// Refuses to put a folder into itself or into a folder below it.
fn not_into_itself(source: &Path, destination: &Path) -> io::Result<()> {
    if folders::contains(source, destination) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "a folder cannot go into itself",
        ));
    }
    Ok(())
}

/// Copies a folder with everything in it into a folder, under its name or ` (2)`, ` (3)` where that is taken: nothing
/// is overwritten, links are not followed, and each copy keeps its file's modified time. Returns the copy.
pub(crate) fn copy_folder(source: &Path, destination: &Path) -> io::Result<PathBuf> {
    copy_folder_into(source, destination, false)
}

fn copy_folder_into(source: &Path, destination: &Path, flush: bool) -> io::Result<PathBuf> {
    not_into_itself(source, destination)?;
    let name = file_name(source)?;
    for candidate in folder_names(&name) {
        let target = destination.join(candidate);
        match fs::create_dir(&target) {
            Ok(()) => {
                if let Err(error) = copy_tree(source, &target, flush) {
                    let _ = fs::remove_dir_all(&target);
                    return Err(error);
                }
                return Ok(target);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "no free name"))
}

fn copy_tree(source: &Path, target: &Path, flush: bool) -> io::Result<()> {
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        if file_type.is_symlink() {
            continue;
        }
        let to = target.join(entry.file_name());
        if file_type.is_dir() {
            fs::create_dir(&to)?;
            copy_tree(&entry.path(), &to, flush)?;
        } else if file_type.is_file() {
            copy_to_path(&entry.path(), &to, flush)?;
        }
    }
    Ok(())
}

/// Moves a folder into a folder under its name or a numbered one, and returns where it is now. On the same drive it is
/// renamed; across drives it is copied and flushed to the disk, and then the original goes. What of the original could
/// not go stays where it was.
pub(crate) fn move_folder(source: &Path, destination: &Path) -> io::Result<PathBuf> {
    not_into_itself(source, destination)?;
    let name = file_name(source)?;
    for candidate in folder_names(&name) {
        let target = destination.join(candidate);
        match platform::rename_no_replace(source, &target) {
            Ok(()) => return Ok(target),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {
                let copy = copy_folder_into(source, destination, true)?;
                if let Err(error) = fs::remove_dir_all(source) {
                    log::warn!("{} was copied, but not all of it could go: {error}", source.display());
                }
                return Ok(copy);
            }
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "no free name"))
}

/// Whether a file or a folder may be called this: not empty, no path in it and nothing Windows refuses in a name (`<
/// > : " / \ | ? *`, a control character, a trailing dot or space, `CON`, `NUL`, `COM1` and their kin).
pub(crate) fn valid_name(name: &str) -> bool {
    const RESERVED: &[&str] = &[
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9", "lpt1",
        "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_lowercase();
    !name.trim().is_empty()
        && name.len() <= 255
        && name != "."
        && name != ".."
        && !name.ends_with('.')
        && !name.ends_with(' ')
        && !name.starts_with(' ')
        && !name.chars().any(|character| {
            character.is_control() || matches!(character, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
        && !RESERVED.contains(&stem.as_str())
}

/// Renames a file or a folder in its folder, and returns its path now. A name taken fails with `AlreadyExists`: nothing
/// is replaced. Only the case changing renames the same file.
pub(crate) fn rename(path: &Path, name: &str) -> io::Result<PathBuf> {
    if !valid_name(name) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "not a name a file can have",
        ));
    }
    let target = path.with_file_name(name);
    if case_only(path, &target) {
        fs::rename(path, &target)?;
    } else {
        platform::rename_no_replace(path, &target)?;
    }
    Ok(target)
}

/// Whether a new name changes only the case of the old one, for the same file: Windows' names ignore their case.
#[cfg(windows)]
fn case_only(path: &Path, target: &Path) -> bool {
    path != target && folders::key(path) == folders::key(target)
}

/// Whether a new name changes only the case of the old one, for the same file, as on a disk that ignores the case.
#[cfg(not(windows))]
fn case_only(path: &Path, target: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::metadata(path), fs::metadata(target)) {
        (Ok(a), Ok(b)) => path != target && a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

/// Copies a file into a folder under the first of its names that is free, keeping its modified time; `flush` writes
/// the copy to the disk before it returns. Taking the name first makes sure that no file there is overwritten, not even
/// one made meanwhile.
fn copy_into(source: &Path, destination: &Path, flush: bool) -> io::Result<PathBuf> {
    let name = file_name(source)?;
    let modified = fs::metadata(source)?.modified()?;
    for candidate in names(&name) {
        let candidate = destination.join(candidate);
        match OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(reserved) => {
                drop(reserved);
                if let Err(error) = fs::copy(source, &candidate).and_then(|_| {
                    let copy = File::options().write(true).open(&candidate)?;
                    copy.set_modified(modified)?;
                    if flush { copy.sync_all() } else { Ok(()) }
                }) {
                    let _ = fs::remove_file(&candidate);
                    return Err(error);
                }
                return Ok(candidate);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "no free name"))
}

/// Moves a file into a folder under the first of its names that is free, and returns where it is now. On the same
/// drive it is renamed, which never replaces a file and keeps everything about it. Across drives it is copied with its
/// modified time and flushed to the disk before the original goes: a failure leaves the original as it was, and a
/// crash at worst both.
pub(crate) fn move_file(source: &Path, destination: &Path) -> io::Result<PathBuf> {
    let name = file_name(source)?;
    for candidate in names(&name) {
        let target = destination.join(candidate);
        match platform::rename_no_replace(source, &target) {
            Ok(()) => return Ok(target),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) if error.kind() == io::ErrorKind::CrossesDevices => return move_across(source, destination),
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(io::ErrorKind::AlreadyExists, "no free name"))
}

/// A move between drives: a flushed copy, then the original removed. When the original cannot go, the copy goes
/// instead, so that the file is in one place only.
fn move_across(source: &Path, destination: &Path) -> io::Result<PathBuf> {
    let copy = copy_into(source, destination, true)?;
    let complete = fs::metadata(&copy)?.len() == fs::metadata(source)?.len();
    let removed = if complete {
        fs::remove_file(source)
    } else {
        Err(io::Error::other("the copy is not complete"))
    };
    if let Err(error) = removed {
        let _ = fs::remove_file(&copy);
        return Err(error);
    }
    Ok(copy)
}

fn file_name(path: &Path) -> io::Result<String> {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))
}

/// The names a file may take in a folder, in order: its own, then ` (2)`, ` (3)` before its extension.
pub(crate) fn names(name: &str) -> impl Iterator<Item = String> + '_ {
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, Some(extension)),
        _ => (name, None),
    };
    (1..10_000).map(move |number| match (number, extension) {
        (1, _) => name.to_string(),
        (_, Some(extension)) => format!("{stem} ({number}).{extension}"),
        (_, None) => format!("{stem} ({number})"),
    })
}

/// Moves files to the Recycle Bin (the trash elsewhere). Returns which were moved: those that were there before and
/// are gone after. A file already gone is not moved, and leaves the library all the same.
pub(crate) fn move_to_recycle_bin(paths: &[PathBuf]) -> Vec<bool> {
    let present: Vec<bool> = paths.iter().map(|path| path.exists()).collect();
    let existing: Vec<PathBuf> = paths
        .iter()
        .zip(&present)
        .filter(|(_, present)| **present)
        .map(|(path, _)| path.clone())
        .collect();
    if !existing.is_empty() {
        // On Windows `trash` sets COM up for its thread, apartment-threaded, and panics where the thread has COM in the
        // other mode already (RPC_E_CHANGED_MODE), as one that asked Windows for the networks has. A thread of its own
        // has no COM yet, whichever thread asks.
        let recycled = std::thread::Builder::new()
            .name("recycle-bin".to_string())
            .spawn(move || recycle(&existing))
            .map(std::thread::JoinHandle::join);
        match recycled {
            Ok(Ok(())) => {}
            Ok(Err(_)) => log::warn!("moving files to the Recycle Bin failed"),
            Err(error) => log::warn!("could not start moving files to the Recycle Bin: {error}"),
        }
    }
    paths
        .iter()
        .zip(present)
        .map(|(path, present)| present && !path.exists())
        .collect()
}

/// Moves files that are there to the Recycle Bin: all at once, and those still there each on its own, so that one file
/// that cannot go keeps none of the others back.
fn recycle(existing: &[PathBuf]) {
    if let Err(error) = trash::delete_all(existing) {
        log::warn!(
            "could not move all of {} files to the Recycle Bin: {error}",
            existing.len()
        );
        for path in existing.iter().filter(|path| path.exists()) {
            if let Err(error) = trash::delete(path) {
                log::warn!("could not move {} to the Recycle Bin: {error}", path.display());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    #[test]
    fn copies_and_moves_a_folder_with_what_is_in_it_without_replacing_one() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("Trips");
        fs::create_dir_all(source.join("Rome 2025")).unwrap();
        fs::write(source.join("plan.pdf"), b"plan").unwrap();
        fs::write(source.join("Rome 2025").join("IMG_1.jpg"), b"photo").unwrap();
        let destination = dir.path().join("Backup");
        fs::create_dir_all(destination.join("Trips")).unwrap();

        let copy = copy_folder(&source, &destination).unwrap();
        assert_eq!(copy, destination.join("Trips (2)"));
        assert_eq!(fs::read(copy.join("Rome 2025").join("IMG_1.jpg")).unwrap(), b"photo");
        assert_eq!(fs::read(copy.join("plan.pdf")).unwrap(), b"plan");
        assert!(source.join("plan.pdf").exists());

        let moved = move_folder(&source, &destination).unwrap();
        assert_eq!(moved, destination.join("Trips (3)"));
        assert!(!source.exists());
        assert_eq!(fs::read(moved.join("plan.pdf")).unwrap(), b"plan");

        let error = move_folder(&moved, &moved.join("Rome 2025")).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::InvalidInput);
        assert!(copy_folder(&moved, &moved).is_err());
    }

    #[test]
    fn renames_without_replacing_and_only_to_names_a_file_can_have() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("IMG_1.jpg");
        fs::write(&file, b"photo").unwrap();
        fs::write(dir.path().join("taken.jpg"), b"other").unwrap();

        let error = rename(&file, "taken.jpg").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(dir.path().join("taken.jpg")).unwrap(), b"other");
        let renamed = rename(&file, "Garden in May.jpg").unwrap();
        assert_eq!(fs::read(&renamed).unwrap(), b"photo");
        assert!(!file.exists());
        let recased = rename(&renamed, "garden in may.jpg").unwrap();
        assert_eq!(fs::read(&recased).unwrap(), b"photo");

        for name in [
            "", " ", "a/b", "a\\b", "what?", "CON", "nul.txt", "dot.", "space ", "..",
        ] {
            assert!(!valid_name(name), "{name:?}");
            assert_eq!(rename(&recased, name).unwrap_err().kind(), io::ErrorKind::InvalidInput);
        }
        for name in [
            "Holiday plans.zip",
            "2026-11 Alps weekend",
            "Über.pdf",
            ".hidden",
            "CONTRACT.pdf",
        ] {
            assert!(valid_name(name), "{name:?}");
        }
    }

    #[test]
    fn copies_without_overwriting_and_keeps_the_modified_time() {
        let dir = tempfile::tempdir().unwrap();
        let source_dir = dir.path().join("source");
        let destination = dir.path().join("destination");
        fs::create_dir_all(&source_dir).unwrap();
        fs::create_dir_all(&destination).unwrap();
        let source = source_dir.join("IMG_1.jpg");
        fs::write(&source, b"photo").unwrap();
        let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        File::options()
            .write(true)
            .open(&source)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        fs::write(destination.join("IMG_1.jpg"), b"other").unwrap();

        let (report, copies) = copy_files(
            &[source.clone(), source.clone(), source_dir.join("gone.jpg")],
            &destination,
        )
        .unwrap();
        assert_eq!((report.copied, report.failed), (2, 1));
        assert_eq!(
            copies,
            [destination.join("IMG_1 (2).jpg"), destination.join("IMG_1 (3).jpg")]
        );
        assert_eq!(fs::read(destination.join("IMG_1.jpg")).unwrap(), b"other");
        assert_eq!(fs::read(destination.join("IMG_1 (2).jpg")).unwrap(), b"photo");
        assert_eq!(fs::read(destination.join("IMG_1 (3).jpg")).unwrap(), b"photo");
        assert_eq!(
            fs::metadata(destination.join("IMG_1 (2).jpg"))
                .unwrap()
                .modified()
                .unwrap(),
            modified
        );
        assert!(!destination.join("gone.jpg").exists());
    }

    #[test]
    fn moves_without_replacing_and_keeps_the_file_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let source_dir = dir.path().join("source");
        let destination = dir.path().join("destination");
        fs::create_dir_all(&source_dir).unwrap();
        fs::create_dir_all(&destination).unwrap();
        let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        for name in ["IMG_1.jpg", "IMG_2.jpg", "notes"] {
            let path = source_dir.join(name);
            fs::write(&path, name.as_bytes()).unwrap();
            File::options()
                .write(true)
                .open(&path)
                .unwrap()
                .set_modified(modified)
                .unwrap();
        }
        fs::write(destination.join("IMG_1.jpg"), b"other").unwrap();
        fs::write(destination.join("notes"), b"other").unwrap();

        let moved = move_file(&source_dir.join("IMG_1.jpg"), &destination).unwrap();
        assert_eq!(moved, destination.join("IMG_1 (2).jpg"));
        assert_eq!(fs::read(&moved).unwrap(), b"IMG_1.jpg");
        assert_eq!(fs::read(destination.join("IMG_1.jpg")).unwrap(), b"other");
        assert!(!source_dir.join("IMG_1.jpg").exists());
        assert_eq!(fs::metadata(&moved).unwrap().modified().unwrap(), modified);
        assert_eq!(
            move_file(&source_dir.join("IMG_2.jpg"), &destination).unwrap(),
            destination.join("IMG_2.jpg")
        );
        assert_eq!(
            move_file(&source_dir.join("notes"), &destination).unwrap(),
            destination.join("notes (2)")
        );
        assert!(move_file(&source_dir.join("gone.jpg"), &destination).is_err());
    }

    #[test]
    fn a_move_between_drives_copies_then_removes_the_original() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("IMG_1.jpg");
        let destination = dir.path().join("destination");
        fs::create_dir_all(&destination).unwrap();
        fs::write(&source, b"photo").unwrap();
        let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
        File::options()
            .write(true)
            .open(&source)
            .unwrap()
            .set_modified(modified)
            .unwrap();
        fs::write(destination.join("IMG_1.jpg"), b"other").unwrap();

        let moved = move_across(&source, &destination).unwrap();
        assert_eq!(moved, destination.join("IMG_1 (2).jpg"));
        assert_eq!(fs::read(&moved).unwrap(), b"photo");
        assert_eq!(fs::metadata(&moved).unwrap().modified().unwrap(), modified);
        assert!(!source.exists());
        assert_eq!(fs::read(destination.join("IMG_1.jpg")).unwrap(), b"other");
    }

    #[test]
    fn names_number_before_the_extension() {
        let first: Vec<String> = names("IMG_1.jpg").take(3).collect();
        assert_eq!(first, ["IMG_1.jpg", "IMG_1 (2).jpg", "IMG_1 (3).jpg"]);
        let first: Vec<String> = names(".hidden").take(2).collect();
        assert_eq!(first, [".hidden", ".hidden (2)"]);
        let first: Vec<String> = names("archive.tar.gz").take(2).collect();
        assert_eq!(first, ["archive.tar.gz", "archive.tar (2).gz"]);
    }

    #[test]
    fn copying_needs_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(
            copy_files(&[], &dir.path().join("nowhere")),
            Err(Error::NotFound(_))
        ));
    }

    // A command's thread may have asked Windows for the networks before, which sets COM up multithreaded on it.
    #[cfg(windows)]
    #[test]
    fn moves_to_the_recycle_bin_from_a_thread_with_multithreaded_com() {
        use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
        // SAFETY: COM for this test's thread, as `platform::windows::network_names` sets it up.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Old notes.txt");
        fs::write(&file, b"notes").unwrap();
        assert_eq!(move_to_recycle_bin(std::slice::from_ref(&file)), [true]);
        assert!(!file.exists());
    }
}
