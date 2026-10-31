//! 完整测量候选的类型隔离；几何、来源和画质仍待独立后验。
use crate::{BandProposal, Error, Options, background_lmeds, calibrated_whole, whole};
use ridge::gaussian::Work;
use serde::Serialize;

pub const VERSION: &str = "native-measured-candidates-whole-v1-white32";
pub const RESOURCE_RECIPE: &str = "whole-core32-white32-b512-measured-candidates-record256m-v1";
pub const MAX_WHITE_ISLANDS: usize = 32;
pub const PENDING_GEOMETRY: [&str; 10] = [
    "exact non-target intersection and tangency pending",
    "non-target hole containment and swallowing pending",
    "retired original island Gold domain and area pending",
    "complete source and Fit typed topology pending",
    "exact protection and micro-feature checks pending",
    "original RGBA full changed-support RGB forward pending",
    "original contour and confirmed-keypoint bounds pending",
    "mature R5 and per-ring area bounds pending",
    "physical width and design endpoints unapproved",
    "PNG replay and target-software visual review pending",
];

#[derive(Debug, Serialize)]
pub struct CandidatePolicy {
    pub version: u32,
    pub max_white_islands: usize,
    pub max_actual_source_plus_band_edges: usize,
    pub retained_byte_recipe: &'static str,
    pub bbox_is_exact_geometry: bool,
}
impl Default for CandidatePolicy {
    fn default() -> Self {
        Self {
            version: 1,
            max_white_islands: MAX_WHITE_ISLANDS,
            max_actual_source_plus_band_edges: 512,
            retained_byte_recipe: "8192-header-plus-chain8192-plus-all-edge-ids16-v1",
            bbox_is_exact_geometry: false,
        }
    }
}

#[derive(Debug)]
pub struct MeasuredCandidate {
    pub band_proposal: BandProposal,
    pub pending_geometry: [&'static str; 10],
    pub bbox_hits: Vec<usize>,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
}
#[derive(Debug)]
pub struct MeasuredCandidatesGenerated {
    pub calibrated: calibrated_whole::CalibratedGenerated,
    pub candidates: Vec<MeasuredCandidate>,
    pub candidate_estimated_bytes: u64,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
}
#[derive(Default)]
pub(crate) struct Sink {
    pub candidates: Vec<MeasuredCandidate>,
    pub bytes: u64,
}
/// 覆盖移动进候选的width输入/观察、band及Vec容量和全部bbox ID；不复制大Vec。
pub(crate) fn retained_bytes(chain: usize, edges: usize) -> Result<u64, Error> {
    (chain as u64)
        .checked_mul(8192)
        .and_then(|n| n.checked_add((edges as u64).checked_mul(16)?))
        .and_then(|n| n.checked_add(8192))
        .ok_or(Error::Header("measured candidate bytes overflow"))
}

pub fn generate_measured_candidates_whole<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
) -> Result<MeasuredCandidatesGenerated, Error> {
    let (calibrated, candidates, candidate_estimated_bytes) =
        calibrated_whole::generate_mode_inner(
            rgba,
            width,
            height,
            parent_json,
            options,
            parent,
            background_lmeds::Selection::ExactRgbFeasible,
            true,
        )?;
    if !calibrated.generated.proposals.is_empty()
        || calibrated
            .measurement_bytes
            .checked_add(calibrated.native_observations.estimated_bytes)
            .and_then(|n| n.checked_add(candidate_estimated_bytes))
            .is_none_or(|n| n > whole::MAX_OBSERVATION_BYTES)
    {
        return Err(Error::Header("isolated candidate output invariant"));
    }
    Ok(MeasuredCandidatesGenerated {
        calibrated,
        candidates,
        candidate_estimated_bytes,
        source_approved: false,
        physical_width_approved: false,
        design_endpoints_approved: false,
        quality_accepted: false,
    })
}

#[cfg(test)]
mod resource_controls {
    use super::*;
    #[test]
    fn candidate_bytes_share_preallocation_cap_and_never_leave_partial_sink() {
        let mut context = calibrated_whole::Context {
            candidate_sink: Some(Sink::default()),
            selection: background_lmeds::Selection::ExactRgbFeasible,
            rgba: &[],
            records: vec![],
            bytes: 0,
            native: whole::ObservationTotals::default(),
            borrowed: None,
        };
        let amount = retained_bytes(20, 4).unwrap();
        let temporary = 18_424 * 512 + 49 * 256;
        context.native.estimated_bytes = whole::MAX_OBSERVATION_BYTES - temporary - amount;
        let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
        assert_eq!(context.reserve_candidate(20, 4, &mut w).unwrap(), amount);
        context.candidate_sink.as_mut().unwrap().bytes = 1;
        assert!(context.reserve_candidate(20, 4, &mut w).is_err());
        assert!(
            context
                .candidate_sink
                .as_ref()
                .unwrap()
                .candidates
                .is_empty()
        );
        assert!(retained_bytes(usize::MAX, usize::MAX).is_err());
    }
}

pub struct BorrowedGenerated {
    pub generated: MeasuredCandidatesGenerated,
    pub retained: crate::borrowed_retained::Ledger,
    pub total_retained_recipe_bytes: u64,
}
/// 新显式常驻配方与绝对父deadline入口；不与旧native batch签名混同。
pub fn generate_measured_candidates_whole_borrowed<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
    external_retained_bytes: u64,
    deadline: std::time::Instant,
    cancel: Option<fn() -> bool>,
) -> Result<BorrowedGenerated, Error> {
    let ledger = crate::borrowed_retained::Ledger::new(external_retained_bytes)?;
    let (calibrated, candidates, candidate_estimated_bytes, retained) =
        calibrated_whole::generate_mode_inner_borrowed(
            rgba,
            width,
            height,
            parent_json,
            options,
            parent,
            background_lmeds::Selection::ExactRgbFeasible,
            true,
            Some((ledger, deadline, cancel)),
        )?;
    let retained = retained.ok_or(Error::Header("borrowed ledger missing"))?;
    let record_bytes = calibrated
        .measurement_bytes
        .checked_add(calibrated.native_observations.estimated_bytes)
        .and_then(|n| n.checked_add(candidate_estimated_bytes))
        .ok_or(Error::Header("borrowed returned records overflow"))?;
    let total_retained_recipe_bytes = crate::borrowed_retained::check(
        retained.external_bytes,
        retained.prepared_recipe_bytes,
        retained.processing_recipe_bytes,
        record_bytes,
    )?;
    parent.charge(1)?;
    if std::time::Instant::now() >= deadline || cancel.is_some_and(|f| f()) {
        return Err(Error::Resource(ridge::gaussian::Error::Resource(
            "borrowed final commit deadline/cancel",
        )));
    }
    Ok(BorrowedGenerated {
        generated: MeasuredCandidatesGenerated {
            calibrated,
            candidates,
            candidate_estimated_bytes,
            source_approved: false,
            physical_width_approved: false,
            design_endpoints_approved: false,
            quality_accepted: false,
        },
        retained,
        total_retained_recipe_bytes,
    })
}
