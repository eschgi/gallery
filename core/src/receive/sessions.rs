//! Who may send: each phone's browser keeps a session (a random token in a cookie), and its uploads are its own. With
//! a password set, a session sends once its phone gave that password; a new password asks every phone again. Too many
//! wrong passwords from one address make it wait.

use std::collections::HashMap;
use std::io;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::password::PasswordHash;
use crate::model::DeviceKind;
use crate::time;

/// A session nobody used for this long is forgotten.
const FORGET_AFTER_MS: i64 = 180 * 24 * 3600 * 1000;
/// Wrong passwords an address may give before it waits.
const ATTEMPTS: u32 = 5;
const ATTEMPT_PAUSE: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Session {
    /// A short name for the session that is not its secret, for the page *From phone*.
    pub id: String,
    pub device: DeviceKind,
    pub created_ms: i64,
    pub seen_ms: i64,
    /// The password version the phone gave; 0 for none.
    pub password_version: u32,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stored {
    sessions: HashMap<String, Session>,
    password: Option<PasswordHash>,
}

/// How a password attempt went.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Attempt {
    Accepted,
    Wrong,
    /// Too many wrong ones: try again after this long.
    Wait(Duration),
}

/// The sessions and the password, kept in `sessions.json`.
pub(crate) struct Sessions {
    path: PathBuf,
    stored: Mutex<Stored>,
    attempts: Mutex<HashMap<IpAddr, (u32, Instant)>>,
}

impl Sessions {
    pub(crate) fn open(dir: &Path) -> io::Result<Sessions> {
        std::fs::create_dir_all(dir)?;
        let path = dir.join("sessions.json");
        let mut stored: Stored = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|error| {
                log::warn!("the phones' sessions cannot be read, they start anew: {error}");
                Stored::default()
            }),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Stored::default(),
            Err(error) => return Err(error),
        };
        let now = time::now_ms();
        stored
            .sessions
            .retain(|_, session| now.saturating_sub(session.seen_ms) < FORGET_AFTER_MS);
        Ok(Sessions {
            path,
            stored: Mutex::new(stored),
            attempts: Mutex::new(HashMap::new()),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Stored> {
        self.stored.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn save(&self, stored: &Stored) {
        let result = serde_json::to_vec_pretty(stored)
            .map_err(io::Error::other)
            .and_then(|json| write_atomically(&self.path, &json));
        if let Err(error) = result {
            log::warn!("the phones' sessions could not be saved: {error}");
        }
    }

    /// The session of a token, seen now.
    pub(crate) fn get(&self, token: &str) -> Option<Session> {
        let mut stored = self.lock();
        let session = stored.sessions.get_mut(token)?;
        session.seen_ms = time::now_ms();
        Some(session.clone())
    }

    /// A new session, and its token for the cookie.
    pub(crate) fn create(&self, device: DeviceKind) -> io::Result<(String, Session)> {
        let token = super::tus::random_id()?;
        let id = super::tus::random_id()?[..16].to_string();
        let now = time::now_ms();
        let session = Session {
            id,
            device,
            created_ms: now,
            seen_ms: now,
            password_version: 0,
        };
        let mut stored = self.lock();
        stored.sessions.insert(token.clone(), session.clone());
        self.save(&stored);
        Ok((token, session))
    }

    /// Whether a session may send: always without a password, with one once its phone gave it.
    pub(crate) fn allowed(&self, session: &Session) -> bool {
        match &self.lock().password {
            None => true,
            Some(password) => session.password_version == password.version,
        }
    }

    pub(crate) fn has_password(&self) -> bool {
        self.lock().password.is_some()
    }

    /// Sets a new password, or none. Every phone gives a new one before it sends again.
    pub(crate) fn set_password(&self, password: Option<&str>, iterations: u32) -> io::Result<()> {
        let mut stored = self.lock();
        let version = stored.password.as_ref().map_or(0, |current| current.version) + 1;
        stored.password = match password {
            Some(password) => Some(PasswordHash::new(password, iterations, version)?),
            None => None,
        };
        self.save(&stored);
        Ok(())
    }

    /// A phone gives the password for its session.
    pub(crate) fn try_password(&self, token: &str, password: &str, from: IpAddr) -> Attempt {
        {
            let mut attempts = self.attempts.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            attempts.retain(|_, (_, since)| since.elapsed() < ATTEMPT_PAUSE);
            if let Some((count, since)) = attempts.get(&from)
                && *count >= ATTEMPTS
            {
                return Attempt::Wait(ATTEMPT_PAUSE.saturating_sub(since.elapsed()));
            }
        }
        // The hash is read outside the lock: checking it takes a moment, on purpose.
        let Some(hash) = self.lock().password.clone() else {
            return Attempt::Accepted;
        };
        if hash.verify(password) {
            let mut stored = self.lock();
            if let Some(session) = stored.sessions.get_mut(token) {
                session.password_version = hash.version;
            }
            self.save(&stored);
            Attempt::Accepted
        } else {
            let mut attempts = self.attempts.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let entry = attempts.entry(from).or_insert((0, Instant::now()));
            entry.0 += 1;
            entry.1 = Instant::now();
            Attempt::Wrong
        }
    }
}

/// Writes a file through a temporary one and a rename, so that a crash leaves the old content or the new.
pub(crate) fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    use std::io::Write;
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".tmp");
    let temporary = PathBuf::from(temporary);
    let mut file = std::fs::File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    std::fs::rename(&temporary, path)
}

/// The kind of phone a browser runs on, by its `User-Agent`. An iPad asking for desktop pages says it is a Mac.
pub(crate) fn device_of(user_agent: &str) -> DeviceKind {
    if user_agent.contains("iPhone") || user_agent.contains("iPod") {
        DeviceKind::IPhone
    } else if user_agent.contains("iPad") {
        DeviceKind::IPad
    } else if user_agent.contains("Android") {
        DeviceKind::Android
    } else {
        DeviceKind::Other
    }
}

#[cfg(test)]
mod tests {
    use std::net::Ipv4Addr;

    use super::*;

    const ITERATIONS: u32 = 1000;

    #[test]
    fn a_session_sends_without_a_password_and_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::open(dir.path()).unwrap();
        let (token, session) = sessions.create(DeviceKind::IPhone).unwrap();
        assert_eq!(token.len(), 32);
        assert_eq!(session.id.len(), 16);
        assert!(sessions.allowed(&session));
        assert!(sessions.get("unknown").is_none());

        let again = Sessions::open(dir.path()).unwrap();
        assert_eq!(again.get(&token).unwrap().id, session.id);
    }

    #[test]
    fn with_a_password_a_phone_gives_it_once_and_again_after_a_new_one() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::open(dir.path()).unwrap();
        let (token, _) = sessions.create(DeviceKind::Android).unwrap();
        let phone = IpAddr::V4(Ipv4Addr::new(172, 20, 10, 2));
        sessions.set_password(Some("girasole-27"), ITERATIONS).unwrap();
        assert!(sessions.has_password());
        assert!(!sessions.allowed(&sessions.get(&token).unwrap()));
        assert_eq!(sessions.try_password(&token, "girasole", phone), Attempt::Wrong);
        assert_eq!(sessions.try_password(&token, "girasole-27", phone), Attempt::Accepted);
        assert!(sessions.allowed(&sessions.get(&token).unwrap()));

        // Kept across a restart; a new password asks again.
        let again = Sessions::open(dir.path()).unwrap();
        assert!(again.allowed(&again.get(&token).unwrap()));
        again.set_password(Some("sunflower"), ITERATIONS).unwrap();
        assert!(!again.allowed(&again.get(&token).unwrap()));
        again.set_password(None, ITERATIONS).unwrap();
        assert!(again.allowed(&again.get(&token).unwrap()));
    }

    #[test]
    fn too_many_wrong_passwords_make_an_address_wait() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = Sessions::open(dir.path()).unwrap();
        let (token, _) = sessions.create(DeviceKind::Other).unwrap();
        sessions.set_password(Some("secret"), ITERATIONS).unwrap();
        let guesser = IpAddr::V4(Ipv4Addr::new(192, 168, 1, 40));
        for _ in 0..ATTEMPTS {
            assert_eq!(sessions.try_password(&token, "guess", guesser), Attempt::Wrong);
        }
        assert!(matches!(
            sessions.try_password(&token, "secret", guesser),
            Attempt::Wait(_)
        ));
        let other = IpAddr::V4(Ipv4Addr::new(192, 168, 1, 41));
        assert_eq!(sessions.try_password(&token, "secret", other), Attempt::Accepted);
    }

    #[test]
    fn tells_the_phone_by_its_browser() {
        let iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1";
        let android = "Mozilla/5.0 (Linux; Android 15; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";
        let ipad = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15";
        assert_eq!(device_of(iphone), DeviceKind::IPhone);
        assert_eq!(device_of(android), DeviceKind::Android);
        assert_eq!(device_of(ipad), DeviceKind::IPad);
        assert_eq!(device_of("curl/8.0"), DeviceKind::Other);
    }
}
