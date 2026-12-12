//! The official deck sheet of a tournament: the PDF Konami publishes for European events (French
//! or English), filled from a deck — the player, the Main Deck in Monsters, Spells and Traps, the
//! Extra and Side Decks, each card once with its count, the totals.
//!
//! The sheet is Konami's own file, downloaded the first time it is needed and kept in
//! `sheets/` of the data folder; ygo never ships or redraws it. A file that no longer looks like
//! the sheet it knows (Konami published a new one) is refused with `DECK_SHEET_UNKNOWN` rather
//! than filled at the wrong places.

mod helvetica;
mod layout;
mod pdf;

use std::path::Path;

use lopdf::Document;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::settings::CardLanguage;
use crate::storage::Db;
use crate::vocabulary::Frame;

use super::rules::{EXTRA_MAX, MAIN_MAX, SIDE_MAX};

/// The language of the sheet, which is also the language its card names are written in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum DeckSheetLanguage {
    Fr,
    En,
}

impl DeckSheetLanguage {
    fn cards(self) -> CardLanguage {
        match self {
            Self::Fr => CardLanguage::Fr,
            Self::En => CardLanguage::En,
        }
    }
}

/// Who plays the deck, as the sheet asks it. Every field may be empty: the player writes it by
/// hand then.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeckSheetPlayer {
    /// 0–64 characters each.
    pub first_name: String,
    pub last_name: String,
    /// The Konami player id (COSSY ID): digits only, 10 at most.
    pub player_id: String,
    /// 0–64 characters. Asked by the French sheet only.
    pub country: String,
}

/// What the window sends to fill a sheet.
#[derive(Debug, Clone, PartialEq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeckSheetInput {
    pub language: DeckSheetLanguage,
    pub player: DeckSheetPlayer,
    /// 0–64 characters. Asked by the English sheet only.
    #[serde(default)]
    #[specta(optional)]
    pub event: String,
    /// `YYYY-MM-DD`; absent: left blank. Asked by the English sheet only.
    #[serde(default)]
    #[specta(optional)]
    pub date: Option<String>,
    /// Passcodes, one per copy, as a deck holds them.
    pub main: Vec<u32>,
    pub extra: Vec<u32>,
    pub side: Vec<u32>,
}

/// The longest name, country or event accepted.
pub const TEXT_MAX: usize = 64;
pub const PLAYER_ID_MAX: usize = 10;

/// A card on the sheet: its name in the sheet's language and the copies played.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Line {
    pub count: u32,
    pub name: String,
}

/// Everything written on a sheet.
#[derive(Debug, Clone, Default, PartialEq)]
pub(super) struct SheetContent {
    pub player: DeckSheetPlayer,
    pub event: String,
    /// `(year, month, day)`.
    pub date: Option<(i32, u8, u8)>,
    pub monsters: Vec<Line>,
    pub spells: Vec<Line>,
    pub traps: Vec<Line>,
    pub extra: Vec<Line>,
    pub side: Vec<Line>,
}

impl SheetContent {
    fn last_initial(&self) -> String {
        self.player
            .last_name
            .trim()
            .chars()
            .next()
            .map(|c| c.to_uppercase().collect())
            .unwrap_or_default()
    }

    fn main_total(&self) -> String {
        match [&self.monsters, &self.spells, &self.traps]
            .iter()
            .flat_map(|lines| lines.iter())
            .map(|l| l.count)
            .sum::<u32>()
        {
            0 => String::new(),
            n => n.to_string(),
        }
    }
}

/// Fills the sheet with the deck and writes it to `path`. `template` gives Konami's file (from
/// the data folder, downloaded the first time); it is asked only once the deck fits the sheet.
pub fn write(
    db: &Db,
    input: DeckSheetInput,
    path: &Path,
    template: impl FnOnce(DeckSheetLanguage) -> AppResult<Document>,
) -> AppResult<()> {
    let content = content(db, &input)?;
    let mut doc = template(input.language)?;
    pdf::fill(&mut doc, &layout::slots(input.language, &content)).map_err(|message| {
        tracing::warn!(%message, "deck sheet not filled");
        unknown_sheet(message)
    })?;
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes)
        .map_err(|e| AppError::internal(format!("Deck sheet not written: {e}")))?;
    std::fs::write(path, bytes)?;
    Ok(())
}

/// Konami's sheet: from `dir` when it was downloaded before, downloaded by `download` otherwise
/// (or when the copy kept no longer reads as the sheet), then kept in `dir`.
pub fn template(
    dir: &Path,
    language: DeckSheetLanguage,
    download: impl FnOnce(&str) -> Result<Vec<u8>, String>,
) -> AppResult<Document> {
    let file = layout::file_name(language);
    let kept = dir.join(file);
    if let Ok(bytes) = std::fs::read(&kept) {
        match recognise(&bytes, language) {
            Ok(doc) => return Ok(doc),
            Err(message) => {
                tracing::warn!(%message, file, "kept deck sheet unreadable, downloading it again");
            }
        }
    }
    let bytes = download(file).map_err(|message| {
        tracing::warn!(%message, "deck sheet not downloaded");
        AppError::new(ErrorCode::UpstreamUnavailable, message)
    })?;
    let doc = recognise(&bytes, language).map_err(|message| {
        tracing::warn!(%message, file, "downloaded deck sheet not recognised");
        unknown_sheet(message)
    })?;
    std::fs::create_dir_all(dir)?;
    let scratch = dir.join(format!("{file}-{}.tmp", uuid::Uuid::new_v4()));
    let saved = std::fs::write(&scratch, &bytes).and_then(|()| std::fs::rename(&scratch, &kept));
    if let Err(error) = saved {
        let _ = std::fs::remove_file(&scratch);
        // The sheet is filled all the same; it is downloaded again next time.
        tracing::warn!(%error, file, "deck sheet not kept");
    }
    Ok(doc)
}

fn unknown_sheet(message: impl Into<String>) -> AppError {
    AppError::new(
        ErrorCode::DeckSheetUnknown,
        format!(
            "Konami's deck sheet is not the one this version fills: {}",
            message.into()
        ),
    )
}

/// The file as a sheet this version knows where to write in, or why not.
fn recognise(bytes: &[u8], language: DeckSheetLanguage) -> Result<Document, String> {
    let doc = Document::load_mem(bytes).map_err(|e| format!("not a PDF: {e}"))?;
    let page = pdf::page(&doc)?;
    let fields = pdf::fields(&doc, page);
    match language {
        DeckSheetLanguage::En => {
            if let Some(missing) = layout::english_fields()
                .into_iter()
                .find(|name| !fields.contains_key(&name.to_lowercase()))
            {
                return Err(format!("no field « {missing} »"));
            }
        }
        DeckSheetLanguage::Fr => {
            let (w, h) = pdf::page_size(&doc, page)?;
            if !fields.is_empty() || (w - 595.2).abs() > 1.0 || (h - 841.68).abs() > 1.0 {
                return Err(format!("a {w}×{h} page with {} fields", fields.len()));
            }
            let text = doc.extract_text(&[1]).unwrap_or_default();
            if !["Cartes Monstre", "COSSY ID", "Side Deck"]
                .iter()
                .all(|label| text.contains(label))
            {
                return Err("its labels are not the French sheet's".into());
            }
        }
    }
    Ok(doc)
}

/// Checks the input and reads the cards: refused before anything is downloaded.
fn content(db: &Db, input: &DeckSheetInput) -> AppResult<SheetContent> {
    let mut errors = Vec::new();
    let texts = [
        ("player.firstName", &input.player.first_name),
        ("player.lastName", &input.player.last_name),
        ("player.country", &input.player.country),
        ("event", &input.event),
    ];
    for (path, value) in texts {
        if value.trim().chars().count() > TEXT_MAX {
            errors.push(FieldError::new(path, "too_long").with_value(TEXT_MAX.to_string()));
        }
    }
    let id = input.player.player_id.trim();
    if id.len() > PLAYER_ID_MAX || !id.bytes().all(|b| b.is_ascii_digit()) {
        errors.push(
            FieldError::new("player.playerId", "invalid").with_value(PLAYER_ID_MAX.to_string()),
        );
    }
    let date = match input
        .date
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty())
    {
        None => None,
        Some(text) => {
            let format = time::macros::format_description!("[year]-[month]-[day]");
            match time::Date::parse(text, &format) {
                Ok(d) => Some((d.year(), u8::from(d.month()), d.day())),
                Err(_) => {
                    errors.push(FieldError::new("date", "invalid").with_value(text));
                    None
                }
            }
        }
    };
    for (path, list, max) in [
        ("main", &input.main, MAIN_MAX),
        ("extra", &input.extra, EXTRA_MAX),
        ("side", &input.side, SIDE_MAX),
    ] {
        if list.len() > max {
            errors.push(FieldError::new(path, "too_many").with_value(max.to_string()));
        }
    }
    if !errors.is_empty() {
        return Err(
            AppError::validation("The deck sheet cannot be filled with these values")
                .with_fields(errors),
        );
    }

    let lang = input.language.cards().code();
    let mut content = SheetContent {
        player: input.player.clone(),
        event: input.event.clone(),
        date,
        ..Default::default()
    };
    db.read(|conn| {
        let mut card = conn.prepare_cached(
            "select coalesce(t.name, c.name), c.frame from cards c
             left join card_translations t on t.passcode = c.passcode and t.lang = ?1
             where c.passcode = ?2",
        )?;
        for (zone, list) in [
            ("main", &input.main),
            ("extra", &input.extra),
            ("side", &input.side),
        ] {
            for (i, &passcode) in list.iter().enumerate() {
                let found: Option<(String, Frame)> = card
                    .query_row(params![lang, passcode], |row| {
                        Ok((row.get(0)?, row.get(1)?))
                    })
                    .optional()?;
                let Some((name, frame)) = found else {
                    errors.push(
                        FieldError::new(format!("{zone}[{i}]"), "unknown_card")
                            .with_value(passcode.to_string()),
                    );
                    continue;
                };
                let lines = match (zone, frame) {
                    ("main", Frame::SPELL) => &mut content.spells,
                    ("main", Frame::TRAP) => &mut content.traps,
                    ("main", _) => &mut content.monsters,
                    ("extra", _) => &mut content.extra,
                    _ => &mut content.side,
                };
                // Each card once, where its first copy is; alternative artworks of a card share
                // its name and its line.
                match lines.iter_mut().find(|l| l.name == name) {
                    Some(line) => line.count += 1,
                    None => lines.push(Line { count: 1, name }),
                }
            }
        }
        Ok(())
    })?;

    let rows = layout::capacity(input.language);
    for (path, lines, max) in [
        ("monsters", &content.monsters, rows.main),
        ("spells", &content.spells, rows.main),
        ("traps", &content.traps, rows.main),
        ("extra", &content.extra, rows.extra_side),
        ("side", &content.side, rows.extra_side),
    ] {
        if lines.len() > max {
            errors.push(FieldError::new(path, "too_many_lines").with_value(max.to_string()));
        }
    }
    if !errors.is_empty() {
        return Err(AppError::validation("The deck does not fit the sheet").with_fields(errors));
    }
    Ok(content)
}

#[cfg(test)]
mod tests;
