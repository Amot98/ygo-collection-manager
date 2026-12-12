//! User preferences, stored in the database so they survive the WebView's storage being cleared
//! and travel with the data folder.

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::decks::sheet::DeckSheetPlayer;
use crate::error::{AppError, AppResult, FieldError};
use crate::storage::Db;
use crate::themes::{self, DEFAULT_THEME};
use crate::{backup, scan};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum UiLanguage {
    Fr,
    En,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum CardLanguage {
    En,
    Fr,
    De,
    It,
    Es,
    Pt,
}

impl CardLanguage {
    /// The language tag translations are stored under (`en` is the cards' own text).
    pub fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Fr => "fr",
            Self::De => "de",
            Self::It => "it",
            Self::Es => "es",
            Self::Pt => "pt",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Dark,
    Light,
}

/// How a statistic of the collection is drawn (D18).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum ChartKind {
    /// Horizontal bars, one line per part.
    #[default]
    Bars,
    /// Vertical bars side by side.
    Columns,
    /// A ring divided into the parts, with its legend.
    Pie,
}

/// The chart each statistic of Ma collection › Statistiques is drawn as. A statistic absent from
/// what was stored reads as bars.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct StatsCharts {
    pub rarity: ChartKind,
    pub language: ChartKind,
    pub condition: ChartKind,
    pub set: ChartKind,
    pub archetype: ChartKind,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub ui_language: UiLanguage,
    pub card_language: CardLanguage,
    /// A built-in theme (`darkMagician`, `blueEyes`) or the id of a custom theme ([`themes`]).
    pub theme: String,
    pub mode: ThemeMode,
    /// The card form's remembered values ("Enregistrer les paramètres").
    pub form_preset: Option<FormPreset>,
    pub welcome_seen: bool,
    /// Look for a new version at start-up (D8). On unless turned off; preferences stored before
    /// the field existed read as on.
    #[serde(default = "enabled")]
    pub check_updates: bool,
    /// The folder the collection is backed up to as CSV ([`crate::backup`]); `None`: off.
    #[serde(default)]
    pub backup_dir: Option<String>,
    /// The folder whose new photos are recognised and wait to be added ([`crate::scan`]);
    /// `None`: off. Of this computer only: not in the exported settings file.
    #[serde(default)]
    pub scan_dir: Option<String>,
    /// Bars for every statistic unless chosen otherwise.
    #[serde(default)]
    pub stats_charts: StatsCharts,
    /// The point cap the deck builder's Genesys check compares a deck with (100 unless chosen
    /// otherwise; 0 is a format too).
    #[serde(default = "genesys_cap")]
    pub genesys_cap: u32,
    /// How far, in percent either way, a card of the collection must move between two price
    /// updates to be announced ([`crate::prices::moves`]). 10 unless chosen otherwise.
    #[serde(default = "price_alert_percent")]
    pub price_alert_percent: u32,
    /// The player written on tournament deck sheets, remembered from the last one filled
    /// ([`crate::decks::sheet`]). Of this computer only: not in the exported settings file.
    #[serde(default)]
    pub deck_sheet_player: Option<DeckSheetPlayer>,
}

fn enabled() -> bool {
    true
}

/// Genesys' standard cap.
pub const GENESYS_CAP: u32 = 100;
/// The highest cap accepted: far above any list's total.
pub const GENESYS_CAP_MAX: u32 = 10_000;

fn genesys_cap() -> u32 {
    GENESYS_CAP
}

/// The price alert threshold unless chosen otherwise, and the range accepted.
pub const PRICE_ALERT_PERCENT: u32 = 10;
pub const PRICE_ALERT_PERCENT_MIN: u32 = 1;
pub const PRICE_ALERT_PERCENT_MAX: u32 = 1_000;

fn price_alert_percent() -> u32 {
    PRICE_ALERT_PERCENT
}

impl Default for Settings {
    /// The defaults: French interface, cards in the interface language, dark Dark Magician.
    fn default() -> Self {
        Self {
            ui_language: UiLanguage::Fr,
            card_language: CardLanguage::Fr,
            theme: DEFAULT_THEME.to_owned(),
            mode: ThemeMode::Dark,
            form_preset: None,
            welcome_seen: false,
            check_updates: true,
            backup_dir: None,
            scan_dir: None,
            stats_charts: StatsCharts::default(),
            genesys_cap: GENESYS_CAP,
            price_alert_percent: PRICE_ALERT_PERCENT,
            deck_sheet_player: None,
        }
    }
}

/// What the card form remembers between cards: everything but the card itself (`name`
/// and `passcode`). Values are the wire vocabulary (`"EN"`, `"ULTRA_RARE"`, `"NM"`); the
/// form validates them when it applies the preset, so an outdated preset degrades to defaults.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct FormPreset {
    pub language: Option<String>,
    pub quantity: Option<u32>,
    pub set: Option<String>,
    pub rarity: Option<String>,
    pub condition: Option<String>,
    pub archetype: Option<String>,
    pub first_edition: Option<bool>,
    pub price_cents: Option<u32>,
    pub comment: Option<String>,
}

/// A partial update: absent fields are left alone. `formPreset: null` clears the preset.
#[derive(Debug, Clone, Default, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub ui_language: Option<UiLanguage>,
    pub card_language: Option<CardLanguage>,
    /// Refused unless it names a built-in theme or an existing custom theme.
    pub theme: Option<String>,
    pub mode: Option<ThemeMode>,
    #[serde(default, with = "double_option")]
    #[specta(optional, type = Option<FormPreset>)]
    pub form_preset: Option<Option<FormPreset>>,
    pub welcome_seen: Option<bool>,
    pub check_updates: Option<bool>,
    /// A folder that exists, or `null` to turn automatic backup off.
    #[serde(default, with = "double_option")]
    #[specta(optional, type = Option<String>)]
    pub backup_dir: Option<Option<String>>,
    /// A folder that exists, or `null` to stop watching one. Choosing a folder starts from its
    /// next photos: those already there are never read.
    #[serde(default, with = "double_option")]
    #[specta(optional, type = Option<String>)]
    pub scan_dir: Option<Option<String>>,
    /// Replaces every statistic's chart at once.
    pub stats_charts: Option<StatsCharts>,
    /// 0–10 000.
    pub genesys_cap: Option<u32>,
    /// 1–1 000.
    pub price_alert_percent: Option<u32>,
    /// The player to write on the next deck sheet; `null` forgets it. Not checked here: the
    /// sheet refuses what it cannot write.
    #[serde(default, with = "double_option")]
    #[specta(optional, type = Option<DeckSheetPlayer>)]
    pub deck_sheet_player: Option<Option<DeckSheetPlayer>>,
}

const KEY: &str = "preferences";

pub fn get(db: &Db) -> AppResult<Settings> {
    db.read(read)
}

pub fn update(db: &Db, patch: SettingsPatch) -> AppResult<Settings> {
    db.write(|tx| {
        let mut settings = read(tx)?;
        if let Some(theme) = &patch.theme
            && !themes::exists(tx, theme)?
        {
            return Err(AppError::validation("Unknown theme").with_fields(vec![
                FieldError::new("theme", "unknown_value").with_value(theme),
            ]));
        }
        if let Some(Some(dir)) = &patch.backup_dir {
            backup::validate_dir(dir)?;
        }
        if let Some(Some(dir)) = &patch.scan_dir {
            scan::validate_dir(dir)?;
        }
        if let Some(cap) = patch.genesys_cap
            && cap > GENESYS_CAP_MAX
        {
            return Err(
                AppError::validation("Genesys cap out of range").with_fields(vec![
                    FieldError::new("genesysCap", "max").with_value(GENESYS_CAP_MAX.to_string()),
                ]),
            );
        }
        if let Some(percent) = patch.price_alert_percent
            && !(PRICE_ALERT_PERCENT_MIN..=PRICE_ALERT_PERCENT_MAX).contains(&percent)
        {
            let (code, bound) = if percent < PRICE_ALERT_PERCENT_MIN {
                ("min", PRICE_ALERT_PERCENT_MIN)
            } else {
                ("max", PRICE_ALERT_PERCENT_MAX)
            };
            return Err(
                AppError::validation("Price alert threshold out of range").with_fields(vec![
                    FieldError::new("priceAlertPercent", code).with_value(bound.to_string()),
                ]),
            );
        }
        if let Some(value) = patch.ui_language {
            settings.ui_language = value;
        }
        if let Some(value) = patch.card_language {
            settings.card_language = value;
        }
        if let Some(value) = patch.theme {
            settings.theme = value;
        }
        if let Some(value) = patch.mode {
            settings.mode = value;
        }
        if let Some(value) = patch.form_preset {
            settings.form_preset = value;
        }
        if let Some(value) = patch.welcome_seen {
            settings.welcome_seen = value;
        }
        if let Some(value) = patch.check_updates {
            settings.check_updates = value;
        }
        if let Some(value) = patch.backup_dir {
            settings.backup_dir = value;
        }
        if let Some(value) = patch.scan_dir {
            if value.is_some() && value != settings.scan_dir {
                scan::forget(tx, value.as_deref().unwrap_or_default())?;
            }
            settings.scan_dir = value;
        }
        if let Some(value) = patch.stats_charts {
            settings.stats_charts = value;
        }
        if let Some(value) = patch.genesys_cap {
            settings.genesys_cap = value;
        }
        if let Some(value) = patch.price_alert_percent {
            settings.price_alert_percent = value;
        }
        if let Some(value) = patch.deck_sheet_player {
            settings.deck_sheet_player = value;
        }
        write(tx, &settings)?;
        Ok(settings)
    })
}

pub(crate) fn write(connection: &Connection, settings: &Settings) -> AppResult<()> {
    connection.execute(
        "insert into settings (key, value_json) values (?1, ?2)
         on conflict (key) do update set value_json = excluded.value_json",
        params![KEY, serde_json::to_string(settings)?],
    )?;
    Ok(())
}

pub(crate) fn read(connection: &Connection) -> AppResult<Settings> {
    let stored: Option<String> = connection
        .query_row(
            "select value_json from settings where key = ?1",
            [KEY],
            |row| row.get(0),
        )
        .optional()?;
    // A value an older or newer build wrote that no longer parses falls back to defaults rather
    // than locking the user out of the application over a preference.
    Ok(stored
        .and_then(|json| match serde_json::from_str(&json) {
            Ok(settings) => Some(settings),
            Err(error) => {
                tracing::warn!(%error, "stored preferences unreadable, using defaults");
                None
            }
        })
        .unwrap_or_default())
}

/// Distinguishes `"formPreset": null` (clear) from an absent key (keep).
mod double_option {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
    where
        T: Deserialize<'de>,
        D: Deserializer<'de>,
    {
        Option::<T>::deserialize(deserializer).map(Some)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> (tempfile::TempDir, Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("t.sqlite")).unwrap();
        (dir, db)
    }

    #[test]
    fn preferences_stored_before_check_updates_existed_read_it_as_on() {
        let stored = r#"{"uiLanguage":"en","cardLanguage":"fr","theme":"blueEyes","mode":"light","welcomeSeen":true}"#;
        let settings: Settings = serde_json::from_str(stored).unwrap();
        assert!(settings.check_updates);
        assert_eq!(settings.ui_language, UiLanguage::En);
        assert_eq!(
            settings.stats_charts,
            StatsCharts::default(),
            "every chart as bars"
        );

        let partial: StatsCharts = serde_json::from_str(r#"{"set":"pie"}"#).unwrap();
        assert_eq!(
            partial,
            StatsCharts {
                set: ChartKind::Pie,
                ..Default::default()
            },
            "a statistic left out reads as bars"
        );
        assert_eq!(settings.genesys_cap, GENESYS_CAP);
    }

    #[test]
    fn defaults_then_partial_updates() {
        let (_dir, db) = db();
        assert_eq!(get(&db).unwrap(), Settings::default());

        let patch: SettingsPatch =
            serde_json::from_str(r#"{"mode":"light","formPreset":{"language":"EN"}}"#).unwrap();
        let updated = update(&db, patch).unwrap();
        assert_eq!(updated.mode, ThemeMode::Light);
        assert_eq!(updated.theme, "darkMagician");
        assert!(updated.form_preset.is_some());

        let keep: SettingsPatch = serde_json::from_str(r#"{"theme":"blueEyes"}"#).unwrap();
        assert!(
            update(&db, keep).unwrap().form_preset.is_some(),
            "an absent key keeps the preset"
        );

        let unknown: SettingsPatch = serde_json::from_str(r#"{"theme":"nope"}"#).unwrap();
        assert_eq!(
            update(&db, unknown).unwrap_err().code,
            crate::ErrorCode::Validation,
            "a theme that does not exist is refused"
        );

        let charts: SettingsPatch = serde_json::from_str(
            r#"{"statsCharts":{"rarity":"pie","language":"columns","condition":"bars","set":"bars","archetype":"pie"}}"#,
        )
        .unwrap();
        let charted = update(&db, charts).unwrap();
        assert_eq!(charted.stats_charts.rarity, ChartKind::Pie);
        assert_eq!(charted.stats_charts.language, ChartKind::Columns);
        assert_eq!(get(&db).unwrap().stats_charts, charted.stats_charts, "kept");
        let cap: SettingsPatch = serde_json::from_str(r#"{"genesysCap":0}"#).unwrap();
        assert_eq!(
            update(&db, cap).unwrap().genesys_cap,
            0,
            "a zero-point format"
        );
        let too_high: SettingsPatch = serde_json::from_str(r#"{"genesysCap":10001}"#).unwrap();
        assert_eq!(
            update(&db, too_high).unwrap_err().code,
            crate::ErrorCode::Validation
        );

        let clear: SettingsPatch = serde_json::from_str(r#"{"formPreset":null}"#).unwrap();
        let cleared = update(&db, clear).unwrap();
        assert!(cleared.form_preset.is_none());
        assert_eq!(get(&db).unwrap(), cleared);
    }
}
