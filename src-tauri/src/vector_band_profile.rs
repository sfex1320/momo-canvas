//! 来源7只读协议镜像；不替代worker PNG重放、拟合或拓扑验证。
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
pub(crate) const WORKER_VERSION:&str="momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build20-band-guided-source-v3-whole-lossless-wire";
pub(crate) const RECIPE: &str = "native-bright-island-band-source-v3-whole-lossless-wire";
// 只接受经过实际构建验证的新表示声明；不授予来源或质量批准。
pub(crate) const VERIFIED_WORKER_VERSION: &str = "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build22-source6-minimal-verified-cli-pending-review";
pub(crate) const GLOBAL_VERIFIED_WORKER_VERSION: &str = "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build23-source4-global-verified-source6-cli-pending-review";
pub(crate) const PROTECTED_REFIT_VERIFIED_WORKER_VERSION: &str = "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build24-source4-global-protected-refit-verified-source6-cli-pending-review";
pub(crate) const INITIAL_PROTECTION_VERIFIED_WORKER_VERSION: &str = "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review";
pub(crate) fn validate_verified_source6_representation(
    capabilities: &serde_json::Map<String, serde_json::Value>,
) -> Result<(), String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Representation {
        enabled: bool,
        recipe: String,
        post_trace_budget_takeover: bool,
        source8_approved: bool,
        quality_status: String,
    }
    let value = capabilities
        .get("verifiedSource6Representation")
        .ok_or("worker缺少已核验的来源6表示能力")?;
    let representation: Representation = serde_json::from_value(value.clone())
        .map_err(|_| "worker来源6表示能力结构不合法")?;
    if !representation.enabled
        || representation.recipe != "strict-source6-two-material-overlay-v2"
        || !representation.post_trace_budget_takeover
        || representation.source8_approved
        || representation.quality_status != "NEEDS_REVIEW"
    {
        return Err("worker来源6表示能力值不一致".into());
    }
    Ok(())
}
const GENERATOR: &str = "native-bright-island-band-generator-whole-v1-core32";
const GENERATOR_LIB: &str = "955352af8cf0717803aa8fd3e288552008afb6ca5b853b8edcc70e8d03b65051";
const HARD_MAX: u64 = 8_192_000_000;
pub(crate) fn request_eligible(
    operation: &str,
    colors: Option<usize>,
    palette_empty: bool,
) -> bool {
    operation == "trace" && colors.is_some_and(|n| (3..=16).contains(&n)) && palette_empty
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Protection {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Options {
    pub tolerance: f64,
    pub protect_details: bool,
    pub protected_regions: Vec<Protection>,
}
/// 位集字仅以规范16位小写hex跨JS；u64数值不进入JSON Number。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BandWord(u64);
impl BandWord {
    pub(crate) fn from_u64(value: u64) -> Self {
        Self(value)
    }
    pub(crate) fn value(self) -> u64 {
        self.0
    }
}
impl Serialize for BandWord {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&format!("{:016x}", self.0))
    }
}
impl<'de> Deserialize<'de> for BandWord {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Visitor;
        impl<'de> serde::de::Visitor<'de> for Visitor {
            type Value = BandWord;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("exactly 16 lowercase hexadecimal characters")
            }
            fn visit_str<E: serde::de::Error>(self, s: &str) -> Result<BandWord, E> {
                if s.len() != 16
                    || !s
                        .bytes()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                {
                    return Err(E::custom("noncanonical sourceBitset word"));
                }
                u64::from_str_radix(s, 16).map(BandWord).map_err(E::custom)
            }
        }
        d.deserialize_str(Visitor)
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum BandRole {
    Foreground,
    Background,
    Patch,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandOverlaySource {
    pub role: BandRole,
    pub ring: usize,
    pub edge: usize,
    pub a: [i64; 2],
    pub b: [i64; 2],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandSegment {
    pub a: [i64; 2],
    pub b: [i64; 2],
    pub source_bitset: [BandWord; 8],
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandLineage {
    pub new_edge: usize,
    pub old_white_faces: Vec<usize>,
    pub overlay_sources: Vec<BandOverlaySource>,
    pub new_segments: Vec<BandSegment>,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandQuantization {
    pub recipe: String,
    pub max_input_shift: f64,
    pub output_intersection_error_bound: (),
    pub unaffected_geometry_quantized: bool,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandPatch {
    pub parent_bytes_sha256: String,
    pub retired_edges: Vec<usize>,
    pub retired_faces: Vec<usize>,
    pub lineage: BandLineage,
    pub quantization: BandQuantization,
    pub band_svg: Vec<[f64; 2]>,
    pub chain_raw_ids: Vec<usize>,
    pub old_face_to_new: Vec<usize>,
    pub old_edge_to_new: Vec<Option<usize>>,
}
impl BandPatch {
    pub(crate) fn finite(&self, width: usize, height: usize) -> Result<(), String> {
        if self.parent_bytes_sha256.len() != 64
            || !self
                .parent_bytes_sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            || self.old_face_to_new.len() > 20_000
            || self.old_edge_to_new.len() > 40_000
            || self.retired_edges.len() > 512
            || self.retired_faces.len() > 512
            || self.lineage.old_white_faces.len() > 512
            || self.lineage.overlay_sources.len() > 512
            || self.lineage.new_segments.len() > 250_000
            || !(3..=512).contains(&self.band_svg.len())
            || self.chain_raw_ids.len() > 512
        {
            return Err("来源7补片头预算".into());
        }
        if self.quantization.recipe != "local-Q2^20-nearest-only-retired-islands-and-band-v1"
            || !self.quantization.max_input_shift.is_finite()
            || self.quantization.max_input_shift.is_sign_negative()
            || self.quantization.unaffected_geometry_quantized
        {
            return Err("来源7补片量化合同".into());
        }
        for p in &self.band_svg {
            if !p
                .iter()
                .all(|x| x.is_finite() && !(*x == 0. && x.is_sign_negative()))
                || p[0] < 0.
                || p[1] < 0.
                || p[0] > width as f64
                || p[1] > height as f64
            {
                return Err("来源7补片band坐标".into());
            }
        }
        if self.lineage.new_edge > self.old_edge_to_new.len()
            || self
                .retired_edges
                .iter()
                .any(|&x| x >= self.old_edge_to_new.len())
            || self
                .retired_faces
                .iter()
                .chain(&self.lineage.old_white_faces)
                .any(|&x| x >= self.old_face_to_new.len())
            || self
                .old_face_to_new
                .iter()
                .any(|&x| x > self.old_face_to_new.len())
            || self
                .old_edge_to_new
                .iter()
                .flatten()
                .any(|&x| x > self.old_edge_to_new.len())
            || self.chain_raw_ids.iter().any(|&x| x >= 100_000)
        {
            return Err("来源7补片索引".into());
        }
        for s in &self.lineage.overlay_sources {
            if s.a
                .iter()
                .chain(&s.b)
                .any(|x| !(-(1_i64 << 40)..=(1_i64 << 40)).contains(x))
                || s.ring > 512
                || s.edge > 512
            {
                return Err("来源7来源Q坐标/索引".into());
            }
        }
        for s in &self.lineage.new_segments {
            if s.a
                .iter()
                .chain(&s.b)
                .any(|x| !(-(1_i64 << 40)..=(1_i64 << 40)).contains(x))
            {
                return Err("来源7交点Q坐标".into());
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BandWholeCounts {
    pub pixels: u64,
    pub rgba_bytes: u64,
    pub parent_bytes: u64,
    pub edges: u64,
    pub faces: u64,
    pub source_and_fit_points: u64,
    pub targets: u64,
    pub groups: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BandWholePlan {
    pub version: u32,
    pub resource_recipe: String,
    pub generator_version: String,
    pub native_version: String,
    pub rgba_sha256: String,
    pub parent_bytes_sha256: String,
    pub declared_parent_source_hash: String,
    pub style_sha256: String,
    pub options_sha256: String,
    pub width: usize,
    pub height: usize,
    pub counts: BandWholeCounts,
    pub targets: Vec<[usize; 2]>,
    pub groups: Vec<Vec<[usize; 2]>>,
    pub capacity: u64,
    pub hard_max: u64,
    pub preparation_work_before_plan: u64,
    pub max_seconds: u64,
    pub native_local_work: u64,
    pub native_local_seconds: u64,
    pub max_native_records: u64,
    pub max_nested_units: u64,
    pub max_observation_bytes: u64,
    pub global_raw_cap: usize,
    pub global_guide_cap: usize,
    pub global_width_sample_cap: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BandWholeObservations {
    pub raw_records: u64,
    pub nested_units: u64,
    pub estimated_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandSource {
    pub version: u8,
    pub recipe: String,
    pub parent_recipe: String,
    pub generator_version: String,
    /// 仅锁lib.rs；整包由最终worker及manifest绑定。
    pub generator_lib_sha256: String,
    pub whole_plan: BandWholePlan,
    pub whole_plan_sha256: String,
    pub generator_work_used: u64,
    pub parent_work_before_whole: u64,
    pub parent_work_used: u64,
    pub observations: BandWholeObservations,
    pub source_sha256: String,
    pub parent_source_sha256: String,
    pub parent_bytes_sha256: String,
    pub generator_sha256: String,
    pub geometry_sha256: String,
    pub options: Options,
    pub colors: usize,
    pub proposal_count: usize,
    pub unknown_count: usize,
    pub patches: Vec<BandPatch>,
    pub old_face_to_new: Vec<usize>,
    pub old_edge_to_new: Vec<Option<usize>>,
}

fn hash_ok(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn canonical_number(v: f64) -> bool {
    v.is_finite() && !(v == 0. && v.is_sign_negative())
}
fn capacity(c: &BandWholeCounts) -> Option<u64> {
    if c.pixels == 0
        || c.pixels > 8_000_000
        || c.rgba_bytes != c.pixels.checked_mul(4)?
        || c.parent_bytes > 64_000_000
        || c.edges > 40_000
        || c.faces > 20_000
        || c.source_and_fit_points > 2_000_000
        || c.targets > 4096
        || c.groups != (c.targets + 31) / 32
    {
        return None;
    }
    let raw = 100000u64.min(c.targets.checked_mul(1024)?);
    let terms = [
        c.rgba_bytes.checked_add(c.parent_bytes)?.checked_mul(8)?,
        c.pixels.checked_mul(16)?,
        c.source_and_fit_points.checked_mul(128)?,
        c.edges.checked_add(c.faces)?.checked_mul(512)?,
        c.groups.checked_mul(64_000_000)?,
        64_000_000,
        raw.checked_mul(336896)?,
        raw.checked_mul(c.source_and_fit_points)?.checked_mul(32)?,
    ];
    Some(
        terms
            .into_iter()
            .try_fold(0u64, |a, b| a.checked_add(b))?
            .min(HARD_MAX),
    )
}
impl BandSource {
    pub(crate) fn finite(&self, w: usize, h: usize) -> bool {
        let p = &self.whole_plan;
        let c = &p.counts;
        let header = self.version == 3
            && self.recipe == RECIPE
            && self.parent_recipe == "source4-verified-source-line-parent-v1"
            && self.generator_version == GENERATOR
            && self.generator_lib_sha256 == GENERATOR_LIB
            && (3..=16).contains(&self.colors)
            && (1..=512).contains(&self.proposal_count)
            && self.patches.len() == self.proposal_count
            && self.unknown_count <= 100000
            && self.old_face_to_new.len() <= 20000
            && self.old_edge_to_new.len() <= 250000
            && w >= 5
            && h >= 5
            && w <= 16384
            && h <= 16384
            && w.checked_mul(h).is_some_and(|n| n <= 8_000_000);
        if !header {
            return false;
        }
        if [
            &self.source_sha256,
            &self.parent_source_sha256,
            &self.parent_bytes_sha256,
            &self.generator_sha256,
            &self.geometry_sha256,
            &self.whole_plan_sha256,
            &p.rgba_sha256,
            &p.parent_bytes_sha256,
            &p.declared_parent_source_hash,
            &p.style_sha256,
            &p.options_sha256,
        ]
        .iter()
        .any(|h| !hash_ok(h))
        {
            return false;
        }
        if !canonical_number(self.options.tolerance)
            || !(0.05..=2.).contains(&self.options.tolerance)
            || self.options.protected_regions.len() > 256
            || self.options.protected_regions.iter().any(|r| {
                ![r.x, r.y, r.width, r.height]
                    .into_iter()
                    .all(canonical_number)
                    || r.x < 0.
                    || r.y < 0.
                    || r.width <= 0.
                    || r.height <= 0.
                    || r.x + r.width > w as f64
                    || r.y + r.height > h as f64
            })
        {
            return false;
        }
        if p.version != 1
            || p.resource_recipe != "whole-fixed32-h8192m-600s-record256m-v1"
            || p.generator_version != GENERATOR
            || p.native_version != "native-local-ridge-proposals-v2-sparse16-v1"
            || p.width != w
            || p.height != h
            || c.pixels != (w as u64) * (h as u64)
            || p.parent_bytes_sha256 != self.parent_bytes_sha256
            || p.declared_parent_source_hash != self.source_sha256
            || capacity(c) != Some(p.capacity)
            || p.hard_max != HARD_MAX
            || p.max_seconds != 600
            || p.native_local_work != 64000000
            || p.native_local_seconds != 90
            || p.max_native_records != 1000000
            || p.max_nested_units != 8000000
            || p.max_observation_bytes != 256 * 1024 * 1024
            || p.global_raw_cap != 100000
            || p.global_guide_cap != 400000
            || p.global_width_sample_cap != 100000
            || p.preparation_work_before_plan > 64000000
            || self.generator_work_used > p.capacity
            || self
                .parent_work_before_whole
                .checked_add(self.generator_work_used)
                .is_none_or(|n| n > self.parent_work_used)
            || self.parent_work_used > HARD_MAX
            || self.observations.raw_records > 1000000
            || self.observations.nested_units > 8000000
            || self.observations.estimated_bytes > 256 * 1024 * 1024
            || c.targets != p.targets.len() as u64
            || c.groups != p.groups.len() as u64
            || p.targets.len() > 4096
            || p.groups.len() > 128
        {
            return false;
        }
        if p.groups.iter().any(|g| g.is_empty() || g.len() > 32)
            || p.groups
                .iter()
                .flatten()
                .copied()
                .ne(p.targets.iter().copied())
            || p.groups
                .iter()
                .take(p.groups.len().saturating_sub(1))
                .any(|g| g.len() != 32)
            || p.targets
                .windows(2)
                .any(|v| (v[0][1], v[0][0]) >= (v[1][1], v[1][0]))
            || p.targets
                .iter()
                .any(|t| t[0] >= w || t[1] >= h || t[0] % 16 != 0 || t[1] % 16 != 0)
        {
            return false;
        }
        let Ok(bytes) = serde_json::to_vec(p) else {
            return false;
        };
        bytes.len() <= 262144
            && format!("{:x}", Sha256::digest(bytes)) == self.whole_plan_sha256
            && self.patches.iter().all(|v| v.finite(w, h).is_ok())
            && self.old_face_to_new.iter().all(|&id| id <= 20000)
            && self
                .old_edge_to_new
                .iter()
                .flatten()
                .all(|&id| id <= 250000)
    }
}
pub(crate) fn capability(value: &serde_json::Value, version: &str, sha: &str) -> Result<bool, String> {
    if value["workerVersion"].as_str() != Some(version) || value["sha256"].as_str() != Some(sha) {
        return Err("band来源能力与已核验版本/SHA不一致".into());
    }
    let caps = match value.get("capabilities") {
        None if matches!(
            version,
            VERIFIED_WORKER_VERSION
                | GLOBAL_VERIFIED_WORKER_VERSION
                | PROTECTED_REFIT_VERIFIED_WORKER_VERSION
                | INITIAL_PROTECTION_VERIFIED_WORKER_VERSION
        ) =>
        {
            return Err("worker缺少已核验的来源6表示能力".into());
        }
        None => return Ok(false),
        Some(serde_json::Value::Object(c)) => c,
        _ => return Err("band来源能力容器结构不合法".into()),
    };
    if matches!(
        version,
        VERIFIED_WORKER_VERSION
            | GLOBAL_VERIFIED_WORKER_VERSION
            | PROTECTED_REFIT_VERIFIED_WORKER_VERSION
            | INITIAL_PROTECTION_VERIFIED_WORKER_VERSION
    ) {
        validate_verified_source6_representation(caps)?;
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Cap {
        profile_version: u8,
        marker_version: u8,
        recipe: String,
    }
    match caps.get("bandGuidedSource") {
        None | Some(serde_json::Value::Bool(false)) => Ok(false),
        Some(v) => {
            let c: Cap = serde_json::from_value(v.clone()).map_err(|_| "band来源能力结构不合法")?;
            if !matches!(
                version,
                WORKER_VERSION
                    | VERIFIED_WORKER_VERSION
                    | GLOBAL_VERIFIED_WORKER_VERSION
                    | PROTECTED_REFIT_VERIFIED_WORKER_VERSION
                    | INITIAL_PROTECTION_VERIFIED_WORKER_VERSION
            ) || c.profile_version != 7
                || c.marker_version != 3
                || c.recipe != RECIPE
            {
                return Err("band来源能力版本/recipe不一致".into());
            }
            Ok(true)
        }
    }
}
