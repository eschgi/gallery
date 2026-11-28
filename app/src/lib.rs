//! The Tauri app: Gallery's window, the commands and events its UI uses, and the protocols that serve thumbnails and
//! files.

pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("Gallery could not start");
}
