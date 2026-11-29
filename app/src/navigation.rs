//! Where the window may go: its own pages alone. A link to a location's page on OpenStreetMap (*Open in a map* in the
//! viewer's details) opens in the system's browser instead, the one site Gallery sends the user to, and only when asked
//! (`docs/architecture.md`, *Privacy*); every other navigation and every new window is refused.

use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{Runtime, Url};

/// The map links' site.
const MAP_HOST: &str = "www.openstreetmap.org";

/// Whether the window may load `url`: the app's own pages (`tauri://localhost` on macOS and Linux,
/// `http://tauri.localhost` on Windows), an empty page, or a development build's dev server.
pub fn is_own_page(url: &Url, dev_url: Option<&Url>) -> bool {
    let own = match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        "about" => url.path() == "blank",
        _ => false,
    };
    own || (cfg!(debug_assertions) && dev_url.is_some_and(|dev_url| dev_url.origin() == url.origin()))
}

/// The window's navigation handler: its own pages, and nothing else.
pub fn navigation(url: &Url, dev_url: Option<&Url>) -> bool {
    if is_own_page(url, dev_url) {
        return true;
    }
    send_elsewhere(url);
    false
}

/// The window's handler of new windows (a link with `target="_blank"`, `window.open`): none is opened.
pub fn new_window<R: Runtime>(url: Url, _features: NewWindowFeatures) -> NewWindowResponse<R> {
    send_elsewhere(&url);
    NewWindowResponse::Deny
}

/// Opens a map link in the system's browser; anything else stays shut.
fn send_elsewhere(url: &Url) {
    if !is_map(url) {
        log::warn!("the window was kept from opening {url}");
        return;
    }
    if let Err(error) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>) {
        log::warn!("the browser could not be asked to open {url}: {error}");
    }
}

/// A page of OpenStreetMap, over HTTPS, without credentials or a port of its own.
fn is_map(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some(MAP_HOST)
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> Url {
        text.parse().expect("a valid URL")
    }

    #[test]
    fn keeps_the_window_on_its_own_pages() {
        assert!(is_own_page(&url("tauri://localhost/index.html"), None));
        assert!(is_own_page(&url("http://tauri.localhost/"), None));
        assert!(is_own_page(&url("about:blank"), None));
        assert!(!is_own_page(
            &url("https://www.openstreetmap.org/?mlat=46.5&mlon=8"),
            None
        ));
        assert!(!is_own_page(&url("https://tauri.localhost.example.com/"), None));
        assert!(!is_own_page(&url("file:///C:/Windows/"), None));
        assert!(!is_own_page(&url("about:srcdoc"), None));
    }

    #[test]
    fn lets_a_development_build_load_its_dev_server_alone() {
        let dev_url = url("http://localhost:27320");
        assert_eq!(
            is_own_page(&url("http://localhost:27320/src/main.tsx"), Some(&dev_url)),
            cfg!(debug_assertions)
        );
        assert!(!is_own_page(&url("http://localhost:8080/"), Some(&dev_url)));
    }

    #[test]
    fn opens_only_openstreetmap_in_the_browser() {
        assert!(is_map(&url(
            "https://www.openstreetmap.org/?mlat=46.5&mlon=8#map=14/46.5/8"
        )));
        assert!(!is_map(&url("http://www.openstreetmap.org/")));
        assert!(!is_map(&url("https://www.openstreetmap.org.example.com/")));
        assert!(!is_map(&url("https://user@www.openstreetmap.org/")));
        assert!(!is_map(&url("https://www.openstreetmap.org:8443/")));
        assert!(!is_map(&url("https://example.com/www.openstreetmap.org")));
    }
}
