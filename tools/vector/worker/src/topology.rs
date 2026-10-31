//! 与距离门槛独立的拓扑门槛；近似不确定时拒绝候选，由调用方回退测量折线。
use crate::document::{Document, oriented};
use crate::{Point, Segment};
use inkvec_core::predicates;

// 仅显式研究入口安装；None不触碰父账。事件计数不等于CPU/分配器最坏界。
type SharedMeter<'a> = Option<&'a dyn Fn(usize) -> Result<(), TopologyFailure>>;
fn parent_only(meter: SharedMeter<'_>, n: usize) -> Result<(), TopologyFailure> {
    if let Some(meter) = meter {
        meter(n)?;
    }
    Ok(())
}

pub(crate) fn validate_with_curve_proof_metered(
    doc: &Document,
    meter: &dyn Fn(usize) -> Result<(), TopologyFailure>,
) -> Result<(), TopologyFailure> {
    curve_proof::source_inner(doc, Some(meter))?;
    let flat = curve_proof::fitted_inner(doc, curve_proof::Limits::default(), None, Some(meter))?;
    curve_proof::rings_inner(doc, &flat, Some(meter))
}

fn core(p: Point) -> inkvec_core::Point {
    inkvec_core::Point::new(p.x, p.y)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TopologyLayer {
    Source,
    Fitted,
    Structure,
    Budget,
}

#[derive(Debug, Clone)]
pub(crate) struct TopologyFailure {
    pub message: String,
    pub edges: Option<Vec<usize>>,
    pub layer: TopologyLayer,
    pub segments: Option<Vec<(usize, usize)>>,
}

pub(crate) fn source_problem(doc: &Document) -> Result<(), TopologyFailure> {
    curve_proof::source(doc)
}

pub(crate) fn fit_problem_with_curve_proof(doc: &Document) -> Result<(), TopologyFailure> {
    curve_proof::fitted(doc, curve_proof::Limits::default()).map(|_| ())
}

pub(crate) fn validate_with_curve_proof(doc: &Document) -> Result<(), TopologyFailure> {
    source_problem(doc)?;
    fitted_and_rings_problem(doc)
}
/// 仅供拥有doc且已证明source、后续只改变Fit的局部循环使用；最终仍须完整validate。
pub(crate) fn fitted_and_rings_problem(doc: &Document) -> Result<(), TopologyFailure> {
    let flat = curve_proof::fitted(doc, curve_proof::Limits::default())?;
    curve_proof::rings(doc, &flat)
}
pub(crate) fn individual_cubic_conflicts(
    doc: &Document,
) -> Result<Vec<(usize, usize)>, TopologyFailure> {
    curve_proof::individual_cubic_conflicts(doc)
}

/// 收集最多64条现有Fitted拒绝见证；非空列表不是通过证书。全局Budget/Structure不降为局部见证。
pub(crate) fn fitted_conflicts_and_rings(
    doc: &Document,
) -> Result<Vec<TopologyFailure>, TopologyFailure> {
    curve_proof::fitted_conflicts_and_rings(doc)
}

// 仅供显式flat profile调用；旧validate及其浮点运算、预算入口不变。
mod curve_proof {
    use super::*;

    fn failure(
        layer: TopologyLayer,
        message: impl Into<String>,
        edges: Option<Vec<usize>>,
    ) -> TopologyFailure {
        TopologyFailure {
            layer,
            message: message.into(),
            edges,
            segments: None,
        }
    }
    fn budget(message: impl Into<String>) -> TopologyFailure {
        failure(TopologyLayer::Budget, message, None)
    }
    fn conflict(layer: TopologyLayer, message: &str, ids: &[usize]) -> TopologyFailure {
        let mut ids = ids.to_vec();
        ids.sort_unstable();
        ids.dedup();
        failure(layer, message, Some(ids))
    }
    fn conflict_pieces(message: &str, pieces: &[(usize, usize)]) -> TopologyFailure {
        let mut pieces = pieces.to_vec();
        pieces.sort_unstable();
        pieces.dedup();
        let mut problem = conflict(
            TopologyLayer::Fitted,
            message,
            &pieces.iter().map(|p| p.0).collect::<Vec<_>>(),
        );
        problem.segments = Some(pieces);
        problem
    }

    #[derive(Clone, Copy)]
    pub(super) struct Limits {
        pub work: usize,
        pub visits: usize,
        pub pairs: usize,
    }
    impl Default for Limits {
        fn default() -> Self {
            Self {
                work: 2_000_000,
                visits: 16_000_000,
                pairs: 2_000_000,
            }
        }
    }
    struct Work<'a> {
        meter: SharedMeter<'a>,
        used: usize,
        limit: usize,
    }
    impl Work<'_> {
        fn tick(&mut self) -> Result<(), TopologyFailure> {
            self.charge(1)
        }
        fn charge(&mut self, amount: usize) -> Result<(), TopologyFailure> {
            parent_only(self.meter, amount)?;
            self.used = self
                .used
                .checked_add(amount)
                .ok_or_else(|| budget("局部曲线工作计数溢出"))?;
            if self.used > self.limit {
                return Err(budget("局部曲线证明超过工作预算"));
            }
            Ok(())
        }
    }

    // 每步向外一ULP包含IEEE-754基本运算的舍入；初始控制点是精确f64值。
    // 区间只用于证明，不写回原控制点/测量线；不靠缩小0.001展开误差接受曲线。
    #[derive(Clone, Copy, Debug)]
    struct Interval {
        lo: f64,
        hi: f64,
    }
    impl Interval {
        fn exact(x: f64) -> Self {
            Self { lo: x, hi: x }
        }
        fn add(self, b: Self) -> Self {
            Self {
                lo: (self.lo + b.lo).next_down(),
                hi: (self.hi + b.hi).next_up(),
            }
        }
        fn sub(self, b: Self) -> Self {
            Self {
                lo: (self.lo - b.hi).next_down(),
                hi: (self.hi - b.lo).next_up(),
            }
        }
        fn scale(self, x: f64) -> Self {
            if x == 0. {
                return Self::exact(0.);
            }
            let (lo, hi) = if x > 0. {
                (self.lo * x, self.hi * x)
            } else {
                (self.hi * x, self.lo * x)
            };
            Self {
                lo: lo.next_down(),
                hi: hi.next_up(),
            }
        }
        fn midpoint(self, b: Self) -> Self {
            // 同一个精确数的中点仍是该数；不把端点驻点的人为区间宽度递归放大。
            if self.lo == self.hi && self.lo == b.lo && b.lo == b.hi {
                return self;
            }
            self.scale(0.5).add(b.scale(0.5))
        }
        fn mul(self, b: Self) -> Self {
            let products = [
                self.lo * b.lo,
                self.lo * b.hi,
                self.hi * b.lo,
                self.hi * b.hi,
            ];
            Self {
                lo: products
                    .into_iter()
                    .fold(f64::INFINITY, f64::min)
                    .next_down(),
                hi: products
                    .into_iter()
                    .fold(f64::NEG_INFINITY, f64::max)
                    .next_up(),
            }
        }
        fn divide_positive(self, denominator: f64) -> Self {
            Self {
                lo: (self.lo / denominator).next_down(),
                hi: (self.hi / denominator).next_up(),
            }
        }
        fn union(self, b: Self) -> Self {
            Self {
                lo: self.lo.min(b.lo),
                hi: self.hi.max(b.hi),
            }
        }
    }
    #[derive(Clone, Copy, Debug)]
    struct BoxPoint {
        x: Interval,
        y: Interval,
    }
    impl BoxPoint {
        fn exact(p: Point) -> Self {
            Self {
                x: Interval::exact(p.x),
                y: Interval::exact(p.y),
            }
        }
        fn midpoint(self, b: Self) -> Self {
            Self {
                x: self.x.midpoint(b.x),
                y: self.y.midpoint(b.y),
            }
        }
        fn union(self, b: Self) -> Self {
            Self {
                x: self.x.union(b.x),
                y: self.y.union(b.y),
            }
        }
        fn project(self, axis: Point) -> Interval {
            self.x.scale(axis.x).add(self.y.scale(axis.y))
        }
        fn relative(self, p: Self) -> Self {
            Self {
                x: self.x.sub(p.x),
                y: self.y.sub(p.y),
            }
        }
    }
    #[derive(Clone, Copy)]
    struct Hull {
        p: [Point; 4],
        enclosure: [BoxPoint; 4],
        len: usize,
        depth: usize,
    }
    impl Hull {
        fn new(p: [Point; 4], len: usize) -> Self {
            Self {
                enclosure: p.map(BoxPoint::exact),
                p,
                len,
                depth: 0,
            }
        }
        fn bounds(self) -> [f64; 4] {
            self.enclosure[..self.len].iter().fold(
                [
                    f64::INFINITY,
                    f64::INFINITY,
                    f64::NEG_INFINITY,
                    f64::NEG_INFINITY,
                ],
                |b, p| {
                    [
                        b[0].min(p.x.lo),
                        b[1].min(p.y.lo),
                        b[2].max(p.x.hi),
                        b[3].max(p.y.hi),
                    ]
                },
            )
        }
        fn split(self) -> (Self, Self) {
            fn mid(a: Point, b: Point) -> Point {
                Point {
                    x: (a.x + b.x) * 0.5,
                    y: (a.y + b.y) * 0.5,
                }
            }
            let [a, b, c, d] = self.p;
            let ab = mid(a, b);
            let bc = mid(b, c);
            let cd = mid(c, d);
            let abc = mid(ab, bc);
            let bcd = mid(bc, cd);
            let m = mid(abc, bcd);
            let [ia, ib, ic, id] = self.enclosure;
            let iab = ia.midpoint(ib);
            let ibc = ib.midpoint(ic);
            let icd = ic.midpoint(id);
            let iabc = iab.midpoint(ibc);
            let ibcd = ibc.midpoint(icd);
            let im = iabc.midpoint(ibcd);
            let enclosed = |intervals: [BoxPoint; 4], nominal: [Point; 4]| {
                std::array::from_fn(|i| intervals[i].union(BoxPoint::exact(nominal[i])))
            };
            (
                Self {
                    p: [a, ab, abc, m],
                    enclosure: enclosed([ia, iab, iabc, im], [a, ab, abc, m]),
                    len: 4,
                    depth: self.depth + 1,
                },
                Self {
                    p: [m, bcd, cd, d],
                    enclosure: enclosed([im, ibcd, icd, id], [m, bcd, cd, d]),
                    len: 4,
                    depth: self.depth + 1,
                },
            )
        }
    }
    #[derive(Clone, Copy)]
    struct Contact {
        point: BoxPoint,
        a_end: bool,
        b_end: bool,
    }

    fn projected(h: Hull, axis: Point) -> Interval {
        h.enclosure[..h.len].iter().map(|p| p.project(axis)).fold(
            Interval {
                lo: f64::INFINITY,
                hi: f64::NEG_INFINITY,
            },
            Interval::union,
        )
    }
    fn injective_projection(h: Hull, work: &mut Work) -> Result<bool, TopologyFailure> {
        if h.len == 2 {
            return Ok(h.p[0] != h.p[1]);
        }
        // 精确原控制点中，前三点共线而末点在线外时，沿该直线法向的
        // Bezier投影为k*t³；反向同理。k非零，故严格单调，允许真正的端点驻点。
        // 不用近共线/舍入后的相等代替此符号证书。
        if h.enclosure
            .iter()
            .all(|p| p.x.lo == p.x.hi && p.y.lo == p.y.hi)
        {
            for p in [h.p, [h.p[3], h.p[2], h.p[1], h.p[0]]] {
                work.tick()?;
                if let Some(q) = p[..3].iter().copied().find(|&q| q != p[0]) {
                    if p[..3]
                        .iter()
                        .all(|&r| predicates::orient2d(core(p[0]), core(q), core(r)) == 0.)
                        && predicates::orient2d(core(p[0]), core(q), core(p[3])) != 0.
                    {
                        return Ok(true);
                    }
                }
            }
        }
        // 将两个中间控制点投影限制在不同端点之间，归一化后属于[0,1]²。
        // 导数对这两个控制值仿射；四角分别是3t²、3(1-t)²、6t(1-t)、
        // 3(1-2t)²，均非负且不恒零，因此投影严格单调，piece自身不会重访。
        // 不用“平到0.001”代替单射证明，也不假设共线退化可被自交公式识别。
        for coordinate in 0..3 {
            work.tick()?;
            let axis = Point {
                x: h.p[3].x - h.p[0].x,
                y: h.p[3].y - h.p[0].y,
            };
            let values = h.enclosure.map(|p| match coordinate {
                0 => p.x,
                1 => p.y,
                _ => p.project(axis),
            });
            let increasing = values[0].hi < values[3].lo
                && values[1..3]
                    .iter()
                    .all(|v| v.lo >= values[0].hi && v.hi <= values[3].lo);
            let decreasing = values[3].hi < values[0].lo
                && values[1..3]
                    .iter()
                    .all(|v| v.lo >= values[3].hi && v.hi <= values[0].lo);
            if increasing || decreasing {
                return Ok(true);
            }
        }
        Ok(false)
    }
    fn collinear_retrace(p: [Point; 4]) -> bool {
        let Some(anchor) = p.iter().copied().rev().find(|&q| q != p[0]) else {
            return false;
        };
        if p.iter()
            .any(|&q| predicates::orient2d(core(p[0]), core(anchor), core(q)) != 0.)
        {
            return false;
        }
        if p[0] == p[3] {
            return true;
        }
        let x = (p[3].x - p[0].x).abs() >= (p[3].y - p[0].y).abs();
        let v = p.map(|q| if x { q.x } else { q.y });
        let sign = if v[3] > v[0] { 1. } else { -1. };
        let a = Interval::exact(v[1]).sub(Interval::exact(v[0])).scale(sign);
        let b = Interval::exact(v[2]).sub(Interval::exact(v[1])).scale(sign);
        let c = Interval::exact(v[3]).sub(Interval::exact(v[2])).scale(sign);
        // 退化共线cubic若在起点、终点或t=1/2处严格反向，连续曲线必有重访。
        // 区间上界<0才判真实回折；其它疑难情况留给有限单射/分离证明，不能猜。
        [a, c, a.scale(0.25).add(b.scale(0.5)).add(c.scale(0.25))]
            .iter()
            .any(|v| v.hi < 0.)
    }
    fn cubic_conflict(p: [Point; 4]) -> bool {
        collinear_retrace(p)
            || inkvec_fit::curves::cubic_self_intersects(
                core(p[0]),
                core(p[1]),
                core(p[2]),
                core(p[3]),
            )
    }
    pub(super) fn individual_cubic_conflicts(
        doc: &Document,
    ) -> Result<Vec<(usize, usize)>, TopologyFailure> {
        preflight(doc, true)?;
        let mut work = Work {
            meter: None,
            used: 0,
            limit: 2_000_000,
        };
        let mut pieces = Vec::new();
        for edge in &doc.edges {
            let mut from = edge.fit.start;
            for (segment, s) in edge.fit.segments.iter().enumerate() {
                work.tick()?;
                if let Segment::Cubic {
                    control1,
                    control2,
                    to,
                } = *s
                {
                    if cubic_conflict([from, control1, control2, to]) {
                        if pieces.len() >= 16_384 {
                            return Err(budget("批量单曲线见证超过预算"));
                        }
                        pieces.push((edge.id, segment));
                    }
                }
                from = match *s {
                    Segment::Line { to } | Segment::Cubic { to, .. } => to,
                };
            }
        }
        Ok(pieces)
    }
    fn halfspace(h: Hull, axis: Point, p: BoxPoint, at_end: bool) -> (bool, bool) {
        let end = if at_end { h.len - 1 } else { 0 };
        let mut positive = true;
        let mut negative = true;
        let mut strict = false;
        for (i, q) in h.enclosure[..h.len].iter().enumerate() {
            let exact_contact = q.x.lo == q.x.hi
                && q.y.lo == q.y.hi
                && p.x.lo == p.x.hi
                && p.y.lo == p.y.hi
                && q.x.lo == p.x.lo
                && q.y.lo == p.y.lo;
            if i == end || (i > 0 && i + 1 < h.len && exact_contact) {
                continue;
            }
            strict = true;
            let d = q.relative(p).project(axis);
            positive &= d.lo > 0.;
            negative &= d.hi < 0.;
        }
        (strict && positive, strict && negative)
    }
    fn on_axis(
        a: Hull,
        b: Hull,
        contact: Option<Contact>,
        axis: Point,
        work: &mut Work,
    ) -> Result<bool, TopologyFailure> {
        work.tick()?;
        if !axis.x.is_finite() || !axis.y.is_finite() || (axis.x == 0. && axis.y == 0.) {
            return Ok(false);
        }
        let pa = projected(a, axis);
        let pb = projected(b, axis);
        if pa.hi < pb.lo || pb.hi < pa.lo {
            return Ok(true);
        }
        if let Some(c) = contact {
            let (ap, an) = halfspace(a, axis, c.point, c.a_end);
            let (bp, bn) = halfspace(b, axis, c.point, c.b_end);
            // 除已证明共享的那个端点外，控制点严格位于相反开半平面。
            if (ap && bn) || (an && bp) {
                return Ok(true);
            }
        }
        Ok(false)
    }
    fn separated(
        a: Hull,
        b: Hull,
        contact: Option<Contact>,
        work: &mut Work,
    ) -> Result<bool, TopologyFailure> {
        if on_axis(a, b, contact, Point { x: 1., y: 0. }, work)?
            || on_axis(a, b, contact, Point { x: 0., y: 1. }, work)?
        {
            return Ok(true);
        }
        for h in [a, b] {
            for i in 0..h.len {
                for j in i + 1..h.len {
                    let axis = Point {
                        x: h.p[j].y - h.p[i].y,
                        y: h.p[i].x - h.p[j].x,
                    };
                    if on_axis(a, b, contact, axis, work)? {
                        return Ok(true);
                    }
                }
            }
        }
        if let Some(c) = contact {
            let origin = if c.a_end { a.p[a.len - 1] } else { a.p[0] };
            // 接点的切向二分方向；同向回折不会得到相反开半平面的证明。
            for p in &a.p[..a.len] {
                for q in &b.p[..b.len] {
                    let va = Point {
                        x: p.x - origin.x,
                        y: p.y - origin.y,
                    };
                    let vb = Point {
                        x: q.x - origin.x,
                        y: q.y - origin.y,
                    };
                    let na = va.x.hypot(va.y);
                    let nb = vb.x.hypot(vb.y);
                    if na > 0. && nb > 0. {
                        let axis = Point {
                            x: vb.x / nb - va.x / na,
                            y: vb.y / nb - va.y / na,
                        };
                        if on_axis(a, b, contact, axis, work)? {
                            return Ok(true);
                        }
                    } else {
                        work.tick()?;
                    }
                }
            }
        }
        Ok(false)
    }
    fn prove(
        a: Hull,
        b: Hull,
        contact: Option<Contact>,
        work: &mut Work,
    ) -> Result<bool, TopologyFailure> {
        work.tick()?;
        if separated(a, b, contact, work)? {
            return Ok(true);
        }
        if a.len == 2 && b.len == 2 {
            return Ok(false);
        }
        if a.depth >= 24 || b.depth >= 24 {
            // 这一对局部凸包未获证书，不接受曲线；调用方保留具体边见证。
            // 与Work/全图访问耗尽不同：全局预算仍返回Budget且无可自动回退的边。
            return Ok(false);
        }
        let ab = a.bounds();
        let bb = b.bounds();
        let split_a = a.len == 4
            && (b.len == 2
                || (ab[2] - ab[0]).max(ab[3] - ab[1]) >= (bb[2] - bb[0]).max(bb[3] - bb[1]));
        if split_a {
            let (l, r) = a.split();
            let lc = contact.filter(|c| !c.a_end);
            let rc = contact.filter(|c| c.a_end);
            Ok(prove(l, b, lc, work)? && prove(r, b, rc, work)?)
        } else {
            let (l, r) = b.split();
            let lc = contact.filter(|c| !c.b_end);
            let rc = contact.filter(|c| c.b_end);
            Ok(prove(a, l, lc, work)? && prove(a, r, rc, work)?)
        }
    }

    fn preflight(doc: &Document, fitted: bool) -> Result<(), TopologyFailure> {
        preflight_inner(doc, fitted, None)
    }
    fn finite_points(
        points: &[Point],
        finite: &dyn Fn(Point) -> bool,
        meter: SharedMeter<'_>,
    ) -> Result<bool, TopologyFailure> {
        for &p in points {
            parent_only(meter, 1)?;
            if !finite(p) {
                return Ok(false);
            }
        }
        Ok(true)
    }
    fn preflight_inner(
        doc: &Document,
        fitted: bool,
        meter: SharedMeter<'_>,
    ) -> Result<(), TopologyFailure> {
        parent_only(meter, 1)?;
        let structure = |m: &str| failure(TopologyLayer::Structure, m, None);
        if doc.width == 0
            || doc.height == 0
            || doc.width > 16384
            || doc.height > 16384
            || doc.width.saturating_mul(doc.height) > 64_000_000
            || doc.edges.len() > 40_000
            || doc.faces.len() > 20_000
        {
            return Err(structure("拓扑文档尺寸或结构预算不合法"));
        }
        let limit = doc.width.max(doc.height) as f64 * 4. + 16.;
        let finite = |p: Point| {
            p.x.is_finite() && p.y.is_finite() && p.x.abs() <= limit && p.y.abs() <= limit
        };
        let mut total = 0usize;
        let mut nodes = std::collections::HashMap::new();
        for (id, e) in doc.edges.iter().enumerate() {
            parent_only(meter, 1)?;
            if id != e.id
                || e.source_points.len() < 2
                || !finite_points(&e.source_points, &finite, meter)?
            {
                return Err(structure("拓扑源记录不合法"));
            }
            total = total.saturating_add(e.source_points.len());
            if fitted {
                total = total.saturating_add(e.fit.segments.len());
            }
            if total > 2_000_000 {
                return Err(budget("拓扑点与拟合段超过预算"));
            }
            for (node, p) in [
                (e.start_node, e.source_points[0]),
                (e.end_node, *e.source_points.last().unwrap()),
            ] {
                if let Some((old, edge)) = nodes.insert(node, (p, id)) {
                    if (p.x - old.x).hypot(p.y - old.y) >= 1e-7 {
                        return Err(conflict(
                            TopologyLayer::Structure,
                            "共享交汇点坐标不一致",
                            &[edge, id],
                        ));
                    }
                }
            }
            if fitted {
                if e.fit.segments.is_empty() || !finite(e.fit.start) {
                    return Err(structure("拓扑拟合记录不合法"));
                }
                for s in &e.fit.segments {
                    parent_only(meter, 1)?;
                    let valid = match *s {
                        Segment::Line { to } => finite(to),
                        Segment::Cubic {
                            control1,
                            control2,
                            to,
                        } => finite(control1) && finite(control2) && finite(to),
                    };
                    if !valid {
                        return Err(structure("拟合控制点超过有限坐标预算"));
                    }
                }
                let end = match *e.fit.segments.last().unwrap() {
                    Segment::Line { to } | Segment::Cubic { to, .. } => to,
                };
                let close = |a: Point, b: Point| (a.x - b.x).hypot(a.y - b.y) < 1e-7;
                if !close(e.fit.start, e.source_points[0])
                    || !close(end, *e.source_points.last().unwrap())
                {
                    return Err(conflict(TopologyLayer::Structure, "边界端点被改变", &[id]));
                }
            }
        }
        let mut references = 0usize;
        parent_only(meter, doc.edges.len())?;
        let mut directions = vec![[false; 2]; doc.edges.len()];
        for f in &doc.faces {
            parent_only(meter, 1)?;
            for ring in &f.rings {
                parent_only(meter, 1)?;
                if ring.is_empty() {
                    return Err(structure("区域环为空"));
                }
                for r in ring {
                    parent_only(meter, 1)?;
                    references = references.saturating_add(1);
                    if references > doc.edges.len().saturating_mul(2) {
                        return Err(budget("区域引用超过预算"));
                    }
                    if r.edge >= doc.edges.len() {
                        return Err(structure("区域引用缺失边界"));
                    }
                    let direction = usize::from(r.reverse);
                    if directions[r.edge][direction] {
                        return Err(structure("区域重复引用共边"));
                    }
                    directions[r.edge][direction] = true;
                }
            }
        }
        Ok(())
    }
    fn contact(a: Line, b: Line, ha: Hull, hb: Hull, doc: &Document) -> Option<Contact> {
        for (ae, p, ia) in [(false, a.a, 0), (true, a.b, ha.len - 1)] {
            for (be, q, ib) in [(false, b.a, 0), (true, b.b, hb.len - 1)] {
                if p != q {
                    continue;
                }
                if a.edge != b.edge {
                    let original = |l: Line, end: bool, p: Point| {
                        let e = &doc.edges[l.edge];
                        if end {
                            l.last_index + 1 == l.count && p == *e.source_points.last().unwrap()
                        } else {
                            l.index == 0 && p == e.source_points[0]
                        }
                    };
                    if !original(a, ae, p) || !original(b, be, q) {
                        continue;
                    }
                }
                // 同边相邻piece由同一deCasteljau节点产生；跨边仅接受真实源端点精确相同。
                return Some(Contact {
                    point: ha.enclosure[ia].union(hb.enclosure[ib]),
                    a_end: ae,
                    b_end: be,
                });
            }
        }
        None
    }
    fn query(
        doc: &Document,
        items: &[Line],
        hulls: Option<&[Hull]>,
        layer: TopologyLayer,
        limits: Limits,
        work: &mut Work,
    ) -> Result<(), TopologyFailure> {
        query_inner(doc, items, hulls, layer, limits, work, None)
    }
    // 同一BVH的无序叶对。self节点分成LL/LR/RR；异节点的笛卡尔积只拆一侧，
    // 因此每个unordered leafpair恰好一次。每个pop实际计访问，栈push固定有界。
    struct PairTraversal<'a> {
        meter: SharedMeter<'a>,
        nodes: &'a [BoundsNode],
        stack: Vec<(usize, usize)>,
        visits: usize,
        limit: usize,
    }
    impl<'a> PairTraversal<'a> {
        fn new(nodes: &'a [BoundsNode], root: usize, limit: usize) -> Self {
            Self::with_meter(nodes, root, limit, None)
        }
        fn with_meter(
            nodes: &'a [BoundsNode],
            root: usize,
            limit: usize,
            meter: SharedMeter<'a>,
        ) -> Self {
            Self {
                meter,
                nodes,
                stack: vec![(root, root)],
                visits: 0,
                limit,
            }
        }
        fn next(&mut self) -> Result<Option<(usize, usize)>, TopologyFailure> {
            while let Some((left, right)) = self.stack.pop() {
                parent_only(self.meter, 1)?;
                self.visits = self.visits.saturating_add(1);
                if self.visits > self.limit {
                    return Err(budget("拓扑空间索引遍历超过预算"));
                }
                crate::optional_budget::check().map_err(budget)?;
                let (a, b) = (self.nodes[left], self.nodes[right]);
                if !overlaps(a.bounds, b.bounds) {
                    continue;
                }
                if left == right {
                    if let Some([l, r]) = a.children {
                        self.stack.push((r, r));
                        self.stack.push((l, r));
                        self.stack.push((l, l));
                    }
                    continue;
                }
                match (a.children, b.children) {
                    (None, None) => {
                        let (i, j) = if a.item < b.item {
                            (a.item, b.item)
                        } else {
                            (b.item, a.item)
                        };
                        if i < j {
                            return Ok(Some((i, j)));
                        }
                    }
                    (Some([l, r]), None) => {
                        self.stack.push((r, right));
                        self.stack.push((l, right));
                    }
                    (None, Some([l, r])) => {
                        self.stack.push((left, r));
                        self.stack.push((left, l));
                    }
                    (Some([al, ar]), Some([bl, br])) => {
                        let span_a = (a.bounds[2] - a.bounds[0]).max(a.bounds[3] - a.bounds[1]);
                        let span_b = (b.bounds[2] - b.bounds[0]).max(b.bounds[3] - b.bounds[1]);
                        if span_a > span_b || (span_a == span_b && left <= right) {
                            self.stack.push((ar, right));
                            self.stack.push((al, right));
                        } else {
                            self.stack.push((left, br));
                            self.stack.push((left, bl));
                        }
                    }
                }
            }
            Ok(None)
        }
    }

    fn query_inner(
        doc: &Document,
        items: &[Line],
        hulls: Option<&[Hull]>,
        layer: TopologyLayer,
        limits: Limits,
        work: &mut Work,
        mut conflicts: Option<&mut Vec<TopologyFailure>>,
    ) -> Result<(), TopologyFailure> {
        if items.is_empty() {
            return Ok(());
        }
        parent_only(work.meter, items.len())?;
        let mut nodes = Vec::with_capacity(items.len() * 2 - 1);
        let mut ids = (0..items.len()).collect::<Vec<_>>();
        let root = bounds_tree_metered(items, &mut ids, &mut nodes, work.meter)?;
        let mut pairs = PairTraversal::with_meter(&nodes, root, limits.visits, work.meter);
        let mut checks = 0usize;
        while let Some((i, j)) = pairs.next()? {
            parent_only(work.meter, 1)?;
            let a = &items[i];
            checks = checks.saturating_add(1);
            if checks > limits.pairs {
                return Err(budget("拓扑交叉检查超过预算"));
            }
            let b = items[j];
            let allowed = contacts_are_only_shared_endpoint(*a, b, doc);
            if predicates::segments_intersect(core(a.a), core(a.b), core(b.a), core(b.b))
                && !allowed
            {
                let problem = if layer == TopologyLayer::Fitted {
                    conflict_pieces(
                        "候选出现自交、非关联边交叉或重叠",
                        &[(a.edge, a.segment), (b.edge, b.segment)],
                    )
                } else {
                    conflict(layer, "候选出现自交、非关联边交叉或重叠", &[a.edge, b.edge])
                };
                if let Some(out) = conflicts.as_deref_mut() {
                    out.push(problem);
                    if out.len() >= 64 {
                        return Ok(());
                    }
                    continue;
                }
                return Err(problem);
            }
            if let Some(hulls) = hulls {
                if a.error == 0. && b.error == 0. && !allowed {
                    continue;
                }
                let c = allowed
                    .then(|| contact(*a, b, hulls[i], hulls[j], doc))
                    .flatten();
                if allowed && c.is_none() {
                    let problem = conflict_pieces(
                        "共端点缺少精确来源证明",
                        &[(a.edge, a.segment), (b.edge, b.segment)],
                    );
                    if let Some(out) = conflicts.as_deref_mut() {
                        out.push(problem);
                        if out.len() >= 64 {
                            return Ok(());
                        }
                        continue;
                    }
                    return Err(problem);
                }
                if !prove(hulls[i], hulls[j], c, work)? {
                    let problem = conflict_pieces(
                        "局部控制凸包无法严格证明不交叉",
                        &[(a.edge, a.segment), (b.edge, b.segment)],
                    );
                    if let Some(out) = conflicts.as_deref_mut() {
                        out.push(problem);
                        if out.len() >= 64 {
                            return Ok(());
                        }
                        continue;
                    }
                    return Err(problem);
                }
            }
        }
        Ok(())
    }
    #[cfg(test)]
    fn query_inner_oracle(
        doc: &Document,
        items: &[Line],
        hulls: Option<&[Hull]>,
        layer: TopologyLayer,
        limits: Limits,
        work: &mut Work,
        mut conflicts: Option<&mut Vec<TopologyFailure>>,
    ) -> Result<(), TopologyFailure> {
        if items.is_empty() {
            return Ok(());
        }
        let mut nodes = Vec::with_capacity(items.len() * 2 - 1);
        let mut ids = (0..items.len()).collect::<Vec<_>>();
        let root = bounds_tree(items, &mut ids, &mut nodes);
        let mut visits = 0usize;
        let mut checks = 0usize;
        let mut stack = Vec::new();
        for (i, a) in items.iter().enumerate() {
            stack.push(root);
            while let Some(n) = stack.pop() {
                visits = visits.saturating_add(1);
                if visits > limits.visits {
                    return Err(budget("拓扑空间索引遍历超过预算"));
                }
                let n = nodes[n];
                if !overlaps(a.bounds, n.bounds) {
                    continue;
                }
                if let Some([l, r]) = n.children {
                    stack.push(r);
                    stack.push(l);
                    continue;
                }
                if n.item <= i {
                    continue;
                }
                checks = checks.saturating_add(1);
                if checks > limits.pairs {
                    return Err(budget("拓扑交叉检查超过预算"));
                }
                let b = items[n.item];
                let allowed = contacts_are_only_shared_endpoint(*a, b, doc);
                if predicates::segments_intersect(core(a.a), core(a.b), core(b.a), core(b.b))
                    && !allowed
                {
                    let problem = if layer == TopologyLayer::Fitted {
                        conflict_pieces(
                            "候选出现自交、非关联边交叉或重叠",
                            &[(a.edge, a.segment), (b.edge, b.segment)],
                        )
                    } else {
                        conflict(layer, "候选出现自交、非关联边交叉或重叠", &[a.edge, b.edge])
                    };
                    if let Some(out) = conflicts.as_deref_mut() {
                        out.push(problem);
                        if out.len() >= 64 {
                            return Ok(());
                        }
                        continue;
                    }
                    return Err(problem);
                }
                if let Some(hulls) = hulls {
                    if a.error == 0. && b.error == 0. && !allowed {
                        continue;
                    }
                    let c = allowed
                        .then(|| contact(*a, b, hulls[i], hulls[n.item], doc))
                        .flatten();
                    if allowed && c.is_none() {
                        let problem = conflict_pieces(
                            "共端点缺少精确来源证明",
                            &[(a.edge, a.segment), (b.edge, b.segment)],
                        );
                        if let Some(out) = conflicts.as_deref_mut() {
                            out.push(problem);
                            if out.len() >= 64 {
                                return Ok(());
                            }
                            continue;
                        }
                        return Err(problem);
                    }
                    if !prove(hulls[i], hulls[n.item], c, work)? {
                        let problem = conflict_pieces(
                            "局部控制凸包无法严格证明不交叉",
                            &[(a.edge, a.segment), (b.edge, b.segment)],
                        );
                        if let Some(out) = conflicts.as_deref_mut() {
                            out.push(problem);
                            if out.len() >= 64 {
                                return Ok(());
                            }
                            continue;
                        }
                        return Err(problem);
                    }
                }
            }
        }
        Ok(())
    }
    #[cfg(test)]
    pub(super) fn fitted_oracle(
        doc: &Document,
        limits: Limits,
    ) -> Result<Vec<Vec<Point>>, TopologyFailure> {
        fitted_inner_oracle(doc, limits, None)
    }
    #[cfg(test)]
    fn fitted_inner_oracle(
        doc: &Document,
        limits: Limits,
        conflicts: Option<&mut Vec<TopologyFailure>>,
    ) -> Result<Vec<Vec<Point>>, TopologyFailure> {
        preflight(doc, true)?;
        let mut work = Work {
            meter: None,
            used: 0,
            limit: limits.work,
        };
        let mut items = Vec::new();
        let mut hulls = Vec::new();
        let mut flat = Vec::new();
        for e in &doc.edges {
            let start = items.len();
            let mut points = vec![e.fit.start];
            let mut p = e.fit.start;
            for (segment, s) in e.fit.segments.iter().enumerate() {
                work.tick()?;
                let h = match *s {
                    Segment::Line { to } => Hull::new([p, to, to, to], 2),
                    Segment::Cubic {
                        control1,
                        control2,
                        to,
                    } => {
                        if cubic_conflict([p, control1, control2, to]) {
                            return Err(conflict_pieces("单条曲线自交", &[(e.id, segment)]));
                        }
                        Hull::new([p, control1, control2, to], 4)
                    }
                };
                let injective = injective_projection(h, &mut work)?;
                emit(
                    h,
                    injective,
                    e,
                    segment,
                    &mut items,
                    &mut hulls,
                    &mut points,
                    &mut work,
                )?;
                p = h.p[h.len - 1];
            }
            let count = items.len() - start;
            for (index, line) in items[start..].iter_mut().enumerate() {
                line.index = index;
                line.last_index = index;
                line.count = count;
            }
            flat.push(points);
        }
        query_inner_oracle(
            doc,
            &items,
            Some(&hulls),
            TopologyLayer::Fitted,
            limits,
            &mut work,
            conflicts,
        )?;
        Ok(flat)
    }
    #[cfg(test)]
    pub(crate) fn test_pair_list(
        bounds: &[[f64; 4]],
        limit: usize,
    ) -> Result<(Vec<(usize, usize)>, usize), String> {
        if bounds.is_empty() {
            return Ok((vec![], 0));
        }
        let items = bounds
            .iter()
            .enumerate()
            .map(|(i, &b)| Line {
                a: Point { x: b[0], y: b[1] },
                b: Point { x: b[2], y: b[3] },
                edge: i,
                index: 0,
                last_index: 0,
                count: 1,
                closed: false,
                bounds: b,
                error: 0.,
                segment: 0,
                hull: [Point { x: 0., y: 0. }; 4],
                hull_len: 2,
            })
            .collect::<Vec<_>>();
        let mut nodes = vec![];
        let mut ids = (0..items.len()).collect::<Vec<_>>();
        let root = bounds_tree(&items, &mut ids, &mut nodes);
        let mut pairs = PairTraversal::new(&nodes, root, limit);
        let mut output = vec![];
        while let Some(pair) = pairs.next().map_err(|e| e.message)? {
            output.push(pair);
        }
        Ok((output, pairs.visits))
    }
    #[cfg(test)]
    pub(crate) fn test_fitted_query(
        doc: &Document,
        visits: usize,
        legacy: bool,
    ) -> Result<(), String> {
        let limits = Limits {
            visits,
            ..Limits::default()
        };
        if legacy {
            fitted_inner_oracle(doc, limits, None)
        } else {
            fitted_inner(doc, limits, None, None)
        }
        .map(|_| ())
        .map_err(|e| format!("{:?}:{}", e.layer, e.message))
    }
    #[cfg(test)]
    pub(crate) fn test_conflict_count(doc: &Document, legacy: bool) -> Result<usize, String> {
        let mut out = vec![];
        let result = if legacy {
            fitted_inner_oracle(doc, Limits::default(), Some(&mut out))
        } else {
            fitted_inner(doc, Limits::default(), Some(&mut out), None)
        };
        result
            .map(|_| out.len())
            .map_err(|e| format!("{:?}:{}", e.layer, e.message))
    }

    pub(super) fn source(doc: &Document) -> Result<(), TopologyFailure> {
        source_inner(doc, None)
    }
    pub(super) fn source_inner(
        doc: &Document,
        meter: SharedMeter<'_>,
    ) -> Result<(), TopologyFailure> {
        preflight_inner(doc, false, meter)?;
        let paths = doc
            .edges
            .iter()
            .map(|e| {
                parent_only(meter, e.source_points.len())?;
                Ok(e.source_points.clone())
            })
            .collect::<Result<Vec<_>, TopologyFailure>>()?;
        let raw = lines_metered(doc, &paths, false, meter).map_err(budget)?;
        parent_only(meter, raw.len())?;
        let mut items = compact_lines(raw);
        // 仅新平面入口识别同节点的精确首尾自环；旧基线查询语义保持不变。
        for line in &mut items {
            parent_only(meter, 1)?;
            let edge = &doc.edges[line.edge];
            line.closed |= edge.start_node == edge.end_node
                && edge.source_points.first() == edge.source_points.last();
        }
        query(
            doc,
            &items,
            None,
            TopologyLayer::Source,
            Limits::default(),
            &mut Work {
                meter,
                used: 0,
                limit: 2_000_000,
            },
        )?;
        for f in &doc.faces {
            parent_only(meter, 1)?;
            for ring in &f.rings {
                parent_only(meter, 1)?;
                let mut points = Vec::new();
                for r in ring {
                    parent_only(meter, doc.edges[r.edge].source_points.len())?;
                    let mut p = doc.edges[r.edge].source_points.clone();
                    if r.reverse {
                        p.reverse();
                    }
                    if !points.is_empty() {
                        p.remove(0);
                    }
                    parent_only(meter, p.len())?;
                    points.extend(p);
                }
                parent_only(meter, points.len().saturating_sub(1))?;
                if area(&points).abs() < 1e-8 {
                    return Err(conflict(
                        TopologyLayer::Source,
                        "区域源环退化",
                        &ring.iter().map(|r| r.edge).collect::<Vec<_>>(),
                    ));
                }
            }
        }
        Ok(())
    }
    fn emit(
        h: Hull,
        injective: bool,
        e: &crate::document::SharedEdge,
        segment: usize,
        items: &mut Vec<Line>,
        hulls: &mut Vec<Hull>,
        flat: &mut Vec<Point>,
        work: &mut Work,
    ) -> Result<(), TopologyFailure> {
        work.tick()?;
        if h.depth > 24 {
            return Err(conflict_pieces(
                "单段曲线无法严格认证单射",
                &[(e.id, segment)],
            ));
        }
        if flat.len() >= 200_000 {
            return Err(budget("曲线展开超过预算"));
        }
        let [a, b, c, d] = h.p;
        let constant = h.p[..h.len].iter().all(|&p| p == a)
            && h.enclosure[..h.len]
                .iter()
                .all(|p| p.x.lo == p.x.hi && p.y.lo == p.y.hi);
        let flat_enough = h.len == 2
            || (crate::point_segment(b, a, d).max(crate::point_segment(c, a, d)) <= 0.001
                && (a != d || constant));
        if flat_enough && (constant || injective || injective_projection(h, work)?) {
            let end = h.p[h.len - 1];
            parent_only(work.meter, 1)?;
            flat.push(end);
            if constant {
                return Ok(());
            }
            if items.len() >= 250_000 {
                return Err(budget("拓扑线段超过预算"));
            }
            parent_only(work.meter, 2)?;
            items.push(Line {
                a,
                b: end,
                edge: e.id,
                index: 0,
                last_index: 0,
                count: 0,
                closed: e.closed
                    || (e.start_node == e.end_node
                        && e.source_points.first() == e.source_points.last()),
                bounds: h.bounds(),
                error: if h.len == 4 { 0.001 } else { 0. },
                segment,
                hull: h.p,
                hull_len: h.len,
            });
            hulls.push(h);
        } else {
            let (l, r) = h.split();
            emit(l, injective, e, segment, items, hulls, flat, work)?;
            emit(r, injective, e, segment, items, hulls, flat, work)?;
        }
        Ok(())
    }

    pub(super) fn planning_edge_count(e: &crate::document::SharedEdge, fit: &crate::Fit) -> Result<usize, TopologyFailure> {
        let mut work = Work { meter: None, used: 0, limit: Limits::default().work };
        let mut items=Vec::new(); let mut hulls=Vec::new(); let mut points=vec![fit.start];
        let mut p=fit.start;
        for (segment,s) in fit.segments.iter().enumerate() {
            work.tick()?;
            let h=match *s {
                Segment::Line{to}=>Hull::new([p,to,to,to],2),
                Segment::Cubic{control1,control2,to}=>{
                    if cubic_conflict([p,control1,control2,to]) {return Err(conflict_pieces("单条曲线自交",&[(e.id,segment)]));}
                    Hull::new([p,control1,control2,to],4)
                }
            };
            let injective=injective_projection(h,&mut work)?;
            emit(h,injective,e,segment,&mut items,&mut hulls,&mut points,&mut work)?;
            p=h.p[h.len-1];
        }
        // 不调用query/rings；调用者最后仍须完整原生拓扑与Document复核。
        Ok(items.len())
    }
    pub(super) fn fitted(
        doc: &Document,
        limits: Limits,
    ) -> Result<Vec<Vec<Point>>, TopologyFailure> {
        fitted_inner(doc, limits, None, None)
    }
    pub(super) fn fitted_conflicts_and_rings(
        doc: &Document,
    ) -> Result<Vec<TopologyFailure>, TopologyFailure> {
        let mut conflicts = Vec::new();
        match fitted_inner(doc, Limits::default(), Some(&mut conflicts), None) {
            Ok(flat) => {
                if conflicts.is_empty() {
                    if let Err(p) = rings(doc, &flat) {
                        if p.layer != TopologyLayer::Fitted {
                            return Err(p);
                        }
                        conflicts.push(p);
                    }
                }
                Ok(conflicts)
            }
            Err(p) if p.layer == TopologyLayer::Fitted => {
                conflicts.push(p);
                Ok(conflicts)
            }
            Err(p) => Err(p),
        }
    }
    pub(super) fn fitted_inner(
        doc: &Document,
        limits: Limits,
        conflicts: Option<&mut Vec<TopologyFailure>>,
        meter: SharedMeter<'_>,
    ) -> Result<Vec<Vec<Point>>, TopologyFailure> {
        preflight_inner(doc, true, meter)?;
        let mut work = Work {
            meter,
            used: 0,
            limit: limits.work,
        };
        let mut items = Vec::new();
        let mut hulls = Vec::new();
        let mut flat = Vec::new();
        for e in &doc.edges {
            parent_only(meter, 2)?;
            let start = items.len();
            let mut points = vec![e.fit.start];
            let mut p = e.fit.start;
            for (segment, s) in e.fit.segments.iter().enumerate() {
                work.tick()?;
                let h = match *s {
                    Segment::Line { to } => Hull::new([p, to, to, to], 2),
                    Segment::Cubic {
                        control1,
                        control2,
                        to,
                    } => {
                        if cubic_conflict([p, control1, control2, to]) {
                            return Err(conflict_pieces("单条曲线自交", &[(e.id, segment)]));
                        }
                        Hull::new([p, control1, control2, to], 4)
                    }
                };
                let injective = injective_projection(h, &mut work)?;
                emit(
                    h,
                    injective,
                    e,
                    segment,
                    &mut items,
                    &mut hulls,
                    &mut points,
                    &mut work,
                )?;
                p = h.p[h.len - 1];
            }
            let count = items.len() - start;
            for (index, line) in items[start..].iter_mut().enumerate() {
                parent_only(meter, 1)?;
                line.index = index;
                line.last_index = index;
                line.count = count;
            }
            parent_only(meter, 1)?;
            flat.push(points);
        }
        query_inner(
            doc,
            &items,
            Some(&hulls),
            TopologyLayer::Fitted,
            limits,
            &mut work,
            conflicts,
        )?;
        Ok(flat)
    }
    fn cross(a: BoxPoint, b: BoxPoint) -> Interval {
        a.x.mul(b.y).sub(a.y.mul(b.x))
    }
    fn curve_area(p: [Point; 4], cubic: bool) -> Interval {
        let p = p.map(BoxPoint::exact);
        if !cubic {
            return cross(p[0], p[1]).divide_positive(2.);
        }
        // 直接积分1/2*(x*y'-y*x')，Bernstein三次基的六对交叉项权重
        // 依次为6,3,1,3,3,6，再除精确整数20；不把近似0.05视为精确系数。
        cross(p[0], p[1])
            .scale(6.)
            .add(cross(p[0], p[2]).scale(3.))
            .add(cross(p[0], p[3]))
            .add(cross(p[1], p[2]).scale(3.))
            .add(cross(p[1], p[3]).scale(3.))
            .add(cross(p[2], p[3]).scale(6.))
            .divide_positive(20.)
    }
    fn fitted_area(
        doc: &Document,
        ring: &[crate::document::Reference],
        work: &mut Work,
    ) -> Result<Interval, TopologyFailure> {
        let mut sum = Interval::exact(0.);
        for r in ring {
            let e = &doc.edges[r.edge];
            let mut p = e.fit.start;
            for segment in &e.fit.segments {
                work.tick()?;
                let (points, cubic) = match *segment {
                    Segment::Line { to } => ([p, to, to, to], false),
                    Segment::Cubic {
                        control1,
                        control2,
                        to,
                    } => ([p, control1, control2, to], true),
                };
                let value = curve_area(points, cubic);
                sum = sum.add(if r.reverse { value.scale(-1.) } else { value });
                p = points[if cubic { 3 } else { 1 }];
            }
        }
        Ok(sum)
    }
    // Some(winding)表示已证实该局部真实Bezier可在避开查询点的凸包中
    // 同伦到名义弦；None只用于精确真实端点/直线边界，不猜曲线内点命中。
    fn curve_winding(
        h: Hull,
        p: Point,
        ids: &[usize],
        work: &mut Work,
    ) -> Result<Option<i32>, TopologyFailure> {
        work.tick()?;
        let a = h.p[0];
        let b = h.p[h.len - 1];
        let exact_endpoint = |i: usize| {
            let q = h.enclosure[i];
            q.x.lo == q.x.hi && q.y.lo == q.y.hi && q.x.lo == p.x && q.y.lo == p.y
        };
        if exact_endpoint(0) || exact_endpoint(h.len - 1) {
            return Ok(None);
        }
        let point = Hull::new([p; 4], 1);
        if h.len == 2 || separated(h, point, None, work)? {
            let side = predicates::orient2d(core(a), core(b), core(p));
            if side == 0.
                && p.x >= a.x.min(b.x)
                && p.x <= a.x.max(b.x)
                && p.y >= a.y.min(b.y)
                && p.y <= a.y.max(b.y)
            {
                // 直线由精确原端点组成；曲线分支已经严格分离，不会走到此处。
                return Ok(None);
            }
            let winding = if a.y <= p.y {
                i32::from(b.y > p.y && side > 0.)
            } else {
                -i32::from(b.y <= p.y && side < 0.)
            };
            return Ok(Some(winding));
        }
        if h.depth >= 24 {
            return Err(conflict(
                TopologyLayer::Fitted,
                "曲线孔洞位置无法严格认证",
                ids,
            ));
        }
        let (l, r) = h.split();
        let Some(a) = curve_winding(l, p, ids, work)? else {
            return Ok(None);
        };
        let Some(b) = curve_winding(r, p, ids, work)? else {
            return Ok(None);
        };
        Ok(Some(a + b))
    }
    fn fitted_location(
        doc: &Document,
        ring: &[crate::document::Reference],
        p: Point,
        ids: &[usize],
        work: &mut Work,
    ) -> Result<i8, TopologyFailure> {
        let mut winding = 0i32;
        for r in ring {
            let e = &doc.edges[r.edge];
            let mut start = e.fit.start;
            for segment in &e.fit.segments {
                let h = match *segment {
                    Segment::Line { to } => Hull::new([start, to, to, to], 2),
                    Segment::Cubic {
                        control1,
                        control2,
                        to,
                    } => Hull::new([start, control1, control2, to], 4),
                };
                let Some(value) = curve_winding(h, p, ids, work)? else {
                    return Ok(0);
                };
                winding += if r.reverse { -value } else { value };
                start = h.p[h.len - 1];
            }
        }
        Ok(if winding == 0 { -1 } else { 1 })
    }
    fn ring_witness_refs(
        a: &[crate::document::Reference],
        b: &[crate::document::Reference],
        work: &mut Work,
    ) -> Result<Vec<usize>, TopologyFailure> {
        let count = a
            .len()
            .checked_add(b.len())
            .ok_or_else(|| budget("环见证引用计数溢出"))?;
        // 在分配/复制前按全部引用数收费，长外环与许多小孔不能放大工作。
        work.charge(count)?;
        Ok(a.iter().chain(b).map(|r| r.edge).collect())
    }
    struct RingControlBounds {
        bounds: [f64; 4],
        exact_closed: bool,
    }
    fn point_outside(p: Point, b: [f64; 4]) -> bool {
        p.x < b[0] || p.y < b[1] || p.x > b[2] || p.y > b[3]
    }
    impl RingControlBounds {
        fn outside(&self, p: Point) -> bool {
            // 未精确闭合的链在bbox左侧仍可能有非零ray winding；只对Y越界作无条件证明。
            p.y < self.bounds[1]
                || p.y > self.bounds[3]
                || (self.exact_closed && point_outside(p, self.bounds))
        }
    }
    fn ring_control_bounds(
        doc: &Document,
        ring: &[crate::document::Reference],
        work: &mut Work,
    ) -> Result<RingControlBounds, TopologyFailure> {
        let mut bounds = [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        let (mut first, mut previous) = (None, None);
        let mut exact_closed = true;
        let include = |bounds: &mut [f64; 4], p: Point| {
            bounds[0] = bounds[0].min(p.x);
            bounds[1] = bounds[1].min(p.y);
            bounds[2] = bounds[2].max(p.x);
            bounds[3] = bounds[3].max(p.y);
        };
        for r in ring {
            work.charge(3)?;
            let e = &doc.edges[r.edge];
            let end = match *e.fit.segments.last().unwrap() {
                Segment::Line { to } | Segment::Cubic { to, .. } => to,
            };
            let (start, end) = if r.reverse {
                (end, e.fit.start)
            } else {
                (e.fit.start, end)
            };
            if let Some(p) = previous {
                exact_closed &= p == start;
            }
            first.get_or_insert(start);
            previous = Some(end);
            include(&mut bounds, e.fit.start);
            for segment in &e.fit.segments {
                match *segment {
                    Segment::Line { to } => {
                        work.charge(1)?;
                        include(&mut bounds, to);
                    }
                    Segment::Cubic {
                        control1,
                        control2,
                        to,
                    } => {
                        work.charge(3)?;
                        for p in [control1, control2, to] {
                            include(&mut bounds, p);
                        }
                    }
                }
            }
        }
        exact_closed &= first.is_some() && first == previous;
        // 初始f64控制点是精确数，Bezier在其真实凸包内；min/max不依赖弦化或近似极值。
        Ok(RingControlBounds {
            bounds,
            exact_closed,
        })
    }
    #[cfg(test)]
    pub(super) fn ring_bounds_probe(
        doc: &Document,
        ring: &[crate::document::Reference],
        p: Point,
    ) -> (bool, bool, i8) {
        let mut work = Work {
            meter: None,
            used: 0,
            limit: 2_000_000,
        };
        let b = ring_control_bounds(doc, ring, &mut work).unwrap();
        (
            b.exact_closed,
            b.outside(p),
            fitted_location(doc, ring, p, &[], &mut work).unwrap(),
        )
    }
    pub(super) fn rings(doc: &Document, flat: &[Vec<Point>]) -> Result<(), TopologyFailure> {
        rings_inner(doc, flat, None)
    }
    pub(super) fn rings_inner(
        doc: &Document,
        flat: &[Vec<Point>],
        meter: SharedMeter<'_>,
    ) -> Result<(), TopologyFailure> {
        let mut operations = 0usize;
        let mut work = Work {
            meter,
            used: 0,
            limit: Limits::default().work,
        };
        for face in &doc.faces {
            parent_only(meter, 1)?;
            let mut old_rings = Vec::new();
            let mut new_rings = Vec::new();
            for ring in &face.rings {
                parent_only(meter, 1)?;
                let mut old = Vec::new();
                let mut new = Vec::new();
                for r in ring {
                    parent_only(
                        meter,
                        doc.edges[r.edge].source_points.len() + flat[r.edge].len(),
                    )?;
                    let mut before = doc.edges[r.edge].source_points.clone();
                    let mut after = flat[r.edge].clone();
                    if r.reverse {
                        before.reverse();
                        after.reverse();
                    }
                    if !old.is_empty() {
                        before.remove(0);
                        after.remove(0);
                    }
                    parent_only(meter, before.len() + after.len())?;
                    old.extend(before);
                    new.extend(after);
                }
                parent_only(meter, ring.len() + old.len().saturating_sub(1))?;
                let ids = ring.iter().map(|r| r.edge).collect::<Vec<_>>();
                let a = area(&old);
                let b = fitted_area(doc, ring, &mut work)?;
                if a.abs() < 1e-8 {
                    return Err(conflict(TopologyLayer::Source, "区域源环退化", &ids));
                }
                if (a > 0. && b.lo <= 1e-8) || (a < 0. && b.hi >= -1e-8) {
                    return Err(conflict(
                        TopologyLayer::Fitted,
                        "区域环退化或方向发生变化",
                        &ids,
                    ));
                }
                old_rings.push(old);
                new_rings.push(new);
            }
            let old_bounds = old_rings
                .iter()
                .map(|r| {
                    parent_only(meter, r.len())?;
                    Ok(ring_bounds(r))
                })
                .collect::<Result<Vec<_>, TopologyFailure>>()?;
            let control_bounds = face
                .rings
                .iter()
                .map(|ring| ring_control_bounds(doc, ring, &mut work))
                .collect::<Result<Vec<_>, _>>()?;
            for i in 0..old_rings.len() {
                for j in 0..old_rings.len() {
                    if i == j {
                        continue;
                    }
                    work.tick()?;
                    // 仍按全部有序ring pair收费；只有两端均确证Outside时省去引用复制和逐段winding。
                    if point_outside(old_rings[i][0], old_bounds[j])
                        && control_bounds[j].outside(new_rings[i][0])
                    {
                        continue;
                    }
                    let ids = ring_witness_refs(&face.rings[i], &face.rings[j], &mut work)?;
                    ring_visit_metered(&mut operations, meter).map_err(budget)?;
                    let before = location_metered(
                        old_rings[i][0],
                        &old_rings[j],
                        old_bounds[j],
                        &mut operations,
                        meter,
                    )
                    .map_err(budget)?;
                    let after =
                        fitted_location(doc, &face.rings[j], new_rings[i][0], &ids, &mut work)?;
                    if before != after {
                        return Err(conflict(
                            TopologyLayer::Fitted,
                            "区域孔洞包含关系发生变化",
                            &ids,
                        ));
                    }
                }
            }
        }
        Ok(())
    }
    #[cfg(test)]
    mod analytic_tests {
        use super::*;
        #[test]
        fn ring_witness_allocation_is_charged_before_collect_at_the_exact_limit() {
            let a = [
                crate::document::Reference {
                    edge: 5,
                    reverse: false,
                },
                crate::document::Reference {
                    edge: 7,
                    reverse: true,
                },
            ];
            let b = [crate::document::Reference {
                edge: 8,
                reverse: false,
            }];
            let e = ring_witness_refs(
                &a,
                &b,
                &mut Work {
                    meter: None,
                    used: 0,
                    limit: 2,
                },
            )
            .unwrap_err();
            assert_eq!(e.layer, TopologyLayer::Budget);
            assert!(e.edges.is_none());
            assert!(e.segments.is_none());
            let mut work = Work {
                meter: None,
                used: 0,
                limit: 3,
            };
            assert_eq!(ring_witness_refs(&a, &b, &mut work).unwrap(), vec![5, 7, 8]);
            assert_eq!(work.used, 3);
            let e = ring_witness_refs(&[], &b, &mut work).unwrap_err();
            assert_eq!(e.layer, TopologyLayer::Budget);
            assert!(e.edges.is_none());
            assert!(e.segments.is_none());
        }
        #[test]
        fn cubic_area_interval_encloses_independent_exact_integral_and_reverse() {
            let p = [
                Point { x: 0., y: 0. },
                Point { x: 1., y: 0. },
                Point { x: 0., y: 1. },
                Point { x: 0., y: 0. },
            ];
            let area = curve_area(p, true);
            // x=3t(1-t)^2,y=3t²(1-t)的直接多项式积分为3/20。
            assert!(area.lo < 3. / 20. && area.hi > 3. / 20.);
            let reversed = curve_area([p[3], p[2], p[1], p[0]], true);
            assert!(reversed.lo < -3. / 20. && reversed.hi > -3. / 20.);
        }
        #[test]
        fn ring_uncertainty_has_a_witness_but_global_work_exhaustion_does_not() {
            let mut h = Hull::new(
                [
                    Point { x: 0., y: 0. },
                    Point { x: 1., y: 1. },
                    Point { x: 2., y: 1. },
                    Point { x: 3., y: 0. },
                ],
                4,
            );
            h.depth = 24;
            let p = Point { x: 1.5, y: 0.75 };
            let e = curve_winding(
                h,
                p,
                &[0, 1],
                &mut Work {
                    meter: None,
                    used: 0,
                    limit: 0,
                },
            )
            .unwrap_err();
            assert_eq!(e.layer, TopologyLayer::Budget);
            assert!(e.edges.is_none());
            assert!(e.segments.is_none());
            let e = curve_winding(
                h,
                p,
                &[0, 1],
                &mut Work {
                    meter: None,
                    used: 0,
                    limit: 100,
                },
            )
            .unwrap_err();
            assert_eq!(e.layer, TopologyLayer::Fitted);
            assert_eq!(e.edges, Some(vec![0, 1]));
            assert!(
                e.segments.is_none(),
                "ring不提供没有来源证明的primitive索引"
            );
        }
    }
}
fn same(a: Point, b: Point) -> bool {
    (a.x - b.x).hypot(a.y - b.y) < 1e-9
}
fn area(points: &[Point]) -> f64 {
    points
        .windows(2)
        .map(|p| p[0].x * p[1].y - p[1].x * p[0].y)
        .sum::<f64>()
        * 0.5
}
fn flatten(start: Point, segments: &[Segment]) -> Result<Vec<Point>, String> {
    let mut out = vec![start];
    let mut p = start;
    for s in segments {
        match *s {
            Segment::Line { to } => out.push(to),
            Segment::Cubic {
                control1,
                control2,
                to,
            } => {
                if inkvec_fit::curves::cubic_self_intersects(
                    core(p),
                    core(control1),
                    core(control2),
                    core(to),
                ) {
                    return Err("单条曲线自交".into());
                }
                crate::flatten_cubic(p, control1, control2, to, 0.001, 0, &mut out)?;
            }
        }
        p = match s {
            Segment::Line { to } | Segment::Cubic { to, .. } => *to,
        };
    }
    if out.len() > 200_000 {
        return Err("拓扑展开超过预算".into());
    }
    Ok(out)
}
fn ring_visit(operations: &mut usize) -> Result<(), String> {
    ring_visit_metered(operations, None)
}
fn ring_visit_metered(operations: &mut usize, meter: SharedMeter<'_>) -> Result<(), String> {
    parent_only(meter, 1).map_err(|e| e.message)?;
    *operations = operations.saturating_add(1);
    if *operations > 2_000_000 {
        return Err("孔洞包含检查超过预算".into());
    }
    Ok(())
}
fn ring_bounds(ring: &[Point]) -> [f64; 4] {
    ring.iter().fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)],
    )
}
fn location(
    p: Point,
    ring: &[Point],
    bounds: [f64; 4],
    operations: &mut usize,
) -> Result<i8, String> {
    location_metered(p, ring, bounds, operations, None)
}
fn location_metered(
    p: Point,
    ring: &[Point],
    bounds: [f64; 4],
    operations: &mut usize,
    meter: SharedMeter<'_>,
) -> Result<i8, String> {
    parent_only(meter, 1).map_err(|e| e.message)?;
    if p.x < bounds[0] || p.y < bounds[1] || p.x > bounds[2] || p.y > bounds[3] {
        return Ok(-1);
    }
    let mut winding = 0;
    for pair in ring.windows(2) {
        ring_visit_metered(operations, meter)?;
        let (a, b) = (pair[0], pair[1]);
        let side = predicates::orient2d(core(a), core(b), core(p));
        if side == 0.
            && p.x >= a.x.min(b.x)
            && p.x <= a.x.max(b.x)
            && p.y >= a.y.min(b.y)
            && p.y <= a.y.max(b.y)
        {
            return Ok(0);
        }
        if a.y <= p.y {
            if b.y > p.y && side > 0. {
                winding += 1;
            }
        } else if b.y <= p.y && side < 0. {
            winding -= 1;
        }
    }
    Ok(if winding == 0 { -1 } else { 1 })
}
fn location_pair(
    points: [Point; 2],
    rings: [&[Point]; 2],
    bounds: [[f64; 4]; 2],
    operations: &mut usize,
) -> Result<(i8, i8), String> {
    ring_visit(operations)?;
    Ok((
        location(points[0], rings[0], bounds[0], operations)?,
        location(points[1], rings[1], bounds[1], operations)?,
    ))
}
#[derive(Clone, Copy)]
struct Line {
    a: Point,
    b: Point,
    edge: usize,
    index: usize,
    last_index: usize,
    count: usize,
    closed: bool,
    bounds: [f64; 4],
    error: f64,
    segment: usize,
    hull: [Point; 4],
    hull_len: usize,
}
fn lines(doc: &Document, flat: &[Vec<Point>], uncertainty: bool) -> Result<Vec<Line>, String> {
    lines_metered(doc, flat, uncertainty, None)
}
fn lines_metered(
    doc: &Document,
    flat: &[Vec<Point>],
    uncertainty: bool,
    meter: SharedMeter<'_>,
) -> Result<Vec<Line>, String> {
    let mut out = Vec::new();
    for (e, points) in doc.edges.iter().zip(flat) {
        // 查询邻接按实际保留的非零线段编号；权威点/拟合段不变。
        // 否则[A,B,B,C]跳过B→B后会把合法A→B→C误报为非相邻交叉。
        let mut count = 0;
        for pair in points.windows(2) {
            parent_only(meter, 1).map_err(|e| e.message)?;
            if !same(pair[0], pair[1]) {
                count += 1;
            }
        }
        let mut segment = 0;
        let mut segment_start = e.fit.start;
        let mut index = 0;
        for pair in points.windows(2) {
            parent_only(meter, 1).map_err(|e| e.message)?;
            if same(pair[0], pair[1]) {
                continue;
            }
            // 展开按原拟合段顺序连接；保存所属段及控制点凸包，供接点邻域证明。
            if uncertainty {
                while segment + 1 < e.fit.segments.len() {
                    let to = match e.fit.segments[segment] {
                        Segment::Line { to } | Segment::Cubic { to, .. } => to,
                    };
                    if !same(pair[0], to) {
                        break;
                    }
                    segment_start = to;
                    segment += 1;
                }
            }
            let (a, b) = (pair[0], pair[1]);
            let (error, hull, hull_len) = if uncertainty {
                match e.fit.segments[segment] {
                    Segment::Line { to } => (0., [segment_start, to, to, to], 2),
                    Segment::Cubic {
                        control1,
                        control2,
                        to,
                    } => (0.001, [segment_start, control1, control2, to], 4),
                }
            } else {
                (0., [a, b, b, b], 2)
            };
            out.push(Line {
                a,
                b,
                edge: e.id,
                index,
                last_index: index,
                count,
                closed: e.closed,
                bounds: [
                    a.x.min(b.x) - error,
                    a.y.min(b.y) - error,
                    a.x.max(b.x) + error,
                    a.y.max(b.y) + error,
                ],
                error,
                segment,
                hull,
                hull_len,
            });
            index += 1;
            if out.len() > 250_000 {
                return Err("拓扑线段超过预算".into());
            }
        }
    }
    Ok(out)
}
fn contacts_are_only_shared_endpoint(a: Line, b: Line, doc: &Document) -> bool {
    let shared = [(a.a, b.a), (a.a, b.b), (a.b, b.a), (a.b, b.b)]
        .into_iter()
        .any(|(p, q)| same(p, q));
    if !shared {
        return false;
    }
    let related = if a.edge == b.edge {
        (a.last_index + 1 == b.index && same(a.b, b.a))
            || (b.last_index + 1 == a.index && same(b.b, a.a))
            || (a.closed
                && ((a.index == 0 && b.last_index + 1 == b.count && same(a.a, b.b))
                    || (b.index == 0 && a.last_index + 1 == a.count && same(b.a, a.b))))
    } else {
        let endpoints = |line: Line| {
            let edge = &doc.edges[line.edge];
            [
                (line.index == 0).then_some((line.a, edge.source_points[0], edge.start_node)),
                (line.last_index + 1 == line.count).then_some((
                    line.b,
                    *edge.source_points.last().unwrap(),
                    edge.end_node,
                )),
            ]
        };
        endpoints(a)
            .into_iter()
            .flatten()
            .any(|(p, source_p, node_p)| {
                endpoints(b)
                    .into_iter()
                    .flatten()
                    .any(|(q, source_q, node_q)| {
                        same(p, q)
                    && same(p, source_p)
                    && same(q, source_q)
                    // 裂分鞍点可能使用不同node id但保留原本同坐标的接触。
                    && (node_p == node_q || same(source_p, source_q))
                    })
            })
    };
    if !related {
        return false;
    }
    // 共端点可合法相接，但同一直线上的正长度重叠仍然改变拓扑。
    if predicates::orient2d(core(a.a), core(a.b), core(b.a)) == 0.
        && predicates::orient2d(core(a.a), core(a.b), core(b.b)) == 0.
    {
        let x = (a.a.x.max(a.b.x).min(b.a.x.max(b.b.x)) - a.a.x.min(a.b.x).max(b.a.x.min(b.b.x)))
            .max(0.);
        let y = (a.a.y.max(a.b.y).min(b.a.y.max(b.b.y)) - a.a.y.min(a.b.y).max(b.a.y.min(b.b.y)))
            .max(0.);
        if x > 1e-9 || y > 1e-9 {
            return false;
        }
    }
    true
}

/// 控制点凸包被过接点的直线分开时，曲线只能在该接点相遇。
/// 无法证明（如同向切线或回折）就拒绝，不用展开误差豁免接点邻域。
fn endpoint_hulls_are_separate(a: Line, b: Line) -> bool {
    let Some(p) = [(a.a, b.a), (a.a, b.b), (a.b, b.a), (a.b, b.b)]
        .into_iter()
        .find_map(|(p, q)| same(p, q).then_some(p))
    else {
        return false;
    };
    let a_points = &a.hull[..a.hull_len];
    let b_points = &b.hull[..b.hull_len];
    a_points.iter().chain(b_points).copied().any(|axis| {
        if same(axis, p) {
            return false;
        }
        let side = |q| predicates::orient2d(core(p), core(axis), core(q));
        let separated = (a_points.iter().all(|&q| side(q) >= 0.)
            && b_points.iter().all(|&q| side(q) <= 0.))
            || (a_points.iter().all(|&q| side(q) <= 0.) && b_points.iter().all(|&q| side(q) >= 0.));
        separated
            && !a_points.iter().any(|&x| {
                !same(x, p)
                    && side(x) == 0.
                    && b_points.iter().any(|&y| {
                        !same(y, p)
                            && side(y) == 0.
                            && (x.x - p.x) * (y.x - p.x) + (x.y - p.y) * (y.y - p.y) > 0.
                    })
            })
    })
}
// 只合并交叉检查的精确共线单调线段代理，不修改权威测量点或曲线。
fn compact_lines(items: Vec<Line>) -> Vec<Line> {
    let mut out: Vec<Line> = Vec::with_capacity(items.len());
    for next in items {
        if let Some(prev) = out.last_mut() {
            let exact_connected = prev.b == next.a;
            let same_direction = if prev.a.x != prev.b.x {
                (prev.b.x > prev.a.x && next.b.x > next.a.x)
                    || (prev.b.x < prev.a.x && next.b.x < next.a.x)
            } else {
                (prev.b.y > prev.a.y && next.b.y > next.a.y)
                    || (prev.b.y < prev.a.y && next.b.y < next.a.y)
            };
            if prev.edge == next.edge
                && prev.last_index + 1 == next.index
                && exact_connected
                && same_direction
                && prev.error == 0.
                && next.error == 0.
                && prev.hull_len == 2
                && next.hull_len == 2
                && predicates::orient2d(core(prev.a), core(prev.b), core(next.b)) == 0.
            {
                prev.b = next.b;
                prev.last_index = next.last_index;
                prev.bounds = [
                    prev.a.x.min(prev.b.x),
                    prev.a.y.min(prev.b.y),
                    prev.a.x.max(prev.b.x),
                    prev.a.y.max(prev.b.y),
                ];
                prev.hull = [prev.a, prev.b, prev.b, prev.b];
                continue;
            }
        }
        out.push(next);
    }
    out
}

#[derive(Clone, Copy)]
struct BoundsNode {
    bounds: [f64; 4],
    children: Option<[usize; 2]>,
    item: usize,
}
fn overlaps(a: [f64; 4], b: [f64; 4]) -> bool {
    a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
}
// 平衡包围盒树只筛掉包围盒不相交的候选对；精确谓词及不确定性门保持原样。
// 每条线只在一个叶中，i<j去重；不分配随候选对数增长的哈希集合。
fn bounds_tree(items: &[Line], ids: &mut [usize], nodes: &mut Vec<BoundsNode>) -> usize {
    bounds_tree_metered(items, ids, nodes, None).expect("None meter cannot refuse")
}
fn bounds_tree_metered(
    items: &[Line],
    ids: &mut [usize],
    nodes: &mut Vec<BoundsNode>,
    meter: SharedMeter<'_>,
) -> Result<usize, TopologyFailure> {
    parent_only(meter, ids.len())?;
    parent_only(meter, 1)?;
    let bounds = ids.iter().fold(
        [
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ],
        |b, &i| {
            let p = items[i].bounds;
            [
                b[0].min(p[0]),
                b[1].min(p[1]),
                b[2].max(p[2]),
                b[3].max(p[3]),
            ]
        },
    );
    let id = nodes.len();
    nodes.push(BoundsNode {
        bounds,
        children: None,
        item: ids[0],
    });
    if ids.len() > 1 {
        parent_only(meter, 1)?;
        let axis = usize::from(bounds[3] - bounds[1] > bounds[2] - bounds[0]);
        let mid = ids.len() / 2;
        ids.select_nth_unstable_by(mid, |&a, &b| {
            (items[a].bounds[axis] + items[a].bounds[axis + 2])
                .total_cmp(&(items[b].bounds[axis] + items[b].bounds[axis + 2]))
                .then(a.cmp(&b))
        });
        let (a, b) = ids.split_at_mut(mid);
        let left = bounds_tree_metered(items, a, nodes, meter)?;
        let right = bounds_tree_metered(items, b, nodes, meter)?;
        nodes[id].children = Some([left, right]);
    }
    Ok(id)
}
fn intersections(doc: &Document, flat: &[Vec<Point>], uncertainty: bool) -> Result<(), String> {
    intersections_with_visit_budget(doc, flat, uncertainty, 16_000_000)
}
fn intersections_with_visit_budget(
    doc: &Document,
    flat: &[Vec<Point>],
    uncertainty: bool,
    visit_budget: usize,
) -> Result<(), String> {
    let items = compact_lines(lines(doc, flat, uncertainty)?);
    if items.is_empty() {
        return Ok(());
    }
    let mut nodes = Vec::with_capacity(items.len() * 2 - 1);
    let mut ids: Vec<_> = (0..items.len()).collect();
    let root = bounds_tree(&items, &mut ids, &mut nodes);
    let mut checks = 0usize;
    let mut visits = 0usize;
    let mut stack = Vec::new();
    for (i, a) in items.iter().enumerate() {
        stack.push(root);
        while let Some(node) = stack.pop() {
            visits += 1;
            if visits > visit_budget {
                return Err("拓扑空间索引遍历超过预算".into());
            }
            let node = nodes[node];
            if !overlaps(a.bounds, node.bounds) {
                continue;
            }
            if let Some([left, right]) = node.children {
                stack.push(right);
                stack.push(left);
                continue;
            }
            if node.item <= i {
                continue;
            }
            let b = &items[node.item];
            checks += 1;
            if checks > 2_000_000 {
                return Err("拓扑交叉检查超过预算".into());
            }
            let allowed = contacts_are_only_shared_endpoint(*a, *b, doc);
            if predicates::segments_intersect(core(a.a), core(a.b), core(b.a), core(b.b))
                && !allowed
            {
                return Err("候选出现自交、非关联边交叉或重叠".into());
            }
            let error = a.error + b.error;
            if error > 0.
                && allowed
                && !(a.edge == b.edge && a.segment == b.segment)
                && !endpoint_hulls_are_separate(*a, *b)
            {
                return Err("曲线共端点邻域无法证明不交叉，拒绝候选".into());
            }
            if error > 0. && !allowed {
                let distance = crate::point_segment(a.a, b.a, b.b)
                    .min(crate::point_segment(a.b, b.a, b.b))
                    .min(crate::point_segment(b.a, a.a, a.b))
                    .min(crate::point_segment(b.b, a.a, a.b));
                if distance <= error {
                    return Err("邻近曲线的拓扑在展开误差内不确定，拒绝候选".into());
                }
            }
        }
    }
    Ok(())
}
pub(crate) fn validate(doc: &Document) -> Result<(), String> {
    let mut ring_operations = 0usize;
    let flat = doc
        .edges
        .iter()
        .map(|e| flatten(e.fit.start, &e.fit.segments))
        .collect::<Result<Vec<_>, _>>()?;
    // 原测量图也必须是可解释的平面图；不把错误分区当真实结构自证。
    intersections(
        doc,
        &doc.edges
            .iter()
            .map(|e| e.source_points.clone())
            .collect::<Vec<_>>(),
        false,
    )?;
    intersections(doc, &flat, true)?;
    for face in &doc.faces {
        let mut old_rings = Vec::new();
        let mut new_rings = Vec::new();
        for ring in &face.rings {
            let mut original = Vec::new();
            let mut candidate = Vec::new();
            for r in ring {
                let mut old = doc.edges[r.edge].source_points.clone();
                if r.reverse {
                    old.reverse();
                }
                if !original.is_empty() {
                    old.remove(0);
                }
                original.extend(old);
                let (start, segs) = oriented(&doc.edges[r.edge], r.reverse);
                let mut next = flatten(start, &segs)?;
                if !candidate.is_empty() {
                    next.remove(0);
                }
                candidate.extend(next);
            }
            let (a, b) = (area(&original), area(&candidate));
            if a.abs() < 1e-8 || b.abs() < 1e-8 || a.signum() != b.signum() {
                return Err("区域环退化或方向发生变化".into());
            }
            old_rings.push(original);
            new_rings.push(candidate);
        }
        let old_bounds: Vec<_> = old_rings.iter().map(|r| ring_bounds(r)).collect();
        let new_bounds: Vec<_> = new_rings.iter().map(|r| ring_bounds(r)).collect();
        for i in 0..old_rings.len() {
            for j in 0..old_rings.len() {
                if i == j {
                    continue;
                }
                let (before, after) = location_pair(
                    [old_rings[i][0], new_rings[i][0]],
                    [&old_rings[j], &new_rings[j]],
                    [old_bounds[j], new_bounds[j]],
                    &mut ring_operations,
                )?;
                if before != after {
                    return Err("区域孔洞包含关系发生变化".into());
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Fit;
    use crate::document::SharedEdge;

    fn point(x: f64, y: f64) -> Point {
        Point { x, y }
    }

    fn proof_curves(offset: f64, bend: f64) -> Document {
        let mut doc = document(vec![
            vec![point(0., 0.), point(3., 0.)],
            vec![point(0., offset), point(3., offset)],
        ]);
        for (i, edge) in doc.edges.iter_mut().enumerate() {
            let y = i as f64 * offset;
            edge.start_node = (i * 2) as u32;
            edge.end_node = (i * 2 + 1) as u32;
            edge.fit.segments = vec![Segment::Cubic {
                control1: point(1., y + bend),
                control2: point(2., y - bend),
                to: point(3., y),
            }];
        }
        doc
    }

    #[test]
    fn ring_control_bounds_require_exact_seams_and_keep_boundary_points_uncertain() {
        let mut doc = document(vec![
            vec![point(8., 8.), point(12., 8.), point(12., 12.)],
            vec![point(12., 12.), point(8., 12.), point(8., 8.00000001)],
        ]);
        doc.edges[0].start_node = 0;
        doc.edges[0].end_node = 1;
        doc.edges[1].start_node = 1;
        doc.edges[1].end_node = 0;
        let ring = vec![
            crate::document::Reference {
                edge: 0,
                reverse: false,
            },
            crate::document::Reference {
                edge: 1,
                reverse: false,
            },
        ];
        let p = point(7., 8.000000005);
        let (closed, outside, winding) = curve_proof::ring_bounds_probe(&doc, &ring, p);
        assert!(!closed && !outside);
        assert_eq!(winding, 1, "几何近闭合不能当exact，左侧ray确有非零值");
        doc.edges[1]
            .fit
            .segments
            .last_mut()
            .map(|s| *s = Segment::Line { to: point(8., 8.) });
        for p in [point(7., 9.), point(13., 9.), point(9., 7.), point(9., 13.)] {
            assert_eq!(
                curve_proof::ring_bounds_probe(&doc, &ring, p),
                (true, true, -1)
            );
        }
        for p in [point(8., 9.), point(12., 9.), point(9., 8.), point(9., 12.)] {
            assert!(
                !curve_proof::ring_bounds_probe(&doc, &ring, p).1,
                "bbox边上点不得跳过严格边界判据"
            );
        }
        let reversed = ring
            .iter()
            .rev()
            .map(|r| crate::document::Reference {
                edge: r.edge,
                reverse: true,
            })
            .collect::<Vec<_>>();
        assert_eq!(
            curve_proof::ring_bounds_probe(&doc, &reversed, point(7., 9.)),
            (true, true, -1)
        );
    }
    #[test]
    fn control_hull_outside_filter_does_not_use_endpoint_or_flattened_bounds() {
        let outer = vec![
            point(8., 10.),
            point(12., 10.),
            point(12., 8.),
            point(8., 8.),
            point(8., 10.),
        ];
        let island = vec![
            point(9.5, 10.0001),
            point(10.5, 10.0001),
            point(10.5, 10.00015),
            point(9.5, 10.00015),
            point(9.5, 10.0001),
        ];
        let mut doc = document(vec![outer, island]);
        doc.width = 32;
        doc.height = 32;
        for (i, e) in doc.edges.iter_mut().enumerate() {
            e.closed = true;
            e.start_node = 2 * i as u32;
            e.end_node = e.start_node;
            e.left = Some(0);
        }
        doc.faces = vec![crate::document::Face {
            id: 0,
            fill: "#000000".into(),
            opacity: 1.,
            rings: vec![
                vec![crate::document::Reference {
                    edge: 0,
                    reverse: false,
                }],
                vec![crate::document::Reference {
                    edge: 1,
                    reverse: false,
                }],
            ],
        }];
        doc.edges[0].fit.segments[0] = Segment::Cubic {
            control1: point(8. + 4. / 3., 10.0005),
            control2: point(8. + 8. / 3., 10.0005),
            to: point(12., 10.),
        };
        assert!(source_problem(&doc).is_ok());
        assert!(fit_problem_with_curve_proof(&doc).is_ok());
        assert!(
            !curve_proof::ring_bounds_probe(&doc, &doc.faces[0].rings[0], point(9.5, 10.0001)).1
        );
        let failure = validate_with_curve_proof(&doc)
            .expect_err("真实曲线在端点bbox外新增包含关系，不能outside跳过");
        assert_eq!(failure.layer, TopologyLayer::Fitted);
        assert_eq!(failure.edges, Some(vec![0, 1]));
    }
    #[test]
    fn batch_single_cubic_witness_uses_the_exact_existing_rejection_criterion() {
        let mut doc = document(vec![
            vec![point(0., 0.), point(1., 0.)],
            vec![point(0., 3.), point(1., 3.)],
        ]);
        doc.edges[1].start_node = 2;
        doc.edges[1].end_node = 3;
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(0.4, 0.),
            control2: point(-1., 0.),
            to: point(1., 0.),
        }];
        doc.edges[1].fit.segments = vec![Segment::Cubic {
            control1: point(0.3, 3.),
            control2: point(0.7, 3.),
            to: point(1., 3.),
        }];
        let before = serde_json::to_value(&doc).unwrap();
        let witness = fit_problem_with_curve_proof(&doc).unwrap_err();
        assert_eq!(witness.segments, Some(vec![(0, 0)]));
        assert_eq!(individual_cubic_conflicts(&doc).unwrap(), vec![(0, 0)]);
        assert_eq!(serde_json::to_value(&doc).unwrap(), before);
    }
    #[test]
    fn curve_proof_accepts_strictly_separated_near_cubics_without_changing_legacy() {
        let mut doc = proof_curves(0.0005, 0.);
        assert!(validate(&doc).is_err(), "旧模式仍保守拒绝0.002内曲线");
        assert!(source_problem(&doc).is_ok());
        assert!(
            fit_problem_with_curve_proof(&doc).is_ok(),
            "控制凸包间有正间隙，须证明而非调小epsilon"
        );
        assert!(validate_with_curve_proof(&doc).is_ok());
        doc.edges[0].fit.segments = vec![Segment::Line { to: point(3., 0.) }];
        assert!(
            fit_problem_with_curve_proof(&doc).is_ok(),
            "近距Bezier与直线也须由凸包证明分离"
        );
    }

    #[test]
    fn curve_proof_uses_local_hulls_for_curved_parallel_boundaries() {
        let doc = proof_curves(0.0005, 1.);
        assert!(source_problem(&doc).is_ok());
        assert!(
            fit_problem_with_curve_proof(&doc).is_ok(),
            "整段凸包重叠，局部deCasteljau凸包可分离"
        );
    }

    #[test]
    fn curve_proof_does_not_use_coarse_chords_to_preserve_a_displaced_hole() {
        let outer = vec![
            point(8., 10.),
            point(12., 10.),
            point(12., 8.),
            point(8., 8.),
            point(8., 10.),
        ];
        let hole = vec![
            point(9.5, 9.99985),
            point(10.5, 9.99985),
            point(10.5, 9.9999),
            point(9.5, 9.9999),
            point(9.5, 9.99985),
        ];
        let mut doc = document(vec![outer, hole]);
        doc.width = 32;
        doc.height = 32;
        for (i, e) in doc.edges.iter_mut().enumerate() {
            e.closed = true;
            e.start_node = (2 * i) as u32;
            e.end_node = e.start_node;
            e.left = Some(0);
        }
        doc.faces = vec![crate::document::Face {
            id: 0,
            fill: "#000000".into(),
            opacity: 1.,
            rings: vec![
                vec![crate::document::Reference {
                    edge: 0,
                    reverse: false,
                }],
                vec![crate::document::Reference {
                    edge: 1,
                    reverse: false,
                }],
            ],
        }];
        doc.edges[0].fit.segments[0] = Segment::Cubic {
            control1: point(8. + 4. / 3., 9.9995),
            control2: point(8. + 8. / 3., 9.9995),
            to: point(12., 10.),
        };
        assert!(source_problem(&doc).is_ok());
        assert!(fit_problem_with_curve_proof(&doc).is_ok());
        let e = validate_with_curve_proof(&doc)
            .expect_err("实际孔洞已移到曲线外，不能用0.001弦化winding自证");
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0, 1]));
        // 同一亚像素间隙内的真实内孔仍可认证，反向引用也必须走真实积分。
        for p in &mut doc.edges[1].source_points {
            p.y -= 0.001;
        }
        doc.edges[1].fit.start = doc.edges[1].source_points[0];
        doc.edges[1].fit.segments = doc.edges[1].source_points[1..]
            .iter()
            .map(|&to| Segment::Line { to })
            .collect();
        assert!(validate_with_curve_proof(&doc).is_ok());
        for ring in &mut doc.faces[0].rings {
            for reference in ring {
                reference.reverse = !reference.reverse;
            }
        }
        assert!(validate_with_curve_proof(&doc).is_ok());
    }

    #[test]
    fn curve_proof_rejects_true_cubic_area_flip_hidden_by_a_coarse_chord() {
        let a = point(8., 10.);
        let b = point(12., 10.);
        let c = point(10., 10.0001);
        let mut doc = document(vec![vec![a, b, c, a]]);
        doc.width = 32;
        doc.height = 32;
        doc.edges[0].closed = true;
        doc.edges[0].end_node = doc.edges[0].start_node;
        doc.edges[0].left = Some(0);
        doc.faces = vec![crate::document::Face {
            id: 0,
            fill: "#000000".into(),
            opacity: 1.,
            rings: vec![vec![crate::document::Reference {
                edge: 0,
                reverse: false,
            }]],
        }];
        doc.edges[0].fit.segments[0] = Segment::Cubic {
            control1: point(8. + 4. / 3., 10.0002),
            control2: point(8. + 8. / 3., 10.0002),
            to: b,
        };
        assert!(source_problem(&doc).is_ok());
        assert!(fit_problem_with_curve_proof(&doc).is_ok());
        let e = validate_with_curve_proof(&doc)
            .expect_err("实际Bezier积分面积已反向，不能用弦面积自证");
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0]));
    }

    #[test]
    fn curve_proof_certifies_stationary_endpoint_cubic_from_synthetic_circle() {
        let a = point(65.56029764249523, 65.72768609356586);
        let b = point(66.44729186972873, 64.84138592954741);
        let mut doc = document(vec![vec![a, b]]);
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: a,
            control2: point(65.38273071920538, 65.85836194647176),
            to: b,
        }];
        assert!(
            fit_problem_with_curve_proof(&doc).is_ok(),
            "端点驻点可由非零垂向投影t³证明单射，不能被区间端点相关性误拒"
        );
    }

    fn distinct_nodes(doc: &mut Document) {
        for (id, e) in doc.edges.iter_mut().enumerate() {
            e.start_node = (id * 2) as u32;
            e.end_node = (id * 2 + 1) as u32;
        }
    }

    #[test]
    fn curve_proof_source_and_fitted_crossings_have_typed_edge_witnesses() {
        let mut source = document(vec![
            vec![point(0., 0.), point(3., 3.)],
            vec![point(0., 3.), point(3., 0.)],
        ]);
        distinct_nodes(&mut source);
        let e = source_problem(&source).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Source);
        assert_eq!(e.edges, Some(vec![0, 1]));
        assert!(e.segments.is_none(), "source不能冒充当前fit分段见证");
        assert_eq!(
            validate_with_curve_proof(&source).unwrap_err().layer,
            TopologyLayer::Source
        );
        let mut fitted = proof_curves(1., 0.);
        fitted.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(1., 2.),
            control2: point(2., 2.),
            to: point(3., 0.),
        }];
        assert!(source_problem(&fitted).is_ok());
        let e = fit_problem_with_curve_proof(&fitted).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0, 1]));
        assert_eq!(e.segments, Some(vec![(0, 0), (1, 0)]));
        assert!(e.message.contains("交叉"));
    }

    #[test]
    fn curve_proof_rejects_positive_overlap_and_cubic_self_intersection() {
        let mut overlap = proof_curves(1., 0.);
        overlap.edges[1].fit.segments = vec![
            Segment::Line { to: point(1., 0.) },
            Segment::Line { to: point(2., 0.) },
            Segment::Line { to: point(3., 1.) },
        ];
        let e = fit_problem_with_curve_proof(&overlap).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0, 1]));
        let mut looped = document(vec![vec![point(0., 0.), point(2., 0.)]]);
        looped.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(4., 4.),
            control2: point(-2., 4.),
            to: point(2., 0.),
        }];
        let e = fit_problem_with_curve_proof(&looped).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0]));
        assert!(e.message.contains("自交"));
        assert_eq!(e.segments, Some(vec![(0, 0)]));
    }

    #[test]
    fn curve_proof_segment_witnesses_use_current_nonzero_primitive_indices() {
        let mut doc = document(vec![vec![point(-1., 0.), point(2., 0.)]]);
        doc.edges[0].fit.segments = vec![
            Segment::Line { to: point(0., 0.) },
            Segment::Cubic {
                control1: point(4., 4.),
                control2: point(-2., 4.),
                to: point(2., 0.),
            },
        ];
        let e = fit_problem_with_curve_proof(&doc).unwrap_err();
        assert_eq!(e.segments, Some(vec![(0, 1)]));
        assert_eq!(e.edges, Some(vec![0]));
        let mut doc = document(vec![vec![point(0., 0.), point(4., 0.)]]);
        doc.edges[0].fit.segments = vec![
            Segment::Line { to: point(2., 2.) },
            Segment::Line { to: point(0., 2.) },
            Segment::Line { to: point(2., 0.) },
            Segment::Line { to: point(4., 0.) },
        ];
        assert!(source_problem(&doc).is_ok());
        let e = fit_problem_with_curve_proof(&doc).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.segments, Some(vec![(0, 0), (0, 2)]));
        assert_eq!(e.edges, Some(vec![0]));
    }

    #[test]
    fn curve_proof_accepts_opposed_junction_curves_but_not_same_direction_tangency() {
        let mut doc = document(vec![
            vec![point(0., 0.), point(3., 1.)],
            vec![point(0., 0.), point(-1., 3.)],
        ]);
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(1., 0.),
            control2: point(2., 1.),
            to: point(3., 1.),
        }];
        doc.edges[1].fit.segments = vec![Segment::Cubic {
            control1: point(0., 1.),
            control2: point(-1., 2.),
            to: point(-1., 3.),
        }];
        assert!(validate_with_curve_proof(&doc).is_ok());
        let mut tangent = document(vec![
            vec![point(0., 0.), point(1., 0.)],
            vec![point(0., 0.), point(1., 0.1)],
        ]);
        tangent.edges[1].fit.segments = vec![Segment::Cubic {
            control1: point(0.3, 0.),
            control2: point(0.6, 0.1),
            to: point(1., 0.1),
        }];
        let problem =
            fit_problem_with_curve_proof(&tangent).expect_err("同向切线不得借共享端点跳过证明");
        assert_eq!(problem.layer, TopologyLayer::Fitted);
        assert_eq!(problem.segments, Some(vec![(0, 0), (1, 0)]));
    }

    #[test]
    fn curve_proof_does_not_skip_nonadjacent_parts_of_one_bezier() {
        let mut doc = document(vec![vec![point(0., 0.), point(2., 0.)]]);
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(3., 0.),
            control2: point(-1., 0.),
            to: point(2., 0.),
        }];
        let e = fit_problem_with_curve_proof(&doc).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0]));
        doc.edges[0].source_points = vec![
            point(0., 0.),
            point(3., 0.),
            point(3., 0.0005),
            point(0., 0.0005),
        ];
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(4., 0.),
            control2: point(4., 0.0005),
            to: point(0., 0.0005),
        }];
        assert!(
            validate_with_curve_proof(&doc).is_ok(),
            "同一Bezier两侧很近但可严格分离时不误拒"
        );
    }

    #[test]
    fn curve_proof_cannot_hide_a_subpixel_collinear_retrace_inside_one_leaf() {
        let mut doc = document(vec![vec![point(0., 0.), point(1., 0.)]]);
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(1.0001, 0.),
            control2: point(-0.0001, 0.),
            to: point(1., 0.),
        }];
        assert!(
            fit_problem_with_curve_proof(&doc).is_err(),
            "局部凸包之间分离不能代替每个piece自身单射证明"
        );
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(1., 0.),
            control2: point(0., 0.),
            to: point(1., 0.),
        }];
        assert!(
            fit_problem_with_curve_proof(&doc).is_ok(),
            "有孤立零导数但投影仍严格单调的曲线应可证明"
        );
    }

    #[test]
    fn curve_proof_preserves_new_internal_contact_rejection() {
        let mut doc = document(vec![
            vec![
                point(0., 0.),
                point(4., 1.),
                point(5.1, 4.9),
                point(10., 0.),
            ],
            vec![
                point(0., 0.),
                point(1., 4.),
                point(4.9, 5.1),
                point(0., 10.),
            ],
        ]);
        doc.edges[0].fit.segments[1] = Segment::Line { to: point(5., 5.) };
        doc.edges[1].fit.segments[1] = Segment::Line { to: point(5., 5.) };
        assert!(source_problem(&doc).is_ok());
        let e = fit_problem_with_curve_proof(&doc).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0, 1]));
    }

    #[test]
    fn legacy_curve_proof_budgets_charge_generation_and_pruned_tree_visits() {
        let doc = proof_curves(0.0005, 0.);
        let defaults = curve_proof::Limits::default();
        let e = curve_proof::fitted_oracle(
            &doc,
            curve_proof::Limits {
                work: 0,
                ..defaults
            },
        )
        .unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Budget);
        assert_eq!(e.edges, None);
        assert!(e.segments.is_none());
        let e = curve_proof::fitted_oracle(
            &doc,
            curve_proof::Limits {
                visits: 5,
                ..defaults
            },
        )
        .unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Budget);
        assert_eq!(e.edges, None);
        assert!(e.segments.is_none());
        assert!(
            curve_proof::fitted_oracle(
                &doc,
                curve_proof::Limits {
                    visits: 6,
                    ..defaults
                }
            )
            .is_ok()
        );
        let curved = proof_curves(0.0005, 1.);
        let e = curve_proof::fitted_oracle(
            &curved,
            curve_proof::Limits {
                pairs: 0,
                ..defaults
            },
        )
        .unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Budget);
        assert_eq!(e.edges, None);
        assert!(e.segments.is_none());
    }

    #[test]
    fn curve_proof_rejects_extreme_finite_and_nonfinite_controls_without_a_witness() {
        let mut doc = proof_curves(0.0005, 0.);
        for value in [f64::MAX, f64::INFINITY, f64::NAN] {
            doc.edges[0].fit.segments = vec![Segment::Cubic {
                control1: point(value, 0.),
                control2: point(2., 0.),
                to: point(3., 0.),
            }];
            let e = fit_problem_with_curve_proof(&doc).unwrap_err();
            assert_eq!(e.layer, TopologyLayer::Structure);
            assert_eq!(e.edges, None);
            assert!(e.segments.is_none());
        }
    }

    #[test]
    fn curve_proof_keeps_exact_junction_loop_and_rejects_ring_orientation_change() {
        let a = point(0., 0.);
        let b = point(3., 0.);
        let c = point(3., 3.);
        let mut doc = document(vec![vec![a, b, c, a]]);
        doc.edges[0].end_node = doc.edges[0].start_node;
        assert!(!doc.edges[0].closed);
        assert!(validate_with_curve_proof(&doc).is_ok());
        doc.edges[0].left = Some(0);
        doc.faces = vec![crate::document::Face {
            id: 0,
            fill: "#ffffff".into(),
            opacity: 1.,
            rings: vec![vec![crate::document::Reference {
                edge: 0,
                reverse: false,
            }]],
        }];
        doc.edges[0].fit.segments = vec![
            Segment::Line { to: c },
            Segment::Line { to: b },
            Segment::Line { to: a },
        ];
        let e = validate_with_curve_proof(&doc).unwrap_err();
        assert_eq!(e.layer, TopologyLayer::Fitted);
        assert_eq!(e.edges, Some(vec![0]));
        assert!(e.message.contains("方向"));
    }

    #[test]
    fn many_disjoint_pixel_boundaries_do_not_spend_budget_on_distant_y() {
        // 同一x范围、不同y的真实独立边；不能因扫描了不相交包围盒而耗尽预算。
        let paths = (0..2400)
            .map(|i| vec![point(0., i as f64), point(1., i as f64)])
            .collect();
        assert!(validate(&document(paths)).is_ok());
    }

    #[test]
    fn redundant_points_do_not_break_query_adjacency_or_closed_wrap() {
        let a = point(0., 0.);
        let b = point(1., 0.);
        let c = point(1., 1.);
        assert!(validate(&document(vec![vec![a, b, b, c]])).is_ok());
        assert!(validate(&document(vec![vec![a, a, b, b], vec![b, b, c, c]])).is_ok());
        let mut closed = document(vec![vec![a, a, b, c, a, a]]);
        closed.edges[0].closed = true;
        assert!(validate(&closed).is_ok());
    }

    #[test]
    fn junction_self_loop_has_a_legal_wrap_without_the_closed_flag() {
        // 上游junction抽链的closed=false不排除同一逻辑节点首尾相接。
        let a = point(0., 0.);
        let b = point(3., 0.);
        let c = point(3., 3.);
        let mut doc = document(vec![vec![a, b, c, a]]);
        doc.edges[0].end_node = doc.edges[0].start_node;
        assert!(!doc.edges[0].closed);
        assert!(
            validate(&doc).is_err(),
            "原色阶基线仍使用原closed标志，保留旧拒绝合同"
        );
        assert!(
            validate_with_curve_proof(&doc).is_ok(),
            "新平面入口中原始同节点自环首尾是相邻，不是新增交叉"
        );
        // 只有同坐标但不同逻辑节点时，不能借此自动焊点。
        doc.edges[0].end_node = 9;
        assert!(validate(&doc).is_err());
        assert!(validate_with_curve_proof(&doc).is_err());
        doc.edges[0].end_node = doc.edges[0].start_node;
        doc.edges[0].source_points = vec![a, b, a];
        doc.edges[0].fit.segments = vec![Segment::Line { to: b }, Segment::Line { to: a }];
        assert!(validate(&doc).is_err(), "正长度重叠即使同节点仍必须拒绝");
        assert!(validate_with_curve_proof(&doc).is_err());
    }

    fn document(paths: Vec<Vec<Point>>) -> Document {
        Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: None,
            width: 4096,
            height: 4096,
            generation: 0,
            faces: vec![],
            edges: paths
                .into_iter()
                .enumerate()
                .map(|(id, points)| SharedEdge {
                    id,
                    left: None,
                    right: None,
                    start_node: 0,
                    end_node: id as u32 + 1,
                    closed: false,
                    fit: Fit {
                        start: points[0],
                        segments: points
                            .iter()
                            .skip(1)
                            .map(|&to| Segment::Line { to })
                            .collect(),
                        max_error: 0.1,
                        p95_error: 0.,
                        sampling_step: 0.01,
                        convergence_delta: 0.,
                        tolerance: 0.5,
                    },
                    source_points: points,
                })
                .collect(),
        }
    }

    #[test]
    fn separated_horizontal_lines_still_consume_the_visit_budget() {
        let paths = (0..2002)
            .map(|y| vec![point(0., y as f64), point(1., y as f64)])
            .collect::<Vec<_>>();
        let doc = document(paths.clone());
        assert!(
            // 同样保留耗尽断言；新索引按实际访问的树节点计费，低预算仍须中止。
            intersections_with_visit_budget(&doc, &paths, false, 1000)
                .expect_err("不相交包围盒的树访问也必须消耗预算")
                .contains("预算")
        );
    }

    #[test]
    fn pruned_bounds_nodes_are_charged_before_skipping() {
        let paths = vec![
            vec![point(0., 0.), point(1., 0.)],
            vec![point(0., 3.), point(1., 3.)],
        ];
        let doc = document(paths.clone());
        // 两叶树：每个query均弹出根和两叶，总6次；被排除的远处叶也必须收费。
        assert!(
            intersections_with_visit_budget(&doc, &paths, false, 5)
                .unwrap_err()
                .contains("预算")
        );
        assert!(intersections_with_visit_budget(&doc, &paths, false, 6).is_ok());
    }

    #[test]
    fn a_shared_original_node_does_not_allow_a_new_interior_contact() {
        let paths = vec![
            vec![
                point(0., 0.),
                point(4., 1.),
                point(5.1, 4.9),
                point(10., 0.),
            ],
            vec![
                point(0., 0.),
                point(1., 4.),
                point(4.9, 5.1),
                point(0., 10.),
            ],
        ];
        let doc = document(paths.clone());
        assert!(intersections(&doc, &paths, false).is_ok());
        let mut candidate = paths;
        candidate[0][2] = point(5., 5.);
        candidate[1][2] = point(5., 5.);
        assert!(intersections(&doc, &candidate, false).is_err());
    }

    #[test]
    fn a_shared_curve_endpoint_cannot_hide_a_nearby_crossing() {
        let mut doc = document(vec![
            vec![point(0., 0.), point(1., 0.)],
            vec![point(0., 0.), point(1., 0.0004)],
        ]);
        doc.edges[1].fit.segments = vec![Segment::Cubic {
            control1: point(1. / 3., -0.0004),
            control2: point(2. / 3., 0.0004),
            to: point(1., 0.0004),
        }];
        let flat = doc
            .edges
            .iter()
            .map(|e| flatten(e.fit.start, &e.fit.segments).unwrap())
            .collect::<Vec<_>>();
        assert!(intersections(&doc, &flat, true).is_err());
    }

    #[test]
    fn proven_curve_junctions_and_internal_subdivision_remain_legal() {
        let mut doc = document(vec![
            vec![point(0., 0.), point(3., 1.)],
            vec![point(0., 0.), point(-1., 3.)],
        ]);
        doc.edges[0].fit.segments = vec![Segment::Cubic {
            control1: point(1., 0.),
            control2: point(2., 1.),
            to: point(3., 1.),
        }];
        doc.edges[1].fit.segments = vec![Segment::Cubic {
            control1: point(0., 1.),
            control2: point(-1., 2.),
            to: point(-1., 3.),
        }];
        let flat = doc
            .edges
            .iter()
            .map(|e| flatten(e.fit.start, &e.fit.segments).unwrap())
            .collect::<Vec<_>>();
        assert!(flat.iter().all(|p| p.len() > 2));
        assert!(intersections(&doc, &flat, true).is_ok());

        let mut doc = document(vec![vec![point(-3., -1.), point(3., 1.)]]);
        doc.edges[0].fit.segments = vec![
            Segment::Cubic {
                control1: point(-2., -1.),
                control2: point(-1., 0.),
                to: point(0., 0.),
            },
            Segment::Cubic {
                control1: point(1., 0.),
                control2: point(2., 1.),
                to: point(3., 1.),
            },
        ];
        let flat = vec![flatten(doc.edges[0].fit.start, &doc.edges[0].fit.segments).unwrap()];
        assert!(intersections(&doc, &flat, true).is_ok());
    }
}
#[cfg(test)]
mod exact_line_union_tests {
    use super::*;
    use crate::Fit;
    use crate::document::{Document, SharedEdge};
    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }
    fn doc(paths: Vec<Vec<Point>>) -> Document {
        Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: None,
            width: 4096,
            height: 1024,
            generation: 0,
            faces: vec![],
            edges: paths
                .into_iter()
                .enumerate()
                .map(|(id, points)| SharedEdge {
                    id,
                    left: Some(0),
                    right: None,
                    start_node: (id * 2) as u32,
                    end_node: (id * 2 + 1) as u32,
                    closed: false,
                    fit: Fit {
                        start: points[0],
                        segments: points
                            .iter()
                            .skip(1)
                            .map(|&to| Segment::Line { to })
                            .collect(),
                        max_error: 0.,
                        p95_error: 0.,
                        sampling_step: 0.,
                        convergence_delta: 0.,
                        tolerance: 0.5,
                    },
                    source_points: points,
                })
                .collect(),
        }
    }
    #[test]
    fn exact_union_preserves_original_indices() {
        let d = doc(vec![vec![p(0., 0.), p(1., 0.), p(2., 0.), p(3., 0.)]]);
        let flat = d
            .edges
            .iter()
            .map(|e| e.source_points.clone())
            .collect::<Vec<_>>();
        let ls = compact_lines(lines(&d, &flat, false).unwrap());
        assert_eq!(ls.len(), 1);
        assert_eq!((ls[0].index, ls[0].last_index, ls[0].count), (0, 2, 3));
        assert_eq!(ls[0].b, p(3., 0.));
    }
    #[test]
    fn exact_means_no_epsilon_or_reversal() {
        for path in [
            vec![p(0., 0.), p(1., 0.), p(2., 1e-15)],
            vec![p(0., 0.), p(1., 0.), p(0., 0.)],
        ] {
            let d = doc(vec![path.clone()]);
            assert_eq!(compact_lines(lines(&d, &[path], false).unwrap()).len(), 2);
        }
    }
    #[test]
    fn curves_are_not_merged_even_when_flattened_collinear() {
        let d = doc(vec![vec![p(0., 0.), p(1., 0.), p(2., 0.)]]);
        let flat = vec![d.edges[0].source_points.clone()];
        let mut ls = lines(&d, &flat, false).unwrap();
        for l in &mut ls {
            l.error = 0.001;
            l.hull_len = 4;
        }
        assert_eq!(compact_lines(ls).len(), 2);
    }
    #[test]
    fn interior_contact_still_rejected() {
        let paths = vec![
            vec![p(0., 0.), p(1., 0.), p(2., 0.)],
            vec![p(1., -1.), p(1., 0.)],
        ];
        let d = doc(paths.clone());
        assert!(
            intersections(&d, &paths, false)
                .unwrap_err()
                .contains("交叉")
        );
    }
    #[test]
    fn positive_overlap_still_rejected() {
        let paths = vec![
            vec![p(0., 0.), p(1., 0.), p(2., 0.)],
            vec![p(1., 0.), p(3., 0.)],
        ];
        let d = doc(paths.clone());
        assert!(
            intersections(&d, &paths, false)
                .unwrap_err()
                .contains("交叉")
        );
    }
    #[test]
    fn grouped_adjacent_endpoint_remains_legal() {
        let paths = vec![vec![p(0., 0.), p(1., 0.), p(2., 0.), p(2., 1.), p(2., 2.)]];
        let d = doc(paths.clone());
        assert!(intersections(&d, &paths, false).is_ok());
    }
}

#[cfg(test)]
mod ring_query_tests {
    use super::*;
    use crate::Fit;
    use crate::document::{Document, Face, Reference, SharedEdge};
    fn p(x: f64, y: f64) -> Point {
        Point { x, y }
    }
    fn square(x: f64, y: f64, size: f64) -> Vec<Point> {
        vec![
            p(x, y),
            p(x + size, y),
            p(x + size, y + size),
            p(x, y + size),
            p(x, y),
        ]
    }
    #[test]
    fn bbox_boundary_still_uses_real_boundary_location() {
        let r = square(0., 0., 10.);
        for point in [p(0., 5.), p(10., 5.), p(5., 0.), p(5., 10.), p(0., 0.)] {
            let mut n = 0;
            assert_eq!(location(point, &r, ring_bounds(&r), &mut n).unwrap(), 0);
            assert!(n > 0);
        }
        let mut n = 0;
        assert_eq!(
            location(p(-1e-15, 5.), &r, ring_bounds(&r), &mut n).unwrap(),
            -1
        );
        assert_eq!(n, 0);
    }
    #[test]
    fn bbox_inside_is_not_assumed_to_be_polygon_inside() {
        let r = vec![p(0., 0.), p(10., 0.), p(5., 10.), p(0., 0.)];
        let mut n = 0;
        assert_eq!(
            location(p(0., 5.), &r, ring_bounds(&r), &mut n).unwrap(),
            -1
        );
        assert_eq!(n, 3);
    }
    #[test]
    fn many_true_winding_queries_still_exceed_two_million() {
        let r = square(0., 0., 10.);
        let b = ring_bounds(&r);
        let mut n = 0;
        let error = loop {
            match location_pair([p(5., 5.), p(5., 5.)], [&r, &r], [b, b], &mut n) {
                Ok(v) => assert_eq!(v, (1, 1)),
                Err(e) => break e,
            }
        };
        assert_eq!(n, 2_000_001);
        assert!(error.contains("预算"));
    }
    #[test]
    fn many_bbox_rejected_ring_pairs_still_exceed_two_million() {
        let r = square(0., 0., 10.);
        let b = ring_bounds(&r);
        let mut n = 0;
        let error = loop {
            match location_pair([p(-1., 5.), p(-1., 5.)], [&r, &r], [b, b], &mut n) {
                Ok(v) => assert_eq!(v, (-1, -1)),
                Err(e) => break e,
            }
        };
        assert_eq!(n, 2_000_001);
        assert!(error.contains("预算"));
    }
    fn nested_doc() -> Document {
        let paths = vec![square(0., 0., 20.), square(5., 5., 5.)];
        Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: None,
            width: 128,
            height: 128,
            generation: 0,
            faces: vec![Face {
                id: 0,
                fill: "#000000".into(),
                opacity: 1.,
                rings: vec![
                    vec![Reference {
                        edge: 0,
                        reverse: false,
                    }],
                    vec![Reference {
                        edge: 1,
                        reverse: false,
                    }],
                ],
            }],
            edges: paths
                .into_iter()
                .enumerate()
                .map(|(id, points)| SharedEdge {
                    id,
                    left: Some(0),
                    right: None,
                    start_node: id as u32,
                    end_node: id as u32,
                    closed: true,
                    fit: Fit {
                        start: points[0],
                        segments: points
                            .iter()
                            .skip(1)
                            .map(|&to| Segment::Line { to })
                            .collect(),
                        max_error: 0.,
                        p95_error: 0.,
                        sampling_step: 0.,
                        convergence_delta: 0.,
                        tolerance: 0.5,
                    },
                    source_points: points,
                })
                .collect(),
        }
    }
    #[test]
    fn changed_nested_containment_is_rejected() {
        let mut doc = nested_doc();
        validate(&doc).unwrap();
        let moved = square(40., 40., 5.);
        doc.edges[1].fit.start = moved[0];
        doc.edges[1].fit.segments = moved
            .iter()
            .skip(1)
            .map(|&to| Segment::Line { to })
            .collect();
        assert!(validate(&doc).unwrap_err().contains("包含关系"));
    }
}

#[cfg(test)]
pub(crate) use curve_proof::{test_conflict_count, test_fitted_query, test_pair_list};



pub(crate) fn planning_fitted_edge_count(e: &crate::document::SharedEdge, fit: &crate::Fit) -> Result<usize, TopologyFailure> { curve_proof::planning_edge_count(e, fit) }
