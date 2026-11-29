//! ISO base media files (MP4, MOV, HEIF), read for what the core needs: a video's dates, length, size and rotation,
//! and its camera and place from QuickTime's metadata; a HEIF image's size and rotation.
//!
//! Its own reader rather than `nom-exif`'s: that one cannot tell `com.apple.quicktime.creationdate` from the `mvhd`
//! creation time, which the date taken keeps apart, and leaves out a track's rotation and version 1 headers.

use std::io::{self, Read, Seek, SeekFrom};

use chrono::{DateTime, FixedOffset, NaiveDate, Utc};

use crate::model::Location;

/// What a video's boxes tell.
#[derive(Debug, Default, Clone, PartialEq)]
pub(crate) struct VideoInfo {
    /// QuickTime's `com.apple.quicktime.creationdate`, with its zone.
    pub creation_date: Option<DateTime<FixedOffset>>,
    /// The `mvhd` box's creation time, UTC by the standard; `None` when it is not set.
    pub movie_header_time: Option<DateTime<Utc>>,
    pub duration_ms: Option<u32>,
    /// As displayed: the track's rotation applied.
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub make: Option<String>,
    pub model: Option<String>,
    pub location: Option<Location>,
}

/// The most of one box read into memory.
const MAX_BOX_READ: u64 = 16 * 1024 * 1024;

/// Reads a video's metadata; `None` when it has no `moov` box.
pub(crate) fn read_video(file: &mut (impl Read + Seek)) -> io::Result<Option<VideoInfo>> {
    let end = file.seek(SeekFrom::End(0))?;
    let Some(moov) = places(file, 0, end)?.into_iter().find(|place| &place.kind == b"moov") else {
        return Ok(None);
    };
    let body = read_without_media(file, &moov, 0)?;
    Ok(Some(parse_moov(&body)))
}

/// A HEIF (or AVIF) image's size as displayed: the primary item's `ispe` with its `irot` applied.
pub(crate) fn read_heif_size(file: &mut (impl Read + Seek)) -> io::Result<Option<(u32, u32)>> {
    let end = file.seek(SeekFrom::End(0))?;
    let Some(meta) = places(file, 0, end)?.into_iter().find(|place| &place.kind == b"meta") else {
        return Ok(None);
    };
    if meta.body_length > MAX_BOX_READ {
        return Ok(None);
    }
    Ok(parse_heif_meta(&read_body(file, &meta)?))
}

/// Where a box is in the file.
struct Place {
    kind: [u8; 4],
    body_offset: u64,
    body_length: u64,
}

/// The boxes from `start` to `end` of the file, found by their headers alone, seeking over their bodies. A box that
/// runs past the end (a file cut short) ends there.
fn places(file: &mut (impl Read + Seek), start: u64, end: u64) -> io::Result<Vec<Place>> {
    let mut places = Vec::new();
    let mut offset = start;
    while offset + 8 <= end && places.len() < 4096 {
        file.seek(SeekFrom::Start(offset))?;
        let mut header = [0; 8];
        file.read_exact(&mut header)?;
        let mut size = u64::from(u32::from_be_bytes([header[0], header[1], header[2], header[3]]));
        let kind = [header[4], header[5], header[6], header[7]];
        let mut header_length = 8;
        if size == 1 {
            if offset + 16 > end {
                break;
            }
            let mut large = [0; 8];
            file.read_exact(&mut large)?;
            size = u64::from_be_bytes(large);
            header_length = 16;
        } else if size == 0 {
            size = end - offset;
        }
        if size < header_length {
            break;
        }
        let size = size.min(end - offset);
        places.push(Place {
            kind,
            body_offset: offset + header_length,
            body_length: size - header_length,
        });
        offset += size;
    }
    Ok(places)
}

fn read_body(file: &mut (impl Read + Seek), place: &Place) -> io::Result<Vec<u8>> {
    file.seek(SeekFrom::Start(place.body_offset))?;
    let mut body = vec![0; usize::try_from(place.body_length).unwrap_or(0)];
    file.read_exact(&mut body)?;
    Ok(body)
}

/// A box's body without the media of its tracks (`minf`, whose sample tables are the bulk of a long video's `moov`):
/// its `trak` and `mdia` boxes are put together again from the children kept, and any other child too large is left
/// out.
fn read_without_media(file: &mut (impl Read + Seek), place: &Place, depth: u32) -> io::Result<Vec<u8>> {
    let mut body = Vec::new();
    for child in places(file, place.body_offset, place.body_offset + place.body_length)? {
        let content = match &child.kind {
            b"minf" => continue,
            b"trak" | b"mdia" if depth < 3 => read_without_media(file, &child, depth + 1)?,
            _ if child.body_length <= MAX_BOX_READ => read_body(file, &child)?,
            _ => continue,
        };
        body.extend_from_slice(&u32::try_from(content.len() + 8).unwrap_or(u32::MAX).to_be_bytes());
        body.extend_from_slice(&child.kind);
        body.extend_from_slice(&content);
    }
    Ok(body)
}

/// One box within a body: its kind and its body.
struct IsoBox<'a> {
    kind: [u8; 4],
    body: &'a [u8],
}

/// The boxes one after another in `data`, as far as they are whole.
fn boxes(data: &[u8]) -> impl Iterator<Item = IsoBox<'_>> {
    let mut rest = data;
    std::iter::from_fn(move || {
        if rest.len() < 8 {
            return None;
        }
        let mut size = u64::from(be_u32(rest, 0)?);
        let kind = [rest[4], rest[5], rest[6], rest[7]];
        let mut header_length = 8;
        if size == 1 {
            size = be_u64(rest, 8)?;
            header_length = 16;
        } else if size == 0 {
            size = rest.len() as u64;
        }
        let size = usize::try_from(size).ok()?;
        if size < header_length || size > rest.len() {
            return None;
        }
        let found = IsoBox {
            kind,
            body: &rest[header_length..size],
        };
        rest = &rest[size..];
        Some(found)
    })
}

fn child<'a>(data: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(data).find(|found| &found.kind == kind).map(|found| found.body)
}

fn be_u16(data: &[u8], offset: usize) -> Option<u16> {
    let bytes = data.get(offset..offset + 2)?;
    Some(u16::from_be_bytes([bytes[0], bytes[1]]))
}

fn be_u32(data: &[u8], offset: usize) -> Option<u32> {
    let bytes = data.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn be_i32(data: &[u8], offset: usize) -> Option<i32> {
    be_u32(data, offset).map(|value| value as i32)
}

fn be_u64(data: &[u8], offset: usize) -> Option<u64> {
    let bytes = data.get(offset..offset + 8)?;
    let mut array = [0; 8];
    array.copy_from_slice(bytes);
    Some(u64::from_be_bytes(array))
}

fn parse_moov(moov: &[u8]) -> VideoInfo {
    let mut info = VideoInfo::default();
    if let Some(mvhd) = child(moov, b"mvhd") {
        parse_mvhd(mvhd, &mut info);
    }
    for trak in boxes(moov).filter(|found| &found.kind == b"trak") {
        if is_video_track(trak.body)
            && let Some(tkhd) = child(trak.body, b"tkhd")
            && let Some((width, height)) = parse_tkhd(tkhd)
        {
            info.width = Some(width);
            info.height = Some(height);
            if info.duration_ms.is_none() {
                info.duration_ms = child(trak.body, b"mdia")
                    .and_then(|mdia| child(mdia, b"mdhd"))
                    .and_then(parse_mdhd);
            }
            break;
        }
    }
    if let Some(meta) = child(moov, b"meta") {
        parse_quicktime_meta(meta, &mut info);
    }
    if let Some(udta) = child(moov, b"udta") {
        if info.location.is_none()
            && let Some(xyz) = child(udta, &[0xA9, b'x', b'y', b'z'])
        {
            // A 16-bit length and a 16-bit language, then the place in ISO 6709.
            info.location = xyz
                .get(4..)
                .and_then(|text| std::str::from_utf8(text).ok())
                .and_then(parse_iso6709);
        }
        if let Some(meta) = child(udta, b"meta") {
            parse_quicktime_meta(meta, &mut info);
        }
    }
    info
}

/// Seconds from 1904-01-01 to 1970-01-01.
const MAC_EPOCH_OFFSET: i64 = 2_082_844_800;

fn parse_mvhd(mvhd: &[u8], info: &mut VideoInfo) {
    let version = mvhd.first().copied().unwrap_or(0);
    let (creation, timescale, duration) = if version == 1 {
        (be_u64(mvhd, 4), be_u32(mvhd, 20), be_u64(mvhd, 24))
    } else {
        (
            be_u32(mvhd, 4).map(u64::from),
            be_u32(mvhd, 12),
            be_u32(mvhd, 16).map(u64::from),
        )
    };
    info.movie_header_time = creation.and_then(mac_time);
    if let (Some(timescale), Some(duration)) = (timescale, duration) {
        info.duration_ms = duration_ms(duration, timescale);
    }
}

fn parse_mdhd(mdhd: &[u8]) -> Option<u32> {
    let version = mdhd.first().copied().unwrap_or(0);
    let (timescale, duration) = if version == 1 {
        (be_u32(mdhd, 20)?, be_u64(mdhd, 24)?)
    } else {
        (be_u32(mdhd, 12)?, u64::from(be_u32(mdhd, 16)?))
    };
    duration_ms(duration, timescale)
}

fn duration_ms(duration: u64, timescale: u32) -> Option<u32> {
    if timescale == 0 || duration == 0 || duration == u64::from(u32::MAX) || duration == u64::MAX {
        return None;
    }
    u32::try_from(u128::from(duration) * 1000 / u128::from(timescale)).ok()
}

/// A creation time in seconds since 1904; `None` when it is not set (0) or before 1971, which some writers put there
/// for want of a clock.
fn mac_time(seconds: u64) -> Option<DateTime<Utc>> {
    let unix = i64::try_from(seconds).ok()? - MAC_EPOCH_OFFSET;
    let time = DateTime::<Utc>::from_timestamp(unix, 0)?;
    let earliest = NaiveDate::from_ymd_opt(1971, 1, 1)?.and_hms_opt(0, 0, 0)?.and_utc();
    (time >= earliest).then_some(time)
}

fn is_video_track(trak: &[u8]) -> bool {
    child(trak, b"mdia")
        .and_then(|mdia| child(mdia, b"hdlr"))
        .and_then(|hdlr| hdlr.get(8..12))
        == Some(b"vide")
}

/// A track's size as displayed: its width and height, swapped when its matrix turns it by 90 or 270 degrees.
fn parse_tkhd(tkhd: &[u8]) -> Option<(u32, u32)> {
    let version = tkhd.first().copied().unwrap_or(0);
    let matrix_offset = if version == 1 { 52 } else { 40 };
    let a = be_i32(tkhd, matrix_offset)?;
    let b = be_i32(tkhd, matrix_offset + 4)?;
    let c = be_i32(tkhd, matrix_offset + 12)?;
    let d = be_i32(tkhd, matrix_offset + 16)?;
    let width = be_u32(tkhd, matrix_offset + 36)? >> 16;
    let height = be_u32(tkhd, matrix_offset + 40)? >> 16;
    if width == 0 || height == 0 {
        return None;
    }
    let quarter_turn = a == 0 && d == 0 && b != 0 && c != 0;
    Some(if quarter_turn { (height, width) } else { (width, height) })
}

/// QuickTime's metadata: `hdlr`, `keys` and `ilst`, the values numbered by their key. In MP4 files the box is a full
/// box (with version and flags), in QuickTime files not.
fn parse_quicktime_meta(meta: &[u8], info: &mut VideoInfo) {
    let body = match meta.get(4..8) {
        Some(kind) if [b"hdlr", b"keys", b"ilst"].iter().any(|known| kind == *known) => meta,
        _ => meta.get(4..).unwrap_or_default(),
    };
    let keys: Vec<String> = child(body, b"keys").map(parse_keys).unwrap_or_default();
    let Some(ilst) = child(body, b"ilst") else {
        return;
    };
    for entry in boxes(ilst) {
        let index = u32::from_be_bytes(entry.kind) as usize;
        let Some(key) = index.checked_sub(1).and_then(|position| keys.get(position)) else {
            continue;
        };
        let Some(text) = child(entry.body, b"data").and_then(data_text) else {
            continue;
        };
        match key.as_str() {
            "com.apple.quicktime.creationdate" => {
                if info.creation_date.is_none() {
                    info.creation_date = parse_creation_date(&text);
                }
            }
            "com.apple.quicktime.make" => info.make = non_empty(text),
            "com.apple.quicktime.model" => info.model = non_empty(text),
            "com.apple.quicktime.location.ISO6709" => {
                if let Some(location) = parse_iso6709(&text) {
                    info.location = Some(location);
                }
            }
            _ => {}
        }
    }
}

fn parse_keys(keys: &[u8]) -> Vec<String> {
    let count = be_u32(keys, 4).unwrap_or(0) as usize;
    let mut names = Vec::with_capacity(count.min(256));
    let mut offset = 8;
    for _ in 0..count.min(4096) {
        let Some(size) = be_u32(keys, offset).map(|size| size as usize) else {
            break;
        };
        if size < 8 {
            break;
        }
        let Some(name) = keys.get(offset + 8..offset + size) else {
            break;
        };
        names.push(String::from_utf8_lossy(name).into_owned());
        offset += size;
    }
    names
}

/// The text of a `data` box: its type (1, UTF-8), its locale, then the value.
fn data_text(data: &[u8]) -> Option<String> {
    let data_type = be_u32(data, 0)? & 0x00FF_FFFF;
    if data_type != 1 {
        return None;
    }
    let text = std::str::from_utf8(data.get(8..)?).ok()?;
    Some(text.trim_matches(char::from(0)).trim().to_string())
}

fn non_empty(text: String) -> Option<String> {
    (!text.is_empty()).then_some(text)
}

/// `2024-05-21T14:30:12+0200`, `2024-05-21T14:30:12+02:00`, also with a fraction of a second.
pub(crate) fn parse_creation_date(text: &str) -> Option<DateTime<FixedOffset>> {
    DateTime::parse_from_rfc3339(text)
        .ok()
        .or_else(|| DateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%z").ok())
        .or_else(|| DateTime::parse_from_str(text, "%Y-%m-%dT%H:%M:%S%.f%z").ok())
}

/// A place in ISO 6709: `+27.1281+100.2508+000.000/`.
pub(crate) fn parse_iso6709(text: &str) -> Option<Location> {
    let text = text.trim_matches(|c: char| c == '\0' || c.is_whitespace());
    let mut numbers = Vec::new();
    let mut start = None;
    let mut end = text.len();
    for (index, c) in text.char_indices() {
        if c == '+' || c == '-' {
            if let Some(begin) = start {
                numbers.push(&text[begin..index]);
            }
            start = Some(index);
        } else if !(c.is_ascii_digit() || c == '.') {
            // The closing `/`, or a coordinate reference system (`CRSWGS_84`), ends the numbers.
            end = index;
            break;
        }
    }
    if let Some(begin) = start.filter(|&begin| begin < end) {
        numbers.push(&text[begin..end]);
    }
    let latitude: f64 = numbers.first()?.parse().ok()?;
    let longitude: f64 = numbers.get(1)?.parse().ok()?;
    let altitude_m = numbers.get(2).and_then(|number| number.parse().ok());
    let valid = latitude.abs() <= 90.0 && longitude.abs() <= 180.0 && (latitude != 0.0 || longitude != 0.0);
    valid.then_some(Location {
        latitude,
        longitude,
        altitude_m,
    })
}

/// A HEIF file's `meta`: the primary item (`pitm`), its properties (`iprp`/`ipco`, numbered from 1) and which belong
/// to which item (`ipma`).
fn parse_heif_meta(meta: &[u8]) -> Option<(u32, u32)> {
    let body = meta.get(4..)?;
    let pitm = child(body, b"pitm")?;
    let primary = if pitm.first() == Some(&0) {
        u32::from(be_u16(pitm, 4)?)
    } else {
        be_u32(pitm, 4)?
    };
    let iprp = child(body, b"iprp")?;
    let properties: Vec<IsoBox<'_>> = boxes(child(iprp, b"ipco")?).collect();
    let ipma = child(iprp, b"ipma")?;
    let version = ipma.first().copied()?;
    let large_index = be_u32(ipma, 0)? & 1 == 1;
    let count = be_u32(ipma, 4)?;
    let mut offset = 8;
    for _ in 0..count.min(65_536) {
        let item = if version < 1 {
            let item = u32::from(be_u16(ipma, offset)?);
            offset += 2;
            item
        } else {
            let item = be_u32(ipma, offset)?;
            offset += 4;
            item
        };
        let associations = usize::from(*ipma.get(offset)?);
        offset += 1;
        let mut indices = Vec::with_capacity(associations);
        for _ in 0..associations {
            let index = if large_index {
                let value = usize::from(be_u16(ipma, offset)? & 0x7FFF);
                offset += 2;
                value
            } else {
                let value = usize::from(*ipma.get(offset)? & 0x7F);
                offset += 1;
                value
            };
            indices.push(index);
        }
        if item != primary {
            continue;
        }
        let property = |index: usize| index.checked_sub(1).and_then(|position| properties.get(position));
        let mut size = None;
        let mut quarter_turn = false;
        for index in indices {
            let Some(found) = property(index) else {
                continue;
            };
            match &found.kind {
                b"ispe" => size = Some((be_u32(found.body, 4)?, be_u32(found.body, 8)?)),
                b"irot" => quarter_turn = found.body.first().is_some_and(|angle| angle & 1 == 1),
                _ => {}
            }
        }
        let (width, height) = size.filter(|&(width, height)| width > 0 && height > 0)?;
        return Some(if quarter_turn { (height, width) } else { (width, height) });
    }
    None
}

#[cfg(test)]
pub(crate) mod tests {
    use std::io::Cursor;

    use super::*;

    /// A box: its size, its kind, its body.
    pub(crate) fn bx(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(body.len() + 8);
        out.extend_from_slice(&u32::try_from(body.len() + 8).unwrap().to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(body);
        out
    }

    fn concat(parts: &[Vec<u8>]) -> Vec<u8> {
        parts.concat()
    }

    fn mvhd(creation: u32, timescale: u32, duration: u32) -> Vec<u8> {
        let mut body = vec![0; 4];
        body.extend_from_slice(&creation.to_be_bytes());
        body.extend_from_slice(&creation.to_be_bytes());
        body.extend_from_slice(&timescale.to_be_bytes());
        body.extend_from_slice(&duration.to_be_bytes());
        body.extend_from_slice(&[0; 80]);
        bx(b"mvhd", &body)
    }

    fn tkhd(width: u32, height: u32, turned: bool) -> Vec<u8> {
        let mut body = vec![0; 4];
        body.extend_from_slice(&[0; 20]);
        body.extend_from_slice(&[0; 16]);
        let one = 0x0001_0000_i32;
        let matrix: [i32; 9] = if turned {
            [0, one, 0, -one, 0, 0, 0, 0, 0x4000_0000]
        } else {
            [one, 0, 0, 0, one, 0, 0, 0, 0x4000_0000]
        };
        for value in matrix {
            body.extend_from_slice(&value.to_be_bytes());
        }
        body.extend_from_slice(&(width << 16).to_be_bytes());
        body.extend_from_slice(&(height << 16).to_be_bytes());
        bx(b"tkhd", &body)
    }

    fn video_trak(width: u32, height: u32, turned: bool) -> Vec<u8> {
        let mut hdlr = vec![0; 8];
        hdlr.extend_from_slice(b"vide");
        hdlr.extend_from_slice(&[0; 12]);
        let mdia = bx(b"mdia", &bx(b"hdlr", &hdlr));
        bx(b"trak", &concat(&[tkhd(width, height, turned), mdia]))
    }

    fn quicktime_meta(entries: &[(&str, &str)]) -> Vec<u8> {
        let mut keys = vec![0; 4];
        keys.extend_from_slice(&u32::try_from(entries.len()).unwrap().to_be_bytes());
        let mut ilst = Vec::new();
        for (index, (key, value)) in entries.iter().enumerate() {
            keys.extend_from_slice(&u32::try_from(key.len() + 8).unwrap().to_be_bytes());
            keys.extend_from_slice(b"mdta");
            keys.extend_from_slice(key.as_bytes());
            let mut data = vec![0, 0, 0, 1, 0, 0, 0, 0];
            data.extend_from_slice(value.as_bytes());
            let number = u32::try_from(index + 1).unwrap().to_be_bytes();
            ilst.extend_from_slice(&bx(&number, &bx(b"data", &data)));
        }
        let mut hdlr = vec![0; 8];
        hdlr.extend_from_slice(b"mdta");
        hdlr.extend_from_slice(&[0; 12]);
        bx(
            b"meta",
            &concat(&[bx(b"hdlr", &hdlr), bx(b"keys", &keys), bx(b"ilst", &ilst)]),
        )
    }

    #[test]
    fn reads_a_quicktime_video() {
        // 2024-05-21T12:30:12Z in seconds since 1904.
        let creation = u32::try_from(1_716_294_612 + MAC_EPOCH_OFFSET).unwrap();
        let moov = bx(
            b"moov",
            &concat(&[
                mvhd(creation, 600, 600 * 12 + 300),
                video_trak(1920, 1080, true),
                quicktime_meta(&[
                    ("com.apple.quicktime.creationdate", "2024-05-21T14:30:12+0200"),
                    ("com.apple.quicktime.make", "Apple"),
                    ("com.apple.quicktime.model", "iPhone 15"),
                    ("com.apple.quicktime.location.ISO6709", "+46.5547+008.5617+1200.000/"),
                ]),
            ]),
        );
        let file = concat(&[bx(b"ftyp", b"qt  \0\0\0\0qt  "), bx(b"mdat", &[0; 64]), moov]);
        let info = read_video(&mut Cursor::new(file)).unwrap().unwrap();
        assert_eq!(info.creation_date.unwrap().to_rfc3339(), "2024-05-21T14:30:12+02:00");
        assert_eq!(
            info.movie_header_time.unwrap().to_rfc3339(),
            "2024-05-21T12:30:12+00:00"
        );
        assert_eq!(info.duration_ms, Some(12_500));
        assert_eq!((info.width, info.height), (Some(1080), Some(1920)));
        assert_eq!(info.make.as_deref(), Some("Apple"));
        assert_eq!(info.model.as_deref(), Some("iPhone 15"));
        let location = info.location.unwrap();
        assert_eq!(
            (location.latitude, location.longitude, location.altitude_m),
            (46.5547, 8.5617, Some(1200.0))
        );
    }

    #[test]
    fn leaves_out_the_tracks_media() {
        let mut mdhd = vec![0; 4];
        mdhd.extend_from_slice(&[0; 8]);
        mdhd.extend_from_slice(&90_000u32.to_be_bytes());
        mdhd.extend_from_slice(&450_000u32.to_be_bytes());
        mdhd.extend_from_slice(&[0; 4]);
        let mut hdlr = vec![0; 8];
        hdlr.extend_from_slice(b"vide");
        hdlr.extend_from_slice(&[0; 12]);
        // A sample table of 20 MB, more than one box is read.
        let minf = bx(b"minf", &bx(b"stbl", &vec![0; 20 * 1024 * 1024]));
        let mdia = bx(b"mdia", &concat(&[bx(b"mdhd", &mdhd), bx(b"hdlr", &hdlr), minf]));
        let trak = bx(b"trak", &concat(&[tkhd(3840, 2160, false), mdia]));
        let moov = bx(b"moov", &concat(&[mvhd(0, 1000, 0), trak]));
        let info = read_video(&mut Cursor::new(concat(&[bx(b"ftyp", b"isom\0\0\0\0isom"), moov])))
            .unwrap()
            .unwrap();
        assert_eq!((info.width, info.height), (Some(3840), Some(2160)));
        // No length in the movie header: the track's media header gives it.
        assert_eq!(info.duration_ms, Some(5000));
    }

    #[test]
    fn a_movie_header_without_a_time_gives_none() {
        let moov = bx(b"moov", &concat(&[mvhd(0, 1000, 5000), video_trak(640, 480, false)]));
        let info = read_video(&mut Cursor::new(concat(&[bx(b"ftyp", b"isom\0\0\0\0isom"), moov])))
            .unwrap()
            .unwrap();
        assert_eq!(info.movie_header_time, None);
        assert_eq!(info.creation_date, None);
        assert_eq!(info.duration_ms, Some(5000));
        assert_eq!((info.width, info.height), (Some(640), Some(480)));
    }

    #[test]
    fn no_moov_no_video_info() {
        let file = concat(&[bx(b"ftyp", b"isom\0\0\0\0isom"), bx(b"mdat", &[1, 2, 3])]);
        assert_eq!(read_video(&mut Cursor::new(file)).unwrap(), None);
    }

    #[test]
    fn reads_a_heif_image_size_and_rotation() {
        let mut pitm = vec![0; 4];
        pitm.extend_from_slice(&1u16.to_be_bytes());
        let mut ispe = vec![0; 4];
        ispe.extend_from_slice(&4032u32.to_be_bytes());
        ispe.extend_from_slice(&3024u32.to_be_bytes());
        let ipco = bx(b"ipco", &concat(&[bx(b"ispe", &ispe), bx(b"irot", &[3])]));
        // Version 0, flags 0; one entry: item 1, two properties: 1 and 2.
        let mut ipma = vec![0, 0, 0, 0, 0, 0, 0, 1];
        ipma.extend_from_slice(&1u16.to_be_bytes());
        ipma.extend_from_slice(&[2, 0x81, 0x02]);
        let iprp = bx(b"iprp", &concat(&[ipco, bx(b"ipma", &ipma)]));
        let mut meta = vec![0; 4];
        meta.extend_from_slice(&concat(&[bx(b"pitm", &pitm), iprp]));
        let file = concat(&[bx(b"ftyp", b"heic\0\0\0\0mif1heic"), bx(b"meta", &meta)]);
        assert_eq!(read_heif_size(&mut Cursor::new(file)).unwrap(), Some((3024, 4032)));
    }

    #[test]
    fn parses_places_and_dates() {
        let location = parse_iso6709("-33.8688+151.2093/").unwrap();
        assert_eq!(
            (location.latitude, location.longitude, location.altitude_m),
            (-33.8688, 151.2093, None)
        );
        assert_eq!(parse_iso6709("+00.0000+000.0000/"), None);
        assert_eq!(parse_iso6709("nonsense"), None);
        assert!(parse_creation_date("2024-05-21T14:30:12+02:00").is_some());
        assert!(parse_creation_date("2024-05-21T14:30:12.123-0500").is_some());
        assert!(parse_creation_date("2024-05-21").is_none());
    }
}
