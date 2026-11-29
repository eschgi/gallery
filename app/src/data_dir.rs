//! Where Gallery keeps its library, its thumbnails, its log and the WebView's data (`docs/architecture.md`, *Where the
//! data lives*).

use std::path::PathBuf;

/// The variable that names a data folder of its own, for development and tests.
pub const DATA_DIR_VARIABLE: &str = "GALLERY_DATA_DIR";

/// The file beside the program that makes it portable.
const PORTABLE_MARKER: &str = "portable";

/// The data folder, created if need be:
///
/// - the folder `GALLERY_DATA_DIR` names, when it is set;
/// - `data` beside the program when an empty file named `portable` is there, for a USB stick;
/// - else `%LOCALAPPDATA%\Gallery` (`~/.local/share/Gallery`, `~/Library/Application Support/Gallery`), or
///   `Gallery Development` for a development build, so that it never opens the library of an installed Gallery.
pub fn resolve() -> Result<PathBuf, String> {
    let data_dir = match std::env::var_os(DATA_DIR_VARIABLE).filter(|value| !value.is_empty()) {
        Some(folder) => PathBuf::from(folder),
        None => match portable_data_dir() {
            Some(folder) => folder,
            None => {
                let local = dirs::data_local_dir().ok_or("the folder for local application data is unknown")?;
                local.join(if cfg!(debug_assertions) {
                    "Gallery Development"
                } else {
                    "Gallery"
                })
            }
        },
    };
    std::fs::create_dir_all(&data_dir)
        .map_err(|error| format!("the data folder {} could not be created: {error}", data_dir.display()))?;
    Ok(data_dir)
}

/// Whether this Gallery is portable: an empty file named `portable` beside the program.
pub fn is_portable() -> bool {
    portable_data_dir().is_some()
}

fn portable_data_dir() -> Option<PathBuf> {
    let program = std::env::current_exe().ok()?;
    let folder = program.parent()?;
    folder.join(PORTABLE_MARKER).is_file().then(|| folder.join("data"))
}
