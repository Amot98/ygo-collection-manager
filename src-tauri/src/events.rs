//! Events the core pushes to the window.

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri_specta::Event;
use ygo_core::imports::job::ImportJob;

/// An import's full state, whenever it changes (stage, status, and at most four times a second
/// while a stage runs).
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct ImportJobUpdated(pub ImportJob);

/// What waits in « Photos à valider » changed: a photo appeared or was read.
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct ScanInboxUpdated;

/// Bytes of the new version downloaded so far (`total` when the server says).
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u32,
    pub total: Option<u32>,
}
