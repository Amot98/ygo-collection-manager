//! The scan folder (« Dossier de numérisation », D22): a folder of photos — usually the camera
//! folder Windows mirrors from a linked phone (`~\CrossDevice\<phone>\storage\DCIM\Camera`) —
//! whose new photos are recognised ([`crate::recognize`]) and wait in « Photos à valider » until
//! the user adds or dismisses them.
//!
//! - **Only new photos.** When a folder is chosen, the photos already in it are noted and never
//!   read; so are photos of a folder chosen again later (a fresh start each time).
//! - **Listed, not watched.** The phone's folder is a cloud placeholder folder: Windows signals
//!   no new file in it, but listing it is instant and downloads nothing. A thread of the core
//!   lists it every [`CHECK_EVERY`] ([`Core::start_scan_folder`](crate::Core::start_scan_folder)).
//! - **A photo is read once.** Reading downloads it (a second or so over Wi-Fi); the result is
//!   kept, so the queue survives a restart. Nothing is ever written to the folder.
//! - **Nothing reaches the collection on its own**: the card form, filled from the photo, adds.

use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Serialize;
use specta::Type;

use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::recognize::{self, PhotoRecognition, ocr::PhotoReader};
use crate::settings;
use crate::storage::Db;

/// How often the folder is listed: a photo shows up within seconds of reaching the PC (the
/// phone link itself takes a few minutes).
pub const CHECK_EVERY: Duration = Duration::from_secs(5);

/// The photos read: what phones take and Windows decodes. Videos and the rest are ignored.
const PHOTO_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png", "heic", "heif", "webp"];

/// The scan folder's state, for « Photos à valider » and the settings.
#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ScanInbox {
    /// The folder watched; `None`: off.
    pub dir: Option<String>,
    /// The camera folder of a phone linked to this PC, to propose when none is chosen.
    pub suggested_dir: Option<String>,
    /// The photos waiting, oldest first.
    pub photos: Vec<ScanPhoto>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ScanPhoto {
    /// The file name, which identifies the photo in its folder.
    pub name: String,
    pub path: String,
    /// When it appeared in the folder.
    pub detected_at: String,
    pub status: ScanStatus,
    /// What it shows, once read; no card when the photo shows none.
    pub recognition: Option<PhotoRecognition>,
    /// Why it could not be read.
    pub error: Option<ErrorCode>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[allow(clippy::upper_case_acronyms)]
pub enum ScanStatus {
    /// Not read yet.
    READING,
    RECOGNIZED,
    FAILED,
}

pub(crate) fn validate_dir(dir: &str) -> AppResult<()> {
    let path = Path::new(dir);
    if dir.trim().is_empty() || !path.is_absolute() || !path.is_dir() {
        return Err(
            AppError::validation("The scan folder does not exist").with_fields(vec![
                FieldError::new("scanDir", "not_a_directory").with_value(dir),
            ]),
        );
    }
    Ok(())
}

/// Forgets what is known of a folder, so that choosing it starts from its next photos.
pub(crate) fn forget(tx: &Transaction<'_>, dir: &str) -> AppResult<()> {
    tx.execute("delete from scan_photos where folder = ?1", [dir])?;
    tx.execute("delete from scan_folders where folder = ?1", [dir])?;
    Ok(())
}

/// The camera folder of a phone linked to this PC (`~\CrossDevice\<phone>\storage\DCIM\Camera`),
/// the first one found.
pub fn suggested_dir() -> Option<String> {
    let profile = std::env::var_os("USERPROFILE")?;
    phone_camera_in(&Path::new(&profile).join("CrossDevice"))
}

fn phone_camera_in(cross_device: &Path) -> Option<String> {
    let mut phones: Vec<PathBuf> = std::fs::read_dir(cross_device)
        .ok()?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .collect();
    phones.sort();
    phones
        .into_iter()
        .map(|phone| phone.join("storage").join("DCIM").join("Camera"))
        .find(|camera| camera.is_dir())
        .map(|camera| camera.display().to_string())
}

pub fn inbox(db: &Db) -> AppResult<ScanInbox> {
    let (dir, rows) = db.read(|conn| {
        let dir = settings::read(conn)?.scan_dir;
        let rows = match &dir {
            Some(dir) => waiting(conn, dir)?,
            None => Vec::new(),
        };
        Ok((dir, rows))
    })?;
    let photos = rows
        .into_iter()
        .map(|row| ScanPhoto {
            path: Path::new(dir.as_deref().unwrap_or_default())
                .join(&row.name)
                .display()
                .to_string(),
            name: row.name,
            detected_at: row.detected_at,
            status: match row.state.as_str() {
                "RECOGNIZED" => ScanStatus::RECOGNIZED,
                "FAILED" => ScanStatus::FAILED,
                _ => ScanStatus::READING,
            },
            recognition: row
                .recognition_json
                .and_then(|json| serde_json::from_str(&json).ok()),
            error: row
                .error_code
                .and_then(|code| serde_json::from_value(serde_json::Value::String(code)).ok()),
        })
        .collect();
    Ok(ScanInbox {
        suggested_dir: if dir.is_none() { suggested_dir() } else { None },
        dir,
        photos,
    })
}

struct Row {
    name: String,
    state: String,
    detected_at: String,
    recognition_json: Option<String>,
    error_code: Option<String>,
}

fn waiting(conn: &Connection, dir: &str) -> AppResult<Vec<Row>> {
    let mut statement = conn.prepare_cached(
        "select name, state, detected_at, recognition_json, error_code from scan_photos
          where folder = ?1 and state in ('NEW', 'RECOGNIZED', 'FAILED')
          order by detected_at, name",
    )?;
    let rows = statement
        .query_map([dir], |r| {
            Ok(Row {
                name: r.get(0)?,
                state: r.get(1)?,
                detected_at: r.get(2)?,
                recognition_json: r.get(3)?,
                error_code: r.get(4)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

/// Takes a photo out of « Photos à valider »: added to the collection, or dismissed. It is never
/// read again.
pub fn settle(db: &Db, name: &str) -> AppResult<()> {
    set_state(db, name, "SETTLED")
}

/// Reads a photo again (one that failed, or showed no card).
pub fn retry(db: &Db, name: &str) -> AppResult<()> {
    set_state(db, name, "NEW")
}

fn set_state(db: &Db, name: &str, state: &str) -> AppResult<()> {
    db.write(|tx| {
        let dir = settings::read(tx)?
            .scan_dir
            .ok_or_else(|| AppError::not_found("No scan folder is chosen"))?;
        let changed = tx.execute(
            "update scan_photos set state = ?3, recognition_json = case when ?3 = 'NEW' then null else recognition_json end,
                    error_code = case when ?3 = 'NEW' then null else error_code end
              where folder = ?1 and name = ?2 and state in ('NEW', 'RECOGNIZED', 'FAILED')",
            params![dir, name, state],
        )?;
        if changed == 0 {
            return Err(AppError::not_found("This photo is not waiting"));
        }
        Ok(())
    })
}

/// One look at the folder: notes the photos that appeared and reads those not read yet, one by
/// one. `changed` is called after each change to what waits. Returns whether anything changed.
pub fn check(
    db: &Db,
    reader: &mut dyn FnMut() -> AppResult<Box<dyn PhotoReader>>,
    changed: &dyn Fn(),
) -> AppResult<bool> {
    let settings = settings::get(db)?;
    let Some(dir) = settings.scan_dir else {
        return Ok(false);
    };
    // A folder that went away (phone unlinked, drive unplugged) is looked at again next time.
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return Ok(false);
    };
    // Names only: asking a placeholder for more than its name may download it.
    let mut names: Vec<String> = entries
        .filter_map(|entry| entry.ok())
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_photo(name))
        .collect();
    names.sort();
    let added = db.write(|tx| note(tx, &dir, &names))?;
    if added > 0 {
        changed();
    }
    let mut any = added > 0;
    let to_read: Vec<String> = db.read(|conn| {
        let mut statement = conn.prepare_cached(
            "select name from scan_photos where folder = ?1 and state = 'NEW' order by detected_at, name",
        )?;
        let names = statement
            .query_map([&dir], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(names)
    })?;
    let mut ocr: Option<Box<dyn PhotoReader>> = None;
    for name in to_read {
        let path = Path::new(&dir).join(&name);
        let outcome = match &ocr {
            Some(reader) => {
                recognize::recognize(db, reader.as_ref(), &path, settings.card_language)
            }
            None => match reader() {
                Ok(made) => {
                    let outcome =
                        recognize::recognize(db, made.as_ref(), &path, settings.card_language);
                    ocr = Some(made);
                    outcome
                }
                Err(error) => Err(error),
            },
        };
        let (state, json, code) = match outcome {
            Ok(found) => ("RECOGNIZED", Some(serde_json::to_string(&found)?), None),
            Err(error) => {
                tracing::warn!(photo = %name, code = ?error.code, "scan photo not read");
                let code = serde_json::to_value(error.code)?
                    .as_str()
                    .map(str::to_owned);
                ("FAILED", None, code)
            }
        };
        // Settled or forgotten meanwhile: left as it is.
        let updated = db.write(|tx| {
            Ok(tx.execute(
                "update scan_photos set state = ?3, recognition_json = ?4, error_code = ?5
                  where folder = ?1 and name = ?2 and state = 'NEW'",
                params![dir, name, state, json, code],
            )?)
        })?;
        if updated > 0 {
            any = true;
            changed();
        }
    }
    Ok(any)
}

fn is_photo(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| PHOTO_EXTENSIONS.contains(&e.to_lowercase().as_str()))
}

/// Records the folder's photos: all of them as already there the first time the folder is seen,
/// then each new one as to read. Returns how many are to read.
fn note(tx: &Transaction<'_>, dir: &str, names: &[String]) -> AppResult<usize> {
    let now = crate::now();
    let known: Option<String> = tx
        .query_row(
            "select since from scan_folders where folder = ?1",
            [dir],
            |r| r.get(0),
        )
        .optional()?;
    let first = known.is_none();
    if first {
        tx.execute(
            "insert into scan_folders (folder, since) values (?1, ?2)",
            params![dir, now],
        )?;
    }
    let state = if first { "BEFORE" } else { "NEW" };
    let mut insert = tx.prepare_cached(
        "insert or ignore into scan_photos (folder, name, state, detected_at) values (?1, ?2, ?3, ?4)",
    )?;
    let mut added = 0;
    for name in names {
        added += insert.execute(params![dir, name, state, now])?;
    }
    Ok(if first { 0 } else { added })
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;
    use std::path::Path;

    use super::*;
    use crate::recognize::ocr::Pass;
    use crate::settings::SettingsPatch;
    use crate::{Core, Home};

    struct Blank;

    impl PhotoReader for Blank {
        fn read(&self, path: &Path, _: u32, _: Pass) -> AppResult<Vec<String>> {
            if path.to_string_lossy().contains("broken") {
                return Err(AppError::new(ErrorCode::PhotoUnreadable, "not an image"));
            }
            Ok(vec!["Ticket de caisse".into()])
        }
    }

    fn setup() -> (tempfile::TempDir, Core, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(Home::at(dir.path().join("home")).unwrap()).unwrap();
        let camera = dir.path().join("Camera");
        std::fs::create_dir(&camera).unwrap();
        (dir, core, camera)
    }

    fn photo(camera: &Path, name: &str) {
        std::fs::write(camera.join(name), b"jpeg").unwrap();
    }

    fn choose(core: &Core, camera: &Path) {
        settings::update(
            core.db(),
            SettingsPatch {
                scan_dir: Some(Some(camera.display().to_string())),
                ..SettingsPatch::default()
            },
        )
        .unwrap();
    }

    fn look(core: &Core) -> usize {
        let calls = Cell::new(0);
        check(core.db(), &mut || Ok(Box::new(Blank)), &|| {
            calls.set(calls.get() + 1)
        })
        .unwrap();
        calls.get()
    }

    fn names(core: &Core) -> Vec<(String, ScanStatus)> {
        inbox(core.db())
            .unwrap()
            .photos
            .into_iter()
            .map(|p| (p.name, p.status))
            .collect()
    }

    #[test]
    fn only_photos_taken_after_the_folder_was_chosen_are_read() {
        let (_dir, core, camera) = setup();
        photo(&camera, "PXL_old.jpg");
        assert_eq!(look(&core), 0, "no folder chosen: nothing is looked at");
        choose(&core, &camera);
        assert_eq!(look(&core), 0);
        assert!(
            names(&core).is_empty(),
            "the photos already there are never read"
        );

        photo(&camera, "PXL_new.MP.jpg");
        photo(&camera, "PXL_clip.mp4");
        photo(&camera, "broken.jpg");
        // One change when they appear, one per photo read.
        assert_eq!(look(&core), 3);
        let inbox = inbox(core.db()).unwrap();
        let [new, broken] = inbox.photos.as_slice() else {
            panic!("{:?}", inbox.photos)
        };
        assert_eq!(
            (broken.name.as_str(), broken.status),
            ("broken.jpg", ScanStatus::FAILED)
        );
        assert_eq!(broken.error, Some(ErrorCode::PhotoUnreadable));
        assert_eq!(
            (new.name.as_str(), new.status),
            ("PXL_new.MP.jpg", ScanStatus::RECOGNIZED)
        );
        assert!(new.recognition.as_ref().is_some_and(|r| r.cards.is_empty()));
        assert_eq!(Path::new(&new.path), camera.join("PXL_new.MP.jpg"));

        // Read once: nothing changes at the next look.
        assert_eq!(look(&core), 0);
    }

    #[test]
    fn a_settled_photo_leaves_the_queue_for_good_and_a_failed_one_can_be_read_again() {
        let (_dir, core, camera) = setup();
        choose(&core, &camera);
        look(&core);
        photo(&camera, "a.jpg");
        photo(&camera, "broken.jpg");
        look(&core);
        settle(core.db(), "a.jpg").unwrap();
        assert_eq!(
            names(&core),
            vec![("broken.jpg".into(), ScanStatus::FAILED)]
        );
        assert_eq!(
            settle(core.db(), "a.jpg").unwrap_err().code,
            ErrorCode::NotFound
        );

        retry(core.db(), "broken.jpg").unwrap();
        assert_eq!(
            names(&core),
            vec![("broken.jpg".into(), ScanStatus::READING)]
        );
        assert_eq!(look(&core), 1);
        assert_eq!(
            names(&core),
            vec![("broken.jpg".into(), ScanStatus::FAILED)]
        );
    }

    #[test]
    fn choosing_a_folder_again_starts_from_its_next_photos() {
        let (dir, core, camera) = setup();
        choose(&core, &camera);
        look(&core);
        photo(&camera, "a.jpg");
        look(&core);
        // Another folder, then back: what was taken in between is not read.
        let other = dir.path().join("Other");
        std::fs::create_dir(&other).unwrap();
        choose(&core, &other);
        photo(&camera, "b.jpg");
        choose(&core, &camera);
        look(&core);
        assert!(names(&core).is_empty());
        photo(&camera, "c.jpg");
        look(&core);
        assert_eq!(names(&core), vec![("c.jpg".into(), ScanStatus::RECOGNIZED)]);
    }

    #[test]
    fn the_folder_must_exist_and_the_phone_camera_is_found() {
        let (dir, core, _camera) = setup();
        let error = settings::update(
            core.db(),
            SettingsPatch {
                scan_dir: Some(Some(dir.path().join("missing").display().to_string())),
                ..SettingsPatch::default()
            },
        )
        .unwrap_err();
        assert_eq!(error.code, ErrorCode::Validation);
        assert_eq!(error.fields[0].path, "scanDir");

        let cross = dir.path().join("CrossDevice");
        assert_eq!(phone_camera_in(&cross), None);
        let camera = cross
            .join("Pixel 8 Pro")
            .join("storage")
            .join("DCIM")
            .join("Camera");
        std::fs::create_dir_all(&camera).unwrap();
        assert_eq!(phone_camera_in(&cross), Some(camera.display().to_string()));
    }
}
