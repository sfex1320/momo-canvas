//! worker局部尖角测量协议的原生边界镜像；只作严格数值等值/预算核验，原图重算由worker执行。
use serde::Deserialize;
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Point {
    x: f64,
    y: f64,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Arm {
    slope: f64,
    intercept: f64,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Round {
    radius: f64,
    rmse: f64,
    tip_shift: f64,
    sampling_max: f64,
    score_difference: f64,
    score_uncertainty: f64,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Evidence {
    component: usize,
    axis: u8,
    direction: i8,
    tip: Point,
    second_tip: Point,
    arms: [Arm; 2],
    training_columns: [[usize; 2]; 2],
    heldout_bounds: [usize; 4],
    heldout_pixels: usize,
    heldout_sha256: String,
    window_delta: f64,
    angle_degrees: f64,
    width_residual: f64,
    center_residual: f64,
    empirical_uncertainty: f64,
    sharp_rmse: f64,
    sampling_max: f64,
    rounded: Vec<Round>,
    authority: String,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Refusal {
    component: usize,
    axis: u8,
    direction: i8,
    reason: String,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Report {
    version: String,
    source_sha256: String,
    width: usize,
    height: usize,
    inks: [[u8; 3]; 2],
    work: usize,
    candidates: Vec<Evidence>,
    refused: Vec<Refusal>,
    status: String,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Edge {
    edge: usize,
    original_points: Vec<Point>,
    rotation: usize,
    start: usize,
    end: usize,
    report: usize,
    candidate: usize,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Authority {
    version: u8,
    protected_regions: Vec<Rect>,
    reports: Vec<Report>,
    #[serde(default)]
    local_reports: Vec<LocalCoverageReport>,
    edges: Vec<Edge>,
}
fn point(p: &Point) -> bool {
    p.x.is_finite() && p.y.is_finite()
}
impl Authority {
    pub(super) fn finite(&self) -> bool {
        (match self.version {
            1 => {
                self.local_reports.is_empty() && !self.reports.is_empty() && self.reports.len() <= 4
            }
            2 => {
                self.reports.is_empty()
                    && !self.local_reports.is_empty()
                    && self.local_reports.len() <= 4
                    && self.local_reports.iter().all(LocalCoverageReport::finite)
            }
            _ => false,
        }) && self.protected_regions.len() <= 256
            && !self.edges.is_empty()
            && self.edges.len() <= 64
            && self
                .protected_regions
                .iter()
                .all(|r| [r.x, r.y, r.width, r.height].iter().all(|v| v.is_finite()))
            && self
                .edges
                .iter()
                .map(|e| e.original_points.len())
                .sum::<usize>()
                <= 1_000_000
            && self
                .edges
                .iter()
                .all(|e| e.original_points.iter().all(point))
            && self.reports.iter().all(|r| {
                r.version == "coverage-corner-proposal-v1.2"
                    && r.source_sha256.len() == 64
                    && r.work <= 16_000_000
                    && r.candidates.len() <= 64
                    && r.refused.len() <= 16384
                    && r.status.len() <= 64
                    && r.refused.iter().all(|f| f.reason.len() <= 128)
                    && r.candidates.iter().all(|c| {
                        point(&c.tip)
                            && point(&c.second_tip)
                            && [
                                c.window_delta,
                                c.angle_degrees,
                                c.width_residual,
                                c.center_residual,
                                c.empirical_uncertainty,
                                c.sharp_rmse,
                                c.sampling_max,
                            ]
                            .iter()
                            .all(|v| v.is_finite())
                            && c.arms
                                .iter()
                                .all(|a| a.slope.is_finite() && a.intercept.is_finite())
                            && c.heldout_sha256.len() == 64
                            && c.authority.len() <= 64
                            && c.rounded.len() == 9
                            && c.rounded.iter().all(|v| {
                                [
                                    v.radius,
                                    v.rmse,
                                    v.tip_shift,
                                    v.sampling_max,
                                    v.score_difference,
                                    v.score_uncertainty,
                                ]
                                .iter()
                                .all(|v| v.is_finite())
                            })
                    })
            })
    }
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GeometryWindow {
    pub edge: usize,
    pub point_index: usize,
    pub axis: u8,
    pub direction: i8,
    pub rect: [usize; 4],
    pub angles: [f64; 3],
    pub material_pair: [u16; 2],
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Calibration {
    pub material: u16,
    pub count: usize,
    pub mask_sha256: String,
    pub rgb_sha256: String,
    pub median: [u8; 3],
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LocalCoverageReport {
    pub version: u8,
    pub full_source_sha256: String,
    pub width: usize,
    pub height: usize,
    pub raw_graph_sha256: String,
    pub material_sha256: String,
    pub window: GeometryWindow,
    pub calibration: [Calibration; 2],
    pub crop_rgba_sha256: String,
    report: Report,
}

fn hash64(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
impl LocalCoverageReport {
    /// 仅数据资源/形状门；不证明像素、材料或raw图真实性。
    pub fn finite(&self) -> bool {
        let q = &self.window;
        let dims = if q.axis == 0 { [48, 160] } else { [160, 48] };
        if self.version != 1
            || !(5..=16384).contains(&self.width)
            || !(5..=16384).contains(&self.height)
            || self
                .width
                .checked_mul(self.height)
                .is_none_or(|n| n > 64_000_000)
            || ![
                &self.full_source_sha256,
                &self.raw_graph_sha256,
                &self.material_sha256,
                &self.crop_rgba_sha256,
            ]
            .iter()
            .all(|s| hash64(s))
            || q.edge >= 40_000
            || q.point_index >= 100_000
            || q.axis > 1
            || ![-1, 1].contains(&q.direction)
            || q.rect[2..] != dims
            || q.rect[0]
                .checked_add(q.rect[2])
                .is_none_or(|n| n > self.width)
            || q.rect[1]
                .checked_add(q.rect[3])
                .is_none_or(|n| n > self.height)
            || q.material_pair[0] >= 16
            || q.material_pair[1] >= 16
            || q.material_pair[0] == q.material_pair[1]
            || q.angles
                .iter()
                .any(|a| !a.is_finite() || !(5. ..=70.).contains(a))
            || q.angles.iter().copied().fold(f64::NEG_INFINITY, f64::max)
                - q.angles.iter().copied().fold(f64::INFINITY, f64::min)
                > 20.
        {
            return false;
        }
        for (i, c) in self.calibration.iter().enumerate() {
            if c.material != q.material_pair[i]
                || !(6..=1280).contains(&c.count)
                || !hash64(&c.mask_sha256)
                || !hash64(&c.rgb_sha256)
            {
                return false;
            }
        }
        let inks = self.calibration.each_ref().map(|c| c.median);
        let contrast = (0..3)
            .map(|i| (f64::from(inks[0][i]) - f64::from(inks[1][i])).powi(2))
            .sum::<f64>();
        let r = &self.report;
        if contrast < 64f64.powi(2)
            || r.version != "coverage-corner-proposal-v1.2"
            || r.status != "EVIDENCE_ONLY_NOT_SOURCE_AUTHORITY"
            || r.width != q.rect[2]
            || r.height != q.rect[3]
            || r.inks != inks
            || !hash64(&r.source_sha256)
            || r.work > 16_000_000
            || r.candidates.len() > 64
            || r.refused.len() > 16_384
        {
            return false;
        }
        for c in &r.candidates {
            let vals = [
                c.tip.x,
                c.tip.y,
                c.second_tip.x,
                c.second_tip.y,
                c.window_delta,
                c.angle_degrees,
                c.width_residual,
                c.center_residual,
                c.empirical_uncertainty,
                c.sharp_rmse,
                c.sampling_max,
                c.arms[0].slope,
                c.arms[0].intercept,
                c.arms[1].slope,
                c.arms[1].intercept,
            ];
            if vals.iter().any(|v| !v.is_finite())
                || c.axis > 1
                || ![-1, 1].contains(&c.direction)
                || c.component == 0
                || c.component > 4096
                || !hash64(&c.heldout_sha256)
                || c.authority.len() > 64
                || c.rounded.len() != 9
                || [&c.tip, &c.second_tip]
                    .iter()
                    .any(|p| p.x < 0. || p.y < 0. || p.x > r.width as f64 || p.y > r.height as f64)
                || c.heldout_bounds[2].checked_mul(c.heldout_bounds[3]) != Some(c.heldout_pixels)
                || c.heldout_pixels == 0
                || c.heldout_bounds[0]
                    .checked_add(c.heldout_bounds[2])
                    .is_none_or(|n| n > r.width)
                || c.heldout_bounds[1]
                    .checked_add(c.heldout_bounds[3])
                    .is_none_or(|n| n > r.height)
            {
                return false;
            }
            let ow = if c.axis == 0 { r.width } else { r.height };
            if c.training_columns[0][1].checked_sub(c.training_columns[0][0]) != Some(12)
                || c.training_columns[1][0] != c.training_columns[0][1]
                || c.training_columns[1][1].checked_sub(c.training_columns[1][0]) != Some(12)
                || c.training_columns[1][1] > ow
            {
                return false;
            }
            for a in &c.rounded {
                if [
                    a.radius,
                    a.rmse,
                    a.tip_shift,
                    a.sampling_max,
                    a.score_difference,
                    a.score_uncertainty,
                ]
                .iter()
                .any(|v| !v.is_finite())
                {
                    return false;
                }
            }
        }
        r.refused.iter().all(|r| {
            r.reason.len() <= 128
                && r.axis <= 1
                && [-1, 1].contains(&r.direction)
                && r.component <= 4096
        })
    }
}
