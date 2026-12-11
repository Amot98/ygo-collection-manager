//! The wishlist against a real database: adding with merge, changing, deleting, prices and the
//! « sous votre seuil » alert across two snapshots.

use rusqlite::params;

use crate::collection::cards;
use crate::collection::model::UpsertCard;
use crate::database::model::CardRow;
use crate::database::store;
use crate::error::ErrorCode;
use crate::settings::CardLanguage;
use crate::vocabulary::{CollectionRarity, Condition, Frame, Language};
use crate::wants::{self, WantInput};
use crate::{Core, Home};

const MAGICIAN: u32 = 46986414;
const POT: u32 = 55144522;

fn row(passcode: u32, name: &str) -> CardRow {
    CardRow {
        passcode,
        name: name.into(),
        description: None,
        pendulum_text: None,
        frame: Frame::NORMAL,
        attribute: None,
        card_type: None,
        subtypes: vec![],
        level: None,
        atk: None,
        def: None,
        ban_tcg: 3,
        extra: false,
        pendulum: false,
        archetype: None,
    }
}

fn core() -> (tempfile::TempDir, Core) {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(Home::at(dir.path().to_path_buf()).unwrap()).unwrap();
    core.db()
        .write(|tx| {
            store::upsert_cards(
                tx,
                &[row(MAGICIAN, "Dark Magician"), row(POT, "Pot of Greed")],
            )
        })
        .unwrap();
    (dir, core)
}

fn want(passcode: u32, quantity: u32) -> WantInput {
    WantInput {
        passcode,
        set_code: None,
        rarity: None,
        quantity,
        max_price_cents: None,
    }
}

/// A priced product: (id_product, passcode, set, rarity, trend).
type Product<'a> = (u32, u32, &'a str, Option<&'a str>, Option<u32>);

/// A snapshot holding these products.
fn snapshot(core: &Core, at: &str, products: &[Product<'_>]) {
    core.db()
        .write(|tx| {
            tx.execute(
                "insert into price_snapshots (imported_at, matched, unmatched, sets_resolved)
                 values (?1, 0, 0, 0)",
                [at],
            )?;
            let id = tx.last_insert_rowid();
            for (product, passcode, set, rarity, trend) in products {
                tx.execute(
                    "insert into card_prices (snapshot_id, id_product, passcode, set_code, id_expansion,
                       product_name, exact_match, trend_cents, rarity)
                     values (?1, ?2, ?3, ?4, 7, 'Dark Magician', 1, ?5, ?6)",
                    params![id, product, passcode, set, trend, rarity],
                )?;
            }
            Ok(())
        })
        .unwrap();
}

#[test]
fn adding_the_same_target_again_merges_and_deleting_gives_back_what_was_removed() {
    let (_dir, core) = core();
    let added = wants::add(
        core.db(),
        vec![
            want(MAGICIAN, 2),
            WantInput {
                set_code: Some(" lob ".into()),
                rarity: Some(CollectionRarity::ULTRA_RARE),
                max_price_cents: Some(5_00),
                ..want(MAGICIAN, 1)
            },
        ],
    )
    .unwrap();
    assert_eq!((added.ids.len(), added.merged), (2, 0));

    // The same target: the quantity rises to the larger, a given maximum replaces the old one.
    let again = wants::add(
        core.db(),
        vec![
            want(MAGICIAN, 1),
            WantInput {
                set_code: Some("LOB".into()),
                rarity: Some(CollectionRarity::ULTRA_RARE),
                max_price_cents: Some(4_00),
                ..want(MAGICIAN, 3)
            },
        ],
    )
    .unwrap();
    assert_eq!(again.merged, 2);
    assert_eq!(again.ids, added.ids);
    let list = wants::list(core.db(), CardLanguage::En).unwrap();
    assert_eq!(list.len(), 2);
    let any = list.iter().find(|w| w.set_code.is_none()).unwrap();
    let lob = list.iter().find(|w| w.set_code.is_some()).unwrap();
    assert_eq!((any.quantity, any.max_price_cents), (2, None));
    assert_eq!(
        (lob.set_code.as_deref(), lob.quantity, lob.max_price_cents),
        (Some("LOB"), 3, Some(4_00))
    );
    assert_eq!(lob.english_name, "Dark Magician");

    let removed = wants::delete(core.db(), &[lob.id.clone(), "nothing".into()]).unwrap();
    assert_eq!(
        removed,
        vec![WantInput {
            set_code: Some("LOB".into()),
            rarity: Some(CollectionRarity::ULTRA_RARE),
            max_price_cents: Some(4_00),
            ..want(MAGICIAN, 3)
        }]
    );
    assert_eq!(wants::list(core.db(), CardLanguage::En).unwrap().len(), 1);
}

#[test]
fn a_change_onto_another_want_s_target_is_refused() {
    let (_dir, core) = core();
    let ids = wants::add(
        core.db(),
        vec![
            want(MAGICIAN, 1),
            WantInput {
                set_code: Some("LOB".into()),
                ..want(MAGICIAN, 1)
            },
        ],
    )
    .unwrap()
    .ids;
    let error = wants::update(
        core.db(),
        &ids[1],
        WantInput {
            set_code: None,
            ..want(MAGICIAN, 2)
        },
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
    assert_eq!(
        (
            error.fields[0].path.as_str(),
            error.fields[0].code.as_str(),
            error.fields[0].value.as_deref()
        ),
        ("setCode", "taken", Some(ids[0].as_str()))
    );
    wants::update(
        core.db(),
        &ids[1],
        WantInput {
            set_code: Some("SDY".into()),
            max_price_cents: Some(1_00),
            ..want(MAGICIAN, 2)
        },
    )
    .unwrap();
    assert_eq!(
        wants::update(core.db(), "nothing", want(POT, 1))
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );
}

#[test]
fn inputs_are_checked_field_by_field() {
    let (_dir, core) = core();
    let error = wants::add(
        core.db(),
        vec![
            want(MAGICIAN, 1),
            WantInput {
                set_code: Some("TOOLONGSET".into()),
                max_price_cents: Some(wants::PRICE_MAX_CENTS + 1),
                ..want(12345, 0)
            },
            want(POT, 100),
        ],
    )
    .unwrap_err();
    let fields: Vec<(&str, &str)> = error
        .fields
        .iter()
        .map(|f| (f.path.as_str(), f.code.as_str()))
        .collect();
    assert_eq!(
        fields,
        vec![
            ("wants[1].passcode", "unknown_card"),
            ("wants[1].setCode", "too_long"),
            ("wants[1].quantity", "min"),
            ("wants[1].maxPriceCents", "max"),
            ("wants[2].quantity", "max"),
        ]
    );
    assert!(
        wants::list(core.db(), CardLanguage::En).unwrap().is_empty(),
        "nothing added"
    );
    assert_eq!(
        wants::add(core.db(), vec![]).unwrap_err().fields[0].path,
        "wants"
    );
}

#[test]
fn prices_match_the_target_and_tell_when_they_fell_below_the_maximum() {
    let (_dir, core) = core();
    wants::add(
        core.db(),
        vec![
            // Any printing, at most 3 €.
            WantInput {
                max_price_cents: Some(3_00),
                ..want(MAGICIAN, 1)
            },
            // The Ultra Rare of LOB, at most 10 €.
            WantInput {
                set_code: Some("LOB".into()),
                rarity: Some(CollectionRarity::ULTRA_RARE),
                max_price_cents: Some(10_00),
                ..want(MAGICIAN, 1)
            },
            // No maximum: a price, never an alert.
            want(POT, 1),
        ],
    )
    .unwrap();
    let list = wants::list(core.db(), CardLanguage::En).unwrap();
    assert!(
        list.iter().all(|w| w.price.is_none() && !w.below),
        "no prices yet"
    );

    snapshot(
        &core,
        "2026-11-01T00:00:00.000000Z",
        &[
            (1, MAGICIAN, "LOB", Some("ULTRA_RARE"), Some(12_00)),
            (2, MAGICIAN, "SDY", Some("COMMON"), Some(4_00)),
            (3, POT, "LOB", Some("RARE"), Some(50)),
        ],
    );
    snapshot(
        &core,
        "2026-12-01T00:00:00.000000Z",
        &[
            (1, MAGICIAN, "LOB", Some("ULTRA_RARE"), Some(9_00)),
            (2, MAGICIAN, "SDY", Some("COMMON"), Some(3_50)),
            (4, MAGICIAN, "LOB", Some("SECRET_RARE"), Some(2_00)),
            (5, MAGICIAN, "MP22", None, None),
            (3, POT, "LOB", Some("RARE"), Some(40)),
        ],
    );
    let list = wants::list(core.db(), CardLanguage::En).unwrap();
    let any = list
        .iter()
        .find(|w| w.passcode == MAGICIAN && w.set_code.is_none())
        .unwrap();
    let lob = list.iter().find(|w| w.set_code.is_some()).unwrap();
    let pot = list.iter().find(|w| w.passcode == POT).unwrap();

    // Any printing: the cheapest priced product (the Secret Rare, new in this snapshot).
    let price = any.price.as_ref().unwrap();
    assert_eq!(
        (
            price.id_product,
            price.trend_cents,
            price.previous_trend_cents
        ),
        (4, 2_00, Some(4_00))
    );
    assert!(any.below && any.newly_below);
    assert_eq!(any.expansion_name, None, "no set targeted");

    // LOB Ultra Rare: 12 € → 9 €, under 10 €.
    let price = lob.price.as_ref().unwrap();
    assert_eq!(
        (
            price.id_product,
            price.trend_cents,
            price.previous_trend_cents
        ),
        (1, 9_00, Some(12_00))
    );
    assert!(lob.below && lob.newly_below);

    assert_eq!(pot.price.as_ref().unwrap().trend_cents, 40);
    assert!(!pot.below && !pot.newly_below);

    // A product the user removed from the prices does not count; one rarity chosen by the user
    // counts as that rarity.
    core.db()
        .write(|tx| {
            tx.execute(
                "insert into price_products_removed (id_product, removed_at) values (4, 'now')",
                [],
            )?;
            tx.execute(
                "insert into price_rarity_choices (id_product, rarity, chosen_at)
                 values (2, 'ULTRA_RARE', 'now')",
                [],
            )?;
            Ok(())
        })
        .unwrap();
    let list = wants::list(core.db(), CardLanguage::En).unwrap();
    let any = list
        .iter()
        .find(|w| w.passcode == MAGICIAN && w.set_code.is_none())
        .unwrap();
    assert_eq!(any.price.as_ref().unwrap().id_product, 2);
    assert!(!any.below, "3,50 € is above 3 €");
    let lob = list.iter().find(|w| w.set_code.is_some()).unwrap();
    assert_eq!(lob.price.as_ref().unwrap().id_product, 1, "SDY is not LOB");

    // Still below at the next update: no longer « passée sous votre seuil ».
    snapshot(
        &core,
        "2026-12-08T00:00:00.000000Z",
        &[(1, MAGICIAN, "LOB", Some("ULTRA_RARE"), Some(8_50))],
    );
    let list = wants::list(core.db(), CardLanguage::En).unwrap();
    let lob = list.iter().find(|w| w.set_code.is_some()).unwrap();
    assert!(lob.below && !lob.newly_below);
}

#[test]
fn owned_counts_the_copies_that_match_the_target() {
    let (_dir, core) = core();
    for (set, rarity, quantity) in [
        ("LOB", CollectionRarity::ULTRA_RARE, 2),
        ("SDY", CollectionRarity::COMMON, 1),
    ] {
        cards::add_card(
            core.db(),
            UpsertCard {
                passcode: MAGICIAN,
                name: "Magicien Sombre".into(),
                language: Language::FR,
                quantity,
                set: set.into(),
                rarity,
                first_edition: false,
                condition: Condition::NM,
                archetype: None,
                price_cents: 0,
                comment: None,
            },
        )
        .unwrap();
    }
    wants::add(
        core.db(),
        vec![
            want(MAGICIAN, 4),
            WantInput {
                set_code: Some("LOB".into()),
                ..want(MAGICIAN, 3)
            },
            WantInput {
                rarity: Some(CollectionRarity::COMMON),
                ..want(MAGICIAN, 3)
            },
        ],
    )
    .unwrap();
    let mut owned: Vec<u32> = wants::list(core.db(), CardLanguage::En)
        .unwrap()
        .iter()
        .map(|w| w.owned)
        .collect();
    owned.sort_unstable();
    assert_eq!(owned, vec![1, 2, 3]);
}
