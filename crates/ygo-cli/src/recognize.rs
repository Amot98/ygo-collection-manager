//! `recognize`: runs the core's photo recognition (« Ajouter depuis une photo ») on photos or
//! folders of photos, and measures it. Nothing is written.
//!
//! A file named after its card (`LOB-FR001.jpg`, `LOB-FR001 (2).jpg`, `ROTD-EN045_holo.png`) is
//! checked against that code, and the summary counts the right answers.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Instant;

use regex::Regex;
use serde::Serialize;
use ygo_core::recognize::{self, PhotoCard};
use ygo_core::settings::CardLanguage;
use ygo_core::storage::Db;
use ygo_core::{AppError, AppResult, ErrorCode};

const EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "bmp", "tif", "tiff", "heic", "heif", "webp",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    images: Vec<ImageReport>,
    summary: Summary,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Summary {
    images: usize,
    /// Photos that could not be opened (unknown format, HEIC without its Windows extension…).
    unreadable: usize,
    /// Photos named after their card, and among them those whose code the Database has.
    with_expected: usize,
    expected_in_database: usize,
    /// The code read exactly: set, language and number.
    code_read: usize,
    /// The card found first, whatever its printing.
    card_correct: usize,
    /// The card found first with its printing (set and number).
    printing_correct: usize,
    /// The card found first, its printing left to choose.
    printing_to_choose: usize,
    first_edition: usize,
    average_ms: u128,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImageReport {
    path: String,
    ms: u128,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<AppError>,
    #[serde(skip_serializing_if = "Option::is_none")]
    expected: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    expected_passcode: Option<u32>,
    cards: Vec<PhotoCard>,
    first_edition: bool,
    /// The best card code read, confirmed or not.
    #[serde(skip_serializing_if = "Option::is_none")]
    code: Option<String>,
    rotation: u32,
    /// What each pass read, in order.
    lines: Vec<Vec<String>>,
}

pub fn run(db: &Db, args: &[String]) -> Result<AppResult<Report>, String> {
    let paths = expand(args)?;
    if paths.is_empty() {
        return Err("recognize: no image found".to_owned());
    }
    let mut images = Vec::new();
    for path in &paths {
        match image(db, path) {
            Ok(report) => images.push(report),
            Err(error) => return Ok(Err(error)),
        }
    }
    let summary = summarise(&images);
    Ok(Ok(Report { images, summary }))
}

fn expand(args: &[String]) -> Result<Vec<PathBuf>, String> {
    let mut paths = Vec::new();
    for arg in args {
        let path = PathBuf::from(arg);
        if path.is_dir() {
            let mut inside: Vec<PathBuf> = std::fs::read_dir(&path)
                .map_err(|e| format!("recognize: {arg}: {e}"))?
                .filter_map(|entry| entry.ok().map(|e| e.path()))
                .filter(|p| {
                    p.extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| EXTENSIONS.contains(&e.to_lowercase().as_str()))
                })
                .collect();
            inside.sort();
            paths.extend(inside);
        } else if path.is_file() {
            paths.push(path);
        } else {
            return Err(format!("recognize: {arg}: no such file or folder"));
        }
    }
    Ok(paths)
}

fn image(db: &Db, path: &Path) -> AppResult<ImageReport> {
    let started = Instant::now();
    let expected = expected(path);
    let expected_passcode = match &expected {
        Some(code) => passcode_of(db, code)?,
        None => None,
    };
    let mut report = ImageReport {
        path: path.display().to_string(),
        ms: 0,
        error: None,
        expected,
        expected_passcode,
        cards: Vec::new(),
        first_edition: false,
        code: None,
        rotation: 0,
        lines: Vec::new(),
    };
    match recognize::recognize_photo(db, path, CardLanguage::En) {
        Ok(found) => {
            report.cards = found.cards;
            report.first_edition = found.first_edition;
            report.code = found.diagnostics.code;
            report.rotation = found.diagnostics.rotation;
            report.lines = found.diagnostics.lines;
        }
        // One photo that does not open does not stop the others.
        Err(error) if error.code == ErrorCode::PhotoUnreadable => report.error = Some(error),
        Err(error) => return Err(error),
    }
    report.ms = started.elapsed().as_millis();
    Ok(report)
}

fn summarise(images: &[ImageReport]) -> Summary {
    let mut summary = Summary {
        images: images.len(),
        ..Summary::default()
    };
    for image in images {
        summary.unreadable += usize::from(image.error.is_some());
        summary.with_expected += usize::from(image.expected.is_some());
        summary.expected_in_database += usize::from(image.expected_passcode.is_some());
        summary.first_edition += usize::from(image.first_edition);
        summary.code_read += usize::from(image.expected.is_some() && image.code == image.expected);
        let (Some(card), Some(expected)) = (image.cards.first(), &image.expected) else {
            continue;
        };
        if image.expected_passcode != Some(card.passcode) {
            continue;
        }
        summary.card_correct += 1;
        let printing = card
            .set
            .as_ref()
            .zip(card.number.as_ref())
            .map(|(set, number)| format!("{set}-{number}"));
        if printing.is_none() {
            summary.printing_to_choose += 1;
        } else if printing == printing_key(expected) {
            summary.printing_correct += 1;
        }
    }
    if !images.is_empty() {
        summary.average_ms = images.iter().map(|i| i.ms).sum::<u128>() / images.len() as u128;
    }
    summary
}

static FILE_CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([A-Z0-9]{2,5})-([A-Z]{0,2})(\d{1,3})").expect("regex"));

/// The code a photo is named after, if it is: `lob-fr001 (2).jpg` → `LOB-FR001`.
fn expected(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?.to_uppercase();
    let found = FILE_CODE.captures(&stem)?;
    Some(format!("{}-{}{}", &found[1], &found[2], &found[3]))
}

/// `LOB-FR001` → `LOB-001`: the printing, whatever the card's language.
fn printing_key(code: &str) -> Option<String> {
    let (set, suffix) = code.split_once('-')?;
    Some(format!(
        "{set}-{}",
        suffix.trim_start_matches(|c: char| c.is_ascii_alphabetic())
    ))
}

/// The passcode of a printing named by its code, if the Database has it.
fn passcode_of(db: &Db, code: &str) -> AppResult<Option<u32>> {
    let Some((set, number)) = printing_key(code).and_then(|key| {
        key.split_once('-')
            .map(|(s, n)| (s.to_owned(), n.to_owned()))
    }) else {
        return Ok(None);
    };
    db.read(|conn| {
        let mut statement =
            conn.prepare("select passcode from set_cards where set_code = ?1 and number = ?2")?;
        let mut rows = statement.query_map((&set, &number), |r| r.get(0))?;
        Ok(rows.next().transpose()?)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn takes_the_expected_code_from_the_file_name() {
        assert_eq!(
            expected(Path::new("photos/lob-fr001 (2).jpg")).as_deref(),
            Some("LOB-FR001")
        );
        assert_eq!(
            expected(Path::new("RA01-EN054_holo.png")).as_deref(),
            Some("RA01-EN054")
        );
        assert_eq!(expected(Path::new("IMG_2041.jpg")), None);
        assert_eq!(printing_key("LOB-FR001").as_deref(), Some("LOB-001"));
    }
}
