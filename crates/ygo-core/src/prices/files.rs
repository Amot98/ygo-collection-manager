//! The three files of a Cardmarket export, read in a single pass each, never held whole.
//!
//! ```text
//! price_guide_*.json          {"version":1, "createdAt":"…", "priceGuides":[{idProduct, idCategory, trend, …}]}
//! products_singles_*.json     {"version":1, "createdAt":"…", "products":[{idProduct, name, idCategory: 5, idExpansion}]}
//! products_nonsingles_*.json  {"version":1, "createdAt":"…", "products":[{… idCategory ≠ 5 …}]}
//! ```

use std::fmt;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

use serde::de::{DeserializeOwned, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use specta::Type;

use crate::error::{AppError, AppResult, ErrorCode, FieldError};

/// Cardmarket's category of single cards.
pub const SINGLE: u32 = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PriceFileKind {
    PriceGuide,
    Singles,
    NonSingles,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PriceFileInfo {
    pub kind: PriceFileKind,
    /// When Cardmarket produced the export, as written in the file.
    pub created_at: Option<String>,
    pub rows: u32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Product {
    pub id_product: Option<u64>,
    pub name: Option<String>,
    pub id_category: Option<u32>,
    pub id_expansion: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceRow {
    pub id_product: Option<u64>,
    pub id_category: Option<u32>,
    pub avg: Option<f64>,
    pub low: Option<f64>,
    pub trend: Option<f64>,
    pub avg1: Option<f64>,
    pub avg7: Option<f64>,
    pub avg30: Option<f64>,
}

/// Reads `path`, handing every element of the array under `field` to `each`, and returns the
/// file's `createdAt`. A file without that array is the wrong file.
pub fn each<T: DeserializeOwned>(
    path: &Path,
    field: &'static str,
    mut each: impl FnMut(T),
) -> Result<Option<String>, String> {
    let file = File::open(path).map_err(|e| format!("cannot open the file: {e}"))?;
    let mut reader =
        serde_json::Deserializer::from_reader(BufReader::with_capacity(64 * 1024, file));
    let mut header = Header {
        created_at: None,
        found: false,
    };
    (&mut reader)
        .deserialize_map(Export {
            field,
            header: &mut header,
            each: &mut each,
            marker: std::marker::PhantomData,
        })
        .map_err(|e| format!("not a Cardmarket export ({e})"))?;
    if !header.found {
        return Err(format!("no \"{field}\" list in this file"));
    }
    Ok(header.created_at)
}

/// What a file is: the guide (`priceGuides`), or products, singles or not by their category.
pub fn inspect(path: &Path) -> AppResult<PriceFileInfo> {
    let unreadable = |reason: String| {
        AppError::new(
            ErrorCode::PriceFileUnreadable,
            format!("This file is not a Cardmarket export: {reason}"),
        )
    };
    let mut rows = 0u32;
    let guide = each(path, "priceGuides", |_: IgnoredAny| rows += 1);
    if let Ok(created_at) = guide {
        return Ok(PriceFileInfo {
            kind: PriceFileKind::PriceGuide,
            created_at,
            rows,
        });
    }
    let (mut rows, mut singles) = (0u32, 0u32);
    let created_at = each(path, "products", |product: Product| {
        rows += 1;
        singles += u32::from(product.id_category == Some(SINGLE));
    })
    .map_err(unreadable)?;
    let kind = if singles * 2 > rows {
        PriceFileKind::Singles
    } else {
        PriceFileKind::NonSingles
    };
    Ok(PriceFileInfo {
        kind,
        created_at,
        rows,
    })
}

/// Checks that `path` is the file expected in `slot` (the error names both).
pub fn expect(path: &Path, slot: PriceFileKind) -> AppResult<PriceFileInfo> {
    let info = inspect(path)?;
    if info.kind != slot {
        return Err(AppError::new(
            ErrorCode::PriceFileWrongKind,
            format!("This is the {:?} file, not the {:?} file", info.kind, slot),
        )
        .with_fields(vec![
            FieldError::new(slot_name(slot), "wrong_kind").with_value(slot_name(info.kind)),
        ]));
    }
    Ok(info)
}

fn slot_name(kind: PriceFileKind) -> &'static str {
    match kind {
        PriceFileKind::PriceGuide => "priceGuide",
        PriceFileKind::Singles => "singles",
        PriceFileKind::NonSingles => "nonSingles",
    }
}

struct Header {
    created_at: Option<String>,
    found: bool,
}

struct Export<'a, T, F> {
    field: &'static str,
    header: &'a mut Header,
    each: &'a mut F,
    marker: std::marker::PhantomData<T>,
}

impl<'de, T: DeserializeOwned, F: FnMut(T)> Visitor<'de> for Export<'_, T, F> {
    type Value = ();

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a Cardmarket export object")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
        while let Some(key) = map.next_key::<String>()? {
            if key == self.field {
                self.header.found = true;
                map.next_value_seed(Elements {
                    each: &mut *self.each,
                    marker: std::marker::PhantomData,
                })?;
            } else if key == "createdAt" {
                self.header.created_at = map.next_value::<Option<String>>()?;
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(())
    }
}

struct Elements<'a, T, F> {
    each: &'a mut F,
    marker: std::marker::PhantomData<T>,
}

impl<'de, T: DeserializeOwned, F: FnMut(T)> serde::de::DeserializeSeed<'de> for Elements<'_, T, F> {
    type Value = ();

    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        deserializer.deserialize_seq(self)
    }
}

impl<'de, T: DeserializeOwned, F: FnMut(T)> Visitor<'de> for Elements<'_, T, F> {
    type Value = ();

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a list")
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
        while let Some(element) = seq.next_element::<T>()? {
            (self.each)(element);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_the_three_files_apart_and_refuses_anything_else() {
        let dir = tempfile::tempdir().unwrap();
        let write = |name: &str, body: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, body).unwrap();
            path
        };
        let guide = write(
            "g.json",
            r#"{"version":1,"createdAt":"2026-10-14T02:53:33+0200","priceGuides":[{"idProduct":1},{"idProduct":2}]}"#,
        );
        let singles = write(
            "s.json",
            r#"{"createdAt":"x","products":[{"idProduct":1,"idCategory":5},{"idProduct":2,"idCategory":5}]}"#,
        );
        let sealed = write(
            "n.json",
            r#"{"products":[{"idProduct":3,"idCategory":6,"name":"Booster"}]}"#,
        );
        let other = write("o.json", r#"{"cards":[]}"#);
        let broken = write("b.json", "not json");

        let info = inspect(&guide).unwrap();
        assert_eq!(
            (info.kind, info.rows, info.created_at.as_deref()),
            (
                PriceFileKind::PriceGuide,
                2,
                Some("2026-10-14T02:53:33+0200")
            )
        );
        assert_eq!(inspect(&singles).unwrap().kind, PriceFileKind::Singles);
        assert_eq!(inspect(&sealed).unwrap().kind, PriceFileKind::NonSingles);
        assert_eq!(
            inspect(&other).unwrap_err().code,
            ErrorCode::PriceFileUnreadable
        );
        assert_eq!(
            inspect(&broken).unwrap_err().code,
            ErrorCode::PriceFileUnreadable
        );

        let wrong = expect(&singles, PriceFileKind::NonSingles).unwrap_err();
        assert_eq!(wrong.code, ErrorCode::PriceFileWrongKind);
        assert_eq!(
            (
                wrong.fields[0].path.as_str(),
                wrong.fields[0].value.as_deref()
            ),
            ("nonSingles", Some("singles"))
        );
    }
}
