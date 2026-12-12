//! Searching the collection: text, filters, multi-key sort, pagination, totals over every match.
//!
//! Rules:
//! * a purely numeric `q` is first an exact passcode: on a hit, every row of that passcode comes
//!   back as one page, filters and pagination ignored; on a miss, text search runs;
//! * text: the search syntax of [`crate::search_syntax`] — every word must match the start of a
//!   word of the name (AND), `OR` or `|` between alternatives, `"…"` for words in order, `-word`
//!   to exclude; accents and case ignored; one-letter words are ignored when another word
//!   remains, a lone one matches nothing; no upper bound on word length;
//! * the search assistant's request (`ask`, D26), read by [`crate::search_reading`], narrows
//!   further (`collection/ask.rs`); the page says how it was read;
//! * sort: any number of keys, values that can be absent sort last in both directions, a final
//!   tie-break on the id keeps pages stable; no sort → relevance with `q`, name otherwise.

use rusqlite::OptionalExtension;
use rusqlite::types::Value;
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::ask;
use crate::collection::model::{CARD_COLUMNS, CollectionCard};
use crate::collection::store;
use crate::error::{AppError, AppResult, FieldError};
use crate::prices::query::{LATEST_SNAPSHOT, MarketPrice, row_market, row_trend};
use crate::search_reading::{SearchReading, read_in};
use crate::search_syntax::fts_expression;
use crate::storage::Db;
use crate::vocabulary::{
    CardType, CollectionRarity, Condition, FilterScope, Frame, Language, Subtype,
};

pub const PAGE_SIZE_MAX: u32 = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CollectionSortField {
    Name,
    Set,
    Archetype,
    Rarity,
    Language,
    Condition,
    FirstEdition,
    Price,
    Quantity,
    Updated,
}

impl CollectionSortField {
    /// Expression and whether it can be absent (absent values always sort last). Rarity,
    /// language and condition sort in their vocabulary's order (common to rarest, FR first, best
    /// to worst), not alphabetically.
    fn column(self) -> (String, bool) {
        match self {
            Self::Name => ("c.name_sort".into(), false),
            Self::Set => ("c.set_code".into(), false),
            Self::Archetype => ("c.archetype".into(), true),
            Self::Rarity => (
                rank("c.rarity", RARITY_ORDER.iter().map(|r| r.as_str())),
                false,
            ),
            Self::Language => (
                rank("c.language", Language::ALL.iter().map(|l| l.as_str())),
                false,
            ),
            Self::Condition => (
                rank("c.condition", Condition::ALL.iter().map(|c| c.as_str())),
                false,
            ),
            Self::FirstEdition => ("c.first_edition".into(), false),
            Self::Price => ("c.price_cents".into(), false),
            Self::Quantity => ("c.quantity".into(), false),
            Self::Updated => ("c.updated_at".into(), false),
        }
    }
}

/// Rarities as a player reads them, common to rarest (the front's `RARITIES`, same order).
pub(crate) const RARITY_ORDER: &[CollectionRarity] = &[
    CollectionRarity::COMMON,
    CollectionRarity::RARE,
    CollectionRarity::SUPER_RARE,
    CollectionRarity::ULTRA_RARE,
    CollectionRarity::OVERFRAME_ULTRA_RARE,
    CollectionRarity::SECRET_RARE,
    CollectionRarity::ULTIMATE_RARE,
    CollectionRarity::GHOST_RARE,
    CollectionRarity::STARLIGHT_RARE,
    CollectionRarity::OVERFRAME_STARLIGHT_RARE,
    CollectionRarity::COLLECTOR_RARE,
    CollectionRarity::QUARTER_CENTURY_SECRET_RARE,
    CollectionRarity::PRISMATIC_SECRET_RARE,
    CollectionRarity::PLATINUM_RARE,
    CollectionRarity::PLATINUM_SECRET_RARE,
    CollectionRarity::GOLD_RARE,
    CollectionRarity::GOLD_SECRET_RARE,
    CollectionRarity::GOLD_GHOST_RARE,
    CollectionRarity::GRAND_MASTER_RARE,
    CollectionRarity::FOIL_RARE,
    CollectionRarity::UNKNOWN,
];

/// `case column when 'A' then 0 when 'B' then 1 … end`: a vocabulary's own order. The values are
/// the enum's constants, never user input.
fn rank<'a>(column: &str, values: impl Iterator<Item = &'a str>) -> String {
    let whens: String = values
        .enumerate()
        .map(|(i, v)| format!(" when '{v}' then {i}"))
        .collect();
    format!("(case {column}{whens} else 999 end)")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum SortDirection {
    Asc,
    Desc,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Sort<F> {
    pub field: F,
    pub direction: SortDirection,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct CollectionFilters {
    /// Set codes, case-insensitive.
    pub set: Vec<String>,
    /// Exact archetypes.
    pub archetype: Vec<String>,
    pub rarity: Vec<CollectionRarity>,
    pub language: Vec<Language>,
    pub condition: Vec<Condition>,
    /// `true`: first editions only. Absent or `false`: no filter .
    pub first_edition: Option<bool>,
    /// Words that must all start a word of the comment.
    pub comment: Option<String>,
    pub min_price_cents: Option<u32>,
    pub max_price_cents: Option<u32>,
    pub min_quantity: Option<u32>,
    pub max_quantity: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollectionQuery {
    pub q: Option<String>,
    /// The search assistant's request (D26), apart from `q`, which stays a name search.
    #[serde(default)]
    pub ask: Option<String>,
    pub page: u32,
    pub page_size: u32,
    #[serde(default)]
    pub sort: Vec<Sort<CollectionSortField>>,
    #[serde(default)]
    pub filters: CollectionFilters,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollectionPage {
    pub items: Vec<CollectionRow>,
    /// Matching rows (not copies).
    pub total_count: u32,
    pub page: u32,
    pub page_size: u32,
    pub total_pages: u32,
    /// Σ quantity over every matching row, not just this page.
    pub total_cards: u32,
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub declared_value_cents: i64,
    /// See [`crate::collection::cards::CollectionSummary::estimated_value_cents`].
    #[specta(type = u32)] // exported as a plain number; sums of cents stay far below 2^53
    pub estimated_value_cents: i64,
    /// How the assistant's request was read; `None` without a request.
    pub reading: Option<SearchReading>,
}

/// A row of the collection as the table shows it: the card and the market price of its printing.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CollectionRow {
    #[serde(flatten)]
    pub card: CollectionCard,
    /// Trend of this set's base printing in the latest price import (D10), if priced.
    pub market: Option<MarketPrice>,
    /// What the Database says the card is; `None` when it does not know the passcode.
    pub kind: Option<CardKind>,
}

/// A card's frame, type and abilities: the gallery's coloured edge and type line.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardKind {
    pub frame: Frame,
    pub card_type: Option<CardType>,
    pub subtypes: Vec<Subtype>,
}

/// The row reads as its card (`row.quantity`, `row.name`…).
impl std::ops::Deref for CollectionRow {
    type Target = CollectionCard;

    fn deref(&self) -> &CollectionCard {
        &self.card
    }
}

pub fn search(db: &Db, query: CollectionQuery) -> AppResult<CollectionPage> {
    if query.page_size == 0 || query.page_size > PAGE_SIZE_MAX {
        return Err(AppError::validation(format!(
            "pageSize must be between 1 and {PAGE_SIZE_MAX}"
        ))
        .with_fields(vec![FieldError::new("pageSize", "range")]));
    }
    db.read(|conn| {
        let collection_id = store::collection_id(conn)?;
        let q = query.q.as_deref().map(str::trim).filter(|q| !q.is_empty());
        let ask = Ask::read(conn, query.ask.as_deref())?;
        let reading = ask.as_ref().map(|a| a.reading.clone());

        if let Some(passcode) = q.and_then(|q| q.parse::<u32>().ok()) {
            let rows = store::by_passcode(conn, &collection_id, passcode)?;
            if !rows.is_empty() {
                return Ok(CollectionPage { reading, ..single_page(conn, rows)? });
            }
        }

        let Some(Matching { sql, mut args, ranked }) =
            matching(&collection_id, q, ask.as_ref(), &query.filters)
        else {
            return Ok(CollectionPage { reading, ..empty_page(&query) });
        };
        let trend = row_trend(LATEST_SNAPSHOT);
        let (total_count, total_cards, declared, estimated): (u32, u32, i64, i64) = conn.query_row(
            &format!(
                "select count(*), coalesce(sum(c.quantity), 0), coalesce(sum(c.quantity * c.price_cents), 0),
                        coalesce(sum(c.quantity * coalesce({trend}, c.price_cents)), 0){sql}"
            ),
            rusqlite::params_from_iter(args.iter()),
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )?;

        // The request's own relevance orders by default: its argument is the page query's only.
        let ask_order = ask.as_ref().and_then(|a| ask::relevance(&a.text, &mut args));
        let order = order_by(&query.sort, ranked, ask_order.as_deref());
        args.push(Value::Integer(query.page_size.into()));
        let limit = args.len();
        args.push(Value::Integer(i64::from(query.page) * i64::from(query.page_size)));
        let offset = args.len();
        let columns = CARD_COLUMNS.split(", ").map(|c| format!("c.{c}")).collect::<Vec<_>>().join(", ");
        let mut statement =
            conn.prepare(&format!("select {columns}{sql} order by {order} limit ?{limit} offset ?{offset}"))?;
        let cards = statement
            .query_map(rusqlite::params_from_iter(args.iter()), CollectionCard::from_row)?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(CollectionPage {
            items: with_market(conn, cards)?,
            total_count,
            page: query.page,
            page_size: query.page_size,
            total_pages: total_count.div_ceil(query.page_size),
            total_cards,
            declared_value_cents: declared,
            estimated_value_cents: estimated,
            reading,
        })
    })
}

/// The assistant's request and how it was read.
pub(crate) struct Ask {
    text: String,
    reading: SearchReading,
}

impl Ask {
    /// `None` without a request.
    pub(crate) fn read(conn: &rusqlite::Connection, ask: Option<&str>) -> AppResult<Option<Self>> {
        let Some(text) = ask.map(str::trim).filter(|a| !a.is_empty()) else {
            return Ok(None);
        };
        Ok(Some(Self {
            reading: read_in(conn, text, FilterScope::COLLECTION)?,
            text: text.to_owned(),
        }))
    }
}

/// What [`matching`] gives a search.
pub(crate) struct Matching {
    /// `from … where …`, `c` aliasing `collection_cards`.
    pub sql: String,
    pub args: Vec<Value>,
    /// The FTS table is joined: `q`'s relevance can order.
    pub ranked: bool,
}

/// `from … where …` (`c` aliases `collection_cards`) and its arguments for every row a search
/// matches, whatever the page: an owned passcode typed as `q`, as [`search`] reads it, or the text
/// and filters. `None` when the text can match nothing.
pub(crate) fn rows_matching(
    conn: &rusqlite::Connection,
    q: Option<&str>,
    ask: Option<&str>,
    filters: &CollectionFilters,
) -> AppResult<Option<(String, Vec<Value>)>> {
    let collection_id = store::collection_id(conn)?;
    let q = q.map(str::trim).filter(|q| !q.is_empty());
    if let Some(passcode) = q.and_then(|q| q.parse::<u32>().ok())
        && !store::by_passcode(conn, &collection_id, passcode)?.is_empty()
    {
        return Ok(Some((
            " from collection_cards c where c.collection_id = ?1 and c.passcode = ?2".to_owned(),
            vec![Value::Text(collection_id), Value::Integer(passcode.into())],
        )));
    }
    let ask = Ask::read(conn, ask)?;
    Ok(matching(&collection_id, q, ask.as_ref(), filters).map(|m| (m.sql, m.args)))
}

/// `from … where …` and its arguments for the rows a search matches — text, assistant's request
/// and filters, not the numeric passcode shortcut. `None` when the text or the request can match
/// nothing.
pub(crate) fn matching(
    collection_id: &str,
    q: Option<&str>,
    ask: Option<&Ask>,
    filters: &CollectionFilters,
) -> Option<Matching> {
    let mut sql = String::from(" from collection_cards c");
    let mut args: Vec<Value> = vec![Value::Text(collection_id.to_owned())];
    let mut conditions = vec!["c.collection_id = ?1".to_owned()];

    let text = full_text(q, filters.comment.as_deref());
    let ranked = match &text {
        FullText::None => false,
        FullText::NoMatch => return None,
        FullText::Match(expression) => {
            sql.push_str(" join collection_cards_fts on collection_cards_fts.rowid = c.rowid");
            args.push(Value::Text(expression.clone()));
            conditions.push(format!("collection_cards_fts match ?{}", args.len()));
            q.is_some()
        }
    };

    let f = filters;
    let upper: Vec<String> = f.set.iter().map(|s| s.trim().to_uppercase()).collect();
    any_of(
        &mut conditions,
        &mut args,
        "c.set_code",
        upper.into_iter().map(Value::Text),
    );
    any_of(
        &mut conditions,
        &mut args,
        "c.archetype",
        f.archetype.iter().cloned().map(Value::Text),
    );
    any_of(
        &mut conditions,
        &mut args,
        "c.rarity",
        f.rarity.iter().map(|v| Value::Text(v.as_str().into())),
    );
    any_of(
        &mut conditions,
        &mut args,
        "c.language",
        f.language.iter().map(|v| Value::Text(v.as_str().into())),
    );
    any_of(
        &mut conditions,
        &mut args,
        "c.condition",
        f.condition.iter().map(|v| Value::Text(v.as_str().into())),
    );
    if f.first_edition == Some(true) {
        conditions.push("c.first_edition = 1".into());
    }
    for (column, op, bound) in [
        ("c.price_cents", ">=", f.min_price_cents),
        ("c.price_cents", "<=", f.max_price_cents),
        ("c.quantity", ">=", f.min_quantity),
        ("c.quantity", "<=", f.max_quantity),
    ] {
        if let Some(bound) = bound {
            args.push(Value::Integer(bound.into()));
            conditions.push(format!("{column} {op} ?{}", args.len()));
        }
    }
    if let Some(ask) = ask {
        conditions.push(ask::condition(&ask.reading, &ask.text, &mut args)?);
    }
    sql.push_str(" where ");
    sql.push_str(&conditions.join(" and "));
    Some(Matching { sql, args, ranked })
}

fn with_market(
    conn: &rusqlite::Connection,
    cards: Vec<CollectionCard>,
) -> AppResult<Vec<CollectionRow>> {
    cards
        .into_iter()
        .map(|card| {
            Ok(CollectionRow {
                market: row_market(conn, &card.set, card.passcode, card.rarity)?,
                kind: card_kind(conn, card.passcode)?,
                card,
            })
        })
        .collect()
}

fn card_kind(conn: &rusqlite::Connection, passcode: u32) -> AppResult<Option<CardKind>> {
    Ok(conn
        .query_row(
            "select frame, type, (select group_concat(subtype) from card_subtypes s where s.passcode = c.passcode)
             from cards c where c.passcode = ?1",
            [passcode],
            |row| {
                let subtypes: Option<String> = row.get(2)?;
                Ok(CardKind {
                    frame: row.get(0)?,
                    card_type: row.get(1)?,
                    subtypes: subtypes
                        .iter()
                        .flat_map(|s| s.split(','))
                        .filter_map(Subtype::parse)
                        .collect(),
                })
            },
        )
        .optional()?)
}

fn any_of(
    conditions: &mut Vec<String>,
    args: &mut Vec<Value>,
    column: &str,
    values: impl Iterator<Item = Value>,
) {
    let mut placeholders = Vec::new();
    for value in values {
        args.push(value);
        placeholders.push(format!("?{}", args.len()));
    }
    if !placeholders.is_empty() {
        conditions.push(format!("{column} in ({})", placeholders.join(", ")));
    }
}

fn order_by(sort: &[Sort<CollectionSortField>], ranked: bool, ask_order: Option<&str>) -> String {
    let mut keys = Vec::new();
    if sort.is_empty() {
        keys.extend(ask_order.map(str::to_owned));
        keys.push(if ranked {
            "bm25(collection_cards_fts)".to_owned()
        } else {
            "c.name_sort asc".to_owned()
        });
    }
    for Sort { field, direction } in sort {
        let (column, nullable) = field.column();
        if nullable {
            keys.push(format!("({column} is null) asc"));
        }
        keys.push(format!(
            "{column} {}",
            if *direction == SortDirection::Desc {
                "desc"
            } else {
                "asc"
            }
        ));
    }
    keys.push("c.id asc".into());
    keys.join(", ")
}

fn single_page(
    conn: &rusqlite::Connection,
    cards: Vec<CollectionCard>,
) -> AppResult<CollectionPage> {
    let items = with_market(conn, cards)?;
    let total_count = items.len() as u32;
    let declared = items
        .iter()
        .map(|r| i64::from(r.card.quantity) * i64::from(r.card.price_cents))
        .sum();
    let estimated = items
        .iter()
        .map(|r| {
            let unit = r
                .market
                .as_ref()
                .and_then(|m| m.trend_cents)
                .unwrap_or(r.card.price_cents);
            i64::from(r.card.quantity) * i64::from(unit)
        })
        .sum();
    Ok(CollectionPage {
        total_cards: items.iter().map(|r| r.card.quantity).sum(),
        total_count,
        page: 0,
        page_size: total_count,
        total_pages: 1,
        declared_value_cents: declared,
        estimated_value_cents: estimated,
        items,
        reading: None,
    })
}

fn empty_page(query: &CollectionQuery) -> CollectionPage {
    CollectionPage {
        items: Vec::new(),
        total_count: 0,
        page: query.page,
        page_size: query.page_size,
        total_pages: 0,
        total_cards: 0,
        declared_value_cents: 0,
        estimated_value_cents: 0,
        reading: None,
    }
}

pub(crate) enum FullText {
    /// No text criterion at all.
    None,
    /// A criterion that can match nothing (only one-letter words).
    NoMatch,
    Match(String),
}

/// Builds one FTS5 expression for the name search and the comment filter together (one MATCH per
/// table and query), each in the search bar's syntax ([`crate::search_syntax`]).
fn full_text(q: Option<&str>, comment: Option<&str>) -> FullText {
    let mut parts = Vec::new();
    for (column, text) in [("name", q), ("comment", comment)] {
        let Some(text) = text.map(str::trim).filter(|t| !t.is_empty()) else {
            continue;
        };
        match fts_expression(text) {
            Some(expression) => parts.push(format!("{column} : ({expression})")),
            None => return FullText::NoMatch,
        }
    }
    if parts.is_empty() {
        FullText::None
    } else {
        FullText::Match(parts.join(" AND "))
    }
}
