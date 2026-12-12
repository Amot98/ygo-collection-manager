//! A reading turned into one SQL condition, by rules R1–R4, whatever the space: each space says
//! how one filter reads (`filter`) and how its names are searched (`name`, given an FTS5
//! expression of the search syntax).
//!
//! - nothing understood: the request is a name search, as the search bar's text;
//! - filters only (comparisons, values after their cue): applied as they are;
//! - R2/R4: each other part is its filter or its words in the name, the words left in the name;
//! - R3 (`together`): all the parts as filters, or all their words in the name.

use rusqlite::types::Value;

use crate::search_reading::{ReadFilter, SearchReading};
use crate::search_syntax::fts_expression;

/// How a space reads one filter, and searches its names, its arguments pushed onto `args`.
pub(crate) trait Space {
    fn filter(&mut self, filter: &ReadFilter, args: &mut Vec<Value>) -> String;
    fn name(&mut self, expression: &str, args: &mut Vec<Value>) -> String;
}

/// The condition the request puts on a row; `None` when it can match nothing (nothing to
/// search, like `> 5`).
pub(crate) fn condition(
    reading: &SearchReading,
    text: &str,
    args: &mut Vec<Value>,
    space: &mut dyn Space,
) -> Option<String> {
    if reading.parts.is_empty() {
        return fts_expression(text).map(|expression| space.name(&expression, args));
    }
    let mut all: Vec<String> = Vec::new();
    for part in reading.parts.iter().filter(|p| p.only_filter) {
        all.push(space.filter(&part.filter, args));
    }
    if let Some(name) = &reading.name
        && let Some(words) = name_condition(name, args, space)
    {
        all.push(words);
    }
    let either: Vec<_> = reading.parts.iter().filter(|p| !p.only_filter).collect();
    if reading.together {
        let filters: Vec<String> = either
            .iter()
            .map(|p| space.filter(&p.filter, args))
            .collect();
        let words: Vec<&str> = either.iter().map(|p| p.text.as_str()).collect();
        let named = fts_expression(&words.join(" ")).map(|e| space.name(&e, args));
        all.push(match named {
            Some(named) => format!("(({}) or {named})", filters.join(" and ")),
            None => format!("({})", filters.join(" and ")),
        });
    } else {
        for part in either {
            let filtered = space.filter(&part.filter, args);
            all.push(match fts_expression(&part.text) {
                Some(e) => format!("({filtered} or {})", space.name(&e, args)),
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
pub(crate) fn relevance(
    text: &str,
    args: &mut Vec<Value>,
    space: &mut dyn Space,
) -> Option<String> {
    fts_expression(text).map(|e| format!("({}) desc", space.name(&e, args)))
}

/// The words left for the name: searched as the search bar's syntax; exclusions alone (`-blanc`,
/// nothing else to search) only exclude.
fn name_condition(name: &str, args: &mut Vec<Value>, space: &mut dyn Space) -> Option<String> {
    if let Some(expression) = fts_expression(name) {
        return Some(space.name(&expression, args));
    }
    let excluded: Vec<&str> = name
        .split_whitespace()
        .filter_map(|word| word.strip_prefix('-'))
        .collect();
    fts_expression(&excluded.join(" ")).map(|e| format!("not {}", space.name(&e, args)))
}

/// `(expression >= ?n and expression <= ?m)`; `1` without a bound.
pub(crate) fn bounds(
    expression: &str,
    b: &crate::search_reading::Bounds,
    args: &mut Vec<Value>,
) -> String {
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
