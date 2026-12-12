//! Helvetica, one of the PDF standard fonts every reader has: nothing to embed. Text is written in
//! WinAnsiEncoding (Windows-1252), which covers French, English, German, Italian, Spanish and
//! Portuguese card names; widths are the font's metrics, in thousandths of the size.

use unicode_normalization::UnicodeNormalization;

/// Width of each WinAnsi byte, from Helvetica's metrics (0: no glyph).
#[rustfmt::skip]
const WIDTHS: [u16; 256] = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 0,
    556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
    0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
    278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];

/// The characters Windows-1252 places in 0x80–0x9F, in order (`\0`: unassigned).
const HIGH: [char; 32] = [
    '€', '\0', '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', '\0', 'Ž', '\0', '\0', '‘',
    '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', '\0', 'ž', 'Ÿ',
];

fn byte_of(c: char) -> Option<u8> {
    match c {
        ' '..='~' | '\u{a0}'..='\u{ff}' => Some(c as u8),
        _ => HIGH
            .iter()
            .position(|&h| h == c && h != '\0')
            .map(|i| 0x80 + i as u8),
    }
}

/// The text as WinAnsi bytes. A character the encoding lacks becomes its letter without the
/// accent when it has one (ō → o), a close equivalent for the few signs card names use, `?`
/// otherwise; control characters are dropped.
pub fn encode(text: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(text.len());
    for c in text.chars() {
        if c.is_control() {
            continue;
        }
        if let Some(b) = byte_of(c) {
            out.push(b);
            continue;
        }
        let replacement = match c {
            '−' | '‐' | '‑' | '‒' => Some(b'-'),
            '★' | '☆' | '＊' => Some(b'*'),
            '「' | '『' => Some(0x93),
            '」' | '』' => Some(0x94),
            _ => c.nfd().next().and_then(byte_of),
        };
        out.push(replacement.unwrap_or(b'?'));
    }
    out
}

/// Width of encoded text at size 1.
pub fn width(bytes: &[u8]) -> f32 {
    bytes
        .iter()
        .map(|&b| f32::from(WIDTHS[b as usize]))
        .sum::<f32>()
        / 1000.0
}

/// Helvetica's cap height, as a fraction of the size: to centre a line vertically.
pub const CAP_HEIGHT: f32 = 0.718;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_card_names_in_windows_1252() {
        assert_eq!(encode("Pot of Greed"), b"Pot of Greed");
        assert_eq!(encode("Magicien Sombre"), b"Magicien Sombre");
        assert_eq!(encode("Pièce"), vec![b'P', b'i', 0xe8, b'c', b'e']);
        assert_eq!(encode("Œil"), vec![0x8c, b'i', b'l']);
        assert_eq!(
            encode("Ōjama – ★"),
            vec![b'O', b'j', b'a', b'm', b'a', b' ', 0x96, b' ', b'*']
        );
        assert_eq!(encode("龍\n"), b"?");
        assert!((width(b"A") - 0.667).abs() < 1e-6);
        assert!((width(&encode("é")) - 0.556).abs() < 1e-6);
    }
}
