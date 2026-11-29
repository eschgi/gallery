//! Gallery in the notification area: its icon, which opens the window with a click, and its menu (*Open Gallery*,
//! *Receive from phone*, *Quit Gallery*). While it is there, closing the window keeps Gallery running, receiving and
//! watching; the Start menu and the icon bring the window back.

use std::panic::{AssertUnwindSafe, catch_unwind};

use gallery_core::ReceiveState;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::AppState;
use crate::words::{self, Words};

pub struct Tray {
    icon: TrayIcon<Wry>,
    open: MenuItem<Wry>,
    receive: CheckMenuItem<Wry>,
    quit: MenuItem<Wry>,
    words: std::sync::Mutex<&'static Words>,
}

/// Puts Gallery's icon in the notification area. `None` where the system has none (a Linux desktop without
/// AppIndicator): then closing the window quits Gallery, as nothing would bring it back.
pub fn create(app: &AppHandle, language: &str) -> Option<Tray> {
    let words = words::for_language(language);
    // A Linux tray that cannot load its library panics instead of failing.
    let built = catch_unwind(AssertUnwindSafe(|| -> tauri::Result<Tray> {
        let open = MenuItem::with_id(app, "open", words.open, true, None::<&str>)?;
        let receive = CheckMenuItem::with_id(app, "receive", words.receive, true, false, None::<&str>)?;
        let quit = MenuItem::with_id(app, "quit", words.quit, true, None::<&str>)?;
        let separator = PredefinedMenuItem::separator(app)?;
        let menu = Menu::with_items(app, &[&open, &receive, &separator, &quit])?;
        let mut builder = TrayIconBuilder::with_id("gallery")
            .tooltip("Gallery")
            .menu(&menu)
            .show_menu_on_left_click(false)
            .on_menu_event(|app, event| menu_event(app, event.id().as_ref()))
            .on_tray_icon_event(|tray, event| {
                if let TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                } = event
                {
                    crate::show_main_window(tray.app_handle());
                }
            });
        if let Some(icon) = app.default_window_icon() {
            builder = builder.icon(icon.clone());
        }
        let icon = builder.build(app)?;
        Ok(Tray {
            icon,
            open,
            receive,
            quit,
            words: std::sync::Mutex::new(words),
        })
    }));
    match built {
        Ok(Ok(tray)) => Some(tray),
        Ok(Err(error)) => {
            log::warn!("no icon in the notification area: {error}");
            None
        }
        Err(_) => {
            log::warn!("no icon in the notification area: the system offers none");
            None
        }
    }
}

fn menu_event(app: &AppHandle, id: &str) {
    match id {
        "open" => crate::show_main_window(app),
        "receive" => {
            let app = app.clone();
            std::thread::spawn(move || {
                let Some(state) = app.try_state::<AppState>() else {
                    return;
                };
                let on = state.library.receive_status().state != ReceiveState::On;
                crate::set_receiving(&app, &state.library, on);
            });
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

impl Tray {
    /// Ticks *Receive from phone* and says so in the icon's tooltip.
    pub fn show_receiving(&self, on: bool) {
        let words = *self.words.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let _ = self.receive.set_checked(on);
        let _ = self
            .icon
            .set_tooltip(Some(if on { words.tooltip_receiving } else { "Gallery" }));
    }

    /// The menu in the language the UI speaks now.
    pub fn set_language(&self, language: &str, receiving: bool) {
        let words = words::for_language(language);
        *self.words.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = words;
        let _ = self.open.set_text(words.open);
        let _ = self.receive.set_text(words.receive);
        let _ = self.quit.set_text(words.quit);
        self.show_receiving(receiving);
    }
}
