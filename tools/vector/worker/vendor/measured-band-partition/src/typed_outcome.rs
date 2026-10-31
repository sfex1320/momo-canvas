//! 研究用：只在原有明确几何拒绝点返回可识别拒绝；未知错误绝不降级。
use super::*;
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GeometryRefusalKind {
    UncertainOrTouching,
    UncertainOrZeroArea,
    SelfIntersection,
    Frame,
    Intersection,
    Containment,
    OutsideDomain,
    Protected,
    Topology,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeometryRefusal {
    pub kind: GeometryRefusalKind,
    pub message: String,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FatalKind {
    Unclassified,
    Parent,
    BudgetDeadlineCancel,
    Overflow,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fatal {
    pub kind: FatalKind,
    pub message: String,
}
impl std::fmt::Display for Fatal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for Fatal {}
#[derive(Debug)]
pub enum MeasuredOutcome {
    Proposed(Proposal),
    GeometryRefused(GeometryRefusal),
}
pub const RECIPE: &str = "measured-replacement32-separated-typed-outcome-v1-research";
#[derive(Debug)]
pub(crate) enum Failure {
    Geometry(GeometryRefusal),
    Fatal(Fatal),
}
impl Failure {
    pub(crate) fn fatal(kind: FatalKind, message: impl Into<String>) -> Self {
        Self::Fatal(Fatal {
            kind,
            message: message.into(),
        })
    }
    pub(crate) fn geometry(kind: GeometryRefusalKind, message: impl Into<String>) -> Self {
        Self::Geometry(GeometryRefusal {
            kind,
            message: message.into(),
        })
    }
}
impl From<String> for Failure {
    fn from(message: String) -> Self {
        Self::fatal(FatalKind::Unclassified, message)
    }
}
impl From<&str> for Failure {
    fn from(message: &str) -> Self {
        Self::fatal(FatalKind::Unclassified, message)
    }
}
impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Geometry(x) => &x.message,
            Self::Fatal(x) => &x.message,
        })
    }
}

// 完整父图/输入结构预检在任何几何拒绝前完成。旧API不调用，旧计费不变。
fn complete_preflight(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> R<()> {
    w.tick_typed(1)?;
    need(
        !whites.is_empty()
            && whites.len() <= 32
            && (3..=512).contains(&band.len())
            && protected.len() <= 256,
        "scope count header",
    )?;
    let (width, height) = preflight(&parent.value, w)?;
    let es = arr(&parent.value["edges"], "edges")?;
    let fs = arr(&parent.value["faces"], "faces")?;
    full_structure(es, fs, width, height, w)?;
    need(gold < fs.len(), "Gold face ID")?;
    let selected: BTreeSet<_> = whites.iter().copied().collect();
    need(
        selected.len() == whites.len()
            && !selected.contains(&gold)
            && selected.iter().all(|&i| i < fs.len()),
        "White face IDs",
    )?;
    for p in band {
        w.tick_typed(1)?;
        need(
            p.iter().all(|v| v.is_finite())
                && p[0] >= 0.
                && p[1] >= 0.
                && p[0] <= width as f64
                && p[1] <= height as f64,
            "band domain",
        )?;
    }
    for i in 0..band.len() {
        w.tick_typed(1)?;
        need(
            !eq(band[i], band[(i + 1) % band.len()]),
            "zero source segment",
        )?;
    }
    for r in protected {
        w.tick_typed(1)?;
        need(
            [r.x, r.y, r.width, r.height].iter().all(|v| v.is_finite())
                && r.x >= 0.
                && r.y >= 0.
                && r.width > 0.
                && r.height > 0.
                && r.x + r.width <= width as f64
                && r.y + r.height <= height as f64,
            "protection bounds",
        )?;
    }
    let gold_rings = arr(&fs[gold]["rings"], "Gold rings")?;
    let mut holes = BTreeSet::new();
    let mut count = band.len();
    let first = whites[0];
    need(f(&fs[gold]["opacity"])? == 1., "local Gold must be opaque")?;
    for &id in whites {
        w.tick_typed(1)?;
        need(f(&fs[id]["opacity"])? == 1., "local White must be opaque")?;
        need(
            fs[id]["fill"] == fs[first]["fill"]
                && f(&fs[id]["opacity"])?.to_bits() == f(&fs[first]["opacity"])?.to_bits()
                && fs[id]["fill"] != fs[gold]["fill"],
            "target material mismatch",
        )?;
        let rings = arr(&fs[id]["rings"], "White rings")?;
        need(rings.len() == 1, "White is not complete hole-free island")?;
        let refs = arr(&rings[0], "White ring")?;
        for r in refs {
            w.tick_typed(1)?;
            let e = &es[ui(&r["edge"])?];
            count = count
                .checked_add(arr(&e["sourcePoints"], "source")?.len() - 1)
                .ok_or("local count overflow")?;
            need(
                count <= 512,
                "actual local source+band edges exceed512 before ring allocation",
            )?;
            need(
                (idopt(&e["left"])? == Some(id) && idopt(&e["right"])? == Some(gold))
                    || (idopt(&e["right"])? == Some(id) && idopt(&e["left"])? == Some(gold)),
                "island nonunique Gold parent/frame/third material",
            )?;
        }
        let local = ring_points(es, refs, w)?;
        for i in 0..local.len() {
            w.tick_typed(1)?;
            need(
                !eq(local[i], local[(i + 1) % local.len()]),
                "zero source segment",
            )?;
        }
        let mut found = Vec::new();
        for (i, r) in gold_rings.iter().enumerate() {
            if same_ref_ring(refs, arr(r, "Gold references")?, w)? {
                found.push(i);
            }
        }
        need(
            found.len() == 1 && holes.insert(found[0]),
            "Gold island hole not exact reverse",
        )?;
    }
    Ok(())
}
/// 只执行完整输入预检；无几何候选、无部分结果。供整组ownership前统一调用。
/// 仍共用调用者父账/取消/绝对期限，最后tick失败保持Fatal。
pub fn preflight_measured_replacement32_separated(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> Result<(), Fatal> {
    let out = (|| {
        complete_preflight(parent, gold, whites, band, protected, w)?;
        w.tick_typed(1)
    })();
    out.map_err(|e| match e {
        Failure::Fatal(f) => f,
        // 预检当前不产生几何拒绝；未来未知分支仍保守Fatal，绝不降级。
        Failure::Geometry(g) => Fatal {
            kind: FatalKind::Unclassified,
            message: g.message,
        },
    })
}
/// 原子研究候选：明确几何拒绝只拒绝本组；任何未知/资源/输入错误均Fatal。
pub fn propose_measured_replacement32_separated_typed(
    parent: &FrozenParentDoc,
    gold: usize,
    whites: &[usize],
    band: &[P],
    protected: &[Rect],
    w: &mut Work<'_>,
) -> Result<MeasuredOutcome, Fatal> {
    let result = (|| {
        complete_preflight(parent, gold, whites, band, protected, w)?;
        let previous = w.separated_predicate;
        w.separated_predicate = true;
        let result = propose_inner(
            parent,
            gold,
            whites,
            band,
            protected,
            w,
            LocalMode::MeasuredReplacement32Separated,
        );
        w.separated_predicate = previous;
        result
    })();
    match result {
        Ok(p) => Ok(MeasuredOutcome::Proposed(p)),
        Err(Failure::Geometry(g)) => {
            w.tick_typed(1).map_err(|e| match e {
                Failure::Fatal(f) => f,
                Failure::Geometry(g) => Fatal {
                    kind: FatalKind::Unclassified,
                    message: g.message,
                },
            })?;
            Ok(MeasuredOutcome::GeometryRefused(g))
        }
        Err(Failure::Fatal(f)) => Err(f),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn typed_deadline_is_fatal() {
        let mut w = Work::default();
        w.end = Instant::now() - Duration::from_secs(1);
        let p = FrozenParentDoc {
            value: json!({}),
            sha: String::new(),
        };
        assert_eq!(
            propose_measured_replacement32_separated_typed(
                &p,
                0,
                &[1],
                &[[0., 0.], [1., 0.], [0., 1.]],
                &[],
                &mut w
            )
            .unwrap_err()
            .kind,
            FatalKind::BudgetDeadlineCancel
        );
    }
    #[test]
    fn unknown_strings_are_never_geometry() {
        for s in [
            "band protected",
            "uncertain or touching local geometry",
            "new internal invariant",
        ] {
            assert!(matches!(Failure::from(s), Failure::Fatal(_)));
        }
    }
}
