//! 成熟 flo_curves 0.3.1 Schneider 候选；不授予误差/拓扑证书。
//! 不调用有不相邻分块的 fit_curve 包装器。max_error_for_curve 最后取 sqrt，故传距离。
use crate::{Point, Segment};
use flo_curves::{
    Coord2,
    bezier::{BezierCurve, Curve, fit_curve_cubic},
};
const BLOCK_POINTS: usize = 64; // <=100；使上游非协作递归的单次工作可静态界定。
const MAX_POINTS: usize = 100_000;
const MAX_SEGMENTS: usize = 4096;
fn key(p: Point) -> (u64, u64) {
    (p.x.to_bits(), p.y.to_bits())
}
fn from(p: Coord2) -> Point {
    Point { x: p.0, y: p.1 }
}
pub(crate) struct Generated {
    pub segments: Vec<Segment>,
    pub end_indices: Vec<usize>,
}
pub(crate) fn fit_segments(
    seed: &[Point],
    cuts: &[usize],
    incoming: &[Option<Point>],
    outgoing: &[Option<Point>],
    tolerance: f64,
    charge: &mut impl FnMut(usize) -> Result<(), String>,
) -> Result<Generated, String> {
    // 所有长度先检查；无未知长数组clone/遍历或上游调用。
    if !(2..=MAX_POINTS).contains(&seed.len())
        || cuts.len() < 2
        || cuts.len() > MAX_POINTS
        || incoming.len() != seed.len()
        || outgoing.len() != seed.len()
        || !tolerance.is_finite()
        || tolerance <= 0.
    {
        return Err("Schneider输入数量或容差无效".into());
    }
    charge(
        seed.len()
            .checked_mul(3)
            .and_then(|n| n.checked_add(cuts.len()))
            .ok_or("Schneider前检计数溢出")?,
    )?;
    if seed
        .iter()
        .any(|p| !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > 65552. || p.y.abs() > 65552.)
        || incoming
            .iter()
            .chain(outgoing)
            .flatten()
            .any(|p| !p.x.is_finite() || !p.y.is_finite())
        || cuts.first() != Some(&0)
        || cuts.last() != Some(&(seed.len() - 1))
        || cuts.windows(2).any(|p| p[0] >= p[1] || p[1] >= seed.len())
    {
        return Err("Schneider点或切点无效".into());
    }
    let mut result = Generated {
        segments: Vec::new(),
        end_indices: Vec::new(),
    };
    for cut in cuts.windows(2) {
        let mut a = cut[0];
        let finish = cut[1];
        while a < finish {
            charge(1)?;
            let mut b = a.saturating_add(BLOCK_POINTS - 1).min(finish);
            // 自由闭环不能以同一点作单个C的两端。只分解候选，不移动/删去原测量。
            if key(seed[a]) == key(seed[b]) {
                charge(b - a + 1)?;
                b = (a + 1..b)
                    .max_by(|&i, &j| {
                        (seed[i].x - seed[a].x)
                            .hypot(seed[i].y - seed[a].y)
                            .total_cmp(&(seed[j].x - seed[a].x).hypot(seed[j].y - seed[a].y))
                    })
                    .ok_or("Schneider几何拒绝：闭跨度退化")?;
            }
            if key(seed[a]) == key(seed[b])
                || seed[a..=b].windows(2).any(|p| key(p[0]) == key(p[1]))
            {
                return Err("Schneider几何拒绝：相邻点或闭跨度退化".into());
            }
            let n = b - a + 1;
            // 单块<=64。每层最多4次重参数化；每节点至多25个点遍历，严格分裂树
            // sum(node.len)<=n²。预付25n²个点遍历单位；内核无无界循环/外部调用。
            // 不是机器指令/墙钟证明；原95s协作scope与进程监管独立存在。
            charge(
                n.checked_mul(n)
                    .and_then(|n| n.checked_mul(25))
                    .ok_or("Schneider内核计数溢出")?,
            )?;
            let t1 = outgoing[a].ok_or("Schneider几何拒绝：起始切线缺失")?;
            let t2 = incoming[b].ok_or("Schneider几何拒绝：终止切线缺失")?;
            if t1.x.hypot(t1.y) == 0. || t2.x.hypot(t2.y) == 0. {
                return Err("Schneider几何拒绝：零切线".into());
            }
            let points = seed[a..=b]
                .iter()
                .map(|p| Coord2(p.x, p.y))
                .collect::<Vec<_>>();
            crate::optional_budget::check()?;
            let fitted: Vec<Curve<Coord2>> = fit_curve_cubic(
                &points,
                &Coord2(t1.x, t1.y),
                &Coord2(-t2.x, -t2.y),
                tolerance,
            );
            crate::optional_budget::check()?;
            if fitted.is_empty() || fitted.len() > n - 1 {
                return Err("Schneider内核段数不变量失败".into());
            }
            let mut cursor = a;
            for c in fitted {
                charge(1)?;
                let (cp1, cp2) = c.control_points();
                let cp1 = from(cp1);
                let cp2 = from(cp2);
                let to = from(c.end_point());
                if [from(c.start_point()), cp1, cp2, to]
                    .iter()
                    .any(|p| !p.x.is_finite() || !p.y.is_finite())
                {
                    return Err("Schneider几何拒绝：非有限候选".into());
                }
                if key(from(c.start_point())) != key(seed[cursor]) {
                    return Err("Schneider内核起点谱系不一致".into());
                }
                let mut found = None;
                for i in cursor + 1..=b {
                    charge(1)?;
                    if key(seed[i]) == key(to) {
                        found = Some(i);
                        break;
                    }
                }
                let end = found.ok_or("Schneider内核端点谱系不一致")?;
                if result.segments.len() >= MAX_SEGMENTS {
                    return Err("Schneider候选超过4096段".into());
                }
                result.segments.push(Segment::Cubic {
                    control1: cp1,
                    control2: cp2,
                    to,
                });
                result.end_indices.push(end);
                cursor = end;
            }
            if cursor != b {
                return Err("Schneider内核未覆盖分块终点".into());
            }
            // 共享端点，不能以 b+1 开启下块；每条原连接均被覆盖。
            a = b;
        }
    }
    Ok(result)
}
#[cfg(test)]
pub(crate) fn candidate(
    source: &[Point],
    tolerance: f64,
    hard: &[usize],
) -> Result<crate::Fit, String> {
    crate::shared_tangent::schneider_candidate(source, tolerance, hard).map(|c| c.fit)
}
