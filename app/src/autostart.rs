//! Starting with Windows (Settings, *Window*): the current user's startup entry, which runs `Gallery.exe --background`
//! at sign-in. Windows' own *Startup apps* lists it and can switch it off there, and what Gallery shows follows Windows.
//! Only an installed Gallery offers it: not a portable copy, a development build, one whose data folder
//! `GALLERY_DATA_DIR` names, or Gallery off Windows.

use std::path::Path;

use serde::Serialize;

use crate::platform;

/// The argument Windows starts Gallery with: in the notification area, without its window.
pub const BACKGROUND_ARGUMENT: &str = "--background";

/// The entry's name among the current user's startup entries.
const ENTRY_NAME: &str = "Gallery";

/// Whether Gallery starts with Windows, as Settings shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupState {
    /// Whether this Gallery can start with Windows at all.
    pub available: bool,
    /// Whether it does: its entry is there, runs this program, and Windows has not switched it off.
    pub enabled: bool,
}

pub fn state() -> StartupState {
    let available = available();
    StartupState {
        available,
        enabled: available && enabled(),
    }
}

/// Makes Gallery start with Windows, or not. Turned on here, it is on in Windows' *Startup apps* too.
pub fn set(on: bool) -> Result<StartupState, String> {
    if !available() {
        return Err("this Gallery does not start with Windows: it is portable or a development build".into());
    }
    let program = std::env::current_exe().map_err(|error| error.to_string())?;
    let command = on.then(|| command_for(&program));
    platform::set_startup_entry(ENTRY_NAME, command.as_deref()).map_err(|error| error.to_string())?;
    log::info!(
        "Gallery {} with Windows",
        if on { "starts" } else { "no longer starts" }
    );
    Ok(state())
}

fn available() -> bool {
    cfg!(windows)
        && !cfg!(debug_assertions)
        && !crate::data_dir::is_portable()
        && std::env::var_os(crate::data_dir::DATA_DIR_VARIABLE).is_none_or(|value| value.is_empty())
}

fn enabled() -> bool {
    let Ok(program) = std::env::current_exe() else {
        return false;
    };
    platform::startup_entry(ENTRY_NAME)
        .is_some_and(|entry| runs_program(&entry.command, &program) && approved(entry.approval.as_deref()))
}

/// The entry's command: the program, quoted, and `--background`.
fn command_for(program: &Path) -> String {
    format!("\"{}\" {BACKGROUND_ARGUMENT}", program.display())
}

/// Whether an entry's command runs this program: its program part, quoted or not, compared without case as Windows
/// compares paths. An entry left by a Gallery installed elsewhere is not this one's.
fn runs_program(command: &str, program: &Path) -> bool {
    let command = command.trim();
    let named = match command.strip_prefix('"') {
        Some(rest) => rest.split('"').next().unwrap_or_default(),
        None => command.split(' ').next().unwrap_or_default(),
    };
    !named.is_empty() && named.to_lowercase() == program.to_string_lossy().to_lowercase()
}

/// Whether Windows lets an entry run. *Startup apps* keeps a value for each entry it was asked about, whose first byte
/// is odd while the entry is switched off there; an entry it holds nothing for runs.
fn approved(approval: Option<&[u8]>) -> bool {
    approval
        .and_then(|bytes| bytes.first())
        .is_none_or(|first| first & 1 == 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_runs_this_program_in_the_background() {
        let program = Path::new(r"C:\Users\Anna\AppData\Local\Programs\Gallery\Gallery.exe");
        let command = command_for(program);
        assert_eq!(
            command,
            r#""C:\Users\Anna\AppData\Local\Programs\Gallery\Gallery.exe" --background"#
        );
        assert!(runs_program(&command, program));
        assert!(runs_program(
            r#""c:\users\anna\appdata\local\programs\gallery\GALLERY.EXE" --background"#,
            program
        ));
        assert!(runs_program(
            r"C:\Users\Anna\AppData\Local\Programs\Gallery\Gallery.exe",
            program
        ));
        assert!(!runs_program(r#""D:\Old\Gallery\Gallery.exe" --background"#, program));
        assert!(!runs_program("", program));
        assert!(!runs_program(r#""" --background"#, program));
    }

    #[test]
    fn windows_switch_decides_whether_the_entry_runs() {
        assert!(approved(None));
        assert!(approved(Some(&[2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])));
        assert!(approved(Some(&[6, 0, 0, 0])));
        assert!(!approved(Some(&[3, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8])));
        assert!(!approved(Some(&[7, 0, 0, 0])));
        assert!(approved(Some(&[])));
    }

    #[test]
    fn a_development_build_does_not_start_with_windows() {
        // Tests are development builds: nothing is offered, and nothing is written.
        assert_eq!(
            state(),
            StartupState {
                available: false,
                enabled: false
            }
        );
        assert!(set(true).is_err());
    }
}
