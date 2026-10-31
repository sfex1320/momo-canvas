//! 连续性v3来源合同：只依赖serde/std，原生壳可复用同一声明。
//! 这是两材质局部条件模型证据，不是语义唯一性或完整视觉质量证明。
use serde::{Deserialize, Serialize};

pub const CONDITION: &str = "opaque-two-material-local-band-conditional-v1";
pub const CONDITION_V2: &str = "opaque-two-material-local-dyadic-band-conditional-v2";
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContinuityAuthority {
    pub version: u8,
    pub condition: String,
    pub source_sha256: String,
    pub width: usize,
    pub height: usize,
    pub palette: Vec<[f64; 3]>,
    pub face_to_ink: Vec<u16>,
    pub labels_sha256: String,
    pub sigma_noise: f64,
    pub tau: f64,
    pub protected_regions: Vec<[f64; 4]>,
    pub calibrations: Vec<Calibration>,
    pub patches: Vec<PatchEvidence>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub candidate_count: Option<usize>,
    pub old_face_to_new: Vec<u16>,
    pub new_face_to_ink: Vec<u16>,
    pub raw_graph_sha256: String,
    pub final_source_sha256: String,
    /// 每个最终edge精确对应assembled raw edge的闭区间；不以最近坐标猜测。
    pub source_spans: Vec<SourceSpan>,
    /// 经过接触拆边后的最终source索引，targets须逐值保留并加入R5硬点。
    pub anchors: Vec<SourceAnchor>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Calibration {
    pub ink: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub domain: Option<[usize; 4]>,
    /// 六个按loR/hiR/loG/hiG/loB/hiB顺序的原3x3极值见证。
    pub witnesses: Vec<CalibrationWitness>,
    pub sample_count: usize,
    pub scan_sha256: String,
    pub lo: [f64; 3],
    pub hi: [f64; 3],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CalibrationWitness {
    pub center: [usize; 2],
    pub rgba: [[u8; 4]; 9],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InitialEvidence {
    pub params: [f64; 4],
    pub lower: [f64; 4],
    pub upper: [f64; 4],
    pub centroid: [f64; 2],
    pub covariance: [[f64; 2]; 2],
    pub eigenvalues: [f64; 2],
    pub axis: [f64; 2],
    pub weights: Vec<f64>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SolverEvidence {
    pub params: [f64; 4],
    pub calls: usize,
    pub iterations: usize,
    pub cost: f64,
    pub converged: bool,
    pub budget_exhausted: bool,
    pub reason: String,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Hypothesis {
    pub foreground: u16,
    pub background: u16,
    pub initial: Option<InitialEvidence>,
    pub solver: Option<SolverEvidence>,
    pub supported: bool,
    pub certificate: String,
    pub reasons: Vec<String>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Connection {
    pub hypothesis: u8,
    /// 0=NWSE，1=NESW，与assembler明确臂顺序相同。
    pub diagonal: u8,
    pub targets: [[f64; 2]; 2],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatchEvidence {
    pub corner: [usize; 2],
    pub ink_pair: [u16; 2],
    pub rgba: [[u8; 4]; 25],
    pub classes: [u16; 25],
    pub train: [bool; 25],
    pub calibrations: [usize; 2],
    pub hypotheses: [Hypothesis; 2],
    pub selected: Option<Connection>,
    pub unknown: String,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceSpan {
    pub raw_edge: usize,
    pub start: usize,
    pub end: usize,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceAnchor {
    pub edge: usize,
    pub point_index: usize,
    pub patch: usize,
    pub branch: u8,
    /// Document坐标（raw target + .5）。
    pub target: [f64; 2],
}
fn hash(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn finite<const N: usize>(v: &[f64; N]) -> bool {
    v.iter().all(|x| x.is_finite())
}
fn rgb(v: &[f64; 3]) -> bool {
    finite(v) && v.iter().all(|x| (0. ..=1.).contains(x))
}
impl ContinuityAuthority {
    /// 先做数量/溢出/索引前检，随后才可clone、构建图或展开像素。
    pub fn finite(&self) -> bool {
        let v2 = self.version == 2;
        if !matches!(self.version, 1 | 2)
            || self.condition != if v2 { CONDITION_V2 } else { CONDITION }
            || self.width < 5
            || self.height < 5
            || self
                .width
                .checked_mul(self.height)
                .is_none_or(|n| n > 8_000_000)
            || self.width > 16384
            || self.height > 16384
            || !(2..=16).contains(&self.palette.len())
            || self.face_to_ink.len() > 20_000
            || self.calibrations.len() > if v2 { 1024 } else { 256 }
            || self.patches.len() > if v2 { 512 } else { 128 }
            || if v2 {
                self.candidate_count
                    .is_none_or(|n| n > 8_000_000 || self.patches.len() != n.min(512))
            } else {
                self.candidate_count.is_some()
            }
            || self.old_face_to_new.len() != self.face_to_ink.len()
            || self.new_face_to_ink.len() > 20_000
            || self.source_spans.len() > 40_000
            || self.anchors.len() > if v2 { 2048 } else { 512 }
            || self.protected_regions.len() > 256
            || ![
                &self.source_sha256,
                &self.labels_sha256,
                &self.raw_graph_sha256,
                &self.final_source_sha256,
            ]
            .into_iter()
            .all(|s| hash(s))
            || !self.sigma_noise.is_finite()
            || !(0. ..=1.).contains(&self.sigma_noise)
            || self.sigma_noise == 0.
            || !self.tau.is_finite()
            || self.tau != (3. * self.sigma_noise).max(0.025)
            || !self.palette.iter().all(rgb)
            || !self
                .face_to_ink
                .iter()
                .chain(&self.new_face_to_ink)
                .all(|i| usize::from(*i) < self.palette.len())
            || !self
                .old_face_to_new
                .iter()
                .all(|i| *i == u16::MAX || usize::from(*i) < self.new_face_to_ink.len())
        {
            return false;
        }
        if !self.protected_regions.iter().all(|r| {
            finite(r)
                && r[0] >= 0.
                && r[1] >= 0.
                && r[2] > 0.
                && r[3] > 0.
                && r[0] + r[2] <= self.width as f64
                && r[1] + r[3] <= self.height as f64
        }) {
            return false;
        }
        if !self.calibrations.iter().all(|c| {
            usize::from(c.ink) < self.palette.len()
                && match c.domain {
                    None => !v2,
                    Some(d) => {
                        v2 && d[2] > 0
                            && d[3] > 0
                            && d[0].checked_add(d[2]).is_some_and(|x| x <= self.width)
                            && d[1].checked_add(d[3]).is_some_and(|y| y <= self.height)
                    }
                }
                && c.witnesses.len() == 6
                && c.sample_count > 0
                && c.sample_count <= 8_000_000
                && hash(&c.scan_sha256)
                && c.witnesses.iter().all(|w| {
                    w.center[0] > 0
                        && w.center[1] > 0
                        && w.center[0].checked_add(1).is_some_and(|x| x < self.width)
                        && w.center[1].checked_add(1).is_some_and(|y| y < self.height)
                        && w.rgba.iter().all(|p| p[3] == 255)
                        && c.domain.is_none_or(|d| {
                            w.center[0] > d[0]
                                && w.center[1] > d[1]
                                && w.center[0].checked_add(1).is_some_and(|x| x < d[0] + d[2])
                                && w.center[1].checked_add(1).is_some_and(|y| y < d[1] + d[3])
                        })
                })
                && rgb(&c.lo)
                && rgb(&c.hi)
                && (0..3).all(|i| c.lo[i] <= c.hi[i])
        }) {
            return false;
        }
        for p in &self.patches {
            if p.corner[0] < 2
                || p.corner[1] < 2
                || p.corner[0].checked_add(2).is_none_or(|x| x >= self.width)
                || p.corner[1].checked_add(2).is_none_or(|y| y >= self.height)
                || p.ink_pair[0] == p.ink_pair[1]
                || p.ink_pair
                    .iter()
                    .any(|i| usize::from(*i) >= self.palette.len())
                || p.rgba.iter().any(|x| x[3] != 255)
                || p.classes.iter().any(|i| !p.ink_pair.contains(i))
                || if v2 && p.calibrations == [1024; 2] {
                    p.selected.is_some()
                        || p.unknown.is_empty()
                        || p.hypotheses.iter().any(|h| {
                            h.supported
                                || h.certificate != "none"
                                || h.initial.is_some()
                                || h.solver.is_some()
                                || h.reasons != ["NO_PURE_MATERIAL_DOMAIN"]
                        })
                } else {
                    p.calibrations.iter().any(|i| *i >= self.calibrations.len())
                }
                || p.unknown.len() > 256
            {
                return false;
            }
            for (i, h) in p.hypotheses.iter().enumerate() {
                if h.foreground != p.ink_pair[i]
                    || h.background != p.ink_pair[1 - i]
                    || h.reasons.len() > 16
                    || !matches!(
                        h.certificate.as_str(),
                        "converged-original-gates"
                            | "bounded-feasible-unproven-optimality"
                            | "none"
                    )
                    || h.supported != (h.certificate != "none")
                    || h.reasons.iter().any(|s| s.len() > 128)
                {
                    return false;
                }
                if let Some(a) = &h.initial {
                    if a.weights.len() > 25
                        || a.weights.iter().any(|v| !v.is_finite())
                        || !finite(&a.params)
                        || !finite(&a.lower)
                        || !finite(&a.upper)
                        || !finite(&a.centroid)
                        || !finite(&a.eigenvalues)
                        || !finite(&a.axis)
                        || !a.covariance.iter().all(finite)
                        || (0..4).any(|j| a.lower[j] >= a.upper[j])
                    {
                        return false;
                    }
                }
                if let Some(s) = &h.solver {
                    if !finite(&s.params)
                        || !s.cost.is_finite()
                        || s.cost < 0.
                        || s.calls > 320
                        || s.iterations > 64
                        || s.reason.len() > 128
                    {
                        return false;
                    }
                }
            }
            if let Some(c) = &p.selected {
                if c.hypothesis > 1
                    || c.diagonal > 1
                    || c.targets.iter().any(|t| !finite(t))
                    || !p.hypotheses[usize::from(c.hypothesis)].supported
                    || c.targets.iter().any(|t| {
                        (t[0] - (p.corner[0] as f64 - 0.5)).hypot(t[1] - (p.corner[1] as f64 - 0.5))
                            > 1.
                    })
                {
                    return false;
                }
            }
        }
        self.source_spans
            .iter()
            .all(|s| s.raw_edge < 40_000 && s.start <= s.end && s.end < 100_000)
            && self.anchors.iter().all(|a| {
                a.edge < self.source_spans.len()
                    && a.point_index < 100_000
                    && a.patch < self.patches.len()
                    && a.branch < 2
                    && finite(&a.target)
                    && self.patches[a.patch].selected.is_some()
            })
    }
}
