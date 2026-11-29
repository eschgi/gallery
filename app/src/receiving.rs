//! Receiving from a phone, as the app sets it up: the port (`docs/architecture.md`, *Ports*), the folders it starts
//! with (`Pictures\From phone` for photos and videos, `Downloads\From phone` for every other file), and the phone's
//! page, which the app serves from its own files (`ui/dist/phone`, built into the program).

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use gallery_core::{PageAsset, PageAssets, ReceiveSetup};
use tauri::AppHandle;

/// Gallery receives on 27330; a development build on 27331, so that it runs beside an installed Gallery.
pub const PORT: u16 = if cfg!(debug_assertions) { 27331 } else { 27330 };

pub fn setup(app: &AppHandle, language: &str) -> ReceiveSetup {
    let pictures = dirs::picture_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Pictures")))
        .unwrap_or_else(|| PathBuf::from("."));
    let downloads = dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Downloads")))
        .unwrap_or_else(|| PathBuf::from("."));
    let words = crate::words::for_language(language);
    ReceiveSetup {
        port: PORT,
        default_folder: pictures.join(words.upload_folder),
        default_files_folder: downloads.join(words.upload_folder),
        page: page_assets(app),
    }
}

/// The phone's page from the program's own files. A development build without them reads `ui/dist/phone` from the
/// source tree, once `npm run build` made it.
fn page_assets(app: &AppHandle) -> PageAssets {
    let resolver = app.asset_resolver();
    let on_disk = cfg!(debug_assertions).then(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../ui/dist/phone"));
    Arc::new(move |path: &str| {
        if let Some(asset) = resolver.get(format!("phone/{path}")) {
            return Some(PageAsset {
                bytes: asset.bytes,
                mime_type: asset.mime_type,
            });
        }
        let dir = on_disk.as_ref()?;
        let relative = Path::new(path);
        if !relative
            .components()
            .all(|component| matches!(component, Component::Normal(_)))
        {
            return None;
        }
        let bytes = std::fs::read(dir.join(relative)).ok()?;
        Some(PageAsset {
            bytes,
            mime_type: mime_type(path).to_string(),
        })
    })
}

fn mime_type(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or_default() {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "woff2" => "font/woff2",
        "json" => "application/json",
        _ => "application/octet-stream",
    }
}
