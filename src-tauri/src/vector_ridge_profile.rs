use serde::{Deserialize, Serialize};
pub(crate) const RECIPE: &str = "native-two-material-ridge-guided-ms-v2";
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Protection {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
impl Protection {
    fn valid(&self, w: usize, h: usize) -> bool {
        [self.x, self.y, self.width, self.height]
            .iter()
            .all(|v| v.is_finite())
            && self.x >= 0.
            && self.y >= 0.
            && self.width > 0.
            && self.height > 0.
            && self.x + self.width <= w as f64
            && self.y + self.height <= h as f64
    }
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Saddle {
    pub cell: [usize; 2],
    pub baseline_high: bool,
    pub guided_high: bool,
    pub reason: String,
    pub ridge_edges: Vec<usize>,
    pub ridge_path: Vec<usize>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RidgeGuidedSource {
    pub version: u8,
    pub recipe: String,
    pub coordinate_version: u8,
    pub width: usize,
    pub height: usize,
    pub threshold: f64,
    pub material_rgb: [[f64; 3]; 2],
    pub background_ink: usize,
    pub foreground_ink: usize,
    pub bright_target_high: bool,
    pub source_sha256: String,
    pub scalar_f64_sha256: String,
    pub guide_graph_sha256: String,
    pub baseline_original_segments_sha256: String,
    pub geometry_sha256: String,
    pub pixel_class_sha256: String,
    pub candidate_count: usize,
    pub saddles: Vec<Saddle>,
    pub protected_regions: Vec<Protection>,
    pub ring_count: usize,
    pub boundary_segments: usize,
}
fn hash_ok(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
impl RidgeGuidedSource {
    pub(crate) fn finite(&self, w: usize, h: usize) -> bool {
        self.version == 2
            && self.recipe == RECIPE
            && self.coordinate_version == 1
            && self.width == w
            && self.height == h
            && w >= 5
            && h >= 5
            && w <= 16384
            && h <= 16384
            && w.saturating_mul(h) <= 8_000_000
            && self.threshold == 0.5
            && self.background_ink < 2
            && self.foreground_ink == 1 - self.background_ink
            && self
                .material_rgb
                .iter()
                .flatten()
                .all(|v| v.is_finite() && (0. ..=1.).contains(v))
            && self.candidate_count == self.saddles.len()
            && self.saddles.len() <= 4096
            && self.protected_regions.len() <= 256
            && self.ring_count < 20_000
            && (4..=250_000).contains(&self.boundary_segments)
            && [
                &self.source_sha256,
                &self.scalar_f64_sha256,
                &self.guide_graph_sha256,
                &self.baseline_original_segments_sha256,
                &self.geometry_sha256,
                &self.pixel_class_sha256,
            ]
            .into_iter()
            .all(|s| hash_ok(s))
            && self.protected_regions.iter().all(|p| p.valid(w, h))
            && self.saddles.iter().all(|s| {
                s.cell[0].checked_add(1).is_some_and(|x| x < w)
                    && s.cell[1].checked_add(1).is_some_and(|y| y < h)
                    && s.reason.len() <= 64
                    && s.ridge_edges.len() <= 400_000
                    && s.ridge_path.len() <= 400_000
            })
            && self
                .saddles
                .windows(2)
                .all(|s| (s[0].cell[1], s[0].cell[0]) < (s[1].cell[1], s[1].cell[0]))
    }
}
