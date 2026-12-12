//! Where each value goes on Konami's two European deck sheets.
//!
//! The English sheet is a PDF form: values go into its fields, by name. The French one has no
//! fields: values are written in its boxes, whose positions (points from the bottom-left corner of
//! the A4 page) were measured on the sheet Konami publishes.

use super::{DeckSheetLanguage, Line, SheetContent};

/// Where a value goes.
#[derive(Debug, Clone, PartialEq)]
pub(super) enum Target {
    /// A field of the form, by name (compared without case: the English sheet spells
    /// « Mon 1 number » but « Mon 2 Number »).
    Field(String),
    /// A box of the page: `[left, bottom, right, top]`.
    Rect([f32; 4]),
}

/// How a value is written in its box.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) enum Style {
    /// Left-aligned, made smaller then narrower until it fits: a card name is never cut.
    Text,
    /// Centred, one or two digits or a letter.
    Number,
    /// One character per cell of `n` equal cells (an id, a date).
    Comb(u8),
}

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Slot {
    pub target: Target,
    pub text: String,
    pub style: Style,
}

/// Rows each column of the sheet has.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Capacity {
    pub main: usize,
    pub extra_side: usize,
}

pub(super) fn capacity(sheet: DeckSheetLanguage) -> Capacity {
    match sheet {
        DeckSheetLanguage::Fr => Capacity {
            main: 20,
            extra_side: 15,
        },
        DeckSheetLanguage::En => Capacity {
            main: 18,
            extra_side: 15,
        },
    }
}

/// The file Konami publishes for this sheet.
pub(super) fn file_name(sheet: DeckSheetLanguage) -> &'static str {
    match sheet {
        DeckSheetLanguage::Fr => "YGO_Constructed_Decklist_FR.pdf",
        DeckSheetLanguage::En => "YGO_Constructed_Decklist_EN.pdf",
    }
}

/// Every value of the sheet, empty ones left out.
pub(super) fn slots(sheet: DeckSheetLanguage, content: &SheetContent) -> Vec<Slot> {
    let slots = match sheet {
        DeckSheetLanguage::Fr => french(content),
        DeckSheetLanguage::En => english(content),
    };
    slots.into_iter().filter(|s| !s.text.is_empty()).collect()
}

/// The fields of the English form the sheet needs, to recognise it.
pub(super) fn english_fields() -> Vec<String> {
    english(&SheetContent::default())
        .into_iter()
        .filter_map(|slot| match slot.target {
            Target::Field(name) => Some(name),
            Target::Rect(_) => None,
        })
        .collect()
}

fn total(lines: &[Line]) -> String {
    match lines.iter().map(|l| l.count).sum::<u32>() {
        0 => String::new(),
        n => n.to_string(),
    }
}

fn english(c: &SheetContent) -> Vec<Slot> {
    let field = |name: &str, text: String, style: Style| Slot {
        target: Target::Field(name.to_owned()),
        text,
        style,
    };
    let (year, month, day) = match c.date {
        Some((y, m, d)) => (format!("{y:04}"), format!("{m:02}"), format!("{d:02}")),
        None => Default::default(),
    };
    let full_name = format!(
        "{} {}",
        c.player.first_name.trim(),
        c.player.last_name.trim()
    )
    .trim()
    .to_owned();
    let mut out = vec![
        field("Full Name", full_name, Style::Text),
        field(
            "Konami Player ID",
            c.player.player_id.trim().to_owned(),
            Style::Comb(10),
        ),
        field("Month", month, Style::Comb(2)),
        field("Day", day, Style::Comb(2)),
        field("Year", year, Style::Comb(4)),
        field("Last Initial", c.last_initial(), Style::Number),
        field("Event Name", c.event.trim().to_owned(), Style::Text),
        field("Main Deck Total", c.main_total(), Style::Number),
        field("Total Mon Cards", total(&c.monsters), Style::Number),
        field("Total Spell Cards", total(&c.spells), Style::Number),
        field("Total Trap Cards", total(&c.traps), Style::Number),
        field("Total Side Number", total(&c.side), Style::Number),
        field("Total Extra Deck", total(&c.extra), Style::Number),
    ];
    let columns: [(&str, &[Line], usize); 5] = [
        ("Mon", &c.monsters, 18),
        ("Spell", &c.spells, 18),
        ("Trap", &c.traps, 18),
        ("Side", &c.side, 15),
        ("Extra", &c.extra, 15),
    ];
    for (prefix, lines, rows) in columns {
        for row in 0..rows {
            let line = lines.get(row);
            out.push(field(
                &format!("{prefix} {} Number", row + 1),
                line.map(|l| l.count.to_string()).unwrap_or_default(),
                Style::Number,
            ));
            out.push(field(
                &format!("{prefix} {} Name", row + 1),
                line.map(|l| l.name.clone()).unwrap_or_default(),
                Style::Text,
            ));
        }
    }
    out
}

/// Height of a row of the French sheet's tables.
const FR_ROW: f32 = 15.48;
/// Top of the first row of the Main Deck tables, and of the Side and Extra Deck tables.
const FR_MAIN_TOP: f32 = 700.5;
const FR_SIDE_TOP: f32 = 344.4;
/// `(count left, name left, right)` of each table.
const FR_MONSTERS: (f32, f32, f32) = (36.1, 55.6, 191.8);
const FR_SPELLS: (f32, f32, f32) = (208.9, 228.3, 373.2);
const FR_TRAPS: (f32, f32, f32) = (393.2, 413.2, 558.1);
const FR_SIDE: (f32, f32, f32) = FR_MONSTERS;
const FR_EXTRA: (f32, f32, f32) = FR_SPELLS;

/// A table of the French sheet: its columns, its lines, the top of its first row, its rows.
type Table<'a> = ((f32, f32, f32), &'a [Line], f32, usize);

fn french(c: &SheetContent) -> Vec<Slot> {
    let rect = |left: f32, bottom: f32, right: f32, top: f32, text: String, style: Style| Slot {
        target: Target::Rect([left, bottom, right, top]),
        text,
        style,
    };
    let mut out = vec![
        rect(
            228.2,
            762.4,
            333.1,
            777.9,
            c.player.first_name.trim().to_owned(),
            Style::Text,
        ),
        rect(
            353.1,
            762.4,
            493.5,
            777.9,
            c.player.last_name.trim().to_owned(),
            Style::Text,
        ),
        rect(513.5, 762.4, 558.1, 777.9, c.last_initial(), Style::Number),
        rect(
            75.0,
            731.5,
            208.9,
            747.0,
            c.player.country.trim().to_owned(),
            Style::Text,
        ),
        rect(
            273.0,
            731.5,
            473.4,
            747.0,
            c.player.player_id.trim().to_owned(),
            Style::Comb(10),
        ),
        rect(493.5, 731.5, 558.1, 747.0, c.main_total(), Style::Number),
    ];
    let tables: [Table; 5] = [
        (FR_MONSTERS, &c.monsters, FR_MAIN_TOP, 20),
        (FR_SPELLS, &c.spells, FR_MAIN_TOP, 20),
        (FR_TRAPS, &c.traps, FR_MAIN_TOP, 20),
        (FR_SIDE, &c.side, FR_SIDE_TOP, 15),
        (FR_EXTRA, &c.extra, FR_SIDE_TOP, 15),
    ];
    for ((count_left, name_left, right), lines, top, rows) in tables {
        for (row, line) in lines.iter().take(rows).enumerate() {
            let row_top = top - FR_ROW * row as f32;
            let bottom = row_top - FR_ROW;
            out.push(rect(
                count_left,
                bottom,
                name_left,
                row_top,
                line.count.to_string(),
                Style::Number,
            ));
            out.push(rect(
                name_left,
                bottom,
                right,
                row_top,
                line.name.clone(),
                Style::Text,
            ));
        }
        // The totals row follows the last one.
        let total_top = top - FR_ROW * rows as f32;
        out.push(rect(
            count_left,
            total_top - FR_ROW,
            name_left,
            total_top,
            total(lines),
            Style::Number,
        ));
    }
    out
}
