use std::borrow::Cow;
use std::io::{BufReader, Cursor, Write};

use image::{ImageDecoder, RgbaImage};

/// The CPU filter operates on source channel values. Their display interpretation
/// must follow those values into the result, including PNGs without an ICC profile.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct ColorEncoding {
    pub(crate) icc: Option<Vec<u8>>,
    gamma: Option<png::ScaledFloat>,
    chromaticities: Option<png::SourceChromaticities>,
    srgb: Option<png::SrgbRenderingIntent>,
    cicp: Option<png::CodingIndependentCodePoints>,
    mastering_display: Option<png::MasteringDisplayColorVolume>,
}

impl ColorEncoding {
    pub(crate) fn with_icc(icc: Option<Vec<u8>>) -> Self {
        Self {
            icc,
            ..Self::default()
        }
    }

    pub(crate) fn read(bytes: &[u8]) -> Result<Self, String> {
        if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            let reader = image::ImageReader::new(Cursor::new(bytes))
                .with_guessed_format()
                .map_err(|e| format!("读取图片格式失败：{e}"))?;
            if reader.format() == Some(image::ImageFormat::Tiff) {
                return Self::read_tiff(bytes);
            }
            let mut decoder = reader
                .into_decoder()
                .map_err(|e| format!("读取图片颜色信息失败：{e}"))?;
            let icc = decoder
                .icc_profile()
                .map_err(|e| format!("读取图片 ICC 失败：{e}"))?;
            return Ok(Self::with_icc(icc));
        }
        let mut decoder = png::Decoder::new(BufReader::new(Cursor::new(bytes)));
        decoder.set_ignore_text_chunk(true);
        let reader = decoder
            .read_info()
            .map_err(|e| format!("读取 PNG 色彩信息失败：{e}"))?;
        let info = reader.info();
        Ok(Self {
            icc: info.icc_profile.as_deref().map(<[u8]>::to_vec),
            gamma: info.gama_chunk,
            chromaticities: info.chrm_chunk,
            srgb: info.srgb,
            cicp: info.coding_independent_code_points,
            mastering_display: info.mastering_display_color_volume,
        })
    }

    fn read_tiff(bytes: &[u8]) -> Result<Self, String> {
        // image's TIFF ICC accessor treats a tag larger than its pixel buffer
        // as absent. Read the first image's ICC directly, bounded by its file.
        use tiff::tags::{Tag, Type};
        let mut decoder = tiff::decoder::Decoder::new(Cursor::new(bytes))
            .map_err(|e| format!("读取 TIFF 目录失败：{e}"))?;
        let mut directory = decoder.image_ifd();
        let Some(entry) = directory.find_entry(Tag::IccProfile) else {
            return Ok(Self::default());
        };
        if !matches!(entry.field_type(), Type::UNDEFINED | Type::BYTE)
            || entry.count() == 0
            || entry.count() > bytes.len().min(png::Limits::default().bytes) as u64
        {
            return Err("TIFF 的 ICC 标签类型或长度无效，无法保真输出".into());
        }
        let mut profile = vec![0; entry.count() as usize];
        let count = directory
            .find_tag_bytes(Tag::IccProfile, &mut profile, 0)
            .map_err(|e| format!("读取 TIFF ICC 失败：{e}"))?;
        if count != Some(profile.len()) {
            return Err("TIFF 的 ICC 配置不完整，无法保真输出".into());
        }
        Ok(Self::with_icc(Some(profile)))
    }

    fn gray_profile(&self) -> bool {
        self.icc.as_deref().and_then(|p| p.get(16..20)) == Some(b"GRAY")
    }

    pub(crate) fn needs_png_color_encoding(&self) -> bool {
        self.gray_profile() || self.gamma.is_some() || self.chromaticities.is_some()
            || self.srgb.is_some() || self.cicp.is_some() || self.mastering_display.is_some()
    }

    pub(super) fn write(&self, output: impl Write, image: &RgbaImage) -> Result<(), String> {
        self.encode(output, image)
            .map_err(|e| format!("写入去噪 PNG 失败：{e}"))
    }

    fn png_writer<W: Write>(&self, output: W, width: u32, height: u32, depth: png::BitDepth)
        -> Result<png::Writer<W>, png::EncodingError> {
        let mut info = png::Info::with_size(width, height);
        info.color_type = if self.gray_profile() {
            png::ColorType::GrayscaleAlpha
        } else {
            png::ColorType::Rgba
        };
        info.bit_depth = depth;
        info.icc_profile = self.icc.as_deref().map(Cow::Borrowed);
        info.source_gamma = self.gamma;
        info.source_chromaticities = self.chromaticities;
        let mut encoder = png::Encoder::with_info(output, info)?;
        encoder.set_compression(png::Compression::Fast);
        encoder.set_filter(png::Filter::Adaptive);
        let mut writer = encoder.write_header()?;
        // Preserve the actual tags. Setting Info::srgb would suppress any ICC
        // fallback in a cICP-tagged PNG and synthesize legacy gamma information.
        if let Some(intent) = self.srgb {
            writer.write_chunk(png::chunk::sRGB, &[intent as u8])?;
        }
        if let Some(c) = self.cicp {
            writer.write_chunk(
                png::chunk::cICP,
                &[
                    c.color_primaries,
                    c.transfer_function,
                    c.matrix_coefficients,
                    u8::from(c.is_video_full_range_image),
                ],
            )?;
        }
        if let Some(display) = self.mastering_display {
            // BT.2100 mastering coordinates use units of 1/50000. The png
            // reader exposes them as ScaledFloat, in units of 1/100000.
            let c = display.chromaticities;
            let mut data = Vec::with_capacity(24);
            for (x, y) in [c.red, c.green, c.blue, c.white] {
                for v in [x, y] {
                    data.extend_from_slice(&((v.into_scaled() / 2) as u16).to_be_bytes());
                }
            }
            data.extend_from_slice(&display.max_luminance.to_be_bytes());
            data.extend_from_slice(&display.min_luminance.to_be_bytes());
            writer.write_chunk(png::chunk::mDCV, &data)?;
        }
        Ok(writer)
    }

    pub(crate) fn encode(&self, output: impl Write, image: &RgbaImage) -> Result<(), png::EncodingError> {
        let mut writer = self.png_writer(output, image.width(), image.height(), png::BitDepth::Eight)?;
        if self.gray_profile() {
            // Equal source channels represent a single gray sample. Keep the
            // alpha channel, including partially transparent and hidden pixels.
            let samples: Vec<u8> = image.pixels().flat_map(|p| [p[0], p[3]]).collect();
            writer.write_image_data(&samples)?;
        } else {
            writer.write_image_data(image.as_raw())?;
        }
        writer.finish()
    }

    pub(crate) fn encode16(&self, output: impl Write, image: &image::ImageBuffer<image::Rgba<u16>, Vec<u16>>)
        -> Result<(), png::EncodingError> {
        let gray = self.gray_profile();
        let mut writer = self.png_writer(output, image.width(), image.height(), png::BitDepth::Sixteen)?;
        let mut stream = writer.stream_writer()?;
        let mut bytes = Vec::with_capacity(image.width() as usize * if gray { 4 } else { 8 });
        for row in image.rows() {
            bytes.clear();
            for pixel in row {
                bytes.extend_from_slice(&pixel[0].to_be_bytes());
                if !gray {
                    bytes.extend_from_slice(&pixel[1].to_be_bytes());
                    bytes.extend_from_slice(&pixel[2].to_be_bytes());
                }
                bytes.extend_from_slice(&pixel[3].to_be_bytes());
            }
            stream.write_all(&bytes)?;
        }
        stream.finish()?;
        writer.finish()
    }

    pub(crate) fn validate_source(&self, source: &image::DynamicImage) -> Result<(), String> {
        if let Some(profile) = &self.icc {
            match profile.get(16..20) {
                Some(b"RGB ") => {}
                Some(b"GRAY")
                    if matches!(
                        source,
                        image::DynamicImage::ImageLuma8(_) | image::DynamicImage::ImageLumaA8(_)
                        | image::DynamicImage::ImageLuma16(_) | image::DynamicImage::ImageLumaA16(_)
                    ) => {}
                Some(b"GRAY") => return Err("图片的灰度 ICC 与彩色像素不匹配，无法保真输出".into()),
                Some(b"CMYK") => {
                    return Err(
                        "此图使用 CMYK 印刷色。请先用原 ICC 转换为 RGB，再运行本地去噪。".into(),
                    )
                }
                _ => {
                    return Err("无法识别图片的 ICC 色彩空间。请先转换为 RGB 或灰度再去噪。".into())
                }
            }
        }
        Ok(())
    }
}
