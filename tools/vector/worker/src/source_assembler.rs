//! W-only显式测量提案组图，不提供RGB/source/pin权威。
use inkvec_core::Point;
use inkvec_trace::planar::{self, Edge, PlanarMap};
use std::collections::{BTreeMap, BTreeSet};
const MAX_PIXELS: usize = 8_000_000;
const MAX_FACES: usize = 20_000;
const MAX_CRACKS: usize = 250_000;
const MAX_WORK: usize = 16_000_000;
const MAX_CELL_ENTRIES: usize = 2_000_000;
const MAX_SHIFT: f64 = 1.0;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Diagonal {
    NWSE,
    NESW,
}
#[derive(Clone, Debug)]
pub struct Proposal {
    pub corner: (usize, usize),
    pub chosen: Diagonal,
    pub targets: [Point; 2],
    pub opaque_id: Option<String>,
}
#[derive(Clone, Copy, Debug)]
pub struct ProtectedRect {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}
#[derive(Clone, Debug)]
pub struct CrackRef {
    pub source_edge: usize,
    pub source_segment: usize,
    pub reversed: bool,
    pub implicit_close: bool,
    pub raw_a: Point,
    pub raw_b: Point,
}
#[derive(Debug)]
pub struct CornerRecord {
    pub proposal: usize,
    pub old_faces: [u16; 4],
    pub new_faces: [u16; 4],
    pub nodes: [u32; 2],
    pub targets: [Point; 2],
    pub opaque_id: Option<String>,
}
#[derive(Debug)]
pub struct DroppedCrack {
    pub grid_a: (usize, usize),
    pub grid_b: (usize, usize),
    pub old_faces: (u16, u16),
    pub new_face: u16,
}
#[derive(Debug)]
pub struct Anchor {
    pub edge: usize,
    pub point_index: usize,
    pub proposal: usize,
    pub branch: usize,
    pub node: u32,
    pub target: Point,
}
#[derive(Debug)]
pub struct Provenance {
    pub applied: Vec<usize>,
    pub skipped_protected: Vec<usize>,
    pub work: usize,
    pub old_face_pixel_counts: Vec<usize>,
    pub old_face_inks: Vec<u16>,
    pub anchors: Vec<Anchor>,
    pub original_cracks: usize,
    pub compacted_cracks: usize,
    pub dropped_same_ink_cracks: Vec<DroppedCrack>,
    pub corners: Vec<CornerRecord>,
    pub edge_cracks: Vec<Vec<CrackRef>>,
    pub claims_original_rgb_authority: bool,
}
#[derive(Debug)]
pub struct Assembly {
    pub raw_map: PlanarMap,
    pub grid_map: PlanarMap,
    pub compacted_labels: Vec<u16>,
    pub old_face_to_new: Vec<u16>,
    pub new_face_to_ink: Vec<u16>,
    pub rings: Vec<Vec<Vec<(usize, bool)>>>,
    pub provenance: Provenance,
}
struct Work(usize);
impl Work {
    fn add(&mut self, n: usize) -> Result<(), String> {
        self.0 = self.0.checked_add(n).ok_or("访问溢出")?;
        if self.0 > MAX_WORK {
            return Err("组图16M访问预算耗尽".into());
        }
        Ok(())
    }
}
fn same(a: Point, b: Point) -> bool {
    a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits()
}
fn finite(p: Point) -> bool {
    p.x.is_finite() && p.y.is_finite()
}
fn grid(i: usize, j: usize) -> Point {
    Point::new(i as f64 - 0.5, j as f64 - 0.5)
}
fn intersects_rect(a: Point, b: Point, r: &ProtectedRect) -> bool {
    a.x.min(b.x) <= r.x1 && a.x.max(b.x) >= r.x0 && a.y.min(b.y) <= r.y1 && a.y.max(b.y) >= r.y0
}
fn touches_protected(
    a: Point,
    b: Point,
    rs: &[ProtectedRect],
    work: &mut Work,
) -> Result<bool, String> {
    for r in rs {
        work.add(1)?;
        if intersects_rect(a, b, r) {
            return Ok(true);
        }
    }
    Ok(false)
}
fn quadrants(l: &[u16], w: usize, x: usize, y: usize) -> [u16; 4] {
    [
        l[(y - 1) * w + x - 1],
        l[(y - 1) * w + x],
        l[y * w + x - 1],
        l[y * w + x],
    ]
}
fn find(p: &mut [usize], mut x: usize, work: &mut Work) -> Result<usize, String> {
    let mut root = x;
    while p[root] != root {
        work.add(1)?;
        root = p[root]
    }
    while p[x] != x {
        work.add(1)?;
        let n = p[x];
        p[x] = root;
        x = n
    }
    Ok(root)
}
fn crack_count(l: &[u16], w: usize, h: usize, work: &mut Work) -> Result<usize, String> {
    let mut n = 2 * w + 2 * h;
    for y in 0..h {
        for x in 0..w {
            work.add(1)?;
            let k = y * w + x;
            if x + 1 < w && l[k] != l[k + 1] {
                n += 1
            }
            if y + 1 < h && l[k] != l[k + w] {
                n += 1
            }
            if n > MAX_CRACKS {
                return Err("raw crack数量超过250k".into());
            }
        }
    }
    Ok(n)
}
#[derive(Clone, Copy)]
struct End {
    node: u32,
    p: Point,
    sigma: f64,
}
#[derive(Clone)]
struct Atom {
    a: End,
    b: End,
    left: u16,
    right: u16,
    lambda: f64,
    origin: CrackRef,
}
struct Context<'a> {
    proposals: &'a [Proposal],
    active: BTreeMap<(usize, usize), usize>,
    quads: BTreeMap<usize, [u16; 4]>,
    arms: BTreeMap<usize, [usize; 4]>,
    w: usize,
    h: usize,
    plane: u32,
}
fn raw_key(p: Point, w: usize, h: usize) -> Result<(usize, usize), String> {
    let x = p.x + 0.5;
    let y = p.y + 0.5;
    if !finite(p)
        || x < 0.
        || y < 0.
        || x > w as f64
        || y > h as f64
        || x.fract() != 0.
        || y.fract() != 0.
    {
        return Err("public rawMap出现非整数格点".into());
    }
    Ok((x as usize, y as usize))
}
fn direction(p: Point, q: Point) -> Result<usize, String> {
    match (q.x - p.x, q.y - p.y) {
        (0., -1.) => Ok(0),
        (1., 0.) => Ok(1),
        (0., 1.) => Ok(2),
        (-1., 0.) => Ok(3),
        _ => Err("raw边界不是单位crack".into()),
    }
}
fn target_end(
    mut e: End,
    other: Point,
    out_pair: (u16, u16),
    ctx: &mut Context<'_>,
    work: &mut Work,
) -> Result<End, String> {
    work.add(1)?;
    let key = raw_key(e.p, ctx.w, ctx.h)?;
    let Some(&id) = ctx.active.get(&key) else {
        return Ok(e);
    };
    let d = direction(e.p, other)?;
    let q = ctx.quads[&id];
    let expected = match d {
        0 => (q[0], q[1]),
        1 => (q[1], q[3]),
        2 => (q[3], q[2]),
        _ => (q[2], q[0]),
    };
    if out_pair != expected {
        return Err("四臂的有向face-pair与labels不符".into());
    }
    let count = &mut ctx.arms.get_mut(&id).unwrap()[d];
    *count += 1;
    if *count != 1 {
        return Err("提案corner出现重复crack臂".into());
    }
    let prop = &ctx.proposals[id];
    let group = match prop.chosen {
        Diagonal::NWSE => usize::from(d == 2 || d == 3),
        Diagonal::NESW => usize::from(d == 1 || d == 2),
    };
    e.node = (key.1 * (ctx.w + 1) + key.0) as u32 + group as u32 * ctx.plane;
    e.p = prop.targets[group];
    Ok(e)
}
fn atomize(
    map: &PlanarMap,
    ctx: &mut Context<'_>,
    limit: usize,
    work: &mut Work,
) -> Result<Vec<Atom>, String> {
    let mut out = Vec::with_capacity(limit);
    let mut next = ctx.plane.checked_mul(2).ok_or("node编号溢出")?;
    for (eid, e) in map.edges.iter().enumerate() {
        work.add(1)?;
        if e.points.len() < 2
            || e.sigma.len() != e.points.len()
            || e.start_node >= 2 * ctx.plane
            || e.end_node >= 2 * ctx.plane
            || !e.lambda_scale.is_finite()
            || e.lambda_scale <= 0.
        {
            return Err("public raw边结构不支持".into());
        }
        if e.closed && (e.points.len() < 3 || same(e.points[0], *e.points.last().unwrap())) {
            return Err("public closed边的闭合约定改变".into());
        }
        let mut ends = Vec::with_capacity(e.points.len());
        for (i, (&p, &sigma)) in e.points.iter().zip(&e.sigma).enumerate() {
            work.add(1)?;
            raw_key(p, ctx.w, ctx.h)?;
            if !sigma.is_finite() || sigma <= 0. {
                return Err("raw sigma非法".into());
            }
            let node = if i == 0 {
                e.start_node
            } else if !e.closed && i + 1 == e.points.len() {
                e.end_node
            } else {
                let id = next;
                next = next.checked_add(1).ok_or("临时node溢出")?;
                id
            };
            ends.push(End { node, p, sigma })
        }
        let n = e.points.len() - usize::from(!e.closed);
        for i in 0..n {
            work.add(1)?;
            if out.len() >= limit {
                return Err("public raw crack超出预检".into());
            }
            let j = (i + 1) % e.points.len();
            direction(ends[i].p, ends[j].p)?;
            let a = target_end(ends[i], ends[j].p, (e.left, e.right), ctx, work)?;
            let b = target_end(ends[j], ends[i].p, (e.right, e.left), ctx, work)?;
            if same(a.p, b.p) {
                return Err("提案造成零长crack".into());
            }
            out.push(Atom {
                a,
                b,
                left: e.left,
                right: e.right,
                lambda: e.lambda_scale,
                origin: CrackRef {
                    source_edge: eid,
                    source_segment: i,
                    reversed: false,
                    implicit_close: e.closed && j == 0,
                    raw_a: ends[i].p,
                    raw_b: ends[j].p,
                },
            })
        }
    }
    if out.len() != limit {
        return Err("public raw crack计数与预检不符".into());
    }
    if ctx.arms.values().any(|a| *a != [1; 4]) {
        return Err("提案不对应完整四臂".into());
    }
    Ok(out)
}
#[derive(Clone, Copy)]
struct I {
    lo: f64,
    hi: f64,
}
impl I {
    fn ex(x: f64) -> Self {
        Self { lo: x, hi: x }
    }
    fn out(lo: f64, hi: f64) -> Result<Self, String> {
        let (lo, hi) = (lo.next_down(), hi.next_up());
        if !lo.is_finite() || !hi.is_finite() || lo > hi {
            return Err("几何区间不确定".into());
        }
        Ok(Self { lo, hi })
    }
    fn add(self, b: Self) -> Result<Self, String> {
        Self::out(self.lo + b.lo, self.hi + b.hi)
    }
    fn sub(self, b: Self) -> Result<Self, String> {
        Self::out(self.lo - b.hi, self.hi - b.lo)
    }
    fn mul(self, b: Self) -> Result<Self, String> {
        let p = [
            self.lo * b.lo,
            self.lo * b.hi,
            self.hi * b.lo,
            self.hi * b.hi,
        ];
        if p.iter().any(|x| !x.is_finite()) {
            return Err("几何区间溢出".into());
        }
        Self::out(
            p.into_iter().fold(f64::INFINITY, f64::min),
            p.into_iter().fold(f64::NEG_INFINITY, f64::max),
        )
    }
}
fn vec_i(p: Point, o: Point) -> Result<(I, I), String> {
    Ok((I::ex(p.x).sub(I::ex(o.x))?, I::ex(p.y).sub(I::ex(o.y))?))
}
fn orient(a: Point, b: Point, c: Point) -> Result<I, String> {
    let u = vec_i(b, a)?;
    let v = vec_i(c, a)?;
    u.0.mul(v.1)?.sub(u.1.mul(v.0)?)
}
fn sign(i: I) -> i8 {
    if i.lo > 0. {
        1
    } else if i.hi < 0. {
        -1
    } else {
        0
    }
}
fn pair_ok(a: &Atom, b: &Atom) -> Result<bool, String> {
    if a.a.p.x.min(a.b.p.x) > b.a.p.x.max(b.b.p.x)
        || b.a.p.x.min(b.b.p.x) > a.a.p.x.max(a.b.p.x)
        || a.a.p.y.min(a.b.p.y) > b.a.p.y.max(b.b.p.y)
        || b.a.p.y.min(b.b.p.y) > a.a.p.y.max(a.b.p.y)
    {
        return Ok(true);
    }
    let oa = sign(orient(a.a.p, a.b.p, b.a.p)?);
    let ob = sign(orient(a.a.p, a.b.p, b.b.p)?);
    let oc = sign(orient(b.a.p, b.b.p, a.a.p)?);
    let od = sign(orient(b.a.p, b.b.p, a.b.p)?);
    if (oa != 0 && oa == ob) || (oc != 0 && oc == od) {
        return Ok(true);
    }
    for (e, other, raw) in [(a.a, a.b, a.origin.raw_a), (a.b, a.a, a.origin.raw_b)] {
        for (f, far, raw_f) in [(b.a, b.b, b.origin.raw_a), (b.b, b.a, b.origin.raw_b)] {
            if same(e.p, f.p) && (e.node == f.node || (same(e.p, raw) && same(f.p, raw_f))) {
                let u = vec_i(other.p, e.p)?;
                let v = vec_i(far.p, e.p)?;
                let dot = u.0.mul(v.0)?.add(u.1.mul(v.1)?)?;
                if sign(orient(e.p, other.p, far.p)?) != 0 || dot.hi < 0. {
                    return Ok(true);
                }
            }
        }
    }
    Ok(false)
}
fn validate_new_intersections(atoms: &[Atom], work: &mut Work) -> Result<(), String> {
    let bounds = |a: &Atom| {
        (
            (
                a.a.p.x.min(a.b.p.x).floor() as i32,
                a.a.p.y.min(a.b.p.y).floor() as i32,
            ),
            (
                a.a.p.x.max(a.b.p.x).floor() as i32,
                a.a.p.y.max(a.b.p.y).floor() as i32,
            ),
        )
    };
    let mut n = 0usize;
    for a in atoms {
        work.add(1)?;
        let ((x, y), (xx, yy)) = bounds(a);
        let k = ((xx - x + 1) as usize)
            .checked_mul((yy - y + 1) as usize)
            .ok_or("空间索引溢出")?;
        n = n.checked_add(k).ok_or("空间索引溢出")?;
        if n > MAX_CELL_ENTRIES {
            return Err("空间索引2M预算耗尽".into());
        }
    }
    let mut cells = BTreeMap::<(i32, i32), Vec<usize>>::new();
    for (i, a) in atoms.iter().enumerate() {
        let ((x, y), (xx, yy)) = bounds(a);
        for y in y..=yy {
            for x in x..=xx {
                work.add(1)?;
                cells.entry((x, y)).or_default().push(i)
            }
        }
    }
    let mut checked = BTreeSet::new();
    for (i, a) in atoms.iter().enumerate() {
        if same(a.a.p, a.origin.raw_a) && same(a.b.p, a.origin.raw_b) {
            continue;
        }
        let ((x, y), (xx, yy)) = bounds(a);
        for y in y..=yy {
            for x in x..=xx {
                work.add(1)?;
                for &j in &cells[&(x, y)] {
                    work.add(1)?;
                    if i == j {
                        continue;
                    }
                    let key = (i.min(j), i.max(j));
                    if checked.insert(key) && !pair_ok(a, &atoms[j])? {
                        return Err("提案造成新交叉、重叠或无法证明分离".into());
                    }
                }
            }
        }
    }
    Ok(())
}
fn outgoing(a: &Atom, at_start: bool) -> (u16, u16) {
    if at_start {
        (a.left, a.right)
    } else {
        (a.right, a.left)
    }
}
fn coalesce(
    atoms: &[Atom],
    plane: u32,
    w: usize,
    h: usize,
    n_labels: usize,
    work: &mut Work,
) -> Result<(PlanarMap, Vec<Vec<CrackRef>>, Vec<Vec<u32>>), String> {
    let mut adj = BTreeMap::<u32, Vec<(usize, bool)>>::new();
    let mut positions = BTreeMap::<u32, End>::new();
    for (i, a) in atoms.iter().enumerate() {
        for (e, at_start) in [(a.a, true), (a.b, false)] {
            work.add(1)?;
            if let Some(old) = positions.get(&e.node) {
                if !same(old.p, e.p) || old.sigma.to_bits() != e.sigma.to_bits() {
                    return Err("同node坐标或sigma不一致".into());
                }
            } else {
                positions.insert(e.node, e);
            }
            adj.entry(e.node).or_default().push((i, at_start));
        }
    }
    let mut breaks = BTreeSet::new();
    for (&node, list) in &adj {
        work.add(1)?;
        let pass = if list.len() == 2 {
            let a = &atoms[list[0].0];
            let b = &atoms[list[1].0];
            let p = outgoing(a, list[0].1);
            let q = outgoing(b, list[1].1);
            p == (q.1, q.0) && a.lambda.to_bits() == b.lambda.to_bits()
        } else {
            false
        };
        if !pass {
            if node >= 2 * plane {
                return Err("内部pass-through的face-pair发生歧义".into());
            }
            breaks.insert(node);
        }
    }
    let mut used = vec![false; atoms.len()];
    let mut edges = vec![];
    let mut lineage = vec![];
    let mut point_nodes = vec![];
    let walk = |first: usize,
                start_node: u32,
                used: &mut [bool],
                work: &mut Work|
     -> Result<(Edge, Vec<CrackRef>, Vec<u32>), String> {
        let mut k = first;
        let mut node = start_node;
        let mut points = vec![];
        let mut sigma = vec![];
        let mut nodes = vec![];
        let mut refs = vec![];
        let mut pair = None;
        let lambda = atoms[first].lambda;
        let mut closed = false;
        loop {
            work.add(1)?;
            if used[k] {
                return Err("链walk重复消费crack".into());
            }
            let a = &atoms[k];
            let forward = if a.a.node == node {
                true
            } else if a.b.node == node {
                false
            } else {
                return Err("链walk节点不匹配".into());
            };
            let (s, t) = if forward { (a.a, a.b) } else { (a.b, a.a) };
            let p = outgoing(a, forward);
            if pair.is_some_and(|q| q != p) || a.lambda.to_bits() != lambda.to_bits() {
                return Err("链walk跨材质pair或lambda".into());
            }
            pair = Some(p);
            if points.is_empty() {
                points.push(s.p);
                sigma.push(s.sigma);
                nodes.push(s.node)
            }
            points.push(t.p);
            sigma.push(t.sigma);
            nodes.push(t.node);
            let mut r = a.origin.clone();
            r.reversed = !forward;
            refs.push(r);
            used[k] = true;
            node = t.node;
            if breaks.contains(&node) {
                break;
            }
            if node == start_node {
                closed = true;
                break;
            }
            let list = &adj[&node];
            let Some(&(next, _)) = list.iter().find(|&&(n, _)| n != k && !used[n]) else {
                return Err("degree2链未能闭合".into());
            };
            k = next;
        }
        let end = node;
        let start = if closed {
            points.pop();
            sigma.pop();
            nodes.pop();
            if points.len() < 3 {
                return Err("闭环少于3个crack".into());
            }
            let pivot = nodes
                .iter()
                .enumerate()
                .filter(|&(_, n)| *n < 2 * plane)
                .min_by_key(|&(i, n)| (*n, i))
                .map(|(i, _)| i)
                .ok_or("闭环缺少可复用原node")?;
            points.rotate_left(pivot);
            sigma.rotate_left(pivot);
            nodes.rotate_left(pivot);
            refs.rotate_left(pivot);
            nodes[0]
        } else {
            start_node
        };
        if start >= 2 * plane || (!closed && end >= 2 * plane) {
            return Err("临时node逃出coalesce".into());
        }
        let (left, right) = pair.unwrap();
        Ok((
            Edge {
                points,
                sigma,
                left,
                right,
                start_node: start,
                end_node: if closed { start } else { end },
                closed,
                lambda_scale: lambda,
            },
            refs,
            nodes,
        ))
    };
    for &node in &breaks {
        for &(k, _) in &adj[&node] {
            if !used[k] {
                let (e, r, n) = walk(k, node, &mut used, work)?;
                edges.push(e);
                lineage.push(r);
                point_nodes.push(n)
            }
        }
    }
    for k in 0..atoms.len() {
        if !used[k] {
            let (e, r, n) = walk(k, atoms[k].a.node, &mut used, work)?;
            edges.push(e);
            lineage.push(r);
            point_nodes.push(n)
        }
    }
    if used.iter().any(|x| !*x) {
        return Err("存在未消费crack".into());
    }
    Ok((
        PlanarMap {
            edges,
            width: w,
            height: h,
            n_labels,
        },
        lineage,
        point_nodes,
    ))
}
fn validate_rings(
    map: &PlanarMap,
    rings: &[Vec<Vec<(usize, bool)>>],
    used_faces: &[bool],
    work: &mut Work,
) -> Result<(), String> {
    let mut seen = vec![[0u8; 2]; map.edges.len()];
    for (face, rs) in rings.iter().enumerate() {
        work.add(1)?;
        if used_faces[face] && rs.is_empty() {
            return Err("非空face丢失全部环".into());
        }
        for ring in rs {
            if ring.is_empty() {
                return Err("空环".into());
            }
            let mut first = None;
            let mut current = None;
            let mut area = I::ex(0.);
            let mut origin = None;
            for &(eid, rev) in ring {
                work.add(1)?;
                let e = map.edges.get(eid).ok_or("环引用缺失")?;
                let side = usize::from(rev);
                seen[eid][side] += 1;
                if seen[eid][side] != 1 || if rev { e.right } else { e.left } != face as u16 {
                    return Err("有向环引用错误".into());
                }
                let start = if rev { e.end_node } else { e.start_node };
                let end = if rev { e.start_node } else { e.end_node };
                if current.is_some_and(|n| n != start) {
                    return Err("环node不连续".into());
                }
                first.get_or_insert(start);
                current = Some(end);
                work.add(e.points.len())?;
                let mut ps = e.points.clone();
                if e.closed {
                    ps.push(ps[0]);
                }
                if rev {
                    ps.reverse();
                }
                let o = *origin.get_or_insert(ps[0]);
                for p in ps.windows(2) {
                    work.add(1)?;
                    let a = vec_i(p[0], o)?;
                    let b = vec_i(p[1], o)?;
                    area = area.add(a.0.mul(b.1)?.sub(a.1.mul(b.0)?)?)?
                }
            }
            if current != first || sign(area) == 0 {
                return Err("环未闭合、零面积或面积符号不确定".into());
            }
        }
    }
    for (e, c) in map.edges.iter().zip(seen) {
        if c[0] != u8::from((e.left as usize) < map.n_labels)
            || c[1] != u8::from((e.right as usize) < map.n_labels)
        {
            return Err("环丢失有向edge引用".into());
        }
    }
    Ok(())
}
pub fn assemble_unprotected(
    labels: &[u16],
    w: usize,
    h: usize,
    face_to_ink: &[u16],
    proposals: &[Proposal],
) -> Result<Assembly, String> {
    assemble(labels, w, h, face_to_ink, proposals, &[])
}
/// 新版本显式512容量入口；几何算法与独立访问/空间预算共用原实现。
pub fn assemble_extended(
    labels: &[u16],
    w: usize,
    h: usize,
    face_to_ink: &[u16],
    proposals: &[Proposal],
    protected: &[ProtectedRect],
) -> Result<Assembly, String> {
    assemble_with_limit(labels, w, h, face_to_ink, proposals, protected, 512)
}
pub fn assemble(
    labels: &[u16],
    w: usize,
    h: usize,
    face_to_ink: &[u16],
    proposals: &[Proposal],
    protected: &[ProtectedRect],
) -> Result<Assembly, String> {
    assemble_with_limit(labels, w, h, face_to_ink, proposals, protected, 128)
}
fn assemble_with_limit(
    labels: &[u16],
    w: usize,
    h: usize,
    face_to_ink: &[u16],
    proposals: &[Proposal],
    protected: &[ProtectedRect],
    proposal_limit: usize,
) -> Result<Assembly, String> {
    let mut work = Work(0);
    if w == 0
        || h == 0
        || w > 16_384
        || h > 16_384
        || face_to_ink.is_empty()
        || face_to_ink.len() > MAX_FACES
        || proposals.len() > proposal_limit
        || protected.len() > 256
    {
        return Err("输入尺寸、face、提案或保护区数量超限".into());
    }
    let pixels = w.checked_mul(h).ok_or("尺寸溢出")?;
    if pixels > MAX_PIXELS || labels.len() != pixels {
        return Err("像素数量超限或labels长度不符".into());
    }
    let plane = (w + 1)
        .checked_mul(h + 1)
        .and_then(|n| u32::try_from(n).ok())
        .ok_or("node plane溢出")?;
    if (plane as usize)
        .checked_mul(2)
        .and_then(|n| n.checked_add(MAX_CRACKS * 2))
        .is_none_or(|n| n > u32::MAX as usize)
    {
        return Err("临时node编号预算超限".into());
    }
    for r in protected {
        work.add(1)?;
        if [r.x0, r.y0, r.x1, r.y1].iter().any(|x| !x.is_finite()) || r.x0 > r.x1 || r.y0 > r.y1 {
            return Err("保护框非有限或反向".into());
        }
    }
    let mut old_counts = vec![0usize; face_to_ink.len()];
    for &f in labels {
        work.add(1)?;
        if f as usize >= face_to_ink.len() {
            return Err("labels face越界".into());
        }
        old_counts[f as usize] += 1;
    }
    let original_cracks = crack_count(labels, w, h, &mut work)?;
    let mut corners = BTreeSet::new();
    let mut applied = vec![];
    let mut skipped = vec![];
    for (id, p) in proposals.iter().enumerate() {
        work.add(1)?;
        let (x, y) = p.corner;
        if x == 0
            || y == 0
            || x >= w
            || y >= h
            || !corners.insert(p.corner)
            || p.opaque_id.as_ref().is_some_and(|s| s.len() > 256)
        {
            return Err("提案corner越界/重复或opaqueId超限".into());
        }
        let c = grid(x, y);
        for &t in &p.targets {
            if !finite(t) || (t.x - c.x).hypot(t.y - c.y) > MAX_SHIFT {
                return Err("提案点非有限或超过native1px位移".into());
            }
        }
        let q = quadrants(labels, w, x, y);
        let k = q.map(|f| face_to_ink[f as usize]);
        if k[0] != k[3] || k[1] != k[2] || k[0] == k[1] {
            return Err("提案不是两墨checkerboard".into());
        }
        let score = |t: Point| -> Result<I, String> {
            let v = vec_i(t, c)?;
            match p.chosen {
                Diagonal::NWSE => v.0.sub(v.1),
                Diagonal::NESW => v.0.add(v.1),
            }
        };
        let (a, b) = (score(p.targets[0])?, score(p.targets[1])?);
        let separated = match p.chosen {
            Diagonal::NWSE => a.lo.min(1.) > b.hi.max(-1.),
            Diagonal::NESW => a.hi.max(-1.) < b.lo.min(1.),
        };
        if !separated {
            return Err("两分支零宽、反向或局部分离未证明".into());
        }
        let lo = Point::new(c.x - 1., c.y - 1.);
        let hi = Point::new(c.x + 1., c.y + 1.);
        if touches_protected(lo, hi, protected, &mut work)? {
            skipped.push(id)
        } else {
            applied.push(id)
        }
    }
    let mut parents = (0..face_to_ink.len()).collect::<Vec<_>>();
    for &id in &applied {
        let p = &proposals[id];
        let q = quadrants(labels, w, p.corner.0, p.corner.1);
        let (a, b) = match p.chosen {
            Diagonal::NWSE => (q[0], q[3]),
            Diagonal::NESW => (q[1], q[2]),
        };
        let a = find(&mut parents, a as usize, &mut work)?;
        let b = find(&mut parents, b as usize, &mut work)?;
        parents[a.max(b)] = a.min(b);
    }
    let mut roots = BTreeMap::new();
    let mut mapping = Vec::with_capacity(parents.len());
    let mut new_inks = vec![];
    for old in 0..parents.len() {
        work.add(1)?;
        if old_counts[old] == 0 {
            mapping.push(u16::MAX);
            continue;
        }
        let root = find(&mut parents, old, &mut work)?;
        let next = roots.len() as u16;
        let new = *roots.entry(root).or_insert_with(|| {
            new_inks.push(face_to_ink[old]);
            next
        });
        if new_inks[new as usize] != face_to_ink[old] {
            return Err("UF跨ink合并".into());
        }
        mapping.push(new)
    }
    let mut compact = Vec::with_capacity(pixels);
    let mut used_faces = vec![false; new_inks.len()];
    for &f in labels {
        work.add(1)?;
        let new = mapping[f as usize];
        if new_inks[new as usize] != face_to_ink[f as usize] {
            return Err("pixel ink改变".into());
        }
        compact.push(new);
        used_faces[new as usize] = true;
    }
    let mut dropped = vec![];
    for y in 0..h {
        for x in 0..w {
            work.add(1)?;
            let k = y * w + x;
            for (next, a, b) in [
                (
                    if x + 1 < w { Some(k + 1) } else { None },
                    (x + 1, y),
                    (x + 1, y + 1),
                ),
                (
                    if y + 1 < h { Some(k + w) } else { None },
                    (x, y + 1),
                    (x + 1, y + 1),
                ),
            ] {
                if let Some(n) = next {
                    if labels[k] != labels[n] && compact[k] == compact[n] {
                        if touches_protected(grid(a.0, a.1), grid(b.0, b.1), protected, &mut work)?
                        {
                            return Err("UF同材质内部crack触碰保护区".into());
                        }
                        dropped.push(DroppedCrack {
                            grid_a: a,
                            grid_b: b,
                            old_faces: (labels[k], labels[n]),
                            new_face: compact[k],
                        });
                    }
                }
            }
        }
    }
    let count = crack_count(&compact, w, h, &mut work)?;
    let raw = planar::build(&compact, w, h, new_inks.len());
    let mut active = BTreeMap::new();
    let mut quads = BTreeMap::new();
    let mut arms = BTreeMap::new();
    let mut records = vec![];
    for &id in &applied {
        let p = &proposals[id];
        let q = quadrants(&compact, w, p.corner.0, p.corner.1);
        active.insert(p.corner, id);
        quads.insert(id, q);
        arms.insert(id, [0; 4]);
        let real = (p.corner.1 * (w + 1) + p.corner.0) as u32;
        records.push(CornerRecord {
            proposal: id,
            old_faces: quadrants(labels, w, p.corner.0, p.corner.1),
            new_faces: q,
            nodes: [real, real + plane],
            targets: p.targets,
            opaque_id: p.opaque_id.clone(),
        });
    }
    let mut ctx = Context {
        proposals,
        active,
        quads,
        arms,
        w,
        h,
        plane,
    };
    let atoms = atomize(&raw, &mut ctx, count, &mut work)?;
    validate_new_intersections(&atoms, &mut work)?;
    let (map, lineage, point_nodes) = coalesce(&atoms, plane, w, h, new_inks.len(), &mut work)?;
    let mut selected_nodes = BTreeMap::new();
    for r in &records {
        for branch in 0..2 {
            selected_nodes.insert(r.nodes[branch], (r.proposal, branch, r.targets[branch]));
        }
    }
    let mut anchors = vec![];
    for (edge, nodes) in point_nodes.iter().enumerate() {
        for (point_index, &node) in nodes.iter().enumerate() {
            work.add(1)?;
            if let Some(&(proposal, branch, target)) = selected_nodes.get(&node) {
                if !same(map.edges[edge].points[point_index], target) {
                    return Err("接点谱系与目标点不符".into());
                }
                anchors.push(Anchor {
                    edge,
                    point_index,
                    proposal,
                    branch,
                    node,
                    target,
                });
            }
        }
    }
    if anchors.len() != records.len() * 2 {
        return Err("接点谱系丢失或重复".into());
    }
    work.add(face_to_ink.len())?;
    let rings = planar::face_edge_order(&map);
    validate_rings(&map, &rings, &used_faces, &mut work)?;
    Ok(Assembly {
        raw_map: map,
        grid_map: raw,
        compacted_labels: compact,
        old_face_to_new: mapping,
        new_face_to_ink: new_inks,
        rings,
        provenance: Provenance {
            applied,
            skipped_protected: skipped,
            work: work.0,
            old_face_pixel_counts: old_counts,
            old_face_inks: face_to_ink.to_vec(),
            anchors,
            original_cracks,
            compacted_cracks: count,
            dropped_same_ink_cracks: dropped,
            corners: records,
            edge_cracks: lineage,
            claims_original_rgb_authority: false,
        },
    })
}
#[cfg(test)]
mod internal_tests {
    #[test]
    fn extended_512_connections_preserve_legacy_128_and_reject_513() {
        use super::*;
        let fixture = |n: usize| {
            let w = n + 4;
            let mut labels = vec![0u16; w * w];
            for i in 1..=n + 1 {
                labels[i * w + i] = i as u16;
            }
            let inks = std::iter::once(0)
                .chain(std::iter::repeat_n(1, n + 1))
                .collect::<Vec<_>>();
            let proposals = (2..=n + 1)
                .map(|i| {
                    let c = i as f64 - 0.5;
                    Proposal {
                        corner: (i, i),
                        chosen: Diagonal::NWSE,
                        targets: [
                            Point::new(c + 0.25, c - 0.25),
                            Point::new(c - 0.25, c + 0.25),
                        ],
                        opaque_id: None,
                    }
                })
                .collect::<Vec<_>>();
            (labels, w, inks, proposals)
        };
        let (l, w, inks, p) = fixture(128);
        assert!(assemble(&l, w, w, &inks, &p, &[]).is_ok());
        let (l, w, inks, p) = fixture(129);
        assert!(
            assemble(&l, w, w, &inks, &p, &[]).is_err(),
            "旧入口129仍须拒绝"
        );
        let (l, w, inks, p) = fixture(512);
        let a = assemble_extended(&l, w, w, &inks, &p, &[])
            .expect("新入口应接512个显式提案；旧128限额不能冒充512");
        assert_eq!(a.provenance.applied.len(), 512);
        assert_eq!(a.provenance.anchors.len(), 1024);
        let (l, w, inks, p) = fixture(513);
        assert!(
            assemble_extended(&l, w, w, &inks, &p, &[]).is_err(),
            "新入口513必须拒绝"
        );
    }
    use super::*;
    fn atom(
        a: u32,
        b: u32,
        pa: Point,
        pb: Point,
        left: u16,
        right: u16,
        sa: f64,
        sb: f64,
        id: usize,
    ) -> Atom {
        Atom {
            a: End {
                node: a,
                p: pa,
                sigma: sa,
            },
            b: End {
                node: b,
                p: pb,
                sigma: sb,
            },
            left,
            right,
            lambda: 2.,
            origin: CrackRef {
                source_edge: id,
                source_segment: 0,
                reversed: false,
                implicit_close: false,
                raw_a: pa,
                raw_b: pb,
            },
        }
    }
    #[test]
    fn reversed_atom_swaps_pair_sigma_and_lineage() {
        let p = |x| Point::new(x, 0.);
        let a = [
            atom(0, 1, p(0.), p(1.), 0, 1, 0.25, 0.5, 0),
            atom(2, 1, p(2.), p(1.), 1, 0, 0.75, 0.5, 1),
        ];
        let (m, r, n) = coalesce(&a, 10, 3, 2, 2, &mut Work(0)).unwrap();
        assert_eq!(m.edges.len(), 1);
        let e = &m.edges[0];
        assert_eq!((e.left, e.right), (0, 1));
        assert_eq!((e.start_node, e.end_node), (0, 2));
        assert_eq!(e.sigma, [0.25, 0.5, 0.75]);
        assert_eq!(e.lambda_scale.to_bits(), 2f64.to_bits());
        assert!(same(e.points[2], p(2.)));
        assert!(!r[0][0].reversed);
        assert!(r[0][1].reversed);
        assert_eq!(n[0], [0, 1, 2]);
    }
    #[test]
    fn closed_coalesce_keeps_implicit_close_and_sigma_bits() {
        let p = [
            Point::new(0., 0.),
            Point::new(1., 0.),
            Point::new(1., 1.),
            Point::new(0., 1.),
        ];
        let a = [
            atom(0, 1, p[0], p[1], 0, 1, 0.25, 0.5, 0),
            atom(2, 1, p[2], p[1], 1, 0, 0.75, 0.5, 1),
            atom(2, 3, p[2], p[3], 0, 1, 0.75, 1., 2),
            atom(0, 3, p[0], p[3], 1, 0, 0.25, 1., 3),
        ];
        let (m, r, n) = coalesce(&a, 10, 3, 3, 2, &mut Work(0)).unwrap();
        let e = &m.edges[0];
        assert_eq!(m.edges.len(), 1);
        assert!(e.closed);
        assert_eq!((e.start_node, e.end_node), (0, 0));
        assert_eq!(e.points.len(), 4);
        assert!(e.points.iter().zip(p).all(|(a, b)| same(*a, b)));
        assert_eq!(e.sigma, [0.25, 0.5, 0.75, 1.]);
        assert_eq!(n[0], [0, 1, 2, 3]);
        assert_eq!(
            r[0].iter().map(|x| x.reversed).collect::<Vec<_>>(),
            [false, true, false, true]
        );
    }
}
