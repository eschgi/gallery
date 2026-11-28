//! The date taken and the other metadata, read from real files through the library (`docs/architecture.md`, *The
//! date taken*): each rule with a file that makes it the one that wins.

mod common;

use std::time::{Duration, SystemTime};

use common::{Exif, TestLibrary, Video, id_of, write_heic, write_jpeg, write_png, write_video};
use gallery_core::{ItemKind, TakenSource};

/// 2024-05-24T08:00:00Z.
const MOVIE_HEADER_UNIX: i64 = 1_716_537_600;

#[test]
fn each_rule_from_a_real_file() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    let alps = photos.join("2024-05 Alps");
    write_jpeg(
        &alps.join("IMG_1234.jpg"),
        400,
        300,
        Some(&Exif {
            make: Some("Canon"),
            model: Some("Canon EOS R5"),
            orientation: Some(6),
            date_time_original: Some("2024:05:21 14:30:12"),
            offset_time_original: Some("+02:00"),
            sub_sec_time_original: Some("045"),
            create_date: Some("2024:05:21 14:30:13"),
            f_number: Some((28, 10)),
            exposure_time: Some((1, 250)),
            iso: Some(200),
            focal_length: Some((50, 1)),
            lens_model: Some("RF24-70mm F2.8 L IS USM"),
            gps: Some((46.5547, 8.5617, 1200.0)),
        }),
    );
    write_jpeg(
        &alps.join("IMG_1235.jpg"),
        320,
        240,
        Some(&Exif {
            create_date: Some("2024:05:21 15:00:00"),
            ..Exif::default()
        }),
    );
    write_png(
        &photos.join("Screens").join("Screenshot_2024-05-22-09-15-00.png"),
        200,
        100,
    );
    let holiday = photos.join("Screens").join("holiday.png");
    write_png(&holiday, 200, 100);
    let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000);
    common::set_modified(&holiday, modified);
    write_video(
        &photos.join("Videos").join("IMG_0001.MOV"),
        &Video {
            brand: b"qt  ",
            movie_header_unix: Some(MOVIE_HEADER_UNIX + 3600),
            duration_ms: 12_500,
            width: 1920,
            height: 1080,
            turned: true,
            keys: &[
                ("com.apple.quicktime.creationdate", "2024-05-23T18:00:00-0400"),
                ("com.apple.quicktime.make", "Apple"),
                ("com.apple.quicktime.model", "iPhone 15 Pro"),
                ("com.apple.quicktime.location.ISO6709", "+40.7580-073.9855+010.000/"),
            ],
        },
    );
    write_video(
        &photos.join("Videos").join("clip.mp4"),
        &Video {
            brand: b"isom",
            movie_header_unix: Some(MOVIE_HEADER_UNIX),
            duration_ms: 3_000,
            width: 1280,
            height: 720,
            turned: false,
            keys: &[],
        },
    );
    write_video(
        &photos.join("Videos").join("VID_20240525_101010.mp4"),
        &Video {
            brand: b"isom",
            movie_header_unix: None,
            duration_ms: 1_000,
            width: 640,
            height: 480,
            turned: false,
            keys: &[],
        },
    );
    write_jpeg(&photos.join("WhatsApp").join("IMG-20240526-WA0001.jpg"), 160, 120, None);
    write_heic(&photos.join("iPhone").join("IMG_5000.HEIC"), 4032, 3024, 3);

    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;

    let original = library.item_details(id_of(library, "IMG_1234.jpg")).unwrap();
    assert_eq!(original.taken_source, TakenSource::ExifOriginal);
    assert_eq!(original.taken_local, "2024-05-21T14:30:12");
    assert_eq!(original.taken_offset_minutes, Some(120));
    assert_eq!(original.format, "JPEG");
    assert!(original.viewable);
    assert_eq!(original.kind, ItemKind::Photo);
    // Stored 400 × 300 and turned a quarter by its orientation.
    assert_eq!((original.width, original.height), (Some(300), Some(400)));
    let camera = original.camera.clone().unwrap();
    assert_eq!(camera.make.as_deref(), Some("Canon"));
    assert_eq!(camera.model.as_deref(), Some("Canon EOS R5"));
    assert_eq!(camera.lens.as_deref(), Some("RF24-70mm F2.8 L IS USM"));
    assert_eq!(camera.f_number, Some(2.8));
    assert_eq!(camera.exposure_time.as_deref(), Some("1/250"));
    assert_eq!(camera.iso, Some(200));
    assert_eq!(camera.focal_length_mm, Some(50.0));
    let location = original.location.clone().unwrap();
    assert!((location.latitude - 46.5547).abs() < 0.0001, "{location:?}");
    assert!((location.longitude - 8.5617).abs() < 0.0001, "{location:?}");
    assert_eq!(location.altitude_m, Some(1200.0));
    assert_eq!(original.folder_path, alps.to_string_lossy());
    assert_eq!(original.path, alps.join("IMG_1234.jpg").to_string_lossy());

    let digitized = library.item_details(id_of(library, "IMG_1235.jpg")).unwrap();
    assert_eq!(digitized.taken_source, TakenSource::ExifDigitized);
    assert_eq!(digitized.taken_local, "2024-05-21T15:00:00");
    assert_eq!(digitized.taken_offset_minutes, None);
    assert_eq!(digitized.camera, None);

    let screenshot = library
        .item_details(id_of(library, "Screenshot_2024-05-22-09-15-00.png"))
        .unwrap();
    assert_eq!(screenshot.taken_source, TakenSource::FileName);
    assert_eq!(screenshot.taken_local, "2024-05-22T09:15:00");
    assert_eq!((screenshot.width, screenshot.height), (Some(200), Some(100)));
    assert_eq!(screenshot.format, "PNG");

    let modified_only = library.item_details(id_of(library, "holiday.png")).unwrap();
    assert_eq!(modified_only.taken_source, TakenSource::FileModified);
    assert_eq!(modified_only.modified_at, "2023-11-14T22:13:20Z");

    let quicktime = library.item_details(id_of(library, "IMG_0001.MOV")).unwrap();
    assert_eq!(quicktime.kind, ItemKind::Video);
    assert_eq!(quicktime.taken_source, TakenSource::QuickTimeCreationDate);
    // An evening in New York stays on its day, whatever the PC's zone.
    assert_eq!(quicktime.taken_local, "2024-05-23T18:00:00");
    assert_eq!(quicktime.taken_offset_minutes, Some(-240));
    assert_eq!(quicktime.format, "MOV");
    assert!(quicktime.viewable);
    assert_eq!(quicktime.duration_ms, Some(12_500));
    assert_eq!((quicktime.width, quicktime.height), (Some(1080), Some(1920)));
    assert_eq!(
        quicktime.camera.as_ref().and_then(|camera| camera.model.as_deref()),
        Some("iPhone 15 Pro")
    );
    assert!(quicktime.location.is_some());

    let movie_header = library.item_details(id_of(library, "clip.mp4")).unwrap();
    assert_eq!(movie_header.taken_source, TakenSource::QuickTimeMovieHeader);
    assert_eq!(movie_header.format, "MP4");
    assert_eq!(movie_header.taken_offset_minutes, None);
    let expected = chrono::DateTime::from_timestamp(MOVIE_HEADER_UNIX, 0)
        .unwrap()
        .with_timezone(&chrono::Local);
    assert_eq!(
        movie_header.taken_local,
        expected.format("%Y-%m-%dT%H:%M:%S").to_string()
    );

    let no_movie_time = library.item_details(id_of(library, "VID_20240525_101010.mp4")).unwrap();
    assert_eq!(no_movie_time.taken_source, TakenSource::FileName);
    assert_eq!(no_movie_time.taken_local, "2024-05-25T10:10:10");

    let whatsapp = library.item_details(id_of(library, "IMG-20240526-WA0001.jpg")).unwrap();
    assert_eq!(whatsapp.taken_source, TakenSource::FileName);
    assert!(
        whatsapp.taken_local.starts_with("2024-05-26T"),
        "{}",
        whatsapp.taken_local
    );

    let heic = library.item_details(id_of(library, "IMG_5000.HEIC")).unwrap();
    assert_eq!(heic.format, "HEIC");
    assert!(!heic.viewable);
    // 4032 × 3024 turned a quarter by its `irot`.
    assert_eq!((heic.width, heic.height), (Some(3024), Some(4032)));
}

#[test]
fn the_day_is_the_one_where_it_was_taken() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    // Late in the evening in New York, already the next day in UTC.
    write_jpeg(
        &photos.join("late.jpg"),
        64,
        48,
        Some(&Exif {
            date_time_original: Some("2024:05:21 23:30:00"),
            offset_time_original: Some("-04:00"),
            ..Exif::default()
        }),
    );
    test.library.start();
    test.library.add_library_folders(&[photos]).unwrap();
    test.wait_until_idle();
    let timeline = test.library.timeline(&gallery_core::TimelineQuery::default()).unwrap();
    assert_eq!(timeline.groups.len(), 1);
    assert_eq!(timeline.groups[0].day.as_deref(), Some("2024-05-21"));
    assert_eq!(timeline.groups[0].items[0].4, 23 * 60 + 30);
}
