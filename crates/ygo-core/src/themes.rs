//! Colour themes: the two built-in ones and the user's own, each a name, four chosen colours and
//! optional per-token retouches.
//!
//! What is stored is the user's choice, never the derived palette: the front derives the 20
//! theme tokens from the four seeds each time it loads (`app/src/theme/derive.ts`), so a better
//! derivation improves the themes already made. A built-in theme the user never touched has no
//! record: the front draws it from its exact palette in `tokens.json`. Built-in themes can be
//! edited (a record under their id), removed, and put back as shipped ([`reset_builtin`]). The
//! themes live with the preferences, in the `settings` table, and are not part of the
//! collection's history.

use std::collections::BTreeMap;

use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::error::{AppError, AppResult, FieldError};
use crate::storage::Db;
use crate::{now, settings};

/// The theme a fresh install uses.
pub const DEFAULT_THEME: &str = "darkMagician";
/// The themes shipped with the application, in the order they are listed.
pub const BUILTIN_THEMES: [&str; 2] = ["darkMagician", "blueEyes"];
/// What the built-in themes are called in each interface language. These names stay reserved for
/// them, even edited or removed (so putting one back never clashes); each keeps its own.
const BUILTIN_NAMES: [(&str, [&str; 2]); 2] = [
    ("darkMagician", ["Magicien Sombre", "Dark Magician"]),
    (
        "blueEyes",
        ["Dragon Blanc aux Yeux Bleus", "Blue-Eyes White Dragon"],
    ),
];
pub const NAME_MAX: usize = 32;
/// The tokens a theme may retouch, as `tokens.json` names them. The semantic colours (success,
/// warning, error, info) and the domain colours stay the same in every theme.
pub const TOKENS: [&str; 20] = [
    "background.default",
    "background.paper",
    "surface.main",
    "surface.elevated",
    "surface.hover",
    "surface.sunken",
    "surface.field",
    "border.default",
    "border.active",
    "text.primary",
    "text.secondary",
    "text.disabled",
    "primary.main",
    "primary.text",
    "primary.contrastText",
    "secondary.main",
    "secondary.text",
    "secondary.contrastText",
    "accent.main",
    "accent.text",
];

const KEY: &str = "themes";

/// The four colours a palette is derived from, `#RRGGBB` in capitals.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ThemeSeeds {
    pub primary: String,
    pub secondary: String,
    pub accent: String,
    /// Tints backgrounds, surfaces and borders: only its hue and saturation count.
    pub neutral: String,
}

/// Retouched tokens per mode: token path → `#RRGGBB`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ThemeOverrides {
    #[serde(default)]
    pub dark: BTreeMap<String, String>,
    #[serde(default)]
    pub light: BTreeMap<String, String>,
}

/// A stored theme: one the user made (a UUID id), or a built-in one they edited (its id).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CustomTheme {
    pub id: String,
    pub name: String,
    pub seeds: ThemeSeeds,
    #[serde(default)]
    pub overrides: ThemeOverrides,
    pub created_at: String,
    pub updated_at: String,
}

/// Everything stored about themes.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ThemeLibrary {
    /// Edited built-in themes and the user's own, by creation date.
    #[serde(default)]
    pub themes: Vec<CustomTheme>,
    /// Built-in themes the user removed.
    #[serde(default)]
    pub removed_builtins: Vec<String>,
}

impl ThemeLibrary {
    /// The ids of the themes that can be shown, in list order: built-in ones still there, then
    /// the user's own.
    pub fn available(&self) -> Vec<&str> {
        BUILTIN_THEMES
            .iter()
            .copied()
            .filter(|id| !self.removed_builtins.iter().any(|r| r == id))
            .chain(
                self.themes
                    .iter()
                    .filter(|t| !is_builtin(&t.id))
                    .map(|t| t.id.as_str()),
            )
            .collect()
    }
}

/// What the editor sends: everything but the id and the timestamps.
#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ThemeInput {
    pub name: String,
    pub seeds: ThemeSeeds,
    #[serde(default)]
    #[specta(optional)]
    pub overrides: Option<ThemeOverrides>,
}

fn is_builtin(id: &str) -> bool {
    BUILTIN_THEMES.contains(&id)
}

pub fn list(db: &Db) -> AppResult<ThemeLibrary> {
    db.read(read)
}

/// Is `id` a theme the window can show?
pub(crate) fn exists(connection: &Connection, id: &str) -> AppResult<bool> {
    Ok(read(connection)?.available().contains(&id))
}

pub fn create(db: &Db, input: ThemeInput) -> AppResult<CustomTheme> {
    db.write(|tx| {
        let mut library = read(tx)?;
        let (name, seeds, overrides) = validate(input, &library.themes, None)?;
        let at = now();
        let theme = CustomTheme {
            id: uuid::Uuid::now_v7().to_string(),
            name,
            seeds,
            overrides,
            created_at: at.clone(),
            updated_at: at,
        };
        library.themes.push(theme.clone());
        write(tx, &library)?;
        Ok(theme)
    })
}

/// Replaces a theme's name, colours and retouches. A built-in theme edited for the first time
/// gets its record here: from then on it is drawn from its seeds, like the user's own.
pub fn update(db: &Db, id: &str, input: ThemeInput) -> AppResult<CustomTheme> {
    db.write(|tx| {
        let mut library = read(tx)?;
        if !library.available().contains(&id) {
            return Err(AppError::not_found("This theme no longer exists"));
        }
        let (name, seeds, overrides) = validate(input, &library.themes, Some(id))?;
        let at = now();
        let index = match library.themes.iter().position(|t| t.id == id) {
            Some(index) => index,
            None => {
                library.themes.push(CustomTheme {
                    id: id.to_owned(),
                    name: String::new(),
                    seeds: seeds.clone(),
                    overrides: ThemeOverrides::default(),
                    created_at: at.clone(),
                    updated_at: at.clone(),
                });
                library.themes.len() - 1
            }
        };
        let theme = &mut library.themes[index];
        theme.name = name;
        theme.seeds = seeds;
        theme.overrides = overrides;
        theme.updated_at = at;
        let updated = theme.clone();
        write(tx, &library)?;
        Ok(updated)
    })
}

/// Deletes a theme, built-in ones included, and returns its record (`None` for a built-in theme
/// that was never edited) so the UI can offer to undo with [`restore`] or [`reset_builtin`].
/// The last theme cannot be deleted. When it is the active theme, the preferences move to the
/// first theme left, in the same transaction.
pub fn delete(db: &Db, id: &str) -> AppResult<Option<CustomTheme>> {
    db.write(|tx| {
        let mut library = read(tx)?;
        let available = library.available();
        if !available.contains(&id) {
            return Err(AppError::not_found("This theme no longer exists"));
        }
        if available.len() == 1 {
            return Err(AppError::validation("The last theme cannot be deleted")
                .with_fields(vec![FieldError::new("id", "last_theme")]));
        }
        let record = library
            .themes
            .iter()
            .position(|t| t.id == id)
            .map(|index| library.themes.remove(index));
        if is_builtin(id) {
            library.removed_builtins.push(id.to_owned());
        }
        write(tx, &library)?;
        let mut preferences = settings::read(tx)?;
        if preferences.theme == id {
            preferences.theme = library.available()[0].to_owned();
            settings::write(tx, &preferences)?;
        }
        Ok(record)
    })
}

/// Puts a deleted theme back as it was, id and dates included (« Annuler » after a deletion).
pub fn restore(db: &Db, theme: CustomTheme) -> AppResult<CustomTheme> {
    db.write(|tx| {
        let mut library = read(tx)?;
        let builtin = is_builtin(&theme.id);
        if !builtin && uuid::Uuid::parse_str(&theme.id).is_err() {
            return Err(AppError::validation("Invalid theme id")
                .with_fields(vec![FieldError::new("id", "invalid")]));
        }
        if library.available().contains(&theme.id.as_str()) {
            return Err(AppError::validation("This theme already exists")
                .with_fields(vec![FieldError::new("id", "taken")]));
        }
        let input = ThemeInput {
            name: theme.name,
            seeds: theme.seeds,
            overrides: Some(theme.overrides),
        };
        let (name, seeds, overrides) = validate(input, &library.themes, Some(&theme.id))?;
        let restored = CustomTheme {
            name,
            seeds,
            overrides,
            ..theme
        };
        library.removed_builtins.retain(|id| *id != restored.id);
        library.themes.retain(|t| t.id != restored.id);
        library.themes.push(restored.clone());
        library
            .themes
            .sort_by(|a, b| a.created_at.cmp(&b.created_at).then(a.id.cmp(&b.id)));
        write(tx, &library)?;
        Ok(restored)
    })
}

/// Puts a built-in theme back as shipped: listed again if it was removed, its edits dropped.
pub fn reset_builtin(db: &Db, id: &str) -> AppResult<()> {
    if !is_builtin(id) {
        return Err(AppError::not_found("This is not a built-in theme"));
    }
    db.write(|tx| {
        let mut library = read(tx)?;
        library.removed_builtins.retain(|r| r != id);
        library.themes.retain(|t| t.id != id);
        write(tx, &library)
    })
}

/// Checks and normalises an input against the stored themes (`except` is the one being edited).
fn validate(
    input: ThemeInput,
    themes: &[CustomTheme],
    except: Option<&str>,
) -> AppResult<(String, ThemeSeeds, ThemeOverrides)> {
    let mut errors = Vec::new();
    let checked = check(input, themes, except, "", &mut errors);
    if errors.is_empty() {
        Ok(checked)
    } else {
        Err(AppError::validation("Invalid theme").with_fields(errors))
    }
}

/// Checks a whole library, as a settings file brings it ([`crate::settings_file`]): each theme as
/// [`validate`] would, ids built-in or UUIDs and unique, removed built-in themes known. Problems
/// are reported under `themes.themes[i].…`.
pub(crate) fn check_library(library: ThemeLibrary, errors: &mut Vec<FieldError>) -> ThemeLibrary {
    let mut kept: Vec<CustomTheme> = Vec::new();
    for (index, theme) in library.themes.into_iter().enumerate() {
        let prefix = format!("themes.themes[{index}].");
        if !is_builtin(&theme.id) && uuid::Uuid::parse_str(&theme.id).is_err() {
            errors.push(FieldError::new(format!("{prefix}id"), "invalid").with_value(&theme.id));
            continue;
        }
        if kept.iter().any(|t| t.id == theme.id) {
            errors.push(FieldError::new(format!("{prefix}id"), "taken").with_value(&theme.id));
            continue;
        }
        let input = ThemeInput {
            name: theme.name,
            seeds: theme.seeds,
            overrides: Some(theme.overrides),
        };
        let (name, seeds, overrides) = check(input, &kept, Some(&theme.id), &prefix, errors);
        kept.push(CustomTheme {
            name,
            seeds,
            overrides,
            ..theme
        });
    }
    let mut removed_builtins = Vec::new();
    for (index, id) in library.removed_builtins.into_iter().enumerate() {
        if !is_builtin(&id) {
            errors.push(
                FieldError::new(format!("themes.removedBuiltins[{index}]"), "unknown_value")
                    .with_value(id),
            );
        } else if !removed_builtins.contains(&id) {
            removed_builtins.push(id);
        }
    }
    // A removed built-in theme has no record (deleting it drops its record).
    kept.retain(|t| !removed_builtins.contains(&t.id));
    kept.sort_by(|a, b| a.created_at.cmp(&b.created_at).then(a.id.cmp(&b.id)));
    let library = ThemeLibrary {
        themes: kept,
        removed_builtins,
    };
    if library.available().is_empty() {
        errors.push(FieldError::new("themes", "last_theme"));
    }
    library
}

/// [`validate`]'s checks, reporting under `prefix`.
fn check(
    input: ThemeInput,
    themes: &[CustomTheme],
    except: Option<&str>,
    prefix: &str,
    errors: &mut Vec<FieldError>,
) -> (String, ThemeSeeds, ThemeOverrides) {
    let name = input.name.trim().to_owned();
    let folded = name.to_lowercase();
    let reserved = BUILTIN_NAMES
        .iter()
        .filter(|(id, _)| Some(*id) != except)
        .flat_map(|(_, names)| names);
    if name.is_empty() {
        errors.push(FieldError::new(format!("{prefix}name"), "required"));
    } else if name.chars().count() > NAME_MAX {
        errors.push(FieldError::new(format!("{prefix}name"), "max_length"));
    } else if reserved.into_iter().any(|n| n.to_lowercase() == folded)
        || themes
            .iter()
            .any(|t| Some(t.id.as_str()) != except && t.name.to_lowercase() == folded)
    {
        errors.push(FieldError::new(format!("{prefix}name"), "taken"));
    }

    let mut seed = |field: &str, value: String| {
        hex(&value).unwrap_or_else(|| {
            errors.push(
                FieldError::new(format!("{prefix}seeds.{field}"), "invalid").with_value(value),
            );
            String::new()
        })
    };
    let seeds = ThemeSeeds {
        primary: seed("primary", input.seeds.primary),
        secondary: seed("secondary", input.seeds.secondary),
        accent: seed("accent", input.seeds.accent),
        neutral: seed("neutral", input.seeds.neutral),
    };

    let overrides = input.overrides.unwrap_or_default();
    let mut mode = |mode: &str, tokens: BTreeMap<String, String>| {
        let mut kept = BTreeMap::new();
        for (token, value) in tokens {
            let path = format!("{prefix}overrides.{mode}.{token}");
            if !TOKENS.contains(&token.as_str()) {
                errors.push(FieldError::new(path, "unknown_value").with_value(token));
            } else if let Some(value) = hex(&value) {
                kept.insert(token, value);
            } else {
                errors.push(FieldError::new(path, "invalid").with_value(value));
            }
        }
        kept
    };
    let overrides = ThemeOverrides {
        dark: mode("dark", overrides.dark),
        light: mode("light", overrides.light),
    };

    (name, seeds, overrides)
}

/// `#RRGGBB` in capitals, or `None`.
fn hex(value: &str) -> Option<String> {
    let digits = value.strip_prefix('#')?;
    (digits.len() == 6 && digits.chars().all(|c| c.is_ascii_hexdigit()))
        .then(|| format!("#{}", digits.to_ascii_uppercase()))
}

pub(crate) fn read(connection: &Connection) -> AppResult<ThemeLibrary> {
    let stored: Option<String> = connection
        .query_row(
            "select value_json from settings where key = ?1",
            [KEY],
            |row| row.get(0),
        )
        .optional()?;
    // As with the preferences: a value that no longer parses is logged and read as the shipped
    // themes alone, rather than locking the user out over colours. It stays in the file until
    // the next save.
    Ok(stored
        .and_then(|json| match serde_json::from_str(&json) {
            Ok(library) => Some(library),
            Err(error) => {
                tracing::warn!(%error, "stored themes unreadable, ignoring them");
                None
            }
        })
        .unwrap_or_default())
}

pub(crate) fn write(connection: &Connection, library: &ThemeLibrary) -> AppResult<()> {
    connection.execute(
        "insert into settings (key, value_json) values (?1, ?2)
         on conflict (key) do update set value_json = excluded.value_json",
        rusqlite::params![KEY, serde_json::to_string(library)?],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ErrorCode;
    use crate::settings::SettingsPatch;

    fn db() -> (tempfile::TempDir, Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("t.sqlite")).unwrap();
        (dir, db)
    }

    fn input(name: &str) -> ThemeInput {
        ThemeInput {
            name: name.into(),
            seeds: ThemeSeeds {
                primary: "#c8323c".into(),
                secondary: "#8A4B2E".into(),
                accent: "#F2D25C".into(),
                neutral: "#2A1416".into(),
            },
            overrides: None,
        }
    }

    fn fields(error: AppError) -> Vec<(String, String)> {
        assert_eq!(error.code, ErrorCode::Validation);
        error.fields.into_iter().map(|f| (f.path, f.code)).collect()
    }

    fn activate(db: &Db, id: &str) -> AppResult<settings::Settings> {
        settings::update(
            db,
            SettingsPatch {
                theme: Some(id.into()),
                ..Default::default()
            },
        )
    }

    #[test]
    fn create_list_update_and_survive_a_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.sqlite");
        let created = {
            let db = Db::open(&path).unwrap();
            assert_eq!(list(&db).unwrap(), ThemeLibrary::default());
            let created = create(&db, input("  Écarlate ")).unwrap();
            assert_eq!(created.name, "Écarlate", "the name is trimmed");
            assert_eq!(
                created.seeds.primary, "#C8323C",
                "colours are stored in capitals"
            );
            created
        };
        let db = Db::open(&path).unwrap();
        assert_eq!(list(&db).unwrap().themes, vec![created.clone()]);

        let mut changed = input("Écarlate");
        changed.seeds.accent = "#ffffff".into();
        changed.overrides = Some(ThemeOverrides {
            light: BTreeMap::from([("accent.text".into(), "#8a6414".into())]),
            ..Default::default()
        });
        let updated = update(&db, &created.id, changed).unwrap();
        assert_eq!(updated.id, created.id);
        assert_eq!(updated.created_at, created.created_at);
        assert_eq!(updated.seeds.accent, "#FFFFFF");
        assert_eq!(updated.overrides.light["accent.text"], "#8A6414");
        assert_eq!(list(&db).unwrap().themes, vec![updated]);
    }

    #[test]
    fn names_are_unique_whatever_the_case_built_in_names_included() {
        let (_dir, db) = db();
        let first = create(&db, input("Forêt")).unwrap();
        assert_eq!(
            fields(create(&db, input("FORÊT")).unwrap_err()),
            [("name".into(), "taken".into())]
        );
        for builtin in ["magicien sombre", "Blue-Eyes White Dragon"] {
            assert_eq!(
                fields(create(&db, input(builtin)).unwrap_err()),
                [("name".into(), "taken".into())]
            );
        }
        // Keeping its own name, or changing its case, is not a clash.
        update(&db, &first.id, input("forêt")).unwrap();
        assert_eq!(
            fields(create(&db, input("   ")).unwrap_err()),
            [("name".into(), "required".into())]
        );
        assert_eq!(
            fields(create(&db, input(&"x".repeat(33))).unwrap_err()),
            [("name".into(), "max_length".into())]
        );
        create(&db, input(&"é".repeat(32))).unwrap();
    }

    #[test]
    fn colours_and_overrides_are_checked() {
        let (_dir, db) = db();
        let mut bad = input("Néon");
        bad.seeds.primary = "C8323C".into();
        bad.seeds.neutral = "#12345".into();
        bad.overrides = Some(ThemeOverrides {
            dark: BTreeMap::from([
                ("success.main".into(), "#000000".into()),
                ("text.primary".into(), "white".into()),
            ]),
            ..Default::default()
        });
        assert_eq!(
            fields(create(&db, bad).unwrap_err()),
            [
                ("seeds.primary".into(), "invalid".into()),
                ("seeds.neutral".into(), "invalid".into()),
                ("overrides.dark.success.main".into(), "unknown_value".into()),
                ("overrides.dark.text.primary".into(), "invalid".into()),
            ]
        );
        assert!(list(&db).unwrap().themes.is_empty(), "nothing is stored");
    }

    #[test]
    fn a_custom_theme_can_be_made_active_and_deleting_it_falls_back() {
        let (_dir, db) = db();
        let theme = create(&db, input("Écarlate")).unwrap();
        let other = create(&db, input("Forêt")).unwrap();
        assert_eq!(activate(&db, &theme.id).unwrap().theme, theme.id);

        // Deleting another theme leaves the preference alone.
        delete(&db, &other.id).unwrap();
        assert_eq!(settings::get(&db).unwrap().theme, theme.id);

        let deleted = delete(&db, &theme.id).unwrap();
        assert_eq!(deleted.as_ref(), Some(&theme));
        assert_eq!(settings::get(&db).unwrap().theme, "darkMagician");
        assert_eq!(
            delete(&db, &theme.id).unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(
            activate(&db, &theme.id).unwrap_err().code,
            ErrorCode::Validation,
            "a deleted theme cannot be made active"
        );

        // « Annuler »: the same theme comes back, in its place.
        restore(&db, other.clone()).unwrap();
        assert_eq!(restore(&db, theme.clone()).unwrap(), theme);
        assert_eq!(list(&db).unwrap().themes, vec![theme.clone(), other]);
        assert_eq!(
            fields(restore(&db, theme.clone()).unwrap_err()),
            [("id".into(), "taken".into())]
        );
        assert_eq!(activate(&db, &theme.id).unwrap().theme, theme.id);
    }

    #[test]
    fn built_in_themes_can_be_edited_removed_and_put_back() {
        let (_dir, db) = db();
        // Editing keeps the id; the built-in theme may keep or change its own name.
        let edited = update(&db, "darkMagician", input("Magicien Sombre")).unwrap();
        assert_eq!(edited.id, "darkMagician");
        assert_eq!(edited.seeds.primary, "#C8323C");
        assert_eq!(
            fields(update(&db, "darkMagician", input("Dragon Blanc aux Yeux Bleus")).unwrap_err()),
            [("name".into(), "taken".into())],
            "the other built-in theme's name stays reserved"
        );
        update(&db, "darkMagician", input("Arcane")).unwrap();
        assert_eq!(
            fields(create(&db, input("Magicien Sombre")).unwrap_err()),
            [("name".into(), "taken".into())],
            "a built-in name stays reserved after a rename, so putting it back never clashes"
        );

        // Removing the active built-in theme moves the preference to the first theme left.
        activate(&db, "darkMagician").unwrap();
        let record = delete(&db, "darkMagician").unwrap();
        assert_eq!(record.map(|t| t.name).as_deref(), Some("Arcane"));
        assert_eq!(settings::get(&db).unwrap().theme, "blueEyes");
        assert_eq!(list(&db).unwrap().removed_builtins, ["darkMagician"]);
        assert_eq!(
            update(&db, "darkMagician", input("Arcane"))
                .unwrap_err()
                .code,
            ErrorCode::NotFound,
            "a removed theme cannot be edited"
        );

        // The last theme left cannot go.
        assert_eq!(
            fields(delete(&db, "blueEyes").unwrap_err()),
            [("id".into(), "last_theme".into())]
        );
        let mine = create(&db, input("Forêt")).unwrap();
        assert_eq!(
            delete(&db, "blueEyes").unwrap(),
            None,
            "never edited: no record"
        );
        assert_eq!(settings::get(&db).unwrap().theme, mine.id);

        // Put back as shipped: listed again, edits dropped.
        reset_builtin(&db, "blueEyes").unwrap();
        reset_builtin(&db, "darkMagician").unwrap();
        let library = list(&db).unwrap();
        assert!(library.removed_builtins.is_empty());
        assert_eq!(library.themes, vec![mine.clone()]);
        assert_eq!(
            library.available(),
            ["darkMagician", "blueEyes", mine.id.as_str()]
        );
        assert_eq!(
            reset_builtin(&db, &mine.id).unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn undoing_the_removal_of_an_edited_built_in_theme_brings_its_edits_back() {
        let (_dir, db) = db();
        let edited = update(&db, "blueEyes", input("Glacier")).unwrap();
        let record = delete(&db, "blueEyes").unwrap().unwrap();
        assert_eq!(restore(&db, record).unwrap(), edited);
        let library = list(&db).unwrap();
        assert!(library.removed_builtins.is_empty());
        assert_eq!(library.themes, vec![edited]);
    }

    #[test]
    fn unknown_ids_are_not_found() {
        let (_dir, db) = db();
        assert_eq!(
            update(&db, "nope", input("X")).unwrap_err().code,
            ErrorCode::NotFound
        );
        assert_eq!(delete(&db, "nope").unwrap_err().code, ErrorCode::NotFound);
    }
}
