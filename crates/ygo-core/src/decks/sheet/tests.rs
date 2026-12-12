//! Deck sheets on stand-ins for Konami's two files: a one-page form with the English sheet's
//! fields, and a field-less A4 page with the French sheet's labels. The real files are checked by
//! `real_konami_sheets_are_recognised` (ignored: it needs them on disk).

use lopdf::{Document, Object, Stream, dictionary};

use super::*;
use crate::database::model::CardRow;
use crate::database::store;
use crate::database::upstream::Upstream;
use crate::test_server::Server;
use crate::{Core, Home};

const MAGICIAN: u32 = 46986414;
const MAGICIAN_ALT: u32 = 36996508;
const POT: u32 = 55144522;
const FORCE: u32 = 44095762;
const UTOPIA: u32 = 84013237;
const ASH: u32 = 14558127;

fn row(passcode: u32, name: &str, frame: Frame) -> CardRow {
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
        ban_tcg: 3,
        extra: frame == Frame::XYZ,
        pendulum: false,
        archetype: None,
    }
}

fn core_at(dir: &Path, upstream: Upstream) -> Core {
    let core = Core::open_with(Home::at(dir.join("home")).unwrap(), upstream).unwrap();
    core.db()
        .write(|tx| {
            let mut rows = vec![
                row(MAGICIAN, "Dark Magician", Frame::NORMAL),
                // An alternative artwork: another passcode, the same name.
                row(MAGICIAN_ALT, "Dark Magician", Frame::NORMAL),
                row(POT, "Pot of Greed", Frame::SPELL),
                row(FORCE, "Mirror Force", Frame::TRAP),
                row(UTOPIA, "Number 39: Utopia", Frame::XYZ),
                row(ASH, "Ash Blossom & Joyous Spring", Frame::EFFECT),
            ];
            rows.extend((0..20).map(|i| row(1000 + i, &format!("Monster {i}"), Frame::EFFECT)));
            store::upsert_cards(tx, &rows)?;
            tx.execute(
                "insert into card_translations (passcode, lang, name, name_sort) values
                 (?1, 'fr', 'Magicien Sombre', 'magicien sombre'),
                 (?2, 'fr', 'Magicien Sombre', 'magicien sombre'),
                 (?3, 'fr', 'Pot de Cupidité', 'pot de cupidite')",
                params![MAGICIAN, MAGICIAN_ALT, POT],
            )?;
            Ok(())
        })
        .unwrap();
    core
}

fn upstream_of(server: &Server) -> Upstream {
    Upstream {
        deck_sheets_url: format!("{}/sheets/", server.base),
        ..Upstream::default()
    }
}

/// A one-page document; `widgets` gives it a form with these fields.
fn sheet_pdf(size: (f32, f32), text: &str, widgets: &[String]) -> Vec<u8> {
    let mut doc = Document::with_version("1.7");
    let pages = doc.new_object_id();
    let font = doc.add_object(dictionary! {
        "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });
    let content = doc.add_object(Stream::new(
        dictionary! {},
        format!("BT /F1 10 Tf 20 20 Td ({text}) Tj ET").into_bytes(),
    ));
    let annots: Vec<Object> = widgets
        .iter()
        .enumerate()
        .map(|(i, name)| {
            let y = 10.0 + (i % 40) as f32 * 18.0;
            doc.add_object(dictionary! {
                "Type" => "Annot", "Subtype" => "Widget", "FT" => "Tx",
                "T" => Object::string_literal(name.as_str()),
                "Rect" => vec![20.into(), y.into(), 190.into(), (y + 17.0).into()],
                "DA" => Object::string_literal("/Helv 0 Tf 0 g"),
            })
            .into()
        })
        .collect();
    let page = doc.add_object(dictionary! {
        "Type" => "Page",
        "Parent" => pages,
        "MediaBox" => vec![0.into(), 0.into(), size.0.into(), size.1.into()],
        "Resources" => dictionary! { "Font" => dictionary! { "F1" => font } },
        "Contents" => content,
        "Annots" => annots.clone(),
    });
    doc.objects.insert(
        pages,
        Object::Dictionary(dictionary! {
            "Type" => "Pages", "Kids" => vec![page.into()], "Count" => 1,
        }),
    );
    let mut catalog = dictionary! { "Type" => "Catalog", "Pages" => pages };
    if !widgets.is_empty() {
        catalog.set("AcroForm", dictionary! { "Fields" => annots });
    }
    let catalog = doc.add_object(catalog);
    doc.trailer.set("Root", catalog);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).unwrap();
    bytes
}

fn english_sheet() -> Vec<u8> {
    sheet_pdf((612.0, 792.0), "Monster Cards", &layout::english_fields())
}

fn french_sheet() -> Vec<u8> {
    sheet_pdf((595.2, 841.68), "Cartes Monstre COSSY ID Side Deck", &[])
}

fn player() -> DeckSheetPlayer {
    DeckSheetPlayer {
        first_name: "Yugi".into(),
        last_name: "muto".into(),
        player_id: "0123456789".into(),
        country: "France".into(),
    }
}

fn input(language: DeckSheetLanguage) -> DeckSheetInput {
    DeckSheetInput {
        language,
        player: player(),
        event: "Regional Paris".into(),
        date: Some("2026-12-24".into()),
        main: vec![MAGICIAN, MAGICIAN, POT, MAGICIAN_ALT, FORCE, ASH],
        extra: vec![UTOPIA, UTOPIA],
        side: vec![ASH],
    }
}

/// The value of every field of a filled form, by name.
fn values(bytes: &[u8]) -> std::collections::HashMap<String, String> {
    let doc = Document::load_mem(bytes).unwrap();
    let page = pdf::page(&doc).unwrap();
    pdf::fields(&doc, page)
        .into_iter()
        .filter_map(|(name, (widget, field))| {
            let value = doc
                .get_dictionary(field)
                .ok()?
                .get(b"V")
                .ok()?
                .as_str()
                .ok()?;
            assert!(
                doc.get_dictionary(widget).unwrap().has(b"AP"),
                "{name} has its appearance"
            );
            let text = match value {
                [0xfe, 0xff, rest @ ..] => String::from_utf16(
                    &rest
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .map(|p| u16::from_be_bytes(*p))
                        .collect::<Vec<_>>(),
                )
                .unwrap(),
                _ => String::from_utf8(value.to_vec()).unwrap(),
            };
            Some((name, text))
        })
        .collect()
}

#[test]
fn fills_the_english_form_and_keeps_the_sheet_downloaded() {
    let dir = tempfile::tempdir().unwrap();
    let server = Server::start();
    server.route_bytes(
        "/sheets/YGO_Constructed_Decklist_EN.pdf",
        200,
        english_sheet(),
    );
    let core = core_at(dir.path(), upstream_of(&server));
    let out = dir.path().join("sheet.pdf");

    core.write_deck_sheet(input(DeckSheetLanguage::En), &out)
        .unwrap();
    let values = values(&std::fs::read(&out).unwrap());
    let get = |name: &str| {
        values
            .get(&name.to_lowercase())
            .cloned()
            .unwrap_or_default()
    };
    assert_eq!(get("Full Name"), "Yugi muto");
    assert_eq!(get("Last Initial"), "M");
    assert_eq!(get("Konami Player ID"), "0123456789");
    assert_eq!(
        (get("Day"), get("Month"), get("Year")),
        ("24".into(), "12".into(), "2026".into())
    );
    assert_eq!(get("Event Name"), "Regional Paris");
    assert_eq!(
        (get("Mon 1 Number"), get("Mon 1 Name")),
        ("3".into(), "Dark Magician".into()),
        "the alternative artwork is counted with the card it is"
    );
    assert_eq!(get("Mon 2 Name"), "Ash Blossom & Joyous Spring");
    assert_eq!(
        (get("Spell 1 Number"), get("Spell 1 Name")),
        ("1".into(), "Pot of Greed".into())
    );
    assert_eq!(get("Trap 1 Name"), "Mirror Force");
    assert_eq!(
        (get("Extra 1 Number"), get("Extra 1 Name")),
        ("2".into(), "Number 39: Utopia".into())
    );
    assert_eq!(get("Side 1 Name"), "Ash Blossom & Joyous Spring");
    assert_eq!(
        (
            get("Total Mon Cards"),
            get("Total Spell Cards"),
            get("Total Trap Cards")
        ),
        ("4".into(), "1".into(), "1".into())
    );
    assert_eq!(
        (
            get("Main Deck Total"),
            get("Total Extra Deck"),
            get("Total Side Number")
        ),
        ("6".into(), "2".into(), "1".into())
    );
    assert!(!values.contains_key("mon 3 name"), "empty rows stay empty");
    assert!(
        dir.path()
            .join("home/sheets/YGO_Constructed_Decklist_EN.pdf")
            .is_file(),
        "the sheet is kept"
    );

    server.route("/sheets/YGO_Constructed_Decklist_EN.pdf", 500, "down");
    core.write_deck_sheet(input(DeckSheetLanguage::En), &out)
        .expect("the kept sheet is used without the network");
}

#[test]
fn writes_on_the_french_sheet_in_french() {
    let dir = tempfile::tempdir().unwrap();
    let server = Server::start();
    server.route_bytes(
        "/sheets/YGO_Constructed_Decklist_FR.pdf",
        200,
        french_sheet(),
    );
    let core = core_at(dir.path(), upstream_of(&server));
    let out = dir.path().join("feuille.pdf");

    core.write_deck_sheet(input(DeckSheetLanguage::Fr), &out)
        .unwrap();
    let doc = Document::load(&out).unwrap();
    let page = pdf::page(&doc).unwrap();
    let content = String::from_utf8_lossy(&doc.get_page_content(page)).into_owned();
    let written = |text: &str| {
        let hex: String = helvetica::encode(text)
            .iter()
            .map(|b| format!("{b:02X}"))
            .collect();
        content.contains(&format!("<{hex}> Tj"))
    };
    assert!(written("Magicien Sombre"), "{content}");
    assert!(written("Pot de Cupidité"));
    assert!(
        written("Ash Blossom & Joyous Spring"),
        "a name without translation stays English"
    );
    assert!(written("France") && written("Yugi") && written("muto") && written("M"));
    assert!(!written("Regional Paris"), "the French sheet has no event");
    assert!(
        content.starts_with("q\n"),
        "the sheet's own drawing is set apart"
    );
    let resources = doc
        .get_dictionary(page)
        .unwrap()
        .get(b"Resources")
        .unwrap()
        .as_dict()
        .unwrap();
    assert!(
        resources
            .get(b"Font")
            .unwrap()
            .as_dict()
            .unwrap()
            .has(b"YgoHelv")
    );
    assert!(
        resources
            .get(b"Font")
            .unwrap()
            .as_dict()
            .unwrap()
            .has(b"F1"),
        "its own font stays"
    );
}

#[test]
fn refuses_what_does_not_fit_before_downloading_anything() {
    let dir = tempfile::tempdir().unwrap();
    let server = Server::start();
    let core = core_at(dir.path(), upstream_of(&server));
    let out = dir.path().join("sheet.pdf");
    let codes = |error: AppError| {
        assert_eq!(error.code, ErrorCode::Validation);
        error
            .fields
            .into_iter()
            .map(|f| (f.path, f.code))
            .collect::<Vec<_>>()
    };

    let mut nineteen = input(DeckSheetLanguage::En);
    nineteen.main = (1000..1019).collect();
    assert_eq!(
        codes(core.write_deck_sheet(nineteen.clone(), &out).unwrap_err()),
        vec![("monsters".into(), "too_many_lines".into())],
        "the English sheet has 18 monster rows"
    );

    let mut bad = input(DeckSheetLanguage::Fr);
    bad.player.player_id = "12AB".into();
    bad.date = Some("24/12/2026".into());
    bad.event = "x".repeat(65);
    bad.main.push(999);
    assert_eq!(
        codes(core.write_deck_sheet(bad.clone(), &out).unwrap_err()),
        vec![
            ("event".into(), "too_long".into()),
            ("player.playerId".into(), "invalid".into()),
            ("date".into(), "invalid".into()),
        ]
    );
    bad.player = player();
    bad.date = None;
    bad.event = String::new();
    assert_eq!(
        codes(core.write_deck_sheet(bad, &out).unwrap_err()),
        vec![("main[6]".into(), "unknown_card".into())]
    );
    assert!(!out.exists());

    // 19 monsters fit the French sheet's 20 rows; the sheet itself cannot be had.
    nineteen.language = DeckSheetLanguage::Fr;
    assert_eq!(
        core.write_deck_sheet(nineteen, &out).unwrap_err().code,
        ErrorCode::UpstreamUnavailable
    );
}

#[test]
fn a_sheet_konami_changed_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let server = Server::start();
    let mut fields = layout::english_fields();
    fields.retain(|f| f != "Trap 18 Name");
    server.route_bytes(
        "/sheets/YGO_Constructed_Decklist_EN.pdf",
        200,
        sheet_pdf((612.0, 792.0), "Monster Cards", &fields),
    );
    server.route_bytes(
        "/sheets/YGO_Constructed_Decklist_FR.pdf",
        200,
        sheet_pdf((612.0, 792.0), "Cartes Monstre COSSY ID Side Deck", &[]),
    );
    let core = core_at(dir.path(), upstream_of(&server));
    let out = dir.path().join("sheet.pdf");
    for language in [DeckSheetLanguage::En, DeckSheetLanguage::Fr] {
        assert_eq!(
            core.write_deck_sheet(input(language), &out)
                .unwrap_err()
                .code,
            ErrorCode::DeckSheetUnknown
        );
    }
    assert!(
        !dir.path()
            .join("home/sheets/YGO_Constructed_Decklist_EN.pdf")
            .exists()
    );

    // A kept copy that went bad is downloaded again.
    let sheets = dir.path().join("home/sheets");
    std::fs::create_dir_all(&sheets).unwrap();
    std::fs::write(sheets.join("YGO_Constructed_Decklist_FR.pdf"), b"not a pdf").unwrap();
    server.route_bytes(
        "/sheets/YGO_Constructed_Decklist_FR.pdf",
        200,
        french_sheet(),
    );
    core.write_deck_sheet(input(DeckSheetLanguage::Fr), &out)
        .unwrap();
    assert_eq!(
        std::fs::read(sheets.join("YGO_Constructed_Decklist_FR.pdf")).unwrap(),
        french_sheet()
    );
}

/// `YGO_SHEETS=<folder with Konami's two PDFs> cargo test -p ygo-core real_konami -- --ignored`
#[test]
#[ignore = "needs Konami's sheets on disk"]
fn real_konami_sheets_are_recognised() {
    let dir = std::path::PathBuf::from(std::env::var("YGO_SHEETS").unwrap());
    let out = tempfile::tempdir().unwrap();
    let core = core_at(out.path(), Upstream::default());
    for language in [DeckSheetLanguage::Fr, DeckSheetLanguage::En] {
        let bytes = std::fs::read(dir.join(layout::file_name(language))).unwrap();
        let doc = recognise(&bytes, language).unwrap();
        let target = out.path().join(format!("filled-{language:?}.pdf"));
        let mut deck = input(language);
        deck.main.extend((1000..1016).flat_map(|p| [p, p]));
        write(core.db(), deck, &target, |_| Ok(doc)).unwrap();
        let keep = dir.join(format!("filled-{language:?}.pdf"));
        std::fs::copy(&target, keep).unwrap();
    }
}
