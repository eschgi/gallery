//! Windows: the regional format, and the known folders with the names Explorer gives them in Windows' language
//! (*Bilder*, *Immagini*).

use std::ffi::{OsString, c_void};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};

use gallery_core::{SuggestedFolder, SuggestedFolderKind};
use windows::Win32::Globalization::GetUserDefaultLocaleName;
use windows::Win32::System::Com::{
    COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, CoTaskMemFree, CoUninitialize, IBindCtx,
};
use windows::Win32::UI::Shell::{
    FOLDERID_Pictures, FOLDERID_Videos, IShellItem, KF_FLAG_DEFAULT, SHCreateItemFromParsingName, SHGetKnownFolderItem,
    SIGDN_FILESYSPATH, SIGDN_NORMALDISPLAY,
};
use windows::core::{GUID, PCWSTR, PWSTR};

/// `LOCALE_NAME_MAX_LENGTH`, with the closing NUL.
const LOCALE_NAME_MAX_LENGTH: usize = 85;

/// The variables OneDrive sets to its folders: the one it started with, the personal one and the work or school one.
const ONE_DRIVE_VARIABLES: [&str; 3] = ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"];

/// The names OneDrive gives its pictures folder, in the languages Gallery speaks.
const ONE_DRIVE_PICTURES: [&str; 3] = ["Pictures", "Bilder", "Immagini"];

/// The user's regional format (*Settings → Time & language → Region*), which may differ from the display language.
pub fn region_locale() -> Option<String> {
    let mut buffer = [0u16; LOCALE_NAME_MAX_LENGTH];
    // SAFETY: the call writes at most the buffer's length, which it is given.
    let written = unsafe { GetUserDefaultLocaleName(&mut buffer) };
    // The count includes the closing NUL; 0 is a failure.
    let length = usize::try_from(written).ok()?.checked_sub(1)?;
    String::from_utf16(&buffer[..length])
        .ok()
        .filter(|name| !name.is_empty())
}

/// Pictures and Videos where the user keeps them, and OneDrive's pictures when it has a folder of its own for them.
/// Pictures moved into OneDrive (its backup of the PC's folders) are OneDrive's pictures.
pub fn suggested_folders() -> Vec<SuggestedFolder> {
    let _com = Com::initialize();
    let one_drive_roots = one_drive_roots();
    let in_one_drive = |path: &Path| one_drive_roots.iter().any(|root| path.starts_with(root));

    let mut folders = Vec::new();
    if let Some((path, display_name)) = known_folder(&FOLDERID_Pictures) {
        let kind = if in_one_drive(&path) {
            SuggestedFolderKind::OneDrivePictures
        } else {
            SuggestedFolderKind::Pictures
        };
        add(&mut folders, kind, &path, display_name);
    }
    if let Some((path, display_name)) = known_folder(&FOLDERID_Videos) {
        add(&mut folders, SuggestedFolderKind::Videos, &path, display_name);
    }
    for root in &one_drive_roots {
        let suggested = folders.iter().any(|folder: &SuggestedFolder| {
            folder.kind == SuggestedFolderKind::OneDrivePictures && Path::new(&folder.path).starts_with(root)
        });
        if suggested {
            continue;
        }
        if let Some(path) = ONE_DRIVE_PICTURES
            .iter()
            .map(|name| root.join(name))
            .find(|path| path.is_dir())
        {
            let display_name = display_name(&path).unwrap_or_else(|| file_name(&path));
            add(&mut folders, SuggestedFolderKind::OneDrivePictures, &path, display_name);
        }
    }
    folders
}

fn add(folders: &mut Vec<SuggestedFolder>, kind: SuggestedFolderKind, path: &Path, display_name: String) {
    let path = path.display().to_string();
    if !folders.iter().any(|folder| folder.path.eq_ignore_ascii_case(&path)) {
        folders.push(SuggestedFolder {
            kind,
            path,
            display_name,
        });
    }
}

/// OneDrive's folders on this PC, each once.
fn one_drive_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for variable in ONE_DRIVE_VARIABLES {
        let Some(root) = std::env::var_os(variable)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
        else {
            continue;
        };
        let known = roots
            .iter()
            .any(|known| known.as_os_str().eq_ignore_ascii_case(root.as_os_str()));
        if root.is_dir() && !known {
            roots.push(root);
        }
    }
    roots
}

/// A known folder's path and the name Explorer shows for it, when it exists.
fn known_folder(id: &GUID) -> Option<(PathBuf, String)> {
    // SAFETY: COM is initialized on this thread (`Com`); the strings the Shell returns are freed once copied.
    unsafe {
        let item: IShellItem = SHGetKnownFolderItem(id, KF_FLAG_DEFAULT, None).ok()?;
        let path = PathBuf::from(take_string(item.GetDisplayName(SIGDN_FILESYSPATH).ok()?)?);
        if !path.is_dir() {
            return None;
        }
        let display_name = item
            .GetDisplayName(SIGDN_NORMALDISPLAY)
            .ok()
            .and_then(|name| take_string(name))
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| file_name(&path));
        Some((path, display_name))
    }
}

/// The name Explorer shows for a folder: `desktop.ini` may give a localized one.
fn display_name(path: &Path) -> Option<String> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    // SAFETY: COM is initialized on this thread (`Com`); the path is NUL-terminated and outlives the call, and the
    // string the Shell returns is freed once copied.
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None::<&IBindCtx>).ok()?;
        let name = take_string(item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?)?;
        Some(name.to_string_lossy().into_owned())
    }
}

/// Copies a string the Shell allocated and frees it.
///
/// # Safety
/// `text` is null or a NUL-terminated string allocated with `CoTaskMemAlloc`, not used afterwards.
unsafe fn take_string(text: PWSTR) -> Option<OsString> {
    if text.is_null() {
        return None;
    }
    // SAFETY: as the caller promises.
    unsafe {
        let value = OsString::from_wide(text.as_wide());
        CoTaskMemFree(Some(text.0 as *const c_void));
        Some(value)
    }
}

fn file_name(path: &Path) -> String {
    path.file_name().map_or_else(
        || path.display().to_string(),
        |name| name.to_string_lossy().into_owned(),
    )
}

/// COM on this thread for as long as it lives, as the Shell wants it. A thread that has COM already in another mode
/// goes on with it.
struct Com {
    initialized: bool,
}

impl Com {
    fn initialize() -> Com {
        // SAFETY: balanced by `CoUninitialize` in `drop` when it succeeds.
        let result = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
        Com {
            initialized: result.is_ok(),
        }
    }
}

impl Drop for Com {
    fn drop(&mut self) {
        if self.initialized {
            // SAFETY: COM was initialized on this thread by `initialize`.
            unsafe { CoUninitialize() };
        }
    }
}
