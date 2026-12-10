//! Automatic backup: the collection written as CSV into a folder the user chose, typically one a
//! sync client watches (Google Drive, OneDrive, Dropbox) or a removable drive.
//!
//! The folder receives `ygo-collection.csv`, always the latest state, and one dated copy per day
//! (`ygo-collection-YYYY-MM-DD.csv`, local date) of which the [`KEPT_COPIES`] most recent are
//! kept. Files are the export's dialect (`collection/csv.rs`), so a backup is restored with an
//! ordinary CSV import in « Remplacer » mode.
//!
//! Next to them, `ygo-corrections.json` holds the user's corrections to reference data — printings
//! added to or removed from the Database, rarities chosen for Cardmarket products
//! (`corrections_file.rs`) — always the latest, restored with « Restaurer les corrections ».
//!
//! A backup is written when the collection's content or the corrections differ from the last ones
//! written to that folder (a fingerprint of the files themselves, so undo, redo and imports count
//! like any edit), and on demand. The shell calls [`Core::start_backups`](crate::Core::start_backups), which checks every
//! [`CHECK_EVERY`], and [`backup_if_changed`] once more when the window closes. Nothing here
//! touches the network: the sync client does that.
//!
//! The database itself is never copied there: a sync client uploading `ygo.sqlite` while it is
//! written can corrupt it, and two computers editing it would conflict beyond repair.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::csv;
use crate::error::{AppError, AppResult, FieldError};
use crate::storage::Db;
use crate::{corrections_file, now, settings};

pub const LATEST_FILE: &str = "ygo-collection.csv";
const DATED_PREFIX: &str = "ygo-collection-";
/// Dated copies kept in the folder; older ones written by ygo are removed.
pub const KEPT_COPIES: usize = 7;
/// How often the shell's background thread looks for a change.
pub const CHECK_EVERY: Duration = Duration::from_secs(30);

const KEY: &str = "backup";

/// What the settings screen shows about the backup.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    /// The chosen folder; `None` when automatic backup is off.
    pub dir: Option<String>,
    /// The last backup written into that folder.
    pub last_backup_at: Option<String>,
    /// Rows in that backup.
    pub rows: Option<u32>,
    /// The last attempt failed (folder missing, unplugged, read-only…), at this instant. Cleared
    /// by the next backup that succeeds.
    pub failed_at: Option<String>,
}

/// Stored under `settings.backup`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    /// The folder the last backup went to: a new folder gets a backup even if nothing changed.
    dir: Option<String>,
    fingerprint: Option<String>,
    last_backup_at: Option<String>,
    rows: Option<u32>,
    failed_at: Option<String>,
}

/// One backup at a time: the background thread and « Sauvegarder maintenant » share files.
static WRITING: Mutex<()> = Mutex::new(());

/// Refuses a folder that does not exist (or is not a folder) when the user chooses it.
pub(crate) fn validate_dir(dir: &str) -> AppResult<()> {
    let path = Path::new(dir);
    if dir.trim().is_empty() || !path.is_absolute() || !path.is_dir() {
        return Err(
            AppError::validation("The backup folder does not exist").with_fields(vec![
                FieldError::new("backupDir", "not_a_directory").with_value(dir),
            ]),
        );
    }
    Ok(())
}

pub fn status(db: &Db) -> AppResult<BackupStatus> {
    db.read(|conn| {
        let dir = settings::read(conn)?.backup_dir;
        let state = read_state(conn)?;
        // A backup written to another folder says nothing about this one.
        let same_dir = state.dir.is_some() && state.dir == dir;
        Ok(BackupStatus {
            last_backup_at: state.last_backup_at.filter(|_| same_dir),
            rows: state.rows.filter(|_| same_dir),
            failed_at: state.failed_at.filter(|_| same_dir),
            dir,
        })
    })
}

/// Writes a backup now, changed or not. Refused when no folder is chosen; a failure to write is
/// recorded (the screen shows it) and returned.
pub fn backup_now(db: &Db) -> AppResult<BackupStatus> {
    let Some(dir) = db.read(|conn| Ok(settings::read(conn)?.backup_dir))? else {
        return Err(AppError::validation("No backup folder is chosen")
            .with_fields(vec![FieldError::new("backupDir", "required")]));
    };
    run(db, &dir, true)?;
    status(db)
}

/// Writes a backup if a folder is chosen and the collection changed since the last one written
/// there. Returns whether it wrote one.
pub fn backup_if_changed(db: &Db) -> AppResult<bool> {
    match db.read(|conn| Ok(settings::read(conn)?.backup_dir))? {
        Some(dir) => run(db, &dir, false),
        None => Ok(false),
    }
}

fn run(db: &Db, dir: &str, force: bool) -> AppResult<bool> {
    let _writing = WRITING.lock().unwrap_or_else(|p| p.into_inner());
    let (text, rows) = csv::render(db)?;
    let corrections = db.read(corrections_file::render)?;
    let fingerprint = fingerprint(&format!("{text}\n{corrections}"));
    let state = db.read(read_state)?;
    let unchanged = state.dir.as_deref() == Some(dir)
        && state.fingerprint.as_deref() == Some(fingerprint.as_str())
        && state.failed_at.is_none();
    if unchanged && !force {
        return Ok(false);
    }

    let at = now();
    match write_files(Path::new(dir), text.as_bytes(), corrections.as_bytes()) {
        Ok(()) => {
            tracing::info!(dir, rows, "collection backed up");
            db.write(|tx| {
                write_state(
                    tx,
                    &State {
                        dir: Some(dir.to_owned()),
                        fingerprint: Some(fingerprint),
                        last_backup_at: Some(at),
                        rows: Some(rows),
                        failed_at: None,
                    },
                )
            })?;
            Ok(true)
        }
        Err(error) => {
            tracing::warn!(dir, %error, "collection backup failed");
            // Recorded once per failure streak, keeping what the last success was.
            if state.failed_at.is_none() || state.dir.as_deref() != Some(dir) || force {
                let same_dir = state.dir.as_deref() == Some(dir);
                db.write(|tx| {
                    write_state(
                        tx,
                        &State {
                            dir: Some(dir.to_owned()),
                            fingerprint: state.fingerprint.clone().filter(|_| same_dir),
                            last_backup_at: state.last_backup_at.clone().filter(|_| same_dir),
                            rows: state.rows.filter(|_| same_dir),
                            failed_at: Some(at),
                        },
                    )
                })?;
            }
            Err(error)
        }
    }
}

fn write_files(dir: &Path, bytes: &[u8], corrections: &[u8]) -> AppResult<()> {
    if !dir.is_dir() {
        return Err(AppError::new(
            crate::ErrorCode::FileIo,
            format!("Backup folder not found: {}", dir.display()),
        ));
    }
    csv::write_whole(&dir.join(LATEST_FILE), bytes)?;
    csv::write_whole(&dir.join(dated_name(&today())), bytes)?;
    csv::write_whole(&dir.join(corrections_file::FILE_NAME), corrections)?;
    prune(dir);
    Ok(())
}

/// Removes dated copies beyond the [`KEPT_COPIES`] most recent. Only names ygo writes are
/// touched; anything else in the folder is left alone.
fn prune(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut dated: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(is_dated_name)
        })
        .collect();
    // ISO dates sort as text.
    dated.sort();
    let excess = dated.len().saturating_sub(KEPT_COPIES);
    for old in &dated[..excess] {
        if let Err(error) = std::fs::remove_file(old) {
            tracing::warn!(file = %old.display(), %error, "old backup not removed");
        }
    }
}

fn dated_name(date: &str) -> String {
    format!("{DATED_PREFIX}{date}.csv")
}

/// `ygo-collection-YYYY-MM-DD.csv`, exactly.
fn is_dated_name(name: &str) -> bool {
    let Some(date) = name
        .strip_prefix(DATED_PREFIX)
        .and_then(|rest| rest.strip_suffix(".csv"))
    else {
        return false;
    };
    date.len() == 10
        && date.char_indices().all(|(i, c)| match i {
            4 | 7 => c == '-',
            _ => c.is_ascii_digit(),
        })
}

fn today() -> String {
    let offset = time::UtcOffset::current_local_offset().unwrap_or(time::UtcOffset::UTC);
    time::OffsetDateTime::now_utc()
        .to_offset(offset)
        .date()
        .to_string()
}

/// FNV-1a over the CSV: stable across builds (unlike `std`'s hasher), and enough to tell two
/// states of a collection apart.
fn fingerprint(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in text.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}-{}", text.len())
}

fn read_state(conn: &Connection) -> AppResult<State> {
    let stored: Option<String> = conn
        .query_row(
            "select value_json from settings where key = ?1",
            [KEY],
            |row| row.get(0),
        )
        .optional()?;
    Ok(stored
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default())
}

fn write_state(conn: &Connection, state: &State) -> AppResult<()> {
    conn.execute(
        "insert into settings (key, value_json) values (?1, ?2)
         on conflict (key) do update set value_json = excluded.value_json",
        params![KEY, serde_json::to_string(state)?],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::SettingsPatch;
    use crate::{Core, Home};

    fn core() -> (tempfile::TempDir, Core) {
        let dir = tempfile::tempdir().unwrap();
        let home = Home::at(dir.path().join("home")).unwrap();
        (dir, Core::open(home).unwrap())
    }

    fn choose(core: &Core, dir: Option<&Path>) -> AppResult<settings::Settings> {
        settings::update(
            core.db(),
            SettingsPatch {
                backup_dir: Some(dir.map(|d| d.display().to_string())),
                ..SettingsPatch::default()
            },
        )
    }

    fn add_card(core: &Core) {
        use crate::collection::model::UpsertCard;
        use crate::vocabulary::{CollectionRarity, Condition, Language};
        let card = UpsertCard {
            passcode: 46986414,
            name: "Dark Magician".into(),
            language: Language::FR,
            quantity: 1,
            set: "LOB".into(),
            rarity: CollectionRarity::ULTRA_RARE,
            first_edition: false,
            condition: Condition::NM,
            archetype: None,
            price_cents: 150,
            comment: None,
        };
        crate::collection::cards::add_card(core.db(), card).unwrap();
    }

    #[test]
    fn off_until_a_folder_is_chosen() {
        let (_dir, core) = core();
        assert!(!backup_if_changed(core.db()).unwrap());
        assert_eq!(
            backup_now(core.db()).unwrap_err().code,
            crate::ErrorCode::Validation
        );
        assert_eq!(status(core.db()).unwrap(), BackupStatus::default());
    }

    #[test]
    fn a_folder_that_does_not_exist_is_refused() {
        let (dir, core) = core();
        let error = choose(&core, Some(&dir.path().join("nope"))).unwrap_err();
        assert_eq!(error.fields[0].code, "not_a_directory");
        assert!(settings::get(core.db()).unwrap().backup_dir.is_none());
    }

    #[test]
    fn writes_when_the_collection_changes_and_only_then() {
        let (dir, core) = core();
        let target = dir.path().join("Drive");
        std::fs::create_dir(&target).unwrap();
        choose(&core, Some(&target)).unwrap();

        assert!(
            backup_if_changed(core.db()).unwrap(),
            "a new folder gets a first backup"
        );
        assert!(!backup_if_changed(core.db()).unwrap(), "nothing changed");

        add_card(&core);
        assert!(backup_if_changed(core.db()).unwrap());
        let latest = std::fs::read_to_string(target.join(LATEST_FILE)).unwrap();
        assert!(latest.contains("Dark Magician"));
        assert_eq!(
            std::fs::read_to_string(target.join(dated_name(&today()))).unwrap(),
            latest
        );

        crate::history::undo(core.db()).unwrap();
        assert!(backup_if_changed(core.db()).unwrap(), "an undo is a change");
        assert!(
            !std::fs::read_to_string(target.join(LATEST_FILE))
                .unwrap()
                .contains("Dark Magician")
        );

        let status = status(core.db()).unwrap();
        assert_eq!(
            status.dir.as_deref(),
            Some(target.display().to_string().as_str())
        );
        assert_eq!(status.rows, Some(0));
        assert!(status.last_backup_at.is_some());
        assert!(status.failed_at.is_none());
        assert!(backup_now(core.db()).is_ok(), "on demand, even unchanged");
    }

    #[test]
    fn a_backup_restores_with_an_import() {
        let (dir, core) = core();
        let target = dir.path().join("Drive");
        std::fs::create_dir(&target).unwrap();
        add_card(&core);
        choose(&core, Some(&target)).unwrap();
        backup_now(core.db()).unwrap();

        let (_other, restored) = self::core();
        let outcome = csv::import(
            restored.db(),
            &target.join(LATEST_FILE),
            csv::ImportMode::Replace,
        )
        .unwrap();
        assert_eq!(outcome.copies, 1);
    }

    #[test]
    fn the_corrections_are_backed_up_and_restored() {
        let (dir, core) = core();
        let target = dir.path().join("Drive");
        std::fs::create_dir(&target).unwrap();
        choose(&core, Some(&target)).unwrap();
        assert!(backup_if_changed(core.db()).unwrap());
        assert!(target.join(corrections_file::FILE_NAME).is_file());

        // A correction alone is a change: Pacte Artmage -Éveil-, a Common of DUAD upstream misses.
        core.db()
            .write(|tx| {
                tx.execute_batch(
                    "insert into printing_corrections values ('DUAD', 23314220, '022', 'COMMON', 'ADD', '2026-12-10T10:00:00.000000Z');
                     insert into printing_corrections values ('LOB', 46986414, '005', 'SECRET_RARE', 'REMOVE', '2026-12-10T10:00:00.000000Z');
                     insert into price_rarity_choices values (4242, 'ULTRA_RARE', '2026-12-10T10:00:00.000000Z');
                     insert into price_products_removed values (4343, '2026-12-10T10:00:00.000000Z');",
                )?;
                Ok(())
            })
            .unwrap();
        assert!(backup_if_changed(core.db()).unwrap());
        assert!(!backup_if_changed(core.db()).unwrap(), "nothing changed");
        let file = target.join(corrections_file::FILE_NAME);
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(
            text.contains("\"DUAD\"") && text.contains("4242") && text.contains("4343"),
            "{text}"
        );

        let (_other, restored) = self::core();
        let outcome = corrections_file::import(restored.db(), &file).unwrap();
        assert_eq!(
            (
                outcome.printings,
                outcome.price_rarities,
                outcome.removed_products,
                outcome.skipped
            ),
            (2, 1, 1, 0)
        );
        assert_eq!(
            restored.db().read(corrections_file::render).unwrap(),
            text,
            "the same corrections, a card the Database lacks included"
        );

        let error = corrections_file::import(restored.db(), &target.join(LATEST_FILE)).unwrap_err();
        assert_eq!(error.code, crate::ErrorCode::CorrectionsFileInvalid);
    }

    #[test]
    fn a_missing_folder_is_reported_then_cleared_by_the_next_success() {
        let (dir, core) = core();
        let target = dir.path().join("Drive");
        std::fs::create_dir(&target).unwrap();
        choose(&core, Some(&target)).unwrap();
        backup_now(core.db()).unwrap();

        std::fs::remove_dir_all(&target).unwrap(); // the drive unplugged
        add_card(&core);
        assert_eq!(
            backup_if_changed(core.db()).unwrap_err().code,
            crate::ErrorCode::FileIo
        );
        let failed = status(core.db()).unwrap();
        assert!(failed.failed_at.is_some());
        assert_eq!(failed.rows, Some(0), "the last success is still shown");

        std::fs::create_dir(&target).unwrap();
        assert!(
            backup_if_changed(core.db()).unwrap(),
            "retried once the folder is back"
        );
        let ok = status(core.db()).unwrap();
        assert!(ok.failed_at.is_none());
        assert_eq!(ok.rows, Some(1));
    }

    #[test]
    fn keeps_the_most_recent_dated_copies_and_nothing_else_is_touched() {
        let dir = tempfile::tempdir().unwrap();
        for day in 1..=9 {
            std::fs::write(dir.path().join(dated_name(&format!("2026-11-0{day}"))), "x").unwrap();
        }
        std::fs::write(dir.path().join("ygo-collection-notes.csv"), "mine").unwrap();
        std::fs::write(dir.path().join("photo.jpg"), "mine").unwrap();
        prune(dir.path());

        let mut left: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        left.sort();
        assert_eq!(left.len(), KEPT_COPIES + 2);
        assert!(!left.contains(&dated_name("2026-11-01")));
        assert!(!left.contains(&dated_name("2026-11-02")));
        assert!(left.contains(&dated_name("2026-11-09")));
        assert!(left.contains(&"ygo-collection-notes.csv".to_owned()));
        assert!(left.contains(&"photo.jpg".to_owned()));
    }

    #[test]
    fn turning_it_off_keeps_the_files() {
        let (dir, core) = core();
        let target = dir.path().join("Drive");
        std::fs::create_dir(&target).unwrap();
        choose(&core, Some(&target)).unwrap();
        backup_now(core.db()).unwrap();
        choose(&core, None).unwrap();
        assert!(!backup_if_changed(core.db()).unwrap());
        assert!(target.join(LATEST_FILE).exists());
        assert_eq!(status(core.db()).unwrap(), BackupStatus::default());
    }
}
