//! The two matching passes of the price import: expansions to sets, then products to cards.
//! Nothing in a Cardmarket export carries a passcode or a set code: the only
//! join is the English name, so each pass narrows the next.
//!
//! 1. An expansion is read from the consensus of its sealed products' names, then matched to a
//!    set: same words, else the smallest set name containing them, else one edit away — always
//!    with identical numbers, and an ambiguous match is no match.
//!    An expansion whose sealed products name no set (promotions, Duel Terminal, tins…) is then
//!    read from its *cards* instead: the one set holding nearly all of them, and little else.
//! 2. A single is matched against the cards printed in *that set only* — a couple of hundred
//!    names, where tolerance is safe; across the whole Database it would be a coin toss between
//!    `Cyber Dragon`, `Cyber Dragon Core` and `Cyber Dragon Zwei`.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use crate::prices::names::{digits, distance, expansion_name, is_non_tcg, normalise, words};

const EXPANSION_MAX_DISTANCE: usize = 1;
/// Matching by contents: the share of the expansion's cards the set must hold…
const CONTENT_CONTAINED: f64 = 0.9;
/// …the overlap over both lists together (a set ten times larger holds everything too)…
const CONTENT_SIMILAR: f64 = 0.5;
/// …and the lead over the next set, or two sets fit as well and neither is taken.
const CONTENT_LEAD: f64 = 0.1;
/// A set found by name must hold at least this share of the expansion's cards: below, the names
/// agree by accident (« The Gold Box » is not « Premium Gold »).
pub const NAME_CONTENT_MIN: f64 = 0.25;
const SHORT_NAME: usize = 8;

struct SetCandidate {
    code: String,
    normalised: String,
    words: BTreeSet<String>,
    digits: Vec<String>,
}

pub struct ExpansionResolver {
    /// In set-code order: the first of equals wins.
    candidates: Vec<SetCandidate>,
    by_words: HashMap<BTreeSet<String>, usize>,
}

impl ExpansionResolver {
    pub fn new(set_names_by_code: &BTreeMap<String, String>) -> Self {
        let candidates: Vec<SetCandidate> = set_names_by_code
            .iter()
            .map(|(code, name)| {
                let normalised = expansion_name(name);
                SetCandidate {
                    code: code.clone(),
                    words: words(&normalised),
                    digits: digits(&normalised),
                    normalised,
                }
            })
            .filter(|c| !c.normalised.is_empty())
            .collect();
        let mut by_words = HashMap::new();
        for (index, candidate) in candidates.iter().enumerate() {
            by_words.entry(candidate.words.clone()).or_insert(index);
        }
        Self {
            candidates,
            by_words,
        }
    }

    /// The set an expansion stands for, from the names of its sealed products.
    pub fn resolve(&self, product_names: &[String]) -> Option<String> {
        consensus(product_names)
            .iter()
            .find_map(|name| self.matching(name))
    }

    fn matching(&self, name: &str) -> Option<String> {
        let name_words = words(name);
        let name_digits = digits(name);
        if let Some(&index) = self.by_words.get(&name_words) {
            return Some(self.candidates[index].code.clone());
        }
        self.contained(&name_words, &name_digits)
            .or_else(|| self.nearest(name, &name_digits))
    }

    /// The set whose name holds every word, the smallest one; two of the same size: ambiguous.
    fn contained(&self, name_words: &BTreeSet<String>, name_digits: &[String]) -> Option<String> {
        let mut containing: Vec<&SetCandidate> = self
            .candidates
            .iter()
            .filter(|c| c.digits == name_digits && c.words.is_superset(name_words))
            .collect();
        containing.sort_by_key(|c| c.words.len()); // stable: code order among equals
        match containing.as_slice() {
            [] => None,
            [first, second, ..] if first.words.len() == second.words.len() => None,
            [first, ..] => Some(first.code.clone()),
        }
    }

    /// The one set at most one edit away; two or more: ambiguous.
    fn nearest(&self, name: &str, name_digits: &[String]) -> Option<String> {
        let near: Vec<&SetCandidate> = self
            .candidates
            .iter()
            .filter(|c| c.digits == name_digits)
            .filter(|c| {
                distance(name, &c.normalised, EXPANSION_MAX_DISTANCE) <= EXPANSION_MAX_DISTANCE
            })
            .take(2)
            .collect();
        match near.as_slice() {
            [only] => Some(only.code.clone()),
            _ => None,
        }
    }
}

/// Expansion names read from the products, most frequent first, then shortest. Ties beyond that
/// are broken alphabetically.
fn consensus(product_names: &[String]) -> Vec<String> {
    let mut counted: HashMap<String, usize> = HashMap::new();
    for name in product_names.iter().filter(|n| !is_non_tcg(n)) {
        let expansion = expansion_name(name);
        if !expansion.is_empty() {
            *counted.entry(expansion).or_default() += 1;
        }
    }
    let mut ordered: Vec<(String, usize)> = counted.into_iter().collect();
    ordered.sort_by(|(a, ca), (b, cb)| cb.cmp(ca).then(a.len().cmp(&b.len())).then(a.cmp(b)));
    ordered.into_iter().map(|(name, _)| name).collect()
}

/// Sets known by the normalised names of the cards printed in them, to read an expansion from
/// its singles.
pub struct ContentResolver {
    sets: Vec<(String, HashSet<String>)>,
    by_name: HashMap<String, Vec<usize>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ContentMatch {
    pub code: String,
    /// Shared names over the names of both lists: how alike they are.
    pub similarity: f64,
}

impl ContentResolver {
    /// `names_by_set`: each set's card names, already normalised.
    pub fn new(names_by_set: &BTreeMap<String, HashSet<String>>) -> Self {
        let mut sets = Vec::new();
        let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();
        for (code, names) in names_by_set {
            for name in names {
                by_name.entry(name.clone()).or_default().push(sets.len());
            }
            sets.push((code.clone(), names.clone()));
        }
        Self { sets, by_name }
    }

    /// The share of `names` printed in `code`.
    pub fn contained(&self, code: &str, names: &HashSet<String>) -> f64 {
        let Some((_, set)) = self.sets.iter().find(|(c, _)| c == code) else {
            return 0.0;
        };
        if names.is_empty() {
            return 0.0;
        }
        names.iter().filter(|n| set.contains(*n)).count() as f64 / names.len() as f64
    }

    /// The one set holding nearly all of `names` and not much more, clearly ahead of any other.
    pub fn resolve(&self, names: &HashSet<String>) -> Option<ContentMatch> {
        if names.is_empty() {
            return None;
        }
        let mut shared: HashMap<usize, usize> = HashMap::new();
        for name in names {
            for &index in self.by_name.get(name).into_iter().flatten() {
                *shared.entry(index).or_default() += 1;
            }
        }
        let mut scored: Vec<(f64, usize, usize)> = shared
            .into_iter()
            .map(|(index, common)| {
                let union = names.len() + self.sets[index].1.len() - common;
                (common as f64 / union as f64, index, common)
            })
            .collect();
        // Most alike first; equals in set-code order, so the outcome never depends on hashing.
        scored.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let &(similarity, index, common) = scored.first()?;
        let runner_up = scored.get(1).map_or(0.0, |s| s.0);
        let contained = common as f64 / names.len() as f64;
        (contained >= CONTENT_CONTAINED
            && similarity >= CONTENT_SIMILAR
            && similarity - runner_up >= CONTENT_LEAD)
            .then(|| ContentMatch {
                code: self.sets[index].0.clone(),
                similarity,
            })
    }
}

struct CardCandidate {
    normalised: String,
    passcode: u32,
    digits: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CardMatch {
    pub passcode: u32,
    /// The names were equal once normalised (otherwise a tolerated near miss).
    pub exact: bool,
}

pub struct CardNameResolver {
    by_name: HashMap<String, u32>,
    ambiguous: HashSet<String>,
    candidates: Vec<CardCandidate>,
}

impl CardNameResolver {
    /// `names_by_passcode`: the English names of the cards printed in one set.
    pub fn new(names_by_passcode: &BTreeMap<u32, String>) -> Self {
        let mut by_name: HashMap<String, u32> = HashMap::new();
        let mut ambiguous = HashSet::new();
        let mut candidates = Vec::new();
        for (&passcode, name) in names_by_passcode {
            let normalised = normalise(name);
            if normalised.is_empty() {
                continue;
            }
            match by_name.get(&normalised) {
                Some(&existing) if existing != passcode => {
                    ambiguous.insert(normalised.clone());
                }
                Some(_) => {}
                None => {
                    by_name.insert(normalised.clone(), passcode);
                }
            }
            candidates.push(CardCandidate {
                digits: digits(&normalised),
                normalised,
                passcode,
            });
        }
        Self {
            by_name,
            ambiguous,
            candidates,
        }
    }

    pub fn resolve(&self, product_name: &str) -> Option<CardMatch> {
        let normalised = normalise(product_name);
        if normalised.is_empty() || self.ambiguous.contains(&normalised) {
            return None;
        }
        if let Some(&passcode) = self.by_name.get(&normalised) {
            return Some(CardMatch {
                passcode,
                exact: true,
            });
        }
        self.nearest(&normalised)
    }

    /// The closest name within 1 edit (short names) or 2, with identical numbers; a tie between
    /// two different cards is no match.
    fn nearest(&self, normalised: &str) -> Option<CardMatch> {
        let max = if normalised.chars().count() <= SHORT_NAME {
            1
        } else {
            2
        };
        let name_digits = digits(normalised);
        let mut best: Option<(&CardCandidate, usize)> = None;
        let mut tied = false;
        for candidate in self.candidates.iter().filter(|c| c.digits == name_digits) {
            let d = distance(normalised, &candidate.normalised, max);
            if d > max {
                continue;
            }
            match best {
                Some((_, best_d)) if d < best_d => {
                    best = Some((candidate, d));
                    tied = false;
                }
                Some((current, best_d))
                    if d == best_d && current.passcode != candidate.passcode =>
                {
                    tied = true
                }
                None => best = Some((candidate, d)),
                _ => {}
            }
        }
        match best {
            Some((candidate, _)) if !tied => Some(CardMatch {
                passcode: candidate.passcode,
                exact: false,
            }),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sets(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(c, n)| ((*c).to_owned(), (*n).to_owned()))
            .collect()
    }

    fn names(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn an_expansion_is_read_from_the_consensus_of_its_sealed_products() {
        let resolver = ExpansionResolver::new(&sets(&[
            ("LOB", "Legend of Blue Eyes White Dragon"),
            ("HA02", "Hidden Arsenal 2"),
            ("HA04", "Hidden Arsenal 4"),
            ("SDY", "Starter Deck: Yugi"),
            ("SDYU", "Starter Deck: Yuya"),
        ]));
        assert_eq!(
            resolver.resolve(&names(&[
                "Legend of Blue Eyes White Dragon Booster",
                "Legend of Blue Eyes White Dragon Booster Display"
            ])),
            Some("LOB".into())
        );
        assert_eq!(
            resolver.resolve(&names(&["Hidden Arsenal 4 Booster"])),
            Some("HA04".into()),
            "numbers must be identical"
        );
        assert_eq!(
            resolver.resolve(&names(&["Hidden Arsenal 3 Booster"])),
            None,
            "one edit away but another number"
        );
        assert_eq!(
            resolver.resolve(&names(&["Starter Deck: Yugi"])),
            Some("SDY".into())
        );
        assert_eq!(
            resolver.resolve(&names(&["Starter Deck: Yuga"])),
            None,
            "one edit from both Yugi and Yuya: ambiguous"
        );
        assert_eq!(
            resolver.resolve(&names(&[
                "Legend of Blue Eyes White Dragon Booster (Japanese)"
            ])),
            None,
            "a Japanese run is never a candidate"
        );
    }

    fn name_set(list: &[&str]) -> HashSet<String> {
        list.iter().map(|s| normalise(s)).collect()
    }

    #[test]
    fn an_expansion_without_a_name_is_read_from_its_cards() {
        let resolver = ContentResolver::new(
            &[
                (
                    "DT01",
                    name_set(&[
                        "Gladiator Beast Bestiari",
                        "Ally of Justice Catastor",
                        "Dark Armed Dragon",
                        "Gladiator Beast Laquari",
                    ]),
                ),
                (
                    "DP08",
                    name_set(&[
                        "Junk Synchron",
                        "Junk Warrior",
                        "Stardust Dragon",
                        "Speed Warrior",
                        "Quillbolt Hedgehog",
                    ]),
                ),
                (
                    "LOB",
                    name_set(&[
                        "Dark Magician",
                        "Blue-Eyes White Dragon",
                        "Trap Hole",
                        "Mystical Elf",
                        "Celtic Guardian",
                        "Feral Imp",
                        "Dark Armed Dragon",
                    ]),
                ),
                (
                    "SDY",
                    name_set(&[
                        "Dark Magician",
                        "Feral Imp",
                        "Trap Hole",
                        "Mystical Elf",
                        "Celtic Guardian",
                    ]),
                ),
                ("MP1", name_set(&["Twin"])),
                ("MP2", name_set(&["Twin"])),
            ]
            .into_iter()
            .map(|(c, n)| (c.to_owned(), n))
            .collect(),
        );
        let matched = resolver
            .resolve(&name_set(&[
                "Gladiator Beast Bestiari",
                "Ally of Justice Catastor",
                "Dark Armed Dragon",
                "Gladiator Beast Laquari",
            ]))
            .unwrap();
        assert_eq!((matched.code.as_str(), matched.similarity), ("DT01", 1.0));
        assert_eq!(
            resolver
                .resolve(&name_set(&[
                    "Junk Synchron",
                    "Junk Warrior",
                    "Stardust Dragon",
                    "Speed Warrior"
                ]))
                .map(|m| m.code),
            Some("DP08".into()),
            "a set holding a card more is still that set"
        );
        assert_eq!(
            resolver.resolve(&name_set(&[
                "Junk Synchron",
                "Junk Warrior",
                "Ojama Yellow",
                "Ojama Black"
            ])),
            None,
            "half of them is not"
        );
        assert_eq!(
            resolver.resolve(&name_set(&["Dark Magician", "Trap Hole"])),
            None,
            "a few cards of a large set are not that set"
        );
        assert_eq!(
            resolver
                .resolve(&name_set(&[
                    "Dark Magician",
                    "Feral Imp",
                    "Trap Hole",
                    "Mystical Elf",
                    "Celtic Guardian"
                ]))
                .map(|m| m.code),
            Some("SDY".into()),
            "the set that holds them and little else, ahead of a larger one"
        );
        assert_eq!(
            resolver.resolve(&name_set(&["Twin"])),
            None,
            "two sets fit as well: neither"
        );
        assert_eq!(
            resolver.contained("LOB", &name_set(&["Dark Magician", "Junk Warrior"])),
            0.5
        );
    }

    #[test]
    fn a_single_is_matched_within_its_set_only() {
        let resolver = CardNameResolver::new(
            &[
                (70095154, "Cyber Dragon"),
                (23893227, "Cyber Dragon Core"),
                (5373478, "Cyber Dragon Zwei"),
                (1, "Twin"),
                (2, "Twin"),
            ]
            .iter()
            .map(|(p, n)| (*p, (*n).to_owned()))
            .collect(),
        );
        assert_eq!(
            resolver.resolve("Cyber Dragon"),
            Some(CardMatch {
                passcode: 70095154,
                exact: true
            })
        );
        assert_eq!(
            resolver.resolve("Cyber Dragon (V.2)"),
            Some(CardMatch {
                passcode: 70095154,
                exact: true
            })
        );
        assert_eq!(
            resolver.resolve("Cyber Dragon Cor"),
            Some(CardMatch {
                passcode: 23893227,
                exact: false
            })
        );
        assert_eq!(
            resolver.resolve("Twin"),
            None,
            "two cards with one name: ambiguous"
        );
        assert_eq!(
            resolver.resolve("Cyber Dragon Zwie"),
            Some(CardMatch {
                passcode: 5373478,
                exact: false
            })
        );
        assert_eq!(resolver.resolve("Mirror Force"), None);
    }
}
