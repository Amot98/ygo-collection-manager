//! `recognize`: the spike behind "scan a card with a phone". Reads photos of cards with the OCR
//! built into Windows, finds the printed card code (`LOB-FR001`), and looks it up in the
//! Database. Nothing is written: it only measures how often a photo reads back to the right
//! printing.
//!
//! A file named after its card (`LOB-FR001.jpg`, `LOB-FR001 (2).jpg`, `ROTD-EN045_holo.png`) is
//! checked against that code, and the summary counts the right answers.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::Instant;

use regex::Regex;
use serde::Serialize;
use ygo_core::AppResult;
use ygo_core::storage::Db;
use ygo_core::text::fold;
use ygo_core::vocabulary::Language;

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
    /// Photos the OCR could not open (unknown format, HEIC without its Windows extension…).
    unreadable: usize,
    /// Photos where a code was read and found in the Database.
    code_found: usize,
    /// Photos named after their card, and among them those read to that very code.
    with_expected: usize,
    correct: usize,
    /// Photos where the card's name was also read (in any language), confirming the code.
    name_confirmed: usize,
    /// Photos without a code where a line was exactly a card name.
    name_only: usize,
    first_edition: usize,
    average_ms: u128,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImageReport {
    path: String,
    ms: u128,
    /// Clockwise turn that gave the reading (0 unless the photo was sideways).
    rotation: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    expected: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    correct: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    best: Option<Printing>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    others: Vec<Printing>,
    first_edition: bool,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    by_name: Vec<NameHit>,
    lines: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Printing {
    /// The code as the card prints it, OCR mistakes corrected: `LOB-FR001`.
    code: String,
    /// What the OCR read.
    read: String,
    /// Whether a letter/digit confusion had to be corrected to find it.
    corrected: bool,
    set: String,
    number: String,
    language: Option<Language>,
    passcode: u32,
    name: String,
    rarities: Vec<String>,
    name_seen: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NameHit {
    passcode: u32,
    lang: String,
    name: String,
}

/// A card code as read, cut into its parts: `LOB` `FR` `001`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Candidate {
    read: String,
    set: String,
    letters: String,
    number: String,
    corrected: bool,
}

pub fn run(db: &Db, args: &[String]) -> Result<AppResult<Report>, String> {
    let paths = expand(args)?;
    if paths.is_empty() {
        return Err("recognize: no image found".to_owned());
    }
    let engine = ocr::Engine::new()?;
    let mut images = Vec::new();
    for path in &paths {
        match image(db, &engine, path) {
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

fn image(db: &Db, engine: &ocr::Engine, path: &Path) -> AppResult<ImageReport> {
    let started = Instant::now();
    let mut report = ImageReport {
        path: path.display().to_string(),
        ms: 0,
        rotation: 0,
        error: None,
        expected: expected(path),
        correct: None,
        best: None,
        others: Vec::new(),
        first_edition: false,
        by_name: Vec::new(),
        lines: Vec::new(),
    };
    // Upright first; a sideways or upside-down photo only costs more when upright reads nothing.
    for rotation in [0, 90, 270, 180] {
        let lines = match engine.read(path, rotation) {
            Ok(lines) => lines,
            Err(error) => {
                report.error = Some(error);
                break;
            }
        };
        let printings = lookup(db, &lines)?;
        let found = !printings.is_empty();
        if rotation == 0 || found {
            report.rotation = rotation;
            report.first_edition = first_edition(&lines);
            report.lines = lines;
            let mut printings = printings.into_iter();
            report.best = printings.next();
            report.others = printings.collect();
        }
        if found {
            break;
        }
    }
    if report.best.is_none() && report.error.is_none() {
        report.by_name = by_name(db, &report.lines)?;
    }
    if let Some(expected) = &report.expected {
        report.correct = Some(report.best.as_ref().is_some_and(|b| &b.code == expected));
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
        summary.code_found += usize::from(image.best.is_some());
        summary.with_expected += usize::from(image.expected.is_some());
        summary.correct += usize::from(image.correct == Some(true));
        summary.name_confirmed += usize::from(image.best.as_ref().is_some_and(|b| b.name_seen));
        summary.name_only += usize::from(image.best.is_none() && !image.by_name.is_empty());
        summary.first_edition += usize::from(image.first_edition);
    }
    if !images.is_empty() {
        summary.average_ms = images.iter().map(|i| i.ms).sum::<u128>() / images.len() as u128;
    }
    summary
}

// --- Reading the code ------------------------------------------------------------------------

static DASHES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s*[-‐‑‒–—―~_=]\s*").expect("regex"));
static CODE: LazyLock<Regex> = LazyLock::new(|| {
    // `LOB-FR001`, and `LOB-FR 001` when the OCR splits the letters from the number.
    Regex::new(r"(?:^|[^A-Z0-9])([A-Z0-9]{2,5})-([A-Z0-9]{0,2} ?[A-Z0-9]{2,4})(?:$|[^A-Z0-9])")
        .expect("regex")
});
// `CTI 5-FR005`: the OCR cut the set code in two.
static SPLIT_SET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(^|[^A-Z0-9])([A-Z0-9]{1,3}) ([A-Z0-9]{1,3})-").expect("regex"));
static FILE_CODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([A-Z0-9]{2,5})-([A-Z]{0,2})(\d{1,3})").expect("regex"));

/// The code a photo is named after, if it is: `lob-fr001 (2).jpg` → `LOB-FR001`.
fn expected(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?.to_uppercase();
    let found = FILE_CODE.captures(&stem)?;
    Some(format!("{}-{}{}", &found[1], &found[2], &found[3]))
}

/// Every way the lines can be read as a card code, the literal reading of each first.
fn candidates(lines: &[String]) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    let mut readable = Vec::new();
    for line in lines {
        let line = DASHES.replace_all(&line.to_uppercase(), "-").into_owned();
        let joined = SPLIT_SET.replace_all(&line, "${1}${2}${3}-").into_owned();
        readable.push(line);
        if joined != *readable.last().expect("pushed") {
            readable.push(joined);
        }
    }
    for line in &readable {
        for found in CODE.captures_iter(line) {
            let set = &found[1];
            let suffix = found[2].replace(' ', "");
            let read = format!("{set}-{suffix}");
            let mut readings = Vec::new();
            for lang_len in [2, 1, 0] {
                if lang_len >= suffix.len() {
                    continue;
                }
                let (letters_read, number_read) = suffix.split_at(lang_len);
                let letters: String = letters_read.chars().map(as_letter).collect();
                let number: String = number_read.chars().map(as_digit).collect();
                if !letters.chars().all(|c| c.is_ascii_uppercase())
                    || !number.chars().all(|c| c.is_ascii_digit())
                    || number.len() > 3
                {
                    continue;
                }
                let fixed = letters != letters_read || number != number_read;
                for (variant, swapped) in set_variants(set) {
                    let candidate = Candidate {
                        read: read.clone(),
                        set: variant,
                        letters: letters.clone(),
                        number: number.clone(),
                        corrected: fixed || swapped,
                    };
                    readings.push(candidate);
                }
            }
            readings.sort_by_key(|c| c.corrected);
            for candidate in readings {
                let known = out.iter().any(|c| {
                    c.set == candidate.set
                        && c.letters == candidate.letters
                        && c.number == candidate.number
                });
                if !known {
                    out.push(candidate);
                }
            }
        }
    }
    out
}

/// The set code as read, then with each letter/digit the OCR confuses swapped: set codes mix
/// both (`RA01`, `OP23`), so neither reading can be assumed.
fn set_variants(set: &str) -> Vec<(String, bool)> {
    let mut variants = vec![(String::new(), false)];
    for c in set.chars() {
        let mut next = Vec::new();
        for (prefix, swapped) in &variants {
            next.push((format!("{prefix}{c}"), *swapped));
            if let Some(other) = confusable(c) {
                next.push((format!("{prefix}{other}"), true));
            }
        }
        variants = next;
    }
    variants
}

fn confusable(c: char) -> Option<char> {
    Some(match c {
        'O' => '0',
        '0' => 'O',
        'I' => '1',
        '1' => 'I',
        'S' => '5',
        '5' => 'S',
        'B' => '8',
        '8' => 'B',
        'Z' => '2',
        '2' => 'Z',
        'G' => '6',
        '6' => 'G',
        _ => return None,
    })
}

fn as_digit(c: char) -> char {
    match c {
        'O' | 'D' | 'Q' => '0',
        'I' | 'L' | 'T' => '1',
        'Z' => '2',
        'S' => '5',
        'G' => '6',
        'B' => '8',
        other => other,
    }
}

fn as_letter(c: char) -> char {
    match c {
        '0' => 'O',
        '1' => 'I',
        '5' => 'S',
        '6' => 'G',
        '8' => 'B',
        '2' => 'Z',
        other => other,
    }
}

/// The language a card code's letters give: current codes (`FR`), and the one-letter codes of
/// the first European prints (`F`).
fn language(letters: &str) -> Option<Language> {
    Some(match letters {
        "EN" | "E" => Language::EN,
        "FR" | "F" => Language::FR,
        "DE" | "G" => Language::DE,
        "IT" | "I" => Language::IT,
        "SP" | "S" => Language::ES,
        "PT" | "P" => Language::PT,
        _ => return None,
    })
}

static FIRST_EDITION: LazyLock<Regex> = LazyLock::new(|| {
    // 1st Edition, 1re/1ère Édition, 1. Auflage, 1a Edizione, 1a Edición, 1.ª Edição.
    Regex::new(r"[1il]\s*(st|re|ere|\.|a|\.a|ª|\.ª)?\s*(edition|auflage|edizione|edicion|edicao)")
        .expect("regex")
});

fn first_edition(lines: &[String]) -> bool {
    lines.iter().any(|line| FIRST_EDITION.is_match(&fold(line)))
}

// --- Looking it up ---------------------------------------------------------------------------

/// The printings the lines' codes name, best first: read without correction, with a known
/// language, and with the card's name also on the photo.
fn lookup(db: &Db, lines: &[String]) -> AppResult<Vec<Printing>> {
    let candidates = candidates(lines);
    if candidates.is_empty() {
        return Ok(Vec::new());
    }
    let folded: Vec<String> = lines.iter().map(|l| fold(l)).collect();
    let mut found: Vec<Printing> = db.read(|conn| {
        let mut printings = conn.prepare(
            "select s.passcode, c.name, group_concat(distinct s.rarity)
               from set_cards s join cards c on c.passcode = s.passcode
              where s.set_code = ?1 and s.number = ?2
              group by s.passcode, c.name",
        )?;
        let mut names = conn.prepare(
            "select name_sort from cards where passcode = ?1
             union select name_sort from card_translations where passcode = ?1",
        )?;
        let mut found = Vec::new();
        for candidate in &candidates {
            let rows: Vec<(u32, String, String)> = printings
                .query_map((&candidate.set, &candidate.number), |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })?
                .collect::<Result<_, _>>()?;
            for (passcode, name, rarities) in rows {
                let known: Vec<String> = names
                    .query_map([passcode], |r| r.get(0))?
                    .collect::<Result<_, _>>()?;
                found.push(Printing {
                    code: format!(
                        "{}-{}{}",
                        candidate.set, candidate.letters, candidate.number
                    ),
                    read: candidate.read.clone(),
                    corrected: candidate.corrected,
                    set: candidate.set.clone(),
                    number: candidate.number.clone(),
                    language: language(&candidate.letters),
                    passcode,
                    name,
                    rarities: rarities.split(',').map(str::to_owned).collect(),
                    name_seen: known.iter().any(|n| name_seen(n, &folded)),
                });
            }
        }
        Ok(found)
    })?;
    let score = |p: &Printing| {
        u8::from(!p.corrected) + u8::from(p.language.is_some()) * 2 + u8::from(p.name_seen) * 4
    };
    // Stable: equal scores keep the literal reading first.
    found.sort_by_key(|p| std::cmp::Reverse(score(p)));
    Ok(found)
}

/// Whether a line of the photo reads as this name, allowing a few OCR mistakes.
fn name_seen(name: &str, lines: &[String]) -> bool {
    lines.iter().any(|line| {
        line.contains(name) || {
            let longest = name.chars().count().max(line.chars().count());
            longest > 0 && distance(name, line) * 5 <= longest
        }
    })
}

fn distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut previous = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let current = row[j + 1];
            row[j + 1] = (previous + usize::from(ca != *cb))
                .min(row[j] + 1)
                .min(row[j + 1] + 1);
            previous = current;
        }
    }
    row[b.len()]
}

/// Cards whose name, in any language, is exactly a line of the photo: what is left when no code
/// was read.
fn by_name(db: &Db, lines: &[String]) -> AppResult<Vec<NameHit>> {
    db.read(|conn| {
        let mut statement = conn.prepare(
            "select passcode, 'en', name from cards where name_sort = ?1
             union all select passcode, lang, name from card_translations where name_sort = ?1",
        )?;
        let mut hits = Vec::new();
        for line in lines {
            let folded = fold(line.trim());
            if folded.chars().count() < 4 {
                continue;
            }
            let rows: Vec<NameHit> = statement
                .query_map([&folded], |r| {
                    Ok(NameHit {
                        passcode: r.get(0)?,
                        lang: r.get(1)?,
                        name: r.get(2)?,
                    })
                })?
                .collect::<Result<_, _>>()?;
            hits.extend(rows);
        }
        Ok(hits)
    })
}

// --- The OCR ---------------------------------------------------------------------------------

#[cfg(windows)]
mod ocr {
    use std::path::Path;

    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapRotation, BitmapTransform,
        ColorManagementMode, ExifOrientationMode,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::core::HSTRING;

    pub struct Engine(OcrEngine);

    fn w<T>(result: windows::core::Result<T>) -> Result<T, String> {
        result.map_err(|e| e.message().to_string())
    }

    impl Engine {
        /// English recognition: card codes are Latin letters and digits whatever the card's
        /// language, and the French recogniser, when it is the only one, reads them as well.
        pub fn new() -> Result<Self, String> {
            let english = w(Language::CreateLanguage(&HSTRING::from("en-US")))?;
            OcrEngine::TryCreateFromLanguage(&english)
                .or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())
                .map(Engine)
                .map_err(|_| "recognize: Windows has no OCR language installed".to_owned())
        }

        pub fn read(&self, path: &Path, rotation: u32) -> Result<Vec<String>, String> {
            let path = std::path::absolute(path).map_err(|e| e.to_string())?;
            let file = w(w(StorageFile::GetFileFromPathAsync(&HSTRING::from(
                path.as_os_str(),
            )))?
            .join())?;
            let stream = w(w(file.OpenAsync(FileAccessMode::Read))?.join())?;
            let decoder = w(w(BitmapDecoder::CreateAsync(&stream))?.join())?;
            let transform = w(BitmapTransform::new())?;
            let (width, height) = (w(decoder.PixelWidth())?, w(decoder.PixelHeight())?);
            let max = w(OcrEngine::MaxImageDimension())?;
            if width.max(height) > max {
                let scale = f64::from(max) / f64::from(width.max(height));
                w(transform.SetScaledWidth((f64::from(width) * scale) as u32))?;
                w(transform.SetScaledHeight((f64::from(height) * scale) as u32))?;
            }
            w(transform.SetRotation(match rotation {
                90 => BitmapRotation::Clockwise90Degrees,
                180 => BitmapRotation::Clockwise180Degrees,
                270 => BitmapRotation::Clockwise270Degrees,
                _ => BitmapRotation::None,
            }))?;
            let bitmap = w(w(decoder.GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &transform,
                ExifOrientationMode::RespectExifOrientation,
                ColorManagementMode::DoNotColorManage,
            ))?
            .join())?;
            let result = w(w(self.0.RecognizeAsync(&bitmap))?.join())?;
            let mut lines = Vec::new();
            for line in w(result.Lines())? {
                lines.push(w(line.Text())?.to_string());
            }
            Ok(lines)
        }
    }
}

#[cfg(not(windows))]
mod ocr {
    use std::path::Path;

    pub struct Engine;

    impl Engine {
        pub fn new() -> Result<Self, String> {
            Err("recognize: the OCR is Windows' own; this system has none".to_owned())
        }

        pub fn read(&self, _: &Path, _: u32) -> Result<Vec<String>, String> {
            unreachable!()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(line: &str) -> Vec<String> {
        candidates(&[line.to_owned()])
            .into_iter()
            .map(|c| format!("{}-{}{}", c.set, c.letters, c.number))
            .collect()
    }

    #[test]
    fn reads_a_code_first_as_printed() {
        assert_eq!(codes("LOB-FR001")[0], "LOB-FR001");
        assert_eq!(codes("lob – fr 001")[0], "LOB-FR001");
        assert_eq!(codes("ATK 2500 LOB-E001 DEF")[0], "LOB-E001");
        assert!(codes("CTI 5-FR005").contains(&"CT15-FR005".to_owned()));
    }

    #[test]
    fn corrects_the_usual_confusions() {
        // The number takes digits, the letters take letters.
        assert!(codes("LOB-FROOI").contains(&"LOB-FR001".to_owned()));
        assert!(codes("LOB-F8001").contains(&"LOB-FB001".to_owned()));
        // The set code may be either: both readings are offered.
        let read = codes("RAOI-FR054");
        assert!(read.contains(&"RA01-FR054".to_owned()));
        assert!(read.contains(&"RAOI-FR054".to_owned()));
    }

    #[test]
    fn ignores_what_is_not_a_code() {
        assert!(codes("ATK/2500 DEF/2100").is_empty());
        assert!(codes("Dragon Blanc aux Yeux Bleus").is_empty());
    }

    #[test]
    fn names_the_language() {
        assert_eq!(language("FR"), Some(Language::FR));
        assert_eq!(language("SP"), Some(Language::ES));
        assert_eq!(language("G"), Some(Language::DE));
        assert_eq!(language("AE"), None);
    }

    #[test]
    fn spots_a_first_edition() {
        assert!(first_edition(&["1st Edition".to_owned()]));
        assert!(first_edition(&["1re Édition".to_owned()]));
        assert!(first_edition(&["1. Auflage".to_owned()]));
        assert!(!first_edition(&["Édition limitée".to_owned()]));
    }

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
    }

    #[test]
    fn sees_a_name_through_small_mistakes() {
        assert!(name_seen(
            "dragon blanc aux yeux bleus",
            &["dragon bianc aux yeux bleus".to_owned()]
        ));
        assert!(!name_seen(
            "dragon blanc aux yeux bleus",
            &["magicien sombre".to_owned()]
        ));
    }
}
