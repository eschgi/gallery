//! File names as Explorer sorts them: case and accents ignored at first, and numbers by their value, so that
//! `IMG_2.jpg` comes before `IMG_10.jpg` and `Über.jpg` among the u (`docs/architecture.md`, *Languages*).
//!
//! The key is stored with each item (`item.name_key`) and SQLite sorts it as bytes: the folded name, in which a run of
//! digits is written as the marker `0`, its count of significant digits and the digits, then a zero byte and the name
//! itself, which orders names that fold alike.

pub(crate) fn name_key(name: &str) -> Vec<u8> {
    let mut key = Vec::with_capacity(name.len() * 2 + 1);
    let mut chars = name.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() {
            let mut digits = String::from(c);
            while let Some(&next) = chars.peek() {
                if !next.is_ascii_digit() {
                    break;
                }
                digits.push(next);
                chars.next();
            }
            let significant = match digits.trim_start_matches('0') {
                "" => "0",
                significant => significant,
            };
            key.push(b'0');
            key.push(u8::try_from(significant.len()).unwrap_or(u8::MAX));
            key.extend_from_slice(significant.as_bytes());
        } else {
            for lower in c.to_lowercase() {
                push_folded(&mut key, lower);
            }
        }
    }
    key.push(0);
    key.extend_from_slice(name.as_bytes());
    key
}

/// Text with its case and accents folded, as the search compares it: `Über` is `uber`.
pub(crate) fn fold(text: &str) -> String {
    let mut bytes = Vec::with_capacity(text.len());
    for c in text.chars() {
        for lower in c.to_lowercase() {
            push_folded(&mut bytes, lower);
        }
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// A lowercase letter without its accents, as far as the Latin alphabets go.
fn push_folded(key: &mut Vec<u8>, c: char) {
    let base = match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => "a",
        'æ' => "ae",
        'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => "c",
        'ď' | 'đ' | 'ð' => "d",
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => "e",
        'ĝ' | 'ğ' | 'ġ' | 'ģ' => "g",
        'ĥ' | 'ħ' => "h",
        'ì' | 'í' | 'î' | 'ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => "i",
        'ĳ' => "ij",
        'ĵ' => "j",
        'ķ' => "k",
        'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => "l",
        'ñ' | 'ń' | 'ņ' | 'ň' | 'ŉ' => "n",
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => "o",
        'œ' => "oe",
        'ŕ' | 'ŗ' | 'ř' => "r",
        'ś' | 'ŝ' | 'ş' | 'š' | 'ș' => "s",
        'ß' => "ss",
        'ţ' | 'ť' | 'ŧ' | 'ț' => "t",
        'þ' => "th",
        'ù' | 'ú' | 'û' | 'ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => "u",
        'ŵ' => "w",
        'ý' | 'ÿ' | 'ŷ' => "y",
        'ź' | 'ż' | 'ž' => "z",
        _ => {
            let mut buffer = [0; 4];
            key.extend_from_slice(c.encode_utf8(&mut buffer).as_bytes());
            return;
        }
    };
    key.extend_from_slice(base.as_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sorted(names: &[&str]) -> Vec<String> {
        let mut names: Vec<&str> = names.to_vec();
        names.sort_by_key(|name| name_key(name));
        names.into_iter().map(String::from).collect()
    }

    #[test]
    fn numbers_by_their_value() {
        assert_eq!(
            sorted(&["IMG_10.jpg", "IMG_2.jpg", "IMG_1.jpg", "IMG_002b.jpg", "IMG_100.jpg"]),
            ["IMG_1.jpg", "IMG_2.jpg", "IMG_002b.jpg", "IMG_10.jpg", "IMG_100.jpg"]
        );
    }

    #[test]
    fn case_and_accents_ignored_at_first() {
        // `über` sorts as `uber`, before `Uhr`.
        assert_eq!(
            sorted(&["Zug.jpg", "über.jpg", "Apfel.jpg", "Uhr.jpg"]),
            ["Apfel.jpg", "über.jpg", "Uhr.jpg", "Zug.jpg"]
        );
        assert_eq!(sorted(&["b.jpg", "A.jpg", "a.jpg"]), ["A.jpg", "a.jpg", "b.jpg"]);
        assert_eq!(sorted(&["Straße.jpg", "Strasse.jpg"]), ["Strasse.jpg", "Straße.jpg"]);
    }

    #[test]
    fn folds_case_and_accents_for_the_search() {
        assert_eq!(fold("Über Straße"), "uber strasse");
        assert_eq!(fold("Città"), "citta");
        assert_eq!(fold("IMG_4807.MOV"), "img_4807.mov");
    }

    #[test]
    fn numbers_before_letters() {
        assert_eq!(sorted(&["b.jpg", "1.jpg", "a.jpg"]), ["1.jpg", "a.jpg", "b.jpg"]);
    }

    #[test]
    fn leading_zeros_do_not_count() {
        assert!(name_key("IMG_0009.jpg") < name_key("IMG_10.jpg"));
        assert_ne!(name_key("IMG_001.jpg"), name_key("IMG_1.jpg"));
    }
}
