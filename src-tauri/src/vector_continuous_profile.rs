// 连续材质来源5协议镜像；这里只核静态值，真实PNG来源由worker独立重放。
use serde::{Deserialize, Serialize};
const RECIPE: &str = "native-two-material-center-ms-v1";
const MAX_SEGMENTS: usize = 250_000;
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContinuousSource {
    pub version: u8,
    pub recipe: String,
    pub threshold: f64,
    pub width: usize,
    pub height: usize,
    pub background_ink: usize,
    pub foreground_ink: usize,
    pub material_rgb: [[f64; 3]; 2],
    pub source_sha256: String,
    pub geometry_sha256: String,
    pub pixel_class_sha256: String,
    pub ring_count: usize,
    pub boundary_segments: usize,
}
impl ContinuousSource {
    pub(crate) fn finite(&self, width: usize, height: usize) -> bool {
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        };
        self.version == 1
            && self.recipe == RECIPE
            && self.threshold == 0.5
            && self.width == width
            && self.height == height
            && width >= 5
            && height >= 5
            && width <= 16384
            && height <= 16384
            && width.saturating_mul(height) <= 8_000_000
            && self.background_ink < 2
            && self.foreground_ink < 2
            && self.background_ink != self.foreground_ink
            && self
                .material_rgb
                .iter()
                .flatten()
                .all(|v| v.is_finite() && (0. ..=1.).contains(v))
            && [
                self.source_sha256.as_str(),
                self.geometry_sha256.as_str(),
                self.pixel_class_sha256.as_str(),
            ]
            .into_iter()
            .all(hash)
            && self.ring_count < 20_000
            && (4..=MAX_SEGMENTS).contains(&self.boundary_segments)
    }
}
