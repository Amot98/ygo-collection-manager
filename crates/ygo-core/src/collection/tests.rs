//! The collection's rules, exercised through its public services on a real database file.

use crate::collection::cards::{self, BulkUpdate, Patch};
use crate::collection::csv::{self, ImportMode};
use crate::collection::model::UpsertCard;
use crate::collection::saved_filters::{self, SaveFilter};
use crate::collection::search::{
    self, CollectionFilters, CollectionQuery, CollectionSortField, Sort, SortDirection,
};
use crate::error::ErrorCode;
use crate::history;
use crate::vocabulary::{ChangeKind, CollectionRarity, Condition, FilterScope, Language};
use crate::{Core, Home};

fn core() -> (tempfile::TempDir, Core) {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(Home::at(dir.path().to_path_buf()).unwrap()).unwrap();
    (dir, core)
}

fn card(passcode: u32, name: &str) -> UpsertCard {
    UpsertCard {
        passcode,
        name: name.into(),
        language: Language::EN,
        quantity: 1,
        set: "LOB".into(),
        rarity: CollectionRarity::ULTRA_RARE,
        first_edition: false,
        condition: Condition::NM,
        archetype: None,
        price_cents: 250,
        comment: None,
    }
}

fn query() -> CollectionQuery {
    CollectionQuery {
        q: None,
        page: 0,
        page_size: 50,
        sort: vec![],
        filters: CollectionFilters::default(),
    }
}

fn names(core: &Core, query: CollectionQuery) -> Vec<String> {
    search::search(core.db(), query)
        .unwrap()
        .items
        .into_iter()
        .map(|c| c.card.name)
        .collect()
}

#[test]
fn adding_an_owned_printing_merges_and_is_undoable() {
    let (_dir, core) = core();
    let first = cards::add_card(core.db(), card(46986414, "Dark Magician")).unwrap();
    assert!(!first.merged);

    let second = cards::add_card(
        core.db(),
        UpsertCard {
            quantity: 2,
            price_cents: 999,
            ..card(46986414, "Dark Magician")
        },
    )
    .unwrap();
    assert_eq!(
        (second.id.as_str(), second.merged, second.quantity),
        (first.id.as_str(), true, 3)
    );
    let page = search::search(core.db(), query()).unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(
        page.items[0].price_cents, 250,
        "a merge keeps the row's own price"
    );

    history::undo(core.db()).unwrap();
    assert_eq!(
        search::search(core.db(), query()).unwrap().items[0].quantity,
        1
    );
    history::undo(core.db()).unwrap();
    assert!(search::search(core.db(), query()).unwrap().items.is_empty());
    assert_eq!(
        history::undo(core.db()).unwrap_err().code,
        ErrorCode::NothingToUndo
    );

    history::redo(core.db()).unwrap();
    history::redo(core.db()).unwrap();
    let restored = &search::search(core.db(), query()).unwrap().items[0];
    assert_eq!(
        (restored.id.as_str(), restored.quantity),
        (first.id.as_str(), 3),
        "same row, same id"
    );
}

#[test]
fn duplicates_inside_one_batch_merge_too() {
    let (_dir, core) = core();
    let added =
        cards::add_cards(core.db(), vec![card(1, "A"), card(1, "A"), card(2, "B")]).unwrap();
    assert_eq!(added.ids[0], added.ids[1]);
    assert_eq!(added.merged, 1);
    let h = history::history(core.db(), 10).unwrap();
    assert_eq!(
        (h.changes[0].kind, h.changes[0].card_count),
        (ChangeKind::BULK_ADD, 2)
    );
}

#[test]
fn an_edit_onto_another_rows_printing_is_refused() {
    let (_dir, core) = core();
    let a = cards::add_card(core.db(), card(1, "A")).unwrap();
    let b = cards::add_card(
        core.db(),
        UpsertCard {
            condition: Condition::EX,
            ..card(1, "A")
        },
    )
    .unwrap();

    let error = cards::update_card(core.db(), &b.id, 1, card(1, "A")).unwrap_err();
    assert_eq!(error.code, ErrorCode::ConflictPrinting);
    assert_eq!(error.fields[0].value.as_deref(), Some(a.id.as_str()));

    let edited = cards::update_card(
        core.db(),
        &b.id,
        1,
        UpsertCard {
            comment: Some("mine".into()),
            ..card(1, "A")
        }
        .clone(),
    );
    assert_eq!(
        edited.unwrap_err().code,
        ErrorCode::ConflictPrinting,
        "still the same printing as A"
    );

    let ok = cards::update_card(
        core.db(),
        &b.id,
        1,
        UpsertCard {
            condition: Condition::EX,
            comment: Some("x".into()),
            ..card(1, "A")
        },
    )
    .unwrap();
    assert_eq!(ok.version, 2);
    let stale = cards::update_card(
        core.db(),
        &b.id,
        1,
        UpsertCard {
            condition: Condition::EX,
            ..card(1, "A")
        },
    );
    assert_eq!(stale.unwrap_err().code, ErrorCode::StaleVersion);
    let unknown = cards::update_card(core.db(), "nope", 1, card(1, "A"));
    assert_eq!(unknown.unwrap_err().code, ErrorCode::NotFound);

    let h = history::history(core.db(), 10).unwrap();
    assert_eq!(h.changes[0].kind, ChangeKind::UPDATE);
    assert_eq!(h.changes[0].fields, ["comment"]);
}

#[test]
fn an_edit_that_changes_nothing_is_not_journalled() {
    let (_dir, core) = core();
    let a = cards::add_card(core.db(), card(1, "A")).unwrap();
    let same = cards::update_card(core.db(), &a.id, 1, card(1, "A")).unwrap();
    assert_eq!(same.version, 1);
    assert_eq!(history::history(core.db(), 10).unwrap().changes.len(), 1);
}

#[test]
fn bulk_edits_keep_set_or_clear_each_field() {
    let (_dir, core) = core();
    let a = cards::add_card(
        core.db(),
        UpsertCard {
            comment: Some("old".into()),
            archetype: Some("Dark".into()),
            ..card(1, "A")
        },
    )
    .unwrap();
    let b = cards::add_card(core.db(), card(2, "B")).unwrap();

    let outcome = cards::bulk_update(
        core.db(),
        BulkUpdate {
            ids: vec![a.id.clone(), b.id.clone(), "gone".into()],
            comment: Patch::Clear,
            archetype: Patch::Keep,
            price_cents: Patch::Set(100),
        },
    )
    .unwrap();
    assert_eq!(
        (outcome.affected, outcome.missing.as_slice()),
        (2, ["gone".to_owned()].as_slice())
    );
    let rows = search::search(core.db(), query()).unwrap().items;
    let a_now = rows.iter().find(|c| c.id == a.id).unwrap();
    assert_eq!(
        (
            a_now.comment.as_deref(),
            a_now.archetype.as_deref(),
            a_now.price_cents
        ),
        (None, Some("Dark"), 100)
    );

    let refused = cards::bulk_update(
        core.db(),
        BulkUpdate {
            ids: vec![a.id],
            comment: Patch::Keep,
            archetype: Patch::Keep,
            price_cents: Patch::Clear,
        },
    );
    assert_eq!(refused.unwrap_err().code, ErrorCode::Validation);
}

#[test]
fn the_history_names_the_cards_a_change_touched() {
    let (_dir, core) = core();
    let mut ids = Vec::new();
    for (passcode, name) in [(1, "A"), (2, "B"), (3, "A"), (4, "C"), (5, "D")] {
        let added = cards::add_card(
            core.db(),
            UpsertCard {
                set: format!("S{passcode}"),
                ..card(passcode, name)
            },
        )
        .unwrap();
        ids.push(added.id);
    }
    cards::bulk_update(
        core.db(),
        BulkUpdate {
            ids: ids.clone(),
            comment: Patch::Set("x".into()),
            archetype: Patch::Keep,
            price_cents: Patch::Keep,
        },
    )
    .unwrap();

    let h = history::history(core.db(), 10).unwrap();
    let bulk = &h.changes[0];
    assert_eq!(bulk.card_count, 5);
    assert_eq!(
        (bulk.names.as_slice(), bulk.name_count),
        (["A", "B", "C"].map(String::from).as_slice(), 4)
    );
    let single = &h.changes[1];
    assert_eq!(
        (single.names.as_slice(), single.name_count),
        (["D".to_owned()].as_slice(), 1)
    );
}

#[test]
fn a_deleted_row_comes_back_with_its_id_and_creation_date() {
    let (_dir, core) = core();
    let a = cards::add_card(core.db(), card(1, "A")).unwrap();
    let before = search::search(core.db(), query()).unwrap().items[0].clone();
    cards::delete_card(core.db(), &a.id).unwrap();
    assert_eq!(
        cards::delete_card(core.db(), &a.id).unwrap_err().code,
        ErrorCode::NotFound
    );

    history::undo(core.db()).unwrap();
    let back = search::search(core.db(), query()).unwrap().items[0].clone();
    assert_eq!(
        (&back.id, &back.created_at),
        (&before.id, &before.created_at)
    );
}

#[test]
fn rewind_undoes_the_target_and_everything_after_while_revert_touches_only_its_change() {
    let (_dir, core) = core();
    cards::add_card(core.db(), card(1, "A")).unwrap();
    cards::add_card(core.db(), card(2, "B")).unwrap();
    cards::add_card(core.db(), card(3, "C")).unwrap();
    let h = history::history(core.db(), 10).unwrap();
    let (c, b) = (h.changes[0].id.clone(), h.changes[1].id.clone());

    let outcome = history::revert(core.db(), &b).unwrap();
    assert_eq!(names(&core, query()), ["A", "C"]);
    assert_eq!(outcome.history.changes[0].kind, ChangeKind::REVERT);
    history::undo(core.db()).unwrap();
    assert_eq!(
        names(&core, query()),
        ["A", "B", "C"],
        "a revert is itself undoable"
    );

    history::rewind_to(core.db(), &b).unwrap();
    assert_eq!(names(&core, query()), ["A"]);
    let h = history::history(core.db(), 10).unwrap();
    assert!(h.can_redo && h.changes.iter().any(|ch| ch.id == c && ch.undone));

    cards::add_card(core.db(), card(4, "D")).unwrap();
    let h = history::history(core.db(), 10).unwrap();
    assert!(!h.can_redo, "a new change discards the redo branch");
    assert!(!h.changes.iter().any(|ch| ch.id == c));
}

#[test]
fn a_revert_that_would_change_nothing_journals_nothing() {
    let (_dir, core) = core();
    cards::add_card(core.db(), card(1, "A")).unwrap();
    cards::add_card(core.db(), card(2, "B")).unwrap();
    let b = history::history(core.db(), 10).unwrap().changes[0]
        .id
        .clone();

    assert_eq!(
        history::revert(core.db(), "no-such-change")
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );

    history::revert(core.db(), &b).unwrap();
    let again = history::revert(core.db(), &b).unwrap();
    assert_eq!(again.affected, 0, "B is already gone");
    assert_eq!(names(&core, query()), ["A"]);
    assert_eq!(
        again.history.changes.len(),
        3,
        "two adds and one revert: the second revert is not journalled"
    );

    history::undo(core.db()).unwrap();
    history::undo(core.db()).unwrap();
    let undone = history::revert(core.db(), &b).unwrap();
    assert_eq!(undone.affected, 0, "an undone change has nothing to revert");
    assert_eq!(names(&core, query()), ["A"]);
    assert!(undone.history.can_redo, "and the redo branch is kept");
}

#[test]
fn a_revert_onto_a_printing_another_row_now_holds_is_refused() {
    let (_dir, core) = core();
    let a = cards::add_card(core.db(), card(1, "A")).unwrap();
    cards::update_card(
        core.db(),
        &a.id,
        1,
        UpsertCard {
            condition: Condition::LP,
            ..card(1, "A")
        },
    )
    .unwrap();
    let edit = history::history(core.db(), 10).unwrap().changes[0]
        .id
        .clone();
    let b = cards::add_card(core.db(), card(1, "A")).unwrap();
    assert!(!b.merged, "A is LP now: the NM copy is a row of its own");

    let error = history::revert(core.db(), &edit).unwrap_err();
    assert_eq!(error.code, ErrorCode::ConflictPrinting);
    assert_eq!(error.fields[0].value.as_deref(), Some(b.id.as_str()));
    let rows = search::search(core.db(), query()).unwrap().items;
    let mut conditions: Vec<_> = rows.iter().map(|c| c.condition).collect();
    conditions.sort_by_key(|c| format!("{c:?}"));
    assert_eq!(
        conditions,
        [Condition::LP, Condition::NM],
        "nothing written"
    );
    assert_eq!(history::history(core.db(), 10).unwrap().changes.len(), 3);
}

#[test]
fn the_journal_keeps_the_last_hundred_changes() {
    let (_dir, core) = core();
    for i in 0..105 {
        cards::add_card(core.db(), card(i + 1, "X")).unwrap();
    }
    let h = history::history(core.db(), 100).unwrap();
    assert_eq!(h.changes.len(), 100);
    assert_eq!(
        history::history(core.db(), 101).unwrap_err().code,
        ErrorCode::Validation
    );
}

#[test]
fn search_by_passcode_text_filters_sort_and_totals() {
    let (_dir, core) = core();
    cards::add_cards(
        core.db(),
        vec![
            UpsertCard {
                quantity: 2,
                price_cents: 100,
                archetype: Some("Dark Magician".into()),
                ..card(46986414, "Dark Magician")
            },
            UpsertCard {
                set: "SDY".into(),
                price_cents: 500,
                ..card(46986414, "Dark Magician")
            },
            UpsertCard {
                price_cents: 300,
                comment: Some("Mint from Japan".into()),
                ..card(89631139, "Blue-Eyes White Dragon")
            },
            UpsertCard {
                price_cents: 50,
                first_edition: true,
                ..card(38033121, "Dark Magician Girl")
            },
            UpsertCard {
                language: Language::FR,
                price_cents: 50,
                ..card(70781052, "Élan du Magicien")
            },
        ],
    )
    .unwrap();

    // Passcode first: every row of the card, filters ignored.
    let by_passcode = search::search(
        core.db(),
        CollectionQuery {
            q: Some("46986414".into()),
            filters: CollectionFilters {
                set: vec!["XXX".into()],
                ..Default::default()
            },
            ..query()
        },
    )
    .unwrap();
    assert_eq!((by_passcode.total_count, by_passcode.total_cards), (2, 3));

    // Every word must start a word of the name; accents ignored.
    let q = |text: &str| {
        names(
            &core,
            CollectionQuery {
                q: Some(text.into()),
                sort: vec![Sort {
                    field: CollectionSortField::Name,
                    direction: SortDirection::Asc,
                }],
                ..query()
            },
        )
    };
    assert_eq!(
        q("dark mag"),
        ["Dark Magician", "Dark Magician", "Dark Magician Girl"]
    );
    assert_eq!(q("mag gi"), ["Dark Magician Girl"]);
    assert_eq!(q("elan"), ["Élan du Magicien"]);
    assert_eq!(q("dark m"), q("dark"), "a one-letter word is ignored");
    assert!(q("d").is_empty(), "a lone one-letter query matches nothing");
    assert!(q("magicianxyz").is_empty());

    // The search syntax: alternatives, words in order, exclusions.
    assert_eq!(
        q(r#""Blue" OR "Élan""#),
        ["Blue-Eyes White Dragon", "Élan du Magicien"]
    );
    assert_eq!(q("girl | elan"), ["Dark Magician Girl", "Élan du Magicien"]);
    assert_eq!(q("girl OR elan magicien"), ["Élan du Magicien"]);
    assert_eq!(
        q(r#""magician dark""#),
        Vec::<String>::new(),
        "quotes keep the order"
    );
    assert_eq!(q(r#""dark magician g""#), ["Dark Magician Girl"]);
    assert_eq!(q("magician -girl"), ["Dark Magician", "Dark Magician"]);
    assert!(q("-girl").is_empty(), "an exclusion alone matches nothing");
    assert_eq!(q("dark (").len(), 3, "stray syntax never fails the query");
    assert_eq!(
        names(
            &core,
            CollectionQuery {
                filters: CollectionFilters {
                    comment: Some("japan OR nothing".into()),
                    ..Default::default()
                },
                ..query()
            }
        ),
        ["Blue-Eyes White Dragon"],
        "the comment filter reads the same syntax"
    );

    // Filters.
    let filtered =
        |filters: CollectionFilters| names(&core, CollectionQuery { filters, ..query() });
    assert_eq!(
        filtered(CollectionFilters {
            set: vec!["sdy".into()],
            ..Default::default()
        }),
        ["Dark Magician"]
    );
    assert_eq!(
        filtered(CollectionFilters {
            first_edition: Some(true),
            ..Default::default()
        }),
        ["Dark Magician Girl"]
    );
    assert_eq!(
        filtered(CollectionFilters {
            comment: Some("japan".into()),
            ..Default::default()
        }),
        ["Blue-Eyes White Dragon"]
    );
    assert_eq!(
        filtered(CollectionFilters {
            language: vec![Language::FR],
            ..Default::default()
        }),
        ["Élan du Magicien"]
    );
    assert_eq!(
        filtered(CollectionFilters {
            min_price_cents: Some(300),
            max_price_cents: Some(500),
            ..Default::default()
        })
        .len(),
        2
    );
    assert_eq!(
        filtered(CollectionFilters {
            min_quantity: Some(2),
            ..Default::default()
        }),
        ["Dark Magician"]
    );

    // Multi-key sort, absent archetypes last in both directions, totals over every match.
    let sorted = |direction| {
        search::search(
            core.db(),
            CollectionQuery {
                sort: vec![
                    Sort {
                        field: CollectionSortField::Archetype,
                        direction,
                    },
                    Sort {
                        field: CollectionSortField::Price,
                        direction: SortDirection::Desc,
                    },
                ],
                page_size: 2,
                ..query()
            },
        )
        .unwrap()
    };
    let page = sorted(SortDirection::Desc);
    assert_eq!(page.items[0].archetype.as_deref(), Some("Dark Magician"));
    assert_eq!(
        page.items[1].price_cents, 500,
        "absent archetypes come after, by price desc"
    );
    assert_eq!(
        (
            page.total_count,
            page.total_pages,
            page.total_cards,
            page.declared_value_cents
        ),
        (5, 3, 6, 200 + 500 + 300 + 50 + 50)
    );

    let error = search::search(
        core.db(),
        CollectionQuery {
            page_size: 101,
            ..query()
        },
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Validation);
}

#[test]
fn rarity_language_and_condition_sort_in_their_own_order_not_alphabetically() {
    let (_dir, core) = core();
    for (passcode, name, rarity, language, condition, first_edition) in [
        (
            1,
            "A",
            CollectionRarity::SECRET_RARE,
            Language::DE,
            Condition::PO,
            false,
        ),
        (
            2,
            "B",
            CollectionRarity::COMMON,
            Language::EN,
            Condition::EX,
            true,
        ),
        (
            3,
            "C",
            CollectionRarity::SUPER_RARE,
            Language::FR,
            Condition::MT,
            false,
        ),
    ] {
        cards::add_card(
            core.db(),
            UpsertCard {
                rarity,
                language,
                condition,
                first_edition,
                ..card(passcode, name)
            },
        )
        .unwrap();
    }
    let by = |field| {
        names(
            &core,
            CollectionQuery {
                sort: vec![Sort {
                    field,
                    direction: SortDirection::Asc,
                }],
                ..query()
            },
        )
    };
    assert_eq!(
        by(CollectionSortField::Rarity),
        ["B", "C", "A"],
        "common to rarest"
    );
    assert_eq!(
        by(CollectionSortField::Language),
        ["C", "B", "A"],
        "FR, EN, DE…"
    );
    assert_eq!(
        by(CollectionSortField::Condition),
        ["C", "B", "A"],
        "MT, NM, EX… PO"
    );
    assert_eq!(
        by(CollectionSortField::FirstEdition),
        ["A", "C", "B"],
        "1st edition last ascending"
    );
}

#[test]
fn ownership_lists_copies_per_passcode_in_request_order() {
    let (_dir, core) = core();
    cards::add_card(
        core.db(),
        UpsertCard {
            set: "SDY".into(),
            ..card(1, "A")
        },
    )
    .unwrap();
    cards::add_card(
        core.db(),
        UpsertCard {
            quantity: 2,
            ..card(1, "A")
        },
    )
    .unwrap();
    let owned = cards::ownership(core.db(), vec![2, 1, 2]).unwrap();
    assert_eq!(
        owned
            .iter()
            .map(|o| (o.passcode, o.total_quantity))
            .collect::<Vec<_>>(),
        [(2, 0), (1, 3)]
    );
    assert_eq!(
        owned[1]
            .copies
            .iter()
            .map(|c| c.set.as_str())
            .collect::<Vec<_>>(),
        ["LOB", "SDY"]
    );
    assert_eq!(
        cards::ownership(core.db(), vec![]).unwrap_err().code,
        ErrorCode::Validation
    );
}

#[test]
fn csv_round_trip_merge_and_replace() {
    let (dir, core) = core();
    cards::add_cards(
        core.db(),
        vec![
            UpsertCard {
                quantity: 2,
                comment: Some("=cmd; \"quoted\"\nsecond line".into()),
                ..card(1, "A")
            },
            UpsertCard {
                archetype: Some("+Plus".into()),
                ..card(2, "B")
            },
        ],
    )
    .unwrap();
    let file = dir.path().join("collection.csv");
    assert_eq!(csv::export(core.db(), &file).unwrap().rows, 2);
    let exported = std::fs::read_to_string(&file).unwrap();
    assert!(exported.starts_with("Quantity;Name;Passcode;Set;Rarity;"));
    assert!(exported.contains("\"'=cmd; \"\"quoted\"\"\nsecond line\""));

    // Merge: quantities add up.
    let merged = csv::import(core.db(), &file, ImportMode::Merge).unwrap();
    assert_eq!((merged.rows, merged.copies), (2, 3));
    let rows = search::search(core.db(), query()).unwrap();
    assert_eq!(rows.total_cards, 6);
    assert_eq!(
        rows.items
            .iter()
            .find(|c| c.name == "A")
            .unwrap()
            .comment
            .as_deref(),
        Some("=cmd; \"quoted\"\nsecond line")
    );
    let h = history::history(core.db(), 1).unwrap();
    assert_eq!(
        (h.changes[0].kind, h.changes[0].source.as_deref()),
        (ChangeKind::IMPORT, Some("collection.csv"))
    );

    // Replace: the file becomes the collection; one undo puts the previous state back.
    let replaced = csv::import(core.db(), &file, ImportMode::Replace).unwrap();
    assert!(replaced.change_id.is_some());
    assert_eq!(search::search(core.db(), query()).unwrap().total_cards, 3);
    history::undo(core.db()).unwrap();
    assert_eq!(search::search(core.db(), query()).unwrap().total_cards, 6);
}

#[test]
fn a_bad_file_imports_nothing() {
    let (dir, core) = core();
    let file = dir.path().join("bad.csv");
    std::fs::write(&file, "passcode;name;language;quantity;set;rarity;condition;price\n1;A;EN;1;LOB;RARE;NM;1\n2;B;EN;0;LOB;RARE;NM;1\n").unwrap();
    assert_eq!(
        csv::import(core.db(), &file, ImportMode::Merge)
            .unwrap_err()
            .code,
        ErrorCode::CsvInvalidRows
    );
    assert_eq!(search::search(core.db(), query()).unwrap().total_count, 0);

    std::fs::write(&file, b"passcode;name\n\xE9\n").unwrap();
    assert_eq!(
        csv::import(core.db(), &file, ImportMode::Merge)
            .unwrap_err()
            .code,
        ErrorCode::CsvEncoding
    );
}

#[test]
fn saved_filters_are_replaced_by_name_per_scope() {
    let (_dir, core) = core();
    let first = saved_filters::save(
        core.db(),
        SaveFilter {
            scope: FilterScope::COLLECTION,
            name: " Rares ".into(),
            state: "{\"rarity\":[\"RARE\"]}".into(),
        },
    )
    .unwrap();
    let again = saved_filters::save(
        core.db(),
        SaveFilter {
            scope: FilterScope::COLLECTION,
            name: "rares".into(),
            state: "{}".into(),
        },
    )
    .unwrap();
    assert_eq!(
        (again.id.as_str(), again.state.as_str()),
        (first.id.as_str(), "{}")
    );
    saved_filters::save(
        core.db(),
        SaveFilter {
            scope: FilterScope::DATABASE,
            name: "Rares".into(),
            state: "{}".into(),
        },
    )
    .unwrap();
    assert_eq!(
        saved_filters::list(core.db(), FilterScope::COLLECTION)
            .unwrap()
            .len(),
        1
    );

    let invalid = saved_filters::save(
        core.db(),
        SaveFilter {
            scope: FilterScope::COLLECTION,
            name: "x".into(),
            state: "not json".into(),
        },
    );
    assert_eq!(invalid.unwrap_err().code, ErrorCode::Validation);

    let deleted = saved_filters::delete(core.db(), &first.id).unwrap();
    assert_eq!(deleted.name, "rares");
    assert!(
        saved_filters::list(core.db(), FilterScope::COLLECTION)
            .unwrap()
            .is_empty()
    );
}

#[test]
fn summary_counts_copies_and_value() {
    let (_dir, core) = core();
    cards::add_card(
        core.db(),
        UpsertCard {
            quantity: 3,
            price_cents: 120,
            ..card(1, "A")
        },
    )
    .unwrap();
    let summary = cards::summary(core.db()).unwrap();
    assert_eq!(
        (
            summary.total_cards,
            summary.rows,
            summary.declared_value_cents
        ),
        (3, 1, 360)
    );
}
