//! Gallery's app: the window, the commands and events the UI uses, and the protocol that serves thumbnails. The library
//! itself is gallery-core's; this crate opens it, hands it to the UI and closes it at exit.

mod commands;
mod data_dir;
mod error;
mod navigation;
mod platform;
mod startup;
mod system_info;
mod thumbnail_protocol;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use gallery_core::{EventSink, Library, LibraryEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewWindowBuilder};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

/// What every command reaches: the library and the folder its data lives in.
pub(crate) struct AppState {
    pub library: Library,
    pub data_dir: PathBuf,
}

/// The events the UI listens to (`ui/src/api/tauriBackend.ts`).
const INDEX_STATUS_EVENT: &str = "index-status";
const LIBRARY_CHANGED_EVENT: &str = "library-changed";

/// How long the window waits for the UI to show it (`showWindow`) before it shows itself, so that a UI that failed to
/// start still shows something rather than nothing at all.
const SHOW_WINDOW_FALLBACK: Duration = Duration::from_secs(5);

pub fn run() {
    let data_dir = match data_dir::resolve() {
        Ok(data_dir) => data_dir,
        Err(error) => {
            startup::report_failure(&error, None);
            return;
        }
    };

    let mut builder = tauri::Builder::default();
    // A development build runs beside an installed Gallery: it keeps data of its own (`data_dir`), and two instances
    // are allowed.
    if !cfg!(debug_assertions) {
        builder = builder.plugin(tauri_plugin_single_instance::init(
            |app, _arguments, _working_directory| {
                focus_main_window(app);
            },
        ));
    }
    let setup_data_dir = data_dir.clone();
    let app = builder
        .plugin(logging(&data_dir))
        .register_asynchronous_uri_scheme_protocol("thumb", thumbnail_protocol::handle)
        .invoke_handler(tauri::generate_handler![
            commands::system_info,
            commands::settings,
            commands::set_settings,
            commands::library_folders,
            commands::pick_folder,
            commands::add_library_folders,
            commands::remove_library_folder,
            commands::rescan_library_folder,
            commands::count_folder,
            commands::index_status,
            commands::pause_indexing,
            commands::timeline,
            commands::item_details,
            commands::albums,
            commands::create_album,
            commands::add_to_album,
            commands::remove_from_album,
            commands::rename_album,
            commands::delete_album,
            commands::hide_folder_album,
            commands::copy_to,
            commands::move_to_recycle_bin,
            commands::reveal_in_explorer,
            commands::open_in_default_app,
            commands::thumbnail_cache,
            commands::clear_thumbnails,
            commands::open_data_folder,
            commands::open_licenses,
        ])
        .setup(move |app| {
            // Tauri panics on a setup that fails; Gallery says why and ends instead.
            if let Err(error) = setup(app, setup_data_dir.clone()) {
                log::error!("Gallery could not start: {error}");
                startup::report_failure(&error.to_string(), Some(&setup_data_dir));
                std::process::exit(1);
            }
            Ok(())
        })
        .build(tauri::generate_context!());

    match app {
        Ok(app) => app.run(|app, event| {
            if let RunEvent::Exit = event
                && let Some(state) = app.try_state::<AppState>()
            {
                log::info!("Gallery is closing");
                state.library.stop();
            }
        }),
        Err(error) => {
            log::error!("Gallery could not start: {error}");
            startup::report_failure(&error.to_string(), Some(&data_dir));
        }
    }
}

fn setup(app: &mut tauri::App, data_dir: PathBuf) -> Result<(), Box<dyn std::error::Error>> {
    log_panics();
    log::info!(
        "Gallery {} starting, its data in {}",
        app.package_info().version,
        data_dir.display()
    );

    let handle = app.handle().clone();
    let events: EventSink = Arc::new(move |event| forward(&handle, event));
    let library = Library::open(&data_dir, events)?;
    match library.library_folders() {
        Ok(folders) => {
            for folder in folders {
                allow_originals(app.handle(), Path::new(&folder.path));
            }
        }
        Err(error) => log::warn!("the library folders could not be read: {error}"),
    }

    app.manage(thumbnail_protocol::ThumbnailServer::start(library.clone()));
    app.manage(AppState {
        library: library.clone(),
        data_dir: data_dir.clone(),
    });

    let window_config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .ok_or("tauri.conf.json declares no window `main`")?
        .clone();
    let dev_url = app.config().build.dev_url.clone();
    let window = WebviewWindowBuilder::from_config(app.handle(), &window_config)?
        // The WebView keeps its cache and storage beside the library, so that a portable Gallery writes nothing to the
        // profile and an uninstall that removes the data leaves nothing behind.
        .data_directory(data_dir.join("webview"))
        // F5, Ctrl+R, Ctrl+P and Ctrl+F are the browser's and do nothing useful in Gallery; a development build keeps
        // them for reloading.
        .browser_accelerator_keys(cfg!(debug_assertions))
        .general_autofill_enabled(false)
        // The window shows Gallery's own pages alone; a map link opens in the browser.
        .on_navigation(move |url| navigation::navigation(url, dev_url.as_ref()))
        .on_new_window(navigation::new_window)
        .build()?;

    std::thread::Builder::new()
        .name("show-window-fallback".into())
        .spawn(move || {
            std::thread::sleep(SHOW_WINDOW_FALLBACK);
            if !window.is_visible().unwrap_or(true) {
                log::warn!("the UI did not show the window within {SHOW_WINDOW_FALLBACK:?}; showing it");
                let _ = window.show();
            }
        })?;

    library.start();
    Ok(())
}

/// The log: `logs\gallery.log` in the data folder, a few files of a megabyte kept; the console too in a development
/// build.
fn logging(data_dir: &Path) -> tauri::plugin::TauriPlugin<tauri::Wry> {
    let mut builder = tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::Folder {
            path: data_dir.join("logs"),
            file_name: Some("gallery".into()),
        }))
        .max_file_size(1_000_000)
        .rotation_strategy(RotationStrategy::KeepSome(3))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .level(log::LevelFilter::Warn)
        .level_for("gallery_core", log::LevelFilter::Info)
        .level_for("gallery_app", log::LevelFilter::Info);
    if cfg!(debug_assertions) {
        builder = builder
            .target(Target::new(TargetKind::Stdout))
            .level_for("gallery_core", log::LevelFilter::Debug)
            .level_for("gallery_app", log::LevelFilter::Debug);
    }
    builder.build()
}

/// A panic is written to the log too: a release build has no console to print it to.
fn log_panics() {
    let print = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("{info}");
        print(info);
    }));
}

/// Passes what the library tells on to the UI.
fn forward(app: &AppHandle, event: LibraryEvent) {
    let sent = match event {
        LibraryEvent::Status(status) => app.emit(INDEX_STATUS_EVENT, status),
        LibraryEvent::Changed(change) => app.emit(LIBRARY_CHANGED_EVENT, change),
    };
    if let Err(error) = sent {
        log::warn!("an event could not be sent to the window: {error}");
    }
}

/// Lets the asset protocol serve the originals in a library folder and all its subfolders, the WebView's way to show a
/// photo and play a video. Nothing outside the library folders is served. The folder is allowed as given and, should
/// it reach elsewhere through a link, as it resolves, since the protocol resolves what it is asked for.
pub(crate) fn allow_originals(app: &AppHandle, folder: &Path) {
    let scope = app.asset_protocol_scope();
    if let Err(error) = scope.allow_directory(folder, true) {
        log::warn!("the asset protocol cannot serve {}: {error}", folder.display());
    }
    if let Ok(resolved) = std::fs::canonicalize(folder)
        && resolved != folder
    {
        let _ = scope.allow_directory(&resolved, true);
    }
}

/// A second start of Gallery brings the running one to the front instead.
fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}
