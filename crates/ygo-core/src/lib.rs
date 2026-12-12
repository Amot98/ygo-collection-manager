//! `ygo-core`: everything the application knows, with no dependency on a window.
//!
//! The Tauri crate is a thin layer of commands over [`Core`]. Keeping the window out of this crate
//! is what lets its rules be exercised in plain `cargo test`, and a future command-line tool reuse
//! them unchanged.

pub mod backup;
pub mod collection;
pub mod corrections_file;
pub mod database;
pub mod decks;
pub mod error;
pub mod history;
pub mod home;
pub mod images;
pub mod imports;
pub mod prices;
pub mod recognize;
pub mod scan;
pub mod search_reading;
mod search_syntax;
pub mod settings;
pub mod settings_file;
pub mod storage;
#[cfg(test)]
mod test_server;
pub mod text;
pub mod themes;
pub mod vocabulary;
pub mod wants;

use std::sync::{Arc, OnceLock, RwLock};

use serde::Serialize;
use specta::Type;

use database::upstream::{Http, Upstream};
pub use error::{AppError, AppResult, ErrorCode};
pub use home::Home;
use imports::job::{ImportLock, JobSink, JobStore};
use storage::Db;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub struct Core {
    home: Home,
    db: Arc<Db>,
    first_launch: bool,
    upstream: Upstream,
    pub(crate) imports: Imports,
    artwork: images::OnDemand,
    /// Created on first use, on a thread that is not async: reqwest's blocking client must never
    /// be built or dropped inside an async runtime.
    http: OnceLock<Result<Arc<Http>, String>>,
}

/// Import bookkeeping: the last jobs, one lock per kind, and where progress is published.
#[derive(Default)]
pub(crate) struct Imports {
    pub jobs: JobStore,
    pub database: Arc<ImportLock>,
    pub prices: Arc<ImportLock>,
    pub sink: RwLock<Option<JobSink>>,
}

impl Imports {
    pub fn sink(&self) -> Option<JobSink> {
        self.sink.read().unwrap_or_else(|p| p.into_inner()).clone()
    }
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub data_dir: String,
    /// The database file was created by this start.
    pub first_launch: bool,
    pub integrity_ok: bool,
}

impl Core {
    pub fn open(home: Home) -> AppResult<Self> {
        Self::open_with(home, Upstream::default())
    }

    /// Like [`Core::open`], reading the Database from `upstream` (tests point it at a local
    /// server).
    pub fn open_with(home: Home, upstream: Upstream) -> AppResult<Self> {
        let database = home.database_file();
        let first_launch = !database.exists();
        let db = Db::open(&database)?;
        ensure_collection(&db)?;
        tracing::info!(home = %home.root().display(), first_launch, "core opened");
        Ok(Self {
            home,
            db: Arc::new(db),
            first_launch,
            upstream,
            imports: Imports::default(),
            artwork: images::OnDemand::default(),
            http: OnceLock::new(),
        })
    }

    pub(crate) fn db_handle(&self) -> Arc<Db> {
        Arc::clone(&self.db)
    }

    pub fn upstream(&self) -> &Upstream {
        &self.upstream
    }

    /// Where import progress goes (the desktop shell emits it as an event).
    pub fn set_job_sink(&self, sink: JobSink) {
        *self.imports.sink.write().unwrap_or_else(|p| p.into_inner()) = Some(sink);
    }

    /// A card's artwork from the cache, or downloaded now. **Blocking**: call it from a plain
    /// thread, never from async code. `None` when upstream has no artwork for it.
    pub fn artwork(&self, passcode: u32) -> Option<Vec<u8>> {
        let http = self
            .http
            .get_or_init(|| Http::new(self.upstream.clone()).map(Arc::new))
            .as_ref()
            .ok()?;
        self.artwork.get(http, &self.home.images_dir(), passcode)
    }

    /// Fills Konami's deck sheet with a deck and writes it to `path`
    /// ([`decks::sheet`]). **Blocking**: the sheet is downloaded the first time.
    pub fn write_deck_sheet(
        &self,
        input: decks::sheet::DeckSheetInput,
        path: &std::path::Path,
    ) -> AppResult<()> {
        decks::sheet::write(&self.db, input, path, |language| {
            decks::sheet::template(&self.home.sheets_dir(), language, |file| {
                self.http
                    .get_or_init(|| Http::new(self.upstream.clone()).map(Arc::new))
                    .as_ref()
                    .map_err(Clone::clone)?
                    .deck_sheet(file)
            })
        })
    }

    pub fn home(&self) -> &Home {
        &self.home
    }

    pub fn db(&self) -> &Db {
        &self.db
    }

    /// Starts the automatic backup ([`backup`]): a thread that writes one whenever the
    /// collection changed, checking every [`backup::CHECK_EVERY`]. Started by the desktop shell
    /// only, so tests and `ygo-cli` never write outside their data folder.
    pub fn start_backups(&self) {
        let db = self.db_handle();
        let spawned = std::thread::Builder::new()
            .name("backup".into())
            .spawn(move || {
                loop {
                    // A failure is recorded for the screen and logged; the next turn retries.
                    let _ = backup::backup_if_changed(&db);
                    std::thread::sleep(backup::CHECK_EVERY);
                }
            });
        if let Err(error) = spawned {
            tracing::error!(%error, "backup thread not started");
        }
    }

    /// Starts watching the scan folder ([`scan`]): a thread that lists it every
    /// [`scan::CHECK_EVERY`] and reads its new photos, calling `changed` whenever what waits in
    /// « Photos à valider » changes. Started by the desktop shell only.
    pub fn start_scan_folder(&self, changed: Arc<dyn Fn() + Send + Sync>) {
        let db = self.db_handle();
        let spawned = std::thread::Builder::new()
            .name("scan-folder".into())
            .spawn(move || {
                loop {
                    let mut reader = recognize::ocr::system_reader;
                    if let Err(error) = scan::check(&db, &mut reader, &*changed) {
                        tracing::warn!(%error, "scan folder not looked at");
                    }
                    std::thread::sleep(scan::CHECK_EVERY);
                }
            });
        if let Err(error) = spawned {
            tracing::error!(%error, "scan folder thread not started");
        }
    }

    pub fn app_info(&self) -> AppResult<AppInfo> {
        Ok(AppInfo {
            version: VERSION.to_owned(),
            data_dir: self.home.root().display().to_string(),
            first_launch: self.first_launch,
            integrity_ok: self.db.quick_check()?,
        })
    }
}

/// There is exactly one collection; it is created with the database and never again.
fn ensure_collection(db: &Db) -> AppResult<()> {
    db.write(|tx| {
        let now = now();
        tx.execute(
            "insert into collections (id, created_at, updated_at)
             select ?1, ?2, ?2 where not exists (select 1 from collections)",
            rusqlite::params![uuid::Uuid::now_v7().to_string(), now],
        )?;
        Ok(())
    })
}

/// The current instant as stored everywhere. See [`timestamp`].
pub fn now() -> String {
    timestamp(time::OffsetDateTime::now_utc())
}

/// An instant as stored everywhere: RFC 3339 in UTC with exactly six fractional digits, so that
/// text order is time order (`order by updated_at` must not depend on how many digits a
/// fraction happened to need).
pub fn timestamp(at: time::OffsetDateTime) -> String {
    let format = time::macros::format_description!(
        "[year]-[month]-[day]T[hour]:[minute]:[second].[subsecond digits:6]Z"
    );
    at.to_offset(time::UtcOffset::UTC)
        .format(&format)
        .expect("UTC instants always format")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_once_as_first_launch_and_seeds_one_collection() {
        let dir = tempfile::tempdir().unwrap();
        let home = Home::at(dir.path().to_path_buf()).unwrap();

        let core = Core::open(home.clone()).unwrap();
        let info = core.app_info().unwrap();
        assert!(info.first_launch);
        assert!(info.integrity_ok);
        assert_eq!(info.version, VERSION);
        drop(core);

        let core = Core::open(home).unwrap();
        assert!(!core.app_info().unwrap().first_launch);
        let collections: i64 = core
            .db()
            .read(|c| Ok(c.query_row("select count(*) from collections", [], |r| r.get(0))?))
            .unwrap();
        assert_eq!(collections, 1);
    }
}
