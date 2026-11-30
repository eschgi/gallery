//! The uploads on their way: for each, a record (JSON) and a data file that holds the bytes received, in the way of
//! tus-rs's file storage (https://github.com/sagikazarmark/tus-rs). The data file's size is the upload's offset: bytes
//! are appended and flushed to disk before a PATCH is answered, a PATCH that fails cuts the file back to where it
//! started, and so whatever the file holds was received in order and may be built on after a crash.

use std::collections::{BTreeMap, HashMap};
use std::io::{self, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bytes::Bytes;
use http_body::Body;
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::Notify;

use crate::model::{DeviceKind, ReceivedPlace};

/// An upload's record, kept as `<id>.json` beside the others.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UploadRecord {
    pub id: String,
    /// `Upload-Length`: every upload says its size when it starts.
    pub length: u64,
    /// The name it will take, made safe (`names::sanitize`).
    pub name: String,
    pub media_type: String,
    /// The file's date modified on the phone, ms since 1970, when the phone said it.
    pub last_modified_ms: Option<i64>,
    /// The session of the phone that sends it.
    pub owner: String,
    pub device: DeviceKind,
    /// The batch it was chosen in, and that batch's file count and bytes, for *sending 9 of 14*.
    pub batch: Option<Batch>,
    pub created_ms: i64,
    /// When bytes last arrived: an upload idle for `EXPIRES_AFTER` is dropped.
    pub active_ms: i64,
    /// Where its bytes are.
    pub data: PathBuf,
    /// Where it goes once complete, by its name.
    #[serde(default)]
    pub place: ReceivedPlace,
    /// `Upload-Metadata` as the phone sent it, echoed by HEAD.
    pub metadata: BTreeMap<String, String>,
}

/// The files a phone chose at once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Batch {
    pub id: String,
    pub files: u32,
    pub bytes: u64,
}

/// How appending ended when it did not end well.
#[derive(Debug)]
pub(crate) enum AppendError {
    /// The data file is not at the offset the request starts from.
    Offset {
        expected: u64,
        actual: u64,
    },
    /// The body would run past the upload's length.
    TooLong,
    /// The body ended before its `Content-Length`, or broke off, or was silent too long: nothing of it is kept.
    Body,
    /// A later request asked for the upload: this one let go, keeping nothing of itself.
    Released,
    Io(io::Error),
}

impl From<io::Error> for AppendError {
    fn from(error: io::Error) -> Self {
        AppendError::Io(error)
    }
}

/// The records of the uploads on their way, in memory and in their folder.
pub(crate) struct Store {
    records_dir: PathBuf,
    records: Mutex<HashMap<String, UploadRecord>>,
}

impl Store {
    /// Opens the store in `records_dir`, reading what is there. A record that cannot be read is set aside.
    pub(crate) fn open(records_dir: &Path) -> io::Result<Store> {
        std::fs::create_dir_all(records_dir)?;
        let mut records = HashMap::new();
        for entry in std::fs::read_dir(records_dir)? {
            let path = entry?.path();
            if path.extension().and_then(|extension| extension.to_str()) != Some("json") {
                continue;
            }
            match std::fs::read(&path).map(|bytes| serde_json::from_slice::<UploadRecord>(&bytes)) {
                Ok(Ok(record)) => {
                    records.insert(record.id.clone(), record);
                }
                Ok(Err(error)) => log::warn!("an upload's record cannot be read ({}): {error}", path.display()),
                Err(error) => log::warn!("an upload's record cannot be read ({}): {error}", path.display()),
            }
        }
        Ok(Store {
            records_dir: records_dir.to_path_buf(),
            records: Mutex::new(records),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, UploadRecord>> {
        self.records.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub(crate) fn get(&self, id: &str) -> Option<UploadRecord> {
        self.lock().get(id).cloned()
    }

    pub(crate) fn all(&self) -> Vec<UploadRecord> {
        self.lock().values().cloned().collect()
    }

    /// Creates the data file, empty and flushed, then writes the record.
    pub(crate) async fn create(&self, record: UploadRecord) -> io::Result<()> {
        if let Some(parent) = record.data.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        let file = tokio::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&record.data)
            .await?;
        file.sync_all().await?;
        drop(file);
        sync_dir(record.data.parent()).await;
        self.save(&record).await?;
        self.lock().insert(record.id.clone(), record);
        Ok(())
    }

    /// Writes a record again, after it changed.
    pub(crate) async fn update(&self, record: &UploadRecord) -> io::Result<()> {
        self.save(record).await?;
        self.lock().insert(record.id.clone(), record.clone());
        Ok(())
    }

    /// Writes the record beside the others: through a temporary file and a rename, so that a crash leaves the old
    /// record or the new one, never half of one.
    async fn save(&self, record: &UploadRecord) -> io::Result<()> {
        let json = serde_json::to_vec_pretty(record).map_err(io::Error::other)?;
        let path = self.records_dir.join(format!("{}.json", record.id));
        let temporary = self.records_dir.join(format!("{}.json.tmp", record.id));
        let mut file = tokio::fs::File::create(&temporary).await?;
        file.write_all(&json).await?;
        file.sync_all().await?;
        drop(file);
        tokio::fs::rename(&temporary, &path).await?;
        sync_dir(Some(&self.records_dir)).await;
        Ok(())
    }

    /// Forgets an upload: its record and, unless it was moved away already, its data.
    pub(crate) async fn remove(&self, id: &str) -> io::Result<()> {
        let record = self.lock().remove(id);
        if let Some(record) = &record {
            remove_if_there(&record.data).await?;
        }
        remove_if_there(&self.records_dir.join(format!("{id}.json"))).await?;
        Ok(())
    }

    /// The bytes received so far: the data file's size. More than the length means the file is not this upload's.
    pub(crate) async fn offset(&self, record: &UploadRecord) -> io::Result<u64> {
        let size = tokio::fs::metadata(&record.data).await?.len();
        if size > record.length {
            return Err(io::Error::other(format!(
                "upload {}: {size} bytes stored of {}",
                record.id, record.length
            )));
        }
        Ok(size)
    }

    /// Appends a request's body at `offset`, then flushes it to disk. `content_length` is the size the request said;
    /// a body that ends before it, breaks off, stays silent for `idle` or is superseded by a later request for the
    /// upload keeps nothing: the file is cut back to `offset`. `progress` hears each piece as it is written. Returns
    /// the new offset.
    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn append<B>(
        &self,
        record: &UploadRecord,
        held: &Held,
        offset: u64,
        content_length: Option<u64>,
        body: B,
        idle: Duration,
        progress: &(dyn Fn(u64) + Send + Sync),
    ) -> Result<u64, AppendError>
    where
        B: Body<Data = Bytes> + Send + Unpin,
        B::Error: std::fmt::Display,
    {
        let actual = self.offset(record).await?;
        if actual != offset {
            return Err(AppendError::Offset {
                expected: actual,
                actual: offset,
            });
        }
        let remaining = record.length - offset;
        if content_length.is_some_and(|length| length > remaining) {
            return Err(AppendError::TooLong);
        }
        // Written at the offset rather than opened to append: on Windows a file opened to append cannot be cut back.
        let mut file = tokio::fs::OpenOptions::new().write(true).open(&record.data).await?;
        file.seek(SeekFrom::Start(offset)).await?;
        match write_body(&mut file, held, body, remaining, idle, offset, progress).await {
            Ok(written) if content_length.is_none_or(|length| length == written) => {
                file.sync_data().await?;
                Ok(offset + written)
            }
            outcome => {
                // Nothing of a request that failed is kept, as tus-rs does: the phone sends it again from `offset`.
                file.set_len(offset).await?;
                file.sync_data().await?;
                match outcome {
                    Err(error) => Err(error),
                    Ok(_) => Err(AppendError::Body),
                }
            }
        }
    }

    /// The uploads idle since before `before_ms`.
    pub(crate) fn idle_since(&self, before_ms: i64) -> Vec<String> {
        self.lock()
            .values()
            .filter(|record| record.active_ms < before_ms)
            .map(|record| record.id.clone())
            .collect()
    }
}

async fn write_body<B>(
    file: &mut tokio::fs::File,
    held: &Held,
    mut body: B,
    remaining: u64,
    idle: Duration,
    offset: u64,
    progress: &(dyn Fn(u64) + Send + Sync),
) -> Result<u64, AppendError>
where
    B: Body<Data = Bytes> + Send + Unpin,
    B::Error: std::fmt::Display,
{
    let mut written: u64 = 0;
    loop {
        // Listening before looking, so that a request asking in between is not missed.
        let released = held.slot.release.notified();
        tokio::pin!(released);
        released.as_mut().enable();
        if held.superseded() {
            return Err(AppendError::Released);
        }
        let next = tokio::select! {
            next = tokio::time::timeout(idle, body.frame()) => next,
            () = &mut released => return Err(AppendError::Released),
        };
        let frame = match next {
            Err(_) => {
                log::info!("a phone stopped sending for {idle:?}");
                return Err(AppendError::Body);
            }
            Ok(None) => return Ok(written),
            Ok(Some(Err(error))) => {
                log::info!("a phone's request broke off: {error}");
                return Err(AppendError::Body);
            }
            Ok(Some(Ok(frame))) => frame,
        };
        let Ok(data) = frame.into_data() else {
            // Trailers: nothing to write.
            continue;
        };
        let length = data.len() as u64;
        if written + length > remaining {
            return Err(AppendError::TooLong);
        }
        file.write_all(&data).await?;
        written += length;
        progress(offset + written);
    }
}

async fn remove_if_there(path: &Path) -> io::Result<()> {
    match tokio::fs::remove_file(path).await {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

/// Flushes a folder's entries, so that a file created or renamed in it survives a crash. Windows cannot open a folder
/// as a file; there NTFS's journal keeps the entries.
async fn sync_dir(dir: Option<&Path>) {
    #[cfg(unix)]
    if let Some(dir) = dir
        && let Ok(handle) = tokio::fs::File::open(dir).await
    {
        let _ = handle.sync_all().await;
    }
    #[cfg(not(unix))]
    let _ = dir;
}

/// The uploads' locks: one request at a time works on an upload. As in tusd, a request that wants an upload asks the
/// one holding it to let go: that is a request whose phone fell asleep or gave it up, since a phone sends one request
/// for an upload at a time. One that still waits too long is told *423 Locked*, which tus clients answer by trying
/// again.
#[derive(Default)]
pub(crate) struct Locks {
    slots: Mutex<HashMap<String, Arc<Slot>>>,
}

#[derive(Default)]
struct Slot {
    mutex: Arc<tokio::sync::Mutex<()>>,
    /// Counts the requests that asked for the upload: the holder lets go once a later one did.
    wanted: AtomicU64,
    release: Notify,
}

/// An upload held by one request.
pub(crate) struct Held {
    _guard: tokio::sync::OwnedMutexGuard<()>,
    slot: Arc<Slot>,
    turn: u64,
}

impl Held {
    /// Whether a later request asked for the upload.
    fn superseded(&self) -> bool {
        self.slot.wanted.load(Ordering::SeqCst) > self.turn
    }
}

impl Locks {
    fn slot(&self, id: &str) -> Arc<Slot> {
        let mut slots = self.slots.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // Slots nobody holds or waits for go, so that the map does not grow with every upload ever made.
        slots.retain(|_, slot| Arc::strong_count(slot) > 1 || Arc::strong_count(&slot.mutex) > 1);
        Arc::clone(slots.entry(id.to_string()).or_default())
    }

    /// Takes the upload, asking whoever holds it to let go, and waiting at most `timeout`.
    pub(crate) async fn acquire(&self, id: &str, timeout: Duration) -> Option<Held> {
        let slot = self.slot(id);
        let turn = slot.wanted.fetch_add(1, Ordering::SeqCst) + 1;
        slot.release.notify_waiters();
        let guard = tokio::time::timeout(timeout, Arc::clone(&slot.mutex).lock_owned())
            .await
            .ok()?;
        Some(Held {
            _guard: guard,
            slot,
            turn,
        })
    }

    /// Takes the upload if nobody holds it, without asking anyone to let go.
    pub(crate) fn try_acquire(&self, id: &str) -> Option<Held> {
        let slot = self.slot(id);
        let guard = Arc::clone(&slot.mutex).try_lock_owned().ok()?;
        let turn = slot.wanted.load(Ordering::SeqCst);
        Some(Held {
            _guard: guard,
            slot,
            turn,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::convert::Infallible;
    use std::pin::Pin;
    use std::task::{Context, Poll};

    use http_body::Frame;
    use http_body_util::Full;

    use super::*;

    fn record(dir: &Path, id: &str, length: u64) -> UploadRecord {
        UploadRecord {
            id: id.into(),
            length,
            name: "IMG_1.jpg".into(),
            media_type: "image/jpeg".into(),
            last_modified_ms: None,
            owner: "session".into(),
            device: DeviceKind::IPhone,
            batch: None,
            created_ms: 1,
            active_ms: 1,
            data: dir.join("data").join(format!("{id}.upload")),
            metadata: BTreeMap::new(),
            place: ReceivedPlace::Library,
        }
    }

    /// A body that sends some bytes and then breaks off.
    struct Broken(Option<Bytes>);

    impl Body for Broken {
        type Data = Bytes;
        type Error = String;
        fn poll_frame(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, String>>> {
            match self.0.take() {
                Some(bytes) => Poll::Ready(Some(Ok(Frame::data(bytes)))),
                None => Poll::Ready(Some(Err("connection reset".into()))),
            }
        }
    }

    /// A body that sends some bytes and then nothing more.
    struct Stalled(Option<Bytes>);

    impl Body for Stalled {
        type Data = Bytes;
        type Error = Infallible;
        fn poll_frame(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, Infallible>>> {
            match self.0.take() {
                Some(bytes) => Poll::Ready(Some(Ok(Frame::data(bytes)))),
                None => Poll::Pending,
            }
        }
    }

    const IDLE: Duration = Duration::from_secs(5);

    fn full(data: &'static [u8]) -> Full<Bytes> {
        Full::new(Bytes::from_static(data))
    }

    #[tokio::test]
    async fn appends_and_reads_the_offset_from_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("records")).unwrap();
        let locks = Locks::default();
        let upload = record(dir.path(), "a1", 10);
        store.create(upload.clone()).await.unwrap();
        assert_eq!(store.offset(&upload).await.unwrap(), 0);

        let held = locks.acquire("a1", IDLE).await.unwrap();
        let offset = store
            .append(&upload, &held, 0, Some(5), full(b"hello"), IDLE, &|_| {})
            .await
            .unwrap();
        assert_eq!(offset, 5);
        let offset = store
            .append(&upload, &held, 5, Some(5), full(b"world"), IDLE, &|_| {})
            .await
            .unwrap();
        assert_eq!(offset, 10);
        assert_eq!(std::fs::read(&upload.data).unwrap(), b"helloworld");

        // A store opened again knows the upload.
        let again = Store::open(&dir.path().join("records")).unwrap();
        assert_eq!(again.get("a1"), Some(upload));
    }

    #[tokio::test]
    async fn a_request_at_the_wrong_offset_or_too_long_writes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("records")).unwrap();
        let locks = Locks::default();
        let upload = record(dir.path(), "a2", 4);
        store.create(upload.clone()).await.unwrap();
        let held = locks.acquire("a2", IDLE).await.unwrap();

        let error = store
            .append(&upload, &held, 1, Some(2), full(b"ab"), IDLE, &|_| {})
            .await
            .unwrap_err();
        assert!(matches!(error, AppendError::Offset { expected: 0, actual: 1 }));

        let error = store
            .append(&upload, &held, 0, Some(5), full(b"abcde"), IDLE, &|_| {})
            .await
            .unwrap_err();
        assert!(matches!(error, AppendError::TooLong));

        // Without a Content-Length, the body is counted as it comes.
        let error = store
            .append(&upload, &held, 0, None, full(b"abcde"), IDLE, &|_| {})
            .await
            .unwrap_err();
        assert!(matches!(error, AppendError::TooLong));
        assert_eq!(store.offset(&upload).await.unwrap(), 0);
    }

    #[tokio::test]
    async fn a_request_that_breaks_off_keeps_nothing_of_itself() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("records")).unwrap();
        let locks = Locks::default();
        let upload = record(dir.path(), "a3", 100);
        store.create(upload.clone()).await.unwrap();
        let held = locks.acquire("a3", IDLE).await.unwrap();
        store
            .append(&upload, &held, 0, Some(5), full(b"first"), IDLE, &|_| {})
            .await
            .unwrap();

        let broken = Broken(Some(Bytes::from_static(b"partial")));
        let error = store
            .append(&upload, &held, 5, Some(50), broken, IDLE, &|_| {})
            .await
            .unwrap_err();
        assert!(matches!(error, AppendError::Body));
        assert_eq!(store.offset(&upload).await.unwrap(), 5);

        // A body shorter than its Content-Length is a broken one too.
        let error = store
            .append(&upload, &held, 5, Some(10), full(b"abc"), IDLE, &|_| {})
            .await
            .unwrap_err();
        assert!(matches!(error, AppendError::Body));
        assert_eq!(std::fs::read(&upload.data).unwrap(), b"first");
    }

    #[tokio::test]
    async fn a_silent_body_times_out() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("records")).unwrap();
        let locks = Locks::default();
        let upload = record(dir.path(), "a4", 10);
        store.create(upload.clone()).await.unwrap();
        let held = locks.acquire("a4", IDLE).await.unwrap();
        let stalled = Stalled(Some(Bytes::from_static(b"ab")));
        let error = store
            .append(&upload, &held, 0, Some(10), stalled, Duration::from_millis(50), &|_| {})
            .await
            .unwrap_err();
        assert!(matches!(error, AppendError::Body));
        assert_eq!(store.offset(&upload).await.unwrap(), 0);
    }

    #[tokio::test]
    async fn a_stalled_request_lets_go_when_a_later_one_asks() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(Store::open(&dir.path().join("records")).unwrap());
        let locks = Arc::new(Locks::default());
        let upload = record(dir.path(), "a5", 10);
        store.create(upload.clone()).await.unwrap();

        let stalled = {
            let (store, locks, upload) = (Arc::clone(&store), Arc::clone(&locks), upload.clone());
            tokio::spawn(async move {
                let held = locks.acquire("a5", IDLE).await.unwrap();
                let body = Stalled(Some(Bytes::from_static(b"abc")));
                store
                    .append(&upload, &held, 0, Some(10), body, Duration::from_secs(60), &|_| {})
                    .await
            })
        };
        tokio::time::sleep(Duration::from_millis(100)).await;
        // The phone woke up and asks again: the old request lets go at once, keeping nothing.
        let started = std::time::Instant::now();
        let held = locks
            .acquire("a5", Duration::from_secs(5))
            .await
            .expect("the stalled request lets go");
        assert!(started.elapsed() < Duration::from_secs(2));
        assert!(matches!(stalled.await.unwrap(), Err(AppendError::Released)));
        assert_eq!(store.offset(&upload).await.unwrap(), 0);
        let offset = store
            .append(&upload, &held, 0, Some(3), full(b"abc"), IDLE, &|_| {})
            .await
            .unwrap();
        assert_eq!(offset, 3);
    }

    #[tokio::test]
    async fn removes_an_upload_and_lists_the_idle_ones() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("records")).unwrap();
        let mut old = record(dir.path(), "old", 10);
        old.active_ms = 100;
        let mut new = record(dir.path(), "new", 10);
        new.active_ms = 900;
        store.create(old.clone()).await.unwrap();
        store.create(new.clone()).await.unwrap();
        assert_eq!(store.idle_since(500), vec!["old".to_string()]);
        store.remove("old").await.unwrap();
        assert!(store.get("old").is_none());
        assert!(!old.data.exists());
        assert!(!dir.path().join("records").join("old.json").exists());
        assert!(new.data.exists());
    }

    #[tokio::test]
    async fn one_request_at_a_time_holds_an_upload() {
        let locks = Locks::default();
        let held = locks.try_acquire("x").unwrap();
        assert!(locks.try_acquire("x").is_none());
        assert!(locks.acquire("x", Duration::from_millis(10)).await.is_none());
        assert!(locks.try_acquire("y").is_some());
        drop(held);
        assert!(locks.acquire("x", Duration::from_millis(10)).await.is_some());
    }
}
