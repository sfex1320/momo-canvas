//! 原始像素标签边界的显式接点拆边（raw pixel fallback 专用）。
//!
//! 仅由 `document::from_pixel_map` 在构造 Document 的 faces 之后、validate 之前调用：
//! 固定 Inkvec refined 失败、退回 `planar::build(labels)` 的原始单位像素格边界时，
//! 同一格点上不同区域的合法共角接点（closed 边内部点与其他边同源同坐标接触、
//! 或同一条 closed 边对同一格点的非相邻重访）会被「只许整边首尾相接」的严格拓扑门
//! 误拒。本模块不放宽任何门、容差或结构，只把这些**已存在**的接触拆成显式端点：
//! 保持每条原 source_points 逐值顺序拼接、left/right 不变、原 start/end node 保持，
//! 新内部 node 用唯一 u32（检查溢出）；每片 closed 由该片 source 首尾精确决定
//! （既有未拆 raw 自环 closed=false 但首尾相等时仅规范为 closed=true，保留 node 身份
//! 与 fit 逐值，不为闭合焊接不同逻辑 node）；face.rings 按片段序/反序+反段重建
//! 有向引用，不重排 face/环、不改 fill/opacity。
//!
//! 来源证明先行：全部转换后 sourcePoints 必须是整数坐标、每步恰好水平或竖直 1px
//! （closed 边仅允许最后一个闭合重复步），否则显式拒绝——本入口不给任意 refined
//! 图重命名 raw。不移动像素、不合并 label、不减少区域、不合并不同逻辑 node。

use crate::document::{Document, Options, Reference, SharedEdge, edge_fit};
use std::collections::HashMap;

/// 来源证明：全部转换后 sourcePoints 必须为整数坐标、每步恰好水平或竖直 1px
/// （closed 边仅允许最后一个首尾闭合重复步）；否则显式拒绝，不把本入口当作
/// 任意 refined 图重命名 raw 的通道。
pub(crate) fn prove_unit_pixel_grid(doc: &Document) -> Result<(), String> {
    for e in &doc.edges {
        let n = e.source_points.len();
        if n < 2 {
            return Err("raw 像素边界测量点不足".into());
        }
        for (i, w) in e.source_points.windows(2).enumerate() {
            let (a, b) = (w[0], w[1]);
            if !a.x.is_finite() || !a.y.is_finite() || !b.x.is_finite() || !b.y.is_finite() {
                return Err("raw 像素边界含非有限坐标，拒绝".into());
            }
            if a.x.fract() != 0.0 || a.y.fract() != 0.0 || b.x.fract() != 0.0 || b.y.fract() != 0.0
            {
                return Err("raw 像素边界含非整数格点，拒绝".into());
            }
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let unit = (dx == 0.0 && dy.abs() == 1.0) || (dy == 0.0 && dx.abs() == 1.0);
            let closing = e.closed && i + 1 == n - 1 && a == b;
            if !unit && !closing {
                return Err("raw 像素边界含非单位像素格水平/竖直步，拒绝".into());
            }
        }
    }
    Ok(())
}

/// 同一坐标上两次出现的下标是否相邻（相邻步或 closed 边首尾闭合对不算重访接点）。
fn adjacent(i: usize, j: usize, n: usize) -> bool {
    i + 1 == j || j + 1 == i || (i == 0 && j + 1 == n) || (j == 0 && i + 1 == n)
}

/// 精确位置（f64 位级）统计：内部点也出现在其他边、或同边非相邻重访的下标。
/// 每个坐标只算一次归属：多 owner 时其全部内部点必为接点；单 owner 时与内部
/// 下标相容（相邻或自身）的出现至多 3 个，len>3 必含非相邻重访，否则扫描 ≤3 项。
pub(crate) fn contact_points(doc: &Document) -> Vec<Vec<usize>> {
    let mut by_coord: HashMap<(u64, u64), Vec<(usize, usize)>> = HashMap::new();
    for (eid, e) in doc.edges.iter().enumerate() {
        for (i, p) in e.source_points.iter().enumerate() {
            by_coord
                .entry((p.x.to_bits(), p.y.to_bits()))
                .or_default()
                .push((eid, i));
        }
    }
    let mut cuts: Vec<Vec<usize>> = vec![Vec::new(); doc.edges.len()];
    for occurrences in by_coord.values() {
        if occurrences.len() < 2 {
            continue;
        }
        let mut owners: Vec<usize> = occurrences.iter().map(|&(e, _)| e).collect();
        owners.sort_unstable();
        owners.dedup();
        let multiple_owners = owners.len() > 1;
        for &(eid, i) in occurrences {
            let n = doc.edges[eid].source_points.len();
            if i == 0 || i + 1 == n {
                continue; // 端点接触已由严格门支持（含不同 node 同源同坐标）
            }
            let contact = if multiple_owners || occurrences.len() > 3 {
                true
            } else {
                occurrences
                    .iter()
                    .any(|&(f, j)| f == eid && j != i && !adjacent(i, j, n))
            };
            if contact {
                cuts[eid].push(i);
            }
        }
    }
    for c in &mut cuts {
        c.sort_unstable();
        c.dedup();
    }
    cuts
}

/// 把已存在的格点接点拆为新 SharedEdge 端点；只让既有同坐标接触显式化，
/// 不移动任何点、不合并 label/区域/逻辑 node。face.rings 有向引用同步重建。
pub(crate) fn split_existing_contacts(doc: &mut Document, options: &Options) -> Result<(), String> {
    prove_unit_pixel_grid(doc)?;
    // 无拆分接点的自环也必须规范，不能被下面的快速返回漏掉。
    for edge in &mut doc.edges {
        edge.closed = edge.source_points.first() == edge.source_points.last();
    }
    let cuts = contact_points(doc);
    split_at_cuts(doc, options, cuts)
}

/// 调用方须先证明切点的原始格点谱系；本函数只拆引用，不负责来源认证。
pub(crate) fn split_at_cuts(
    doc: &mut Document,
    options: &Options,
    cuts: Vec<Vec<usize>>,
) -> Result<(), String> {
    for edge in &mut doc.edges {
        edge.closed = edge.source_points.first() == edge.source_points.last();
    }
    if cuts.iter().all(Vec::is_empty) {
        return Ok(());
    }
    let mut next_node = doc
        .edges
        .iter()
        .map(|e| e.start_node.max(e.end_node))
        .max()
        .unwrap_or(0)
        .checked_add(1)
        .ok_or("节点编号超过预算")?;
    let old_edges = std::mem::take(&mut doc.edges);
    let mut new_edges: Vec<SharedEdge> = Vec::with_capacity(old_edges.len());
    let mut remap: Vec<Vec<usize>> = Vec::with_capacity(old_edges.len());
    for edge in &old_edges {
        if cuts[edge.id].is_empty() {
            // 未拆边：整条保留（原 fit 逐值、node 身份不变），closed 仅由 source 首尾
            // 精确规范化（既有 raw 自环 closed=false 但首尾相等时归为 closed=true，
            // 不焊接 node、不改 fit）；与 split 分支同一 40k 上限。
            if new_edges.len() >= 40_000 {
                return Err("拆边后边界数量超过预算".into());
            }
            let mut kept = edge.clone();
            kept.id = new_edges.len();
            kept.closed = kept.source_points.first() == kept.source_points.last();
            remap.push(vec![kept.id]);
            new_edges.push(kept);
            continue;
        }
        let points = &edge.source_points;
        let mut bounds = vec![0usize];
        bounds.extend_from_slice(&cuts[edge.id]);
        bounds.push(points.len() - 1);
        let mut ids = Vec::with_capacity(bounds.len() - 1);
        let mut prev_end = edge.start_node;
        for w in bounds.windows(2) {
            let seg_points = points[w[0]..=w[1]].to_vec();
            let fit = edge_fit(&seg_points, options)?;
            let end_node = if w[1] == points.len() - 1 {
                edge.end_node
            } else {
                let node = next_node;
                next_node = next_node.checked_add(1).ok_or("节点编号超过预算")?;
                node
            };
            let id = new_edges.len();
            if id >= 40_000 {
                return Err("拆边后边界数量超过预算".into());
            }
            new_edges.push(SharedEdge {
                id,
                left: edge.left,
                right: edge.right,
                start_node: prev_end,
                end_node,
                // 每片 closed 由 source 首尾精确决定；不因 closed 焊接不同逻辑 node。
                closed: seg_points.first() == seg_points.last(),
                source_points: seg_points,
                fit,
            });
            prev_end = end_node;
            ids.push(id);
        }
        remap.push(ids);
    }
    doc.edges = new_edges;
    // 有向引用重建：正向按片段序展开；reverse 时反序且每段 reverse。
    // 不重排 face/环，fill/opacity 不动。
    for face in &mut doc.faces {
        for ring in &mut face.rings {
            let mut rebuilt: Vec<Reference> = Vec::with_capacity(ring.len());
            for r in ring.drain(..) {
                let ids = &remap[r.edge];
                if r.reverse {
                    rebuilt.extend(ids.iter().rev().map(|&edge| Reference {
                        edge,
                        reverse: true,
                    }));
                } else {
                    rebuilt.extend(ids.iter().map(|&edge| Reference {
                        edge,
                        reverse: false,
                    }));
                }
            }
            *ring = rebuilt;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::split_existing_contacts;
    use crate::Fit;
    use crate::Point;
    use crate::document::{Document, Options, SharedEdge, from_map, from_pixel_map};
    use inkvec_trace::planar::PlanarMap;
    use std::collections::HashSet;

    fn options() -> Options {
        Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        }
    }

    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    /// 复刻 from_map 的 +0.5 转换与闭合补点，作为独立期望值来源。
    fn transformed(map: &PlanarMap) -> Vec<Vec<Point>> {
        map.edges
            .iter()
            .map(|e| {
                let mut v: Vec<Point> = e
                    .points
                    .iter()
                    .map(|q| Point {
                        x: q.x + 0.5,
                        y: q.y + 0.5,
                    })
                    .collect();
                if e.closed && v.last() != v.first() {
                    if let Some(first) = v.first().copied() {
                        v.push(first);
                    }
                }
                v
            })
            .collect()
    }

    fn concat_ring(pieces: &[Vec<Point>]) -> Vec<Point> {
        let mut out = Vec::new();
        for piece in pieces {
            if !out.is_empty() {
                out.extend(piece.iter().skip(1).copied());
            } else {
                out.extend(piece.iter().copied());
            }
        }
        out
    }

    /// 每条 face/环的逐值折线必须与 planar 期望完全一致（拆分不得改变路径语义）。
    fn assert_ring_polylines_match(map: &PlanarMap, doc: &Document) {
        let sources = transformed(map);
        let expected = inkvec_trace::planar::face_edge_order(map);
        assert_eq!(doc.faces.len(), expected.len());
        for (face, rings) in doc.faces.iter().zip(&expected) {
            assert_eq!(
                face.rings.len(),
                rings.len(),
                "face {} 环数量必须不变",
                face.id
            );
            for (ring, want) in face.rings.iter().zip(rings) {
                let actual = concat_ring(
                    &ring
                        .iter()
                        .map(|r| {
                            let mut pts = doc.edges[r.edge].source_points.clone();
                            if r.reverse {
                                pts.reverse();
                            }
                            pts
                        })
                        .collect::<Vec<_>>(),
                );
                let expect = concat_ring(
                    &want
                        .iter()
                        .map(|&(edge, reverse)| {
                            let mut pts = sources[edge].clone();
                            if reverse {
                                pts.reverse();
                            }
                            pts
                        })
                        .collect::<Vec<_>>(),
                );
                assert_eq!(
                    actual, expect,
                    "face {} 的环折线必须逐值保持原像素边界",
                    face.id
                );
            }
        }
    }

    fn assert_unit_pixel_grid(doc: &Document) {
        for e in &doc.edges {
            for q in &e.source_points {
                assert!(q.x.is_finite() && q.y.is_finite(), "坐标必须有限");
                assert_eq!(q.x, q.x.round(), "x 必须是整数坐标");
                assert_eq!(q.y, q.y.round(), "y 必须是整数坐标");
            }
            let n = e.source_points.len();
            for (i, w) in e.source_points.windows(2).enumerate() {
                let dx = w[1].x - w[0].x;
                let dy = w[1].y - w[0].y;
                let unit = (dx == 0.0 && dy.abs() == 1.0) || (dy == 0.0 && dx.abs() == 1.0);
                let closing = e.closed && i + 1 == n - 1 && w[0] == w[1];
                assert!(
                    unit || closing,
                    "每步必须恰好水平或竖直 1px（仅 closed 最后闭合步可重复）"
                );
            }
        }
    }

    fn touching_edges(doc: &Document, x: f64, y: f64) -> HashSet<usize> {
        doc.edges
            .iter()
            .filter(|e| e.source_points.iter().any(|q| q.x == x && q.y == y))
            .map(|e| e.id)
            .collect()
    }

    /// 每片 closed 必须由该片 source 首尾精确决定（未拆自环规范为 true，不焊接 node）。
    fn assert_precise_closure(doc: &Document) {
        for e in &doc.edges {
            assert_eq!(
                e.closed,
                e.source_points.first() == e.source_points.last(),
                "closed 必须精确等于该片 source 首尾相同"
            );
        }
    }

    /// 2×2 对角两个不同 label 与背景共角：鞍点复制使两条不同边在同一格点内部穿过。
    #[test]
    fn raw_diagonal_corner_contact_is_split_not_rejected() {
        let labels = vec![1u16, 0, 0, 2];
        let map = inkvec_trace::planar::build(&labels, 2, 2, 3);
        let fills = [
            ("#000000".to_string(), 0.0),
            ("#ff0000".to_string(), 1.0),
            ("#00ff00".to_string(), 1.0),
        ];
        // RED 原例保留：普通 from_map 的严格门仍必须拒绝原始对角共角接触。
        assert!(
            from_map(&map, &fills, &options()).is_err(),
            "普通 from_map 对共角接触的严格拒绝必须保持"
        );
        let doc = from_pixel_map(&map, &fills, &options())
            .expect("raw 入口必须把已存在共角接点拆成显式端点");
        assert_unit_pixel_grid(&doc);
        let contact = (1.0, 1.0);
        let touching = touching_edges(&doc, contact.0, contact.1);
        assert!(!touching.is_empty(), "接角处必须有拆分后的边端点");
        for e in &doc.edges {
            if touching.contains(&e.id) {
                for (i, q) in e.source_points.iter().enumerate() {
                    if q.x == contact.0 && q.y == contact.1 {
                        assert!(
                            i == 0 || i + 1 == e.source_points.len(),
                            "接点必须已成为显式端点"
                        );
                    }
                }
            }
        }
        // reverse 引用必须存在且正确（对侧 face 以 reverse 引用拆分后的段）。
        assert!(
            doc.faces
                .iter()
                .flat_map(|f| f.rings.iter().flatten())
                .any(|r| r.reverse && touching.contains(&r.edge)),
            "必须有 reverse 引用指向含接点的拆分段"
        );
        assert_ring_polylines_match(&map, &doc);
        assert_precise_closure(&doc);
        for (face, (fill, opacity)) in doc.faces.iter().zip(&fills) {
            assert_eq!(&face.fill, fill, "fill 不得改变");
            assert_eq!(face.opacity, *opacity, "opacity 不得改变");
        }
        assert!(crate::document::export_svg(&doc).is_ok());
    }

    /// 同 label 对角（鞍点）+ 两侧不同 label：接点是严格门原本会拒的内部共角。
    #[test]
    fn raw_same_label_diagonal_contact_is_split_not_rejected() {
        let labels = vec![1u16, 0, 2, 1];
        let map = inkvec_trace::planar::build(&labels, 2, 2, 3);
        let fills = [
            ("#000000".to_string(), 0.0),
            ("#ff0000".to_string(), 1.0),
            ("#00ff00".to_string(), 1.0),
        ];
        assert!(
            from_map(&map, &fills, &options()).is_err(),
            "普通 from_map 对内部共角接触的严格拒绝必须保持"
        );
        let doc = from_pixel_map(&map, &fills, &options()).expect("raw 入口必须拆出内部接点");
        assert_unit_pixel_grid(&doc);
        let touching = touching_edges(&doc, 1.0, 1.0);
        assert!(!touching.is_empty());
        assert_precise_closure(&doc);
        assert_ring_polylines_match(&map, &doc);
    }

    /// closed 边对同一格点的非相邻重访（自触八字环）必须被拆成显式端点。
    #[test]
    fn raw_closed_self_touch_is_split_not_rejected() {
        // 4×4：仅 (1,1)、(2,2) 为 label 1，其余 label 0；label1 边界是
        // 经过公共格点 (2,2) 两次的 closed 八字环。
        let mut labels = vec![0u16; 16];
        labels[1 * 4 + 1] = 1;
        labels[2 * 4 + 2] = 1;
        let map = inkvec_trace::planar::build(&labels, 4, 4, 2);
        let fills = [("#ff0000".to_string(), 1.0), ("#00ff00".to_string(), 1.0)];
        assert!(
            from_map(&map, &fills, &options()).is_err(),
            "普通 from_map 对 closed 边内部自触的严格拒绝必须保持"
        );
        let doc = from_pixel_map(&map, &fills, &options())
            .expect("raw 入口必须拆出 closed 边内部自触接点");
        assert_unit_pixel_grid(&doc);
        let touching = touching_edges(&doc, 2.0, 2.0);
        assert!(!touching.is_empty());
        assert_precise_closure(&doc);
        // 上游可把上述对角像素拆成两个自环。另造一条真正的八字边，
        // 明确覆盖S..C / C..C / C..S三片，不能假设上游必选同一个环缝。
        let mut witness = synthetic_doc(
            vec![vec![
                p(1., 1.),
                p(2., 1.),
                p(2., 2.),
                p(3., 2.),
                p(3., 3.),
                p(2., 3.),
                p(2., 2.),
                p(1., 2.),
                p(1., 1.),
            ]],
            vec![(100, 100)],
        );
        witness.edges[0].closed = true;
        assert!(
            crate::topology::validate(&witness).is_err(),
            "原八字边的内部接触仍应被普通严格门拒绝"
        );
        split_existing_contacts(&mut witness, &options()).unwrap();
        assert_eq!(witness.edges.len(), 3);
        assert_precise_closure(&witness);
        assert!(crate::topology::validate(&witness).is_ok());
        // 自触拆分：中间 C..C 片段精确闭合，外侧片段保持 open。
        let touching_vec: Vec<_> = witness.edges.iter().collect();
        assert!(
            touching_vec.iter().any(|e| e.closed),
            "自触片段（首尾同为接点格点）必须精确闭合"
        );
        assert!(
            touching_vec.iter().any(|e| !e.closed),
            "外侧拆分段必须保持 open"
        );
        for e in &touching_vec {
            if e.closed {
                assert_ne!(
                    e.start_node, e.end_node,
                    "精确闭合片保留各自逻辑 node，不得焊接"
                );
            }
        }
        // 未接触接点的 closed 外边保持闭合。
        assert!(
            doc.edges.iter().any(|e| e.closed),
            "未接触接点的 closed 外边必须保持 closed"
        );
        assert_ring_polylines_match(&map, &doc);
    }

    fn synthetic_doc(paths: Vec<Vec<Point>>, nodes: Vec<(u32, u32)>) -> Document {
        Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: None,
            width: 64,
            height: 64,
            generation: 0,
            faces: vec![],
            edges: paths
                .into_iter()
                .enumerate()
                .map(|(id, pts)| SharedEdge {
                    id,
                    left: None,
                    right: None,
                    start_node: nodes[id].0,
                    end_node: nodes[id].1,
                    closed: false,
                    fit: crate::preserve_polyline(&pts, 0.5).unwrap(),
                    source_points: pts,
                })
                .collect(),
        }
    }

    /// 既有 raw 自环：closed=false 但 start/end 同 node 且 source 首尾相等——raw 入口
    /// 仅规范 closed=true，保留 node 身份与 fit 逐值，不焊接、不重发 node。
    #[test]
    fn open_self_loop_is_normalized_to_closed_without_rewelding() {
        let mut doc = synthetic_doc(
            vec![
                vec![
                    p(2.0, 2.0),
                    p(3.0, 2.0),
                    p(3.0, 3.0),
                    p(2.0, 3.0),
                    p(2.0, 2.0),
                ],
                vec![p(10.0, 10.0), p(11.0, 10.0)],
            ],
            vec![(7, 7), (8, 9)],
        );
        let fit_snapshot = serde_json::to_vec(&doc.edges[0].fit).unwrap();
        split_existing_contacts(&mut doc, &options()).expect("自环输入通过格证明且不拆边");
        assert_eq!(doc.edges.len(), 2, "无接点时不得拆边");
        let e = &doc.edges[0];
        assert!(e.closed, "首尾相等的既有自环必须规范为 closed=true");
        assert_eq!(e.start_node, 7, "start node 身份必须保留");
        assert_eq!(e.end_node, 7, "end node 身份必须保留，不得焊接或重发");
        assert_eq!(
            serde_json::to_vec(&e.fit).unwrap(),
            fit_snapshot,
            "fit 必须逐值保留"
        );
        assert_precise_closure(&doc);
    }

    /// 来源证明：非单位步、非整数格点、非有限坐标都必须显式拒绝（不是 refined 重命名通道）。
    #[test]
    fn non_grid_non_unit_or_non_finite_input_is_rejected() {
        let mut doc = synthetic_doc(vec![vec![p(0.0, 0.0), p(1.0, 1.0)]], vec![(0, 1)]);
        assert!(
            split_existing_contacts(&mut doc, &options())
                .expect_err("对角非单位步必须拒绝")
                .contains("格"),
            "拒绝信息必须说明非单位像素格"
        );
        let mut doc = synthetic_doc(vec![vec![p(0.25, 0.25), p(1.25, 0.25)]], vec![(0, 1)]);
        assert!(split_existing_contacts(&mut doc, &options()).is_err());
        let mut doc = synthetic_doc(
            vec![vec![
                p(0.0, 0.0),
                Point {
                    x: f64::NAN,
                    y: 1.0,
                },
            ]],
            vec![(0, 1)],
        );
        assert!(split_existing_contacts(&mut doc, &options()).is_err());
    }

    /// 正长度重叠在拆出端点后仍被拓扑门拒绝，不得靠 raw 入口放行。
    #[test]
    fn positive_overlap_still_rejected_after_split() {
        let mut doc = synthetic_doc(
            vec![
                vec![p(0.0, 0.0), p(1.0, 0.0), p(2.0, 0.0)],
                vec![p(1.0, 0.0), p(2.0, 0.0)],
            ],
            vec![(0, 1), (2, 3)],
        );
        split_existing_contacts(&mut doc, &options())
            .expect("单位格输入本身先通过格证明并在 (1,0) 拆边");
        assert_eq!(doc.edges.len(), 3, "第一条边必须在接点 (1,0) 处拆成两段");
        let err = crate::topology::validate(&doc).expect_err("正长度重叠仍必须被拓扑门拒绝");
        assert!(err.contains("交叉"), "拒绝原因必须是交叉/重叠: {err}");
    }

    /// 未拆边保留原 fit 逐值；被拆段换新 fit；id 连续重排。
    #[test]
    fn unsplit_edges_keep_original_fit_and_ids_stay_contiguous() {
        let mut doc = synthetic_doc(
            vec![
                vec![p(5.0, 5.0), p(6.0, 5.0), p(7.0, 5.0)],
                vec![p(0.0, 0.0), p(1.0, 0.0), p(2.0, 0.0)],
                vec![p(1.0, 0.0), p(1.0, 1.0)],
            ],
            vec![(10, 11), (0, 1), (2, 3)],
        );
        // 给未拆边一个可识别的非默认 fit 标记。
        let marker = Fit {
            max_error: 0.125,
            ..doc.edges[0].fit.clone()
        };
        doc.edges[0].fit = marker.clone();
        split_existing_contacts(&mut doc, &options()).expect("单位格输入拆分成功");
        assert_eq!(doc.edges.len(), 4, "一条边被拆成两段后共 4 条");
        for (i, e) in doc.edges.iter().enumerate() {
            assert_eq!(e.id, i, "拆边后 id 必须连续重排");
        }
        let clean = &doc.edges[0];
        assert_eq!(
            clean.source_points,
            vec![p(5.0, 5.0), p(6.0, 5.0), p(7.0, 5.0)],
            "未拆边 source_points 不得改变"
        );
        assert_eq!(
            serde_json::to_vec(&clean.fit).unwrap(),
            serde_json::to_vec(&marker).unwrap(),
            "未拆边必须保留原 fit 逐值"
        );
        // 被拆边各段首尾坐标与原折线逐值拼接一致。
        let joined: Vec<Vec<Point>> = doc.edges[1..=2]
            .iter()
            .map(|e| e.source_points.clone())
            .collect();
        let mut rebuilt = joined[0].clone();
        rebuilt.extend(joined[1].iter().skip(1).copied());
        assert_eq!(rebuilt, vec![p(0.0, 0.0), p(1.0, 0.0), p(2.0, 0.0)]);
        // 新内部 node：两段共享同一接点 node，且不复用既有 node。
        let seg_nodes: Vec<u32> = doc.edges[1..=2]
            .iter()
            .flat_map(|e| [e.start_node, e.end_node])
            .collect();
        assert_eq!(seg_nodes.len(), 4);
        assert_eq!(seg_nodes[0], 0, "拆分段首段 start node 保持原 start_node");
        assert_eq!(seg_nodes[3], 1, "拆分段末段 end node 保持原 end_node");
        assert_eq!(
            seg_nodes[1], seg_nodes[2],
            "相邻拆分段必须共享同一内部接点 node"
        );
        for used in [seg_nodes[0], seg_nodes[1], seg_nodes[3]] {
            assert!(used != 2 && used != 3 && used != 10 && used != 11);
        }
    }
}
