//! 固定版本Inkvec分区→原测量边界→受约束文档。禁止生成式补画、降尺寸或强制对称。
use crate::document::{Document, Options, from_map};
use inkvec_trace::{ColorOptions, planar};
use sha2::{Digest, Sha256};
#[path = "low_alpha.rs"]
mod low_alpha;
// 边界优化只能生成候选；被严格接点门拒绝时保留已通过的亚像素测量。
pub(crate) fn finish_flat_boundary_candidate(
    raw: &planar::PlanarMap,
    pins: &[Vec<usize>],
    map: &mut planar::PlanarMap,
    previous: Option<planar::PlanarMap>,
) -> Result<(f64, Option<crate::flat_logo::PinRoundoff>), String> {
    let proposed_max = (raw.edges.len() == map.edges.len() && pins.len() == raw.edges.len())
        .then(|| {
            let mut maximum = 0f64;
            for (i, indices) in pins.iter().enumerate() {
                for &j in indices {
                    let a = map.edges[i].points.get(j)?;
                    let b = raw.edges[i].points.get(j)?;
                    let shift = (a.x - b.x).hypot(a.y - b.y);
                    if !shift.is_finite() {
                        return None;
                    }
                    maximum = maximum.max(shift);
                }
            }
            Some(maximum)
        })
        .flatten();
    // 仅对<=1e-12的出界pin另生成候选；所有非pin逐位保持原B，原B仍记为拒绝。
    let stabilized = proposed_max
        .filter(|m| *m > 1. && *m <= 1. + 1e-12)
        .and_then(|maximum| {
            let mut next = map.clone();
            let mut count = 0usize;
            let mut correction = 0f64;
            for (i, indices) in pins.iter().enumerate() {
                for &j in indices {
                    let base = *raw.edges.get(i)?.points.get(j)?;
                    let point = next.edges.get_mut(i)?.points.get_mut(j)?;
                    let before = *point;
                    let distance = (point.x - base.x).hypot(point.y - base.y);
                    if distance <= 1. {
                        continue;
                    }
                    point.x = base.x + (point.x - base.x) / distance;
                    point.y = base.y + (point.y - base.y) / distance;
                    for _ in 0..16 {
                        if (point.x - base.x).hypot(point.y - base.y) <= 1. {
                            break;
                        }
                        if (point.x - base.x).abs() >= (point.y - base.y).abs() {
                            point.x = if point.x > base.x {
                                point.x.next_down()
                            } else {
                                point.x.next_up()
                            };
                        } else {
                            point.y = if point.y > base.y {
                                point.y.next_down()
                            } else {
                                point.y.next_up()
                            };
                        }
                    }
                    if (point.x - base.x).hypot(point.y - base.y) > 1. {
                        return None;
                    }
                    correction = correction.max((point.x - before.x).hypot(point.y - before.y));
                    count += 1;
                }
            }
            if count == 0 || correction > 1e-10 {
                return None;
            }
            // 原门同时核对完整lineage，且重新计算真实accepted_max；没有epsilon门。
            let accepted = crate::flat_logo::restore_pins(raw, &mut next, pins).ok()?;
            Some((
                next,
                crate::flat_logo::PinRoundoff {
                    rejected_max: maximum,
                    accepted_max: accepted,
                    corrected_points: count,
                    max_correction: correction,
                },
            ))
        });
    match crate::flat_logo::restore_pins(raw, map, pins) {
        Ok(maximum) => Ok((maximum, None)),
        Err(reason) => {
            if let Some((next, record)) = stabilized {
                eprintln!(
                    "接点数值投影候选通过原门；rejected_max={}; accepted_max={}; corrected_points={}; max_correction={}",
                    record.rejected_max,
                    record.accepted_max,
                    record.corrected_points,
                    record.max_correction
                );
                *map = next;
                return Ok((record.accepted_max, Some(record)));
            }
            let mut accepted = previous.ok_or_else(|| reason.clone())?;
            // 整份丢弃可能已被restore部分写入的B；A也必须重新通过原门。
            let maximum = crate::flat_logo::restore_pins(raw, &mut accepted, pins)?;
            *map = accepted;
            eprintln!(
                "边界优化候选被拒绝，保留已验亚像素测量；proposed_max_pin_shift={proposed_max:?}; accepted_max_pin_shift={maximum}; 原因：{reason}"
            );
            Ok((maximum, None))
        }
    }
}
pub(crate) fn input_identity(bytes: &[u8]) -> Result<(String, usize, usize), String> {
    if bytes.len() > 96 * 1024 * 1024 {
        return Err("来源图像超过文件预算".into());
    }
    let reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let (w, h) = reader.into_dimensions().map_err(|e| e.to_string())?;
    if w == 0 || h == 0 || w > 16384 || h > 16384 || u64::from(w) * u64::from(h) > 64_000_000 {
        return Err("来源图像超过像素预算".into());
    }
    let (w, h) = inkvec_trace::upright_dimensions(bytes).map_err(|e| e.to_string())?;
    Ok((
        format!("{:x}", Sha256::digest(bytes)),
        w as usize,
        h as usize,
    ))
}
pub fn verify_source(doc: &Document, bytes: &[u8]) -> Result<(), String> {
    if doc
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 7 || p.band_source.is_some())
    {
        return crate::band_source::verify_source(doc, bytes);
    }
    if doc
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 6 || p.ridge_guided_source.is_some())
    {
        return crate::ridge_guided_source::verify_source(doc, bytes);
    }
    let (hash, width, height) = input_identity(bytes)?;
    if doc.coordinate_version != 1
        || doc.source_hash.as_deref() != Some(&hash)
        || doc.width != width
        || doc.height != height
    {
        return Err("局部文档的原图哈希、尺寸或坐标版本不一致，已拒绝".into());
    }
    if doc
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 5 || p.continuous_source.is_some())
    {
        return crate::continuous_source::verify_source(doc, bytes);
    }
    crate::corner_source::verify_source(doc, bytes)?;
    crate::continuity::verify_source(doc, bytes)?;
    Ok(())
}
fn palette_color(value: &str) -> Result<([f32; 3], f64), String> {
    if !value.starts_with('#')
        || !matches!(value.len(), 4 | 5 | 7 | 9)
        || !value[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("锁定色板仅接受3/4/6/8位HEX".into());
    }
    let digits = &value[1..];
    let expanded = if digits.len() < 5 {
        digits.chars().flat_map(|c| [c, c]).collect::<String>()
    } else {
        digits.to_string()
    };
    let channels: Vec<_> = expanded
        .as_bytes()
        .chunks_exact(2)
        .map(|p| u8::from_str_radix(std::str::from_utf8(p).unwrap(), 16).unwrap() as f32 / 255.)
        .collect();
    Ok((
        [channels[0], channels[1], channels[2]],
        f64::from(*channels.get(3).unwrap_or(&1.)),
    ))
}
fn output_fill(
    rgb: [f32; 3],
    opacity: f64,
    palette: &[([f32; 3], f64)],
    locked_palette: &[String],
) -> (String, f64) {
    if opacity < 0.001 || palette.is_empty() {
        (inkvec_trace::color::to_hex(rgb), opacity)
    } else {
        let selected = palette
            .iter()
            .enumerate()
            .min_by(|(a_index, a), (b_index, b)| {
                let score = |index: usize, (c, alpha): &([f32; 3], f64)| {
                    let effective_alpha = if matches!(locked_palette[index].len(), 5 | 9) {
                        *alpha
                    } else {
                        opacity
                    };
                    inkvec_trace::color::de00(rgb, *c) as f64
                        + (opacity - effective_alpha).abs() * 100.
                };
                score(*a_index, a).total_cmp(&score(*b_index, b))
            })
            .unwrap()
            .0;
        let a = if matches!(locked_palette[selected].len(), 5 | 9) {
            1.
        } else {
            opacity
        };
        (locked_palette[selected].clone(), a)
    }
}
pub fn trace(
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
) -> Result<Document, String> {
    trace_inner(bytes, options, locked_palette, None)
}
fn trace_inner(
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
    mut flat: Option<crate::flat_logo::FlatProfile>,
) -> Result<Document, String> {
    trace_inner_mode(bytes, options, locked_palette, flat, true)
}
fn trace_inner_mode(
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
    mut flat: Option<crate::flat_logo::FlatProfile>,
    optional_sources: bool,
) -> Result<Document, String> {
    if bytes.len() > 96 * 1024 * 1024 || locked_palette.len() > 256 {
        return Err("输入或色板超过预算".into());
    }
    #[cfg(test)]
    crate::independent_source4_tests::record_full_trace();
    let palette: Vec<_> = locked_palette
        .iter()
        .map(|c| palette_color(c))
        .collect::<Result<_, _>>()?;
    // 先仅读头部；像素限制必须在完整解码/浮点展开之前执行。
    let (source_hash, width, height) = input_identity(bytes)?;
    let image = inkvec_trace::decode_image(bytes).map_err(|e| e.to_string())?;
    let alpha: Vec<_> = image.data.chunks_exact(4).map(|p| p[3]).collect();
    if flat.is_some() && alpha.iter().any(|a| *a < 0.99999) {
        return Err(
            "平面Logo模式当前需要不透明原图；透明图请使用保留原图色阶，未合成底色或丢弃Alpha"
                .into(),
        );
    }
    let lossy = inkvec_trace::lossy_container(bytes).unwrap_or(true);
    // 保留官方抗锯齿混合像素归属处理；细节保护收紧拟合而不把边缘伪色拆成对象。
    // 不按面积删小区域；窄缝/眼角的真实保持另由黄金源图探针验收。
    let opts = ColorOptions {
        max_colors: flat
            .as_ref()
            .map_or(ColorOptions::default().max_colors, |p| p.colors),
        min_region: 0,
        gradients: false,
        native_alpha: true,
        simplify_faint: false,
        absorb_blends: true,
        lossy_intake: lossy,
        ..ColorOptions::default()
    };
    let traced = inkvec_trace::trace_color_full_with_alpha(&image, &opts, Some(&alpha));
    if traced.face_fade.iter().any(Option::is_some) {
        return Err("检测到透明渐变，本轮平色约束不支持；请保留原候选或选择基线".into());
    }
    if traced.map.n_labels > 20_000 || traced.map.edges.len() > 40_000 {
        return Err("原尺度分区过于复杂，未删除小结构来强行降档".into());
    }
    let mut low_alpha_plan = low_alpha::plan(&image, &traced, locked_palette, bytes)?;
    let mut fills: Vec<_> = traced
        .face_color
        .iter()
        .enumerate()
        .map(|(id, &color)| {
            let matte_rgb = traced.face_rgb[id];
            let alpha = traced.palette.alpha.get(color).copied().unwrap_or(1.);
            let opacity = f64::from(alpha);
            // 锁定上游native::Palette.rgb及face模型均在白底上；SVG fill需要straight RGB。
            // CLI alpha::unmatte是私有函数，这里仅复用其PorterDuff逆式，不改边界模型。
            // 透明面不除零；不透明(含已合成遮挡)面保持原色，不臆造底层设计对象。
            let rgb = if (0.001..1.).contains(&alpha) {
                matte_rgb.map(|value| ((value - (1. - alpha)) / alpha).clamp(0., 1.))
            } else {
                matte_rgb
            };
            output_fill(rgb, opacity, &palette, locked_palette)
        })
        .collect();
    // 由权威标签重建测量图，复用官方亚像素/交点/边界求解，省略强制对称步骤。
    // 不从最终SVG猜测共边，也不采纳未经原图约束的几何协调/生成式修复。
    let mut models: Vec<_> = traced.face_fill.iter().map(|f| f.model.clone()).collect();
    let mut face_alpha: Vec<_> = traced
        .face_color
        .iter()
        .map(|&c| traced.palette.alpha.get(c).copied().unwrap_or(1.))
        .collect();
    let mut map = planar::build(
        &traced.labels,
        image.width,
        image.height,
        traced.map.n_labels,
    );
    if let Some(profile) = flat.as_mut() {
        match crate::continuity::prepare(bytes, &image, &traced, options) {
            Ok(Some(prepared)) => {
                let mut representatives = vec![usize::MAX; prepared.assembly.new_face_to_ink.len()];
                for (old, &new) in prepared.assembly.old_face_to_new.iter().enumerate() {
                    if new != u16::MAX && representatives[usize::from(new)] == usize::MAX {
                        representatives[usize::from(new)] = old;
                    }
                }
                if representatives.iter().any(|i| *i == usize::MAX) {
                    return Err("连续性新面缺少原生产标签代表".into());
                }
                let mut group_counts = vec![0usize; representatives.len()];
                for &new in &prepared.assembly.old_face_to_new {
                    if new != u16::MAX {
                        group_counts[usize::from(new)] += 1;
                    }
                }
                fills = representatives
                    .iter()
                    .enumerate()
                    .map(|(new, i)| {
                        if group_counts[new] > 1 {
                            // 只对明确同ink union的组采用原palette色，避免首face微差偶然决定新大面。
                            let ink = usize::from(prepared.assembly.new_face_to_ink[new]);
                            output_fill(
                                traced.palette.rgb[ink],
                                f64::from(traced.palette.alpha.get(ink).copied().unwrap_or(1.)),
                                &palette,
                                locked_palette,
                            )
                        } else {
                            fills[*i].clone()
                        }
                    })
                    .collect();
                models = representatives.iter().map(|i| models[*i].clone()).collect();
                face_alpha = representatives.iter().map(|i| face_alpha[*i]).collect();
                map = prepared.assembly.raw_map;
                profile.version = 3;
                profile.continuity_authority = Some(prepared.authority);
            }
            Ok(None) => {}
            Err(reason) => eprintln!("局部连续性未建立可靠候选，保留原组图：{reason}"),
        }
    }
    if flat.is_some() {
        // 先执行原文档同一预算，再clone和建立逐点接触索引，避免必拒输入先膨胀内存。
        let mut count = 0usize;
        for edge in &map.edges {
            let extra = usize::from(
                edge.closed
                    && edge
                        .points
                        .first()
                        .zip(edge.points.last())
                        .is_some_and(|(a, b)| a.x != b.x || a.y != b.y),
            );
            let n = edge
                .points
                .len()
                .checked_add(extra)
                .ok_or("平面测量点计数溢出")?;
            count = count.checked_add(n).ok_or("平面测量点计数溢出")?;
            if n > 100_000 || count > 1_000_000 {
                return Err("平面测量点超过已有单边100k/全图1m预算，未建立额外索引".into());
            }
        }
    }
    let raw_flat = flat.as_ref().map(|_| map.clone());
    let mut flat_pins = raw_flat.as_ref().map(crate::flat_logo::pins);
    if let (Some(pins), Some(a)) = (
        &mut flat_pins,
        flat.as_ref().and_then(|p| p.continuity_authority.as_ref()),
    ) {
        for t in &a.anchors {
            pins.get_mut(t.edge)
                .ok_or("连续性目标边越界")?
                .push(t.point_index);
        }
        for indices in pins {
            indices.sort_unstable();
            indices.dedup();
        }
    }
    let low_alpha_raw = if let Some(plan) = low_alpha_plan.as_mut() {
        Some(low_alpha::snapshot(plan, &map)?)
    } else {
        None
    };
    if flat
        .as_ref()
        .is_some_and(|p| p.continuity_authority.is_some())
    {
        let raw = raw_flat.as_ref().ok_or("受保护测量缺少assembled raw")?;
        let profile = flat.as_mut().unwrap();
        let authority = profile.continuity_authority.as_ref().unwrap();
        let marker = crate::guarded_source::SourceMeasurement::new(&options.protected_regions);
        let measured =
            crate::guarded_source::native_anchors(raw, &authority.anchors).and_then(|anchors| {
                crate::guarded_source::replay(
                    raw,
                    &image,
                    &traced,
                    &authority.old_face_to_new,
                    &authority.new_face_to_ink,
                    &anchors,
                    lossy,
                    &marker,
                )
            });
        match measured {
            Ok(value) => {
                map = value.map;
                profile.version = 4;
                profile.pinned_samples = value.pinned_samples;
                profile.max_pin_shift = value.max_pin_shift;
                profile.pin_roundoff = value.pin_roundoff;
                profile.source_measurement = Some(marker);
                eprintln!("固定PNG测量recipe已重放；是否应用位移见计数，仍须检查实际轮廓");
            }
            Err(reason) => {
                map = raw.clone();
                profile.pinned_samples = flat_pins
                    .as_ref()
                    .map_or(0, |p| p.iter().map(Vec::len).sum());
                profile.max_pin_shift = 0.;
                profile.pin_roundoff = None;
                eprintln!("受保护PNG测量未认证，保留原raw来源：{reason}");
            }
        }
    } else {
        let rgb = image.composited([1., 1., 1.]);
        let alpha_pair = Some((alpha.as_slice(), face_alpha.as_slice()));
        planar::refine_subpixel_alpha(
            &mut map,
            &rgb,
            &models,
            traced.sigma_noise,
            false,
            alpha_pair,
        );
        if let (Some(raw), Some(pins), Some(profile)) = (&raw_flat, &flat_pins, flat.as_mut()) {
            profile.pinned_samples = pins.iter().map(Vec::len).sum();
            profile.max_pin_shift = crate::flat_logo::restore_pins(raw, &mut map, pins)?;
            // junction步骤会裁掉测量下标；平面路线保留原接触和索引，随后严格全图复核。
        } else {
            planar::refine_junctions(&mut map);
        }
        let before_flat_optimisation = (raw_flat.is_some() && !lossy).then(|| map.clone());
        if !lossy {
            inkvec_trace::boundary_opt::optimise_alpha(&mut map, &rgb, &models, None, alpha_pair);
        }
        if let (Some(raw), Some(pins), Some(profile)) = (&raw_flat, &flat_pins, flat.as_mut()) {
            let (maximum, roundoff) =
                finish_flat_boundary_candidate(raw, pins, &mut map, before_flat_optimisation)?;
            profile.max_pin_shift = profile.max_pin_shift.max(maximum);
            if roundoff.is_some() {
                profile.version = profile.version.max(2);
                profile.pin_roundoff = roundoff;
            }
            // 新来源目前只认证assembled raw；仍运行原测量候选，但不自填hash为位移授予谱系。
            if profile.continuity_authority.is_some() {
                map = raw.clone();
            }
        }
    }
    let result = if let Some(profile) = flat {
        crate::document::from_flat_map_mode(
            &map,
            raw_flat.as_ref().ok_or("平面原格来源缺失")?,
            &fills,
            options,
            profile,
            optional_sources,
        )
    } else {
        from_map(&map, &fills, options)
    };
    let mut document = match result {
        Ok(document) => document,
        Err(error) if raw_flat.is_some() => {
            return Err(format!("平面候选未通过严格复核：{error}；未退回整图像素格"));
        }
        // 极低Alpha补全仍依赖原map的边ID；本轮不把拆边文档交给该协议。
        Err(error) if low_alpha_plan.is_some() => return Err(error),
        Err(refined_error) => {
            // 从相同原尺度标签重新构造，既不删小区域也不移动格点。
            // 接点只拆成显式端点，仍须通过全部误差/共边/孔洞/交叉复核。
            let raw = planar::build(
                &traced.labels,
                image.width,
                image.height,
                traced.map.n_labels,
            );
            let mut document =
                crate::document::from_pixel_map(&raw, &fills, options).map_err(|error| {
                    format!("细化候选未通过：{refined_error}；原像素边界也未通过：{error}")
                })?;
            document.source_boundary_fallback = Some("pixel-label-grid-v1".into());
            document
        }
    };
    if let Some(plan) = low_alpha_plan {
        document = low_alpha::apply(
            plan,
            low_alpha_raw.as_ref().ok_or("极低Alpha原格快照缺失")?,
            &map,
            &document,
            &fills,
            options,
            |rgb, opacity| output_fill(rgb, opacity, &palette, locked_palette),
        )?;
    }
    document.source_hash = Some(source_hash);
    if document.width != width || document.height != height {
        return Err("解码方向/尺寸与原图身份不一致".into());
    }
    if optional_sources {
        finish_optional_sources(&mut document, bytes, options, locked_palette);
    }
    Ok(document)
}
// 已完成共享源/严格Fit的父稿，可补完原可选来源步骤；不重新执行完整分区描摹。
fn finish_optional_sources(
    document: &mut Document,
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
) {
    if document.flat_profile.is_some() && locked_palette.is_empty() {
        match document.flat_profile.as_ref().unwrap().version {
            3 | 4 => crate::corner_coverage::recover(document, bytes, options),
            // 旧1/2维持原v1入口；同一Doc绝不先global再local。
            1 | 2 => {
                let mut pairs = std::collections::BTreeMap::<([u8; 3], [u8; 3]), usize>::new();
                let ink = |face: usize| -> Option<[u8; 3]> {
                    let fill = &document.faces.get(face)?.fill;
                    if fill.len() != 7 {
                        return None;
                    }
                    Some(std::array::from_fn(|i| {
                        u8::from_str_radix(&fill[1 + 2 * i..3 + 2 * i], 16).unwrap()
                    }))
                };
                for edge in &document.edges {
                    if let (Some(a), Some(b)) = (edge.left.and_then(ink), edge.right.and_then(ink))
                    {
                        if a != b {
                            *pairs.entry((a.min(b), a.max(b))).or_default() +=
                                edge.source_points.len();
                        }
                    }
                }
                let mut pairs = pairs.into_iter().collect::<Vec<_>>();
                pairs.sort_by_key(|(_, count)| std::cmp::Reverse(*count));
                let pairs = pairs
                    .into_iter()
                    .take(2)
                    .flat_map(|((a, b), _)| [[a, b], [b, a]])
                    .collect::<Vec<_>>();
                crate::corner_source::apply(document, bytes, options, &pairs);
            }
            _ => {}
        }
    }
}
/// 显式平面主体色入口；原色阶入口保留供对照。
pub fn trace_flat_logo(
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
    colors: usize,
) -> Result<Document, String> {
    let mut doc = trace_inner(
        bytes,
        options,
        locked_palette,
        Some(crate::flat_logo::FlatProfile::new(colors)?),
    )?;
    crate::guarded_smoothing::optimize(&mut doc, options);
    Ok(doc)
}
/// 独立source5能力；旧接口不变，拒绝时仅走一次旧来源并返回明确诊断。
pub fn trace_continuous_logo(
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
    colors: usize,
) -> Result<(Document, Option<String>), String> {
    let candidate = if colors != 2 || !locked_palette.is_empty() {
        Err("连续材质来源仅支持未锁色的两主材质".into())
    } else {
        crate::continuous_source::create(bytes, options)
    };
    match candidate {
        Ok(mut doc) => {
            crate::continuous_source::verify_source(&doc, bytes)?;
            crate::guarded_smoothing::optimize(&mut doc, options);
            crate::document::validate(&doc)?;
            crate::continuous_source::verify_source(&doc, bytes)?;
            Ok((doc, None))
        }
        Err(reason) => {
            crate::optional_budget::check()?;
            eprintln!("连续材质来源5未采用，保留旧来源：{reason}");
            Ok((
                trace_flat_logo(bytes, options, locked_palette, colors)?,
                Some(reason),
            ))
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn numerical_pin_projection_preserves_every_non_pin_bit_and_strict_gate() {
        for offset in [0., 8192., 16382.] {
            let mut raw = planar::build(&[0, 1, 1, 0], 2, 2, 2);
            for e in &mut raw.edges {
                for p in &mut e.points {
                    p.x += offset;
                    p.y += offset;
                }
            }
            let pins = crate::flat_logo::pins(&raw);
            let mut candidate = raw.clone();
            for e in &mut candidate.edges {
                for p in &mut e.points {
                    p.x += 1.;
                    p.y += 0.0000011;
                }
            }
            let before = candidate.clone();
            let (maximum, record) =
                finish_flat_boundary_candidate(&raw, &pins, &mut candidate, Some(raw.clone()))
                    .unwrap();
            let record = record.expect("有界数值投影必须真实经过原严格门，而非采用A或全图收缩");
            assert!(
                maximum <= 1.
                    && record.rejected_max > 1.
                    && record.corrected_points > 0
                    && record.max_correction <= 1e-10
            );
            for (i, e) in candidate.edges.iter().enumerate() {
                for (j, p) in e.points.iter().enumerate() {
                    let expected = if pins[i].contains(&j) {
                        raw.edges[i].points[j]
                    } else {
                        before.edges[i].points[j]
                    };
                    assert_eq!(
                        (p.x.to_bits(), p.y.to_bits()),
                        (expected.x.to_bits(), expected.y.to_bits())
                    );
                }
            }
        }
    }
    #[test]
    fn invalid_boundary_opt_candidate_keeps_valid_subpixel_snapshot() {
        let raw = planar::build(&[0, 1, 1, 0], 2, 2, 2);
        let pins = crate::flat_logo::pins(&raw);
        let previous = raw.clone();
        let mut candidate = raw.clone();
        for edge in &mut candidate.edges {
            for p in &mut edge.points {
                p.x += 1.01;
            }
        }
        let accepted_shift =
            finish_flat_boundary_candidate(&raw, &pins, &mut candidate, Some(previous.clone()))
                .expect("优化候选不合格应保留已验亚像素测量，而非任务失败或采用超界候选");
        assert_eq!(accepted_shift.0, 0.);
        assert!(accepted_shift.1.is_none());
        for (a, b) in candidate.edges.iter().zip(previous.edges) {
            assert_eq!(a.start_node, b.start_node);
            assert_eq!(a.end_node, b.end_node);
            assert_eq!(
                a.points.iter().map(|p| (p.x, p.y)).collect::<Vec<_>>(),
                b.points.iter().map(|p| (p.x, p.y)).collect::<Vec<_>>(),
                "半恢复候选不能污染原测量快照"
            );
        }
    }
    #[test]
    fn invalid_boundary_candidate_cannot_fallback_to_unproven_lineage() {
        let raw = planar::build(&[0, 1, 1, 0], 2, 2, 2);
        let pins = crate::flat_logo::pins(&raw);
        let mut previous = raw.clone();
        previous.edges[0].start_node = previous.edges[0].start_node.wrapping_add(1);
        let mut candidate = raw.clone();
        for e in &mut candidate.edges {
            for p in &mut e.points {
                p.x += 1.01;
            }
        }
        assert!(
            finish_flat_boundary_candidate(&raw, &pins, &mut candidate, Some(previous)).is_err()
        );
    }
    #[test]
    fn flat_logo_uses_two_design_inks_instead_of_shading_objects() {
        // 自建合成源：红背景有缓慢明暗变化，金色曲线带抗锯齿过渡。
        let mut image = image::RgbaImage::new(96, 96);
        for y in 0..96 {
            for x in 0..96 {
                let d = (f64::from(x) - 47.3).hypot(f64::from(y) - 46.7);
                let a = (25.7 - d + 0.5).clamp(0., 1.);
                let red = [145. + f64::from(x) * 0.45, 12., 28.];
                let gold = [248., 204., 104.];
                image.put_pixel(
                    x,
                    y,
                    image::Rgba(
                        [0, 1, 2]
                            .map(|i| (red[i] * (1. - a) + gold[i] * a).round() as u8)
                            .into_iter()
                            .chain([255])
                            .collect::<Vec<_>>()
                            .try_into()
                            .unwrap(),
                    ),
                );
            }
        }
        let mut encoded = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut encoded, image::ImageFormat::Png)
            .unwrap();
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc = trace_flat_logo(&encoded.into_inner(), &options, &[], 2).unwrap();
        let inks: std::collections::HashSet<_> = doc
            .faces
            .iter()
            .filter(|f| f.opacity > 0.99)
            .map(|f| f.fill.clone())
            .collect();
        assert!(
            inks.len() <= 2,
            "明确两色Logo不应把明暗建为{}种设计填充",
            inks.len()
        );
        assert!(
            doc.source_boundary_fallback.is_none(),
            "平面模式不得偷偷退回整图像素格"
        );
        assert!(
            doc.edges
                .iter()
                .flat_map(|e| &e.fit.segments)
                .any(|s| matches!(s, crate::Segment::Cubic { .. })),
            "平面曲线必须产生可编辑Bezier"
        );
    }
    fn encoded() -> Vec<u8> {
        encoded_with_alpha(128)
    }
    fn encoded_with_alpha(alpha: u8) -> Vec<u8> {
        let mut image = image::RgbaImage::from_pixel(32, 24, image::Rgba([0, 0, 0, 0]));
        for y in 3..21 {
            for x in 3..14 {
                image.put_pixel(x, y, image::Rgba([255, 255, 255, 255]));
            }
        }
        for y in 8..18 {
            for x in 18..29 {
                image.put_pixel(x, y, image::Rgba([180, 35, 45, alpha]));
            }
        }
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut out, image::ImageFormat::Png)
            .unwrap();
        out.into_inner()
    }
    #[test]
    fn real_trace_keeps_original_size_white_and_half_alpha() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc = trace(&encoded(), &options, &[]).unwrap();
        assert_eq!((doc.width, doc.height), (32, 24));
        assert!(doc.faces.iter().any(|f| f.opacity < 0.01));
        assert!(
            doc.faces
                .iter()
                .any(|f| (f.opacity - 128. / 255.).abs() < 0.02)
        );
        assert!(
            doc.faces
                .iter()
                .any(|f| f.fill.eq_ignore_ascii_case("#ffffff") && f.opacity > 0.99)
        );
        assert!(crate::document::export_svg(&doc).unwrap().contains("face-"));
    }
    #[test]
    fn real_trace_keeps_straight_half_alpha_rgb_on_black_and_white() {
        let bytes = encoded();
        let source = image::load_from_memory(&bytes).unwrap().to_rgba8();
        let pixel = source.get_pixel(24, 12).0;
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc = trace(&bytes, &options, &[]).unwrap();
        let face = doc
            .faces
            .iter()
            .find(|face| (face.opacity - f64::from(pixel[3]) / 255.).abs() < 0.02)
            .expect("真实半透明面必须存在");
        let (rgb, _) = palette_color(&face.fill).unwrap();
        for channel in 0..3 {
            let actual = f64::from(rgb[channel]) * 255.;
            assert!(
                (actual - f64::from(pixel[channel])).abs() <= 2.,
                "straight通道{channel}错误：输出{actual}，原PNG{}",
                pixel[channel]
            );
            for ground in [0., 255.] {
                let rendered = actual * face.opacity + ground * (1. - face.opacity);
                let alpha = f64::from(pixel[3]) / 255.;
                let expected = f64::from(pixel[channel]) * alpha + ground * (1. - alpha);
                assert!(
                    (rendered - expected).abs() <= 2.,
                    "黑/白衬底{ground}通道{channel}错误：输出{rendered}，原PNG{expected}"
                );
            }
        }
        assert!(doc.faces.iter().any(|face| face.opacity == 0.));
        let svg = crate::document::export_svg(&doc).unwrap();
        assert!(svg.contains(&format!("fill=\"{}\"", face.fill)));
    }
    #[test]
    fn locked_palette_matches_straight_color_instead_of_white_matte() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let colors = vec!["#b4232d".into(), "#d99196".into(), "#ffffff".into()];
        let doc = trace(&encoded(), &options, &colors).unwrap();
        let translucent = doc
            .faces
            .iter()
            .find(|face| (face.opacity - 128. / 255.).abs() < 0.02)
            .unwrap();
        assert_eq!(
            translucent.fill, "#b4232d",
            "锁色必须选原straight红色，不能选over-white粉色"
        );
        assert!(
            doc.faces
                .iter()
                .any(|face| face.opacity > 0.99 && face.fill == "#ffffff")
        );
    }
    #[test]
    fn mixed_rgb_rgba_palette_scores_the_opacity_it_actually_outputs() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let bytes = encoded();
        let base = trace(&bytes, &options, &[]).unwrap();
        let face_id = base
            .faces
            .iter()
            .find(|face| (face.opacity - 128. / 255.).abs() < 0.02)
            .unwrap()
            .id;
        for (colors, expected, opacity) in [
            (
                vec!["#b4232d".into(), "#d9919680".into()],
                "#b4232d",
                128. / 255.,
            ),
            (vec!["#d99196".into(), "#b4232d80".into()], "#b4232d80", 1.),
        ] {
            let doc = trace(&bytes, &options, &colors).unwrap();
            let face = doc.faces.iter().find(|face| face.id == face_id).unwrap();
            assert_eq!(
                face.fill, expected,
                "真实半透明PNG不能因HEX6的隐含alpha评分选错颜色"
            );
            assert!(
                (face.opacity - opacity).abs() < 0.0001,
                "输出透明度语义不能因评分修复改变"
            );
            assert_eq!(base.faces.len(), doc.faces.len());
        }
    }
    #[test]
    fn real_trace_low_alpha_boundaries_are_finite_and_do_not_paint_clear_faces() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        for alpha in [0, 1, 2, 5, 255] {
            let bytes = encoded_with_alpha(alpha);
            let source = image::load_from_memory(&bytes).unwrap().to_rgba8();
            assert_eq!(source.get_pixel(24, 12)[3], alpha);
            let base = trace(&bytes, &options, &[]).unwrap();
            let locked = trace(&bytes, &options, &["#12345680".into()]);
            let locked = if matches!(alpha, 1 | 2 | 5) {
                assert!(locked.unwrap_err().contains("含Alpha锁色"));
                assert!(
                    base.faces
                        .iter()
                        .any(|f| f.opacity == f64::from(alpha as f32 / 255.))
                );
                None
            } else {
                Some(locked.unwrap())
            };
            eprintln!(
                "真实PNG alpha={alpha}: {:?}",
                base.faces
                    .iter()
                    .map(|face| (&face.fill, face.opacity))
                    .collect::<Vec<_>>()
            );
            assert!(
                base.faces.iter().any(|face| face.opacity == 0.),
                "透明原背景必须存在"
            );
            for face in &base.faces {
                let (rgb, _) = palette_color(&face.fill).unwrap();
                assert!(face.opacity.is_finite() && (0. ..=1.).contains(&face.opacity));
                assert!(rgb.iter().all(|c| c.is_finite() && (0. ..=1.).contains(c)));
                if face.opacity == 0. && locked.is_some() {
                    let clear = locked
                        .as_ref()
                        .unwrap()
                        .faces
                        .iter()
                        .find(|f| f.id == face.id)
                        .unwrap();
                    assert_eq!(clear.opacity, 0., "透明面不能被含alpha锁色重新涂出");
                    assert_eq!(clear.fill, face.fill);
                }
            }
            if matches!(alpha, 0 | 255) {
                assert!(
                    base.faces
                        .iter()
                        .all(|face| face.opacity == 0. || face.opacity == 1.),
                    "原生snap_alpha边界应为透明/不透明；不把极低alpha保色宣称为质量通过"
                );
            }
            assert!(!crate::document::export_svg(&base).unwrap().contains("NaN"));
        }
    }
    #[test]
    fn locked_palette_values_are_exact_and_no_faces_are_merged() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let bytes = encoded();
        let base = trace(&bytes, &options, &[]).unwrap();
        let colors = vec!["#ffffff".into(), "#b4232d".into()];
        let doc = trace(&bytes, &options, &colors).unwrap();
        assert_eq!(base.faces.len(), doc.faces.len());
        assert!(
            doc.faces
                .iter()
                .all(|f| f.opacity == 0. || colors.contains(&f.fill))
        );
    }
    #[test]
    fn invalid_image_or_palette_does_not_produce_a_document() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        assert!(trace(b"not an image", &options, &[]).is_err());
        assert!(trace(&encoded(), &options, &["url(https://invalid)".into()]).is_err());
    }
    #[test]
    fn antialias_pixels_do_not_become_a_forest_of_design_objects() {
        let mut image = image::RgbaImage::from_pixel(256, 256, image::Rgba([238, 231, 215, 255]));
        for y in 0..256 {
            for x in 0..256 {
                if (x as f64 - 128.).hypot(y as f64 - 128.) < 79. {
                    image.put_pixel(x, y, image::Rgba([174, 48, 60, 255]));
                }
            }
        }
        let image = image::imageops::resize(&image, 64, 64, image::imageops::FilterType::Lanczos3);
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut out, image::ImageFormat::Png)
            .unwrap();
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc = trace(&out.into_inner(), &options, &[]).unwrap();
        assert!(
            doc.faces.len() <= 4,
            "两色圆形应保持少量真实区域，而非把抗锯齿拆成{}个对象",
            doc.faces.len()
        );
    }
    #[test]
    fn golden_four_separate_flat_shapes_keep_a_small_region_graph() {
        // 本专项自行生成的四区域合成样本，非客户素材；源SVG/哈希在黄金清单。
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc = trace(
            include_bytes!("../tests/fixtures/primitives.png"),
            &options,
            &[],
        )
        .unwrap();
        assert!(
            doc.faces.len() <= 8,
            "四区域图被碎裂成{}个设计对象",
            doc.faces.len()
        );
    }
    #[test]
    fn local_document_is_bound_to_original_encoded_source_and_dimensions() {
        let bytes = encoded();
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let doc = trace(&bytes, &options, &[]).unwrap();
        assert!(verify_source(&doc, &bytes).is_ok());
        assert!(verify_source(&doc, b"not an image").is_err());
        let mut changed = bytes.clone();
        changed.push(0);
        assert!(verify_source(&doc, &changed).is_err());
        let mut wrong_size = doc.clone();
        wrong_size.width += 1;
        assert!(verify_source(&wrong_size, &bytes).is_err());
    }
}

pub fn trace_ridge_guided_logo(
    bytes: &[u8],
    options: &Options,
    locked_palette: &[String],
    colors: usize,
) -> Result<(Document, Option<String>), String> {
    let candidate = if colors != 2 || !locked_palette.is_empty() {
        Err(crate::ridge_guided_source::CreateError::Unsupported(
            "来源6仅未锁色显式flat2".into(),
        ))
    } else {
        crate::ridge_guided_source::create(bytes, options)
    };
    match candidate {
        Ok(mut doc) => {
            crate::ridge_guided_source::verify_source(&doc, bytes)?;
            crate::guarded_smoothing::optimize(&mut doc, options);
            crate::document::validate(&doc)?;
            crate::ridge_guided_source::verify_source(&doc, bytes)?;
            Ok((doc, None))
        }
        Err(crate::ridge_guided_source::CreateError::Fatal(s)) => Err(s),
        Err(crate::ridge_guided_source::CreateError::Unsupported(reason)) => {
            crate::optional_budget::check()?;
            eprintln!("来源6不支持，原路径单次候选：{reason}");
            Ok((
                trace_flat_logo(bytes, options, locked_palette, colors)?,
                Some(reason),
            ))
        }
    }
}

pub(crate) fn band_parent(
    bytes: &[u8],
    options: &Options,
    colors: usize,
) -> Result<Document, String> {
    trace_inner_mode(
        bytes,
        options,
        &[],
        Some(crate::flat_logo::FlatProfile::new(colors)?),
        false,
    )
}
pub fn trace_band_logo(bytes: &[u8], options: &Options, colors: usize) -> Result<Document, String> {
    match crate::band_source::create_with_parent(bytes, options, colors)? {
        crate::band_source::Attempt::Adopted(mut doc) => {
            crate::document::validate(&doc)?;
            crate::guarded_smoothing::optimize(&mut doc, options);
            crate::document::validate(&doc)?;
            let marker = doc
                .flat_profile
                .as_ref()
                .and_then(|p| p.band_source.as_ref())
                .ok_or("来源7末端缺marker")?;
            crate::band_source::validate_bound(&doc, marker)?;
            Ok(doc)
        }
        crate::band_source::Attempt::NoProposal(mut doc) => {
            // band_parent刻意跳过可选Fit优化和尖角；按旧flat顺序各补一次。
            crate::document::optimize_flat_fallbacks(&mut doc, options);
            finish_optional_sources(&mut doc, bytes, options, &[]);
            crate::guarded_smoothing::optimize(&mut doc, options);
            Ok(doc)
        }
    }
}
