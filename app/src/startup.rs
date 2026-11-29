//! When Gallery cannot start: a message box that says so, in the language Windows speaks, since the UI that would put it
//! into words never came up. The only words the app itself shows, in English, German and Italian as the UI's are.

use std::path::Path;

struct Words {
    failed: &'static str,
    log: &'static str,
}

const ENGLISH: Words = Words {
    failed: "Gallery could not start.",
    log: "Details are in the log in",
};
const GERMAN: Words = Words {
    failed: "Gallery konnte nicht gestartet werden.",
    log: "Details stehen im Protokoll in",
};
const ITALIAN: Words = Words {
    failed: "Impossibile avviare Gallery.",
    log: "I dettagli sono nel registro in",
};

/// Shows why Gallery cannot start, with where its log is when the data folder is known, and writes it to the console.
pub fn report_failure(error: &str, data_dir: Option<&Path>) {
    let language = sys_locale::get_locale().unwrap_or_default();
    let words = words_for(&language);
    let mut text = format!("{}\n\n{error}", words.failed);
    if let Some(data_dir) = data_dir {
        text.push_str(&format!("\n\n{} {}", words.log, data_dir.join("logs").display()));
    }
    eprintln!("{text}");
    rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Error)
        .set_title("Gallery")
        .set_description(text)
        .set_buttons(rfd::MessageButtons::Ok)
        .show();
}

fn words_for(language: &str) -> &'static Words {
    let primary = language
        .split(['-', '_'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    match primary.as_str() {
        "de" => &GERMAN,
        "it" => &ITALIAN,
        _ => &ENGLISH,
    }
}

#[cfg(test)]
mod tests {
    use super::words_for;

    #[test]
    fn speaks_windows_language_or_english() {
        assert_eq!(words_for("de-CH").failed, "Gallery konnte nicht gestartet werden.");
        assert_eq!(words_for("it_IT.UTF-8").failed, "Impossibile avviare Gallery.");
        assert_eq!(words_for("fr-FR").failed, "Gallery could not start.");
        assert_eq!(words_for("").failed, "Gallery could not start.");
    }
}
