//! Receiving any file from a phone on the same network (`docs/architecture.md`, *Receiving from a phone*).
//!
//! While receiving is on, a small HTTP server (`server`) answers on all the PC's addresses: the phone's page, which the
//! phone's browser opens from a QR code, and the tus protocol (`tus`) Uppy sends the files with, in pieces a phone
//! resumes after a lost connection. Behind the protocol, Gallery decides who may send (`sessions`) and where a file
//! goes once complete (`finish`): a photo or a video into the upload folder, a library folder; a program, a script or a
//! shortcut into `<data>\receiving\held` until the user keeps it; any other file into the files folder. The uploads on
//! their way wait in their store (`store`), and what arrived is listed for a week (`received`). Everything but the
//! files themselves lives in `<data>\receiving`.

pub(crate) mod finish;
pub(crate) mod names;
pub(crate) mod password;
pub(crate) mod received;
pub(crate) mod server;
pub(crate) mod sessions;
pub(crate) mod store;
pub(crate) mod tus;

use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, SocketAddr};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};

use http::StatusCode;
use rusqlite::{OptionalExtension, params};
use tokio::sync::{Notify, watch};

use crate::model::{
    NetworkKind, ReceiveAddress, ReceiveFailure, ReceiveState, ReceiveStatus, ReceivedFile, ReceivedPlace, SendingFile,
    SendingPhone,
};
use crate::{Inner, files, folders, platform, time};
use received::{Received, ReceivedList};
use sessions::Sessions;
use store::{Batch, Store, UploadRecord};
use tus::{Caller, NewUpload, Rejection, Timing, Tus};

/// The size of the pieces the phone's page sends a file in, as Share does: a lost connection costs at most one.
pub(crate) const CHUNK_SIZE: u64 = 20 * 1024 * 1024;
const TIMING: Timing = Timing {
    lock_timeout: Duration::from_secs(30),
    idle_timeout: Duration::from_secs(60),
    expires_after: Duration::from_secs(7 * 24 * 3600),
};
/// Room kept free on the drive besides the files on their way.
const RESERVE: u64 = 256 * 1024 * 1024;
const UNFINISHED_PER_PHONE: usize = 200;
/// How many received files the status lists.
const RECEIVED_LISTED: usize = 50;
/// A phone counts as sending while a piece arrived this recently.
const SENDING_RECENTLY: Duration = Duration::from_secs(120);

/// A file of the phone's page, as the app serves it from its own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PageAsset {
    pub bytes: Vec<u8>,
    pub mime_type: String,
}

/// The phone's page: its files by their path (`index.html`, `assets/…`).
pub type PageAssets = Arc<dyn Fn(&str) -> Option<PageAsset> + Send + Sync>;

/// What the app tells the core about receiving.
#[derive(Clone)]
pub struct ReceiveSetup {
    pub port: u16,
    /// The upload folder until the user chooses one: `Pictures\From phone` in the UI's language.
    pub default_folder: PathBuf,
    /// The folder for every other file until the user chooses one: `Downloads\From phone` in the UI's language.
    pub default_files_folder: PathBuf,
    pub page: PageAssets,
}

/// The folders receiving puts files into: the upload folder, a library folder, and the files folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ReceiveFolders {
    pub library: PathBuf,
    pub files: PathBuf,
}

/// Where the files of a place go, and where their bytes wait until they are all there.
#[derive(Debug, Clone)]
pub(crate) struct Destination {
    pub(crate) folder: PathBuf,
    partial_dir: PathBuf,
}

/// The three places a file goes to.
#[derive(Debug, Clone)]
pub(crate) struct Places {
    pub(crate) library: Destination,
    pub(crate) files: Destination,
    pub(crate) held: Destination,
}

impl Places {
    fn of(&self, place: ReceivedPlace) -> &Destination {
        match place {
            ReceivedPlace::Library => &self.library,
            ReceivedPlace::Files => &self.files,
            ReceivedPlace::Held => &self.held,
        }
    }
}

/// Where a file of this name goes.
pub(crate) fn place_for(name: &str) -> ReceivedPlace {
    if files::kind_of(name).is_some() {
        ReceivedPlace::Library
    } else if files::is_held(name) {
        ReceivedPlace::Held
    } else {
        ReceivedPlace::Files
    }
}

/// What lasts while receiving is off: the phones' sessions, the password and what arrived.
pub(crate) struct Persisted {
    pub sessions: Sessions,
    pub received: ReceivedList,
}

struct Progress {
    owner: String,
    received: u64,
    updated: Instant,
}

/// What the server and the hooks share while receiving is on.
pub(crate) struct Shared {
    library: Weak<Inner>,
    pub(crate) places: Places,
    pub(crate) port: u16,
    pub(crate) computer_name: String,
    pub(crate) page: PageAssets,
    pub(crate) persisted: Arc<Persisted>,
    store: Arc<Store>,
    pub(crate) slots: server::Slots,
    progress: Mutex<HashMap<String, Progress>>,
    /// Bytes each phone sent, over the last moments, for the time left.
    rates: Mutex<HashMap<String, VecDeque<(Instant, u64)>>>,
    dirty: Notify,
}

/// The protocol and what it shares, for the server.
pub(crate) struct Context {
    pub(crate) tus: Tus<ReceiverHooks>,
    pub(crate) shared: Arc<Shared>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Shared {
    /// Something the page *From phone* shows changed: the status goes out shortly.
    pub(crate) fn changed(&self) {
        self.dirty.notify_one();
    }

    fn sending_now(&self) -> bool {
        lock(&self.progress)
            .values()
            .any(|progress| progress.updated.elapsed() < SENDING_RECENTLY)
    }

    fn note_progress(&self, record: &UploadRecord, offset: u64) {
        let previous = {
            let mut progress = lock(&self.progress);
            let entry = progress.entry(record.id.clone()).or_insert(Progress {
                owner: record.owner.clone(),
                received: offset,
                updated: Instant::now(),
            });
            let previous = entry.received;
            entry.received = offset;
            entry.updated = Instant::now();
            previous
        };
        let mut rates = lock(&self.rates);
        let samples = rates.entry(record.owner.clone()).or_default();
        let total = samples.back().map_or(0, |(_, total)| *total) + offset.saturating_sub(previous);
        let now = Instant::now();
        if samples
            .back()
            .is_none_or(|(at, _)| now.duration_since(*at) >= Duration::from_millis(500))
        {
            samples.push_back((now, total));
        } else if let Some(last) = samples.back_mut() {
            last.1 = total;
        }
        while samples
            .front()
            .is_some_and(|(at, _)| now.duration_since(*at) > Duration::from_secs(10))
        {
            samples.pop_front();
        }
    }

    /// Bytes a second a phone sends at, over the last ten seconds.
    fn rate(&self, owner: &str) -> Option<f64> {
        let rates = lock(&self.rates);
        let samples = rates.get(owner)?;
        let ((first_at, first), (last_at, last)) = (samples.front()?, samples.back()?);
        let seconds = last_at.duration_since(*first_at).as_secs_f64();
        (seconds >= 2.0 && last > first).then(|| (last - first) as f64 / seconds)
    }

    /// The phones sending now, with what they send.
    fn sending(&self) -> Vec<SendingPhone> {
        let progress: HashMap<String, (String, u64)> = lock(&self.progress)
            .iter()
            .filter(|(_, progress)| progress.updated.elapsed() < SENDING_RECENTLY)
            .map(|(id, progress)| (id.clone(), (progress.owner.clone(), progress.received)))
            .collect();
        let records = self.store.all();
        let mut phones: Vec<SendingPhone> = Vec::new();
        let mut owners: Vec<String> = progress.values().map(|(owner, _)| owner.clone()).collect();
        owners.sort();
        owners.dedup();
        for owner in owners {
            let mine: Vec<&UploadRecord> = records.iter().filter(|record| record.owner == owner).collect();
            let Some(device) = mine.first().map(|record| record.device) else {
                continue;
            };
            let mut files: Vec<SendingFile> = mine
                .iter()
                .filter(|record| progress.contains_key(&record.id))
                .map(|record| SendingFile {
                    id: record.id.clone(),
                    name: record.name.clone(),
                    kind: files::file_kind(&record.name),
                    size_bytes: record.length,
                    received_bytes: progress.get(&record.id).map_or(0, |(_, received)| *received),
                })
                .collect();
            files.sort_by(|a, b| a.name.cmp(&b.name));
            // The batch the latest file belongs to tells how many there are in all.
            let batch: Option<&Batch> = mine
                .iter()
                .filter(|record| progress.contains_key(&record.id))
                .max_by_key(|record| record.created_ms)
                .and_then(|record| record.batch.as_ref());
            let sending_bytes: u64 = files.iter().map(|file| file.received_bytes).sum();
            let (files_done, bytes_done, files_total, bytes_total) = match batch {
                Some(batch) => {
                    let (done, done_bytes) = self.persisted.received.in_batch(&owner, &batch.id);
                    let in_batch: u64 = mine
                        .iter()
                        .filter(|record| record.batch.as_ref().is_some_and(|other| other.id == batch.id))
                        .map(|record| progress.get(&record.id).map_or(0, |(_, received)| *received))
                        .sum();
                    (
                        done,
                        done_bytes + in_batch,
                        batch.files.max(done),
                        batch.bytes.max(done_bytes),
                    )
                }
                None => (
                    0,
                    sending_bytes,
                    u32::try_from(files.len()).unwrap_or(u32::MAX),
                    files.iter().map(|file| file.size_bytes).sum(),
                ),
            };
            let seconds_left = self.rate(&owner).map(|rate| {
                let left = bytes_total.saturating_sub(bytes_done) as f64 / rate;
                u32::try_from(left.ceil() as u64).unwrap_or(u32::MAX)
            });
            phones.push(SendingPhone {
                id: owner,
                device,
                files_done,
                files_total,
                bytes_done,
                bytes_total,
                seconds_left,
                batch: batch.map(|batch| batch.id.clone()),
                files,
            });
        }
        phones
    }
}

/// Gallery's side of the tus protocol.
pub(crate) struct ReceiverHooks(Arc<Shared>);

impl tus::Hooks for ReceiverHooks {
    async fn pre_create(&self, upload: NewUpload<'_>) -> Result<UploadRecord, Rejection> {
        let shared = &self.0;
        let metadata = upload.metadata;
        let text = |keys: [&str; 2]| {
            keys.iter()
                .find_map(|key| metadata.get(*key))
                .map(String::as_str)
                .unwrap_or_default()
        };
        let media_type = text(["filetype", "type"]);
        let name = names::sanitize(text(["filename", "name"]), media_type);
        let place = place_for(&name);
        let unfinished = shared
            .store
            .all()
            .iter()
            .filter(|record| record.owner == upload.caller.session)
            .count();
        if unfinished >= UNFINISHED_PER_PHONE {
            return Err(Rejection::new(
                StatusCode::FORBIDDEN,
                "too_many_uploads",
                "Too many files are on their way; let some arrive first.",
            ));
        }
        let destination = shared.places.of(place).clone();
        let (store, partial, folder, length) = (
            Arc::clone(&shared.store),
            destination.partial_dir.clone(),
            destination.folder.clone(),
            upload.length,
        );
        tokio::task::spawn_blocking(move || room_for(&store, &partial, &folder, length))
            .await
            .map_err(|error| Rejection::internal(error.to_string()))??;
        let now = time::now_ms();
        let batch = match (
            metadata.get("batch"),
            metadata.get("batchFiles"),
            metadata.get("batchBytes"),
        ) {
            (Some(id), Some(files), Some(bytes)) if !id.is_empty() => Some(Batch {
                id: id.chars().take(64).collect(),
                files: files.parse().unwrap_or(0),
                bytes: bytes.parse().unwrap_or(0),
            }),
            _ => None,
        };
        Ok(UploadRecord {
            data: destination.partial_dir.join(format!("{}.upload", upload.id)),
            place,
            id: upload.id,
            length,
            name,
            media_type: media_type.to_string(),
            last_modified_ms: metadata.get("lastModified").and_then(|value| value.parse().ok()),
            owner: upload.caller.session.clone(),
            device: upload.caller.device,
            batch,
            created_ms: now,
            active_ms: now,
            metadata: metadata.clone(),
        })
    }

    async fn pre_finish(&self, record: &UploadRecord) -> Result<(), Rejection> {
        let shared = Arc::clone(&self.0);
        let record = record.clone();
        let finished = tokio::task::spawn_blocking(move || {
            let finished = finish::finish(&shared.places.of(record.place).folder, &record)?;
            shared.persisted.received.add(Received {
                id: record.id.clone(),
                owner: record.owner.clone(),
                device: record.device,
                name: finished.name.clone(),
                path: finished.path.clone(),
                size: record.length,
                kind: files::file_kind(&finished.name),
                place: record.place,
                received_ms: time::now_ms(),
                duplicate: finished.duplicate,
                batch: record.batch.as_ref().map(|batch| batch.id.clone()),
            });
            lock(&shared.progress).remove(&record.id);
            if !finished.duplicate {
                match record.place {
                    ReceivedPlace::Library => {
                        if let Some(inner) = shared.library.upgrade() {
                            // Indexed at once, without waiting for the watcher.
                            inner.indexer.queue_paths(vec![finished.path.clone()]);
                        }
                    }
                    // As a browser marks a download: Windows asks before it runs, Office opens it protected.
                    ReceivedPlace::Files | ReceivedPlace::Held => platform::mark_from_elsewhere(&finished.path),
                }
            }
            shared.changed();
            log::info!("{} arrived from a phone", finished.name);
            Ok::<_, std::io::Error>(finished)
        })
        .await
        .map_err(|error| Rejection::internal(error.to_string()))?;
        finished.map(|_| ()).map_err(|error| {
            Rejection::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "finish_failed",
                format!("The file arrived but could not be put in its folder; it is tried again ({error})."),
            )
        })
    }

    fn finished(&self, id: &str, caller: &Caller) -> Option<u64> {
        self.0.persisted.received.finished(id, &caller.session)
    }

    fn progress(&self, record: &UploadRecord, offset: u64) {
        self.0.note_progress(record, offset);
        self.0.changed();
    }

    fn terminated(&self, record: &UploadRecord) {
        lock(&self.0.progress).remove(&record.id);
        self.0.changed();
    }
}

/// Whether the drive takes a file of `length` bytes: not larger than its file system allows, and with room besides
/// the files on their way and a reserve.
fn room_for(store: &Store, partial_dir: &Path, folder: &Path, length: u64) -> Result<(), Rejection> {
    if let Some(max) = platform::max_file_size(folder)
        && length > max
    {
        return Err(Rejection::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "too_large_for_drive",
            "The drive of the folder takes no file this large (FAT32).",
        ));
    }
    let free = platform::free_space(partial_dir).map_err(|error| Rejection::internal(error.to_string()))?;
    let on_the_way: u64 = store
        .all()
        .iter()
        .map(|record| {
            let received = std::fs::metadata(&record.data).map_or(0, |metadata| metadata.len());
            record.length.saturating_sub(received)
        })
        .sum();
    if free.saturating_sub(on_the_way).saturating_sub(RESERVE) < length {
        return Err(Rejection::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "no_space",
            "The PC's drive is full.",
        ));
    }
    Ok(())
}

struct Running {
    runtime: tokio::runtime::Runtime,
    shutdown: watch::Sender<bool>,
    shared: Arc<Shared>,
}

/// Receiving, as the library holds it.
pub(crate) struct Receiving {
    dir: PathBuf,
    persisted: Mutex<Option<Arc<Persisted>>>,
    setup: Mutex<Option<ReceiveSetup>>,
    running: Mutex<Option<Running>>,
    failure: Mutex<Option<ReceiveFailure>>,
    addresses: Mutex<Option<(Instant, Vec<ReceiveAddress>)>>,
}

impl Receiving {
    pub(crate) fn new(data_dir: &Path) -> Receiving {
        Receiving {
            dir: data_dir.join("receiving"),
            persisted: Mutex::new(None),
            setup: Mutex::new(None),
            running: Mutex::new(None),
            failure: Mutex::new(None),
            addresses: Mutex::new(None),
        }
    }

    pub(crate) fn configure(&self, setup: ReceiveSetup) {
        *lock(&self.setup) = Some(setup);
    }

    pub(crate) fn setup(&self) -> Option<ReceiveSetup> {
        lock(&self.setup).clone()
    }

    pub(crate) fn is_running(&self) -> bool {
        lock(&self.running).is_some()
    }

    /// The sessions and what arrived, read the first time they are needed.
    pub(crate) fn persisted(&self) -> std::io::Result<Arc<Persisted>> {
        let mut persisted = lock(&self.persisted);
        if let Some(persisted) = &*persisted {
            return Ok(Arc::clone(persisted));
        }
        let opened = Arc::new(Persisted {
            sessions: Sessions::open(&self.dir)?,
            received: ReceivedList::open(&self.dir)?,
        });
        *persisted = Some(Arc::clone(&opened));
        Ok(opened)
    }

    pub(crate) fn set_failure(&self, failure: Option<ReceiveFailure>) {
        *lock(&self.failure) = failure;
    }

    /// Starts the server for these folders. A failure is kept for the status to tell.
    pub(crate) fn start(
        &self,
        library: &Arc<Inner>,
        folders: ReceiveFolders,
        setup: &ReceiveSetup,
    ) -> Result<(), ReceiveFailure> {
        let mut running = lock(&self.running);
        if running.is_some() {
            return Ok(());
        }
        let result = self.launch(library, folders, setup);
        match result {
            Ok(started) => {
                *running = Some(started);
                self.set_failure(None);
                Ok(())
            }
            Err(failure) => {
                self.set_failure(Some(failure));
                Err(failure)
            }
        }
    }

    fn launch(
        &self,
        library: &Arc<Inner>,
        folders: ReceiveFolders,
        setup: &ReceiveSetup,
    ) -> Result<Running, ReceiveFailure> {
        let other = |error: std::io::Error| {
            log::warn!("receiving could not start: {error}");
            ReceiveFailure::Other
        };
        let persisted = self.persisted().map_err(other)?;
        let uploads = self.dir.join("uploads");
        std::fs::create_dir_all(&uploads).map_err(other)?;
        let held = self.dir.join("held");
        std::fs::create_dir_all(&held).map_err(other)?;
        // The bytes on their way wait on their folder's drive, so that finishing is a rename: beside the records when
        // that is the data folder's drive too, else hidden in the folder.
        let destination = |folder: PathBuf| -> Result<Destination, ReceiveFailure> {
            std::fs::create_dir_all(&folder).map_err(|error| {
                log::warn!("the folder {} cannot be made: {error}", folder.display());
                ReceiveFailure::Folder
            })?;
            let partial_dir = if platform::same_volume(&uploads, &folder) {
                uploads.clone()
            } else {
                let hidden = folder.join(".gallery-receiving");
                std::fs::create_dir_all(&hidden).map_err(|_| ReceiveFailure::Folder)?;
                platform::hide(&hidden);
                hidden
            };
            Ok(Destination { folder, partial_dir })
        };
        let places = Places {
            library: destination(folders.library.clone())?,
            files: destination(folders.files.clone())?,
            held: Destination {
                folder: held,
                partial_dir: uploads.clone(),
            },
        };
        let listener = std::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], setup.port))).map_err(|error| {
            if error.kind() == std::io::ErrorKind::AddrInUse {
                log::warn!(
                    "port {} is taken: another program, or another Gallery, listens on it",
                    setup.port
                );
                ReceiveFailure::PortInUse
            } else {
                other(error)
            }
        })?;
        listener.set_nonblocking(true).map_err(other)?;
        // Port 0 (the tests) takes any free one.
        let port = listener.local_addr().map_err(other)?.port();
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("gallery-receive")
            .enable_all()
            .build()
            .map_err(other)?;
        let store = Arc::new(Store::open(&uploads).map_err(other)?);
        let shared = Arc::new(Shared {
            library: Arc::downgrade(library),
            places,
            port,
            computer_name: platform::computer_name(),
            page: Arc::clone(&setup.page),
            persisted,
            store: Arc::clone(&store),
            slots: server::Slots::default(),
            progress: Mutex::new(HashMap::new()),
            rates: Mutex::new(HashMap::new()),
            dirty: Notify::new(),
        });
        let context = Arc::new(Context {
            tus: Tus::new(store, ReceiverHooks(Arc::clone(&shared)), TIMING),
            shared: Arc::clone(&shared),
        });
        let (shutdown, stopped) = watch::channel(false);
        {
            let _entered = runtime.enter();
            let listener = tokio::net::TcpListener::from_std(listener).map_err(other)?;
            runtime.spawn(server::serve(listener, Arc::clone(&context), stopped.clone()));
            runtime.spawn(report(Arc::clone(&shared), stopped.clone()));
            runtime.spawn(clean_up(context, stopped));
        }
        log::info!(
            "receiving from phones on port {port}, into {} and {}",
            folders.library.display(),
            folders.files.display()
        );
        Ok(Running {
            runtime,
            shutdown,
            shared,
        })
    }

    /// Stops the server; uploads on their way stay, and go on when receiving starts again.
    pub(crate) fn stop(&self) {
        let Some(running) = lock(&self.running).take() else {
            return;
        };
        let _ = running.shutdown.send(true);
        // A runtime cannot be dropped inside another's tasks, where the app's commands may run.
        let runtime = running.runtime;
        let stopped = std::thread::Builder::new()
            .name("gallery-receive-stop".into())
            .spawn(move || runtime.shutdown_timeout(Duration::from_secs(2)));
        if let Ok(stopped) = stopped {
            let _ = stopped.join();
        }
        log::info!("receiving from phones stopped");
    }

    /// The PC's addresses for phones, the likeliest first; read again after a few seconds.
    fn addresses(&self, port: u16, fresh: bool) -> Vec<ReceiveAddress> {
        let mut cached = lock(&self.addresses);
        if !fresh
            && let Some((at, addresses)) = &*cached
            && at.elapsed() < Duration::from_secs(3)
        {
            return addresses.clone();
        }
        let addresses = addresses_for_phones(platform::local_addresses(), port);
        *cached = Some((Instant::now(), addresses.clone()));
        addresses
    }

    /// The folders files go into: those receiving uses while it is on, else those it would use, the chosen ones or the
    /// defaults.
    pub(crate) fn folders(&self, library: &Inner) -> Option<ReceiveFolders> {
        if let Some(running) = &*lock(&self.running) {
            return Some(ReceiveFolders {
                library: running.shared.places.library.folder.clone(),
                files: running.shared.places.files.folder.clone(),
            });
        }
        let settings = library.settings();
        let setup = self.setup();
        let chosen = |chosen: &str, default: Option<&PathBuf>| {
            if chosen.is_empty() {
                default.cloned()
            } else {
                Some(PathBuf::from(chosen))
            }
        };
        Some(ReceiveFolders {
            library: chosen(
                &settings.receive_folder,
                setup.as_ref().map(|setup| &setup.default_folder),
            )?,
            files: chosen(
                &settings.receive_files_folder,
                setup.as_ref().map(|setup| &setup.default_files_folder),
            )?,
        })
    }

    /// Receiving as the page *From phone* shows it.
    pub(crate) fn status(&self, library: &Inner) -> ReceiveStatus {
        let setup = self.setup();
        let shared = lock(&self.running).as_ref().map(|running| Arc::clone(&running.shared));
        let port = match &shared {
            Some(shared) => shared.port,
            None => setup.as_ref().map_or(0, |setup| setup.port),
        };
        let failure = *lock(&self.failure);
        let state = match (&shared, failure) {
            (Some(_), _) => ReceiveState::On,
            (None, Some(_)) => ReceiveState::Failed,
            (None, None) => ReceiveState::Off,
        };
        let folders = self.folders(library);
        let persisted = self.persisted().ok();
        let received = persisted
            .as_ref()
            .map(|persisted| {
                let gone = persisted.received.gone();
                let mut listed: Vec<Received> = persisted.received.latest(RECEIVED_LISTED);
                // Every file held is listed, however long ago it came.
                for held in persisted.received.held() {
                    if !listed.iter().any(|entry| entry.id == held.id) {
                        listed.push(held);
                    }
                }
                listed.retain(|entry| !gone.contains(&entry.path));
                received_files(library, &listed)
            })
            .unwrap_or_default();
        let received_this_week = persisted.as_ref().map_or(0, |persisted| persisted.received.kept());
        ReceiveStatus {
            state,
            failure: if shared.is_some() { None } else { failure },
            port,
            folder: folders
                .as_ref()
                .map(|folders| folders.library.to_string_lossy().into_owned())
                .unwrap_or_default(),
            files_folder: folders
                .map(|folders| folders.files.to_string_lossy().into_owned())
                .unwrap_or_default(),
            addresses: if port == 0 {
                Vec::new()
            } else {
                self.addresses(port, false)
            },
            password: persisted.is_some_and(|persisted| persisted.sessions.has_password()),
            computer_name: platform::computer_name(),
            sending: shared.map(|shared| shared.sending()).unwrap_or_default(),
            received,
            received_this_week,
        }
    }
}

/// The addresses a phone on the same network reaches: private ones (a phone's hotspot and a home's Wi-Fi hand those
/// out), each once, those of a network with a router first, Wi-Fi before Ethernet.
fn addresses_for_phones(mut local: Vec<platform::LocalAddress>, port: u16) -> Vec<ReceiveAddress> {
    local.retain(|address| address.address.is_private());
    let rank = |kind: NetworkKind| match kind {
        NetworkKind::Wifi => 0,
        NetworkKind::Ethernet => 1,
        NetworkKind::Other => 2,
    };
    local.sort_by_key(|address| (!address.gateway, rank(address.kind), address.address));
    local.dedup_by_key(|address| address.address);
    local
        .into_iter()
        .map(|address| ReceiveAddress {
            url: format!("http://{}:{port}", address.address),
            address: address.address.to_string(),
            network: address.network,
            interface: address.interface,
            kind: address.kind,
            public: address.public,
        })
        .collect()
}

/// What arrived, with the item each became once the library read it.
fn received_files(library: &Inner, received: &[Received]) -> Vec<ReceivedFile> {
    let connection = library.library.get().ok();
    let library_folders = connection
        .as_ref()
        .and_then(|connection| folders::all(connection).ok())
        .unwrap_or_default();
    received
        .iter()
        .map(|entry| {
            let item = connection
                .as_ref()
                .filter(|_| entry.place == ReceivedPlace::Library)
                .and_then(|connection| {
                    let folder = library_folders
                        .iter()
                        .filter(|folder| folders::contains(&folder.path, &entry.path))
                        .max_by_key(|folder| folder.path.components().count())?;
                    let relative = folders::relative(&folder.path, &entry.path)?;
                    connection
                        .prepare_cached(
                            "select id, stamp from item where library_folder_id = ?1 and relative_path = ?2",
                        )
                        .ok()?
                        .query_row(params![folder.id, relative], |row| Ok((row.get(0)?, row.get(1)?)))
                        .optional()
                        .ok()
                        .flatten()
                });
            ReceivedFile {
                id: entry.id.clone(),
                name: entry.name.clone(),
                size_bytes: entry.size,
                kind: entry.kind,
                place: entry.place,
                received_at: time::rfc3339(entry.received_ms),
                device: entry.device,
                sender: entry.owner.clone(),
                batch: entry.batch.clone(),
                duplicate: entry.duplicate,
                item_id: item.map(|(id, _)| id),
                stamp: item.map(|(_, stamp)| stamp),
            }
        })
        .collect()
}

/// Sends the status when it changed: soon after a change, every second while a phone sends, and when the PC's
/// addresses change.
async fn report(shared: Arc<Shared>, mut shutdown: watch::Receiver<bool>) {
    let mut ticker = tokio::time::interval(Duration::from_secs(1));
    let mut ticks: u32 = 0;
    let mut last_addresses: Option<Vec<ReceiveAddress>> = None;
    loop {
        tokio::select! {
            () = shared.dirty.notified() => tokio::time::sleep(Duration::from_millis(250)).await,
            _ = ticker.tick() => {
                ticks = ticks.wrapping_add(1);
                let check_addresses = ticks.is_multiple_of(5);
                if !shared.sending_now() && !check_addresses {
                    continue;
                }
                if check_addresses && !shared.sending_now() {
                    let Some(inner) = shared.library.upgrade() else { break };
                    let port = shared.port;
                    let addresses = tokio::task::spawn_blocking(move || inner.receiving.addresses(port, true))
                        .await
                        .unwrap_or_default();
                    if last_addresses.as_ref() == Some(&addresses) {
                        continue;
                    }
                    last_addresses = Some(addresses);
                }
            }
            _ = shutdown.changed() => break,
        }
        let Some(inner) = shared.library.upgrade() else {
            break;
        };
        let emitted = tokio::task::spawn_blocking(move || {
            let status = inner.receiving.status(&inner);
            inner.emit(crate::model::LibraryEvent::Receive(status));
        })
        .await;
        if emitted.is_err() {
            break;
        }
    }
}

/// Every hour: drops the uploads their phones gave up, and forgets what arrived over a week ago.
async fn clean_up(context: Arc<Context>, mut shutdown: watch::Receiver<bool>) {
    let mut ticker = tokio::time::interval(Duration::from_secs(3600));
    loop {
        tokio::select! {
            _ = ticker.tick() => {
                context.tus.drop_expired().await;
                let persisted = Arc::clone(&context.shared.persisted);
                let _ = tokio::task::spawn_blocking(move || persisted.received.prune()).await;
            }
            _ = shutdown.changed() => break,
        }
    }
}

/// The address a request came from is a phone's on a private network or this PC: the server takes no other.
pub(crate) fn is_local_peer(peer: IpAddr) -> bool {
    match peer {
        IpAddr::V4(address) => address.is_private() || address.is_loopback() || address.is_link_local(),
        IpAddr::V6(address) => {
            address.is_loopback()
                || (address.segments()[0] & 0xfe00) == 0xfc00
                || (address.segments()[0] & 0xffc0) == 0xfe80
                || address
                    .to_ipv4_mapped()
                    .is_some_and(|mapped| mapped.is_private() || mapped.is_loopback())
        }
    }
}

#[cfg(test)]
mod tests {
    use std::net::Ipv4Addr;

    use super::*;

    fn local(address: [u8; 4], kind: NetworkKind, gateway: bool) -> platform::LocalAddress {
        platform::LocalAddress {
            address: Ipv4Addr::from(address),
            interface: format!("{kind:?}"),
            network: None,
            kind,
            gateway,
            public: None,
        }
    }

    #[test]
    fn lists_the_addresses_a_phone_reaches_the_likeliest_first() {
        let addresses = addresses_for_phones(
            vec![
                local([10, 0, 0, 5], NetworkKind::Ethernet, false),
                local([192, 168, 1, 23], NetworkKind::Ethernet, true),
                local([172, 20, 10, 4], NetworkKind::Wifi, true),
                local([8, 8, 8, 8], NetworkKind::Ethernet, true),
                local([169, 254, 3, 4], NetworkKind::Ethernet, false),
            ],
            27330,
        );
        let listed: Vec<&str> = addresses.iter().map(|address| address.address.as_str()).collect();
        assert_eq!(listed, ["172.20.10.4", "192.168.1.23", "10.0.0.5"]);
        assert_eq!(addresses[0].url, "http://172.20.10.4:27330");
    }

    #[test]
    fn takes_requests_only_from_local_networks() {
        assert!(is_local_peer("172.20.10.2".parse().unwrap()));
        assert!(is_local_peer("192.168.1.40".parse().unwrap()));
        assert!(is_local_peer("127.0.0.1".parse().unwrap()));
        assert!(is_local_peer("fe80::1".parse().unwrap()));
        assert!(!is_local_peer("8.8.8.8".parse().unwrap()));
        assert!(!is_local_peer("2001:db8::1".parse().unwrap()));
    }
}
