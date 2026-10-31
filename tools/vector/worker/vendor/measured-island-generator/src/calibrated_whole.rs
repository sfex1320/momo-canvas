//! 显式LMedS整图API；旧whole/generate数值路径和资源门保持。
use crate::{
    Error, Generated, Options, Policy, Shared, background_lmeds, complete_mode, prepare, whole,
};
use ridge::gaussian::Work;
use serde::Serialize;
use sha2::{Digest, Sha256};
pub const VERSION: &str = "native-bright-island-band-generator-calibrated-whole-v1-lmeds49";
pub const FEASIBLE_VERSION: &str = "native-bright-island-band-generator-feasible-whole-v1-lmeds49";
pub const FEASIBLE_RESOURCE_RECIPE: &str =
    "whole-fixed32-h8192m-600s-record256m-feasible-lmeds49-v1";
pub const RESOURCE_RECIPE: &str = "whole-fixed32-h8192m-600s-record256m-lmeds49-v1";
#[derive(Debug, Serialize)]
pub struct CalibratedPlan {
    pub version: u32,
    pub generator_version: &'static str,
    pub resource_recipe: &'static str,
    pub measurement_recipe: &'static str,
    pub base_plan: whole::WholePlan,
    pub base_plan_sha256: String,
    pub max_measurement_record_bytes: u64,
    pub max_transient_model_bytes: u64,
    pub combined_record_byte_cap: u64,
    pub native_local_work: u64,
    pub measurement_local_work: u64,
    pub measurement_local_seconds: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub measured_candidate_policy: Option<crate::measured_candidates::CandidatePolicy>,
}
#[derive(Debug)]
pub struct CalibratedGenerated {
    pub generated: Generated,
    pub plan: CalibratedPlan,
    pub plan_sha256: String,
    pub work_used: u64,
    pub native_observations: whole::ObservationTotals,
    pub measurements: Vec<background_lmeds::Record>,
    pub measurement_bytes: u64,
    pub source_approved: bool,
    pub physical_width_approved: bool,
    pub design_endpoints_approved: bool,
    pub quality_accepted: bool,
}
pub(crate) struct Context<'a> {
    pub candidate_sink: Option<crate::measured_candidates::Sink>,
    pub selection: background_lmeds::Selection,
    pub rgba: &'a [u8],
    pub records: Vec<background_lmeds::Record>,
    pub bytes: u64,
    pub native: whole::ObservationTotals,
    pub borrowed: Option<crate::borrowed_retained::Ledger>,
}
const TEMP_BYTES: u64 = 18_424 * 512 + 49 * 256;
impl Context<'_> {
    pub(crate) fn prepare_native<W: Work>(
        &mut self,
        batches: &[ridge::Batch],
        w: &mut W,
    ) -> Result<(), Error> {
        for b in batches {
            crate::merge::observe_batch(b, &mut self.native, w)?;
        }
        Ok(())
    }
    pub(crate) fn reserve<W: Work>(&mut self, w: &mut W) -> Result<(), Error> {
        w.charge(1)?;
        let total = self
            .native
            .estimated_bytes
            .checked_add(self.bytes)
            .and_then(|v| v.checked_add(self.candidate_sink.as_ref().map_or(0, |s| s.bytes)))
            .and_then(|v| v.checked_add(TEMP_BYTES))
            .and_then(|v| v.checked_add(background_lmeds::MAX_RECORD_BYTES))
            .ok_or(Error::Header("measurement record overflow"))?;
        if let Some(ledger) = self.borrowed.as_mut() {
            ledger.gate(total, 0)?;
        }
        if total > whole::MAX_OBSERVATION_BYTES {
            return Err(Error::Header("combined native/measurement/transient256MiB"));
        }
        Ok(())
    }
    pub(crate) fn reserve_candidate<W: Work>(
        &mut self,
        chain: usize,
        edges: usize,
        w: &mut W,
    ) -> Result<u64, Error> {
        let bytes = crate::measured_candidates::retained_bytes(chain, edges)?;
        w.charge(bytes)?;
        let current = self
            .candidate_sink
            .as_ref()
            .ok_or(Error::Header("candidate sink missing"))?;
        let total = self
            .native
            .estimated_bytes
            .checked_add(self.bytes)
            .and_then(|n| n.checked_add(current.bytes))
            .and_then(|n| n.checked_add(bytes))
            .and_then(|n| n.checked_add(TEMP_BYTES))
            .ok_or(Error::Header("candidate combined bytes overflow"))?;
        if let Some(ledger) = self.borrowed.as_mut() {
            ledger.gate(total, 0)?;
        }
        if total > whole::MAX_OBSERVATION_BYTES {
            return Err(Error::Header("combined native/measurement/candidate256MiB"));
        }
        Ok(bytes)
    }
    pub(crate) fn push<W: Work>(
        &mut self,
        r: background_lmeds::Record,
        w: &mut W,
    ) -> Result<(), Error> {
        w.charge(background_lmeds::MAX_RECORD_BYTES)?;
        let bytes =
            serde_json::to_vec(&r).map_err(|_| Error::Header("measurement serialization"))?;
        if bytes.len() as u64 > background_lmeds::MAX_RECORD_BYTES {
            return Err(Error::Header("measurement record byte cap"));
        }
        self.bytes = self
            .bytes
            .checked_add(background_lmeds::MAX_RECORD_BYTES)
            .ok_or(Error::Header("measurement bytes overflow"))?;
        if self
            .native
            .estimated_bytes
            .checked_add(self.bytes)
            .and_then(|v| v.checked_add(self.candidate_sink.as_ref().map_or(0, |s| s.bytes)))
            .is_none_or(|n| n > whole::MAX_OBSERVATION_BYTES)
        {
            return Err(Error::Header("combined measurement/native cap"));
        }
        if let Some(ledger) = self.borrowed.as_mut() {
            let retained = self
                .native
                .estimated_bytes
                .checked_add(self.bytes)
                .and_then(|n| n.checked_add(self.candidate_sink.as_ref().map_or(0, |s| s.bytes)))
                .ok_or(Error::Header("borrowed push overflow"))?;
            ledger.gate(retained, TEMP_BYTES)?;
        }
        self.records.push(r);
        Ok(())
    }
}
pub fn generate_calibrated_whole<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
) -> Result<CalibratedGenerated, Error> {
    generate_mode(
        rgba,
        width,
        height,
        parent_json,
        options,
        parent,
        background_lmeds::Selection::Unconstrained,
    )
}
pub fn generate_mode<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
    selection: background_lmeds::Selection,
) -> Result<CalibratedGenerated, Error> {
    let (generated, _, _) = generate_mode_inner(
        rgba,
        width,
        height,
        parent_json,
        options,
        parent,
        selection,
        false,
    )?;
    Ok(generated)
}
pub(crate) fn generate_mode_inner<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
    selection: background_lmeds::Selection,
    measured_only: bool,
) -> Result<
    (
        CalibratedGenerated,
        Vec<crate::measured_candidates::MeasuredCandidate>,
        u64,
    ),
    Error,
> {
    generate_mode_inner_borrowed(
        rgba,
        width,
        height,
        parent_json,
        options,
        parent,
        selection,
        measured_only,
        None,
    )
    .map(|(a, b, c, _)| (a, b, c))
}
pub(crate) fn generate_mode_inner_borrowed<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
    selection: background_lmeds::Selection,
    measured_only: bool,
    borrowed: Option<(
        crate::borrowed_retained::Ledger,
        std::time::Instant,
        Option<fn() -> bool>,
    )>,
) -> Result<
    (
        CalibratedGenerated,
        Vec<crate::measured_candidates::MeasuredCandidate>,
        u64,
        Option<crate::borrowed_retained::Ledger>,
    ),
    Error,
> {
    let (mut borrowed, mut work) = if let Some((mut ledger, deadline, cancel)) = borrowed {
        let pixels = (width as u64)
            .checked_mul(height as u64)
            .ok_or(Error::Header("borrowed pixels"))?;
        let minimum = (rgba.len() as u64)
            .checked_add(parent_json.len() as u64)
            .ok_or(Error::Header("borrowed input bytes"))?;
        if ledger.external_bytes < minimum {
            return Err(Error::Header("borrowed original inputs absent"));
        }
        let temporary = (parent_json.len() as u64)
            .checked_mul(12)
            .and_then(|n| n.checked_add(pixels.checked_mul(8)?))
            .and_then(|n| n.checked_add(2 * 1024 * 1024))
            .ok_or(Error::Header("borrowed prepare recipe"))?;
        ledger.gate(0, temporary)?;
        (
            Some(ledger),
            whole::WholeWork::borrowed(parent, deadline, cancel)?,
        )
    } else {
        (None, whole::WholeWork::new(parent, None))
    };
    let (prepared, base, base_hash) = {
        let mut prep = Shared {
            parent: &mut work,
            local: ridge::gaussian::Budget::new(64_000_000, None)?,
        };
        let prepared = prepare(rgba, width, height, parent_json, options, &mut prep)?;
        let used = prep.parent.used();
        let (plan, hash) = whole::plan(
            &prepared,
            width,
            height,
            parent_json.len(),
            options,
            used,
            &mut prep,
        )?;
        (prepared, plan, hash)
    };
    work.freeze_capacity(base.capacity)?;
    if let Some(ledger) = borrowed.as_mut() {
        ledger.prepared_recipe_bytes = base
            .counts
            .source_and_fit_points
            .checked_mul(192)
            .and_then(|n| n.checked_add((base.counts.edges + base.counts.faces).checked_mul(1024)?))
            .and_then(|n| n.checked_add(base.counts.pixels.checked_mul(8)?))
            .and_then(|n| n.checked_add(base.counts.targets.checked_mul(512)?))
            .and_then(|n| n.checked_add(2 * 1024 * 1024))
            .ok_or(Error::Header("borrowed prepared recipe"))?;
        ledger.gate(0, 2 * 262144)?;
    }
    let mut plan = CalibratedPlan {
        version: if measured_only {
            3
        } else if selection == background_lmeds::Selection::Unconstrained {
            1
        } else {
            2
        },
        generator_version: if measured_only {
            crate::measured_candidates::VERSION
        } else if selection == background_lmeds::Selection::Unconstrained {
            VERSION
        } else {
            FEASIBLE_VERSION
        },
        resource_recipe: if measured_only {
            crate::measured_candidates::RESOURCE_RECIPE
        } else if selection == background_lmeds::Selection::Unconstrained {
            RESOURCE_RECIPE
        } else {
            FEASIBLE_RESOURCE_RECIPE
        },
        measurement_recipe: if selection == background_lmeds::Selection::Unconstrained {
            background_lmeds::RECIPE
        } else {
            background_lmeds::FEASIBLE_RECIPE
        },
        base_plan: base,
        base_plan_sha256: base_hash,
        max_measurement_record_bytes: background_lmeds::MAX_RECORD_BYTES,
        max_transient_model_bytes: TEMP_BYTES,
        combined_record_byte_cap: whole::MAX_OBSERVATION_BYTES,
        native_local_work: 64_000_000,
        measurement_local_work: 64_000_000,
        measurement_local_seconds: 90,
        measured_candidate_policy: measured_only
            .then(crate::measured_candidates::CandidatePolicy::default),
    };
    if borrowed.is_some() {
        plan.version = 4;
        plan.generator_version = crate::borrowed_retained::RECIPE;
        plan.resource_recipe = crate::borrowed_retained::RECIPE;
    }
    work.charge(262144)?;
    let bytes =
        serde_json::to_vec(&plan).map_err(|_| Error::Header("calibrated plan serialize"))?;
    if bytes.len() > 262144 {
        return Err(Error::Header("calibrated plan size"));
    }
    work.charge(bytes.len() as u64 + 1)?;
    let hash = format!("{:x}", Sha256::digest(bytes));
    let mut context = Context {
        candidate_sink: measured_only.then(crate::measured_candidates::Sink::default),
        selection,
        rgba,
        records: vec![],
        bytes: 0,
        native: whole::ObservationTotals::default(),
        borrowed: None,
    };
    context.borrowed = borrowed;
    let mut generated = complete_mode(
        prepared,
        width,
        height,
        options,
        &mut work,
        Policy::Whole,
        Some(&mut context),
    )?;
    generated.version = if measured_only {
        crate::measured_candidates::VERSION
    } else if selection == background_lmeds::Selection::Unconstrained {
        VERSION
    } else {
        FEASIBLE_VERSION
    };
    if context.borrowed.is_some() {
        generated.version = crate::borrowed_retained::RECIPE;
    }
    let sink = context.candidate_sink.take().unwrap_or_default();
    work.charge(1)?;
    Ok((
        CalibratedGenerated {
            generated,
            plan,
            plan_sha256: hash,
            work_used: work.used(),
            native_observations: context.native,
            measurements: context.records,
            measurement_bytes: context.bytes,
            source_approved: false,
            physical_width_approved: false,
            design_endpoints_approved: false,
            quality_accepted: false,
        },
        sink.candidates,
        sink.bytes,
        context.borrowed,
    ))
}

#[cfg(test)]
mod resource_controls {
    use super::*;
    #[test]
    fn combined_native_retained_and_transient_cap_is_preallocation_gate() {
        let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
        let mut context = Context {
            candidate_sink: None,
            selection: background_lmeds::Selection::Unconstrained,
            rgba: &[],
            records: vec![],
            bytes: 0,
            native: whole::ObservationTotals::default(),
            borrowed: None,
        };
        context.native.estimated_bytes =
            whole::MAX_OBSERVATION_BYTES - TEMP_BYTES - background_lmeds::MAX_RECORD_BYTES;
        context.reserve(&mut w).unwrap();
        context.native.estimated_bytes += 1;
        assert!(context.reserve(&mut w).is_err());
        assert!(context.records.is_empty());
    }
}

pub fn generate_feasible_whole<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
) -> Result<CalibratedGenerated, Error> {
    generate_mode(
        rgba,
        width,
        height,
        parent_json,
        options,
        parent,
        background_lmeds::Selection::ExactRgbFeasible,
    )
}
