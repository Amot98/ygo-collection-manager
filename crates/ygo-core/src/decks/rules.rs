//! The game's deck rules, as the deck builder applies them (`app/src/features/decks/rules.ts`
//! is the same thing in the window, where every drag asks it): sizes, copies, the banlist,
//! which cards go in the Extra Deck, ownership and the Genesys points.
//!
//! None of them blocks a save: an invalid deck is a draft, flagged wherever it is listed.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::database::model::UNLIMITED;
use crate::vocabulary::Frame;

pub const MAIN_MIN: usize = 40;
pub const MAIN_MAX: usize = 60;
pub const EXTRA_MAX: usize = 15;
pub const SIDE_MAX: usize = 15;
/// Copies of one card across the Main, Extra and Side Decks together.
pub const COPIES: u8 = 3;

/// The three lists of a deck: passcodes, one per copy, in display order.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Lists {
    pub main: Vec<u32>,
    pub extra: Vec<u32>,
    pub side: Vec<u32>,
}

impl Lists {
    pub fn all(&self) -> impl Iterator<Item = u32> + '_ {
        self.main
            .iter()
            .chain(&self.extra)
            .chain(&self.side)
            .copied()
    }

    pub fn copies(&self, passcode: u32) -> usize {
        self.all().filter(|&p| p == passcode).count()
    }

    pub fn len(&self) -> usize {
        self.main.len() + self.extra.len() + self.side.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// What the rules need to know about one card.
#[derive(Debug, Clone, PartialEq)]
pub struct RuleCard {
    pub frame: Frame,
    pub extra: bool,
    pub pendulum: bool,
    /// TCG banlist: 0 forbidden, 1 limited, 2 semi-limited, 3 unlimited.
    pub limit: u8,
    pub genesys_points: u32,
    /// Copies in the collection, every printing.
    pub owned: u32,
    /// The cheapest printing's market trend.
    pub price_cents: Option<u32>,
}

impl RuleCard {
    /// Copies allowed in the Advanced format.
    pub fn max_copies(&self) -> u8 {
        self.limit.min(UNLIMITED).min(COPIES)
    }

    /// Link and Pendulum monsters are not played in Genesys.
    pub fn forbidden_in_genesys(&self) -> bool {
        self.frame == Frame::LINK || self.pendulum
    }
}

/// One reason a deck is not legal in the Advanced format. The window words it from its fields.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DeckIssue {
    MainTooSmall { count: u32, min: u32 },
    MainTooLarge { count: u32, max: u32 },
    ExtraTooLarge { count: u32, max: u32 },
    SideTooLarge { count: u32, max: u32 },
    Banned { passcode: u32 },
    TooManyCopies { passcode: u32, count: u32, max: u32 },
    ExtraInMain { passcode: u32 },
    MainInExtra { passcode: u32 },
    UnknownCard { passcode: u32 },
}

/// Every problem with `deck` in the Advanced format, sizes first, then card by card in the
/// order they first appear.
pub fn validate(deck: &Lists, cards: &HashMap<u32, RuleCard>) -> Vec<DeckIssue> {
    let mut issues = Vec::new();
    let n = |len: usize| len as u32;
    if deck.main.len() < MAIN_MIN {
        issues.push(DeckIssue::MainTooSmall {
            count: n(deck.main.len()),
            min: n(MAIN_MIN),
        });
    }
    if deck.main.len() > MAIN_MAX {
        issues.push(DeckIssue::MainTooLarge {
            count: n(deck.main.len()),
            max: n(MAIN_MAX),
        });
    }
    if deck.extra.len() > EXTRA_MAX {
        issues.push(DeckIssue::ExtraTooLarge {
            count: n(deck.extra.len()),
            max: n(EXTRA_MAX),
        });
    }
    if deck.side.len() > SIDE_MAX {
        issues.push(DeckIssue::SideTooLarge {
            count: n(deck.side.len()),
            max: n(SIDE_MAX),
        });
    }
    let mut seen = Vec::new();
    for passcode in deck.all() {
        if seen.contains(&passcode) {
            continue;
        }
        seen.push(passcode);
        let Some(card) = cards.get(&passcode) else {
            issues.push(DeckIssue::UnknownCard { passcode });
            continue;
        };
        let max = card.max_copies();
        let count = deck.copies(passcode);
        if max == 0 {
            issues.push(DeckIssue::Banned { passcode });
        } else if count > usize::from(max) {
            issues.push(DeckIssue::TooManyCopies {
                passcode,
                count: n(count),
                max: u32::from(max),
            });
        }
    }
    let mut once = Vec::new();
    for &passcode in &deck.main {
        if !once.contains(&passcode) && cards.get(&passcode).is_some_and(|c| c.extra) {
            issues.push(DeckIssue::ExtraInMain { passcode });
        }
        once.push(passcode);
    }
    once.clear();
    for &passcode in &deck.extra {
        if !once.contains(&passcode) && cards.get(&passcode).is_some_and(|c| !c.extra) {
            issues.push(DeckIssue::MainInExtra { passcode });
        }
        once.push(passcode);
    }
    issues
}

/// How many copies of the deck the collection covers: owned copies go to the Main Deck first,
/// then the Extra, then the Side, in display order.
pub fn owned_copies(deck: &Lists, cards: &HashMap<u32, RuleCard>) -> u32 {
    let mut left: HashMap<u32, u32> = HashMap::new();
    let mut owned = 0;
    for passcode in deck.all() {
        let remaining = left
            .entry(passcode)
            .or_insert_with(|| cards.get(&passcode).map_or(0, |c| c.owned));
        if *remaining > 0 {
            *remaining -= 1;
            owned += 1;
        }
    }
    owned
}

/// Σ, over every copy, of its cheapest printing's trend (unpriced copies count nothing).
pub fn value_cents(deck: &Lists, cards: &HashMap<u32, RuleCard>) -> u64 {
    deck.all()
        .filter_map(|p| cards.get(&p)?.price_cents)
        .map(u64::from)
        .sum()
}

/// The deck's Genesys points and how many of its copies Genesys forbids (forbidden copies cost
/// nothing).
pub fn genesys(deck: &Lists, cards: &HashMap<u32, RuleCard>) -> (u32, u32) {
    let mut points = 0;
    let mut forbidden = 0;
    for passcode in deck.all() {
        let Some(card) = cards.get(&passcode) else {
            continue;
        };
        if card.forbidden_in_genesys() {
            forbidden += 1;
        } else {
            points += card.genesys_points;
        }
    }
    (points, forbidden)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(frame: Frame, limit: u8) -> RuleCard {
        RuleCard {
            frame,
            extra: matches!(
                frame,
                Frame::FUSION | Frame::SYNCHRO | Frame::XYZ | Frame::LINK
            ),
            pendulum: false,
            limit,
            genesys_points: 0,
            owned: 0,
            price_cents: None,
        }
    }

    fn cards() -> HashMap<u32, RuleCard> {
        HashMap::from([
            (1, card(Frame::EFFECT, 3)),
            (2, card(Frame::SPELL, 1)),
            (3, card(Frame::TRAP, 0)),
            (4, card(Frame::XYZ, 3)),
            (5, card(Frame::LINK, 3)),
        ])
    }

    fn main_of(n: usize) -> Vec<u32> {
        (0..n).map(|i| 100 + i as u32).collect()
    }

    #[test]
    fn sizes_are_checked_against_40_60_15_15() {
        let mut known = cards();
        for p in main_of(61) {
            known.insert(p, card(Frame::NORMAL, 3));
        }
        let ok = Lists {
            main: main_of(40),
            ..Default::default()
        };
        assert_eq!(validate(&ok, &known), []);
        let small = Lists {
            main: main_of(39),
            ..Default::default()
        };
        assert_eq!(
            validate(&small, &known),
            [DeckIssue::MainTooSmall { count: 39, min: 40 }]
        );
        let large = Lists {
            main: main_of(61),
            extra: vec![4; 16],
            side: vec![1; 16],
        };
        let issues = validate(&large, &known);
        assert_eq!(issues[0], DeckIssue::MainTooLarge { count: 61, max: 60 });
        assert_eq!(issues[1], DeckIssue::ExtraTooLarge { count: 16, max: 15 });
        assert_eq!(issues[2], DeckIssue::SideTooLarge { count: 16, max: 15 });
    }

    #[test]
    fn copies_add_up_across_zones_and_follow_the_banlist() {
        let known = cards();
        let mut deck = Lists {
            main: [main_of(38), vec![1, 1]].concat(),
            side: vec![1, 1],
            ..Default::default()
        };
        let mut all = known.clone();
        for p in main_of(38) {
            all.insert(p, card(Frame::NORMAL, 3));
        }
        assert_eq!(
            validate(&deck, &all),
            [DeckIssue::TooManyCopies {
                passcode: 1,
                count: 4,
                max: 3
            }]
        );
        deck.side = vec![2, 2, 3];
        let issues = validate(&deck, &all);
        assert!(issues.contains(&DeckIssue::TooManyCopies {
            passcode: 2,
            count: 2,
            max: 1
        }));
        assert!(issues.contains(&DeckIssue::Banned { passcode: 3 }));
    }

    #[test]
    fn extra_deck_monsters_belong_in_the_extra_deck() {
        let deck = Lists {
            main: vec![4, 1],
            extra: vec![1, 5],
            side: vec![9],
        };
        let issues = validate(&deck, &cards());
        assert!(issues.contains(&DeckIssue::ExtraInMain { passcode: 4 }));
        assert!(issues.contains(&DeckIssue::MainInExtra { passcode: 1 }));
        assert!(issues.contains(&DeckIssue::UnknownCard { passcode: 9 }));
        assert!(!issues.contains(&DeckIssue::MainInExtra { passcode: 5 }));
    }

    #[test]
    fn owned_copies_go_to_the_main_deck_first() {
        let mut known = cards();
        known.get_mut(&1).unwrap().owned = 2;
        known.get_mut(&4).unwrap().owned = 5;
        let deck = Lists {
            main: vec![1, 1],
            extra: vec![4],
            side: vec![1],
        };
        assert_eq!(owned_copies(&deck, &known), 3, "the Side copy is missing");
    }

    #[test]
    fn genesys_counts_points_and_forbids_link_and_pendulum() {
        let mut known = cards();
        known.get_mut(&1).unwrap().genesys_points = 33;
        known.get_mut(&5).unwrap().genesys_points = 50;
        known.get_mut(&2).unwrap().pendulum = true;
        let deck = Lists {
            main: vec![1, 1, 2],
            extra: vec![5],
            side: vec![],
        };
        assert_eq!(genesys(&deck, &known), (66, 2));
    }
}
