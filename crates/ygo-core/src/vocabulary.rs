//! The enumerations the collection persists and exchanges.
//!
//! The constant names are the wire vocabulary: the UI translates them, CSV files
//! carry them, the database stores them as text. A rarity upstream invents next year is one more
//! constant here and never a schema migration.

use serde::{Deserialize, Serialize};
use specta::Type;

macro_rules! vocabulary {
    ($(#[$meta:meta])* $name:ident { $($variant:ident),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, Type)]
        #[allow(clippy::upper_case_acronyms, non_camel_case_types)]
        pub enum $name {
            $($variant),+
        }

        impl $name {
            pub const ALL: &'static [$name] = &[$($name::$variant),+];

            pub fn as_str(self) -> &'static str {
                match self {
                    $($name::$variant => stringify!($variant)),+
                }
            }

            /// Case-insensitive, as CSV files write them.
            pub fn parse(text: &str) -> Option<Self> {
                let text = text.trim();
                Self::ALL.iter().copied().find(|value| value.as_str().eq_ignore_ascii_case(text))
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str(self.as_str())
            }
        }

        impl rusqlite::ToSql for $name {
            fn to_sql(&self) -> rusqlite::Result<rusqlite::types::ToSqlOutput<'_>> {
                Ok(self.as_str().into())
            }
        }

        impl rusqlite::types::FromSql for $name {
            fn column_result(value: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
                let text = value.as_str()?;
                Self::parse(text).ok_or_else(|| {
                    rusqlite::types::FromSqlError::Other(format!("unknown {} '{text}'", stringify!($name)).into())
                })
            }
        }
    };
}

vocabulary!(
    /// Language of a physical card.
    Language {
        FR,
        EN,
        DE,
        IT,
        ES,
        PT
    }
);

vocabulary!(
    /// Condition, best to worst.
    Condition {
        MT,
        NM,
        EX,
        GD,
        LP,
        PL,
        PO
    }
);

vocabulary!(
    /// The collection's rarity vocabulary. Independent from the Database's on purpose: the
    /// Database's is upstream's, this one is the user's.
    CollectionRarity {
        COMMON,
        FOIL_RARE,
        RARE,
        SUPER_RARE,
        ULTRA_RARE,
        OVERFRAME_ULTRA_RARE,
        SECRET_RARE,
        PRISMATIC_SECRET_RARE,
        PLATINUM_RARE,
        PLATINUM_SECRET_RARE,
        COLLECTOR_RARE,
        ULTIMATE_RARE,
        GOLD_RARE,
        GOLD_SECRET_RARE,
        GOLD_GHOST_RARE,
        GHOST_RARE,
        QUARTER_CENTURY_SECRET_RARE,
        STARLIGHT_RARE,
        OVERFRAME_STARLIGHT_RARE,
        GRAND_MASTER_RARE,
        UNKNOWN,
    }
);

vocabulary!(
    /// What a journalled change did (history dialog icon and label).
    ChangeKind {
        ADD,
        BULK_ADD,
        UPDATE,
        BULK_UPDATE,
        DELETE,
        BULK_DELETE,
        IMPORT,
        REVERT
    }
);

vocabulary!(
    /// Which space a saved filter belongs to.
    FilterScope {
        COLLECTION,
        DATABASE
    }
);

vocabulary!(
    /// The Database's rarity vocabulary: upstream's, mapped from its labels by
    /// [`DatabaseRarity::from_label`]. Independent from [`CollectionRarity`] on purpose.
    DatabaseRarity {
        COMMON,
        FOIL_RARE,
        RARE,
        SUPER_RARE,
        ULTRA_RARE,
        OVERFRAME_ULTRA_RARE,
        SECRET_RARE,
        PRISMATIC_SECRET_RARE,
        PLATINUM_RARE,
        PLATINUM_SECRET_RARE,
        COLLECTOR_RARE,
        ULTIMATE_RARE,
        GOLD_RARE,
        GOLD_SECRET_RARE,
        GOLD_GHOST_RARE,
        GHOST_RARE,
        QUARTER_CENTURY_SECRET_RARE,
        STARLIGHT_RARE,
        OVERFRAME_STARLIGHT_RARE,
        GRAND_MASTER_RARE,
        UNKNOWN,
    }
);

/// Upstream labels that do not spell their rarity's name.
const RARITY_LABELS: &[(&str, DatabaseRarity)] = &[
    ("Short Print", DatabaseRarity::COMMON),
    ("Starfoil", DatabaseRarity::FOIL_RARE),
    ("Starfoil Rare", DatabaseRarity::FOIL_RARE),
    ("Shatterfoil Rare", DatabaseRarity::FOIL_RARE),
    ("Mosaic Rare", DatabaseRarity::FOIL_RARE),
    ("Normal Parallel Rare", DatabaseRarity::FOIL_RARE),
    (
        "Duel Terminal Normal Parallel Rare",
        DatabaseRarity::FOIL_RARE,
    ),
    (
        "Duel Terminal Normal Rare Parallel Rare",
        DatabaseRarity::FOIL_RARE,
    ),
    ("Duel Terminal Rare Parallel Rare", DatabaseRarity::RARE),
    ("Super Short Print", DatabaseRarity::SUPER_RARE),
    ("Super Parallel Rare", DatabaseRarity::SUPER_RARE),
    (
        "Duel Terminal Super Parallel Rare",
        DatabaseRarity::SUPER_RARE,
    ),
    ("Ultra Rare (Pharaoh's Rare)", DatabaseRarity::ULTRA_RARE),
    ("Ultra Parallel Rare", DatabaseRarity::ULTRA_RARE),
    // Overframe is the user's to choose (owner's decision): upstream does not tell it apart, and
    // the import keeps these labels on their base rarity.
    ("Overframe Ultra Rare", DatabaseRarity::ULTRA_RARE),
    ("Overframe Starlight Rare", DatabaseRarity::STARLIGHT_RARE),
    (
        "Duel Terminal Ultra Parallel Rare",
        DatabaseRarity::ULTRA_RARE,
    ),
    ("Extra Secret", DatabaseRarity::SECRET_RARE),
    ("Extra Secret Rare", DatabaseRarity::SECRET_RARE),
    ("Ultra Secret Rare", DatabaseRarity::SECRET_RARE),
    ("Collector's Rare", DatabaseRarity::COLLECTOR_RARE),
    ("CR", DatabaseRarity::COLLECTOR_RARE),
    ("Premium Gold Rare", DatabaseRarity::GOLD_RARE),
    ("Ghost/Gold Rare", DatabaseRarity::GOLD_GHOST_RARE),
];

impl DatabaseRarity {
    /// Maps an upstream label: a known alias, else the constant whose name spells the label
    /// (`Gold Secret Rare` → `GOLD_SECRET_RARE`), so a rarity added here maps itself
    /// without an alias. Anything else is `UNKNOWN`.
    pub fn from_label(label: &str) -> Self {
        let key = |text: &str| -> String {
            text.chars()
                .filter(char::is_ascii_alphanumeric)
                .map(|c| c.to_ascii_uppercase())
                .collect()
        };
        let wanted = key(label);
        if wanted.is_empty() {
            return Self::UNKNOWN;
        }
        RARITY_LABELS
            .iter()
            .find(|(alias, _)| key(alias) == wanted)
            .map(|(_, rarity)| *rarity)
            .or_else(|| {
                Self::ALL
                    .iter()
                    .copied()
                    .find(|r| key(r.as_str()) == wanted)
            })
            .unwrap_or(Self::UNKNOWN)
    }
}

vocabulary!(
    /// The card frame, as filtered and coloured in the UI.
    Frame {
        NORMAL,
        EFFECT,
        RITUAL,
        FUSION,
        SYNCHRO,
        XYZ,
        LINK,
        PENDULUM,
        SPELL,
        TRAP,
        TOKEN,
        SKILL
    }
);

vocabulary!(Attribute {
    DARK,
    DIVINE,
    EARTH,
    FIRE,
    LIGHT,
    WATER,
    WIND
});

vocabulary!(
    /// Monster type, or spell/trap property.
    CardType {
        AQUA,
        BEAST,
        BEAST_WARRIOR,
        CREATOR_GOD,
        CYBERSE,
        DINOSAUR,
        DIVINE_BEAST,
        DRAGON,
        FAIRY,
        FIEND,
        FISH,
        ILLUSION,
        INSECT,
        MACHINE,
        PLANT,
        PSYCHIC,
        PYRO,
        REPTILE,
        ROCK,
        SEA_SERPENT,
        SPELLCASTER,
        THUNDER,
        WARRIOR,
        WINGED_BEAST,
        WYRM,
        ZOMBIE,
        NORMAL,
        CONTINUOUS,
        EQUIP,
        QUICK_PLAY,
        FIELD,
        RITUAL,
        COUNTER,
    }
);

vocabulary!(Subtype {
    FLIP,
    GEMINI,
    SPIRIT,
    TOON,
    TUNER,
    UNION
});

vocabulary!(ImportKind { DATABASE, PRICES });

vocabulary!(ImportScope {
    DATABASE,
    SET,
    CARD,
    BANLIST,
    GENESYS
});

vocabulary!(ImportStage {
    SETS,
    CARDS,
    TRANSLATIONS,
    IMAGES,
    BANLIST,
    DOWNLOAD,
    EXPANSIONS,
    PRODUCTS,
    PRICES,
    GENESYS
});

vocabulary!(
    /// `SKIPPED` only applies to stages.
    ImportStatus {
        PENDING,
        RUNNING,
        COMPLETED,
        FAILED,
        CANCELLED,
        SKIPPED
    }
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_case_insensitively_and_round_trips() {
        assert_eq!(Condition::parse("nm"), Some(Condition::NM));
        assert_eq!(
            CollectionRarity::parse(" Ultra_Rare "),
            Some(CollectionRarity::ULTRA_RARE)
        );
        assert_eq!(Language::parse("xx"), None);
        for rarity in CollectionRarity::ALL {
            assert_eq!(CollectionRarity::parse(rarity.as_str()), Some(*rarity));
        }
        assert_eq!(
            serde_json::to_string(&CollectionRarity::SUPER_RARE).unwrap(),
            "\"SUPER_RARE\""
        );
    }

    #[test]
    fn upstream_labels_map_to_their_rarity_and_notes_to_unknown() {
        for (label, rarity) in [
            ("Platinum Rare", DatabaseRarity::PLATINUM_RARE),
            ("PLatinum Secret Rare", DatabaseRarity::PLATINUM_SECRET_RARE),
            ("Starfoil", DatabaseRarity::FOIL_RARE),
            ("New", DatabaseRarity::UNKNOWN),
            ("2", DatabaseRarity::UNKNOWN),
            ("", DatabaseRarity::UNKNOWN),
        ] {
            assert_eq!(DatabaseRarity::from_label(label), rarity, "{label}");
        }
    }
}
