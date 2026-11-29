//! What a command rejects with: `{ code, message }` (`CommandError` in `ui/src/api/types.ts`). The UI words it by its
//! code; the message is for the log, where every failure is written too.

use std::fmt::Display;

use gallery_core::ErrorCode;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct CommandError {
    code: ErrorCode,
    message: String,
}

impl CommandError {
    pub fn new(code: ErrorCode, message: impl Display) -> Self {
        let message = message.to_string();
        log::warn!("a command failed ({code}): {message}");
        CommandError { code, message }
    }

    pub fn other(message: impl Display) -> Self {
        CommandError::new(ErrorCode::Other, message)
    }
}

impl From<gallery_core::Error> for CommandError {
    fn from(error: gallery_core::Error) -> Self {
        CommandError::new(error.code(), error)
    }
}

impl From<std::io::Error> for CommandError {
    fn from(error: std::io::Error) -> Self {
        let code = match error.kind() {
            std::io::ErrorKind::NotFound => ErrorCode::NotFound,
            _ => ErrorCode::Io,
        };
        CommandError::new(code, error)
    }
}

impl From<tauri_plugin_opener::Error> for CommandError {
    fn from(error: tauri_plugin_opener::Error) -> Self {
        match error {
            tauri_plugin_opener::Error::Io(error) => error.into(),
            error => CommandError::other(error),
        }
    }
}
