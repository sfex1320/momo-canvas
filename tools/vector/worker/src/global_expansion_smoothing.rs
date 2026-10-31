//! 平滑适配层；失败时不修改已通过原门的文档。
use crate::{
    Point, Segment,
    document::{self, Document, Options},
};
use std::collections::{BTreeMap, BTreeSet};
use std::time::Duration;
pub(crate) fn optimize(doc: &mut Document, options: &Options) {
    match attempt(doc, options, Duration::from_secs(95)) {
        Ok(ref n) => eprintln!("全局展开规划完成，采用{}条共边", n.applied),
        Err(reason) => eprintln!("曲线平滑已跳过，保留原结果：{reason}"),
    }
}
fn key(p: Point) -> (u64, u64) {
    (
        if p.x == 0. { 0 } else { p.x.to_bits() },
        if p.y == 0. { 0 } else { p.y.to_bits() },
    )
}
fn preflight(doc: &Document, options: &Options) -> Result<(), String> {
    if doc.edges.len() > 40_000
        || doc.faces.len() > 20_000
        || options.protected_regions.len() > 256
        || doc.fallback_edges.len() > doc.edges.len()
    {
        return Err("平滑数量预算超限".into());
    }
    if !options.tolerance.is_finite() || !(0.05..=2.).contains(&options.tolerance) {
        return Err("平滑容差无效".into());
    }
    let mut count = 0usize;
    for (i, e) in doc.edges.iter().enumerate() {
        crate::optional_budget::check()?;
        count = count
            .saturating_add(e.source_points.len())
            .saturating_add(e.fit.segments.len());
        if e.id != i
            || e.source_points.len() < 2
            || e.source_points.len() > 100_000
            || e.fit.segments.is_empty()
            || count > 2_000_000
        {
            return Err("平滑几何记录超限或无效".into());
        }
    }
    let mut references = 0usize;
    for f in &doc.faces {
        if f.rings.len() > doc.edges.len() {
            return Err("平滑环数超限".into());
        }
        for ring in &f.rings {
            references = references.saturating_add(ring.len());
            if ring.is_empty() || references > doc.edges.len().saturating_mul(2) {
                return Err("平滑引用超限".into());
            }
        }
    }
    if let Some(profile) = &doc.flat_profile {
        if profile.source_repairs.len() > 128 {
            return Err("平滑修正记录超限".into());
        }
        if profile
            .continuity_authority
            .as_ref()
            .is_some_and(|a| !a.finite())
        {
            return Err("平滑连续性来源预算或数值无效".into());
        }
        for r in &profile.source_repairs {
            count = count.saturating_add(r.original_points.len());
            if count > 4_000_000 {
                return Err("平滑修正来源超限".into());
            }
        }
        if let Some(a) = &profile.corner_authority {
            let reports_valid = match a.version {
                1 => !a.reports.is_empty() && a.reports.len() <= 4 && a.local_reports.is_empty(),
                2 => {
                    a.reports.is_empty()
                        && !a.local_reports.is_empty()
                        && a.local_reports.len() <= 4
                        && a.local_reports.iter().all(|r| r.finite())
                }
                _ => false,
            };
            if !reports_valid
                || a.edges.is_empty()
                || a.edges.len() > 64
                || a.protected_regions.len() > 256
            {
                return Err("尖角保护记录超限".into());
            }
            let mut authority_points = 0usize;
            let mut authority_ids = BTreeSet::new();
            for e in &a.edges {
                authority_points = authority_points.saturating_add(e.original_points.len());
                if e.edge >= doc.edges.len()
                    || authority_points > 1_000_000
                    || !authority_ids.insert(e.edge)
                {
                    return Err("尖角保护来源超限".into());
                }
            }
            for report in &a.reports {
                crate::optional_budget::check()?;
                if report.candidates.len() > 64
                    || report.refused.len() > 16384
                    || report.source_sha256.len() != 64
                    || report.version.len() > 64
                    || report.status.len() > 64
                {
                    return Err("尖角复核记录超限".into());
                }
                for c in &report.candidates {
                    if c.rounded.len() != 9
                        || c.authority.len() > 64
                        || c.heldout_sha256.len() != 64
                    {
                        return Err("尖角候选记录超限".into());
                    }
                }
                if report.refused.iter().any(|r| r.reason.len() > 128) {
                    return Err("尖角拒绝说明超限".into());
                }
            }
        }
    }
    for r in &options.protected_regions {
        if [r.x, r.y, r.width, r.height].iter().any(|v| !v.is_finite())
            || r.x < 0.
            || r.y < 0.
            || r.width <= 0.
            || r.height <= 0.
            || r.x + r.width > doc.width as f64
            || r.y + r.height > doc.height as f64
        {
            return Err("平滑保护区无效".into());
        }
    }
    Ok(())
}
fn owners(doc: &Document) -> Result<BTreeMap<(u64, u64), (usize, bool)>, String> {
    let mut result = BTreeMap::new();
    for e in &doc.edges {
        for &p in &e.source_points {
            crate::optional_budget::check()?;
            let owner = result.entry(key(p)).or_insert((e.id, false));
            owner.1 |= owner.0 != e.id;
        }
    }
    Ok(result)
}
fn excluded(doc: &Document, options: &Options) -> Result<BTreeSet<usize>, String> {
    let mut result = crate::micro_ring_guard::protected_micro_edges(doc, options.protect_details)?;
    if let Some(a) = doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.corner_authority.as_ref())
    {
        result.extend(a.edges.iter().map(|e| e.edge));
    }
    for e in &doc.edges {
        crate::optional_budget::check()?;
        if options.protected_regions.is_empty() {
            continue;
        }
        let mut b = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        let mut add = |p: Point| {
            b[0] = b[0].min(p.x);
            b[1] = b[1].min(p.y);
            b[2] = b[2].max(p.x);
            b[3] = b[3].max(p.y);
        };
        for &p in &e.source_points {
            add(p);
        }
        add(e.fit.start);
        for s in &e.fit.segments {
            match *s {
                Segment::Line { to } => add(to),
                Segment::Cubic {
                    control1,
                    control2,
                    to,
                } => {
                    add(control1);
                    add(control2);
                    add(to);
                }
            }
        }
        if options
            .protected_regions
            .iter()
            .any(|r| b[0] <= r.x + r.width && b[2] >= r.x && b[1] <= r.y + r.height && b[3] >= r.y)
        {
            result.insert(e.id);
        }
    }
    Ok(result)
}
// 固定R5版本的明确几何拒绝可保留该边。资源、无效输入、内部不变量和未知错误
// 一律提升到本轮失败；不能用字符串“包含预算”等宽松匹配吞掉其它失败。
fn geometric_rejection(reason: &str) -> bool {
    matches!(
        reason,
        "保护跨度没有可定义的切线"
            | "全局种子切向退化"
            | "自由闭环没有切向"
            | "循环种子切向退化"
            | "有序投影复检失败"
            | "最终C一阶导数为零"
            | "原上游仍指出单C自交"
            | "接缝入射一阶退化"
            | "接缝出射一阶退化"
            | "最终非保护切线偏角超过0.1度"
            | "闭合入射退化"
            | "闭合出射退化"
            | "最终自由闭合切线偏角超过0.1度"
    ) || reason.starts_with("Schneider几何拒绝：")
        || reason.starts_with("相邻anchor重合且无切线: ")
        || reason.starts_with("两点span无法同时满足共享非零切线/有序/原内门: ")
        || reason.starts_with("完整原source门拒绝有序候选: ")
}
pub(crate) fn mature_extra_eligible(doc: &Document) -> Result<bool, String> {
    match doc.flat_profile.as_ref() {
        Some(p) if p.version == 5 => Ok(true), // 原source5判据逐字保留。
        Some(p) if p.version == 7 && p.band_source.is_some() => {
            document::validate(doc)?;
            Ok(true)
        }
        Some(p) if p.version == 6 && p.ridge_guided_source.is_some() => {
            document::validate(doc)?;
            Ok(true)
        }
        _ => Ok(false),
    }
}
fn attempt(doc: &mut Document, options: &Options, budget: Duration) -> Result<Summary, String> {
    if doc.flat_profile.as_ref().is_none_or(|p| p.version != 4) {
        return Err("新成本规划只接原Source4，旧平滑入口不变".into());
    }
    let scope = crate::optional_budget::Scope::new(budget);
    preflight(doc, options)?;
    let locks = excluded(doc, options)?;
    let precision = crate::protected_initial_precision::Policy::new(doc, options)?;
    let shared = owners(doc)?;
    // 只在独立候选中修改Fit；任何失败均可直接丢弃，原文档从未部分写入。
    let mut original_counts = Vec::with_capacity(doc.edges.len());
    let mut original_total = 0usize;
    for e in &doc.edges {
        crate::optional_budget::check()?;
        let n = crate::topology::planning_fitted_edge_count(e, &e.fit).map_err(|e| e.message)?;
        original_total = original_total
            .checked_add(n)
            .ok_or("original emit sum overflow")?;
        original_counts.push(n);
    }
    if original_total > 250000 {
        return Err("original native global250k emit cap".into());
    }
    let mut candidates = Vec::new();
    let mut next = doc.clone();
    crate::optional_budget::check()?;
    let mut active = BTreeSet::new();
    for e in &next.edges {
        crate::optional_budget::check()?;
        let precision_tolerance = precision.candidate_tolerance(e, options)?;
        if (locks.contains(&e.id) && precision_tolerance.is_none()) || e.fit.segments.len() < 4 {
            continue;
        }
        let mut hard = e
            .source_points
            .iter()
            .enumerate()
            .filter_map(|(i, &p)| shared.get(&key(p)).is_some_and(|v| v.1).then_some(i))
            .collect::<Vec<_>>();
        hard.extend(crate::continuity::hard_indices(
            doc.flat_profile.as_ref(),
            e.id,
            &e.source_points,
            e.closed,
        )?);
        hard.sort_unstable();
        hard.dedup();
        let proposal = crate::shared_tangent::candidate(&e.source_points, precision_tolerance.unwrap_or(e.fit.tolerance), &hard);
        crate::optional_budget::check()?;
        let proposal = match proposal {
            Ok(c) => Some(c),
            Err(reason) if geometric_rejection(&reason) => None,
            Err(reason) => return Err(format!("共边{}平滑失败：{reason}", e.id)),
        };
        if let Some(c) = proposal {
            if c.fit.segments.len() < e.fit.segments.len() {
                let count = crate::topology::planning_fitted_edge_count(e, &c.fit)
                    .map_err(|x| x.message)?;
                let saved = e.fit.segments.len() - c.fit.segments.len();
                let extra = count.saturating_sub(original_counts[e.id]);
                candidates.push(Candidate {
                    edge: e.id,
                    saved,
                    extra,
                    fit: c.fit,
                });
            }
        }
    }
    let ranks = candidates
        .iter()
        .map(|c| (c.edge, c.saved, c.extra))
        .collect::<Vec<_>>();
    let (order, reserved) = select(original_total, &ranks)?;
    let selected = order.len();
    let selected = order.into_iter().collect::<BTreeSet<_>>();
    for (i, c) in candidates.into_iter().enumerate() {
        if selected.contains(&i) {
            next.edges[c.edge].fit = c.fit;
            active.insert(c.edge);
        }
    }
    crate::optional_budget::check()?;
    let mut converged = false;
    let mut proof_rounds = 0usize;
    for _ in 0..8 {
        proof_rounds += 1;
        crate::optional_budget::check()?;
        let areas = crate::ring_area_rollback::changed_ring_witnesses(doc, &next)?;
        let typed = crate::topology::fitted_conflicts_and_rings(&next).map_err(|e| e.message)?;
        crate::optional_budget::check()?;
        if areas.is_empty() && typed.is_empty() {
            converged = true;
            break;
        }
        let mut rollback = BTreeSet::new();
        for w in areas {
            for id in w.changed_edges {
                if !active.contains(&id) {
                    return Err("面积见证含非本轮边界".into());
                }
                rollback.insert(id);
            }
        }
        for w in typed {
            if w.layer != crate::topology::TopologyLayer::Fitted {
                return Err(w.message);
            }
            if let Some(ids) = w.edges {
                rollback.extend(ids.into_iter().filter(|id| active.contains(id)));
            }
        }
        if rollback.is_empty() {
            return Err("复核拒绝且无本轮回退见证".into());
        }
        for id in rollback {
            next.edges[id].fit = doc.edges[id].fit.clone();
            active.remove(&id);
        }
    }
    if !converged {
        return Err("曲线复核八轮未收敛".into());
    }
    // 原R5已合格且少段的结果保持；仅source5仍有至少4条L的边另试一次成熟候选。
    // 共用95s Scope与全阶段8次复核；原候选2M Work，额外候选另有一次2M，合计最多4M/边。
    if mature_extra_eligible(doc)? && proof_rounds < 8 {
        let mut replaced = BTreeMap::new();
        let mut additional = BTreeSet::new();
        for e in &mut next.edges {
            crate::optional_budget::check()?;
            let precision_tolerance = precision.candidate_tolerance(e, options)?;
            if (locks.contains(&e.id) && precision_tolerance.is_none())
                || e.fit
                    .segments
                    .iter()
                    .filter(|s| matches!(s, Segment::Line { .. }))
                    .take(4)
                    .count()
                    < 4
            {
                continue;
            }
            let mut hard = e
                .source_points
                .iter()
                .enumerate()
                .filter_map(|(i, &p)| shared.get(&key(p)).is_some_and(|v| v.1).then_some(i))
                .collect::<Vec<_>>();
            hard.extend(crate::continuity::hard_indices(
                doc.flat_profile.as_ref(),
                e.id,
                &e.source_points,
                e.closed,
            )?);
            hard.sort_unstable();
            hard.dedup();
            let proposal = crate::shared_tangent::schneider_candidate(
                &e.source_points,
                precision_tolerance.unwrap_or(e.fit.tolerance),
                &hard,
            );
            crate::optional_budget::check()?;
            match proposal {
                Ok(c) if c.fit.segments.len() < e.fit.segments.len() => {
                    eprintln!(
                        "Schneider共边{}候选 {}→{}段",
                        e.id,
                        e.fit.segments.len(),
                        c.fit.segments.len()
                    );
                    replaced.insert(e.id, std::mem::replace(&mut e.fit, c.fit));
                    additional.insert(e.id);
                }
                Ok(_) => {}
                Err(reason) if geometric_rejection(&reason) => {
                    eprintln!("Schneider共边{}未采用：{reason}", e.id);
                }
                Err(reason) => return Err(format!("Schneider共边{}失败：{reason}", e.id)),
            }
        }
        if !additional.is_empty() {
            let mut proven = false;
            for _ in proof_rounds..8 {
                let areas = crate::ring_area_rollback::changed_ring_witnesses(doc, &next)?;
                let typed =
                    crate::topology::fitted_conflicts_and_rings(&next).map_err(|e| e.message)?;
                crate::optional_budget::check()?;
                if areas.is_empty() && typed.is_empty() {
                    proven = true;
                    break;
                }
                let mut rollback = BTreeSet::new();
                for w in areas {
                    rollback.extend(
                        w.changed_edges
                            .into_iter()
                            .filter(|id| additional.contains(id)),
                    );
                }
                for w in typed {
                    if w.layer != crate::topology::TopologyLayer::Fitted {
                        return Err(w.message);
                    }
                    if let Some(ids) = w.edges {
                        rollback.extend(ids.into_iter().filter(|id| additional.contains(id)));
                    }
                }
                if rollback.is_empty() {
                    return Err("Schneider复核拒绝且无本轮回退见证".into());
                }
                for id in rollback {
                    next.edges[id].fit = replaced.remove(&id).ok_or("Schneider回退快照缺失")?;
                    additional.remove(&id);
                }
            }
            if !proven {
                return Err("曲线复核八轮未收敛".into());
            }
            eprintln!("Schneider原全部门采用{}条共边", additional.len());
            active.extend(additional);
        }
    }
    // 在退出线程预算前核实是否耗尽。最后原门在独立候选上完成，不能提交前半任务。
    crate::optional_budget::check()?;
    drop(scope);
    document::validate(&next)?;
    for id in &active {
        doc.edges[*id].fit =
            std::mem::replace(&mut next.edges[*id].fit, doc.edges[*id].fit.clone());
    }
    Ok(Summary {
        recipe: RECIPE,
        original_emit: original_total,
        reserved_emit: reserved,
        selected: selected.len(),
        applied: active.len(),
        source_approved: false,
        quality_accepted: false,
        product_approved: false,
    })
}

const RECIPE: &str = "source4-global-positive-only-native-expansion-budget-v1-unapproved";
struct Candidate {
    edge: usize,
    saved: usize,
    extra: usize,
    fit: crate::Fit,
}
#[derive(serde::Serialize)]
pub(crate) struct Summary {
    pub recipe: &'static str,
    pub original_emit: usize,
    pub reserved_emit: usize,
    pub selected: usize,
    pub applied: usize,
    pub source_approved: bool,
    pub quality_accepted: bool,
    pub product_approved: bool,
}
pub(crate) fn run(doc: &mut Document, o: &Options) -> Result<Summary, String> {
    attempt(doc, o, Duration::from_secs(95))
}
fn better(
    a: (usize, usize, usize),
    b: (usize, usize, usize),
) -> Result<std::cmp::Ordering, String> {
    use std::cmp::Ordering;
    match (a.2 == 0, b.2 == 0) {
        (true, false) => return Ok(Ordering::Less),
        (false, true) => return Ok(Ordering::Greater),
        (true, true) => return Ok(b.1.cmp(&a.1).then(a.0.cmp(&b.0))),
        _ => {}
    }
    let l = (a.1 as u128)
        .checked_mul(b.2 as u128)
        .ok_or("ratio overflow")?;
    let r = (b.1 as u128)
        .checked_mul(a.2 as u128)
        .ok_or("ratio overflow")?;
    Ok(r.cmp(&l).then(a.0.cmp(&b.0)))
}
/// 仅排序索引；比较错误在任何Fit写入前传播。
pub(crate) fn select(
    base: usize,
    c: &[(usize, usize, usize)],
) -> Result<(Vec<usize>, usize), String> {
    if base > 250000 || c.len() > 40000 {
        return Err("global original/count bound".into());
    }
    let mut order = (0..c.len()).collect::<Vec<_>>();
    let mut scratch = order.clone();
    let mut width = 1usize;
    while width < c.len() {
        crate::optional_budget::check()?;
        for start in (0..c.len()).step_by(width * 2) {
            let mid = (start + width).min(c.len());
            let end = (start + width * 2).min(c.len());
            let (mut a, mut b, mut k) = (start, mid, start);
            while a < mid || b < end {
                crate::optional_budget::check()?;
                if b == end
                    || (a < mid && better(c[order[a]], c[order[b]])? != std::cmp::Ordering::Greater)
                {
                    scratch[k] = order[a];
                    a += 1;
                } else {
                    scratch[k] = order[b];
                    b += 1;
                }
                k += 1;
            }
        }
        std::mem::swap(&mut order, &mut scratch);
        width = width.checked_mul(2).ok_or("sort width overflow")?;
    }
    let mut reserved = base;
    let mut chosen = Vec::new();
    for i in order {
        crate::optional_budget::check()?;
        let n = reserved
            .checked_add(c[i].2)
            .ok_or("global emit reservation overflow")?;
        if n <= 250000 {
            reserved = n;
            chosen.push(i);
        }
    }
    Ok((chosen, reserved))
}
