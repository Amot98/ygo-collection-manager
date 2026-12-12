//! The search assistant in the Database (D26): a request read by [`crate::search_reading`],
//! turned into one SQL condition on `cards c` by the rules of [`crate::search_reading::apply`].
//!
//! A set code in the request is the search's set, as the set filter (its printings), unless the
//! set filter is chosen. A rarity is the set's printings at that rarity, or with no set, cards
//! printed at least once at it. The price is the one the Database shows (« dès X € »: the
//! cheapest printing in the latest snapshot; the set's base printing with a set). Quantity and
//! possession count the copies owned, of that set with a set. What the Database has no data for
//! (language, condition, edition) the reading already set apart.

use rusqlite::types::Value;

use crate::database::criteria::{CardCriteria, card_conditions, placeholders};
use crate::prices::query::{LATEST_SNAPSHOT, NOT_REMOVED};
use crate::search_reading::apply::{self, bounds};
use crate::search_reading::{ReadFilter, SearchReading};
use crate::vocabulary::Frame;

/// The set code the request names (a filter only in the Database), if any.
pub(crate) fn set_of(reading: &SearchReading) -> Option<String> {
    reading.parts.iter().find_map(|part| match &part.filter {
        ReadFilter::Set(codes) => codes.first().cloned(),
        _ => None,
    })
}

/// What the request's filters refer to in the search they narrow.
pub(crate) struct Scope<'a> {
    /// The argument holding the search's set code, when it has one.
    pub set: Option<usize>,
    /// SQL for the copies owned (of that set, with a set).
    pub owned: &'a str,
}

pub(crate) fn condition(
    reading: &SearchReading,
    text: &str,
    args: &mut Vec<Value>,
    scope: &Scope<'_>,
) -> Option<String> {
    apply::condition(reading, text, args, &mut Database(scope))
}

pub(crate) fn relevance(text: &str, args: &mut Vec<Value>, scope: &Scope<'_>) -> Option<String> {
    apply::relevance(text, args, &mut Database(scope))
}

struct Database<'s, 'a>(&'s Scope<'a>);

impl apply::Space for Database<'_, '_> {
    fn filter(&mut self, filter: &ReadFilter, args: &mut Vec<Value>) -> String {
        let scope = self.0;
        let card = |criteria: CardCriteria<'_>, more: Option<&str>, args: &mut Vec<Value>| {
            let mut conditions = Vec::new();
            card_conditions("c", &criteria, args, &mut conditions);
            conditions.extend(more.map(str::to_owned));
            format!("({})", conditions.join(" and "))
        };
        let none = CardCriteria::default;
        match filter {
            ReadFilter::Frame(frame) => card(CardCriteria { frame, ..none() }, None, args),
            ReadFilter::Pendulum => "c.pendulum = 1".to_owned(),
            ReadFilter::Attribute(attribute) => card(
                CardCriteria {
                    attribute,
                    ..none()
                },
                None,
                args,
            ),
            ReadFilter::CardType(card_type) => card(
                CardCriteria {
                    card_type,
                    ..none()
                },
                None,
                args,
            ),
            ReadFilter::Subtype(subtype) => card(CardCriteria { subtype, ..none() }, None, args),
            ReadFilter::Level(b) => card(
                CardCriteria {
                    level: (b.min, b.max),
                    ..none()
                },
                Some("c.frame not in ('XYZ', 'LINK')"),
                args,
            ),
            ReadFilter::Rank(b) => card(
                CardCriteria {
                    frame: &[Frame::XYZ],
                    level: (b.min, b.max),
                    ..none()
                },
                None,
                args,
            ),
            ReadFilter::LinkRating(b) => card(
                CardCriteria {
                    frame: &[Frame::LINK],
                    level: (b.min, b.max),
                    ..none()
                },
                None,
                args,
            ),
            ReadFilter::Atk(b) => card(
                CardCriteria {
                    atk: (b.min, b.max),
                    ..none()
                },
                None,
                args,
            ),
            ReadFilter::Def(b) => card(
                CardCriteria {
                    def: (b.min, b.max),
                    ..none()
                },
                None,
                args,
            ),
            ReadFilter::Limit(limit) => card(CardCriteria { limit, ..none() }, None, args),
            ReadFilter::Rarity(rarities) => {
                let list = placeholders(
                    args,
                    rarities.iter().map(|r| Value::Text(r.as_str().into())),
                );
                match scope.set {
                    // The printing this result stands for, at one of these rarities.
                    Some(set) => format!(
                        "exists (select 1 from set_cards x where x.set_code = ?{set} and x.passcode = c.passcode
                                   and x.number = sp.number and x.rarity in ({list}))"
                    ),
                    None => format!(
                        "exists (select 1 from set_cards x where x.passcode = c.passcode and x.rarity in ({list}))"
                    ),
                }
            }
            ReadFilter::Price(b) | ReadFilter::Market(b) => {
                let price = match scope.set {
                    Some(set) => format!(
                        "(select p.trend_cents from card_prices p
                          where p.snapshot_id = {LATEST_SNAPSHOT} and p.passcode = c.passcode and p.set_code = ?{set}
                            and {NOT_REMOVED}
                          order by (p.version is not null), p.version, p.id_product limit 1)"
                    ),
                    None => format!(
                        "(select min(p.trend_cents) from card_prices p
                          where p.snapshot_id = {LATEST_SNAPSHOT} and p.passcode = c.passcode and {NOT_REMOVED})"
                    ),
                };
                format!("({price} is not null and {})", bounds(&price, b, args))
            }
            ReadFilter::Quantity(b) => bounds(scope.owned, b, args),
            ReadFilter::Ownership(crate::database::search::Ownership::Missing) => {
                format!("{} = 0", scope.owned)
            }
            ReadFilter::Ownership(_) => format!("{} > 0", scope.owned),
            // The search's set is the join that lists its printings.
            ReadFilter::Set(_) => "1".to_owned(),
            // Set apart by the reading: the Database has no copies to look at.
            ReadFilter::Language(_) | ReadFilter::Condition(_) | ReadFilter::Edition(_) => {
                "1".to_owned()
            }
        }
    }

    fn name(&mut self, expression: &str, args: &mut Vec<Value>) -> String {
        args.push(Value::Text(format!("name : ({expression})")));
        format!(
            "c.passcode in (select passcode from cards_fts where cards_fts match ?{} and lang in ('en', ?1))",
            args.len()
        )
    }
}
