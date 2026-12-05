//! The tus protocol, version 1.0.0 (https://tus.io/protocols/resumable-upload), with the extensions *creation*,
//! *termination* and *expiration*: what Uppy's tus plugin speaks on the phone. Its rules and answers follow tus-rs's
//! (https://github.com/sagikazarmark/tus-rs); what is Shoebox's own (who may send, what a new upload is called, where
//! it goes once complete) is asked of [`Hooks`], as tusd's hooks are in Share.
//!
//! Not offered: an upload of unknown length, data in the creation request, concatenation, checksums and downloads.

use std::collections::BTreeMap;
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use chrono::{DateTime, Utc};
use http::{HeaderMap, HeaderValue, Response, StatusCode, header};
use http_body::Body;
use http_body_util::Full;
use serde_json::json;

use super::store::{AppendError, Locks, Store, UploadRecord};
use crate::time;

pub(crate) const TUS_VERSION: &str = "1.0.0";
const EXTENSIONS: &str = "creation,termination,expiration";
const OFFSET_OCTET_STREAM: &str = "application/offset+octet-stream";

/// Where the uploads are: `POST /tus/` creates one, `/tus/<id>` is one.
pub(crate) const BASE_PATH: &str = "/tus/";

/// A request Shoebox does not take, with the code the phone's page words and a sentence for the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Rejection {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
}

impl Rejection {
    pub(crate) fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Rejection {
        Rejection {
            status,
            code,
            message: message.into(),
        }
    }

    pub(crate) fn internal(message: impl Into<String>) -> Rejection {
        Rejection::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", message)
    }
}

/// Who sends: the phone's session, as the guard in front of the protocol knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Caller {
    pub session: String,
    pub device: crate::model::DeviceKind,
}

/// A new upload as a phone asks for it.
pub(crate) struct NewUpload<'a> {
    pub id: String,
    pub length: u64,
    pub metadata: &'a BTreeMap<String, String>,
    pub caller: &'a Caller,
}

/// What is Shoebox's to decide.
pub(crate) trait Hooks: Send + Sync {
    /// Takes a new upload or refuses it: returns its record (name, owner, where its bytes go).
    fn pre_create(&self, upload: NewUpload<'_>) -> impl Future<Output = Result<UploadRecord, Rejection>> + Send;

    /// All the bytes arrived: puts the file in its place, before the phone hears it is done. A rejection fails the
    /// request; the upload stays complete, and the next request for it finishes it again.
    fn pre_finish(&self, record: &UploadRecord) -> impl Future<Output = Result<(), Rejection>> + Send;

    /// The size of an upload of this phone's that was finished already: tus answers for it as for a complete one.
    fn finished(&self, id: &str, caller: &Caller) -> Option<u64>;

    /// Bytes arrived, `offset` in all.
    fn progress(&self, record: &UploadRecord, offset: u64);

    /// An upload was taken back by its phone (DELETE).
    fn terminated(&self, record: &UploadRecord);
}

/// How long things may take.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Timing {
    /// How long a request waits for the upload another request holds.
    pub lock_timeout: Duration,
    /// How long a body may stay silent before its request ends.
    pub idle_timeout: Duration,
    /// An upload idle this long is gone (410), and dropped.
    pub expires_after: Duration,
}

/// The protocol over the store of uploads.
pub(crate) struct Tus<H> {
    pub store: Arc<Store>,
    pub hooks: H,
    pub timing: Timing,
    locks: Locks,
}

pub(crate) type TusResponse = Response<Full<Bytes>>;

impl<H: Hooks> Tus<H> {
    pub(crate) fn new(store: Arc<Store>, hooks: H, timing: Timing) -> Tus<H> {
        Tus {
            store,
            hooks,
            timing,
            locks: Locks::default(),
        }
    }

    /// `OPTIONS`: what this server speaks. Needs no session.
    pub(crate) fn options(&self) -> TusResponse {
        let mut response = empty(StatusCode::NO_CONTENT);
        let headers = response.headers_mut();
        headers.insert("tus-version", HeaderValue::from_static(TUS_VERSION));
        headers.insert("tus-extension", HeaderValue::from_static(EXTENSIONS));
        response
    }

    /// `POST /tus/`: a new upload.
    pub(crate) async fn create(&self, headers: &HeaderMap, caller: &Caller, body_is_empty: bool) -> TusResponse {
        if let Err(rejection) = check_version(headers) {
            return rejected(rejection);
        }
        if headers.contains_key("upload-defer-length") {
            return rejected(Rejection::new(
                StatusCode::BAD_REQUEST,
                "length_required",
                "The file's size must be known when it starts.",
            ));
        }
        if !body_is_empty || content_type(headers) == Some(OFFSET_OCTET_STREAM) {
            return rejected(Rejection::new(
                StatusCode::BAD_REQUEST,
                "bad_request",
                "A new upload takes no data; send it with PATCH.",
            ));
        }
        let length = match number(headers, "upload-length") {
            Ok(Some(length)) => length,
            Ok(None) => {
                return rejected(Rejection::new(
                    StatusCode::BAD_REQUEST,
                    "length_required",
                    "Upload-Length is missing.",
                ));
            }
            Err(rejection) => return rejected(rejection),
        };
        let metadata = match parse_metadata(headers) {
            Ok(metadata) => metadata,
            Err(rejection) => return rejected(rejection),
        };
        let id = match random_id() {
            Ok(id) => id,
            Err(error) => return rejected(Rejection::internal(error.to_string())),
        };
        let upload = NewUpload {
            id,
            length,
            metadata: &metadata,
            caller,
        };
        let record = match self.hooks.pre_create(upload).await {
            Ok(record) => record,
            Err(rejection) => return rejected(rejection),
        };
        if let Err(error) = self.store.create(record.clone()).await {
            log::warn!("a new upload could not be stored: {error}");
            return rejected(Rejection::internal(error.to_string()));
        }
        log::info!("a phone started sending {} ({} bytes)", record.name, record.length);
        let mut response = empty(StatusCode::CREATED);
        let headers = response.headers_mut();
        set(headers, header::LOCATION, format!("{BASE_PATH}{}", record.id));
        set(headers, "upload-expires", self.expires_header(&record));
        if record.length == 0 {
            // Nothing to send: done at once.
            return match self.finish(&record).await {
                Ok(()) => response,
                Err(rejection) => rejected(rejection),
            };
        }
        response
    }

    /// `HEAD /tus/<id>`: how much of an upload arrived.
    pub(crate) async fn head(&self, id: &str, headers: &HeaderMap, caller: &Caller) -> TusResponse {
        if let Err(rejection) = check_version(headers) {
            return rejected(rejection);
        }
        let record = match self.owned(id, caller) {
            Owned::Upload(record) => record,
            Owned::Finished(size) => return complete_head(size),
            Owned::Missing => return not_found(),
        };
        if self.expired(&record) {
            return gone();
        }
        let Some(_lock) = self.locks.acquire(id, self.timing.lock_timeout).await else {
            return locked();
        };
        let offset = match self.store.offset(&record).await {
            Ok(offset) => offset,
            Err(error) => return rejected(Rejection::internal(error.to_string())),
        };
        if offset == record.length {
            // All the bytes arrived but the answer to the last PATCH was lost, or finishing failed: finishing now
            // tells the phone it is done instead of having it start over.
            return match self.finish(&record).await {
                Ok(()) => complete_head(record.length),
                Err(rejection) => rejected(rejection),
            };
        }
        let mut response = empty(StatusCode::OK);
        let headers = response.headers_mut();
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        set(headers, "upload-offset", offset.to_string());
        set(headers, "upload-length", record.length.to_string());
        if !record.metadata.is_empty() {
            set(headers, "upload-metadata", encode_metadata(&record.metadata));
        }
        set(headers, "upload-expires", self.expires_header(&record));
        response
    }

    /// `PATCH /tus/<id>`: the next bytes of an upload.
    pub(crate) async fn patch<B>(&self, id: &str, headers: &HeaderMap, body: B, caller: &Caller) -> TusResponse
    where
        B: Body<Data = Bytes> + Send + Unpin,
        B::Error: std::fmt::Display,
    {
        if let Err(rejection) = check_version(headers) {
            return rejected(rejection);
        }
        if content_type(headers) != Some(OFFSET_OCTET_STREAM) {
            return rejected(Rejection::new(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "bad_content_type",
                format!("PATCH takes {OFFSET_OCTET_STREAM}."),
            ));
        }
        let offset = match number(headers, "upload-offset") {
            Ok(Some(offset)) => offset,
            Ok(None) => {
                return rejected(Rejection::new(
                    StatusCode::BAD_REQUEST,
                    "bad_request",
                    "Upload-Offset is missing.",
                ));
            }
            Err(rejection) => return rejected(rejection),
        };
        let record = match self.owned(id, caller) {
            Owned::Upload(record) => record,
            Owned::Finished(size) if offset == size => return complete_patch(size),
            Owned::Finished(_) => {
                return rejected(Rejection::new(
                    StatusCode::CONFLICT,
                    "offset_mismatch",
                    "This file has arrived already.",
                ));
            }
            Owned::Missing => return not_found(),
        };
        if self.expired(&record) {
            return gone();
        }
        let Some(held) = self.locks.acquire(id, self.timing.lock_timeout).await else {
            return locked();
        };
        let progress = |offset: u64| self.hooks.progress(&record, offset);
        let appended = self
            .store
            .append(
                &record,
                &held,
                offset,
                number(headers, "content-length").ok().flatten(),
                body,
                self.timing.idle_timeout,
                &progress,
            )
            .await;
        let new_offset = match appended {
            Ok(new_offset) => new_offset,
            Err(AppendError::Offset { expected, actual }) => {
                return rejected(Rejection::new(
                    StatusCode::CONFLICT,
                    "offset_mismatch",
                    format!("Upload-Offset is {actual}, the upload is at {expected}."),
                ));
            }
            Err(AppendError::TooLong) => {
                return rejected(Rejection::new(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "too_long",
                    "The request runs past the file's size.",
                ));
            }
            Err(AppendError::Body) => {
                return rejected(Rejection::new(
                    StatusCode::BAD_REQUEST,
                    "incomplete",
                    "The request ended before its data did.",
                ));
            }
            Err(AppendError::Released) => {
                return rejected(Rejection::new(
                    StatusCode::LOCKED,
                    "superseded",
                    "A later request for this file took over.",
                ));
            }
            Err(AppendError::Io(error)) => {
                log::warn!("receiving {}: {error}", record.name);
                return rejected(Rejection::internal(error.to_string()));
            }
        };
        let mut active = record.clone();
        active.active_ms = time::now_ms();
        if let Err(error) = self.store.update(&active).await {
            log::warn!("receiving {}: {error}", record.name);
        }
        if new_offset == record.length
            && let Err(rejection) = self.finish(&active).await
        {
            return rejected(rejection);
        }
        let mut response = empty(StatusCode::NO_CONTENT);
        let headers = response.headers_mut();
        set(headers, "upload-offset", new_offset.to_string());
        if new_offset < record.length {
            set(headers, "upload-expires", self.expires_header(&active));
        }
        response
    }

    /// `DELETE /tus/<id>`: the phone takes an unfinished upload back.
    pub(crate) async fn delete(&self, id: &str, headers: &HeaderMap, caller: &Caller) -> TusResponse {
        if let Err(rejection) = check_version(headers) {
            return rejected(rejection);
        }
        let record = match self.owned(id, caller) {
            Owned::Upload(record) => record,
            Owned::Finished(_) => {
                return rejected(Rejection::new(
                    StatusCode::FORBIDDEN,
                    "finished",
                    "This file has arrived and is on the PC.",
                ));
            }
            Owned::Missing => return not_found(),
        };
        let Some(_lock) = self.locks.acquire(id, self.timing.lock_timeout).await else {
            return locked();
        };
        if let Err(error) = self.store.remove(id).await {
            return rejected(Rejection::internal(error.to_string()));
        }
        self.hooks.terminated(&record);
        log::info!("a phone gave up sending {}", record.name);
        empty(StatusCode::NO_CONTENT)
    }

    /// Drops the uploads idle for longer than they live, with their bytes.
    pub(crate) async fn drop_expired(&self) {
        let limit = i64::try_from(self.timing.expires_after.as_millis()).unwrap_or(i64::MAX);
        for id in self.store.idle_since(time::now_ms().saturating_sub(limit)) {
            let Some(_held) = self.locks.try_acquire(&id) else {
                continue;
            };
            if let Some(record) = self.store.get(&id) {
                log::info!("dropping {}: its phone stopped sending it", record.name);
            }
            if let Err(error) = self.store.remove(&id).await {
                log::warn!("an idle upload could not be dropped: {error}");
            }
        }
    }

    async fn finish(&self, record: &UploadRecord) -> Result<(), Rejection> {
        self.hooks.pre_finish(record).await?;
        if let Err(error) = self.store.remove(&record.id).await {
            log::warn!("{} arrived, but its record stays: {error}", record.name);
        }
        Ok(())
    }

    fn owned(&self, id: &str, caller: &Caller) -> Owned {
        if !valid_id(id) {
            return Owned::Missing;
        }
        // Another phone's upload looks like none at all.
        match self.store.get(id) {
            Some(record) if record.owner == caller.session => Owned::Upload(Box::new(record)),
            Some(_) => Owned::Missing,
            None => match self.hooks.finished(id, caller) {
                Some(size) => Owned::Finished(size),
                None => Owned::Missing,
            },
        }
    }

    fn expires_at(&self, record: &UploadRecord) -> i64 {
        let after = i64::try_from(self.timing.expires_after.as_millis()).unwrap_or(i64::MAX);
        record.active_ms.saturating_add(after)
    }

    fn expired(&self, record: &UploadRecord) -> bool {
        self.expires_at(record) < time::now_ms()
    }

    fn expires_header(&self, record: &UploadRecord) -> String {
        http_date(self.expires_at(record))
    }
}

enum Owned {
    Upload(Box<UploadRecord>),
    Finished(u64),
    Missing,
}

/// The `Tus-Resumable` header every request but OPTIONS carries.
fn check_version(headers: &HeaderMap) -> Result<(), Rejection> {
    match headers.get("tus-resumable").and_then(|value| value.to_str().ok()) {
        Some(TUS_VERSION) => Ok(()),
        Some(other) => Err(Rejection::new(
            StatusCode::PRECONDITION_FAILED,
            "tus_version",
            format!("tus {other} is not spoken here, {TUS_VERSION} is."),
        )),
        None => Err(Rejection::new(
            StatusCode::PRECONDITION_FAILED,
            "tus_version",
            "Tus-Resumable is missing.",
        )),
    }
}

fn content_type(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.split(';').next().unwrap_or_default().trim())
}

fn number(headers: &HeaderMap, name: &'static str) -> Result<Option<u64>, Rejection> {
    match headers.get(name) {
        None => Ok(None),
        Some(value) => value
            .to_str()
            .ok()
            .filter(|text| !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit()))
            .and_then(|text| text.parse().ok())
            .map(Some)
            .ok_or_else(|| {
                Rejection::new(
                    StatusCode::BAD_REQUEST,
                    "bad_request",
                    format!("{name} is not a number."),
                )
            }),
    }
}

/// `Upload-Metadata`: `key base64value` pairs separated by commas; a key may come without a value, and only once.
pub(crate) fn parse_metadata(headers: &HeaderMap) -> Result<BTreeMap<String, String>, Rejection> {
    let mut metadata = BTreeMap::new();
    let Some(value) = headers.get("upload-metadata") else {
        return Ok(metadata);
    };
    let invalid = |message: String| Rejection::new(StatusCode::BAD_REQUEST, "bad_metadata", message);
    let text = value
        .to_str()
        .map_err(|_| invalid("Upload-Metadata is not ASCII.".into()))?;
    for pair in text.split(',').map(str::trim).filter(|pair| !pair.is_empty()) {
        let (key, encoded) = pair.split_once(' ').unwrap_or((pair, ""));
        let key_is_valid = key.bytes().all(|byte| (0x21..=0x7e).contains(&byte) && byte != b',');
        if key.is_empty() || !key_is_valid {
            return Err(invalid(format!("the key {key:?} is not a valid one")));
        }
        let bytes =
            decode_base64(encoded.trim()).ok_or_else(|| invalid(format!("the value of {key} is not base64")))?;
        if metadata
            .insert(key.to_string(), String::from_utf8_lossy(&bytes).into_owned())
            .is_some()
        {
            return Err(invalid(format!("{key} comes twice")));
        }
    }
    Ok(metadata)
}

fn encode_metadata(metadata: &BTreeMap<String, String>) -> String {
    metadata
        .iter()
        .map(|(key, value)| {
            if value.is_empty() {
                key.clone()
            } else {
                format!("{key} {}", encode_base64(value.as_bytes()))
            }
        })
        .collect::<Vec<_>>()
        .join(",")
}

const BASE64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Standard base64, with or without its padding.
pub(crate) fn decode_base64(text: &str) -> Option<Vec<u8>> {
    let text = text.trim_end_matches('=');
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut buffer: u32 = 0;
    let mut bits = 0;
    for byte in text.bytes() {
        let value = BASE64.iter().position(|&c| c == byte)?;
        buffer = (buffer << 6) | u32::try_from(value).ok()?;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(u8::try_from((buffer >> bits) & 0xff).ok()?);
        }
    }
    // Six bits left over cannot end a valid encoding.
    (bits < 6).then_some(out)
}

pub(crate) fn encode_base64(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let triple = chunk
            .iter()
            .enumerate()
            .fold(0u32, |acc, (index, &byte)| acc | (u32::from(byte) << (16 - 8 * index)));
        for index in 0..4 {
            if index <= chunk.len() {
                out.push(char::from(
                    BASE64[usize::try_from((triple >> (18 - 6 * index)) & 63).unwrap_or(0)],
                ));
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// 32 hex characters from the system's random source.
pub(crate) fn random_id() -> std::io::Result<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(std::io::Error::other)?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub(crate) fn valid_id(id: &str) -> bool {
    id.len() == 32
        && id
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

/// An HTTP date (RFC 9110): `Sun, 06 Nov 1994 08:49:37 GMT`.
fn http_date(ms: i64) -> String {
    DateTime::<Utc>::from_timestamp_millis(ms)
        .unwrap_or_default()
        .format("%a, %d %b %Y %H:%M:%S GMT")
        .to_string()
}

fn set(headers: &mut HeaderMap, name: impl header::IntoHeaderName, value: String) {
    if let Ok(value) = HeaderValue::from_str(&value) {
        headers.insert(name, value);
    }
}

fn empty(status: StatusCode) -> TusResponse {
    let mut response = Response::new(Full::new(Bytes::new()));
    *response.status_mut() = status;
    response
        .headers_mut()
        .insert("tus-resumable", HeaderValue::from_static(TUS_VERSION));
    response
}

/// An error in the JSON that Share's server answers with too: `{"error": {"code": …, "message": …}}`.
pub(crate) fn rejected(rejection: Rejection) -> TusResponse {
    if rejection.status.is_server_error() {
        log::warn!("a phone's request failed: {}", rejection.message);
    }
    let body = json!({ "error": { "code": rejection.code, "message": rejection.message } }).to_string();
    let mut response = Response::new(Full::new(Bytes::from(body)));
    *response.status_mut() = rejection.status;
    let headers = response.headers_mut();
    headers.insert("tus-resumable", HeaderValue::from_static(TUS_VERSION));
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
    if rejection.status == StatusCode::PRECONDITION_FAILED {
        headers.insert("tus-version", HeaderValue::from_static(TUS_VERSION));
    }
    response
}

fn not_found() -> TusResponse {
    rejected(Rejection::new(StatusCode::NOT_FOUND, "not_found", "No such upload."))
}

fn gone() -> TusResponse {
    rejected(Rejection::new(
        StatusCode::GONE,
        "expired",
        "This upload waited too long and is gone; it starts again.",
    ))
}

fn locked() -> TusResponse {
    rejected(Rejection::new(
        StatusCode::LOCKED,
        "locked",
        "Another request is sending this file; this one tries again.",
    ))
}

fn complete_head(size: u64) -> TusResponse {
    let mut response = empty(StatusCode::OK);
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    set(headers, "upload-offset", size.to_string());
    set(headers, "upload-length", size.to_string());
    response
}

fn complete_patch(size: u64) -> TusResponse {
    let mut response = empty(StatusCode::NO_CONTENT);
    set(response.headers_mut(), "upload-offset", size.to_string());
    response
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

    use http_body_util::BodyExt;

    use super::*;
    use crate::model::DeviceKind;

    struct TestHooks {
        data_dir: PathBuf,
        finished: Mutex<Vec<(String, u64)>>,
        fail_finish: AtomicBool,
        progress: AtomicU64,
        terminated: AtomicBool,
    }

    impl Hooks for TestHooks {
        async fn pre_create(&self, upload: NewUpload<'_>) -> Result<UploadRecord, Rejection> {
            let name = upload.metadata.get("filename").cloned().unwrap_or_default();
            if name.ends_with(".txt") {
                return Err(Rejection::new(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "not_a_photo_or_video",
                    "No.",
                ));
            }
            Ok(UploadRecord {
                data: self.data_dir.join(format!("{}.upload", upload.id)),
                id: upload.id,
                length: upload.length,
                name,
                media_type: String::new(),
                last_modified_ms: None,
                owner: upload.caller.session.clone(),
                device: upload.caller.device,
                batch: None,
                created_ms: time::now_ms(),
                active_ms: time::now_ms(),
                metadata: upload.metadata.clone(),
                place: crate::model::ReceivedPlace::Library,
            })
        }

        async fn pre_finish(&self, record: &UploadRecord) -> Result<(), Rejection> {
            if self.fail_finish.load(Ordering::SeqCst) {
                return Err(Rejection::internal("the disk is full"));
            }
            let bytes = std::fs::read(&record.data).unwrap();
            self.finished
                .lock()
                .unwrap()
                .push((record.id.clone(), bytes.len() as u64));
            Ok(())
        }

        fn finished(&self, id: &str, _caller: &Caller) -> Option<u64> {
            self.finished
                .lock()
                .unwrap()
                .iter()
                .find(|(finished, _)| finished == id)
                .map(|(_, size)| *size)
        }

        fn progress(&self, _record: &UploadRecord, offset: u64) {
            self.progress.store(offset, Ordering::SeqCst);
        }

        fn terminated(&self, _record: &UploadRecord) {
            self.terminated.store(true, Ordering::SeqCst);
        }
    }

    fn tus(dir: &std::path::Path) -> Tus<TestHooks> {
        let hooks = TestHooks {
            data_dir: dir.join("data"),
            finished: Mutex::new(Vec::new()),
            fail_finish: AtomicBool::new(false),
            progress: AtomicU64::new(0),
            terminated: AtomicBool::new(false),
        };
        let timing = Timing {
            lock_timeout: Duration::from_millis(200),
            idle_timeout: Duration::from_secs(5),
            expires_after: Duration::from_secs(7 * 24 * 3600),
        };
        Tus::new(Arc::new(Store::open(&dir.join("records")).unwrap()), hooks, timing)
    }

    fn phone(session: &str) -> Caller {
        Caller {
            session: session.into(),
            device: DeviceKind::Android,
        }
    }

    fn headers(pairs: &[(&'static str, &str)]) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert("tus-resumable", HeaderValue::from_static(TUS_VERSION));
        for (name, value) in pairs {
            headers.insert(*name, HeaderValue::from_str(value).unwrap());
        }
        headers
    }

    fn header_text(response: &TusResponse, name: &str) -> String {
        response.headers()[name].to_str().unwrap().to_string()
    }

    async fn created(tus: &Tus<TestHooks>, length: u64, name: &str, caller: &Caller) -> String {
        let metadata = format!(
            "filename {},filetype {}",
            encode_base64(name.as_bytes()),
            encode_base64(b"image/jpeg")
        );
        let length = length.to_string();
        let response = tus
            .create(
                &headers(&[("upload-length", &length), ("upload-metadata", &metadata)]),
                caller,
                true,
            )
            .await;
        assert_eq!(response.status(), StatusCode::CREATED);
        let location = header_text(&response, "location");
        assert!(response.headers().contains_key("upload-expires"));
        location.strip_prefix(BASE_PATH).unwrap().to_string()
    }

    async fn patch(tus: &Tus<TestHooks>, id: &str, offset: u64, data: &'static [u8], caller: &Caller) -> TusResponse {
        let offset = offset.to_string();
        let length = data.len().to_string();
        let headers = headers(&[
            ("content-type", OFFSET_OCTET_STREAM),
            ("upload-offset", &offset),
            ("content-length", &length),
        ]);
        tus.patch(id, &headers, Full::new(Bytes::from_static(data)), caller)
            .await
    }

    #[test]
    fn base64_round_trips() {
        for text in ["", "f", "fo", "foo", "foob", "fooba", "foobar", "IMG_4826.HEIC"] {
            assert_eq!(decode_base64(&encode_base64(text.as_bytes())).unwrap(), text.as_bytes());
        }
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(decode_base64("Zm8").unwrap(), b"fo");
        assert!(decode_base64("Zm9v!").is_none());
        assert!(decode_base64("Z").is_none());
    }

    #[test]
    fn parses_upload_metadata_as_tus_says() {
        let parsed = parse_metadata(&headers(&[(
            "upload-metadata",
            "filename SU1HXzEuanBn, empty,filetype aW1hZ2UvanBlZw==",
        )]))
        .unwrap();
        assert_eq!(parsed["filename"], "IMG_1.jpg");
        assert_eq!(parsed["empty"], "");
        assert_eq!(parsed["filetype"], "image/jpeg");
        assert!(parse_metadata(&headers(&[("upload-metadata", "a Zm8=,a Zm8=")])).is_err());
        assert!(parse_metadata(&headers(&[("upload-metadata", "a !!")])).is_err());
        assert_eq!(
            encode_metadata(&parsed),
            "empty,filename SU1HXzEuanBn,filetype aW1hZ2UvanBlZw=="
        );
    }

    #[tokio::test]
    async fn answers_options_without_a_session() {
        let dir = tempfile::tempdir().unwrap();
        let response = tus(dir.path()).options();
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
        assert_eq!(header_text(&response, "tus-version"), "1.0.0");
        assert_eq!(
            header_text(&response, "tus-extension"),
            "creation,termination,expiration"
        );
    }

    #[tokio::test]
    async fn receives_an_upload_in_pieces_and_finishes_it() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let me = phone("me");
        let id = created(&tus, 10, "IMG_1.jpg", &me).await;

        let response = tus.head(&id, &headers(&[]), &me).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(header_text(&response, "upload-offset"), "0");
        assert_eq!(header_text(&response, "upload-length"), "10");
        assert_eq!(header_text(&response, "cache-control"), "no-store");

        let response = patch(&tus, &id, 0, b"hello", &me).await;
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
        assert_eq!(header_text(&response, "upload-offset"), "5");
        assert_eq!(tus.hooks.progress.load(Ordering::SeqCst), 5);

        let response = patch(&tus, &id, 5, b"world", &me).await;
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
        assert_eq!(header_text(&response, "upload-offset"), "10");
        assert_eq!(*tus.hooks.finished.lock().unwrap(), vec![(id.clone(), 10)]);
        assert!(tus.store.get(&id).is_none(), "a finished upload leaves the store");

        // Asked again, the finished upload is complete, and a repeated last PATCH is no harm.
        let response = tus.head(&id, &headers(&[]), &me).await;
        assert_eq!(header_text(&response, "upload-offset"), "10");
        assert_eq!(patch(&tus, &id, 10, b"", &me).await.status(), StatusCode::NO_CONTENT);
        assert_eq!(patch(&tus, &id, 5, b"world", &me).await.status(), StatusCode::CONFLICT);
        assert_eq!(
            tus.delete(&id, &headers(&[]), &me).await.status(),
            StatusCode::FORBIDDEN
        );
    }

    #[tokio::test]
    async fn refuses_what_the_protocol_does_not_allow() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let me = phone("me");

        let mut no_version = HeaderMap::new();
        no_version.insert("upload-length", HeaderValue::from_static("5"));
        let response = tus.create(&no_version, &me, true).await;
        assert_eq!(response.status(), StatusCode::PRECONDITION_FAILED);
        assert_eq!(header_text(&response, "tus-version"), "1.0.0");

        let response = tus.create(&headers(&[("upload-defer-length", "1")]), &me, true).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let response = tus.create(&headers(&[]), &me, true).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let response = tus.create(&headers(&[("upload-length", "-1")]), &me, true).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let response = tus.create(&headers(&[("upload-length", "5")]), &me, false).await;
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);

        // The hooks have their say: a text file is no photo.
        let metadata = format!("filename {}", encode_base64(b"notes.txt"));
        let response = tus
            .create(
                &headers(&[("upload-length", "5"), ("upload-metadata", &metadata)]),
                &me,
                true,
            )
            .await;
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
        let body = response.into_body().collect().await.unwrap().to_bytes();
        let body = String::from_utf8_lossy(&body);
        assert!(body.contains("not_a_photo_or_video"), "{body}");

        let id = created(&tus, 5, "IMG_2.jpg", &me).await;
        let wrong_type = headers(&[("content-type", "text/plain"), ("upload-offset", "0")]);
        let response = tus
            .patch(&id, &wrong_type, Full::new(Bytes::from_static(b"12345")), &me)
            .await;
        assert_eq!(response.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(patch(&tus, &id, 3, b"45", &me).await.status(), StatusCode::CONFLICT);
        assert_eq!(
            patch(&tus, &id, 0, b"123456", &me).await.status(),
            StatusCode::PAYLOAD_TOO_LARGE
        );
        assert_eq!(tus.store.offset(&tus.store.get(&id).unwrap()).await.unwrap(), 0);
    }

    #[tokio::test]
    async fn another_phones_upload_looks_like_none() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let id = created(&tus, 5, "IMG_3.jpg", &phone("me")).await;
        let other = phone("other");
        assert_eq!(
            tus.head(&id, &headers(&[]), &other).await.status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            patch(&tus, &id, 0, b"12345", &other).await.status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            tus.delete(&id, &headers(&[]), &other).await.status(),
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            tus.head("../../etc/passwd", &headers(&[]), &other).await.status(),
            StatusCode::NOT_FOUND
        );
    }

    #[tokio::test]
    async fn a_failed_finish_is_done_again_when_the_phone_asks() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let me = phone("me");
        let id = created(&tus, 5, "IMG_4.jpg", &me).await;
        tus.hooks.fail_finish.store(true, Ordering::SeqCst);
        assert_eq!(
            patch(&tus, &id, 0, b"12345", &me).await.status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
        assert!(tus.store.get(&id).is_some(), "the bytes stay");

        // The phone asks how far it got: the upload finishes now, and it hears it is complete.
        tus.hooks.fail_finish.store(false, Ordering::SeqCst);
        let response = tus.head(&id, &headers(&[]), &me).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(header_text(&response, "upload-offset"), "5");
        assert_eq!(tus.hooks.finished.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn a_phone_takes_back_an_upload_and_an_empty_file_finishes_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let me = phone("me");
        let id = created(&tus, 5, "IMG_5.jpg", &me).await;
        let data = tus.store.get(&id).unwrap().data;
        assert_eq!(
            tus.delete(&id, &headers(&[]), &me).await.status(),
            StatusCode::NO_CONTENT
        );
        assert!(tus.hooks.terminated.load(Ordering::SeqCst));
        assert!(!data.exists());
        assert_eq!(tus.head(&id, &headers(&[]), &me).await.status(), StatusCode::NOT_FOUND);

        let id = created(&tus, 0, "empty.jpg", &me).await;
        assert_eq!(*tus.hooks.finished.lock().unwrap(), vec![(id, 0)]);
    }

    #[tokio::test]
    async fn an_upload_held_by_one_request_makes_another_wait_then_423() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let me = phone("me");
        let id = created(&tus, 5, "IMG_6.jpg", &me).await;
        let _held = tus.locks.acquire(&id, Duration::from_millis(10)).await.unwrap();
        assert_eq!(tus.head(&id, &headers(&[]), &me).await.status(), StatusCode::LOCKED);
    }

    #[tokio::test]
    async fn an_idle_upload_expires_and_is_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let tus = tus(dir.path());
        let me = phone("me");
        let id = created(&tus, 5, "IMG_7.jpg", &me).await;
        let mut record = tus.store.get(&id).unwrap();
        record.active_ms -= 8 * 24 * 3600 * 1000;
        tus.store.update(&record).await.unwrap();
        assert_eq!(tus.head(&id, &headers(&[]), &me).await.status(), StatusCode::GONE);
        assert_eq!(patch(&tus, &id, 0, b"12345", &me).await.status(), StatusCode::GONE);
        tus.drop_expired().await;
        assert!(tus.store.get(&id).is_none());
        assert!(!record.data.exists());
    }
}
