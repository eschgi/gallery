//! What each platform does its own way.
//!
//! On Windows the Shell makes the thumbnails of what the core cannot decode itself: HEIC and HEIF (with Windows' HEIF
//! and HEVC extensions), RAW files (with the Raw Image Extension) and videos (Media Foundation). Elsewhere these get
//! no thumbnail yet; macOS's QuickLook and Linux's ffmpeg are for later (`docs/architecture.md`).

#[cfg(windows)]
mod windows;

use std::path::Path;

/// A thumbnail the system makes for a file, as RGBA, at most `max_edge` pixels on its long edge. `None` when the
/// system has no thumbnail for it.
pub fn system_thumbnail(path: &Path, max_edge: u32) -> Option<image::RgbaImage> {
    #[cfg(windows)]
    {
        windows::shell_thumbnail(path, max_edge)
    }
    #[cfg(not(windows))]
    {
        let _ = (path, max_edge);
        None
    }
}

/// Whether the computer runs on battery now. `false` where it cannot tell.
pub fn on_battery() -> bool {
    #[cfg(windows)]
    {
        windows::on_battery()
    }
    #[cfg(not(windows))]
    {
        false
    }
}
