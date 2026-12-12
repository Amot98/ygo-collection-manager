//! What a card is — banlist, frame, attribute, type, abilities, archetype, Extra deck, level,
//! ATK, DEF — as SQL conditions on a `cards` row, written once for every search that filters
//! cards: the Database's filters, and the collection's rows through their passcode.

use rusqlite::types::Value;

use crate::database::search::DatabaseFilters;
use crate::vocabulary::{Attribute, CardType, Frame, Subtype};

/// Values of one dimension match any of them; dimensions all apply. Bounds are inclusive.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct CardCriteria<'a> {
    /// 0 forbidden, 1 limited, 2 semi-limited, 3 unlimited.
    pub limit: &'a [u8],
    pub frame: &'a [Frame],
    pub attribute: &'a [Attribute],
    pub card_type: &'a [CardType],
    pub archetype: &'a [String],
    pub subtype: &'a [Subtype],
    pub extra: Option<bool>,
    pub level: (Option<i32>, Option<i32>),
    pub atk: (Option<i32>, Option<i32>),
    pub def: (Option<i32>, Option<i32>),
}

impl<'a> From<&'a DatabaseFilters> for CardCriteria<'a> {
    fn from(f: &'a DatabaseFilters) -> Self {
        Self {
            limit: &f.limit,
            frame: &f.frame,
            attribute: &f.attribute,
            card_type: &f.card_type,
            archetype: &f.archetype,
            subtype: &f.subtype,
            extra: f.extra,
            level: (f.min_level, f.max_level),
            atk: (f.min_atk, f.max_atk),
            def: (f.min_def, f.max_def),
        }
    }
}

/// Appends to `conditions` what `criteria` ask of the `cards` row aliased `card`, its values
/// numbered after those already in `args`.
pub(crate) fn card_conditions(
    card: &str,
    criteria: &CardCriteria<'_>,
    args: &mut Vec<Value>,
    conditions: &mut Vec<String>,
) {
    let mut any = |column: &str, values: Vec<Value>, args: &mut Vec<Value>| {
        if !values.is_empty() {
            let list = placeholders(args, values.into_iter());
            conditions.push(format!("{card}.{column} in ({list})"));
        }
    };
    let text = |value: &str| Value::Text(value.to_owned());
    any(
        "ban_tcg",
        criteria
            .limit
            .iter()
            .map(|l| Value::Integer((*l).into()))
            .collect(),
        args,
    );
    any(
        "frame",
        criteria.frame.iter().map(|v| text(v.as_str())).collect(),
        args,
    );
    any(
        "attribute",
        criteria
            .attribute
            .iter()
            .map(|v| text(v.as_str()))
            .collect(),
        args,
    );
    any(
        "type",
        criteria
            .card_type
            .iter()
            .map(|v| text(v.as_str()))
            .collect(),
        args,
    );
    any(
        "archetype",
        criteria
            .archetype
            .iter()
            .cloned()
            .map(Value::Text)
            .collect(),
        args,
    );
    if !criteria.subtype.is_empty() {
        let list = placeholders(args, criteria.subtype.iter().map(|v| text(v.as_str())));
        conditions.push(format!(
            "exists (select 1 from card_subtypes s where s.passcode = {card}.passcode and s.subtype in ({list}))"
        ));
    }
    if let Some(extra) = criteria.extra {
        args.push(Value::Integer(extra.into()));
        conditions.push(format!("{card}.extra = ?{}", args.len()));
    }
    for (column, (min, max)) in [
        ("level", criteria.level),
        ("atk", criteria.atk),
        ("def", criteria.def),
    ] {
        for (op, bound) in [(">=", min), ("<=", max)] {
            if let Some(bound) = bound {
                args.push(Value::Integer(bound.into()));
                // An ATK or DEF of « ? » (stored -1) is no value: a range never matches it.
                let known = if column == "level" {
                    String::new()
                } else {
                    format!("{card}.{column} >= 0 and ")
                };
                conditions.push(format!("{known}{card}.{column} {op} ?{}", args.len()));
            }
        }
    }
}

/// `?n, ?n+1…` for `values`, pushed onto `args`.
pub(crate) fn placeholders(args: &mut Vec<Value>, values: impl Iterator<Item = Value>) -> String {
    let mut list = Vec::new();
    for value in values {
        args.push(value);
        list.push(format!("?{}", args.len()));
    }
    list.join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conditions_name_the_alias_given_and_number_after_the_arguments_already_there() {
        let subtype = [Subtype::TUNER];
        let frame = [Frame::SYNCHRO];
        let criteria = CardCriteria {
            frame: &frame,
            subtype: &subtype,
            atk: (Some(2500), None),
            ..Default::default()
        };
        let mut args = vec![Value::Text("collection".into())];
        let mut conditions = Vec::new();
        card_conditions("k", &criteria, &mut args, &mut conditions);
        assert_eq!(
            conditions,
            [
                "k.frame in (?2)",
                "exists (select 1 from card_subtypes s where s.passcode = k.passcode and s.subtype in (?3))",
                "k.atk >= 0 and k.atk >= ?4",
            ]
        );
        assert_eq!(args.len(), 4);
    }

    #[test]
    fn no_criteria_no_condition() {
        let mut args = Vec::new();
        let mut conditions = Vec::new();
        card_conditions("c", &CardCriteria::default(), &mut args, &mut conditions);
        assert!(conditions.is_empty() && args.is_empty());
    }
}
