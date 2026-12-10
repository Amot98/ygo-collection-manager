//! Recognising a card on a photo, for « Ajouter depuis une photo ».
//!
//! The photo's text is read by the system's OCR ([`ocr`]), in passes that stop as soon as one is
//! confirmed: as taken, then with its local contrast raised ([`contrast`]) at full and half
//! size. What every pass read is pooled and weighed against the Database:
//!
//! - the **card code** (`LOB-FR001`) names the printing and the language; it counts as confirmed
//!   when the card's name or passcode is also on the photo;
//! - else the **name**, in any language, read from the title or quoted in the effect text, or the
//!   **passcode** printed bottom left, names the card; its printing is the one whose set code
//!   shows on the photo, or its only one;
//! - the language is the code's, else the one the card's text is written in.
//!
//! Nothing is written: the result fills the card form, which the user confirms.

pub mod contrast;
pub mod ocr;
mod reading;
#[cfg(test)]
mod tests;

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::error::AppResult;
use crate::settings::CardLanguage;
use crate::storage::Db;
use crate::text::fold;
use crate::vocabulary::Language;
use ocr::{PASSES, PhotoReader};
use reading::Candidate;

/// The most cards a recognition offers: the likeliest, and a couple of others to switch to.
const MAX_CARDS: usize = 3;

/// What a photo shows, as far as its text tells.
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PhotoRecognition {
    /// The cards the photo may show, the likeliest first; empty when none was recognised.
    pub cards: Vec<PhotoCard>,
    /// « 1st Edition » (or its translation) was read on the photo.
    pub first_edition: bool,
    /// What the passes read, for `ygo-cli` and the log; not sent to the window.
    #[serde(skip)]
    pub diagnostics: Diagnostics,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PhotoCard {
    pub passcode: u32,
    /// In the language asked for, English when the card has no translation in it.
    pub name: String,
    pub found_by: PhotoClue,
    /// The language the card is printed in: its code's, else its text's.
    pub language: Option<Language>,
    /// The printing's set code and collector number, when the photo tells which.
    pub set: Option<String>,
    pub number: Option<String>,
}

/// What named the card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[allow(clippy::upper_case_acronyms)]
pub enum PhotoClue {
    /// Its card code, confirmed by its name or passcode on the photo.
    CODE,
    /// Its name, in some language.
    NAME,
    /// Its passcode.
    PASSCODE,
}

#[derive(Debug, Clone, Default)]
pub struct Diagnostics {
    /// Clockwise turn that gave the reading.
    pub rotation: u32,
    /// What each pass read, in order.
    pub lines: Vec<Vec<String>>,
    /// The best card code read and found in the Database (`LOB-FR001`), confirmed or not.
    pub code: Option<String>,
}

/// Recognises the card on the photo at `path` with this system's OCR. **Blocking** (a second or
/// a few): call it off the window's thread.
pub fn recognize_photo(db: &Db, path: &Path, lang: CardLanguage) -> AppResult<PhotoRecognition> {
    let reader = ocr::system_reader()?;
    recognize(db, reader.as_ref(), path, lang)
}

/// [`recognize_photo`] with a given reader.
pub fn recognize(
    db: &Db,
    reader: &dyn PhotoReader,
    path: &Path,
    lang: CardLanguage,
) -> AppResult<PhotoRecognition> {
    // Upright first; the other turns only when upright does not read as card text.
    let mut upright: Option<(u32, Vec<String>, usize)> = None;
    for rotation in [0, 90, 270, 180] {
        let lines = reader.read(path, rotation, PASSES[0])?;
        let legible = reading::legibility(&lines);
        let readable = !reading::candidates(&lines).is_empty() || legible >= 8;
        if upright.as_ref().is_none_or(|(_, _, best)| legible > *best) {
            upright = Some((rotation, lines, legible));
        }
        if readable {
            break;
        }
    }
    let (rotation, first, _) = upright.expect("four turns were read");
    let mut passes = vec![first];
    let mut evidence = weigh(db, &passes)?;
    while !evidence.printings.first().is_some_and(Printing::confirmed)
        && passes.len() < PASSES.len()
    {
        passes.push(reader.read(path, rotation, PASSES[passes.len()])?);
        evidence = weigh(db, &passes)?;
    }
    let all: Vec<String> = passes.iter().flatten().cloned().collect();
    let names = names_read(db, &all)?;
    let cards = identify(db, &evidence, &names, &all, lang)?;
    tracing::info!(
        rotation,
        passes = passes.len(),
        cards = cards.len(),
        found_by = ?cards.first().map(|c| c.found_by),
        "photo recognised"
    );
    Ok(PhotoRecognition {
        cards,
        first_edition: reading::first_edition(&all),
        diagnostics: Diagnostics {
            rotation,
            code: evidence.printings.first().map(|p| p.code.clone()),
            lines: passes,
        },
    })
}

/// A printing a card code read names.
#[derive(Debug, Clone)]
struct Printing {
    /// `LOB-FR001`.
    code: String,
    corrected: bool,
    /// Passes whose reading gave this code.
    votes: usize,
    set: String,
    number: String,
    language: Option<Language>,
    passcode: u32,
    name_seen: bool,
    passcode_seen: bool,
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

struct Evidence {
    /// Best first.
    printings: Vec<Printing>,
    /// Passcodes read that the Database knows.
    passcodes: Vec<u32>,
}

/// The printings what the passes read can name, best first: read in several passes, without
/// correction, with a known language, and above all confirmed by the card's name or passcode.
fn weigh(db: &Db, passes: &[Vec<String>]) -> AppResult<Evidence> {
    let mut read: Vec<(Candidate, usize)> = Vec::new();
    for lines in passes {
        for candidate in reading::candidates(lines) {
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
    let numbers = reading::passcodes_read(&all);
    db.read(|conn| {
        let mut known = conn.prepare_cached("select 1 from cards where passcode = ?1")?;
        let mut passcodes = Vec::new();
        for passcode in numbers {
            if known.exists([passcode])? {
                passcodes.push(passcode);
            }
        }
        let mut by_code = conn.prepare_cached(
            "select distinct passcode from set_cards where set_code = ?1 and number = ?2",
        )?;
        let mut names = conn.prepare_cached(
            "select name_sort from cards where passcode = ?1
             union select name_sort from card_translations where passcode = ?1",
        )?;
        let mut printings: BTreeMap<(String, u32), Printing> = BTreeMap::new();
        for (candidate, votes) in &read {
            let found: Vec<u32> = by_code
                .query_map((&candidate.set, &candidate.number), |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            for passcode in found {
                let code = format!(
                    "{}-{}{}",
                    candidate.set, candidate.letters, candidate.number
                );
                if let Some(seen) = printings.get_mut(&(code.clone(), passcode)) {
                    seen.votes = seen.votes.max(*votes);
                    seen.corrected &= candidate.corrected;
                    continue;
                }
                let spellings: Vec<String> = names
                    .query_map([passcode], |r| r.get(0))?
                    .collect::<Result<_, _>>()?;
                printings.insert(
                    (code.clone(), passcode),
                    Printing {
                        code,
                        corrected: candidate.corrected,
                        votes: *votes,
                        set: candidate.set.clone(),
                        number: candidate.number.clone(),
                        language: reading::code_language(&candidate.letters),
                        passcode,
                        name_seen: spellings.iter().any(|n| reading::name_seen(n, &folded)),
                        passcode_seen: reading::passcode_in(&all, passcode),
                    },
                );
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

/// A card name read on the photo, in some language.
#[derive(Debug, Clone)]
struct NameHit {
    passcode: u32,
    /// Characters the OCR got wrong.
    distance: usize,
}

/// Card names read on the photo, in any language, allowing a few OCR mistakes: the texts that
/// may be a name are searched in the names index, and each name found is kept if it is close to
/// the text. Closest first, one hit per card.
fn names_read(db: &Db, lines: &[String]) -> AppResult<Vec<NameHit>> {
    db.read(|conn| {
        let mut index = conn.prepare_cached(
            "select passcode, name from cards_fts where cards_fts match ?1 order by rank limit 300",
        )?;
        let mut hits: Vec<NameHit> = Vec::new();
        for title in reading::titles(lines) {
            let words = reading::words(&title);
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
            let rows: Vec<(u32, String)> = index
                .query_map([terms.join(" OR ")], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<Result<_, _>>()?;
            for (passcode, name) in rows {
                let target = reading::words(&name).join(" ");
                let longest = target.chars().count().max(text.chars().count());
                // A whole name inside a longer text; not a one-word name, found in any text.
                let whole = target.chars().count() >= 10 && target.contains(' ');
                let distance = if whole && text.contains(&target) {
                    0
                } else {
                    reading::distance(&target, &text)
                };
                if distance * 4 > longest {
                    continue;
                }
                match hits.iter_mut().find(|h| h.passcode == passcode) {
                    Some(hit) => hit.distance = hit.distance.min(distance),
                    None => hits.push(NameHit { passcode, distance }),
                }
            }
        }
        hits.sort_by_key(|h| h.distance);
        Ok(hits)
    })
}

/// Among these cards, the one whose text the photo shows, when its text reads clearly better than
/// the others': the share of its text's words (four letters or more, in any of its languages)
/// read on the photo, at least 40 % and 15 points above the next.
fn own_text(db: &Db, passcodes: &[u32], lines: &[String]) -> AppResult<Option<u32>> {
    if passcodes.len() < 2 {
        return Ok(None);
    }
    let long = |text: &str| -> Vec<String> {
        let mut words: Vec<String> = reading::words(text)
            .into_iter()
            .filter(|w| w.chars().count() >= 4)
            .collect();
        words.sort();
        words.dedup();
        words
    };
    let read = long(&lines.join(" "));
    let mut shares: Vec<(u32, f64)> = db.read(|conn| {
        let mut texts = conn.prepare_cached(
            "select description from cards where passcode = ?1 and description is not null
             union all select description from card_translations
              where passcode = ?1 and description is not null",
        )?;
        let mut shares = Vec::new();
        for passcode in passcodes {
            let descriptions: Vec<String> = texts
                .query_map([passcode], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            let share = descriptions
                .iter()
                .map(|d| long(d))
                .filter(|words| words.len() >= 5)
                .map(|words| {
                    let found = words
                        .iter()
                        .filter(|w| read.binary_search(w).is_ok())
                        .count();
                    found as f64 / words.len() as f64
                })
                .fold(0.0, f64::max);
            shares.push((*passcode, share));
        }
        Ok(shares)
    })?;
    shares.sort_by(|a, b| b.1.total_cmp(&a.1));
    Ok(match shares.as_slice() {
        [(passcode, first), (_, second), ..] if *first >= 0.4 && *first >= second + 0.15 => {
            Some(*passcode)
        }
        _ => None,
    })
}

/// The cards the photo may show, likeliest first: a confirmed code's, else the one named by
/// both its name and its passcode, else by its name, else by its passcode; then the others the
/// photo names, to switch to.
fn identify(
    db: &Db,
    evidence: &Evidence,
    names: &[NameHit],
    lines: &[String],
    lang: CardLanguage,
) -> AppResult<Vec<PhotoCard>> {
    let mut order: Vec<(u32, PhotoClue)> = Vec::new();
    let mut push = |passcode: u32, clue: PhotoClue| {
        if !order.iter().any(|(p, _)| *p == passcode) {
            order.push((passcode, clue));
        }
    };
    let best = evidence.printings.first();
    if let Some(best) = best.filter(|b| b.confirmed()) {
        push(best.passcode, PhotoClue::CODE);
    }
    let named_and_numbered = names.iter().find(|h| {
        evidence.passcodes.contains(&h.passcode) || reading::passcode_in(lines, h.passcode)
    });
    if let Some(hit) = named_and_numbered {
        push(hit.passcode, PhotoClue::NAME);
    }
    // Effect texts quote other cards (« "Fallen of Albaz" + 1 monster »): when the title does not
    // read, a quoted name may be another card's. The card on the photo is the one whose own text
    // was read.
    let mut named: Vec<u32> = names.iter().map(|h| h.passcode).collect();
    for passcode in &evidence.passcodes {
        if !named.contains(passcode) {
            named.push(*passcode);
        }
    }
    if let Some(passcode) = own_text(db, &named, lines)? {
        let clue = if names.iter().any(|h| h.passcode == passcode) {
            PhotoClue::NAME
        } else {
            PhotoClue::PASSCODE
        };
        push(passcode, clue);
    }
    for hit in names {
        push(hit.passcode, PhotoClue::NAME);
    }
    for passcode in &evidence.passcodes {
        push(*passcode, PhotoClue::PASSCODE);
    }
    if let Some(best) = best {
        push(best.passcode, PhotoClue::CODE);
    }
    order.truncate(MAX_CARDS);

    let text_language = reading::text_language(lines);
    let name_lang = lang.code();
    db.read(|conn| {
        let mut name = conn.prepare_cached(
            "select coalesce(
               (select name from card_translations where passcode = ?1 and lang = ?2),
               (select name from cards where passcode = ?1))",
        )?;
        let mut printings = conn.prepare_cached(
            "select distinct set_code, number from set_cards where passcode = ?1",
        )?;
        let mut cards = Vec::new();
        for (passcode, found_by) in order {
            let read = evidence.printings.iter().find(|p| p.passcode == passcode);
            let (set, number, language) = match read {
                Some(p) => (Some(p.set.clone()), Some(p.number.clone()), p.language),
                None => {
                    let choices: Vec<(String, String)> = printings
                        .query_map([passcode], |r| Ok((r.get(0)?, r.get(1)?)))?
                        .collect::<Result<_, _>>()?;
                    let seen: Vec<&(String, String)> = choices
                        .iter()
                        .filter(|(set, _)| reading::set_seen(set, lines))
                        .collect();
                    let chosen = match (seen.as_slice(), choices.as_slice()) {
                        ([one], _) => Some((*one).clone()),
                        ([], [one]) => Some(one.clone()),
                        _ => None,
                    };
                    let (set, number) = chosen.unzip();
                    (set, number, None)
                }
            };
            cards.push(PhotoCard {
                passcode,
                name: name.query_row((passcode, name_lang), |r| r.get(0))?,
                found_by,
                language: language.or(text_language),
                set,
                number,
            });
        }
        Ok(cards)
    })
}
