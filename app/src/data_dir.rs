//! Where Shoebox keeps its library, its thumbnails, its log and the WebView's data (`docs/architecture.md`, *Where the
//! data lives*).

use std::path::{Path, PathBuf};

/// The variable that names a data folder of its own, for development and tests.
pub const DATA_DIR_VARIABLE: &str = "SHOEBOX_DATA_DIR";

/// The file beside the program that makes it portable.
const PORTABLE_MARKER: &str = "portable";

/// The data folder, created if need be:
///
/// - the folder `SHOEBOX_DATA_DIR` names, when it is set;
/// - `data` beside the program when an empty file named `portable` is there, for a USB stick;
/// - else `%LOCALAPPDATA%\Shoebox` (`~/.local/share/Shoebox`, `~/Library/Application Support/Shoebox`), or
///   `Shoebox Development` for a development build, so that it never opens the library of an installed Shoebox. Where
///   a folder of the former name is, `Gallery` (`Gallery Development`), and none of the new, it becomes the new one.
pub fn resolve() -> Result<PathBuf, String> {
    let data_dir = match std::env::var_os(DATA_DIR_VARIABLE).filter(|value| !value.is_empty()) {
        Some(folder) => PathBuf::from(folder),
        None => match portable_data_dir() {
            Some(folder) => folder,
            None => {
                let local = dirs::data_local_dir().ok_or("the folder for local application data is unknown")?;
                let (name, former) = if cfg!(debug_assertions) {
                    ("Shoebox Development", "Gallery Development")
                } else {
                    ("Shoebox", "Gallery")
                };
                adopt_former_folder(&local.join(former), &local.join(name))
            }
        },
    };
    std::fs::create_dir_all(&data_dir)
        .map_err(|error| format!("the data folder {} could not be created: {error}", data_dir.display()))?;
    Ok(data_dir)
}

/// The folder to use as the data folder: `folder`, and where Shoebox was still called Gallery, that folder's contents,
/// the library, the albums and the settings, moved there. Where the move fails (a Gallery still running holds its
/// files), the former folder stays in use and the move is tried again at the next start: the user's albums never
/// seem to be gone.
fn adopt_former_folder(former: &Path, folder: &Path) -> PathBuf {
    if folder.exists() || !former.is_dir() {
        return folder.to_path_buf();
    }
    match std::fs::rename(former, folder) {
        Ok(()) => folder.to_path_buf(),
        Err(_) => former.to_path_buf(),
    }
}

/// Whether this Shoebox is portable: an empty file named `portable` beside the program.
pub fn is_portable() -> bool {
    portable_data_dir().is_some()
}

fn portable_data_dir() -> Option<PathBuf> {
    let program = std::env::current_exe().ok()?;
    let folder = program.parent()?;
    folder.join(PORTABLE_MARKER).is_file().then(|| folder.join("data"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A folder of its own in the temporary folder, empty.
    fn scratch(name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("shoebox-data-dir-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&folder);
        std::fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn the_folder_of_the_former_name_becomes_the_new_one() {
        let root = scratch("moves");
        let former = root.join("Gallery");
        std::fs::create_dir_all(former.join("logs")).unwrap();
        std::fs::write(former.join("library.sqlite"), b"albums").unwrap();

        let folder = adopt_former_folder(&former, &root.join("Shoebox"));

        assert_eq!(folder, root.join("Shoebox"));
        assert!(!former.exists());
        assert_eq!(std::fs::read(folder.join("library.sqlite")).unwrap(), b"albums");
        assert!(folder.join("logs").is_dir());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_folder_of_the_new_name_is_never_replaced() {
        let root = scratch("keeps");
        std::fs::create_dir_all(root.join("Gallery")).unwrap();
        std::fs::create_dir_all(root.join("Shoebox")).unwrap();
        std::fs::write(root.join("Gallery").join("library.sqlite"), b"old").unwrap();

        let folder = adopt_former_folder(&root.join("Gallery"), &root.join("Shoebox"));

        assert_eq!(folder, root.join("Shoebox"));
        assert!(root.join("Gallery").join("library.sqlite").is_file());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn without_a_former_folder_the_new_one_is_used() {
        let root = scratch("fresh");
        assert_eq!(
            adopt_former_folder(&root.join("Gallery"), &root.join("Shoebox")),
            root.join("Shoebox")
        );
        assert!(!root.join("Shoebox").exists());
        std::fs::remove_dir_all(root).unwrap();
    }
}
