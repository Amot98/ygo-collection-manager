//! The Database as stored, how upstream cards map onto it, and what the screens receive.

use std::collections::{BTreeMap, HashSet};

use serde::Serialize;
use specta::Type;

use crate::database::upstream::{UpstreamCard, UpstreamTranslation};
use crate::vocabulary::{Attribute, CardType, DatabaseRarity, Frame, Subtype};

/// Languages translations exist for; English is the cards' own text.
pub const TRANSLATED: [&str; 5] = ["fr", "de", "it", "es", "pt"];
pub const UNLIMITED: u8 = 3;

/// One card as the Database stores it (English text).
#[derive(Debug, Clone, PartialEq)]
pub struct CardRow {
    pub passcode: u32,
    pub name: String,
    pub description: Option<String>,
    pub pendulum_text: Option<String>,
    pub frame: Frame,
    pub attribute: Option<Attribute>,
    pub card_type: Option<CardType>,
    pub subtypes: Vec<Subtype>,
    pub level: Option<i32>,
    pub atk: Option<i32>,
    pub def: Option<i32>,
    /// TCG banlist: 0 forbidden, 1 limited, 2 semi-limited, 3 unlimited.
    pub ban_tcg: u8,
    pub extra: bool,
    /// A Pendulum monster, whatever its frame (Fusion, Synchro, Xyz and Ritual Pendulums too).
    pub pendulum: bool,
    pub archetype: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Translation {
    pub name: Option<String>,
    pub description: Option<String>,
    pub pendulum_text: Option<String>,
}

/// One printing as upstream lists it: which set, which collector number, which rarity.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct PrintingKey {
    pub passcode: u32,
    pub number: String,
    pub rarity: DatabaseRarity,
}

/// YGOPRODeck's « ??? »: the stand-in for cards a player left unrevealed in a deck list, not a
/// card anyone collects (migration V3 removed what earlier imports wrote).
const UNREVEALED_PLACEHOLDER: &str = "???";

impl CardRow {
    /// Maps an upstream card; `None` when it has no id, name or recognisable frame (Rush Duel
    /// and other formats this Database does not carry), or is the « ??? » placeholder.
    pub fn from_upstream(card: &UpstreamCard) -> Option<Self> {
        let frame_type = card.frame_type.as_deref()?;
        let frame = frame(frame_type)?;
        let card_type = match card.typeline.as_deref() {
            Some([first, ..]) => constant(first, CardType::parse),
            _ => card
                .race
                .as_deref()
                .and_then(|race| constant(race, CardType::parse)),
        };
        let mut subtypes = Vec::new();
        for entry in card.typeline.iter().flatten().skip(1) {
            if let Some(subtype) = constant(entry, Subtype::parse)
                && !subtypes.contains(&subtype)
            {
                subtypes.push(subtype);
            }
        }
        Some(Self {
            passcode: card.id?,
            name: card
                .name
                .clone()
                .filter(|n| !n.trim().is_empty() && n.trim() != UNREVEALED_PLACEHOLDER)?,
            description: card.monster_desc.clone().or_else(|| card.desc.clone()),
            pendulum_text: card.pend_desc.clone(),
            extra: matches!(
                frame,
                Frame::FUSION | Frame::LINK | Frame::SYNCHRO | Frame::XYZ
            ),
            pendulum: frame_type.ends_with("_pendulum"),
            frame,
            attribute: card
                .attribute
                .as_deref()
                .and_then(|a| constant(a, Attribute::parse)),
            card_type,
            subtypes,
            // A Link monster's rating is `linkval`: upstream also sends `"level": 0` for some.
            level: if frame == Frame::LINK {
                card.linkval.or(card.level.filter(|&level| level > 0))
            } else {
                card.level.or(card.linkval)
            },
            atk: card.atk,
            def: card.def,
            ban_tcg: limit(card),
            archetype: card.archetype.clone().filter(|a| !a.trim().is_empty()),
        })
    }
}

/// The TCG banlist position upstream gives a card.
pub fn limit(card: &UpstreamCard) -> u8 {
    match card
        .banlist_info
        .as_ref()
        .and_then(|b| b.ban_tcg.as_deref())
    {
        Some("Forbidden") => 0,
        Some("Limited") => 1,
        Some("Semi-Limited") => 2,
        _ => UNLIMITED,
    }
}

/// Upstream frame types; pendulum hybrids file under their main frame.
fn frame(frame_type: &str) -> Option<Frame> {
    Some(match frame_type {
        "normal" => Frame::NORMAL,
        "effect" => Frame::EFFECT,
        "ritual" | "ritual_pendulum" => Frame::RITUAL,
        "fusion" | "fusion_pendulum" => Frame::FUSION,
        "synchro" | "synchro_pendulum" => Frame::SYNCHRO,
        "xyz" | "xyz_pendulum" => Frame::XYZ,
        "link" => Frame::LINK,
        "effect_pendulum" | "normal_pendulum" => Frame::PENDULUM,
        "spell" => Frame::SPELL,
        "trap" => Frame::TRAP,
        "token" => Frame::TOKEN,
        "skill" => Frame::SKILL,
        _ => return None,
    })
}

/// `Beast-Warrior`, `Quick-Play`, `Winged Beast` → the constant spelt in upper snake case.
fn constant<T>(label: &str, parse: fn(&str) -> Option<T>) -> Option<T> {
    parse(&label.trim().replace(['-', ' '], "_"))
}

/// The printings upstream lists for these cards, by set code. A set code is what precedes the
/// dash of a card code (`LOB-EN001` → `LOB`); the collector number is what follows it, without
/// its language letters (`001`).
///
/// Upstream writes notes where the rarity goes (`New`, `Reprint`, `2`), read as `UNKNOWN`: such a
/// line is dropped when the same card has a known rarity at the same number in the set, and kept
/// otherwise (the card would leave the set).
pub fn printings_by_set(cards: &[UpstreamCard]) -> BTreeMap<String, Vec<PrintingKey>> {
    let mut by_set: BTreeMap<String, Vec<PrintingKey>> = BTreeMap::new();
    for card in cards {
        let Some(passcode) = card.id else { continue };
        for printing in card.card_sets.iter().flatten() {
            let Some((code, suffix)) = printing.set_code.as_deref().and_then(|c| c.split_once('-'))
            else {
                continue;
            };
            let code = code.trim().to_uppercase();
            let number = suffix
                .trim()
                .trim_start_matches(|c: char| c.is_ascii_alphabetic())
                .to_owned();
            if code.is_empty() || number.is_empty() {
                continue;
            }
            let key = PrintingKey {
                passcode,
                number,
                rarity: DatabaseRarity::from_label(
                    printing.set_rarity.as_deref().unwrap_or_default(),
                ),
            };
            let list = by_set.entry(code).or_default();
            if !list.contains(&key) {
                list.push(key);
            }
        }
    }
    for list in by_set.values_mut() {
        let known: HashSet<(u32, String)> = list
            .iter()
            .filter(|k| k.rarity != DatabaseRarity::UNKNOWN)
            .map(|k| (k.passcode, k.number.clone()))
            .collect();
        list.retain(|k| {
            k.rarity != DatabaseRarity::UNKNOWN || !known.contains(&(k.passcode, k.number.clone()))
        });
    }
    by_set
}

/// The translations YAML Yugi carries for a card, per supported language.
pub fn translations(card: &UpstreamTranslation) -> BTreeMap<String, Translation> {
    let value = |field: &std::collections::HashMap<String, Option<String>>, lang: &str| {
        field
            .get(lang)
            .cloned()
            .flatten()
            .filter(|t| !t.trim().is_empty())
    };
    TRANSLATED
        .iter()
        .filter_map(|&lang| {
            let translation = Translation {
                name: value(&card.name, lang),
                description: value(&card.text, lang),
                pendulum_text: value(&card.pendulum_effect, lang),
            };
            (translation.name.is_some() || translation.description.is_some())
                .then(|| (lang.to_owned(), translation))
        })
        .collect()
}

/// A Database card in the requested language (falling back to English field by field).
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub passcode: u32,
    pub name: String,
    pub description: Option<String>,
    pub pendulum_text: Option<String>,
    pub frame: Frame,
    pub attribute: Option<Attribute>,
    pub card_type: Option<CardType>,
    pub subtypes: Vec<Subtype>,
    /// Level, rank or link rating.
    pub level: Option<i32>,
    pub atk: Option<i32>,
    pub def: Option<i32>,
    /// 0 forbidden, 1 limited, 2 semi-limited, 3 unlimited (TCG).
    pub limit: u8,
    pub extra: bool,
    /// A Pendulum monster, whatever its frame.
    pub pendulum: bool,
    pub archetype: Option<String>,
    /// Its cost in Genesys: 0 when it is not on the point list (or the list was never imported).
    pub genesys_points: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn upstream(json: &str) -> UpstreamCard {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn maps_a_monster_a_spell_and_a_pendulum() {
        let magician = CardRow::from_upstream(&upstream(
            r#"{"id":46986414,"name":"Dark Magician","desc":"The ultimate wizard.","frameType":"normal","race":"Spellcaster",
                "typeline":["Spellcaster","Normal"],"attribute":"DARK","atk":2500,"def":2100,"level":7,"archetype":"Dark Magician",
                "banlist_info":{"ban_tcg":"Semi-Limited"}}"#,
        ))
        .unwrap();
        assert_eq!(
            (magician.frame, magician.card_type, magician.attribute),
            (
                Frame::NORMAL,
                Some(CardType::SPELLCASTER),
                Some(Attribute::DARK)
            )
        );
        assert_eq!(
            (magician.level, magician.ban_tcg, magician.extra),
            (Some(7), 2, false)
        );

        let mst = CardRow::from_upstream(&upstream(r#"{"id":5318639,"name":"Mystical Space Typhoon","desc":"x","frameType":"spell","race":"Quick-Play"}"#)).unwrap();
        assert_eq!(
            (mst.card_type, mst.ban_tcg),
            (Some(CardType::QUICK_PLAY), UNLIMITED)
        );

        let odd_eyes = CardRow::from_upstream(&upstream(
            r#"{"id":16178681,"name":"Odd-Eyes Pendulum Dragon","desc":"d","monster_desc":"monster","pend_desc":"pendulum",
                "frameType":"effect_pendulum","typeline":["Dragon","Pendulum","Effect"],"level":7}"#,
        ))
        .unwrap();
        assert!(odd_eyes.pendulum && !magician.pendulum);
        assert_eq!(
            (
                odd_eyes.frame,
                odd_eyes.description.as_deref(),
                odd_eyes.pendulum_text.as_deref()
            ),
            (Frame::PENDULUM, Some("monster"), Some("pendulum"))
        );

        let link = CardRow::from_upstream(&upstream(r#"{"id":1,"name":"L","frameType":"link","typeline":["Cyberse","Link","Effect"],"linkval":3}"#)).unwrap();
        let fusion_pendulum = CardRow::from_upstream(&upstream(
            r#"{"id":5,"name":"F","frameType":"fusion_pendulum"}"#,
        ))
        .unwrap();
        assert_eq!(
            (
                fusion_pendulum.frame,
                fusion_pendulum.extra,
                fusion_pendulum.pendulum
            ),
            (Frame::FUSION, true, true)
        );
        assert_eq!(
            (link.level, link.extra, link.card_type),
            (Some(3), true, Some(CardType::CYBERSE))
        );
        // Upstream sends `"level": 0` with the Link rating for some Link monsters.
        let decode = CardRow::from_upstream(&upstream(r#"{"id":3,"name":"D","frameType":"link","typeline":["Cyberse","Link","Effect"],"level":0,"linkval":3}"#)).unwrap();
        assert_eq!(decode.level, Some(3));
        let unknown = CardRow::from_upstream(&upstream(r#"{"id":4,"name":"U","frameType":"link","typeline":["Cyberse","Link","Effect"],"level":0}"#)).unwrap();
        assert_eq!(unknown.level, None);

        let tuner = CardRow::from_upstream(&upstream(r#"{"id":2,"name":"T","frameType":"effect","typeline":["Beast-Warrior","Tuner","Effect"]}"#)).unwrap();
        assert_eq!(
            (tuner.card_type, tuner.subtypes.as_slice()),
            (Some(CardType::BEAST_WARRIOR), [Subtype::TUNER].as_slice())
        );

        assert!(
            CardRow::from_upstream(&upstream(r#"{"id":3,"name":"R","frameType":"rush"}"#))
                .is_none()
        );
    }

    #[test]
    fn groups_printings_by_set_code() {
        let cards = vec![upstream(
            r#"{"id":46986414,"card_sets":[{"set_code":"LOB-EN005","set_rarity":"Ultra Rare"},{"set_code":"LOB-E005","set_rarity":"Ultra Rare"},
                {"set_code":"sdy-006","set_rarity":"Common"},{"set_code":"BROKEN","set_rarity":"Common"}]}"#,
        )];
        let printings = printings_by_set(&cards);
        assert_eq!(printings.keys().collect::<Vec<_>>(), ["LOB", "SDY"]);
        assert_eq!(
            printings["LOB"].len(),
            1,
            "the same number and rarity is one printing"
        );
        let notes = printings_by_set(&[upstream(
            r#"{"id":30397786,"card_sets":[{"set_code":"MAMS-EN001","set_rarity":"Grand Master Rare"},
                {"set_code":"MAMS-EN001","set_rarity":"New"},{"set_code":"MAMS-EN002","set_rarity":"New"}]}"#,
        )]);
        assert_eq!(
            notes["MAMS"]
                .iter()
                .map(|k| (k.number.as_str(), k.rarity))
                .collect::<Vec<_>>(),
            [
                ("001", DatabaseRarity::GRAND_MASTER_RARE),
                ("002", DatabaseRarity::UNKNOWN)
            ],
            "a note in place of the rarity is dropped next to a known rarity, kept alone"
        );
        assert_eq!(
            printings["SDY"][0],
            PrintingKey {
                passcode: 46986414,
                number: "006".into(),
                rarity: DatabaseRarity::COMMON
            }
        );
    }

    #[test]
    fn keeps_only_supported_non_empty_translations() {
        let card: UpstreamTranslation = serde_json::from_str(
            r#"{"password":46986414,"name":{"en":"Dark Magician","fr":"Magicien Sombre","ja":"ブラック・マジシャン","de":""},
                "text":{"fr":"Le magicien ultime."}}"#,
        )
        .unwrap();
        let translated = translations(&card);
        assert_eq!(translated.keys().collect::<Vec<_>>(), ["fr"]);
        assert_eq!(translated["fr"].name.as_deref(), Some("Magicien Sombre"));
    }
}
