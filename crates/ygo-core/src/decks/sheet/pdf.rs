//! Writing values into a PDF sheet: into the fields of a form (each value set, with an appearance
//! drawn so every reader shows it as written), or onto the page itself for a sheet without fields.
//! The sheet is otherwise left as Konami made it.

use std::collections::HashMap;

use lopdf::{Dictionary, Document, Object, ObjectId, Stream, StringFormat, dictionary};

use super::helvetica::{self, CAP_HEIGHT};
use super::layout::{Slot, Style, Target};

/// The font's name in the resources this module writes.
const FONT: &str = "YgoHelv";
/// Space left between a box's edge and its text.
const PADDING: f32 = 2.0;
/// The size card names start from, and the smallest they are made before being narrowed.
const TEXT_MAX: f32 = 9.0;
const TEXT_MIN: f32 = 6.0;
const NUMBER_SIZE: f32 = 10.0;

pub(super) type PdfResult<T> = Result<T, String>;

fn err(error: lopdf::Error) -> String {
    format!("PDF: {error}")
}

/// The sheet's one page.
pub(super) fn page(doc: &Document) -> PdfResult<ObjectId> {
    let pages = doc.get_pages();
    match (pages.len(), pages.get(&1)) {
        (1, Some(id)) => Ok(*id),
        (n, _) => Err(format!("a deck sheet has one page, this one has {n}")),
    }
}

/// The page's size, in points.
pub(super) fn page_size(doc: &Document, page: ObjectId) -> PdfResult<(f32, f32)> {
    let mut node = doc.get_dictionary(page).map_err(err)?;
    // The media box may be inherited from the page tree.
    for _ in 0..16 {
        if let Ok(object) = node.get_deref(b"MediaBox", doc) {
            let r = rect(object.as_array().map_err(err)?)?;
            return Ok((r[2] - r[0], r[3] - r[1]));
        }
        let parent = node
            .get(b"Parent")
            .and_then(Object::as_reference)
            .map_err(err)?;
        node = doc.get_dictionary(parent).map_err(err)?;
    }
    Err("no media box".into())
}

fn rect(values: &[Object]) -> PdfResult<[f32; 4]> {
    let n: Vec<f32> = values.iter().filter_map(|v| v.as_float().ok()).collect();
    let [a, b, c, d] = n[..] else {
        return Err("a rectangle has four numbers".into());
    };
    Ok([a.min(c), b.min(d), a.max(c), b.max(d)])
}

/// Every field of the page's form, by lowercase name: `(widget, field)`, the same object when the
/// field is its own widget.
pub(super) fn fields(doc: &Document, page: ObjectId) -> HashMap<String, (ObjectId, ObjectId)> {
    let mut out = HashMap::new();
    let Ok(annots) = doc
        .get_dictionary(page)
        .and_then(|p| p.get_deref(b"Annots", doc))
        .and_then(Object::as_array)
    else {
        return out;
    };
    for annot in annots {
        let Ok(widget_id) = annot.as_reference() else {
            continue;
        };
        let Ok(widget) = doc.get_dictionary(widget_id) else {
            continue;
        };
        if widget.get(b"Subtype").and_then(Object::as_name).ok() != Some(b"Widget".as_slice()) {
            continue;
        }
        let (field_id, field) = match widget.get(b"T") {
            Ok(_) => (widget_id, widget),
            Err(_) => match widget
                .get(b"Parent")
                .and_then(Object::as_reference)
                .and_then(|id| doc.get_dictionary(id).map(|d| (id, d)))
            {
                Ok(parent) => parent,
                Err(_) => continue,
            },
        };
        if let Ok(name) = field.get(b"T").and_then(Object::as_str) {
            out.insert(decode_text(name).to_lowercase(), (widget_id, field_id));
        }
    }
    out
}

/// A PDF text string: UTF-16BE behind its byte-order mark, PDFDocEncoding (read as Latin-1, which
/// it matches for every name a form uses) otherwise.
fn decode_text(bytes: &[u8]) -> String {
    match bytes {
        [0xfe, 0xff, rest @ ..] => {
            let units: Vec<u16> = rest
                .as_chunks::<2>()
                .0
                .iter()
                .map(|p| u16::from_be_bytes(*p))
                .collect();
            String::from_utf16_lossy(&units)
        }
        _ => bytes.iter().map(|&b| b as char).collect(),
    }
}

fn encode_text(text: &str) -> Object {
    if text.is_ascii() {
        Object::String(text.as_bytes().to_vec(), StringFormat::Literal)
    } else {
        let mut bytes = vec![0xfe, 0xff];
        bytes.extend(text.encode_utf16().flat_map(u16::to_be_bytes));
        Object::String(bytes, StringFormat::Hexadecimal)
    }
}

/// Writes every value: field slots into the form, box slots onto the page.
pub(super) fn fill(doc: &mut Document, slots: &[Slot]) -> PdfResult<()> {
    let page = page(doc)?;
    let font = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
        "Encoding" => "WinAnsiEncoding",
    });
    let fields = fields(doc, page);
    let mut overlay = Vec::new();
    for slot in slots {
        match &slot.target {
            Target::Field(name) => {
                let &(widget_id, field_id) = fields
                    .get(&name.to_lowercase())
                    .ok_or_else(|| format!("the sheet has no field « {name} »"))?;
                let r = rect(
                    doc.get_dictionary(widget_id)
                        .and_then(|w| w.get_deref(b"Rect", doc))
                        .and_then(Object::as_array)
                        .map_err(err)?,
                )?;
                let (w, h) = (r[2] - r[0], r[3] - r[1]);
                let appearance = doc.add_object(Stream::new(
                    dictionary! {
                        "Type" => "XObject",
                        "Subtype" => "Form",
                        "BBox" => vec![0.into(), 0.into(), w.into(), h.into()],
                        "Resources" => dictionary! { "Font" => dictionary! { FONT => font } },
                    },
                    [
                        b"/Tx BMC\nq\n".as_slice(),
                        &draw(&slot.text, w, h, slot.style),
                        b"Q\nEMC\n",
                    ]
                    .concat(),
                ));
                doc.get_dictionary_mut(field_id)
                    .map_err(err)?
                    .set("V", encode_text(&slot.text));
                doc.get_dictionary_mut(widget_id)
                    .map_err(err)?
                    .set("AP", dictionary! { "N" => appearance });
            }
            Target::Rect([left, bottom, right, top]) => {
                overlay.extend(format!("q 1 0 0 1 {left:.2} {bottom:.2} cm\n").bytes());
                overlay.extend(draw(&slot.text, right - left, top - bottom, slot.style));
                overlay.extend(b"Q\n");
            }
        }
    }
    if !overlay.is_empty() {
        add_font(doc, page, font)?;
        draw_over(doc, page, overlay)?;
    }
    Ok(())
}

/// The operators writing `text` in a box `w` × `h` whose bottom-left corner is the origin.
fn draw(text: &str, w: f32, h: f32, style: Style) -> Vec<u8> {
    let bytes = helvetica::encode(text);
    let mut out = String::from("BT\n0 g\n");
    let baseline = |size: f32| (h - CAP_HEIGHT * size) / 2.0;
    match style {
        Style::Text => {
            let available = w - 2.0 * PADDING;
            let natural = helvetica::width(&bytes);
            let max = TEXT_MAX.min(h * 0.6);
            let size = if natural * max <= available {
                max
            } else {
                (available / natural).clamp(TEXT_MIN.min(max), max)
            };
            // Narrower letters rather than a name cut short.
            let scale = (100.0 * available / (natural * size)).min(100.0);
            out += &format!(
                "/{FONT} {size:.2} Tf\n{scale:.2} Tz\n{PADDING:.2} {:.2} Td\n{} Tj\n",
                baseline(size),
                hex(&bytes)
            );
        }
        Style::Number => {
            let size = NUMBER_SIZE.min(h * 0.65);
            let x = (w - helvetica::width(&bytes) * size) / 2.0;
            out += &format!(
                "/{FONT} {size:.2} Tf\n{x:.2} {:.2} Td\n{} Tj\n",
                baseline(size),
                hex(&bytes)
            );
        }
        Style::Comb(cells) => {
            let size = NUMBER_SIZE.min(h * 0.65);
            let cell = w / f32::from(cells);
            out += &format!("/{FONT} {size:.2} Tf\n");
            for (i, b) in bytes.iter().take(usize::from(cells)).enumerate() {
                let x = cell * i as f32 + (cell - helvetica::width(&[*b]) * size) / 2.0;
                out += &format!(
                    "1 0 0 1 {x:.2} {:.2} Tm\n{} Tj\n",
                    baseline(size),
                    hex(&[*b])
                );
            }
        }
    }
    out += "ET\n";
    out.into_bytes()
}

fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2 + 2);
    out.push('<');
    for b in bytes {
        out += &format!("{b:02X}");
    }
    out.push('>');
    out
}

/// Makes the font available to the page's content, wherever its resources are kept.
fn add_font(doc: &mut Document, page: ObjectId, font: ObjectId) -> PdfResult<()> {
    let resources = match doc.get_dictionary(page).map_err(err)?.get(b"Resources") {
        Ok(Object::Reference(id)) => Some(*id),
        Ok(Object::Dictionary(_)) => None,
        _ => {
            // Inherited from the page tree: the page gets its own copy.
            let (inline, referenced) = doc.get_page_resources(page).map_err(err)?;
            let mut copy = inline.cloned().unwrap_or_default();
            for id in referenced.iter().rev() {
                if let Ok(dict) = doc.get_dictionary(*id) {
                    for (key, value) in dict.iter() {
                        copy.set(key.clone(), value.clone());
                    }
                }
            }
            doc.get_dictionary_mut(page)
                .map_err(err)?
                .set("Resources", copy);
            None
        }
    };
    let fonts_ref = {
        let dict = resources_dict(doc, page, resources)?;
        let found = match dict.get(b"Font") {
            Ok(Object::Reference(id)) => Ok(*id),
            Ok(Object::Dictionary(_)) => Err(true),
            _ => Err(false),
        };
        match found {
            Ok(id) => Some(id),
            Err(inline) => {
                if !inline {
                    dict.set("Font", Dictionary::new());
                }
                None
            }
        }
    };
    let fonts = match fonts_ref {
        Some(id) => doc.get_dictionary_mut(id).map_err(err)?,
        None => resources_dict(doc, page, resources)?
            .get_mut(b"Font")
            .and_then(Object::as_dict_mut)
            .map_err(err)?,
    };
    fonts.set(FONT, font);
    Ok(())
}

fn resources_dict(
    doc: &mut Document,
    page: ObjectId,
    resources: Option<ObjectId>,
) -> PdfResult<&mut Dictionary> {
    match resources {
        Some(id) => doc.get_dictionary_mut(id).map_err(err),
        None => doc
            .get_dictionary_mut(page)
            .and_then(|p| p.get_mut(b"Resources"))
            .and_then(Object::as_dict_mut)
            .map_err(err),
    }
}

/// Draws `content` over the page: its own content is wrapped in `q … Q`, so whatever state it
/// leaves does not move what is written over it.
fn draw_over(doc: &mut Document, page: ObjectId, content: Vec<u8>) -> PdfResult<()> {
    let existing: Vec<Object> = match doc.get_dictionary(page).map_err(err)?.get(b"Contents") {
        Ok(Object::Reference(id)) => match doc.get_object(*id) {
            Ok(Object::Array(items)) => items.clone(),
            _ => vec![Object::Reference(*id)],
        },
        Ok(Object::Array(items)) => items.clone(),
        _ => Vec::new(),
    };
    let open = doc.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec()));
    let close = doc.add_object(Stream::new(
        Dictionary::new(),
        [b"\nQ\n".as_slice(), &content].concat(),
    ));
    let mut contents = vec![Object::Reference(open)];
    contents.extend(existing);
    contents.push(Object::Reference(close));
    doc.get_dictionary_mut(page)
        .map_err(err)?
        .set("Contents", contents);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_name_is_made_smaller_then_narrower_never_cut() {
        let short = String::from_utf8(draw("Pot", 136.0, 15.5, Style::Text)).unwrap();
        assert!(
            short.contains("/YgoHelv 9.00 Tf") && short.contains("100.00 Tz"),
            "{short}"
        );

        let long = "Dragon Ultime aux Yeux Bleus Chaos Maximal Suprême Légendaire Éternel";
        let drawn = String::from_utf8_lossy(&draw(long, 136.0, 15.5, Style::Text)).into_owned();
        assert!(drawn.contains("/YgoHelv 6.00 Tf"), "{drawn}");
        let scale: f32 = drawn
            .lines()
            .find_map(|l| l.strip_suffix(" Tz"))
            .unwrap()
            .parse()
            .unwrap();
        assert!(scale < 100.0);
        assert!(
            drawn.contains(&hex(&helvetica::encode(long))),
            "the whole name"
        );
    }

    #[test]
    fn a_comb_puts_one_character_per_cell() {
        let drawn = String::from_utf8(draw("0123456789", 200.0, 15.5, Style::Comb(10))).unwrap();
        assert_eq!(drawn.matches(" Tj").count(), 10);
        assert!(drawn.contains("<30> Tj") && drawn.contains("<39> Tj"));
    }

    #[test]
    fn text_strings_are_ascii_or_utf16() {
        assert_eq!(encode_text("Abc"), Object::string_literal("Abc"));
        let Object::String(bytes, _) = encode_text("é") else {
            panic!()
        };
        assert_eq!(bytes, vec![0xfe, 0xff, 0x00, 0xe9]);
        assert_eq!(decode_text(&bytes), "é");
    }
}
