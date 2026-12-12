//! The search assistant in the collection (D26): a request read by [`crate::search_reading`],
//! turned into one SQL condition on `collection_cards c`.
//!
//! - nothing understood: the request is a name search, as the search bar's text;
//! - R1 and filters only (comparisons, values after their cue): applied as they are;
//! - R2/R4: each other part is its filter or its words in the name, the words left in the name;
//! - R3 (`together`): all the parts as filters, or all their words in the name.
//!
//! What the card is (frame, attribute, level…) is read from the Database through the row's
//! passcode: a row the Database does not know matches such a filter by its name only.

use rusqlite::types::Value;

use crate::database::criteria::{CardCriteria, card_conditions, placeholders};
use crate::prices::query::{LATEST_SNAPSHOT, row_trend};
use crate::search_reading::{Bounds, Edition, ReadFilter, SearchReading};
use crate::search_syntax::fts_expression;
use crate::vocabulary::Frame;

/// The condition the request puts on `c`, its arguments pushed onto `args`; `None` when it can
/// match nothing (a request with nothing to search, like `> 5`).
pub(crate) fn condition(
    reading: &SearchReading,
    text: &str,
    args: &mut Vec<Value>,
) -> Option<String> {
    if reading.parts.is_empty() {
        return fts_expression(text).map(|expression| name_match(&expression, args));
    }
    let mut all: Vec<String> = Vec::new();
    for part in reading.parts.iter().filter(|p| p.only_filter) {
        all.push(filter(&part.filter, args));
    }
    if let Some(name) = &reading.name
        && let Some(words) = name_condition(name, args)
    {
        all.push(words);
    }
    let either: Vec<_> = reading.parts.iter().filter(|p| !p.only_filter).collect();
    if reading.together {
        let filters: Vec<String> = either.iter().map(|p| filter(&p.filter, args)).collect();
        let words: Vec<&str> = either.iter().map(|p| p.text.as_str()).collect();
        let named = fts_expression(&words.join(" ")).map(|e| name_match(&e, args));
        all.push(match named {
            Some(named) => format!("(({}) or {named})", filters.join(" and ")),
            None => format!("({})", filters.join(" and ")),
        });
    } else {
        for part in either {
            let filtered = filter(&part.filter, args);
            all.push(match fts_expression(&part.text) {
                Some(e) => format!("({filtered} or {})", name_match(&e, args)),
                None => filtered,
            });
        }
    }
    Some(if all.is_empty() {
        "1".to_owned()
    } else {
        all.join(" and ")
    })
}

/// Order first the rows whose name the whole request finds, as the search bar would.
pub(crate) fn relevance(text: &str, args: &mut Vec<Value>) -> Option<String> {
    fts_expression(text).map(|e| format!("({}) desc", name_match(&e, args)))
}

fn name_match(expression: &str, args: &mut Vec<Value>) -> String {
    args.push(Value::Text(format!("name : ({expression})")));
    format!(
        "c.rowid in (select rowid from collection_cards_fts where collection_cards_fts match ?{})",
        args.len()
    )
}

/// The words left for the name: searched as the search bar's syntax; exclusions alone (`-blanc`,
/// nothing else to search) only exclude.
fn name_condition(name: &str, args: &mut Vec<Value>) -> Option<String> {
    if let Some(expression) = fts_expression(name) {
        return Some(name_match(&expression, args));
    }
    let excluded: Vec<&str> = name
        .split_whitespace()
        .filter_map(|word| word.strip_prefix('-'))
        .collect();
    fts_expression(&excluded.join(" ")).map(|e| format!("not {}", name_match(&e, args)))
}

fn filter(filter: &ReadFilter, args: &mut Vec<Value>) -> String {
    let texts = |values: Vec<&str>, args: &mut Vec<Value>| {
        placeholders(args, values.into_iter().map(|v| Value::Text(v.to_owned())))
    };
    match filter {
        ReadFilter::Frame(frames) => card(
            CardCriteria {
                frame: frames,
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Pendulum => card(CardCriteria::default(), Some("k.pendulum = 1"), args),
        ReadFilter::Attribute(attributes) => card(
            CardCriteria {
                attribute: attributes,
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::CardType(types) => card(
            CardCriteria {
                card_type: types,
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Subtype(subtypes) => card(
            CardCriteria {
                subtype: subtypes,
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Level(b) => card(
            CardCriteria {
                level: (b.min, b.max),
                ..Default::default()
            },
            Some("k.frame not in ('XYZ', 'LINK')"),
            args,
        ),
        ReadFilter::Rank(b) => card(
            CardCriteria {
                frame: &[Frame::XYZ],
                level: (b.min, b.max),
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::LinkRating(b) => card(
            CardCriteria {
                frame: &[Frame::LINK],
                level: (b.min, b.max),
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Atk(b) => card(
            CardCriteria {
                atk: (b.min, b.max),
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Def(b) => card(
            CardCriteria {
                def: (b.min, b.max),
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Limit(limits) => card(
            CardCriteria {
                limit: limits,
                ..Default::default()
            },
            None,
            args,
        ),
        ReadFilter::Language(values) => {
            format!(
                "c.language in ({})",
                texts(values.iter().map(|v| v.as_str()).collect(), args)
            )
        }
        ReadFilter::Condition(values) => {
            format!(
                "c.condition in ({})",
                texts(values.iter().map(|v| v.as_str()).collect(), args)
            )
        }
        ReadFilter::Rarity(values) => {
            format!(
                "c.rarity in ({})",
                texts(values.iter().map(|v| v.as_str()).collect(), args)
            )
        }
        ReadFilter::Set(codes) => {
            format!(
                "c.set_code in ({})",
                texts(codes.iter().map(String::as_str).collect(), args)
            )
        }
        ReadFilter::Edition(Edition::First) => "c.first_edition = 1".to_owned(),
        ReadFilter::Edition(Edition::Unlimited) => "c.first_edition = 0".to_owned(),
        ReadFilter::Price(b) => bounds("c.price_cents", b, args),
        ReadFilter::Market(b) => {
            let trend = row_trend(LATEST_SNAPSHOT);
            format!("({trend} is not null and {})", bounds(&trend, b, args))
        }
        ReadFilter::Quantity(b) => bounds("c.quantity", b, args),
        // Every row is owned: possession is said, never applied here.
        ReadFilter::Ownership(_) => "1".to_owned(),
    }
}

/// What the card of the row is, through its passcode.
fn card(criteria: CardCriteria<'_>, more: Option<&str>, args: &mut Vec<Value>) -> String {
    let mut conditions = Vec::new();
    card_conditions("k", &criteria, args, &mut conditions);
    conditions.extend(more.map(str::to_owned));
    format!(
        "exists (select 1 from cards k where k.passcode = c.passcode and {})",
        conditions.join(" and ")
    )
}

fn bounds(expression: &str, b: &Bounds, args: &mut Vec<Value>) -> String {
    let mut sides = Vec::new();
    for (op, bound) in [(">=", b.min), ("<=", b.max)] {
        if let Some(bound) = bound {
            args.push(Value::Integer(bound.into()));
            sides.push(format!("{expression} {op} ?{}", args.len()));
        }
    }
    if sides.is_empty() {
        "1".to_owned()
    } else {
        format!("({})", sides.join(" and "))
    }
}
