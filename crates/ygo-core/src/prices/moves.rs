//! The collection's price moves: every printing the collection holds, priced in the latest
//! snapshot and in the one before it, kept when its trend moved by at least the alert threshold
//! (`Settings::price_alert_percent`) either way. Worked out on read, like the wishlist's « newly
//! below »: the snapshots are kept anyway (D11), so nothing is stored.

use rusqlite::{Connection, params};
use serde::Serialize;
use specta::Type;

use crate::collection::store as collection_store;
use crate::error::AppResult;
use crate::prices::query::row_trend;
use crate::settings::{self, CardLanguage};
use crate::storage::Db;
use crate::vocabulary::CollectionRarity;

/// One printing of the collection whose trend moved.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PriceMove {
    pub passcode: u32,
    /// In the requested language, English failing a translation, the row's own name failing both.
    pub name: String,
    pub set_code: String,
    pub rarity: CollectionRarity,
    /// Copies the collection holds of this printing, every language, condition and edition.
    pub quantity: u32,
    pub previous_cents: u32,
    pub current_cents: u32,
}

/// The moves between the two latest snapshots.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PriceMoves {
    /// The threshold applied, in percent.
    pub percent: u32,
    /// When the snapshot before and the latest were produced; `None` until two exist.
    pub previous_at: Option<String>,
    pub latest_at: Option<String>,
    /// Largest move first (in percent, either way), then by name.
    pub moves: Vec<PriceMove>,
}

pub fn moves(db: &Db, lang: CardLanguage) -> AppResult<PriceMoves> {
    let percent = settings::get(db)?.price_alert_percent;
    db.read(|conn| moves_in(conn, lang, percent))
}

fn moves_in(conn: &Connection, lang: CardLanguage, percent: u32) -> AppResult<PriceMoves> {
    let snapshots = conn
        .prepare_cached(
            "select id, coalesce(export_created_at, imported_at) from price_snapshots
             order by id desc limit 2",
        )?
        .query_map([], |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let Ok([(latest, latest_at), (previous, previous_at)]) = <[_; 2]>::try_from(snapshots) else {
        return Ok(PriceMoves {
            percent,
            previous_at: None,
            latest_at: None,
            moves: Vec::new(),
        });
    };
    let collection_id = collection_store::collection_id(conn)?;
    let mut statement = conn.prepare(&format!(
        "select c.passcode, coalesce(t.name, d.name, min(c.name)), c.set_code, c.rarity,
                sum(c.quantity), {}, {}
         from collection_cards c
         left join cards d on d.passcode = c.passcode
         left join card_translations t on t.passcode = c.passcode and t.lang = ?4
         where c.collection_id = ?1
         group by c.passcode, c.set_code, c.rarity",
        row_trend("?2"),
        row_trend("?3"),
    ))?;
    let mut moves = statement
        .query_map(
            params![collection_id, previous, latest, lang.code()],
            |row| {
                Ok((
                    PriceMove {
                        passcode: row.get(0)?,
                        name: row.get(1)?,
                        set_code: row.get(2)?,
                        rarity: row.get(3)?,
                        quantity: row.get(4)?,
                        previous_cents: 0,
                        current_cents: 0,
                    },
                    row.get::<_, Option<u32>>(5)?,
                    row.get::<_, Option<u32>>(6)?,
                ))
            },
        )?
        .filter_map(|row| match row {
            Ok((m, Some(before), Some(now))) if moved(before, now, percent) => {
                Some(Ok(PriceMove {
                    previous_cents: before,
                    current_cents: now,
                    ..m
                }))
            }
            Ok(_) => None,
            Err(e) => Some(Err(e)),
        })
        .collect::<Result<Vec<_>, _>>()?;
    let change = |m: &PriceMove| {
        (i64::from(m.current_cents) - i64::from(m.previous_cents)).unsigned_abs() as f64
            / f64::from(m.previous_cents)
    };
    moves.sort_by(|a, b| {
        change(b)
            .total_cmp(&change(a))
            .then_with(|| crate::text::fold(&a.name).cmp(&crate::text::fold(&b.name)))
            .then_with(|| a.set_code.cmp(&b.set_code))
    });
    Ok(PriceMoves {
        percent,
        previous_at: Some(previous_at),
        latest_at: Some(latest_at),
        moves,
    })
}

/// The trend moved by at least `percent` of what it was. A card that had no price (0) is not a
/// move: there is no percentage of nothing.
fn moved(before: u32, now: u32, percent: u32) -> bool {
    before > 0
        && before != now
        && (i64::from(now) - i64::from(before)).unsigned_abs() * 100
            >= u64::from(before) * u64::from(percent)
}

#[cfg(test)]
mod tests {
    use rusqlite::params;

    use super::{moved, moves};
    use crate::collection::cards;
    use crate::collection::model::UpsertCard;
    use crate::database::model::CardRow;
    use crate::database::store;
    use crate::settings::{self, CardLanguage, SettingsPatch};
    use crate::vocabulary::{CollectionRarity, Condition, Frame, Language};
    use crate::{Core, ErrorCode, Home};

    const MAGICIAN: u32 = 46986414;
    const POT: u32 = 55144522;
    const KURIBOH: u32 = 40640057;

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

    fn own(core: &Core, passcode: u32, set: &str, rarity: CollectionRarity, language: Language) {
        cards::add_card(
            core.db(),
            UpsertCard {
                passcode,
                name: "Carte".into(),
                language,
                quantity: 2,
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

    /// A snapshot pricing (id_product, passcode, set, rarity, trend).
    fn snapshot(core: &Core, at: &str, products: &[(u32, u32, &str, &str, u32)]) {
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
                         values (?1, ?2, ?3, ?4, 7, 'x', 1, ?5, ?6)",
                        params![id, product, passcode, set, trend, rarity],
                    )?;
                }
                Ok(())
            })
            .unwrap();
    }

    #[test]
    fn the_collections_printings_that_moved_between_the_two_latest_snapshots() {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(Home::at(dir.path().to_path_buf()).unwrap()).unwrap();
        core.db()
            .write(|tx| {
                store::upsert_cards(
                    tx,
                    &[
                        row(MAGICIAN, "Dark Magician"),
                        row(POT, "Pot of Greed"),
                        row(KURIBOH, "Kuriboh"),
                    ],
                )
            })
            .unwrap();
        own(
            &core,
            MAGICIAN,
            "LOB",
            CollectionRarity::ULTRA_RARE,
            Language::FR,
        );
        own(
            &core,
            MAGICIAN,
            "LOB",
            CollectionRarity::ULTRA_RARE,
            Language::EN,
        );
        own(&core, POT, "LOB", CollectionRarity::RARE, Language::EN);
        own(
            &core,
            KURIBOH,
            "MRD",
            CollectionRarity::COMMON,
            Language::EN,
        );

        let none = moves(core.db(), CardLanguage::En).unwrap();
        assert_eq!(
            (none.percent, none.moves.len(), none.latest_at),
            (10, 0, None)
        );

        snapshot(
            &core,
            "2026-11-01T00:00:00.000000Z",
            &[
                (1, MAGICIAN, "LOB", "ULTRA_RARE", 10_00),
                (2, POT, "LOB", "RARE", 1_00),
                (3, KURIBOH, "MRD", "COMMON", 50),
            ],
        );
        assert!(
            moves(core.db(), CardLanguage::En).unwrap().moves.is_empty(),
            "one snapshot"
        );
        snapshot(
            &core,
            "2026-12-01T00:00:00.000000Z",
            &[
                (1, MAGICIAN, "LOB", "ULTRA_RARE", 8_00),
                (2, POT, "LOB", "RARE", 1_05),
                (3, KURIBOH, "MRD", "COMMON", 1_00),
            ],
        );
        let found = moves(core.db(), CardLanguage::En).unwrap();
        assert_eq!(
            found.previous_at.as_deref(),
            Some("2026-11-01T00:00:00.000000Z")
        );
        let seen: Vec<_> = found
            .moves
            .iter()
            .map(|m| {
                (
                    m.name.as_str(),
                    m.quantity,
                    m.previous_cents,
                    m.current_cents,
                )
            })
            .collect();
        assert_eq!(
            seen,
            [("Kuriboh", 2, 50, 1_00), ("Dark Magician", 4, 10_00, 8_00)],
            "largest move first, the two languages of one printing together, +5 % left out"
        );

        settings::update(
            core.db(),
            SettingsPatch {
                price_alert_percent: Some(150),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(moves(core.db(), CardLanguage::En).unwrap().moves.is_empty());
        let refused = settings::update(
            core.db(),
            SettingsPatch {
                price_alert_percent: Some(0),
                ..Default::default()
            },
        )
        .unwrap_err();
        assert_eq!(refused.code, ErrorCode::Validation);
    }

    #[test]
    fn a_move_is_at_least_the_threshold_either_way() {
        assert!(moved(10_00, 11_00, 10));
        assert!(moved(10_00, 9_00, 10));
        assert!(!moved(10_00, 10_99, 10));
        assert!(!moved(0, 5_00, 10), "no percentage of nothing");
        assert!(!moved(5_00, 5_00, 0), "an unchanged price never moved");
    }
}
