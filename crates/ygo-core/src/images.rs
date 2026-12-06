//! Card artwork, cached in `~/.ygo/images/{passcode}.jpg`.
//!
//! A download is written beside its target under a unique name and then renamed, so a file that
//! exists is always a whole one. A card shown before any import fetched its artwork is fetched on
//! demand, with a few downloads at a time at most.

use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};

use crate::catalogue::upstream::Http;

/// On-demand downloads in flight at once (the import has its own pool).
const ON_DEMAND_CONCURRENCY: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fetched {
    Downloaded,
    Cached,
}

pub fn path(dir: &Path, passcode: u32) -> PathBuf {
    dir.join(format!("{passcode}.jpg"))
}

/// Downloads a card's artwork unless it is already cached (or `force`).
pub fn fetch(http: &Http, dir: &Path, passcode: u32, force: bool) -> Result<Fetched, String> {
    let target = path(dir, passcode);
    if !force && target.is_file() {
        return Ok(Fetched::Cached);
    }
    let bytes = http.image(passcode)?;
    if bytes.is_empty() {
        return Err(format!("Artwork of {passcode} is empty"));
    }
    let scratch = dir.join(format!("{passcode}-{}.tmp", uuid::Uuid::new_v4()));
    let written =
        std::fs::write(&scratch, &bytes).and_then(|()| std::fs::rename(&scratch, &target));
    if let Err(error) = written {
        let _ = std::fs::remove_file(&scratch);
        return Err(format!("Artwork of {passcode} could not be saved: {error}"));
    }
    Ok(Fetched::Downloaded)
}

/// Serves artwork to the window: from the cache, or fetched now. `None` when upstream has none.
pub struct OnDemand {
    in_flight: Mutex<usize>,
    freed: Condvar,
}

impl Default for OnDemand {
    fn default() -> Self {
        Self {
            in_flight: Mutex::new(0),
            freed: Condvar::new(),
        }
    }
}

impl OnDemand {
    pub fn get(&self, http: &Http, dir: &Path, passcode: u32) -> Option<Vec<u8>> {
        let target = path(dir, passcode);
        if let Ok(bytes) = std::fs::read(&target) {
            return Some(bytes);
        }
        {
            let mut in_flight = self.in_flight.lock().unwrap_or_else(|p| p.into_inner());
            while *in_flight >= ON_DEMAND_CONCURRENCY {
                in_flight = self
                    .freed
                    .wait(in_flight)
                    .unwrap_or_else(|p| p.into_inner());
            }
            *in_flight += 1;
        }
        let outcome = fetch(http, dir, passcode, false);
        *self.in_flight.lock().unwrap_or_else(|p| p.into_inner()) -= 1;
        self.freed.notify_one();
        match outcome {
            Ok(_) => std::fs::read(&target).ok(),
            Err(error) => {
                tracing::debug!(%error, passcode, "no artwork");
                None
            }
        }
    }
}
