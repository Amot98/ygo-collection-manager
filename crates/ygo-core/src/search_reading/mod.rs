//! The search assistant: a request in everyday words, French or English, read into filters
//! (`dragon lumière niveau 8`, `prix > 5 NM`, `doubles en français`). The search bar never goes
//! through here: its text stays a name search (`crate::search_syntax`).
//!
//! Rules (docs/ARCHITECTURE.md, D26):
//! - R1: a comparison (`atk ≥ 2500`, `prix > 5`, `niveau 8`, `5 €`) is a filter and nothing else;
//! - R2: any other part understood — a word, an expression, a code — is *its filter, or these
//!   words in the name*: a card is never lost for having a word of the vocabulary in its name
//!   (Dark Hole, Monster Reborn, Toon World);
//! - R3: when every word is understood, the parts are read together: all as filters, or all in
//!   the name (`together`);
//! - R4: otherwise each part is its filter or its words in the name, and the words left
//!   (`name`) are searched in the name as the search syntax reads them;
//! - R5: quotes, `-word` and an `OR` between a part and other words are never read.
//!
//! A value after its cue (`type dragon`, `état nm`) and a set code in the Database (its
//! printings, as the set filter) are filters only. Codes (`NM`, `UR`, `FR`, `LOB`) are read in
//! capitals only: `de`, `en`, `it`, `ex` are words of card names. A set code must exist. What a
//! space has no data for (a condition in the Database, « manquantes » in the collection) is
//! said (`elsewhere`), neither applied nor required in the name. A negation is understood for
//! possession only; elsewhere the negated part is dropped and said (`unread`), never read the
//! other way round.
//!
//! Reading writes nothing and never fails: what it does not understand stays words of the name.
//! Every part comes with the request rewritten without it (`without`) and, for a word, with it
//! quoted (`as_name`): corrections are texts the core writes.

pub(crate) mod apply;
mod lexicon;
#[cfg(test)]
mod tests;

use std::collections::HashSet;
use std::mem::discriminant;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::database::search::Ownership;
use crate::error::AppResult;
use crate::storage::Db;
use crate::text::fold;
use crate::vocabulary::{
    Attribute, CardType, CollectionRarity, Condition, FilterScope, Frame, Language, Subtype,
};
use lexicon::{Cmp, Cue, Meaning, Measure};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Edition {
    First,
    Unlimited,
}

/// Inclusive bounds; cents for money.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Type)]
pub struct Bounds {
    pub min: Option<i32>,
    pub max: Option<i32>,
}

/// What a part of the request filters on. Lists hold the values one part names (`lumière OR
/// ténèbres`); parts of the same dimension add up (any of their values), different dimensions
/// all apply, and two bounds of one measure meet.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum ReadFilter {
    Frame(Vec<Frame>),
    /// Any Pendulum monster, whatever its frame (`cards.pendulum`).
    Pendulum,
    Attribute(Vec<Attribute>),
    CardType(Vec<CardType>),
    Subtype(Vec<Subtype>),
    /// A level: Xyz and Link monsters have none.
    Level(Bounds),
    /// An Xyz monster's rank.
    Rank(Bounds),
    /// A Link monster's rating.
    LinkRating(Bounds),
    Atk(Bounds),
    Def(Bounds),
    /// TCG banlist: 0 forbidden … 3 unlimited.
    Limit(Vec<u8>),
    Ownership(Ownership),
    Language(Vec<Language>),
    Condition(Vec<Condition>),
    Rarity(Vec<CollectionRarity>),
    Edition(Edition),
    /// The price the screen shows: the unit price typed in the collection, « dès X € » in the
    /// Database.
    Price(Bounds),
    /// Cardmarket's trend (the collection; the Database's price already is).
    Market(Bounds),
    /// Copies of a row in the collection, copies owned in the Database.
    Quantity(Bounds),
    Set(Vec<String>),
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ReadPart {
    /// The words of the request, as typed.
    pub text: String,
    pub filter: ReadFilter,
    /// `true`: the filter only (a comparison, a value after its cue, a set in the Database);
    /// `false`: the filter or these words in the name (R2).
    pub only_filter: bool,
    /// The request with this part quoted, so never read as a filter again; `None` for a filter
    /// only, an `OR` group, or where quotes would make an exact-name search (one word, Database).
    pub as_name: Option<String>,
    /// The request without this part.
    pub without: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchReading {
    /// What the request applies, in text order.
    pub parts: Vec<ReadPart>,
    /// Understood, but this space has no data for it: neither applied nor required in the name.
    pub elsewhere: Vec<ReadPart>,
    /// Text that looks like a filter but is not read: a negation, a comparison without a
    /// measure, a second set in the Database.
    pub unread: Vec<String>,
    /// The words left for the name, in the search syntax; `None` when none is.
    pub name: Option<String>,
    /// Every word was understood (R3): all parts as filters, or all their words in the name.
    pub together: bool,
}

/// Reads `text` in `space`. `is_set` says whether a code in capitals is a known set code.
pub fn read(text: &str, space: FilterScope, is_set: &dyn Fn(&str) -> bool) -> SearchReading {
    let mut reader = Reader::new(text, space, is_set);
    reader.scan();
    reader.settle();
    reader.output()
}

/// [`read`] with the set codes of the Database (and of the collection, which may hold codes the
/// Database does not know).
pub fn read_search(db: &Db, text: &str, space: FilterScope) -> AppResult<SearchReading> {
    db.read(|conn| read_in(conn, text, space))
}

/// [`read_search`] on a connection already open (a search reads its request in its own read).
pub(crate) fn read_in(
    conn: &rusqlite::Connection,
    text: &str,
    space: FilterScope,
) -> AppResult<SearchReading> {
    let mut known = HashSet::new();
    let mut sql = "select code from sets".to_owned();
    if space == FilterScope::COLLECTION {
        sql.push_str(" union select distinct set_code from collection_cards");
    }
    let mut statement = conn.prepare_cached(&sql)?;
    for code in statement.query_map([], |row| row.get::<_, String>(0))? {
        known.insert(code?);
    }
    Ok(read(text, space, &|code| known.contains(code)))
}

/// The words the reading knows, as data: what the simulated core reads requests with.
pub fn lexicon_export() -> serde_json::Value {
    lexicon::export()
}

const MONSTER_FRAMES: [Frame; 8] = [
    Frame::NORMAL,
    Frame::EFFECT,
    Frame::RITUAL,
    Frame::FUSION,
    Frame::SYNCHRO,
    Frame::XYZ,
    Frame::LINK,
    Frame::PENDULUM,
];

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    /// Folded letters and digits.
    Word(String),
    /// Hundredths: `5,50` → 550.
    Num(i64),
    Op(Cmp),
    Euro,
    Plus,
    Dash,
    Times,
}

struct Token {
    tok: Tok,
    start: usize,
    end: usize,
    seg: usize,
    /// Tokens of one stretch are not separated by quotes, `-word` or `OR`: a phrase stays in one.
    stretch: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SegKind {
    Run,
    Or,
    Protected { negated: bool },
}

/// A term of the search syntax: a run of plain words, an `OR`, or what is never read.
struct Seg {
    kind: SegKind,
    start: usize,
    end: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Use {
    Name,
    Filler,
    Part(usize),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Applied,
    Elsewhere,
    Gone,
}

struct Found {
    first: usize,
    last: usize,
    span: (usize, usize),
    meaning: Option<Meaning>,
    filter: Option<ReadFilter>,
    only: bool,
    /// One plain word (not a code, a phrase or a cue's value).
    generic: bool,
    /// « monstre »: dropped when a precise monster frame is named too.
    all_monsters: bool,
    /// An `OR` group read as one part: its first and last segments.
    group: Option<(usize, usize)>,
    state: State,
}

enum Matched {
    Part {
        end: usize,
        meaning: Option<Meaning>,
        filter: Option<ReadFilter>,
        only: bool,
        generic: bool,
    },
    Filler {
        end: usize,
    },
    Negation {
        end: usize,
    },
}

#[derive(Debug, Clone, Copy)]
enum Bound {
    Exact(i64),
    Compare(Cmp, i64),
    Range(i64, i64),
}

struct Reader<'a> {
    text: &'a str,
    space: FilterScope,
    is_set: &'a dyn Fn(&str) -> bool,
    segs: Vec<Seg>,
    /// Each segment's tokens, `first..last`.
    seg_tokens: Vec<(usize, usize)>,
    toks: Vec<Token>,
    uses: Vec<Use>,
    found: Vec<Found>,
    unread: Vec<(usize, usize)>,
}

impl<'a> Reader<'a> {
    fn new(text: &'a str, space: FilterScope, is_set: &'a dyn Fn(&str) -> bool) -> Self {
        let segs = segments(text);
        let mut toks = Vec::new();
        let mut seg_tokens = Vec::with_capacity(segs.len());
        let mut stretch = 0;
        for (index, seg) in segs.iter().enumerate() {
            let first = toks.len();
            if seg.kind == SegKind::Run {
                for (tok, start, end) in run_tokens(text, seg.start, seg.end) {
                    toks.push(Token {
                        tok,
                        start,
                        end,
                        seg: index,
                        stretch,
                    });
                }
            } else {
                stretch += 1;
            }
            seg_tokens.push((first, toks.len()));
        }
        let uses = vec![Use::Name; toks.len()];
        Self {
            text,
            space,
            is_set,
            segs,
            seg_tokens,
            toks,
            uses,
            found: Vec::new(),
            unread: Vec::new(),
        }
    }

    // ── tokens ───────────────────────────────────────────────────────────────────────────────

    fn raw(&self, i: usize) -> &str {
        &self.text[self.toks[i].start..self.toks[i].end]
    }

    fn word(&self, i: usize) -> Option<&str> {
        match &self.toks.get(i)?.tok {
            Tok::Word(word) => Some(word),
            _ => None,
        }
    }

    fn same(&self, i: usize, j: usize) -> bool {
        j < self.toks.len() && self.toks[i].stretch == self.toks[j].stretch
    }

    /// Token `k`, when it is in the stretch of token `from`.
    fn at(&self, from: usize, k: usize) -> Option<&Tok> {
        self.same(from, k).then(|| &self.toks[k].tok)
    }

    fn word_in(&self, from: usize, k: usize, words: &[&str]) -> bool {
        self.same(from, k) && self.word(k).is_some_and(|w| words.contains(&w))
    }

    /// Whether `words` are the tokens from `i` on, in one stretch; with `plural`, a token may
    /// add `s` or `x` to a word of three letters or more.
    fn words_at(&self, i: usize, words: &[String], plural: bool) -> bool {
        !words.is_empty()
            && words.iter().enumerate().all(|(k, expected)| {
                self.same(i, i + k)
                    && self
                        .word(i + k)
                        .is_some_and(|w| w == expected || (plural && plural_of(w, expected)))
            })
    }

    fn span(&self, first: usize, last: usize) -> (usize, usize) {
        (self.toks[first].start, self.toks[last - 1].end)
    }

    // ── matching ─────────────────────────────────────────────────────────────────────────────

    /// The longest lexicon entry from `i` that `accept` takes: its length, meaning and whether it
    /// is one plain word.
    fn lexicon_at(
        &self,
        i: usize,
        any_case: bool,
        accept: &dyn Fn(&Meaning) -> bool,
    ) -> Option<(usize, Meaning, bool)> {
        let mut best: Option<(usize, Meaning, bool)> = None;
        for entry in lexicon::entries() {
            if !accept(&entry.meaning) {
                continue;
            }
            let len = match entry.code {
                Some(code) => {
                    let raw = self.raw(i);
                    let matches = self.word(i).is_some()
                        && (raw == code
                            || raw == code.to_ascii_uppercase()
                            || (any_case && raw.eq_ignore_ascii_case(code)));
                    if !matches {
                        continue;
                    }
                    1
                }
                // Plurals of the vocabulary only: `mons` is no `mon`.
                None if self.words_at(
                    i,
                    &entry.words,
                    !matches!(
                        entry.meaning,
                        Meaning::Filler | Meaning::Negation | Meaning::Cue(_)
                    ),
                ) =>
                {
                    entry.words.len()
                }
                None => continue,
            };
            if best.as_ref().is_none_or(|(longest, ..)| len > *longest) {
                best = Some((len, entry.meaning, entry.code.is_none() && len == 1));
            }
        }
        best
    }

    /// The longest measure from `i`: it, its length, and whether it only follows its number.
    fn measure_at(&self, i: usize) -> Option<(Measure, usize, bool)> {
        lexicon::measures()
            .iter()
            .filter(|m| self.words_at(i, &m.words, true))
            .max_by_key(|m| m.words.len())
            .map(|m| (m.measure, m.words.len(), m.postfix_only))
    }

    fn phrase_at(
        &self,
        from: usize,
        k: usize,
        phrases: &[lexicon::Phrase],
    ) -> Option<(Cmp, usize)> {
        if !self.same(from, k) {
            return None;
        }
        phrases
            .iter()
            .filter(|p| self.words_at(k, &p.words, false))
            .max_by_key(|p| p.words.len())
            .map(|p| (p.cmp, p.words.len()))
    }

    /// A number at `k` (in the stretch of `from`), with a euro sign or word before or after it:
    /// its hundredths, whether it is money, and the token after it.
    fn number_at(&self, from: usize, k: usize) -> Option<(i64, bool, usize)> {
        let mut k = k;
        let mut money = false;
        if self.at(from, k)? == &Tok::Euro {
            money = true;
            k += 1;
        }
        let Tok::Num(value) = *self.at(from, k)? else {
            return None;
        };
        k += 1;
        match self.at(from, k) {
            Some(Tok::Euro) => {
                money = true;
                k += 1;
            }
            Some(Tok::Word(w)) if ["eur", "euro", "euros"].contains(&w.as_str()) => {
                money = true;
                k += 1;
            }
            _ => {}
        }
        Some((value, money, k))
    }

    /// What a number is compared with, from `i`: `> 5`, `plus de 5`, `entre 5 et 10`, `5-10`,
    /// `5+`, `5 et plus`, or `5` alone (exact).
    fn bound_at(&self, i: usize) -> Option<(Bound, bool, usize)> {
        if let Tok::Op(cmp) = self.toks.get(i)?.tok {
            let (value, money, k) = self.number_at(i, i + 1)?;
            return Some((Bound::Compare(cmp, value), money, k));
        }
        if let Some((cmp, len)) = self.phrase_at(i, i, lexicon::comparatives()) {
            let (value, money, k) = self.number_at(i, i + len)?;
            return Some((Bound::Compare(cmp, value), money, k));
        }
        if self.word_in(i, i, &["entre", "between"]) {
            let (a, money_a, k) = self.number_at(i, i + 1)?;
            if !self.word_in(i, k, &["et", "and"]) {
                return None;
            }
            let (b, money_b, k) = self.number_at(i, k + 1)?;
            return Some((Bound::Range(a, b), money_a || money_b, k));
        }
        if self.word_in(i, i, &["de", "from"]) {
            let (a, money_a, k) = self.number_at(i, i + 1)?;
            if !self.word_in(i, k, &["a", "to"]) {
                return None;
            }
            let (b, money_b, k) = self.number_at(i, k + 1)?;
            return Some((Bound::Range(a, b), money_a || money_b, k));
        }
        let (a, money_a, k) = self.number_at(i, i)?;
        if (matches!(self.at(i, k), Some(Tok::Dash)) || self.word_in(i, k, &["a", "to"]))
            && let Some((b, money_b, end)) = self.number_at(i, k + 1)
        {
            return Some((Bound::Range(a, b), money_a || money_b, end));
        }
        if matches!(self.at(i, k), Some(Tok::Plus)) {
            return Some((Bound::Compare(Cmp::Ge, a), money_a, k + 1));
        }
        if let Some((cmp, len)) = self.phrase_at(i, k, lexicon::suffixes()) {
            return Some((Bound::Compare(cmp, a), money_a, k + len));
        }
        Some((Bound::Exact(a), money_a, k))
    }

    /// A comparison from `i` (R1): a measure and its bound, in either order, or a bound in euros.
    fn comparison_at(&self, i: usize) -> Option<(usize, ReadFilter)> {
        let (before, mut j) = match self.measure_at(i) {
            Some((measure, len, false)) => (Some(measure), i + len),
            _ => (None, i),
        };
        if before.is_some() && matches!(self.at(i, j), Some(Tok::Dash)) {
            j += 1;
        }
        if !self.same(i, j) {
            return None;
        }
        let (bound, money, mut k) = self.bound_at(j)?;
        let measure = match before {
            Some(measure) => measure,
            None => match self.same(i, k).then(|| self.measure_at(k)).flatten() {
                Some((measure, len, _)) => {
                    k += len;
                    measure
                }
                None if money => Measure::Price,
                None => return None,
            },
        };
        if money && !measure.is_money() {
            return None;
        }
        Some((k, measured(measure, bounds(bound, measure.is_money())?)))
    }

    /// A number glued to its measure: `lv8`, `x3`, `3x`, `×3`.
    fn glued_at(&self, i: usize) -> Option<(usize, ReadFilter)> {
        if self.toks[i].tok == Tok::Times {
            let (value, false, k) = self.number_at(i, i + 1)? else {
                return None;
            };
            return Some((
                k,
                measured(Measure::Copies, bounds(Bound::Exact(value), false)?),
            ));
        }
        let word = self.word(i)?;
        let first_digit = word.find(|c: char| c.is_ascii_digit())?;
        let (letters, digits) = word.split_at(first_digit);
        let (measure, digits) = if letters.is_empty() {
            let (digits, rest) = word.split_at(word.find(|c: char| !c.is_ascii_digit())?);
            (
                if rest == "x" {
                    Measure::Copies
                } else {
                    return None;
                },
                digits,
            )
        } else if letters == "x" {
            (Measure::Copies, digits)
        } else {
            (lexicon::measure_word(letters)?, digits)
        };
        if digits.is_empty() || digits.len() > 6 || !digits.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let value: i64 = digits.parse().ok()?;
        Some((
            i + 1,
            measured(measure, bounds(Bound::Exact(value * 100), false)?),
        ))
    }

    /// The value after a cue: a filter only.
    fn cue_value(&self, i: usize, j: usize, cue: Cue) -> Option<Matched> {
        if !self.same(i, j) {
            return None;
        }
        if cue == Cue::Set {
            let raw = self.raw(j);
            let code = raw.to_ascii_uppercase();
            let plausible = self.word(j).is_some()
                && (2..=8).contains(&raw.len())
                && raw.chars().all(|c| c.is_ascii_alphanumeric());
            return (plausible && (self.is_set)(&code)).then(|| Matched::Part {
                end: j + 1,
                meaning: None,
                filter: Some(ReadFilter::Set(vec![code])),
                only: true,
                generic: false,
            });
        }
        let (len, meaning, _) = self.lexicon_at(j, true, &|m| cue.accepts(m))?;
        Some(Matched::Part {
            end: j + len,
            meaning: Some(meaning),
            filter: None,
            only: true,
            generic: false,
        })
    }

    fn match_at(&self, i: usize) -> Option<Matched> {
        if let Some((end, filter)) = self.comparison_at(i).or_else(|| self.glued_at(i)) {
            return Some(Matched::Part {
                end,
                meaning: None,
                filter: Some(filter),
                only: true,
                generic: false,
            });
        }
        if let Some((len, meaning, generic)) = self.lexicon_at(i, false, &|_| true) {
            let end = i + len;
            return Some(match meaning {
                Meaning::Filler => Matched::Filler { end },
                Meaning::Negation => Matched::Negation { end },
                Meaning::Cue(cue) => self
                    .cue_value(i, end, cue)
                    .unwrap_or(Matched::Filler { end }),
                meaning => Matched::Part {
                    end,
                    meaning: Some(meaning),
                    filter: None,
                    only: false,
                    generic,
                },
            });
        }
        let raw = self.raw(i);
        (self.word(i).is_some() && code_like(raw) && (self.is_set)(raw)).then(|| Matched::Part {
            end: i + 1,
            meaning: None,
            filter: Some(ReadFilter::Set(vec![raw.to_owned()])),
            only: self.space == FilterScope::DATABASE,
            generic: false,
        })
    }

    fn mark(&mut self, first: usize, last: usize, used: Use) {
        for u in &mut self.uses[first..last] {
            *u = used;
        }
    }

    fn push(&mut self, first: usize, matched: Matched) -> usize {
        let Matched::Part {
            end,
            meaning,
            filter,
            only,
            generic,
        } = matched
        else {
            unreachable!("only parts are pushed")
        };
        let index = self.found.len();
        self.found.push(Found {
            first,
            last: end,
            span: self.span(first, end),
            meaning,
            filter,
            only,
            generic,
            all_monsters: false,
            group: None,
            state: State::Applied,
        });
        self.mark(first, end, Use::Part(index));
        end
    }

    fn scan(&mut self) {
        let mut i = 0;
        while i < self.toks.len() {
            i = match self.match_at(i) {
                None => i + 1,
                Some(Matched::Filler { end }) => {
                    self.mark(i, end, Use::Filler);
                    end
                }
                Some(Matched::Negation { end }) => {
                    match self.same(i, end).then(|| self.match_at(end)).flatten() {
                        Some(Matched::Part {
                            end,
                            meaning: Some(Meaning::Ownership(owned)),
                            ..
                        }) => {
                            let flipped = match owned {
                                Ownership::Owned => Ownership::Missing,
                                Ownership::Missing => Ownership::Owned,
                                Ownership::Any => Ownership::Any,
                            };
                            let part = Matched::Part {
                                end,
                                meaning: Some(Meaning::Ownership(flipped)),
                                filter: None,
                                only: false,
                                generic: false,
                            };
                            self.push(i, part)
                        }
                        Some(Matched::Part { end, .. }) => {
                            self.mark(i, end, Use::Filler);
                            self.unread.push(self.span(i, end));
                            end
                        }
                        _ => end,
                    }
                }
                Some(part) => self.push(i, part),
            };
        }
        // Signs left over: a comparison without a measure is said; the rest says nothing.
        let mut i = 0;
        while i < self.toks.len() {
            if self.uses[i] != Use::Name {
                i += 1;
                continue;
            }
            match self.toks[i].tok {
                Tok::Op(_) => {
                    let end = if self.same(i, i + 1)
                        && self.uses[i + 1] == Use::Name
                        && matches!(self.toks[i + 1].tok, Tok::Num(_))
                    {
                        i + 2
                    } else {
                        i + 1
                    };
                    self.mark(i, end, Use::Filler);
                    self.unread.push(self.span(i, end));
                    i = end;
                }
                Tok::Euro | Tok::Plus | Tok::Dash | Tok::Times => {
                    self.uses[i] = Use::Filler;
                    i += 1;
                }
                _ => i += 1,
            }
        }
    }

    // ── settling: context, OR groups, spaces ─────────────────────────────────────────────────

    fn settle(&mut self) {
        self.join_language_connectors();
        self.resolve_meanings();
        self.read_or_groups();
        self.drop_generic_monsters();
        self.apply_space();
    }

    /// `en français`, `in French`: the connector belongs to the language.
    fn join_language_connectors(&mut self) {
        for index in 0..self.found.len() {
            let first = self.found[index].first;
            if matches!(self.found[index].meaning, Some(Meaning::Language(_)))
                && first > 0
                && self.same(first - 1, first)
                && self.uses[first - 1] == Use::Filler
                && self.word_in(first - 1, first - 1, &["en", "in"])
            {
                let found = &mut self.found[index];
                found.first -= 1;
                found.generic = false;
                found.span.0 = self.toks[first - 1].start;
                self.uses[first - 1] = Use::Part(index);
            }
        }
    }

    /// Meanings into filters: « normal » and « rituel » are spells or traps next to one.
    fn resolve_meanings(&mut self) {
        let spell_or_trap = self.found.iter().any(|f| {
            matches!(
                f.meaning,
                Some(
                    Meaning::Frame(Frame::SPELL | Frame::TRAP)
                        | Meaning::CardType(
                            CardType::CONTINUOUS
                                | CardType::EQUIP
                                | CardType::QUICK_PLAY
                                | CardType::FIELD
                                | CardType::COUNTER
                        )
                )
            )
        });
        for found in &mut self.found {
            let Some(meaning) = found.meaning.take() else {
                continue;
            };
            let (filter, all_monsters) = match meaning {
                Meaning::Frame(frame) => (ReadFilter::Frame(vec![frame]), false),
                Meaning::MonsterFrames => (ReadFilter::Frame(MONSTER_FRAMES.to_vec()), true),
                Meaning::Normal if spell_or_trap => {
                    (ReadFilter::CardType(vec![CardType::NORMAL]), false)
                }
                Meaning::Normal => (ReadFilter::Frame(vec![Frame::NORMAL]), false),
                Meaning::Ritual if spell_or_trap => {
                    (ReadFilter::CardType(vec![CardType::RITUAL]), false)
                }
                Meaning::Ritual => (ReadFilter::Frame(vec![Frame::RITUAL]), false),
                Meaning::Pendulum => (ReadFilter::Pendulum, false),
                Meaning::Attribute(a) => (ReadFilter::Attribute(vec![a]), false),
                Meaning::CardType(t) => (ReadFilter::CardType(vec![t]), false),
                Meaning::Subtype(s) => (ReadFilter::Subtype(vec![s]), false),
                Meaning::Limit(l) => (ReadFilter::Limit(vec![l]), false),
                Meaning::Ownership(o) => (ReadFilter::Ownership(o), false),
                Meaning::Language(l) => (ReadFilter::Language(vec![l]), false),
                Meaning::Condition(c) => (ReadFilter::Condition(vec![c]), false),
                Meaning::Rarity(r) => (ReadFilter::Rarity(vec![r]), false),
                Meaning::Edition(e) => (ReadFilter::Edition(e), false),
                Meaning::Copies(n) => (
                    ReadFilter::Quantity(Bounds {
                        min: Some(n),
                        max: None,
                    }),
                    false,
                ),
                Meaning::Cue(_) | Meaning::Negation | Meaning::Filler => {
                    unreachable!("cues, negations and fillers are not parts")
                }
            };
            found.filter = Some(filter);
            found.all_monsters = all_monsters;
        }
    }

    /// R5: an `OR` group is one part when each of its terms is one part of the same dimension
    /// (`lumière OR ténèbres`); otherwise none of it is read.
    fn read_or_groups(&mut self) {
        for group in or_groups(&self.segs) {
            let parts: Vec<usize> = (0..self.found.len())
                .filter(|&p| {
                    self.found[p].state == State::Applied
                        && (self.found[p].first..self.found[p].last)
                            .any(|t| group.contains(&self.toks[t].seg))
                })
                .collect();
            if parts.is_empty() {
                continue;
            }
            let whole_terms = parts.len() == group.len()
                && group.iter().zip(&parts).all(|(&seg, &p)| {
                    let (first, last) = self.seg_tokens[seg];
                    self.segs[seg].kind == SegKind::Run
                        && first < last
                        && (first..last).all(|t| self.uses[t] == Use::Part(p))
                        && self.found[p].first == first
                        && self.found[p].last == last
                });
            let mut merged = whole_terms
                .then(|| self.found[parts[0]].filter.clone())
                .flatten();
            if let Some(filter) = &mut merged {
                for &p in &parts[1..] {
                    let other = self.found[p].filter.as_ref().expect("resolved");
                    if !union(filter, other) {
                        merged = None;
                        break;
                    }
                }
            }
            match merged {
                Some(filter) => {
                    let (first_seg, last_seg) = (group[0], group[group.len() - 1]);
                    let index = self.found.len();
                    let first = self.found[parts[0]].first;
                    let last = self.found[parts[parts.len() - 1]].last;
                    let only = parts.iter().all(|&p| self.found[p].only);
                    for &p in &parts {
                        self.found[p].state = State::Gone;
                    }
                    self.found.push(Found {
                        first,
                        last,
                        span: (self.segs[first_seg].start, self.segs[last_seg].end),
                        meaning: None,
                        filter: Some(filter),
                        only,
                        generic: false,
                        all_monsters: false,
                        group: Some((first_seg, last_seg)),
                        state: State::Applied,
                    });
                    self.mark(first, last, Use::Part(index));
                }
                None => {
                    for p in parts {
                        self.found[p].state = State::Gone;
                        let (first, last) = (self.found[p].first, self.found[p].last);
                        self.mark(first, last, Use::Name);
                    }
                }
            }
        }
    }

    /// « monstre effet » is the Effect frame, not every monster.
    fn drop_generic_monsters(&mut self) {
        let precise = self.found.iter().any(|f| {
            f.state == State::Applied
                && !f.all_monsters
                && matches!(&f.filter, Some(ReadFilter::Frame(frames)) if frames.iter().any(|fr| MONSTER_FRAMES.contains(fr)))
        });
        if !precise {
            return;
        }
        for index in 0..self.found.len() {
            if self.found[index].state == State::Applied && self.found[index].all_monsters {
                self.found[index].state = State::Gone;
                let (first, last) = (self.found[index].first, self.found[index].last);
                self.mark(first, last, Use::Filler);
            }
        }
    }

    /// What this space has data for applies; the rest is said. In the Database, a plain word of
    /// the collection's vocabulary (`bonne`, `good`) stays a word of the name.
    fn apply_space(&mut self) {
        let mut order: Vec<usize> = (0..self.found.len())
            .filter(|&i| self.found[i].state == State::Applied)
            .collect();
        order.sort_by_key(|&i| self.found[i].span.0);
        let mut sets = 0;
        for index in order {
            let found = &mut self.found[index];
            let filter = found.filter.as_mut().expect("resolved");
            match (self.space, &*filter) {
                (FilterScope::COLLECTION, ReadFilter::Ownership(_)) => {
                    found.state = State::Elsewhere
                }
                (
                    FilterScope::DATABASE,
                    ReadFilter::Language(_) | ReadFilter::Condition(_) | ReadFilter::Edition(_),
                ) => {
                    if found.generic {
                        found.state = State::Gone;
                        let (first, last) = (found.first, found.last);
                        self.mark(first, last, Use::Name);
                    } else {
                        found.state = State::Elsewhere;
                    }
                }
                (FilterScope::DATABASE, ReadFilter::Set(_)) => {
                    sets += 1;
                    if sets > 1 {
                        found.state = State::Gone;
                        let (first, last, span) = (found.first, found.last, found.span);
                        self.mark(first, last, Use::Filler);
                        self.unread.push(span);
                    } else {
                        found.only = true;
                    }
                }
                (FilterScope::DATABASE, ReadFilter::Market(bounds)) => {
                    *filter = ReadFilter::Price(*bounds)
                }
                _ => {}
            }
        }
    }

    // ── output ───────────────────────────────────────────────────────────────────────────────

    fn output(&self) -> SearchReading {
        let mut applied: Vec<&Found> = self
            .found
            .iter()
            .filter(|f| f.state != State::Gone)
            .collect();
        applied.sort_by_key(|f| f.span.0);
        let part = |f: &Found| self.part(f);
        let parts: Vec<ReadPart> = applied
            .iter()
            .filter(|f| f.state == State::Applied)
            .map(|f| part(f))
            .collect();
        let elsewhere = applied
            .iter()
            .filter(|f| f.state == State::Elsewhere)
            .map(|f| part(f))
            .collect();
        let mut unread = self.unread.clone();
        unread.sort();
        let together = !self.leftover() && parts.iter().any(|p| !p.only_filter);
        SearchReading {
            parts,
            elsewhere,
            unread: unread
                .into_iter()
                .map(|(s, e)| self.text[s..e].trim().to_owned())
                .collect(),
            name: self.name(),
            together,
        }
    }

    fn part(&self, found: &Found) -> ReadPart {
        let (start, end) = found.span;
        let after = attached_end(self.text, end);
        let without = collapse(&format!("{} {}", &self.text[..start], &self.text[after..]));
        let as_name = (!found.only && found.group.is_none())
            .then(|| {
                collapse(&format!(
                    "{}\"{}\" {}",
                    &self.text[..start],
                    &self.text[start..end],
                    &self.text[after..]
                ))
            })
            .filter(|quoted| !(self.space == FilterScope::DATABASE && one_quoted_block(quoted)));
        ReadPart {
            text: self.text[start..end].trim().to_owned(),
            filter: found.filter.clone().expect("resolved"),
            only_filter: found.only,
            as_name,
            without,
        }
    }

    /// Whether a word is left for the name only: then the parts are read one by one (R4).
    fn leftover(&self) -> bool {
        let token_left = self.toks.iter().enumerate().any(|(i, t)| {
            self.uses[i] == Use::Name
                && match &t.tok {
                    Tok::Word(w) => w.chars().count() >= 2,
                    Tok::Num(_) => self.raw(i).chars().count() >= 2,
                    _ => false,
                }
        });
        token_left
            || self.segs.iter().any(|s| {
                s.kind == (SegKind::Protected { negated: false })
                    && self.text[s.start..s.end]
                        .split(|c: char| !c.is_alphanumeric())
                        .any(|w| w.chars().count() >= 2)
            })
    }

    /// The words left for the name, in the search syntax: untouched terms as typed, the rest of a
    /// term word by word; fillers dropped.
    fn name(&self) -> Option<String> {
        let grouped: Vec<(usize, usize)> = self
            .found
            .iter()
            .filter(|f| f.state != State::Gone)
            .filter_map(|f| f.group)
            .collect();
        let mut out: Vec<&str> = Vec::new();
        let mut has_term = false;
        for (index, seg) in self.segs.iter().enumerate() {
            if grouped.iter().any(|&(a, b)| (a..=b).contains(&index)) {
                continue;
            }
            match seg.kind {
                SegKind::Or => out.push(&self.text[seg.start..seg.end]),
                SegKind::Protected { .. } => {
                    out.push(&self.text[seg.start..seg.end]);
                    has_term = true;
                }
                SegKind::Run => {
                    let (first, last) = self.seg_tokens[index];
                    if first < last && (first..last).all(|t| self.uses[t] == Use::Name) {
                        out.push(&self.text[seg.start..seg.end]);
                        has_term = true;
                        continue;
                    }
                    for t in first..last {
                        if self.uses[t] == Use::Name
                            && matches!(self.toks[t].tok, Tok::Word(_) | Tok::Num(_))
                        {
                            out.push(self.raw(t));
                            has_term = true;
                        }
                    }
                }
            }
        }
        has_term.then(|| collapse(&out.join(" ")))
    }
}

/// The search syntax's terms (`crate::search_syntax`), with their byte ranges.
fn segments(text: &str) -> Vec<Seg> {
    let chars: Vec<(usize, char)> = text.char_indices().collect();
    let offset = |k: usize| chars.get(k).map_or(text.len(), |c| c.0);
    let mut segs = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let (start, c) = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '|' {
            segs.push(Seg {
                kind: SegKind::Or,
                start,
                end: offset(i + 1),
            });
            i += 1;
            continue;
        }
        let negated = c == '-' && chars.get(i + 1).is_some_and(|n| !n.1.is_whitespace());
        let mut j = if negated { i + 1 } else { i };
        if chars[j].1 == '"' {
            if let Some(close) = chars[j + 1..].iter().position(|c| c.1 == '"') {
                let after = j + 1 + close + 1;
                segs.push(Seg {
                    kind: SegKind::Protected { negated },
                    start,
                    end: offset(after),
                });
                i = after;
            } else {
                // An unclosed quote is no phrase: the rest reads as plain words.
                i = j + 1;
            }
            continue;
        }
        while j < chars.len()
            && !chars[j].1.is_whitespace()
            && chars[j].1 != '"'
            && chars[j].1 != '|'
        {
            j += 1;
        }
        let end = offset(j);
        let kind = if negated {
            SegKind::Protected { negated: true }
        } else if &text[start..end] == "OR" {
            SegKind::Or
        } else {
            SegKind::Run
        };
        segs.push(Seg { kind, start, end });
        i = j;
    }
    segs
}

/// A run's words, numbers and signs, with their byte ranges.
fn run_tokens(text: &str, start: usize, end: usize) -> Vec<(Tok, usize, usize)> {
    let chars: Vec<(usize, char)> = text[start..end]
        .char_indices()
        .map(|(k, c)| (start + k, c))
        .collect();
    let offset = |k: usize| chars.get(k).map_or(end, |c| c.0);
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let (at, c) = chars[i];
        if c.is_alphanumeric() {
            let mut j = i;
            while j < chars.len() && chars[j].1.is_alphanumeric() {
                j += 1;
            }
            let word = &text[at..offset(j)];
            if word.len() <= 9 && word.chars().all(|c| c.is_ascii_digit()) {
                let mut value: i64 = word.parse::<i64>().expect("digits") * 100;
                // A decimal comma or point with one or two digits: `5,50`, `0.5`.
                if j + 1 < chars.len()
                    && matches!(chars[j].1, ',' | '.')
                    && chars[j + 1].1.is_ascii_digit()
                {
                    let mut k = j + 1;
                    while k < chars.len() && chars[k].1.is_ascii_digit() {
                        k += 1;
                    }
                    let decimals = &text[chars[j + 1].0..offset(k)];
                    if decimals.len() <= 2 && !(k < chars.len() && chars[k].1.is_alphanumeric()) {
                        let cents: i64 = decimals.parse().expect("digits");
                        value += if decimals.len() == 1 {
                            cents * 10
                        } else {
                            cents
                        };
                        j = k;
                    }
                }
                out.push((Tok::Num(value), at, offset(j)));
            } else {
                out.push((Tok::Word(fold(word)), at, offset(j)));
            }
            i = j;
            continue;
        }
        let next = chars.get(i + 1).map(|n| n.1);
        let (tok, len) = match (c, next) {
            ('>', Some('=')) | ('=', Some('>')) => (Tok::Op(Cmp::Ge), 2),
            ('<', Some('=')) | ('=', Some('<')) => (Tok::Op(Cmp::Le), 2),
            ('>', _) => (Tok::Op(Cmp::Gt), 1),
            ('<', _) => (Tok::Op(Cmp::Lt), 1),
            ('=', _) => (Tok::Op(Cmp::Eq), 1),
            ('≥', _) => (Tok::Op(Cmp::Ge), 1),
            ('≤', _) => (Tok::Op(Cmp::Le), 1),
            ('€', _) => (Tok::Euro, 1),
            ('+', _) => (Tok::Plus, 1),
            // Only before a number (`2000-2500`, `link-2`): elsewhere a hyphen joins the words of
            // one name or expression (`Blue-Eyes`, `Bête-Guerrier`).
            ('-', Some(n)) if n.is_ascii_digit() => (Tok::Dash, 1),
            ('×', _) => (Tok::Times, 1),
            _ => {
                i += 1;
                continue;
            }
        };
        out.push((tok, at, offset(i + len)));
        i += len;
    }
    out
}

/// Terms joined by `OR`, as the search syntax groups them; an exclusion ends a group.
fn or_groups(segs: &[Seg]) -> Vec<Vec<usize>> {
    let mut groups = Vec::new();
    let mut current: Vec<usize> = Vec::new();
    let mut join = false;
    for (index, seg) in segs.iter().enumerate() {
        match seg.kind {
            SegKind::Or => join = !current.is_empty(),
            SegKind::Protected { negated: true } => {
                if current.len() > 1 {
                    groups.push(std::mem::take(&mut current));
                }
                current.clear();
                join = false;
            }
            _ => {
                if !join {
                    if current.len() > 1 {
                        groups.push(std::mem::take(&mut current));
                    }
                    current.clear();
                }
                current.push(index);
                join = false;
            }
        }
    }
    if current.len() > 1 {
        groups.push(current);
    }
    groups
}

/// Adds `other`'s values to `into`; `false` when they are not values of one dimension.
fn union(into: &mut ReadFilter, other: &ReadFilter) -> bool {
    fn add<T: PartialEq + Clone>(into: &mut Vec<T>, other: &[T]) {
        for value in other {
            if !into.contains(value) {
                into.push(value.clone());
            }
        }
    }
    if discriminant(into) != discriminant(other) {
        return false;
    }
    match (into, other) {
        (ReadFilter::Frame(a), ReadFilter::Frame(b)) => add(a, b),
        (ReadFilter::Attribute(a), ReadFilter::Attribute(b)) => add(a, b),
        (ReadFilter::CardType(a), ReadFilter::CardType(b)) => add(a, b),
        (ReadFilter::Subtype(a), ReadFilter::Subtype(b)) => add(a, b),
        (ReadFilter::Limit(a), ReadFilter::Limit(b)) => add(a, b),
        (ReadFilter::Language(a), ReadFilter::Language(b)) => add(a, b),
        (ReadFilter::Condition(a), ReadFilter::Condition(b)) => add(a, b),
        (ReadFilter::Rarity(a), ReadFilter::Rarity(b)) => add(a, b),
        (ReadFilter::Set(a), ReadFilter::Set(b)) => add(a, b),
        _ => return false,
    }
    true
}

fn measured(measure: Measure, bounds: Bounds) -> ReadFilter {
    match measure {
        Measure::Level => ReadFilter::Level(bounds),
        Measure::Rank => ReadFilter::Rank(bounds),
        Measure::LinkRating => ReadFilter::LinkRating(bounds),
        Measure::Atk => ReadFilter::Atk(bounds),
        Measure::Def => ReadFilter::Def(bounds),
        Measure::Price => ReadFilter::Price(bounds),
        Measure::Market => ReadFilter::Market(bounds),
        Measure::Copies => ReadFilter::Quantity(bounds),
    }
}

/// Inclusive bounds in the measure's unit (cents for money); a strict comparison moves by one
/// unit (`> 5 €` → 5,01 €). `None` for a fraction of a whole measure (`niveau 2,5`).
fn bounds(bound: Bound, money: bool) -> Option<Bounds> {
    let value = |hundredths: i64| -> Option<i32> {
        if money {
            i32::try_from(hundredths).ok()
        } else if hundredths % 100 == 0 {
            i32::try_from(hundredths / 100).ok()
        } else {
            None
        }
    };
    Some(match bound {
        Bound::Exact(v) | Bound::Compare(Cmp::Eq, v) => {
            let v = value(v)?;
            Bounds {
                min: Some(v),
                max: Some(v),
            }
        }
        Bound::Compare(Cmp::Gt, v) => Bounds {
            min: Some(value(v)?.saturating_add(1)),
            max: None,
        },
        Bound::Compare(Cmp::Ge, v) => Bounds {
            min: Some(value(v)?),
            max: None,
        },
        Bound::Compare(Cmp::Lt, v) => Bounds {
            min: None,
            max: Some(value(v)?.saturating_sub(1)),
        },
        Bound::Compare(Cmp::Le, v) => Bounds {
            min: None,
            max: Some(value(v)?),
        },
        Bound::Range(a, b) => {
            let (a, b) = (value(a)?, value(b)?);
            Bounds {
                min: Some(a.min(b)),
                max: Some(a.max(b)),
            }
        }
    })
}

fn plural_of(word: &str, of: &str) -> bool {
    of.chars().count() >= 3
        && word.len() == of.len() + 1
        && word.starts_with(of)
        && (word.ends_with('s') || word.ends_with('x'))
}

/// Capitals and digits, 2 to 8 characters, at least one letter: how a set code is typed.
fn code_like(raw: &str) -> bool {
    (2..=8).contains(&raw.len())
        && raw
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
        && raw.chars().any(|c| c.is_ascii_uppercase())
}

/// Where a part ends once the signs stuck to it are taken too (`dragon-cyber` → `dragon-`), so
/// removing or quoting it never turns the next word into an exclusion.
fn attached_end(text: &str, end: usize) -> usize {
    text[end..]
        .char_indices()
        .find(|&(_, c)| c.is_alphanumeric() || c.is_whitespace() || c == '"' || c == '|')
        .map_or(text.len(), |(k, _)| end + k)
}

fn collapse(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// `"dragon"`: in the Database, the exact-name search.
fn one_quoted_block(text: &str) -> bool {
    let text = text.trim();
    text.len() >= 2
        && text.starts_with('"')
        && text.ends_with('"')
        && !text[1..text.len() - 1].contains('"')
}
