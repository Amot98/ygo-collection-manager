//! `recognize`: the spike behind "scan a card with a phone". Reads photos of cards with the OCR
//! built into Windows, finds the printed card code (`LOB-FR001`), and looks it up in the
//! Database. Nothing is written: it only measures how often a photo reads back to the right
//! printing.
//!
//! A photo is read in passes, stopping as soon as one is confirmed: as taken, then with its local
//! contrast raised (a code printed grey on a purple frame, behind a sleeve, is invisible to the
//! OCR otherwise), at full and half size. What every pass read is pooled: a code read twice, a
//! card name, or the passcode printed bottom left all count for a printing.
//!
//! A file named after its card (`LOB-FR001.jpg`, `LOB-FR001 (2).jpg`, `ROTD-EN045_holo.png`) is
//! checked against that code, and the summary counts the right answers.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Instant;

use regex::Regex;
use serde::Serialize;
use ygo_core::AppResult;
use ygo_core::storage::Db;
use ygo_core::text::fold;
use ygo_core::vocabulary::Language;

const EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "bmp", "tif", "tiff", "heic", "heif", "webp",
];

/// How a pass prepares the photo before the OCR reads it.
#[derive(Debug, Clone, Copy)]
pub struct Pass {
    /// Read at half size: the OCR finds some blurry text better smaller.
    pub half: bool,
    /// Local contrast: (radius in thousandths of the width, gain). None: the photo as taken.
    pub contrast: Option<(u32, i32)>,
}

const PASSES: &[Pass] = &[
    Pass {
        half: false,
        contrast: None,
    },
    Pass {
        half: false,
        contrast: Some((13, 4)),
    },
    Pass {
        half: true,
        contrast: Some((5, 4)),
    },
    Pass {
        half: true,
        contrast: Some((13, 4)),
    },
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    images: Vec<ImageReport>,
    summary: Summary,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Summary {
    images: usize,
    /// Photos the OCR could not open (unknown format, HEIC without its Windows extension…).
    unreadable: usize,
    /// Photos named after their card, and among them those whose code the Database has.
    with_expected: usize,
    expected_in_database: usize,
    /// The code read exactly: set, language and number.
    correct: usize,
    /// The card found (by its code, its name or its passcode), whatever its printing.
    card_correct: usize,
    /// The card found, and its printing among those offered to choose from.
    printing_offered: usize,
    /// The printing found too: read, or the one printing whose set code shows on the photo, or
    /// the card's only printing.
    printing_guessed: usize,
    first_edition: usize,
    average_ms: u128,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImageReport {
    path: String,
    ms: u128,
    /// Clockwise turn that gave the reading (0 unless the photo was sideways).
    rotation: u32,
    /// Passes run before a printing was confirmed (all of them when none was).
    passes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    expected: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    expected_passcode: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    correct: Option<bool>,
    /// The card, however it was found, and the printings to choose from.
    #[serde(skip_serializing_if = "Option::is_none")]
    card: Option<Card>,
    /// The codes read, best first.
    #[serde(skip_serializing_if = "Option::is_none")]
    best: Option<Printing>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    others: Vec<Printing>,
    first_edition: bool,
    /// Passcodes read on the photo that the Database knows.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    passcodes: Vec<u32>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    names: Vec<NameHit>,
    /// What each pass read, in order.
    lines: Vec<Vec<String>>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Printing {
    /// The code as the card prints it, OCR mistakes corrected: `LOB-FR001`.
    code: String,
    /// What the OCR read.
    read: String,
    /// Whether a letter/digit confusion had to be corrected to find it.
    corrected: bool,
    /// Passes whose reading gave this code.
    votes: usize,
    set: String,
    number: String,
    language: Option<Language>,
    passcode: u32,
    name: String,
    rarities: Vec<String>,
    name_seen: bool,
    passcode_seen: bool,
    /// Found from the passcode and the set code, the number being unreadable.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    via_passcode: bool,
}

impl Printing {
    fn confirmed(&self) -> bool {
        self.name_seen || self.passcode_seen
    }

    fn score(&self) -> usize {
        self.votes.min(3)
            + usize::from(!self.corrected)
            + usize::from(self.language.is_some()) * 2
            + usize::from(self.name_seen) * 4
            + usize::from(self.passcode_seen) * 6
    }
}

/// A card name read on the photo, in some language.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NameHit {
    passcode: u32,
    lang: String,
    name: String,
    /// Characters the OCR got wrong.
    distance: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Card {
    passcode: u32,
    name: String,
    /// What found it: `code`, `name` or `passcode`.
    by: &'static str,
    passcode_seen: bool,
    /// The languages whose name for the card was read.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    languages: Vec<String>,
    /// The card's printings, `SET-number`, to choose from.
    choices: Vec<Choice>,
    /// The printing, when the code was read, when one choice's set code shows on the photo, or
    /// when the card has only one printing.
    #[serde(skip_serializing_if = "Option::is_none")]
    guess: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Choice {
    code: String,
    set_name: String,
    rarities: Vec<String>,
    set_seen: bool,
}

/// A card code as read, cut into its parts: `LOB` `FR` `001`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Candidate {
    read: String,
    set: String,
    letters: String,
    number: String,
    corrected: bool,
}

pub fn run(db: &Db, args: &[String]) -> Result<AppResult<Report>, String> {
    let paths = expand(args)?;
    if paths.is_empty() {
        return Err("recognize: no image found".to_owned());
    }
    let engine = ocr::Engine::new()?;
    let mut images = Vec::new();
    for path in &paths {
        match image(db, &engine, path) {
            Ok(report) => images.push(report),
            Err(error) => return Ok(Err(error)),
        }
    }
    let summary = summarise(&images);
    Ok(Ok(Report { images, summary }))
}

fn expand(args: &[String]) -> Result<Vec<PathBuf>, String> {
    let mut paths = Vec::new();
    for arg in args {
        let path = PathBuf::from(arg);
        if path.is_dir() {
            let mut inside: Vec<PathBuf> = std::fs::read_dir(&path)
                .map_err(|e| format!("recognize: {arg}: {e}"))?
                .filter_map(|entry| entry.ok().map(|e| e.path()))
                .filter(|p| {
                    p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| EXTENSIONS.contains(&e.to_lowercase().as_str()))
                })
                .collect();
            inside.sort();
            paths.extend(inside);
        } else if path.is_file() {
            paths.push(path);
        } else {
            return Err(format!("recognize: {arg}: no such file or folder"));
        }
    }
    Ok(paths)
}

fn image(db: &Db, engine: &ocr::Engine, path: &Path) -> AppResult<ImageReport> {
    let started = Instant::now();
    let mut report = ImageReport {
        path: path.display().to_string(),
        ms: 0,
        rotation: 0,
        passes: 0,
        error: None,
        expected: expected(path),
        expected_passcode: None,
        correct: None,
        card: None,
        best: None,
        others: Vec::new(),
        first_edition: false,
        passcodes: Vec::new(),
        names: Vec::new(),
        lines: Vec::new(),
    };
    if let Some(expected) = &report.expected {
        report.expected_passcode = passcode_of(db, expected)?;
    }
    // Upright first; the other turns only when upright does not read as card text. Upside-down
    // text still comes out as lines of letters, so it is the words that tell.
    let mut upright: Option<(u32, Vec<String>, usize)> = None;
    for rotation in [0, 90, 270, 180] {
        let lines = match engine.read(path, rotation, PASSES[0]) {
            Ok(lines) => lines,
            Err(error) => {
                report.error = Some(error);
                break;
            }
        };
        let words = legibility(&lines);
        let readable = !candidates(&lines).is_empty() || words >= 8;
        if upright.as_ref().is_none_or(|(_, _, best)| words > *best) {
            upright = Some((rotation, lines, words));
        }
        if readable {
            break;
        }
    }
    let Some((rotation, first, _)) = upright else {
        report.ms = started.elapsed().as_millis();
        return Ok(report);
    };
    report.rotation = rotation;
    report.lines.push(first);
    loop {
        let evidence = weigh(db, &report.lines)?;
        report.passes = report.lines.len();
        report.passcodes = evidence.passcodes;
        let mut printings = evidence.printings.into_iter();
        report.best = printings.next();
        report.others = printings.collect();
        let done = report.best.as_ref().is_some_and(Printing::confirmed);
        if done || report.lines.len() == PASSES.len() {
            break;
        }
        match engine.read(path, rotation, PASSES[report.lines.len()]) {
            Ok(lines) => report.lines.push(lines),
            Err(error) => {
                report.error = Some(error);
                break;
            }
        }
    }
    let all: Vec<String> = report.lines.iter().flatten().cloned().collect();
    report.first_edition = first_edition(&all);
    report.names = names_read(db, &all)?;
    report.card = identify(db, &report, &all)?;
    if let Some(expected) = &report.expected {
        report.correct = Some(report.best.as_ref().is_some_and(|b| &b.code == expected));
    }
    report.ms = started.elapsed().as_millis();
    Ok(report)
}

/// `LOB-FR001` → `LOB-001`: the printing, whatever the card's language.
fn printing_key(code: &str) -> Option<String> {
    let (set, suffix) = code.split_once('-')?;
    Some(format!(
        "{set}-{}",
        suffix.trim_start_matches(|c: char| c.is_ascii_alphabetic())
    ))
}

fn summarise(images: &[ImageReport]) -> Summary {
    let mut summary = Summary {
        images: images.len(),
        ..Summary::default()
    };
    for image in images {
        summary.unreadable += usize::from(image.error.is_some());
        summary.with_expected += usize::from(image.expected.is_some());
        summary.expected_in_database += usize::from(image.expected_passcode.is_some());
        summary.correct += usize::from(image.correct == Some(true));
        summary.first_edition += usize::from(image.first_edition);
        let (Some(card), Some(expected)) = (&image.card, &image.expected) else {
            continue;
        };
        let key = printing_key(expected);
        summary.card_correct += usize::from(image.expected_passcode == Some(card.passcode));
        summary.printing_offered += usize::from(
            image.expected_passcode == Some(card.passcode)
                && card.choices.iter().any(|c| Some(&c.code) == key.as_ref()),
        );
        summary.printing_guessed += usize::from(
            image.expected_passcode == Some(card.passcode)
                && card.guess.is_some()
                && card.guess == key,
        );
    }
    if !images.is_empty() {
        summary.average_ms = images.iter().map(|i| i.ms).sum::<u128>() / images.len() as u128;
    }
    summary
}

const COMMON_WORDS: &[&str] = &[
    "le", "la", "les", "de", "des", "du", "un", "une", "et", "vous", "votre", "carte", "cette",
    "monstre", "monstres", "effet", "the", "of", "your", "card", "this", "monster", "monsters",
    "effect", "you", "can", "and", "atk", "def", "der", "die", "das", "und", "il", "di", "el",
];

/// How much of the lines reads as card text: the common words found.
fn legibility(lines: &[String]) -> usize {
    lines
        .iter()
        .map(|line| {
            fold(line)
                .split(|c: char| !c.is_alphanumeric())
                .filter(|w| COMMON_WORDS.contains(w))
                .count()
        })
        .sum()
}

// --- Reading the code ------------------------------------------------------------------------

static DASHES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s*[-‐‑‒–—―~_=]\s*").expect("regex"));
static CODE: LazyLock<Regex> = LazyLock::new(|| {
    // `LOB-FR001`, and `LOB-FR 001` when the OCR splits the letters from the number.
    Regex::new(r"(?:^|[^A-Z0-9])([A-Z0-9]{2,5})-([A-Z0-9]{0,2} ?[A-Z0-9]{2,4})(?:$|[^A-Z0-9])")
        .expect("regex")
});
// `RA05UEN037`, `RA05EN037`: the dash lost or read as a letter. Only with a language the cards
// print, so that any word followed by digits is not taken for a code.
static UNDASHED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?:^|[^A-Z0-9])([A-Z0-9]{3,4})[A-Z0-9]?(EN|FR|DE|IT|SP|PT)([0-9OIDSBZ]{3})(?:$|[^A-Z0-9])",
    )
    .expect("regex")
});
// `CTI 5-FR005`: the OCR cut the set code in two.
static SPLIT_SET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(^|[^A-Z0-9])([A-Z0-9]{1,3}) ([A-Z0-9]{1,3})-").expect("regex"));
static FILE_CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([A-Z0-9]{2,5})-([A-Z]{0,2})(\d{1,3})").expect("regex"));
// `262.37713`: a speck read as a mark between two digits.
static INNER_MARK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\d)[.,'](\d)").expect("regex"));
// The passcode printed bottom left: eight digits, a few of them possibly read as letters.
static PASSCODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|[^A-Z0-9])([0-9OILSB]{8})(?:$|[^A-Z0-9])").expect("regex"));

/// The code a photo is named after, if it is: `lob-fr001 (2).jpg` → `LOB-FR001`.
fn expected(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?.to_uppercase();
    let found = FILE_CODE.captures(&stem)?;
    Some(format!("{}-{}{}", &found[1], &found[2], &found[3]))
}

/// Every way the lines can be read as a card code, the literal reading of each first.
fn candidates(lines: &[String]) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    let mut readable = Vec::new();
    for line in lines {
        let line = DASHES.replace_all(&line.to_uppercase(), "-").into_owned();
        let joined = SPLIT_SET.replace_all(&line, "${1}${2}${3}-").into_owned();
        readable.push(line);
        if joined != *readable.last().expect("pushed") {
            readable.push(joined);
        }
    }
    for line in &readable {
        let mut readings = Vec::new();
        for found in CODE.captures_iter(line) {
            let set = &found[1];
            let suffix = found[2].replace(' ', "");
            let read = format!("{set}-{suffix}");
            for lang_len in [2, 1, 0] {
                if lang_len >= suffix.len() {
                    continue;
                }
                let (letters, number) = suffix.split_at(lang_len);
                readings.extend(readings_of(&read, set, letters, number, false));
            }
        }
        for found in UNDASHED.captures_iter(line) {
            readings.extend(readings_of(
                &found[0], &found[1], &found[2], &found[3], true,
            ));
        }
        readings.sort_by_key(|c| c.corrected);
        for candidate in readings {
            let known = out.iter().any(|c| {
                c.set == candidate.set
                    && c.letters == candidate.letters
                    && c.number == candidate.number
            });
            if !known {
                out.push(candidate);
            }
        }
    }
    out
}

/// The codes one reading can stand for: letters as letters, the number as digits, and every
/// spelling of the set code.
fn readings_of(
    read: &str,
    set: &str,
    letters_read: &str,
    number_read: &str,
    corrected: bool,
) -> Vec<Candidate> {
    let letters: String = letters_read.chars().map(as_letter).collect();
    let number: String = number_read.chars().map(as_digit).collect();
    if !letters.chars().all(|c| c.is_ascii_uppercase())
        || !number.chars().all(|c| c.is_ascii_digit())
        || number.len() > 3
    {
        return Vec::new();
    }
    let fixed = corrected || letters != letters_read || number != number_read;
    set_variants(set)
        .into_iter()
        .map(|(variant, swapped)| Candidate {
            read: read
                .trim_matches(|c: char| !c.is_ascii_alphanumeric())
                .to_owned(),
            set: variant,
            letters: letters.clone(),
            number: number.clone(),
            corrected: fixed || swapped,
        })
        .collect()
}

/// The set code as read, then with each letter/digit the OCR confuses swapped: set codes mix
/// both (`RA01`, `OP23`), so neither reading can be assumed.
fn set_variants(set: &str) -> Vec<(String, bool)> {
    let mut variants = vec![(String::new(), false)];
    for c in set.chars() {
        let mut next = Vec::new();
        for (prefix, swapped) in &variants {
            next.push((format!("{prefix}{c}"), *swapped));
            if let Some(other) = confusable(c) {
                next.push((format!("{prefix}{other}"), true));
            }
        }
        variants = next;
    }
    variants
}

fn confusable(c: char) -> Option<char> {
    Some(match c {
        'O' => '0',
        '0' => 'O',
        'I' => '1',
        '1' => 'I',
        'S' => '5',
        '5' => 'S',
        'B' => '8',
        '8' => 'B',
        'Z' => '2',
        '2' => 'Z',
        'G' => '6',
        '6' => 'G',
        _ => return None,
    })
}

fn as_digit(c: char) -> char {
    match c {
        'O' | 'D' | 'Q' => '0',
        'I' | 'L' | 'T' => '1',
        'Z' => '2',
        'S' => '5',
        'G' => '6',
        'B' => '8',
        other => other,
    }
}

fn as_letter(c: char) -> char {
    match c {
        '0' => 'O',
        '1' => 'I',
        '5' => 'S',
        '6' => 'G',
        '8' => 'B',
        '2' => 'Z',
        other => other,
    }
}

/// The language a card code's letters give: current codes (`FR`), and the one-letter codes of
/// the first European prints (`F`).
fn language(letters: &str) -> Option<Language> {
    Some(match letters {
        "EN" | "E" => Language::EN,
        "FR" | "F" => Language::FR,
        "DE" | "G" => Language::DE,
        "IT" | "I" => Language::IT,
        "SP" | "S" => Language::ES,
        "PT" | "P" => Language::PT,
        _ => return None,
    })
}

/// Eight-digit numbers read on the lines, letters the OCR confuses with digits corrected.
fn passcodes_read(lines: &[String]) -> Vec<u32> {
    let mut out = Vec::new();
    for line in lines {
        let line = INNER_MARK
            .replace_all(&line.to_uppercase(), "$1$2")
            .into_owned();
        for found in PASSCODE.captures_iter(&line) {
            let digits: String = found[1].chars().map(as_digit).collect();
            let real = found[1].chars().filter(char::is_ascii_digit).count();
            if let (true, Ok(passcode)) = (real >= 6, digits.parse::<u32>())
                && !out.contains(&passcode)
            {
                out.push(passcode);
            }
        }
    }
    out
}

static FIRST_EDITION: LazyLock<Regex> = LazyLock::new(|| {
    // 1st Edition, 1re/1ère Édition, 1. Auflage, 1a Edizione, 1a Edición, 1.ª Edição.
    Regex::new(r"[1il]\s*(st|re|ere|\.|a|\.a|ª|\.ª)?\s*(edition|auflage|edizione|edicion|edicao)")
        .expect("regex")
});

fn first_edition(lines: &[String]) -> bool {
    lines.iter().any(|line| FIRST_EDITION.is_match(&fold(line)))
}

// --- Looking it up ---------------------------------------------------------------------------

struct Evidence {
    printings: Vec<Printing>,
    passcodes: Vec<u32>,
}

/// The printings what the passes read can name, best first: read in several passes, without
/// correction, with a known language, and above all confirmed by the card's name or passcode.
fn weigh(db: &Db, passes: &[Vec<String>]) -> AppResult<Evidence> {
    // Each code, with the number of passes that read it.
    let mut read: Vec<(Candidate, usize)> = Vec::new();
    for lines in passes {
        for candidate in candidates(lines) {
            let same = |c: &Candidate| {
                c.set == candidate.set
                    && c.letters == candidate.letters
                    && c.number == candidate.number
            };
            match read.iter_mut().find(|(c, _)| same(c)) {
                Some((known, votes)) => {
                    *votes += 1;
                    known.corrected &= candidate.corrected;
                }
                None => read.push((candidate, 1)),
            }
        }
    }
    let all: Vec<String> = passes.iter().flatten().cloned().collect();
    let folded: Vec<String> = all.iter().map(|l| fold(l)).collect();
    let numbers = passcodes_read(&all);
    db.read(|conn| {
        let mut known = conn.prepare("select 1 from cards where passcode = ?1")?;
        let mut passcodes = Vec::new();
        for passcode in numbers {
            if known.exists([passcode])? {
                passcodes.push(passcode);
            }
        }
        let mut by_code = conn.prepare(
            "select s.passcode, s.number, c.name, group_concat(distinct s.rarity)
               from set_cards s join cards c on c.passcode = s.passcode
              where s.set_code = ?1 and s.number = ?2
              group by s.passcode, s.number, c.name",
        )?;
        let mut by_passcode = conn.prepare(
            "select s.passcode, s.number, c.name, group_concat(distinct s.rarity)
               from set_cards s join cards c on c.passcode = s.passcode
              where s.set_code = ?1 and s.passcode = ?2
              group by s.passcode, s.number, c.name",
        )?;
        let mut names = conn.prepare(
            "select name_sort from cards where passcode = ?1
             union select name_sort from card_translations where passcode = ?1",
        )?;
        let mut printings: BTreeMap<(String, u32), Printing> = BTreeMap::new();
        for (candidate, votes) in &read {
            let mut rows: Vec<(u32, String, String, String, bool)> = by_code
                .query_map((&candidate.set, &candidate.number), |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, false))
                })?
                .collect::<Result<_, _>>()?;
            // The set code read, and a passcode read: the printing even if the number is not.
            for passcode in &passcodes {
                let found: Vec<(u32, String, String, String, bool)> = by_passcode
                    .query_map((&candidate.set, passcode), |r| {
                        Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, true))
                    })?
                    .collect::<Result<_, _>>()?;
                rows.extend(found);
            }
            for (passcode, number, name, rarities, via_passcode) in rows {
                let code = format!("{}-{}{}", candidate.set, candidate.letters, number);
                if let Some(seen) = printings.get_mut(&(code.clone(), passcode)) {
                    seen.votes = seen.votes.max(*votes);
                    seen.corrected &= candidate.corrected;
                    continue;
                }
                let spellings: Vec<String> = names
                    .query_map([passcode], |r| r.get(0))?
                    .collect::<Result<_, _>>()?;
                let printing = Printing {
                    code: code.clone(),
                    read: candidate.read.clone(),
                    corrected: candidate.corrected || via_passcode && number != candidate.number,
                    votes: *votes,
                    set: candidate.set.clone(),
                    number,
                    language: language(&candidate.letters),
                    passcode,
                    name,
                    rarities: rarities.split(',').map(str::to_owned).collect(),
                    name_seen: spellings.iter().any(|n| name_seen(n, &folded)),
                    passcode_seen: passcode_in(&all, passcode),
                    via_passcode,
                };
                printings.insert((code, passcode), printing);
            }
        }
        let mut printings: Vec<Printing> = printings.into_values().collect();
        printings.sort_by_key(|p| std::cmp::Reverse(p.score()));
        Ok(Evidence {
            printings,
            passcodes,
        })
    })
}

/// Whether a line of the photo reads as this name, allowing a few OCR mistakes.
fn name_seen(name: &str, lines: &[String]) -> bool {
    lines.iter().any(|line| {
        line.contains(name) || {
            let longest = name.chars().count().max(line.chars().count());
            longest > 0 && distance(name, line) * 5 <= longest
        }
    })
}

fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut previous = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let current = row[j + 1];
            row[j + 1] = (previous + usize::from(ca != *cb))
                .min(row[j] + 1)
                .min(row[j + 1] + 1);
            previous = current;
        }
    }
    row[b.len()]
}

static QUOTED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"["“”«»]\s*([^"“”«»]{4,})"#).expect("regex"));

/// The texts that may be a card name: lines short enough to be a title, and what the effect
/// text quotes (`chaque effet de "Le Grand Bandit Galant"`), the card's own name often among it,
/// readable even when the title, printed in foil, is not.
fn titles(lines: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in lines {
        if line.split_whitespace().count() <= 8 {
            out.push(line.clone());
        }
        for found in QUOTED.captures_iter(line) {
            out.push(found[1].to_owned());
        }
    }
    out
}

/// Card names read on the photo, in any language, allowing a few OCR mistakes: the lines short
/// enough to be a title are searched in the names index, and each name found is kept if it is
/// close to the line. Closest first, one hit per card and language.
fn names_read(db: &Db, lines: &[String]) -> AppResult<Vec<NameHit>> {
    let words_of = |text: &str| -> Vec<String> {
        fold(text)
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(str::to_owned)
            .collect()
    };
    db.read(|conn| {
        let mut index = conn.prepare(
            "select passcode, lang, name from cards_fts where cards_fts match ?1
              order by rank limit 300",
        )?;
        let mut hits: Vec<NameHit> = Vec::new();
        for text in titles(lines) {
            let words = words_of(&text);
            if words.is_empty() || words.len() > 8 {
                continue;
            }
            let terms: Vec<String> = words
                .iter()
                .filter(|w| w.chars().count() >= 3)
                .map(|w| format!("\"{w}\""))
                .collect();
            if terms.is_empty() {
                continue;
            }
            let text = words.join(" ");
            let rows: Vec<(u32, String, String)> = index
                .query_map([terms.join(" OR ")], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })?
                .collect::<Result<_, _>>()?;
            for (passcode, lang, name) in rows {
                let target = words_of(&name).join(" ");
                let longest = target.chars().count().max(text.chars().count());
                // A whole name inside a longer line; not a one-word name, found in any text.
                let whole = target.chars().count() >= 10 && target.contains(' ');
                let distance = if whole && text.contains(&target) {
                    0
                } else {
                    distance(&target, &text)
                };
                if distance * 4 > longest {
                    continue;
                }
                match hits
                    .iter_mut()
                    .find(|h| h.passcode == passcode && h.lang == lang)
                {
                    Some(hit) => hit.distance = hit.distance.min(distance),
                    None => hits.push(NameHit {
                        passcode,
                        lang,
                        name,
                        distance,
                    }),
                }
            }
        }
        hits.sort_by_key(|h| h.distance);
        Ok(hits)
    })
}

/// The passcode of a printing named by its code, if the Database has it.
fn passcode_of(db: &Db, code: &str) -> AppResult<Option<u32>> {
    let Some((set, number)) = printing_key(code)
        .and_then(|k| k.split_once('-').map(|(s, n)| (s.to_owned(), n.to_owned())))
    else {
        return Ok(None);
    };
    db.read(|conn| {
        let mut statement =
            conn.prepare("select passcode from set_cards where set_code = ?1 and number = ?2")?;
        let mut rows = statement.query_map((&set, &number), |r| r.get(0))?;
        Ok(rows.next().transpose()?)
    })
}

/// Whether the passcode shows on the photo. Its last seven digits are enough: the first is often
/// lost against the frame or merged with a mark (`9+4203749`).
fn passcode_in(lines: &[String], passcode: u32) -> bool {
    let tail = format!("{passcode:08}")[1..].to_owned();
    lines.iter().any(|line| {
        let digits: String = line
            .to_uppercase()
            .chars()
            .filter(|c| !matches!(c, '.' | ',' | '\''))
            .map(as_digit)
            .collect();
        digits.contains(&tail)
    })
}

/// Whether a set code shows on the photo, maybe with one character wrong (`DUAI` for `DUAD`).
fn set_seen(set: &str, lines: &[String]) -> bool {
    lines.iter().any(|line| {
        line.to_uppercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|t| (3..=5).contains(&t.len()))
            .any(|token| {
                set_variants(token).iter().any(|(v, _)| v == set)
                    || set.len() >= 4 && token.len() == set.len() && distance(set, token) <= 1
            })
    })
}

/// The card on the photo: from a confirmed code, else from its name, else from its passcode,
/// else from a code nothing confirms; with its printings to choose from.
fn identify(db: &Db, report: &ImageReport, lines: &[String]) -> AppResult<Option<Card>> {
    let confirmed = report.best.as_ref().filter(|b| b.confirmed());
    let (passcode, by) = if let Some(best) = confirmed {
        (best.passcode, "code")
    } else if let Some(hit) = report
        .names
        .iter()
        .find(|h| report.passcodes.contains(&h.passcode) || passcode_in(lines, h.passcode))
        .or(report.names.first())
    {
        (hit.passcode, "name")
    } else if let Some(passcode) = report.passcodes.first() {
        (*passcode, "passcode")
    } else if let Some(best) = &report.best {
        (best.passcode, "code")
    } else {
        return Ok(None);
    };
    let mut languages: Vec<String> = Vec::new();
    for hit in report.names.iter().filter(|h| h.passcode == passcode) {
        if !languages.contains(&hit.lang) {
            languages.push(hit.lang.clone());
        }
    }
    let (name, choices) = db.read(|conn| {
        let name: String = conn.query_row(
            "select name from cards where passcode = ?1",
            [passcode],
            |r| r.get(0),
        )?;
        let mut statement = conn.prepare(
            "select s.set_code, s.number, t.name, group_concat(distinct s.rarity)
               from set_cards s join sets t on t.code = s.set_code
              where s.passcode = ?1
              group by s.set_code, s.number, t.name
              order by t.release_date desc",
        )?;
        let choices: Vec<Choice> = statement
            .query_map([passcode], |r| {
                let set: String = r.get(0)?;
                let number: String = r.get(1)?;
                let rarities: String = r.get(3)?;
                Ok(Choice {
                    set_seen: set_seen(&set, lines),
                    code: format!("{set}-{number}"),
                    set_name: r.get(2)?,
                    rarities: rarities.split(',').map(str::to_owned).collect(),
                })
            })?
            .collect::<Result<_, _>>()?;
        Ok((name, choices))
    })?;
    let read = report
        .best
        .as_ref()
        .filter(|b| b.passcode == passcode)
        .and_then(|b| printing_key(&b.code));
    let seen: Vec<&Choice> = choices.iter().filter(|c| c.set_seen).collect();
    let guess = read.or_else(|| match (seen.as_slice(), choices.as_slice()) {
        ([one], _) => Some(one.code.clone()),
        ([], [one]) => Some(one.code.clone()),
        _ => None,
    });
    Ok(Some(Card {
        passcode,
        name,
        by,
        passcode_seen: passcode_in(lines, passcode),
        languages,
        choices,
        guess,
    }))
}

// --- Image preparation -----------------------------------------------------------------------

/// Raises local contrast on a grey image: each pixel's distance to the mean of its
/// neighbourhood, multiplied by `gain`, around mid-grey. Faint print on a coloured frame comes
/// out black on grey, whatever the lighting across the photo.
pub fn local_contrast(
    grey: &[u8],
    width: usize,
    height: usize,
    radius: usize,
    gain: i32,
) -> Vec<u8> {
    let mean = box_blur(grey, width, height, radius.max(1));
    grey.iter()
        .zip(&mean)
        .map(|(&g, &m)| (128 + (i32::from(g) - i32::from(m)) * gain).clamp(0, 255) as u8)
        .collect()
}

/// Mean over a (2r+1)² square, edges clamped: two running sums, one per direction.
fn box_blur(image: &[u8], width: usize, height: usize, radius: usize) -> Vec<u8> {
    let span = |i: usize, len: usize| (i.saturating_sub(radius), (i + radius).min(len - 1));
    let mut rows = vec![0u32; image.len()];
    for y in 0..height {
        let line = &image[y * width..(y + 1) * width];
        let mut prefix = vec![0u32; width + 1];
        for x in 0..width {
            prefix[x + 1] = prefix[x] + u32::from(line[x]);
        }
        for x in 0..width {
            let (a, b) = span(x, width);
            rows[y * width + x] = (prefix[b + 1] - prefix[a]) * 256 / (b + 1 - a) as u32;
        }
    }
    let mut out = vec![0u8; image.len()];
    let mut prefix = vec![0u64; height + 1];
    for x in 0..width {
        for y in 0..height {
            prefix[y + 1] = prefix[y] + u64::from(rows[y * width + x]);
        }
        for y in 0..height {
            let (a, b) = span(y, height);
            out[y * width + x] = ((prefix[b + 1] - prefix[a]) / (b + 1 - a) as u64 / 256) as u8;
        }
    }
    out
}

// --- The OCR ---------------------------------------------------------------------------------

#[cfg(windows)]
mod ocr {
    use std::path::Path;

    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapRotation, BitmapTransform,
        ColorManagementMode, ExifOrientationMode, SoftwareBitmap,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{Buffer, DataReader, DataWriter};
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::core::HSTRING;

    use super::Pass;

    pub struct Engine(OcrEngine);

    fn w<T>(result: windows::core::Result<T>) -> Result<T, String> {
        result.map_err(|e| e.message().to_string())
    }

    impl Engine {
        /// English recognition: card codes are Latin letters and digits whatever the card's
        /// language, and the French recogniser, when it is the only one, reads them as well.
        pub fn new() -> Result<Self, String> {
            let english = w(Language::CreateLanguage(&HSTRING::from("en-US")))?;
            OcrEngine::TryCreateFromLanguage(&english)
                .or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())
                .map(Engine)
                .map_err(|_| "recognize: Windows has no OCR language installed".to_owned())
        }

        pub fn read(&self, path: &Path, rotation: u32, pass: Pass) -> Result<Vec<String>, String> {
            let mut bitmap = decode(path, rotation, pass.half)?;
            if let Some((per_mille, gain)) = pass.contrast {
                bitmap = contrast(&bitmap, per_mille, gain)?;
            }
            let result = w(w(self.0.RecognizeAsync(&bitmap))?.join())?;
            let mut lines = Vec::new();
            for line in w(result.Lines())? {
                lines.push(w(line.Text())?.to_string());
            }
            Ok(lines)
        }
    }

    fn decode(path: &Path, rotation: u32, half: bool) -> Result<SoftwareBitmap, String> {
        let path = std::path::absolute(path).map_err(|e| e.to_string())?;
        let file = w(w(StorageFile::GetFileFromPathAsync(&HSTRING::from(
            path.as_os_str(),
        )))?
        .join())?;
        let stream = w(w(file.OpenAsync(FileAccessMode::Read))?.join())?;
        let decoder = w(w(BitmapDecoder::CreateAsync(&stream))?.join())?;
        let transform = w(BitmapTransform::new())?;
        let (width, height) = (w(decoder.PixelWidth())?, w(decoder.PixelHeight())?);
        let max = f64::from(w(OcrEngine::MaxImageDimension())?);
        let longest = f64::from(width.max(height));
        let scale = (max / longest).min(1.0) * if half { 0.5 } else { 1.0 };
        if scale < 1.0 {
            w(transform.SetScaledWidth((f64::from(width) * scale) as u32))?;
            w(transform.SetScaledHeight((f64::from(height) * scale) as u32))?;
        }
        w(transform.SetRotation(match rotation {
            90 => BitmapRotation::Clockwise90Degrees,
            180 => BitmapRotation::Clockwise180Degrees,
            270 => BitmapRotation::Clockwise270Degrees,
            _ => BitmapRotation::None,
        }))?;
        w(w(decoder.GetSoftwareBitmapTransformedAsync(
            BitmapPixelFormat::Bgra8,
            BitmapAlphaMode::Premultiplied,
            &transform,
            ExifOrientationMode::RespectExifOrientation,
            ColorManagementMode::DoNotColorManage,
        ))?
        .join())
    }

    /// The bitmap in grey with its local contrast raised (`super::local_contrast`).
    fn contrast(
        bitmap: &SoftwareBitmap,
        per_mille: u32,
        gain: i32,
    ) -> Result<SoftwareBitmap, String> {
        let width = w(bitmap.PixelWidth())? as usize;
        let height = w(bitmap.PixelHeight())? as usize;
        let size = (width * height * 4) as u32;
        let buffer = w(Buffer::Create(size))?;
        w(bitmap.CopyToBuffer(&buffer))?;
        let reader = w(DataReader::FromBuffer(&buffer))?;
        let mut bgra = vec![0u8; size as usize];
        w(reader.ReadBytes(&mut bgra))?;
        let grey: Vec<u8> = bgra
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| {
                ((u32::from(p[0]) * 29 + u32::from(p[1]) * 150 + u32::from(p[2]) * 77) >> 8) as u8
            })
            .collect();
        let radius = width * per_mille as usize / 1000;
        let out = super::local_contrast(&grey, width, height, radius, gain);
        let pixels: Vec<u8> = out.iter().flat_map(|&g| [g, g, g, 255]).collect();
        let writer = w(DataWriter::new())?;
        w(writer.WriteBytes(&pixels))?;
        let buffer = w(writer.DetachBuffer())?;
        w(SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &buffer,
            BitmapPixelFormat::Bgra8,
            width as i32,
            height as i32,
            BitmapAlphaMode::Premultiplied,
        ))
    }
}

#[cfg(not(windows))]
mod ocr {
    use std::path::Path;

    use super::Pass;

    pub struct Engine;

    impl Engine {
        pub fn new() -> Result<Self, String> {
            Err("recognize: the OCR is Windows' own; this system has none".to_owned())
        }

        pub fn read(&self, _: &Path, _: u32, _: Pass) -> Result<Vec<String>, String> {
            unreachable!()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(line: &str) -> Vec<String> {
        candidates(&[line.to_owned()])
            .into_iter()
            .map(|c| format!("{}-{}{}", c.set, c.letters, c.number))
            .collect()
    }

    #[test]
    fn reads_a_code_first_as_printed() {
        assert_eq!(codes("LOB-FR001")[0], "LOB-FR001");
        assert_eq!(codes("lob – fr 001")[0], "LOB-FR001");
        assert_eq!(codes("ATK 2500 LOB-E001 DEF")[0], "LOB-E001");
        assert!(codes("CTI 5-FR005").contains(&"CT15-FR005".to_owned()));
    }

    #[test]
    fn reads_a_code_whose_dash_was_lost() {
        assert!(codes("RA05UEN037").contains(&"RA05-EN037".to_owned()));
        assert!(codes("RA05EN037").contains(&"RA05-EN037".to_owned()));
        assert!(codes("Studio 2020").is_empty());
    }

    #[test]
    fn corrects_the_usual_confusions() {
        // The number takes digits, the letters take letters.
        assert!(codes("LOB-FROOI").contains(&"LOB-FR001".to_owned()));
        assert!(codes("LOB-F8001").contains(&"LOB-FB001".to_owned()));
        // The set code may be either: both readings are offered.
        let read = codes("RAOI-FR054");
        assert!(read.contains(&"RA01-FR054".to_owned()));
        assert!(read.contains(&"RAOI-FR054".to_owned()));
    }

    #[test]
    fn ignores_what_is_not_a_code() {
        assert!(codes("ATK/2500 DEF/2100").is_empty());
        assert!(codes("Dragon Blanc aux Yeux Bleus").is_empty());
    }

    #[test]
    fn reads_a_passcode() {
        let lines = [
            "21858819 lère Édition ©2020 Studio".to_owned(),
            "38811S86 1st".to_owned(),
        ];
        assert_eq!(passcodes_read(&lines), vec![21858819, 38811586]);
        assert!(passcodes_read(&["ATK/3000 DEF/2500".to_owned()]).is_empty());
    }

    #[test]
    fn takes_quoted_names_as_titles() {
        let lines = [
            "PETITE CHEVALERESSE".to_owned(),
            "chacun des effets suivants de \"Le Grand Bandit Gala".to_owned(),
            "Vous ne pouvez utiliser chaque effet de \"S:P Petite Chevaleresse\" qu'une fois par tour, et uniquement une fois".to_owned(),
        ];
        let titles = titles(&lines);
        assert!(titles.contains(&"PETITE CHEVALERESSE".to_owned()));
        assert!(titles.contains(&"Le Grand Bandit Gala".to_owned()));
        assert!(titles.contains(&"S:P Petite Chevaleresse".to_owned()));
        assert_eq!(titles.len(), 4, "{titles:?}");
    }

    #[test]
    fn names_the_language() {
        assert_eq!(language("FR"), Some(Language::FR));
        assert_eq!(language("SP"), Some(Language::ES));
        assert_eq!(language("G"), Some(Language::DE));
        assert_eq!(language("AE"), None);
    }

    #[test]
    fn spots_a_first_edition() {
        assert!(first_edition(&["1st Edition".to_owned()]));
        assert!(first_edition(&["1re Édition".to_owned()]));
        assert!(first_edition(&["1. Auflage".to_owned()]));
        assert!(!first_edition(&["Édition limitée".to_owned()]));
    }

    #[test]
    fn takes_the_expected_code_from_the_file_name() {
        assert_eq!(
            expected(Path::new("photos/lob-fr001 (2).jpg")).as_deref(),
            Some("LOB-FR001")
        );
        assert_eq!(
            expected(Path::new("RA01-EN054_holo.png")).as_deref(),
            Some("RA01-EN054")
        );
        assert_eq!(expected(Path::new("IMG_2041.jpg")), None);
    }

    #[test]
    fn sees_a_name_through_small_mistakes() {
        assert!(name_seen(
            "dragon blanc aux yeux bleus",
            &["dragon bianc aux yeux bleus".to_owned()]
        ));
        assert!(!name_seen(
            "dragon blanc aux yeux bleus",
            &["magicien sombre".to_owned()]
        ));
    }

    #[test]
    fn raises_faint_print_to_black_on_grey() {
        // A frame at 140 with a stroke at 110: 30 levels apart, far apart after.
        let (width, height) = (21, 5);
        let mut grey = vec![140u8; width * height];
        for y in 0..height {
            grey[y * width + 10] = 110;
        }
        let out = local_contrast(&grey, width, height, 5, 4);
        assert!(out[2 * width + 10] < 30, "stroke {}", out[2 * width + 10]);
        assert!(
            (120..=150).contains(&out[2 * width]),
            "frame {}",
            out[2 * width]
        );
    }
}
