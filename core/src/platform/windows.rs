//! Windows: the Shell's thumbnails and the power state.

use std::ffi::c_void;
use std::mem::size_of;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

use windows::Win32::Foundation::SIZE;
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, DeleteObject, GetDC, GetDIBits, GetObjectW, HBITMAP,
    HGDIOBJ, ReleaseDC,
};
use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE, CoInitializeEx, IBindCtx};
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::UI::Shell::{
    IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_RESIZETOFIT,
};
use windows::core::PCWSTR;

/// The Shell's thumbnail of a file, as Explorer shows it, at most `max_edge` on its long edge.
pub fn shell_thumbnail(path: &Path, max_edge: u32) -> Option<image::RgbaImage> {
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let edge = i32::try_from(max_edge).ok()?;
    // SAFETY: plain Win32 and COM calls. The path is NUL-terminated and outlives the call, the bitmap is read through
    // a buffer of the size GetObjectW reported and deleted once read.
    unsafe {
        // The Shell wants an apartment-threaded COM. A thread that has COM already (RPC_E_CHANGED_MODE) can go on.
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        let factory: IShellItemImageFactory =
            SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None::<&IBindCtx>).ok()?;
        let bitmap = factory
            .GetImage(SIZE { cx: edge, cy: edge }, SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK)
            .ok()?;
        let image = read_bitmap(bitmap);
        let _ = DeleteObject(HGDIOBJ(bitmap.0));
        image.map(|image| fit(image, max_edge))
    }
}

/// Copies a 32-bit bitmap's pixels into an RGBA image, top row first.
unsafe fn read_bitmap(bitmap: HBITMAP) -> Option<image::RgbaImage> {
    let mut header = BITMAP::default();
    // SAFETY: `header` is a BITMAP of the size given.
    let read = unsafe {
        GetObjectW(
            HGDIOBJ(bitmap.0),
            size_of::<BITMAP>() as i32,
            Some(&mut header as *mut BITMAP as *mut c_void),
        )
    };
    if read == 0 || header.bmWidth <= 0 || header.bmHeight == 0 {
        return None;
    }
    let width = header.bmWidth;
    let height = header.bmHeight.abs();
    let mut info = BITMAPINFO::default();
    info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
    info.bmiHeader.biWidth = width;
    // A negative height asks for the rows top-down.
    info.bmiHeader.biHeight = -height;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB.0;
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    // SAFETY: the buffer holds `height` rows of `width` 32-bit pixels, as the header asks for.
    let lines = unsafe {
        let screen = GetDC(None);
        let lines = GetDIBits(
            screen,
            bitmap,
            0,
            height as u32,
            Some(pixels.as_mut_ptr() as *mut c_void),
            &mut info,
            DIB_RGB_COLORS,
        );
        ReleaseDC(None, screen);
        lines
    };
    if lines == 0 {
        return None;
    }
    // GDI gives BGRA. Most thumbnails leave the alpha at 0 although they are opaque: then it is made opaque.
    let opaque = pixels.chunks_exact(4).all(|pixel| pixel[3] == 0);
    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
        if opaque {
            pixel[3] = 255;
        }
    }
    image::RgbaImage::from_raw(width as u32, height as u32, pixels)
}

/// Scales an image down to `max_edge` on its long edge; the Shell may hand back a larger one.
fn fit(image: image::RgbaImage, max_edge: u32) -> image::RgbaImage {
    let (width, height) = image.dimensions();
    let long = width.max(height);
    if long <= max_edge {
        return image;
    }
    let scale = max_edge as f64 / long as f64;
    let new_width = ((width as f64 * scale).round() as u32).max(1);
    let new_height = ((height as f64 * scale).round() as u32).max(1);
    image::imageops::resize(&image, new_width, new_height, image::imageops::FilterType::Triangle)
}

/// Whether the computer runs on battery: Windows says its AC line is offline (0; 1 is online, 255 unknown).
pub fn on_battery() -> bool {
    let mut status = SYSTEM_POWER_STATUS::default();
    // SAFETY: `status` is a SYSTEM_POWER_STATUS the call fills.
    unsafe { GetSystemPowerStatus(&mut status).is_ok() && status.ACLineStatus == 0 }
}
