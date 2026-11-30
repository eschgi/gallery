//! Receiving from a phone, through the real server on the loopback address: the phone's page and its session, a photo
//! sent in pieces with tus as Uppy sends it, its place in the upload folder and in the library, any other file in the
//! files folder and a program held until it is kept, an upload resumed after receiving stopped and started again, the
//! same file twice, a file deleted since, what the guard refuses, and the password.

mod common;

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use common::{Exif, TestLibrary, id_of, other_files, timeline_ids, wait_for, write_jpeg};
use gallery_core::{FileKind, PageAsset, ReceiveSetup, ReceiveState, ReceivedPlace};

struct Answer {
    status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Answer {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(header, _)| header.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.body).into_owned()
    }
}

/// One HTTP/1.1 request on a connection of its own, as a phone's browser could send it.
fn request(port: u16, method: &str, path: &str, headers: &[(&str, String)], body: &[u8]) -> Answer {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(30))).unwrap();
    let mut head = format!(
        "{method} {path} HTTP/1.1\r\nConnection: close\r\nContent-Length: {}\r\n",
        body.len()
    );
    if !headers.iter().any(|(name, _)| name.eq_ignore_ascii_case("host")) {
        head.push_str(&format!("Host: 127.0.0.1:{port}\r\n"));
    }
    for (name, value) in headers {
        head.push_str(&format!("{name}: {value}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes()).unwrap();
    stream.write_all(body).unwrap();
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).unwrap();
    let split = raw
        .windows(4)
        .position(|window| window == b"\r\n\r\n")
        .expect("a response head");
    let head = String::from_utf8_lossy(&raw[..split]).into_owned();
    let mut lines = head.lines();
    let status = lines
        .next()
        .unwrap()
        .split_whitespace()
        .nth(1)
        .unwrap()
        .parse()
        .unwrap();
    let headers = lines
        .filter_map(|line| line.split_once(':'))
        .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
        .collect();
    Answer {
        status,
        headers,
        body: raw[split + 4..].to_vec(),
    }
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in bytes.chunks(3) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, &b)| n | (u32::from(b) << (16 - 8 * i)));
        for i in 0..4 {
            out.push(if i <= chunk.len() {
                char::from(ALPHABET[((n >> (18 - 6 * i)) & 63) as usize])
            } else {
                '='
            });
        }
    }
    out
}

/// A phone: its session's cookie, and the port it sends to.
struct Phone {
    port: u16,
    cookie: String,
}

impl Phone {
    /// Opens the page, as the phone does after the scan.
    fn opens_the_page(port: u16) -> Phone {
        let page = request(
            port,
            "GET",
            "/",
            &[("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6)".into())],
            b"",
        );
        assert_eq!(page.status, 200);
        assert!(page.header("content-security-policy").is_some());
        let cookie = page
            .header("set-cookie")
            .expect("a session")
            .split(';')
            .next()
            .unwrap()
            .to_string();
        Phone { port, cookie }
    }

    fn tus(&self, method: &str, path: &str, extra: &[(&str, String)], body: &[u8]) -> Answer {
        let mut headers = vec![("Tus-Resumable", "1.0.0".to_string()), ("Cookie", self.cookie.clone())];
        headers.extend(extra.iter().cloned());
        request(self.port, method, path, &headers, body)
    }

    fn create(&self, name: &str, media_type: &str, length: usize) -> Answer {
        let metadata = format!(
            "filename {},filetype {},lastModified {},batch {},batchFiles {},batchBytes {}",
            base64(name.as_bytes()),
            base64(media_type.as_bytes()),
            base64(b"1764340000000"),
            base64(b"b1"),
            base64(b"1"),
            base64(length.to_string().as_bytes()),
        );
        self.tus(
            "POST",
            "/tus/",
            &[("Upload-Length", length.to_string()), ("Upload-Metadata", metadata)],
            b"",
        )
    }

    fn send(&self, location: &str, offset: usize, piece: &[u8]) -> Answer {
        self.tus(
            "PATCH",
            location,
            &[
                ("Upload-Offset", offset.to_string()),
                ("Content-Type", "application/offset+octet-stream".into()),
            ],
            piece,
        )
    }
}

fn photo(dir: &std::path::Path) -> Vec<u8> {
    let path = dir.join("source.jpg");
    write_jpeg(
        &path,
        64,
        48,
        Some(&Exif {
            date_time_original: Some("2026:11:28 16:41:00"),
            ..Exif::default()
        }),
    );
    std::fs::read(path).unwrap()
}

/// The folder every file that is no photo or video goes into.
fn files_folder(test: &TestLibrary) -> PathBuf {
    test.dir.path().join("Downloads").join("From phone")
}

fn receiving(test: &TestLibrary) -> (u16, PathBuf) {
    let folder = test.dir.path().join("Pictures").join("From phone");
    test.library.configure_receiving(ReceiveSetup {
        port: 0,
        default_folder: folder.clone(),
        default_files_folder: files_folder(test),
        page: Arc::new(|path| {
            (path == "index.html").then(|| PageAsset {
                bytes: b"<!doctype html><title>Gallery</title>".to_vec(),
                mime_type: "text/html; charset=utf-8".into(),
            })
        }),
    });
    test.library.start();
    let status = test.library.set_receiving(true).unwrap();
    assert_eq!(status.state, ReceiveState::On, "{status:?}");
    assert_ne!(status.port, 0);
    (status.port, folder)
}

#[test]
fn a_phone_sends_a_photo_in_pieces_and_it_joins_the_library() {
    let test = TestLibrary::new();
    let (port, folder) = receiving(&test);
    let folders = test.library.library_folders().unwrap();
    assert!(
        folders
            .iter()
            .any(|library_folder| std::path::Path::new(&library_folder.path) == folder),
        "the upload folder is a library folder of its own: {folders:?}"
    );
    assert_eq!(
        test.library.settings().unwrap().receive_folder,
        folder.to_string_lossy()
    );

    let phone = Phone::opens_the_page(port);
    let info = request(port, "GET", "/api/info", &[("Cookie", phone.cookie.clone())], b"");
    assert_eq!(info.status, 200);
    let info: serde_json::Value = serde_json::from_slice(&info.body).unwrap();
    assert_eq!(info["password"], false);
    assert_eq!(info["allowed"], true);
    assert_eq!(info["chunkSize"], 20 * 1024 * 1024);

    let bytes = photo(test.dir.path());
    let created = phone.create("IMG_4826.JPG", "image/jpeg", bytes.len());
    assert_eq!(created.status, 201, "{}", created.text());
    let location = created.header("location").unwrap().to_string();
    assert!(location.starts_with("/tus/"));

    let half = bytes.len() / 2;
    let sent = phone.send(&location, 0, &bytes[..half]);
    assert_eq!(sent.status, 204, "{}", sent.text());
    assert_eq!(sent.header("upload-offset"), Some(half.to_string().as_str()));
    let asked = phone.tus("HEAD", &location, &[], b"");
    assert_eq!(asked.status, 200);
    assert_eq!(asked.header("upload-offset"), Some(half.to_string().as_str()));
    assert_eq!(asked.header("cache-control"), Some("no-store"));

    let sent = phone.send(&location, half, &bytes[half..]);
    assert_eq!(sent.status, 204, "{}", sent.text());
    assert_eq!(std::fs::read(folder.join("IMG_4826.JPG")).unwrap(), bytes);
    let asked = phone.tus("HEAD", &location, &[], b"");
    assert_eq!(asked.header("upload-offset"), Some(bytes.len().to_string().as_str()));

    assert!(
        wait_for(20, || !timeline_ids(&test.library).is_empty()),
        "the photo joins the library"
    );
    let id = id_of(&test.library, "IMG_4826.JPG");
    assert!(wait_for(10, || test.library.receive_status().received[0].item_id == Some(id)));
    let status = test.library.receive_status();
    assert_eq!(status.received.len(), 1);
    assert!(!status.received[0].duplicate);

    // The same photo again is not kept twice.
    let again = phone.create("IMG_4826.JPG", "image/jpeg", bytes.len());
    let location = again.header("location").unwrap().to_string();
    assert_eq!(phone.send(&location, 0, &bytes).status, 204);
    let status = test.library.receive_status();
    assert!(status.received[0].duplicate);
    assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);

    // What the guard and the protocol refuse.
    let stranger = request(
        port,
        "POST",
        "/tus/",
        &[("Tus-Resumable", "1.0.0".into()), ("Upload-Length", "5".into())],
        b"",
    );
    assert_eq!(stranger.status, 401);
    assert!(stranger.text().contains("no_session"));
    let rebound = request(
        port,
        "GET",
        "/api/info",
        &[("Host", format!("evil.example:{port}"))],
        b"",
    );
    assert_eq!(rebound.status, 421);
    let other_page = phone.tus(
        "POST",
        "/tus/",
        &[("Upload-Length", "5".into()), ("Origin", "https://evil.example".into())],
        b"",
    );
    assert_eq!(other_page.status, 403);

    let stopped = test.library.set_receiving(false).unwrap();
    assert_eq!(stopped.state, ReceiveState::Off);
    assert!(
        TcpStream::connect(("127.0.0.1", port)).is_err(),
        "nothing listens once receiving is off"
    );
}

/// Sends a whole file at once, as the phone's page sends a small one.
fn send_whole(phone: &Phone, name: &str, media_type: &str, bytes: &[u8]) {
    let created = phone.create(name, media_type, bytes.len());
    assert_eq!(created.status, 201, "{}", created.text());
    let location = created.header("location").unwrap().to_string();
    let sent = phone.send(&location, 0, bytes);
    assert_eq!(sent.status, 204, "{}", sent.text());
}

#[test]
fn any_other_file_goes_into_the_files_folder_and_a_program_waits_to_be_kept() {
    let test = TestLibrary::new();
    let (port, folder) = receiving(&test);
    let files = files_folder(&test);
    let phone = Phone::opens_the_page(port);
    let info = request(port, "GET", "/api/info", &[("Cookie", phone.cookie.clone())], b"");
    let info: serde_json::Value = serde_json::from_slice(&info.body).unwrap();
    assert_eq!(info["folder"], "Pictures › From phone");
    assert_eq!(info["filesFolder"], "Downloads › From phone");
    assert!(
        info["held"]
            .as_array()
            .unwrap()
            .iter()
            .any(|extension| extension == "exe")
    );

    // A PDF goes into the files folder, a library folder of its own: the timeline shows it with everything.
    let pdf = b"%PDF-1.7 a boarding pass";
    send_whole(&phone, "Boarding pass.pdf", "application/pdf", pdf);
    assert_eq!(std::fs::read(files.join("Boarding pass.pdf")).unwrap(), pdf);
    assert!(!folder.join("Boarding pass.pdf").exists());
    assert!(
        test.library
            .library_folders()
            .unwrap()
            .iter()
            .any(|library_folder| std::path::Path::new(&library_folder.path) == files),
        "the files folder is a library folder"
    );
    assert!(wait_for(10, || {
        other_files(&test.library) == [("Boarding pass.pdf".to_string(), FileKind::Pdf)]
    }));
    assert_eq!(
        test.library.settings().unwrap().receive_files_folder,
        files.to_string_lossy()
    );
    let status = test.library.receive_status();
    assert_eq!(std::path::Path::new(&status.files_folder), files);
    assert_eq!(
        (status.received[0].place, status.received[0].kind),
        (ReceivedPlace::Files, FileKind::Pdf)
    );
    assert_eq!(status.received[0].sender, status.received[0].sender.trim());
    assert_eq!(
        test.library.received_path(&status.received[0].id).unwrap(),
        files.join("Boarding pass.pdf")
    );

    // A program waits in the data folder until it is kept.
    let program = b"MZ, a program";
    send_whole(&phone, "setup.exe", "application/x-msdownload", program);
    assert!(!files.join("setup.exe").exists());
    let status = test.library.receive_status();
    let held = status.received.iter().find(|file| file.name == "setup.exe").unwrap();
    assert_eq!((held.place, held.kind), (ReceivedPlace::Held, FileKind::Program));
    assert!(
        test.library.received_path(&held.id).is_err(),
        "a held file opens once kept"
    );
    assert_eq!(test.library.keep_received(&held.id).unwrap(), "setup.exe");
    assert_eq!(std::fs::read(files.join("setup.exe")).unwrap(), program);
    let status = test.library.receive_status();
    let kept = status.received.iter().find(|file| file.name == "setup.exe").unwrap();
    assert_eq!(kept.place, ReceivedPlace::Files);
    assert!(test.library.keep_received(&kept.id).is_err(), "kept once");

    // Another one, deleted, goes to the Recycle Bin and leaves the list.
    send_whole(&phone, "run.bat", "application/x-bat", b"@echo off");
    let status = test.library.receive_status();
    let held = status
        .received
        .iter()
        .find(|file| file.name == "run.bat")
        .unwrap()
        .clone();
    test.library.discard_received(&held.id).unwrap();
    let status = test.library.receive_status();
    assert!(!status.received.iter().any(|file| file.name == "run.bat"));

    // A file deleted on the PC leaves the list and the count of the week.
    assert_eq!(status.received_this_week, 2);
    std::fs::remove_file(files.join("Boarding pass.pdf")).unwrap();
    assert!(wait_for(10, || {
        let status = test.library.receive_status();
        !status.received.iter().any(|file| file.name == "Boarding pass.pdf") && status.received_this_week == 1
    }));
    test.library.rescan(None).unwrap();
    assert!(wait_for(10, || {
        other_files(&test.library) == [("setup.exe".to_string(), FileKind::Program)]
    }));
}

#[test]
fn an_upload_goes_on_after_receiving_stopped_and_started_again() {
    let test = TestLibrary::new();
    let (port, folder) = receiving(&test);
    let phone = Phone::opens_the_page(port);
    let bytes = photo(test.dir.path());
    let created = phone.create("PXL_1.jpg", "image/jpeg", bytes.len());
    let location = created.header("location").unwrap().to_string();
    assert_eq!(phone.send(&location, 0, &bytes[..100]).status, 204);

    test.library.set_receiving(false).unwrap();
    let status = test.library.set_receiving(true).unwrap();
    let phone = Phone {
        port: status.port,
        cookie: phone.cookie,
    };
    let asked = phone.tus("HEAD", &location, &[], b"");
    assert_eq!(asked.status, 200, "{}", asked.text());
    assert_eq!(asked.header("upload-offset"), Some("100"));
    assert_eq!(phone.send(&location, 100, &bytes[100..]).status, 204);
    assert_eq!(std::fs::read(folder.join("PXL_1.jpg")).unwrap(), bytes);
}

#[test]
fn with_a_password_a_phone_gives_it_before_it_sends() {
    let test = TestLibrary::new();
    let (port, _) = receiving(&test);
    let status = test.library.set_receive_password(Some("girasole-27")).unwrap();
    assert!(status.password);
    let phone = Phone::opens_the_page(port);
    let info = request(port, "GET", "/api/info", &[("Cookie", phone.cookie.clone())], b"");
    let info: serde_json::Value = serde_json::from_slice(&info.body).unwrap();
    assert_eq!(
        (info["password"].as_bool(), info["allowed"].as_bool()),
        (Some(true), Some(false))
    );

    let refused = phone.create("IMG_1.jpg", "image/jpeg", 10);
    assert_eq!(refused.status, 401);
    assert!(refused.text().contains("password_required"));
    let give = |password: &str| {
        request(
            port,
            "POST",
            "/api/session",
            &[
                ("Cookie", phone.cookie.clone()),
                ("Content-Type", "application/json".into()),
            ],
            format!("{{\"password\":\"{password}\"}}").as_bytes(),
        )
    };
    assert_eq!(give("girasole").status, 401);
    assert_eq!(give("girasole-27").status, 204);
    assert_eq!(phone.create("IMG_1.jpg", "image/jpeg", 10).status, 201);

    // A new password asks again; none lets every phone send.
    test.library.set_receive_password(Some("sunflower")).unwrap();
    assert_eq!(phone.create("IMG_2.jpg", "image/jpeg", 10).status, 401);
    test.library.set_receive_password(None).unwrap();
    assert_eq!(phone.create("IMG_2.jpg", "image/jpeg", 10).status, 201);
}
