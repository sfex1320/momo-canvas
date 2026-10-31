//! 有界的源像素保留候选。只读同一次 upright/straight 解码和追踪；不改 Alpha。
use crate::document::{Document, Options, from_map};
use inkvec_trace::{
    ColorTrace, Rgba,
    planar::{self, PlanarMap},
};
use std::collections::{HashMap, HashSet};

const PIXELS: usize = 8_000_000;
const WEAK_PIXELS: usize = 1_000_000;
const GROUPS: usize = 4096;
const GRID_SEGMENTS: usize = 200_000;
const WORK: usize = 128_000_000;
const NEW_EDGE_POINTS: usize = 4096;

struct Budget(usize);
impl Budget {
    fn visit(&mut self, n: usize) -> Result<(), String> {
        self.0 = self.0.checked_add(n).ok_or("极低Alpha访问预算溢出")?;
        if self.0 > WORK {
            return Err("极低Alpha访问预算超限，未交付部分补全".into());
        }
        Ok(())
    }
}
fn allocated<T: Clone>(n: usize, value: T) -> Result<Vec<T>, String> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| "极低Alpha分配失败")?;
    v.resize(n, value);
    Ok(v)
}
#[derive(Clone)]
enum Source {
    Original(usize),
    Added([f32; 4]),
}
pub(super) struct Plan {
    labels: Vec<u16>,
    sources: Vec<Source>,
    work: Budget,
}
fn weak(a: f32) -> bool {
    a > 0. && a <= inkvec_trace::native::CLEAR_INK_ALPHA
}
fn rgba(image: &Rgba, i: usize) -> [f32; 4] {
    image.data[i * 4..i * 4 + 4].try_into().unwrap()
}
fn same(a: [f32; 4], b: [f32; 4], work: &mut Budget) -> Result<bool, String> {
    for k in 0..4 {
        work.visit(1)?;
        if a[k].to_bits() != b[k].to_bits() {
            return Ok(false);
        }
    }
    Ok(true)
}
fn exact_byte(p: [f32; 4], work: &mut Budget) -> Result<(), String> {
    for v in p {
        work.visit(1)?;
        if !v.is_finite()
            || !(0. ..=1.).contains(&v)
            || ((v * 255.).round() as u8 as f32 / 255.).to_bits() != v.to_bits()
        {
            return Err("极低Alpha补全暂仅支持精确8位RGBA；未量化浮点/16位/ICC来源".into());
        }
    }
    Ok(())
}
fn neighbours(i: usize, w: usize, h: usize) -> [Option<usize>; 4] {
    let (x, y) = (i % w, i / w);
    [
        x.checked_sub(1).map(|_| i - 1),
        (x + 1 < w).then_some(i + 1),
        y.checked_sub(1).map(|_| i - w),
        (y + 1 < h).then_some(i + w),
    ]
}
pub(super) fn plan(
    image: &Rgba,
    traced: &ColorTrace,
    locked: &[String],
    encoded: &[u8],
) -> Result<Option<Plan>, String> {
    let (w, h) = (image.width, image.height);
    let n = w.checked_mul(h).ok_or("极低Alpha尺寸溢出")?;
    if image.data.len() != n.checked_mul(4).ok_or("极低Alpha尺寸溢出")?
        || traced.labels.len() != n
        || traced.face_color.len() != traced.map.n_labels
    {
        return Err("极低Alpha输入数组不一致".into());
    }
    let mut work = Budget(0);
    let clear: Vec<_> = traced
        .face_color
        .iter()
        .map(|&c| traced.palette.alpha.get(c).copied() == Some(0.))
        .collect();
    let is_clear = |i: usize| {
        clear
            .get(traced.labels[i] as usize)
            .copied()
            .ok_or("极低Alpha来源标签越界")
    };
    let mut triggered = false;
    'scan: for i in 0..n {
        work.visit(1)?;
        let p = rgba(image, i);
        if !weak(p[3]) || !is_clear(i)? {
            continue;
        }
        let (x, y) = (i % w, i / w);
        if x == 0 || y == 0 || x + 1 >= w || y + 1 >= h {
            continue;
        }
        let mut seed = true;
        'patch: for yy in y - 1..=y + 1 {
            for xx in x - 1..=x + 1 {
                work.visit(1)?;
                let j = yy * w + xx;
                if !is_clear(j)? || !same(p, rgba(image, j), &mut work)? {
                    seed = false;
                    break 'patch;
                }
            }
        }
        if seed {
            triggered = true;
            break 'scan;
        }
    }
    if !triggered {
        return Ok(None);
    }
    if n > PIXELS {
        return Err("极低Alpha补全像素预算超限；未缩图".into());
    }
    if locked.iter().any(|s| matches!(s.len(), 5 | 9)) {
        return Err("极低Alpha保留与含Alpha锁色不能同时保证，本次不支持".into());
    }
    // 固定上游会把16位 DynamicImage 转成8位后再展开浮点；必须查原编码头，
    // 不能用“浮点恰可8位表示”冒充来源没有窄化。into_decoder只读格式/头部，
    // 不调用 read_image/from_decoder，不做第二次像素解码。
    use image::ImageDecoder;
    let decoder = image::ImageReader::new(std::io::Cursor::new(encoded))
        .with_guessed_format()
        .map_err(|e| e.to_string())?
        .into_decoder()
        .map_err(|e| e.to_string())?;
    let color = decoder.color_type();
    if color.bits_per_pixel() > u16::from(color.channel_count()) * 8 {
        return Err("极低Alpha补全暂仅支持原编码精确8位RGBA；16位/浮点来源未降精度交付".into());
    }
    drop(decoder);
    // 先计数、验证精确表示，之后才允许复制标签/分配队列。
    let mut weak_count = 0usize;
    for i in 0..n {
        work.visit(1)?;
        let p = rgba(image, i);
        if !weak(p[3]) {
            continue;
        }
        if !is_clear(i)? {
            return Err("极低Alpha支持区含非clear旧面，无法证明整次保留".into());
        }
        exact_byte(p, &mut work)?;
        weak_count = weak_count.checked_add(1).ok_or("极低Alpha计数溢出")?;
        if weak_count > WEAK_PIXELS {
            return Err("极低Alpha源支持像素预算超限".into());
        }
    }
    let max_faces = traced
        .map
        .n_labels
        .checked_add(GROUPS)
        .ok_or("极低Alpha面预算溢出")?
        .min(20_000);
    if traced.map.n_labels >= max_faces {
        return Err("极低Alpha面预算不足".into());
    }
    work.visit(n.checked_mul(3).ok_or("极低Alpha访问计数溢出")?)?;
    let mut labels = allocated(n, 0u16)?;
    work.visit(n)?;
    labels.copy_from_slice(&traced.labels);
    let mut seen = allocated(n, false)?;
    let mut queue: Vec<u32> = Vec::new();
    queue
        .try_reserve_exact(weak_count)
        .map_err(|_| "极低Alpha队列分配失败")?;
    let mut sources: Vec<_> = (0..traced.map.n_labels).map(Source::Original).collect();
    sources
        .try_reserve_exact(max_faces - sources.len())
        .map_err(|_| "极低Alpha面分配失败")?;
    for start in 0..n {
        work.visit(1)?;
        if seen[start] || !weak(rgba(image, start)[3]) {
            continue;
        }
        if sources.len() >= max_faces {
            return Err("极低Alpha连通组/面预算超限".into());
        }
        let color = rgba(image, start);
        let label = u16::try_from(sources.len()).map_err(|_| "极低Alpha标签溢出")?;
        queue.clear();
        queue.push(u32::try_from(start).map_err(|_| "极低Alpha索引溢出")?);
        seen[start] = true;
        let mut head = 0;
        while head < queue.len() {
            work.visit(1)?;
            let i = queue[head] as usize;
            head += 1;
            labels[i] = label;
            for j in neighbours(i, w, h) {
                work.visit(1)?;
                let Some(j) = j else {
                    continue;
                };
                if seen[j] || !weak(rgba(image, j)[3]) || !same(color, rgba(image, j), &mut work)? {
                    continue;
                }
                seen[j] = true;
                if queue.len() >= weak_count {
                    return Err("极低Alpha队列计数不一致".into());
                }
                queue.push(u32::try_from(j).map_err(|_| "极低Alpha索引溢出")?);
            }
        }
        sources.push(Source::Added(color));
    }
    work.visit(
        sources
            .len()
            .checked_mul(3)
            .ok_or("极低Alpha访问计数溢出")?,
    )?;
    let mut used = allocated(sources.len(), false)?;
    for &id in &labels {
        work.visit(1)?;
        *used.get_mut(id as usize).ok_or("极低Alpha标签越界")? = true;
    }
    let mut remap = allocated(sources.len(), 0u16)?;
    let mut compact = Vec::new();
    compact
        .try_reserve_exact(sources.len())
        .map_err(|_| "极低Alpha映射分配失败")?;
    for (id, s) in sources.into_iter().enumerate() {
        work.visit(1)?;
        if used[id] {
            remap[id] = compact.len() as u16;
            compact.push(s);
        }
    }
    for id in &mut labels {
        work.visit(1)?;
        *id = remap[*id as usize];
    }
    // dual_segments 在 build 前的有界等价计数；包含画框，不能只统计新增区域。
    let mut segments = 0usize;
    for i in 0..n {
        work.visit(1)?;
        let (x, y) = (i % w, i / w);
        for boundary in [
            x == 0,
            y == 0,
            x + 1 == w || labels[i] != labels[i + 1],
            y + 1 == h || labels[i] != labels[i + w],
        ] {
            work.visit(1)?;
            if boundary {
                segments += 1;
                if segments > GRID_SEGMENTS {
                    return Err("极低Alpha网格段预算超限，未构建大图".into());
                }
            }
        }
    }
    Ok(Some(Plan {
        labels,
        sources: compact,
        work,
    }))
}
pub(super) fn snapshot(plan: &mut Plan, map: &PlanarMap) -> Result<PlanarMap, String> {
    plan.work.visit(map.edges.len())?;
    let count = map.edges.iter().try_fold(0usize, |sum, e| {
        sum.checked_add(e.points.len())
            .ok_or("极低Alpha旧点预算溢出")
    })?;
    if count > GRID_SEGMENTS || map.edges.len() > 40_000 {
        return Err("极低Alpha旧测量点预算超限".into());
    }
    plan.work
        .visit(count.checked_mul(3).ok_or("极低Alpha旧点访问预算溢出")?)?;
    Ok(map.clone())
}
#[derive(Clone, Copy)]
struct GridSegment {
    edge: usize,
    from: usize,
    to: usize,
    a: u32,
    b: u32,
}
fn vertex(p: inkvec_core::Point, w: usize, h: usize) -> Result<u32, String> {
    let (x, y) = (p.x + 0.5, p.y + 0.5);
    if x != x.round() || y != y.round() || x < 0. || y < 0. || x > w as f64 || y > h as f64 {
        return Err("极低Alpha原像素格身份不明确".into());
    }
    u32::try_from(y as usize * (w + 1) + x as usize).map_err(|_| "极低Alpha网格索引溢出".into())
}
fn key(a: u32, b: u32) -> (u32, u32) {
    if a < b { (a, b) } else { (b, a) }
}
fn segments(edge: &inkvec_trace::planar::Edge) -> usize {
    edge.points.len() - usize::from(!edge.closed)
}

pub(super) fn apply(
    mut plan: Plan,
    raw: &PlanarMap,
    refined: &PlanarMap,
    base: &Document,
    old_fills: &[(String, f64)],
    options: &Options,
    choose: impl Fn([f32; 3], f64) -> (String, f64),
) -> Result<Document, String> {
    let (w, h) = (raw.width, raw.height);
    if raw.edges.len() != refined.edges.len() || raw.edges.len() != base.edges.len() {
        return Err("极低Alpha旧边数组不一致".into());
    }
    plan.work.visit(plan.sources.len())?;
    let fills: Vec<_> = plan
        .sources
        .iter()
        .map(|s| match s {
            Source::Original(id) => old_fills.get(*id).cloned().ok_or("极低Alpha旧填充缺失"),
            Source::Added(p) => Ok(choose([p[0], p[1], p[2]], f64::from(p[3]))),
        })
        .collect::<Result<_, _>>()?;
    let mut map = planar::build(&plan.labels, w, h, fills.len());
    if map.edges.len() > 40_000 {
        return Err("极低Alpha共边预算超限".into());
    }
    let reserved = |label: u16| matches!(plan.sources.get(label as usize), Some(Source::Added(_)));
    let mut nodes = HashSet::new();
    nodes
        .try_reserve(
            map.edges
                .len()
                .checked_mul(2)
                .ok_or("极低Alpha节点预算溢出")?,
        )
        .map_err(|_| "极低Alpha节点分配失败")?;
    for edge in &map.edges {
        plan.work.visit(1)?;
        if (reserved(edge.left) || reserved(edge.right)) && !edge.closed {
            nodes.insert(edge.start_node);
            nodes.insert(edge.end_node);
        }
    }
    plan.work.visit(raw.edges.len())?;
    let total = raw.edges.iter().map(segments).sum::<usize>();
    if total > GRID_SEGMENTS {
        return Err("极低Alpha旧网格段预算超限".into());
    }
    let mut index: HashMap<(u32, u32), GridSegment> = HashMap::new();
    index
        .try_reserve(total)
        .map_err(|_| "极低Alpha网格索引分配失败")?;
    for (ei, edge) in raw.edges.iter().enumerate() {
        plan.work.visit(1)?;
        for i in 0..segments(edge) {
            plan.work.visit(1)?;
            let j = (i + 1) % edge.points.len();
            let (a, b) = (vertex(edge.points[i], w, h)?, vertex(edge.points[j], w, h)?);
            if index
                .insert(
                    key(a, b),
                    GridSegment {
                        edge: ei,
                        from: i,
                        to: j,
                        a,
                        b,
                    },
                )
                .is_some()
            {
                return Err("极低Alpha旧网格段归属非唯一".into());
            }
        }
    }
    let parent = |id: u16| match plan.sources.get(id as usize) {
        Some(Source::Original(id)) => *id as u16,
        _ => u16::MAX,
    };
    let mut exact = allocated(map.edges.len(), None)?;
    let mut frozen = allocated(map.edges.len(), false)?;
    for (ei, edge) in map.edges.iter_mut().enumerate() {
        plan.work.visit(1)?;
        if reserved(edge.left) || reserved(edge.right) {
            if edge.points.len() > NEW_EDGE_POINTS {
                return Err("极低Alpha单条保留折线点预算超限".into());
            }
            frozen[ei] = true;
            continue;
        }
        let mut old_id = None;
        let mut positions = Vec::new();
        positions
            .try_reserve_exact(edge.points.len() + 1)
            .map_err(|_| "极低Alpha边归属分配失败")?;
        for i in 0..segments(edge) {
            plan.work.visit(1)?;
            let j = (i + 1) % edge.points.len();
            let (a, b) = (vertex(edge.points[i], w, h)?, vertex(edge.points[j], w, h)?);
            let s = index
                .get(&key(a, b))
                .ok_or("极低Alpha非关联边出现无归属新段")?;
            let forward = a == s.a && b == s.b;
            let (from, to) = if forward {
                (s.from, s.to)
            } else {
                (s.to, s.from)
            };
            if old_id.is_some_and(|id| id != s.edge) || positions.last().is_some_and(|&p| p != from)
            {
                return Err("极低Alpha旧点链跨边/顺序不明确，已拒绝".into());
            }
            let old = &raw.edges[s.edge];
            let (left, right) = if forward {
                (old.left, old.right)
            } else {
                (old.right, old.left)
            };
            if (parent(edge.left), parent(edge.right)) != (left, right) {
                return Err("极低Alpha旧边左右面归属不一致".into());
            }
            if old_id.is_none() {
                old_id = Some(s.edge);
                positions.push(from);
            }
            positions.push(to);
        }
        if edge.closed {
            positions.pop();
        }
        let oi = old_id.ok_or("极低Alpha旧边为空")?;
        let old = &raw.edges[oi];
        let moved = &refined.edges[oi];
        if moved.points.len() != old.points.len() || moved.sigma.len() != old.points.len() {
            return Err("极低Alpha旧求解删点，无法证明原格段精确复用".into());
        }
        plan.work.visit(edge.points.len().max(old.points.len()))?;
        let whole = edge.closed == old.closed && edge.points == old.points;
        let associated =
            !edge.closed && (nodes.contains(&edge.start_node) || nodes.contains(&edge.end_node));
        if !whole && !associated {
            return Err("极低Alpha无关边不再一一匹配，已拒绝".into());
        }
        let first = edge.points[0];
        let last = *edge.points.last().ok_or("极低Alpha空边")?;
        for (i, &p) in positions.iter().enumerate() {
            plan.work.visit(1)?;
            edge.points[i] = moved.points[p];
            edge.sigma[i] = moved.sigma[p];
        }
        if associated {
            if nodes.contains(&edge.start_node) {
                edge.points[0] = first;
                edge.sigma[0] = 0.5;
            }
            if nodes.contains(&edge.end_node) {
                let i = edge.points.len() - 1;
                edge.points[i] = last;
                edge.sigma[i] = 0.5;
            }
        } else {
            exact[ei] = Some(oi);
        }
    }
    let mut doc = from_map(&map, &fills, options)?;
    let mut fallback = allocated(doc.edges.len(), false)?;
    for &id in &doc.fallback_edges {
        plan.work.visit(1)?;
        *fallback.get_mut(id).ok_or("极低Alpha回退索引缺失")? = true;
    }
    let mut old_fallback = allocated(base.edges.len(), false)?;
    for &id in &base.fallback_edges {
        plan.work.visit(1)?;
        *old_fallback.get_mut(id).ok_or("极低Alpha旧回退索引缺失")? = true;
    }
    for (ei, edge) in doc.edges.iter_mut().enumerate() {
        plan.work.visit(1)?;
        if let Some(oi) = exact[ei] {
            plan.work
                .visit(base.edges[oi].source_points.len() + base.edges[oi].fit.segments.len())?;
            edge.source_points.clone_from(&base.edges[oi].source_points);
            edge.fit = base.edges[oi].fit.clone();
            fallback[ei] = old_fallback[oi];
        } else if frozen[ei] {
            plan.work.visit(edge.source_points.len())?;
            edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
            // fallbackEdges当前专指from_map拓扑回退；主动保原格不是拓扑失败。
            // 保留已有真实回退标志，不伪造main.rs会对用户报告的失败原因。
        }
    }
    doc.fallback_edges.clear();
    for (id, is_fallback) in fallback.into_iter().enumerate() {
        plan.work.visit(1)?;
        if is_fallback {
            doc.fallback_edges.push(id);
        }
    }
    // 原完整独立误差/拓扑预算验证，不因保留折线而降低门槛。
    crate::document::export_svg(&doc)?;
    Ok(doc)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_inner_visit_exhausts_the_same_budget() {
        let mut b = Budget(WORK - 4);
        assert!(same([0.; 4], [0.; 4], &mut b).unwrap());
        assert!(b.visit(1).is_err());
    }
    #[test]
    fn representation_guard_does_not_quantize_non_eight_bit_sources() {
        let mut b = Budget(0);
        assert!(exact_byte([0.25, 0., 0., 1. / 255.], &mut b).is_err());
        assert!(exact_byte([64f32 / 255., 0., 0., 1. / 255.], &mut b).is_ok());
    }
}
