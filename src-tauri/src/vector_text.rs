//! 文字恢复纯模块：明确字形蒙版、确定纯色补底与真实本机字体的可编辑 SVG。
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VectorTextPlan {
    pub schema_version: u32,
    pub source_hash: String,
    pub items: Vec<VectorTextItem>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VectorTextItem {
    pub text: VectorPosterText,
    pub mask_png: Vec<u8>,
    pub mask_confirmed: bool,
    pub background: String,
    pub background_confirmed: bool,
    pub font_license_confirmed: bool,
    pub font_hash: Option<String>,
}
/// 兼容旧 PosterText 的额外字段；只使用下列明确受控的字段生成 SVG。
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VectorPosterText {
    pub id: String,
    pub raw_text: String,
    pub confirmed_text: String,
    pub confirmed: bool,
    pub font_confirmed: bool,
    pub mode: String,
    pub source_box: [f64; 4],
    pub source_polygon: Vec<[f64; 2]>,
    pub font_post_script_name: String,
    pub font_family: Option<String>,
    pub font_weight: Option<u16>,
    pub font_style: Option<String>,
    pub font_size_px: f64,
    pub line_height_px: f64,
    pub letter_spacing_px: f64,
    pub baseline_px: f64,
    pub rotation_deg: f64,
    pub transform: [f64; 6],
    pub color: String,
    pub align: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedText {
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
    /// 仅标记真实RGBA变化；蒙版内no-op背景仍受原图Alpha质量门保护。
    pub cleared: Vec<bool>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposedText {
    pub svg: String,
    pub outline_svg: String,
    pub preview_png: Vec<u8>,
    pub fonts: Vec<TextFontProof>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFontProof {
    pub text_id: String,
    pub post_script_name: String,
    pub family: String,
    pub sha256: String,
}

use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, RgbaImage};
use resvg::usvg::{self, fontdb};
use sha2::{Digest, Sha256};
use std::{collections::HashSet, io::Cursor, sync::Arc};

type Check<'a> = &'a dyn Fn() -> Result<(), String>;
const MAX_EDGE: u32 = 8192;
const MAX_PIXELS: u64 = 24_000_000;
const SOURCE_BYTES: usize = 96 * 1024 * 1024;
const MASK_BYTES: usize = 4 * 1024 * 1024;
const MASK_TOTAL: usize = 16 * 1024 * 1024;
const SVG_BYTES: usize = 16 * 1024 * 1024;
const SVG_NS: &str = "http://www.w3.org/2000/svg";

fn dimensions(w: u32, h: u32) -> Result<(), String> {
    if w == 0 || h == 0 || w > MAX_EDGE || h > MAX_EDGE || u64::from(w) * u64::from(h) > MAX_PIXELS
    {
        return Err("文字恢复图像尺寸超过8192边长或24MP上限".into());
    }
    Ok(())
}
fn hex_color(s: &str, alpha: bool) -> Result<[u8; 4], String> {
    if !(s.len() == 7 || alpha && s.len() == 9)
        || !s.starts_with('#')
        || !s.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    {
        return Err(if alpha {
            "背景颜色必须为#RRGGBB或#RRGGBBAA"
        } else {
            "文字颜色必须为#RRGGBB"
        }
        .into());
    }
    let mut c = [0, 0, 0, 255];
    for (i, part) in s.as_bytes()[1..].chunks_exact(2).enumerate() {
        c[i] = u8::from_str_radix(std::str::from_utf8(part).unwrap(), 16)
            .map_err(|_| "颜色格式无效")?;
    }
    Ok(c)
}
fn valid_hash(s: &str) -> bool {
    s.len() == 64 && s.as_bytes().iter().all(u8::is_ascii_hexdigit)
}
fn rect(r: &[f64; 4], w: u32, h: u32) -> Result<(), String> {
    if !r.iter().all(|v| v.is_finite())
        || r[0] < 0.
        || r[1] < 0.
        || r[2] <= 0.
        || r[3] <= 0.
        || r[0] + r[2] > f64::from(w)
        || r[1] + r[3] > f64::from(h)
    {
        return Err("文字框或保护框的源像素坐标无效/超出图像".into());
    }
    Ok(())
}
fn xml_char(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\t')
        || matches!(c as u32, 0x20..=0xd7ff | 0xe000..=0xfffd | 0x10000..=0x10ffff)
}
fn validate_plan(plan: &VectorTextPlan, w: u32, h: u32, check: Check<'_>) -> Result<(), String> {
    check()?;
    dimensions(w, h)?;
    if plan.schema_version != 1
        || !valid_hash(&plan.source_hash)
        || plan.items.is_empty()
        || plan.items.len() > 24
    {
        return Err("文字恢复计划版本、源指纹或条数无效（1至24条）".into());
    }
    let mut ids = HashSet::new();
    let mut total_chars = 0usize;
    let mut total_mask = 0usize;
    for item in &plan.items {
        check()?;
        let t = &item.text;
        if t.id.is_empty()
            || t.id.len() > 128
            || !t.id.chars().all(xml_char)
            || !ids.insert(t.id.as_str())
        {
            return Err("文字标识为空、过长或重复".into());
        }
        let n = t.confirmed_text.chars().count();
        total_chars += n;
        if n == 0
            || n > 4096
            || t.raw_text.chars().count() > 4096
            || total_chars > 16384
            || !t.confirmed_text.chars().all(xml_char)
            || !t.raw_text.chars().all(xml_char)
            || !t.confirmed_text.chars().any(|c| !c.is_whitespace())
        {
            return Err("正文为空、含非法字符或超过正文预算".into());
        }
        // 水平正文与多行：制表/双向控制/零宽格式不猜测布局，不把竖排语义冒充横排。
        if t.confirmed_text.chars().any(|c| matches!(c, '\t' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')) || t.confirmed_text.lines().count()>256 {return Err("正文含无法确定的布局控制，请改为明确的水平正文/换行".into());}
        if !t.confirmed {
            return Err("正文尚未逐字校对确认".into());
        }
        if !t.font_confirmed || !item.font_license_confirmed {
            return Err("字体及本机使用许可声明尚未确认".into());
        }
        if !item.mask_confirmed || !item.background_confirmed {
            return Err("字形蒙版及纯色背景尚未确认".into());
        }
        if t.mode != "editable" {
            return Err("文字恢复仅接受可编辑文字".into());
        }
        if t.font_post_script_name.is_empty()
            || t.font_post_script_name.len() > 128
            || !t
                .font_post_script_name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.+".contains(&b))
        {
            return Err("字体PostScript名称无效".into());
        }
        if t.font_family
            .as_ref()
            .is_some_and(|s| s.len() > 512 || !s.chars().all(xml_char))
            || t.font_weight.is_some_and(|v| v == 0 || v > 1000)
            || t.font_style
                .as_ref()
                .is_some_and(|s| !matches!(s.as_str(), "normal" | "italic" | "oblique"))
        {
            return Err("字体参考元数据无效".into());
        }
        if item.font_hash.as_ref().is_some_and(|s| !valid_hash(s)) {
            return Err("字体指纹格式无效".into());
        }
        rect(&t.source_box, w, h)?;
        if ![
            t.font_size_px,
            t.line_height_px,
            t.letter_spacing_px,
            t.baseline_px,
            t.rotation_deg,
        ]
        .iter()
        .all(|v| v.is_finite())
            || !(0.1..=4096.).contains(&t.font_size_px)
            || !(0.1..=8192.).contains(&t.line_height_px)
            || t.letter_spacing_px.abs() > 4096.
            || t.baseline_px.abs() > 32768.
            || t.rotation_deg.abs() > 360.
            || !t.transform.iter().all(|v| v.is_finite())
            || t.transform[..4].iter().any(|v| v.abs() > 16.)
            || t.transform[4..].iter().any(|v| v.abs() > 32768.)
        {
            return Err("文字布局数值非有限或超过安全范围".into());
        }
        let [a, b, c, d, _, _] = t.transform;
        if (a * d - b * c).abs() < 1e-6 {
            return Err("文字变换不可逆，无法解释布局".into());
        }
        if !matches!(t.align.as_str(), "left" | "center" | "right") {
            return Err("文字对齐方式无效".into());
        }
        hex_color(&t.color, false)?;
        hex_color(&item.background, true)?;
        if !t.source_polygon.is_empty() {
            if t.source_polygon.len() != 4
                || t.source_polygon.iter().flatten().any(|v| !v.is_finite())
                || t.source_polygon
                    .iter()
                    .any(|p| p[0] < 0. || p[1] < 0. || p[0] > f64::from(w) || p[1] > f64::from(h))
            {
                return Err("文字源多边形无效".into());
            }
            let p = &t.source_polygon;
            let area = (p[1][0] - p[0][0]) * (p[3][1] - p[0][1])
                - (p[1][1] - p[0][1]) * (p[3][0] - p[0][0]);
            if area.abs() < 1e-6 {
                return Err("文字源多边形退化，无法解释布局".into());
            }
            // 只接受可由已有 affine 解释的四边形；不从透视框猜测字形变形。
            if (p[2][0] - (p[1][0] + p[3][0] - p[0][0])).abs() > 1e-6
                || (p[2][1] - (p[1][1] + p[3][1] - p[0][1])).abs() > 1e-6
            {
                return Err("透视文字布局不确定，请保留图形/人工处理".into());
            }
        }
        if item.mask_png.is_empty() || item.mask_png.len() > MASK_BYTES {
            return Err("字形mask编码超过4MiB预算或为空".into());
        }
        total_mask = total_mask
            .checked_add(item.mask_png.len())
            .ok_or("mask预算溢出")?;
        if total_mask > MASK_TOTAL {
            return Err("字形mask累计超过16MiB预算".into());
        }
    }
    Ok(())
}
fn fingerprint(bytes: &[u8], check: Check<'_>) -> Result<String, String> {
    let mut hash = Sha256::new();
    for block in bytes.chunks(1024 * 1024) {
        check()?;
        hash.update(block);
    }
    check()?;
    Ok(format!("{:x}", hash.finalize()))
}
fn reader(bytes: &[u8]) -> Result<ImageReader<Cursor<&[u8]>>, String> {
    let mut r = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| "无法识别图片编码")?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_EDGE);
    limits.max_image_height = Some(MAX_EDGE);
    limits.max_alloc = Some(MAX_PIXELS * 8);
    r.limits(limits);
    Ok(r)
}
fn header(bytes: &[u8]) -> Result<(u32, u32), String> {
    let decoder = reader(bytes)?
        .into_decoder()
        .map_err(|_| "图片尺寸/header无效或超过解码预算")?;
    let color = decoder.color_type();
    if color.bits_per_pixel() / u16::from(color.channel_count()) > 8 {
        return Err("文字恢复仅支持每通道不超过8bit的原图/mask，拒绝16bit或浮点源静默窄化".into());
    }
    let (w, h) = decoder.dimensions();
    dimensions(w, h)?;
    Ok((w, h))
}
fn decode(bytes: &[u8], check: Check<'_>) -> Result<RgbaImage, String> {
    check()?;
    let img = reader(bytes)?
        .decode()
        .map_err(|_| "图片解码失败或超过预算")?
        .to_rgba8();
    check()?;
    Ok(img)
}
fn encode(img: RgbaImage, check: Check<'_>) -> Result<Vec<u8>, String> {
    check()?;
    let mut out = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(img)
        .write_to(&mut out, ImageFormat::Png)
        .map_err(|_| "文字恢复PNG编码失败")?;
    check()?;
    let bytes = out.into_inner();
    if bytes.len() > SOURCE_BYTES {
        return Err("文字恢复PNG超过96MiB预算".into());
    }
    Ok(bytes)
}
fn protected_pixels(
    w: u32,
    h: u32,
    regions: &[[f64; 4]],
    check: Check<'_>,
) -> Result<Vec<bool>, String> {
    if regions.len() > 256 {
        return Err("保护框超过256个上限".into());
    }
    for r in regions {
        rect(r, w, h)?;
    }
    let mut pixels = vec![false; (w as usize) * (h as usize)];
    for y in 0..h {
        check()?;
        let mut spans: Vec<(usize, usize)> = regions
            .iter()
            .filter(|r| r[1] < f64::from(y + 1) && r[1] + r[3] > f64::from(y))
            .map(|r| (r[0].floor() as usize, (r[0] + r[2]).ceil() as usize))
            .collect();
        spans.sort_unstable();
        let mut end = 0usize;
        for (left, right) in spans {
            let left = left.max(end);
            if left < right {
                pixels[(y as usize) * (w as usize) + left..(y as usize) * (w as usize) + right]
                    .fill(true);
            }
            end = end.max(right);
        }
    }
    Ok(pixels)
}

/// 只替换经确认的二值字形像素；非蒙版区域的解码后RGBA逐字节保留。
pub fn prepare_background(
    source: &[u8],
    plan: &VectorTextPlan,
    protected: &[[f64; 4]],
    check: Check<'_>,
) -> Result<PreparedText, String> {
    check()?;
    if source.is_empty() || source.len() > SOURCE_BYTES {
        return Err("原图编码超过96MiB预算或为空".into());
    }
    let (w, h) = header(source)?;
    check()?;
    validate_plan(plan, w, h, check)?;
    if fingerprint(source, check)? != plan.source_hash {
        return Err("原图字节与文字恢复源指纹不一致".into());
    }
    let mut image = decode(source, check)?;
    if image.dimensions() != (w, h) {
        return Err("原图解码尺寸变化".into());
    }
    let protected = protected_pixels(w, h, protected, check)?;
    let mut owner = vec![0u8; (w as usize) * (h as usize)];
    let mut counts = vec![0usize; plan.items.len()];
    for (item_index, item) in plan.items.iter().enumerate() {
        check()?;
        if !item.mask_png.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("字形mask必须为PNG".into());
        }
        if header(&item.mask_png)? != (w, h) {
            return Err("字形mask尺寸必须与原图完全相同".into());
        }
        let mask = decode(&item.mask_png, check)?;
        let [bx, by, bw, bh] = item.text.source_box;
        for y in 0..h {
            check()?;
            for x in 0..w {
                let p = mask.get_pixel(x, y).0;
                if p[3] != 255 || p[0] != p[1] || p[1] != p[2] || !matches!(p[0], 0 | 255) {
                    return Err("字形mask必须是alpha255的灰度二值PNG".into());
                }
                if p[0] == 0 {
                    continue;
                }
                let i = (y as usize) * (w as usize) + (x as usize);
                if f64::from(x) < bx
                    || f64::from(y) < by
                    || f64::from(x + 1) > bx + bw
                    || f64::from(y + 1) > by + bh
                {
                    return Err("字形mask像素超出本条原文字框".into());
                }
                if protected[i] {
                    return Err("字形mask与保护图形/区域冲突".into());
                }
                if owner[i] != 0 {
                    return Err("不同文字的字形mask重叠".into());
                }
                owner[i] = (item_index + 1) as u8;
                counts[item_index] += 1;
            }
        }
        if counts[item_index] == 0 {
            return Err("字形mask为空".into());
        }
        if counts[item_index] as f64 >= 0.9 * f64::from(w) * f64::from(h)
            || counts[item_index] as f64 >= 0.9 * bw * bh
        {
            return Err("字形mask覆盖达到90%，不能用整框擦字".into());
        }
    }
    if counts.iter().sum::<usize>() as f64 >= 0.9 * f64::from(w) * f64::from(h) {
        return Err("组合字形mask覆盖达到90%，不能擦除整图".into());
    }
    for item in &plan.items {
        check()?;
        let color = hex_color(&item.background, true)?;
        let [x, y, bw, bh] = item.text.source_box;
        let left = (x - 1.).max(0.).floor() as u32;
        let top = (y - 1.).max(0.).floor() as u32;
        let right = (x + bw + 1.).min(f64::from(w)).ceil() as u32;
        let bottom = (y + bh + 1.).min(f64::from(h)).ceil() as u32;
        let mut background_pixels = 0usize;
        for yy in top..bottom {
            check()?;
            for xx in left..right {
                let i = (yy as usize) * (w as usize) + (xx as usize);
                if owner[i] != 0 || protected[i] {
                    continue;
                }
                background_pixels += 1;
                if image.get_pixel(xx, yy).0 != color {
                    return Err("背景不确定，请保留图形/人工处理（上下文并非逐值相同纯色）".into());
                }
            }
        }
        if background_pixels == 0 {
            return Err("背景不确定，请保留图形/人工处理（无可用背景像素）".into());
        }
    }
    let colors: Vec<[u8; 4]> = plan
        .items
        .iter()
        .map(|i| hex_color(&i.background, true))
        .collect::<Result<_, _>>()?;
    for y in 0..h {
        check()?;
        for x in 0..w {
            let o = owner[(y as usize) * (w as usize) + (x as usize)];
            if o != 0 {
                let color = colors[o as usize - 1];
                if image.get_pixel(x, y).0 == color {
                    owner[y as usize * w as usize + x as usize] = 0;
                }
                image.put_pixel(x, y, image::Rgba(color));
            }
        }
    }
    let cleared = owner.into_iter().map(|v| v != 0).collect();
    let png = encode(image, check)?;
    check()?;
    Ok(PreparedText {
        png,
        width: w,
        height: h,
        cleared,
    })
}

fn escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '\"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            _ => out.push(c),
        }
    }
    out
}
fn checked_graphics(
    svg: &str,
    w: u32,
    h: u32,
    check: Check<'_>,
) -> Result<(usize, usize, bool), String> {
    check()?;
    if svg.len() > SVG_BYTES {
        return Err("图形SVG超过16MiB预算".into());
    }
    if svg.contains("<!DOCTYPE") || svg.contains("<?") {
        return Err("图形SVG不得含DTD或处理指令".into());
    }
    let doc = roxmltree::Document::parse_with_options(
        svg,
        roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: 120_000,
        },
    )
    .map_err(|_| "图形SVG XML无效或超过节点预算")?;
    let root = doc.root_element();
    let range = root.range();
    let fragment = &svg[range.clone()];
    if !root.has_tag_name((SVG_NS, "svg"))
        || !fragment.starts_with("<svg")
        || fragment
            .as_bytes()
            .get(4)
            .is_none_or(|b| !b.is_ascii_whitespace() && *b != b'>' && *b != b'/')
    {
        return Err("图形必须为单一默认命名空间SVG根".into());
    }
    let parse_size = |name: &str| {
        root.attribute(name).and_then(|v| {
            v.trim()
                .strip_suffix("px")
                .unwrap_or(v.trim())
                .parse::<f64>()
                .ok()
        })
    };
    if parse_size("width") != Some(f64::from(w)) || parse_size("height") != Some(f64::from(h)) {
        return Err("图形SVG尺寸与原图不一致".into());
    }
    for a in root.attributes() {
        if !matches!(
            a.name(),
            "width" | "height" | "viewBox" | "version" | "id" | "x" | "y" | "preserveAspectRatio"
        ) {
            return Err("图形SVG根属性可能改变追加文字的源坐标/外观".into());
        }
    }
    let vb: Vec<f64> = root
        .attribute("viewBox")
        .unwrap_or("")
        .split(|c: char| c.is_ascii_whitespace() || c == ',')
        .filter(|s| !s.is_empty())
        .map(|s| s.parse::<f64>())
        .collect::<Result<_, _>>()
        .map_err(|_| "图形SVG viewBox含非法数值")?;
    if vb != [0., 0., f64::from(w), f64::from(h)] {
        return Err("图形SVG viewBox与源坐标不一致".into());
    }
    for (index, node) in doc.descendants().enumerate() {
        if index % 128 == 0 {
            check()?;
        }
        if node.is_pi() {
            return Err("图形SVG含处理指令".into());
        }
        if !node.is_element() {
            continue;
        }
        let tag = node.tag_name().name();
        if node.tag_name().namespace() == Some(SVG_NS)
            && !matches!(
                tag,
                "svg"
                    | "g"
                    | "path"
                    | "rect"
                    | "circle"
                    | "ellipse"
                    | "line"
                    | "polyline"
                    | "polygon"
                    | "defs"
                    | "linearGradient"
                    | "radialGradient"
                    | "stop"
                    | "title"
                    | "desc"
                    | "metadata"
            )
        {
            return Err("图形SVG含非图形元素；不能重复叠字或嵌入位图".into());
        }
        let in_metadata = node
            .ancestors()
            .skip(1)
            .any(|a| a.has_tag_name((SVG_NS, "metadata")));
        if in_metadata {
            if !matches!(
                node.tag_name().namespace(),
                Some("http://www.w3.org/1999/02/22-rdf-syntax-ns#")
                    | Some("http://purl.org/dc/elements/1.1/")
            ) {
                return Err("图形SVG metadata只允许RDF/DC命名空间".into());
            }
        } else if node.tag_name().namespace() != Some(SVG_NS) {
            return Err("图形SVG含外部命名空间元素".into());
        }
        for a in node.attributes() {
            let name = a.name().to_ascii_lowercase();
            if name.starts_with("on")
                || name == "style"
                || name == "href" && !a.value().starts_with('#')
            {
                return Err("图形SVG含事件、样式或外部资源".into());
            }
        }
    }
    if fragment.ends_with("/>") {
        Ok((range.end - 2, range.end, true))
    } else {
        let close = fragment.rfind("</").ok_or("图形SVG缺少真实根闭标签")?;
        Ok((range.start + close, range.start + close, false))
    }
}
struct FontMatch {
    ps: String,
    family: String,
    hash: String,
    style: &'static str,
    weight: u16,
    id: fontdb::ID,
}
fn fonts_for(
    plan: &VectorTextPlan,
    check: Check<'_>,
) -> Result<(fontdb::Database, Vec<FontMatch>, Vec<TextFontProof>), String> {
    check()?;
    let mut installed = fontdb::Database::new();
    installed.load_system_fonts();
    check()?;
    let mut frozen = fontdb::Database::new();
    let mut matches: Vec<FontMatch> = Vec::new();
    let mut proofs = Vec::new();
    let mut font_bytes = 0usize;
    for item in &plan.items {
        check()?;
        let ps = &item.text.font_post_script_name;
        if !matches.iter().any(|m| &m.ps == ps) {
            let faces: Vec<_> = installed
                .faces()
                .filter(|f| &f.post_script_name == ps)
                .cloned()
                .collect();
            if faces.is_empty() {
                return Err(format!("缺少本机字体：{ps}"));
            }
            let mut selected: Option<(fontdb::FaceInfo, Vec<u8>, String)> = None;
            for face in faces {
                check()?;
                let bytes = installed
                    .with_face_data(face.id, |data, _| {
                        if data.len() <= 64 * 1024 * 1024 {
                            Some(data.to_vec())
                        } else {
                            None
                        }
                    })
                    .flatten()
                    .ok_or("本机字体无法读取或超过64MiB预算")?;
                check()?;
                let hash = fingerprint(&bytes, check)?;
                if let Some((previous, _, previous_hash)) = &selected {
                    if previous_hash != &hash || previous.index != face.index {
                        return Err(format!("本机字体PostScript名称重复且内容不一致：{ps}"));
                    }
                } else {
                    selected = Some((face, bytes, hash));
                }
            }
            let (face, bytes, hash) = selected.ok_or("无法冻结字体")?;
            font_bytes = font_bytes.checked_add(bytes.len()).ok_or("字体预算溢出")?;
            if font_bytes > 256 * 1024 * 1024 {
                return Err("本次字体累计超过256MiB预算".into());
            }
            frozen.load_font_source(fontdb::Source::Binary(Arc::new(bytes)));
            let id = frozen
                .faces()
                .find(|f| f.post_script_name == face.post_script_name && f.index == face.index)
                .ok_or("冻结字体数据解析失败")?
                .id;
            let actual = frozen.face(id).ok_or("冻结字体元数据不可读取")?;
            let style = match actual.style {
                fontdb::Style::Normal => "normal",
                fontdb::Style::Italic => "italic",
                fontdb::Style::Oblique => "oblique",
            };
            let family = actual.families.first().ok_or("本机字体缺少族名")?.0.clone();
            matches.push(FontMatch {
                ps: ps.clone(),
                family,
                hash,
                style,
                weight: actual.weight.0,
                id,
            });
        }
        let matched = matches.iter().find(|m| &m.ps == ps).unwrap();
        if item
            .font_hash
            .as_ref()
            .is_some_and(|hash| hash != &matched.hash)
        {
            return Err(format!("字体指纹已改变，请重新确认：{ps}"));
        }
        let cover = frozen
            .with_face_data(matched.id, |data, index| -> Result<(), String> {
                let face = ttf_parser::Face::parse(data, index).map_err(|_| "字体cmap读取失败")?;
                for (i, c) in item.text.confirmed_text.chars().enumerate() {
                    if i % 64 == 0 {
                        check()?;
                    }
                    if matches!(c, '\r' | '\n') {
                        continue;
                    }
                    if face.glyph_index(c).is_none_or(|id| id.0 == 0) {
                        return Err(format!("字体缺字：{ps} / U+{:04X}", c as u32));
                    }
                }
                Ok(())
            })
            .ok_or("冻结字体不可读取")?;
        cover?;
        proofs.push(TextFontProof {
            text_id: item.text.id.clone(),
            post_script_name: matched.ps.clone(),
            family: matched.family.clone(),
            sha256: matched.hash.clone(),
        });
    }
    check()?;
    Ok((frozen, matches, proofs))
}

fn check_text_canvas(
    group: &usvg::Group,
    w: u32,
    h: u32,
    check: Check<'_>,
) -> Result<usize, String> {
    let mut count = 0;
    for node in group.children() {
        check()?;
        match node {
            usvg::Node::Group(g) => count += check_text_canvas(g, w, h, check)?,
            usvg::Node::Text(t) => {
                let b = t.abs_stroke_bounding_box();
                // 旋转后字形矩形的保守上界；宁可明确拒绝边缘不确定布局，不静默裁字。
                if b.left() < 0. || b.top() < 0. || b.right() > w as f32 || b.bottom() > h as f32 {
                    return Err("新文字字形超出源画布，请调整字号/位置/旋转，不能静默裁切".into());
                }
                count += 1;
            }
            _ => {}
        }
    }
    Ok(count)
}
/// 仅追加受控 live text；真实预览使用检查 cmap/hash 的同一份字体字节，禁用回退。
pub fn compose_svg(
    graphics_svg: &str,
    width: u32,
    height: u32,
    plan: &VectorTextPlan,
    check: Check<'_>,
) -> Result<ComposedText, String> {
    check()?;
    validate_plan(plan, width, height, check)?;
    let (insert, skip, self_closing) = checked_graphics(graphics_svg, width, height, check)?;
    let (frozen, matches, proofs) = fonts_for(plan, check)?;
    let mut body = String::new();
    for item in &plan.items {
        check()?;
        let t = &item.text;
        let font = matches
            .iter()
            .find(|m| m.ps == t.font_post_script_name)
            .unwrap();
        let (a, b, c, d, e, f) = (
            t.transform[0],
            t.transform[1],
            t.transform[2],
            t.transform[3],
            t.transform[4],
            t.transform[5],
        );
        let r = t.rotation_deg.to_radians();
        let (s, co) = r.sin_cos();
        let matrix = [
            a * co + c * s,
            b * co + d * s,
            -a * s + c * co,
            -b * s + d * co,
            e,
            f,
        ];
        let anchor = match t.align.as_str() {
            "center" => "middle",
            "right" => "end",
            _ => "start",
        };
        // PS名来自实际已安装字体；使用精确resolver，而非前端family或默认字体回退。
        body.push_str(&format!("<text xml:space=\"preserve\" font-family=\"{}\" font-weight=\"{}\" font-style=\"{}\" font-size=\"{}\" letter-spacing=\"{}\" text-anchor=\"{}\" fill=\"{}\" transform=\"matrix({} {} {} {} {} {})\">",escape(&font.ps),font.weight,font.style,t.font_size_px,t.letter_spacing_px,anchor,t.color,matrix[0],matrix[1],matrix[2],matrix[3],matrix[4],matrix[5]));
        let text = t.confirmed_text.replace("\r\n", "\n").replace('\r', "\n");
        for (i, line) in text.split('\n').enumerate() {
            let y = t.baseline_px + i as f64 * t.line_height_px;
            if !y.is_finite() || y.abs() > 32768. {
                return Err("多行文字基线超过安全范围".into());
            }
            body.push_str(&format!(
                "<tspan x=\"0\" y=\"{}\">{}</tspan>",
                y,
                escape(line)
            ));
        }
        body.push_str("</text>");
    }
    let mut svg = String::with_capacity(graphics_svg.len() + body.len() + 8);
    svg.push_str(&graphics_svg[..insert]);
    if self_closing {
        svg.push('>');
    }
    svg.push_str(&body);
    if self_closing {
        svg.push_str("</svg>");
    }
    svg.push_str(&graphics_svg[skip..]);
    if svg.len() > SVG_BYTES {
        return Err("合成SVG超过16MiB预算".into());
    }
    roxmltree::Document::parse(&svg).map_err(|_| "合成文字SVG非良构")?;
    check()?;
    let names: Vec<_> = matches.iter().map(|m| (m.ps.clone(), m.id)).collect();
    let mut options = usvg::Options::default();
    options.fontdb = Arc::new(frozen);
    options.font_resolver = usvg::FontResolver {
        select_font: Box::new(move |font, _| {
            font.families().iter().find_map(|family| match family {
                usvg::FontFamily::Named(name) => {
                    names.iter().find(|(ps, _)| ps == name).map(|(_, id)| *id)
                }
                _ => None,
            })
        }),
        select_fallback: Box::new(|_, _, _| None),
    };
    options.image_href_resolver = usvg::ImageHrefResolver {
        resolve_data: Box::new(|_, _, _| None),
        resolve_string: Box::new(|_, _| None),
    };
    let tree = usvg::Tree::from_str(&svg, &options).map_err(|_| "真实字体SVG渲染解析失败")?;
    check()?;
    if tree.size().width() != width as f32 || tree.size().height() != height as f32 {
        return Err("合成SVG渲染尺寸变化".into());
    }
    if check_text_canvas(tree.root(), width, height, check)? != plan.items.len() {
        return Err("部分正文没有生成可渲染字形，不能以空文字完成恢复".into());
    }
    check()?;
    // 独立转曲导出副本：复用同一树中的真实字形轮廓，不修改live SVG或工程正文。
    let outline_svg = tree.to_string(&usvg::WriteOptions {
        preserve_text: false,
        ..Default::default()
    });
    check()?;
    if outline_svg.len() > SVG_BYTES {
        return Err("文字转曲副本超过16MiB预算".into());
    }
    let outline_doc = roxmltree::Document::parse_with_options(
        &outline_svg,
        roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: 120_000,
        },
    )
    .map_err(|_| "文字转曲SVG无效或超过节点预算")?;
    let mut paths = 0usize;
    for (i, node) in outline_doc.descendants().enumerate() {
        if i % 128 == 0 {
            check()?;
        }
        if !node.is_element() {
            continue;
        }
        if matches!(
            node.tag_name().name(),
            "text" | "tspan" | "image" | "script" | "style" | "foreignObject"
        ) {
            return Err("文字转曲副本仍含文字/位图或不安全元素，不能冒充轮廓".into());
        }
        if node.has_tag_name((SVG_NS, "path")) {
            paths += 1;
        }
    }
    if paths == 0 {
        return Err("文字转曲副本没有真实字形路径".into());
    }
    let mut pixmap = resvg::tiny_skia::Pixmap::new(width, height).ok_or("文字预览超过分配预算")?;
    check()?;
    resvg::render(
        &tree,
        resvg::tiny_skia::Transform::identity(),
        &mut pixmap.as_mut(),
    );
    check()?;
    let preview_png = pixmap.encode_png().map_err(|_| "文字预览PNG编码失败")?;
    check()?;
    if preview_png.len() > SOURCE_BYTES {
        return Err("文字预览PNG超过96MiB预算".into());
    }
    Ok(ComposedText {
        svg,
        outline_svg,
        preview_png,
        fonts: proofs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};
    use sha2::{Digest, Sha256};
    use std::{cell::Cell, io::Cursor, sync::OnceLock};
    fn png(img: RgbaImage) -> Vec<u8> {
        let mut c = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(img)
            .write_to(&mut c, ImageFormat::Png)
            .unwrap();
        c.into_inner()
    }
    fn no_cancel() -> Result<(), String> {
        Ok(())
    }
    fn fixture() -> (Vec<u8>, VectorTextPlan) {
        let mut src = RgbaImage::from_pixel(128, 80, Rgba([250, 249, 248, 255]));
        let mut mask = RgbaImage::from_pixel(128, 80, Rgba([0, 0, 0, 255]));
        for y in 12..32 {
            for x in 12..28 {
                if x < 15 || x >= 25 || (20..23).contains(&y) {
                    src.put_pixel(x, y, Rgba([9, 8, 7, 255]));
                    mask.put_pixel(x, y, Rgba([255, 255, 255, 255]));
                }
            }
        }
        let source = png(src);
        let t = VectorPosterText {
            id: "text-1".into(),
            raw_text: "MOMO 中文".into(),
            confirmed_text: "MOMO 中文".into(),
            confirmed: true,
            font_confirmed: true,
            mode: "editable".into(),
            source_box: [8., 8., 40., 32.],
            source_polygon: vec![[8., 8.], [48., 8.], [48., 40.], [8., 40.]],
            font_post_script_name: "MOMO-QA-Only".into(),
            font_family: Some("不可信前端族名".into()),
            font_weight: Some(999),
            font_style: Some("normal".into()),
            font_size_px: 18.,
            line_height_px: 22.,
            letter_spacing_px: 0.,
            baseline_px: 20.,
            rotation_deg: 0.,
            transform: [1., 0., 0., 1., 8., 8.],
            color: "#112233".into(),
            align: "left".into(),
        };
        (
            source.clone(),
            VectorTextPlan {
                schema_version: 1,
                source_hash: format!("{:x}", Sha256::digest(&source)),
                items: vec![VectorTextItem {
                    text: t,
                    mask_png: png(mask),
                    mask_confirmed: true,
                    background: "#faf9f8ff".into(),
                    background_confirmed: true,
                    font_license_confirmed: true,
                    font_hash: None,
                }],
            },
        )
    }
    fn with_font(mut p: VectorTextPlan) -> VectorTextPlan {
        static PS: OnceLock<String> = OnceLock::new();
        let ps = PS.get_or_init(|| {
            let mut db = resvg::usvg::fontdb::Database::new();
            db.load_system_fonts();
            let id = db
                .faces()
                .find(|f| {
                    f.post_script_name
                        .as_bytes()
                        .first()
                        .is_some_and(u8::is_ascii_alphabetic)
                        && f.post_script_name.len() > 3
                        && f.post_script_name
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"-_.+".contains(&b))
                        && db
                            .with_face_data(f.id, |data, index| {
                                ttf_parser::Face::parse(data, index)
                                    .map(|face| {
                                        "MOMO中文<>&\"'"
                                            .chars()
                                            .all(|c| face.glyph_index(c).is_some())
                                    })
                                    .unwrap_or(false)
                            })
                            .unwrap_or(false)
                })
                .expect("本机必须有覆盖实际测试正文的已安装字体")
                .post_script_name
                .clone();
            println!("实际测试 PostScript 字体：{id}");
            id
        });
        p.items[0].text.font_post_script_name = ps.clone();
        p
    }
    fn svg() -> &'static str {
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"><path fill="#abcdef" d="M120 70h4v4h-4z"/></svg>"##
    }
    fn err_prepare(src: &[u8], p: &VectorTextPlan, protected: &[[f64; 4]], needle: &str) {
        let e = prepare_background(src, p, protected, &no_cancel).unwrap_err();
        assert!(e.contains(needle), "应包含{needle}，实际：{e}");
    }
    fn err_compose(s: &str, p: &VectorTextPlan, needle: &str) {
        let e = compose_svg(s, 128, 80, p, &no_cancel).unwrap_err();
        assert!(e.contains(needle), "应包含{needle}，实际：{e}");
    }
    fn remask(p: &mut VectorTextPlan, f: impl FnOnce(&mut RgbaImage)) {
        let mut m = image::load_from_memory(&p.items[0].mask_png)
            .unwrap()
            .to_rgba8();
        f(&mut m);
        p.items[0].mask_png = png(m);
    }
    #[test]
    fn clears_only_manual_glyph_and_preserves_same_color_protected_icon() {
        let (s, mut p) = fixture();
        let mut original = image::load_from_memory(&s).unwrap().to_rgba8();
        for y in 16..24 {
            for x in 36..42 {
                original.put_pixel(x, y, Rgba([9, 8, 7, 255]));
            }
        }
        let source = png(original.clone());
        p.source_hash = format!("{:x}", Sha256::digest(&source));
        let out = prepare_background(&source, &p, &[[34., 14., 10., 12.]], &no_cancel).unwrap();
        let actual = image::load_from_memory(&out.png).unwrap().to_rgba8();
        assert_eq!((out.width, out.height), (128, 80));
        assert_eq!(out.cleared.len(), 128 * 80);
        for (i, (a, b)) in original.pixels().zip(actual.pixels()).enumerate() {
            assert_eq!(
                *b,
                if out.cleared[i] {
                    Rgba([250, 249, 248, 255])
                } else {
                    *a
                },
                "非mask像素必须逐字节保持 {i}"
            );
        }
        assert!(out.cleared.iter().any(|v| *v));
        assert_eq!(actual.get_pixel(37, 17), original.get_pixel(37, 17));
    }
    #[test]
    fn unchanged_background_inside_glyph_mask_remains_under_alpha_protection() {
        let (s, mut p) = fixture();
        remask(&mut p, |mask| {
            for y in 26..29 {
                for x in 31..34 {
                    mask.put_pixel(x, y, Rgba([255, 255, 255, 255]));
                }
            }
        });
        let out = prepare_background(&s, &p, &[], &no_cancel).unwrap();
        for y in 26..29 {
            for x in 31..34 {
                assert!(!out.cleared[y * 128 + x], "未改变背景不能从alpha门排除");
            }
        }
        assert!(out.cleared[12 * 128 + 12]);
    }
    #[test]
    fn source_hash_must_match_actual_encoded_bytes() {
        let (s, mut p) = fixture();
        p.source_hash = "0".repeat(64);
        err_prepare(&s, &p, &[], "指纹");
    }
    #[test]
    fn curved_or_uncertain_context_is_refused() {
        let (s, mut p) = fixture();
        let mut src = image::load_from_memory(&s).unwrap().to_rgba8();
        src.put_pixel(33, 18, Rgba([1, 2, 3, 255]));
        let s = png(src);
        p.source_hash = format!("{:x}", Sha256::digest(&s));
        err_prepare(&s, &p, &[], "背景不确定");
    }
    #[test]
    fn full_ocr_rectangle_is_refused() {
        let (s, mut p) = fixture();
        remask(&mut p, |m| {
            for y in 8..40 {
                for x in 8..48 {
                    m.put_pixel(x, y, Rgba([255, 255, 255, 255]));
                }
            }
        });
        err_prepare(&s, &p, &[], "90%");
    }
    #[test]
    fn empty_outside_nonbinary_and_translucent_masks_are_refused() {
        let (s, p) = fixture();
        for (kind, needle) in [(0, "为空"), (1, "超出"), (2, "二值"), (3, "二值")] {
            let mut p = p.clone();
            remask(&mut p, |m| match kind {
                0 => m.pixels_mut().for_each(|p| *p = Rgba([0, 0, 0, 255])),
                1 => m.put_pixel(2, 2, Rgba([255, 255, 255, 255])),
                2 => m.put_pixel(2, 2, Rgba([128, 128, 128, 255])),
                _ => m.put_pixel(2, 2, Rgba([0, 0, 0, 0])),
            });
            err_prepare(&s, &p, &[], needle);
        }
    }
    #[test]
    fn mask_size_and_png_type_are_strict() {
        let (s, mut p) = fixture();
        p.items[0].mask_png = png(RgbaImage::from_pixel(127, 80, Rgba([0, 0, 0, 255])));
        err_prepare(&s, &p, &[], "尺寸");
        p.items[0].mask_png = b"not a PNG".to_vec();
        err_prepare(&s, &p, &[], "PNG");
    }
    #[test]
    fn overlapping_masks_and_protection_conflict_are_refused() {
        let (s, mut p) = fixture();
        err_prepare(&s, &p, &[[12., 12., 1., 1.]], "保护");
        let mut second = p.items[0].clone();
        second.text.id = "text-2".into();
        p.items.push(second);
        err_prepare(&s, &p, &[], "重叠");
    }
    #[test]
    fn confirmations_and_mode_are_not_optional() {
        let (s, p) = fixture();
        for kind in 0..6 {
            let mut p = p.clone();
            match kind {
                0 => p.items[0].mask_confirmed = false,
                1 => p.items[0].background_confirmed = false,
                2 => p.items[0].font_license_confirmed = false,
                3 => p.items[0].text.confirmed = false,
                4 => p.items[0].text.font_confirmed = false,
                _ => p.items[0].text.mode = "raster-preserved".into(),
            };
            assert!(
                prepare_background(&s, &p, &[], &no_cancel)
                    .unwrap_err()
                    .contains("确认")
                    || prepare_background(&s, &p, &[], &no_cancel)
                        .unwrap_err()
                        .contains("校对")
                    || prepare_background(&s, &p, &[], &no_cancel)
                        .unwrap_err()
                        .contains("可编辑")
            );
        }
    }
    #[test]
    fn background_alpha_is_exact_and_never_guessed() {
        let (s, mut p) = fixture();
        p.items[0].background = "#faf9f880".into();
        err_prepare(&s, &p, &[], "背景不确定");
        p.items[0].background = "white".into();
        err_prepare(&s, &p, &[], "背景颜色");
    }
    #[test]
    fn encoded_budgets_precede_decoding() {
        let (s, mut p) = fixture();
        p.items[0].mask_png = vec![0; 4 * 1024 * 1024 + 1];
        err_prepare(&s, &p, &[], "预算");
        let mut p = fixture().1;
        p.items[0].text.confirmed_text = "中".repeat(4097);
        err_prepare(&s, &p, &[], "正文");
    }
    #[test]
    fn source_header_rejects_oversized_edge_before_pixels() {
        let (s, mut p) = fixture();
        let _ = s;
        let source = png(RgbaImage::from_pixel(8193, 1, Rgba([0, 0, 0, 255])));
        p.source_hash = format!("{:x}", Sha256::digest(&source));
        err_prepare(&source, &p, &[], "尺寸");
    }
    #[test]
    fn nonfinite_singular_and_perspective_layout_are_refused() {
        let (s, p) = fixture();
        for kind in 0..3 {
            let mut p = p.clone();
            match kind {
                0 => p.items[0].text.baseline_px = f64::NAN,
                1 => p.items[0].text.transform = [0.; 6],
                _ => p.items[0].text.source_polygon[2][0] += 3.,
            };
            assert!(prepare_background(&s, &p, &[], &no_cancel).is_err());
        }
    }
    #[test]
    fn cancellation_is_checked_during_rows_and_before_return() {
        let (s, p) = fixture();
        let count = Cell::new(0);
        prepare_background(&s, &p, &[], &|| {
            count.set(count.get() + 1);
            Ok(())
        })
        .unwrap();
        assert!(count.get() >= 80, "像素循环应检查取消");
        let stop = count.get();
        let count = Cell::new(0);
        let e = prepare_background(&s, &p, &[], &|| {
            count.set(count.get() + 1);
            if count.get() >= stop {
                Err("测试取消".into())
            } else {
                Ok(())
            }
        })
        .unwrap_err();
        assert_eq!(e, "测试取消");
    }
    #[test]
    fn dto_accepts_only_poster_extra_fields_not_plan_extensions() {
        let (_, p) = fixture();
        let mut v = serde_json::to_value(p).unwrap();
        v["items"][0]["text"]["confidence"] = serde_json::json!(0.9);
        v["items"][0]["text"]["oldPixelsCleared"] = serde_json::json!(true);
        assert!(serde_json::from_value::<VectorTextPlan>(v.clone()).is_ok());
        v["unsafe"] = serde_json::json!(true);
        assert!(serde_json::from_value::<VectorTextPlan>(v).is_err());
    }
    #[test]
    fn real_installed_font_live_text_and_preview_are_not_raster_substitutes() {
        let (_, p) = fixture();
        let p = with_font(p);
        let out = compose_svg(svg(), 128, 80, &p, &no_cancel).unwrap();
        let doc = roxmltree::Document::parse(&out.svg).unwrap();
        assert_eq!(
            doc.descendants().filter(|n| n.has_tag_name("text")).count(),
            1
        );
        assert!(!doc.descendants().any(|n| n.has_tag_name("image")));
        assert!(out.svg.contains("MOMO 中文"));
        assert!(!out.svg.contains("不可信前端族名"));
        assert_eq!(
            out.fonts[0].post_script_name,
            p.items[0].text.font_post_script_name
        );
        assert_eq!(out.fonts[0].sha256.len(), 64);
        let image = image::load_from_memory(&out.preview_png)
            .unwrap()
            .to_rgba8();
        assert_eq!(image.dimensions(), (128, 80));
        assert!(
            image
                .enumerate_pixels()
                .filter(|(x, y, p)| *x < 118 && *y < 60 && p.0[3] > 0)
                .count()
                > 80,
            "文字必须由真实字体实际渲染"
        );
        println!(
            "真实字体证明 {}",
            serde_json::to_string(&out.fonts).unwrap()
        );
    }
    #[test]
    fn missing_font_missing_glyph_and_changed_font_hash_are_refused() {
        let (_, p) = fixture();
        let mut p = with_font(p);
        let original = p.clone();
        p.items[0].text.font_post_script_name = "MOMO-NOT-INSTALLED-INVALID".into();
        err_compose(svg(), &p, "字体");
        p = original.clone();
        p.items[0].text.confirmed_text = "MOMO\u{10ffff}".into();
        err_compose(svg(), &p, "缺字");
        p = original;
        p.items[0].font_hash = Some("0".repeat(64));
        err_compose(svg(), &p, "指纹");
    }
    #[test]
    fn xml_body_injection_remains_literal_text() {
        let (_, p) = fixture();
        let mut p = with_font(p);
        p.items[0].text.confirmed_text = "<script>&\"'</text><image/>".into();
        // 恶意语法以普通正文显示；在画布内测试XML转义，避免被布局裁切门提前拒绝。
        p.items[0].text.font_size_px = 5.;
        p.items[0].text.baseline_px = 8.;
        p.items[0].text.line_height_px = 6.;
        let out = compose_svg(svg(), 128, 80, &p, &no_cancel).unwrap();
        let doc = roxmltree::Document::parse(&out.svg).unwrap();
        assert!(!doc
            .descendants()
            .any(|n| n.has_tag_name("script") || n.has_tag_name("image")));
        let text: String = doc
            .descendants()
            .filter(|n| n.is_text())
            .filter_map(|n| n.text())
            .collect();
        assert_eq!(text, p.items[0].text.confirmed_text);
    }
    #[test]
    fn graphics_dimensions_pi_dtd_external_images_and_existing_text_are_refused() {
        let (_, p) = fixture();
        let p = with_font(p);
        for s in [
            "<svg/>",
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="1 0 128 80"/>"#,
            r#"<?bad x?><svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"/>"#,
            r#"<!DOCTYPE svg [<!ENTITY x "abc">]><svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"/>"#,
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"><image href="file:///no"/></svg>"#,
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"><text>x</text></svg>"#,
        ] {
            let e = compose_svg(s, 128, 80, &p, &no_cancel).unwrap_err();
            assert!(e.contains("图形"), "非法图形必须由SVG检查拒绝，实际：{e}");
        }
    }
    #[test]
    fn multiline_baseline_and_rotation_remain_in_source_pixels() {
        let (_, p) = fixture();
        let mut p = with_font(p);
        let t = &mut p.items[0].text;
        t.confirmed_text = "MM\nOO".into();
        t.transform = [1., 0., 0., 1., 80., 8.];
        t.rotation_deg = 90.;
        let out = compose_svg(svg(), 128, 80, &p, &no_cancel).unwrap();
        let doc = roxmltree::Document::parse(&out.svg).unwrap();
        let lines: Vec<_> = doc
            .descendants()
            .filter(|n| n.has_tag_name("tspan"))
            .collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(
            lines[0].attribute("y").unwrap().parse::<f64>().unwrap(),
            20.
        );
        assert_eq!(
            lines[1].attribute("y").unwrap().parse::<f64>().unwrap(),
            42.
        );
        let m: Vec<f64> = doc
            .descendants()
            .find(|n| n.has_tag_name("text"))
            .unwrap()
            .attribute("transform")
            .unwrap()
            .trim_start_matches("matrix(")
            .trim_end_matches(')')
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        assert!((m[1] - 1.).abs() < 1e-12 && (m[2] + 1.).abs() < 1e-12);
        assert_eq!((m[4], m[5]), (80., 8.));
        let image = image::load_from_memory(&out.preview_png)
            .unwrap()
            .to_rgba8();
        assert!(image
            .enumerate_pixels()
            .any(|(x, y, p)| x < 80 && y < 60 && p.0[3] > 0));
    }
    #[test]
    fn compose_checks_late_cancel_after_real_rendering() {
        let (_, p) = fixture();
        let p = with_font(p);
        let count = Cell::new(0);
        compose_svg(svg(), 128, 80, &p, &|| {
            count.set(count.get() + 1);
            Ok(())
        })
        .unwrap();
        let stop = count.get();
        let count = Cell::new(0);
        let e = compose_svg(svg(), 128, 80, &p, &|| {
            count.set(count.get() + 1);
            if count.get() >= stop {
                Err("渲染后取消".into())
            } else {
                Ok(())
            }
        })
        .unwrap_err();
        assert_eq!(e, "渲染后取消");
    }
    #[test]
    fn viewbox_malformed_tokens_are_never_silently_dropped() {
        let (_, p) = fixture();
        err_compose(
            &svg().replace("0 0 128 80", "0 0 invalid 128 80"),
            &p,
            "viewBox",
        );
    }
    #[test]
    fn root_presentation_cannot_move_or_hide_appended_text() {
        let (_, p) = fixture();
        for attr in [
            "opacity=\"0\"",
            "transform=\"translate(20 20)\"",
            "fill-opacity=\"0\"",
            "font-family=\"other\"",
        ] {
            let s = svg().replacen("<svg ", &format!("<svg {attr} "), 1);
            err_compose(&s, &p, "根");
        }
    }
    #[test]
    fn transparent_unmasked_rgb_and_exact_background_alpha_are_preserved() {
        let (s, mut p) = fixture();
        let mut source = image::load_from_memory(&s).unwrap().to_rgba8();
        let mask = image::load_from_memory(&p.items[0].mask_png)
            .unwrap()
            .to_rgba8();
        for (x, y, pixel) in source.enumerate_pixels_mut() {
            if mask.get_pixel(x, y).0[0] == 0 {
                *pixel = Rgba([60, 90, 120, 80]);
            }
        }
        source.put_pixel(120, 70, Rgba([13, 19, 23, 0]));
        let s = png(source.clone());
        p.source_hash = format!("{:x}", Sha256::digest(&s));
        p.items[0].background = "#3c5a7850".into();
        let out = prepare_background(&s, &p, &[], &no_cancel).unwrap();
        let actual = image::load_from_memory(&out.png).unwrap().to_rgba8();
        for (i, (old, new)) in source.pixels().zip(actual.pixels()).enumerate() {
            assert_eq!(
                *new,
                if out.cleared[i] {
                    Rgba([60, 90, 120, 80])
                } else {
                    *old
                }
            );
        }
        assert_eq!(actual.get_pixel(120, 70).0, [13, 19, 23, 0]);
    }
    #[test]
    fn combined_masks_cannot_erase_ninety_percent_of_source() {
        let (s, mut p) = fixture();
        let mut items = Vec::new();
        for part in 0..2 {
            let mut i = p.items[0].clone();
            i.text.id = format!("part-{part}");
            i.text.source_box = [0., 0., 128., 80.];
            i.text.source_polygon = vec![[0., 0.], [128., 0.], [128., 80.], [0., 80.]];
            let mut mask = RgbaImage::from_pixel(128, 80, Rgba([0, 0, 0, 255]));
            for y in 0..80 {
                for x in part * 64..(part + 1) * 64 {
                    mask.put_pixel(x, y, Rgba([255, 255, 255, 255]));
                }
            }
            i.mask_png = png(mask);
            items.push(i);
        }
        p.items = items;
        err_prepare(&s, &p, &[], "90%");
    }
    #[test]
    fn fractional_protection_intersection_is_not_rounded_away() {
        let (s, p) = fixture();
        err_prepare(&s, &p, &[[14.99, 12.01, 0.005, 0.005]], "保护");
        prepare_background(&s, &p, &[[15., 12., 0.005, 0.005]], &no_cancel).unwrap();
    }
    #[test]
    fn cumulative_encoded_mask_budget_is_checked_before_any_decode() {
        let (s, mut p) = fixture();
        p.items[0].mask_png = vec![0; 4 * 1024 * 1024];
        p.items = (0..5)
            .map(|n| {
                let mut item = p.items[0].clone();
                item.text.id = format!("text-{n}");
                item
            })
            .collect();
        err_prepare(&s, &p, &[], "累计");
    }
    #[test]
    fn frozen_font_hash_replay_and_frontend_font_hints_cannot_change_rendering() {
        let (_, p) = fixture();
        let mut p = with_font(p);
        let first = compose_svg(svg(), 128, 80, &p, &no_cancel).unwrap();
        p.items[0].font_hash = Some(first.fonts[0].sha256.clone());
        p.items[0].text.font_family = Some("Fake front-end family".into());
        p.items[0].text.font_weight = Some(1);
        p.items[0].text.font_style = Some("italic".into());
        let second = compose_svg(svg(), 128, 80, &p, &no_cancel).unwrap();
        assert_eq!(first.svg, second.svg);
        assert_eq!(first.preview_png, second.preview_png);
    }
    #[test]
    fn empty_root_and_comment_literals_do_not_confuse_real_root_insertion() {
        let (_, p) = fixture();
        let p = with_font(p);
        for s in [
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"/>"#,
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"><!-- </svg> --><desc>&lt;/svg&gt;</desc></svg><!-- tail -->"#,
        ] {
            let out = compose_svg(s, 128, 80, &p, &no_cancel).unwrap();
            let doc = roxmltree::Document::parse(&out.svg).unwrap();
            assert_eq!(doc.root_element().tag_name().name(), "svg");
            assert_eq!(
                doc.descendants().filter(|n| n.has_tag_name("text")).count(),
                1
            );
        }
    }
    #[test]
    fn immediate_cancellation_does_not_decode_or_load_fonts() {
        let (s, p) = fixture();
        let stop = || Err("立即取消".into());
        assert_eq!(
            prepare_background(&s, &p, &[], &stop).unwrap_err(),
            "立即取消"
        );
        assert_eq!(
            compose_svg(svg(), 128, 80, &p, &stop).unwrap_err(),
            "立即取消"
        );
    }

    #[test]
    fn chinese_and_english_each_render_actual_nonempty_glyphs() {
        let (_, p) = fixture();
        let p = with_font(p);
        for text in ["中文", "MOMO"] {
            let mut p = p.clone();
            p.items[0].text.confirmed_text = text.into();
            let out=compose_svg(r#"<svg xmlns="http://www.w3.org/2000/svg" width="128" height="80" viewBox="0 0 128 80"/>"#,128,80,&p,&no_cancel).unwrap();
            let image = image::load_from_memory(&out.preview_png)
                .unwrap()
                .to_rgba8();
            assert!(
                image.pixels().filter(|p| p.0[3] > 0).count() > 40,
                "{text}必须独立真实渲染"
            );
        }
    }
    #[test]
    fn one_pixel_source_cannot_be_erased_as_text() {
        let (_, mut p) = fixture();
        let source = png(RgbaImage::from_pixel(1, 1, Rgba([9, 8, 7, 255])));
        p.source_hash = format!("{:x}", Sha256::digest(&source));
        let t = &mut p.items[0].text;
        t.source_box = [0., 0., 1., 1.];
        t.source_polygon = vec![[0., 0.], [1., 0.], [1., 1.], [0., 1.]];
        p.items[0].mask_png = png(RgbaImage::from_pixel(1, 1, Rgba([255, 255, 255, 255])));
        err_prepare(&source, &p, &[], "90%");
    }

    #[test]
    fn degenerate_source_polygon_is_not_a_valid_affine_layout() {
        let (s, mut p) = fixture();
        p.items[0].text.source_polygon = vec![[8., 8.]; 4];
        err_prepare(&s, &p, &[], "退化");
    }
    #[test]
    fn metadata_foreign_markup_is_refused_while_real_rdf_is_preserved() {
        let (_, p) = fixture();
        let p = with_font(p);
        let bad=svg().replace("<path",r#"<metadata><h:script xmlns:h="http://www.w3.org/1999/xhtml">bad</h:script></metadata><path"#);
        err_compose(&bad, &p, "命名空间");
        let good=svg().replace("<path",r#"<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:Description><dc:creator>Inkvec</dc:creator></rdf:Description></rdf:RDF></metadata><path"#);
        let out = compose_svg(&good, 128, 80, &p, &no_cancel).unwrap();
        assert!(out.svg.contains("rdf:RDF"));
    }

    #[test]
    fn new_text_cannot_be_silently_clipped_outside_source_canvas() {
        let (_, p) = fixture();
        let p = with_font(p);
        for (x, y) in [(120., 8.), (-20., 8.), (8., 75.), (800., 8.)] {
            let mut p = p.clone();
            p.items[0].text.transform[4] = x;
            p.items[0].text.transform[5] = y;
            err_compose(svg(), &p, "画布");
        }
    }

    #[test]
    fn high_bit_depth_png_source_is_refused_before_rgba8_narrowing() {
        let (_, mut p) = fixture();
        let mut source =
            image::ImageBuffer::from_pixel(128, 80, image::Rgba([65534u16, 65533, 65532, 65535]));
        let mask = image::load_from_memory(&p.items[0].mask_png)
            .unwrap()
            .to_rgba8();
        for (x, y, pixel) in source.enumerate_pixels_mut() {
            if mask.get_pixel(x, y).0[0] == 255 {
                *pixel = image::Rgba([1000, 2000, 3000, 65535]);
            }
        }
        let mut encoded = Cursor::new(Vec::new());
        DynamicImage::ImageRgba16(source)
            .write_to(&mut encoded, ImageFormat::Png)
            .unwrap();
        let source = encoded.into_inner();
        assert_eq!(
            image::load_from_memory(&source).unwrap().color(),
            image::ColorType::Rgba16
        );
        p.source_hash = format!("{:x}", Sha256::digest(&source));
        p.items[0].background = "#ffffff".into();
        err_prepare(&source, &p, &[], "8bit");
    }
    #[test]
    fn high_bit_depth_mask_cannot_pass_by_silent_threshold_or_narrowing() {
        let (s, mut p) = fixture();
        let mask = image::load_from_memory(&p.items[0].mask_png)
            .unwrap()
            .to_rgba8();
        let mut high = image::ImageBuffer::from_pixel(128, 80, image::Rgba([0u16, 0, 0, 65535]));
        for (x, y, pixel) in high.enumerate_pixels_mut() {
            if mask.get_pixel(x, y).0[0] == 255 {
                *pixel = image::Rgba([65535, 65535, 65535, 65535]);
            }
        }
        let mut encoded = Cursor::new(Vec::new());
        DynamicImage::ImageRgba16(high)
            .write_to(&mut encoded, ImageFormat::Png)
            .unwrap();
        p.items[0].mask_png = encoded.into_inner();
        err_prepare(&s, &p, &[], "8bit");
    }
    #[test]
    fn high_bit_depth_float_tiff_source_is_also_refused() {
        let (_, mut p) = fixture();
        let source = image::ImageBuffer::from_pixel(128, 80, image::Rgb([1.0f32, 1.0, 1.0]));
        let mut encoded = Cursor::new(Vec::new());
        DynamicImage::ImageRgb32F(source)
            .write_to(&mut encoded, ImageFormat::Tiff)
            .unwrap();
        let source = encoded.into_inner();
        assert_eq!(
            image::load_from_memory(&source).unwrap().color(),
            image::ColorType::Rgb32F
        );
        p.source_hash = format!("{:x}", Sha256::digest(&source));
        p.items[0].background = "#ffffff".into();
        err_prepare(&source, &p, &[], "8bit");
    }

    #[test]
    fn independent_outline_copy_preserves_live_text_and_real_render_pixels() {
        let (_, p) = fixture();
        let mut p = with_font(p);
        for rotated in [false, true] {
            if rotated {
                let t = &mut p.items[0].text;
                t.confirmed_text = "MM\nOO".into();
                t.transform = [1., 0., 0., 1., 40., 12.];
                t.rotation_deg = 18.;
            }
            let out = compose_svg(svg(), 128, 80, &p, &no_cancel).unwrap();
            assert!(out.svg.contains("<text"));
            let doc = roxmltree::Document::parse(&out.outline_svg)
                .expect("独立转曲副本必须为真实非空SVG");
            assert!(!doc.descendants().any(|n| n.has_tag_name("text")
                || n.has_tag_name("tspan")
                || n.has_tag_name("image")));
            assert!(
                doc.descendants().filter(|n| n.has_tag_name("path")).count() > 1,
                "原图路径之外必须有实际字形路径"
            );
            let tree =
                resvg::usvg::Tree::from_str(&out.outline_svg, &resvg::usvg::Options::default())
                    .unwrap();
            let mut pix = resvg::tiny_skia::Pixmap::new(128, 80).unwrap();
            resvg::render(
                &tree,
                resvg::tiny_skia::Transform::identity(),
                &mut pix.as_mut(),
            );
            let outlined = image::load_from_memory(&pix.encode_png().unwrap())
                .unwrap()
                .to_rgba8();
            let live = image::load_from_memory(&out.preview_png)
                .unwrap()
                .to_rgba8();
            assert_eq!(
                outlined.as_raw(),
                live.as_raw(),
                "转曲副本与live文字必须真实渲染逐像素相同"
            );
        }
    }
}
