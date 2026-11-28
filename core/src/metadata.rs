//! Reading an item's metadata: the first bytes and the headers of the file, never the whole of it, for its format,
//! its size as displayed, a video's length, the dates the date taken is chosen from, the camera and the place.

use std::cell::RefCell;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use nom_exif::{EntryValue, Exif, ExifTag, MediaKind, MediaParser, MediaSource, TrackInfoTag};

use crate::bmff;
use crate::files;
use crate::model::{CameraInfo, ItemKind, Location};
use crate::taken::{self, Found};

/// What reading a file found.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Metadata {
    pub format: String,
    /// As displayed, the orientation applied.
    pub width: Option<u32>,
    pub height: Option<u32>,
    /// The EXIF orientation to apply when the core decodes the file itself.
    pub orientation: u8,
    pub duration_ms: Option<u32>,
    pub found: Found,
    pub camera: Option<CameraInfo>,
    pub location: Option<Location>,
}

thread_local! {
    /// `nom-exif`'s parser keeps its buffer from one file to the next.
    static PARSER: RefCell<MediaParser> = RefCell::new(MediaParser::new());
}

/// Reads a file's metadata. Only failing to open or read the file is an error: metadata that cannot be parsed is
/// metadata not found.
pub(crate) fn read(path: &Path, kind: ItemKind) -> io::Result<Metadata> {
    let name = path.file_name().and_then(|name| name.to_str()).unwrap_or_default();
    let mut file = File::open(path)?;
    let mut head = [0; 64];
    let head_length = read_up_to(&mut file, &mut head)?;
    let head = &head[..head_length];
    let format = files::format_by_content(head, name);
    let mut metadata = Metadata {
        format: format.clone(),
        width: None,
        height: None,
        orientation: 1,
        duration_ms: None,
        found: Found::default(),
        camera: None,
        location: None,
    };
    if files::is_iso_video(&format) {
        if let Some(video) = bmff::read_video(&mut file)? {
            metadata.width = video.width;
            metadata.height = video.height;
            metadata.duration_ms = video.duration_ms;
            metadata.found.quicktime_creation_date = video.creation_date;
            metadata.found.movie_header = video.movie_header_time;
            metadata.location = video.location;
            if video.make.is_some() || video.model.is_some() {
                metadata.camera = Some(CameraInfo {
                    make: video.make,
                    model: video.model,
                    ..CameraInfo::default()
                });
            }
        }
    } else if matches!(format.as_str(), "WebM" | "MKV") {
        // Matroska's date is when the file was made, not when it was filmed: the file name or the modified time tell
        // the date taken instead.
        file.seek(SeekFrom::Start(0))?;
        if let Some(track) = parse_track(&mut file) {
            let number = |tag| track.get(tag).and_then(EntryValue::try_as_integer);
            metadata.width = number(TrackInfoTag::Width).and_then(|value| u32::try_from(value).ok());
            metadata.height = number(TrackInfoTag::Height).and_then(|value| u32::try_from(value).ok());
            metadata.duration_ms = number(TrackInfoTag::DurationMs).and_then(|value| u32::try_from(value).ok());
        }
    } else if kind == ItemKind::Photo {
        read_image(&mut file, head, &mut metadata)?;
    }
    metadata.width = metadata.width.filter(|width| *width > 0);
    metadata.height = metadata.height.filter(|height| *height > 0);
    if metadata.width.is_none() || metadata.height.is_none() {
        metadata.width = None;
        metadata.height = None;
    }
    Ok(metadata)
}

fn read_image(file: &mut File, head: &[u8], metadata: &mut Metadata) -> io::Result<()> {
    let format = metadata.format.clone();
    let exif = if matches!(format.as_str(), "GIF" | "BMP") {
        None
    } else {
        file.seek(SeekFrom::Start(0))?;
        parse_exif(file)
    };
    let orientation = exif
        .as_ref()
        .and_then(|exif| exif.get(ExifTag::Orientation))
        .and_then(EntryValue::try_as_integer)
        .and_then(|value| u8::try_from(value).ok())
        .filter(|value| (1..=8).contains(value))
        .unwrap_or(1);
    let exif_size = |main: bool| {
        let (width_tag, height_tag) = if main {
            (ExifTag::ImageWidth, ExifTag::ImageHeight)
        } else {
            (ExifTag::ExifImageWidth, ExifTag::ExifImageHeight)
        };
        let exif = exif.as_ref()?;
        let width = u32::try_from(exif.get(width_tag)?.try_as_integer()?).ok()?;
        let height = u32::try_from(exif.get(height_tag)?.try_as_integer()?).ok()?;
        Some((width, height))
    };

    // The size as stored, and whether the orientation still turns it.
    let (stored, turned_by_orientation) = match format.as_str() {
        "JPEG" => (jpeg_size(file)?, true),
        "PNG" | "GIF" | "BMP" | "WebP" => (header_size(head, &format), true),
        "TIFF" => (exif_size(true), true),
        "HEIC" | "HEIF" | "AVIF" => {
            file.seek(SeekFrom::Start(0))?;
            match bmff::read_heif_size(file)? {
                // HEIF turns its images by its own properties, which the size already has; its EXIF orientation is
                // for information only.
                Some(size) => (Some(size), false),
                None => (exif_size(false), true),
            }
        }
        _ => (exif_size(false), true),
    };
    if let Some((width, height)) = stored {
        let quarter_turn = turned_by_orientation && orientation >= 5;
        let (width, height) = if quarter_turn { (height, width) } else { (width, height) };
        metadata.width = Some(width);
        metadata.height = Some(height);
    }
    metadata.orientation = if files::is_heif(&format) { 1 } else { orientation };

    let Some(exif) = exif else {
        return Ok(());
    };
    metadata.found.exif_original = exif_date(
        &exif,
        ExifTag::DateTimeOriginal,
        ExifTag::OffsetTimeOriginal,
        ExifTag::SubSecTimeOriginal,
    );
    metadata.found.exif_digitized = exif_date(
        &exif,
        ExifTag::CreateDate,
        ExifTag::OffsetTimeDigitized,
        ExifTag::SubSecTimeDigitized,
    );
    let camera = CameraInfo {
        make: text(&exif, ExifTag::Make),
        model: text(&exif, ExifTag::Model),
        lens: text(&exif, ExifTag::LensModel),
        f_number: exif
            .get(ExifTag::FNumber)
            .and_then(EntryValue::try_as_float)
            .map(round_2)
            .filter(|f| *f > 0.0),
        exposure_time: exif.get(ExifTag::ExposureTime).and_then(exposure_time),
        iso: exif
            .get(ExifTag::ISOSpeedRatings)
            .and_then(first_integer)
            .and_then(|iso| u32::try_from(iso).ok()),
        focal_length_mm: exif
            .get(ExifTag::FocalLength)
            .and_then(EntryValue::try_as_float)
            .map(round_2)
            .filter(|focal_length| *focal_length > 0.0),
    };
    if camera != CameraInfo::default() {
        metadata.camera = Some(camera);
    }
    metadata.location = exif.gps_info().and_then(|gps| {
        let latitude = gps.latitude_decimal()?;
        let longitude = gps.longitude_decimal()?;
        let valid = latitude.is_finite()
            && longitude.is_finite()
            && latitude.abs() <= 90.0
            && longitude.abs() <= 180.0
            && (latitude != 0.0 || longitude != 0.0);
        valid.then(|| Location {
            latitude,
            longitude,
            altitude_m: gps.altitude_meters().filter(|m| m.is_finite()),
        })
    });
    Ok(())
}

fn parse_exif(file: &mut File) -> Option<Exif> {
    let source = MediaSource::seekable(file).ok()?;
    if source.kind() != MediaKind::Image {
        return None;
    }
    PARSER.with(|parser| parser.borrow_mut().parse_exif(source).ok().map(Exif::from))
}

fn parse_track(file: &mut File) -> Option<nom_exif::TrackInfo> {
    let source = MediaSource::seekable(file).ok()?;
    if source.kind() != MediaKind::Track {
        return None;
    }
    PARSER.with(|parser| parser.borrow_mut().parse_track(source).ok())
}

fn exif_date(exif: &Exif, date_tag: ExifTag, offset_tag: ExifTag, sub_seconds_tag: ExifTag) -> Option<taken::ExifDate> {
    // `nom-exif` puts one of the offsets on every date; the offset that belongs to this date is read here instead.
    let wall_clock = exif.get(date_tag)?.as_datetime()?.into_naive();
    let offset = exif
        .get(offset_tag)
        .and_then(EntryValue::as_str)
        .or_else(|| exif.get(ExifTag::OffsetTime).and_then(EntryValue::as_str));
    let sub_seconds = exif.get(sub_seconds_tag).and_then(EntryValue::as_str);
    taken::exif_date(wall_clock, offset, sub_seconds)
}

fn text(exif: &Exif, tag: ExifTag) -> Option<String> {
    let text = exif
        .get(tag)?
        .as_str()?
        .trim_matches(|c: char| c == '\0' || c.is_whitespace());
    (!text.is_empty()).then(|| text.to_string())
}

fn first_integer(value: &EntryValue) -> Option<i64> {
    value
        .try_as_integer()
        .or_else(|| {
            value
                .as_u16_slice()
                .and_then(|values| values.first())
                .map(|value| i64::from(*value))
        })
        .or_else(|| {
            value
                .as_u32_slice()
                .and_then(|values| values.first())
                .map(|value| i64::from(*value))
        })
        .filter(|value| *value > 0)
}

fn round_2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// An exposure time as photographers write it: `1/250` below a second, `2.5` from a second on.
fn exposure_time(value: &EntryValue) -> Option<String> {
    let rational = value.as_urational()?;
    let (numerator, denominator) = (rational.numerator(), rational.denominator());
    if numerator == 0 || denominator == 0 {
        return None;
    }
    if numerator < denominator {
        if denominator % numerator == 0 {
            return Some(format!("1/{}", denominator / numerator));
        }
        let seconds = f64::from(numerator) / f64::from(denominator);
        let reciprocal = 1.0 / seconds;
        if (reciprocal - reciprocal.round()).abs() < 0.05 * reciprocal {
            return Some(format!("1/{}", reciprocal.round()));
        }
        return Some(trimmed(seconds));
    }
    Some(trimmed(f64::from(numerator) / f64::from(denominator)))
}

fn trimmed(value: f64) -> String {
    let text = format!("{value:.1}");
    text.strip_suffix(".0").map(String::from).unwrap_or(text)
}

/// Reads as much of `buffer` as the file has.
fn read_up_to(file: &mut File, buffer: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0;
    while filled < buffer.len() {
        match file.read(&mut buffer[filled..]) {
            Ok(0) => break,
            Ok(read) => filled += read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
    Ok(filled)
}

/// A JPEG's size from its frame header, reached by skipping from marker to marker.
fn jpeg_size(file: &mut File) -> io::Result<Option<(u32, u32)>> {
    file.seek(SeekFrom::Start(2))?;
    for _ in 0..512 {
        let mut marker = [0; 2];
        if file.read_exact(&mut marker).is_err() {
            return Ok(None);
        }
        if marker[0] != 0xFF {
            return Ok(None);
        }
        let code = marker[1];
        if code == 0xFF {
            // Fill bytes before a marker.
            file.seek(SeekFrom::Current(-1))?;
            continue;
        }
        if code == 0x01 || (0xD0..=0xD7).contains(&code) {
            continue;
        }
        if code == 0xD9 || code == 0xDA {
            return Ok(None);
        }
        let mut length = [0; 2];
        file.read_exact(&mut length)?;
        let length = u16::from_be_bytes(length);
        if length < 2 {
            return Ok(None);
        }
        let is_frame = matches!(code, 0xC0..=0xCF) && !matches!(code, 0xC4 | 0xC8 | 0xCC);
        if is_frame {
            let mut frame = [0; 5];
            file.read_exact(&mut frame)?;
            let height = u32::from(u16::from_be_bytes([frame[1], frame[2]]));
            let width = u32::from(u16::from_be_bytes([frame[3], frame[4]]));
            return Ok((width > 0 && height > 0).then_some((width, height)));
        }
        file.seek(SeekFrom::Current(i64::from(length) - 2))?;
    }
    Ok(None)
}

/// The size of a PNG, GIF, BMP or WebP from its first bytes.
fn header_size(head: &[u8], format: &str) -> Option<(u32, u32)> {
    let u16_le = |offset: usize| {
        head.get(offset..offset + 2)
            .map(|b| u32::from(u16::from_le_bytes([b[0], b[1]])))
    };
    let u24_le = |offset: usize| {
        head.get(offset..offset + 3)
            .map(|b| u32::from_le_bytes([b[0], b[1], b[2], 0]))
    };
    let u32_be = |offset: usize| {
        head.get(offset..offset + 4)
            .map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    };
    let i32_le = |offset: usize| {
        head.get(offset..offset + 4)
            .map(|b| i32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    };
    match format {
        "PNG" => Some((u32_be(16)?, u32_be(20)?)),
        "GIF" => Some((u16_le(6)?, u16_le(8)?)),
        "BMP" => Some((i32_le(18)?.unsigned_abs(), i32_le(22)?.unsigned_abs())),
        "WebP" => match head.get(12..16)? {
            b"VP8 " => Some((u16_le(26)? & 0x3FFF, u16_le(28)? & 0x3FFF)),
            b"VP8L" => {
                let bits = head.get(21..25).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))?;
                Some(((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1))
            }
            b"VP8X" => Some((u24_le(24)? + 1, u24_le(27)? + 1)),
            _ => None,
        },
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use nom_exif::URational;

    #[test]
    fn writes_exposure_times_as_photographers_do() {
        let exposure =
            |numerator, denominator| exposure_time(&EntryValue::URational(URational::new(numerator, denominator)));
        assert_eq!(exposure(1, 250).as_deref(), Some("1/250"));
        assert_eq!(exposure(10, 2500).as_deref(), Some("1/250"));
        assert_eq!(exposure(1, 3).as_deref(), Some("1/3"));
        assert_eq!(exposure(3, 10).as_deref(), Some("0.3"));
        assert_eq!(exposure(16_666, 1_000_000).as_deref(), Some("1/60"));
        assert_eq!(exposure(5, 2).as_deref(), Some("2.5"));
        assert_eq!(exposure(30, 1).as_deref(), Some("30"));
        assert_eq!(exposure(0, 1), None);
    }

    #[test]
    fn reads_sizes_from_headers() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        png.extend_from_slice(&640u32.to_be_bytes());
        png.extend_from_slice(&480u32.to_be_bytes());
        assert_eq!(header_size(&png, "PNG"), Some((640, 480)));
        let gif = b"GIF89a\x80\x02\xe0\x01";
        assert_eq!(header_size(gif, "GIF"), Some((640, 480)));
    }
}
