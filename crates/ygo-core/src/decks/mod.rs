//! Decks: a name and three lists of cards (Main, Extra, Side), kept in the same database as the
//! collection. Saving checks the structure only — sizes the window cannot exceed, cards the
//! Database knows; the game's rules ([`rules`]) never refuse a save, they flag the deck.
//!
//! Decks are not in the collection's journal: the deck builder keeps its own undo while a deck is
//! open, and a deleted deck is restored by creating it again.

pub mod files;
pub mod rules;
pub mod sheet;

#[cfg(test)]
mod tests;

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::store as collection_store;
use crate::database::model::Card;
use crate::database::search::{AFTER_CARD, CARD_COLUMNS, read_card};
use crate::database::store as database_store;
use crate::error::{AppError, AppResult, FieldError};
use crate::now;
use crate::prices::query::best_prices_in;
use crate::settings::CardLanguage;
use crate::storage::Db;
use crate::vocabulary::Frame;
use rules::{DeckIssue, Lists, RuleCard};

pub const NAME_MAX: usize = 64;
/// Groups of the opening hand a deck may keep, and the length of a group's name.
pub const HAND_GROUPS_MAX: usize = 4;
pub const HAND_GROUP_NAME_MAX: usize = 40;
/// The most a group's bound may name, a hand holding 6 cards at most: at least or at most 1 to 6
/// of its cards, exactly 0 to 6.
pub const HAND_COUNT_MAX: u8 = 6;
/// Passcodes one [`deck_cards`] call may ask for.
pub const CARDS_MAX: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum DeckZone {
    Main,
    Extra,
    Side,
}

impl DeckZone {
    const ALL: [DeckZone; 3] = [DeckZone::Main, DeckZone::Extra, DeckZone::Side];

    fn stored(self) -> &'static str {
        match self {
            Self::Main => "MAIN",
            Self::Extra => "EXTRA",
            Self::Side => "SIDE",
        }
    }

    fn max(self) -> usize {
        match self {
            Self::Main => rules::MAIN_MAX,
            Self::Extra => rules::EXTRA_MAX,
            Self::Side => rules::SIDE_MAX,
        }
    }
}

/// Whether a group of the opening hand asks for at least, exactly or at most `count` of its cards.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum HandBound {
    AtLeast,
    Exactly,
    AtMost,
}

impl HandBound {
    fn stored(self) -> &'static str {
        match self {
            Self::AtLeast => "AT_LEAST",
            Self::Exactly => "EXACTLY",
            Self::AtMost => "AT_MOST",
        }
    }

    fn from_stored(text: &str) -> Self {
        match text {
            "EXACTLY" => Self::Exactly,
            "AT_MOST" => Self::AtMost,
            _ => Self::AtLeast,
        }
    }

    /// At least or at most 1 to 6; exactly 0 (none of the group's cards) to 6. « At most 0 » would
    /// say the same as « exactly 0 »: it has one way to be written.
    fn allows(self, count: u8) -> bool {
        let least = match self {
            Self::AtLeast | Self::AtMost => 1,
            Self::Exactly => 0,
        };
        (least..=HAND_COUNT_MAX).contains(&count)
    }
}

/// A group of the opening hand: Main Deck cards the player names (starters, hand traps, bricks…)
/// and how many of them to draw, at least, exactly or at most. A card may be in several groups. The window
/// works out the odds; the core keeps the groups.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HandGroup {
    /// 0–40 characters once trimmed; empty: the window names it « Groupe n ».
    pub name: String,
    pub bound: HandBound,
    /// At least or at most: 1–6; exactly: 0–6.
    pub count: u8,
    /// Passcodes of the Main Deck, each once in the group; other groups may hold them too.
    pub cards: Vec<u32>,
}

/// A deck as saved.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Deck {
    pub id: String,
    pub name: String,
    /// The card chosen to illustrate the deck, one of its own; `None`: its first card.
    pub cover: Option<u32>,
    /// Passcodes, one per copy, in display order.
    pub main: Vec<u32>,
    pub extra: Vec<u32>,
    pub side: Vec<u32>,
    /// The opening hand's groups, in order.
    pub hand_groups: Vec<HandGroup>,
    pub created_at: String,
    pub updated_at: String,
}

/// What the window sends to create or save a deck.
#[derive(Debug, Clone, PartialEq, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeckInput {
    /// 1–64 characters once trimmed; several decks may share a name.
    pub name: String,
    /// One of the deck's cards, to illustrate it; absent or `null`: its first card.
    #[serde(default)]
    #[specta(optional)]
    pub cover: Option<u32>,
    pub main: Vec<u32>,
    pub extra: Vec<u32>,
    pub side: Vec<u32>,
    /// The opening hand's groups (at most 4); absent: none. A save replaces them whole.
    #[serde(default)]
    #[specta(optional)]
    pub hand_groups: Vec<HandGroup>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct DeckCounts {
    pub main: u32,
    pub extra: u32,
    pub side: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
pub struct DeckOwned {
    /// Copies of the deck the collection covers (Main, then Extra, then Side).
    pub owned: u32,
    pub total: u32,
}

/// A deck as the list and the home screen show it, worked out by the core.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeckSummary {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    pub counts: DeckCounts,
    /// Every problem in the Advanced format; none: the deck is valid.
    pub issues: Vec<DeckIssue>,
    /// The card chosen to illustrate the deck, or its first card (Main, then Extra, then Side).
    pub cover_passcode: Option<u32>,
    /// The first card of the Extra Deck, the second image of the fan.
    pub second_passcode: Option<u32>,
    pub owned: DeckOwned,
    /// Σ, over every copy, of the cheapest printing's trend; `None` without prices.
    #[specta(type = Option<u32>)]
    // exported as a plain number; sums of cents stay far below 2^53
    pub value_cents: Option<u64>,
    /// `None` until the Genesys point list has been imported.
    pub genesys_points: Option<u32>,
    /// Copies Genesys forbids (Link and Pendulum monsters).
    pub genesys_forbidden: u32,
}

/// A card as the deck builder shows it: the Database card, the copies owned (every printing) and
/// its cheapest market trend.
#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DeckCard {
    pub card: Card,
    pub owned: u32,
    pub price_cents: Option<u32>,
}

pub fn list(db: &Db) -> AppResult<Vec<DeckSummary>> {
    db.read(|conn| {
        let mut statement = conn.prepare(
            "select id, name, created_at, updated_at, cover_passcode from decks order by updated_at desc, id",
        )?;
        let decks = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get::<_, Option<u32>>(4)?,
                ))
            })?
            .collect::<Result<Vec<(String, String, String, String, Option<u32>)>, _>>()?;
        let mut all = Vec::with_capacity(decks.len());
        for (id, name, created_at, updated_at, cover) in decks {
            let lists = lists(conn, &id)?;
            all.push((id, name, created_at, updated_at, cover, lists));
        }
        let mut passcodes: Vec<u32> = all.iter().flat_map(|d| d.5.all()).collect();
        passcodes.sort_unstable();
        passcodes.dedup();
        let cards = rule_cards(conn, &passcodes)?;
        let priced = crate::prices::query::latest_snapshot(conn)?.is_some();
        let genesys_known = database_store::genesys_imported_at(conn)?.is_some();
        Ok(all
            .into_iter()
            .map(|(id, name, created_at, updated_at, cover, lists)| {
                summary(
                    id,
                    name,
                    created_at,
                    updated_at,
                    cover,
                    &lists,
                    &cards,
                    priced,
                    genesys_known,
                )
            })
            .collect())
    })
}

#[allow(clippy::too_many_arguments)]
fn summary(
    id: String,
    name: String,
    created_at: String,
    updated_at: String,
    cover: Option<u32>,
    lists: &Lists,
    cards: &HashMap<u32, RuleCard>,
    priced: bool,
    genesys_known: bool,
) -> DeckSummary {
    let (points, forbidden) = rules::genesys(lists, cards);
    let front = cover
        .filter(|&c| lists.all().any(|p| p == c))
        .or_else(|| lists.all().next());
    DeckSummary {
        id,
        name,
        created_at,
        updated_at,
        counts: DeckCounts {
            main: lists.main.len() as u32,
            extra: lists.extra.len() as u32,
            side: lists.side.len() as u32,
        },
        issues: rules::validate(lists, cards),
        cover_passcode: front,
        second_passcode: lists
            .extra
            .iter()
            .chain(&lists.main)
            .copied()
            .find(|&p| Some(p) != front),
        owned: DeckOwned {
            owned: rules::owned_copies(lists, cards),
            total: lists.len() as u32,
        },
        value_cents: priced.then(|| rules::value_cents(lists, cards)),
        genesys_points: genesys_known.then_some(points),
        genesys_forbidden: forbidden,
    }
}

/// A deck an import of the Database made illegal: the banlist problems it did not have before.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AffectedDeck {
    pub id: String,
    pub name: String,
    /// `banned` and `tooManyCopies` only, in the order [`rules::validate`] gives them.
    pub issues: Vec<DeckIssue>,
}

/// Every deck's banlist problems — forbidden cards, copies above their limit — by deck id, with
/// its name. Read before and after an import of the Database, to tell which decks it touched.
pub fn banlist_issues(conn: &Connection) -> AppResult<HashMap<String, (String, Vec<DeckIssue>)>> {
    let decks = conn
        .prepare("select id, name from decks")?
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut all = Vec::with_capacity(decks.len());
    for (id, name) in decks {
        let lists = lists(conn, &id)?;
        all.push((id, name, lists));
    }
    let mut passcodes: Vec<u32> = all.iter().flat_map(|d| d.2.all()).collect();
    passcodes.sort_unstable();
    passcodes.dedup();
    let cards = rule_cards(conn, &passcodes)?;
    Ok(all
        .into_iter()
        .map(|(id, name, lists)| {
            let issues = rules::validate(&lists, &cards)
                .into_iter()
                .filter(|i| {
                    matches!(
                        i,
                        DeckIssue::Banned { .. } | DeckIssue::TooManyCopies { .. }
                    )
                })
                .collect();
            (id, (name, issues))
        })
        .collect())
}

/// The decks with a banlist problem in `after` they did not have in `before`, by name. A deck
/// created in between (absent from `before`) is not counted: the import did not touch it.
pub fn newly_illegal(
    before: &HashMap<String, (String, Vec<DeckIssue>)>,
    after: HashMap<String, (String, Vec<DeckIssue>)>,
) -> Vec<AffectedDeck> {
    let mut affected: Vec<AffectedDeck> = after
        .into_iter()
        .filter_map(|(id, (name, issues))| {
            let (_, old) = before.get(&id)?;
            let issues: Vec<DeckIssue> = issues.into_iter().filter(|i| !old.contains(i)).collect();
            (!issues.is_empty()).then_some(AffectedDeck { id, name, issues })
        })
        .collect();
    affected.sort_by(|a, b| {
        crate::text::fold(&a.name)
            .cmp(&crate::text::fold(&b.name))
            .then_with(|| a.id.cmp(&b.id))
    });
    affected
}

pub fn get(db: &Db, id: &str) -> AppResult<Deck> {
    db.read(|conn| find(conn, id)?.ok_or_else(|| missing(id)))
}

pub fn create(db: &Db, input: DeckInput) -> AppResult<Deck> {
    db.write(|tx| {
        let input = validated(tx, input)?;
        let id = uuid::Uuid::now_v7().to_string();
        let now = now();
        tx.execute(
            "insert into decks (id, name, cover_passcode, created_at, updated_at) values (?1, ?2, ?3, ?4, ?4)",
            params![id, input.name, input.cover, now],
        )?;
        write_lists(tx, &id, &input)?;
        write_hand(tx, &id, &input.hand_groups)?;
        find(tx, &id)?.ok_or_else(|| missing(&id))
    })
}

pub fn update(db: &Db, id: &str, input: DeckInput) -> AppResult<Deck> {
    db.write(|tx| {
        let input = validated(tx, input)?;
        let changed = tx.execute(
            "update decks set name = ?2, cover_passcode = ?3, updated_at = ?4 where id = ?1",
            params![id, input.name, input.cover, now()],
        )?;
        if changed == 0 {
            return Err(missing(id));
        }
        tx.execute("delete from deck_cards where deck_id = ?1", [id])?;
        tx.execute("delete from deck_hand_groups where deck_id = ?1", [id])?;
        write_lists(tx, id, &input)?;
        write_hand(tx, id, &input.hand_groups)?;
        find(tx, id)?.ok_or_else(|| missing(id))
    })
}

/// A copy of deck `id` under `name` (the window words « Copie de … » in its language).
pub fn duplicate(db: &Db, id: &str, name: &str) -> AppResult<Deck> {
    let original = get(db, id)?;
    let name: String = name.trim().chars().take(NAME_MAX).collect();
    create(
        db,
        DeckInput {
            name,
            cover: original.cover,
            main: original.main,
            extra: original.extra,
            side: original.side,
            hand_groups: original.hand_groups,
        },
    )
}

pub fn delete(db: &Db, id: &str) -> AppResult<()> {
    db.write(|tx| {
        if tx.execute("delete from decks where id = ?1", [id])? == 0 {
            return Err(missing(id));
        }
        Ok(())
    })
}

/// The cards of a deck as the deck builder shows them, in request order (each once); passcodes
/// the Database does not hold are left out.
pub fn deck_cards(db: &Db, passcodes: &[u32], lang: CardLanguage) -> AppResult<Vec<DeckCard>> {
    if passcodes.len() > CARDS_MAX {
        return Err(
            AppError::validation(format!("passcodes: at most {CARDS_MAX}"))
                .with_fields(vec![FieldError::new("passcodes", "size")]),
        );
    }
    let mut distinct = passcodes.to_vec();
    let mut seen = std::collections::HashSet::new();
    distinct.retain(|p| seen.insert(*p));
    if distinct.is_empty() {
        return Ok(Vec::new());
    }
    db.read(|conn| {
        let collection_id = collection_store::collection_id(conn)?;
        let mut statement = conn.prepare_cached(&format!(
            "select {CARD_COLUMNS},
               (select coalesce(sum(quantity), 0) from collection_cards o
                where o.collection_id = ?2 and o.passcode = c.passcode)
             from cards c left join card_translations t on t.passcode = c.passcode and t.lang = ?1
             where c.passcode = ?3"
        ))?;
        let prices = best_prices_in(conn, &distinct, None)?;
        let mut out = Vec::with_capacity(distinct.len());
        for &passcode in &distinct {
            let found = statement
                .query_row(params![lang.code(), collection_id, passcode], |row| {
                    let (card, _) = read_card(row)?;
                    Ok(DeckCard {
                        card,
                        owned: row.get(AFTER_CARD)?,
                        price_cents: None,
                    })
                })
                .optional()?;
            if let Some(mut card) = found {
                card.price_cents = prices
                    .iter()
                    .find(|p| p.passcode == passcode)
                    .and_then(|p| p.trend_cents);
                out.push(card);
            }
        }
        Ok(out)
    })
}

fn missing(id: &str) -> AppError {
    AppError::not_found(format!("No deck has the id {id}"))
}

fn find(conn: &Connection, id: &str) -> AppResult<Option<Deck>> {
    let row = conn
        .query_row(
            "select id, name, created_at, updated_at, cover_passcode from decks where id = ?1",
            [id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<u32>>(4)?,
                ))
            },
        )
        .optional()?;
    let Some((id, name, created_at, updated_at, cover)) = row else {
        return Ok(None);
    };
    let Lists { main, extra, side } = lists(conn, &id)?;
    let hand_groups = hand_groups(conn, &id)?;
    Ok(Some(Deck {
        id,
        name,
        cover,
        main,
        extra,
        side,
        hand_groups,
        created_at,
        updated_at,
    }))
}

fn lists(conn: &Connection, id: &str) -> AppResult<Lists> {
    let mut statement = conn.prepare_cached(
        "select zone, passcode from deck_cards where deck_id = ?1 order by zone, position",
    )?;
    let mut lists = Lists::default();
    let rows = statement.query_map([id], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, u32>(1)?))
    })?;
    for row in rows {
        let (zone, passcode) = row?;
        match zone.as_str() {
            "MAIN" => lists.main.push(passcode),
            "EXTRA" => lists.extra.push(passcode),
            _ => lists.side.push(passcode),
        }
    }
    Ok(lists)
}

fn write_lists(tx: &Transaction<'_>, id: &str, input: &DeckInput) -> AppResult<()> {
    let mut insert = tx.prepare_cached(
        "insert into deck_cards (deck_id, zone, position, passcode) values (?1, ?2, ?3, ?4)",
    )?;
    for zone in DeckZone::ALL {
        for (position, passcode) in zone_of(input, zone).iter().enumerate() {
            insert.execute(params![id, zone.stored(), position as u32, passcode])?;
        }
    }
    Ok(())
}

fn hand_groups(conn: &Connection, id: &str) -> AppResult<Vec<HandGroup>> {
    let mut groups = conn
        .prepare_cached(
            "select name, bound, bound_count from deck_hand_groups where deck_id = ?1
             order by position",
        )?
        .query_map([id], |row| {
            Ok(HandGroup {
                name: row.get(0)?,
                bound: HandBound::from_stored(&row.get::<_, String>(1)?),
                count: row.get(2)?,
                cards: Vec::new(),
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut statement = conn.prepare_cached(
        "select group_position, passcode from deck_hand_cards where deck_id = ?1
         order by group_position, position",
    )?;
    let rows = statement.query_map([id], |row| {
        Ok((row.get::<_, u32>(0)? as usize, row.get::<_, u32>(1)?))
    })?;
    for row in rows {
        let (group, passcode) = row?;
        if let Some(group) = groups.get_mut(group) {
            group.cards.push(passcode);
        }
    }
    Ok(groups)
}

fn write_hand(tx: &Transaction<'_>, id: &str, groups: &[HandGroup]) -> AppResult<()> {
    let mut group_insert = tx.prepare_cached(
        "insert into deck_hand_groups (deck_id, position, name, bound, bound_count)
         values (?1, ?2, ?3, ?4, ?5)",
    )?;
    let mut card_insert = tx.prepare_cached(
        "insert into deck_hand_cards (deck_id, group_position, position, passcode)
         values (?1, ?2, ?3, ?4)",
    )?;
    for (g, group) in groups.iter().enumerate() {
        group_insert.execute(params![
            id,
            g as u32,
            group.name,
            group.bound.stored(),
            group.count
        ])?;
        for (position, passcode) in group.cards.iter().enumerate() {
            card_insert.execute(params![id, g as u32, position as u32, passcode])?;
        }
    }
    Ok(())
}

fn zone_of(input: &DeckInput, zone: DeckZone) -> &[u32] {
    match zone {
        DeckZone::Main => &input.main,
        DeckZone::Extra => &input.extra,
        DeckZone::Side => &input.side,
    }
}

/// The structure only: a name, zones no larger than the game allows, cards the Database knows and
/// that a deck can hold (not a Token or a Skill), a cover among the deck's own cards.
fn validated(conn: &Connection, mut input: DeckInput) -> AppResult<DeckInput> {
    let mut errors = Vec::new();
    input.name = input.name.trim().to_owned();
    if input.name.is_empty() {
        errors.push(FieldError::new("name", "required"));
    } else if input.name.chars().count() > NAME_MAX {
        errors.push(FieldError::new("name", "too_long").with_value(NAME_MAX.to_string()));
    }
    for zone in DeckZone::ALL {
        let path = match zone {
            DeckZone::Main => "main",
            DeckZone::Extra => "extra",
            DeckZone::Side => "side",
        };
        let list = zone_of(&input, zone);
        if list.len() > zone.max() {
            errors.push(FieldError::new(path, "too_many").with_value(zone.max().to_string()));
        }
        for (i, &passcode) in list.iter().enumerate() {
            let frame: Option<Frame> = conn
                .prepare_cached("select frame from cards where passcode = ?1")?
                .query_row([passcode], |row| row.get(0))
                .optional()?;
            let code = match frame {
                None => "unknown_card",
                Some(Frame::TOKEN | Frame::SKILL) => "not_playable",
                Some(_) => continue,
            };
            errors.push(
                FieldError::new(format!("{path}[{i}]"), code).with_value(passcode.to_string()),
            );
        }
    }
    if let Some(cover) = input.cover
        && !zone_of(&input, DeckZone::Main)
            .iter()
            .chain(zone_of(&input, DeckZone::Extra))
            .chain(zone_of(&input, DeckZone::Side))
            .any(|&p| p == cover)
    {
        errors.push(FieldError::new("cover", "not_in_deck").with_value(cover.to_string()));
    }
    validate_hand(&mut input, &mut errors);
    if errors.is_empty() {
        Ok(input)
    } else {
        Err(crate::collection::cards::validation(errors))
    }
}

/// The opening hand's groups: at most four, a name of 40 characters at most, at least or exactly 1
/// to 3 cards or at most 0 to 3, cards of the Main Deck each once in a group (several groups may share one).
fn validate_hand(input: &mut DeckInput, errors: &mut Vec<FieldError>) {
    if input.hand_groups.len() > HAND_GROUPS_MAX {
        errors.push(
            FieldError::new("handGroups", "too_many").with_value(HAND_GROUPS_MAX.to_string()),
        );
    }
    for (g, group) in input.hand_groups.iter_mut().enumerate() {
        let mut seen = std::collections::HashSet::new();
        group.name = group.name.trim().to_owned();
        if group.name.chars().count() > HAND_GROUP_NAME_MAX {
            errors.push(
                FieldError::new(format!("handGroups[{g}].name"), "too_long")
                    .with_value(HAND_GROUP_NAME_MAX.to_string()),
            );
        }
        if !group.bound.allows(group.count) {
            errors.push(
                FieldError::new(format!("handGroups[{g}].count"), "invalid")
                    .with_value(group.count.to_string()),
            );
        }
        for (i, &passcode) in group.cards.iter().enumerate() {
            let code = if !input.main.contains(&passcode) {
                "not_in_main"
            } else if !seen.insert(passcode) {
                "duplicate"
            } else {
                continue;
            };
            errors.push(
                FieldError::new(format!("handGroups[{g}].cards[{i}]"), code)
                    .with_value(passcode.to_string()),
            );
        }
    }
}

/// What the rules need for each passcode (unknown ones are absent).
fn rule_cards(conn: &Connection, passcodes: &[u32]) -> AppResult<HashMap<u32, RuleCard>> {
    let mut out = HashMap::new();
    if passcodes.is_empty() {
        return Ok(out);
    }
    let collection_id = collection_store::collection_id(conn)?;
    let mut statement = conn.prepare_cached(
        "select c.frame, c.extra, c.pendulum, c.ban_tcg,
           coalesce((select g.points from genesys_points g where g.passcode = c.passcode), 0),
           (select coalesce(sum(quantity), 0) from collection_cards o
            where o.collection_id = ?1 and o.passcode = c.passcode)
         from cards c where c.passcode = ?2",
    )?;
    for &passcode in passcodes {
        let card = statement
            .query_row(params![collection_id, passcode], |row| {
                Ok(RuleCard {
                    frame: row.get::<_, Frame>(0)?,
                    extra: row.get(1)?,
                    pendulum: row.get(2)?,
                    limit: row.get(3)?,
                    genesys_points: row.get(4)?,
                    owned: row.get(5)?,
                    price_cents: None,
                })
            })
            .optional()?;
        if let Some(card) = card {
            out.insert(passcode, card);
        }
    }
    for chunk in passcodes.chunks(CARDS_MAX) {
        for price in best_prices_in(conn, chunk, None)? {
            if let Some(card) = out.get_mut(&price.passcode) {
                card.price_cents = price.trend_cents;
            }
        }
    }
    Ok(out)
}
