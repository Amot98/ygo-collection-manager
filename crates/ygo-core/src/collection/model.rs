//! A row of the collection, what a client sends to create or replace one, and its validation.

use rusqlite::Row;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::error::FieldError;
use crate::vocabulary::{CollectionRarity, Condition, Language};

pub const NAME_MAX: usize = 100;
pub const SET_MAX: usize = 8;
pub const TEXT_MAX: usize = 100;

/// One physical printing the user owns, `quantity` times.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollectionCard {
    pub id: String,
    pub passcode: u32,
    pub name: String,
    pub language: Language,
    pub quantity: u32,
    pub set: String,
    pub rarity: CollectionRarity,
    pub first_edition: bool,
    pub condition: Condition,
    pub archetype: Option<String>,
    /// Unit price chosen by the user, in cents.
    pub price_cents: u32,
    pub comment: Option<String>,
    /// Incremented by every write; `update_card` refuses a stale one.
    pub version: u32,
    pub created_at: String,
    pub updated_at: String,
}

pub(crate) const CARD_COLUMNS: &str = "id, passcode, name, language, quantity, set_code, rarity, first_edition, condition, archetype, price_cents, comment, version, created_at, updated_at";

impl CollectionCard {
    /// Reads a row selected with [`CARD_COLUMNS`], in that order.
    pub(crate) fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            id: row.get(0)?,
            passcode: row.get(1)?,
            name: row.get(2)?,
            language: row.get(3)?,
            quantity: row.get(4)?,
            set: row.get(5)?,
            rarity: row.get(6)?,
            first_edition: row.get(7)?,
            condition: row.get(8)?,
            archetype: row.get(9)?,
            price_cents: row.get(10)?,
            comment: row.get(11)?,
            version: row.get(12)?,
            created_at: row.get(13)?,
            updated_at: row.get(14)?,
        })
    }

    /// The six columns of `uk_collection_cards_printing` (with the collection).
    pub fn printing(&self) -> Printing {
        Printing {
            passcode: self.passcode,
            language: self.language,
            set: self.set.clone(),
            rarity: self.rarity,
            first_edition: self.first_edition,
            condition: self.condition,
        }
    }

    /// Same card content, ignoring bookkeeping (`version`, `updated_at`): what decides whether a
    /// write changed anything worth journalling.
    pub fn same_content(&self, other: &Self) -> bool {
        self.passcode == other.passcode
            && self.name == other.name
            && self.language == other.language
            && self.quantity == other.quantity
            && self.set == other.set
            && self.rarity == other.rarity
            && self.first_edition == other.first_edition
            && self.condition == other.condition
            && self.archetype == other.archetype
            && self.price_cents == other.price_cents
            && self.comment == other.comment
    }
}

/// The identity of a physical printing: one row per printing per collection.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Printing {
    pub passcode: u32,
    pub language: Language,
    pub set: String,
    pub rarity: CollectionRarity,
    pub first_edition: bool,
    pub condition: Condition,
}

/// What the client sends to add a card or replace a row's values; also the shape every CSV row
/// is validated as.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct UpsertCard {
    pub passcode: u32,
    pub name: String,
    pub language: Language,
    pub quantity: u32,
    pub set: String,
    pub rarity: CollectionRarity,
    pub first_edition: bool,
    pub condition: Condition,
    pub archetype: Option<String>,
    pub price_cents: u32,
    pub comment: Option<String>,
}

impl UpsertCard {
    /// Trims and normalises the card (set in upper case, blank optional text → `None`) and
    /// checks it. Errors carry `prefix` + field name, so a list item reports `cards[2].name`.
    pub fn validated(mut self, prefix: &str) -> Result<Self, Vec<FieldError>> {
        let mut errors = Vec::new();
        let path = |field: &str| format!("{prefix}{field}");

        self.name = self.name.trim().to_owned();
        self.set = self.set.trim().to_uppercase();
        self.archetype = blank_to_none(self.archetype);
        self.comment = blank_to_none(self.comment);

        if self.passcode == 0 {
            errors.push(FieldError::new(path("passcode"), "min"));
        }
        if self.name.is_empty() {
            errors.push(FieldError::new(path("name"), "required"));
        } else if self.name.chars().count() > NAME_MAX {
            errors.push(FieldError::new(path("name"), "max_length"));
        }
        if self.quantity < 1 {
            errors.push(FieldError::new(path("quantity"), "min"));
        }
        if self.set.is_empty() {
            errors.push(FieldError::new(path("set"), "required"));
        } else if self.set.chars().count() > SET_MAX {
            errors.push(FieldError::new(path("set"), "max_length"));
        }
        for (field, value) in [("archetype", &self.archetype), ("comment", &self.comment)] {
            if value.as_ref().is_some_and(|v| v.chars().count() > TEXT_MAX) {
                errors.push(FieldError::new(path(field), "max_length"));
            }
        }

        if errors.is_empty() {
            Ok(self)
        } else {
            Err(errors)
        }
    }

    pub fn printing(&self) -> Printing {
        Printing {
            passcode: self.passcode,
            language: self.language,
            set: self.set.clone(),
            rarity: self.rarity,
            first_edition: self.first_edition,
            condition: self.condition,
        }
    }
}

pub(crate) fn blank_to_none(value: Option<String>) -> Option<String> {
    value.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn card() -> UpsertCard {
        UpsertCard {
            passcode: 46986414,
            name: "Dark Magician".into(),
            language: Language::EN,
            quantity: 1,
            set: "lob".into(),
            rarity: CollectionRarity::ULTRA_RARE,
            first_edition: false,
            condition: Condition::NM,
            archetype: Some("  ".into()),
            price_cents: 250,
            comment: Some(" first copy ".into()),
        }
    }

    #[test]
    fn normalises_text_fields() {
        let valid = card().validated("").unwrap();
        assert_eq!(valid.set, "LOB");
        assert_eq!(valid.archetype, None);
        assert_eq!(valid.comment.as_deref(), Some("first copy"));
    }

    #[test]
    fn reports_every_invalid_field_with_its_path() {
        let invalid = UpsertCard {
            passcode: 0,
            name: " ".into(),
            quantity: 0,
            set: "TOOLONGSET".into(),
            comment: Some("x".repeat(101)),
            ..card()
        };
        let errors = invalid.validated("cards[2].").unwrap_err();
        let paths: Vec<_> = errors
            .iter()
            .map(|e| (e.path.as_str(), e.code.as_str()))
            .collect();
        assert_eq!(
            paths,
            [
                ("cards[2].passcode", "min"),
                ("cards[2].name", "required"),
                ("cards[2].quantity", "min"),
                ("cards[2].set", "max_length"),
                ("cards[2].comment", "max_length"),
            ]
        );
    }
}
