//! Photoshop分层TIFF与印刷RGB TIFF导出。
use serde::Serialize;
use std::fs::File;
use std::io::BufWriter;
use tiff::encoder::{colortype, Compression, Rational, TiffEncoder};
use tiff::tags::Tag;

type SResult<T> = Result<T, String>;

const PNG_INPUT_LIMIT: u64 = 512 * 1024 * 1024;
const LAYR_INPUT_LIMIT: u64 = 512 * 1024 * 1024;

/// 先核大小再有界读取，文件在读取中增长也不会无限分配。
fn read_export_input(path: &str, kind: &str, limit: u64) -> SResult<Vec<u8>> {
    use std::io::Read;
    let file = File::open(path).map_err(|e| format!("打开{}临时文件失败：{}", kind, e))?;
    let metadata = file.metadata().map_err(|e| format!("读取{}临时文件大小失败：{}", kind, e))?;
    if !metadata.is_file() { return Err(format!("{}临时路径不是文件", kind)); }
    if metadata.len() > limit { return Err(format!("{}临时文件超过512MB上限", kind)); }
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|e| format!("读取{}临时文件失败：{}", kind, e))?;
    if bytes.len() as u64 > limit { return Err(format!("{}临时文件超过512MB上限", kind)); }
    Ok(bytes)
}

pub fn export_photoshop_tiff_from_paths(png_path: &str, layer_info_path: &str, out_path: &str, dpi: u32) -> SResult<LayerExportResult> {
    let png = read_export_input(png_path, "PNG", PNG_INPUT_LIMIT)?;
    let layer_info = read_export_input(layer_info_path, "Layr", LAYR_INPUT_LIMIT)?;
    export_photoshop_tiff(&png, &layer_info, out_path, dpi)
}

pub fn export_rgb_tiff_from_path(png_path: &str, out_path: &str, dpi: u32) -> SResult<LayerExportResult> {
    let png = read_export_input(png_path, "PNG", PNG_INPUT_LIMIT)?;
    export_rgb_tiff(&png, out_path, dpi)
}

#[cfg(test)]
struct TestDir(std::path::PathBuf);

#[cfg(test)]
impl TestDir {
    fn new(name: &str) -> Self {
        use std::sync::atomic::{AtomicU64, Ordering};
        static SEQUENCE: AtomicU64 = AtomicU64::new(0);
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("momo-{}-{}-{}-{}", name, std::process::id(), stamp, SEQUENCE.fetch_add(1, Ordering::Relaxed)));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }
}

#[cfg(test)]
impl std::ops::Deref for TestDir {
    type Target = std::path::Path;
    fn deref(&self) -> &Self::Target { &self.0 }
}

#[cfg(test)]
impl Drop for TestDir {
    fn drop(&mut self) { std::fs::remove_dir_all(&self.0).expect("清理测试临时目录失败"); }
}

#[cfg(test)]
mod p3_tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn layer_export_packbits_roundtrip_and_tags() {
        // 同时覆盖重复段、128字节边界、短字面量、透明色及行边界。
        for width in [1, 2, 31, 32, 33, 129, 257] {
            let height = 5;
            let rgba: Vec<u8> = (0..width * height * 4).map(|i| match i / (width * 4) {
                0 => 0, 1 => 255, 2 => (i % 251) as u8,
                3 => if i % 9 < 4 { 18 } else { (i % 253) as u8 },
                _ => (i / 2 % 254) as u8,
            }).collect();
            let layr = [0, 1, 2, 3, 4, 5];
            let bytes = photoshop_tiff_bytes(&rgba, width, height, 360, &layr).unwrap();
            assert_eq!(&bytes[..4], b"MM\0*");
            let mut decoder = tiff::decoder::Decoder::new(Cursor::new(&bytes)).unwrap();
            assert_eq!(decoder.dimensions().unwrap(), (width, height));
            assert_eq!(decoder.colortype().unwrap(), tiff::ColorType::RGBA(8));
            assert_eq!(decoder.get_tag_u32(Tag::Compression).unwrap(), 32773);
            assert_eq!(decoder.get_tag_u32(Tag::ExtraSamples).unwrap(), 2);
            assert_eq!(decoder.get_tag_u32_vec(Tag::XResolution).unwrap(), vec![360, 1]);
            assert_eq!(decoder.get_tag_u32_vec(Tag::YResolution).unwrap(), vec![360, 1]);
            assert_eq!(decoder.get_tag_u32(Tag::ResolutionUnit).unwrap(), 2);
            let source = decoder.get_tag_u8_vec(Tag::Unknown(37724)).unwrap();
            assert_eq!(&source[..36], b"Adobe Photoshop Document Data Block\0");
            assert_eq!(&source[36..44], b"8BIMLayr");
            assert_eq!(u32::from_be_bytes(source[44..48].try_into().unwrap()), 6);
            assert_eq!(&source[48..54], &layr);
            assert_eq!(&source[54..], &[0, 0], "仅单个Layr块，补齐后精确收尾");
            let count = u16::from_be_bytes(bytes[8..10].try_into().unwrap()) as usize;
            let entry = bytes[10..10 + count * 12].chunks_exact(12).find(|e| e[..2] == 37724u16.to_be_bytes()).unwrap();
            assert_eq!(u16::from_be_bytes(entry[2..4].try_into().unwrap()), 7);
            assert_eq!(&bytes[10 + count * 12..14 + count * 12], &[0; 4]);
            match decoder.read_image().unwrap() {
                tiff::decoder::DecodingResult::U8(data) => assert_eq!(data, rgba),
                _ => panic!("应为RGBA8像素"),
            }
            assert!(!decoder.more_images());
        }
        let mut encoded = Vec::new();
        packbits_row(&[7; 260], &mut encoded);
        assert_eq!(encoded, vec![129, 7, 129, 7, 253, 7]);
    }

    #[test]
    fn layer_export_photoshop_rejects_invalid_and_oversize() {
        for (w, h) in [(0, 1), (8193, 1), (6000, 4001), (u32::MAX, u32::MAX)] {
            let error = photoshop_tiff_bytes(&[], w, h, 300, &[0, 1]).unwrap_err();
            assert!(error.contains("8192") || error.contains("尺寸"));
        }
        for layr in [&[][..], &[0][..], &[0, 0][..], &[0, 1, 0][..], &[128, 0][..]] {
            assert!(photoshop_tiff_bytes(&[0; 4], 1, 1, 300, layr).is_err());
        }
        assert!(photoshop_tiff_bytes(&[0; 4], 1, 1, 0, &[0, 1]).is_err());
        assert!(photoshop_tiff_bytes(&[0; 3], 1, 1, 300, &[0, 1]).is_err());
        assert!(validate_photoshop_size(8192, 2929).is_ok());
        assert!(validate_photoshop_size(6000, 4000).is_ok());
    }

    #[test]
    fn layer_export_photoshop_atomic_replace_and_cleanup() {
        let dir = TestDir::new("p3-atomic");
        let image = image::RgbaImage::from_pixel(3, 2, image::Rgba([19, 71, 142, 127]));
        let mut png = Cursor::new(Vec::new());
        image.write_to(&mut png, image::ImageFormat::Png).unwrap();
        let path = dir.join("replace.tif");
        std::fs::write(&path, "原文件".as_bytes()).unwrap();
        let result = export_photoshop_tiff(png.get_ref(), &[0, 1], &path.to_string_lossy(), 300).unwrap();
        assert_eq!((result.width, result.height, result.layers), (3, 2, 1));
        assert_eq!(std::fs::metadata(&path).unwrap().len(), result.bytes);
        let saved = std::fs::read(&path).unwrap();
        assert!(export_photoshop_tiff(b"bad", &[0, 1], &path.to_string_lossy(), 300).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), saved);
        let blocked = dir.join("blocked.tif");
        std::fs::create_dir_all(&blocked).unwrap();
        assert!(export_photoshop_tiff(png.get_ref(), &[0, 1], &blocked.to_string_lossy(), 300).is_err());
        assert!(std::fs::read_dir(&*dir).unwrap().all(|e| !e.unwrap().file_name().to_string_lossy().ends_with(".tmp")));
    }

    #[test]
    #[ignore]
    fn layer_export_photoshop_sample_assembled() {
        // 手动重生成样例：cargo test --manifest-path src-tauri/Cargo.toml layer_export_photoshop_sample_assembled -- --ignored --exact layer_export::p3_tests::layer_export_photoshop_sample_assembled
        // 会覆盖证据并需更新哈希；常规测试不访问仓库docs。
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs/qa/parts-workflow-20261104/p3");
        let png = std::fs::read(dir.join("sample-composite.png")).unwrap();
        let layr = std::fs::read(dir.join("sample-layer-info.bin")).unwrap();
        let result = export_photoshop_tiff(&png, &layr, &dir.join("sample-assembled.tif").to_string_lossy(), 300).unwrap();
        assert!(result.layers >= 5);
        let mut decoder = tiff::decoder::Decoder::new(File::open(&result.path).unwrap()).unwrap();
        let expected = image::load_from_memory(&png).unwrap().to_rgba8();
        match decoder.read_image().unwrap() {
            tiff::decoder::DecodingResult::U8(data) => assert_eq!(data, *expected.as_raw()),
            _ => panic!("应为RGBA8像素"),
        }
        assert_eq!(&decoder.get_tag_u8_vec(Tag::Unknown(37724)).unwrap()[48..48 + layr.len()], &layr);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerExportResult {
    pub path: String,
    pub bytes: u64,
    pub layers: usize,
    pub width: u32,
    pub height: u32,
}

/// 印刷单页：RGB8 + LZW，透明像素在本机再按白色压平，避免调用方漏处理。
pub fn export_rgb_tiff(png: &[u8], out_path: &str, dpi: u32) -> SResult<LayerExportResult> {
    let rgba = image::load_from_memory(png)
        .map_err(|e| format!("读取印刷图片失败：{}", e))?
        .to_rgba8();
    let (width, height) = rgba.dimensions();
    if width == 0 || height == 0 || width.max(height) > 8192 || u64::from(width) * u64::from(height) > 24_000_000 {
        return Err("印刷图片超过8192边或2400万像素上限".into());
    }
    let mut rgb = Vec::with_capacity(width as usize * height as usize * 3);
    for pixel in rgba.pixels() {
        let alpha = u32::from(pixel[3]);
        for channel in &pixel.0[..3] {
            rgb.push(((u32::from(*channel) * alpha + 255 * (255 - alpha) + 127) / 255) as u8);
        }
    }
    let file = File::create(out_path).map_err(|e| format!("创建印刷 TIFF 失败：{}", e))?;
    let mut encoder = TiffEncoder::new(BufWriter::new(file))
        .map_err(|e| e.to_string())?
        .with_compression(Compression::Lzw);
    let mut page = encoder.new_image::<colortype::RGB8>(width, height).map_err(|e| e.to_string())?;
    page.encoder().write_tag(Tag::Software, "MOMO Canvas").map_err(|e| e.to_string())?;
    for tag in [Tag::XResolution, Tag::YResolution] {
        page.encoder().write_tag(tag, Rational { n: dpi.max(1), d: 1 }).map_err(|e| e.to_string())?;
    }
    page.encoder().write_tag(Tag::ResolutionUnit, 2u16).map_err(|e| e.to_string())?;
    page.write_data(&rgb).map_err(|e| format!("写入印刷 TIFF 失败：{}", e))?;
    // 先释放缓冲器，再核文件长度。
    drop(encoder);
    let bytes = std::fs::metadata(out_path).map_err(|e| e.to_string())?.len();
    Ok(LayerExportResult { path: out_path.into(), bytes, layers: 1, width, height })
}

fn validate_photoshop_size(width: u32, height: u32) -> SResult<()> {
    if width == 0 || height == 0 || width.max(height) > 8192 || u64::from(width) * u64::from(height) > 24_000_000 {
        return Err("分层 TIFF 尺寸超过8192边或2400万像素上限，或尺寸为空".into());
    }
    Ok(())
}

/// 每行独立编码；重复段与字面段均不超过128字节，避免跨行重复。
fn packbits_row(row: &[u8], output: &mut Vec<u8>) {
    let mut i = 0;
    while i < row.len() {
        let run = |start: usize| {
            let mut end = start + 1;
            while end < row.len() && end - start < 128 && row[end] == row[start] { end += 1; }
            end - start
        };
        let count = run(i);
        if count >= 3 {
            output.push((257 - count) as u8);
            output.push(row[i]);
            i += count;
        } else {
            let start = i;
            i += count;
            while i < row.len() && i - start < 128 {
                let next = run(i);
                if next >= 3 { break; }
                i += next.min(128 - (i - start));
            }
            output.push((i - start - 1) as u8);
            output.extend_from_slice(&row[start..i]);
        }
    }
}

/// 固定变体A：MM、RGBA8、单IFD与单Layr块，长度不含4字节外部补齐。
fn photoshop_tiff_bytes(rgba: &[u8], width: u32, height: u32, dpi: u32, layer_info: &[u8]) -> SResult<Vec<u8>> {
    validate_photoshop_size(width, height)?;
    if rgba.len() as u64 != u64::from(width) * u64::from(height) * 4 || dpi == 0 {
        return Err("分层 TIFF 的RGBA像素长度或DPI无效".into());
    }
    if layer_info.len() < 2 || layer_info.len() % 2 != 0
        || matches!(i16::from_be_bytes([layer_info[0], layer_info[1]]), 0 | i16::MIN) {
        return Err("PSD图层信息缺少有效层数或长度无效".into());
    }
    let mut compressed = Vec::new();
    for row in rgba.chunks_exact(width as usize * 4) { packbits_row(row, &mut compressed); }
    let source_len = 48u64 + (layer_info.len() as u64 + 3) / 4 * 4;
    let bits_offset = 8 + 2 + 15 * 12 + 4;
    let x_offset = bits_offset + 8;
    let y_offset = x_offset + 8;
    let source_offset = y_offset + 8;
    let strip_offset = (source_offset as u64 + source_len + 3) / 4 * 4;
    let file_len = strip_offset.checked_add(compressed.len() as u64)
        .filter(|n| *n <= u32::MAX as u64).ok_or("分层 TIFF 超过经典TIFF的32位偏移上限")?;
    let mut bytes = Vec::with_capacity(file_len as usize);
    bytes.extend_from_slice(b"MM\0*\0\0\0\x08");
    bytes.extend_from_slice(&15u16.to_be_bytes());
    {
        let mut entry = |tag: u16, kind: u16, count: u32, value: u32| {
            bytes.extend_from_slice(&tag.to_be_bytes()); bytes.extend_from_slice(&kind.to_be_bytes());
            bytes.extend_from_slice(&count.to_be_bytes());
            if kind == 3 && count == 1 { bytes.extend_from_slice(&(value as u16).to_be_bytes()); bytes.extend_from_slice(&[0, 0]); }
            else { bytes.extend_from_slice(&value.to_be_bytes()); }
        };
        entry(256, 4, 1, width); entry(257, 4, 1, height); entry(258, 3, 4, bits_offset);
        entry(259, 3, 1, 32773); entry(262, 3, 1, 2); entry(273, 4, 1, strip_offset as u32);
        entry(277, 3, 1, 4); entry(278, 4, 1, height); entry(279, 4, 1, compressed.len() as u32);
        entry(282, 5, 1, x_offset); entry(283, 5, 1, y_offset); entry(284, 3, 1, 1);
        entry(296, 3, 1, 2); entry(338, 3, 1, 2); entry(37724, 7, source_len as u32, source_offset);
    }
    bytes.extend_from_slice(&0u32.to_be_bytes());
    for _ in 0..4 { bytes.extend_from_slice(&8u16.to_be_bytes()); }
    for _ in 0..2 { bytes.extend_from_slice(&dpi.to_be_bytes()); bytes.extend_from_slice(&1u32.to_be_bytes()); }
    bytes.extend_from_slice(b"Adobe Photoshop Document Data Block\0");
    bytes.extend_from_slice(b"8BIMLayr");
    bytes.extend_from_slice(&(layer_info.len() as u32).to_be_bytes());
    bytes.extend_from_slice(layer_info);
    bytes.resize(strip_offset as usize, 0);
    bytes.extend_from_slice(&compressed);
    Ok(bytes)
}

/// 先完成同目录临时文件，再替换目标；失败保留原文件并清理本次临时文件。
pub fn export_photoshop_tiff(png: &[u8], layer_info: &[u8], out_path: &str, dpi: u32) -> SResult<LayerExportResult> {
    use std::io::{Cursor, Write};
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let (width, height) = image::ImageReader::with_format(Cursor::new(png), image::ImageFormat::Png)
        .into_dimensions().map_err(|e| format!("读取分层 TIFF 合成PNG失败：{}", e))?;
    validate_photoshop_size(width, height)?;
    let rgba = image::load_from_memory_with_format(png, image::ImageFormat::Png)
        .map_err(|e| format!("解码分层 TIFF 合成PNG失败：{}", e))?.to_rgba8();
    let bytes = photoshop_tiff_bytes(rgba.as_raw(), width, height, dpi, layer_info)?;
    let path = std::path::Path::new(out_path);
    let name = path.file_name().ok_or("分层 TIFF 输出路径无效")?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| e.to_string())?.as_nanos();
    let mut temp_name = name.to_os_string();
    temp_name.push(format!(".momo-{}-{}-{}.tmp", std::process::id(), stamp, SEQUENCE.fetch_add(1, Ordering::Relaxed)));
    let temp_path = path.with_file_name(temp_name);
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&temp_path)
        .map_err(|e| format!("创建分层 TIFF 临时文件失败：{}", e))?;
    let written = (|| -> std::io::Result<()> { file.write_all(&bytes)?; file.sync_all() })();
    drop(file);
    let result = written.and_then(|_| std::fs::rename(&temp_path, path));
    if let Err(error) = result {
        let cleanup = std::fs::remove_file(&temp_path);
        return Err(format!("写入或替换分层 TIFF 失败：{}{}", error,
            cleanup.err().map(|e| format!("；清理临时文件失败：{}", e)).unwrap_or_default()));
    }
    Ok(LayerExportResult {path: out_path.into(), bytes: bytes.len() as u64,
        layers: i16::from_be_bytes([layer_info[0], layer_info[1]]).unsigned_abs() as usize, width, height})
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn writes_rgb_lzw_tiff_with_dpi_and_white_alpha() {
        let dir = TestDir::new("rgb-layer-export");
        let mut rgba = ImageBuffer::from_pixel(23, 17, Rgba([10u8, 40, 90, 255]));
        rgba.put_pixel(0, 0, Rgba([200, 30, 40, 0]));
        let mut png = std::io::Cursor::new(Vec::new());
        rgba.write_to(&mut png, image::ImageFormat::Png).unwrap();
        let out = dir.join("rgb.tif");
        let result = export_rgb_tiff(&png.into_inner(), &out.to_string_lossy(), 360).unwrap();
        assert_eq!((result.width, result.height, result.layers), (23, 17, 1));
        let mut decoder = tiff::decoder::Decoder::new(File::open(out).unwrap()).unwrap();
        assert_eq!(decoder.dimensions().unwrap(), (23, 17));
        assert_eq!(decoder.colortype().unwrap(), tiff::ColorType::RGB(8));
        assert_eq!(decoder.get_tag_u32(Tag::SamplesPerPixel).unwrap(), 3);
        assert_eq!(decoder.get_tag_u32(Tag::Compression).unwrap(), 5);
        assert_eq!(decoder.get_tag_u32_vec(Tag::XResolution).unwrap(), vec![360, 1]);
        assert_eq!(decoder.get_tag_u32_vec(Tag::YResolution).unwrap(), vec![360, 1]);
        assert_eq!(decoder.get_tag_u32(Tag::ResolutionUnit).unwrap(), 2);
        match decoder.read_image().unwrap() {
            tiff::decoder::DecodingResult::U8(data) => {
                assert_eq!(data.len(), 23 * 17 * 3);
                assert_eq!(&data[..3], &[255, 255, 255]);
                assert_eq!(&data[3..6], &[10, 40, 90]);
            }
            _ => panic!("应为RGB8像素"),
        }
        assert!(!decoder.more_images());
    }

    #[test]
    fn layer_export_reads_temp_paths_and_preserves_bytes() {
        let dir = TestDir::new("export-paths");
        let png_path = dir.join("input.png");
        let layer_path = dir.join("layr.bin");
        let rgba = ImageBuffer::from_pixel(3, 2, Rgba([10u8, 40, 90, 127]));
        let mut png = std::io::Cursor::new(Vec::new());
        rgba.write_to(&mut png, image::ImageFormat::Png).unwrap();
        std::fs::write(&png_path, png.get_ref()).unwrap();
        let layr = [0, 1, 2, 3];
        std::fs::write(&layer_path, layr).unwrap();
        let output = dir.join("photoshop.tif");
        let result = export_photoshop_tiff_from_paths(&png_path.to_string_lossy(), &layer_path.to_string_lossy(), &output.to_string_lossy(), 300).unwrap();
        assert_eq!((result.width, result.height, result.layers), (3, 2, 1));
        assert_eq!(std::fs::read(&output).unwrap(), photoshop_tiff_bytes(rgba.as_raw(), 3, 2, 300, &layr).unwrap());
        let rgb = dir.join("rgb.tif");
        export_rgb_tiff_from_path(&png_path.to_string_lossy(), &rgb.to_string_lossy(), 300).unwrap();
        let direct = dir.join("direct.tif");
        export_rgb_tiff(png.get_ref(), &direct.to_string_lossy(), 300).unwrap();
        assert_eq!(std::fs::read(rgb).unwrap(), std::fs::read(direct).unwrap());
        assert_eq!(std::fs::read(layer_path).unwrap(), layr);
        assert_eq!(std::fs::read(png_path).unwrap(), *png.get_ref());
    }

    #[test]
    fn layer_export_rejects_oversize_temp_files_before_reading() {
        let dir = TestDir::new("export-size");
        let oversized = dir.join("oversize.bin");
        File::create(&oversized).unwrap().set_len(PNG_INPUT_LIMIT.max(LAYR_INPUT_LIMIT) + 1).unwrap();
        let small = dir.join("small.bin");
        std::fs::write(&small, [0, 1]).unwrap();
        let out = dir.join("untouched.tif");
        std::fs::write(&out, b"original").unwrap();
        let large = oversized.to_string_lossy();
        let small = small.to_string_lossy();
        let output = out.to_string_lossy();
        assert!(export_rgb_tiff_from_path(&large, &output, 300).err().unwrap().contains("PNG临时文件超过512MB"));
        assert!(export_photoshop_tiff_from_paths(&large, &small, &output, 300).err().unwrap().contains("PNG临时文件超过512MB"));
        assert!(export_photoshop_tiff_from_paths(&small, &large, &output, 300).err().unwrap().contains("Layr临时文件超过512MB"));
        assert_eq!(std::fs::read(out).unwrap(), b"original");
    }

}
