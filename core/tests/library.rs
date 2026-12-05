//! The library through its API, on real files in temporary folders: scanning and scanning again, the timeline's sorts
//! and filters, albums of one's own and from folders, library folders, thumbnails, copying, the Recycle Bin, settings,
//! watching, and videos: their facts, converting them, and saving a frame as a photo.

mod common;

use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};

use chrono::{Local, TimeZone};
use common::{Exif, TestLibrary, Video, file_names, id_of, timeline_ids, wait_for, write_jpeg, write_png, write_video};
use image::GenericImageView;

use shoebox_core::{
    AlbumRef, Error, ErrorCode, FileKind, FolderState, IndexState, Library, LibraryEvent, PageAsset, PauseReason,
    PreparationState, ReceiveSetup, SearchFilter, SearchQuery, SettingsPatch, ShowFilter, SortField, SortOrder,
    TakenSource, ThumbnailSize, TimelineQuery,
};

fn photo_taken(path: &Path, date: &str, width: u32, height: u32) {
    write_jpeg(
        path,
        width,
        height,
        Some(&Exif {
            date_time_original: Some(date),
            ..Exif::default()
        }),
    );
}

fn query(sort: SortField, order: SortOrder) -> TimelineQuery {
    TimelineQuery {
        sort,
        order,
        ..TimelineQuery::default()
    }
}

fn days(library: &Library, query: &TimelineQuery) -> Vec<Option<String>> {
    library
        .timeline(query)
        .unwrap()
        .groups
        .into_iter()
        .map(|group| group.day)
        .collect()
}

fn ids(library: &Library, query: &TimelineQuery) -> Vec<i64> {
    library
        .timeline(query)
        .unwrap()
        .groups
        .iter()
        .flat_map(|group| group.items.iter().map(|entry| entry.0))
        .collect()
}

fn no_watching(test: &TestLibrary) {
    test.library
        .update_settings(SettingsPatch {
            watch_folders: Some(false),
            ..SettingsPatch::default()
        })
        .unwrap();
}

#[test]
fn the_timeline_sorts_filters_and_groups() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a").join("IMG_2.jpg"), "2024:05:21 10:00:00", 64, 48);
    photo_taken(&photos.join("a").join("IMG_10.jpg"), "2024:05:21 18:00:00", 48, 64);
    photo_taken(&photos.join("b").join("IMG_1.jpg"), "2024:05:20 09:00:00", 64, 48);
    write_video(
        &photos.join("b").join("clip.mp4"),
        &Video {
            brand: b"isom",
            movie_header_unix: None,
            duration_ms: 4_000,
            width: 1920,
            height: 1080,
            turned: false,
            keys: &[("com.apple.quicktime.creationdate", "2024-05-22T12:00:00+0200")],
        },
    );
    // Modified two days apart at noon UTC, so that they fall on days of their own in any zone.
    let noon = |day: u64| {
        SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_000 / 86_400 * 86_400 + 43_200 + day * 172_800)
    };
    for (index, name) in ["a/IMG_2.jpg", "a/IMG_10.jpg", "b/IMG_1.jpg", "b/clip.mp4"]
        .iter()
        .enumerate()
    {
        common::set_modified(&photos.join(name), noon(index as u64));
    }
    test.library.start();
    test.library.add_library_folders(&[photos]).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let (img_1, img_2, img_10, clip) = (
        id_of(library, "IMG_1.jpg"),
        id_of(library, "IMG_2.jpg"),
        id_of(library, "IMG_10.jpg"),
        id_of(library, "clip.mp4"),
    );

    // By the date taken, newest first: the days where they were taken.
    let timeline = library.timeline(&TimelineQuery::default()).unwrap();
    assert_eq!(timeline.total, 4);
    assert!(timeline.grouped);
    let groups: Vec<(Option<&str>, Vec<i64>)> = timeline
        .groups
        .iter()
        .map(|group| (group.day.as_deref(), group.items.iter().map(|entry| entry.0).collect()))
        .collect();
    assert_eq!(
        groups,
        [
            (Some("2024-05-22"), vec![clip]),
            (Some("2024-05-21"), vec![img_10, img_2]),
            (Some("2024-05-20"), vec![img_1]),
        ]
    );
    let entry_10 = timeline.groups[1].items[0];
    assert_eq!(entry_10, (img_10, 750, 0, 0, 18 * 60, 1));
    let clip_entry = timeline.groups[0].items[0];
    assert_eq!(clip_entry, (clip, 1778, 1, 4_000, 12 * 60, 1));

    assert_eq!(
        ids(library, &query(SortField::Taken, SortOrder::Asc)),
        [img_1, img_2, img_10, clip]
    );
    let photos_only = TimelineQuery {
        show: ShowFilter::Photos,
        ..TimelineQuery::default()
    };
    assert_eq!(ids(library, &photos_only), [img_10, img_2, img_1]);
    let videos_only = TimelineQuery {
        show: ShowFilter::Videos,
        ..TimelineQuery::default()
    };
    assert_eq!(ids(library, &videos_only), [clip]);

    // By name, as Explorer sorts: one grid.
    let by_name = query(SortField::Name, SortOrder::Asc);
    assert_eq!(days(library, &by_name), [None]);
    assert!(!library.timeline(&by_name).unwrap().grouped);
    assert_eq!(
        file_names(library, &ids(library, &by_name)),
        ["clip.mp4", "IMG_1.jpg", "IMG_2.jpg", "IMG_10.jpg"]
    );
    assert_eq!(
        ids(library, &query(SortField::Name, SortOrder::Desc)),
        [img_10, img_2, img_1, clip]
    );

    let by_size = ids(library, &query(SortField::Size, SortOrder::Desc));
    let sizes: Vec<u64> = by_size
        .iter()
        .map(|id| library.item_details(*id).unwrap().size_bytes)
        .collect();
    assert!(sizes.windows(2).all(|pair| pair[0] >= pair[1]), "{sizes:?}");

    // By the date modified: the PC's days.
    let by_modified = query(SortField::Modified, SortOrder::Desc);
    assert_eq!(ids(library, &by_modified), [clip, img_1, img_10, img_2]);
    let expected: Vec<Option<String>> = (0..4)
        .rev()
        .map(|day| {
            let unix = noon(day).duration_since(SystemTime::UNIX_EPOCH).unwrap().as_secs() as i64;
            Some(Local.timestamp_opt(unix, 0).unwrap().format("%Y-%m-%d").to_string())
        })
        .collect();
    assert_eq!(days(library, &by_modified), expected);
    assert_eq!(
        library
            .timeline(&query(SortField::Added, SortOrder::Desc))
            .unwrap()
            .total,
        4
    );

    // An album's items alone.
    let album = library.create_album("Picks", &[img_2, clip]).unwrap();
    let AlbumRef::Own { id: album_id } = album.album else {
        panic!("an album of one's own")
    };
    let in_album = TimelineQuery {
        album: Some(AlbumRef::Own { id: album_id }),
        ..TimelineQuery::default()
    };
    assert_eq!(ids(library, &in_album), [clip, img_2]);
    let folder_album = library
        .albums()
        .unwrap()
        .folders
        .into_iter()
        .find(|album| album.name == "a")
        .unwrap();
    let in_folder = TimelineQuery {
        album: Some(folder_album.album),
        ..TimelineQuery::default()
    };
    assert_eq!(ids(library, &in_folder), [img_10, img_2]);
}

#[test]
fn albums_from_folders_follow_their_folders() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("root.jpg"), "2025:12:01 12:00:00", 64, 48);
    photo_taken(
        &photos.join("2026").join("Alps").join("a1.jpg"),
        "2026:01:10 09:00:00",
        64,
        48,
    );
    photo_taken(
        &photos.join("2026").join("Alps").join("a2.jpg"),
        "2026:01:11 09:00:00",
        64,
        48,
    );
    photo_taken(
        &photos.join("2026").join("Rome").join("r1.jpg"),
        "2026:03:01 09:00:00",
        64,
        48,
    );
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;

    let folders = library.albums().unwrap().folders;
    let names: Vec<&str> = folders.iter().map(|album| album.name.as_str()).collect();
    // The newest first; `2026` holds only folders and is no album.
    assert_eq!(names, ["Rome", "Alps", "Photos"]);
    let alps = &folders[1];
    assert_eq!(alps.item_count, 2);
    assert_eq!(alps.first_day.as_deref(), Some("2026-01-10"));
    assert_eq!(alps.last_day.as_deref(), Some("2026-01-11"));
    assert_eq!(alps.cover_item_id, Some(id_of(library, "a2.jpg")));
    assert_eq!(alps.cover_stamp, Some(1));
    assert_eq!(
        alps.path.as_deref(),
        Some(photos.join("2026").join("Alps").to_string_lossy().as_ref())
    );
    assert_eq!(
        alps.parent_path.as_deref(),
        Some(photos.join("2026").to_string_lossy().as_ref())
    );
    assert!(!alps.hidden);
    assert_eq!(alps.changed_at, None);
    assert_eq!(
        folders[2].parent_path.as_deref(),
        Some(test.dir.path().to_string_lossy().as_ref())
    );

    // An item's details name the album of its folder.
    let a1 = library.item_details(id_of(library, "a1.jpg")).unwrap();
    assert_eq!(a1.albums.len(), 1);
    assert_eq!((a1.albums[0].album, a1.albums[0].name.as_str()), (alps.album, "Alps"));

    // Hidden, it stays in the list, marked.
    let AlbumRef::Folder { id: alps_folder } = alps.album else {
        panic!("an album from a folder")
    };
    library.set_folder_album_hidden(alps_folder, true).unwrap();
    let hidden = library
        .albums()
        .unwrap()
        .folders
        .into_iter()
        .find(|album| album.name == "Alps")
        .unwrap();
    assert!(hidden.hidden);
    assert!(library.item_details(a1.id).unwrap().albums.is_empty());
    library.set_folder_album_hidden(alps_folder, false).unwrap();
    assert!(matches!(
        library.set_folder_album_hidden(99_999, true),
        Err(Error::NotFound(_))
    ));

    // Switched off as a whole.
    let off = SettingsPatch {
        folder_albums: Some(false),
        ..SettingsPatch::default()
    };
    library.update_settings(off).unwrap();
    assert!(library.albums().unwrap().folders.is_empty());
    assert!(library.item_details(a1.id).unwrap().albums.is_empty());
    library
        .update_settings(SettingsPatch {
            folder_albums: Some(true),
            ..SettingsPatch::default()
        })
        .unwrap();

    // A renamed folder is an album under its new name; its item keeps its own albums.
    let r1 = id_of(library, "r1.jpg");
    let album = library.create_album("Trips", &[r1]).unwrap();
    fs::rename(photos.join("2026").join("Rome"), photos.join("2026").join("Roma")).unwrap();
    library.rescan(None).unwrap();
    test.wait_until_idle();
    let names: Vec<String> = library
        .albums()
        .unwrap()
        .folders
        .into_iter()
        .map(|album| album.name)
        .collect();
    assert_eq!(names, ["Roma", "Alps", "Photos"]);
    assert_eq!(id_of(library, "r1.jpg"), r1);
    let details = library.item_details(r1).unwrap();
    assert!(details.path.contains("Roma"), "{}", details.path);
    assert!(details.albums.iter().any(|link| link.album == album.album));
}

#[test]
fn albums_of_ones_own() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a1.jpg"), "2026:01:10 09:00:00", 64, 48);
    photo_taken(&photos.join("a2.jpg"), "2026:01:11 09:00:00", 64, 48);
    photo_taken(&photos.join("r1.jpg"), "2026:03:01 09:00:00", 64, 48);
    test.library.start();
    test.library.add_library_folders(&[photos]).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let (a1, a2, r1) = (
        id_of(library, "a1.jpg"),
        id_of(library, "a2.jpg"),
        id_of(library, "r1.jpg"),
    );

    let alps = library.create_album("  Alps ", &[a1, a2, a2, 99_999]).unwrap();
    assert_eq!(alps.name, "Alps");
    assert_eq!(alps.item_count, 2);
    assert_eq!(alps.cover_item_id, Some(a2));
    assert_eq!(
        (alps.first_day.as_deref(), alps.last_day.as_deref()),
        (Some("2026-01-10"), Some("2026-01-11"))
    );
    assert!(alps.changed_at.is_some());
    assert_eq!(alps.path, None);
    let AlbumRef::Own { id: alps_id } = alps.album else {
        panic!("an album of one's own")
    };
    std::thread::sleep(Duration::from_millis(5));
    let rome = library.create_album("Rome", &[r1]).unwrap();
    let AlbumRef::Own { id: rome_id } = rome.album else {
        panic!("an album of one's own")
    };
    let order: Vec<String> = library
        .albums()
        .unwrap()
        .own
        .into_iter()
        .map(|album| album.name)
        .collect();
    assert_eq!(order, ["Rome", "Alps"]);

    // Items already in it stay once; the album changed most recently comes first.
    std::thread::sleep(Duration::from_millis(5));
    let alps = library.add_to_album(alps_id, &[a1, r1]).unwrap();
    assert_eq!(alps.item_count, 3);
    assert_eq!(alps.cover_item_id, Some(r1));
    let order: Vec<String> = library
        .albums()
        .unwrap()
        .own
        .into_iter()
        .map(|album| album.name)
        .collect();
    assert_eq!(order, ["Alps", "Rome"]);

    library.remove_from_album(alps_id, &[r1]).unwrap();
    let alps = library.rename_album(alps_id, "Alps 2026").unwrap();
    assert_eq!((alps.name.as_str(), alps.item_count), ("Alps 2026", 2));
    assert!(matches!(library.rename_album(alps_id, "  "), Err(Error::Invalid(_))));
    assert!(matches!(library.create_album("", &[]), Err(Error::Invalid(_))));
    assert!(matches!(library.add_to_album(99_999, &[a1]), Err(Error::NotFound(_))));
    assert!(matches!(library.rename_album(99_999, "x"), Err(Error::NotFound(_))));

    let links = library.item_details(a1).unwrap().albums;
    assert!(
        links
            .iter()
            .any(|link| link.album == AlbumRef::Own { id: alps_id } && link.name == "Alps 2026")
    );

    // Deleting an album keeps its items and their files.
    library.delete_album(alps_id).unwrap();
    assert!(matches!(library.delete_album(alps_id), Err(Error::NotFound(_))));
    let own = library.albums().unwrap().own;
    assert_eq!(own.len(), 1);
    assert_eq!(own[0].album, AlbumRef::Own { id: rome_id });
    assert_eq!(timeline_ids(library).len(), 3);
    assert!(test.changes() > 0);
}

#[test]
fn scanning_again_finds_new_changed_moved_and_removed_files() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a").join("one.jpg"), "2024:01:01 10:00:00", 64, 48);
    photo_taken(&photos.join("a").join("two.jpg"), "2024:01:02 10:00:00", 64, 48);
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let one = id_of(library, "one.jpg");
    let two = id_of(library, "two.jpg");
    let album = library.create_album("Kept", &[two]).unwrap();
    let AlbumRef::Own { id: album_id } = album.album else {
        panic!("an album of one's own")
    };

    // New.
    photo_taken(&photos.join("a").join("three.jpg"), "2024:01:03 10:00:00", 64, 48);
    library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(timeline_ids(library).len(), 3);
    let three = id_of(library, "three.jpg");

    // Changed: read again, with a new stamp.
    photo_taken(&photos.join("a").join("one.jpg"), "2024:02:01 10:00:00", 128, 96);
    library.rescan(None).unwrap();
    test.wait_until_idle();
    let changed = library.item_details(one).unwrap();
    assert_eq!(changed.stamp, 2);
    assert_eq!(changed.taken_local, "2024-02-01T10:00:00");
    assert_eq!(changed.width, Some(128));

    // Moved, then its folder renamed: the same item, still in its album.
    fs::create_dir_all(photos.join("b")).unwrap();
    fs::rename(photos.join("a").join("two.jpg"), photos.join("b").join("two.jpg")).unwrap();
    library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(id_of(library, "two.jpg"), two);
    fs::rename(photos.join("b"), photos.join("c")).unwrap();
    library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(id_of(library, "two.jpg"), two);
    assert_eq!(library.item_path(two).unwrap(), photos.join("c").join("two.jpg"));
    assert_eq!(library.albums().unwrap().own[0].item_count, 1);

    // Removed, from the library and from its album.
    fs::remove_file(photos.join("a").join("three.jpg")).unwrap();
    fs::remove_dir_all(photos.join("c")).unwrap();
    library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(timeline_ids(library), [one]);
    assert!(matches!(library.item_details(three), Err(Error::NotFound(_))));
    assert!(matches!(library.item_path(two), Err(Error::NotFound(_))));
    let kept = library
        .albums()
        .unwrap()
        .own
        .into_iter()
        .find(|album| album.album == AlbumRef::Own { id: album_id });
    assert_eq!(kept.unwrap().item_count, 0);
    let folders: Vec<String> = library
        .albums()
        .unwrap()
        .folders
        .into_iter()
        .map(|album| album.name)
        .collect();
    assert_eq!(folders, ["a"]);
}

#[test]
fn library_folders_take_in_those_inside_and_go_missing() {
    let mut test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("2026").join("x.jpg"), "2026:01:01 10:00:00", 64, 48);
    photo_taken(&photos.join("other").join("y.jpg"), "2026:01:02 10:00:00", 64, 48);
    test.library.start();
    let folders = test.library.add_library_folders(&[photos.join("2026")]).unwrap();
    assert_eq!(folders.len(), 1);
    test.wait_until_idle();
    let x = id_of(&test.library, "x.jpg");

    // A folder inside a library folder adds nothing.
    fs::create_dir_all(photos.join("2026").join("inner")).unwrap();
    let folders = test
        .library
        .add_library_folders(&[photos.join("2026").join("inner")])
        .unwrap();
    assert_eq!(folders.len(), 1);
    // One that holds a library folder takes its place, with its items.
    let folders = test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    assert_eq!(folders.len(), 1);
    assert_eq!(folders[0].path, photos.to_string_lossy());
    test.wait_until_idle();
    assert_eq!(id_of(&test.library, "x.jpg"), x);
    assert_eq!(timeline_ids(&test.library).len(), 2);
    let info = &test.library.library_folders().unwrap()[0];
    assert_eq!(info.state, FolderState::UpToDate);
    assert_eq!(info.progress, None);
    assert_eq!((info.item_count, info.folder_count), (2, 4));
    assert!(matches!(
        test.library.add_library_folders(&[photos.join("nowhere")]),
        Err(Error::NotFound(_))
    ));
    assert!(matches!(test.library.rescan(Some(99_999)), Err(Error::NotFound(_))));

    // Not there: its items stay as they were.
    let away = test.dir.path().join("Photos-away");
    fs::rename(&photos, &away).unwrap();
    test.library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(test.library.library_folders().unwrap()[0].state, FolderState::Missing);
    assert_eq!(timeline_ids(&test.library).len(), 2);
    fs::rename(&away, &photos).unwrap();
    test.library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(test.library.library_folders().unwrap()[0].state, FolderState::UpToDate);

    // What the next start finds.
    test.reopen();
    assert_eq!(test.library.library_folders().unwrap().len(), 1);
    assert_eq!(test.library.status().items_total, 2);

    let id = test.library.library_folders().unwrap()[0].id;
    test.library.remove_library_folder(id).unwrap();
    assert!(test.library.library_folders().unwrap().is_empty());
    assert!(timeline_ids(&test.library).is_empty());
    assert!(photos.join("2026").join("x.jpg").exists());
    assert!(matches!(
        test.library.remove_library_folder(id),
        Err(Error::NotFound(_))
    ));
}

#[test]
fn thumbnails_are_made_kept_and_made_again() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    write_jpeg(
        &photos.join("turned.jpg"),
        800,
        600,
        Some(&Exif {
            orientation: Some(6),
            date_time_original: Some("2026:01:01 10:00:00"),
            ..Exif::default()
        }),
    );
    common::write_tiff(&photos.join("scan.tif"), 3000, 2000);
    fs::write(photos.join("broken.jpg"), b"this is no jpeg").unwrap();
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let status = library.status();
    assert_eq!((status.thumbnails_total, status.thumbnails_done), (3, 3));

    // Turned a quarter clockwise by its orientation: the stored left column, blue below red, is now the top row.
    let turned = id_of(library, "turned.jpg");
    let thumbnail = library.thumbnail(turned, ThumbnailSize::Grid).unwrap().unwrap();
    assert_eq!(thumbnail.mime_type, "image/jpeg");
    let image = image::load_from_memory(&thumbnail.bytes).unwrap().to_rgb8();
    assert_eq!(image.dimensions(), (360, 480));
    let top_left = image.get_pixel(40, 40).0;
    let top_right = image.get_pixel(320, 40).0;
    assert!(top_left[2] > 150 && top_left[0] < 100, "{top_left:?}");
    assert!(top_right[0] > 150 && top_right[2] < 100, "{top_right:?}");
    let timeline = library.timeline(&TimelineQuery::default()).unwrap();
    let entry = timeline
        .groups
        .iter()
        .flat_map(|group| &group.items)
        .find(|entry| entry.0 == turned)
        .unwrap();
    assert_eq!(entry.1, 750);

    // A TIFF, which the WebView cannot show, gets a preview.
    let scan = id_of(library, "scan.tif");
    let details = library.item_details(scan).unwrap();
    assert!(!details.viewable);
    assert_eq!(
        (details.format.as_str(), details.width, details.height),
        ("TIFF", Some(3000), Some(2000))
    );
    let preview = library.thumbnail(scan, ThumbnailSize::Preview).unwrap().unwrap();
    assert_eq!(
        image::load_from_memory(&preview.bytes).unwrap().dimensions(),
        (2560, 1707)
    );
    let grid = library.thumbnail(scan, ThumbnailSize::Grid).unwrap().unwrap();
    assert_eq!(image::load_from_memory(&grid.bytes).unwrap().dimensions(), (540, 360));

    // Nothing decodes it: no thumbnail, and the item is still there.
    let broken = id_of(library, "broken.jpg");
    assert_eq!(library.thumbnail(broken, ThumbnailSize::Grid).unwrap(), None);
    assert!(matches!(
        library.thumbnail(99_999, ThumbnailSize::Grid),
        Err(Error::NotFound(_))
    ));

    let cache = library.thumbnail_cache().unwrap();
    assert_eq!(cache.thumbnails, 3);
    assert!(cache.bytes > 0);
    assert!(cache.path.ends_with("thumbnails.sqlite"));

    // Deleted, they are made again.
    library.clear_thumbnails().unwrap();
    assert_eq!(library.thumbnail_cache().unwrap().thumbnails, 0);
    test.wait_until_idle();
    assert_eq!(library.thumbnail_cache().unwrap().thumbnails, 2);

    // A changed file gets a thumbnail of what it is now.
    write_jpeg(&photos.join("turned.jpg"), 1000, 500, None);
    library.rescan(None).unwrap();
    test.wait_until_idle();
    let details = library.item_details(turned).unwrap();
    // A new stamp when the scan found it changed, and another when reading it found its orientation gone.
    assert_eq!(details.stamp, 3);
    let thumbnail = library.thumbnail(turned, ThumbnailSize::Grid).unwrap().unwrap();
    assert_eq!(
        image::load_from_memory(&thumbnail.bytes).unwrap().dimensions(),
        (720, 360)
    );
}

#[test]
fn copying_never_overwrites() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a.jpg"), "2026:01:01 10:00:00", 64, 48);
    let elsewhere = test.folder("Elsewhere");
    fs::write(elsewhere.join("a.jpg"), b"someone else's").unwrap();
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let a = id_of(library, "a.jpg");

    let report = library.copy_items(&[a, 99_999], &elsewhere).unwrap();
    assert_eq!((report.copied, report.failed), (1, 1));
    assert_eq!(report.destination, elsewhere.to_string_lossy());
    assert_eq!(fs::read(elsewhere.join("a.jpg")).unwrap(), b"someone else's");
    assert_eq!(
        fs::read(elsewhere.join("a (2).jpg")).unwrap(),
        fs::read(photos.join("a.jpg")).unwrap()
    );
    assert!(matches!(
        library.copy_items(&[a], &photos.join("nowhere")),
        Err(Error::NotFound(_))
    ));

    // Copied into a folder of the library, the copy joins it and the album of its folder.
    let copies = photos.join("Copies");
    fs::create_dir_all(&copies).unwrap();
    library.copy_items(&[a], &copies).unwrap();
    assert!(wait_for(20, || timeline_ids(library).len() == 2));
    test.wait_until_idle();
    assert!(
        library
            .albums()
            .unwrap()
            .folders
            .iter()
            .any(|album| album.name == "Copies" && album.item_count == 1)
    );
}

/// The id of the item whose file is at `path`.
fn id_at(library: &Library, path: &Path) -> i64 {
    timeline_ids(library)
        .into_iter()
        .find(|id| library.item_path(*id).unwrap() == path)
        .unwrap_or_else(|| panic!("no item at {}", path.display()))
}

#[test]
fn moving_keeps_items_in_their_albums_and_never_replaces_a_file() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    let (inbox, trip) = (photos.join("Inbox"), photos.join("Trip"));
    photo_taken(&inbox.join("a.jpg"), "2026:01:01 10:00:00", 64, 48);
    photo_taken(&inbox.join("b.jpg"), "2026:01:02 10:00:00", 64, 48);
    photo_taken(&trip.join("a.jpg"), "2026:01:03 10:00:00", 32, 24);
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let a = id_at(library, &inbox.join("a.jpg"));
    let b = id_at(library, &inbox.join("b.jpg"));
    let trip_a = id_at(library, &trip.join("a.jpg"));
    library.create_album("Mine", &[a]).unwrap();
    let (a_bytes, trip_a_bytes) = (
        fs::read(inbox.join("a.jpg")).unwrap(),
        fs::read(trip.join("a.jpg")).unwrap(),
    );

    let report = library.move_items(&[a, b, 99_999], &trip).unwrap();
    assert_eq!(
        (report.moved, report.failed, report.already_there, report.in_library),
        (2, 1, 0, true)
    );
    assert_eq!(report.destination, trip.to_string_lossy());
    // Nothing is replaced: the a.jpg moved takes the next free name.
    assert_eq!(fs::read(trip.join("a.jpg")).unwrap(), trip_a_bytes);
    assert_eq!(fs::read(trip.join("a (2).jpg")).unwrap(), a_bytes);
    assert!(trip.join("b.jpg").exists());
    assert!(!inbox.join("a.jpg").exists() && !inbox.join("b.jpg").exists());
    // The same items, where their files are now, at once; and still in their album.
    assert_eq!(library.item_path(a).unwrap(), trip.join("a (2).jpg"));
    assert_eq!(library.item_path(b).unwrap(), trip.join("b.jpg"));
    assert_eq!(library.item_path(trip_a).unwrap(), trip.join("a.jpg"));
    let (mut ids, mut expected) = (timeline_ids(library), vec![a, b, trip_a]);
    ids.sort_unstable();
    expected.sort_unstable();
    assert_eq!(ids, expected);
    assert_eq!(library.albums().unwrap().own[0].item_count, 1);
    test.wait_until_idle();
    let folders = library.albums().unwrap().folders;
    assert!(
        folders
            .iter()
            .any(|album| album.name == "Trip" && album.item_count == 3)
    );
    assert!(!folders.iter().any(|album| album.name == "Inbox"));
    assert_eq!(file_names(library, &[a]), ["a (2).jpg"]);

    // An item already in the folder stays where it is.
    let again = library.move_items(&[b], &trip).unwrap();
    assert_eq!((again.moved, again.already_there), (0, 1));
    assert!(trip.join("b.jpg").exists());

    // Into a folder the library does not know yet, which then is an album of its own.
    let new = photos.join("2026").join("New");
    fs::create_dir_all(&new).unwrap();
    assert_eq!(library.move_items(&[b], &new).unwrap().moved, 1);
    assert_eq!(library.item_path(b).unwrap(), new.join("b.jpg"));
    test.wait_until_idle();
    assert!(
        library
            .albums()
            .unwrap()
            .folders
            .iter()
            .any(|album| album.name == "New" && album.item_count == 1)
    );
}

#[test]
fn moving_while_the_library_makes_thumbnails_loses_nothing() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    let (inbox, sorted) = (photos.join("Inbox"), photos.join("Sorted"));
    // Large PNGs, which no decoder reads at a reduced scale: the thumbnails take a while.
    for n in 0..48 {
        write_png(&inbox.join(format!("IMG_{n}.png")), 1200, 900);
    }
    fs::create_dir_all(&sorted).unwrap();
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    let library = &test.library;
    // Once they are read, while their thumbnails are being made; and the folders are watched.
    assert!(wait_for(30, || {
        let status = library.status();
        status.items_total == 48 && status.items_read == 48
    }));
    let ids = timeline_ids(library);
    let (moving, _) = ids.split_at(24);
    assert_eq!(library.move_items(moving, &sorted).unwrap().moved, 24);
    test.wait_until_idle();

    let (mut before, mut after) = (ids.clone(), timeline_ids(library));
    before.sort_unstable();
    after.sort_unstable();
    assert_eq!(after, before, "the same items, none lost and none twice");
    for &id in &ids {
        let details = library.item_details(id).unwrap();
        assert_eq!(details.width, Some(1200), "{} was read", details.file_name);
        assert!(
            library.thumbnail(id, ThumbnailSize::Grid).unwrap().is_some(),
            "{} has its thumbnail",
            details.path
        );
    }
    for &id in moving {
        let details = library.item_details(id).unwrap();
        assert_eq!(Path::new(&details.path).parent(), Some(sorted.as_path()));
    }
}

#[test]
fn moving_out_of_the_library_lets_items_go() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a.jpg"), "2026:01:01 10:00:00", 64, 48);
    photo_taken(&photos.join("b.jpg"), "2026:01:02 10:00:00", 64, 48);
    let elsewhere = test.folder("Elsewhere");
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let (a, b) = (id_of(library, "a.jpg"), id_of(library, "b.jpg"));
    library.create_album("Both", &[a, b]).unwrap();

    let report = library.move_items(&[a], &elsewhere).unwrap();
    assert_eq!((report.moved, report.in_library), (1, false));
    assert!(elsewhere.join("a.jpg").exists() && !photos.join("a.jpg").exists());
    assert_eq!(timeline_ids(library), [b]);
    assert_eq!(library.albums().unwrap().own[0].item_count, 1);
    assert!(matches!(
        library.thumbnail(a, ThumbnailSize::Grid),
        Err(Error::NotFound(_))
    ));
    // A folder the scan leaves out is outside the library too.
    let hidden = photos.join(".hidden");
    fs::create_dir_all(&hidden).unwrap();
    assert!(!library.move_items(&[b], &hidden).unwrap().in_library);
    assert!(timeline_ids(library).is_empty());
    assert!(matches!(
        library.move_items(&[b], &photos.join("nowhere")),
        Err(Error::NotFound(_))
    ));
}

#[test]
fn indexing_quietly_finishes_as_well() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    for n in 0..12 {
        photo_taken(&photos.join(format!("IMG_{n}.jpg")), "2026:01:01 10:00:00", 64, 48);
    }
    // As Shoebox started with Windows indexes: quietly, until its window opens.
    test.library.set_quiet_indexing(true);
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    assert!(wait_for(30, || test.library.status().items_read == 12));
    test.library.set_quiet_indexing(false);
    test.wait_until_idle();
    assert_eq!(timeline_ids(&test.library).len(), 12);
}

#[test]
fn a_videos_frame_becomes_a_photo_on_its_day_beside_it() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    let clip = photos.join("Alps").join("IMG_0931.MOV");
    write_video(
        &clip,
        &Video {
            brand: b"qt  ",
            movie_header_unix: None,
            duration_ms: 42_000,
            width: 1920,
            height: 1080,
            turned: false,
            keys: &[("com.apple.quicktime.creationdate", "2026-11-28T16:50:12+0100")],
        },
    );
    photo_taken(&photos.join("Alps").join("IMG_0930.jpg"), "2026:11:28 16:49:00", 64, 48);
    let original = fs::read(&clip).unwrap();
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let video = id_of(library, "IMG_0931.MOV");
    let photo = id_of(library, "IMG_0930.jpg");

    // The facts its boxes tell; it is a QuickTime file, which the WebView is asked about as an MP4 one.
    let info = library.video_info(video).unwrap();
    assert_eq!(info.duration_ms, Some(42_000));
    assert_eq!((info.width, info.height), (Some(1920), Some(1080)));
    assert!(info.mime_type.as_deref().unwrap().starts_with("video/mp4"));
    assert!(matches!(library.video_info(photo), Err(Error::Invalid(_))));

    // A frame 12.48 seconds in, as the viewer draws it.
    let mut jpeg = Vec::new();
    image::codecs::jpeg::JpegEncoder::new(&mut jpeg)
        .encode_image(&common::quarters(48, 27))
        .unwrap();
    let saved = library.save_video_frame(video, 12_480, &jpeg).unwrap();
    assert_eq!(saved.file_name, "IMG_0931_00m12s.jpg");
    assert_eq!(Path::new(&saved.path).parent(), clip.parent());
    // Saved again at the same moment, it never replaces the first.
    let again = library.save_video_frame(video, 12_900, &jpeg).unwrap();
    assert_eq!(again.file_name, "IMG_0931_00m12s (2).jpg");
    assert!(matches!(
        library.save_video_frame(video, 0, b"no jpeg"),
        Err(Error::Invalid(_))
    ));
    assert!(matches!(
        library.save_video_frame(photo, 0, &jpeg),
        Err(Error::Invalid(_))
    ));

    // The library reads it at once: taken at the video's moment, on its day, in the video's zone.
    assert!(wait_for(20, || timeline_ids(library).len() == 4));
    test.wait_until_idle();
    let frame = library.item_details(id_of(library, "IMG_0931_00m12s.jpg")).unwrap();
    assert_eq!(frame.taken_local, "2026-11-28T16:50:24");
    assert_eq!(frame.taken_offset_minutes, Some(60));
    assert_eq!(frame.taken_source, TakenSource::ExifOriginal);
    assert_eq!((frame.width, frame.height), (Some(48), Some(27)));
    // The video itself is as it was.
    assert_eq!(fs::read(&clip).unwrap(), original);
}

#[test]
fn a_video_the_system_cannot_convert_says_so() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    // An AVI file with nothing in it Shoebox can read: no system decodes it, Windows' Media Foundation least of all.
    fs::write(photos.join("MVI_2041.AVI"), b"RIFF\x04\0\0\0AVI ").unwrap();
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let video = id_of(library, "MVI_2041.AVI");
    let info = library.video_info(video).unwrap();
    assert_eq!(info.mime_type, None);
    assert!(!info.convertible);

    let started = library.prepare_video(video).unwrap();
    assert_eq!(started.state, PreparationState::Preparing);
    let failed = |events: &[LibraryEvent]| {
        events.iter().any(|event| {
            matches!(event, LibraryEvent::Video(preparation)
                if preparation.item_id == video
                    && preparation.state == PreparationState::Failed
                    && preparation.error == Some(ErrorCode::Decode))
        })
    };
    assert!(wait_for(20, || failed(&test.events.lock().unwrap())));
    assert_eq!(library.video_cache().videos, 0);
    library.clear_video_cache().unwrap();
    assert!(library.converted_videos_dir().ends_with("videos"));
}

#[test]
fn the_recycle_bin_takes_files_and_the_library_lets_them_go() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a.jpg"), "2026:01:01 10:00:00", 64, 48);
    photo_taken(&photos.join("b.jpg"), "2026:01:02 10:00:00", 64, 48);
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let (a, b) = (id_of(library, "a.jpg"), id_of(library, "b.jpg"));
    library.create_album("Both", &[a, b]).unwrap();

    assert_eq!(library.move_to_recycle_bin(&[a, 99_999]).unwrap(), 1);
    assert!(!photos.join("a.jpg").exists());
    assert!(photos.join("b.jpg").exists());
    assert_eq!(timeline_ids(library), [b]);
    assert_eq!(library.albums().unwrap().own[0].item_count, 1);
    assert!(matches!(
        library.thumbnail(a, ThumbnailSize::Grid),
        Err(Error::NotFound(_))
    ));

    // A file already gone leaves the library without being moved.
    fs::remove_file(photos.join("b.jpg")).unwrap();
    assert_eq!(library.move_to_recycle_bin(&[b]).unwrap(), 0);
    assert!(timeline_ids(library).is_empty());
}

#[test]
fn the_search_finds_albums_items_and_files() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    let taken = |path: &Path, date: &str, make: &str, model: &str| {
        write_jpeg(
            path,
            64,
            48,
            Some(&Exif {
                date_time_original: Some(date),
                make: Some(make),
                model: Some(model),
                ..Exif::default()
            }),
        );
    };
    taken(
        &photos.join("Alps weekend").join("IMG_1.jpg"),
        "2026:11:28 16:50:00",
        "Apple",
        "iPhone 15 Pro",
    );
    taken(
        &photos.join("Sea").join("DSC_2.JPG"),
        "2024:08:18 10:00:00",
        "SONY",
        "ILCE-7M3",
    );
    let files = test.dir.path().join("Downloads").join("From phone");
    fs::create_dir_all(&files).unwrap();
    fs::write(files.join("Alps hut tour.gpx"), b"<gpx/>").unwrap();
    fs::write(files.join("Boarding pass.pdf"), b"%PDF-1.7").unwrap();
    test.library.configure_receiving(ReceiveSetup {
        port: 0,
        default_folder: test.dir.path().join("Pictures").join("From phone"),
        default_files_folder: files.clone(),
        page: std::sync::Arc::new(|_| None::<PageAsset>),
    });
    test.library.start();
    // The files folder is a library folder like any other: its files are found with the items.
    test.library
        .add_library_folders(&[photos.clone(), files.clone()])
        .unwrap();
    test.wait_until_idle();
    let library = &test.library;
    let (alps, sea) = (id_of(library, "IMG_1.jpg"), id_of(library, "DSC_2.JPG"));
    library.create_album("Holidays", &[sea]).unwrap();

    let search = |filter: SearchFilter| {
        library
            .search(&SearchQuery {
                filter,
                show: ShowFilter::All,
                limit: 10,
                file_limit: 10,
            })
            .unwrap()
    };
    let text = |text: &str| SearchFilter {
        text: text.into(),
        ..SearchFilter::default()
    };
    let item_ids = |results: &shoebox_core::SearchResults| -> Vec<i64> {
        results
            .items
            .iter()
            .flat_map(|group| &group.items)
            .map(|entry| entry.0)
            .collect()
    };

    // A folder's name finds its album, its items and the files named alike.
    let found = search(text("ALPS"));
    assert_eq!(
        found.albums.iter().map(|album| album.name.as_str()).collect::<Vec<_>>(),
        ["Alps weekend"]
    );
    assert_eq!((found.photos, found.videos, item_ids(&found)), (1, 0, vec![alps]));
    assert_eq!(found.files.len(), 1);
    assert_eq!(found.files[0].kind, FileKind::Other);
    assert_eq!(found.items[0].day.as_deref(), Some("2026-11-28"));

    // An album's name finds its items; a camera's its photos.
    assert_eq!(item_ids(&search(text("holidays"))), [sea]);
    assert_eq!(item_ids(&search(text("sony"))), [sea]);
    let iphone = SearchFilter {
        camera: Some("iPhone 15 Pro".into()),
        ..SearchFilter::default()
    };
    let found = search(iphone);
    assert_eq!(item_ids(&found), [alps]);
    assert!(found.albums.is_empty() && found.files.is_empty());

    // Days, extensions, and words together.
    let august = SearchFilter {
        from_day: Some("2024-08-01".into()),
        to_day: Some("2024-08-31".into()),
        ..SearchFilter::default()
    };
    assert_eq!(item_ids(&search(august)), [sea]);
    let jpegs = SearchFilter {
        extension: Some("jpg".into()),
        ..SearchFilter::default()
    };
    assert_eq!(item_ids(&search(jpegs)), [alps, sea]);
    let pdfs = SearchFilter {
        extension: Some("pdf".into()),
        ..SearchFilter::default()
    };
    let found = search(pdfs);
    assert_eq!((found.photos, found.files.len()), (0, 1));
    assert!(item_ids(&search(text("alps sea"))).is_empty());
    assert!(
        item_ids(&search(text("  "))).is_empty(),
        "a search for nothing finds nothing"
    );

    // Only videos listed, but every photo counted.
    let videos_only = library
        .search(&SearchQuery {
            filter: text("img"),
            show: ShowFilter::Videos,
            limit: 10,
            file_limit: 10,
        })
        .unwrap();
    assert_eq!((videos_only.photos, item_ids(&videos_only).len()), (1, 0));

    // The page of a search's results is a timeline.
    let results = library
        .timeline(&TimelineQuery {
            search: Some(text("sea")),
            ..TimelineQuery::default()
        })
        .unwrap();
    assert_eq!(results.total, 1);

    let overview = library.search_overview().unwrap();
    assert_eq!((overview.photos, overview.videos, overview.files), (2, 0, 2));
    assert_eq!(overview.albums, 3, "Holidays, Alps weekend and Sea");
    assert_eq!(
        overview
            .months
            .iter()
            .map(|month| month.month.as_str())
            .collect::<Vec<_>>(),
        ["2026-11", "2024-08"]
    );
    assert!(
        overview
            .cameras
            .iter()
            .any(|camera| camera.camera == "iPhone 15 Pro" && camera.make.as_deref() == Some("Apple"))
    );
    let jpg = overview
        .extensions
        .iter()
        .find(|count| count.extension == "jpg")
        .unwrap();
    assert_eq!((jpg.items, jpg.files), (2, 0));
}

#[test]
fn settings_are_kept() {
    let mut test = TestLibrary::new();
    let patch = SettingsPatch {
        theme: Some("midnight".into()),
        language: Some("de".into()),
        thumbnail_size: Some(2),
        sort: Some(SortField::Modified),
        order: Some(SortOrder::Asc),
        first_run_done: Some(true),
        ..SettingsPatch::default()
    };
    let settings = test.library.update_settings(patch).unwrap();
    assert_eq!(settings.theme, "midnight");
    assert_eq!(settings.accent, "blue");
    assert!(matches!(
        test.library.update_settings(SettingsPatch {
            thumbnail_size: Some(0),
            ..SettingsPatch::default()
        }),
        Err(Error::Invalid(_))
    ));
    test.reopen();
    assert_eq!(test.library.settings().unwrap(), settings);
    assert_eq!(test.library.data_dir(), test.data());
    assert!(test.data().join("library.sqlite").exists());
    assert!(test.data().join("thumbnails.sqlite").exists());
}

#[test]
fn watching_sees_what_changes() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    photo_taken(&photos.join("first.jpg"), "2026:01:01 10:00:00", 64, 48);
    test.library.start();
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    test.wait_until_idle();
    let library = &test.library;

    photo_taken(&photos.join("New").join("second.jpg"), "2026:01:02 10:00:00", 64, 48);
    assert!(
        wait_for(30, || timeline_ids(library).len() == 2),
        "the new file did not show up"
    );
    fs::remove_file(photos.join("first.jpg")).unwrap();
    assert!(
        wait_for(30, || timeline_ids(library).len() == 1),
        "the removed file did not go"
    );

    // Not watching, a change waits for the next scan.
    library
        .update_settings(SettingsPatch {
            watch_folders: Some(false),
            ..SettingsPatch::default()
        })
        .unwrap();
    test.wait_until_idle();
    photo_taken(&photos.join("third.jpg"), "2026:01:03 10:00:00", 64, 48);
    std::thread::sleep(Duration::from_secs(3));
    assert_eq!(timeline_ids(library).len(), 1);
    library.rescan(None).unwrap();
    test.wait_until_idle();
    assert_eq!(timeline_ids(library).len(), 2);
}

#[test]
fn pausing_holds_the_indexer() {
    let test = TestLibrary::new();
    no_watching(&test);
    let photos = test.folder("Photos");
    photo_taken(&photos.join("a.jpg"), "2026:01:01 10:00:00", 64, 48);
    test.library.start();
    let status = test.library.set_paused(true);
    assert_eq!(
        (status.state, status.paused_reason),
        (IndexState::Paused, Some(PauseReason::User))
    );
    test.library.add_library_folders(std::slice::from_ref(&photos)).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(test.library.status().state, IndexState::Paused);
    assert!(timeline_ids(&test.library).is_empty());
    let status = test.library.set_paused(false);
    assert_eq!(status.paused_reason, None);
    test.wait_until_idle();
    assert_eq!(timeline_ids(&test.library).len(), 1);
    let events = test.events.lock().unwrap();
    assert!(
        events
            .iter()
            .any(|event| matches!(event, LibraryEvent::Status(status) if status.state == IndexState::Paused))
    );
    assert!(
        events
            .iter()
            .any(|event| matches!(event, LibraryEvent::Changed(change) if change.items))
    );
}

#[test]
fn counting_a_folder_for_the_first_start() {
    let test = TestLibrary::new();
    let photos = test.folder("Photos");
    write_png(&photos.join("a.png"), 8, 8);
    write_png(&photos.join("one").join("b.png"), 8, 8);
    write_png(&photos.join("one").join("two").join("c.png"), 8, 8);
    write_png(&photos.join(".hidden").join("d.png"), 8, 8);
    fs::write(photos.join("notes.txt"), b"x").unwrap();
    let count = Library::count_folder(&photos).unwrap();
    assert_eq!((count.files, count.folders), (3, 3));
    assert!(matches!(
        Library::count_folder(&photos.join("nowhere")),
        Err(Error::NotFound(_))
    ));
}
