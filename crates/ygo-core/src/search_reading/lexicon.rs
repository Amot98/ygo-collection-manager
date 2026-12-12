//! The words the search assistant understands, in French and English whatever the interface's
//! language: the card vocabulary (`vocabulary.rs`) with plurals, feminines and short codes, the
//! measures a number goes with, the words that compare, and the words that say nothing.
//!
//! Forms are written as a player types them; they are split and folded like the text read, so
//! `Bête-Guerrier`, `bête guerrier` and `BETES GUERRIERS` all match one entry. A word also matches
//! its plural in `s` or `x` (`dragons`, `interdites`, `eaux`). Codes (`NM`, `UR`, `FR`) match in
//! capitals only, or in any case after their cue (`état nm`).

use std::sync::LazyLock;

use serde::Serialize;

use crate::database::search::Ownership;
use crate::search_reading::Edition;
use crate::text::fold;
use crate::vocabulary::{
    Attribute, CardType, CollectionRarity, Condition, Frame, Language, Subtype,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub(super) enum Meaning {
    Frame(Frame),
    /// Every monster frame (« monstre »).
    MonsterFrames,
    /// A Normal monster, or a Normal Spell or Trap next to « magie » or « piège ».
    Normal,
    /// A Ritual monster, or a Ritual Spell next to « magie ».
    Ritual,
    /// Any Pendulum monster, whatever its frame.
    Pendulum,
    Attribute(Attribute),
    CardType(CardType),
    Subtype(Subtype),
    Limit(u8),
    Ownership(Ownership),
    Language(Language),
    Condition(Condition),
    Rarity(CollectionRarity),
    Edition(Edition),
    /// At least this many copies (« doubles »).
    Copies(i32),
    /// Announces a value of one dimension: the value after it is a filter only.
    Cue(Cue),
    /// « pas », « sans »: only possession can be negated.
    Negation,
    /// Says nothing: never required in the name either.
    Filler,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Cue {
    Frame,
    Attribute,
    Type,
    Subtype,
    Limit,
    Condition,
    Language,
    Rarity,
    Set,
    Edition,
}

impl Cue {
    /// Whether `meaning` is a value of the dimension this cue announces.
    pub(super) fn accepts(self, meaning: &Meaning) -> bool {
        match self {
            Cue::Frame => matches!(
                meaning,
                Meaning::Frame(_)
                    | Meaning::MonsterFrames
                    | Meaning::Normal
                    | Meaning::Ritual
                    | Meaning::Pendulum
            ),
            Cue::Attribute => matches!(meaning, Meaning::Attribute(_)),
            Cue::Type => matches!(
                meaning,
                Meaning::CardType(_) | Meaning::Normal | Meaning::Ritual
            ),
            Cue::Subtype => matches!(meaning, Meaning::Subtype(_)),
            Cue::Limit => matches!(meaning, Meaning::Limit(_)),
            Cue::Condition => matches!(meaning, Meaning::Condition(_)),
            Cue::Language => matches!(meaning, Meaning::Language(_)),
            Cue::Rarity => matches!(meaning, Meaning::Rarity(_)),
            Cue::Edition => matches!(meaning, Meaning::Edition(_)),
            // A set code is read from the Database's sets, not from the lexicon.
            Cue::Set => false,
        }
    }
}

/// The language a form belongs to; `Both` for words French and English share (`dragon`,
/// `Ultra Rare`), `Code` for codes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Lang {
    Fr,
    En,
    Both,
    Code,
}

pub(super) struct Entry {
    /// Folded words; empty for a code.
    pub words: Vec<String>,
    pub code: Option<&'static str>,
    pub meaning: Meaning,
    /// Read by the test that every value has a French and an English word.
    #[cfg_attr(not(test), allow(dead_code))]
    pub lang: Lang,
}

/// What a number measures.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Measure {
    Level,
    Rank,
    LinkRating,
    Atk,
    Def,
    /// The price the screen shows: the unit price typed in the collection, « dès X € » in the
    /// Database.
    Price,
    /// Cardmarket's trend.
    Market,
    Copies,
}

impl Measure {
    pub(super) fn is_money(self) -> bool {
        matches!(self, Measure::Price | Measure::Market)
    }
}

pub(super) struct MeasureEntry {
    pub words: Vec<String>,
    pub measure: Measure,
    /// Only after its number (`8 étoiles`): alone, the word is a word of names.
    pub postfix_only: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Cmp {
    Gt,
    Ge,
    Lt,
    Le,
    Eq,
}

pub(super) struct Phrase {
    pub words: Vec<String>,
    pub cmp: Cmp,
}

/// `Collector's Rare` → `collector`, `s`, `rare`: what the reader's tokens of that text fold to.
pub(super) fn words_of(form: &str) -> Vec<String> {
    form.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(fold)
        .collect()
}

pub(super) fn entries() -> &'static [Entry] {
    static ENTRIES: LazyLock<Vec<Entry>> = LazyLock::new(build);
    &ENTRIES
}

pub(super) fn measures() -> &'static [MeasureEntry] {
    static MEASURES: LazyLock<Vec<MeasureEntry>> = LazyLock::new(|| {
        let mut list = Vec::new();
        let mut add = |measure, postfix_only, forms: &[&str]| {
            for form in forms {
                list.push(MeasureEntry {
                    words: words_of(form),
                    measure,
                    postfix_only,
                });
            }
        };
        add(
            Measure::Level,
            false,
            &["niveau", "niv", "level", "lvl", "lv"],
        );
        add(
            Measure::Level,
            true,
            &["étoile", "étoiles", "star", "stars"],
        );
        add(Measure::Rank, false, &["rang", "rank"]);
        add(Measure::LinkRating, false, &["lien", "link"]);
        add(Measure::Atk, false, &["atk", "attaque", "attack", "att"]);
        add(Measure::Def, false, &["def", "défense", "defense"]);
        add(
            Measure::Price,
            false,
            &["prix", "prix unitaire", "price", "unit price"],
        );
        add(
            Measure::Market,
            false,
            &[
                "cote",
                "marché",
                "prix du marché",
                "tendance",
                "market",
                "market price",
                "trend",
            ],
        );
        add(
            Measure::Copies,
            false,
            &[
                "quantité",
                "qté",
                "exemplaire",
                "exemplaires",
                "quantity",
                "qty",
                "copy",
                "copies",
            ],
        );
        list
    });
    &MEASURES
}

/// Words that compare before a number: `plus de 5 €`, `at least 2`.
pub(super) fn comparatives() -> &'static [Phrase] {
    static PHRASES: LazyLock<Vec<Phrase>> = LazyLock::new(|| {
        phrases(&[
            (
                Cmp::Gt,
                &[
                    "plus de",
                    "au-dessus de",
                    "supérieur à",
                    "supérieure à",
                    "more than",
                    "over",
                    "above",
                ],
            ),
            (
                Cmp::Lt,
                &[
                    "moins de",
                    "sous",
                    "en dessous de",
                    "inférieur à",
                    "inférieure à",
                    "less than",
                    "under",
                    "below",
                ],
            ),
            (
                Cmp::Ge,
                &["au moins", "min", "minimum", "à partir de", "at least"],
            ),
            (
                Cmp::Le,
                &["au plus", "max", "maximum", "jusqu'à", "at most", "up to"],
            ),
        ])
    });
    &PHRASES
}

/// Words that compare after a number: `5 et plus`, `2 or less`.
pub(super) fn suffixes() -> &'static [Phrase] {
    static PHRASES: LazyLock<Vec<Phrase>> = LazyLock::new(|| {
        phrases(&[
            (
                Cmp::Ge,
                &["et plus", "ou plus", "or more", "and more", "and up"],
            ),
            (Cmp::Le, &["et moins", "ou moins", "or less", "and less"]),
        ])
    });
    &PHRASES
}

fn phrases(groups: &[(Cmp, &[&str])]) -> Vec<Phrase> {
    groups
        .iter()
        .flat_map(|(cmp, forms)| {
            forms.iter().map(|form| Phrase {
                words: words_of(form),
                cmp: *cmp,
            })
        })
        .collect()
}

/// The measure a single folded word names, for numbers glued to it (`lv8`).
pub(super) fn measure_word(word: &str) -> Option<Measure> {
    measures()
        .iter()
        .find(|m| {
            !m.postfix_only && m.words.len() == 1 && m.words[0] == word && !m.measure.is_money()
        })
        .map(|m| m.measure)
}

#[derive(Default)]
struct Builder(Vec<Entry>);

impl Builder {
    fn add(&mut self, lang: Lang, meaning: Meaning, forms: &[&str]) -> &mut Self {
        for form in forms {
            self.0.push(Entry {
                words: words_of(form),
                code: None,
                meaning,
                lang,
            });
        }
        self
    }

    fn fr(&mut self, meaning: Meaning, forms: &[&str]) -> &mut Self {
        self.add(Lang::Fr, meaning, forms)
    }

    fn en(&mut self, meaning: Meaning, forms: &[&str]) -> &mut Self {
        self.add(Lang::En, meaning, forms)
    }

    fn both(&mut self, meaning: Meaning, forms: &[&str]) -> &mut Self {
        self.add(Lang::Both, meaning, forms)
    }

    fn code(&mut self, meaning: Meaning, codes: &[&'static str]) -> &mut Self {
        for code in codes {
            self.0.push(Entry {
                words: Vec::new(),
                code: Some(code),
                meaning,
                lang: Lang::Code,
            });
        }
        self
    }
}

fn build() -> Vec<Entry> {
    use Meaning as M;
    let mut b = Builder::default();

    // Frames.
    b.fr(M::MonsterFrames, &["monstre"])
        .en(M::MonsterFrames, &["monster"]);
    b.both(M::Normal, &["normal", "normale"]);
    b.fr(M::Frame(Frame::EFFECT), &["effet"])
        .en(M::Frame(Frame::EFFECT), &["effect"]);
    b.fr(M::Ritual, &["rituel", "rituelle"])
        .en(M::Ritual, &["ritual"]);
    b.both(M::Frame(Frame::FUSION), &["fusion"]);
    b.both(M::Frame(Frame::SYNCHRO), &["synchro"]);
    b.both(M::Frame(Frame::XYZ), &["xyz"]);
    b.fr(M::Frame(Frame::LINK), &["lien"])
        .en(M::Frame(Frame::LINK), &["link"]);
    b.fr(M::Pendulum, &["pendule"])
        .en(M::Pendulum, &["pendulum"]);
    b.fr(M::Frame(Frame::SPELL), &["magie", "carte magie"])
        .en(M::Frame(Frame::SPELL), &["spell", "spell card"]);
    b.fr(M::Frame(Frame::TRAP), &["piège", "carte piège"])
        .en(M::Frame(Frame::TRAP), &["trap", "trap card"]);
    b.fr(M::Frame(Frame::TOKEN), &["jeton"])
        .en(M::Frame(Frame::TOKEN), &["token"]);
    b.fr(M::Frame(Frame::SKILL), &["compétence", "carte compétence"])
        .en(M::Frame(Frame::SKILL), &["skill", "skill card"]);

    // Attributes.
    for (attribute, fr, en) in [
        (Attribute::DARK, "ténèbres", "dark"),
        (Attribute::LIGHT, "lumière", "light"),
        (Attribute::EARTH, "terre", "earth"),
        (Attribute::WATER, "eau", "water"),
        (Attribute::FIRE, "feu", "fire"),
        (Attribute::WIND, "vent", "wind"),
        (Attribute::DIVINE, "divin", "divine"),
    ] {
        b.fr(M::Attribute(attribute), &[fr])
            .en(M::Attribute(attribute), &[en]);
    }

    // Monster types, then spell and trap properties (Normal and Ritual are read in context).
    let t = |card_type| M::CardType(card_type);
    b.both(t(CardType::AQUA), &["aqua"]);
    b.fr(t(CardType::BEAST), &["bête"])
        .en(t(CardType::BEAST), &["beast"]);
    b.fr(
        t(CardType::BEAST_WARRIOR),
        &["bête-guerrier", "bête-guerrière"],
    )
    .en(t(CardType::BEAST_WARRIOR), &["beast-warrior"]);
    b.fr(t(CardType::CREATOR_GOD), &["dieu créateur"])
        .en(t(CardType::CREATOR_GOD), &["creator god"]);
    b.both(t(CardType::CYBERSE), &["cyberse"]);
    b.fr(t(CardType::DINOSAUR), &["dinosaure"])
        .en(t(CardType::DINOSAUR), &["dinosaur"]);
    b.fr(t(CardType::DIVINE_BEAST), &["bête divine"])
        .en(t(CardType::DIVINE_BEAST), &["divine-beast"]);
    b.both(t(CardType::DRAGON), &["dragon"]);
    b.fr(t(CardType::FAIRY), &["elfe"])
        .en(t(CardType::FAIRY), &["fairy"]);
    b.fr(t(CardType::FIEND), &["démon"])
        .en(t(CardType::FIEND), &["fiend"]);
    b.fr(t(CardType::FISH), &["poisson"])
        .en(t(CardType::FISH), &["fish"]);
    b.both(t(CardType::ILLUSION), &["illusion"]);
    b.fr(t(CardType::INSECT), &["insecte"])
        .en(t(CardType::INSECT), &["insect"]);
    b.both(t(CardType::MACHINE), &["machine"]);
    b.fr(t(CardType::PLANT), &["plante"])
        .en(t(CardType::PLANT), &["plant"]);
    b.fr(t(CardType::PSYCHIC), &["psychique"])
        .en(t(CardType::PSYCHIC), &["psychic"]);
    b.both(t(CardType::PYRO), &["pyro"]);
    b.both(t(CardType::REPTILE), &["reptile"]);
    b.fr(t(CardType::ROCK), &["rocher"])
        .en(t(CardType::ROCK), &["rock"]);
    b.fr(t(CardType::SEA_SERPENT), &["serpent de mer"])
        .en(t(CardType::SEA_SERPENT), &["sea serpent"]);
    b.fr(t(CardType::SPELLCASTER), &["magicien", "magicienne"])
        .en(t(CardType::SPELLCASTER), &["spellcaster"]);
    b.fr(t(CardType::THUNDER), &["tonnerre"])
        .en(t(CardType::THUNDER), &["thunder"]);
    b.fr(t(CardType::WARRIOR), &["guerrier", "guerrière"])
        .en(t(CardType::WARRIOR), &["warrior"]);
    b.fr(t(CardType::WINGED_BEAST), &["bête ailée"])
        .en(t(CardType::WINGED_BEAST), &["winged beast"]);
    b.both(t(CardType::WYRM), &["wyrm"]);
    b.both(t(CardType::ZOMBIE), &["zombie"]);
    b.fr(t(CardType::CONTINUOUS), &["continue", "continu"])
        .en(t(CardType::CONTINUOUS), &["continuous"]);
    b.fr(t(CardType::EQUIP), &["équipement"])
        .en(t(CardType::EQUIP), &["equip"]);
    b.fr(t(CardType::QUICK_PLAY), &["jeu-rapide", "rapide"])
        .en(t(CardType::QUICK_PLAY), &["quick-play", "quickplay"]);
    b.fr(t(CardType::FIELD), &["terrain"])
        .en(t(CardType::FIELD), &["field"]);
    b.fr(t(CardType::COUNTER), &["contre"])
        .en(t(CardType::COUNTER), &["counter"]);

    // Abilities.
    b.fr(M::Subtype(Subtype::TUNER), &["syntoniseur"])
        .en(M::Subtype(Subtype::TUNER), &["tuner"]);
    b.both(M::Subtype(Subtype::FLIP), &["flip"]);
    b.fr(M::Subtype(Subtype::GEMINI), &["gémeaux", "gémeau"])
        .en(M::Subtype(Subtype::GEMINI), &["gemini"]);
    b.fr(M::Subtype(Subtype::SPIRIT), &["esprit"])
        .en(M::Subtype(Subtype::SPIRIT), &["spirit"]);
    b.both(M::Subtype(Subtype::TOON), &["toon"]);
    b.both(M::Subtype(Subtype::UNION), &["union"]);

    // The TCG banlist.
    b.fr(M::Limit(0), &["interdit", "interdite", "banni", "bannie"])
        .en(M::Limit(0), &["forbidden", "banned"]);
    b.fr(M::Limit(1), &["limité", "limitée"])
        .en(M::Limit(1), &["limited"]);
    b.fr(M::Limit(2), &["semi-limité", "semi-limitée"])
        .en(M::Limit(2), &["semi-limited"]);
    b.fr(M::Limit(3), &["illimité", "illimitée"])
        .en(M::Limit(3), &["unlimited"]);

    // Possession.
    b.fr(M::Ownership(Ownership::Owned), &["possédé", "possédée"])
        .en(M::Ownership(Ownership::Owned), &["owned"]);
    b.fr(M::Ownership(Ownership::Missing), &["manquant", "manquante"])
        .en(M::Ownership(Ownership::Missing), &["missing"]);

    // Languages: names, adjectives, and codes in capitals.
    for (language, fr, en, code) in [
        (
            Language::FR,
            &["français", "française"][..],
            &["french"][..],
            "FR",
        ),
        (Language::EN, &["anglais", "anglaise"], &["english"], "EN"),
        (
            Language::DE,
            &["allemand", "allemande"],
            &["german", "deutsch"],
            "DE",
        ),
        (
            Language::IT,
            &["italien", "italienne"],
            &["italian", "italiano"],
            "IT",
        ),
        (
            Language::ES,
            &["espagnol", "espagnole"],
            &["spanish", "español"],
            "ES",
        ),
        (
            Language::PT,
            &["portugais", "portugaise"],
            &["portuguese", "português"],
            "PT",
        ),
    ] {
        b.fr(M::Language(language), fr)
            .en(M::Language(language), en)
            .code(M::Language(language), &[code]);
    }

    // Conditions.
    for (condition, fr, en, code) in [
        (Condition::MT, &["neuve", "neuf"][..], &["mint"][..], "MT"),
        (
            Condition::NM,
            &["quasi neuve", "quasi neuf", "comme neuve"],
            &["near mint"],
            "NM",
        ),
        (
            Condition::EX,
            &["excellente", "excellent"],
            &["excellent"],
            "EX",
        ),
        (Condition::GD, &["bonne", "bon état"], &["good"], "GD"),
        (
            Condition::LP,
            &["peu jouée", "peu joué", "légèrement jouée"],
            &["light played", "lightly played"],
            "LP",
        ),
        (Condition::PL, &["jouée", "joué"], &["played"], "PL"),
        (
            Condition::PO,
            &["mauvaise", "mauvais", "mauvais état"],
            &["poor"],
            "PO",
        ),
    ] {
        b.fr(M::Condition(condition), fr)
            .en(M::Condition(condition), en)
            .code(M::Condition(condition), &[code]);
    }

    // Rarities: their names are English in both interfaces; codes as the badges show them.
    let r = |rarity| M::Rarity(rarity);
    b.fr(r(CollectionRarity::COMMON), &["commune"])
        .en(r(CollectionRarity::COMMON), &["common"]);
    for (rarity, words, codes) in [
        (
            CollectionRarity::FOIL_RARE,
            &["foil rare", "starfoil", "starfoil rare"][..],
            &["SFR"][..],
        ),
        (CollectionRarity::RARE, &["rare"], &[]),
        (CollectionRarity::SUPER_RARE, &["super rare"], &["SR"]),
        (
            CollectionRarity::ULTRA_RARE,
            &["ultra rare", "ultra"],
            &["UR"],
        ),
        (
            CollectionRarity::OVERFRAME_ULTRA_RARE,
            &["overframe ultra rare", "overframe ultra"],
            &["OFUR"],
        ),
        (
            CollectionRarity::SECRET_RARE,
            &["secret rare", "secret"],
            &["ScR"],
        ),
        (
            CollectionRarity::ULTIMATE_RARE,
            &["ultimate rare", "ultimate"],
            &["UtR"],
        ),
        (
            CollectionRarity::GHOST_RARE,
            &["ghost rare", "ghost"],
            &["GR"],
        ),
        (
            CollectionRarity::STARLIGHT_RARE,
            &["starlight rare", "starlight"],
            &["StR"],
        ),
        (
            CollectionRarity::OVERFRAME_STARLIGHT_RARE,
            &["overframe starlight rare", "overframe starlight"],
            &["OFStR"],
        ),
        (
            CollectionRarity::COLLECTOR_RARE,
            &["collector's rare", "collector rare", "collector"],
            &["CR"],
        ),
        (
            CollectionRarity::QUARTER_CENTURY_SECRET_RARE,
            &[
                "quarter century secret rare",
                "quarter century rare",
                "quarter century",
            ],
            &["QCScR", "QCSR"],
        ),
        (
            CollectionRarity::PRISMATIC_SECRET_RARE,
            &["prismatic secret rare", "prismatic"],
            &["PScR"],
        ),
        (
            CollectionRarity::PLATINUM_RARE,
            &["platinum rare", "platinum"],
            &["PlR"],
        ),
        (
            CollectionRarity::PLATINUM_SECRET_RARE,
            &["platinum secret rare"],
            &["PlScR"],
        ),
        (
            CollectionRarity::GOLD_RARE,
            &["gold rare", "premium gold rare", "gold"],
            &["GUR"],
        ),
        (
            CollectionRarity::GOLD_SECRET_RARE,
            &["gold secret rare"],
            &["GScR"],
        ),
        (
            CollectionRarity::GOLD_GHOST_RARE,
            &["gold ghost rare", "ghost gold rare"],
            &["GGR"],
        ),
        (
            CollectionRarity::GRAND_MASTER_RARE,
            &["grand master rare"],
            &["GMR"],
        ),
    ] {
        b.both(r(rarity), words).code(r(rarity), codes);
    }
    b.fr(
        r(CollectionRarity::SECRET_RARE),
        &["secrète", "rare secrète", "secrète rare"],
    );
    b.fr(r(CollectionRarity::PLATINUM_RARE), &["platine"]);

    // Editions.
    b.fr(
        M::Edition(Edition::First),
        &[
            "1re",
            "1ère",
            "1re édition",
            "1ère édition",
            "première édition",
        ],
    )
    .en(
        M::Edition(Edition::First),
        &["1st", "1st edition", "first edition"],
    );
    b.fr(M::Edition(Edition::Unlimited), &["édition illimitée"])
        .en(M::Edition(Edition::Unlimited), &["unlimited edition"]);

    // Copies.
    b.fr(M::Copies(2), &["doublons", "en double"])
        .both(M::Copies(2), &["doubles"])
        .en(M::Copies(2), &["duplicates"]);
    b.fr(M::Copies(3), &["en triple"])
        .both(M::Copies(3), &["triples"])
        .en(M::Copies(3), &["playset"]);

    // Cues.
    for (cue, forms) in [
        (Cue::Frame, &["cadre", "frame"][..]),
        (Cue::Attribute, &["attribut", "attribute"]),
        (Cue::Type, &["type"]),
        (Cue::Subtype, &["capacité", "ability"]),
        (Cue::Limit, &["banlist"]),
        (Cue::Condition, &["état", "condition"]),
        (Cue::Language, &["langue", "language"]),
        (Cue::Rarity, &["rareté", "rarity"]),
        (Cue::Set, &["set", "extension"]),
        (Cue::Edition, &["édition", "edition"]),
    ] {
        b.both(M::Cue(cue), forms);
    }

    b.both(M::Negation, &["pas", "non", "sans", "not", "without"]);

    // Words that say nothing in a request, and measures without their number.
    b.both(
        M::Filler,
        &[
            "le",
            "la",
            "les",
            "un",
            "une",
            "des",
            "du",
            "de",
            "mes",
            "mon",
            "ma",
            "ses",
            "cartes",
            "carte",
            "et",
            "ou",
            "avec",
            "qui",
            "que",
            "en",
            "au",
            "aux",
            "dans",
            "pour",
            "tous",
            "toutes",
            "tout",
            "toute",
            "ai",
            "je",
            "the",
            "an",
            "of",
            "and",
            "with",
            "my",
            "all",
            "in",
            "cards",
            "card",
            "that",
            "which",
            "show",
            "me",
            "have",
            "niveau",
            "niv",
            "level",
            "lvl",
            "lv",
            "rang",
            "rank",
            "atk",
            "attaque",
            "attack",
            "def",
            "défense",
            "defense",
            "prix",
            "price",
            "quantité",
            "quantity",
            "qté",
            "qty",
            "exemplaire",
            "exemplaires",
            "copies",
            "cote",
            "marché",
            "market",
            "tendance",
            "trend",
        ],
    );
    b.0
}

/// The lexicon as data, for the simulated core (`app/src/api/fake/lexicon.generated.json`,
/// written by `cargo test -p ygo`): it reads requests with the same words as the core.
pub(super) fn export() -> serde_json::Value {
    let phrases = |list: &[Phrase]| -> Vec<serde_json::Value> {
        list.iter()
            .map(|p| serde_json::json!({ "words": p.words, "cmp": p.cmp }))
            .collect()
    };
    serde_json::json!({
        "entries": entries()
            .iter()
            .map(|e| serde_json::json!({ "words": e.words, "code": e.code, "meaning": e.meaning }))
            .collect::<Vec<_>>(),
        "measures": measures()
            .iter()
            .map(|m| serde_json::json!({ "words": m.words, "measure": m.measure, "postfixOnly": m.postfix_only }))
            .collect::<Vec<_>>(),
        "comparatives": phrases(comparatives()),
        "suffixes": phrases(suffixes()),
    })
}
