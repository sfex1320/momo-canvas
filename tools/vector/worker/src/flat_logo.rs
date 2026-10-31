//! 平面标志使用有限主体色，但边界仍由原尺寸混合像素测量。
//! 原格点只用于证明既有接触的谱系，不作为整图失败回退目标。
use crate::{
    Point,
    document::{Document, Options, edge_fit, segment_meets_region},
    pixel_contacts,
};
use inkvec_trace::planar::PlanarMap;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{BTreeSet, HashMap};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceRepair {
    pub edge: usize,
    pub original_points: Vec<Point>,
    pub max_shift: f64,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PinRoundoff {
    pub rejected_max: f64,
    pub accepted_max: f64,
    pub corrected_points: usize,
    pub max_correction: f64,
}

// 仅来源7证书字段采用严格wire类型；旧全局Options/Region兼容性保持。
fn deserialize_band_options<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Options, D::Error> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct StrictRegion {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct StrictOptions {
        tolerance: f64,
        protect_details: bool,
        protected_regions: Vec<StrictRegion>,
    }
    let value = StrictOptions::deserialize(deserializer)?;
    Ok(Options {
        tolerance: value.tolerance,
        protect_details: value.protect_details,
        protected_regions: value
            .protected_regions
            .into_iter()
            .map(|r| crate::Region {
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
            })
            .collect(),
    })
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
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandOverlaySource {
    pub role: BandRole,
    pub ring: usize,
    pub edge: usize,
    pub a: [i64; 2],
    pub b: [i64; 2],
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandSegment {
    pub a: [i64; 2],
    pub b: [i64; 2],
    pub source_bitset: [BandWord; 8],
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandLineage {
    pub new_edge: usize,
    pub old_white_faces: Vec<usize>,
    pub overlay_sources: Vec<BandOverlaySource>,
    pub new_segments: Vec<BandSegment>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BandQuantization {
    pub recipe: String,
    pub max_input_shift: f64,
    pub output_intersection_error_bound: (),
    pub unaffected_geometry_quantized: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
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
            crate::optional_budget::check()?;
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
            crate::optional_budget::check()?;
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
            crate::optional_budget::check()?;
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

#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BandWholeObservations {
    pub raw_records: u64,
    pub nested_units: u64,
    pub estimated_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
    #[serde(deserialize_with = "deserialize_band_options")]
    pub options: Options,
    pub colors: usize,
    pub proposal_count: usize,
    pub unknown_count: usize,
    pub patches: Vec<BandPatch>,
    pub old_face_to_new: Vec<usize>,
    pub old_edge_to_new: Vec<Option<usize>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FlatProfile {
    pub version: u8,
    pub colors: usize,
    pub pinned_samples: usize,
    pub max_pin_shift: f64,
    pub source_repairs: Vec<SourceRepair>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub corner_authority: Option<crate::corner_source::CornerAuthority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pin_roundoff: Option<PinRoundoff>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continuity_authority: Option<crate::continuity_profile::ContinuityAuthority>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_measurement: Option<crate::guarded_source::SourceMeasurement>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub continuous_source: Option<crate::continuous_source::ContinuousSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ridge_guided_source: Option<crate::ridge_guided_source::RidgeGuidedSource>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub band_source: Option<BandSource>,
}
impl FlatProfile {
    pub fn new(colors: usize) -> Result<Self, String> {
        if !(2..=16).contains(&colors) {
            return Err("平面主体色数必须为2..16（含背景）".into());
        }
        Ok(Self {
            version: 1,
            colors,
            pinned_samples: 0,
            max_pin_shift: 0.,
            source_repairs: vec![],
            corner_authority: None,
            pin_roundoff: None,
            continuity_authority: None,
            source_measurement: None,
            continuous_source: None,
            ridge_guided_source: None,
            band_source: None,
        })
    }
}

/// 由原始单位格点检测接触及非闭环端点。indices在两个官方细化步骤间保持不变。
pub(crate) fn pins(raw: &PlanarMap) -> Vec<Vec<usize>> {
    let mut by: HashMap<(u64, u64), Vec<(usize, usize)>> = HashMap::new();
    for (i, e) in raw.edges.iter().enumerate() {
        for (j, p) in e.points.iter().enumerate() {
            by.entry((p.x.to_bits(), p.y.to_bits()))
                .or_default()
                .push((i, j));
        }
    }
    let mut pins = vec![vec![]; raw.edges.len()];
    for occurrences in by.values() {
        let owners = occurrences.iter().map(|p| p.0).collect::<BTreeSet<_>>();
        for &(i, j) in occurrences {
            let n = raw.edges[i].points.len();
            let repeated = occurrences.len() > 3
                || occurrences.iter().any(|&(other, k)| {
                    other == i
                        && j.abs_diff(k) > 1
                        && !(raw.edges[i].closed && j.min(k) == 0 && j.max(k) + 1 == n)
                });
            if owners.len() > 1 || repeated {
                pins[i].push(j);
            }
        }
    }
    for (i, e) in raw.edges.iter().enumerate() {
        if !e.closed && !e.points.is_empty() {
            pins[i].extend([0, e.points.len() - 1]);
        }
        pins[i].sort_unstable();
        pins[i].dedup();
    }
    pins
}
pub(crate) fn restore_pins(
    raw: &PlanarMap,
    map: &mut PlanarMap,
    pins: &[Vec<usize>],
) -> Result<f64, String> {
    if raw.edges.len() != map.edges.len() || pins.len() != raw.edges.len() {
        return Err("细化改变边索引，拒绝使用旧接点谱系".into());
    }
    let mut maximum = 0f64;
    for (i, indices) in pins.iter().enumerate() {
        let before = &raw.edges[i];
        let after = &mut map.edges[i];
        if before.points.len() != after.points.len()
            || before.start_node != after.start_node
            || before.end_node != after.end_node
            || before.left != after.left
            || before.right != after.right
        {
            return Err("细化改变边索引或归属，拒绝使用旧接点谱系".into());
        }
        for &j in indices {
            let a = after.points[j];
            let b = before.points[j];
            let shift = (a.x - b.x).hypot(a.y - b.y);
            if !shift.is_finite() || shift > 1. {
                return Err("接点测量回退超过1源像素，保留原图待审".into());
            }
            maximum = maximum.max(shift);
            after.points[j] = b;
        }
    }
    Ok(maximum)
}

pub(crate) fn repair_source(
    doc: &mut Document,
    raw: &PlanarMap,
    options: &Options,
) -> Result<(), String> {
    if raw.edges.len() != doc.edges.len()
        || raw.n_labels != doc.faces.len()
        || raw.width != doc.width
        || raw.height != doc.height
    {
        return Err("原始标签谱系尺寸或数量不一致".into());
    }
    let mut original = doc.clone();
    original.flat_profile = None;
    for (i, r) in raw.edges.iter().enumerate() {
        let e = &mut original.edges[i];
        if e.start_node != r.start_node
            || e.end_node != r.end_node
            || e.left != (usize::from(r.left) < raw.n_labels).then_some(usize::from(r.left))
            || e.right != (usize::from(r.right) < raw.n_labels).then_some(usize::from(r.right))
        {
            return Err("原始标签谱系端点或归属不一致".into());
        }
        e.source_points = r
            .points
            .iter()
            .map(|p| Point {
                x: p.x + 0.5,
                y: p.y + 0.5,
            })
            .collect();
        if r.closed && e.source_points.first() != e.source_points.last() {
            e.source_points.push(e.source_points[0]);
        }
        e.closed = r.closed;
        if e.source_points.len() != doc.edges[i].source_points.len() {
            return Err("原始标签谱系测量索引不一致".into());
        }
    }
    if doc
        .flat_profile
        .as_ref()
        .is_none_or(|p| p.continuity_authority.is_none())
    {
        pixel_contacts::prove_unit_pixel_grid(&original)?;
    }
    let cuts = pixel_contacts::contact_points(&original);
    crate::continuity::bind_split(doc, &original, &cuts)?;
    for (i, indices) in cuts.iter().enumerate() {
        let endpoints = if raw.edges[i].closed {
            vec![]
        } else {
            vec![0, doc.edges[i].source_points.len() - 1]
        };
        for j in indices.iter().copied().chain(endpoints) {
            // 端点/原接触必须保持逐值相等；不焊接不同逻辑节点。
            if doc.edges[i].source_points[j] != original.edges[i].source_points[j] {
                return Err("原始接点未保持精确位置".into());
            }
        }
    }
    pixel_contacts::split_at_cuts(&mut original, options, cuts.clone())?;
    pixel_contacts::split_at_cuts(doc, options, cuts)?;
    repair_prepared_source(doc, &original, options)
}
fn repair_prepared_source(
    doc: &mut Document,
    original: &Document,
    options: &Options,
) -> Result<(), String> {
    if doc
        .edges
        .iter()
        .map(|e| e.source_points.len())
        .fold(0usize, usize::saturating_add)
        > 1_000_000
    {
        return Err("局部测量源点超过预算".into());
    }
    let initial = doc
        .edges
        .iter()
        .map(|e| e.source_points.clone())
        .collect::<Vec<_>>();
    let mut focus = BTreeSet::new();
    let mut configurations = BTreeSet::new();
    let mut passed = false;
    // focus仅是累计资源记录；试档只改当前见证，不能撤销此前独立边保留的候选。
    // 固定129轮及128边预算；重复完整源配置与未改变候选均拒绝，不靠新边数虚报进展。
    for _ in 0..129 {
        let mut state = Sha256::new();
        for edge in &doc.edges {
            state.update(edge.id.to_le_bytes());
            state.update(edge.source_points.len().to_le_bytes());
            for p in &edge.source_points {
                state.update(p.x.to_bits().to_le_bytes());
                state.update(p.y.to_bits().to_le_bytes());
            }
        }
        if !configurations.insert(<[u8; 32]>::from(state.finalize())) {
            return Err("局部测量修正重复源配置，原图保留".into());
        }
        let active = match crate::topology::source_problem(doc) {
            Ok(()) => {
                passed = true;
                break;
            }
            Err(problem) => {
                if !matches!(problem.layer, crate::topology::TopologyLayer::Source) {
                    return Err(problem.message);
                }
                problem
                    .edges
                    .ok_or(problem.message)?
                    .into_iter()
                    .collect::<BTreeSet<_>>()
            }
        };
        focus.extend(active.iter().copied());
        if focus.len() > 128 || focus.len() >= doc.edges.len() {
            return Err("局部测量修正触及过多边，已拒绝整图像素格回退".into());
        }
        let snapshot = active
            .iter()
            .map(|&id| {
                doc.edges
                    .get(id)
                    .map(|e| (id, e.source_points.clone()))
                    .ok_or("测量复核返回非法边ID")
            })
            .collect::<Result<Vec<_>, _>>()?;
        let restore = |doc: &mut Document| {
            for (id, points) in &snapshot {
                doc.edges[*id].source_points = points.clone();
            }
        };
        let mut advanced = false;
        for scale in [0.875, 0.75, 0.625, 0.5, 0.25, 0.] {
            restore(doc);
            let mut within = true;
            let mut changed = false;
            for (id, before) in &snapshot {
                let raw = &original.edges[*id].source_points;
                if raw.len() != initial[*id].len() {
                    return Err("拆边后谱系不一致".into());
                }
                let next = backoff_points(&initial[*id], raw, scale);
                let limit = movement_limit(&initial[*id], &next, options);
                within &= initial[*id]
                    .iter()
                    .zip(&next)
                    .all(|(a, b)| (a.x - b.x).hypot(a.y - b.y) <= limit);
                changed |= next != *before;
                doc.edges[*id].source_points = next;
            }
            if !within || !changed {
                restore(doc);
                continue;
            }
            let result = crate::topology::source_problem(doc);
            match result {
                Ok(()) => {
                    passed = true;
                    break;
                }
                Err(problem)
                    if !matches!(problem.layer, crate::topology::TopologyLayer::Source) =>
                {
                    restore(doc);
                    return Err(problem.message);
                }
                Err(problem) => {
                    let next = problem
                        .edges
                        .ok_or(problem.message)?
                        .into_iter()
                        .collect::<BTreeSet<_>>();
                    if next != active {
                        advanced = true;
                        break;
                    }
                }
            }
        }
        if passed {
            break;
        }
        if !advanced {
            restore(doc);
            return Err("局部测量修正无合规新候选，原图保留".into());
        }
    }
    if !passed {
        return Err("局部测量修正超过129轮有限进展预算，原图保留".into());
    }
    let profile = doc.flat_profile.as_mut().ok_or("缺少平面测量来源记录")?;
    for id in focus {
        let edge = &mut doc.edges[id];
        let maximum = edge
            .source_points
            .iter()
            .zip(&initial[id])
            .map(|(a, b)| (a.x - b.x).hypot(a.y - b.y))
            .fold(0., f64::max);
        if maximum > 0. {
            profile.source_repairs.push(SourceRepair {
                edge: id,
                original_points: initial[id].clone(),
                max_shift: maximum,
            });
        }
        edge.fit = edge_fit(&edge.source_points, options)?;
    }
    Ok(())
}
fn backoff_points(initial: &[Point], raw: &[Point], scale: f64) -> Vec<Point> {
    initial
        .iter()
        .zip(raw)
        .enumerate()
        .map(|(index, (a, b))| {
            // raw闭环的自由seam在按接触拆边后也是逻辑端点；不得只移动共享它的一边。
            // 固定全部首尾还保留所有open节点及closed首尾的逐值权威，不新增焊点。
            if index == 0 || index + 1 == initial.len() {
                *a
            } else {
                Point {
                    x: b.x + (a.x - b.x) * scale,
                    y: b.y + (a.y - b.y) * scale,
                }
            }
        })
        .collect()
}
fn movement_limit(before: &[Point], after: &[Point], options: &Options) -> f64 {
    // 与拟合门同样覆盖线段穿框情形，不能只靠顶点落框来识别保护。
    if options.protected_regions.iter().any(|r| {
        before
            .windows(2)
            .chain(after.windows(2))
            .any(|s| segment_meets_region(s[0], s[1], r))
    }) {
        0.25
    } else {
        0.5
    }
}
pub(crate) fn validate_profile(doc: &Document, profile: &FlatProfile) -> Result<(), String> {
    if profile.version == 7 || profile.band_source.is_some() {
        if profile.version != 7
            || profile.ridge_guided_source.is_some()
            || profile.continuous_source.is_some()
            || profile.source_measurement.is_some()
            || profile.continuity_authority.is_some()
            || profile.corner_authority.is_some()
            || profile.pin_roundoff.is_some()
            || profile.pinned_samples != 0
            || profile.max_pin_shift != 0.
            || !profile.source_repairs.is_empty()
            || doc.source_boundary_fallback.is_some()
        {
            return Err("来源7证书互斥".into());
        }
        #[cfg(not(pure_geometry))]
        return crate::band_source::validate_bound(
            doc,
            profile.band_source.as_ref().ok_or("来源7缺marker")?,
        );
        #[cfg(pure_geometry)]
        return Err("纯几何宿主不能授予来源7原PNG证书".into());
    }
    if let Some(marker) = &profile.ridge_guided_source {
        if profile.version != 6
            || profile.colors != 2
            || profile.pinned_samples != 0
            || profile.max_pin_shift != 0.
            || !profile.source_repairs.is_empty()
            || profile.corner_authority.is_some()
            || profile.pin_roundoff.is_some()
            || profile.continuity_authority.is_some()
            || profile.source_measurement.is_some()
            || profile.continuous_source.is_some()
            || doc.source_boundary_fallback.is_some()
        {
            return Err("来源6与旧来源/证书互斥".into());
        }
        return crate::ridge_guided_source::validate_bound(doc, marker);
    }
    if profile.version == 6 {
        return Err("来源6缺独立marker".into());
    }

    if let Some(marker) = &profile.continuous_source {
        if profile.version != 5
            || profile.colors != 2
            || profile.pinned_samples != 0
            || profile.max_pin_shift != 0.
            || !profile.source_repairs.is_empty()
            || profile.corner_authority.is_some()
            || profile.pin_roundoff.is_some()
            || profile.continuity_authority.is_some()
            || profile.source_measurement.is_some()
            || doc.source_boundary_fallback.is_some()
        {
            return Err("连续来源5不能冒用旧测量/尖端/位移证书".into());
        }
        return crate::continuous_source::validate_bound(doc, marker);
    }
    if profile.version
        != if profile.source_measurement.is_some() {
            4
        } else if profile.continuity_authority.is_some() {
            3
        } else if profile.corner_authority.is_some() || profile.pin_roundoff.is_some() {
            2
        } else {
            1
        }
        || !(2..=16).contains(&profile.colors)
        || profile.pinned_samples > 1_000_000
        || !profile.max_pin_shift.is_finite()
        || !(0. ..=1.).contains(&profile.max_pin_shift)
        || profile.source_repairs.len() > 128
        || doc.source_boundary_fallback.is_some()
    {
        return Err("平面测量记录版本、来源或预算不合法".into());
    }
    if let Some(marker) = &profile.source_measurement {
        marker.finite(doc.width, doc.height)?;
        if profile
            .continuity_authority
            .as_ref()
            .is_none_or(|a| a.protected_regions != marker.protected_regions)
            || !profile.source_repairs.is_empty()
        {
            return Err("新测量必须有原PNG连续性来源且不得借旧backoff授证".into());
        }
    }
    if let Some(p) = &profile.pin_roundoff {
        if !p.rejected_max.is_finite()
            || p.rejected_max <= 1.
            || p.rejected_max > 1. + 1e-12
            || !p.accepted_max.is_finite()
            || !(0. ..=1.).contains(&p.accepted_max)
            || p.accepted_max > profile.max_pin_shift
            || p.corrected_points == 0
            || p.corrected_points > profile.pinned_samples
            || !p.max_correction.is_finite()
            || p.max_correction <= 0.
            || p.max_correction > 1e-10
        {
            return Err("接点数值候选记录不合法".into());
        }
    }
    let mut seen = BTreeSet::new();
    for repair in &profile.source_repairs {
        let edge = doc.edges.get(repair.edge).ok_or("局部测量记录边不存在")?;
        let baseline = crate::corner_source::base_points(profile, repair.edge, &edge.source_points);
        if !seen.insert(repair.edge)
            || repair.original_points.len() != baseline.len()
            || !repair.max_shift.is_finite()
            || !(0. ..=0.5).contains(&repair.max_shift)
        {
            return Err("局部测量修正记录不合法".into());
        }
        let mut maximum = 0f64;
        for (a, b) in repair.original_points.iter().zip(baseline) {
            if !a.x.is_finite() || !a.y.is_finite() {
                return Err("原测量记录含非有限值".into());
            }
            maximum = maximum.max((a.x - b.x).hypot(a.y - b.y));
        }
        if maximum > repair.max_shift + 1e-9 {
            return Err("测量修正记录低报位移".into());
        }
    }
    if let Some(authority) = &profile.corner_authority {
        crate::corner_source::validate(doc, authority)?;
    }
    if let Some(authority) = &profile.continuity_authority {
        crate::continuity::validate_bound(doc, authority)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn independent_source_conflicts_can_use_different_backoff_scales() {
        let point = |x, y| Point { x, y };
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let paths = vec![
            vec![point(1., 1.), point(2., 2.4), point(3., 1.)],
            vec![point(1.5, 2.3), point(2.5, 2.3)],
            vec![point(10., 10.), point(11., 11.35), point(12., 10.)],
            vec![point(10.5, 11.1), point(11.5, 11.1)],
            vec![point(20., 20.), point(21., 20.)],
        ];
        let edges = paths
            .iter()
            .enumerate()
            .map(|(id, p)| crate::document::SharedEdge {
                id,
                left: None,
                right: None,
                start_node: (2 * id) as u32,
                end_node: (2 * id + 1) as u32,
                closed: false,
                source_points: p.clone(),
                fit: edge_fit(p, &options).unwrap(),
            })
            .collect();
        let mut doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: Some(FlatProfile::new(4).unwrap()),
            width: 32,
            height: 32,
            generation: 0,
            edges,
            faces: vec![],
        };
        let mut protected_doc = doc.clone();
        let mut raw = doc.clone();
        raw.edges[0].source_points[1] = point(2., 1.);
        raw.edges[2].source_points[1] = point(11., 10.55);
        assert_eq!(
            crate::topology::source_problem(&doc).unwrap_err().edges,
            Some(vec![0, 1])
        );
        repair_prepared_source(&mut doc, &raw, &options)
            .expect("独立冲突无需共享scale；原.5门内有解");
        crate::topology::source_problem(&doc).unwrap();
        assert_eq!(
            doc.edges[0].source_points,
            backoff_points(&paths[0], &raw.edges[0].source_points, 0.875)
        );
        assert_eq!(
            doc.edges[2].source_points,
            backoff_points(&paths[2], &raw.edges[2].source_points, 0.625)
        );
        for id in [1, 3, 4] {
            assert_eq!(doc.edges[id].source_points, paths[id], "非关联边逐值不变");
        }
        for (edge, before) in doc.edges.iter().zip(&paths) {
            assert_eq!(edge.source_points.first(), before.first());
            assert_eq!(edge.source_points.last(), before.last());
        }
        assert_eq!(doc.flat_profile.as_ref().unwrap().source_repairs.len(), 2);
        validate_profile(&doc, doc.flat_profile.as_ref().unwrap()).unwrap();
        let protected_options = Options {
            protected_regions: vec![crate::Region {
                x: 10.,
                y: 10.,
                width: 3.,
                height: 3.,
            }],
            ..options
        };
        assert!(
            repair_prepared_source(&mut protected_doc, &raw, &protected_options).is_err(),
            "第二问题需.3px，不能越过保护区.25px门"
        );
        assert_eq!(
            protected_doc.edges[0].source_points, doc.edges[0].source_points,
            "active失败只能回撤本轮快照，不能清掉独立历史修正"
        );
        assert_eq!(
            protected_doc.edges[2].source_points, paths[2],
            "失败active恢复本轮原值"
        );
        assert_eq!(
            crate::topology::source_problem(&protected_doc)
                .unwrap_err()
                .edges,
            Some(vec![2, 3])
        );
    }

    #[test]
    fn source_backoff_preserves_split_closed_seam_shared_by_two_edges() {
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![],
        };
        let seam = Point { x: 2.25, y: 2.25 };
        let initial = vec![seam, Point { x: 3., y: 2. }, Point { x: 3., y: 3. }];
        let raw = vec![
            Point { x: 2., y: 2. },
            Point { x: 3., y: 2.2 },
            Point { x: 3., y: 3. },
        ];
        let other = vec![Point { x: 3., y: 3. }, Point { x: 2., y: 3. }, seam];
        let edge = |id, start_node, end_node, points: Vec<Point>| crate::document::SharedEdge {
            id,
            left: None,
            right: None,
            start_node,
            end_node,
            closed: false,
            fit: edge_fit(&points, &options).unwrap(),
            source_points: points,
        };
        let mut doc = Document {
            schema_version: 1,
            source_hash: None,
            coordinate_version: 1,
            fallback_edges: vec![],
            source_boundary_fallback: None,
            flat_profile: None,
            width: 8,
            height: 8,
            generation: 0,
            edges: vec![edge(0, 0, 1, initial.clone()), edge(1, 1, 0, other)],
            faces: vec![],
        };
        crate::topology::source_problem(&doc).unwrap();
        let next = backoff_points(&initial, &raw, 0.75);
        assert_eq!(
            next[0], initial[0],
            "拆边后的自由闭环seam也是精确共享节点，单边回退不能移动它"
        );
        assert_eq!(next.last(), initial.last());
        assert_eq!(
            next[1],
            Point { x: 3., y: 2.05 },
            "内部仍采用本候选真实回退，不跳过整边"
        );
        doc.edges[0].source_points = next;
        crate::topology::source_problem(&doc).unwrap();
        assert_eq!(doc.edges[1].source_points.last(), Some(&seam));
        let closed = vec![seam, Point { x: 3., y: 2. }, seam];
        let raw_closed = vec![
            Point { x: 2., y: 2. },
            Point { x: 3., y: 2.2 },
            Point { x: 2., y: 2. },
        ];
        let next_closed = backoff_points(&closed, &raw_closed, 0.5);
        assert_eq!(next_closed[0], seam);
        assert_eq!(next_closed.last(), Some(&seam));
    }

    #[test]
    fn source_backoff_protects_crossing_segment_without_an_inside_vertex() {
        let points = [Point { x: 0., y: 2. }, Point { x: 8., y: 2. }];
        let after = [Point { x: 0., y: 2.1 }, Point { x: 8., y: 2.1 }];
        let options = Options {
            tolerance: 0.5,
            protect_details: true,
            protected_regions: vec![crate::Region {
                x: 3.,
                y: 1.,
                width: 1.,
                height: 3.,
            }],
        };
        assert_eq!(movement_limit(&points, &after, &options), 0.25);
        let outside = [Point { x: 0., y: 8. }, Point { x: 8., y: 8. }];
        assert_eq!(movement_limit(&outside, &outside, &options), 0.5);
    }
    #[test]
    fn explicit_color_count_is_bounded_and_never_rounded() {
        for n in [0, 1, 17, usize::MAX] {
            assert!(FlatProfile::new(n).is_err());
        }
        for n in [2, 16] {
            assert_eq!(FlatProfile::new(n).unwrap().colors, n);
        }
    }
    #[test]
    fn pins_restore_only_proven_indices_and_reject_stale_lineage() {
        let raw = inkvec_trace::planar::build(&[0, 1, 1, 0], 2, 2, 2);
        let pins = pins(&raw);
        assert!(
            pins.iter().any(|p| !p.is_empty()),
            "合成对角接点应有测量钉点"
        );
        let mut moved = raw.clone();
        for e in &mut moved.edges {
            for p in &mut e.points {
                p.x += 0.1;
                p.y += 0.2;
            }
        }
        let before = moved.clone();
        let maximum = restore_pins(&raw, &mut moved, &pins).unwrap();
        assert!((maximum - 0.1_f64.hypot(0.2)).abs() < 1e-12);
        for (i, e) in moved.edges.iter().enumerate() {
            for (j, p) in e.points.iter().enumerate() {
                let expected = if pins[i].contains(&j) {
                    raw.edges[i].points[j]
                } else {
                    before.edges[i].points[j]
                };
                assert_eq!((p.x, p.y), (expected.x, expected.y), "未相关测量不能被移动");
            }
        }
        let mut stale = raw.clone();
        stale.edges[0].start_node = stale.edges[0].start_node.wrapping_add(1);
        assert!(restore_pins(&raw, &mut stale, &pins).is_err());
        let mut far = raw.clone();
        let (i, j) = pins
            .iter()
            .enumerate()
            .find_map(|(i, p)| p.first().map(|j| (i, *j)))
            .unwrap();
        far.edges[i].points[j].x += 1.01;
        assert!(restore_pins(&raw, &mut far, &pins).is_err());
    }
}
