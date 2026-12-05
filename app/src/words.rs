//! The few words the app shows itself, outside the UI: the menu of its icon in the notification area and the name of
//! the upload folder it makes, in the UI's language. They are the UI's own words (`ui/src/i18n/`), in English, German
//! and Italian.

pub struct Words {
    pub open: &'static str,
    pub receive: &'static str,
    pub quit: &'static str,
    pub tooltip_receiving: &'static str,
    /// The upload folder's name, in Pictures.
    pub upload_folder: &'static str,
}

const ENGLISH: Words = Words {
    open: "Open Shoebox",
    receive: "Receive from phone",
    quit: "Quit Shoebox",
    tooltip_receiving: "Shoebox · Receiving from phone",
    upload_folder: "From phone",
};
const GERMAN: Words = Words {
    open: "Shoebox öffnen",
    receive: "Vom Handy empfangen",
    quit: "Shoebox beenden",
    tooltip_receiving: "Shoebox · Empfängt vom Handy",
    upload_folder: "Vom Handy",
};
const ITALIAN: Words = Words {
    open: "Apri Shoebox",
    receive: "Ricevi dal telefono",
    quit: "Esci da Shoebox",
    tooltip_receiving: "Shoebox · Riceve dal telefono",
    upload_folder: "Dal telefono",
};

/// The words for the language setting: `en`, `de`, `it`, or `system` for Windows' first of them, English otherwise.
pub fn for_language(choice: &str) -> &'static Words {
    match choice {
        "en" => &ENGLISH,
        "de" => &GERMAN,
        "it" => &ITALIAN,
        _ => sys_locale::get_locales()
            .find_map(|locale| match primary(&locale).as_str() {
                "en" => Some(&ENGLISH),
                "de" => Some(&GERMAN),
                "it" => Some(&ITALIAN),
                _ => None,
            })
            .unwrap_or(&ENGLISH),
    }
}

fn primary(locale: &str) -> String {
    locale.split(['-', '_']).next().unwrap_or_default().to_ascii_lowercase()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speaks_the_chosen_language() {
        assert_eq!(for_language("de").upload_folder, "Vom Handy");
        assert_eq!(for_language("it").quit, "Esci da Shoebox");
        assert_eq!(for_language("en").receive, "Receive from phone");
        assert_eq!(primary("de_CH.UTF-8"), "de");
    }
}
