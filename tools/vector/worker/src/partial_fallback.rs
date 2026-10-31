//! 只在精确源锚点之间保留测量折线，未关联曲线逐值保持。
use crate::{Fit, Point, Segment, document::SharedEdge};
use std::collections::HashMap;

fn endpoint(segment: &Segment) -> Point {
    match *segment {
        Segment::Line { to } | Segment::Cubic { to, .. } => to,
    }
}
fn key(p: Point) -> (u64, u64) {
    let bits = |v: f64| if v == 0. { 0 } else { v.to_bits() };
    (bits(p.x), bits(p.y))
}
#[cfg(test)]
pub(crate) fn preserve_spans(edge: &mut SharedEdge, pieces: &[usize]) -> Result<bool, String> {
    preserve_inner(edge, pieces, 2, 2_000_000).map(|v| v.0)
}
pub(crate) fn preserve_batch_spans(
    edge: &mut SharedEdge,
    pieces: &[usize],
    remaining: usize,
) -> Result<(bool, usize), String> {
    preserve_inner(edge, pieces, 16_384, remaining.min(2_000_000))
}
struct Work {
    used: usize,
    limit: usize,
}
impl Work {
    fn charge(&mut self, n: usize) -> Result<(), String> {
        self.used = self.used.checked_add(n).ok_or("局部回退访问溢出")?;
        if self.used > self.limit {
            Err("局部回退访问超过预算".into())
        } else {
            Ok(())
        }
    }
}
fn preserve_inner(
    edge: &mut SharedEdge,
    pieces: &[usize],
    piece_limit: usize,
    limit: usize,
) -> Result<(bool, usize), String> {
    let previous = &edge.fit.segments;
    if pieces.is_empty()
        || pieces.len() > piece_limit
        || previous.len() > 100_000
        || edge.source_points.len() > 100_000
    {
        return Err("局部拟合见证不存在或已失效".into());
    }
    let mut work = Work { used: 0, limit };
    work.charge(pieces.len())?;
    if pieces.iter().any(|&i| i >= previous.len()) {
        return Err("局部拟合见证不存在或已失效".into());
    }
    work.charge(previous.len() + 1)?;
    let anchors = std::iter::once(edge.fit.start)
        .chain(previous.iter().map(endpoint))
        .collect::<Vec<_>>();
    let source = &edge.source_points;
    if source.len() < 2 {
        return Err("局部拟合缺少测量边界".into());
    }
    let whole = |edge: &mut SharedEdge| -> Result<bool, String> {
        let next = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
        let changed = next.segments != edge.fit.segments;
        if changed {
            edge.fit = next;
        }
        Ok(changed)
    };
    if anchors[0] != source[0] || anchors.last() != source.last() {
        work.charge(source.len())?;
        return whole(edge).map(|v| (v, work.used));
    }
    // 查找只接受逐值精确、按源序递增的锚点；绝不将最近点/插值点猜作谱系。
    let mut by: HashMap<(u64, u64), Vec<usize>> = HashMap::new();
    for (i, &p) in source.iter().enumerate() {
        work.charge(1)?;
        by.entry(key(p)).or_default().push(i);
    }
    work.charge(anchors.len())?;
    let mut matched = vec![None; anchors.len()];
    matched[0] = Some(0);
    matched[anchors.len() - 1] = Some(source.len() - 1);
    let mut cursor = 0usize;
    for i in 1..anchors.len() - 1 {
        work.charge(1)?;
        if let Some(indices) = by.get(&key(anchors[i])) {
            work.charge(usize::BITS as usize - indices.len().leading_zeros() as usize)?;
            let next = indices.partition_point(|&j| j < cursor);
            if let Some(&j) = indices.get(next) {
                matched[i] = Some(j);
                cursor = j;
            }
        }
    }
    // 用有界位图按当前segment顺序处理见证；不重排Fit，不猜插值锚点。
    work.charge(previous.len() + pieces.len())?;
    let mut selected = vec![false; previous.len()];
    for &i in pieces {
        selected[i] = true;
    }
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for (i, chosen) in selected.into_iter().enumerate() {
        work.charge(1)?;
        if !chosen {
            continue;
        }
        let (mut left, mut right) = (i, i + 1);
        while matched[left].is_none() {
            work.charge(1)?;
            left -= 1;
        }
        while matched[right].is_none() {
            work.charge(1)?;
            right += 1;
        }
        if matched[left] >= matched[right] {
            work.charge(source.len())?;
            return whole(edge).map(|v| (v, work.used));
        }
        if let Some(last) = merged.last_mut().filter(|last| left <= last.1) {
            last.1 = last.1.max(right);
        } else {
            merged.push((left, right));
        }
    }
    let mut next = Vec::new();
    let mut from = 0usize;
    for (left, right) in merged {
        work.charge(left - from)?;
        next.extend_from_slice(&previous[from..left]);
        let (a, b) = (matched[left].unwrap(), matched[right].unwrap());
        work.charge(b - a)?;
        next.extend(source[a + 1..=b].iter().map(|&to| Segment::Line { to }));
        from = right;
    }
    work.charge(previous.len() - from)?;
    next.extend_from_slice(&previous[from..]);
    if next == *previous {
        return Ok((false, work.used));
    }
    // 拟合记录只在独立双向误差门通过后替换；失败不会留下半份候选。
    let (max_error, p95_error, sampling_step, convergence_delta) =
        crate::measure(source, &next, edge.fit.tolerance)?;
    if max_error > edge.fit.tolerance {
        return Err("局部原测量回退未通过完整边界误差复核".into());
    }
    edge.fit = Fit {
        start: edge.fit.start,
        segments: next,
        max_error,
        p95_error,
        sampling_step,
        convergence_delta,
        tolerance: edge.fit.tolerance,
    };
    Ok((true, work.used))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Fit, Point, Segment};
    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }
    fn edge() -> SharedEdge {
        let points = vec![
            p(0., 0.),
            p(1., 1.),
            p(2., 1.),
            p(3., 0.),
            p(4., -1.),
            p(5., -1.),
            p(6., 0.),
        ];
        let segments = vec![
            Segment::Cubic {
                control1: p(1., 1.),
                control2: p(2., 1.),
                to: p(3., 0.),
            },
            Segment::Cubic {
                control1: p(3.6, -0.8),
                control2: p(4.2, -1.2),
                to: p(4.5, -0.8),
            },
            Segment::Cubic {
                control1: p(5., -1.),
                control2: p(5.5, -0.5),
                to: p(6., 0.),
            },
        ];
        let (max_error, p95_error, sampling_step, convergence_delta) =
            crate::measure(&points, &segments, 0.5).unwrap();
        assert!(max_error <= 0.5);
        SharedEdge {
            id: 0,
            left: Some(0),
            right: None,
            start_node: 0,
            end_node: 1,
            closed: false,
            fit: Fit {
                start: points[0],
                segments,
                max_error,
                p95_error,
                sampling_step,
                convergence_delta,
                tolerance: 0.5,
            },
            source_points: points,
        }
    }
    #[test]
    fn batch_witnesses_share_one_lineage_scan_keep_unrelated_cubic_and_reject_budget() {
        let mut e = edge();
        let before = e.clone();
        for (pieces, budget) in [
            (vec![usize::MAX], 2_000_000),
            (vec![1, 2, 1], 1),
            (vec![1; 16_385], 2_000_000),
        ] {
            assert!(preserve_batch_spans(&mut e, &pieces, budget).is_err());
            assert_eq!(
                serde_json::to_value(&e).unwrap(),
                serde_json::to_value(&before).unwrap()
            );
        }
        let (changed, used) = preserve_batch_spans(&mut e, &[2, 1, 1], 2_000_000).unwrap();
        assert!(changed && used > 0 && used <= 2_000_000);
        assert_eq!(e.fit.segments[0], before.fit.segments[0]);
        assert_eq!(e.source_points, before.source_points);
        assert_eq!(
            (e.start_node, e.end_node, e.left, e.right),
            (
                before.start_node,
                before.end_node,
                before.left,
                before.right
            )
        );
        assert!(
            crate::measure(&e.source_points, &e.fit.segments, e.fit.tolerance)
                .unwrap()
                .0
                <= e.fit.tolerance
        );
    }
    #[test]
    fn interpolated_endpoint_expands_only_to_exact_source_anchors() {
        let mut e = edge();
        let before = e.clone();
        assert!(preserve_spans(&mut e, &[1]).unwrap());
        assert_eq!(
            e.fit.segments[0], before.fit.segments[0],
            "没有关联的前半曲线不能被整边降为折线"
        );
        assert_eq!(
            e.fit.segments[1..],
            before.source_points[4..]
                .iter()
                .map(|&to| Segment::Line { to })
                .collect::<Vec<_>>()
        );
        assert_eq!(e.source_points, before.source_points);
        assert!(e.fit.max_error <= e.fit.tolerance);
        assert_eq!(
            (e.start_node, e.end_node, e.left, e.right),
            (
                before.start_node,
                before.end_node,
                before.left,
                before.right
            )
        );
    }
    #[test]
    fn stale_indices_reject_without_mutation_and_repeated_witness_makes_no_fake_progress() {
        let mut e = edge();
        let before = serde_json::to_value(&e).unwrap();
        assert!(preserve_spans(&mut e, &[usize::MAX]).is_err());
        assert_eq!(serde_json::to_value(&e).unwrap(), before);
        assert!(preserve_spans(&mut e, &[1]).unwrap());
        assert!(
            !preserve_spans(&mut e, &[1]).unwrap(),
            "当前已是同一原测量线段，不能虚报新修复"
        );
    }
    #[test]
    fn witness_cardinality_is_bounded_before_scanning_anchors() {
        let mut e = edge();
        let before = serde_json::to_value(&e).unwrap();
        assert!(
            preserve_spans(&mut e, &[1, 1, 1]).is_err(),
            "一轮仅接收可信pair或single见证，不按任意大集合反复扫描"
        );
        assert_eq!(serde_json::to_value(&e).unwrap(), before);
    }
    #[test]
    fn repeated_source_points_and_closed_wrap_keep_unrelated_curve_exact() {
        let mut repeated = edge();
        repeated.source_points.insert(2, repeated.source_points[1]);
        let before = repeated.clone();
        assert!(preserve_spans(&mut repeated, &[1, 2]).unwrap());
        assert_eq!(repeated.fit.segments[0], before.fit.segments[0]);
        assert_eq!(repeated.source_points, before.source_points);
        let mut closed = edge();
        closed.closed = true;
        closed.end_node = closed.start_node;
        closed.source_points = vec![
            p(0., 0.),
            p(1., 1.),
            p(2., 1.),
            p(3., 0.),
            p(2., -1.),
            p(1., -1.),
            p(0., 0.),
        ];
        closed.fit.segments[1] = Segment::Cubic {
            control1: p(2.5, -0.75),
            control2: p(2., -1.),
            to: p(1.5, -0.75),
        };
        closed.fit.segments[2] = Segment::Cubic {
            control1: p(1., -1.),
            control2: p(0.5, -0.5),
            to: p(0., 0.),
        };
        let before = closed.clone();
        assert!(preserve_spans(&mut closed, &[1, 2]).unwrap());
        assert_eq!(closed.fit.segments[0], before.fit.segments[0]);
        assert_eq!(closed.source_points, before.source_points);
        assert_eq!(
            endpoint(closed.fit.segments.last().unwrap()),
            closed.source_points[0]
        );
        assert_eq!(
            closed.fit.segments.len(),
            4,
            "闭环终点应匹配末端源索引，而非误取起点造成空跨度"
        );
        assert!(closed.closed);
        assert_eq!(closed.start_node, closed.end_node);
    }
}
