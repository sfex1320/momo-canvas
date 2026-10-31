//! Typed Document owned-capacity observer. 逻辑常驻计数，不是来源/分配器峰值证明。
use crate::{Point, Segment, document::Document};
use source7_ridge::gaussian::{self, Work};
use std::{
    mem::size_of,
    time::{Duration, Instant},
};
pub const RECIPE: &str = "typed-document-owned-capacities-metadata64-v1";
pub const CAP: u64 = 256 * 1024 * 1024;
pub const ALLOCATION_METADATA: u64 = 64;
pub const MAX_VALUES: u64 = 32_000_000;
pub const MAX_LEN: usize = 2_000_000;
pub const MAX_DEPTH: u32 = 32;
#[derive(Debug)]
pub enum Fatal {
    Parent(gaussian::Error),
    Resource(&'static str),
    Header(&'static str),
}
type R<T> = Result<T, Fatal>;
#[derive(Debug)]
pub struct Observation {
    pub root_inline_bytes: u64,
    pub payload_bytes: u64,
    pub allocation_count: u64,
    pub metadata_bytes: u64,
    pub logical_bytes: u64,
    pub cap_bytes: u64,
    pub visited_values: u64,
    pub work_used: u64,
    pub recipe: &'static str,
    pub allocator_peak_proven: bool,
    pub source_approved: bool,
    pub quality_accepted: bool,
}
struct Counter<'a, 'b, W: Work> {
    parent: &'a mut W,
    deadline: Instant,
    cancel: Option<&'b dyn Fn() -> bool>,
    payload: u64,
    allocations: u64,
    values: u64,
    work: u64,
}
impl<W: Work> Counter<'_, '_, W> {
    fn tick(&mut self, n: u64) -> R<()> {
        self.parent.charge(n).map_err(Fatal::Parent)?;
        self.work = self
            .work
            .checked_add(n)
            .ok_or(Fatal::Resource("observer work overflow"))?;
        if self.work > 8_192_000_000
            || Instant::now() >= self.deadline
            || self.deadline > Instant::now() + Duration::from_secs(600)
            || self.cancel.is_some_and(|f| f())
        {
            return Err(Fatal::Resource("observer deadline/cancel/work"));
        }
        Ok(())
    }
    fn node(&mut self, depth: u32) -> R<()> {
        self.tick(1)?;
        self.values = self
            .values
            .checked_add(1)
            .ok_or(Fatal::Resource("values overflow"))?;
        if self.values > MAX_VALUES || depth > MAX_DEPTH {
            return Err(Fatal::Resource("observer value/depth count"));
        }
        Ok(())
    }
    fn allocation(&mut self, capacity: usize, unit: usize) -> R<()> {
        self.tick(1)?;
        let bytes = (capacity as u64)
            .checked_mul(unit as u64)
            .ok_or(Fatal::Resource("capacity bytes overflow"))?;
        if bytes == 0 {
            return Ok(());
        }
        let payload = self
            .payload
            .checked_add(bytes)
            .ok_or(Fatal::Resource("payload overflow"))?;
        let allocations = self
            .allocations
            .checked_add(1)
            .ok_or(Fatal::Resource("allocation count overflow"))?;
        let metadata = allocations
            .checked_mul(ALLOCATION_METADATA)
            .ok_or(Fatal::Resource("metadata overflow"))?;
        if payload.checked_add(metadata).is_none_or(|n| n > CAP) {
            return Err(Fatal::Resource("document logical256MiB"));
        }
        self.payload = payload;
        self.allocations = allocations;
        Ok(())
    }
}
// Extra ownership only: parent inline layout / Vec backing slots already include nested inline fields.
trait Owned {
    fn extra<W: Work>(&self, c: &mut Counter<W>, depth: u32) -> R<()>;
}
macro_rules! scalars{($($t:ty),*$(,)?)=>{$(impl Owned for $t{fn extra<W:Work>(&self,c:&mut Counter<W>,d:u32)->R<()>{c.node(d)}})*}}
scalars!(
    u8,
    u16,
    u32,
    u64,
    usize,
    i8,
    i16,
    i32,
    i64,
    isize,
    f32,
    f64,
    bool,
    ()
);
impl<T: Owned> Owned for Option<T> {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        c.node(d)?;
        if let Some(v) = self {
            v.extra(c, d + 1)?
        }
        Ok(())
    }
}
impl<T: Owned, const N: usize> Owned for [T; N] {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        c.node(d)?;
        if N > MAX_LEN {
            return Err(Fatal::Resource("array count"));
        }
        for v in self {
            v.extra(c, d + 1)?
        }
        Ok(())
    }
}
impl<T: Owned> Owned for Vec<T> {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        c.node(d)?;
        if self.len() > MAX_LEN {
            return Err(Fatal::Resource("Vec len count"));
        }
        c.allocation(self.capacity(), size_of::<T>())?;
        for v in self {
            v.extra(c, d + 1)?
        }
        Ok(())
    }
}
impl Owned for String {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        c.node(d)?;
        c.allocation(self.capacity(), 1)
    }
}
macro_rules! schema{($t:path,$($field:ident),+$(,)?)=>{impl Owned for $t{fn extra<W:Work>(&self,c:&mut Counter<W>,d:u32)->R<()>{c.node(d)?;let $t{$($field),+}=self;$( $field.extra(c,d+1)?; )+Ok(())}}}}
impl Owned for Segment {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        c.node(d)?;
        match self {
            Segment::Line { to } => to.extra(c, d + 1),
            Segment::Cubic {
                control1,
                control2,
                to,
            } => {
                control1.extra(c, d + 1)?;
                control2.extra(c, d + 1)?;
                to.extra(c, d + 1)
            }
        }
    }
}
impl Owned for crate::flat_logo::BandRole {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        c.node(d)?;
        match self {
            Self::Foreground | Self::Background | Self::Patch => Ok(()),
        }
    }
}
// BandWord has private u64 tuple data. Copy is a compile-time no-owned-container guard;
// any newly added String/Vec/Box would make this bound (and its own Copy derive) fail.
impl Owned for crate::flat_logo::BandWord {
    fn extra<W: Work>(&self, c: &mut Counter<W>, d: u32) -> R<()> {
        fn copy_only<T: Copy>(_: &T) {}
        copy_only(self);
        c.node(d)
    }
}
schema!(crate::Point, x, y);
schema!(crate::Region, x, y, width, height);
schema!(
    crate::Fit,
    start,
    segments,
    max_error,
    p95_error,
    sampling_step,
    convergence_delta,
    tolerance
);
schema!(
    crate::document::Options,
    tolerance,
    protect_details,
    protected_regions
);
schema!(
    crate::document::SharedEdge,
    id,
    left,
    right,
    start_node,
    end_node,
    closed,
    source_points,
    fit
);
schema!(crate::document::Reference, edge, reverse);
schema!(crate::document::Face, id, fill, opacity, rings);
schema!(
    crate::document::Document,
    schema_version,
    source_hash,
    coordinate_version,
    fallback_edges,
    source_boundary_fallback,
    flat_profile,
    width,
    height,
    generation,
    edges,
    faces
);
schema!(
    crate::flat_logo::SourceRepair,
    edge,
    original_points,
    max_shift
);
schema!(
    crate::flat_logo::PinRoundoff,
    rejected_max,
    accepted_max,
    corrected_points,
    max_correction
);
schema!(crate::flat_logo::BandOverlaySource, role, ring, edge, a, b);
schema!(crate::flat_logo::BandSegment, a, b, source_bitset);
schema!(
    crate::flat_logo::BandLineage,
    new_edge,
    old_white_faces,
    overlay_sources,
    new_segments
);
schema!(
    crate::flat_logo::BandQuantization,
    recipe,
    max_input_shift,
    output_intersection_error_bound,
    unaffected_geometry_quantized
);
schema!(
    crate::flat_logo::BandPatch,
    parent_bytes_sha256,
    retired_edges,
    retired_faces,
    lineage,
    quantization,
    band_svg,
    chain_raw_ids,
    old_face_to_new,
    old_edge_to_new
);
schema!(
    crate::flat_logo::BandWholeCounts,
    pixels,
    rgba_bytes,
    parent_bytes,
    edges,
    faces,
    source_and_fit_points,
    targets,
    groups
);
schema!(
    crate::flat_logo::BandWholePlan,
    version,
    resource_recipe,
    generator_version,
    native_version,
    rgba_sha256,
    parent_bytes_sha256,
    declared_parent_source_hash,
    style_sha256,
    options_sha256,
    width,
    height,
    counts,
    targets,
    groups,
    capacity,
    hard_max,
    preparation_work_before_plan,
    max_seconds,
    native_local_work,
    native_local_seconds,
    max_native_records,
    max_nested_units,
    max_observation_bytes,
    global_raw_cap,
    global_guide_cap,
    global_width_sample_cap
);
schema!(
    crate::flat_logo::BandWholeObservations,
    raw_records,
    nested_units,
    estimated_bytes
);
schema!(
    crate::flat_logo::BandSource,
    version,
    recipe,
    parent_recipe,
    generator_version,
    generator_lib_sha256,
    whole_plan,
    whole_plan_sha256,
    generator_work_used,
    parent_work_before_whole,
    parent_work_used,
    observations,
    source_sha256,
    parent_source_sha256,
    parent_bytes_sha256,
    generator_sha256,
    geometry_sha256,
    options,
    colors,
    proposal_count,
    unknown_count,
    patches,
    old_face_to_new,
    old_edge_to_new
);
schema!(
    crate::flat_logo::FlatProfile,
    version,
    colors,
    pinned_samples,
    max_pin_shift,
    source_repairs,
    corner_authority,
    pin_roundoff,
    continuity_authority,
    source_measurement,
    continuous_source,
    ridge_guided_source,
    band_source
);
schema!(
    crate::corner_source::EdgeRecovery,
    edge,
    original_points,
    rotation,
    start,
    end,
    report,
    candidate
);
schema!(
    crate::corner_source::CornerAuthority,
    version,
    protected_regions,
    reports,
    local_reports,
    edges
);
schema!(crate::corner_recovery::PixelPoint, x, y);
schema!(crate::corner_recovery::ProtectedRect, x, y, width, height);
schema!(crate::corner_recovery::ArmModel, slope, intercept);
schema!(
    crate::corner_recovery::RoundAlternative,
    radius,
    rmse,
    tip_shift,
    sampling_max,
    score_difference,
    score_uncertainty
);
schema!(
    crate::corner_recovery::CornerEvidence,
    component,
    axis,
    direction,
    tip,
    second_tip,
    arms,
    training_columns,
    heldout_bounds,
    heldout_pixels,
    heldout_sha256,
    window_delta,
    angle_degrees,
    width_residual,
    center_residual,
    empirical_uncertainty,
    sharp_rmse,
    sampling_max,
    rounded,
    authority
);
schema!(
    crate::corner_recovery::Refusal,
    component,
    axis,
    direction,
    reason
);
schema!(
    crate::corner_recovery::CoverageReport,
    version,
    source_sha256,
    width,
    height,
    inks,
    work,
    candidates,
    refused,
    status
);
schema!(
    crate::corner_coverage::GeometryWindow,
    edge,
    point_index,
    axis,
    direction,
    rect,
    angles,
    material_pair
);
schema!(
    crate::corner_coverage::Calibration,
    material,
    count,
    mask_sha256,
    rgb_sha256,
    median
);
schema!(
    crate::corner_coverage::LocalCoverageReport,
    version,
    full_source_sha256,
    width,
    height,
    raw_graph_sha256,
    material_sha256,
    window,
    calibration,
    crop_rgba_sha256,
    report
);
schema!(
    crate::continuity_profile::ContinuityAuthority,
    version,
    condition,
    source_sha256,
    width,
    height,
    palette,
    face_to_ink,
    labels_sha256,
    sigma_noise,
    tau,
    protected_regions,
    calibrations,
    patches,
    candidate_count,
    old_face_to_new,
    new_face_to_ink,
    raw_graph_sha256,
    final_source_sha256,
    source_spans,
    anchors
);
schema!(
    crate::continuity_profile::Calibration,
    ink,
    domain,
    witnesses,
    sample_count,
    scan_sha256,
    lo,
    hi
);
schema!(crate::continuity_profile::CalibrationWitness, center, rgba);
schema!(
    crate::continuity_profile::InitialEvidence,
    params,
    lower,
    upper,
    centroid,
    covariance,
    eigenvalues,
    axis,
    weights
);
schema!(
    crate::continuity_profile::SolverEvidence,
    params,
    calls,
    iterations,
    cost,
    converged,
    budget_exhausted,
    reason
);
schema!(
    crate::continuity_profile::Hypothesis,
    foreground,
    background,
    initial,
    solver,
    supported,
    certificate,
    reasons
);
schema!(
    crate::continuity_profile::Connection,
    hypothesis,
    diagonal,
    targets
);
schema!(
    crate::continuity_profile::PatchEvidence,
    corner,
    ink_pair,
    rgba,
    classes,
    train,
    calibrations,
    hypotheses,
    selected,
    unknown
);
schema!(crate::continuity_profile::SourceSpan, raw_edge, start, end);
schema!(
    crate::continuity_profile::SourceAnchor,
    edge,
    point_index,
    patch,
    branch,
    target
);
schema!(
    crate::guarded_source::SourceMeasurement,
    version,
    recipe,
    protected_regions
);
schema!(
    crate::continuous_source::ContinuousSource,
    version,
    recipe,
    threshold,
    width,
    height,
    background_ink,
    foreground_ink,
    material_rgb,
    source_sha256,
    geometry_sha256,
    pixel_class_sha256,
    ring_count,
    boundary_segments
);
schema!(crate::ridge_guided_source::Protection, x, y, width, height);
schema!(
    crate::ridge_guided_source::Saddle,
    cell,
    baseline_high,
    guided_high,
    reason,
    ridge_edges,
    ridge_path
);
schema!(
    crate::ridge_guided_source::RidgeGuidedSource,
    version,
    recipe,
    coordinate_version,
    width,
    height,
    threshold,
    material_rgb,
    background_ink,
    foreground_ink,
    bright_target_high,
    source_sha256,
    scalar_f64_sha256,
    guide_graph_sha256,
    baseline_original_segments_sha256,
    geometry_sha256,
    pixel_class_sha256,
    candidate_count,
    saddles,
    protected_regions,
    ring_count,
    boundary_segments
);

/// Root inline layout once + every owned Vec capacity and String capacity, with 64B/allocation metadata.
/// Only initialized Vec elements are followed; unused slots contain no live owned children.
/// The caller supplies the same parent/deadline as I/O/A8; no new whole-task window is created.
pub fn observe<W: Work>(
    doc: &Document,
    parent: &mut W,
    deadline: Instant,
    cancel: Option<&dyn Fn() -> bool>,
) -> R<Observation> {
    let root = size_of::<Document>() as u64;
    let mut c = Counter {
        parent,
        deadline,
        cancel,
        payload: root,
        allocations: 0,
        values: 0,
        work: 0,
    };
    c.tick(1)?;
    if root > CAP {
        return Err(Fatal::Resource("root inline cap"));
    }
    doc.extra(&mut c, 0)?;
    c.tick(1)?;
    let metadata = c
        .allocations
        .checked_mul(ALLOCATION_METADATA)
        .ok_or(Fatal::Resource("final metadata overflow"))?;
    let logical = c
        .payload
        .checked_add(metadata)
        .ok_or(Fatal::Resource("final logical overflow"))?;
    if logical > CAP {
        return Err(Fatal::Resource("final256MiB"));
    }
    // Last parent/deadline/cancel tick is the commit guard: no successful observation prefix.
    c.tick(1)?;
    Ok(Observation {
        root_inline_bytes: root,
        payload_bytes: c.payload,
        allocation_count: c.allocations,
        metadata_bytes: metadata,
        logical_bytes: logical,
        cap_bytes: CAP,
        visited_values: c.values,
        work_used: c.work,
        recipe: RECIPE,
        allocator_peak_proven: false,
        source_approved: false,
        quality_accepted: false,
    })
}
#[cfg(test)]
#[path = "measured_document_retained_tests.rs"]
mod tests;
