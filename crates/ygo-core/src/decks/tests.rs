//! Decks against a real database: saving, reading back, summaries, structural refusals.

use crate::collection::cards;
use crate::collection::model::UpsertCard;
use crate::database::model::CardRow;
use crate::database::store;
use crate::decks::rules::DeckIssue;
use crate::decks::{self, DeckInput, DeckOwned, HandBound, HandGroup};
use crate::error::ErrorCode;
use crate::settings::CardLanguage;
use crate::vocabulary::{CollectionRarity, Condition, Frame, Language};
use crate::{Core, Home};

fn row(passcode: u32, name: &str, frame: Frame, limit: u8) -> CardRow {
    CardRow {
        passcode,
        name: name.into(),
        description: None,
        pendulum_text: None,
        frame,
        attribute: None,
        card_type: None,
        subtypes: vec![],
        level: None,
        atk: None,
        def: None,
        ban_tcg: limit,
        extra: matches!(
            frame,
            Frame::FUSION | Frame::SYNCHRO | Frame::XYZ | Frame::LINK
        ),
        pendulum: false,
        archetype: None,
    }
}

const MONSTER: u32 = 46986414;
const SPELL: u32 = 55144522;
const XYZ: u32 = 84013237;
const LINK: u32 = 1861629;
const TOKEN: u32 = 79979666;

fn core() -> (tempfile::TempDir, Core) {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(Home::at(dir.path().to_path_buf()).unwrap()).unwrap();
    core.db()
        .write(|tx| {
            store::upsert_cards(
                tx,
                &[
                    row(MONSTER, "Dark Magician", Frame::NORMAL, 3),
                    row(SPELL, "Pot of Greed", Frame::SPELL, 0),
                    row(XYZ, "Number 39: Utopia", Frame::XYZ, 3),
                    row(LINK, "Decode Talker", Frame::LINK, 3),
                    row(TOKEN, "Bubble Token", Frame::TOKEN, 3),
                ],
            )
        })
        .unwrap();
    (dir, core)
}

fn input(name: &str, main: Vec<u32>, extra: Vec<u32>, side: Vec<u32>) -> DeckInput {
    DeckInput {
        name: name.into(),
        cover: None,
        main,
        extra,
        side,
        hand_groups: vec![],
    }
}

/// A group of the opening hand asking for at least `min` of its cards.
fn group(name: &str, min: u8, cards: Vec<u32>) -> HandGroup {
    HandGroup {
        name: name.into(),
        bound: HandBound::AtLeast,
        count: min,
        cards,
    }
}

/// A group of the opening hand asking for exactly `count` of its cards.
fn exactly(name: &str, count: u8, cards: Vec<u32>) -> HandGroup {
    HandGroup {
        bound: HandBound::Exactly,
        ..group(name, count, cards)
    }
}

/// A group of the opening hand asking for at most `max` of its cards.
fn at_most(name: &str, max: u8, cards: Vec<u32>) -> HandGroup {
    HandGroup {
        bound: HandBound::AtMost,
        ..group(name, max, cards)
    }
}

#[test]
fn a_deck_is_saved_read_back_listed_and_deleted() {
    let (_dir, core) = core();
    let created = decks::create(
        core.db(),
        input(
            "  Héritage  ",
            vec![MONSTER, MONSTER, SPELL],
            vec![XYZ],
            vec![MONSTER],
        ),
    )
    .unwrap();
    assert_eq!(created.name, "Héritage", "trimmed");
    assert_eq!(created.main, [MONSTER, MONSTER, SPELL], "order kept");
    assert_eq!(decks::get(core.db(), &created.id).unwrap(), created);

    let saved = decks::update(
        core.db(),
        &created.id,
        input("Héritage", vec![SPELL, MONSTER], vec![], vec![]),
    )
    .unwrap();
    assert_eq!(saved.main, [SPELL, MONSTER]);
    assert!(saved.extra.is_empty() && saved.side.is_empty());
    assert!(saved.updated_at >= created.updated_at);
    assert_eq!(saved.created_at, created.created_at);

    let copy = decks::duplicate(core.db(), &created.id, "Copie de Héritage").unwrap();
    assert_ne!(copy.id, created.id);
    assert_eq!(
        (copy.name.as_str(), &copy.main),
        ("Copie de Héritage", &saved.main)
    );

    let list = decks::list(core.db()).unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].id, copy.id, "most recently changed first");

    decks::delete(core.db(), &created.id).unwrap();
    assert_eq!(
        decks::get(core.db(), &created.id).unwrap_err().code,
        ErrorCode::NotFound
    );
    assert_eq!(
        decks::delete(core.db(), &created.id).unwrap_err().code,
        ErrorCode::NotFound
    );
    assert_eq!(
        decks::update(core.db(), &created.id, input("x", vec![], vec![], vec![]))
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );
}

#[test]
fn only_the_structure_is_refused_never_the_game_rules() {
    let (_dir, core) = core();
    let error = decks::create(
        core.db(),
        input("  ", vec![MONSTER, 12345], vec![MONSTER; 16], vec![]),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    let fields: Vec<(String, String, Option<String>)> = error
        .fields
        .iter()
        .map(|f| (f.path.clone(), f.code.clone(), f.value.clone()))
        .collect();
    assert!(fields.contains(&("name".into(), "required".into(), None)));
    assert!(fields.contains(&(
        "main[1]".into(),
        "unknown_card".into(),
        Some("12345".into())
    )));
    assert!(fields.contains(&("extra".into(), "too_many".into(), Some("15".into()))));
    assert_eq!(
        decks::create(core.db(), input(&"x".repeat(65), vec![], vec![], vec![]))
            .unwrap_err()
            .fields[0]
            .code,
        "too_long"
    );

    // Forbidden card, four copies, an Xyz in the Main Deck, 4 cards: saved all the same.
    let draft = decks::create(
        core.db(),
        input(
            "Brouillon",
            vec![SPELL, MONSTER, MONSTER, XYZ],
            vec![],
            vec![MONSTER, MONSTER],
        ),
    )
    .unwrap();
    let summary = &decks::list(core.db()).unwrap()[0];
    assert_eq!(summary.id, draft.id);
    assert_eq!(
        summary.issues,
        [
            DeckIssue::MainTooSmall { count: 4, min: 40 },
            DeckIssue::Banned { passcode: SPELL },
            DeckIssue::TooManyCopies {
                passcode: MONSTER,
                count: 4,
                max: 3
            },
            DeckIssue::ExtraInMain { passcode: XYZ },
        ]
    );
}

#[test]
fn summaries_count_ownership_value_and_genesys() {
    let (_dir, core) = core();
    cards::add_card(
        core.db(),
        UpsertCard {
            passcode: MONSTER,
            name: "Magicien Sombre".into(),
            language: Language::FR,
            quantity: 2,
            set: "LOB".into(),
            rarity: CollectionRarity::ULTRA_RARE,
            first_edition: false,
            condition: Condition::NM,
            archetype: None,
            price_cents: 0,
            comment: None,
        },
    )
    .unwrap();
    decks::create(
        core.db(),
        input(
            "K9",
            vec![MONSTER, MONSTER, MONSTER],
            vec![LINK, XYZ],
            vec![],
        ),
    )
    .unwrap();
    let summary = &decks::list(core.db()).unwrap()[0];
    assert_eq!(
        (
            summary.counts.main,
            summary.counts.extra,
            summary.counts.side
        ),
        (3, 2, 0)
    );
    assert_eq!(summary.cover_passcode, Some(MONSTER));
    assert_eq!(summary.second_passcode, Some(LINK));
    assert_eq!(summary.owned, DeckOwned { owned: 2, total: 5 });
    assert_eq!(summary.value_cents, None, "no prices imported");
    assert_eq!(summary.genesys_points, None, "no Genesys list imported");
    assert_eq!(summary.genesys_forbidden, 1, "the Link monster");

    core.db()
        .write(|tx| {
            store::replace_genesys(
                tx,
                &std::collections::BTreeMap::from([(MONSTER, 7), (LINK, 50)]),
                &[],
            )
        })
        .unwrap();
    let summary = &decks::list(core.db()).unwrap()[0];
    assert_eq!(
        summary.genesys_points,
        Some(21),
        "the Link monster costs nothing: it is forbidden"
    );

    let shown =
        decks::deck_cards(core.db(), &[LINK, MONSTER, LINK, 999], CardLanguage::Fr).unwrap();
    assert_eq!(shown.len(), 2, "each once, unknown left out");
    assert_eq!(shown[0].card.passcode, LINK);
    assert_eq!(shown[0].card.genesys_points, 50);
    assert_eq!(shown[1].owned, 2);
    assert_eq!(shown[1].price_cents, None);
}

#[test]
fn tokens_and_skills_never_go_in_a_deck() {
    let (_dir, core) = core();
    let error = decks::create(
        core.db(),
        input("Jetons", vec![MONSTER, TOKEN], vec![], vec![]),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    assert_eq!(
        (error.fields[0].path.as_str(), error.fields[0].code.as_str()),
        ("main[1]", "not_playable")
    );
}

#[test]
fn the_cover_is_one_of_the_deck_s_cards_and_illustrates_it() {
    let (_dir, core) = core();
    let first = decks::create(
        core.db(),
        input("Sans couverture", vec![MONSTER, SPELL], vec![XYZ], vec![]),
    )
    .unwrap();
    assert_eq!(first.cover, None);
    let covered = decks::update(
        core.db(),
        &first.id,
        DeckInput {
            cover: Some(XYZ),
            ..input("Couverture", vec![MONSTER, SPELL], vec![XYZ], vec![])
        },
    )
    .unwrap();
    assert_eq!(covered.cover, Some(XYZ));
    let summary = &decks::list(core.db()).unwrap()[0];
    assert_eq!(
        (summary.cover_passcode, summary.second_passcode),
        (Some(XYZ), Some(MONSTER))
    );
    assert_eq!(
        decks::duplicate(core.db(), &first.id, "Copie")
            .unwrap()
            .cover,
        Some(XYZ)
    );

    let error = decks::update(
        core.db(),
        &first.id,
        DeckInput {
            cover: Some(LINK),
            ..input("Ailleurs", vec![MONSTER], vec![], vec![])
        },
    )
    .unwrap_err();
    assert_eq!(
        (error.fields[0].path.as_str(), error.fields[0].code.as_str()),
        ("cover", "not_in_deck")
    );
}

#[test]
fn the_opening_hand_groups_are_saved_with_the_deck_replaced_and_copied() {
    let (_dir, core) = core();
    let main = vec![MONSTER, MONSTER, SPELL];
    let deck = decks::create(
        core.db(),
        DeckInput {
            hand_groups: vec![
                group("  Starters ", 2, vec![MONSTER]),
                group("", 1, vec![SPELL]),
                at_most("Briques", 1, vec![SPELL, MONSTER]),
                exactly("Aucune", 0, vec![MONSTER]),
            ],
            ..input("Mains", main.clone(), vec![XYZ], vec![])
        },
    )
    .unwrap();
    assert_eq!(
        deck.hand_groups,
        vec![
            group("Starters", 2, vec![MONSTER]),
            group("", 1, vec![SPELL]),
            at_most("Briques", 1, vec![SPELL, MONSTER]),
            exactly("Aucune", 0, vec![MONSTER]),
        ]
    );
    assert_eq!(
        decks::get(core.db(), &deck.id).unwrap().hand_groups,
        deck.hand_groups
    );
    assert_eq!(
        decks::duplicate(core.db(), &deck.id, "Copie")
            .unwrap()
            .hand_groups,
        deck.hand_groups
    );

    // A save replaces them whole; one without them leaves none.
    let saved = decks::update(
        core.db(),
        &deck.id,
        DeckInput {
            hand_groups: vec![group("Tout", 3, vec![SPELL, MONSTER])],
            ..input("Mains", main.clone(), vec![XYZ], vec![])
        },
    )
    .unwrap();
    assert_eq!(
        saved.hand_groups,
        vec![group("Tout", 3, vec![SPELL, MONSTER])]
    );
    let cleared =
        decks::update(core.db(), &deck.id, input("Mains", main, vec![XYZ], vec![])).unwrap();
    assert!(cleared.hand_groups.is_empty());

    // Gone with the deck.
    decks::delete(core.db(), &deck.id).unwrap();
    let left: i64 = core
        .db()
        .read(|c| {
            Ok(c.query_row(
                "select (select count(*) from deck_hand_groups where deck_id = ?1)
                      + (select count(*) from deck_hand_cards where deck_id = ?1)",
                [&deck.id],
                |r| r.get(0),
            )?)
        })
        .unwrap();
    assert_eq!(left, 0);
}

#[test]
fn opening_hand_groups_hold_main_deck_cards_once_each() {
    let (_dir, core) = core();
    let error = decks::create(
        core.db(),
        DeckInput {
            hand_groups: vec![
                group(&"x".repeat(41), 0, vec![MONSTER, XYZ]),
                group("B", 7, vec![MONSTER, MONSTER]),
                at_most("C", 0, vec![MONSTER]),
                at_most("D", 7, vec![]),
                exactly("E", 7, vec![]),
            ],
            ..input("Refusé", vec![MONSTER], vec![XYZ], vec![])
        },
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    let fields: Vec<(&str, &str)> = error
        .fields
        .iter()
        .map(|f| (f.path.as_str(), f.code.as_str()))
        .collect();
    assert_eq!(
        fields,
        vec![
            ("handGroups", "too_many"),
            ("handGroups[0].name", "too_long"),
            ("handGroups[0].count", "invalid"),
            ("handGroups[0].cards[1]", "not_in_main"),
            ("handGroups[1].count", "invalid"),
            ("handGroups[1].cards[1]", "duplicate"),
            ("handGroups[2].count", "invalid"),
            ("handGroups[3].count", "invalid"),
            ("handGroups[4].count", "invalid"),
        ]
    );
}
