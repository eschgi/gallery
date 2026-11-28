//! What the UI learns of the system, for the first start, the language and *About*.

use std::path::Path;

use gallery_core::SystemInfo;

/// Taken when the system names no language at all.
const FALLBACK_LOCALE: &str = "en-US";

pub fn collect(version: String, data_dir: &Path) -> SystemInfo {
    let ui_languages = ui_languages();
    let region_locale = crate::platform::region_locale()
        .and_then(|locale| language_tag(&locale))
        .or_else(|| ui_languages.first().cloned())
        .unwrap_or_else(|| FALLBACK_LOCALE.to_owned());
    SystemInfo {
        version,
        platform: std::env::consts::OS.to_owned(),
        ui_languages,
        region_locale,
        data_dir: data_dir.display().to_string(),
        suggested_folders: crate::platform::suggested_folders(),
    }
}

/// The display languages, preferred first: Windows' list of them (`GetUserPreferredUILanguages`), `LANGUAGE` and the
/// locale variables elsewhere.
fn ui_languages() -> Vec<String> {
    let mut languages: Vec<String> = Vec::new();
    for language in sys_locale::get_locales().filter_map(|locale| language_tag(&locale)) {
        if !languages.contains(&language) {
            languages.push(language);
        }
    }
    if languages.is_empty() {
        languages.push(FALLBACK_LOCALE.to_owned());
    }
    languages
}

/// A locale as `Intl` takes it: `de_CH.UTF-8` → `de-CH`, Windows' `de-DE_phoneb` (a sort order) → `de-DE`; none for
/// `C`, `POSIX` and what is no language tag.
pub(crate) fn language_tag(locale: &str) -> Option<String> {
    let name = locale.split(['.', '@']).next()?.trim();
    let tag = if name.contains('-') {
        // Windows: what follows `_` is a sort order.
        name.split('_').next()?.to_owned()
    } else {
        name.replace('_', "-")
    };
    let valid = !tag.is_empty()
        && tag
            .split('-')
            .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric()))
        && tag
            .split('-')
            .next()
            .is_some_and(|language| language.chars().all(|c| c.is_ascii_alphabetic()));
    (valid && tag != "C" && tag != "POSIX").then_some(tag)
}

#[cfg(test)]
mod tests {
    use super::language_tag;

    #[test]
    fn turns_system_locales_into_language_tags() {
        assert_eq!(language_tag("de-CH").as_deref(), Some("de-CH"));
        assert_eq!(language_tag("de_CH.UTF-8").as_deref(), Some("de-CH"));
        assert_eq!(language_tag("it_IT@euro").as_deref(), Some("it-IT"));
        assert_eq!(language_tag("de-DE_phoneb").as_deref(), Some("de-DE"));
        assert_eq!(language_tag("sr-Latn-RS").as_deref(), Some("sr-Latn-RS"));
        assert_eq!(language_tag("en").as_deref(), Some("en"));
    }

    #[test]
    fn leaves_out_what_names_no_language() {
        assert_eq!(language_tag("C"), None);
        assert_eq!(language_tag("POSIX"), None);
        assert_eq!(language_tag("C.UTF-8"), None);
        assert_eq!(language_tag(""), None);
        assert_eq!(language_tag("de--CH"), None);
        assert_eq!(language_tag("1-2"), None);
    }
}
