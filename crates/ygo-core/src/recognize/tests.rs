//! Recognition against a real database, the OCR replaced by canned lines: what each kind of
//! photo (code readable, code faint, foil code, sideways, nothing) gives.

use std::cell::RefCell;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

use super::ocr::{PASSES, Pass, PhotoReader};
use super::{PhotoCard, PhotoClue, recognize};
use crate::database::model::{CardRow, PrintingKey, Translation};
use crate::database::store;
use crate::error::AppResult;
use crate::settings::CardLanguage;
use crate::vocabulary::{DatabaseRarity, Frame, Language};
use crate::{Core, Home};

const CYBERDARKNESS: u32 = 18967507;
const ALBION: u32 = 38811586;
const FINMEL: u32 = 34541940;
const MEDIUS: u32 = 97556336;

fn row(passcode: u32, name: &str) -> CardRow {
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

fn core() -> (tempfile::TempDir, Core) {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(Home::at(dir.path().to_path_buf()).unwrap()).unwrap();
    core.db()
        .write(|tx| {
            store::upsert_cards(
                tx,
                &[
                    row(CYBERDARKNESS, "Cyberdarkness Dragon"),
                    row(ALBION, "Albion the Sanctifire Dragon"),
                    row(FINMEL, "Artmage Finmel"),
                    row(MEDIUS, "Medius the Pure"),
                ],
            )?;
            for (passcode, fr) in [
                (CYBERDARKNESS, "Dragon Cyberténébreusement"),
                (FINMEL, "Finmel Artmage"),
                (MEDIUS, "Medius le Pur"),
            ] {
                let translations = BTreeMap::from([(
                    "fr".to_owned(),
                    Translation {
                        name: Some(fr.to_owned()),
                        ..Translation::default()
                    },
                )]);
                store::merge_translations(tx, passcode, &translations)?;
            }
            for (code, name) in [
                ("SDCS", "Structure Deck: Cyber Strike"),
                ("LEDU", "Legendary Duelists: Ultimate"),
                ("RA05", "Rarity Collection 5"),
                ("DUAD", "Duelist's Advance"),
                ("UP01", "Pendulum Up"),
                ("MAMO", "Magnificent Mavens"),
            ] {
                store::upsert_set(tx, code, name, 100, Some("2024-01-01"))?;
            }
            let printing = |passcode, number: &str| PrintingKey {
                passcode,
                number: number.into(),
                rarity: DatabaseRarity::SECRET_RARE,
            };
            store::insert_printings(tx, "SDCS", &[printing(CYBERDARKNESS, "043")])?;
            store::insert_printings(tx, "LEDU", &[printing(CYBERDARKNESS, "024")])?;
            store::insert_printings(tx, "RA05", &[printing(ALBION, "037")])?;
            store::insert_printings(
                tx,
                "DUAD",
                &[printing(FINMEL, "009"), printing(MEDIUS, "008")],
            )?;
            store::insert_printings(tx, "UP01", &[printing(MEDIUS, "004")])?;
            store::insert_printings(tx, "MAMO", &[printing(MEDIUS, "063")])?;
            Ok(())
        })
        .unwrap();
    (dir, core)
}

/// Canned lines by (rotation, pass); nothing elsewhere. Remembers what was read.
#[derive(Default)]
struct Canned {
    lines: HashMap<(u32, usize), Vec<String>>,
    read: RefCell<Vec<(u32, usize)>>,
}

impl Canned {
    fn at(mut self, rotation: u32, pass: usize, lines: &[&str]) -> Self {
        self.lines.insert(
            (rotation, pass),
            lines.iter().map(|l| (*l).to_owned()).collect(),
        );
        self
    }
}

impl PhotoReader for Canned {
    fn read(&self, _: &Path, rotation: u32, pass: Pass) -> AppResult<Vec<String>> {
        let index = PASSES.iter().position(|p| *p == pass).unwrap();
        self.read.borrow_mut().push((rotation, index));
        Ok(self
            .lines
            .get(&(rotation, index))
            .cloned()
            .unwrap_or_default())
    }
}

fn first(cards: &[PhotoCard]) -> &PhotoCard {
    cards.first().expect("a card")
}

/// A line of effect text, as card text reads: enough common words to tell it is upright.
const FRENCH_EFFECT: &str = "Vous pouvez cibler 1 carte de votre adversaire ; vous pouvez bannir cette carte, et les monstres de votre adversaire perdent des ATK";

#[test]
fn a_readable_code_confirmed_by_the_passcode_needs_one_pass() {
    let (_dir, core) = core();
    let reader = Canned::default().at(
        0,
        0,
        &[
            "DRAGON CYBERTÉNÉBREUSEMENH]JI",
            "SDCS-FR043",
            FRENCH_EFFECT,
            "18967507 1re Édition",
        ],
    );
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::Fr).unwrap();
    assert_eq!(
        first(&found.cards),
        &PhotoCard {
            passcode: CYBERDARKNESS,
            name: "Dragon Cyberténébreusement".into(),
            found_by: PhotoClue::CODE,
            language: Some(Language::FR),
            set: Some("SDCS".into()),
            number: Some("043".into()),
        }
    );
    assert!(found.first_edition);
    assert_eq!(*reader.read.borrow(), vec![(0, 0)]);
    assert_eq!(found.diagnostics.code.as_deref(), Some("SDCS-FR043"));
}

#[test]
fn a_faint_code_is_read_in_a_contrast_pass() {
    let (_dir, core) = core();
    let reader = Canned::default()
        .at(
            0,
            0,
            &[
                "ALBION",
                "Your opponent cannot target this card with card effects. You can target this card; you can",
            ],
        )
        .at(0, 1, &["ALBION THE SANCTIFIRE DRAGON", "RA05UEN037"]);
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::En).unwrap();
    let card = first(&found.cards);
    assert_eq!((card.passcode, card.found_by), (ALBION, PhotoClue::CODE));
    assert_eq!(
        (card.set.as_deref(), card.number.as_deref()),
        (Some("RA05"), Some("037"))
    );
    assert_eq!(card.language, Some(Language::EN));
    assert_eq!(*reader.read.borrow(), vec![(0, 0), (0, 1)]);
}

#[test]
fn a_foil_code_leaves_the_name_and_the_set_code_seen() {
    let (_dir, core) = core();
    // Every pass is read; the name is quoted in the effect text, the set code half read.
    let reader = Canned::default().at(
        0,
        0,
        &[
            "DUAI�",
            FRENCH_EFFECT,
            "Vous ne pouvez utiliser chacun des effets de \"Finmel Artmage\" qu'une fois par tour.",
        ],
    );
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::Fr).unwrap();
    let card = first(&found.cards);
    assert_eq!((card.passcode, card.found_by), (FINMEL, PhotoClue::NAME));
    assert_eq!(card.name, "Finmel Artmage");
    assert_eq!(
        (card.set.as_deref(), card.number.as_deref()),
        (Some("DUAD"), Some("009"))
    );
    // No code: the language is the text's.
    assert_eq!(card.language, Some(Language::FR));
    assert_eq!(reader.read.borrow().len(), PASSES.len());
}

#[test]
fn a_card_with_several_printings_and_no_set_code_leaves_the_printing_to_choose() {
    let (_dir, core) = core();
    let reader = Canned::default().at(0, 0, &["MEDIUS LE PUR", FRENCH_EFFECT]);
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::En).unwrap();
    let card = first(&found.cards);
    assert_eq!((card.passcode, card.found_by), (MEDIUS, PhotoClue::NAME));
    assert_eq!(card.name, "Medius the Pure");
    assert_eq!((card.set.as_ref(), card.number.as_ref()), (None, None));
}

#[test]
fn a_sideways_photo_is_turned_until_its_text_reads() {
    let (_dir, core) = core();
    let reader = Canned::default()
        .at(
            0,
            0,
            &[
                "Jed oun,nl) 01 op 10JJ0 onbpqo",
                "01 01 suep ooeJ no smdop h",
            ],
        )
        .at(
            90,
            0,
            &[
                "MEDIUS LE PUR",
                FRENCH_EFFECT,
                FRENCH_EFFECT,
                "97556336 1re Édition",
            ],
        );
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::Fr).unwrap();
    assert_eq!(found.diagnostics.rotation, 90);
    let card = first(&found.cards);
    assert_eq!((card.passcode, card.found_by), (MEDIUS, PhotoClue::NAME));
    // Every later pass reads the photo the right way up.
    assert!(
        reader.read.borrow()[2..]
            .iter()
            .all(|(rotation, _)| *rotation == 90)
    );
}

#[test]
fn a_passcode_alone_names_the_card() {
    let (_dir, core) = core();
    // A speck read as a mark inside the number.
    let reader = Canned::default().at(0, 0, &["[CARTE MAGIE]", "1896.7507 LIMITED"]);
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::En).unwrap();
    let card = first(&found.cards);
    assert_eq!(
        (card.passcode, card.found_by),
        (CYBERDARKNESS, PhotoClue::PASSCODE)
    );
    // Two printings, neither set code read.
    assert_eq!(card.set, None);
}

#[test]
fn a_photo_without_a_card_recognises_none() {
    let (_dir, core) = core();
    let reader = Canned::default().at(0, 0, &["Ticket de caisse", "TOTAL 12,50"]);
    let found = recognize(core.db(), &reader, Path::new("p.jpg"), CardLanguage::Fr).unwrap();
    assert!(found.cards.is_empty());
    assert!(!found.first_edition);
}
