//! The two operations that touch the disk, each only when the user asks: copying items' files into a folder, and
//! moving them to the Recycle Bin.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

use crate::error::{Error, Result};
use crate::model::CopyReport;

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
    let name = source
        .file_name()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "no file name"))?;
    let modified = fs::metadata(source)?.modified()?;
    let name = name.to_string_lossy();
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem.to_string(), format!(".{extension}")),
        _ => (name.to_string(), String::new()),
    };
    for number in 1..10_000 {
        let candidate = if number == 1 {
            destination.join(name.as_ref())
        } else {
            destination.join(format!("{stem} ({number}){extension}"))
        };
        // Taking the name first makes sure that no file there is overwritten, not even one made meanwhile.
        match OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(reserved) => {
                drop(reserved);
                if let Err(error) = fs::copy(source, &candidate).and_then(|_| {
                    let copy = File::options().write(true).open(&candidate)?;
                    copy.set_modified(modified)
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

/// Moves files to the Recycle Bin (the trash elsewhere). Returns which were moved: those that were there before and
/// are gone after. A file already gone is not moved, and leaves the library all the same.
pub(crate) fn move_to_recycle_bin(paths: &[PathBuf]) -> Vec<bool> {
    let present: Vec<bool> = paths.iter().map(|path| path.exists()).collect();
    let existing: Vec<&PathBuf> = paths
        .iter()
        .zip(&present)
        .filter(|(_, present)| **present)
        .map(|(path, _)| path)
        .collect();
    if !existing.is_empty()
        && let Err(error) = trash::delete_all(&existing)
    {
        log::warn!(
            "could not move all of {} files to the Recycle Bin: {error}",
            existing.len()
        );
        // Those still there get one more try each, so that one file that cannot go keeps none of the others back.
        for path in existing.iter().filter(|path| path.exists()) {
            if let Err(error) = trash::delete(path) {
                log::warn!("could not move {} to the Recycle Bin: {error}", path.display());
            }
        }
    }
    paths
        .iter()
        .zip(present)
        .map(|(path, present)| present && !path.exists())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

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
    fn copying_needs_a_folder() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(
            copy_files(&[], &dir.path().join("nowhere")),
            Err(Error::NotFound(_))
        ));
    }
}
