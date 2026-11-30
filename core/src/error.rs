use std::fmt;

/// The core's errors. The UI words them by their code; the message is for the log.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("not found: {0}")]
    NotFound(String),
    #[error("invalid: {0}")]
    Invalid(String),
    /// A name is taken: a file or a folder of that name is there already.
    #[error("exists: {0}")]
    Exists(String),
    #[error("database: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("could not decode: {0}")]
    Decode(String),
    #[error("{0}")]
    Other(String),
}

impl Error {
    /// The code the UI words the error by: `notFound`, `invalid`, `exists`, `database`, `io`, `decode` or `other`.
    pub fn code(&self) -> ErrorCode {
        match self {
            Error::NotFound(_) => ErrorCode::NotFound,
            Error::Invalid(_) => ErrorCode::Invalid,
            Error::Exists(_) => ErrorCode::Exists,
            Error::Database(_) => ErrorCode::Database,
            Error::Io(_) => ErrorCode::Io,
            Error::Decode(_) => ErrorCode::Decode,
            Error::Other(_) => ErrorCode::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    NotFound,
    Invalid,
    Exists,
    Database,
    Io,
    Decode,
    Other,
}

impl fmt::Display for ErrorCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let text = match self {
            ErrorCode::NotFound => "notFound",
            ErrorCode::Invalid => "invalid",
            ErrorCode::Exists => "exists",
            ErrorCode::Database => "database",
            ErrorCode::Io => "io",
            ErrorCode::Decode => "decode",
            ErrorCode::Other => "other",
        };
        f.write_str(text)
    }
}

pub type Result<T> = std::result::Result<T, Error>;
