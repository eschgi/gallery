//! What the app asks of the operating system itself: the regional format and the folders the first start suggests.
//! Windows asks Windows; elsewhere the locale variables and the XDG user folders stand in until macOS and Linux get
//! their turn.

use gallery_core::SuggestedFolder;

#[cfg(windows)]
mod windows;

/// The regional format dates and numbers follow, as the system names it (`de-CH`, `de_CH.UTF-8`).
pub fn region_locale() -> Option<String> {
    #[cfg(windows)]
    {
        windows::region_locale()
    }
    #[cfg(not(windows))]
    {
        ["LC_ALL", "LC_TIME", "LANG"]
            .into_iter()
            .find_map(|variable| std::env::var(variable).ok().filter(|value| !value.is_empty()))
    }
}

/// The folders the first start suggests, those that exist: Pictures and Videos, and OneDrive's pictures on Windows.
pub fn suggested_folders() -> Vec<SuggestedFolder> {
    #[cfg(windows)]
    {
        windows::suggested_folders()
    }
    #[cfg(not(windows))]
    {
        use gallery_core::SuggestedFolderKind;

        let mut folders: Vec<SuggestedFolder> = Vec::new();
        for (kind, folder) in [
            (SuggestedFolderKind::Pictures, dirs::picture_dir()),
            (SuggestedFolderKind::Videos, dirs::video_dir()),
        ] {
            let Some(folder) = folder.filter(|folder| folder.is_dir()) else {
                continue;
            };
            let path = folder.display().to_string();
            if folders.iter().any(|suggested| suggested.path == path) {
                continue;
            }
            let display_name = folder
                .file_name()
                .map_or_else(|| path.clone(), |name| name.to_string_lossy().into_owned());
            folders.push(SuggestedFolder {
                kind,
                path,
                display_name,
            });
        }
        folders
    }
}
