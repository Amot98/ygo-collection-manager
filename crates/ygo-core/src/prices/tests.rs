//! The price import end to end: a small Database, a small Cardmarket export, and what comes out.

use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::collection::cards;
use crate::collection::model::UpsertCard;
use crate::collection::search::{self, CollectionFilters, CollectionQuery};
use crate::collection::{breakdown, completion, value};
use crate::database::import as database_import;
use crate::database::model::{CardRow, PrintingKey};
use crate::database::store;
use crate::database::upstream::Upstream;
use crate::error::ErrorCode;
use crate::imports::job::ImportJob;
use crate::prices::import::{self, PriceImportRequest, SNAPSHOTS_KEPT};
use crate::prices::query;
use crate::prices::{choices, download};
use crate::test_server::Server;
use crate::vocabulary::{
    CollectionRarity, Condition, DatabaseRarity, Frame, ImportStage, ImportStatus, Language,
};
use crate::{Core, Home};

fn card(passcode: u32, name: &str) -> CardRow {
    CardRow {
        passcode,
        name: name.into(),
        description: None,
        pendulum_text: None,
        frame: Frame::EFFECT,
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

/// LOB holds Dark Magician and Cyber Dragon (and Cyber Dragon Core, for near misses); SDY holds
/// Dark Magician too.
fn database(core: &Core) {
    core.db()
        .write(|tx| {
            store::upsert_set(
                tx,
                "LOB",
                "Legend of Blue Eyes White Dragon",
                126,
                Some("2002-03-08T00:00:00.000000Z"),
            )?;
            store::upsert_set(
                tx,
                "SDY",
                "Starter Deck: Yugi",
                50,
                Some("2002-03-29T00:00:00.000000Z"),
            )?;
            store::upsert_cards(
                tx,
                &[
                    card(46986414, "Dark Magician"),
                    card(70095154, "Cyber Dragon"),
                    card(23893227, "Cyber Dragon Core"),
                ],
            )?;
            let printing = |passcode, number: &str| PrintingKey {
                passcode,
                number: number.into(),
                rarity: DatabaseRarity::ULTRA_RARE,
            };
            store::insert_printings(
                tx,
                "LOB",
                &[
                    printing(46986414, "005"),
                    printing(70095154, "010"),
                    printing(23893227, "011"),
                ],
            )?;
            // Dark Magician's second product in LOB is told apart by its price.
            store::insert_printings(
                tx,
                "LOB",
                &[PrintingKey {
                    passcode: 46986414,
                    number: "005".into(),
                    rarity: DatabaseRarity::QUARTER_CENTURY_SECRET_RARE,
                }],
            )?;
            store::insert_printings(tx, "SDY", &[printing(46986414, "006")])?;
            Ok(())
        })
        .unwrap();
}

struct Export {
    guide: PathBuf,
    singles: PathBuf,
    sealed: PathBuf,
}

/// Each export is a day's file: its own creation time (« a » keeps 02:53:33), or the import
/// would recognise it as the one already imported.
fn export(dir: &Path, tag: &str, dark_magician_trend: f64) -> Export {
    static EXPORTS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let n = EXPORTS.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let time = if tag == "a" {
        "02:53:33".to_owned()
    } else {
        format!("03:{:02}:{:02}", n / 60 % 60, n % 60)
    };
    let write = |name: &str, body: String| {
        let path = dir.join(format!("{name}-{tag}.json"));
        std::fs::write(&path, body).unwrap();
        path
    };
    let sealed = write(
        "products_nonsingles",
        r#"{"version":1,"createdAt":"2026-10-13T12:30:29+0200","products":[
            {"idProduct":900,"name":"Legend of Blue Eyes White Dragon Booster","idCategory":6,"idExpansion":1},
            {"idProduct":901,"name":"Legend of Blue Eyes White Dragon Booster Display","idCategory":6,"idExpansion":1},
            {"idProduct":902,"name":"Legend of Blue Eyes White Dragon Booster (Japanese)","idCategory":6,"idExpansion":2},
            {"idProduct":904,"name":"Some Unknown Collection Booster","idCategory":6,"idExpansion":4},
            {"idProduct":905,"name":"Legend of Blue Eyes White Dragon Box","idCategory":6,"idExpansion":5}]}"#
            .into(),
    );
    let singles = write(
        "products_singles",
        r#"{"version":1,"createdAt":"2026-10-13T12:30:26+0200","products":[
            {"idProduct":100,"name":"Dark Magician","idCategory":5,"idExpansion":1},
            {"idProduct":101,"name":"Dark Magician (V.2)","idCategory":5,"idExpansion":1},
            {"idProduct":102,"name":"Cyber Dragon Cor","idCategory":5,"idExpansion":1},
            {"idProduct":103,"name":"Blue-Eyes White Dragon","idCategory":5,"idExpansion":1},
            {"idProduct":104,"name":"Dark Magician","idCategory":5,"idExpansion":2},
            {"idProduct":105,"name":"Dark Magician","idCategory":5,"idExpansion":3},
            {"idProduct":106,"name":"Mirror Force","idCategory":5,"idExpansion":4},
            {"idProduct":107,"name":"Dark Magician","idCategory":5},
            {"idProduct":109,"name":"Trap Hole","idCategory":5,"idExpansion":5},
            {"idProduct":110,"name":"Pot of Greed","idCategory":5,"idExpansion":5},
            {"idProduct":108,"name":"Booster Pack","idCategory":6,"idExpansion":1}]}"#
            .into(),
    );
    let guide = write(
        "price_guide",
        format!(
            r#"{{"version":1,"createdAt":"2026-10-14T{time}+0200","priceGuides":[
            {{"idProduct":100,"idCategory":5,"avg":2.0,"low":0.5,"trend":{dark_magician_trend},"avg1":2.1,"avg7":2.2,"avg30":2.3}},
            {{"idProduct":101,"idCategory":5,"trend":9.99}},
            {{"idProduct":102,"idCategory":5,"trend":0.10}},
            {{"idProduct":105,"idCategory":5,"trend":0.50}},
            {{"idProduct":104,"idCategory":5,"trend":42.0}},
            {{"idProduct":900,"idCategory":6,"trend":3.0}}]}}"#
        ),
    );
    Export {
        guide,
        singles,
        sealed,
    }
}

fn request(export: &Export) -> PriceImportRequest {
    PriceImportRequest {
        price_guide_path: export.guide.display().to_string(),
        singles_path: export.singles.display().to_string(),
        non_singles_path: export.sealed.display().to_string(),
    }
}

fn run(core: &Core, export: &Export) -> ImportJob {
    let id = import::start(core, request(export)).unwrap().id;
    for _ in 0..500 {
        let job = core
            .imports
            .jobs
            .list(None)
            .into_iter()
            .find(|j| j.id == id)
            .unwrap();
        if !matches!(job.status, ImportStatus::PENDING | ImportStatus::RUNNING) {
            std::thread::sleep(Duration::from_millis(20));
            return job;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("price import did not finish");
}

fn counts(job: &ImportJob, stage: ImportStage) -> Vec<(String, u32)> {
    job.stages
        .iter()
        .find(|s| s.stage == stage)
        .unwrap()
        .counts
        .iter()
        .map(|(k, v)| (k.clone(), *v))
        .collect()
}

fn setup() -> (tempfile::TempDir, Core) {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(Home::at(dir.path().join("home")).unwrap()).unwrap();
    database(&core);
    (dir, core)
}

#[test]
fn matches_expansions_then_singles_then_prices_and_drops_the_rest() {
    let (dir, core) = setup();
    let job = run(&core, &export(dir.path(), "a", 2.5));
    assert_eq!(job.status, ImportStatus::COMPLETED, "{:?}", job.error);
    assert_eq!(job.scope, None);
    // LOB resolves by name; 3 has no sealed product and is SDY by its cards. The Japanese run
    // (its cards are SDY's too), the unknown collection, and 5 (named after LOB, none of its
    // cards printed there) do not.
    assert_eq!(
        counts(&job, ImportStage::EXPANSIONS),
        [
            ("resolved".into(), 1),
            ("resolvedByContent".into(), 1),
            ("unresolved".into(), 3)
        ]
    );
    // 100, 101 (V.2), 102 (near miss), 105 match; 103 is not printed in LOB, 107 has no
    // expansion; 104, 106, 109 and 110 are in expansions without a set.
    assert_eq!(
        counts(&job, ImportStage::PRODUCTS),
        [
            ("matched".into(), 4),
            ("noSet".into(), 4),
            ("unmatched".into(), 2)
        ]
    );
    assert_eq!(
        counts(&job, ImportStage::PRICES),
        [
            ("covered".into(), 3),
            ("uncovered".into(), 1),
            ("unpriced".into(), 0),
            ("written".into(), 4)
        ]
    );

    let prices = query::card_prices(core.db(), 46986414).unwrap();
    let rows: Vec<_> = prices
        .iter()
        .map(|p| (p.set_code.as_str(), p.version, p.trend_cents))
        .collect();
    assert_eq!(
        rows,
        [
            ("SDY", None, Some(50)),
            ("LOB", None, Some(250)),
            ("LOB", Some(2), Some(999))
        ],
        "newest set first, base printing first"
    );
    assert_eq!(prices[1].avg30_cents, Some(230));
    let expansions: Vec<_> = prices
        .iter()
        .map(|p| (p.id_expansion, p.expansion_name.as_deref()))
        .collect();
    assert_eq!(
        expansions,
        [
            (3, None),
            (1, Some("Legend of Blue Eyes White Dragon")),
            (1, Some("Legend of Blue Eyes White Dragon"))
        ],
        "named after its sealed products; 3 has none"
    );
    let rarities: Vec<_> = prices
        .iter()
        .map(|p| (p.rarity, p.rarity_estimated))
        .collect();
    assert_eq!(
        rarities,
        [
            (Some(DatabaseRarity::ULTRA_RARE), false),
            (Some(DatabaseRarity::ULTRA_RARE), true),
            (Some(DatabaseRarity::QUARTER_CENTURY_SECRET_RARE), true)
        ],
        "one product for one rarity: certain; two far apart in price: estimated"
    );
    assert_eq!(
        prices[1].updated_at, "2026-10-14T00:53:33.000000Z",
        "the export's own date"
    );
    let near = query::card_prices(core.db(), 23893227).unwrap();
    assert!(!near[0].exact_match, "a near miss is flagged");

    // Base printing in a set; cheapest otherwise.
    let in_lob = query::best_prices(core.db(), &[46986414, 89631139], Some("lob")).unwrap();
    assert_eq!(
        in_lob.iter().map(|p| p.trend_cents).collect::<Vec<_>>(),
        [Some(250)]
    );
    let cheapest = query::best_prices(core.db(), &[46986414], None).unwrap();
    assert_eq!(cheapest[0].trend_cents, Some(50));
}

#[test]
fn each_import_is_a_snapshot_and_history_follows_a_product() {
    let (dir, core) = setup();
    run(&core, &export(dir.path(), "a", 2.5));
    run(&core, &export(dir.path(), "b", 3.0));
    let lob = query::card_prices(core.db(), 46986414)
        .unwrap()
        .into_iter()
        .find(|p| p.id_product == 100)
        .unwrap();
    assert_eq!(lob.trend_cents, Some(300), "the latest snapshot is current");
    assert_eq!(
        lob.history
            .iter()
            .map(|p| p.trend_cents)
            .collect::<Vec<_>>(),
        [Some(250), Some(300)]
    );

    for i in 0..SNAPSHOTS_KEPT {
        run(&core, &export(dir.path(), &format!("x{i}"), 1.0));
    }
    let kept: i64 = core
        .db()
        .read(|c| Ok(c.query_row("select count(*) from price_snapshots", [], |r| r.get(0))?))
        .unwrap();
    assert_eq!(kept, SNAPSHOTS_KEPT);
}

#[test]
fn the_collection_is_valued_at_market_where_priced() {
    let (dir, core) = setup();
    let of_rarity =
        |set: &str, passcode: u32, quantity: u32, price_cents: u32, rarity| UpsertCard {
            passcode,
            name: "x".into(),
            language: Language::EN,
            quantity,
            set: set.into(),
            rarity,
            first_edition: false,
            condition: Condition::NM,
            archetype: None,
            price_cents,
            comment: None,
        };
    let owned = |set: &str, passcode: u32, quantity: u32, price_cents: u32| {
        of_rarity(
            set,
            passcode,
            quantity,
            price_cents,
            CollectionRarity::ULTRA_RARE,
        )
    };
    cards::add_cards(
        core.db(),
        vec![
            owned("LOB", 46986414, 2, 100),
            owned("XYZ", 46986414, 1, 700),
            of_rarity(
                "LOB",
                46986414,
                1,
                300,
                CollectionRarity::QUARTER_CENTURY_SECRET_RARE,
            ),
        ],
    )
    .unwrap();
    assert_eq!(
        cards::summary(core.db()).unwrap().estimated_value_cents,
        1200,
        "no prices yet: the user's own"
    );

    run(&core, &export(dir.path(), "a", 2.5));
    let summary = cards::summary(core.db()).unwrap();
    assert_eq!(
        (
            summary.declared_value_cents,
            summary.estimated_value_cents,
            summary.priced_rows
        ),
        (1200, 2 * 250 + 999 + 700, 2),
        "each row at its rarity's product"
    );
    assert_eq!(
        summary.prices_updated_at.as_deref(),
        Some("2026-10-14T00:53:33.000000Z")
    );

    let page = search::search(
        core.db(),
        CollectionQuery {
            q: None,
            ask: None,
            page: 0,
            page_size: 10,
            sort: vec![],
            filters: CollectionFilters::default(),
        },
    )
    .unwrap();
    assert_eq!(page.estimated_value_cents, 2199);
    let market = |rarity| {
        page.items
            .iter()
            .find(|r| r.set == "LOB" && r.rarity == rarity)
            .and_then(|r| r.market.as_ref())
            .and_then(|m| m.trend_cents)
    };
    assert_eq!(market(CollectionRarity::ULTRA_RARE), Some(250));
    assert_eq!(
        market(CollectionRarity::QUARTER_CENTURY_SECRET_RARE),
        Some(999)
    );
    let lob = page.items.iter().find(|r| r.set == "LOB").unwrap();
    assert_eq!(lob.kind.as_ref().map(|k| k.frame), Some(Frame::EFFECT));
    assert!(
        page.items
            .iter()
            .find(|r| r.set == "XYZ")
            .unwrap()
            .market
            .is_none()
    );
}

#[test]
fn the_value_history_prices_todays_rows_at_every_snapshot() {
    let (dir, core) = setup();
    let owned = |set: &str, quantity: u32, price_cents: u32| UpsertCard {
        passcode: 46986414,
        name: "Dark Magician".into(),
        language: Language::EN,
        quantity,
        set: set.into(),
        rarity: CollectionRarity::ULTRA_RARE,
        first_edition: false,
        condition: Condition::NM,
        archetype: None,
        price_cents,
        comment: None,
    };
    let all = CollectionFilters::default();
    let history = |q: Option<&str>, filters: &CollectionFilters| {
        value::value_history(core.db(), q, None, filters)
            .unwrap()
            .into_iter()
            .map(|p| (p.estimated_value_cents, p.priced_rows))
            .collect::<Vec<_>>()
    };
    cards::add_cards(core.db(), vec![owned("LOB", 2, 100), owned("XYZ", 1, 700)]).unwrap();
    assert_eq!(history(None, &all), [], "no price import, no curve");

    run(&core, &export(dir.path(), "a", 2.5));
    run(&core, &export(dir.path(), "b", 3.0));
    // XYZ is never priced: its own price at every point (D10).
    assert_eq!(
        history(None, &all),
        [(2 * 250 + 700, 1), (2 * 300 + 700, 1)]
    );
    let points = value::value_history(core.db(), None, None, &all).unwrap();
    assert_eq!(
        points[0].at, "2026-10-14T00:53:33.000000Z",
        "the export's own date"
    );

    let lob = CollectionFilters {
        set: vec!["lob".into()],
        ..Default::default()
    };
    assert_eq!(
        history(None, &lob),
        [(500, 1), (600, 1)],
        "a search's rows only"
    );
    assert_eq!(history(Some("magician"), &lob), [(500, 1), (600, 1)]);
    assert_eq!(
        history(Some("46986414"), &lob),
        [(1200, 1), (1300, 1)],
        "an owned passcode, as the search"
    );
    assert_eq!(
        history(Some("cyber"), &all),
        [(0, 0), (0, 0)],
        "nothing matches: worth nothing"
    );
    assert_eq!(
        history(Some("x"), &all),
        [],
        "a lone letter matches nothing"
    );

    // Today's rows: a copy added now counts at every snapshot's price.
    cards::add_cards(core.db(), vec![owned("LOB", 1, 100)]).unwrap();
    assert_eq!(history(None, &lob), [(750, 1), (900, 1)]);
}

#[test]
fn sets_are_completed_by_any_copy_of_each_card_and_the_rest_is_priced() {
    let (dir, core) = setup();
    let owned = |set: &str, language: Language| UpsertCard {
        passcode: 46986414,
        name: "Dark Magician".into(),
        language,
        quantity: 1,
        set: set.into(),
        rarity: CollectionRarity::ULTRA_RARE,
        first_edition: false,
        condition: Condition::NM,
        archetype: None,
        price_cents: 100,
        comment: None,
    };
    let all = CollectionFilters::default();
    let sets = |q: Option<&str>, filters: &CollectionFilters| {
        completion::set_completion(core.db(), q, None, filters)
            .unwrap()
            .into_iter()
            .map(|s| {
                (
                    s.code,
                    s.owned,
                    s.total,
                    s.missing_cost_cents,
                    s.missing_unpriced,
                )
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(sets(None, &all), [], "no copies, no sets");

    // A set the Database does not know counts for nothing.
    cards::add_cards(
        core.db(),
        vec![owned("LOB", Language::EN), owned("XYZ", Language::EN)],
    )
    .unwrap();
    assert_eq!(
        sets(None, &all),
        [("LOB".into(), 1, 3, 0, 2)],
        "no prices: every missing card unpriced"
    );

    run(&core, &export(dir.path(), "a", 2.5));
    // Missing: Cyber Dragon (unpriced in LOB) and Cyber Dragon Core (0,10 €).
    assert_eq!(sets(None, &all), [("LOB".into(), 1, 3, 10, 1)]);

    cards::add_cards(core.db(), vec![owned("SDY", Language::FR)]).unwrap();
    assert_eq!(
        sets(None, &all),
        [("SDY".into(), 1, 1, 0, 0), ("LOB".into(), 1, 3, 10, 1)],
        "the closest to complete first"
    );
    let french = CollectionFilters {
        language: vec![Language::FR],
        ..Default::default()
    };
    assert_eq!(
        sets(None, &french),
        [("SDY".into(), 1, 1, 0, 0)],
        "only matching copies count"
    );
    assert_eq!(
        sets(Some("46986414"), &french).len(),
        2,
        "an owned passcode, as the search"
    );
    assert_eq!(sets(Some("cyber"), &all), []);
    assert_eq!(sets(Some("x"), &all), [], "a lone letter matches nothing");
}

#[test]
fn the_breakdown_divides_the_matching_rows_and_adds_up_to_their_value() {
    let (dir, core) = setup();
    let copy =
        |set: &str, rarity, language, condition, archetype: Option<&str>, quantity| UpsertCard {
            passcode: 46986414,
            name: "Dark Magician".into(),
            language,
            quantity,
            set: set.into(),
            rarity,
            first_edition: false,
            condition,
            archetype: archetype.map(Into::into),
            price_cents: 100,
            comment: None,
        };
    use CollectionRarity::{SECRET_RARE, ULTRA_RARE};
    use Condition::{LP, NM};
    use Language::{EN, FR};
    cards::add_cards(
        core.db(),
        vec![
            copy("LOB", SECRET_RARE, FR, LP, Some("Dark Magician"), 2),
            copy("LOB", ULTRA_RARE, EN, NM, Some("Dark Magician"), 1),
            copy("XYZ", ULTRA_RARE, EN, NM, None, 3),
        ],
    )
    .unwrap();
    run(&core, &export(dir.path(), "a", 2.5));

    let all = CollectionFilters::default();
    let b = breakdown::breakdown(core.db(), None, None, &all).unwrap();
    // LOB at its trend (2,50 €), XYZ at the user's price (1 €).
    let total = 3 * 250 + 3 * 100;
    assert_eq!(
        (b.total.copies, b.total.rows, b.total.value_cents),
        (6, 3, total)
    );
    let rarities: Vec<_> = b
        .rarities
        .iter()
        .map(|s| (s.rarity, s.tally.copies))
        .collect();
    assert_eq!(
        rarities,
        [(ULTRA_RARE, 4), (SECRET_RARE, 2)],
        "the vocabulary's order"
    );
    let languages: Vec<_> = b
        .languages
        .iter()
        .map(|s| (s.language, s.tally.value_cents))
        .collect();
    assert_eq!(languages, [(FR, 500), (EN, 550)], "FR first");
    let conditions: Vec<_> = b
        .conditions
        .iter()
        .map(|s| (s.condition, s.tally.rows))
        .collect();
    assert_eq!(conditions, [(NM, 2), (LP, 1)], "best first");
    let sets: Vec<_> = b
        .sets
        .iter()
        .map(|s| (s.code.as_str(), s.name.as_deref(), s.tally.copies))
        .collect();
    assert_eq!(
        sets,
        [
            ("LOB", Some("Legend of Blue Eyes White Dragon"), 3),
            ("XYZ", None, 3)
        ],
        "the largest first, then by code; an unknown set has no name"
    );
    let archetypes: Vec<_> = b
        .archetypes
        .iter()
        .map(|s| (s.archetype.as_deref(), s.tally.copies))
        .collect();
    assert_eq!(
        archetypes,
        [(Some("Dark Magician"), 3), (None, 3)],
        "on a tie, the rows without one last"
    );
    for parts in [
        b.rarities.iter().map(|s| s.tally.value_cents).sum::<i64>(),
        b.sets.iter().map(|s| s.tally.value_cents).sum(),
        b.archetypes.iter().map(|s| s.tally.value_cents).sum(),
    ] {
        assert_eq!(parts, total, "every dimension adds up to the total");
    }
    let page = search::search(
        core.db(),
        CollectionQuery {
            q: None,
            ask: None,
            page: 0,
            page_size: 50,
            sort: vec![],
            filters: all.clone(),
        },
    )
    .unwrap();
    assert_eq!(page.estimated_value_cents, total, "the stats band's value");

    let french = CollectionFilters {
        language: vec![FR],
        ..Default::default()
    };
    let b = breakdown::breakdown(core.db(), None, None, &french).unwrap();
    assert_eq!((b.total.copies, b.sets.len()), (2, 1), "only matching rows");
    assert_eq!(
        breakdown::breakdown(core.db(), Some("x"), None, &all).unwrap(),
        breakdown::CollectionBreakdown::default(),
        "a lone letter matches nothing"
    );
}

/// A core whose Cardmarket catalogue is `server`, serving export `tag`'s three files (D17).
fn catalogue(dir: &Path, tag: &str) -> (Server, Core) {
    let server = Server::start();
    let files = export(dir, tag, 2.5);
    let read = |path: &PathBuf| std::fs::read_to_string(path).unwrap();
    server.route(
        "/cardmarket/priceGuide/price_guide_3.json",
        200,
        &read(&files.guide),
    );
    server.route(
        "/cardmarket/productList/products_singles_3.json",
        200,
        &read(&files.singles),
    );
    server.route(
        "/cardmarket/productList/products_nonsingles_3.json",
        200,
        &read(&files.sealed),
    );
    let base = &server.base;
    let upstream = Upstream {
        cards_url: format!("{base}/cardinfo"),
        sets_url: format!("{base}/cardsets"),
        translation_url: format!("{base}/translations/{{file}}.json"),
        translations_url: format!("{base}/translations/all.json"),
        images_url: format!("{base}/img/"),
        prices_url: format!("{base}/cardmarket/"),
        deck_sheets_url: format!("{base}/sheets/"),
    };
    let core = Core::open_with(Home::at(dir.join("home")).unwrap(), upstream).unwrap();
    database(&core);
    (server, core)
}

fn wait(core: &Core, id: &str) -> ImportJob {
    for _ in 0..500 {
        let job = core
            .imports
            .jobs
            .list(None)
            .into_iter()
            .find(|j| j.id == id)
            .unwrap();
        if !matches!(job.status, ImportStatus::PENDING | ImportStatus::RUNNING) {
            std::thread::sleep(Duration::from_millis(20));
            return job;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("price download did not finish");
}

fn snapshots(core: &Core) -> i64 {
    core.db()
        .read(|c| Ok(c.query_row("select count(*) from price_snapshots", [], |r| r.get(0))?))
        .unwrap()
}

fn download_folder(job: &ImportJob) -> PathBuf {
    std::env::temp_dir().join(format!("ygo-prices-{}", job.id))
}

#[test]
fn the_three_files_are_downloaded_then_imported_and_thrown_away() {
    let dir = tempfile::tempdir().unwrap();
    let (_server, core) = catalogue(dir.path(), "a");
    let job = wait(&core, &download::start(&core).unwrap().id);
    assert_eq!(job.status, ImportStatus::COMPLETED, "{:?}", job.error);
    assert_eq!(
        job.stages
            .iter()
            .map(|s| (s.stage, s.status))
            .collect::<Vec<_>>(),
        [
            (ImportStage::DOWNLOAD, ImportStatus::COMPLETED),
            (ImportStage::EXPANSIONS, ImportStatus::COMPLETED),
            (ImportStage::PRODUCTS, ImportStatus::COMPLETED),
            (ImportStage::PRICES, ImportStatus::COMPLETED),
        ]
    );
    assert_eq!(
        counts(&job, ImportStage::DOWNLOAD),
        [("files".into(), 3), ("megabytes".into(), 0)]
    );
    assert_eq!(
        counts(&job, ImportStage::PRICES),
        [
            ("covered".into(), 3),
            ("uncovered".into(), 1),
            ("unpriced".into(), 0),
            ("written".into(), 4)
        ]
    );
    assert_eq!(snapshots(&core), 1);
    assert_eq!(
        cards::summary(core.db())
            .unwrap()
            .prices_updated_at
            .as_deref(),
        Some("2026-10-14T00:53:33.000000Z")
    );
    assert!(!download_folder(&job).exists(), "the downloads are removed");
}

#[test]
fn a_missing_file_fails_the_download_and_keeps_the_prices() {
    let dir = tempfile::tempdir().unwrap();
    let (server, core) = catalogue(dir.path(), "a");
    server.route("/cardmarket/priceGuide/price_guide_3.json", 404, "gone");
    let job = wait(&core, &download::start(&core).unwrap().id);
    assert_eq!(job.status, ImportStatus::FAILED);
    assert!(
        job.error.as_deref().unwrap_or_default().contains("404"),
        "{:?}",
        job.error
    );
    assert_eq!(job.stages[0].status, ImportStatus::FAILED);
    assert!(
        job.stages[1..]
            .iter()
            .all(|s| s.status == ImportStatus::SKIPPED)
    );
    assert_eq!(snapshots(&core), 0);
    assert!(!download_folder(&job).exists());
}

#[test]
fn a_download_can_be_stopped_and_nothing_is_written() {
    let dir = tempfile::tempdir().unwrap();
    let (server, core) = catalogue(dir.path(), "a");
    let guide = std::fs::read_to_string(export(dir.path(), "b", 2.5).guide).unwrap();
    server.slow(
        "/cardmarket/priceGuide/price_guide_3.json",
        Duration::from_millis(600),
        &guide,
    );
    let id = download::start(&core).unwrap().id;
    std::thread::sleep(Duration::from_millis(200));
    database_import::cancel(&core, &id).unwrap();
    let job = wait(&core, &id);
    assert_eq!(job.status, ImportStatus::CANCELLED);
    assert_eq!(snapshots(&core), 0);
    assert!(!download_folder(&job).exists());

    let second = wait(&core, &download::start(&core).unwrap().id);
    assert_eq!(
        second.status,
        ImportStatus::COMPLETED,
        "the lock is released: {:?}",
        second.error
    );
}

#[test]
fn the_export_already_imported_writes_no_second_snapshot() {
    let (dir, core) = setup();
    let first = export(dir.path(), "a", 2.5);
    run(&core, &first);
    let again = run(&core, &first);
    assert_eq!(again.status, ImportStatus::COMPLETED);
    assert_eq!(
        counts(&again, ImportStage::PRICES),
        [("alreadyImported".into(), 4)]
    );
    let kept: i64 = core
        .db()
        .read(|c| Ok(c.query_row("select count(*) from price_snapshots", [], |r| r.get(0))?))
        .unwrap();
    assert_eq!(kept, 1);
}

#[test]
fn a_file_in_the_wrong_slot_is_refused_before_anything_runs() {
    let (dir, core) = setup();
    let files = export(dir.path(), "a", 2.5);
    let swapped = PriceImportRequest {
        singles_path: files.sealed.display().to_string(),
        non_singles_path: files.singles.display().to_string(),
        ..request(&files)
    };
    let error = import::start(&core, swapped).unwrap_err();
    assert_eq!(error.code, ErrorCode::PriceFileWrongKind);
    assert_eq!(
        (
            error.fields[0].path.as_str(),
            error.fields[0].value.as_deref()
        ),
        ("singles", Some("nonSingles"))
    );
    assert!(core.imports.jobs.list(None).is_empty());
}

#[test]
fn a_rarity_chosen_by_the_user_wins_and_values_the_collection() {
    let (dir, core) = setup();
    run(&core, &export(dir.path(), "a", 2.5));
    cards::add_cards(
        core.db(),
        vec![UpsertCard {
            passcode: 46986414,
            name: "x".into(),
            language: Language::EN,
            quantity: 1,
            set: "LOB".into(),
            rarity: CollectionRarity::QUARTER_CENTURY_SECRET_RARE,
            first_edition: false,
            condition: Condition::NM,
            archetype: None,
            price_cents: 0,
            comment: None,
        }],
    )
    .unwrap();
    let in_lob = |core: &Core| -> Vec<(u32, Option<DatabaseRarity>, bool, bool)> {
        query::card_prices(core.db(), 46986414)
            .unwrap()
            .into_iter()
            .filter(|p| p.set_code == "LOB")
            .map(|p| (p.id_product, p.rarity, p.rarity_estimated, p.rarity_chosen))
            .collect()
    };
    let value = |core: &Core| cards::summary(core.db()).unwrap().estimated_value_cents;
    assert_eq!(
        value(&core),
        999,
        "the import's estimate: 101 is the Quarter Century"
    );

    // The user says 100 is the Quarter Century: 101 loses the import's guess.
    choices::choose_rarity(
        core.db(),
        100,
        Some(DatabaseRarity::QUARTER_CENTURY_SECRET_RARE),
    )
    .unwrap();
    assert_eq!(
        in_lob(&core),
        [
            (
                100,
                Some(DatabaseRarity::QUARTER_CENTURY_SECRET_RARE),
                false,
                true
            ),
            (101, None, false, false)
        ]
    );
    assert_eq!(value(&core), 250);
    let lob = query::card_prices(core.db(), 46986414).unwrap();
    assert_eq!(
        lob[1].set_rarities,
        [
            DatabaseRarity::ULTRA_RARE,
            DatabaseRarity::QUARTER_CENTURY_SECRET_RARE
        ],
        "what can be chosen"
    );

    // Kept by the next import.
    run(&core, &export(dir.path(), "b", 2.5));
    assert_eq!(value(&core), 250);

    let refused =
        choices::choose_rarity(core.db(), 100, Some(DatabaseRarity::UNKNOWN)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Validation);
    // A rarity the Database does not list for the card in the set: its lists miss some.
    choices::choose_rarity(core.db(), 101, Some(DatabaseRarity::SECRET_RARE)).unwrap();
    assert_eq!(
        in_lob(&core)[1],
        (101, Some(DatabaseRarity::SECRET_RARE), false, true)
    );
    let unknown =
        choices::choose_rarity(core.db(), 4242, Some(DatabaseRarity::ULTRA_RARE)).unwrap_err();
    assert_eq!(unknown.code, ErrorCode::NotFound);

    choices::choose_rarity(core.db(), 100, None).unwrap();
    choices::choose_rarity(core.db(), 101, None).unwrap();
    assert_eq!(value(&core), 999, "given back to the import");
}

/// Dark Magician's printings in LOB, as the Database now lists them.
fn lob_printings(core: &Core) -> Vec<(String, DatabaseRarity)> {
    core.db()
        .read(|conn| {
            let mut statement = conn.prepare(
                "select number, rarity from set_cards where set_code = 'LOB' and passcode = 46986414",
            )?;
            let mut printings = statement
                .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                .collect::<Result<Vec<(String, DatabaseRarity)>, _>>()?;
            printings.sort_by_key(|p| p.1);
            Ok(printings)
        })
        .unwrap()
}

#[test]
fn the_printings_follow_the_rarity_a_product_is_given() {
    let (dir, core) = setup();
    run(&core, &export(dir.path(), "a", 2.5));
    let printing = |rarity| ("005".to_owned(), rarity);
    use DatabaseRarity as R;
    assert_eq!(
        lob_printings(&core),
        [
            printing(R::ULTRA_RARE),
            printing(R::QUARTER_CENTURY_SECRET_RARE)
        ]
    );

    // 100, estimated the Ultra Rare, is an Overframe Ultra Rare: it replaces the Ultra Rare.
    choices::choose_rarity(core.db(), 100, Some(R::OVERFRAME_ULTRA_RARE)).unwrap();
    assert_eq!(
        lob_printings(&core),
        [
            printing(R::OVERFRAME_ULTRA_RARE),
            printing(R::QUARTER_CENTURY_SECRET_RARE)
        ]
    );
    // Kept by the next Database import, as any correction of the printings.
    core.db()
        .write(|tx| {
            store::insert_printings(
                tx,
                "LOB",
                &[PrintingKey {
                    passcode: 46986414,
                    number: "005".into(),
                    rarity: R::ULTRA_RARE,
                }],
            )
        })
        .unwrap();
    assert_eq!(
        lob_printings(&core),
        [
            printing(R::OVERFRAME_ULTRA_RARE),
            printing(R::QUARTER_CENTURY_SECRET_RARE)
        ]
    );

    // Given back to the import: the Ultra Rare again, the Overframe forgotten.
    choices::choose_rarity(core.db(), 100, None).unwrap();
    assert_eq!(
        lob_printings(&core),
        [
            printing(R::ULTRA_RARE),
            printing(R::QUARTER_CENTURY_SECRET_RARE)
        ]
    );

    // A rarity the Database lists already changes nothing; one another product still stands for
    // is kept.
    choices::choose_rarity(core.db(), 101, Some(R::ULTRA_RARE)).unwrap();
    assert_eq!(
        lob_printings(&core),
        [
            printing(R::ULTRA_RARE),
            printing(R::QUARTER_CENTURY_SECRET_RARE)
        ]
    );
    choices::choose_rarity(core.db(), 101, None).unwrap();
}

#[test]
fn a_product_removed_by_the_user_prices_nothing_until_restored() {
    let (dir, core) = setup();
    run(&core, &export(dir.path(), "a", 2.5));
    cards::add_cards(
        core.db(),
        vec![UpsertCard {
            passcode: 46986414,
            name: "x".into(),
            language: Language::EN,
            quantity: 1,
            set: "LOB".into(),
            rarity: CollectionRarity::QUARTER_CENTURY_SECRET_RARE,
            first_edition: false,
            condition: Condition::NM,
            archetype: None,
            price_cents: 0,
            comment: None,
        }],
    )
    .unwrap();
    let value = |core: &Core| cards::summary(core.db()).unwrap().estimated_value_cents;
    let cheapest =
        |core: &Core| query::best_prices(core.db(), &[46986414], None).unwrap()[0].id_product;
    assert_eq!((value(&core), cheapest(&core)), (999, 105));

    // 105, the cheapest, and 101, the Quarter Century, are not the card.
    choices::remove_product(core.db(), 105).unwrap();
    choices::remove_product(core.db(), 101).unwrap();
    choices::remove_product(core.db(), 101).unwrap();
    assert_eq!(cheapest(&core), 100);
    assert_eq!(value(&core), 250, "valued at the base printing");
    let removed: Vec<u32> = query::card_prices(core.db(), 46986414)
        .unwrap()
        .into_iter()
        .filter(|p| p.removed)
        .map(|p| p.id_product)
        .collect();
    assert_eq!(removed.len(), 2, "still listed, to be restored");
    assert!(removed.contains(&101) && removed.contains(&105));
    assert_eq!(
        lob_printings(&core).len(),
        2,
        "the Database's printings stay"
    );
    // Kept by the next import.
    run(&core, &export(dir.path(), "b", 2.5));
    assert_eq!(value(&core), 250);

    choices::restore_product(core.db(), 101).unwrap();
    choices::restore_product(core.db(), 105).unwrap();
    assert_eq!((value(&core), cheapest(&core)), (999, 105));

    // A product given a rarity the Database lacks (which replaces its Quarter Century), then
    // removed: the rarity goes with it.
    choices::choose_rarity(core.db(), 101, Some(DatabaseRarity::SECRET_RARE)).unwrap();
    let rarities = |core: &Core| {
        lob_printings(core)
            .into_iter()
            .map(|p| p.1)
            .collect::<Vec<_>>()
    };
    assert_eq!(
        rarities(&core),
        [DatabaseRarity::ULTRA_RARE, DatabaseRarity::SECRET_RARE]
    );
    choices::remove_product(core.db(), 101).unwrap();
    assert_eq!(rarities(&core), [DatabaseRarity::ULTRA_RARE]);

    let unknown = choices::remove_product(core.db(), 4242).unwrap_err();
    assert_eq!(unknown.code, ErrorCode::NotFound);
}
