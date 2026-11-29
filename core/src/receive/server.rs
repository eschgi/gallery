//! The HTTP server a phone's browser talks to, on hyper: the phone's page, `/api/info`, `/api/session` for the
//! password, and the tus protocol under `/tus/`. In front of it, as Share's guard is in front of tusd: the request must
//! be meant for this PC (its `Host` is the address it came in on, which keeps out a web page whose name merely leads
//! here), a change must come from the page itself (`Origin`), a phone sends under its session and, with a password,
//! only once it gave it, and a phone sends at most a few pieces at once.

use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use http::{HeaderMap, HeaderValue, Method, Request, Response, StatusCode, header};
use http_body::Body;
use http_body_util::{BodyExt, Full, Limited};
use hyper::body::Incoming;
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::json;
use tokio::net::TcpListener;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, watch};

use super::sessions::{Attempt, Session, device_of};
use super::tus::{self, BASE_PATH, Caller, Rejection, TusResponse};
use super::{CHUNK_SIZE, Context};

const COOKIE: &str = "gallery_session";
/// Pieces a phone sends at once, and all phones together; more wait, then hear *503* and try again.
const PER_PHONE: usize = 4;
const IN_ALL: usize = 16;
const SLOT_WAIT: Duration = Duration::from_secs(15);

/// The phone's page may load only what it brings itself.
const PAGE_POLICY: &str = "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; \
                           style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; \
                           frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/// How many pieces are being received, per phone and in all.
pub(crate) struct Slots {
    all: Arc<Semaphore>,
    phones: std::sync::Mutex<std::collections::HashMap<String, Arc<Semaphore>>>,
}

impl Default for Slots {
    fn default() -> Self {
        Slots {
            all: Arc::new(Semaphore::new(IN_ALL)),
            phones: std::sync::Mutex::new(std::collections::HashMap::new()),
        }
    }
}

impl Slots {
    async fn acquire(&self, session: &str) -> Option<(OwnedSemaphorePermit, OwnedSemaphorePermit)> {
        let phone = {
            let mut phones = self.phones.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            phones.retain(|_, slots| slots.available_permits() < PER_PHONE);
            Arc::clone(
                phones
                    .entry(session.to_string())
                    .or_insert_with(|| Arc::new(Semaphore::new(PER_PHONE))),
            )
        };
        tokio::time::timeout(SLOT_WAIT, async {
            let phone = phone.acquire_owned().await.ok()?;
            let all = Arc::clone(&self.all).acquire_owned().await.ok()?;
            Some((phone, all))
        })
        .await
        .ok()
        .flatten()
    }
}

/// Answers on `listener` until `shutdown` turns true.
pub(crate) async fn serve(listener: TcpListener, context: Arc<Context>, mut shutdown: watch::Receiver<bool>) {
    let mut connections = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            accepted = listener.accept() => match accepted {
                Ok((stream, peer)) => {
                    let local = stream.local_addr().ok();
                    let context = Arc::clone(&context);
                    connections.spawn(async move {
                        let service = service_fn(move |request| {
                            let context = Arc::clone(&context);
                            async move { Ok::<_, Infallible>(handle(&context, request, peer, local).await) }
                        });
                        let connection = http1::Builder::new()
                            .timer(TokioTimer::new())
                            .header_read_timeout(Duration::from_secs(30))
                            .serve_connection(TokioIo::new(stream), service);
                        if let Err(error) = connection.await {
                            log::debug!("a phone's connection ended: {error}");
                        }
                    });
                }
                Err(error) => {
                    log::warn!("a phone's connection could not be accepted: {error}");
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
            },
            _ = shutdown.changed() => break,
        }
        while connections.try_join_next().is_some() {}
    }
    connections.abort_all();
}

async fn handle(
    context: &Context,
    request: Request<Incoming>,
    peer: SocketAddr,
    local: Option<SocketAddr>,
) -> Response<Full<Bytes>> {
    let api = !is_page(request.uri().path());
    let mut response = route(context, request, peer, local).await;
    let headers = response.headers_mut();
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    headers.insert("x-frame-options", HeaderValue::from_static("DENY"));
    if api {
        headers
            .entry(header::CACHE_CONTROL)
            .or_insert(HeaderValue::from_static("no-store"));
    }
    response
}

fn is_page(path: &str) -> bool {
    path == "/" || path == "/index.html" || path.starts_with("/assets/") || path == "/favicon.svg"
}

async fn route(
    context: &Context,
    mut request: Request<Incoming>,
    peer: SocketAddr,
    local: Option<SocketAddr>,
) -> Response<Full<Bytes>> {
    if !super::is_local_peer(peer.ip()) {
        return error(
            StatusCode::FORBIDDEN,
            "not_local",
            "Gallery takes files from its own network only.",
        );
    }
    if !host_allowed(
        request.headers(),
        local,
        context.shared.port,
        &context.shared.computer_name,
    ) {
        return error(
            StatusCode::MISDIRECTED_REQUEST,
            "wrong_host",
            "This request is not meant for this PC.",
        );
    }
    let method = request.method().clone();
    let changes = !matches!(method, Method::GET | Method::HEAD | Method::OPTIONS);
    if changes && !origin_allowed(request.headers()) {
        return error(
            StatusCode::FORBIDDEN,
            "wrong_origin",
            "Only Gallery's own page sends here.",
        );
    }
    // tus clients may send a POST that says it is a PATCH or a DELETE; Gallery takes each method as itself.
    request.headers_mut().remove("x-http-method-override");
    request.headers_mut().remove("x-http-method");

    let path = request.uri().path().to_string();
    match (&method, path.as_str()) {
        (&Method::GET | &Method::HEAD, "/" | "/index.html") => {
            let (session, cookie) = ensure_session(context, request.headers());
            let mut response = page(context, "index.html", false);
            if session.is_some() {
                set_cookie(&mut response, cookie);
            }
            response
        }
        (&Method::GET | &Method::HEAD, asset) if asset.starts_with("/assets/") || asset == "/favicon.svg" => {
            page(context, &asset[1..], true)
        }
        (&Method::GET, "/api/info") => {
            let (session, cookie) = ensure_session(context, request.headers());
            let Some(session) = session else {
                return error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal",
                    "No session could be made.",
                );
            };
            let sessions = &context.shared.persisted.sessions;
            let body = json!({
                "computer": context.shared.computer_name,
                "folder": folder_in_words(&context.shared.places.library.folder),
                "filesFolder": folder_in_words(&context.shared.places.files.folder),
                "held": crate::files::HELD_EXTENSIONS,
                "password": sessions.has_password(),
                "allowed": sessions.allowed(&session),
                "chunkSize": CHUNK_SIZE,
                "version": env!("CARGO_PKG_VERSION"),
            });
            let mut response = json_response(StatusCode::OK, &body);
            set_cookie(&mut response, cookie);
            response
        }
        (&Method::POST, "/api/session") => give_password(context, request, peer.ip()).await,
        (_, tus_path) if tus_path == "/tus" || tus_path.starts_with(BASE_PATH) => {
            tus_request(context, request, tus_path).await
        }
        _ => error(StatusCode::NOT_FOUND, "not_found", "Nothing here."),
    }
}

async fn tus_request(context: &Context, request: Request<Incoming>, path: &str) -> TusResponse {
    let method = request.method().clone();
    if method == Method::OPTIONS {
        return context.tus.options();
    }
    let session = match session_of(context, request.headers()) {
        Some(session) => session,
        None => return error(StatusCode::UNAUTHORIZED, "no_session", "Open Gallery's page first."),
    };
    if !context.shared.persisted.sessions.allowed(&session) {
        return error(
            StatusCode::UNAUTHORIZED,
            "password_required",
            "Give the password first.",
        );
    }
    let caller = Caller {
        session: session.id.clone(),
        device: session.device,
    };
    let id = path.strip_prefix(BASE_PATH).unwrap_or_default().trim_end_matches('/');
    let headers = request.headers().clone();
    match (method, id.is_empty()) {
        (Method::POST, true) => {
            let empty = request.body().is_end_stream();
            context.tus.create(&headers, &caller, empty).await
        }
        (Method::HEAD, false) => context.tus.head(id, &headers, &caller).await,
        (Method::PATCH, false) => {
            let Some(_slots) = context.shared.slots.acquire(&caller.session).await else {
                let mut response = error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "busy",
                    "Gallery is busy with other files; this one goes on shortly.",
                );
                response
                    .headers_mut()
                    .insert(header::RETRY_AFTER, HeaderValue::from_static("5"));
                return response;
            };
            context.tus.patch(id, &headers, request.into_body(), &caller).await
        }
        (Method::DELETE, false) => context.tus.delete(id, &headers, &caller).await,
        _ => {
            let mut response = error(
                StatusCode::METHOD_NOT_ALLOWED,
                "method_not_allowed",
                "Not a tus request.",
            );
            response.headers_mut().insert(
                header::ALLOW,
                HeaderValue::from_static("POST, HEAD, PATCH, DELETE, OPTIONS"),
            );
            response
        }
    }
}

/// `POST /api/session` with `{"password": "…"}`.
async fn give_password(context: &Context, request: Request<Incoming>, from: IpAddr) -> TusResponse {
    let Some(token) = token_of(request.headers()) else {
        return error(StatusCode::UNAUTHORIZED, "no_session", "Open Gallery's page first.");
    };
    if context.shared.persisted.sessions.get(&token).is_none() {
        return error(StatusCode::UNAUTHORIZED, "no_session", "Open Gallery's page first.");
    }
    let Ok(body) = Limited::new(request.into_body(), 4096).collect().await else {
        return error(StatusCode::BAD_REQUEST, "bad_request", "The password did not arrive.");
    };
    let password = serde_json::from_slice::<serde_json::Value>(&body.to_bytes())
        .ok()
        .and_then(|value| {
            value
                .get("password")
                .and_then(|password| password.as_str())
                .map(str::to_string)
        });
    let Some(password) = password else {
        return error(StatusCode::BAD_REQUEST, "bad_request", "Send {\"password\": …}.");
    };
    let persisted = Arc::clone(&context.shared.persisted);
    // Checking a password takes a moment on purpose: not on the threads that answer the phones.
    let attempt = tokio::task::spawn_blocking(move || persisted.sessions.try_password(&token, &password, from))
        .await
        .unwrap_or(Attempt::Wrong);
    match attempt {
        Attempt::Accepted => {
            context.shared.changed();
            let mut response = Response::new(Full::new(Bytes::new()));
            *response.status_mut() = StatusCode::NO_CONTENT;
            response
        }
        Attempt::Wrong => error(StatusCode::UNAUTHORIZED, "wrong_password", "That is not the password."),
        Attempt::Wait(wait) => {
            let mut response = error(
                StatusCode::TOO_MANY_REQUESTS,
                "too_many_attempts",
                "Too many wrong passwords: wait a little.",
            );
            if let Ok(value) = HeaderValue::from_str(&wait.as_secs().max(1).to_string()) {
                response.headers_mut().insert(header::RETRY_AFTER, value);
            }
            response
        }
    }
}

/// The upload folder as the phone's page names it: its parent and itself, `Pictures › From phone`; not the whole path,
/// which would tell the phone the user's name.
fn folder_in_words(folder: &std::path::Path) -> String {
    let names: Vec<String> = folder
        .components()
        .rev()
        .filter_map(|component| match component {
            std::path::Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
            _ => None,
        })
        .take(2)
        .collect();
    names.into_iter().rev().collect::<Vec<_>>().join(" › ")
}

/// Whether the request names this PC: the address it came in on, `localhost`, or the PC's name, at the port.
fn host_allowed(headers: &HeaderMap, local: Option<SocketAddr>, port: u16, computer_name: &str) -> bool {
    let Some(host) = headers.get(header::HOST).and_then(|value| value.to_str().ok()) else {
        return false;
    };
    let Some((name, host_port)) = split_host(host) else {
        return false;
    };
    if host_port != Some(port) {
        return false;
    }
    let name = name.to_lowercase();
    if let Ok(address) = name.parse::<IpAddr>() {
        return local.is_some_and(|local| local.ip() == address) || address.is_loopback();
    }
    let computer = computer_name.to_lowercase();
    name == "localhost" || (!computer.is_empty() && (name == computer || name == format!("{computer}.local")))
}

/// A `Host` header's name and port: `172.20.10.4:27330`, `[::1]:27330`, or a name alone for port 80.
fn split_host(host: &str) -> Option<(&str, Option<u16>)> {
    if let Some(rest) = host.strip_prefix('[') {
        let (address, after) = rest.split_once(']')?;
        let port = match after.strip_prefix(':') {
            Some(port) => port.parse().ok(),
            None if after.is_empty() => Some(80),
            None => return None,
        };
        return Some((address, port));
    }
    Some(match host.rsplit_once(':') {
        Some((name, port)) => (name, port.parse().ok()),
        None => (host, Some(80)),
    })
}

/// A request that changes something comes from the page itself, or from no page at all (a test, a tool).
fn origin_allowed(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN).and_then(|value| value.to_str().ok()) else {
        return true;
    };
    let Some(host) = headers.get(header::HOST).and_then(|value| value.to_str().ok()) else {
        return false;
    };
    origin.eq_ignore_ascii_case(&format!("http://{host}"))
}

fn token_of(headers: &HeaderMap) -> Option<String> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|cookies| cookies.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(name, _)| *name == COOKIE)
        .map(|(_, token)| token.to_string())
        .filter(|token| tus::valid_id(token))
}

fn session_of(context: &Context, headers: &HeaderMap) -> Option<Session> {
    context.shared.persisted.sessions.get(&token_of(headers)?)
}

/// The phone's session, made now when it has none; with the cookie to set when it is new.
fn ensure_session(context: &Context, headers: &HeaderMap) -> (Option<Session>, Option<String>) {
    if let Some(session) = session_of(context, headers) {
        return (Some(session), None);
    }
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    match context.shared.persisted.sessions.create(device_of(user_agent)) {
        Ok((token, session)) => {
            context.shared.changed();
            (Some(session), Some(token))
        }
        Err(error) => {
            log::warn!("a phone's session could not be made: {error}");
            (None, None)
        }
    }
}

fn set_cookie(response: &mut TusResponse, token: Option<String>) {
    let Some(token) = token else {
        return;
    };
    let cookie = format!("{COOKIE}={token}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict");
    if let Ok(value) = HeaderValue::from_str(&cookie) {
        response.headers_mut().insert(header::SET_COOKIE, value);
    }
}

fn page(context: &Context, path: &str, immutable: bool) -> TusResponse {
    let Some(asset) = (context.shared.page)(path) else {
        return error(StatusCode::NOT_FOUND, "not_found", "Nothing here.");
    };
    let mut response = Response::new(Full::new(Bytes::from(asset.bytes)));
    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(&asset.mime_type) {
        headers.insert(header::CONTENT_TYPE, value);
    }
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(if immutable {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        }),
    );
    if asset.mime_type.starts_with("text/html") {
        headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(PAGE_POLICY));
    }
    response
}

fn json_response(status: StatusCode, body: &serde_json::Value) -> TusResponse {
    let mut response = Response::new(Full::new(Bytes::from(body.to_string())));
    *response.status_mut() = status;
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
    response
}

fn error(status: StatusCode, code: &'static str, message: &str) -> TusResponse {
    tus::rejected(Rejection::new(status, code, message))
}

#[cfg(test)]
mod tests {
    use std::net::Ipv4Addr;

    use super::*;

    fn with_host(host: &str) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_str(host).unwrap());
        headers
    }

    #[test]
    fn a_request_must_name_this_pc() {
        let local = Some(SocketAddr::from((Ipv4Addr::new(172, 20, 10, 4), 27330)));
        assert!(host_allowed(&with_host("172.20.10.4:27330"), local, 27330, "ANNA-PC"));
        assert!(host_allowed(&with_host("anna-pc:27330"), local, 27330, "ANNA-PC"));
        assert!(host_allowed(&with_host("ANNA-PC.local:27330"), local, 27330, "ANNA-PC"));
        assert!(host_allowed(&with_host("localhost:27330"), local, 27330, "ANNA-PC"));
        assert!(host_allowed(&with_host("127.0.0.1:27330"), local, 27330, "ANNA-PC"));
        // A name that only leads here (DNS rebinding), another address, another port, no host.
        assert!(!host_allowed(&with_host("evil.example:27330"), local, 27330, "ANNA-PC"));
        assert!(!host_allowed(&with_host("192.168.1.23:27330"), local, 27330, "ANNA-PC"));
        assert!(!host_allowed(&with_host("172.20.10.4:8080"), local, 27330, "ANNA-PC"));
        assert!(!host_allowed(&with_host("172.20.10.4"), local, 27330, "ANNA-PC"));
        assert!(!host_allowed(&HeaderMap::new(), local, 27330, "ANNA-PC"));
        assert!(host_allowed(&with_host("[::1]:27330"), local, 27330, "ANNA-PC"));
        assert!(!host_allowed(&with_host("[::1]"), local, 27330, "ANNA-PC"));
        assert_eq!(split_host("[fe80::1]x"), None);
    }

    #[test]
    fn names_the_folder_by_its_last_two_parts() {
        let folder = std::path::Path::new("/home/anna/Pictures/From phone");
        assert_eq!(folder_in_words(folder), "Pictures › From phone");
        assert_eq!(folder_in_words(std::path::Path::new("/photos")), "photos");
    }

    #[test]
    fn a_change_comes_from_the_page_itself() {
        let mut headers = with_host("172.20.10.4:27330");
        assert!(origin_allowed(&headers));
        headers.insert(header::ORIGIN, HeaderValue::from_static("http://172.20.10.4:27330"));
        assert!(origin_allowed(&headers));
        headers.insert(header::ORIGIN, HeaderValue::from_static("https://evil.example"));
        assert!(!origin_allowed(&headers));
    }

    #[test]
    fn reads_the_session_cookie() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            HeaderValue::from_static("other=1; gallery_session=0123456789abcdef0123456789abcdef"),
        );
        assert_eq!(token_of(&headers).as_deref(), Some("0123456789abcdef0123456789abcdef"));
        headers.insert(header::COOKIE, HeaderValue::from_static("gallery_session=../etc"));
        assert_eq!(token_of(&headers), None);
    }
}
