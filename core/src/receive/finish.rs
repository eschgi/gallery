//! An upload whose bytes all arrived takes its place in the upload folder: under the phone's name made safe, numbered
//! when the name is taken (`IMG_1 (2).jpg`), and never over another file. A file the folder holds already, byte for
//! byte, is not kept twice. The file keeps the date modified it had on the phone.

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use super::names::{numbered, same_name, split_extension};
use super::store::UploadRecord;
use crate::platform;
use crate::time;

/// Where a finished upload went.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Finished {
    pub path: PathBuf,
    pub name: String,
    /// The folder held this very file already: the received bytes were dropped.
    pub duplicate: bool,
}

/// 1 January 1990: an earlier date modified is no real one.
const EARLIEST_MODIFIED_MS: i64 = 631_152_000_000;

pub(crate) fn finish(folder: &Path, record: &UploadRecord) -> io::Result<Finished> {
    fs::create_dir_all(folder)?;
    let mut listing = Vec::new();
    for entry in fs::read_dir(folder)? {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let size = entry
            .metadata()
            .map(|metadata| if metadata.is_file() { metadata.len() } else { u64::MAX });
        listing.push((name, size.unwrap_or(u64::MAX)));
    }

    if let Some(existing) = same_file(folder, &listing, record)? {
        fs::remove_file(&record.data)?;
        log::info!("{} is in the folder already, as {existing}", record.name);
        return Ok(Finished {
            path: folder.join(&existing),
            name: existing,
            duplicate: true,
        });
    }

    // NTFS and exFAT ignore case, so names are compared without it everywhere.
    let taken: HashSet<String> = listing.iter().map(|(name, _)| name.to_lowercase()).collect();
    for n in 1..=10_000 {
        let candidate = numbered(&record.name, n);
        if taken.contains(&candidate.to_lowercase()) {
            continue;
        }
        let target = folder.join(&candidate);
        match place(&record.data, &target) {
            Ok(()) => {
                set_modified(&target, record.last_modified_ms);
                return Ok(Finished {
                    path: target,
                    name: candidate,
                    duplicate: false,
                });
            }
            // Someone put a file of that name there meanwhile.
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::other(format!("no free name for {}", record.name)))
}

/// Moves the bytes to `target`, which must not exist: a rename on the same volume, else a copy beside the target that
/// is renamed into place.
fn place(data: &Path, target: &Path) -> io::Result<()> {
    match platform::rename_no_replace(data, target) {
        Err(error) if error.kind() == io::ErrorKind::CrossesDevices => {
            let temporary = target.with_file_name(format!(".{}.shoebox-copy", super::tus::random_id()?));
            // Flushed through a handle that may write: Windows flushes no file opened only to read.
            let copied =
                fs::copy(data, &temporary).and_then(|_| File::options().write(true).open(&temporary)?.sync_all());
            if let Err(error) = copied {
                let _ = fs::remove_file(&temporary);
                return Err(error);
            }
            match platform::rename_no_replace(&temporary, target) {
                Ok(()) => fs::remove_file(data),
                Err(error) => {
                    let _ = fs::remove_file(&temporary);
                    Err(error)
                }
            }
        }
        other => other,
    }
}

/// The name of a file in the folder with the upload's bytes, under its name or a numbered one.
fn same_file(folder: &Path, listing: &[(String, u64)], record: &UploadRecord) -> io::Result<Option<String>> {
    let (stem, extension) = split_extension(&record.name);
    for (name, size) in listing {
        if *size != record.length || !is_variant(name, stem, extension) {
            continue;
        }
        if same_content(&folder.join(name), &record.data)? {
            return Ok(Some(name.clone()));
        }
    }
    Ok(None)
}

/// Whether `name` is `stem` with `extension`, or `stem (n)` with it.
fn is_variant(name: &str, stem: &str, extension: &str) -> bool {
    let (name_stem, name_extension) = split_extension(name);
    if !same_name(name_extension, extension) {
        return false;
    }
    if same_name(name_stem, stem) {
        return true;
    }
    let (lower, base) = (name_stem.to_lowercase(), stem.to_lowercase());
    lower
        .strip_prefix(&base)
        .and_then(|rest| rest.strip_prefix(" ("))
        .and_then(|rest| rest.strip_suffix(')'))
        .is_some_and(|number| !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit()))
}

fn same_content(a: &Path, b: &Path) -> io::Result<bool> {
    let (mut a, mut b) = (File::open(a)?, File::open(b)?);
    let mut left = vec![0u8; 1 << 20];
    let mut right = vec![0u8; 1 << 20];
    loop {
        let read = read_full(&mut a, &mut left)?;
        if read_full(&mut b, &mut right[..read])? != read || left[..read] != right[..read] {
            return Ok(false);
        }
        if read < left.len() {
            // Both ended: the other has nothing more.
            return Ok(b.read(&mut right[..1])? == 0);
        }
    }
}

fn read_full(file: &mut File, buffer: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0;
    while filled < buffer.len() {
        match file.read(&mut buffer[filled..])? {
            0 => break,
            read => filled += read,
        }
    }
    Ok(filled)
}

/// Gives the file the date modified it had on the phone, when the phone said a likely one.
fn set_modified(path: &Path, modified_ms: Option<i64>) {
    let Some(ms) = modified_ms.filter(|ms| (EARLIEST_MODIFIED_MS..=time::now_ms() + 86_400_000).contains(ms)) else {
        return;
    };
    let Ok(ms) = u64::try_from(ms) else {
        return;
    };
    let result = File::options()
        .write(true)
        .open(path)
        .and_then(|file| file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_millis(ms)));
    if let Err(error) = result {
        log::info!("{} keeps the time it arrived: {error}", path.display());
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::model::DeviceKind;

    fn upload(dir: &Path, name: &str, bytes: &[u8]) -> UploadRecord {
        let data = dir.join("partial").join(format!("{}.upload", name.len()));
        fs::create_dir_all(data.parent().unwrap()).unwrap();
        fs::write(&data, bytes).unwrap();
        UploadRecord {
            id: "0123456789abcdef0123456789abcdef".into(),
            length: bytes.len() as u64,
            name: name.into(),
            media_type: "image/jpeg".into(),
            last_modified_ms: Some(1_764_340_000_000),
            owner: "me".into(),
            device: DeviceKind::IPhone,
            batch: None,
            created_ms: 0,
            active_ms: 0,
            data,
            metadata: BTreeMap::new(),
            place: crate::model::ReceivedPlace::Library,
        }
    }

    #[test]
    fn takes_the_phones_name_and_its_date_modified() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("From phone");
        let record = upload(dir.path(), "IMG_1.jpg", b"photo");
        let finished = finish(&folder, &record).unwrap();
        assert_eq!(finished.name, "IMG_1.jpg");
        assert!(!finished.duplicate);
        assert_eq!(fs::read(folder.join("IMG_1.jpg")).unwrap(), b"photo");
        assert!(!record.data.exists());
        let modified = fs::metadata(&finished.path).unwrap().modified().unwrap();
        let ms = modified.duration_since(SystemTime::UNIX_EPOCH).unwrap().as_millis();
        assert_eq!(ms, 1_764_340_000_000);
    }

    #[test]
    fn numbers_a_taken_name_whatever_its_case_and_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("From phone");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("img_1.JPG"), b"another photo").unwrap();
        fs::write(folder.join("IMG_1 (2).jpg"), b"a third one").unwrap();
        let record = upload(dir.path(), "IMG_1.jpg", b"photo");
        let finished = finish(&folder, &record).unwrap();
        assert_eq!(finished.name, "IMG_1 (3).jpg");
        assert_eq!(fs::read(folder.join("img_1.JPG")).unwrap(), b"another photo");
        assert_eq!(fs::read(folder.join("IMG_1 (2).jpg")).unwrap(), b"a third one");
    }

    #[test]
    fn the_same_file_again_is_not_kept_twice() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("From phone");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("IMG_1.jpg"), b"other").unwrap();
        fs::write(folder.join("IMG_1 (2).jpg"), b"photo").unwrap();
        let record = upload(dir.path(), "IMG_1.jpg", b"photo");
        let finished = finish(&folder, &record).unwrap();
        assert!(finished.duplicate);
        assert_eq!(finished.name, "IMG_1 (2).jpg");
        assert!(!record.data.exists());
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);

        // Same size, other bytes: a new file.
        let record = upload(dir.path(), "IMG_1.jpg", b"photX");
        let finished = finish(&folder, &record).unwrap();
        assert!(!finished.duplicate);
        assert_eq!(finished.name, "IMG_1 (3).jpg");
    }

    #[test]
    fn variants_of_a_name() {
        assert!(is_variant("IMG_1.jpg", "IMG_1", ".jpg"));
        assert!(is_variant("img_1 (12).JPG", "IMG_1", ".jpg"));
        assert!(!is_variant("IMG_1 (x).jpg", "IMG_1", ".jpg"));
        assert!(!is_variant("IMG_10.jpg", "IMG_1", ".jpg"));
        assert!(!is_variant("IMG_1.png", "IMG_1", ".jpg"));
    }

    #[test]
    fn compares_content_to_the_end() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b, c) = (dir.path().join("a"), dir.path().join("b"), dir.path().join("c"));
        let big: Vec<u8> = (0..(3 << 20)).map(|i: u32| (i % 251) as u8).collect();
        fs::write(&a, &big).unwrap();
        fs::write(&b, &big).unwrap();
        let mut changed = big.clone();
        *changed.last_mut().unwrap() ^= 1;
        fs::write(&c, &changed).unwrap();
        assert!(same_content(&a, &b).unwrap());
        assert!(!same_content(&a, &c).unwrap());
    }
}
