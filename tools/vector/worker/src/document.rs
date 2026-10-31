//! 由Inkvec真实PlanarMap构造权威文档；共边只存一份，SVG由有向引用派生。
use crate::{Fit, Point, Region, Segment, constrained_fit};
use inkvec_trace::planar::PlanarMap;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fmt::Write;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub tolerance: f64,
    pub protect_details: bool,
    pub protected_regions: Vec<Region>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedEdge {
    pub id: usize,
    pub left: Option<usize>,
    pub right: Option<usize>,
    pub start_node: u32,
    pub end_node: u32,
    pub closed: bool,
    pub source_points: Vec<Point>,
    pub fit: Fit,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Reference {
    pub edge: usize,
    pub reverse: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Face {
    pub id: usize,
    pub fill: String,
    pub opacity: f64,
    pub rings: Vec<Vec<Reference>>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub schema_version: u8,
    #[serde(default)]
    pub source_hash: Option<String>,
    #[serde(default)]
    pub coordinate_version: u8,
    #[serde(default)]
    pub fallback_edges: Vec<usize>,
    /// 亚像素细化未通过严格门时，明确记录保留原始像素标签边界。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_boundary_fallback: Option<String>,
    /// 显式主体色分区及测量修正记录；缺省沿用原色阶文档协议。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flat_profile: Option<crate::flat_logo::FlatProfile>,
    pub width: usize,
    pub height: usize,
    pub generation: u32,
    pub edges: Vec<SharedEdge>,
    pub faces: Vec<Face>,
}
fn valid_options(options: &Options, width: usize, height: usize) -> Result<(), String> {
    if !options.tolerance.is_finite()
        || !(0.05..=2.).contains(&options.tolerance)
        || options.protected_regions.len() > 256
    {
        return Err("容差或保护区域数量不合法".into());
    }
    for r in &options.protected_regions {
        if [r.x, r.y, r.width, r.height].iter().any(|v| !v.is_finite())
            || r.x < 0.
            || r.y < 0.
            || r.width <= 0.
            || r.height <= 0.
            || r.x + r.width > width as f64
            || r.y + r.height > height as f64
        {
            return Err("保护区域必须在原图范围内且有正面积".into());
        }
    }
    Ok(())
}
fn valid_fill(fill: &str, opacity: f64) -> bool {
    fill.starts_with('#')
        && matches!(fill.len(), 4 | 5 | 7 | 9)
        && fill[1..].bytes().all(|b| b.is_ascii_hexdigit())
        && opacity.is_finite()
        && (0. ..=1.).contains(&opacity)
}
pub(crate) fn edge_fit(points: &[Point], options: &Options) -> Result<Fit, String> {
    let (tolerance, protected) = edge_constraints(points, options);
    constrained_fit(points, tolerance, &protected)
}
fn edge_constraints_with_hard(
    points: &[Point],
    options: &Options,
    hard: &[usize],
) -> (f64, Vec<usize>) {
    let (tolerance, mut protected) = edge_constraints(points, options);
    protected.extend_from_slice(hard);
    protected.sort_unstable();
    protected.dedup();
    (tolerance, protected)
}
pub(crate) fn edge_fit_with_hard(
    points: &[Point],
    options: &Options,
    hard: &[usize],
) -> Result<Fit, String> {
    if hard.is_empty() {
        return edge_fit(points, options);
    }
    let (tolerance, protected) = edge_constraints_with_hard(points, options, hard);
    constrained_fit(points, tolerance, &protected)
}
fn edge_constraints(points: &[Point], options: &Options) -> (f64, Vec<usize>) {
    let mut protected = Vec::new();
    let mut tolerance = options.tolerance;
    for (i, pair) in points.windows(2).enumerate() {
        if options
            .protected_regions
            .iter()
            .any(|r| segment_meets_region(pair[0], pair[1], r))
        {
            protected.extend([i, i + 1]);
            tolerance = tolerance.min(0.25);
        }
    }
    for (i, p) in points.iter().enumerate() {
        if options
            .protected_regions
            .iter()
            .any(|r| p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height)
        {
            protected.push(i);
            tolerance = tolerance.min(0.25);
        }
        if options.protect_details && i > 0 && i + 1 < points.len() {
            let a = points[i - 1];
            let b = points[i + 1];
            let v = (p.x - a.x, p.y - a.y);
            let w = (b.x - p.x, b.y - p.y);
            let norm = v.0.hypot(v.1) * w.0.hypot(w.1);
            if norm > 1e-10 && (v.0 * w.0 + v.1 * w.1) / norm < 0.35 {
                protected.push(i);
            }
        }
    }
    // constrained_fit本来也会排序去重；共用约束时先归一，避免重复区域索引扩大预算。
    protected.sort_unstable();
    protected.dedup();
    (tolerance, protected)
}
pub(crate) fn segment_meets_region(a: Point, b: Point, r: &Region) -> bool {
    let (mut lo, mut hi) = (0f64, 1f64);
    for (start, delta, min, max) in [
        (a.x, b.x - a.x, r.x, r.x + r.width),
        (a.y, b.y - a.y, r.y, r.y + r.height),
    ] {
        if delta == 0. {
            if start < min || start > max {
                return false;
            }
            continue;
        }
        let t1 = (min - start) / delta;
        let t2 = (max - start) / delta;
        lo = lo.max(t1.min(t2));
        hi = hi.min(t1.max(t2));
        if lo > hi {
            return false;
        }
    }
    true
}
pub fn from_map(
    map: &PlanarMap,
    fills: &[(String, f64)],
    options: &Options,
) -> Result<Document, String> {
    from_map_inner(map, fills, options, false, None)
}

/// raw 像素标签入口：仅在本入口、构造 faces 之后 validate 之前，
/// 调用 `pixel_contacts` 把已存在的格点共角接触拆成显式端点。
/// refined 路径与普通 from_map 行为不受影响。
pub(crate) fn from_pixel_map(
    map: &PlanarMap,
    fills: &[(String, f64)],
    options: &Options,
) -> Result<Document, String> {
    from_map_inner(map, fills, options, true, None)
}

pub(crate) fn from_flat_map(
    map: &PlanarMap,
    raw: &PlanarMap,
    fills: &[(String, f64)],
    options: &Options,
    profile: crate::flat_logo::FlatProfile,
) -> Result<Document, String> {
    from_flat_map_mode(map, raw, fills, options, profile, true)
}
pub(crate) fn from_flat_map_mode(
    map: &PlanarMap,
    raw: &PlanarMap,
    fills: &[(String, f64)],
    options: &Options,
    profile: crate::flat_logo::FlatProfile,
    optional: bool,
) -> Result<Document, String> {
    from_map_inner_mode(map, fills, options, false, Some((raw, profile)), optional)
}

fn from_map_inner(
    map: &PlanarMap,
    fills: &[(String, f64)],
    options: &Options,
    split_pixel_contacts: bool,
    flat: Option<(&PlanarMap, crate::flat_logo::FlatProfile)>,
) -> Result<Document, String> {
    from_map_inner_mode(map, fills, options, split_pixel_contacts, flat, true)
}
fn from_map_inner_mode(
    map: &PlanarMap,
    fills: &[(String, f64)],
    options: &Options,
    split_pixel_contacts: bool,
    flat: Option<(&PlanarMap, crate::flat_logo::FlatProfile)>,
    optional: bool,
) -> Result<Document, String> {
    if map.width == 0
        || map.height == 0
        || map.width > 16384
        || map.height > 16384
        || map.width.saturating_mul(map.height) > 64_000_000
        || map.n_labels != fills.len()
        || fills.len() > 20_000
        || map.edges.len() > 40_000
        || fills.iter().any(|(f, a)| !valid_fill(f, *a))
    {
        return Err("区域图、尺寸或填充不合法/超过预算".into());
    }
    valid_options(options, map.width, map.height)?;
    let mut edges = Vec::with_capacity(map.edges.len());
    let mut total_points = 0usize;
    for (id, edge) in map.edges.iter().enumerate() {
        let mut points: Vec<_> = edge
            .points
            .iter()
            .map(|p| Point {
                x: p.x + 0.5,
                y: p.y + 0.5,
            })
            .collect();
        if edge.closed && points.last() != points.first() {
            if let Some(first) = points.first().copied() {
                points.push(first);
            }
        }
        total_points = total_points.saturating_add(points.len());
        if total_points > 1_000_000 {
            return Err("区域图测量点超过预算".into());
        }
        let hard = crate::continuity::hard_indices(
            flat.as_ref().map(|(_, p)| p),
            id,
            &points,
            edge.closed,
        )?;
        let fit = edge_fit_with_hard(&points, options, &hard)?;
        edges.push(SharedEdge {
            id,
            left: (usize::from(edge.left) < map.n_labels).then_some(usize::from(edge.left)),
            right: (usize::from(edge.right) < map.n_labels).then_some(usize::from(edge.right)),
            start_node: edge.start_node,
            end_node: edge.end_node,
            closed: edge.closed,
            source_points: points,
            fit,
        });
    }
    let faces = inkvec_trace::planar::face_edge_order(map)
        .into_iter()
        .enumerate()
        .map(|(id, rings)| Face {
            id,
            fill: fills[id].0.clone(),
            opacity: fills[id].1,
            rings: rings
                .into_iter()
                .map(|r| {
                    r.into_iter()
                        .map(|(edge, reverse)| Reference { edge, reverse })
                        .collect()
                })
                .collect(),
        })
        .collect();
    let doc = Document {
        schema_version: 1,
        source_hash: None,
        coordinate_version: 1,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: flat.as_ref().map(|(_, profile)| profile.clone()),
        width: map.width,
        height: map.height,
        generation: 0,
        edges,
        faces,
    };
    let mut doc = doc;
    if split_pixel_contacts {
        crate::pixel_contacts::split_existing_contacts(&mut doc, options)?;
    }
    if let Some((raw, _)) = flat {
        crate::flat_logo::repair_source(&mut doc, raw, options)?;
        // 原接触拆边会重拟合；按新显式谱系恢复v3硬目标，旧稿无此步骤。
        if doc
            .flat_profile
            .as_ref()
            .is_some_and(|p| p.continuity_authority.is_some())
        {
            for edge in &mut doc.edges {
                let hard = crate::continuity::hard_indices(
                    doc.flat_profile.as_ref(),
                    edge.id,
                    &edge.source_points,
                    edge.closed,
                )?;
                if !hard.is_empty() {
                    edge.fit = edge_fit_with_hard(&edge.source_points, options, &hard)?;
                }
            }
        }
        crate::continuity::seal_final_source(&mut doc);
        return finish_flat_fits_mode(doc, options, optional);
    }
    if validate(&doc).is_err() {
        // 候选出现新交叉/环退化时，保留权威测量折线；原分区本身有歧义则仍拒绝。
        for edge in &mut doc.edges {
            edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
            doc.fallback_edges.push(edge.id);
        }
        validate(&doc)?;
    }
    Ok(doc)
}

// 仅首次新测量source的初始Fit超过全局展开资源时允许构造安全基线。
// Budget不是局部几何见证；其它失败/旧来源/后续轮次保持原拒绝。
fn initial_measured_fit_budget(
    doc: &Document,
    round: usize,
    problem: &crate::topology::TopologyFailure,
) -> bool {
    round == 0
        && problem.layer == crate::topology::TopologyLayer::Budget
        && problem.message == "拓扑线段超过预算"
        && doc.flat_profile.as_ref().is_some_and(|p| {
            p.version == 4
                && p.source_measurement
                    .as_ref()
                    .is_some_and(|m| m.version == 2 && m.recipe == "native-alpha-bounded-edge-v2")
        })
}
fn measured_source_line_baseline(mut doc: Document) -> Result<Document, String> {
    crate::optional_budget::check()?;
    // 调用方拥有尚未输出的doc；只替换Fit，任一步失败整份拒绝，无局部提交。
    for edge in &mut doc.edges {
        crate::optional_budget::check()?;
        edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
    }
    validate(&doc)?;
    crate::optional_budget::check()?;
    Ok(doc)
}
fn finish_flat_fits(mut doc: Document, options: &Options) -> Result<Document, String> {
    finish_flat_fits_mode(doc, options, true)
}
fn finish_flat_fits_mode(
    mut doc: Document,
    options: &Options,
    optional: bool,
) -> Result<Document, String> {
    // 本函数拥有doc，下面只修改Fit/fallback_edges；source/refs/nodes保持原值。
    crate::topology::source_problem(&doc).map_err(|e| e.message)?;
    let mut batch = std::collections::BTreeMap::<usize, Vec<usize>>::new();
    for (edge, segment) in
        crate::topology::individual_cubic_conflicts(&doc).map_err(|e| e.message)?
    {
        batch.entry(edge).or_default().push(segment);
    }
    let mut batch_remaining = 16_000_000usize;
    for (&id, pieces) in &batch {
        let edge = doc.edges.get_mut(id).ok_or("批量回退非法边ID")?;
        let (changed, used) =
            crate::partial_fallback::preserve_batch_spans(edge, pieces, batch_remaining)?;
        batch_remaining = batch_remaining
            .checked_sub(used)
            .ok_or("批量回退访问溢出")?;
        if !changed {
            return Err("批量单曲线见证未产生真实回退".into());
        }
        doc.fallback_edges.push(id);
    }
    doc.fallback_edges.sort_unstable();
    doc.fallback_edges.dedup();
    // 只替换严格门实际指出的边，绝不因一个交点把全图退回像素格。
    // 每边依次最多一次局部回退、一次严格小误差测量简化，再保留完整测量折线。
    // 每轮最多64条同判据见证，source保持不变时复用其证明；最终validate重跑全部原门。
    // 以边数计算有限进展预算，总量仍封顶512，不以批量非空充当通过。
    let mut repair_stages = vec![0u8; doc.edges.len()];
    for id in batch.keys() {
        repair_stages[*id] = 1;
    }
    let rounds = doc.edges.len().saturating_mul(3).saturating_add(1).min(512);
    for round in 0..rounds {
        let result = crate::topology::fitted_conflicts_and_rings(&doc);
        match result {
            Ok(problems) if problems.is_empty() => {
                validate(&doc)?;
                if optional {
                    optimize_flat_fallbacks(&mut doc, options);
                }
                return Ok(doc);
            }
            Err(problem) if initial_measured_fit_budget(&doc, round, &problem) => {
                let mut baseline = measured_source_line_baseline(doc)?;
                eprintln!(
                    "初始曲线超过全局拓扑展开预算；完整同测量source Line基线已通过全部原门，source/接点/孔/面与profile原样，继续既有可选曲线流程；非视觉通过"
                );
                if optional {
                    optimize_flat_fallbacks(&mut baseline, options);
                }
                return Ok(baseline);
            }
            Err(problem) => return Err(problem.message),
            Ok(problems) => {
                let mut ids = std::collections::BTreeSet::new();
                let mut pieces = std::collections::BTreeMap::<usize, Vec<usize>>::new();
                for problem in &problems {
                    let edges = problem.edges.as_ref().ok_or(problem.message.clone())?;
                    ids.extend(edges.iter().copied());
                    if let Some(segments) = &problem.segments {
                        for &(edge, segment) in segments {
                            if !edges.contains(&edge) {
                                return Err("分段见证与边界见证不一致".into());
                            }
                            pieces.entry(edge).or_default().push(segment);
                        }
                    }
                }
                for list in pieces.values_mut() {
                    list.sort_unstable();
                    list.dedup();
                }
                let mut changed = false;
                for id in ids {
                    let edge = doc.edges.get_mut(id).ok_or("拟合复核返回非法边ID")?;
                    let did_change =
                        if let Some(indices) = pieces.get(&id).filter(|_| repair_stages[id] == 0) {
                            repair_stages[id] = 1;
                            let (changed, used) = crate::partial_fallback::preserve_batch_spans(
                                edge,
                                indices,
                                batch_remaining,
                            )?;
                            batch_remaining = batch_remaining
                                .checked_sub(used)
                                .ok_or("批量回退访问溢出")?;
                            changed
                        } else if repair_stages[id] < 2 {
                            repair_stages[id] = 2;
                            let hard = crate::continuity::hard_indices(
                                doc.flat_profile.as_ref(),
                                id,
                                &edge.source_points,
                                edge.closed,
                            )?;
                            let (tolerance, protected) =
                                edge_constraints_with_hard(&edge.source_points, options, &hard);
                            let next = crate::simplify_fallback::simplify_with_protected(
                                &edge.source_points,
                                tolerance,
                                &protected,
                            );
                            match next {
                                Ok(next) if next.segments != edge.fit.segments => {
                                    edge.fit = next;
                                    true
                                }
                                _ => {
                                    repair_stages[id] = 3;
                                    preserve_whole_edge(edge)?
                                }
                            }
                        } else {
                            repair_stages[id] = 3;
                            preserve_whole_edge(edge)?
                        };
                    if did_change {
                        doc.fallback_edges.push(id);
                        changed = true;
                    }
                }
                doc.fallback_edges.sort_unstable();
                doc.fallback_edges.dedup();
                if !changed {
                    return Err(problems[0].message.clone());
                }
            }
        }
    }
    return Err("平面候选局部拟合回退超过有限进展预算，已拒绝而非降为整图像素格".into());
}

fn preserve_whole_edge(edge: &mut SharedEdge) -> Result<bool, String> {
    let next = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
    let differs = next.segments != edge.fit.segments;
    if differs {
        edge.fit = next;
    }
    Ok(differs)
}

pub(crate) fn optimize_flat_fallbacks(doc: &mut Document, options: &Options) {
    if doc.flat_profile.is_none() {
        return;
    }
    // 此处调用方已通过完整validate。只快照Fit，预算耗尽时原子撤回所有可选改动。
    let baseline = doc
        .edges
        .iter()
        .map(|edge| edge.fit.clone())
        .collect::<Vec<_>>();
    let _scope = crate::optional_budget::Scope::new(std::time::Duration::from_secs(20));
    let result = optimize_flat_fallbacks_inner(doc, options);
    if result.is_err() || crate::optional_budget::exhausted() {
        for (edge, fit) in doc.edges.iter_mut().zip(baseline) {
            edge.fit = fit;
        }
        eprintln!(
            "可选优化已撤回，保留已通过复核的候选：{}",
            result.err().unwrap_or_else(|| "达到预算".into())
        );
    }
}

fn optimize_flat_fallbacks_inner(doc: &mut Document, options: &Options) -> Result<(), String> {
    if crate::optional_budget::exhausted() {
        return Ok(());
    }
    // 只调度可再减的Line候选；先照顾节点多的大边，避免小碎边按ID占满128名额。
    // 选择扫描另有2M上限，最多40k ID排序；原候选数/源访问/每边内核预算保持。
    if doc.edges.len() > 40_000 || doc.fallback_edges.len() > doc.edges.len() {
        return Ok(());
    }
    let mut ids = doc.fallback_edges.clone();
    ids.sort_unstable();
    ids.dedup();
    let mut candidates = Vec::new();
    let mut selection_visits = 0usize;
    for id in ids {
        if crate::optional_budget::exhausted() {
            return Ok(());
        }
        let Some(edge) = doc.edges.get(id) else {
            continue;
        };
        selection_visits =
            selection_visits.saturating_add(edge.fit.segments.len().saturating_add(1));
        if selection_visits > 2_000_000 {
            return Ok(());
        }
        // helper按数组顺序处理Line run；闭环也不跨Cubic合并首尾短run。
        // 至少3条连续Line才能形成其实际处理的4点span，孤立Line不能占名额。
        let mut line_run = 0usize;
        if edge.fit.segments.len() >= 4
            && edge.fit.segments.iter().any(|s| {
                line_run = if matches!(s, Segment::Line { .. }) {
                    line_run + 1
                } else {
                    0
                };
                line_run >= 3
            })
        {
            candidates.push(id);
        }
    }
    candidates.sort_unstable_by(|a, b| {
        doc.edges[*b]
            .fit
            .segments
            .len()
            .cmp(&doc.edges[*a].fit.segments.len())
            .then(a.cmp(b))
    });
    // 已合格Fit为不可丢失的基线。减点不能把成功任务变失败，也不修改任何源/拓扑记录。
    let mut originals = std::collections::BTreeMap::new();
    let mut stages = std::collections::BTreeMap::new();
    let mut source_visits = 0usize;
    for id in candidates.into_iter().take(128) {
        if crate::optional_budget::exhausted() {
            return Ok(());
        }
        if originals.contains_key(&id) {
            continue;
        }
        let Some(edge) = doc.edges.get_mut(id) else {
            continue;
        };
        source_visits = source_visits.saturating_add(edge.source_points.len());
        if source_visits > 1_000_000 {
            break;
        }
        let hard = crate::continuity::hard_indices(
            doc.flat_profile.as_ref(),
            id,
            &edge.source_points,
            edge.closed,
        )?;
        let (_, protected) = edge_constraints_with_hard(&edge.source_points, options, &hard);
        let before = edge.fit.clone();
        for stage in 0..6 {
            let reduced = reduced_line_candidate(edge, &before, &protected, stage);
            if crate::optional_budget::exhausted() {
                return Ok(());
            }
            #[cfg(test)]
            if let Err(e) = &reduced {
                eprintln!("REDUCE candidate edge={id} stage={stage} error={e}");
            }
            if let Ok(Some(next)) = reduced {
                originals.insert(id, before);
                #[cfg(test)]
                eprintln!(
                    "REDUCE edge={id} stage={stage} before={} after={}",
                    edge.fit.segments.len(),
                    next.segments.len()
                );
                stages.insert(id, stage);
                edge.fit = next;
                #[cfg(test)]
                crate::optional_budget_tests::candidate_committed();
                break;
            }
        }
    }
    if originals.is_empty() {
        return Ok(());
    }
    // 先批量认证；冲突边再试旧严格曲线、RDP后曲线、对应RDP，最后恢复已合格Fit。
    // 每个阶段仍执行原完整门，避免为了节点比例牺牲薄孔或共享接点。
    let rounds = originals.len().saturating_mul(6).saturating_add(1);
    for _ in 0..rounds {
        if crate::optional_budget::exhausted() {
            return Ok(());
        }
        match crate::topology::validate_with_curve_proof(doc) {
            Ok(()) if validate(doc).is_ok() => return Ok(()),
            Err(problem) if matches!(problem.layer, crate::topology::TopologyLayer::Fitted) => {
                #[cfg(test)]
                eprintln!(
                    "REDUCE rejected {} edges={:?} pieces={:?}",
                    problem.message, problem.edges, problem.segments
                );
                let mut changed = false;
                if let Some(ids) = problem.edges {
                    for id in ids {
                        let Some(before) = originals.get(&id) else {
                            continue;
                        };
                        let stage = stages.get_mut(&id).unwrap();
                        if *stage >= 6 {
                            continue;
                        }
                        let edge = &mut doc.edges[id];
                        let hard = crate::continuity::hard_indices(
                            doc.flat_profile.as_ref(),
                            id,
                            &edge.source_points,
                            edge.closed,
                        )?;
                        let (_, protected) =
                            edge_constraints_with_hard(&edge.source_points, options, &hard);
                        let mut next = None;
                        while *stage < 5 && next.is_none() {
                            *stage += 1;
                            next = reduced_line_candidate(edge, before, &protected, *stage)
                                .ok()
                                .flatten()
                                .filter(|v| v.segments != edge.fit.segments);
                            if crate::optional_budget::exhausted() {
                                return Ok(());
                            }
                        }
                        if let Some(next) = next {
                            edge.fit = next;
                        } else {
                            edge.fit = before.clone();
                            *stage = 6;
                        }
                        changed = true;
                    }
                }
                if !changed {
                    break;
                }
            }
            _ => break,
        }
    }
    // 任何无可信见证/全局预算/其它不确定性均撤回本次可选优化，保留已通过的原文档。
    for (id, fit) in originals {
        doc.edges[id].fit = fit;
    }
    Ok(())
}

fn reduced_line_candidate(
    edge: &SharedEdge,
    before: &Fit,
    protected: &[usize],
    stage: u8,
) -> Result<Option<Fit>, String> {
    match stage {
        0 => crate::smooth_fallback::reduce_curves_with_budget(
            &edge.source_points,
            before,
            protected,
        ),
        1 => crate::smooth_fallback::reduce_lines(&edge.source_points, before, protected, true),
        2 | 4 => crate::smooth_fallback::reduce_simplified_with_curves(
            &edge.source_points,
            before,
            protected,
            stage == 4,
        ),
        3 => {
            crate::smooth_fallback::reduce_lines_with_budget(&edge.source_points, before, protected)
        }
        5 => crate::smooth_fallback::reduce_lines(&edge.source_points, before, protected, false),
        _ => Ok(None),
    }
}

fn end(segment: &Segment) -> Point {
    match segment {
        Segment::Line { to } | Segment::Cubic { to, .. } => *to,
    }
}
pub(crate) fn oriented(edge: &SharedEdge, reverse: bool) -> (Point, Vec<Segment>) {
    if !reverse {
        return (edge.fit.start, edge.fit.segments.clone());
    }
    let mut starts = vec![edge.fit.start];
    starts.extend(edge.fit.segments.iter().map(end));
    let segments = edge
        .fit
        .segments
        .iter()
        .enumerate()
        .rev()
        .map(|(i, s)| match s {
            Segment::Line { .. } => Segment::Line { to: starts[i] },
            Segment::Cubic {
                control1, control2, ..
            } => Segment::Cubic {
                control1: *control2,
                control2: *control1,
                to: starts[i],
            },
        })
        .collect();
    (*starts.last().unwrap(), segments)
}
fn close(a: Point, b: Point) -> bool {
    (a.x - b.x).hypot(a.y - b.y) < 1e-7
}
pub(crate) fn validate(doc: &Document) -> Result<(), String> {
    if doc
        .source_boundary_fallback
        .as_deref()
        .is_some_and(|v| v != "pixel-label-grid-v1")
    {
        return Err("未知测量边界来源标记".into());
    }
    if doc.schema_version != 1
        || doc.coordinate_version != 1
        || doc.width == 0
        || doc.height == 0
        || doc.width > 16384
        || doc.height > 16384
        || doc.width.saturating_mul(doc.height) > 64_000_000
        || doc.edges.len() > 40_000
        || doc.faces.len() > 20_000
    {
        return Err("矢量文档版本/预算错误".into());
    }
    let mut nodes = HashMap::new();
    let mut references = vec![(0usize, 0usize); doc.edges.len()];
    let mut total = 0usize;
    for (id, e) in doc.edges.iter().enumerate() {
        total = total.saturating_add(e.source_points.len() + e.fit.segments.len());
        if id != e.id
            || e.source_points.len() < 2
            || e.fit.segments.is_empty()
            || total > 2_000_000
            || e.left.is_some_and(|f| f >= doc.faces.len())
            || e.right.is_some_and(|f| f >= doc.faces.len())
            || !e.fit.max_error.is_finite()
            || e.fit.max_error < 0.
            || e.fit.max_error > 2.0
            || !e.fit.tolerance.is_finite()
            || !(0.05..=2.).contains(&e.fit.tolerance)
            || e.source_points.iter().any(|p| {
                !p.x.is_finite()
                    || !p.y.is_finite()
                    || p.x < -2.
                    || p.y < -2.
                    || p.x > doc.width as f64 + 2.
                    || p.y > doc.height as f64 + 2.
            })
        {
            return Err("边界记录不合法或超过预算".into());
        }
        let coordinate_limit = (doc.width.max(doc.height) as f64) * 4. + 16.;
        for segment in &e.fit.segments {
            let coordinates: Vec<Point> = match segment {
                Segment::Line { to } => vec![*to],
                Segment::Cubic {
                    control1,
                    control2,
                    to,
                } => vec![*control1, *control2, *to],
            };
            if coordinates.iter().any(|p| {
                !p.x.is_finite()
                    || !p.y.is_finite()
                    || p.x.abs() > coordinate_limit
                    || p.y.abs() > coordinate_limit
            }) {
                return Err("拟合控制点超过有限坐标预算".into());
            }
        }
        let actual = crate::measure(&e.source_points, &e.fit.segments, e.fit.tolerance)?.0;
        if actual > e.fit.tolerance || actual > e.fit.max_error + 1e-9 {
            return Err("已有边界未通过独立像素误差复检".into());
        }
        if !close(e.fit.start, e.source_points[0])
            || !close(
                end(e.fit.segments.last().unwrap()),
                *e.source_points.last().unwrap(),
            )
        {
            return Err("边界端点被改变".into());
        }
        for (node, p) in [
            (e.start_node, e.fit.start),
            (e.end_node, end(e.fit.segments.last().unwrap())),
        ] {
            if let Some(previous) = nodes.insert(node, p) {
                if !close(previous, p) {
                    return Err("共享交汇点坐标不一致".into());
                }
            }
        }
    }
    // 在oriented克隆路径前先检查全部引用次数和预算，拒绝重复膨胀。
    let mut reference_count = 0usize;
    for (id, f) in doc.faces.iter().enumerate() {
        if f.rings.len() > doc.edges.len() {
            return Err("区域环数量超过预算".into());
        }
        for r in f.rings.iter().flatten() {
            reference_count += 1;
            if reference_count > doc.edges.len().saturating_mul(2) {
                return Err("区域引用超过预算".into());
            }
            let e = doc.edges.get(r.edge).ok_or("区域引用缺失边界")?;
            if (if r.reverse { e.right } else { e.left }) != Some(id) {
                return Err("区域有向共边引用不一致".into());
            }
            if r.reverse {
                references[r.edge].1 += 1;
            } else {
                references[r.edge].0 += 1;
            }
            if references[r.edge].0 > 1 || references[r.edge].1 > 1 {
                return Err("区域重复引用共边".into());
            }
        }
    }
    for (id, f) in doc.faces.iter().enumerate() {
        if id != f.id || !valid_fill(&f.fill, f.opacity) || f.rings.is_empty() {
            return Err("区域记录不合法".into());
        }
        for ring in &f.rings {
            let mut first = None;
            let mut previous = None;
            for r in ring {
                let e = doc.edges.get(r.edge).ok_or("区域引用缺失边界")?;
                if (if r.reverse { e.right } else { e.left }) != Some(id) {
                    return Err("区域有向共边引用不一致".into());
                }
                let (start, segments) = oriented(e, r.reverse);
                if let Some(p) = previous {
                    if !close(p, start) {
                        return Err("区域边界环未连续".into());
                    }
                }
                first.get_or_insert(start);
                previous = Some(end(segments.last().unwrap()));
            }
            if first.is_none() || !close(first.unwrap(), previous.unwrap()) {
                return Err("区域环未闭合".into());
            }
        }
    }
    for (e, (forward, reverse)) in doc.edges.iter().zip(references) {
        if forward != usize::from(e.left.is_some()) || reverse != usize::from(e.right.is_some()) {
            return Err("共边引用次数不正确".into());
        }
    }
    if let Some(profile) = &doc.flat_profile {
        crate::flat_logo::validate_profile(doc, profile)?;
        crate::topology::validate_with_curve_proof(doc).map_err(|e| e.message)
    } else {
        crate::topology::validate(doc)
    }
}
pub fn face_path(doc: &Document, face: &Face) -> Result<String, String> {
    let mut path = String::new();
    for ring in &face.rings {
        for (i, r) in ring.iter().enumerate() {
            let (start, segments) =
                oriented(doc.edges.get(r.edge).ok_or("路径引用不存在")?, r.reverse);
            if i == 0 {
                write!(path, "M{} {}", start.x, start.y).unwrap();
            }
            for s in segments {
                match s {
                    Segment::Line { to } => write!(path, "L{} {}", to.x, to.y).unwrap(),
                    Segment::Cubic {
                        control1: a,
                        control2: b,
                        to,
                    } => {
                        write!(path, "C{} {} {} {} {} {}", a.x, a.y, b.x, b.y, to.x, to.y).unwrap()
                    }
                }
            }
        }
        path.push('Z');
    }
    Ok(path)
}
pub fn export_svg(doc: &Document) -> Result<String, String> {
    validate(doc)?;
    let mut svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{}" height="{}" viewBox="0 0 {} {}">"#,
        doc.width, doc.height, doc.width, doc.height
    );
    for face in &doc.faces {
        write!(
            svg,
            r#"<path id="face-{}" fill="{}" fill-opacity="{}" fill-rule="evenodd" d="{}"/>"#,
            face.id,
            face.fill,
            face.opacity,
            face_path(doc, face)?
        )
        .unwrap();
    }
    svg.push_str("</svg>");
    if svg.len() > 64 * 1024 * 1024 {
        return Err("SVG超过输出预算".into());
    }
    Ok(svg)
}
/// 新平面来源的局部区域只收紧误差；源像素采样不自动成为设计硬点。
/// 真正连续性/尖角hard与protect_details仍由原edge_fit_with_hard完整执行。
fn protected_refit_precision(
    points: &[Point],
    options: &Options,
    hard: &[usize],
) -> Result<Fit, String> {
    let intersects = points.windows(2).any(|pair| {
        options.protected_regions.iter()
            .any(|region| segment_meets_region(pair[0], pair[1], region))
    });
    if !intersects {
        return edge_fit_with_hard(points, options, hard);
    }
    let precision = Options {
        tolerance: options.tolerance.min(0.25),
        protect_details: options.protect_details,
        protected_regions: Vec::new(),
    };
    edge_fit_with_hard(points, &precision, hard)
}

pub fn refit_local(
    doc: &Document,
    selected_faces: &[usize],
    options: &Options,
) -> Result<Document, String> {
    validate(doc)?;
    valid_options(options, doc.width, doc.height)?;
    if selected_faces.is_empty()
        || selected_faces.len() > doc.faces.len()
        || selected_faces.iter().any(|&id| id >= doc.faces.len())
    {
        return Err("请选择有效的目标区域".into());
    }
    let selected: HashSet<_> = selected_faces.iter().copied().collect();
    // 新来源5的局部重算保持已有微环Fit；旧1..4完整保留既有行为。
    let micro = if doc
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 5 || p.version == 6 || p.version == 7)
    {
        crate::micro_ring_guard::protected_micro_edges(doc, options.protect_details)?
    } else {
        std::collections::BTreeSet::new()
    };
    let mut next = doc.clone();
    next.generation = doc.generation.checked_add(1).ok_or("版本超过预算")?;
    for edge in &mut next.edges {
        if !micro.contains(&edge.id)
            && (edge.left.is_some_and(|id| selected.contains(&id))
                || edge.right.is_some_and(|id| selected.contains(&id)))
        {
            let hard = crate::continuity::hard_indices(
                doc.flat_profile.as_ref(),
                edge.id,
                &edge.source_points,
                edge.closed,
            )?;
            edge.fit = if doc.flat_profile.as_ref().is_some_and(|p| (4..=7).contains(&p.version))
                && !options.protected_regions.is_empty()
            {
                protected_refit_precision(&edge.source_points, options, &hard)?
            } else {
                edge_fit_with_hard(&edge.source_points, options, &hard)?
            };
        }
    }
    #[cfg(not(pure_geometry))]
    if doc.flat_profile.as_ref().is_some_and(|p| p.version == 7) {
        validate(&next)?;
        return crate::band_source::finish_local(doc, next, options);
    }
    if doc.flat_profile.as_ref().is_some_and(|p| p.version == 6) {
        // 来源6只允许typed面积见证回滚；资源/取消/拓扑或未知错误不得吞为折线成功。
        validate(&next)?;
        return crate::ridge_guided_source::finish_local(doc, next, options);
    }
    if validate(&next).is_err() {
        for edge in &mut next.edges {
            if !micro.contains(&edge.id)
                && (edge.left.is_some_and(|id| selected.contains(&id))
                    || edge.right.is_some_and(|id| selected.contains(&id)))
            {
                edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
                next.fallback_edges.push(edge.id);
            }
        }
        next.fallback_edges.sort_unstable();
        next.fallback_edges.dedup();
        validate(&next)?;
    }
    crate::continuous_source::finish_local(doc, next, options)
}

#[cfg(test)]
mod tests {
    use super::*;
    mod priority_eligibility_regressions {
        #[test]
        fn cubic_rich_short_line_runs_do_not_starve_late_dense_fallback() {
            for seam_short_runs in [false, true] {
                check_starvation(seam_short_runs);
            }
        }
        use super::*;
        use crate::document::{Document, Face, Options, Reference, SharedEdge};
        fn edge(id: usize, source: Vec<Point>, segments: Vec<Segment>) -> SharedEdge {
            let (m, p95, step, delta) = crate::measure(&source, &segments, 0.5).unwrap();
            assert!(m < 0.5);
            SharedEdge {
                id,
                left: Some(id),
                right: None,
                start_node: id as u32,
                end_node: id as u32,
                closed: true,
                source_points: source.clone(),
                fit: Fit {
                    start: source[0],
                    segments,
                    max_error: m,
                    p95_error: p95,
                    sampling_step: step,
                    convergence_delta: delta,
                    tolerance: 0.5,
                },
            }
        }
        fn check_starvation(seam_short_runs: bool) {
            let mut edges = Vec::new();
            let mut faces = Vec::new();
            for id in 0..129 {
                if id < 128 {
                    let y = 2. + 3. * id as f64;
                    let mut src = (0..=64)
                        .map(|i| Point {
                            x: 2. + i as f64,
                            y,
                        })
                        .collect::<Vec<_>>();
                    src.extend([
                        Point { x: 66., y: y + 1. },
                        Point { x: 2., y: y + 1. },
                        src[0],
                    ]);
                    let seg = src
                        .windows(2)
                        .enumerate()
                        .map(|(i, p)| {
                            if i == 66 || (seam_short_runs && (i == 0 || i == 1 || i == 65)) {
                                Segment::Line { to: p[1] }
                            } else {
                                Segment::Cubic {
                                    control1: Point {
                                        x: p[0].x + (p[1].x - p[0].x) / 3.,
                                        y: p[0].y + (p[1].y - p[0].y) / 3.,
                                    },
                                    control2: Point {
                                        x: p[0].x + 2. * (p[1].x - p[0].x) / 3.,
                                        y: p[0].y + 2. * (p[1].y - p[0].y) / 3.,
                                    },
                                    to: p[1],
                                }
                            }
                        })
                        .collect();
                    edges.push(edge(id, src, seg));
                } else {
                    let mut src = (0..64)
                        .map(|i| {
                            let t = i as f64 / 64. * std::f64::consts::TAU;
                            Point {
                                x: 110. + 20. * t.cos(),
                                y: 200. + 20. * t.sin(),
                            }
                        })
                        .collect::<Vec<_>>();
                    src.push(src[0]);
                    let seg = src[1..].iter().map(|&to| Segment::Line { to }).collect();
                    edges.push(edge(id, src, seg));
                }
                faces.push(Face {
                    id,
                    fill: if id % 2 == 0 { "#aa1122" } else { "#ffcc66" }.into(),
                    opacity: 1.,
                    rings: vec![vec![Reference {
                        edge: id,
                        reverse: false,
                    }]],
                });
            }
            let mut doc = Document {
                schema_version: 1,
                source_hash: None,
                coordinate_version: 1,
                fallback_edges: (0..129).collect(),
                source_boundary_fallback: None,
                flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
                width: 180,
                height: 450,
                generation: 0,
                edges,
                faces,
            };
            crate::document::validate(&doc).expect("baseline must pass full unchanged gates");
            let next = crate::smooth_fallback::reduce_curves_with_budget(
                &doc.edges[128].source_points,
                &doc.edges[128].fit,
                &[],
            )
            .unwrap()
            .unwrap();
            let mut alone = doc.clone();
            alone.edges[128].fit = next.clone();
            crate::document::validate(&alone).expect("late reduction is truly full-document safe");
            let all_sources = doc
                .edges
                .iter()
                .map(|e| e.source_points.clone())
                .collect::<Vec<_>>();
            let old_edges = serde_json::to_value(&doc.edges[..128]).unwrap();
            let old_faces = serde_json::to_value(&doc.faces).unwrap();
            let before = doc.edges[128].fit.segments.len();
            crate::document::optimize_flat_fallbacks(
                &mut doc,
                &Options {
                    tolerance: 0.5,
                    protect_details: true,
                    protected_regions: vec![],
                },
            );
            crate::document::validate(&doc).unwrap();
            assert_eq!(serde_json::to_value(&doc.edges[..128]).unwrap(), old_edges);
            assert_eq!(serde_json::to_value(&doc.faces).unwrap(), old_faces);
            assert_eq!(
                doc.edges
                    .iter()
                    .map(|e| e.source_points.clone())
                    .collect::<Vec<_>>(),
                all_sources
            );
            eprintln!(
                "independent-starvation seam_short_runs={seam_short_runs} before={before} available-safe={} actual={} irreducible-earlier=128 early_C={} early_L={}",
                next.segments.len(),
                doc.edges[128].fit.segments.len(),
                doc.edges[0]
                    .fit
                    .segments
                    .iter()
                    .filter(|s| matches!(s, Segment::Cubic { .. }))
                    .count(),
                doc.edges[0]
                    .fit
                    .segments
                    .iter()
                    .filter(|s| matches!(s, Segment::Line { .. }))
                    .count()
            );
            assert!(
                doc.edges[128].fit.segments.len() < before,
                "128条只有孤立Line或被Cubic隔开的首尾短run不应占满名额，已完整验证安全的大圆必须获调度"
            );
        }
    }

    #[test]
    fn dense_late_fallback_is_not_starved_by_128_tiny_earlier_edges() {
        let mut edges = Vec::new();
        let mut faces = Vec::new();
        for id in 0..130 {
            let mut source = if id == 129 {
                (0..400)
                    .map(|i| {
                        let t = i as f64 / 400. * std::f64::consts::TAU;
                        Point {
                            x: 300. + 40. * t.cos(),
                            y: 200. + 40. * t.sin(),
                        }
                    })
                    .collect::<Vec<_>>()
            } else {
                let x = 3. + (id % 20) as f64 * 5.;
                let y = 3. + (id / 20) as f64 * 5.;
                vec![
                    Point { x, y },
                    Point { x: x + 1., y },
                    Point {
                        x: x + 0.5,
                        y: y + 1.,
                    },
                ]
            };
            source.push(source[0]);
            edges.push(SharedEdge {
                id,
                left: Some(id),
                right: None,
                start_node: id as u32,
                end_node: id as u32,
                closed: true,
                fit: crate::preserve_polyline(&source, 0.5).unwrap(),
                source_points: source,
            });
            faces.push(Face {
                id,
                fill: if id % 2 == 0 { "#aa1122" } else { "#ffcc66" }.into(),
                opacity: 1.,
                rings: vec![vec![Reference {
                    edge: id,
                    reverse: false,
                }]],
            });
        }
        let mut doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: (0..130).collect(),
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
            width: 400,
            height: 400,
            generation: 0,
            edges,
            faces,
        };
        validate(&doc).unwrap();
        let before = doc.clone();
        optimize_flat_fallbacks(
            &mut doc,
            &Options {
                tolerance: 0.5,
                protect_details: true,
                protected_regions: vec![],
            },
        );
        validate(&doc).unwrap();
        assert!(
            doc.edges[129].fit.segments.len() < before.edges[129].fit.segments.len(),
            "不能让不可再减的小三角占满128名额而跳过后面的大轮廓"
        );
        for id in 0..129 {
            assert_eq!(
                serde_json::to_value(&doc.edges[id]).unwrap(),
                serde_json::to_value(&before.edges[id]).unwrap()
            )
        }
        assert_eq!(
            doc.edges[129].source_points,
            before.edges[129].source_points
        );
        assert_eq!(
            serde_json::to_value(&doc.faces).unwrap(),
            serde_json::to_value(&before.faces).unwrap()
        );
    }
    #[test]
    fn many_independent_fitted_pair_crossings_are_batched_without_weakening_final_gate() {
        let options = Options {
            tolerance: 0.5,
            protect_details: false,
            protected_regions: vec![],
        };
        let mut edges = Vec::new();
        for pair in 0..520 {
            let y = 2. * pair as f64 + 2.;
            for side in 0..2 {
                let id = 2 * pair + side;
                let sy = y + side as f64 * 0.1;
                let points = vec![Point { x: 2., y: sy }, Point { x: 3., y: sy }];
                let segments = if side == 0 {
                    vec![Segment::Cubic {
                        control1: Point { x: 2.3, y: y + 0.2 },
                        control2: Point { x: 2.7, y: y + 0.2 },
                        to: points[1],
                    }]
                } else {
                    vec![Segment::Line { to: points[1] }]
                };
                let (max_error, p95_error, sampling_step, convergence_delta) =
                    crate::measure(&points, &segments, 0.5).unwrap();
                assert!(max_error <= 0.5);
                edges.push(SharedEdge {
                    id,
                    left: None,
                    right: None,
                    start_node: 2 * id as u32,
                    end_node: 2 * id as u32 + 1,
                    closed: false,
                    source_points: points.clone(),
                    fit: Fit {
                        start: points[0],
                        segments,
                        max_error,
                        p95_error,
                        sampling_step,
                        convergence_delta,
                        tolerance: 0.5,
                    },
                });
            }
        }
        let doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
            width: 32,
            height: 1100,
            generation: 0,
            edges,
            faces: vec![],
        };
        crate::topology::source_problem(&doc).unwrap();
        assert!(
            crate::topology::individual_cubic_conflicts(&doc)
                .unwrap()
                .is_empty(),
            "本例必须是真pair交叉，而非单C判据"
        );
        let witnesses = crate::topology::fitted_conflicts_and_rings(&doc).unwrap();
        assert_eq!(witnesses.len(), 64);
        assert!(
            witnesses
                .iter()
                .all(|p| p.layer == crate::topology::TopologyLayer::Fitted && p.segments.is_some())
        );
        let source = doc
            .edges
            .iter()
            .map(|e| e.source_points.clone())
            .collect::<Vec<_>>();
        let result = finish_flat_fits(doc, &options).expect("520独立pair无需520次全图遍历");
        validate(&result).unwrap();
        for (edge, points) in result.edges.iter().zip(source) {
            assert_eq!(edge.source_points, points);
        }
        assert_eq!(result.fallback_edges.len(), 520);
    }

    #[test]
    fn many_independent_cubic_retraces_finish_without_512_serial_retries() {
        let options = Options {
            tolerance: 0.5,
            protect_details: false,
            protected_regions: vec![],
        };
        let mut edges = Vec::new();
        for id in 0..520 {
            let y = 2. * id as f64 + 2.;
            let points = (0..=5)
                .map(|i| Point {
                    x: 2. + i as f64 / 5.,
                    y,
                })
                .collect::<Vec<_>>();
            let segments = vec![Segment::Cubic {
                control1: Point { x: 2.4, y },
                control2: Point { x: 1., y },
                to: points[5],
            }];
            let (max_error, p95_error, sampling_step, convergence_delta) =
                crate::measure(&points, &segments, 0.5).unwrap();
            assert!(max_error <= 0.5);
            edges.push(SharedEdge {
                id,
                left: None,
                right: None,
                start_node: 2 * id as u32,
                end_node: 2 * id as u32 + 1,
                closed: false,
                source_points: points.clone(),
                fit: Fit {
                    start: points[0],
                    segments,
                    max_error,
                    p95_error,
                    sampling_step,
                    convergence_delta,
                    tolerance: 0.5,
                },
            });
        }
        let doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
            width: 32,
            height: 1100,
            generation: 0,
            edges,
            faces: vec![],
        };
        crate::topology::source_problem(&doc).unwrap();
        let source = doc
            .edges
            .iter()
            .map(|e| e.source_points.clone())
            .collect::<Vec<_>>();
        let result = finish_flat_fits(doc, &options)
            .expect("相同严格单C拒绝证据应有界批量回退，不耗尽512轮");
        validate(&result).unwrap();
        for (edge, points) in result.edges.iter().zip(source) {
            assert_eq!(edge.source_points, points);
        }
        assert_eq!(result.fallback_edges.len(), 520);
    }

    #[test]
    fn path_reduction_valid_partial_lines_are_optimized_before_return() {
        let started = std::time::Instant::now();
        let mut points = (0..400)
            .map(|i| {
                let t = i as f64 / 400. * std::f64::consts::TAU;
                Point {
                    x: 32. + 20. * t.cos(),
                    y: 32. + 20. * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        points.push(points[0]);
        let mut doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![0],
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
            width: 64,
            height: 64,
            generation: 0,
            edges: vec![SharedEdge {
                id: 0,
                left: Some(0),
                right: None,
                start_node: 0,
                end_node: 0,
                closed: true,
                fit: crate::preserve_polyline(&points, 0.5).unwrap(),
                source_points: points,
            }],
            faces: vec![Face {
                id: 0,
                fill: "#ff0000".into(),
                opacity: 1.,
                rings: vec![vec![Reference {
                    edge: 0,
                    reverse: false,
                }]],
            }],
        };
        validate(&doc).unwrap();
        let before = doc.clone();
        optimize_flat_fallbacks(&mut doc, &options());
        assert!(
            doc.edges[0].fit.segments.len() < 100,
            "不能在partial首次合格后留下400个未优化Line"
        );
        validate(&doc).unwrap();
        assert_eq!(doc.edges[0].source_points, before.edges[0].source_points);
        assert_eq!(
            serde_json::to_value(&doc.faces).unwrap(),
            serde_json::to_value(&before.faces).unwrap()
        );
        eprintln!(
            "closed-circle source={} before={} after={} C={} max={} elapsed_ms={}",
            doc.edges[0].source_points.len(),
            before.edges[0].fit.segments.len(),
            doc.edges[0].fit.segments.len(),
            doc.edges[0]
                .fit
                .segments
                .iter()
                .filter(|s| matches!(s, Segment::Cubic { .. }))
                .count(),
            doc.edges[0].fit.max_error,
            started.elapsed().as_millis()
        );
    }
    #[test]
    fn path_reduction_automatic_staircase_protection_is_a_real_lower_bound() {
        let smooth = (0..=400)
            .map(|i| {
                let t = i as f64 / 400. * std::f64::consts::FRAC_PI_2;
                Point {
                    x: 30. + 20. * t.cos(),
                    y: 30. + 20. * t.sin(),
                }
            })
            .collect::<Vec<_>>();
        let stairs = (0..=400)
            .flat_map(|i| {
                [
                    Point {
                        x: i as f64,
                        y: i as f64,
                    },
                    Point {
                        x: i as f64 + 1.,
                        y: i as f64,
                    },
                ]
            })
            .collect::<Vec<_>>();
        let (_, arc_protected) = edge_constraints(&smooth, &options());
        let (_, stair_protected) = edge_constraints(&stairs, &options());
        assert!(arc_protected.is_empty());
        assert_eq!(stair_protected.len(), stairs.len() - 2);
        let fit = crate::preserve_polyline(&stairs, 0.5).unwrap();
        assert!(
            crate::smooth_fallback::reduce_lines(&stairs, &fit, &stair_protected, true)
                .unwrap()
                .is_none()
        );
        eprintln!(
            "auto-protection smooth={}/{} staircase={}/{}; staircase exact protected points cannot be erased",
            arc_protected.len(),
            smooth.len(),
            stair_protected.len(),
            stairs.len()
        );
    }
    #[test]
    fn path_reduction_nearby_hole_keeps_full_topology_gate_and_unrelated_fit() {
        let circle = |radius: f64, phase: f64| {
            let mut p = (0..400)
                .map(|i| {
                    let t = (i as f64 + phase) / 400. * std::f64::consts::TAU;
                    Point {
                        x: 32. + radius * t.cos(),
                        y: 32. + radius * t.sin(),
                    }
                })
                .collect::<Vec<_>>();
            p.push(p[0]);
            p
        };
        let outer = circle(20., 0.);
        let hole = circle(19.9993, 0.5);
        let mut doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![0, 1],
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(2).unwrap()),
            width: 64,
            height: 64,
            generation: 0,
            edges: vec![
                SharedEdge {
                    id: 0,
                    left: Some(0),
                    right: None,
                    start_node: 0,
                    end_node: 0,
                    closed: true,
                    fit: crate::preserve_polyline(&outer, 0.5).unwrap(),
                    source_points: outer,
                },
                SharedEdge {
                    id: 1,
                    left: None,
                    right: Some(0),
                    start_node: 1,
                    end_node: 1,
                    closed: true,
                    fit: crate::preserve_polyline(&hole, 0.5).unwrap(),
                    source_points: hole,
                },
            ],
            faces: vec![Face {
                id: 0,
                fill: "#f00".into(),
                opacity: 1.,
                rings: vec![
                    vec![Reference {
                        edge: 0,
                        reverse: false,
                    }],
                    vec![Reference {
                        edge: 1,
                        reverse: true,
                    }],
                ],
            }],
        };
        validate(&doc).unwrap();
        let original = doc.clone();
        let mut unsafe_candidate = doc.clone();
        for e in &mut unsafe_candidate.edges {
            e.fit = crate::smooth_fallback::reduce_lines(&e.source_points, &e.fit, &[], true)
                .unwrap()
                .unwrap();
        }
        let failure = crate::topology::validate_with_curve_proof(&unsafe_candidate)
            .expect_err("原分离的薄孔不能因节点减少而出现真实相交");
        assert!(matches!(
            failure.layer,
            crate::topology::TopologyLayer::Fitted
        ));
        optimize_flat_fallbacks(&mut doc, &options());
        validate(&doc).unwrap();
        for (a, b) in original.edges.iter().zip(&doc.edges) {
            assert_eq!(a.source_points, b.source_points);
        }
        assert_eq!(
            serde_json::to_value(&doc.faces).unwrap(),
            serde_json::to_value(&original.faces).unwrap()
        );
        eprintln!(
            "thin-hole unsafe candidate rejected={}; final nodes={:?}",
            failure.message,
            doc.edges
                .iter()
                .map(|e| e.fit.segments.len())
                .collect::<Vec<_>>()
        );
    }
    #[test]
    fn path_reduction_nonflat_and_unrelated_objects_are_bitwise_unchanged() {
        let mut doc = two_faces();
        doc.fallback_edges = vec![0];
        let before = serde_json::to_vec(&doc).unwrap();
        optimize_flat_fallbacks(&mut doc, &options());
        assert_eq!(serde_json::to_vec(&doc).unwrap(), before);
        doc.flat_profile = Some(crate::flat_logo::FlatProfile::new(2).unwrap());
        let before = doc.clone();
        optimize_flat_fallbacks(&mut doc, &options());
        for e in &before.edges[1..] {
            assert_eq!(
                serde_json::to_vec(e).unwrap(),
                serde_json::to_vec(&doc.edges[e.id]).unwrap()
            );
        }
        assert_eq!(
            serde_json::to_vec(&doc.faces).unwrap(),
            serde_json::to_vec(&before.faces).unwrap()
        );
        validate(&doc).unwrap();
    }
    #[test]
    fn simplified_measurement_records_pass_real_document_export_and_local_refit_gates() {
        let mut doc = two_faces();
        for edge in &mut doc.edges {
            let (tolerance, protected) = edge_constraints(&edge.source_points, &options());
            edge.fit = crate::simplify_fallback::simplify_with_protected(
                &edge.source_points,
                tolerance,
                &protected,
            )
            .unwrap();
        }
        let svg = export_svg(&doc).expect("简化记录必须通过真实文档复测，不能只验证helper内部档位");
        assert!(svg.contains("<path"));
        let next = refit_local(&doc, &[0], &options()).expect("局部入口也必须能验证并复用简化文档");
        assert_eq!(next.generation, doc.generation + 1);
        assert_eq!(next.faces.len(), doc.faces.len());
        for (before, after) in doc.edges.iter().zip(&next.edges) {
            assert_eq!(before.source_points, after.source_points);
        }
    }
    #[test]
    fn measured_fallback_keeps_explicit_region_points_and_original_constraint_contract() {
        let points = vec![
            Point { x: 0., y: 0. },
            Point { x: 1., y: 0.005 },
            Point { x: 2., y: 0. },
        ];
        let options = Options {
            tolerance: 0.5,
            protect_details: false,
            protected_regions: vec![Region {
                x: 0.99,
                y: 0.004,
                width: 0.02,
                height: 0.002,
            }],
        };
        let (tolerance, protected) = edge_constraints(&points, &options);
        assert_eq!(tolerance, 0.25);
        assert_eq!(protected, vec![0, 1, 2]);
        let fit = crate::simplify_fallback::simplify_with_protected(&points, tolerance, &protected)
            .unwrap();
        assert_eq!(
            fit.segments,
            vec![
                Segment::Line { to: points[1] },
                Segment::Line { to: points[2] }
            ]
        );
        let expected = constrained_fit(&points, tolerance, &protected).unwrap();
        assert_eq!(
            serde_json::to_value(edge_fit(&points, &options).unwrap()).unwrap(),
            serde_json::to_value(expected).unwrap()
        );
    }
    fn options() -> Options {
        Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        }
    }
    fn two_faces() -> Document {
        let labels = vec![0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1];
        let map = inkvec_trace::planar::build(&labels, 4, 4, 2);
        from_map(
            &map,
            &[("#ff0000".into(), 1.), ("#0000ff".into(), 1.)],
            &options(),
        )
        .unwrap()
    }
    #[test]
    fn adjacent_faces_reference_one_shared_edge_in_opposite_directions() {
        let doc = two_faces();
        let shared: Vec<_> = doc
            .edges
            .iter()
            .filter(|e| e.left.is_some() && e.right.is_some())
            .collect();
        assert_eq!(shared.len(), 1);
        let id = shared[0].id;
        let refs: Vec<_> = doc
            .faces
            .iter()
            .flat_map(|f| f.rings.iter().flatten())
            .filter(|r| r.edge == id)
            .collect();
        assert_eq!(refs.len(), 2);
        assert_ne!(refs[0].reverse, refs[1].reverse);
        let svg = export_svg(&doc).unwrap();
        assert!(svg.contains("fill-rule=\"evenodd\""));
        assert!(!svg.contains("<image"));
        assert!(svg.contains("viewBox=\"0 0 4 4\""));
    }
    #[test]
    fn local_refit_changes_no_unrelated_edge_or_fill() {
        let doc = two_faces();
        let mut opt = options();
        opt.tolerance = 0.25;
        let next = refit_local(&doc, &[0], &opt).unwrap();
        assert_eq!(next.generation, doc.generation + 1);
        for edge in &doc.edges {
            if edge.left != Some(0) && edge.right != Some(0) {
                assert_eq!(
                    serde_json::to_vec(edge).unwrap(),
                    serde_json::to_vec(&next.edges[edge.id]).unwrap()
                );
            }
        }
        assert_eq!(
            serde_json::to_value(&doc.faces).unwrap(),
            serde_json::to_value(&next.faces).unwrap()
        );
    }
    #[test]
    fn hole_rings_are_kept_and_clear_face_remains_transparent() {
        let mut labels = vec![0u16; 49];
        for y in 1..6 {
            for x in 1..6 {
                labels[y * 7 + x] = 1;
            }
        }
        for y in 2..5 {
            for x in 2..5 {
                labels[y * 7 + x] = 2;
            }
        }
        let map = inkvec_trace::planar::build(&labels, 7, 7, 3);
        let doc = from_map(
            &map,
            &[
                ("#000000".into(), 0.),
                ("#cc2211".into(), 1.),
                ("#000000".into(), 0.),
            ],
            &options(),
        )
        .unwrap();
        assert_eq!(doc.faces[1].rings.len(), 2);
        let svg = export_svg(&doc).unwrap();
        assert!(svg.contains("fill-opacity=\"0\""));
    }
    #[test]
    fn invalid_protection_or_selection_is_rejected() {
        let doc = two_faces();
        assert!(refit_local(&doc, &[99], &options()).is_err());
        let mut opt = options();
        opt.protected_regions.push(Region {
            x: 3.,
            y: 0.,
            width: 5.,
            height: 1.,
        });
        assert!(refit_local(&doc, &[0], &opt).is_err());
    }
    #[test]
    fn imported_document_cannot_forge_small_error_or_unbounded_coordinates() {
        let mut doc = two_faces();
        doc.width = usize::MAX;
        assert!(export_svg(&doc).is_err());
        let mut doc = two_faces();
        let edge = &mut doc.edges[0];
        let to = *edge.source_points.last().unwrap();
        edge.fit.segments = vec![Segment::Cubic {
            control1: Point { x: 1e100, y: 0. },
            control2: Point { x: 1e100, y: 10. },
            to,
        }];
        edge.fit.max_error = 0.;
        assert!(export_svg(&doc).is_err());
    }
    #[test]
    fn distance_tolerance_never_allows_a_new_bowtie_intersection() {
        let a = Point { x: 0., y: 0. };
        let b = Point { x: 0.2, y: 0. };
        let c = Point { x: 0.2, y: 10. };
        let d = Point { x: 0., y: 10. };
        let edge = SharedEdge {
            id: 0,
            left: Some(0),
            right: None,
            start_node: 0,
            end_node: 0,
            closed: true,
            source_points: vec![a, b, c, d, a],
            fit: Fit {
                start: a,
                segments: vec![
                    Segment::Line { to: c },
                    Segment::Line { to: b },
                    Segment::Line { to: d },
                    Segment::Line { to: a },
                ],
                max_error: 0.3,
                p95_error: 0.2,
                sampling_step: 0.01,
                convergence_delta: 0.,
                tolerance: 0.5,
            },
        };
        let doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: None,
            width: 1,
            height: 10,
            generation: 0,
            edges: vec![edge],
            faces: vec![Face {
                id: 0,
                fill: "#ff0000".into(),
                opacity: 1.,
                rings: vec![vec![Reference {
                    edge: 0,
                    reverse: false,
                }]],
            }],
        };
        assert!(
            export_svg(&doc).is_err(),
            "同一狭窄带内的自交候选必须拒绝，误差低不能抵消拓扑错误"
        );
    }
    #[test]
    fn protection_keeps_a_crossing_segment_even_if_no_vertex_is_inside() {
        let points = vec![
            Point { x: 0., y: 0. },
            Point { x: 3., y: 0.2 },
            Point { x: 7., y: 0.2 },
            Point { x: 10., y: 0. },
        ];
        let options = Options {
            tolerance: 0.5,
            protect_details: false,
            protected_regions: vec![Region {
                x: 4.,
                y: 0.1,
                width: 2.,
                height: 0.2,
            }],
        };
        let fit = edge_fit(&points, &options).unwrap();
        let ends: Vec<_> = fit.segments.iter().map(end).collect();
        assert!(ends.contains(&points[1]) && ends.contains(&points[2]));
    }
}

#[cfg(test)]
#[path = "fit_budget_baseline_tests.rs"]
mod fit_budget_baseline_tests;

pub(crate) fn band_valid_options(options: &Options, w: usize, h: usize) -> Result<(), String> {
    valid_options(options, w, h)
}

#[cfg(test)]
#[path = "protected_refit_precision_tests.rs"]
mod protected_refit_precision_tests;
