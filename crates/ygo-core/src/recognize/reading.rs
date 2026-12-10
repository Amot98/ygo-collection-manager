//! What the OCR's lines can say about a card, without the Database: card codes (`LOB-FR001`),
//! passcodes, names worth looking up, "1st Edition", the language the text is in. Every reading
//! allows for the OCR's usual mistakes (O/0, I/1, S/5, a dash lost or read as a letter).

use std::sync::LazyLock;

use regex::Regex;

use crate::text::fold;
use crate::vocabulary::Language;

/// A card code as read, cut into its parts: `LOB` `FR` `001`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Candidate {
    /// What the OCR read, for the log.
    pub read: String,
    pub set: String,
    pub letters: String,
    pub number: String,
    /// A letter/digit confusion had to be corrected, or the dash was missing.
    pub corrected: bool,
}

static DASHES: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\s*[-‐‑‒–—―~_=]\s*").expect("regex"));
// `LOB-FR001`, and `LOB-FR 001` when the OCR splits the letters from the number.
static CODE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?:^|[^A-Z0-9])([A-Z0-9]{2,5})-([A-Z0-9]{0,2} ?[A-Z0-9]{2,4})(?:$|[^A-Z0-9])")
        .expect("regex")
});
// `RA05UEN037`, `RA05EN037`: the dash lost or read as a letter. Only with a language cards
// print, so that any word followed by digits is not taken for a code.
static UNDASHED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?:^|[^A-Z0-9])([A-Z0-9]{3,4})[A-Z0-9]?(EN|FR|DE|IT|SP|PT)([0-9OIDSBZ]{3})(?:$|[^A-Z0-9])",
    )
    .expect("regex")
});
// `CTI 5-FR005`: the OCR cut the set code in two.
static SPLIT_SET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(^|[^A-Z0-9])([A-Z0-9]{1,3}) ([A-Z0-9]{1,3})-").expect("regex"));
// `262.37713`: a speck read as a mark between two digits.
static INNER_MARK: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\d)[.,'](\d)").expect("regex"));
// The passcode printed bottom left: eight digits, a few of them possibly read as letters.
static PASSCODE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:^|[^A-Z0-9])([0-9OILSB]{8})(?:$|[^A-Z0-9])").expect("regex"));
static QUOTED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"["“”«»]\s*([^"“”«»]{4,})"#).expect("regex"));
static FIRST_EDITION: LazyLock<Regex> = LazyLock::new(|| {
    // 1st Edition, 1re/1ère Édition, 1. Auflage, 1a Edizione, 1a Edición, 1.ª Edição.
    Regex::new(r"[1il]\s*(st|re|ere|\.|a|\.a|ª|\.ª)?\s*(edition|auflage|edizione|edicion|edicao)")
        .expect("regex")
});

/// Every way the lines can be read as a card code, the literal reading of each first.
pub(super) fn candidates(lines: &[String]) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    let mut readable = Vec::new();
    for line in lines {
        let line = DASHES.replace_all(&line.to_uppercase(), "-").into_owned();
        let joined = SPLIT_SET.replace_all(&line, "${1}${2}${3}-").into_owned();
        if joined != line {
            readable.push(joined);
        }
        readable.push(line);
    }
    for line in &readable {
        let mut readings = Vec::new();
        for found in CODE.captures_iter(line) {
            let set = &found[1];
            let suffix = found[2].replace(' ', "");
            let read = format!("{set}-{suffix}");
            for lang_len in [2, 1, 0] {
                if lang_len >= suffix.len() {
                    continue;
                }
                let (letters, number) = suffix.split_at(lang_len);
                readings.extend(readings_of(&read, set, letters, number, false));
            }
        }
        for found in UNDASHED.captures_iter(line) {
            readings.extend(readings_of(
                &found[0], &found[1], &found[2], &found[3], true,
            ));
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
    out
}

/// The codes one reading can stand for: letters as letters, the number as digits, and every
/// spelling of the set code.
fn readings_of(
    read: &str,
    set: &str,
    letters_read: &str,
    number_read: &str,
    corrected: bool,
) -> Vec<Candidate> {
    let letters: String = letters_read.chars().map(as_letter).collect();
    let number: String = number_read.chars().map(as_digit).collect();
    if !letters.chars().all(|c| c.is_ascii_uppercase())
        || !number.chars().all(|c| c.is_ascii_digit())
        || number.len() > 3
    {
        return Vec::new();
    }
    let fixed = corrected || letters != letters_read || number != number_read;
    set_variants(set)
        .into_iter()
        .map(|(variant, swapped)| Candidate {
            read: read
                .trim_matches(|c: char| !c.is_ascii_alphanumeric())
                .to_owned(),
            set: variant,
            letters: letters.clone(),
            number: number.clone(),
            corrected: fixed || swapped,
        })
        .collect()
}

/// The set code as read, then with each letter/digit the OCR confuses swapped: set codes mix
/// both (`RA01`, `OP23`), so neither reading can be assumed.
pub(super) fn set_variants(set: &str) -> Vec<(String, bool)> {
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
pub(super) fn code_language(letters: &str) -> Option<Language> {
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

/// Eight-digit numbers read on the lines, letters the OCR confuses with digits corrected.
pub(super) fn passcodes_read(lines: &[String]) -> Vec<u32> {
    let mut out = Vec::new();
    for line in lines {
        let line = INNER_MARK
            .replace_all(&line.to_uppercase(), "$1$2")
            .into_owned();
        for found in PASSCODE.captures_iter(&line) {
            let digits: String = found[1].chars().map(as_digit).collect();
            let real = found[1].chars().filter(char::is_ascii_digit).count();
            if let (true, Ok(passcode)) = (real >= 6, digits.parse::<u32>())
                && !out.contains(&passcode)
            {
                out.push(passcode);
            }
        }
    }
    out
}

/// Whether the passcode shows on the photo. Its last seven digits are enough: the first is often
/// lost against the frame or merged with a mark (`9+4203749`).
pub(super) fn passcode_in(lines: &[String], passcode: u32) -> bool {
    let tail = format!("{passcode:08}")[1..].to_owned();
    lines.iter().any(|line| {
        let digits: String = line
            .to_uppercase()
            .chars()
            .filter(|c| !matches!(c, '.' | ',' | '\''))
            .map(as_digit)
            .collect();
        digits.contains(&tail)
    })
}

/// Whether a set code shows on the photo, maybe with one character wrong (`DUAI` for `DUAD`).
pub(super) fn set_seen(set: &str, lines: &[String]) -> bool {
    lines.iter().any(|line| {
        line.to_uppercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|t| (3..=5).contains(&t.len()))
            .any(|token| {
                set_variants(token).iter().any(|(v, _)| v == set)
                    || set.len() >= 4 && token.len() == set.len() && distance(set, token) <= 1
            })
    })
}

pub(super) fn first_edition(lines: &[String]) -> bool {
    lines.iter().any(|line| FIRST_EDITION.is_match(&fold(line)))
}

/// The texts that may be a card name: lines short enough to be a title, and what the effect
/// text quotes (`chaque effet de "Le Grand Bandit Galant"`), the card's own name often among it,
/// readable even when the title, printed in foil, is not.
pub(super) fn titles(lines: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in lines {
        if line.split_whitespace().count() <= 8 {
            out.push(line.clone());
        }
        for found in QUOTED.captures_iter(line) {
            out.push(found[1].to_owned());
        }
    }
    out
}

/// Folded words: `S:P Petite Chevaleresse` → `s p petite chevaleresse`.
pub(super) fn words(text: &str) -> Vec<String> {
    fold(text)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

/// Words that tell a card's text language; a word several languages share counts for each.
const LANGUAGE_WORDS: &[(Language, &[&str])] = &[
    (
        Language::FR,
        &[
            "vous", "votre", "cette", "carte", "les", "une", "des", "monstre", "de",
        ],
    ),
    (
        Language::EN,
        &["the", "your", "this", "card", "you", "can", "monster", "of"],
    ),
    (
        Language::DE,
        &[
            "der", "die", "das", "und", "karte", "deine", "kannst", "monster",
        ],
    ),
    (
        Language::IT,
        &[
            "il", "della", "questa", "carta", "puoi", "tuo", "mostro", "di",
        ],
    ),
    (
        Language::ES,
        &[
            "el", "los", "esta", "carta", "puedes", "tu", "monstruo", "de",
        ],
    ),
    (
        Language::PT,
        &[
            "os", "este", "esta", "carta", "pode", "seu", "monstro", "voce",
        ],
    ),
];

/// The words of each language found in the lines.
fn language_counts(lines: &[String]) -> Vec<(Language, usize)> {
    let all: Vec<String> = lines.iter().flat_map(|l| words(l)).collect();
    LANGUAGE_WORDS
        .iter()
        .map(|(language, list)| {
            (
                *language,
                all.iter().filter(|w| list.contains(&w.as_str())).count(),
            )
        })
        .collect()
}

/// How much of the lines reads as card text: upside-down text still comes out as lines of
/// letters, so it is words that tell the right way up.
pub(super) fn legibility(lines: &[String]) -> usize {
    language_counts(lines)
        .into_iter()
        .map(|(_, n)| n)
        .max()
        .unwrap_or(0)
}

/// The language the card's text is in, when its words leave no doubt.
pub(super) fn text_language(lines: &[String]) -> Option<Language> {
    let mut counts = language_counts(lines);
    counts.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
    match counts.as_slice() {
        [(language, first), (_, second), ..] if *first >= 4 && *first >= second + 2 => {
            Some(*language)
        }
        _ => None,
    }
}

/// Edit distance, in characters.
pub(super) fn distance(a: &str, b: &str) -> usize {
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

/// Whether a line of the photo reads as this (folded) name, allowing a few OCR mistakes.
pub(super) fn name_seen(name: &str, folded_lines: &[String]) -> bool {
    folded_lines.iter().any(|line| {
        line.contains(name) || {
            let longest = name.chars().count().max(line.chars().count());
            longest > 0 && distance(name, line) * 5 <= longest
        }
    })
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

    fn lines(text: &[&str]) -> Vec<String> {
        text.iter().map(|l| (*l).to_owned()).collect()
    }

    #[test]
    fn reads_a_code_first_as_printed() {
        assert_eq!(codes("LOB-FR001")[0], "LOB-FR001");
        assert_eq!(codes("lob – fr 001")[0], "LOB-FR001");
        assert_eq!(codes("ATK 2500 LOB-E001 DEF")[0], "LOB-E001");
        assert!(codes("CTI 5-FR005").contains(&"CT15-FR005".to_owned()));
    }

    #[test]
    fn reads_a_code_whose_dash_was_lost() {
        assert!(codes("RA05UEN037").contains(&"RA05-EN037".to_owned()));
        assert!(codes("RA05EN037").contains(&"RA05-EN037".to_owned()));
        assert!(codes("Studio 2020").is_empty());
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
    fn reads_a_passcode_even_partly() {
        let read = lines(&[
            "21858819 lère Édition ©2020 Studio",
            "38811S86 1st",
            "262.37713 LIMITED",
        ]);
        assert_eq!(passcodes_read(&read), vec![21858819, 38811586, 26237713]);
        assert!(passcodes_read(&lines(&["ATK/3000 DEF/2500"])).is_empty());
        // The first digit lost in a mark: the other seven still count.
        assert!(passcode_in(&lines(&["v: 9+4203749, w"]), 24203749));
        assert!(!passcode_in(&lines(&["ATK/2500"]), 24203749));
    }

    #[test]
    fn sees_a_set_code_with_one_mistake() {
        assert!(set_seen("DUAD", &lines(&["DUAI�"])));
        assert!(set_seen("RA05", &lines(&["RAOS-ENOI7"])));
        assert!(!set_seen("MAMO", &lines(&["DUAD"])));
    }

    #[test]
    fn names_the_language() {
        assert_eq!(code_language("FR"), Some(Language::FR));
        assert_eq!(code_language("SP"), Some(Language::ES));
        assert_eq!(code_language("G"), Some(Language::DE));
        assert_eq!(code_language("AE"), None);
        let french = lines(&[
            "Vous pouvez cibler 1 carte sur le Terrain ; bannissez-la,",
            "et aussi, vos monstres ne peuvent pas attaquer directement ce tour.",
            "Vous ne pouvez utiliser chaque effet de cette carte qu'une fois par tour.",
        ]);
        assert_eq!(text_language(&french), Some(Language::FR));
        let english = lines(&[
            "You can target 1 card on the field; banish it.",
            "Your opponent cannot target this card.",
        ]);
        assert_eq!(text_language(&english), Some(Language::EN));
        assert_eq!(text_language(&lines(&["ATK/3000"])), None);
    }

    #[test]
    fn upside_down_text_is_not_legible() {
        let upright = lines(&[
            "Vous pouvez cibler 1 carte sur le Terrain ; bannissez-la, et votre adversaire",
        ]);
        let upside_down = lines(&[
            "Jed oun,nl) 01 op 10JJ0 onbpqo JOSIl!lrj zonnod f",
            "01 01 suep ooeJ no smdop h",
        ]);
        assert!(legibility(&upright) > legibility(&upside_down));
    }

    #[test]
    fn spots_a_first_edition() {
        assert!(first_edition(&lines(&["1st Edition"])));
        assert!(first_edition(&lines(&["1re Édition"])));
        assert!(first_edition(&lines(&["1. Auflage"])));
        assert!(!first_edition(&lines(&["Édition limitée"])));
    }

    #[test]
    fn takes_quoted_names_as_titles() {
        let read = lines(&[
            "PETITE CHEVALERESSE",
            "chacun des effets suivants de \"Le Grand Bandit Gala",
            "Vous ne pouvez utiliser chaque effet de \"S:P Petite Chevaleresse\" qu'une fois par tour, et uniquement une fois",
        ]);
        let titles = titles(&read);
        assert!(titles.contains(&"PETITE CHEVALERESSE".to_owned()));
        assert!(titles.contains(&"Le Grand Bandit Gala".to_owned()));
        assert!(titles.contains(&"S:P Petite Chevaleresse".to_owned()));
        assert_eq!(titles.len(), 4, "{titles:?}");
    }

    #[test]
    fn sees_a_name_through_small_mistakes() {
        assert!(name_seen(
            "dragon blanc aux yeux bleus",
            &lines(&["dragon bianc aux yeux bleus"])
        ));
        assert!(!name_seen(
            "dragon blanc aux yeux bleus",
            &lines(&["magicien sombre"])
        ));
    }
}
