//! 新来源的首次保护精度候选；不改源几何、硬点或旧来源策略。
use crate::document::{Document, Options, SharedEdge};
use std::collections::BTreeSet;
pub(crate) struct Policy {
    enabled: bool,
    mandatory: BTreeSet<usize>,
}
impl Policy {
    pub(crate) fn new(doc: &Document, options: &Options) -> Result<Self, String> {
        crate::optional_budget::check()?;
        let enabled = doc.flat_profile.as_ref().is_some_and(|p| p.version == 6)
            && !options.protected_regions.is_empty();
        let mut mandatory = BTreeSet::new();
        if enabled {
            let profile = doc.flat_profile.as_ref().ok_or("首次来源6候选缺profile")?;
            let marker = profile
                .ridge_guided_source
                .as_ref()
                .ok_or("首次来源6候选缺真实marker")?;
            crate::ridge_guided_source::validate_bound(doc, marker)?;
            crate::document::validate(doc)?;
            mandatory =
                crate::micro_ring_guard::protected_micro_edges(doc, options.protect_details)?;
            if let Some(authority) = doc
                .flat_profile
                .as_ref()
                .and_then(|p| p.corner_authority.as_ref())
            {
                mandatory.extend(authority.edges.iter().map(|e| e.edge));
            }
        }
        Ok(Self { enabled, mandatory })
    }
    pub(crate) fn candidate_tolerance(
        &self,
        edge: &SharedEdge,
        options: &Options,
    ) -> Result<Option<f64>, String> {
        if !self.enabled || self.mandatory.contains(&edge.id) {
            return Ok(None);
        }
        if !edge.fit.tolerance.is_finite() || !(0.05..=2.).contains(&edge.fit.tolerance) {
            return Err("首次保护候选的原Fit容差不合法".into());
        }
        for pair in edge.source_points.windows(2) {
            crate::optional_budget::check()?;
            for region in &options.protected_regions {
                if crate::document::segment_meets_region(pair[0], pair[1], region) {
                    return Ok(Some(edge.fit.tolerance.min(options.tolerance).min(0.25)));
                }
            }
        }
        Ok(None)
    }
}
