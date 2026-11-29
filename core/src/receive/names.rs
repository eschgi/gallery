//! The name a received file takes: the phone's own name, made safe for NTFS, exFAT and ext4 alike, and numbered when
//! the folder holds that name already.

use crate::files;

/// The longest name NTFS, exFAT and ext4 all take, in UTF-8 bytes.
const MAX_NAME_BYTES: usize = 255;

/// Windows' device names, which no file may be called, whatever its extension.
const DEVICE_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "COM¹", "COM²",
    "COM³", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9", "LPT¹", "LPT²", "LPT³",
];

/// A phone's file name made safe inside its folder: no folders, no control characters and none that turn text around
/// (which make `exe.pdf` of `fdp.exe`), none of `\/:*?"<>|`, no leading dot (a hidden name), no trailing dot or space,
/// no device name, at most 255 bytes with its extension kept. A photo's or a video's name without such an extension
/// takes the one its media type says, when it says one; any other name without an extension too.
pub(crate) fn sanitize(name: &str, media_type: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let mut clean: String = last
        .chars()
        .filter(|c| !c.is_control() && !turns_text(*c))
        .map(|c| if "\\/:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    clean = clean
        .trim()
        .trim_start_matches('.')
        .trim_end_matches(['.', ' '])
        .to_string();
    let missing = if files::kind_of(&clean).is_some() {
        None
    } else if let Some(extension) = extension_for(media_type) {
        Some(extension)
    } else if files::extension(&clean).is_empty() {
        other_extension_for(media_type)
    } else {
        None
    };
    if let Some(extension) = missing {
        clean = if clean.is_empty() {
            format!("{}.{extension}", default_stem(media_type))
        } else {
            format!("{clean}.{extension}")
        };
    }
    let (stem, extension) = split_extension(&clean);
    if stem.is_empty() {
        clean = format!("{}{extension}", default_stem(media_type));
    } else if is_device_name(stem) {
        clean = format!("_{clean}");
    }
    truncate(&clean)
}

/// The n-th name to try when the first is taken: `IMG_1 (2).jpg`, still at most 255 bytes.
pub(crate) fn numbered(name: &str, n: u32) -> String {
    if n <= 1 {
        return name.to_string();
    }
    let (stem, extension) = split_extension(name);
    let suffix = format!(" ({n}){extension}");
    let room = MAX_NAME_BYTES.saturating_sub(suffix.len());
    format!("{}{suffix}", cut(stem, room))
}

/// The stem and the extension with its dot: `IMG_1.jpg` is `IMG_1` and `.jpg`. A name of a dot and letters alone has
/// no extension.
pub(crate) fn split_extension(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    }
}

/// Whether two names are the same name on NTFS and exFAT, which ignore case.
pub(crate) fn same_name(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

fn default_stem(media_type: &str) -> &'static str {
    if media_type.starts_with("video/") {
        "video"
    } else if media_type.starts_with("image/") {
        "photo"
    } else {
        "file"
    }
}

/// The marks that make text run right to left, or back, in the middle of a name.
fn turns_text(c: char) -> bool {
    matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}

/// The extension of a file that is no photo or video, for a name that has none.
fn other_extension_for(media_type: &str) -> Option<&'static str> {
    let extension = match media_type.split(';').next().unwrap_or_default().trim() {
        "application/pdf" => "pdf",
        "text/plain" => "txt",
        "text/csv" => "csv",
        "text/vcard" | "text/x-vcard" => "vcf",
        "text/calendar" => "ics",
        "application/zip" => "zip",
        "application/msword" => "doc",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => "docx",
        "application/vnd.ms-excel" => "xls",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => "xlsx",
        "application/vnd.ms-powerpoint" => "ppt",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation" => "pptx",
        "audio/mpeg" => "mp3",
        "audio/mp4" | "audio/x-m4a" => "m4a",
        "audio/wav" | "audio/x-wav" => "wav",
        _ => return None,
    };
    Some(extension)
}

fn extension_for(media_type: &str) -> Option<&'static str> {
    let extension = match media_type.split(';').next().unwrap_or_default().trim() {
        "image/jpeg" | "image/jpg" | "image/pjpeg" => "jpg",
        "image/heic" | "image/heic-sequence" => "heic",
        "image/heif" | "image/heif-sequence" => "heif",
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "image/bmp" => "bmp",
        "image/tiff" => "tif",
        "image/dng" | "image/x-adobe-dng" => "dng",
        "video/mp4" => "mp4",
        "video/quicktime" => "mov",
        "video/3gpp" => "3gp",
        "video/3gpp2" => "3g2",
        "video/webm" => "webm",
        "video/x-matroska" => "mkv",
        "video/x-msvideo" => "avi",
        "video/x-m4v" => "m4v",
        _ => return None,
    };
    Some(extension)
}

fn is_device_name(stem: &str) -> bool {
    // Windows reads `CON.tar.gz` and `CON .jpg` as the device too.
    let first = stem.split('.').next().unwrap_or_default().trim_end();
    DEVICE_NAMES.iter().any(|device| device.eq_ignore_ascii_case(first))
}

/// The name at most 255 bytes long, on a character boundary, its extension kept when it is a short one.
fn truncate(name: &str) -> String {
    if name.len() <= MAX_NAME_BYTES {
        return name.to_string();
    }
    let (stem, extension) = split_extension(name);
    if extension.len() <= 16 {
        let room = MAX_NAME_BYTES - extension.len();
        format!("{}{extension}", cut(stem, room))
    } else {
        cut(name, MAX_NAME_BYTES).to_string()
    }
}

/// The longest start of `text` of at most `bytes` bytes that ends on a character boundary.
fn cut(text: &str, bytes: usize) -> &str {
    if text.len() <= bytes {
        return text;
    }
    let mut end = bytes;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_a_plain_name() {
        assert_eq!(sanitize("IMG_4826.HEIC", "image/heic"), "IMG_4826.HEIC");
        assert_eq!(
            sanitize("PXL_20261128_164100123.mp4", "video/mp4"),
            "PXL_20261128_164100123.mp4"
        );
    }

    #[test]
    fn takes_the_last_part_of_a_path_and_drops_what_windows_forbids() {
        assert_eq!(sanitize("../../Windows/evil.jpg", "image/jpeg"), "evil.jpg");
        assert_eq!(sanitize("C:\\temp\\a.jpg", "image/jpeg"), "a.jpg");
        assert_eq!(sanitize("a:b*c?\"d<e>f|.jpg", "image/jpeg"), "a_b_c__d_e_f_.jpg");
        assert_eq!(sanitize("tab\there\u{0}.jpg", "image/jpeg"), "tabhere.jpg");
    }

    #[test]
    fn no_hidden_name_and_no_trailing_dot_or_space() {
        assert_eq!(sanitize(".hidden.jpg", "image/jpeg"), "hidden.jpg");
        assert_eq!(sanitize("photo.jpg. . ", "image/jpeg"), "photo.jpg");
        assert_eq!(sanitize("  spaced.png  ", "image/png"), "spaced.png");
    }

    #[test]
    fn device_names_get_an_underscore() {
        assert_eq!(sanitize("CON.jpg", "image/jpeg"), "_CON.jpg");
        assert_eq!(sanitize("lpt1.mov", "video/quicktime"), "_lpt1.mov");
        assert_eq!(sanitize("CONSOLE.jpg", "image/jpeg"), "CONSOLE.jpg");
    }

    #[test]
    fn a_missing_extension_comes_from_the_media_type() {
        assert_eq!(sanitize("1000012345", "image/jpeg"), "1000012345.jpg");
        assert_eq!(sanitize("", "video/quicktime"), "video.mov");
        assert_eq!(sanitize("...", "image/heic"), "photo.heic");
        assert_eq!(sanitize("clip", "application/octet-stream"), "clip");
    }

    #[test]
    fn any_other_file_keeps_its_name_and_gets_an_extension_only_when_it_has_none() {
        assert_eq!(sanitize("Boarding pass.pdf", "application/pdf"), "Boarding pass.pdf");
        assert_eq!(sanitize("Ticket", "application/pdf"), "Ticket.pdf");
        assert_eq!(sanitize("Report.PDF", "application/pdf"), "Report.PDF");
        assert_eq!(sanitize("", "application/pdf"), "file.pdf");
        assert_eq!(sanitize("notes.txt", ""), "notes.txt");
        assert_eq!(sanitize("setup.exe", "application/x-msdownload"), "setup.exe");
        assert_eq!(sanitize("", ""), "file");
    }

    #[test]
    fn no_mark_turns_the_name_around() {
        // Shown as `invoiceexe.pdf` with the mark; it is a program.
        assert_eq!(sanitize("invoice\u{202E}fdp.exe", ""), "invoicefdp.exe");
        assert_eq!(sanitize("a\u{2067}b.txt", "text/plain"), "ab.txt");
    }

    #[test]
    fn a_long_name_keeps_its_extension_within_255_bytes() {
        let long = format!("{}.jpeg", "ä".repeat(200));
        let clean = sanitize(&long, "image/jpeg");
        assert!(clean.len() <= MAX_NAME_BYTES);
        assert!(clean.ends_with(".jpeg"));
        assert!(clean.starts_with('ä'));
    }

    #[test]
    fn numbers_a_taken_name() {
        assert_eq!(numbered("IMG_1.jpg", 1), "IMG_1.jpg");
        assert_eq!(numbered("IMG_1.jpg", 2), "IMG_1 (2).jpg");
        assert_eq!(numbered("archive", 3), "archive (3)");
        let long = format!("{}.jpg", "x".repeat(251));
        let second = numbered(&long, 2);
        assert_eq!(second.len(), MAX_NAME_BYTES);
        assert!(second.ends_with(" (2).jpg"));
    }

    #[test]
    fn names_differing_in_case_are_the_same() {
        assert!(same_name("IMG_1.JPG", "img_1.jpg"));
        assert!(!same_name("IMG_1.JPG", "IMG_2.JPG"));
    }
}
