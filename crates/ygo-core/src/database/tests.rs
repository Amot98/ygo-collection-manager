//! The Database import and search, end to end, against a local stand-in for upstream.

use std::sync::Arc;
use std::time::Duration;

use crate::collection::cards;
use crate::collection::model::UpsertCard;
use crate::collection::search::{Sort, SortDirection};
use crate::database::import::{self, DatabaseImportRequest};
use crate::database::search::{self, DatabaseFilters, DatabaseQuery, DatabaseSortField, Ownership};
use crate::database::upstream::Upstream;
use crate::error::ErrorCode;
use crate::imports::job::ImportJob;
use crate::settings::CardLanguage;
use crate::vocabulary::{
    Attribute, CardType, CollectionRarity, Condition, DatabaseRarity, Frame, ImportScope,
    ImportStage, ImportStatus, Language,
};
use crate::{Core, Home};

use crate::test_server::Server;

/// The Database upstream, served by `server`.
fn upstream_of(server: &Server) -> Upstream {
    let base = &server.base;
    Upstream {
        cards_url: format!("{base}/cardinfo"),
        sets_url: format!("{base}/cardsets"),
        translation_url: format!("{base}/translations/{{file}}.json"),
        translations_url: format!("{base}/translations/all.json"),
        images_url: format!("{base}/img/"),
        prices_url: format!("{base}/cardmarket"),
        deck_sheets_url: format!("{base}/sheets/"),
    }
}

const SETS: &str = r#"[
  {"set_code":"LOB","set_name":"Legend of Blue Eyes White Dragon","tcg_date":"2002-03-08","num_of_cards":126},
  {"set_code":"SDY","set_name":"Starter Deck: Yugi","tcg_date":"2002-03-29","num_of_cards":50},
  {"set_code":"SDY","set_name":"Summoned Skull Sample promotional card","tcg_date":"2002-04-01","num_of_cards":1},
  {"set_code":"WAYTOOLONGCODE","set_name":"Ignored"}
]"#;

const DARK_MAGICIAN: &str = r#"{"id":46986414,"name":"Dark Magician","desc":"The ultimate wizard.","frameType":"normal",
  "typeline":["Spellcaster","Normal"],"attribute":"DARK","atk":2500,"def":2100,"level":7,"archetype":"Dark Magician",
  "card_sets":[{"set_code":"LOB-EN005","set_rarity":"Ultra Rare"},{"set_code":"SDY-006","set_rarity":"Ultra Rare"},
               {"set_code":"SDY-006","set_rarity":"Common"},{"set_code":"MFC-000","set_rarity":"Secret Rare"}]}"#;
const BLUE_EYES: &str = r#"{"id":89631139,"name":"Blue-Eyes White Dragon","desc":"Legendary.","frameType":"normal",
  "typeline":["Dragon","Normal"],"attribute":"LIGHT","atk":3000,"def":2500,"level":8,"archetype":"Blue-Eyes",
  "card_sets":[{"set_code":"LOB-001","set_rarity":"Ultra Rare"}]}"#;
const POT_OF_GREED: &str = r#"{"id":55144522,"name":"Pot of Greed","desc":"Draw 2 cards.","frameType":"spell","race":"Normal",
  "banlist_info":{"ban_tcg":"Forbidden"},"card_sets":[{"set_code":"LOB-119","set_rarity":"Rare"}]}"#;
const GIRL: &str = r#"{"id":38033121,"name":"Dark Magician Girl","desc":"x","frameType":"effect",
  "typeline":["Spellcaster","Effect"],"attribute":"DARK","atk":2000,"def":1700,"level":6,"archetype":"Dark Magician",
  "card_sets":[{"set_code":"SDY-001","set_rarity":"Super Rare"}]}"#;
const RUSH: &str = r#"{"id":160001000,"name":"Rush card","frameType":"rush"}"#;
const UNREVEALED: &str = r#"{"id":149694341,"name":"???","desc":"Placeholder.","frameType":"spell","race":"Normal",
  "card_sets":[{"set_code":"LOB-000","set_rarity":"Common"}]}"#;

fn all_cards() -> String {
    format!(r#"{{"data":[{DARK_MAGICIAN},{BLUE_EYES},{POT_OF_GREED},{GIRL},{RUSH},{UNREVEALED}]}}"#)
}

fn upstream_server() -> Server {
    let server = Server::start();
    server.route("/cardsets", 200, SETS);
    server.route("/cardinfo", 200, &all_cards());
    server.route(
        "/cardinfo?cardset=Legend of Blue Eyes White Dragon",
        200,
        &format!(r#"{{"data":[{DARK_MAGICIAN},{BLUE_EYES},{POT_OF_GREED}]}}"#),
    );
    server.route(
        "/cardinfo?id=46986414",
        200,
        &format!(r#"{{"data":[{DARK_MAGICIAN}]}}"#),
    );
    server.route(
        "/cardinfo?id=1",
        400,
        r#"{"error":"No card matching your query was found"}"#,
    );
    server.route("/cardinfo?banlist=tcg", 200, r#"{"data":[{"id":46986414,"banlist_info":{"ban_tcg":"Limited"}},{"id":12345,"banlist_info":{"ban_tcg":"Forbidden"}}]}"#);
    server.route(
        "/translations/all.json",
        200,
        r#"[{"password":46986414,"name":{"en":"Dark Magician","fr":"Magicien Sombre","de":"Schwarzer Magier"},"text":{"fr":"Le magicien ultime."}},
            {"password":89631139,"name":{"fr":"Dragon Blanc aux Yeux Bleus"}},
            {"password":99999999,"name":{"fr":"Inconnue"}}]"#,
    );
    server.route(
        "/translations/46986414.json",
        200,
        r#"{"password":46986414,"name":{"fr":"Magicien Sombre (à jour)"}}"#,
    );
    for passcode in ["46986414", "89631139", "55144522"] {
        server.route(&format!("/img/{passcode}.jpg"), 200, "JPEG");
    }
    server
}

fn core(server: &Server) -> (tempfile::TempDir, Core) {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open_with(
        Home::at(dir.path().to_path_buf()).unwrap(),
        upstream_of(server),
    )
    .unwrap();
    (dir, core)
}

fn request(scope: ImportScope) -> DatabaseImportRequest {
    DatabaseImportRequest {
        scope,
        set_code: None,
        passcode: None,
        force: false,
    }
}

fn run(core: &Core, request: DatabaseImportRequest) -> ImportJob {
    let id = import::start(core, request).unwrap().id;
    for _ in 0..500 {
        let job = import::jobs(core, None)
            .into_iter()
            .find(|j| j.id == id)
            .unwrap();
        if matches!(
            job.status,
            ImportStatus::COMPLETED | ImportStatus::FAILED | ImportStatus::CANCELLED
        ) {
            // The lock is released just after the final status is published.
            std::thread::sleep(Duration::from_millis(20));
            return job;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    panic!("import did not finish");
}

fn counts(job: &ImportJob, stage: ImportStage) -> Vec<(String, u32)> {
    let progress = job.stages.iter().find(|s| s.stage == stage).unwrap();
    progress
        .counts
        .iter()
        .map(|(k, v)| (k.clone(), *v))
        .collect()
}

fn query(lang: CardLanguage) -> DatabaseQuery {
    DatabaseQuery {
        q: None,
        ask: None,
        lang,
        page: 0,
        page_size: 50,
        sort: vec![],
        filters: DatabaseFilters::default(),
    }
}

fn names(core: &Core, query: DatabaseQuery) -> Vec<String> {
    search::search(core.db(), query)
        .unwrap()
        .items
        .into_iter()
        .map(|i| i.card.name)
        .collect()
}

#[test]
fn a_whole_database_import_fills_every_stage() {
    let server = upstream_server();
    let (dir, core) = core(&server);
    let job = run(&core, request(ImportScope::DATABASE));
    assert_eq!(job.status, ImportStatus::COMPLETED, "{:?}", job.error);
    assert!(
        job.stages
            .iter()
            .all(|s| s.status == ImportStatus::COMPLETED)
    );
    assert_eq!(
        counts(&job, ImportStage::SETS),
        [("unchanged".into(), 1), ("written".into(), 2)]
    );
    assert_eq!(
        counts(&job, ImportStage::CARDS),
        [
            ("indexed".into(), 4),
            ("knownPrintings".into(), 0),
            ("printings".into(), 6)
        ]
    );
    assert_eq!(
        counts(&job, ImportStage::TRANSLATIONS),
        [("translated".into(), 2), ("untranslated".into(), 2)]
    );
    assert_eq!(
        counts(&job, ImportStage::IMAGES),
        [("downloaded".into(), 3), ("missing".into(), 1)]
    );
    assert!(dir.path().join("images/46986414.jpg").is_file());

    let status = import::status(core.db()).unwrap();
    assert_eq!((status.sets, status.cards), (2, 4));
    let sdy: String = core
        .db()
        .read(|conn| {
            Ok(conn.query_row("select name from sets where code = 'SDY'", [], |r| r.get(0))?)
        })
        .unwrap();
    assert_eq!(
        sdy, "Starter Deck: Yugi",
        "a code listed under several sets is named after the largest"
    );
    assert!(status.last_full_import_at.is_some());

    // Running it again changes nothing and loses nothing.
    let again = run(&core, request(ImportScope::DATABASE));
    assert_eq!(counts(&again, ImportStage::SETS), [("unchanged".into(), 3)]);
    assert_eq!(
        counts(&again, ImportStage::CARDS),
        [
            ("indexed".into(), 4),
            ("knownPrintings".into(), 6),
            ("printings".into(), 0)
        ]
    );
    assert_eq!(
        counts(&again, ImportStage::IMAGES),
        [("cached".into(), 3), ("missing".into(), 1)]
    );
    assert_eq!(
        search::card(core.db(), 46986414, CardLanguage::Fr)
            .unwrap()
            .card
            .name,
        "Magicien Sombre"
    );
}

#[test]
fn the_unrevealed_placeholder_card_is_never_imported() {
    let server = upstream_server();
    let (_dir, core) = core(&server);
    run(&core, request(ImportScope::DATABASE));
    let all = names(&core, query(CardLanguage::En));
    assert!(!all.is_empty());
    assert!(!all.iter().any(|name| name == "???"), "{all:?}");
    assert_eq!(
        import::status(core.db()).unwrap().cards,
        all.len() as u32,
        "and not counted"
    );
}

#[test]
fn search_in_every_language_with_filters_sets_and_ownership() {
    let server = upstream_server();
    let (_dir, core) = core(&server);
    run(&core, request(ImportScope::DATABASE));

    let fr = |q: &str| {
        names(
            &core,
            DatabaseQuery {
                q: Some(q.into()),
                ..query(CardLanguage::Fr)
            },
        )
    };
    assert_eq!(
        fr("magicien"),
        ["Magicien Sombre"],
        "the translated name is searched"
    );
    assert_eq!(
        fr("dark mag"),
        ["Magicien Sombre", "Dark Magician Girl"],
        "and the English one, translated first"
    );
    assert_eq!(
        fr("pot"),
        ["Pot of Greed"],
        "an untranslated card shows in English"
    );
    assert_eq!(
        fr("\"dark magician\""),
        ["Magicien Sombre"],
        "quotes: the exact name"
    );
    assert_eq!(
        fr(r#""Pot" OR "Magicien""#),
        ["Magicien Sombre", "Pot of Greed"],
        "quotes among other terms are no exact name"
    );
    assert_eq!(fr("pot | girl"), ["Dark Magician Girl", "Pot of Greed"]);
    assert_eq!(fr("dark -girl"), ["Magicien Sombre"]);
    assert_eq!(
        fr("89631139"),
        ["Dragon Blanc aux Yeux Bleus"],
        "a passcode"
    );
    assert!(fr("m").is_empty());

    let filtered = |filters: DatabaseFilters| {
        names(
            &core,
            DatabaseQuery {
                filters,
                ..query(CardLanguage::En)
            },
        )
    };
    assert_eq!(
        filtered(DatabaseFilters {
            frame: vec![Frame::SPELL],
            ..Default::default()
        }),
        ["Pot of Greed"]
    );
    assert_eq!(
        filtered(DatabaseFilters {
            attribute: vec![Attribute::DARK],
            min_atk: Some(2200),
            ..Default::default()
        }),
        ["Dark Magician"]
    );
    assert_eq!(
        filtered(DatabaseFilters {
            card_type: vec![CardType::DRAGON],
            ..Default::default()
        }),
        ["Blue-Eyes White Dragon"]
    );
    assert_eq!(
        filtered(DatabaseFilters {
            limit: vec![0],
            ..Default::default()
        }),
        ["Pot of Greed"]
    );
    assert_eq!(
        filtered(DatabaseFilters {
            archetype: vec!["Dark Magician".into()],
            ..Default::default()
        })
        .len(),
        2
    );

    let sorted = names(
        &core,
        DatabaseQuery {
            sort: vec![Sort {
                field: DatabaseSortField::Atk,
                direction: SortDirection::Desc,
            }],
            ..query(CardLanguage::En)
        },
    );
    assert_eq!(
        sorted,
        [
            "Blue-Eyes White Dragon",
            "Dark Magician",
            "Dark Magician Girl",
            "Pot of Greed"
        ],
        "no ATK sorts last"
    );

    // An ATK or DEF of « ? » is stored -1: no range matches it, and it sorts last either way.
    core.db()
        .write(|tx| {
            Ok(tx.execute(
                "update cards set atk = -1, def = -1 where passcode = 38033121",
                [],
            )?)
        })
        .unwrap();
    assert_eq!(
        filtered(DatabaseFilters {
            max_atk: Some(3000),
            max_def: Some(3000),
            ..Default::default()
        }),
        ["Blue-Eyes White Dragon", "Dark Magician"],
        "« ? » is in no ATK or DEF range"
    );
    for direction in [SortDirection::Asc, SortDirection::Desc] {
        for field in [DatabaseSortField::Atk, DatabaseSortField::Def] {
            let sorted = names(
                &core,
                DatabaseQuery {
                    sort: vec![Sort { field, direction }],
                    ..query(CardLanguage::En)
                },
            );
            assert_eq!(
                &sorted[2..],
                ["Dark Magician Girl", "Pot of Greed"],
                "« ? » sorts after the values, before no value ({field:?} {direction:?})"
            );
        }
    }

    // A set: its printings, by number, with their rarities; ownership counts that set only.
    cards::add_card(
        core.db(),
        UpsertCard {
            passcode: 46986414,
            name: "Dark Magician".into(),
            language: Language::EN,
            quantity: 2,
            set: "SDY".into(),
            rarity: CollectionRarity::COMMON,
            first_edition: false,
            condition: Condition::NM,
            archetype: None,
            price_cents: 10,
            comment: None,
        },
    )
    .unwrap();
    let sdy = search::search(
        core.db(),
        DatabaseQuery {
            filters: DatabaseFilters {
                set: Some("sdy".into()),
                ..Default::default()
            },
            ..query(CardLanguage::En)
        },
    )
    .unwrap();
    let printings: Vec<_> = sdy
        .items
        .iter()
        .map(|i| {
            (
                i.card.name.as_str(),
                i.printing.as_ref().unwrap().number.as_str(),
                i.owned,
            )
        })
        .collect();
    assert_eq!(
        printings,
        [
            ("Dark Magician Girl", "001", 0),
            ("Dark Magician", "006", 2)
        ]
    );
    assert_eq!(
        sdy.items[1].printing.as_ref().unwrap().rarities,
        [DatabaseRarity::COMMON, DatabaseRarity::ULTRA_RARE]
    );

    let in_lob = |filters: DatabaseFilters| {
        names(
            &core,
            DatabaseQuery {
                filters: DatabaseFilters {
                    set: Some("LOB".into()),
                    ..filters
                },
                ..query(CardLanguage::En)
            },
        )
    };
    assert_eq!(
        in_lob(DatabaseFilters {
            ownership: Some(Ownership::Owned),
            ..Default::default()
        }),
        Vec::<String>::new(),
        "owned in SDY, not in LOB"
    );
    assert_eq!(
        in_lob(DatabaseFilters {
            rarity: vec![DatabaseRarity::RARE],
            ..Default::default()
        }),
        ["Pot of Greed"]
    );

    let owned_anywhere = names(
        &core,
        DatabaseQuery {
            filters: DatabaseFilters {
                ownership: Some(Ownership::Owned),
                ..Default::default()
            },
            ..query(CardLanguage::En)
        },
    );
    assert_eq!(
        owned_anywhere,
        ["Dark Magician"],
        "without a set, ownership counts every printing"
    );

    let refused = search::search(
        core.db(),
        DatabaseQuery {
            filters: DatabaseFilters {
                rarity: vec![DatabaseRarity::RARE],
                ..Default::default()
            },
            ..query(CardLanguage::En)
        },
    );
    assert_eq!(
        refused.unwrap_err().code,
        ErrorCode::Validation,
        "rarity needs a set"
    );

    let detail = search::card(core.db(), 46986414, CardLanguage::De).unwrap();
    assert_eq!(detail.card.name, "Schwarzer Magier");
    assert_eq!(
        detail.card.description.as_deref(),
        Some("The ultimate wizard."),
        "no German text: English"
    );
    assert_eq!(
        detail
            .printings
            .iter()
            .map(|p| p.set.as_str())
            .collect::<Vec<_>>(),
        ["SDY", "SDY", "LOB"],
        "newest set first"
    );
    assert_eq!(detail.ownership.total_quantity, 2);

    let suggestions = search::autocomplete(core.db(), "dark", CardLanguage::En, 20).unwrap();
    assert_eq!(suggestions[0].printings_count, 3);
    assert_eq!(
        search::sets(core.db())
            .unwrap()
            .iter()
            .map(|s| s.code.as_str())
            .collect::<Vec<_>>(),
        ["SDY", "LOB"]
    );
    assert_eq!(
        search::archetypes(core.db()).unwrap(),
        ["Blue-Eyes", "Dark Magician"]
    );
}

#[test]
fn set_and_card_scopes_and_forced_runs() {
    let server = upstream_server();
    let (_dir, core) = core(&server);

    let set = run(
        &core,
        DatabaseImportRequest {
            set_code: Some(" lob ".into()),
            ..request(ImportScope::SET)
        },
    );
    assert_eq!(set.status, ImportStatus::COMPLETED, "{:?}", set.error);
    assert_eq!(set.set_code.as_deref(), Some("LOB"));
    assert_eq!(import::status(core.db()).unwrap().cards, 3);
    assert_eq!(
        counts(&set, ImportStage::CARDS)[2],
        ("printings".into(), 3),
        "only LOB's printings"
    );

    // A forced card run replaces that card's printings and translations.
    let card = run(
        &core,
        DatabaseImportRequest {
            passcode: Some(46986414),
            force: true,
            ..request(ImportScope::CARD)
        },
    );
    assert_eq!(card.status, ImportStatus::COMPLETED, "{:?}", card.error);
    assert_eq!(
        search::card(core.db(), 46986414, CardLanguage::Fr)
            .unwrap()
            .card
            .name,
        "Magicien Sombre (à jour)"
    );
    assert!(counts(&card, ImportStage::CARDS).contains(&("removedPrintings".into(), 1)));

    let unknown = run(
        &core,
        DatabaseImportRequest {
            set_code: Some("XYZ".into()),
            ..request(ImportScope::SET)
        },
    );
    assert_eq!(
        (unknown.status, unknown.error.as_deref()),
        (
            ImportStatus::FAILED,
            Some("No set upstream has the code 'XYZ'")
        )
    );
    assert_eq!(unknown.stages[1].status, ImportStatus::SKIPPED);

    let missing_card = run(
        &core,
        DatabaseImportRequest {
            passcode: Some(1),
            ..request(ImportScope::CARD)
        },
    );
    assert_eq!(
        missing_card.error.as_deref(),
        Some("No card upstream has the passcode 1")
    );

    for invalid in [
        request(ImportScope::SET),
        DatabaseImportRequest {
            set_code: Some("L!".into()),
            ..request(ImportScope::SET)
        },
        request(ImportScope::CARD),
        DatabaseImportRequest {
            force: true,
            ..request(ImportScope::DATABASE)
        },
    ] {
        assert_eq!(
            import::start(&core, invalid).unwrap_err().code,
            ErrorCode::Validation
        );
    }
}

#[test]
fn the_genesys_list_replaces_the_points_and_marks_pendulums() {
    let server = upstream_server();
    server.route(
        "/cardinfo?format=genesys&misc=yes",
        200,
        r#"{"data":[{"id":46986414,"frameType":"normal","misc_info":[{"genesys_points":0}]},
                    {"id":55144522,"frameType":"spell","misc_info":[{"genesys_points":100}]},
                    {"id":38033121,"frameType":"effect_pendulum","misc_info":[{"genesys_points":5}]},
                    {"id":777,"frameType":"spell","misc_info":[{"genesys_points":20}]}]}"#,
    );
    let (_dir, core) = core(&server);
    run(&core, request(ImportScope::DATABASE));
    assert_eq!(import::status(core.db()).unwrap().genesys_imported_at, None);

    let job = run(&core, request(ImportScope::GENESYS));
    assert_eq!(job.status, ImportStatus::COMPLETED, "{:?}", job.error);
    assert_eq!(
        counts(&job, ImportStage::GENESYS),
        [("listed".into(), 2), ("unknown".into(), 1)]
    );
    let status = import::status(core.db()).unwrap();
    assert!(status.genesys_imported_at.is_some());
    assert_eq!(status.genesys_cards, 3, "a card the Database lacks is kept");
    let card = |passcode| {
        search::card(core.db(), passcode, CardLanguage::En)
            .unwrap()
            .card
    };
    assert_eq!(card(55144522).genesys_points, 100);
    assert_eq!(card(46986414).genesys_points, 0);
    assert!(card(38033121).pendulum && !card(46986414).pendulum);

    server.route(
        "/cardinfo?format=genesys&misc=yes",
        200,
        r#"{"data":[{"id":46986414,"frameType":"normal","misc_info":[{"genesys_points":10}]}]}"#,
    );
    run(&core, request(ImportScope::GENESYS));
    assert_eq!(
        card(55144522).genesys_points,
        0,
        "a card that left the list costs nothing"
    );
    assert_eq!(card(46986414).genesys_points, 10);
}

#[test]
fn the_banlist_refresh_updates_listed_cards_and_releases_the_others() {
    let server = upstream_server();
    let (_dir, core) = core(&server);
    run(&core, request(ImportScope::DATABASE));
    let deck = |name: &str, main: Vec<u32>| {
        crate::decks::create(
            core.db(),
            crate::decks::DeckInput {
                name: name.into(),
                cover: None,
                main,
                extra: vec![],
                side: vec![],
                hand_groups: vec![],
            },
        )
        .unwrap()
    };
    let two = deck("Two Magicians", vec![46986414, 46986414]);
    deck("One Magician", vec![46986414]);
    let job = run(&core, request(ImportScope::BANLIST));
    assert_eq!(job.status, ImportStatus::COMPLETED, "{:?}", job.error);
    assert_eq!(job.stages.len(), 1);
    assert_eq!(
        job.affected_decks,
        [crate::decks::AffectedDeck {
            id: two.id,
            name: "Two Magicians".into(),
            issues: vec![crate::decks::rules::DeckIssue::TooManyCopies {
                passcode: 46986414,
                count: 2,
                max: 1
            }],
        }],
        "only the deck the new limit makes illegal; its size was already wrong"
    );
    let again = run(&core, request(ImportScope::BANLIST));
    assert!(
        again.affected_decks.is_empty(),
        "nothing new the second time"
    );
    assert_eq!(
        counts(&job, ImportStage::BANLIST),
        [("changed".into(), 2), ("unknown".into(), 1)]
    );
    assert_eq!(
        search::card(core.db(), 46986414, CardLanguage::En)
            .unwrap()
            .card
            .limit,
        1
    );
    assert_eq!(
        search::card(core.db(), 55144522, CardLanguage::En)
            .unwrap()
            .card
            .limit,
        3,
        "no longer listed: unlimited"
    );
}

#[test]
fn one_import_at_a_time_and_a_stop_ends_it_cancelled() {
    let server = upstream_server();
    server.slow("/cardsets", Duration::from_millis(300), SETS);
    let (_dir, core) = core(&server);

    let first = import::start(&core, request(ImportScope::DATABASE)).unwrap();
    let second = import::start(&core, request(ImportScope::DATABASE)).unwrap_err();
    assert_eq!(second.code, ErrorCode::ImportRunning);

    let stopped = import::cancel(&core, &first.id).unwrap();
    assert!(stopped.cancel_requested);
    let done = loop {
        let job = import::jobs(&core, None)
            .into_iter()
            .find(|j| j.id == first.id)
            .unwrap();
        if job.status != ImportStatus::RUNNING && job.status != ImportStatus::PENDING {
            break job;
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    assert_eq!(done.status, ImportStatus::CANCELLED);
    assert!(
        import::status(core.db())
            .unwrap()
            .last_full_import_at
            .is_none(),
        "a stopped run is not a completed one"
    );
    std::thread::sleep(Duration::from_millis(50));
    assert!(
        import::start(&core, request(ImportScope::BANLIST)).is_ok(),
        "the lock was released"
    );
}

#[test]
fn an_unreachable_upstream_fails_the_job_with_a_sentence() {
    let server = upstream_server();
    server.route("/cardsets", 500, "oops");
    let (_dir, core) = core(&server);
    let job = run(&core, request(ImportScope::DATABASE));
    assert_eq!(job.status, ImportStatus::FAILED);
    assert!(
        job.error
            .as_deref()
            .unwrap()
            .starts_with("Upstream returned 500"),
        "{:?}",
        job.error
    );
}

#[test]
fn artwork_is_fetched_on_demand_then_served_from_the_cache() {
    let server = upstream_server();
    let (dir, core) = core(&server);
    // Called from a plain thread, as the desktop shell does.
    let core = Arc::new(core);
    let worker = Arc::clone(&core);
    let bytes = std::thread::spawn(move || (worker.artwork(46986414), worker.artwork(38033121)))
        .join()
        .unwrap();
    assert_eq!(bytes, (Some(b"JPEG".to_vec()), None));
    assert!(dir.path().join("images/46986414.jpg").is_file());
}

#[test]
fn the_users_printing_corrections_outlive_every_import() {
    use crate::database::corrections::{self, PrintingInput};
    let server = upstream_server();
    let (_dir, core) = core(&server);
    assert_eq!(
        run(&core, request(ImportScope::DATABASE)).status,
        ImportStatus::COMPLETED
    );

    let printing = |set: &str, number: &str, rarity| PrintingInput {
        passcode: 46986414,
        set_code: set.into(),
        number: number.into(),
        rarity,
    };
    let printings = |core: &Core| {
        let detail = search::card(core.db(), 46986414, CardLanguage::En).unwrap();
        let shown = |p: &search::CardPrinting| format!("{}-{} {}", p.set, p.number, p.rarity);
        (
            detail
                .printings
                .iter()
                .map(|p| format!("{}{}", shown(p), if p.added { " +" } else { "" }))
                .collect::<Vec<_>>(),
            detail
                .removed_printings
                .iter()
                .map(shown)
                .collect::<Vec<_>>(),
        )
    };

    // Upstream misses a printing (the whole printed code is accepted), and lists a wrong one.
    corrections::add_printing(
        core.db(),
        printing(" lob ", "LOB-FR099", DatabaseRarity::COMMON),
    )
    .unwrap();
    corrections::remove_printing(core.db(), printing("SDY", "006", DatabaseRarity::COMMON))
        .unwrap();
    let corrected = (
        vec![
            "SDY-006 ULTRA_RARE".to_owned(),
            "LOB-005 ULTRA_RARE".to_owned(),
            "LOB-099 COMMON +".to_owned(),
        ],
        vec!["SDY-006 COMMON".to_owned()],
    );
    assert_eq!(printings(&core), corrected);

    // An ordinary import, then forced runs of the set and of the card: the corrections stay.
    assert_eq!(
        run(&core, request(ImportScope::DATABASE)).status,
        ImportStatus::COMPLETED
    );
    assert_eq!(printings(&core), corrected);
    for forced in [
        DatabaseImportRequest {
            set_code: Some("LOB".into()),
            force: true,
            ..request(ImportScope::SET)
        },
        DatabaseImportRequest {
            passcode: Some(46986414),
            force: true,
            ..request(ImportScope::CARD)
        },
    ] {
        let forced = run(&core, forced);
        assert_eq!(forced.status, ImportStatus::COMPLETED, "{:?}", forced.error);
    }
    assert_eq!(printings(&core), corrected);

    // Refused: a set the Database does not have, a printing already there, no rarity.
    let refused = |input| {
        let error = corrections::add_printing(core.db(), input).unwrap_err();
        (error.code, error.fields[0].code.clone())
    };
    assert_eq!(
        refused(printing("XYZ", "1", DatabaseRarity::COMMON)),
        (ErrorCode::Validation, "unknown_value".into())
    );
    assert_eq!(
        refused(printing("LOB", "EN005", DatabaseRarity::ULTRA_RARE)),
        (ErrorCode::Validation, "taken".into())
    );
    assert_eq!(
        refused(printing("LOB", "", DatabaseRarity::UNKNOWN)),
        (ErrorCode::Validation, "required".into())
    );
    assert_eq!(
        corrections::remove_printing(core.db(), printing("LOB", "123", DatabaseRarity::RARE))
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );

    // Undone: the added printing forgotten, the removed one restored, and imports follow.
    corrections::remove_printing(core.db(), printing("LOB", "099", DatabaseRarity::COMMON))
        .unwrap();
    corrections::add_printing(core.db(), printing("SDY", "006", DatabaseRarity::COMMON)).unwrap();
    assert_eq!(
        run(&core, request(ImportScope::DATABASE)).status,
        ImportStatus::COMPLETED
    );
    let (shown, removed) = printings(&core);
    assert_eq!(
        shown,
        ["SDY-006 COMMON", "SDY-006 ULTRA_RARE", "LOB-005 ULTRA_RARE"]
    );
    assert!(removed.is_empty());
    assert!(core.db().read(corrections::all).unwrap().is_empty());
}

#[test]
fn a_printing_upstream_lists_without_a_rarity_can_be_removed_and_restored() {
    use crate::database::corrections::{self, PrintingInput};
    let server = upstream_server();
    let (_dir, core) = core(&server);
    assert_eq!(
        run(&core, request(ImportScope::DATABASE)).status,
        ImportStatus::COMPLETED
    );
    // YGOPRODeck writes notes where the rarity goes (`New`), which the import reads as UNKNOWN.
    core.db()
        .write(|tx| {
            tx.execute(
                "insert into set_cards (set_code, passcode, number, rarity) values ('LOB', 46986414, '005', 'UNKNOWN')",
                [],
            )?;
            Ok(())
        })
        .unwrap();
    let unknown = |number: &str| PrintingInput {
        passcode: 46986414,
        set_code: "LOB".into(),
        number: number.into(),
        rarity: DatabaseRarity::UNKNOWN,
    };
    let rarities = |core: &Core| {
        let detail = search::card(core.db(), 46986414, CardLanguage::En).unwrap();
        let of = |printings: &[search::CardPrinting]| {
            printings
                .iter()
                .map(|p| format!("{}-{} {}", p.set, p.number, p.rarity))
                .collect::<Vec<_>>()
        };
        (of(&detail.printings), of(&detail.removed_printings))
    };

    corrections::remove_printing(core.db(), unknown("005")).unwrap();
    let (shown, removed) = rarities(&core);
    assert!(!shown.contains(&"LOB-005 UNKNOWN".to_owned()), "{shown:?}");
    assert_eq!(removed, ["LOB-005 UNKNOWN"]);
    let saved = core.db().read(corrections::all).unwrap();
    assert!(
        corrections::checked(saved[0].clone()).is_some(),
        "the backup keeps it"
    );

    corrections::add_printing(core.db(), unknown("005")).unwrap();
    let (shown, removed) = rarities(&core);
    assert!(shown.contains(&"LOB-005 UNKNOWN".to_owned()), "{shown:?}");
    assert!(removed.is_empty());

    // Adding a new printing still needs a rarity, here and from a backup.
    let error = corrections::add_printing(core.db(), unknown("077")).unwrap_err();
    assert_eq!(
        (error.code, error.fields[0].code.as_str()),
        (ErrorCode::Validation, "unknown_value")
    );
    let added = corrections::PrintingCorrection {
        action: corrections::ADD.into(),
        ..saved[0].clone()
    };
    assert!(corrections::checked(added).is_none());

    // Removed again, then an import brings the known rarity at that number: the UNKNOWN printing
    // and its removal go (upstream turned its note into the rarity, or a newer label is read).
    corrections::remove_printing(core.db(), unknown("005")).unwrap();
    core.db()
        .write(|tx| {
            tx.execute(
                "insert into set_cards (set_code, passcode, number, rarity) values ('LOB', 46986414, '005', 'UNKNOWN')",
                [],
            )?;
            Ok(())
        })
        .unwrap();
    assert_eq!(
        run(&core, request(ImportScope::DATABASE)).status,
        ImportStatus::COMPLETED
    );
    let (shown, removed) = rarities(&core);
    assert!(
        shown.contains(&"LOB-005 ULTRA_RARE".to_owned()),
        "{shown:?}"
    );
    assert!(!shown.contains(&"LOB-005 UNKNOWN".to_owned()), "{shown:?}");
    assert!(removed.is_empty(), "{removed:?}");
}

/// The search assistant (D26) in the Database: what the card is, the set it names (its
/// printings), rarities printed, the price shown, copies owned; never a card lost for a word of
/// the vocabulary in its name; what the Database has no data for, set apart.
#[test]
fn the_assistant_reads_a_request_into_the_database_search() {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(Home::at(dir.path().to_path_buf()).unwrap()).unwrap();
    core.db()
        .write(|tx| {
            tx.execute_batch(
                "insert into cards (passcode, name, name_sort, frame, attribute, type, level, atk, def, ban_tcg, extra, updated_at) values
                   (46986414, 'Dark Magician', 'dark magician', 'NORMAL', 'DARK', 'SPELLCASTER', 7, 2500, 2100, 3, 0, ''),
                   (53129443, 'Dark Hole', 'dark hole', 'SPELL', null, 'NORMAL', null, null, null, 3, 0, ''),
                   (89631139, 'Blue-Eyes White Dragon', 'blue-eyes white dragon', 'NORMAL', 'LIGHT', 'DRAGON', 8, 3000, 2500, 3, 0, ''),
                   (44508094, 'Stardust Dragon', 'stardust dragon', 'SYNCHRO', 'WIND', 'DRAGON', 8, 2500, 2000, 3, 1, ''),
                   (63977008, 'Junk Synchron', 'junk synchron', 'EFFECT', 'DARK', 'WARRIOR', 3, 1300, 500, 3, 0, ''),
                   (48130397, 'Super Polymerization', 'super polymerization', 'SPELL', null, 'QUICK_PLAY', null, null, null, 0, 0, '');
                 insert into card_subtypes (passcode, subtype) values (63977008, 'TUNER');
                 insert into card_translations (passcode, lang, name, name_sort) values
                   (46986414, 'fr', 'Magicien Sombre', 'magicien sombre'), (53129443, 'fr', 'Trou Noir', 'trou noir'),
                   (89631139, 'fr', 'Dragon Blanc aux Yeux Bleus', 'dragon blanc aux yeux bleus');
                 insert into cards_fts (name, passcode, lang) values
                   ('Dark Magician', 46986414, 'en'), ('Magicien Sombre', 46986414, 'fr'),
                   ('Dark Hole', 53129443, 'en'), ('Trou Noir', 53129443, 'fr'),
                   ('Blue-Eyes White Dragon', 89631139, 'en'), ('Dragon Blanc aux Yeux Bleus', 89631139, 'fr'),
                   ('Stardust Dragon', 44508094, 'en'), ('Junk Synchron', 63977008, 'en'),
                   ('Super Polymerization', 48130397, 'en');
                 insert into sets (code, name, total_cards, release_date) values
                   ('LOB', 'Legend of Blue Eyes White Dragon', 126, '2002-03-08'),
                   ('SDY', 'Starter Deck: Yugi', 50, '2002-03-29');
                 insert into set_cards (set_code, passcode, number, rarity) values
                   ('LOB', 46986414, '005', 'ULTRA_RARE'), ('LOB', 89631139, '001', 'ULTRA_RARE'),
                   ('LOB', 53129443, '052', 'SUPER_RARE'), ('SDY', 46986414, '006', 'COMMON'),
                   ('SDY', 53129443, '021', 'COMMON');
                 insert into price_snapshots (id, imported_at, matched, unmatched, sets_resolved) values (1, '2026-12-01', 0, 0, 0);
                 insert into card_prices (snapshot_id, id_product, passcode, set_code, id_expansion, product_name, version, exact_match, trend_cents) values
                   (1, 1, 46986414, 'LOB', 1, 'Dark Magician', null, 1, 4000),
                   (1, 2, 46986414, 'SDY', 2, 'Dark Magician', null, 1, 150),
                   (1, 3, 89631139, 'LOB', 1, 'Blue-Eyes White Dragon', null, 1, 9000),
                   (1, 4, 53129443, 'SDY', 2, 'Dark Hole', null, 1, 80);",
            )?;
            Ok(())
        })
        .unwrap();
    let copy = |passcode, name: &str, set: &str, quantity| UpsertCard {
        passcode,
        name: name.into(),
        language: Language::EN,
        quantity,
        set: set.into(),
        rarity: CollectionRarity::COMMON,
        first_edition: false,
        condition: Condition::NM,
        archetype: None,
        price_cents: 100,
        comment: None,
    };
    cards::add_cards(
        core.db(),
        vec![
            copy(46986414, "Dark Magician", "SDY", 3),
            copy(89631139, "Blue-Eyes", "LOB", 1),
        ],
    )
    .unwrap();
    let asked = |ask: &str, lang: CardLanguage| {
        let results = search::search(
            core.db(),
            DatabaseQuery {
                ask: Some(ask.into()),
                ..query(lang)
            },
        )
        .unwrap();
        let mut found: Vec<String> = results.items.iter().map(|i| i.card.name.clone()).collect();
        found.sort();
        found
    };
    use CardLanguage::{En, Fr};
    assert_eq!(
        asked("dragon lumière niveau 8", Fr),
        ["Dragon Blanc aux Yeux Bleus"]
    );
    assert_eq!(
        asked("magie rapide interdite", En),
        ["Super Polymerization"]
    );
    assert_eq!(asked("atk ≥ 2500 syntoniseur", En), Vec::<String>::new());
    assert_eq!(asked("syntoniseur", En), ["Junk Synchron"]);
    assert_eq!(
        asked("type dragon niveau 8", En),
        ["Blue-Eyes White Dragon", "Stardust Dragon"]
    );
    // A word of the vocabulary in a name, in either language.
    assert_eq!(asked("Dark Hole", En), ["Dark Hole"]);
    assert_eq!(asked("trou noir", Fr), ["Trou Noir"]);
    // Rarity without a set: printed at least once at it; with the set it names: its printings.
    assert_eq!(
        asked("ultra rare", En),
        ["Blue-Eyes White Dragon", "Dark Magician"]
    );
    let lob = search::search(
        core.db(),
        DatabaseQuery {
            ask: Some("super rare LOB".into()),
            ..query(En)
        },
    )
    .unwrap();
    assert_eq!(lob.items.len(), 1);
    assert_eq!(lob.items[0].card.name, "Dark Hole");
    assert_eq!(
        lob.items[0].printing.as_ref().map(|p| p.number.as_str()),
        Some("052")
    );
    // The set filter wins over a set the request names.
    let chosen = DatabaseFilters {
        set: Some("SDY".into()),
        ..DatabaseFilters::default()
    };
    let sdy = search::search(
        core.db(),
        DatabaseQuery {
            ask: Some("LOB".into()),
            filters: chosen,
            ..query(En)
        },
    )
    .unwrap();
    assert!(
        sdy.items
            .iter()
            .all(|i| i.printing.as_ref().is_some_and(|p| p.set == "SDY"))
    );
    // The price shown: the cheapest printing, or the set's.
    assert_eq!(asked("prix < 2 €", En), ["Dark Hole", "Dark Magician"]);
    assert_eq!(
        asked("prix > 30 LOB", En),
        ["Blue-Eyes White Dragon", "Dark Magician"]
    );
    // Copies owned, possession.
    assert_eq!(asked("doubles", En), ["Dark Magician"]);
    assert_eq!(
        asked("possédées", En),
        ["Blue-Eyes White Dragon", "Dark Magician"]
    );
    assert_eq!(asked("dragon pas possédées", En), ["Stardust Dragon"]);
    // What the Database has no data for is set apart, and said.
    let nm = search::search(
        core.db(),
        DatabaseQuery {
            ask: Some("dark magician NM".into()),
            ..query(En)
        },
    )
    .unwrap();
    let names: Vec<_> = nm.items.iter().map(|i| i.card.name.as_str()).collect();
    assert_eq!(names, ["Dark Magician"]);
    let reading = nm.reading.unwrap();
    assert_eq!(
        reading
            .elsewhere
            .iter()
            .map(|p| p.text.as_str())
            .collect::<Vec<_>>(),
        ["NM"]
    );
    // The request narrows what the search bar finds; no request, no reading.
    let both = search::search(
        core.db(),
        DatabaseQuery {
            q: Some("dark".into()),
            ask: Some("magie".into()),
            ..query(En)
        },
    )
    .unwrap();
    assert_eq!(
        both.items
            .iter()
            .map(|i| i.card.name.as_str())
            .collect::<Vec<_>>(),
        ["Dark Hole"]
    );
    assert_eq!(search::search(core.db(), query(En)).unwrap().reading, None);
    // The name the whole request finds comes first.
    let first = search::search(
        core.db(),
        DatabaseQuery {
            ask: Some("Dark Magician".into()),
            ..query(En)
        },
    )
    .unwrap();
    assert_eq!(first.items[0].card.name, "Dark Magician");
}
