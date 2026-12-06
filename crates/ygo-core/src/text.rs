//! Text normalisation shared by storage and search.

use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

/// Lower-cases and strips diacritics: `Élégant Égoïste` → `elegant egoiste`.
///
/// It is what every `*_sort` column holds and what case/accent-insensitive equality compares,
/// so it must stay the same function on the write and the read side — it is also registered as
/// the SQL function `fold`.
pub fn fold(text: &str) -> String {
    text.nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .to_lowercase()
}

#[cfg(test)]
mod tests {
    use super::fold;

    #[test]
    fn folds_case_and_accents() {
        assert_eq!(fold("Élégant Égoïste"), "elegant egoiste");
        assert_eq!(fold("Dark Magician"), "dark magician");
        assert_eq!(fold("Ça"), "ca");
    }
}
