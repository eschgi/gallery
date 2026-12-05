//! Converting a video for the WebView, one at a time: the viewer asks for the video it shows, and asking for another
//! stops the one before. Each runs on a thread of its own and tells how far it came, at most once a percent.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use super::VideoCache;
use crate::error::ErrorCode;
use crate::model::{PreparationState, VideoPreparation};

/// Converts a video into an MP4 file the WebView plays: from the source, into the destination, telling how far it came
/// (0 to 1), and giving up with `Interrupted` once the flag is set.
pub(crate) type Conversion = fn(&Path, &Path, &AtomicBool, &mut dyn FnMut(f32)) -> io::Result<()>;

/// Receives how a conversion goes, from its thread.
pub(crate) type Tell = Arc<dyn Fn(VideoPreparation) + Send + Sync>;

pub(crate) struct Preparations {
    convert: Conversion,
    current: Arc<Mutex<Option<Job>>>,
    numbers: AtomicU64,
}

struct Job {
    number: u64,
    item_id: i64,
    stamp: i64,
    cancel: Arc<AtomicBool>,
    /// How far it came, in thousandths.
    progress: Arc<AtomicU64>,
}

impl Preparations {
    pub(crate) fn new(convert: Conversion) -> Preparations {
        Preparations {
            convert,
            current: Arc::new(Mutex::new(None)),
            numbers: AtomicU64::new(1),
        }
    }

    /// The video's converted copy where it is made already; else its conversion, started now or going on. A
    /// conversion of another video stops.
    pub(crate) fn prepare(
        &self,
        item_id: i64,
        stamp: i64,
        source: PathBuf,
        cache: &Arc<VideoCache>,
        tell: Tell,
    ) -> io::Result<VideoPreparation> {
        if let Some(path) = cache.ready(item_id, stamp) {
            return Ok(ready(item_id, &path));
        }
        let mut current = lock(&self.current);
        if let Some(job) = current.as_ref() {
            if job.item_id == item_id && job.stamp == stamp {
                return Ok(preparing(item_id, job.progress.load(Ordering::Relaxed) as f32 / 1000.0));
            }
            job.cancel.store(true, Ordering::SeqCst);
        }
        let number = self.numbers.fetch_add(1, Ordering::Relaxed);
        let partial = cache.partial_path(item_id, stamp, number)?;
        let job = Job {
            number,
            item_id,
            stamp,
            cancel: Arc::new(AtomicBool::new(false)),
            progress: Arc::new(AtomicU64::new(0)),
        };
        let cancel = Arc::clone(&job.cancel);
        let progress = Arc::clone(&job.progress);
        let jobs = Arc::clone(&self.current);
        let cache = Arc::clone(cache);
        let convert = self.convert;
        *current = Some(job);
        drop(current);
        std::thread::Builder::new()
            .name("shoebox-video".into())
            .spawn(move || {
                let mut told = 0;
                let result = convert(&source, &partial, &cancel, &mut |fraction| {
                    let thousandths = (f64::from(fraction.clamp(0.0, 1.0)) * 1000.0) as u64;
                    progress.store(thousandths, Ordering::Relaxed);
                    if thousandths >= told + 10 {
                        told = thousandths;
                        tell(preparing(item_id, thousandths as f32 / 1000.0));
                    }
                });
                let cancelled = cancel.load(Ordering::SeqCst);
                let outcome = match result {
                    Ok(()) if !cancelled => cache.keep(&partial, item_id, stamp).map(Some),
                    Ok(()) => Ok(None),
                    Err(error) => Err(error),
                };
                {
                    let mut current = lock(&jobs);
                    if current.as_ref().is_some_and(|job| job.number == number) {
                        *current = None;
                    }
                }
                match outcome {
                    Ok(Some(path)) => tell(ready(item_id, &path)),
                    Ok(None) => {
                        let _ = std::fs::remove_file(&partial);
                    }
                    Err(error) => {
                        let _ = std::fs::remove_file(&partial);
                        if !cancelled {
                            log::warn!("converting {} for the window: {error}", source.display());
                            tell(failed(item_id, &error));
                        }
                    }
                }
            })?;
        Ok(preparing(item_id, 0.0))
    }

    /// Stops the conversion of this video, if it is going on.
    pub(crate) fn cancel(&self, item_id: i64) {
        if let Some(job) = lock(&self.current).as_ref()
            && job.item_id == item_id
        {
            job.cancel.store(true, Ordering::SeqCst);
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn preparing(item_id: i64, progress: f32) -> VideoPreparation {
    VideoPreparation {
        item_id,
        state: PreparationState::Preparing,
        progress,
        path: None,
        error: None,
    }
}

fn ready(item_id: i64, path: &Path) -> VideoPreparation {
    VideoPreparation {
        item_id,
        state: PreparationState::Ready,
        progress: 1.0,
        path: Some(path.to_string_lossy().into_owned()),
        error: None,
    }
}

fn failed(item_id: i64, error: &io::Error) -> VideoPreparation {
    VideoPreparation {
        item_id,
        state: PreparationState::Failed,
        progress: 0.0,
        path: None,
        // A file system's failure, or one of the codecs.
        error: Some(match error.kind() {
            io::ErrorKind::InvalidData | io::ErrorKind::Unsupported => ErrorCode::Decode,
            _ => ErrorCode::Io,
        }),
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::time::Duration;

    use super::*;

    /// Writes the source's bytes in ten steps, a few milliseconds each, minding the flag.
    fn copy_slowly(
        source: &Path,
        destination: &Path,
        cancel: &AtomicBool,
        progress: &mut dyn FnMut(f32),
    ) -> io::Result<()> {
        let bytes = std::fs::read(source)?;
        for step in 1..=10 {
            if cancel.load(Ordering::SeqCst) {
                return Err(io::Error::new(io::ErrorKind::Interrupted, "stopped"));
            }
            std::thread::sleep(Duration::from_millis(15));
            progress(step as f32 / 10.0);
        }
        std::fs::write(destination, bytes)
    }

    fn refuse(_: &Path, _: &Path, _: &AtomicBool, _: &mut dyn FnMut(f32)) -> io::Result<()> {
        Err(io::Error::new(io::ErrorKind::Unsupported, "no decoder"))
    }

    fn channel() -> (Tell, mpsc::Receiver<VideoPreparation>) {
        let (sender, receiver) = mpsc::channel();
        let sender = Mutex::new(sender);
        (
            Arc::new(move |preparation| {
                let _ = lock(&sender).send(preparation);
            }),
            receiver,
        )
    }

    fn until_done(receiver: &mpsc::Receiver<VideoPreparation>) -> (Vec<f32>, VideoPreparation) {
        let mut steps = Vec::new();
        loop {
            let preparation = receiver.recv_timeout(Duration::from_secs(10)).unwrap();
            if preparation.state == PreparationState::Preparing {
                steps.push(preparation.progress);
            } else {
                return (steps, preparation);
            }
        }
    }

    #[test]
    fn converts_once_and_plays_the_copy_after() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("MVI_2041.AVI");
        std::fs::write(&source, b"pictures").unwrap();
        let cache = Arc::new(VideoCache::new(dir.path()));
        let preparations = Preparations::new(copy_slowly);
        let (tell, told) = channel();

        let first = preparations
            .prepare(3, 1, source.clone(), &cache, Arc::clone(&tell))
            .unwrap();
        assert_eq!((first.state, first.progress), (PreparationState::Preparing, 0.0));
        // Asked again meanwhile, the same conversion goes on.
        let again = preparations
            .prepare(3, 1, source.clone(), &cache, Arc::clone(&tell))
            .unwrap();
        assert_eq!(again.state, PreparationState::Preparing);
        let (steps, done) = until_done(&told);
        assert_eq!(steps.len(), 10);
        assert!(steps.windows(2).all(|pair| pair[0] < pair[1]));
        assert_eq!(done.state, PreparationState::Ready);
        let copy = PathBuf::from(done.path.unwrap());
        assert_eq!(std::fs::read(&copy).unwrap(), b"pictures");

        // Ready at once from now on, without converting again.
        let later = preparations.prepare(3, 1, source, &cache, tell).unwrap();
        assert_eq!(later.state, PreparationState::Ready);
        assert!(told.recv_timeout(Duration::from_millis(100)).is_err());
    }

    #[test]
    fn another_video_stops_the_one_before_and_leaves_nothing_of_it() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("a.wmv");
        std::fs::write(&source, b"a").unwrap();
        let cache = Arc::new(VideoCache::new(dir.path()));
        let preparations = Preparations::new(copy_slowly);
        let (tell, told) = channel();
        preparations
            .prepare(1, 1, source.clone(), &cache, Arc::clone(&tell))
            .unwrap();
        preparations
            .prepare(2, 1, source.clone(), &cache, Arc::clone(&tell))
            .unwrap();
        let (_, done) = until_done(&told);
        assert_eq!((done.item_id, done.state), (2, PreparationState::Ready));
        assert!(cache.ready(1, 1).is_none());
        // What the first one wrote is gone.
        std::thread::sleep(Duration::from_millis(200));
        let names: Vec<String> = std::fs::read_dir(cache.dir())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["2-1.mp4".to_string()]);

        // Stopped by the viewer, a conversion ends without a word of being ready or failed.
        preparations.prepare(4, 1, source, &cache, tell).unwrap();
        preparations.cancel(4);
        std::thread::sleep(Duration::from_millis(400));
        assert!(told.try_iter().all(|told| told.state == PreparationState::Preparing));
        assert!(cache.ready(4, 1).is_none());
        assert_eq!(cache.info().videos, 1);
    }

    #[test]
    fn a_video_the_system_cannot_decode_fails() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("b.mkv");
        std::fs::write(&source, b"b").unwrap();
        let cache = Arc::new(VideoCache::new(dir.path()));
        let preparations = Preparations::new(refuse);
        let (tell, told) = channel();
        preparations.prepare(5, 1, source, &cache, tell).unwrap();
        let (_, done) = until_done(&told);
        assert_eq!(
            (done.state, done.error),
            (PreparationState::Failed, Some(ErrorCode::Decode))
        );
        assert_eq!(cache.info().videos, 0);
    }
}
