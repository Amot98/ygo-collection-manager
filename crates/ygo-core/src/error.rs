//! The one error type every command returns.
//!
//! The front translates [`ErrorCode`], not `message`: the code is the contract, the English
//! message is what goes into the log and what the UI falls back on for a code it does not know.

use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    Validation,
    NotFound,
    ConflictPrinting,
    StaleVersion,
    NothingToUndo,
    NothingToRedo,
    ImportRunning,
    ImportNotCancellable,
    CsvEmpty,
    CsvMissingColumns,
    CsvInvalidRows,
    CsvEncoding,
    PriceFileWrongKind,
    PriceFileUnreadable,
    SettingsFileInvalid,
    /// A file chosen to restore corrections that is not a ygo corrections file, or not one this
    /// version reads.
    CorrectionsFileInvalid,
    UpstreamUnavailable,
    UpstreamNotFound,
    FileIo,
    DatabaseTooNew,
    UpdateFailed,
    /// A photo that could not be opened as an image.
    PhotoUnreadable,
    /// This system has no OCR to read photos with.
    OcrUnavailable,
    /// The deck sheet Konami publishes is not the one this version knows how to fill.
    DeckSheetUnknown,
    Internal,
}

/// One problem with one input field, or with one line of an imported file.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FieldError {
    /// Path of the offending input, `cards[2].priceCents`, or a CSV column name.
    pub path: String,
    /// Machine-readable reason (`required`, `too_long`, `min`, `unknown_value`…).
    pub code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
    /// The offending value when showing it helps (`SHINY` for an unknown rarity), or the id of
    /// the row a `CONFLICT_PRINTING` collides with.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
}

impl FieldError {
    pub fn new(path: impl Into<String>, code: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            code: code.into(),
            line: None,
            value: None,
        }
    }

    pub fn at_line(mut self, line: u32) -> Self {
        self.line = Some(line);
        self
    }

    pub fn with_value(mut self, value: impl Into<String>) -> Self {
        self.value = Some(value.into());
        self
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Type, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[error("{code:?}: {message}")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<FieldError>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            fields: Vec::new(),
        }
    }

    pub fn with_fields(mut self, fields: Vec<FieldError>) -> Self {
        self.fields = fields;
        self
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Validation, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::Internal, message)
    }
}

pub type AppResult<T> = Result<T, AppError>;

/// Anything SQLite reports that a service did not turn into a specific error is a bug or a broken
/// file, never the user's input: it is logged with its detail and surfaces as `INTERNAL`.
impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        tracing::error!(%error, "database error");
        Self::internal("Unexpected database error; the application log has the details")
    }
}

impl From<r2d2::Error> for AppError {
    fn from(error: r2d2::Error) -> Self {
        tracing::error!(%error, "database pool error");
        Self::internal("The database is not available; the application log has the details")
    }
}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        tracing::error!(%error, "file error");
        Self::new(ErrorCode::FileIo, format!("File error: {error}"))
    }
}

impl From<serde_json::Error> for AppError {
    fn from(error: serde_json::Error) -> Self {
        tracing::error!(%error, "json error");
        Self::internal("Unexpected data format; the application log has the details")
    }
}
