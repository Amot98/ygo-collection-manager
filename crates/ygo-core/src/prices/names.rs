//! How Cardmarket names are compared with the Database's, rule by rule — the matching is the
//! feature (docs/ARCHITECTURE.md, « Prix »).

use std::collections::BTreeSet;

use unicode_normalization::UnicodeNormalization;

/// Product qualifiers stripped from the end of a sealed product's name to read its expansion
/// (`Legend of Blue Eyes White Dragon Booster Display` → `legend of blue eyes white dragon`).
const PRODUCT_QUALIFIERS: [&str; 17] = [
    "booster display",
    "booster box",
    "booster pack",
    "booster",
    "display",
    "card pack",
    "box",
    "25th anniversary edition",
    "anniversary edition",
    "special edition",
    "deluxe edition",
    "advance edition",
    "unlimited edition",
    "1st edition",
    "first edition",
    "non sealed",
    "se",
];

/// Packaging words read off a sealed product's name to name its expansion for the user, who must
/// still see « 25th Anniversary Edition » or « (LDD) »: unlike [`PRODUCT_QUALIFIERS`], editions stay.
const PACKAGING: [&str; 12] = [
    "booster display",
    "booster box",
    "booster pack",
    "booster",
    "display",
    "card pack",
    "box set",
    "box",
    "case",
    "blister",
    "tuckbox",
    "bundle",
];

/// A sealed product's name without its packaging, as written (`Legend of Blue Eyes White Dragon
/// (LDD) Booster Box` → `Legend of Blue Eyes White Dragon (LDD)`), to show the user which
/// Cardmarket expansion a price comes from. A bracket of packaging at the end (`(12 Booster
/// Boxes)`) goes too.
pub fn expansion_label(product_name: &str) -> String {
    let mut label = product_name.trim().to_owned();
    'strip: loop {
        if label.ends_with(')')
            && let Some(open) = label.rfind('(')
        {
            let inner = label[open + 1..label.len() - 1].to_lowercase();
            if inner.contains("booster") || inner.contains("box") || inner.contains("pack") {
                label = label[..open].trim_end().to_owned();
                continue 'strip;
            }
        }
        let lower = label.to_lowercase();
        for word in PACKAGING {
            if lower.len() > word.len()
                && lower.ends_with(word)
                && lower[..lower.len() - word.len()].ends_with([' ', ':', '-'])
            {
                label = label[..label.len() - word.len()]
                    .trim_end_matches([' ', ':', '-'])
                    .to_owned();
                continue 'strip;
            }
        }
        return label;
    }
}

/// An expansion's name for the user, from its sealed products' names: the most frequent label,
/// then the shortest, then the first in alphabetical order. `None` without any.
pub fn expansion_display_name(product_names: &[String]) -> Option<String> {
    let mut counted: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for name in product_names {
        let label = expansion_label(name);
        if !label.is_empty() {
            *counted.entry(label).or_default() += 1;
        }
    }
    counted
        .into_iter()
        .min_by(|(a, ca), (b, cb)| cb.cmp(ca).then(a.len().cmp(&b.len())).then(a.cmp(b)))
        .map(|(label, _)| label)
}

/// Japanese, OCG and Korean runs are filed by Cardmarket as their own expansions named after the
/// English set: never candidates, or they would price a Japanese print run as the TCG one.
pub fn is_non_tcg(product_name: &str) -> bool {
    let lower = product_name.to_lowercase();
    ["japanese", "ocg", "korean"].iter().any(|tag| {
        let mut rest = lower.as_str();
        while let Some(open) = rest.find('(') {
            rest = &rest[open + 1..];
            let Some(close) = rest.find(')') else { break };
            if rest[..close].trim() == *tag {
                return true;
            }
            rest = &rest[close..];
        }
        false
    })
}

/// Brackets removed, accents folded, lower case, `&` read as `and`, anything else than letters
/// and digits a single space.
pub fn normalise(name: &str) -> String {
    let mut without_brackets = String::with_capacity(name.len());
    let mut depth = 0usize;
    for c in name.chars() {
        match c {
            '(' => {
                depth += 1;
                without_brackets.push(' ');
            }
            ')' if depth > 0 => depth -= 1,
            _ if depth > 0 => {}
            _ => without_brackets.push(c),
        }
    }
    // A bracket never closed does not hide the rest of the name.
    if depth > 0 {
        without_brackets = name.replace('(', " ");
    }
    let folded: String = without_brackets
        .nfkd()
        .filter(|c| !('\u{0300}'..='\u{036F}').contains(c))
        .collect::<String>()
        .to_lowercase()
        .replace('&', " and ");
    let mut out = String::with_capacity(folded.len());
    let mut space = false;
    for c in folded.chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            if space && !out.is_empty() {
                out.push(' ');
            }
            space = false;
            out.push(c);
        } else {
            space = true;
        }
    }
    out
}

/// A sealed product's name reduced to its expansion's.
pub fn expansion_name(product_name: &str) -> String {
    let mut name = normalise(product_name);
    'strip: loop {
        for qualifier in PRODUCT_QUALIFIERS {
            if let Some(stripped) = name.strip_suffix(&format!(" {qualifier}")) {
                name = stripped.trim().to_owned();
                continue 'strip;
            }
        }
        return name;
    }
}

/// The artwork version Cardmarket writes in a name: `Dark Magician (V.2)` → 2.
pub fn version(product_name: &str) -> Option<u32> {
    let lower = product_name.to_lowercase();
    let mut rest = lower.as_str();
    while let Some(open) = rest.find('(') {
        rest = &rest[open + 1..];
        let inner = rest.split(')').next().unwrap_or_default().trim();
        if let Some(after_v) = inner.strip_prefix('v') {
            let digits = after_v.trim_start_matches('.').trim();
            if !digits.is_empty()
                && digits.chars().all(|c| c.is_ascii_digit())
                && rest.contains(')')
            {
                return digits.parse().ok();
            }
        }
    }
    None
}

pub fn words(normalised: &str) -> BTreeSet<String> {
    normalised
        .split(' ')
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

/// The numbers in a name, in order: two names with different numbers are different things
/// (`Hidden Arsenal 4` is not `Hidden Arsenal 2`, though they are one edit apart).
pub fn digits(normalised: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut current = String::new();
    for c in normalised.chars() {
        if c.is_ascii_digit() {
            current.push(c);
        } else if !current.is_empty() {
            found.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        found.push(current);
    }
    found
}

/// Levenshtein distance, giving up (returning `max + 1`) as soon as it must exceed `max`.
pub fn distance(a: &str, b: &str, max: usize) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len().abs_diff(b.len()) > max {
        return max + 1;
    }
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    let mut current = vec![0; b.len() + 1];
    for i in 1..=a.len() {
        current[0] = i;
        let mut best = current[0];
        for j in 1..=b.len() {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            current[j] = (current[j - 1] + 1)
                .min(previous[j] + 1)
                .min(previous[j - 1] + cost);
            best = best.min(current[j]);
        }
        if best > max {
            return max + 1;
        }
        std::mem::swap(&mut previous, &mut current);
    }
    previous[b.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalises_names() {
        assert_eq!(normalise("Dark Magician (V.2)"), "dark magician");
        assert_eq!(
            normalise("Ash Blossom & Joyous Spring"),
            "ash blossom and joyous spring"
        );
        assert_eq!(normalise("Élan du Magicien"), "elan du magicien");
        assert_eq!(
            normalise("\"A\" Cell Breeding Device"),
            "a cell breeding device"
        );
        assert_eq!(
            normalise("Sky Striker Ace - Kagari"),
            "sky striker ace kagari"
        );
    }

    #[test]
    fn reads_expansions_versions_and_non_tcg_runs() {
        assert_eq!(
            expansion_name("Legend of Blue Eyes White Dragon Booster Display"),
            "legend of blue eyes white dragon"
        );
        assert_eq!(
            expansion_name("Phantom Nightmare Booster Box (1st Edition)"),
            "phantom nightmare"
        );
        assert_eq!(expansion_name("Starter Deck: Yugi SE"), "starter deck yugi");
        assert_eq!(version("Dark Magician (V.2 - Ultra Rare)"), None);
        assert_eq!(version("Dark Magician (V.2)"), Some(2));
        assert_eq!(version("Dark Magician (v 3)"), Some(3));
        assert_eq!(version("Dark Magician"), None);
        assert!(is_non_tcg(
            "Legend of Blue Eyes White Dragon Booster (Japanese)"
        ));
        assert!(is_non_tcg("Something (OCG)"));
        assert!(!is_non_tcg("Ocg Collection Booster"));
    }

    #[test]
    fn labels_an_expansion_without_its_packaging_but_with_its_edition() {
        assert_eq!(
            expansion_label("Legend of Blue Eyes White Dragon (LDD) Booster Box"),
            "Legend of Blue Eyes White Dragon (LDD)"
        );
        assert_eq!(
            expansion_label(
                "Legend of Blue-Eyes White Dragon 25th Anniversary Edition Case (12 Booster Boxes)"
            ),
            "Legend of Blue-Eyes White Dragon 25th Anniversary Edition"
        );
        assert_eq!(
            expansion_label("Glorious Victors: 3-Pack Tuckbox"),
            "Glorious Victors: 3-Pack"
        );
        assert_eq!(
            expansion_label("Booster"),
            "Booster",
            "nothing left: kept whole"
        );
        assert_eq!(
            expansion_display_name(&[
                "Legend of Blue-Eyes White Dragon 25th Anniversary Edition Booster Box".into(),
                "Legend of Blue-Eyes White Dragon 25th Anniversary Edition Case (12 Booster Boxes)"
                    .into(),
                "Legend of Blue Eyes White Dragon (Legendary Collection: 25th Anniversary Edition) Booster"
                    .into(),
            ])
            .as_deref(),
            Some("Legend of Blue-Eyes White Dragon 25th Anniversary Edition")
        );
        assert_eq!(expansion_display_name(&[]), None);
    }

    #[test]
    fn digits_and_bounded_distance() {
        assert_eq!(digits("hidden arsenal 4"), ["4"]);
        assert_eq!(digits("25th anniversary tin 2023"), ["25", "2023"]);
        assert_eq!(distance("hidden arsenal 4", "hidden arsenal 2", 1), 1);
        assert_eq!(distance("cyber dragon", "cyber dragon core", 2), 3);
        assert_eq!(distance("kitten", "sitting", 3), 3);
        assert_eq!(distance("abc", "abcdefgh", 2), 3);
    }
}
