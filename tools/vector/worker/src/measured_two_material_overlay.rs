//! 未批准的两材质渲染表示；原Document及export_svg均不改。
use crate::{
    Point, Segment,
    document::{Document, Face},
    measured_pipeline_io as io,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use source7_ridge::gaussian::Work;
use std::{fmt::Write, time::Instant};
type R<T> = Result<T, io::Fatal>;
const MAX_SVG: usize = 64 * 1024 * 1024;
#[derive(Serialize)]
pub(crate) struct OriginalFace {
    pub face: usize,
    pub fill: String,
    pub opacity: f64,
    pub original_d: String,
    pub original_d_sha256: [u8; 32],
    pub foreground_emitted_unchanged: bool,
}
#[derive(Serialize)]
pub(crate) struct Representation {
    pub document_sha256: [u8; 32],
    pub source6_geometry_sha256: String,
    pub partition_contract: &'static str,
    pub recipe: &'static str,
    pub svg: String,
    pub original_faces: Vec<OriginalFace>,
    pub omitted_background_face_ids: Vec<usize>,
    pub encoded_sha256: [u8; 32],
    pub rgba_sha256: [u8; 32],
    pub background_face: usize,
    pub background_editable_domain_expanded_to_full_frame: bool,
    pub source_approved: bool,
    pub quality_accepted: bool,
    pub product_approved: bool,
    pub allocator_peak_proven: bool,
    pub worst_cpu_proven: bool,
    pub mid_native_poll_supported: bool,
}
pub(crate) struct ScopedOverlay<'a, 'b, W: Work> {
    scope: &'a mut io::Scope<'b, W>,
    value: Representation,
    lease: io::OwnerLease,
}
impl<W: Work> ScopedOverlay<'_, '_, W> {
    pub(crate) fn with_scope<T>(
        &mut self,
        f: impl FnOnce(&Representation, &mut io::Scope<'_, W>) -> R<T>,
    ) -> R<T> {
        f(&self.value, self.scope)
    }
    pub(crate) fn drop_after(self) -> R<()> {
        let Self {
            scope,
            value,
            lease,
        } = self;
        drop(value);
        scope.release_owner(lease)?;
        scope.tick(1)
    }
}
fn bad(s: &'static str) -> io::Fatal {
    io::Fatal::Unsupported(s)
}
fn digest<W: Work>(b: &[u8], s: &mut io::Scope<W>) -> R<[u8; 32]> {
    let mut h = Sha256::new();
    for c in b.chunks(65536) {
        s.tick(c.len() as u64 + 1)?;
        h.update(c);
    }
    s.tick(1)?;
    Ok(h.finalize().into())
}
fn color(f: &Face) -> R<[u8; 3]> {
    if f.opacity.to_bits() != 1f64.to_bits()
        || f.fill.len() != 7
        || !f.fill.starts_with('#')
        || !f.fill.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    {
        return Err(bad("overlay only opaque RGB six-digit hex"));
    }
    Ok([
        u8::from_str_radix(&f.fill[1..3], 16).unwrap(),
        u8::from_str_radix(&f.fill[3..5], 16).unwrap(),
        u8::from_str_radix(&f.fill[5..7], 16).unwrap(),
    ])
}
fn eq(a: Point, b: Point) -> bool {
    a.x.to_bits() == b.x.to_bits() && a.y.to_bits() == b.y.to_bits()
}
fn end(s: &Segment) -> Point {
    match *s {
        Segment::Line { to } | Segment::Cubic { to, .. } => to,
    }
}
struct Frame {
    w: f64,
    h: f64,
    first: Option<Point>,
    last: Point,
    sum: f64,
    sign: i8,
}
impl Frame {
    fn new(w: usize, h: usize) -> Self {
        Self {
            w: w as f64,
            h: h as f64,
            first: None,
            last: Point { x: 0., y: 0. },
            sum: 0.,
            sign: 0,
        }
    }
    fn t(&self, p: Point) -> R<f64> {
        if !p.x.is_finite()
            || !p.y.is_finite()
            || p.x < 0.
            || p.x > self.w
            || p.y < 0.
            || p.y > self.h
            || (p.x == 0. && p.x.to_bits() != 0)
            || (p.y == 0. && p.y.to_bits() != 0)
        {
            return Err(bad("overlay exact positive-zero frame bounds"));
        }
        if p.y == 0. {
            Ok(p.x)
        } else if p.x == self.w {
            Ok(self.w + p.y)
        } else if p.y == self.h {
            Ok(self.w + self.h + self.w - p.x)
        } else if p.x == 0. {
            Ok(2. * self.w + self.h + self.h - p.y)
        } else {
            Err(bad("overlay frame point is interior"))
        }
    }
    fn push(&mut self, p: Point) -> R<()> {
        let t = self.t(p)?;
        if self.first.is_none() {
            self.first = Some(p);
            self.last = p;
            return Ok(());
        }
        let a = self.last;
        if !((a.x == p.x && (p.x == 0. || p.x == self.w))
            || (a.y == p.y && (p.y == 0. || p.y == self.h)))
        {
            return Err(bad("overlay frame diagonal or corner shortcut"));
        }
        let perimeter = 2. * (self.w + self.h);
        let mut d = t - self.t(a)?;
        if d > perimeter / 2. {
            d -= perimeter;
        }
        if d < -perimeter / 2. {
            d += perimeter;
        }
        if d != 0. {
            let sign = if d > 0. { 1 } else { -1 };
            if self.sign != 0 && self.sign != sign {
                return Err(bad("overlay frame reverses or repeats"));
            }
            self.sign = sign;
        }
        self.sum += d;
        self.last = p;
        Ok(())
    }
    fn finish(&self) -> R<i8> {
        if self.first.is_none()
            || !eq(self.first.unwrap(), self.last)
            || self.sum.abs() != 2. * (self.w + self.h)
            || self.sign == 0
        {
            return Err(bad("overlay outer ring is not exactly one complete frame"));
        }
        Ok(self.sign)
    }
}
fn exact_frame<W: Work>(d: &Document, s: &mut io::Scope<W>) -> R<()> {
    let r = d
        .faces
        .first()
        .and_then(|f| f.rings.first())
        .ok_or(bad("overlay face0 outer ring missing"))?;
    let mut source = Frame::new(d.width, d.height);
    let mut fit = Frame::new(d.width, d.height);
    for r in r {
        s.tick(1)?;
        let e = &d.edges[r.edge];
        if (if r.reverse { e.left } else { e.right }).is_some() {
            return Err(bad("overlay frame must bound exterior"));
        }
        if !eq(e.fit.start, e.source_points[0])
            || !eq(
                end(e.fit.segments.last().unwrap()),
                *e.source_points.last().unwrap(),
            )
        {
            return Err(bad(
                "overlay frame source/Fit endpoints must match bit-exact",
            ));
        }
        for j in 0..e.source_points.len() {
            s.tick(1)?;
            source.push(
                e.source_points[if r.reverse {
                    e.source_points.len() - 1 - j
                } else {
                    j
                }],
            )?;
        }
        fit.push(if r.reverse {
            end(e.fit.segments.last().unwrap())
        } else {
            e.fit.start
        })?;
        for j in 0..e.fit.segments.len() {
            s.tick(1)?;
            let k = if r.reverse {
                e.fit.segments.len() - 1 - j
            } else {
                j
            };
            if !matches!(e.fit.segments[k], Segment::Line { .. }) {
                return Err(bad("overlay exact frame requires original Line Fit"));
            }
            fit.push(if r.reverse {
                if k == 0 {
                    e.fit.start
                } else {
                    end(&e.fit.segments[k - 1])
                }
            } else {
                end(&e.fit.segments[k])
            })?;
        }
    }
    if source.finish()? != fit.finish()? {
        return Err(bad("overlay source/Fit frame winding mismatch"));
    }
    Ok(())
}
// 有限f64的Display文本采用每坐标400字节的保守配方；仅界定本序列化暂态，不冒充native验源峰值。
fn serialization_bound<W: Work>(d: &Document, s: &mut io::Scope<W>) -> R<u64> {
    let mut text = 1024u64;
    let mut max_segments = 0usize;
    for f in &d.faces {
        for ring in &f.rings {
            s.tick(1)?;
            text = text
                .checked_add(810)
                .ok_or(io::Fatal::Resource("overlay path recipe overflow"))?;
            for r in ring {
                let e = &d.edges[r.edge];
                max_segments = max_segments.max(e.fit.segments.len());
                for z in &e.fit.segments {
                    s.tick(1)?;
                    text = text
                        .checked_add(if matches!(z, Segment::Cubic { .. }) {
                            2408
                        } else {
                            808
                        })
                        .ok_or(io::Fatal::Resource("overlay path recipe overflow"))?;
                }
            }
        }
    }
    text.checked_mul(6)
        .and_then(|n| {
            n.checked_add(
                max_segments as u64
                    * 3
                    * (std::mem::size_of::<Segment>() + std::mem::size_of::<Point>()) as u64,
            )
        })
        .and_then(|n| n.checked_add(d.faces.len() as u64 * 512 + 1024 * 1024))
        .ok_or(io::Fatal::Resource("overlay serialization recipe overflow"))
}
fn source6_only(d: &Document) -> R<()> {
    let p = d
        .flat_profile
        .as_ref()
        .ok_or(bad("overlay requires genuine Source6 profile"))?;
    if p.version != 6
        || p.colors != 2
        || p.ridge_guided_source.is_none()
        || p.continuous_source.is_some()
        || p.band_source.is_some()
        || p.source_measurement.is_some()
        || p.continuity_authority.is_some()
        || p.corner_authority.is_some()
        || p.pin_roundoff.is_some()
        || p.pinned_samples != 0
        || p.max_pin_shift.to_bits() != 0
        || !p.source_repairs.is_empty()
        || d.source_boundary_fallback.is_some()
    {
        return Err(bad("overlay requires sole strict Source6 marker"));
    }
    Ok(())
}
// Source6原PNG重放绑定source forest；此门另外核不可由普通身份绑定代替的规范树结构。
fn canonical_forest<W: Work>(d: &Document, s: &mut io::Scope<W>) -> R<()> {
    let n = d.faces.len();
    if n == 0 || n > 20000 || d.edges.len() != n {
        return Err(bad("overlay canonical Source6 one edge per face"));
    }
    s.tick(20000)?;
    let mut seen = [false; 20000];
    for (i, f) in d.faces.iter().enumerate() {
        s.tick(1)?;
        let e = &d.edges[i];
        if e.id != i
            || e.left != Some(i)
            || !e.closed
            || e.start_node != i as u32
            || e.end_node != i as u32
            || !eq(e.source_points[0], *e.source_points.last().unwrap())
            || !eq(e.fit.start, end(e.fit.segments.last().unwrap()))
            || f.rings[0].len() != 1
            || f.rings[0][0].edge != i
            || f.rings[0][0].reverse
        {
            return Err(bad("overlay noncanonical Source6 outer loop"));
        }
        if (i == 0 && e.right.is_some()) || (i != 0 && e.right.is_none()) {
            return Err(bad("overlay canonical Source6 parent missing"));
        }
        let mut previous = 0;
        for r in f.rings.iter().skip(1) {
            s.tick(1)?;
            if r.len() != 1
                || !r[0].reverse
                || r[0].edge == 0
                || r[0].edge >= n
                || r[0].edge <= previous
                || seen[r[0].edge]
                || d.edges[r[0].edge].right != Some(i)
            {
                return Err(bad("overlay canonical direct child rings"));
            }
            previous = r[0].edge;
            seen[r[0].edge] = true;
        }
    }
    let mut visits = 0usize;
    for i in 1..n {
        s.tick(1)?;
        let p = d.edges[i].right.unwrap();
        if p >= n || p == i || !seen[i] || color(&d.faces[i])? == color(&d.faces[p])? {
            return Err(bad("overlay Source6 material partition parent"));
        }
        let mut at = i;
        let mut depth = 0;
        while at != 0 {
            s.tick(1)?;
            visits += 1;
            depth += 1;
            if visits > 2000000 || depth > n {
                return Err(bad("overlay canonical forest bound/cycle"));
            }
            at = d.edges[at]
                .right
                .ok_or(bad("overlay forest not rooted at frame"))?;
            if at >= n {
                return Err(bad("overlay forest parent out of range"));
            }
        }
    }
    Ok(())
}
fn fitted_partition<W: Work>(d: &Document, s: &mut io::Scope<W>) -> R<()> {
    use std::cell::RefCell;
    let first = RefCell::new(None);
    let shared = RefCell::new(&mut *s);
    let proof = crate::topology::validate_with_curve_proof_metered(d, &|n| match shared
        .borrow_mut()
        .tick(n as u64)
    {
        Ok(()) => Ok(()),
        Err(e) => {
            if first.borrow().is_none() {
                *first.borrow_mut() = Some(e);
            }
            Err(crate::topology::TopologyFailure {
                message: "overlay original Scope refused".into(),
                edges: None,
                layer: crate::topology::TopologyLayer::Budget,
                segments: None,
            })
        }
    });
    if let Some(e) = first.into_inner() {
        return Err(e);
    }
    proof.map_err(|e| {
        io::Fatal::Json(format!(
            "overlay fitted containment forest not proven: {}",
            e.message
        ))
    })?;
    Ok(())
}
fn doc_hash<W: Work>(d: &Document, s: &mut io::Scope<W>) -> R<[u8; 32]> {
    struct Sink<'a, 'b, W: Work> {
        s: &'a mut io::Scope<'b, W>,
        h: Sha256,
        first: Option<io::Fatal>,
    }
    impl<W: Work> std::io::Write for Sink<'_, '_, W> {
        fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
            if let Err(e) = self.s.tick(b.len() as u64 + 1) {
                if self.first.is_none() {
                    self.first = Some(e);
                }
                return Err(std::io::Error::other("overlay Doc hash Scope refused"));
            }
            self.h.update(b);
            Ok(b.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut out = Sink {
        s,
        h: Sha256::new(),
        first: None,
    };
    let result = serde_json::to_writer(&mut out, d);
    if let Some(e) = out.first {
        return Err(e);
    }
    result.map_err(|e| io::Fatal::Json(e.to_string()))?;
    Ok(out.h.finalize().into())
}
fn retained<W: Work>(r: &Representation) -> R<u64> {
    let mut n = std::mem::size_of::<ScopedOverlay<W>>() as u64 + 64;
    let mut add = |v: usize| -> R<()> {
        n = n
            .checked_add(v as u64)
            .ok_or(io::Fatal::Resource("overlay retained overflow"))?;
        Ok(())
    };
    add(r.source6_geometry_sha256.capacity() + 64)?;
    add(r.svg.capacity() + 64)?;
    add(r.original_faces.capacity() * std::mem::size_of::<OriginalFace>() + 64)?;
    if r.omitted_background_face_ids.capacity() > 0 {
        add(r.omitted_background_face_ids.capacity() * std::mem::size_of::<usize>() + 64)?;
    }
    for f in &r.original_faces {
        add(f.fill.capacity() + 64)?;
        add(f.original_d.capacity() + 64)?;
    }
    Ok(n)
}
/// 调用者须已在原Scope持有Doc及encoded输入owner；满余量窗口只作显式逻辑预付，不冒充allocator峰值。
pub(crate) fn create<'a, 'b, W: Work>(
    d: &Document,
    encoded: &[u8],
    scope: &'a mut io::Scope<'b, W>,
) -> R<ScopedOverlay<'a, 'b, W>> {
    scope.tick(1)?;
    source6_only(d)?;
    if scope.retained_bytes() < encoded.len() as u64 {
        return Err(io::Fatal::Input("overlay original encoded owner required"));
    }
    let window = io::CAP
        .checked_sub(scope.retained_bytes())
        .ok_or(io::Fatal::Resource("overlay original CAP"))?;
    if window < 1024 * 1024 {
        return Err(io::Fatal::Resource(
            "overlay original remaining window too small",
        ));
    }
    let lease = scope.reserve_owner(io::OwnerKind::Codec, window)?;
    let made = (|| -> R<Representation> {
        let deadline = scope.absolute_deadline();
        let optional =
            crate::optional_budget::Scope::new(deadline.saturating_duration_since(Instant::now()));
        let valid = crate::document::validate(d);
        scope.tick(1)?;
        valid.map_err(io::Fatal::Json)?;
        let header = io::preflight_png_with_codec_owner(encoded, scope, &lease)?;
        if d.width != header.width || d.height != header.height {
            return Err(io::Fatal::Input("overlay PNG dimensions"));
        }
        let decode_need = header
            .scratch_recipe
            .checked_add((header.width * header.height) as u64 * (header.channels as u64 + 4) + 512)
            .ok_or(io::Fatal::Resource("overlay decoder recipe overflow"))?;
        if decode_need > window {
            return Err(io::Fatal::Resource(
                "overlay decoder exceeds original remaining window",
            ));
        }
        let encoded_sha256 = digest(encoded, scope)?;
        let source = format!("{:x}", Sha256::digest(encoded));
        if d.source_hash.as_deref() != Some(source.as_str()) {
            return Err(io::Fatal::Input("overlay original PNG hash"));
        }
        drop(source);
        let verified = crate::trace::verify_source(d, encoded);
        scope.tick(1)?;
        verified.map_err(io::Fatal::Json)?;
        canonical_forest(d, scope)?;
        fitted_partition(d, scope)?;
        let document_sha256 = doc_hash(d, scope)?;
        let source6_geometry_sha256 = d
            .flat_profile
            .as_ref()
            .unwrap()
            .ridge_guided_source
            .as_ref()
            .unwrap()
            .geometry_sha256
            .clone();
        let decoded = image::load_from_memory(encoded)
            .map_err(|e| io::Fatal::Json(e.to_string()))?
            .into_rgba8();
        scope.tick(1)?;
        if decoded.dimensions() != (d.width as u32, d.height as u32) {
            return Err(io::Fatal::Input("overlay actual decode dimensions"));
        }
        for c in decoded.as_raw().chunks(16384) {
            scope.tick(c.len() as u64 + 1)?;
            if c.chunks_exact(4).any(|p| p[3] != 255) {
                return Err(bad("overlay actual alpha must be255"));
            }
        }
        let rgba_sha256 = digest(decoded.as_raw(), scope)?;
        drop(decoded);
        exact_frame(d, scope)?;
        let bg = color(&d.faces[0])?;
        let mut foreground = None;
        for f in &d.faces {
            scope.tick(1)?;
            let c = color(f)?;
            if c != bg {
                if foreground.is_some_and(|v| v != c) {
                    return Err(bad("overlay exactly two materials"));
                }
                foreground = Some(c);
            }
        }
        if foreground.is_none() {
            return Err(bad("overlay missing second material"));
        }
        if serialization_bound(d, scope)? > window {
            return Err(io::Fatal::Resource(
                "overlay serialized paths exceed original remaining window",
            ));
        }
        let mut svg = format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" width="{}" height="{}" viewBox="0 0 {} {}">"#,
            d.width, d.height, d.width, d.height
        );
        write!(svg,r#"<path id="face-0" fill="{}" fill-opacity="1" fill-rule="evenodd" d="M0 0L{} 0L{} {}L0 {}L0 0Z"/>"#,d.faces[0].fill,d.width,d.width,d.height,d.height).unwrap();
        let mut original_faces = Vec::with_capacity(d.faces.len());
        let mut omitted_background_face_ids = Vec::new();
        for f in &d.faces {
            scope.tick(1)?;
            let p = crate::document::face_path(d, f).map_err(io::Fatal::Json)?;
            scope.tick(p.len() as u64 + 1)?;
            if p.len() > MAX_SVG {
                return Err(bad("overlay original path size"));
            }
            let hash = digest(p.as_bytes(), scope)?;
            let emitted = color(f)? != bg;
            if emitted {
                write!(svg,r#"<path id="face-{}" fill="{}" fill-opacity="{}" fill-rule="evenodd" d="{}"/>"#,f.id,f.fill,f.opacity,p).unwrap();
            } else if f.id != 0 {
                omitted_background_face_ids.push(f.id);
            }
            if svg.len() > MAX_SVG {
                return Err(bad("overlay SVG size"));
            }
            original_faces.push(OriginalFace {
                face: f.id,
                fill: f.fill.clone(),
                opacity: f.opacity,
                original_d: p,
                original_d_sha256: hash,
                foreground_emitted_unchanged: emitted,
            });
        }
        svg.push_str("</svg>");
        scope.tick(svg.len() as u64 + 1)?;
        crate::optional_budget::check().map_err(io::Fatal::Json)?;
        drop(optional);
        Ok(Representation {
            document_sha256,
            source6_geometry_sha256,
            partition_contract: "full-original-PNG-Source6-replay+canonical-alternating-closed-forest+native-source-fitted-Bezier-and-containment-proofs-v2-unapproved",
            recipe: "Source6-only-verified-partition-frame-background-original-foreground-paths-v2-unapproved",
            svg,
            original_faces,
            omitted_background_face_ids,
            encoded_sha256,
            rgba_sha256,
            background_face: 0,
            background_editable_domain_expanded_to_full_frame: true,
            source_approved: false,
            quality_accepted: false,
            product_approved: false,
            allocator_peak_proven: false,
            worst_cpu_proven: false,
            mid_native_poll_supported: false,
        })
    })();
    let value = match made {
        Ok(v) => v,
        Err(first) => {
            let _ = scope.release_owner(lease);
            return Err(first);
        }
    };
    let actual = retained::<W>(&value)?;
    if actual > window {
        return Err(io::Fatal::Resource(
            "overlay observed owned capacities exceed window",
        ));
    }
    let keep = if actual == window {
        lease
    } else {
        let (keep, free) = lease.split(actual)?;
        scope.release_owner(free)?;
        keep
    };
    scope.tick(1)?;
    Ok(ScopedOverlay {
        scope,
        value,
        lease: keep,
    })
}
#[cfg(test)]
#[path = "source6_minimal_qa.rs"]
mod qa;
#[cfg(test)]
pub fn research_qa() {
    qa::run()
}
