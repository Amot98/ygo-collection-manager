//! The search bar's syntax, turned into one FTS5 expression. The user's text never reaches FTS5
//! as is: every word is rebuilt as a quoted token, so no input can make the `MATCH` fail.
//!
//! - `dark mag`: every word starts a word of the name (`"dark"* AND "mag"*`);
//! - `despia OR marqué`, `despia | marqué`: either (`OR` in capitals only: « or » is a French
//!   word); `OR` binds tighter than the implicit AND, so `despia OR marqué dragon` is
//!   `(despia OR marqué) AND dragon`;
//! - `"dark magician"`: these words in this order, the last one a prefix;
//! - `-girl`: without this word, only next to a word that is searched (`-girl` alone matches
//!   nothing).
//!
//! Words of one character are ignored outside quotes; a term left with nothing is dropped, and a
//! text with no searched term left matches nothing (`None`).

enum Token {
    Or,
    Term {
        negated: bool,
        phrase: bool,
        words: Vec<String>,
    },
}

/// The FTS5 expression for `text`, or `None` when no searched term remains.
pub(crate) fn fts_expression(text: &str) -> Option<String> {
    let mut groups: Vec<Vec<String>> = Vec::new();
    let mut excluded: Vec<String> = Vec::new();
    let mut join = false;
    let mut after_term = false;
    for token in tokens(text) {
        match token {
            Token::Or => join = after_term,
            Token::Term {
                negated,
                phrase,
                words,
            } => {
                let Some(rendered) = render(phrase, &words) else {
                    continue;
                };
                if negated {
                    excluded.push(rendered);
                    join = false;
                    after_term = false;
                } else {
                    match groups.last_mut() {
                        Some(group) if join => group.push(rendered),
                        _ => groups.push(vec![rendered]),
                    }
                    join = false;
                    after_term = true;
                }
            }
        }
    }
    if groups.is_empty() {
        return None;
    }
    let positive = groups
        .into_iter()
        .map(|group| {
            if group.len() == 1 {
                group.into_iter().next().expect("one term")
            } else {
                format!("({})", group.join(" OR "))
            }
        })
        .collect::<Vec<_>>()
        .join(" AND ");
    Some(if excluded.is_empty() {
        positive
    } else {
        format!("({positive}) NOT ({})", excluded.join(" OR "))
    })
}

/// A term as FTS5 reads it, `None` when nothing searchable is left in it.
fn render(phrase: bool, words: &[String]) -> Option<String> {
    if phrase {
        // Every word kept, so the order still holds (`"dragon d'or"`); one long enough to search.
        words
            .iter()
            .any(|w| w.chars().count() >= 2)
            .then(|| format!("\"{}\"*", words.join(" ")))
    } else {
        let kept: Vec<String> = words
            .iter()
            .filter(|w| w.chars().count() >= 2)
            .map(|w| format!("\"{w}\"*"))
            .collect();
        match kept.len() {
            0 => None,
            1 => kept.into_iter().next(),
            _ => Some(format!("({})", kept.join(" AND "))),
        }
    }
}

/// The letters and digits of `text`, in runs: the only characters that reach FTS5.
fn words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

fn tokens(text: &str) -> Vec<Token> {
    let chars: Vec<char> = text.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c == '|' {
            tokens.push(Token::Or);
            i += 1;
            continue;
        }
        let negated = c == '-' && chars.get(i + 1).is_some_and(|n| !n.is_whitespace());
        if negated {
            i += 1;
        }
        if chars[i] == '"' {
            if let Some(end) = chars[i + 1..].iter().position(|&c| c == '"') {
                let inner: String = chars[i + 1..i + 1 + end].iter().collect();
                tokens.push(Token::Term {
                    negated,
                    phrase: true,
                    words: words(&inner),
                });
                i += end + 2;
                continue;
            }
            // An unclosed quote is no phrase: the rest reads as plain words.
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && !chars[i].is_whitespace() && chars[i] != '"' && chars[i] != '|' {
            i += 1;
        }
        let run: String = chars[start..i].iter().collect();
        if run == "OR" && !negated {
            tokens.push(Token::Or);
        } else {
            tokens.push(Token::Term {
                negated,
                phrase: false,
                words: words(&run),
            });
        }
    }
    tokens
}

#[cfg(test)]
mod tests {
    use super::fts_expression as e;

    #[test]
    fn words_are_prefixes_combined_with_and() {
        assert_eq!(e("dark mag").unwrap(), r#""dark"* AND "mag"*"#);
        assert_eq!(e("Blue-Eyes").unwrap(), r#"("Blue"* AND "Eyes"*)"#);
        assert_eq!(
            e("dark m").unwrap(),
            r#""dark"*"#,
            "one-letter words are ignored"
        );
        assert_eq!(e("d"), None);
        assert_eq!(e("  "), None);
    }

    #[test]
    fn or_in_capitals_or_a_bar_binds_tighter_than_and() {
        assert_eq!(
            e(r#""Despia" OR "Marqué""#).unwrap(),
            r#"("Despia"* OR "Marqué"*)"#
        );
        assert_eq!(e("despia | marqué").unwrap(), r#"("despia"* OR "marqué"*)"#);
        assert_eq!(e("despia|marqué").unwrap(), r#"("despia"* OR "marqué"*)"#);
        assert_eq!(
            e("despia OR marqué dragon").unwrap(),
            r#"("despia"* OR "marqué"*) AND "dragon"*"#
        );
        assert_eq!(
            e("a OR b OR cc dd").unwrap(),
            r#""cc"* AND "dd"*"#,
            "dropped terms vanish"
        );
        assert_eq!(
            e("dragon or").unwrap(),
            r#""dragon"* AND "or"*"#,
            "lowercase or is a word"
        );
        assert_eq!(
            e("OR dragon OR").unwrap(),
            r#""dragon"*"#,
            "a dangling OR is ignored"
        );
        assert_eq!(e("OR"), None);
    }

    #[test]
    fn quotes_keep_the_order_and_every_word() {
        assert_eq!(e(r#""dark magician""#).unwrap(), r#""dark magician"*"#);
        assert_eq!(e(r#""dragon d'or""#).unwrap(), r#""dragon d or"*"#);
        assert_eq!(e(r#""a""#), None);
        assert_eq!(
            e(r#""dark"#).unwrap(),
            r#""dark"*"#,
            "an unclosed quote reads as words"
        );
        assert_eq!(e(r#"say "hi"#).unwrap(), r#""say"* AND "hi"*"#);
        assert_eq!(
            e(r#""""Une Affaire pour K9""""#).unwrap(),
            r#""Une Affaire pour K9"*"#,
            "a Database exact-name query, its quotes doubled, reads as the name's phrase"
        );
    }

    #[test]
    fn a_minus_excludes_next_to_a_searched_term() {
        assert_eq!(
            e("magician -girl").unwrap(),
            r#"("magician"*) NOT ("girl"*)"#
        );
        assert_eq!(
            e(r#"dark -girl -"white dragon""#).unwrap(),
            r#"("dark"*) NOT ("girl"* OR "white dragon"*)"#
        );
        assert_eq!(e("-girl"), None, "nothing searched, nothing found");
        assert_eq!(
            e("blue-eyes").unwrap(),
            r#"("blue"* AND "eyes"*)"#,
            "a hyphen inside a word"
        );
        assert_eq!(
            e("dark - girl").unwrap(),
            r#""dark"* AND "girl"*"#,
            "a lone minus"
        );
    }

    #[test]
    fn nothing_typed_reaches_fts5_unquoted() {
        assert_eq!(
            e(r#"NEAR(a b) "x"* name:y ( ^z"#).unwrap(),
            r#""NEAR"* AND "name"*"#
        );
    }
}
