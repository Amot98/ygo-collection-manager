use std::collections::HashSet;

use serde::Deserialize;
use serde_json::Value;

use super::lexicon::{Lang, Meaning, entries, words_of};
use super::{Edition, ReadPart, SearchReading, read};
use crate::database::search::Ownership;
use crate::text::fold;
use crate::vocabulary::{
    Attribute, CardType, CollectionRarity, Condition, FilterScope, Frame, Language, Subtype,
};

/// The cases every implementation of the reading must agree on: the core's here, the simulated
/// core's in the front (Vitest reads the same file).
const CASES: &str = include_str!("cases.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Case {
    text: String,
    #[serde(default = "collection")]
    space: FilterScope,
    #[serde(default)]
    sets: Vec<String>,
    parts: Vec<CasePart>,
    /// Absent: not checked; `null`: no word left for the name.
    #[serde(default, deserialize_with = "present")]
    name: Option<Option<String>>,
    together: Option<bool>,
    #[serde(default)]
    elsewhere: Vec<String>,
    #[serde(default)]
    unread: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CasePart {
    text: String,
    filter: Value,
    #[serde(default)]
    only_filter: bool,
}

fn collection() -> FilterScope {
    FilterScope::COLLECTION
}

fn present<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

fn reading(text: &str, space: FilterScope, sets: &[&str]) -> SearchReading {
    let sets: HashSet<String> = sets.iter().map(|s| (*s).to_owned()).collect();
    read(text, space, &|code| sets.contains(code))
}

#[test]
fn every_case_reads_as_written() {
    let cases: Vec<Case> = serde_json::from_str(CASES).expect("cases.json");
    let mut failures = Vec::new();
    for case in &cases {
        let sets: HashSet<String> = case.sets.iter().cloned().collect();
        let got = read(&case.text, case.space, &|code| sets.contains(code));
        let parts: Vec<(String, Value, bool)> = got
            .parts
            .iter()
            .map(|p| {
                (
                    p.text.clone(),
                    serde_json::to_value(&p.filter).unwrap(),
                    p.only_filter,
                )
            })
            .collect();
        let expected: Vec<(String, Value, bool)> = case
            .parts
            .iter()
            .map(|p| (p.text.clone(), p.filter.clone(), p.only_filter))
            .collect();
        let elsewhere: Vec<&str> = got.elsewhere.iter().map(|p| p.text.as_str()).collect();
        let mut wrong = Vec::new();
        if parts != expected {
            wrong.push(format!("parts {parts:?}"));
        }
        if case.name.as_ref().is_some_and(|name| *name != got.name) {
            wrong.push(format!("name {:?}", got.name));
        }
        if case
            .together
            .is_some_and(|together| together != got.together)
        {
            wrong.push(format!("together {}", got.together));
        }
        if elsewhere != case.elsewhere {
            wrong.push(format!("elsewhere {elsewhere:?}"));
        }
        if got.unread != case.unread {
            wrong.push(format!("unread {:?}", got.unread));
        }
        if !wrong.is_empty() {
            failures.push(format!(
                "{:?} ({:?}): {}",
                case.text,
                case.space,
                wrong.join("; ")
            ));
        }
    }
    assert!(
        failures.is_empty(),
        "{} case(s) read otherwise:\n{}",
        failures.len(),
        failures.join("\n")
    );
}

/// Names a player types, with words of the vocabulary in them.
const NAMES: &[&str] = &[
    "Dark Magician",
    "Dark Magician Girl",
    "Dark Hole",
    "Dark Ruler No More",
    "Toon World",
    "Toon Dark Magician",
    "Ghost Ogre & Snow Rabbit",
    "Starlight Road",
    "Monster Reborn",
    "Renaissance du Monstre",
    "Cyber Dragon",
    "Forbidden Lance",
    "Super Polymerization",
    "Gold Sarcophagus",
    "Fire Princess",
    "Common Charity",
    "Ultimate Offering",
    "Ultra Evolution Pill",
    "Divine Wrath",
    "Zombie World",
    "Insect Imitation",
    "Machine Duplication",
    "Rare Metal Dragon",
    "Thunder Dragon",
    "Water Dragon",
    "Light and Darkness Dragon",
    "The Winged Dragon of Ra",
    "Dragon Blanc aux Yeux Bleus",
    "Dragon Pendule aux Yeux Impairs",
    "Dragon Poussière d'Étoile",
    "Magicien Sombre",
    "Magicienne des Ténèbres",
    "Pot de Cupidité",
    "Effect Veiler",
    "Link Spider",
    "Fusion Gate",
    "Level Eater",
    "Rank-Up-Magic Barian's Force",
    "Number 39: Utopia",
    "Type Zero Magic Crusher",
    "Card of Safe Return",
    "Good Goblin Housekeeping",
    "Field Barrier",
    "Gemini Spark",
    "Union Hangar",
    "Elemental HERO Stratos",
    "Ash Blossom & Joyous Spring",
];

/// R2 and R4, typed letter by letter: no word of a name becomes a filter only, nothing is
/// dropped as not read, and every word of the name is still searched in the name (as a word left
/// for it or as the name side of a part) or says nothing (a filler, a cue without its value):
/// dropping a word only widens the search.
#[test]
fn a_name_is_never_lost_while_it_is_typed() {
    let fillers: HashSet<&str> = entries()
        .iter()
        .filter(|e| matches!(e.meaning, Meaning::Filler | Meaning::Cue(_)) && e.words.len() == 1)
        .map(|e| e.words[0].as_str())
        .collect();
    let mut failures = Vec::new();
    for space in [FilterScope::COLLECTION, FilterScope::DATABASE] {
        for name in NAMES {
            let typed: Vec<String> = [name.to_string(), name.to_uppercase()]
                .into_iter()
                .collect();
            for full in typed {
                if space == FilterScope::DATABASE && full == name.to_uppercase() {
                    continue; // In capitals, a set code in the Database is its printings: said in D26.
                }
                let ends: Vec<usize> = full
                    .char_indices()
                    .map(|(k, _)| k)
                    .skip(1)
                    .chain([full.len()])
                    .collect();
                for end in ends {
                    let text = &full[..end];
                    let got = reading(text, space, &[]);
                    let mut searched: HashSet<String> = HashSet::new();
                    for words in got.name.iter().map(String::as_str).chain(
                        got.parts
                            .iter()
                            .chain(&got.elsewhere)
                            .filter(|p| !p.only_filter)
                            .map(|p| p.text.as_str()),
                    ) {
                        searched.extend(words_of(words));
                    }
                    let lost: Vec<String> = words_of(text)
                        .into_iter()
                        .filter(|w| {
                            w.chars().count() >= 2
                                && !searched.contains(w)
                                && !fillers.contains(w.as_str())
                        })
                        .collect();
                    if got.parts.iter().any(|p| p.only_filter)
                        || !got.unread.is_empty()
                        || !lost.is_empty()
                    {
                        failures.push(format!("{text:?} ({space:?}): {got:?}, lost {lost:?}"));
                    }
                }
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

fn part<'a>(reading: &'a SearchReading, text: &str) -> &'a ReadPart {
    reading
        .parts
        .iter()
        .find(|p| p.text == text)
        .unwrap_or_else(|| panic!("no part {text:?} in {reading:?}"))
}

#[test]
fn corrections_are_the_request_rewritten() {
    let dark = reading("Dark Hole", FilterScope::COLLECTION, &[]);
    assert_eq!(
        part(&dark, "Dark").as_name.as_deref(),
        Some(r#""Dark" Hole"#)
    );
    assert_eq!(part(&dark, "Dark").without, "Hole");

    let alone = reading("dragon", FilterScope::COLLECTION, &[]);
    assert_eq!(
        part(&alone, "dragon").as_name.as_deref(),
        Some(r#""dragon""#)
    );
    let exact = reading("dragon", FilterScope::DATABASE, &[]);
    assert_eq!(
        part(&exact, "dragon").as_name,
        None,
        "one quoted word is the Database's exact name"
    );
    assert_eq!(part(&exact, "dragon").without, "");

    let level = reading("dragon lumière niveau 8", FilterScope::DATABASE, &[]);
    assert_eq!(
        part(&level, "niveau 8").as_name,
        None,
        "a comparison is never a name"
    );
    assert_eq!(part(&level, "niveau 8").without, "dragon lumière");

    let glued = reading("dragon-cyber", FilterScope::COLLECTION, &[]);
    assert_eq!(
        part(&glued, "dragon").as_name.as_deref(),
        Some(r#""dragon" cyber"#),
        "no -cyber exclusion"
    );
    assert_eq!(part(&glued, "dragon").without, "cyber");

    let language = reading("doubles en français", FilterScope::COLLECTION, &[]);
    assert_eq!(part(&language, "en français").without, "doubles");
    assert_eq!(part(&language, "doubles").without, "en français");

    let comma = reading("dragon, lumière", FilterScope::COLLECTION, &[]);
    assert_eq!(part(&comma, "dragon").without, "lumière");

    let group = reading("lumière OR ténèbres dragon", FilterScope::COLLECTION, &[]);
    assert_eq!(part(&group, "lumière OR ténèbres").as_name, None);
    assert_eq!(part(&group, "lumière OR ténèbres").without, "dragon");
}

/// Every value of the vocabulary can be asked for in French and in English.
#[test]
fn the_lexicon_covers_the_vocabulary_in_both_languages() {
    let has = |meaning: Meaning, lang: Lang| {
        entries()
            .iter()
            .any(|e| e.meaning == meaning && (e.lang == lang || e.lang == Lang::Both))
    };
    let mut wanted: Vec<(String, Meaning)> = Vec::new();
    for frame in Frame::ALL {
        let meaning = match frame {
            Frame::NORMAL => Meaning::Normal,
            Frame::RITUAL => Meaning::Ritual,
            Frame::PENDULUM => Meaning::Pendulum,
            frame => Meaning::Frame(*frame),
        };
        wanted.push((format!("{frame:?}"), meaning));
    }
    wanted.extend(
        Attribute::ALL
            .iter()
            .map(|a| (format!("{a:?}"), Meaning::Attribute(*a))),
    );
    for card_type in CardType::ALL {
        let meaning = match card_type {
            CardType::NORMAL => Meaning::Normal,
            CardType::RITUAL => Meaning::Ritual,
            t => Meaning::CardType(*t),
        };
        wanted.push((format!("{card_type:?}"), meaning));
    }
    wanted.extend(
        Subtype::ALL
            .iter()
            .map(|s| (format!("{s:?}"), Meaning::Subtype(*s))),
    );
    wanted.extend(
        Condition::ALL
            .iter()
            .map(|c| (format!("{c:?}"), Meaning::Condition(*c))),
    );
    wanted.extend(
        Language::ALL
            .iter()
            .map(|l| (format!("{l:?}"), Meaning::Language(*l))),
    );
    wanted.extend(
        CollectionRarity::ALL
            .iter()
            .filter(|r| **r != CollectionRarity::UNKNOWN)
            .map(|r| (format!("{r:?}"), Meaning::Rarity(*r))),
    );
    wanted.extend((0..=3).map(|l| (format!("limit {l}"), Meaning::Limit(l))));
    wanted.extend(
        [Ownership::Owned, Ownership::Missing].map(|o| (format!("{o:?}"), Meaning::Ownership(o))),
    );
    wanted.extend(
        [Edition::First, Edition::Unlimited].map(|e| (format!("{e:?}"), Meaning::Edition(e))),
    );
    let missing: Vec<String> = wanted
        .into_iter()
        .filter_map(|(label, meaning)| {
            let langs: Vec<&str> = [(Lang::Fr, "fr"), (Lang::En, "en")]
                .into_iter()
                .filter(|(lang, _)| !has(meaning, *lang))
                .map(|(_, name)| name)
                .collect();
            (!langs.is_empty()).then(|| format!("{label} ({})", langs.join(", ")))
        })
        .collect();
    assert!(missing.is_empty(), "no word for: {}", missing.join(", "));
}

#[test]
fn forms_are_folded_like_the_text_read() {
    assert_eq!(words_of("Bête-Guerrier"), ["bete", "guerrier"]);
    assert_eq!(words_of("Collector's Rare"), ["collector", "s", "rare"]);
    assert_eq!(fold("Lumière"), "lumiere");
}
