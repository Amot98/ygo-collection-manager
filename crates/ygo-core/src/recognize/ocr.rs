//! Reading a photo's text. The OCR is the one built into Windows (`Windows.Media.Ocr`): nothing
//! to bundle, nothing online. Other systems have no reader yet, and say so (`OCR_UNAVAILABLE`).
//! Tests use a reader of canned lines.

use std::path::Path;

use crate::error::AppResult;

/// How a pass prepares the photo before the OCR reads it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pass {
    /// Read at half size: the OCR finds some blurry text better smaller.
    pub half: bool,
    /// Local contrast: (radius in thousandths of the width, gain). `None`: the photo as taken.
    pub contrast: Option<(u32, i32)>,
}

/// The passes, in order: the photo as taken, then with its local contrast raised at full and at
/// half size. Reading stops at the first that confirms a card code.
pub const PASSES: &[Pass] = &[
    Pass {
        half: false,
        contrast: None,
    },
    Pass {
        half: false,
        contrast: Some((13, 4)),
    },
    Pass {
        half: true,
        contrast: Some((5, 4)),
    },
    Pass {
        half: true,
        contrast: Some((13, 4)),
    },
];

/// Reads the lines of text on a photo, turned clockwise by `rotation` degrees (0, 90, 180, 270).
pub trait PhotoReader {
    fn read(&self, path: &Path, rotation: u32, pass: Pass) -> AppResult<Vec<String>>;
}

/// This system's OCR.
pub fn system_reader() -> AppResult<Box<dyn PhotoReader>> {
    #[cfg(windows)]
    {
        Ok(Box::new(windows_ocr::WindowsOcr::new()?))
    }
    #[cfg(not(windows))]
    {
        Err(crate::error::AppError::new(
            crate::error::ErrorCode::OcrUnavailable,
            "Reading photos needs the OCR built into Windows",
        ))
    }
}

#[cfg(windows)]
mod windows_ocr {
    use std::path::Path;

    use windows::Globalization::Language;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapRotation, BitmapTransform,
        ColorManagementMode, ExifOrientationMode, SoftwareBitmap,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{Buffer, DataReader, DataWriter};
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::core::HSTRING;

    use super::{Pass, PhotoReader};
    use crate::error::{AppError, AppResult, ErrorCode};
    use crate::recognize::contrast::local_contrast;

    pub struct WindowsOcr(OcrEngine);

    /// A failure of the OCR itself: logged with its detail, `INTERNAL` for the window.
    fn ocr<T>(result: windows::core::Result<T>) -> AppResult<T> {
        result.map_err(|error| {
            tracing::error!(%error, "windows ocr");
            AppError::internal("The OCR failed; the application log has the details")
        })
    }

    /// A photo Windows cannot open or decode (missing, not an image, HEIC without its codec).
    fn unreadable<T>(result: windows::core::Result<T>) -> AppResult<T> {
        result.map_err(|error| {
            tracing::warn!(%error, "photo not decoded");
            AppError::new(
                ErrorCode::PhotoUnreadable,
                format!("The photo could not be opened: {}", error.message()),
            )
        })
    }

    impl WindowsOcr {
        /// English recognition: card codes and passcodes are Latin letters and digits whatever
        /// the card's language, and names are compared folded (no accents). Any installed
        /// language reads them when English is missing.
        pub fn new() -> AppResult<Self> {
            let missing = || {
                AppError::new(
                    ErrorCode::OcrUnavailable,
                    "Windows has no text recognition language installed",
                )
            };
            let english = ocr(Language::CreateLanguage(&HSTRING::from("en-US")))?;
            OcrEngine::TryCreateFromLanguage(&english)
                .or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())
                .map(WindowsOcr)
                .map_err(|_| missing())
        }
    }

    impl PhotoReader for WindowsOcr {
        fn read(&self, path: &Path, rotation: u32, pass: Pass) -> AppResult<Vec<String>> {
            let mut bitmap = decode(path, rotation, pass.half)?;
            if let Some((per_mille, gain)) = pass.contrast {
                bitmap = contrast(&bitmap, per_mille, gain)?;
            }
            let result = ocr(ocr(self.0.RecognizeAsync(&bitmap))?.join())?;
            let mut lines = Vec::new();
            for line in ocr(result.Lines())? {
                lines.push(ocr(line.Text())?.to_string());
            }
            Ok(lines)
        }
    }

    fn decode(path: &Path, rotation: u32, half: bool) -> AppResult<SoftwareBitmap> {
        let path = std::path::absolute(path)?;
        let file = unreadable(
            unreadable(StorageFile::GetFileFromPathAsync(&HSTRING::from(
                path.as_os_str(),
            )))?
            .join(),
        )?;
        let stream = unreadable(unreadable(file.OpenAsync(FileAccessMode::Read))?.join())?;
        let decoder = unreadable(unreadable(BitmapDecoder::CreateAsync(&stream))?.join())?;
        let transform = ocr(BitmapTransform::new())?;
        let (width, height) = (ocr(decoder.PixelWidth())?, ocr(decoder.PixelHeight())?);
        let max = f64::from(ocr(OcrEngine::MaxImageDimension())?);
        let longest = f64::from(width.max(height));
        let scale = (max / longest).min(1.0) * if half { 0.5 } else { 1.0 };
        if scale < 1.0 {
            ocr(transform.SetScaledWidth((f64::from(width) * scale) as u32))?;
            ocr(transform.SetScaledHeight((f64::from(height) * scale) as u32))?;
        }
        ocr(transform.SetRotation(match rotation {
            90 => BitmapRotation::Clockwise90Degrees,
            180 => BitmapRotation::Clockwise180Degrees,
            270 => BitmapRotation::Clockwise270Degrees,
            _ => BitmapRotation::None,
        }))?;
        unreadable(
            unreadable(decoder.GetSoftwareBitmapTransformedAsync(
                BitmapPixelFormat::Bgra8,
                BitmapAlphaMode::Premultiplied,
                &transform,
                ExifOrientationMode::RespectExifOrientation,
                ColorManagementMode::DoNotColorManage,
            ))?
            .join(),
        )
    }

    /// The bitmap in grey with its local contrast raised.
    fn contrast(bitmap: &SoftwareBitmap, per_mille: u32, gain: i32) -> AppResult<SoftwareBitmap> {
        let width = ocr(bitmap.PixelWidth())? as usize;
        let height = ocr(bitmap.PixelHeight())? as usize;
        let size = (width * height * 4) as u32;
        let buffer = ocr(Buffer::Create(size))?;
        ocr(bitmap.CopyToBuffer(&buffer))?;
        let reader = ocr(DataReader::FromBuffer(&buffer))?;
        let mut bgra = vec![0u8; size as usize];
        ocr(reader.ReadBytes(&mut bgra))?;
        let grey: Vec<u8> = bgra
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| {
                ((u32::from(p[0]) * 29 + u32::from(p[1]) * 150 + u32::from(p[2]) * 77) >> 8) as u8
            })
            .collect();
        let radius = width * per_mille as usize / 1000;
        let out = local_contrast(&grey, width, height, radius, gain);
        let pixels: Vec<u8> = out.iter().flat_map(|&g| [g, g, g, 255]).collect();
        let writer = ocr(DataWriter::new())?;
        ocr(writer.WriteBytes(&pixels))?;
        let buffer = ocr(writer.DetachBuffer())?;
        ocr(SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &buffer,
            BitmapPixelFormat::Bgra8,
            width as i32,
            height as i32,
            BitmapAlphaMode::Premultiplied,
        ))
    }
}
