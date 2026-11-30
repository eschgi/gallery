//! What the integration tests share: real sample files written byte by byte (JPEG with EXIF, PNG, MP4 and MOV with
//! their QuickTime metadata, the boxes of a HEIC), a library in a temporary folder, and waiting for its indexer.

#![allow(dead_code)]

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use gallery_core::{FileKind, IndexState, Library, LibraryEvent, ShowFilter, TimelineQuery};
use image::{Rgb, RgbImage};

/// A JPEG's EXIF, as far as the tests need it.
#[derive(Default, Clone)]
pub struct Exif<'a> {
    pub make: Option<&'a str>,
    pub model: Option<&'a str>,
    pub orientation: Option<u16>,
    pub date_time_original: Option<&'a str>,
    pub offset_time_original: Option<&'a str>,
    pub sub_sec_time_original: Option<&'a str>,
    pub create_date: Option<&'a str>,
    pub f_number: Option<(u32, u32)>,
    pub exposure_time: Option<(u32, u32)>,
    pub iso: Option<u16>,
    pub focal_length: Option<(u32, u32)>,
    pub lens_model: Option<&'a str>,
    /// Latitude, longitude (north and east positive) and altitude.
    pub gps: Option<(f64, f64, f64)>,
}

const BYTE: u16 = 1;
const ASCII: u16 = 2;
const SHORT: u16 = 3;
const LONG: u16 = 4;
const RATIONAL: u16 = 5;

struct Entry {
    tag: u16,
    kind: u16,
    count: u32,
    data: Vec<u8>,
}

fn ascii(tag: u16, text: &str) -> Entry {
    let mut data = text.as_bytes().to_vec();
    data.push(0);
    Entry {
        tag,
        kind: ASCII,
        count: data.len() as u32,
        data,
    }
}

fn short(tag: u16, value: u16) -> Entry {
    Entry {
        tag,
        kind: SHORT,
        count: 1,
        data: value.to_le_bytes().to_vec(),
    }
}

fn long(tag: u16, value: u32) -> Entry {
    Entry {
        tag,
        kind: LONG,
        count: 1,
        data: value.to_le_bytes().to_vec(),
    }
}

fn rationals(tag: u16, values: &[(u32, u32)]) -> Entry {
    let mut data = Vec::new();
    for (numerator, denominator) in values {
        data.extend_from_slice(&numerator.to_le_bytes());
        data.extend_from_slice(&denominator.to_le_bytes());
    }
    Entry {
        tag,
        kind: RATIONAL,
        count: values.len() as u32,
        data,
    }
}

fn ifd_size(entries: &[Entry]) -> usize {
    2 + 12 * entries.len()
        + 4
        + entries
            .iter()
            .filter(|entry| entry.data.len() > 4)
            .map(|entry| entry.data.len().div_ceil(2) * 2)
            .sum::<usize>()
}

/// An IFD at `offset` of the TIFF data, little-endian, its values after it.
fn write_ifd(out: &mut Vec<u8>, offset: usize, entries: &mut [Entry]) {
    entries.sort_by_key(|entry| entry.tag);
    assert_eq!(out.len(), offset);
    let mut data_offset = offset + 2 + 12 * entries.len() + 4;
    let mut data = Vec::new();
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    for entry in entries.iter() {
        out.extend_from_slice(&entry.tag.to_le_bytes());
        out.extend_from_slice(&entry.kind.to_le_bytes());
        out.extend_from_slice(&entry.count.to_le_bytes());
        if entry.data.len() <= 4 {
            let mut inline = entry.data.clone();
            inline.resize(4, 0);
            out.extend_from_slice(&inline);
        } else {
            out.extend_from_slice(&(data_offset as u32).to_le_bytes());
            let mut value = entry.data.clone();
            if value.len() % 2 == 1 {
                value.push(0);
            }
            data_offset += value.len();
            data.extend_from_slice(&value);
        }
    }
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&data);
}

fn degrees(value: f64) -> [(u32, u32); 3] {
    let value = value.abs();
    let whole = value.trunc();
    let minutes = (value - whole) * 60.0;
    let seconds = (minutes - minutes.trunc()) * 60.0;
    [
        (whole as u32, 1),
        (minutes.trunc() as u32, 1),
        ((seconds * 10_000.0).round() as u32, 10_000),
    ]
}

/// The TIFF data of an EXIF block: IFD0, the Exif IFD and the GPS IFD.
pub fn tiff(exif: &Exif<'_>) -> Vec<u8> {
    let mut ifd0 = Vec::new();
    if let Some(make) = exif.make {
        ifd0.push(ascii(0x010F, make));
    }
    if let Some(model) = exif.model {
        ifd0.push(ascii(0x0110, model));
    }
    if let Some(orientation) = exif.orientation {
        ifd0.push(short(0x0112, orientation));
    }
    let mut sub = Vec::new();
    if let Some(exposure) = exif.exposure_time {
        sub.push(rationals(0x829A, &[exposure]));
    }
    if let Some(f_number) = exif.f_number {
        sub.push(rationals(0x829D, &[f_number]));
    }
    if let Some(iso) = exif.iso {
        sub.push(short(0x8827, iso));
    }
    if let Some(date) = exif.date_time_original {
        sub.push(ascii(0x9003, date));
    }
    if let Some(date) = exif.create_date {
        sub.push(ascii(0x9004, date));
    }
    if let Some(offset) = exif.offset_time_original {
        sub.push(ascii(0x9011, offset));
    }
    if let Some(focal_length) = exif.focal_length {
        sub.push(rationals(0x920A, &[focal_length]));
    }
    if let Some(sub_sec) = exif.sub_sec_time_original {
        sub.push(ascii(0x9291, sub_sec));
    }
    if let Some(lens) = exif.lens_model {
        sub.push(ascii(0xA434, lens));
    }
    let mut gps = Vec::new();
    if let Some((latitude, longitude, altitude)) = exif.gps {
        gps.push(Entry {
            tag: 0x0000,
            kind: BYTE,
            count: 4,
            data: vec![2, 3, 0, 0],
        });
        gps.push(ascii(0x0001, if latitude >= 0.0 { "N" } else { "S" }));
        gps.push(rationals(0x0002, &degrees(latitude)));
        gps.push(ascii(0x0003, if longitude >= 0.0 { "E" } else { "W" }));
        gps.push(rationals(0x0004, &degrees(longitude)));
        gps.push(Entry {
            tag: 0x0005,
            kind: BYTE,
            count: 1,
            data: vec![0],
        });
        gps.push(rationals(0x0006, &[((altitude * 100.0).round() as u32, 100)]));
    }
    let has_sub = !sub.is_empty();
    let has_gps = !gps.is_empty();
    // Placeholders first, so that the size of IFD0 is known.
    if has_sub {
        ifd0.push(long(0x8769, 0));
    }
    if has_gps {
        ifd0.push(long(0x8825, 0));
    }
    let ifd0_offset = 8;
    let sub_offset = ifd0_offset + ifd_size(&ifd0);
    let gps_offset = sub_offset + if has_sub { ifd_size(&sub) } else { 0 };
    for entry in &mut ifd0 {
        if entry.tag == 0x8769 {
            entry.data = (sub_offset as u32).to_le_bytes().to_vec();
        }
        if entry.tag == 0x8825 {
            entry.data = (gps_offset as u32).to_le_bytes().to_vec();
        }
    }
    let mut out = b"II*\0".to_vec();
    out.extend_from_slice(&(ifd0_offset as u32).to_le_bytes());
    write_ifd(&mut out, ifd0_offset, &mut ifd0);
    if has_sub {
        write_ifd(&mut out, sub_offset, &mut sub);
    }
    if has_gps {
        write_ifd(&mut out, gps_offset, &mut gps);
    }
    out
}

/// A picture whose quarters have colours of their own, to see how it is turned: red top left, green top right, blue
/// bottom left, white bottom right.
pub fn quarters(width: u32, height: u32) -> RgbImage {
    RgbImage::from_fn(width, height, |x, y| match (x < width / 2, y < height / 2) {
        (true, true) => Rgb([220, 20, 20]),
        (false, true) => Rgb([20, 200, 20]),
        (true, false) => Rgb([20, 20, 220]),
        (false, false) => Rgb([240, 240, 240]),
    })
}

/// A JPEG of `width` × `height`, with an EXIF block when given.
pub fn write_jpeg(path: &Path, width: u32, height: u32, exif: Option<&Exif<'_>>) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut encoded = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut encoded, 90)
        .encode_image(&quarters(width, height))
        .unwrap();
    let mut out = encoded[..2].to_vec();
    if let Some(exif) = exif {
        let tiff = tiff(exif);
        out.extend_from_slice(&[0xFF, 0xE1]);
        out.extend_from_slice(&((tiff.len() + 8) as u16).to_be_bytes());
        out.extend_from_slice(b"Exif\0\0");
        out.extend_from_slice(&tiff);
    }
    out.extend_from_slice(&encoded[2..]);
    fs::write(path, out).unwrap();
}

pub fn write_png(path: &Path, width: u32, height: u32) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    quarters(width, height)
        .save_with_format(path, image::ImageFormat::Png)
        .unwrap();
}

pub fn write_tiff(path: &Path, width: u32, height: u32) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    quarters(width, height)
        .save_with_format(path, image::ImageFormat::Tiff)
        .unwrap();
}

pub fn set_modified(path: &Path, time: SystemTime) {
    File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(time)
        .unwrap();
}

/// A box: its size, its kind and its body.
pub fn bx(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut out = ((body.len() + 8) as u32).to_be_bytes().to_vec();
    out.extend_from_slice(kind);
    out.extend_from_slice(body);
    out
}

/// What a test video holds.
pub struct Video<'a> {
    /// `qt  ` for MOV, `isom` for MP4.
    pub brand: &'a [u8; 4],
    /// The `mvhd` creation time in seconds since 1970; `None` writes 0, which means none.
    pub movie_header_unix: Option<i64>,
    pub duration_ms: u32,
    pub width: u32,
    pub height: u32,
    /// Turned by a quarter, as phones film upright.
    pub turned: bool,
    /// QuickTime's keys and values (`com.apple.quicktime.creationdate`, …).
    pub keys: &'a [(&'a str, &'a str)],
}

pub fn write_video(path: &Path, video: &Video<'_>) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let creation = video.movie_header_unix.map_or(0, |unix| (unix + 2_082_844_800) as u32);
    let mut mvhd = vec![0; 4];
    mvhd.extend_from_slice(&creation.to_be_bytes());
    mvhd.extend_from_slice(&creation.to_be_bytes());
    mvhd.extend_from_slice(&1000u32.to_be_bytes());
    mvhd.extend_from_slice(&video.duration_ms.to_be_bytes());
    mvhd.extend_from_slice(&[0; 80]);

    let mut tkhd = vec![0, 0, 0, 3];
    tkhd.extend_from_slice(&[0; 36]);
    let one = 0x0001_0000_i32;
    let matrix: [i32; 9] = if video.turned {
        [0, one, 0, -one, 0, 0, 0, 0, 0x4000_0000]
    } else {
        [one, 0, 0, 0, one, 0, 0, 0, 0x4000_0000]
    };
    for value in matrix {
        tkhd.extend_from_slice(&value.to_be_bytes());
    }
    tkhd.extend_from_slice(&(video.width << 16).to_be_bytes());
    tkhd.extend_from_slice(&(video.height << 16).to_be_bytes());
    let mut hdlr = vec![0; 8];
    hdlr.extend_from_slice(b"vide");
    hdlr.extend_from_slice(&[0; 12]);
    let trak = bx(
        b"trak",
        &[bx(b"tkhd", &tkhd), bx(b"mdia", &bx(b"hdlr", &hdlr))].concat(),
    );

    let mut moov = [bx(b"mvhd", &mvhd), trak].concat();
    if !video.keys.is_empty() {
        let mut keys = vec![0; 4];
        keys.extend_from_slice(&(video.keys.len() as u32).to_be_bytes());
        let mut ilst = Vec::new();
        for (index, (key, value)) in video.keys.iter().enumerate() {
            keys.extend_from_slice(&((key.len() + 8) as u32).to_be_bytes());
            keys.extend_from_slice(b"mdta");
            keys.extend_from_slice(key.as_bytes());
            let mut data = vec![0, 0, 0, 1, 0, 0, 0, 0];
            data.extend_from_slice(value.as_bytes());
            ilst.extend_from_slice(&bx(&((index + 1) as u32).to_be_bytes(), &bx(b"data", &data)));
        }
        let mut meta_hdlr = vec![0; 8];
        meta_hdlr.extend_from_slice(b"mdta");
        meta_hdlr.extend_from_slice(&[0; 12]);
        moov.extend_from_slice(&bx(
            b"meta",
            &[bx(b"hdlr", &meta_hdlr), bx(b"keys", &keys), bx(b"ilst", &ilst)].concat(),
        ));
    }
    let mut ftyp = video.brand.to_vec();
    ftyp.extend_from_slice(&[0, 0, 0, 0]);
    ftyp.extend_from_slice(video.brand);
    let file = [bx(b"ftyp", &ftyp), bx(b"mdat", &[0; 256]), bx(b"moov", &moov)].concat();
    fs::write(path, file).unwrap();
}

/// The boxes of a HEIC image without its pictures: its size (`ispe`) and its rotation (`irot`, quarters
/// counter-clockwise).
pub fn write_heic(path: &Path, width: u32, height: u32, quarters_turned: u8) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut pitm = vec![0; 4];
    pitm.extend_from_slice(&1u16.to_be_bytes());
    let mut ispe = vec![0; 4];
    ispe.extend_from_slice(&width.to_be_bytes());
    ispe.extend_from_slice(&height.to_be_bytes());
    let ipco = bx(b"ipco", &[bx(b"ispe", &ispe), bx(b"irot", &[quarters_turned])].concat());
    let mut ipma = vec![0, 0, 0, 0, 0, 0, 0, 1];
    ipma.extend_from_slice(&1u16.to_be_bytes());
    ipma.extend_from_slice(&[2, 0x81, 0x02]);
    let iprp = bx(b"iprp", &[ipco, bx(b"ipma", &ipma)].concat());
    let mut meta = vec![0; 4];
    meta.extend_from_slice(&[bx(b"pitm", &pitm), iprp].concat());
    let file = [
        bx(b"ftyp", b"heic\0\0\0\0mif1heic"),
        bx(b"meta", &meta),
        bx(b"mdat", &[0; 64]),
    ]
    .concat();
    fs::write(path, file).unwrap();
}

/// A library in a temporary folder, with the events it sent.
pub struct TestLibrary {
    pub dir: tempfile::TempDir,
    pub library: Library,
    pub events: Arc<Mutex<Vec<LibraryEvent>>>,
}

impl TestLibrary {
    pub fn new() -> TestLibrary {
        let dir = tempfile::tempdir().unwrap();
        let events = Arc::new(Mutex::new(Vec::new()));
        let library = open(dir.path(), &events);
        TestLibrary { dir, library, events }
    }

    pub fn data(&self) -> PathBuf {
        self.dir.path().join("data")
    }

    /// A folder for photos, inside the temporary folder.
    pub fn folder(&self, name: &str) -> PathBuf {
        let path = self.dir.path().join(name);
        fs::create_dir_all(&path).unwrap();
        path
    }

    /// Opens the same data folder again, as the next start of the app does.
    pub fn reopen(&mut self) {
        self.library.stop();
        self.library = open(self.dir.path(), &self.events);
    }

    pub fn wait_until_idle(&self) {
        wait_until_idle(&self.library);
    }

    pub fn changes(&self) -> usize {
        self.events
            .lock()
            .unwrap()
            .iter()
            .filter(|event| matches!(event, LibraryEvent::Changed(_)))
            .count()
    }
}

impl Drop for TestLibrary {
    fn drop(&mut self) {
        self.library.stop();
    }
}

fn open(dir: &Path, events: &Arc<Mutex<Vec<LibraryEvent>>>) -> Library {
    let sink_events = Arc::clone(events);
    Library::open(
        &dir.join("data"),
        Arc::new(move |event| sink_events.lock().unwrap().push(event)),
    )
    .unwrap()
}

/// Waits until the indexer has nothing left to do: idle, everything read and every thumbnail made or failed.
pub fn wait_until_idle(library: &Library) {
    let deadline = Instant::now() + Duration::from_secs(60);
    let mut idle_for = 0;
    while idle_for < 4 {
        assert!(
            Instant::now() < deadline,
            "the indexer did not finish: {:?}",
            library.status()
        );
        let status = library.status();
        let done = status.state == IndexState::Idle
            && status.items_read == status.items_total
            && status.thumbnails_done == status.thumbnails_total;
        idle_for = if done { idle_for + 1 } else { 0 };
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Waits until a condition holds, for at most `seconds`.
pub fn wait_for(seconds: u64, mut condition: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + Duration::from_secs(seconds);
    while Instant::now() < deadline {
        if condition() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    condition()
}

/// The files that are no photo or video, by name and kind, as the timeline shows them with everything.
pub fn other_files(library: &Library) -> Vec<(String, FileKind)> {
    let query = TimelineQuery {
        show: ShowFilter::Everything,
        ..TimelineQuery::default()
    };
    library
        .timeline(&query)
        .unwrap()
        .groups
        .into_iter()
        .flat_map(|group| group.files)
        .map(|file| (file.2, file.1))
        .collect()
}

/// The ids in the timeline's order, sorted by the date taken, newest first.
pub fn timeline_ids(library: &Library) -> Vec<i64> {
    let timeline = library.timeline(&TimelineQuery::default()).unwrap();
    timeline
        .groups
        .iter()
        .flat_map(|group| group.items.iter().map(|entry| entry.0))
        .collect()
}

/// The id of the item with this file name.
pub fn id_of(library: &Library, file_name: &str) -> i64 {
    for id in timeline_ids(library) {
        if library.item_details(id).unwrap().file_name == file_name {
            return id;
        }
    }
    panic!("no item {file_name}");
}

pub fn file_names(library: &Library, ids: &[i64]) -> Vec<String> {
    ids.iter()
        .map(|id| library.item_details(*id).unwrap().file_name)
        .collect()
}
