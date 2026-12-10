//! Reading the Database: search, autocompletion, one card in detail, sets, archetypes.
//!
//! Text rules are the collection's (passcode first, then the search syntax of
//! [`crate::search_syntax`], accents ignored), over the English name **and** the requested
//! language's, the latter weighing double; a query that is one quoted block, `"Dark Magician"`, is
//! an exact name. Names, descriptions and pendulum texts come in the
//! requested language and fall back to English field by field.
//!
//! With a set filter, results are that set's *printings* (one per collector number, with the
//! rarities it was printed in), and rarity and ownership filters
//! apply to that set.

use rusqlite::types::Value;
use rusqlite::{Connection, OptionalExtension, Row, params_from_iter};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::cards::CardOwnership;
use crate::collection::search::{Sort, SortDirection};
use crate::collection::{cards, store as collection_store};
use crate::database::model::Card;
use crate::error::{AppError, AppResult, FieldError};
use crate::prices::query::{PrintingPrice, best_prices_in};
use crate::search_syntax::fts_expression;
use crate::settings::CardLanguage;
use crate::storage::Db;
use crate::vocabulary::{Attribute, CardType, DatabaseRarity, Frame, Subtype};

pub const PAGE_SIZE_MAX: u32 = 100;
pub const SUGGESTIONS_MAX: u32 = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DatabaseSortField {
    Name,
    Archetype,
    Level,
    Atk,
    Def,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Ownership {
    Any,
    Owned,
    Missing,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", default)]
pub struct DatabaseFilters {
    /// A set code: results become that set's printings.
    pub set: Option<String>,
    /// Requires `set`.
    pub rarity: Vec<DatabaseRarity>,
    /// Copies of that set only with `set`, of every printing without (the deck builder's
    /// « Possédées uniquement »).
    pub ownership: Option<Ownership>,
    /// 0 forbidden, 1 limited, 2 semi-limited, 3 unlimited.
    pub limit: Vec<u8>,
    pub frame: Vec<Frame>,
    pub attribute: Vec<Attribute>,
    pub card_type: Vec<CardType>,
    /// Any of these.
    pub subtype: Vec<Subtype>,
    pub archetype: Vec<String>,
    pub extra: Option<bool>,
    pub min_level: Option<i32>,
    pub max_level: Option<i32>,
    pub min_atk: Option<i32>,
    pub max_atk: Option<i32>,
    pub min_def: Option<i32>,
    pub max_def: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseQuery {
    pub q: Option<String>,
    pub lang: CardLanguage,
    pub page: u32,
    pub page_size: u32,
    #[serde(default)]
    pub sort: Vec<Sort<DatabaseSortField>>,
    #[serde(default)]
    pub filters: DatabaseFilters,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SetPrinting {
    pub set: String,
    pub number: String,
    pub rarities: Vec<DatabaseRarity>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseItem {
    pub card: Card,
    /// Printings across every set.
    pub printings_count: u32,
    /// With a set filter: the printing this result stands for.
    pub printing: Option<SetPrinting>,
    /// Copies owned (of this set only, with a set filter).
    pub owned: u32,
    /// The market price shown with the card: the set's base printing with a set filter, the
    /// cheapest printing otherwise (« dès X € »). `None` when unpriced.
    pub price: Option<PrintingPrice>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseResults {
    pub items: Vec<DatabaseItem>,
    pub total_count: u32,
    pub page: u32,
    pub page_size: u32,
    pub total_pages: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardSuggestion {
    pub passcode: u32,
    pub name: String,
    pub frame: Frame,
    pub attribute: Option<Attribute>,
    pub card_type: Option<CardType>,
    pub printings_count: u32,
    pub owned: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardPrinting {
    pub set: String,
    pub set_name: String,
    pub release_date: Option<String>,
    pub number: String,
    pub rarity: DatabaseRarity,
    /// Added by the user, upstream not listing it (`database/corrections.rs`).
    pub added: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct CardDetail {
    pub card: Card,
    /// Newest set first, the user's corrections applied.
    pub printings: Vec<CardPrinting>,
    /// The printings the user removed, which imports no longer bring back; adding one restores it.
    pub removed_printings: Vec<CardPrinting>,
    pub ownership: CardOwnership,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SetSummary {
    pub code: String,
    pub name: String,
    pub total_cards: u32,
    pub release_date: Option<String>,
}

pub(crate) const CARD_COLUMNS: &str =
    "c.passcode, coalesce(t.name, c.name), coalesce(t.description, c.description),
    coalesce(t.pendulum_text, c.pendulum_text), c.frame, c.attribute, c.type, c.level, c.atk, c.def,
    c.ban_tcg, c.extra, c.archetype,
    (select group_concat(subtype) from card_subtypes s where s.passcode = c.passcode),
    (select count(*) from set_cards sc where sc.passcode = c.passcode),
    c.pendulum, coalesce((select g.points from genesys_points g where g.passcode = c.passcode), 0)";

/// Where [`read_card`]'s columns end: queries append theirs from this index.
pub(crate) const AFTER_CARD: usize = 17;

pub(crate) fn read_card(row: &Row<'_>) -> rusqlite::Result<(Card, u32)> {
    let subtypes: Option<String> = row.get(13)?;
    Ok((
        Card {
            passcode: row.get(0)?,
            name: row.get(1)?,
            description: row.get(2)?,
            pendulum_text: row.get(3)?,
            frame: row.get(4)?,
            attribute: row.get(5)?,
            card_type: row.get(6)?,
            subtypes: subtypes
                .iter()
                .flat_map(|s| s.split(','))
                .filter_map(Subtype::parse)
                .collect(),
            level: row.get(7)?,
            atk: row.get(8)?,
            def: row.get(9)?,
            limit: row.get(10)?,
            extra: row.get(11)?,
            pendulum: row.get(15)?,
            archetype: row.get(12)?,
            genesys_points: row.get(16)?,
        },
        row.get(14)?,
    ))
}

pub fn search(db: &Db, query: DatabaseQuery) -> AppResult<DatabaseResults> {
    if query.page_size == 0 || query.page_size > PAGE_SIZE_MAX {
        return Err(AppError::validation(format!(
            "pageSize must be between 1 and {PAGE_SIZE_MAX}"
        ))
        .with_fields(vec![FieldError::new("pageSize", "range")]));
    }
    let f = &query.filters;
    let set = f
        .set
        .as_deref()
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty());
    if set.is_none() && !f.rarity.is_empty() {
        return Err(AppError::validation("the rarity filter needs a set")
            .with_fields(vec![FieldError::new("set", "required")]));
    }
    db.read(|conn| {
        let lang = query.lang.code();
        let collection_id = collection_store::collection_id(conn)?;
        let q = query.q.as_deref().map(str::trim).filter(|q| !q.is_empty());

        if let Some(passcode) = q.and_then(|q| q.parse::<u32>().ok())
            && let Some(item) = by_passcode(conn, &collection_id, passcode, lang)?
        {
            let items = with_prices(conn, vec![item], None)?;
            return Ok(DatabaseResults { items, total_count: 1, page: 0, page_size: 1, total_pages: 1 });
        }

        let mut args: Vec<Value> = vec![Value::Text(lang.into()), Value::Text(collection_id.clone())];
        let mut from = String::new();
        let mut with = String::new();
        let mut conditions: Vec<String> = Vec::new();
        let mut ranked = false;

        if let Some(q) = q {
            if let Some(exact) = exact_name(q) {
                args.push(Value::Text(exact));
                let n = args.len();
                conditions.push(format!("(c.name_sort = fold(?{n}) or t.name_sort = fold(?{n}))"));
            } else {
                let Some(terms) = fts_expression(q) else { return Ok(empty(&query)) };
                args.push(Value::Text(format!("name : ({terms})")));
                let n = args.len();
                // bm25() cannot run inside an aggregate, and SQLite would flatten a plain subquery
                // into one: rank every row in a materialised CTE, then keep each card's best.
                with = format!(
                    "with ranked as materialized (
                       select passcode, bm25(cards_fts) * case when lang = ?1 then 2.0 else 1.0 end as rank
                       from cards_fts where cards_fts match ?{n} and lang in ('en', ?1)),
                     hits as (select passcode, min(rank) as rank from ranked group by passcode) "
                );
                from.push_str(" join hits on hits.passcode = c.passcode");
                ranked = true;
            }
        }

        let owned_expr = match &set {
            Some(code) => {
                args.push(Value::Text(code.clone()));
                let n = args.len();
                let mut having = String::new();
                if !f.rarity.is_empty() {
                    let list = placeholders(&mut args, f.rarity.iter().map(|r| Value::Text(r.as_str().into())));
                    having = format!(" having sum(rarity in ({list})) > 0");
                }
                from.push_str(&format!(
                    " join (select passcode, number, group_concat(distinct rarity) as rarities
                            from set_cards where set_code = ?{n} group by passcode, number{having}) sp
                       on sp.passcode = c.passcode"
                ));
                format!(
                    "(select coalesce(sum(quantity), 0) from collection_cards o
                      where o.collection_id = ?2 and o.passcode = c.passcode and o.set_code = ?{n})"
                )
            }
            None => "(select coalesce(sum(quantity), 0) from collection_cards o
                      where o.collection_id = ?2 and o.passcode = c.passcode)"
                .to_owned(),
        };
        match f.ownership {
            Some(Ownership::Owned) => conditions.push(format!("{owned_expr} > 0")),
            Some(Ownership::Missing) => conditions.push(format!("{owned_expr} = 0")),
            _ => {}
        }

        let mut any = |column: &str, values: Vec<Value>, args: &mut Vec<Value>| {
            if !values.is_empty() {
                let list = placeholders(args, values.into_iter());
                conditions.push(format!("{column} in ({list})"));
            }
        };
        any("c.ban_tcg", f.limit.iter().map(|l| Value::Integer((*l).into())).collect(), &mut args);
        any("c.frame", f.frame.iter().map(|v| Value::Text(v.as_str().into())).collect(), &mut args);
        any("c.attribute", f.attribute.iter().map(|v| Value::Text(v.as_str().into())).collect(), &mut args);
        any("c.type", f.card_type.iter().map(|v| Value::Text(v.as_str().into())).collect(), &mut args);
        any("c.archetype", f.archetype.iter().cloned().map(Value::Text).collect(), &mut args);
        if !f.subtype.is_empty() {
            let list = placeholders(&mut args, f.subtype.iter().map(|v| Value::Text(v.as_str().into())));
            conditions.push(format!(
                "exists (select 1 from card_subtypes s where s.passcode = c.passcode and s.subtype in ({list}))"
            ));
        }
        if let Some(extra) = f.extra {
            args.push(Value::Integer(extra.into()));
            conditions.push(format!("c.extra = ?{}", args.len()));
        }
        for (column, op, bound) in [
            ("c.level", ">=", f.min_level),
            ("c.level", "<=", f.max_level),
            ("c.atk", ">=", f.min_atk),
            ("c.atk", "<=", f.max_atk),
            ("c.def", ">=", f.min_def),
            ("c.def", "<=", f.max_def),
        ] {
            if let Some(bound) = bound {
                args.push(Value::Integer(bound.into()));
                // An ATK or DEF of « ? » (stored -1) is no value: a range never matches it.
                let known = if column == "c.level" { String::new() } else { format!("{column} >= 0 and ") };
                conditions.push(format!("{known}{column} {op} ?{}", args.len()));
            }
        }

        let body = format!(
            " from cards c left join card_translations t on t.passcode = c.passcode and t.lang = ?1{from}{}",
            if conditions.is_empty() { String::new() } else { format!(" where {}", conditions.join(" and ")) }
        );
        // Counted over the same projection as the page, so both statements bind the same parameters.
        let total_count: u32 = conn.query_row(&format!("{with}select count(*) from (select {owned_expr}{body})"), params_from_iter(args.iter()), |r| r.get(0))?;

        let order = order_by(&query.sort, ranked, set.is_some());
        args.push(Value::Integer(query.page_size.into()));
        let limit = args.len();
        args.push(Value::Integer(i64::from(query.page) * i64::from(query.page_size)));
        let offset = args.len();
        let printing_columns = if set.is_some() { ", sp.number, sp.rarities" } else { ", null, null" };
        let sql = format!(
            "{with}select {CARD_COLUMNS}, {owned_expr}{printing_columns}{body} order by {order} limit ?{limit} offset ?{offset}"
        );
        let mut statement = conn.prepare(&sql)?;
        let items = statement
            .query_map(params_from_iter(args.iter()), |row| {
                let (card, printings_count) = read_card(row)?;
                let number: Option<String> = row.get(AFTER_CARD + 1)?;
                let rarities: Option<String> = row.get(AFTER_CARD + 2)?;
                Ok(DatabaseItem {
                    card,
                    printings_count,
                    owned: row.get(AFTER_CARD)?,
                    price: None,
                    printing: number.map(|number| SetPrinting {
                        set: set.clone().unwrap_or_default(),
                        number,
                        rarities: rarity_list(rarities.as_deref()),
                    }),
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        let items = with_prices(conn, items, set.as_deref())?;

        Ok(DatabaseResults {
            items,
            total_count,
            page: query.page,
            page_size: query.page_size,
            total_pages: total_count.div_ceil(query.page_size),
        })
    })
}

fn by_passcode(
    conn: &Connection,
    collection_id: &str,
    passcode: u32,
    lang: &str,
) -> AppResult<Option<DatabaseItem>> {
    Ok(conn
        .query_row(
            &format!(
                "select {CARD_COLUMNS},
                   (select coalesce(sum(quantity), 0) from collection_cards o where o.collection_id = ?2 and o.passcode = c.passcode)
                 from cards c left join card_translations t on t.passcode = c.passcode and t.lang = ?1
                 where c.passcode = ?3"
            ),
            rusqlite::params![lang, collection_id, passcode],
            |row| {
                let (card, printings_count) = read_card(row)?;
                Ok(DatabaseItem { card, printings_count, owned: row.get(AFTER_CARD)?, printing: None, price: None })
            },
        )
        .optional()?)
}

fn with_prices(
    conn: &Connection,
    mut items: Vec<DatabaseItem>,
    set: Option<&str>,
) -> AppResult<Vec<DatabaseItem>> {
    if items.is_empty() {
        return Ok(items);
    }
    let passcodes: Vec<u32> = items.iter().map(|i| i.card.passcode).collect();
    let prices = best_prices_in(conn, &passcodes, set)?;
    for item in &mut items {
        item.price = prices
            .iter()
            .find(|p| p.passcode == item.card.passcode)
            .cloned();
    }
    Ok(items)
}

/// `"Dark Magician"` (one quoted block, the whole query) → `Dark Magician`; a quote in the name
/// is doubled, as in SQL (`"""Infernoble Arms - Durendal"""` → `"Infernoble Arms - Durendal"`).
/// Quotes among other terms (`"Despia" OR "Marqué"`) are phrases of the search syntax instead.
fn exact_name(q: &str) -> Option<String> {
    let inner = q.strip_prefix('"')?.strip_suffix('"')?;
    let name = inner.replace("\"\"", "\"");
    (!inner.is_empty() && !inner.replace("\"\"", "").contains('"')).then_some(name)
}

fn order_by(sort: &[Sort<DatabaseSortField>], ranked: bool, in_set: bool) -> String {
    let mut keys = Vec::new();
    if sort.is_empty() {
        keys.push(if ranked {
            "hits.rank".to_owned()
        } else if in_set {
            "sp.number asc".to_owned()
        } else {
            "coalesce(t.name_sort, c.name_sort) asc".to_owned()
        });
    }
    for Sort { field, direction } in sort {
        let column = match field {
            DatabaseSortField::Name => "coalesce(t.name_sort, c.name_sort)",
            DatabaseSortField::Archetype => "c.archetype",
            DatabaseSortField::Level => "c.level",
            DatabaseSortField::Atk => "c.atk",
            DatabaseSortField::Def => "c.def",
        };
        // Absent values sort last either way; an ATK or DEF of « ? » (stored -1) just before them.
        keys.push(format!("({column} is null) asc"));
        if matches!(field, DatabaseSortField::Atk | DatabaseSortField::Def) {
            keys.push(format!("({column} < 0) asc"));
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
    keys.push("c.passcode asc".into());
    if in_set {
        keys.push("sp.number asc".into());
    }
    keys.join(", ")
}

fn placeholders(args: &mut Vec<Value>, values: impl Iterator<Item = Value>) -> String {
    let mut list = Vec::new();
    for value in values {
        args.push(value);
        list.push(format!("?{}", args.len()));
    }
    list.join(", ")
}

fn rarity_list(text: Option<&str>) -> Vec<DatabaseRarity> {
    let mut list: Vec<DatabaseRarity> = text
        .iter()
        .flat_map(|t| t.split(','))
        .filter_map(DatabaseRarity::parse)
        .collect();
    list.sort();
    list.dedup();
    list
}

fn empty(query: &DatabaseQuery) -> DatabaseResults {
    DatabaseResults {
        items: Vec::new(),
        total_count: 0,
        page: query.page,
        page_size: query.page_size,
        total_pages: 0,
    }
}

/// Name suggestions for the card form (1–20), best matches first.
pub fn autocomplete(
    db: &Db,
    q: &str,
    lang: CardLanguage,
    limit: u32,
) -> AppResult<Vec<CardSuggestion>> {
    if !(1..=SUGGESTIONS_MAX).contains(&limit) {
        return Err(AppError::validation(format!(
            "limit must be between 1 and {SUGGESTIONS_MAX}"
        )));
    }
    let page = search(
        db,
        DatabaseQuery {
            q: Some(q.to_owned()),
            lang,
            page: 0,
            page_size: limit,
            sort: Vec::new(),
            filters: DatabaseFilters::default(),
        },
    )?;
    Ok(page
        .items
        .into_iter()
        .map(|item| CardSuggestion {
            passcode: item.card.passcode,
            name: item.card.name,
            frame: item.card.frame,
            attribute: item.card.attribute,
            card_type: item.card.card_type,
            printings_count: item.printings_count,
            owned: item.owned,
        })
        .collect())
}

/// One card with every printing and every copy owned.
pub fn card(db: &Db, passcode: u32, lang: CardLanguage) -> AppResult<CardDetail> {
    let (card, printings, removed_printings) = db.read(|conn| {
        let card = conn
            .query_row(
                &format!(
                    "select {CARD_COLUMNS} from cards c
                     left join card_translations t on t.passcode = c.passcode and t.lang = ?1 where c.passcode = ?2"
                ),
                rusqlite::params![lang.code(), passcode],
                read_card,
            )
            .optional()?
            .ok_or_else(|| AppError::not_found("This card is not in the database"))?
            .0;
        let printing = |row: &rusqlite::Row<'_>| {
            Ok(CardPrinting {
                set: row.get(0)?,
                set_name: row.get(1)?,
                release_date: row.get(2)?,
                number: row.get(3)?,
                rarity: row.get(4)?,
                added: row.get(5)?,
            })
        };
        let order = "order by (s.release_date is null), s.release_date desc, x.set_code, x.number, x.rarity";
        let printings = conn
            .prepare(&format!(
                "select x.set_code, s.name, s.release_date, x.number, x.rarity,
                        exists (select 1 from printing_corrections pc
                                where pc.set_code = x.set_code and pc.passcode = x.passcode
                                  and pc.number = x.number and pc.rarity = x.rarity and pc.action = 'ADD')
                 from set_cards x join sets s on s.code = x.set_code where x.passcode = ?1 {order}"
            ))?
            .query_map([passcode], printing)?
            .collect::<Result<Vec<_>, _>>()?;
        let removed_printings = conn
            .prepare(&format!(
                "select x.set_code, coalesce(s.name, x.set_code), s.release_date, x.number, x.rarity, 0
                 from printing_corrections x left join sets s on s.code = x.set_code
                 where x.passcode = ?1 and x.action = 'REMOVE' {order}"
            ))?
            .query_map([passcode], printing)?
            .collect::<Result<Vec<_>, _>>()?;
        Ok((card, printings, removed_printings))
    })?;
    let ownership = cards::ownership(db, vec![passcode])?
        .into_iter()
        .next()
        .expect("one passcode, one answer");
    Ok(CardDetail {
        card,
        printings,
        removed_printings,
        ownership,
    })
}

/// Every set, newest first.
pub fn sets(db: &Db) -> AppResult<Vec<SetSummary>> {
    db.read(|conn| {
        let mut statement = conn.prepare(
            "select code, name, total_cards, release_date from sets
             order by (release_date is null), release_date desc, code",
        )?;
        Ok(statement
            .query_map([], |row| {
                Ok(SetSummary {
                    code: row.get(0)?,
                    name: row.get(1)?,
                    total_cards: row.get(2)?,
                    release_date: row.get(3)?,
                })
            })?
            .collect::<Result<_, _>>()?)
    })
}

pub fn archetypes(db: &Db) -> AppResult<Vec<String>> {
    db.read(|conn| {
        let mut statement = conn.prepare(
            "select distinct archetype from cards where archetype is not null order by archetype",
        )?;
        Ok(statement
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?)
    })
}

#[cfg(test)]
mod exact_name_tests {
    use super::exact_name;

    #[test]
    fn a_quoted_query_is_an_exact_name_and_doubled_quotes_are_part_of_it() {
        assert_eq!(
            exact_name(r#""Dark Magician""#).as_deref(),
            Some("Dark Magician")
        );
        assert_eq!(
            exact_name(r#""""Infernoble Arms - Durendal""""#).as_deref(),
            Some(r#""Infernoble Arms - Durendal""#)
        );
        assert_eq!(exact_name(r#""Despia" OR "Marqué""#), None);
        assert_eq!(exact_name(r#""""#), None);
        assert_eq!(exact_name("Dark Magician"), None);
    }
}
