//! The `thumb` protocol: `http://thumb.localhost/<item id>?size=grid|preview&v=<stamp>` on Windows,
//! `thumb://localhost/<item id>?…` elsewhere (`thumbnailUrl` in `ui/src/api/tauriBackend.ts`). It answers with the
//! thumbnail out of `thumbnails.sqlite`, made then and there when it is missing, and lets the WebView cache it for good:
//! the stamp in the address changes when the file does. `/file/<name>` is a file of the files folder, by its name
//! (percent-encoded), as the system makes its thumbnail: a PDF's first page, a document's.
//!
//! The requests are served by a few threads of their own, the newest request first: what the timeline asks for last is
//! what is on screen now, while what scrolled past an instant ago waits.

use std::borrow::Cow;
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::thread;

use gallery_core::{ErrorCode, Library, ThumbnailSize};
use tauri::http::{Request, Response, StatusCode, Uri, header};
use tauri::{Manager, Runtime, UriSchemeContext, UriSchemeResponder};

/// At most this many thumbnails are made at once for the protocol, besides the indexer's own.
const MAX_WORKERS: usize = 6;

/// Serves the protocol's requests on its threads.
pub struct ThumbnailServer {
    shared: Arc<Shared>,
}

#[derive(Default)]
struct Shared {
    /// The requests waiting, the newest last.
    waiting: Mutex<Vec<Job>>,
    arrived: Condvar,
}

struct Job {
    target: Target,
    size: ThumbnailSize,
    responder: UriSchemeResponder,
}

/// What a request wants the thumbnail of.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Target {
    Item(i64),
    /// A file of the files folder, by its name there.
    File(String),
}

impl ThumbnailServer {
    /// Starts the threads: one fewer than the processor's cores, at least two and at most [`MAX_WORKERS`].
    pub fn start(library: Library) -> Self {
        let shared = Arc::new(Shared::default());
        let cores = thread::available_parallelism().map_or(2, |cores| cores.get());
        let workers = cores.saturating_sub(1).clamp(2, MAX_WORKERS);
        for index in 0..workers {
            let shared = Arc::clone(&shared);
            let library = library.clone();
            let started = thread::Builder::new()
                .name(format!("thumbnail-protocol-{index}"))
                .spawn(move || serve(&shared, &library));
            if let Err(error) = started {
                log::error!("a thread for the thumbnail protocol could not be started: {error}");
            }
        }
        ThumbnailServer { shared }
    }

    fn enqueue(&self, job: Job) {
        self.shared
            .waiting
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(job);
        self.shared.arrived.notify_one();
    }
}

/// The protocol's handler, called by the WebView for every request.
pub fn handle<R: Runtime>(context: UriSchemeContext<'_, R>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let Some(server) = context.app_handle().try_state::<ThumbnailServer>() else {
        // The library is not open yet.
        responder.respond(empty(StatusCode::SERVICE_UNAVAILABLE));
        return;
    };
    match parse(request.uri()) {
        Some((target, size)) => server.enqueue(Job {
            target,
            size,
            responder,
        }),
        None => responder.respond(empty(StatusCode::BAD_REQUEST)),
    }
}

fn serve(shared: &Shared, library: &Library) {
    loop {
        let job = {
            let mut waiting = shared.waiting.lock().unwrap_or_else(PoisonError::into_inner);
            loop {
                if let Some(job) = waiting.pop() {
                    break job;
                }
                waiting = shared.arrived.wait(waiting).unwrap_or_else(PoisonError::into_inner);
            }
        };
        let response = answer(library, &job.target, job.size);
        job.responder.respond(response);
    }
}

fn answer(library: &Library, target: &Target, size: ThumbnailSize) -> Response<Cow<'static, [u8]>> {
    let made = match target {
        Target::Item(id) => library.thumbnail(*id, size),
        Target::File(name) => library.file_thumbnail(name, size),
    };
    match made {
        Ok(Some(thumbnail)) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, thumbnail.mime_type)
            .header(header::CACHE_CONTROL, "max-age=31536000, immutable")
            .body(Cow::Owned(thumbnail.bytes))
            .unwrap_or_else(|_| empty(StatusCode::INTERNAL_SERVER_ERROR)),
        // No decoder reads the file: the UI shows its placeholder.
        Ok(None) => empty(StatusCode::NOT_FOUND),
        Err(error) if error.code() == ErrorCode::NotFound => empty(StatusCode::NOT_FOUND),
        Err(error) => {
            log::warn!("the thumbnail of {target:?} could not be made: {error}");
            empty(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

/// What and which size a request asks for: `/<id>` or `/file/<name>`, and `size=grid` (the default) or
/// `size=preview`.
fn parse(uri: &Uri) -> Option<(Target, ThumbnailSize)> {
    let path = uri.path().trim_start_matches('/');
    let target = match path.strip_prefix("file/") {
        Some(name) => Target::File(percent_decoded(name).filter(|name| !name.is_empty())?),
        None => Target::Item(path.trim_end_matches('/').parse::<i64>().ok()?),
    };
    let mut size = ThumbnailSize::Grid;
    for pair in uri.query().unwrap_or_default().split('&') {
        match pair.split_once('=') {
            Some(("size", "grid")) => size = ThumbnailSize::Grid,
            Some(("size", "preview")) => size = ThumbnailSize::Preview,
            Some(("size", _)) => return None,
            _ => {}
        }
    }
    Some((target, size))
}

/// `%20` and the like back into the bytes they stand for, read as UTF-8.
fn percent_decoded(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let hex = std::str::from_utf8(bytes.get(index + 1..index + 3)?).ok()?;
            decoded.push(u8::from_str_radix(hex, 16).ok()?);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(decoded).ok()
}

fn empty(status: StatusCode) -> Response<Cow<'static, [u8]>> {
    let mut response = Response::new(Cow::Borrowed(&[][..]));
    *response.status_mut() = status;
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parsed(uri: &str) -> Option<(Target, ThumbnailSize)> {
        parse(&uri.parse::<Uri>().expect("a valid URI"))
    }

    #[test]
    fn reads_the_item_and_the_size_on_every_platform() {
        assert_eq!(
            parsed("http://thumb.localhost/42?size=grid&v=1700000000"),
            Some((Target::Item(42), ThumbnailSize::Grid))
        );
        assert_eq!(
            parsed("thumb://localhost/42?size=preview&v=1"),
            Some((Target::Item(42), ThumbnailSize::Preview))
        );
        assert_eq!(
            parsed("http://thumb.localhost/7"),
            Some((Target::Item(7), ThumbnailSize::Grid))
        );
    }

    #[test]
    fn reads_a_file_by_its_name() {
        assert_eq!(
            parsed("http://thumb.localhost/file/Boarding%20pass.pdf?size=grid&v=17"),
            Some((Target::File("Boarding pass.pdf".into()), ThumbnailSize::Grid))
        );
        assert_eq!(
            parsed("thumb://localhost/file/Gr%C3%BC%C3%9Fe%20(2).docx"),
            Some((Target::File("Grüße (2).docx".into()), ThumbnailSize::Grid))
        );
        assert_eq!(parsed("http://thumb.localhost/file/"), None);
        assert_eq!(parsed("http://thumb.localhost/file/%zz.pdf"), None);
    }

    #[test]
    fn refuses_what_is_no_thumbnail() {
        assert_eq!(parsed("http://thumb.localhost/?size=grid"), None);
        assert_eq!(parsed("http://thumb.localhost/abc"), None);
        assert_eq!(parsed("http://thumb.localhost/42?size=huge"), None);
        assert_eq!(parsed("http://thumb.localhost/4/2"), None);
    }
}
