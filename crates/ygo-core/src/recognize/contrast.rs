//! Raising a photo's local contrast before the OCR reads it again: a code printed grey on a
//! purple frame, behind a sleeve, is 30 grey levels from its background, which the OCR does not
//! see; ten times further apart, it reads.

/// Each pixel's distance to the mean of its neighbourhood, multiplied by `gain`, around
/// mid-grey: faint print comes out black on grey, whatever the lighting across the photo.
pub fn local_contrast(
    grey: &[u8],
    width: usize,
    height: usize,
    radius: usize,
    gain: i32,
) -> Vec<u8> {
    let mean = box_blur(grey, width, height, radius.max(1));
    grey.iter()
        .zip(&mean)
        .map(|(&g, &m)| (128 + (i32::from(g) - i32::from(m)) * gain).clamp(0, 255) as u8)
        .collect()
}

/// Mean over a (2r+1)² square, edges clamped: two running sums, one per direction.
fn box_blur(image: &[u8], width: usize, height: usize, radius: usize) -> Vec<u8> {
    let span = |i: usize, len: usize| (i.saturating_sub(radius), (i + radius).min(len - 1));
    let mut rows = vec![0u32; image.len()];
    let mut prefix = vec![0u32; width + 1];
    for y in 0..height {
        let line = &image[y * width..(y + 1) * width];
        for x in 0..width {
            prefix[x + 1] = prefix[x] + u32::from(line[x]);
        }
        for x in 0..width {
            let (a, b) = span(x, width);
            rows[y * width + x] = (prefix[b + 1] - prefix[a]) * 256 / (b + 1 - a) as u32;
        }
    }
    let mut out = vec![0u8; image.len()];
    let mut prefix = vec![0u64; height + 1];
    for x in 0..width {
        for y in 0..height {
            prefix[y + 1] = prefix[y] + u64::from(rows[y * width + x]);
        }
        for y in 0..height {
            let (a, b) = span(y, height);
            out[y * width + x] = ((prefix[b + 1] - prefix[a]) / (b + 1 - a) as u64 / 256) as u8;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::local_contrast;

    #[test]
    fn raises_faint_print_to_black_on_grey() {
        // A frame at 140 with a stroke at 110: 30 levels apart, far apart after.
        let (width, height) = (21, 5);
        let mut grey = vec![140u8; width * height];
        for y in 0..height {
            grey[y * width + 10] = 110;
        }
        let out = local_contrast(&grey, width, height, 5, 4);
        assert!(out[2 * width + 10] < 30, "stroke {}", out[2 * width + 10]);
        assert!(
            (120..=150).contains(&out[2 * width]),
            "frame {}",
            out[2 * width]
        );
    }
}
