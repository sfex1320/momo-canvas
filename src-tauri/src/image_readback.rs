//! 原生大图回读的有界解码；只由明确需要 16K 回读的调用处选用。
//!
//! image 0.25 默认只允许 512 MiB 解码分配。8791×15360 的 RGBA8 已需
//! 540,119,040 字节，因此文件写出成功后，旧基准会在回读处误报内存限制。
//! 这里严格限制每边 16384，分配预算为最大 RGBA16 像素缓冲加 64 MiB 解码
//! 工作区；不禁用限额，也不改变全局/其他输入解码器的默认值。预算不是整个
//! 任务的进程内存承诺，调用方仍须限制同时存活的图像及 ROI 工作缓冲。

use image::{DynamicImage, ImageReader, ImageResult, Limits};
use std::io::{BufRead, Cursor, Seek};
use std::path::Path;

pub(crate) const MAX_SIDE: u32 = 16_384;
const MAX_PIXEL_BYTES: u64 = MAX_SIDE as u64 * MAX_SIDE as u64 * 8;
const DECODER_WORKSPACE_BYTES: u64 = 64 * 1024 * 1024;

fn readback_limits() -> Limits {
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(MAX_PIXEL_BYTES + DECODER_WORKSPACE_BYTES);
    limits
}

fn decode_reader<R: BufRead + Seek>(mut reader: ImageReader<R>) -> ImageResult<DynamicImage> {
    // PNG 在构造解码器时就读取限额，必须在 decode/into_decoder 之前设置。
    reader.limits(readback_limits());
    reader.decode()
}

/// 文件直接流入解码器，不额外保留完整压缩文件副本；格式以文件头为准。
pub(crate) fn decode_file(path: &Path) -> ImageResult<DynamicImage> {
    decode_reader(ImageReader::open(path)?.with_guessed_format()?)
}

/// 已经为 ICC 等用途读取文件字节的调用处可复用现有缓冲。
pub(crate) fn decode_bytes(bytes: &[u8]) -> ImageResult<DynamicImage> {
    decode_reader(ImageReader::new(Cursor::new(bytes)).with_guessed_format()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ExtendedColorType, ImageBuffer, ImageEncoder, Rgba, RgbaImage};

    fn rgba_png(width: u32, height: u32) -> Vec<u8> {
        let image = RgbaImage::from_fn(width, height, |x, y| {
            Rgba([x as u8, y as u8, 173, (x * 11 + y * 13) as u8])
        });
        let mut bytes = Vec::new();
        image::codecs::png::PngEncoder::new(&mut bytes)
            .write_image(image.as_raw(), width, height, ExtendedColorType::Rgba8)
            .unwrap();
        bytes
    }

    #[test]
    fn default_limit_explains_the_15000_15360_boundary() {
        let smaller = 8585u64 * 15000 * 4;
        let larger = 8791u64 * 15360 * 4;
        assert_eq!(smaller, 515_100_000);
        assert_eq!(larger, 540_119_040);
        assert_eq!(Limits::default().max_alloc, Some(536_870_912));
        assert!(Limits::default().reserve(smaller).is_ok());
        assert!(Limits::default().reserve(larger).is_err());
        assert!(readback_limits().reserve(larger).is_ok());
    }

    #[test]
    fn limits_cover_rgba16_at_16384_but_remain_finite() {
        let mut limits = readback_limits();
        assert_eq!(limits.max_image_width, Some(16_384));
        assert_eq!(limits.max_image_height, Some(16_384));
        assert_eq!(limits.max_alloc, Some(2_214_592_512));
        assert!(limits.check_dimensions(16_384, 16_384).is_ok());
        assert!(limits.check_dimensions(16_385, 1).is_err());
        assert!(limits.check_dimensions(1, 16_385).is_err());
        limits.reserve(16_384u64 * 16_384 * 8).unwrap();
        assert_eq!(limits.max_alloc, Some(64 * 1024 * 1024));
        assert!(limits.reserve(64 * 1024 * 1024 + 1).is_err());
    }

    #[test]
    fn png_roundtrip_preserves_rgba_and_alpha() {
        let bytes = rgba_png(17, 13);
        let expected = image::load_from_memory(&bytes).unwrap();
        assert_eq!(decode_bytes(&bytes).unwrap(), expected);
    }

    #[test]
    fn png_roundtrip_preserves_16bit_samples() {
        let source: ImageBuffer<Rgba<u16>, Vec<u16>> =
            ImageBuffer::from_fn(3, 2, |x, y| Rgba([1, 300 + x as u16, 65000, y as u16]));
        let mut bytes = Vec::new();
        DynamicImage::ImageRgba16(source.clone())
            .write_to(&mut Cursor::new(&mut bytes), image::ImageFormat::Png)
            .unwrap();
        assert_eq!(decode_bytes(&bytes).unwrap().into_rgba16(), source);
    }

    #[test]
    fn decoder_rejects_either_oversized_axis_before_pixel_decode() {
        for (width, height) in [(MAX_SIDE + 1, 1), (1, MAX_SIDE + 1)] {
            let bytes = rgba_png(width, height);
            let error = decode_bytes(&bytes).unwrap_err();
            assert!(matches!(error, image::ImageError::Limits(_)), "{error}");
        }
    }

    #[test]
    fn corrupt_and_truncated_png_are_rejected() {
        assert!(decode_bytes(b"not a PNG").is_err());
        let bytes = rgba_png(17, 13);
        assert!(decode_bytes(&bytes[..bytes.len() / 2]).is_err());
    }

    #[test]
    #[ignore = "合成 16K 大图，峰值约 1 GiB；cargo test --lib image_readback::tests::synthetic_16k_png_readback -- --ignored --exact --nocapture"]
    fn synthetic_16k_png_readback() {
        // 无模型/显卡/真实夹具。覆盖历史失败尺寸与完整 16384 方图；逐张释放缓冲。
        let task_root =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../work/build-cache/up-s2/readback");
        std::fs::create_dir_all(&task_root).unwrap();
        for (width, height) in [(8791, 15360), (16384, 16384)] {
            let path = task_root.join(format!("synthetic-{width}x{height}.png"));
            {
                let pixels = RgbaImage::from_pixel(width, height, Rgba([71, 130, 207, 193]));
                let file = std::fs::File::create(&path).unwrap();
                image::codecs::png::PngEncoder::new_with_quality(
                    std::io::BufWriter::new(file),
                    image::codecs::png::CompressionType::Fast,
                    image::codecs::png::FilterType::NoFilter,
                )
                .write_image(pixels.as_raw(), width, height, ExtendedColorType::Rgba8)
                .unwrap();
            }
            let old_error = image::open(&path).unwrap_err();
            assert!(matches!(old_error, image::ImageError::Limits(_)));
            let decoded = decode_file(&path).unwrap().into_rgba8();
            assert_eq!(decoded.dimensions(), (width, height));
            assert!(decoded.pixels().all(|p| p.0 == [71, 130, 207, 193]));
            drop(decoded);
            eprintln!("{width}×{height}：默认回读拒绝，有界回读逐像素通过");
            std::fs::remove_file(path).unwrap();
        }
    }
}
