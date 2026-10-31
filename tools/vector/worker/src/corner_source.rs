//! 原字节可复算的局部尖角测量。保留旧测量与替换范围，不能把改后的轮廓当原设计真值。
use crate::{
    Point,
    corner_recovery::{self, CornerEvidence, CoverageReport, ProtectedRect},
    document::{self, Document, Options},
};
use serde::{Deserialize, Serialize};

const WORK: usize = 16_000_000;
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EdgeRecovery {
    pub edge: usize,
    pub original_points: Vec<Point>,
    pub rotation: usize,
    pub start: usize,
    pub end: usize,
    pub report: usize,
    pub candidate: usize,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CornerAuthority {
    pub version: u8,
    pub protected_regions: Vec<ProtectedRect>,
    pub reports: Vec<CoverageReport>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub local_reports: Vec<crate::corner_coverage::LocalCoverageReport>,
    pub edges: Vec<EdgeRecovery>,
}
fn oriented(p: Point, c: &CornerEvidence, width: usize, height: usize) -> (f64, f64) {
    let (u, v, n) = if c.axis == 0 {
        (p.x, p.y, width)
    } else {
        (p.y, p.x, height)
    };
    (if c.direction > 0 { u } else { n as f64 - u }, v)
}
fn rotate(points: &[Point], closed: bool, rotation: usize) -> Result<Vec<Point>, String> {
    if points.len() < 3 || (!closed && rotation != 0) {
        return Err("尖角测量基线或旋转不合法".into());
    }
    if !closed {
        return Ok(points.to_vec());
    }
    if points.first() != points.last() || rotation >= points.len() - 1 {
        return Err("闭环尖角基线不合法".into());
    }
    let n = points.len() - 1;
    let mut next = (0..n)
        .map(|i| points[(i + rotation) % n])
        .collect::<Vec<_>>();
    next.push(next[0]);
    Ok(next)
}
fn reconstruct(
    record: &EdgeRecovery,
    c: &CornerEvidence,
    closed: bool,
) -> Result<Vec<Point>, String> {
    let points = rotate(&record.original_points, closed, record.rotation)?;
    if record.end >= points.len() || record.start >= record.end || record.end - record.start < 2 {
        return Err("尖角替换范围不合法".into());
    }
    let mut next = points[..=record.start].to_vec();
    next.push(Point {
        x: c.tip.x,
        y: c.tip.y,
    });
    next.extend_from_slice(&points[record.end..]);
    Ok(next)
}
fn key(p: Point) -> (u64, u64) {
    (
        if p.x == 0. { 0 } else { p.x.to_bits() },
        if p.y == 0. { 0 } else { p.y.to_bits() },
    )
}
struct Ownership {
    nodes: std::collections::HashMap<u32, usize>,
    contacts: std::collections::HashSet<(u64, u64)>,
}
impl Ownership {
    fn new(doc: &Document) -> Option<Self> {
        let mut nodes = std::collections::HashMap::new();
        let mut first = std::collections::HashMap::new();
        let mut contacts = std::collections::HashSet::new();
        let mut visits = 0usize;
        for edge in &doc.edges {
            if edge.source_points.is_empty() {
                return None;
            }
            for node in if edge.start_node == edge.end_node {
                vec![edge.start_node]
            } else {
                vec![edge.start_node, edge.end_node]
            } {
                *nodes.entry(node).or_insert(0) += 1;
            }
            let mut local = std::collections::HashSet::new();
            let n = edge.source_points.len()
                - usize::from(
                    edge.closed && edge.source_points.first() == edge.source_points.last(),
                );
            for &point in &edge.source_points[..n] {
                visits += 1;
                if visits > 1_000_000 || !point.x.is_finite() || !point.y.is_finite() {
                    return None;
                }
                let k = key(point);
                if !local.insert(k) || first.insert(k, edge.id).is_some_and(|id| id != edge.id) {
                    contacts.insert(k);
                }
            }
        }
        Some(Self { nodes, contacts })
    }
}
fn face_ink(doc: &Document, id: Option<usize>) -> Option<[u8; 3]> {
    let face = doc.faces.get(id?)?;
    let fill = &face.fill;
    if face.opacity != 1.
        || fill.len() != 7
        || !fill.starts_with('#')
        || !fill[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    let mut rgb = [0; 3];
    for i in 0..3 {
        rgb[i] = u8::from_str_radix(&fill[1 + 2 * i..3 + 2 * i], 16).ok()?;
    }
    Some(rgb)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::{Face, Reference, SharedEdge};
    pub(super) fn contact_fixture() -> (Document, CoverageReport, Vec<u8>) {
        let bytes = std::fs::read(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("tests/fixtures/corner/base/band-s-corners.png"),
        )
        .unwrap();
        let report = corner_recovery::propose_png(&bytes, [[0; 3], [255; 3]], &[], WORK).unwrap();
        let c = &report.candidates[0];
        let upper = |x: f64| c.arms[0].slope * x + c.arms[0].intercept;
        let lower = |x: f64| c.arms[1].slope * x + c.arms[1].intercept;
        let mid = |x: f64| (upper(x) + lower(x)) * 0.5;
        let contact = Point {
            x: 15.,
            y: mid(15.),
        };
        let outer = vec![
            contact,
            Point {
                x: 20.,
                y: upper(20.),
            },
            Point {
                x: 35.,
                y: mid(35.),
            },
            Point {
                x: 20.,
                y: lower(20.),
            },
            contact,
        ];
        let small = vec![
            contact,
            Point {
                x: 16.,
                y: contact.y,
            },
            Point {
                x: 15.5,
                y: contact.y - 0.04,
            },
            contact,
        ];
        let frame = vec![
            Point { x: 0., y: 0. },
            Point { x: 160., y: 0. },
            Point { x: 160., y: 128. },
            Point { x: 0., y: 128. },
            Point { x: 0., y: 0. },
        ];
        let edges = [outer, small, frame]
            .into_iter()
            .enumerate()
            .map(|(id, source)| SharedEdge {
                id,
                left: Some(id),
                right: if id < 2 { Some(2) } else { None },
                start_node: id as u32,
                end_node: id as u32,
                closed: true,
                fit: crate::constrained_fit(&source, 0.5, &(0..source.len()).collect::<Vec<_>>())
                    .unwrap(),
                source_points: source,
            })
            .collect();
        let face = |id, fill: &str, rings| Face {
            id,
            fill: fill.into(),
            opacity: 1.,
            rings,
        };
        let reference = |edge, reverse| Reference { edge, reverse };
        let faces = vec![
            face(0, "#000000", vec![vec![reference(0, false)]]),
            face(1, "#ff0000", vec![vec![reference(1, false)]]),
            face(
                2,
                "#ffffff",
                vec![
                    vec![reference(2, false)],
                    vec![reference(0, true)],
                    vec![reference(1, true)],
                ],
            ),
        ];
        let doc = Document {
            schema_version: 1,
            source_hash: Some(report.source_sha256.clone()),
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: Some(crate::flat_logo::FlatProfile::new(3).unwrap()),
            width: 160,
            height: 128,
            generation: 0,
            edges,
            faces,
        };
        (doc, report, bytes)
    }
    #[test]
    fn physical_contact_with_different_node_cannot_disappear_during_closed_rotation() {
        let (doc, report, bytes) = contact_fixture();
        document::validate(&doc).unwrap();
        let before = serde_json::to_vec(&doc).unwrap();
        let contact = doc.edges[0].source_points[0];
        let ownership = Ownership::new(&doc).unwrap();
        assert!(ownership.contacts.contains(&key(contact)));
        assert!(association(&doc, &report.candidates[0], report.inks, &ownership).is_none());
        let mut next = doc.clone();
        apply(
            &mut next,
            &bytes,
            &Options {
                tolerance: 0.5,
                protect_details: true,
                protected_regions: vec![],
            },
            &[report.inks],
        );
        assert_eq!(
            serde_json::to_vec(&next).unwrap(),
            before,
            "完整合法原doc必须逐值保留，不得靠新source自证已丢的接点"
        );
    }
    #[test]
    fn wrong_ink_pair_and_empty_or_repeated_source_are_rejected_before_association() {
        let (mut doc, report, _) = contact_fixture();
        doc.edges.remove(1);
        doc.edges[1].id = 1; // 只检查关联前置条件，不交付此隔离变体。
        let ownership = Ownership::new(&doc).unwrap();
        assert!(
            association(
                &doc,
                &report.candidates[0],
                [[255, 0, 0], [255; 3]],
                &ownership
            )
            .is_none()
        );
        doc.edges[0].source_points.clear();
        assert!(Ownership::new(&doc).is_none());
    }
}
fn association(
    doc: &Document,
    c: &CornerEvidence,
    inks: [[u8; 3]; 2],
    ownership: &Ownership,
) -> Option<(usize, usize, usize, usize)> {
    association_inner(doc, c, inks, ownership, None)
}
fn association_inner(
    doc: &Document,
    c: &CornerEvidence,
    inks: [[u8; 3]; 2],
    ownership: &Ownership,
    materials: Option<[u16; 2]>,
) -> Option<(usize, usize, usize, usize)> {
    let mut found = None;
    let low = c.training_columns[0][0] as f64 + 2.;
    let high = c.training_columns[0][1] as f64 - 2.;
    let tip = oriented(
        Point {
            x: c.tip.x,
            y: c.tip.y,
        },
        c,
        doc.width,
        doc.height,
    )
    .0;
    let mut visits = 0usize;
    for edge in &doc.edges {
        // 接触节点不移动；闭环仅允许没有其它边引用的任意起点重新选缝。
        if let Some(pair) = materials {
            let Some(a) = doc
                .flat_profile
                .as_ref()
                .and_then(|p| p.continuity_authority.as_ref())
            else {
                continue;
            };
            let (Some(l), Some(r)) = (
                edge.left.and_then(|i| a.new_face_to_ink.get(i)),
                edge.right.and_then(|i| a.new_face_to_ink.get(i)),
            ) else {
                continue;
            };
            if !((*l == pair[0] && *r == pair[1]) || (*l == pair[1] && *r == pair[0])) {
                continue;
            }
        } else {
            let (Some(a), Some(b)) = (face_ink(doc, edge.left), face_ink(doc, edge.right)) else {
                continue;
            };
            if !((a == inks[0] && b == inks[1]) || (a == inks[1] && b == inks[0])) {
                continue;
            }
        }
        let can_rotate = edge.closed
            && edge.start_node == edge.end_node
            && ownership.nodes.get(&edge.start_node) == Some(&1)
            && !edge
                .source_points
                .iter()
                .any(|p| ownership.contacts.contains(&key(*p)));
        let mut anchors = [None, None];
        let mut distances = [f64::INFINITY; 2];
        for (i, &point) in edge.source_points.iter().enumerate() {
            visits += 1;
            if visits > 1_000_000 {
                return None;
            }
            let (u, v) = oriented(point, c, doc.width, doc.height);
            if u < low || u > high {
                continue;
            }
            for side in 0..2 {
                let arm = &c.arms[side];
                let d =
                    (v - arm.slope * u - arm.intercept).abs() / (1. + arm.slope * arm.slope).sqrt();
                if d <= 0.25 && d < distances[side] {
                    distances[side] = d;
                    anchors[side] = Some(i)
                }
            }
        }
        let [Some(a), Some(b)] = anchors else {
            continue;
        };
        if a == b {
            continue;
        }
        let rotations = if can_rotate { vec![a, b] } else { vec![0] };
        let mut edge_match = None;
        for rotation in rotations {
            let points = rotate(&edge.source_points, edge.closed, rotation).ok()?;
            let n = edge.source_points.len() - usize::from(edge.closed);
            let ia = if edge.closed {
                (a + n - rotation) % n
            } else {
                a
            };
            let ib = if edge.closed {
                (b + n - rotation) % n
            } else {
                b
            };
            let (start, end) = (ia.min(ib), ia.max(ib));
            if end - start < 2 || end - start > 128 {
                continue;
            }
            let span = &points[start..=end];
            if span[1..span.len() - 1]
                .iter()
                .any(|p| ownership.contacts.contains(&key(*p)))
            {
                continue;
            }
            let mut minimum = f64::INFINITY;
            if span.iter().all(|&p| {
                let (u, v) = oriented(p, c, doc.width, doc.height);
                minimum = minimum.min(u);
                let upper = c.arms[0].slope * u + c.arms[0].intercept;
                let lower = c.arms[1].slope * u + c.arms[1].intercept;
                u >= tip - 0.5 && u <= high + 0.5 && v >= upper - 0.5 && v <= lower + 0.5
            }) && minimum - tip <= 8.
                && minimum >= tip - 0.5
            {
                edge_match = Some((edge.id, rotation, start, end));
                break;
            }
        }
        if let Some(value) = edge_match {
            if found.is_some() {
                return None;
            } // 不用最近边消解歧义。
            found = Some(value)
        }
    }
    found
}
pub(crate) fn base_points<'a>(
    profile: &'a crate::flat_logo::FlatProfile,
    id: usize,
    current: &'a [Point],
) -> &'a [Point] {
    profile
        .corner_authority
        .as_ref()
        .and_then(|a| a.edges.iter().find(|e| e.edge == id))
        .map_or(current, |e| e.original_points.as_slice())
}
pub(crate) fn validate(doc: &Document, authority: &CornerAuthority) -> Result<(), String> {
    if authority.version == 2 {
        return validate_local(doc, authority);
    }
    if authority.version != 1
        || !authority.local_reports.is_empty()
        || authority.reports.is_empty()
        || authority.reports.len() > 4
        || authority.edges.is_empty()
        || authority.edges.len() > 64
        || authority.protected_regions.len() > 256
    {
        return Err("尖角测量记录版本或预算不合法".into());
    }
    let count = authority
        .edges
        .iter()
        .try_fold(0usize, |n, e| n.checked_add(e.original_points.len()))
        .ok_or("尖角旧测量计数溢出")?;
    if count > 1_000_000 {
        return Err("尖角旧测量超过预算".into());
    }
    let mut seen = std::collections::BTreeSet::new();
    for record in &authority.edges {
        if record.edge >= doc.edges.len() || !seen.insert(record.edge) {
            return Err("尖角旧边不存在或重复".into());
        }
    }
    let mut before = doc.clone();
    for old in &authority.edges {
        before.edges[old.edge].source_points = old.original_points.clone()
    }
    let ownership = Ownership::new(&before).ok_or("尖角原接点索引超过预算")?;
    for record in &authority.edges {
        let edge = doc.edges.get(record.edge).ok_or("尖角记录边不存在")?;
        let report = authority
            .reports
            .get(record.report)
            .ok_or("尖角证据不存在")?;
        let candidate = report
            .candidates
            .get(record.candidate)
            .ok_or("尖角候选不存在")?;
        if report.source_sha256 != doc.source_hash.as_deref().unwrap_or("")
            || report.width != doc.width
            || report.height != doc.height
            || record.original_points.iter().any(|p| {
                !p.x.is_finite()
                    || !p.y.is_finite()
                    || p.x < 0.
                    || p.y < 0.
                    || p.x > doc.width as f64
                    || p.y > doc.height as f64
            })
        {
            return Err("尖角旧测量/来源不合法".into());
        }
        continuity_span_clear(doc.flat_profile.as_ref(), record, edge.closed, &ownership)?;
        if reconstruct(record, candidate, edge.closed)? != edge.source_points {
            return Err("尖角替换改变了声明范围之外的测量".into());
        }
        // 从保留的完整旧图重新关联，不能用任意边/小点充当两个相连的臂。
        if association(&before, candidate, report.inks, &ownership)
            != Some((record.edge, record.rotation, record.start, record.end))
        {
            return Err("尖角与原轮廓的连续双臂关联不一致".into());
        }
    }
    Ok(())
}
pub(crate) fn verify_source(doc: &Document, bytes: &[u8]) -> Result<(), String> {
    if let Some(a) = doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.corner_authority.as_ref())
    {
        validate(doc, a)?;
        if a.version == 2 {
            return crate::corner_coverage::verify(
                doc,
                bytes,
                &a.protected_regions,
                &a.local_reports,
            );
        }
        for report in &a.reports {
            corner_recovery::verify_from_source(
                bytes,
                report.inks,
                &a.protected_regions,
                WORK,
                report,
            )?;
        }
    }
    Ok(())
}
/// 可选步骤：任何候选不合格只撤回本候选，不破坏已合格的整图。
pub(crate) fn apply(
    doc: &mut Document,
    bytes: &[u8],
    options: &Options,
    ink_pairs: &[[[u8; 3]; 2]],
) {
    if doc.flat_profile.is_none() || !options.protect_details {
        return;
    }
    let base = doc.clone();
    let micro = match crate::micro_ring_guard::protected_micro_edges(&base, options.protect_details)
    {
        Ok(value) => value,
        Err(error) => {
            eprintln!("CORNER detail preflight refused: {error}");
            return;
        }
    };
    let Some(ownership) = Ownership::new(&base) else {
        return;
    };
    let protected = options
        .protected_regions
        .iter()
        .map(|r| ProtectedRect {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        })
        .collect::<Vec<_>>();
    for &inks in ink_pairs.iter().take(4) {
        let report = match corner_recovery::propose_png(bytes, inks, &protected, WORK) {
            Ok(v) => v,
            Err(e) => {
                eprintln!("CORNER pair={inks:?} error={e}");
                continue;
            }
        };
        eprintln!(
            "CORNER pair={inks:?} candidates={}",
            report.candidates.len()
        );
        if report.candidates.is_empty() {
            continue;
        }
        for candidate in 0..report.candidates.len() {
            let profile = doc.flat_profile.as_ref().unwrap();
            if profile
                .corner_authority
                .as_ref()
                .is_some_and(|a| a.edges.len() >= 64 || a.reports.len() >= 4)
            {
                return;
            }
            let Some((id, rotation, start, end)) =
                association(&base, &report.candidates[candidate], inks, &ownership)
            else {
                eprintln!("CORNER association refused");
                continue;
            };
            if micro.contains(&id) {
                continue;
            }
            if profile
                .corner_authority
                .as_ref()
                .is_some_and(|a| a.edges.iter().any(|e| e.edge == id))
            {
                continue;
            }
            let mut next = doc.clone();
            let mut authority = profile.corner_authority.clone().unwrap_or(CornerAuthority {
                version: 1,
                protected_regions: protected.clone(),
                reports: vec![],
                local_reports: vec![],
                edges: vec![],
            });
            let record = EdgeRecovery {
                edge: id,
                original_points: doc.edges[id].source_points.clone(),
                rotation,
                start,
                end,
                report: authority.reports.len(),
                candidate,
            };
            if continuity_span_clear(Some(profile), &record, doc.edges[id].closed, &ownership)
                .is_err()
            {
                continue;
            }
            let Ok(points) =
                reconstruct(&record, &report.candidates[candidate], doc.edges[id].closed)
            else {
                continue;
            };
            next.edges[id].source_points = points;
            authority.reports.push(report.clone());
            authority.edges.push(record);
            let profile = next.flat_profile.as_mut().unwrap();
            profile.version = profile.version.max(2);
            profile.corner_authority = Some(authority);
            let Ok(hard) = crate::continuity::hard_indices(
                next.flat_profile.as_ref(),
                id,
                &next.edges[id].source_points,
                next.edges[id].closed,
            ) else {
                continue;
            };
            let Ok(fit) =
                document::edge_fit_with_hard(&next.edges[id].source_points, options, &hard)
            else {
                continue;
            };
            next.edges[id].fit = fit;
            crate::continuity::seal_final_source(&mut next);
            if document::validate(&next).is_err() {
                // 新尖端使旧整边拟合不合格时，仅对这一边保留新测量折线再执行原全图门。
                let Ok(polyline) = crate::preserve_polyline(
                    &next.edges[id].source_points,
                    next.edges[id].fit.tolerance,
                ) else {
                    continue;
                };
                next.edges[id].fit = polyline;
                if !next.fallback_edges.contains(&id) {
                    next.fallback_edges.push(id);
                    next.fallback_edges.sort_unstable()
                }
            }
            match document::validate(&next) {
                Ok(()) => {
                    document::optimize_flat_fallbacks(&mut next, options);
                    match corner_detail_guard(&base, &next, id, &micro) {
                        Ok(()) => *doc = next,
                        Err(error) => eprintln!("CORNER detail refused: {error}"),
                    }
                }
                Err(e) => eprintln!("CORNER doc rejected {e}"),
            }
        }
    }
}

/// 原authority索引不变；按rotation/splice解析当前保留点，不搜索同坐标或最近点。
pub(crate) fn retained_indices(
    record: &EdgeRecovery,
    closed: bool,
    index: usize,
    current: &[Point],
) -> Result<Vec<usize>, String> {
    crate::optional_budget::check()?;
    let len = record.original_points.len();
    if !(3..=100_000).contains(&len)
        || current.len() > 100_000
        || index >= len
        || record.start >= record.end
        || record.end >= len
        || !(2..=128).contains(&(record.end - record.start))
    {
        return Err("尖角anchor索引或跨度预算不合法".into());
    }
    let n = len - usize::from(closed);
    if (!closed && record.rotation != 0)
        || record.rotation >= n
        || (closed && record.original_points.first() != record.original_points.last())
    {
        return Err("尖角anchor闭环或rotation不合法".into());
    }
    let expected = len
        .checked_sub(record.end - record.start - 1)
        .and_then(|v| v.checked_add(1))
        .ok_or("尖角anchor新长度溢出")?;
    if current.len() != expected {
        return Err("尖角anchor当前点数不符合splice".into());
    }
    let r = if closed {
        (index % n + n - record.rotation) % n
    } else {
        index
    };
    let positions = if closed && r == 0 {
        vec![0, n]
    } else {
        vec![r]
    };
    if positions
        .iter()
        .any(|&i| i >= record.start && i <= record.end)
    {
        return Err("尖角替换跨度包含连续性anchor，拒绝候选".into());
    }
    let original = record.original_points[index];
    if !original.x.is_finite() || !original.y.is_finite() {
        return Err("尖角anchor原点非有限".into());
    }
    let mut result = Vec::with_capacity(2);
    for i in positions {
        let next = if i < record.start {
            i
        } else {
            i.checked_add(record.start)
                .and_then(|v| v.checked_add(2))
                .and_then(|v| v.checked_sub(record.end))
                .ok_or("尖角anchor偏移溢出")?
        };
        if current.get(next) != Some(&original) {
            return Err("尖角anchor并未精确保留原点".into());
        }
        result.push(next);
    }
    result.sort_unstable();
    result.dedup();
    Ok(result)
}
/// v3协调禁止替换span（含边界）含真实接点；旧无continuity路线不变。
fn continuity_span_clear(
    profile: Option<&crate::flat_logo::FlatProfile>,
    record: &EdgeRecovery,
    closed: bool,
    ownership: &Ownership,
) -> Result<(), String> {
    if profile
        .and_then(|p| p.continuity_authority.as_ref())
        .is_none()
    {
        return Ok(());
    }
    let len = record.original_points.len();
    if !(3..=100_000).contains(&len)
        || record.start >= record.end
        || record.end >= len
        || !(2..=128).contains(&(record.end - record.start))
    {
        return Err("尖角接点跨度预算不合法".into());
    }
    let n = len - usize::from(closed);
    if record.rotation >= n
        || (!closed && record.rotation != 0)
        || (closed && record.original_points.first() != record.original_points.last())
    {
        return Err("尖角接点rotation不合法".into());
    }
    for i in record.start..=record.end {
        crate::optional_budget::check()?;
        let j = if closed { (i + record.rotation) % n } else { i };
        if ownership.contacts.contains(&key(record.original_points[j])) {
            return Err("尖角替换跨度包含原共享接点，拒绝候选".into());
        }
    }
    Ok(())
}
#[cfg(test)]
#[path = "corner_anchor_tests.rs"]
mod anchor_tests;

/// 只核本候选可影响环，原外向Green20A/±5%与符号门原样复用。
fn corner_detail_guard(
    base: &Document,
    next: &Document,
    id: usize,
    micro: &std::collections::BTreeSet<usize>,
) -> Result<(), String> {
    let mut work = 0usize;
    let mut charge = |n: usize| -> Result<(), String> {
        crate::optional_budget::check()?;
        work = work.checked_add(n).ok_or("尖角面积计数溢出")?;
        if work > 8_000_000 {
            return Err("尖角面积访问预算耗尽".into());
        }
        Ok(())
    };
    charge(1)?;
    if base.edges.len() > 40_000
        || base.faces.len() > 20_000
        || micro.len() > base.edges.len()
        || base.edges.len() != next.edges.len()
        || base.faces.len() != next.faces.len()
        || base.width != next.width
        || base.height != next.height
        || base.schema_version != next.schema_version
        || base.coordinate_version != next.coordinate_version
        || base.source_hash != next.source_hash
        || base.generation != next.generation
    {
        return Err("尖角面积图身份或数量不一致".into());
    }
    if micro.contains(&id) {
        return Err("尖角涉及已有微环，保留原候选".into());
    }
    let point_eq =
        |a: Point, b: Point| a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits();
    // 可选旧减点也在clone内；它不能顺便改动任何已有微环Fit。
    for &edge in micro {
        charge(1)?;
        let a = base.edges.get(edge).ok_or("尖角微环旧边缺失")?;
        let b = next.edges.get(edge).ok_or("尖角微环候选边缺失")?;
        if !point_eq(a.fit.start, b.fit.start)
            || a.fit.segments.len() != b.fit.segments.len()
            || [
                (a.fit.max_error, b.fit.max_error),
                (a.fit.p95_error, b.fit.p95_error),
                (a.fit.sampling_step, b.fit.sampling_step),
                (a.fit.convergence_delta, b.fit.convergence_delta),
                (a.fit.tolerance, b.fit.tolerance),
            ]
            .iter()
            .any(|(x, y)| x.to_bits() != y.to_bits())
        {
            return Err("尖角候选改动已有微环Fit，保留原候选".into());
        }
        for (x, y) in a.fit.segments.iter().zip(&b.fit.segments) {
            charge(1)?;
            let same = match (x, y) {
                (crate::Segment::Line { to: a }, crate::Segment::Line { to: b }) => {
                    point_eq(*a, *b)
                }
                (
                    crate::Segment::Cubic {
                        control1: a,
                        control2: b,
                        to: c,
                    },
                    crate::Segment::Cubic {
                        control1: x,
                        control2: y,
                        to: z,
                    },
                ) => point_eq(*a, *x) && point_eq(*b, *y) && point_eq(*c, *z),
                _ => false,
            };
            if !same {
                return Err("尖角候选改动已有微环Fit，保留原候选".into());
            }
        }
    }
    if id >= base.edges.len() {
        return Err("尖角面积旧边缺失".into());
    }
    let mut changed = std::collections::BTreeSet::new();
    for (i, (a, b)) in base.edges.iter().zip(&next.edges).enumerate() {
        charge(1)?;
        if a.id != i
            || b.id != i
            || a.left != b.left
            || a.right != b.right
            || a.start_node != b.start_node
            || a.end_node != b.end_node
            || a.closed != b.closed
        {
            return Err("尖角面积边谱系不一致".into());
        }
        charge(
            a.fit
                .segments
                .len()
                .checked_add(b.fit.segments.len())
                .ok_or("尖角Fit计数溢出")?,
        )?;
        if !same_fit_bits(&a.fit, &b.fit) {
            changed.insert(i);
        }
    }
    // 全图optional可以动任何Fit：逐面只扫一次，所有实际变化边相关环都核原面积门。
    let faces = 0..base.faces.len();
    let mut refs = 0usize;
    for id in faces {
        charge(1)?;
        let a = base.faces.get(id).ok_or("尖角面积旧face缺失")?;
        let b = next.faces.get(id).ok_or("尖角面积新face缺失")?;
        if a.id != id
            || b.id != id
            || a.fill != b.fill
            || a.opacity.to_bits() != b.opacity.to_bits()
            || a.rings.len() != b.rings.len()
            || a.rings.len() > base.edges.len()
        {
            return Err("尖角面积face身份改变".into());
        }
        for (r, s) in a.rings.iter().zip(&b.rings) {
            charge(1)?;
            refs = refs.checked_add(r.len()).ok_or("尖角面积引用溢出")?;
            if r.is_empty() || r.len() != s.len() || refs > base.edges.len().saturating_mul(2) {
                return Err("尖角面积引用预算或身份改变".into());
            }
            let mut affected = false;
            for (x, y) in r.iter().zip(s) {
                charge(1)?;
                if x.edge != y.edge || x.reverse != y.reverse {
                    return Err("尖角面积有向引用改变".into());
                }
                affected |= changed.contains(&x.edge);
            }
            if affected {
                for reference in r {
                    let a = base.edges.get(reference.edge).ok_or("尖角面积旧引用越界")?;
                    let b = next.edges.get(reference.edge).ok_or("尖角面积新引用越界")?;
                    charge(
                        a.fit
                            .segments
                            .len()
                            .checked_add(b.fit.segments.len())
                            .ok_or("尖角面积几何溢出")?,
                    )?;
                }
                let before = crate::micro_ring_guard::ring_area20(base, r)?;
                let after = crate::micro_ring_guard::ring_area20(next, s)?;
                if !crate::ring_area_rollback::proven_band(before, after)? {
                    return Err("尖角候选未通过原逐环±5%面积/方向门".into());
                }
            }
        }
    }
    Ok(())
}

fn trigger_span_bound(
    record: &EdgeRecovery,
    closed: bool,
    c: &CornerEvidence,
    q: &crate::corner_coverage::GeometryWindow,
    width: usize,
    height: usize,
) -> bool {
    if record.original_points.len() < 3
        || record.original_points.len() > 100_000
        || record.start >= record.end
        || record.end >= record.original_points.len()
        || !(2..=128).contains(&(record.end - record.start))
        || record.edge != q.edge
        || q.point_index >= record.original_points.len()
        || (closed && record.original_points.first() != record.original_points.last())
    {
        return false;
    }
    let n = record.original_points.len() - usize::from(closed);
    if n == 0 || record.rotation >= n {
        return false;
    }
    let at = if closed {
        (q.point_index % n + n - record.rotation) % n
    } else {
        q.point_index
    };
    if at < record.start || at > record.end {
        return false;
    }
    let _ = (c, width, height);
    true
}
fn trigger_bound(
    record: &EdgeRecovery,
    closed: bool,
    c: &CornerEvidence,
    q: &crate::corner_coverage::GeometryWindow,
    width: usize,
    height: usize,
) -> bool {
    if record.original_points.len() < 3
        || record.original_points.len() > 100_000
        || record.start >= record.end
        || record.end >= record.original_points.len()
        || !(2..=128).contains(&(record.end - record.start))
        || record.edge != q.edge
        || q.point_index >= record.original_points.len()
        || (closed && record.original_points.first() != record.original_points.last())
    {
        return false;
    }
    let n = record.original_points.len() - usize::from(closed);
    if n == 0 || record.rotation >= n {
        return false;
    }
    let at = if closed {
        (q.point_index % n + n - record.rotation) % n
    } else {
        q.point_index
    };
    if at < record.start || at > record.end {
        return false;
    }
    trigger_minimum(record, closed, c, q, width, height)
}
fn trigger_minimum(
    record: &EdgeRecovery,
    closed: bool,
    c: &CornerEvidence,
    q: &crate::corner_coverage::GeometryWindow,
    width: usize,
    height: usize,
) -> bool {
    let Ok(points) = rotate(&record.original_points, closed, record.rotation) else {
        return false;
    };
    let selected = oriented(record.original_points[q.point_index], c, width, height).0;
    let minimum = points[record.start..=record.end]
        .iter()
        .map(|p| oriented(*p, c, width, height).0)
        .fold(f64::INFINITY, f64::min);
    selected == minimum
}
fn validate_local(doc: &Document, a: &CornerAuthority) -> Result<(), String> {
    crate::corner_coverage::clone_preflight(doc)?;
    if a.version != 2
        || !a.reports.is_empty()
        || a.local_reports.is_empty()
        || a.local_reports.len() > 4
        || a.edges.is_empty()
        || a.edges.len() > 64
        || a.protected_regions.len() > 256
        || a.local_reports.iter().any(|r| !r.finite())
    {
        return Err("局部尖角authority结构/数值不合法".into());
    }
    let original_regions = &doc
        .flat_profile
        .as_ref()
        .unwrap()
        .continuity_authority
        .as_ref()
        .ok_or("局部尖角缺原保护来源")?
        .protected_regions;
    if a.protected_regions.len() != original_regions.len()
        || a.protected_regions
            .iter()
            .zip(original_regions)
            .any(|(r, q)| [r.x, r.y, r.width, r.height] != *q)
    {
        return Err("局部尖角保护快照与原连续性来源不一致".into());
    }
    let count = a
        .edges
        .iter()
        .try_fold(0usize, |n, e| n.checked_add(e.original_points.len()))
        .ok_or("局部尖角旧点计数溢出")?;
    let total = doc
        .edges
        .iter()
        .try_fold(0usize, |n, e| {
            n.checked_add(e.source_points.len())
                .and_then(|n| n.checked_add(e.fit.segments.len()))
        })
        .ok_or("局部尖角当前曲线计数溢出")?;
    if count > 1_000_000
        || total > 2_000_000
        || doc.edges.len() > 40_000
        || doc.faces.len() > 20_000
    {
        return Err("局部尖角clone前数量门拒绝".into());
    }
    let mut seen = std::collections::BTreeSet::new();
    for e in &a.edges {
        if e.edge >= doc.edges.len()
            || !seen.insert(e.edge)
            || e.original_points.len() > 100_000
            || e.original_points.len() < 3
        {
            return Err("局部尖角旧边/旧点非法".into());
        }
    }
    let mut before = doc.clone();
    for e in &a.edges {
        before.edges[e.edge].source_points = e.original_points.clone();
    }
    let ownership = Ownership::new(&before).ok_or("局部尖角原接点索引超过预算")?;
    for record in &a.edges {
        let edge = &doc.edges[record.edge];
        let r = a
            .local_reports
            .get(record.report)
            .ok_or("局部尖角证据索引越界")?;
        if r.full_source_sha256 != doc.source_hash.as_deref().unwrap_or("")
            || r.width != doc.width
            || r.height != doc.height
            || r.window.edge != record.edge
            || r.window.point_index >= record.original_points.len()
            || record.original_points.iter().any(|p| {
                !p.x.is_finite()
                    || !p.y.is_finite()
                    || p.x < 0.
                    || p.y < 0.
                    || p.x > doc.width as f64
                    || p.y > doc.height as f64
            })
        {
            return Err("局部尖角原图/旧图绑定不一致".into());
        }
        let c = crate::corner_coverage::view(r, record.candidate)?;
        continuity_span_clear(doc.flat_profile.as_ref(), record, edge.closed, &ownership)?;
        if reconstruct(record, &c, edge.closed)? != edge.source_points
            || !trigger_span_bound(record, edge.closed, &c, &r.window, doc.width, doc.height)
        {
            return Err("局部尖角不是选中raw尖端或改变声明范围外测量".into());
        }
        if association_inner(
            &before,
            &c,
            r.report.inks,
            &ownership,
            Some(r.window.material_pair),
        ) != Some((record.edge, record.rotation, record.start, record.end))
        {
            return Err("局部尖角原材料/连续双臂唯一关联失败".into());
        }
    }
    Ok(())
}
/// fullPNG重放后独立raw尖端绑定；Doc-only检查不能以measured点伪作raw。
pub(crate) fn validate_local_raw(doc: &Document, raw: &Document) -> Result<(), String> {
    let a = doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.corner_authority.as_ref())
        .ok_or("缺局部corner记录")?;
    let graph = crate::continuity::source_hash(raw);
    let mut count = 0usize;
    for r in &a.edges {
        crate::optional_budget::check()?;
        let e = raw.edges.get(r.edge).ok_or("raw尖端edge越界")?;
        count = count
            .checked_add(e.source_points.len())
            .ok_or("raw尖端点数溢出")?;
        if count > 1_000_000 || e.source_points.len() != r.original_points.len() {
            return Err("raw尖端点索引数量不一致".into());
        }
        let report = a.local_reports.get(r.report).ok_or("raw尖端报告越界")?;
        let c = crate::corner_coverage::view(report, r.candidate)?;
        let original = EdgeRecovery {
            original_points: e.source_points.clone(),
            ..r.clone()
        };
        if report.raw_graph_sha256 != graph
            || !trigger_bound(
                &original,
                e.closed,
                &c,
                &report.window,
                doc.width,
                doc.height,
            )
        {
            return Err("局部尖角不是原PNG独立raw选择的同一span尖端".into());
        }
    }
    Ok(())
}
/// 新local入口；保留原apply供v1，调用方不能同一authority混入两版。
pub(crate) fn apply_local(doc: &mut Document, bytes: &[u8], options: &Options) {
    if !options.protect_details
        || doc.flat_profile.as_ref().is_none_or(|p| {
            !matches!(p.version, 3 | 4)
                || p.continuity_authority.is_none()
                || p.corner_authority.as_ref().is_some_and(|a| a.version != 2)
        })
    {
        return;
    }
    let protected = options
        .protected_regions
        .iter()
        .map(|r| ProtectedRect {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        })
        .collect::<Vec<_>>();
    let prepared = match crate::corner_coverage::prepare(doc, bytes, &protected) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("LOCAL_CORNER refused: {e}");
            return;
        }
    };
    let base = doc.clone();
    let Some(ownership) = Ownership::new(&base) else {
        return;
    };
    let Ok(micro) = crate::micro_ring_guard::protected_micro_edges(&base, true) else {
        return;
    };
    for report in prepared.reports {
        for candidate in 0..report.report.candidates.len() {
            let Ok(c) = crate::corner_coverage::view(&report, candidate) else {
                continue;
            };
            let Some((id, rotation, start, end)) = association_inner(
                &base,
                &c,
                report.report.inks,
                &ownership,
                Some(report.window.material_pair),
            ) else {
                continue;
            };
            if id != report.window.edge || micro.contains(&id) {
                continue;
            }
            let profile = doc.flat_profile.as_ref().unwrap();
            if profile.corner_authority.as_ref().is_some_and(|a| {
                a.local_reports.len() >= 4
                    || a.edges.len() >= 64
                    || a.edges.iter().any(|e| e.edge == id)
            }) {
                continue;
            }
            let record = EdgeRecovery {
                edge: id,
                original_points: base.edges[id].source_points.clone(),
                rotation,
                start,
                end,
                report: profile
                    .corner_authority
                    .as_ref()
                    .map_or(0, |a| a.local_reports.len()),
                candidate,
            };
            let raw_record = EdgeRecovery {
                original_points: prepared.raw.edges[id].source_points.clone(),
                ..record.clone()
            };
            if !trigger_bound(
                &raw_record,
                prepared.raw.edges[id].closed,
                &c,
                &report.window,
                doc.width,
                doc.height,
            ) || continuity_span_clear(Some(profile), &record, base.edges[id].closed, &ownership)
                .is_err()
            {
                continue;
            }
            let Ok(points) = reconstruct(&record, &c, base.edges[id].closed) else {
                continue;
            };
            let mut next = doc.clone();
            next.edges[id].source_points = points;
            let mut authority = profile.corner_authority.clone().unwrap_or(CornerAuthority {
                version: 2,
                protected_regions: protected.clone(),
                reports: vec![],
                local_reports: vec![],
                edges: vec![],
            });
            authority.local_reports.push(report.clone());
            authority.edges.push(record);
            next.flat_profile.as_mut().unwrap().corner_authority = Some(authority);
            let Ok(hard) = crate::continuity::hard_indices(
                next.flat_profile.as_ref(),
                id,
                &next.edges[id].source_points,
                next.edges[id].closed,
            ) else {
                continue;
            };
            let Ok(fit) =
                document::edge_fit_with_hard(&next.edges[id].source_points, options, &hard)
            else {
                continue;
            };
            next.edges[id].fit = fit;
            crate::continuity::seal_final_source(&mut next);
            if document::validate(&next).is_err() {
                let Ok(fit) = crate::preserve_polyline(
                    &next.edges[id].source_points,
                    next.edges[id].fit.tolerance,
                ) else {
                    continue;
                };
                next.edges[id].fit = fit;
                if !next.fallback_edges.contains(&id) {
                    next.fallback_edges.push(id);
                    next.fallback_edges.sort_unstable();
                }
            }
            if document::validate(&next).is_ok() {
                document::optimize_flat_fallbacks(&mut next, options);
                if corner_detail_guard(&base, &next, id, &micro).is_ok() {
                    *doc = next;
                }
            }
        }
    }
}
#[cfg(test)]
#[path = "corner_local_guard_tests.rs"]
mod local_guard_tests;

fn same_fit_bits(a: &crate::Fit, b: &crate::Fit) -> bool {
    let p = |a: Point, b: Point| a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits();
    p(a.start, b.start)
        && a.segments.len() == b.segments.len()
        && [
            (a.max_error, b.max_error),
            (a.p95_error, b.p95_error),
            (a.sampling_step, b.sampling_step),
            (a.convergence_delta, b.convergence_delta),
            (a.tolerance, b.tolerance),
        ]
        .iter()
        .all(|(a, b)| a.to_bits() == b.to_bits())
        && a.segments
            .iter()
            .zip(&b.segments)
            .all(|(a, b)| match (a, b) {
                (crate::Segment::Line { to: a }, crate::Segment::Line { to: b }) => p(*a, *b),
                (
                    crate::Segment::Cubic {
                        control1: a,
                        control2: b,
                        to: c,
                    },
                    crate::Segment::Cubic {
                        control1: x,
                        control2: y,
                        to: z,
                    },
                ) => p(*a, *x) && p(*b, *y) && p(*c, *z),
                _ => false,
            })
}
