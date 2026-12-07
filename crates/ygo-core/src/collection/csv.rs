//! The collection's CSV dialect, for both directions — one module so the export and the import
//! cannot drift apart (an export must always be importable as it is).
//!
//! Semicolon-delimited, UTF-8, a leading BOM ignored. A field holding the delimiter, a quote or a
//! line break is quoted with quotes doubled, and may span lines. Free text a spreadsheet would run
//! as a formula (leading `= + - @`, tab, CR) is exported behind an apostrophe that the import
//! removes again. Every row is validated like a card added by hand; one bad row refuses the whole
//! file, and the error names the lines.

use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use specta::Type;

use crate::collection::cards::{self, Incoming};
use crate::collection::model::UpsertCard;
use crate::collection::store;
use crate::error::{AppError, AppResult, ErrorCode, FieldError};
use crate::history::{self, Entry};
use crate::storage::Db;
use crate::vocabulary::{ChangeKind, CollectionRarity, Condition, Language};
use crate::{now, timestamp};

const DELIMITER: char = ';';
pub const HEADER: [&str; 14] = [
    "Quantity",
    "Name",
    "Passcode",
    "Set",
    "Rarity",
    "Archetype",
    "Condition",
    "Language",
    "FirstEdition",
    "Price",
    "Comment",
    "Created",
    "Modified",
    "Total",
];
const REQUIRED: [&str; 8] = [
    "passcode",
    "name",
    "language",
    "quantity",
    "set",
    "rarity",
    "condition",
    "price",
];
/// Lines an error message spells out before summarising the rest.
const REPORTED_LINES: usize = 5;
/// Field errors returned at most (the message still counts them all).
const RETURNED_FIELDS: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum ImportMode {
    /// Quantities add to the rows already held (the default mode).
    Merge,
    /// The file becomes the collection: every row is removed first. One undoable change.
    Replace,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ImportOutcome {
    /// Data rows read from the file.
    pub rows: u32,
    /// Σ quantity imported.
    pub copies: u32,
    /// The journal entry, for « Annuler » on the toast; `None` if nothing changed.
    pub change_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ExportOutcome {
    pub rows: u32,
}

pub fn import(db: &Db, path: &Path, mode: ImportMode) -> AppResult<ImportOutcome> {
    let bytes = std::fs::read(path)?;
    let text = decode(&bytes)?;
    let incoming = read_cards(&text)?;
    let source = path.file_name().map(|n| n.to_string_lossy().into_owned());
    let rows = incoming.len() as u32;
    let copies = incoming.iter().map(|i| i.card.quantity).sum();

    db.write(|tx| {
        let collection_id = store::collection_id(tx)?;
        let mut entries = Vec::new();
        if mode == ImportMode::Replace {
            for card in store::all(tx, &collection_id)? {
                store::delete(tx, &collection_id, &card.id)?;
                entries.push(Entry {
                    card_id: card.id.clone(),
                    before: Some(card),
                    after: None,
                });
            }
        }
        let (_, merged_entries) = cards::merge_entries(tx, &collection_id, incoming)?;
        entries.extend(merged_entries);
        store::touch(tx, &collection_id, &now())?;
        let change_id = history::record(
            tx,
            &collection_id,
            ChangeKind::IMPORT,
            entries,
            source.as_deref(),
        )?;
        Ok(ImportOutcome {
            rows,
            copies,
            change_id,
        })
    })
}

pub fn export(db: &Db, path: &Path) -> AppResult<ExportOutcome> {
    let (text, rows) = render(db)?;
    write_whole(path, text.as_bytes())?;
    Ok(ExportOutcome { rows })
}

/// The whole collection in this dialect, and its number of rows.
pub(crate) fn render(db: &Db) -> AppResult<(String, u32)> {
    let cards = db.read(|conn| store::all(conn, &store::collection_id(conn)?))?;
    let mut out = HEADER.join(&DELIMITER.to_string());
    out.push('\n');
    for card in &cards {
        let total = u64::from(card.quantity) * u64::from(card.price_cents);
        let cells = [
            card.quantity.to_string(),
            protect(&card.name),
            card.passcode.to_string(),
            card.set.clone(),
            card.rarity.to_string(),
            card.archetype.as_deref().map(protect).unwrap_or_default(),
            card.condition.to_string(),
            card.language.to_string(),
            card.first_edition.to_string(),
            cents(u64::from(card.price_cents)),
            card.comment.as_deref().map(protect).unwrap_or_default(),
            local_date(&card.created_at),
            local_date(&card.updated_at),
            cents(total),
        ];
        out.push_str(
            &cells
                .iter()
                .map(|c| escape(c))
                .collect::<Vec<_>>()
                .join(&DELIMITER.to_string()),
        );
        out.push('\n');
    }
    Ok((out, cards.len() as u32))
}

/// Written beside the target then renamed: a failed write never leaves half a file behind (nor
/// hands one to a folder a sync client is watching).
pub(crate) fn write_whole(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let mut partial = path.as_os_str().to_owned();
    partial.push(".partial");
    let partial = std::path::PathBuf::from(partial);
    std::fs::write(&partial, bytes)?;
    if let Err(error) = std::fs::rename(&partial, path) {
        let _ = std::fs::remove_file(&partial);
        return Err(error.into());
    }
    Ok(())
}

fn decode(bytes: &[u8]) -> AppResult<String> {
    let bytes = bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes);
    String::from_utf8(bytes.to_vec()).map_err(|_| {
        AppError::new(
            ErrorCode::CsvEncoding,
            "The file is not UTF-8 text. In a spreadsheet, save it as « CSV UTF-8 ».",
        )
    })
}

/// Parses and validates a whole file into cards to merge, or explains every bad line.
pub(crate) fn read_cards(text: &str) -> AppResult<Vec<Incoming>> {
    let rows = parse(text);
    let Some((header, data)) = rows.split_first() else {
        return Err(AppError::new(ErrorCode::CsvEmpty, "The file is empty"));
    };
    let mut columns: HashMap<String, usize> = HashMap::new();
    for (index, name) in header.values.iter().enumerate() {
        columns.entry(normalise_header(name)).or_insert(index);
    }
    let missing: Vec<&str> = REQUIRED
        .iter()
        .copied()
        .filter(|c| !columns.contains_key(*c))
        .collect();
    if !missing.is_empty() {
        return Err(AppError::new(
            ErrorCode::CsvMissingColumns,
            format!("Missing column(s): {}", missing.join(", ")),
        )
        .with_fields(
            missing
                .iter()
                .map(|c| FieldError::new(*c, "missing"))
                .collect(),
        ));
    }

    let mut incoming = Vec::with_capacity(data.len());
    let mut errors: Vec<FieldError> = Vec::new();
    for row in data {
        let cell = |name: &str| -> Option<String> {
            columns
                .get(name)
                .and_then(|&i| row.values.get(i))
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
        };
        match read_row(&cell) {
            Ok(card) => match card.validated("") {
                Ok(card) => incoming.push(Incoming {
                    card,
                    created_at: cell("created").and_then(|d| date_to_instant(&d)),
                    updated_at: cell("modified").and_then(|d| date_to_instant(&d)),
                }),
                Err(fields) => errors.extend(fields.into_iter().map(|f| f.at_line(row.line))),
            },
            Err(fields) => errors.extend(fields.into_iter().map(|f| f.at_line(row.line))),
        }
    }
    if errors.is_empty() {
        return Ok(incoming);
    }

    let mut lines: Vec<u32> = errors.iter().filter_map(|e| e.line).collect();
    lines.dedup();
    let described: Vec<String> = lines
        .iter()
        .take(REPORTED_LINES)
        .map(|line| {
            let reasons: Vec<String> = errors
                .iter()
                .filter(|e| e.line == Some(*line))
                .map(|e| match &e.value {
                    Some(v) => format!("{} '{v}' {}", e.path, e.code),
                    None => format!("{} {}", e.path, e.code),
                })
                .collect();
            format!("line {line}: {}", reasons.join(", "))
        })
        .collect();
    let more = lines.len().saturating_sub(REPORTED_LINES);
    let message = format!(
        "Nothing was imported. Invalid {}{}",
        described.join("; "),
        if more > 0 {
            format!(" (and {more} more)")
        } else {
            String::new()
        }
    );
    errors.truncate(RETURNED_FIELDS);
    Err(AppError::new(ErrorCode::CsvInvalidRows, message).with_fields(errors))
}

fn read_row(cell: &dyn Fn(&str) -> Option<String>) -> Result<UpsertCard, Vec<FieldError>> {
    let mut errors = Vec::new();
    let mut required = |name: &str| -> Option<String> {
        let value = cell(name);
        if value.is_none() {
            errors.push(FieldError::new(name, "required"));
        }
        value
    };
    let passcode = required("passcode");
    let name = required("name");
    let language = required("language");
    let quantity = required("quantity");
    let set = required("set");
    let rarity = required("rarity");
    let condition = required("condition");
    let price = required("price");

    let passcode = passcode.and_then(|v| match v.parse::<u64>() {
        Ok(n) if n <= u64::from(u32::MAX) => Some(n as u32),
        Ok(_) => {
            errors.push(FieldError::new("passcode", "max").with_value(v));
            None
        }
        Err(_) => {
            errors.push(FieldError::new("passcode", "not_a_number").with_value(v));
            None
        }
    });
    let quantity = quantity.and_then(|v| match v.parse::<i64>() {
        Ok(n) if n < 1 => {
            errors.push(FieldError::new("quantity", "min").with_value(v));
            None
        }
        Ok(n) => u32::try_from(n).ok().or_else(|| {
            errors.push(FieldError::new("quantity", "max").with_value(v.clone()));
            None
        }),
        Err(_) => {
            errors.push(FieldError::new("quantity", "not_a_number").with_value(v));
            None
        }
    });
    let price_cents = price.and_then(|v| match parse_cents(&v) {
        Some(Ok(cents)) => Some(cents),
        Some(Err(())) => {
            errors.push(FieldError::new("price", "min").with_value(v));
            None
        }
        None => {
            errors.push(FieldError::new("price", "not_a_number").with_value(v));
            None
        }
    });
    let mut constant = |field: &str, value: Option<String>, known: &dyn Fn(&str) -> bool| {
        if let Some(v) = &value
            && !known(v)
        {
            errors.push(FieldError::new(field, "unknown_value").with_value(v.clone()));
        }
        value
    };
    let language = constant("language", language, &|v| Language::parse(v).is_some());
    let rarity = constant("rarity", rarity, &|v| CollectionRarity::parse(v).is_some());
    let condition = constant("condition", condition, &|v| Condition::parse(v).is_some());

    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(UpsertCard {
        passcode: passcode.expect("checked"),
        name: unprotect(&name.expect("checked")),
        language: Language::parse(&language.expect("checked")).expect("checked"),
        quantity: quantity.expect("checked"),
        set: set.expect("checked"),
        rarity: CollectionRarity::parse(&rarity.expect("checked")).expect("checked"),
        first_edition: cell("firstedition").is_some_and(|v| v.eq_ignore_ascii_case("true")),
        condition: Condition::parse(&condition.expect("checked")).expect("checked"),
        archetype: cell("archetype").map(|v| unprotect(&v)),
        price_cents: price_cents.expect("checked"),
        comment: cell("comment").map(|v| unprotect(&v)),
    })
}

/// `2,5` / `2.50` / `0.125` → cents, rounded half up. `None`: not a number. `Some(Err)`: negative.
fn parse_cents(text: &str) -> Option<Result<u32, ()>> {
    let text = text.replace(',', ".");
    let (negative, digits) = match text.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, text.strip_prefix('+').unwrap_or(&text)),
    };
    let (whole, fraction) = digits.split_once('.').unwrap_or((digits, ""));
    if whole.is_empty() && fraction.is_empty()
        || !whole.chars().all(|c| c.is_ascii_digit())
        || !fraction.chars().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let whole: u64 = if whole.is_empty() {
        0
    } else {
        whole.parse().ok()?
    };
    let mut fraction_digits: Vec<u64> = fraction
        .chars()
        .map(|c| u64::from(c.to_digit(10).unwrap()))
        .collect();
    fraction_digits.resize(fraction_digits.len().max(3), 0);
    let mut cents = whole.checked_mul(100)? + fraction_digits[0] * 10 + fraction_digits[1];
    if fraction_digits[2] >= 5 {
        cents += 1;
    }
    if negative && cents > 0 {
        return Some(Err(()));
    }
    Some(u32::try_from(cents).map_err(|_| ()))
}

fn cents(value: u64) -> String {
    format!("{}.{:02}", value / 100, value % 100)
}

/// `2026-11-22` → local midnight that day, the precision exports carry. Local, like
/// [`local_date`] and the export: a date read back is the date that was written, whatever the
/// time zone (midnight UTC showed the day before west of Greenwich).
fn date_to_instant(date: &str) -> Option<String> {
    let format = time::macros::format_description!("[year]-[month]-[day]");
    let date = time::Date::parse(date, &format).ok()?;
    let offset = time::UtcOffset::current_local_offset().unwrap_or(time::UtcOffset::UTC);
    Some(timestamp(
        date.with_time(time::Time::MIDNIGHT)
            .assume_offset(offset)
            .to_offset(time::UtcOffset::UTC),
    ))
}

/// The local calendar date of a stored instant, as the export writes it.
fn local_date(instant: &str) -> String {
    let Ok(at) =
        time::OffsetDateTime::parse(instant, &time::format_description::well_known::Rfc3339)
    else {
        return String::new();
    };
    let offset = time::UtcOffset::current_local_offset().unwrap_or(time::UtcOffset::UTC);
    at.to_offset(offset).date().to_string()
}

/// One parsed record and the physical line it starts on.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Record {
    pub line: u32,
    pub values: Vec<String>,
}

/// Splits the file into records, honouring quoted fields that hold delimiters, quotes or line
/// breaks. Blank lines are skipped.
pub(crate) fn parse(text: &str) -> Vec<Record> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut records = Vec::new();
    let mut values = Vec::new();
    let mut value = String::new();
    let mut quoted = false;
    let mut blank = true;
    let mut line = 1u32;
    let mut start = 1u32;
    let mut chars = text.chars().peekable();

    while let Some(c) = chars.next() {
        if quoted {
            match c {
                '"' if chars.peek() == Some(&'"') => {
                    value.push('"');
                    chars.next();
                }
                '"' => quoted = false,
                _ => {
                    if c == '\n' {
                        line += 1;
                    }
                    value.push(c);
                }
            }
            continue;
        }
        match c {
            '"' => {
                quoted = true;
                blank = false;
            }
            DELIMITER => {
                values.push(std::mem::take(&mut value));
                blank = false;
            }
            '\r' => {}
            '\n' => {
                finish(&mut records, &mut values, &mut value, blank, start);
                blank = true;
                line += 1;
                start = line;
            }
            _ => {
                if !c.is_whitespace() {
                    blank = false;
                }
                value.push(c);
            }
        }
    }
    finish(&mut records, &mut values, &mut value, blank, start);
    records
}

fn finish(
    records: &mut Vec<Record>,
    values: &mut Vec<String>,
    value: &mut String,
    blank: bool,
    line: u32,
) {
    if !blank {
        values.push(std::mem::take(value));
        records.push(Record {
            line,
            values: std::mem::take(values),
        });
    }
    values.clear();
    value.clear();
}

pub(crate) fn escape(text: &str) -> String {
    if text.contains([DELIMITER, '"', '\n', '\r']) {
        format!("\"{}\"", text.replace('"', "\"\""))
    } else {
        text.to_owned()
    }
}

fn is_formula_start(c: char) -> bool {
    matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r')
}

/// Neutralises text a spreadsheet would evaluate as a formula.
pub(crate) fn protect(text: &str) -> String {
    match text.chars().next() {
        Some(c) if is_formula_start(c) => format!("'{text}"),
        _ => text.to_owned(),
    }
}

/// Reverses [`protect`]; a value that merely starts with an apostrophe is left alone.
pub(crate) fn unprotect(text: &str) -> String {
    let mut chars = text.chars();
    match (chars.next(), chars.next()) {
        (Some('\''), Some(c)) if is_formula_start(c) => text[1..].to_owned(),
        _ => text.to_owned(),
    }
}

fn normalise_header(name: &str) -> String {
    let key = name.trim().to_lowercase();
    if key == "collectionrarity" {
        "rarity".to_owned()
    } else {
        key
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_quotes_across_lines_bom_and_blank_lines() {
        let text = "\u{feff}a;b\r\n\r\n\"x;y\";\"say \"\"hi\"\"\nthere\"\n3;4\n";
        let records = parse(text);
        assert_eq!(records.len(), 3);
        assert_eq!(
            records[1],
            Record {
                line: 3,
                values: vec!["x;y".into(), "say \"hi\"\nthere".into()]
            }
        );
        assert_eq!(records[2].line, 5);
    }

    #[test]
    fn escapes_and_protects_symmetrically() {
        for text in [
            "=HYPERLINK(\"x\")",
            "+1",
            "-2",
            "@a",
            "\tx",
            "plain",
            "'quoted",
            "a;b\"c\nd",
        ] {
            let exported = escape(&protect(text));
            let record = &parse(&format!("{exported}\n"))[0];
            assert_eq!(unprotect(&record.values[0]), text, "{text:?}");
        }
        assert_eq!(protect("=1"), "'=1");
        assert_eq!(unprotect("'abc"), "'abc");
    }

    #[test]
    fn parses_prices_with_comma_or_point() {
        assert_eq!(parse_cents("2.5"), Some(Ok(250)));
        assert_eq!(parse_cents("0,5"), Some(Ok(50)));
        assert_eq!(parse_cents("12.30"), Some(Ok(1230)));
        assert_eq!(parse_cents("0.125"), Some(Ok(13)));
        assert_eq!(parse_cents("0"), Some(Ok(0)));
        assert_eq!(parse_cents("-1"), Some(Err(())));
        assert_eq!(parse_cents("abc"), None);
        assert_eq!(parse_cents("1.2.3"), None);
    }

    #[test]
    fn reads_a_v1_export_with_its_legacy_header() {
        let text = "Quantity;Name;Passcode;Set;CollectionRarity;Archetype;Condition;Language;FirstEdition;Price;Comment;Created;Date;Total\n\
                    2;Dark Magician;46986414;LOB;ultra_rare;'=Spellcaster;NM;EN;true;2.50;;2026-01-02;2026-01-03;5.00\n";
        let cards = read_cards(text).unwrap();
        assert_eq!(cards.len(), 1);
        let card = &cards[0].card;
        assert_eq!(
            (card.quantity, card.price_cents, card.first_edition),
            (2, 250, true)
        );
        assert_eq!(card.rarity, CollectionRarity::ULTRA_RARE);
        assert_eq!(card.archetype.as_deref(), Some("=Spellcaster"));
        // Read back as the same calendar day, in this machine's zone.
        assert_eq!(
            local_date(cards[0].created_at.as_deref().unwrap()),
            "2026-01-02"
        );
    }

    #[test]
    fn refuses_the_whole_file_and_names_the_lines() {
        let text = "passcode;name;language;quantity;set;rarity;condition;price\n\
                    1;A;EN;-5;LOB;RARE;NM;1\n\
                    2;B;EN;1;LOB;SHINY;NM;1\n\
                    x;C;EN;1;LOB;RARE;NM;abc\n\
                    4;D;EN;1;LOB;RARE;NM;1\n";
        let error = read_cards(text).err().unwrap();
        assert_eq!(error.code, ErrorCode::CsvInvalidRows);
        assert!(error.message.starts_with("Nothing was imported. Invalid line 2: quantity '-5' min; line 3: rarity 'SHINY' unknown_value; line 4:"), "{}", error.message);
        assert_eq!(
            error
                .fields
                .iter()
                .filter_map(|f| f.line)
                .collect::<Vec<_>>(),
            [2, 3, 4, 4]
        );
    }

    #[test]
    fn reports_missing_columns_and_empty_files() {
        assert_eq!(read_cards("").err().unwrap().code, ErrorCode::CsvEmpty);
        let error = read_cards("name;quantity\nA;1\n").err().unwrap();
        assert_eq!(error.code, ErrorCode::CsvMissingColumns);
        assert_eq!(
            error.message,
            "Missing column(s): passcode, language, set, rarity, condition, price"
        );
    }
}
