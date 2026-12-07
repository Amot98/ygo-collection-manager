//! Deck files chosen in the native dialogs: a `.ydk` or a text list read for an import, an export
//! written. The window parses and writes the formats; the core only reads and writes the text,
//! with a size cap (a deck file is a few kilobytes).

use std::path::Path;

use crate::error::{AppError, AppResult, ErrorCode, FieldError};

/// Far above any deck file.
pub const FILE_MAX: u64 = 1024 * 1024;

pub fn read(path: &Path) -> AppResult<String> {
    let size = std::fs::metadata(path)?.len();
    if size > FILE_MAX {
        return Err(
            AppError::validation("This file is too large to be a deck").with_fields(vec![
                FieldError::new("path", "too_large").with_value(FILE_MAX.to_string()),
            ]),
        );
    }
    let bytes = std::fs::read(path)?;
    let text = String::from_utf8(bytes)
        .map_err(|_| AppError::new(ErrorCode::FileIo, "This file is not UTF-8 text"))?;
    Ok(text.trim_start_matches('\u{feff}').to_owned())
}

pub fn write(path: &Path, text: &str) -> AppResult<()> {
    if text.len() as u64 > FILE_MAX {
        return Err(
            AppError::validation("Too much text for a deck file").with_fields(vec![
                FieldError::new("text", "too_large").with_value(FILE_MAX.to_string()),
            ]),
        );
    }
    std::fs::write(path, text)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_back_what_it_wrote_and_refuses_what_is_not_a_deck_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("deck.ydk");
        write(&path, "#main\n46986414\n").unwrap();
        assert_eq!(read(&path).unwrap(), "#main\n46986414\n");

        std::fs::write(&path, "\u{feff}#main\n").unwrap();
        assert_eq!(
            read(&path).unwrap(),
            "#main\n",
            "a byte-order mark is dropped"
        );

        std::fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(read(&path).unwrap_err().code, ErrorCode::FileIo);

        std::fs::write(&path, vec![b'1'; FILE_MAX as usize + 1]).unwrap();
        assert_eq!(read(&path).unwrap_err().code, ErrorCode::Validation);

        assert_eq!(
            read(&dir.path().join("missing.ydk")).unwrap_err().code,
            ErrorCode::FileIo
        );
    }
}
