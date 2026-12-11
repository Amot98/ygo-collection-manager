//! The preferences as a file the user keeps or takes to another computer: interface and card
//! languages, mode, active theme, the start-up update check, the automatic backup folder (or that
//! it is off), the chart of each collection statistic, the deck builder's Genesys cap, the themes
//! and the saved filters.
//!
//! Importing a file **replaces** all of these in one transaction: what the file holds is how the
//! application was when it was exported. The card form's remembered values and the welcome
//! screen are not part of it. A backup folder that does not exist on this computer turns the
//! automatic backup off rather than refusing the whole file; the outcome says so.

use std::path::Path;

use rusqlite::params;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::csv::write_whole;
use crate::collection::{saved_filters, store};
use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::settings::{self, CardLanguage, StatsCharts, ThemeMode, UiLanguage};
use crate::storage::Db;
use crate::themes::{self, ThemeLibrary};
use crate::vocabulary::FilterScope;
use crate::{VERSION, backup, now};

/// What the file says it is, so another JSON file is refused for what it is.
pub const FORMAT: &str = "ygo-settings";
/// The file layout this build writes; it reads this one and older ones.
pub const FORMAT_VERSION: u32 = 1;
/// A settings file is small; anything bigger is not one.
const SIZE_MAX: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsFile {
    format: String,
    version: u32,
    /// Informative: the application version and instant of the export.
    #[serde(default)]
    app_version: String,
    #[serde(default)]
    exported_at: String,
    preferences: Preferences,
    #[serde(default)]
    themes: ThemeLibrary,
    #[serde(default)]
    saved_filters: Vec<FileFilter>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Preferences {
    ui_language: UiLanguage,
    card_language: CardLanguage,
    mode: ThemeMode,
    theme: String,
    check_updates: bool,
    /// `null`: the automatic backup is off.
    backup_dir: Option<String>,
    /// Absent from files written before it existed: every chart as bars.
    #[serde(default)]
    stats_charts: StatsCharts,
    /// Absent from files written before the deck builder: the standard cap.
    #[serde(default = "genesys_cap")]
    genesys_cap: u32,
    /// Absent from files written before price alerts: the standard threshold.
    #[serde(default = "price_alert_percent")]
    price_alert_percent: u32,
}

fn genesys_cap() -> u32 {
    settings::GENESYS_CAP
}

fn price_alert_percent() -> u32 {
    settings::PRICE_ALERT_PERCENT
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileFilter {
    scope: FilterScope,
    name: String,
    /// The front's filter state, as JSON (stored as text in the database).
    state: serde_json::Value,
    #[serde(default)]
    created_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SettingsExport {
    pub themes: u32,
    pub saved_filters: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SettingsImport {
    pub settings: settings::Settings,
    pub themes: u32,
    pub saved_filters: u32,
    /// The file's backup folder, when it does not exist here: the automatic backup is now off.
    pub backup_dir_missing: Option<String>,
}

/// Writes the preferences, themes and saved filters to `path` (from the native save dialog).
pub fn export(db: &Db, path: &Path) -> AppResult<SettingsExport> {
    let file = db.read(|conn| {
        let preferences = settings::read(conn)?;
        let library = themes::read(conn)?;
        let collection_id = store::collection_id(conn)?;
        let mut statement = conn.prepare_cached(
            "select scope, name, state_json, created_at from saved_filters
             where collection_id = ?1 order by scope, created_at, id",
        )?;
        let saved_filters = statement
            .query_map([collection_id], |row| {
                let state: String = row.get(2)?;
                Ok(FileFilter {
                    scope: row.get(0)?,
                    name: row.get(1)?,
                    state: serde_json::from_str(&state).unwrap_or(serde_json::Value::Null),
                    created_at: Some(row.get(3)?),
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(SettingsFile {
            format: FORMAT.to_owned(),
            version: FORMAT_VERSION,
            app_version: VERSION.to_owned(),
            exported_at: now(),
            preferences: Preferences {
                ui_language: preferences.ui_language,
                card_language: preferences.card_language,
                mode: preferences.mode,
                theme: preferences.theme,
                check_updates: preferences.check_updates,
                backup_dir: preferences.backup_dir,
                stats_charts: preferences.stats_charts,
                genesys_cap: preferences.genesys_cap,
                price_alert_percent: preferences.price_alert_percent,
            },
            themes: library,
            saved_filters,
        })
    })?;
    let mut text = serde_json::to_string_pretty(&file)?;
    text.push('\n');
    write_whole(path, text.as_bytes())?;
    Ok(SettingsExport {
        themes: count(file.themes.themes.len()),
        saved_filters: count(file.saved_filters.len()),
    })
}

/// Replaces the preferences, themes and saved filters with those of the file at `path`. Nothing
/// changes unless the whole file is valid (`SETTINGS_FILE_INVALID`, with each problem in
/// `fields`).
pub fn import(db: &Db, path: &Path) -> AppResult<SettingsImport> {
    let file = parse(&read_file(path)?)?;
    let mut errors = Vec::new();

    let library = themes::check_library(file.themes, &mut errors);
    let mut filters: Vec<(FilterScope, String, String, Option<String>)> = Vec::new();
    for (index, filter) in file.saved_filters.into_iter().enumerate() {
        let prefix = format!("savedFilters[{index}].");
        let state = filter.state.to_string();
        let name = saved_filters::check(&filter.name, &state, &prefix, &mut errors);
        if filters
            .iter()
            .any(|(scope, n, ..)| *scope == filter.scope && n.to_lowercase() == name.to_lowercase())
        {
            errors.push(FieldError::new(format!("{prefix}name"), "taken").with_value(name));
            continue;
        }
        filters.push((filter.scope, name, state, filter.created_at));
    }
    if !errors.is_empty() {
        return Err(invalid("The settings file has invalid values").with_fields(errors));
    }

    let preferences = file.preferences;
    let available = library.available();
    let theme = if available.contains(&preferences.theme.as_str()) {
        preferences.theme
    } else {
        available[0].to_owned()
    };
    let (backup_dir, backup_dir_missing) = match preferences.backup_dir {
        Some(dir) if backup::validate_dir(&dir).is_err() => (None, Some(dir)),
        dir => (dir, None),
    };

    let themes_count = count(library.themes.len());
    let filters_count = count(filters.len());
    let settings = db.write(|tx| {
        let mut current = settings::read(tx)?;
        current.ui_language = preferences.ui_language;
        current.card_language = preferences.card_language;
        current.mode = preferences.mode;
        current.theme = theme;
        current.check_updates = preferences.check_updates;
        current.backup_dir = backup_dir;
        current.stats_charts = preferences.stats_charts;
        current.genesys_cap = preferences.genesys_cap.min(settings::GENESYS_CAP_MAX);
        current.price_alert_percent = preferences.price_alert_percent.clamp(
            settings::PRICE_ALERT_PERCENT_MIN,
            settings::PRICE_ALERT_PERCENT_MAX,
        );
        themes::write(tx, &library)?;
        settings::write(tx, &current)?;

        let collection_id = store::collection_id(tx)?;
        tx.execute(
            "delete from saved_filters where collection_id = ?1",
            [&collection_id],
        )?;
        let fallback = now();
        for (scope, name, state, created_at) in filters {
            tx.execute(
                "insert into saved_filters (id, collection_id, scope, name, state_json, created_at)
                 values (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    uuid::Uuid::now_v7().to_string(),
                    collection_id,
                    scope,
                    name,
                    state,
                    created_at.unwrap_or_else(|| fallback.clone()),
                ],
            )?;
        }
        Ok(current)
    })?;
    tracing::info!(path = %path.display(), "settings imported");
    Ok(SettingsImport {
        settings,
        themes: themes_count,
        saved_filters: filters_count,
        backup_dir_missing,
    })
}

fn read_file(path: &Path) -> AppResult<String> {
    if std::fs::metadata(path)?.len() > SIZE_MAX {
        return Err(invalid("The file is too big to be a settings file"));
    }
    let bytes = std::fs::read(path)?;
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&bytes);
    String::from_utf8(bytes.to_vec()).map_err(|_| invalid("The settings file is not UTF-8 text"))
}

/// Checks what the file is before reading what it holds, so the error says which is wrong.
fn parse(text: &str) -> AppResult<SettingsFile> {
    let value: serde_json::Value =
        serde_json::from_str(text).map_err(|_| invalid("The file is not JSON"))?;
    if value.get("format").and_then(|f| f.as_str()) != Some(FORMAT) {
        return Err(invalid("This is not a ygo settings file")
            .with_fields(vec![FieldError::new("format", "invalid")]));
    }
    let version = value.get("version").and_then(|v| v.as_u64()).unwrap_or(0);
    if version > u64::from(FORMAT_VERSION) {
        return Err(
            invalid("The settings file was written by a newer version").with_fields(vec![
                FieldError::new("version", "too_new").with_value(version.to_string()),
            ]),
        );
    }
    serde_json::from_value(value).map_err(|error| {
        invalid(format!("The settings file has invalid values: {error}"))
            .with_fields(vec![FieldError::new("preferences", "invalid")])
    })
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::SettingsFileInvalid, message)
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collection::saved_filters::SaveFilter;
    use crate::settings::SettingsPatch;
    use crate::themes::{ThemeInput, ThemeSeeds};

    fn db(dir: &tempfile::TempDir, name: &str) -> Db {
        let db = Db::open(&dir.path().join(name)).unwrap();
        db.write(|tx| {
            tx.execute(
                "insert into collections (id, created_at, updated_at) values ('c', ?1, ?1)",
                [now()],
            )?;
            Ok(())
        })
        .unwrap();
        db
    }

    fn theme(name: &str) -> ThemeInput {
        ThemeInput {
            name: name.into(),
            seeds: ThemeSeeds {
                primary: "#C8323C".into(),
                secondary: "#8A4B2E".into(),
                accent: "#F2D25C".into(),
                neutral: "#2A1416".into(),
            },
            overrides: None,
        }
    }

    fn filter(scope: FilterScope, name: &str) -> SaveFilter {
        SaveFilter {
            scope,
            name: name.into(),
            state: r#"{"rarity":["ULTRA_RARE"]}"#.into(),
        }
    }

    fn code(error: &AppError) -> Vec<(String, String)> {
        assert_eq!(error.code, ErrorCode::SettingsFileInvalid, "{error}");
        error
            .fields
            .iter()
            .map(|f| (f.path.clone(), f.code.clone()))
            .collect()
    }

    #[test]
    fn exports_and_imports_everything_into_another_database() {
        let dir = tempfile::tempdir().unwrap();
        let backup_dir = dir.path().join("backups");
        std::fs::create_dir(&backup_dir).unwrap();
        let source = db(&dir, "a.sqlite");
        let mine = themes::create(&source, theme("Écarlate")).unwrap();
        themes::update(&source, "blueEyes", theme("Glacier")).unwrap();
        themes::delete(&source, "darkMagician").unwrap();
        saved_filters::save(&source, filter(FilterScope::COLLECTION, "Ultras")).unwrap();
        saved_filters::save(&source, filter(FilterScope::DATABASE, "Dragons")).unwrap();
        let exported = settings::update(
            &source,
            SettingsPatch {
                ui_language: Some(UiLanguage::En),
                card_language: Some(CardLanguage::De),
                mode: Some(ThemeMode::Light),
                theme: Some(mine.id.clone()),
                check_updates: Some(false),
                backup_dir: Some(Some(backup_dir.display().to_string())),
                welcome_seen: Some(true),
                stats_charts: Some(StatsCharts {
                    rarity: settings::ChartKind::Pie,
                    archetype: settings::ChartKind::Columns,
                    ..Default::default()
                }),
                genesys_cap: Some(80),
                price_alert_percent: Some(25),
                ..Default::default()
            },
        )
        .unwrap();

        let path = dir.path().join("ygo-settings.json");
        let outcome = export(&source, &path).unwrap();
        assert_eq!(
            outcome,
            SettingsExport {
                themes: 2,
                saved_filters: 2
            }
        );
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains(r#""format": "ygo-settings""#));
        assert!(text.contains(r#""rarity": "pie""#), "the charts travel");
        assert!(
            text.contains(r#""rarity": ["#),
            "filter states are JSON, not text"
        );

        let target = db(&dir, "b.sqlite");
        saved_filters::save(&target, filter(FilterScope::COLLECTION, "Old")).unwrap();
        let imported = import(&target, &path).unwrap();
        assert_eq!(imported.themes, 2);
        assert_eq!(imported.saved_filters, 2);
        assert_eq!(imported.backup_dir_missing, None);
        let settings = settings::get(&target).unwrap();
        assert_eq!(imported.settings, settings);
        assert_eq!(
            settings,
            settings::Settings {
                welcome_seen: false,
                ..exported
            },
            "everything but the welcome screen and the form preset"
        );
        assert_eq!(
            themes::list(&target).unwrap(),
            themes::list(&source).unwrap()
        );
        let names = |db: &Db, scope| -> Vec<String> {
            saved_filters::list(db, scope)
                .unwrap()
                .into_iter()
                .map(|f| f.name)
                .collect()
        };
        assert_eq!(
            names(&target, FilterScope::COLLECTION),
            ["Ultras"],
            "replaced"
        );
        assert_eq!(names(&target, FilterScope::DATABASE), ["Dragons"]);
        assert_eq!(
            saved_filters::list(&target, FilterScope::COLLECTION).unwrap()[0].state,
            r#"{"rarity":["ULTRA_RARE"]}"#
        );
    }

    #[test]
    fn a_backup_folder_missing_here_turns_the_backup_off() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.json");
        std::fs::write(
            &path,
            r#"{"format":"ygo-settings","version":1,"preferences":{"uiLanguage":"fr","cardLanguage":"fr",
               "mode":"dark","theme":"gone","checkUpdates":true,"backupDir":"Z:/nowhere/ygo"}}"#,
        )
        .unwrap();
        let db = db(&dir, "t.sqlite");
        let imported = import(&db, &path).unwrap();
        assert_eq!(
            imported.backup_dir_missing.as_deref(),
            Some("Z:/nowhere/ygo")
        );
        assert_eq!(imported.settings.backup_dir, None);
        assert_eq!(
            imported.settings.theme, "darkMagician",
            "an unknown theme falls back"
        );
        assert_eq!(
            imported.settings.stats_charts,
            StatsCharts::default(),
            "a file without charts: every chart as bars"
        );
    }

    #[test]
    fn refuses_other_files_and_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let db = db(&dir, "t.sqlite");
        saved_filters::save(&db, filter(FilterScope::COLLECTION, "Kept")).unwrap();
        let before = (settings::get(&db).unwrap(), themes::list(&db).unwrap());
        let path = dir.path().join("s.json");
        let attempt = |text: &str| {
            std::fs::write(&path, text).unwrap();
            import(&db, &path).unwrap_err()
        };

        assert!(code(&attempt("quantity;name\n1;Kuriboh")).is_empty());
        assert_eq!(
            code(&attempt(r#"{"a":1}"#)),
            [("format".into(), "invalid".into())]
        );
        assert_eq!(
            code(&attempt(r#"{"format":"ygo-settings","version":2}"#)),
            [("version".into(), "too_new".into())]
        );
        assert_eq!(
            code(&attempt(
                r#"{"format":"ygo-settings","version":1,"preferences":{"mode":"blue"}}"#
            )),
            [("preferences".into(), "invalid".into())]
        );
        let bad = r##"{"format":"ygo-settings","version":1,
            "preferences":{"uiLanguage":"fr","cardLanguage":"fr","mode":"dark","theme":"blueEyes","checkUpdates":true,"backupDir":null},
            "themes":{"themes":[{"id":"x","name":"A","seeds":{"primary":"#000000","secondary":"#000000","accent":"#000000","neutral":"#000000"},"createdAt":"","updatedAt":""},
                                {"id":"blueEyes","name":"","seeds":{"primary":"#000000","secondary":"red","accent":"#000000","neutral":"#000000"},"createdAt":"","updatedAt":""}],
                      "removedBuiltins":["nope"]},
            "savedFilters":[{"scope":"COLLECTION","name":"A","state":{}},{"scope":"COLLECTION","name":"a","state":{}}]}"##;
        assert_eq!(
            code(&attempt(bad)),
            [
                ("themes.themes[0].id".into(), "invalid".into()),
                ("themes.themes[1].name".into(), "required".into()),
                ("themes.themes[1].seeds.secondary".into(), "invalid".into()),
                ("themes.removedBuiltins[0]".into(), "unknown_value".into()),
                ("savedFilters[1].name".into(), "taken".into()),
            ]
        );

        assert_eq!(
            (settings::get(&db).unwrap(), themes::list(&db).unwrap()),
            before
        );
        assert_eq!(
            saved_filters::list(&db, FilterScope::COLLECTION)
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            import(&db, &dir.path().join("missing.json"))
                .unwrap_err()
                .code,
            ErrorCode::FileIo
        );
    }
}
