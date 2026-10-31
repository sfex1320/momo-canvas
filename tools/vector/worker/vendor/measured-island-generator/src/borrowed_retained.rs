//! 显式借用常驻账本的逻辑配方；不是allocator峰值证明。
use crate::{Error, whole};
use serde::Serialize;
pub const CAP: u64 = whole::MAX_OBSERVATION_BYTES;
pub const RECIPE: &str = "borrowed-retained-core1-group32-logical256m-v1";
pub const BATCH_VERSION: &str = "native-complete-single-core-group32-existing-edge-union-v1";
pub fn check(external: u64, prepared: u64, retained: u64, transient: u64) -> Result<u64, Error> {
    let total = external
        .checked_add(prepared)
        .and_then(|n| n.checked_add(retained))
        .and_then(|n| n.checked_add(transient))
        .ok_or(Error::Header("borrowed retained recipe overflow"))?;
    if total > CAP {
        return Err(Error::Header("borrowed retained shared256MiB"));
    }
    Ok(total)
}
#[derive(Debug, Clone, Serialize)]
pub struct Ledger {
    pub external_bytes: u64,
    pub prepared_recipe_bytes: u64,
    pub processing_recipe_bytes: u64,
    pub peak_recipe_bytes: u64,
    pub allocator_peak_proven: bool,
    pub recipe: &'static str,
    pub native_batch_cores: usize,
    pub logical_group_cores: usize,
}
impl Ledger {
    pub fn new(external_bytes: u64) -> Result<Self, Error> {
        check(external_bytes, 0, 0, 0)?;
        Ok(Self {
            external_bytes,
            prepared_recipe_bytes: 0,
            processing_recipe_bytes: 0,
            peak_recipe_bytes: external_bytes,
            allocator_peak_proven: false,
            recipe: RECIPE,
            native_batch_cores: 1,
            logical_group_cores: 32,
        })
    }
    pub(crate) fn gate(&mut self, retained: u64, transient: u64) -> Result<(), Error> {
        let fixed = self
            .prepared_recipe_bytes
            .checked_add(self.processing_recipe_bytes)
            .ok_or(Error::Header("borrowed fixed overflow"))?;
        let n = check(self.external_bytes, fixed, retained, transient)?;
        self.peak_recipe_bytes = self.peak_recipe_bytes.max(n);
        Ok(())
    }
}
/// 完整单core窗口32²；分数MAX_BITS2048，19条有界文本，每条两整数与符号/斜杠。
/// 文本容量按2倍计；每槽另付2048结构/树/追踪配方，cache按16 tile计。
/// 明确逻辑配方，非Rust allocator或操作系统物理峰值证明。
pub fn native_single_core_recipe(width: usize, height: usize) -> Result<u64, Error> {
    let tiles = (width as u64)
        .div_ceil(16)
        .checked_mul((height as u64).div_ceil(16))
        .ok_or(Error::Header("tile directory overflow"))?;
    let digits = (ridge::certified_cell::MAX_BITS * 30103).div_ceil(100000);
    let fraction_text = 2 * digits + 2;
    1024u64
        .checked_mul(19 * fraction_text * 2 + 2048)
        .and_then(|n| n.checked_add(16 * (8 * 256 * 8 + 8 * 4 * 8)))
        .and_then(|n| n.checked_add(tiles.checked_mul(16)?))
        .and_then(|n| n.checked_add(1024 * 1024))
        .ok_or(Error::Header("native recipe overflow"))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_retained_last_byte_and_overflow_reject() {
        assert_eq!(check(10, 20, 30, CAP - 60).unwrap(), CAP);
        assert!(check(10, 20, 30, CAP - 59).is_err());
        assert!(check(u64::MAX, 1, 0, 0).is_err());
    }
    #[test]
    fn native_phase_is_not_a_separate_256m_budget() {
        assert!(check(CAP - 100, 10, 20, 71).is_err());
    }
    #[test]
    fn candidate_preallocation_last_byte_is_shared_and_no_prefix() {
        let candidate = crate::measured_candidates::retained_bytes(20, 4).unwrap();
        let temp = 18_424 * 512 + 49 * 256;
        let mut c = crate::calibrated_whole::Context {
            candidate_sink: Some(crate::measured_candidates::Sink::default()),
            selection: crate::background_lmeds::Selection::ExactRgbFeasible,
            rgba: &[],
            records: vec![],
            bytes: 0,
            native: whole::ObservationTotals::default(),
            borrowed: Some(Ledger::new(CAP - temp - candidate).unwrap()),
        };
        let mut w = ridge::gaussian::Budget::new(64_000_000, None).unwrap();
        assert_eq!(c.reserve_candidate(20, 4, &mut w).unwrap(), candidate);
        c.borrowed.as_mut().unwrap().external_bytes += 1;
        assert!(c.reserve_candidate(20, 4, &mut w).is_err());
        assert!(c.candidate_sink.as_ref().unwrap().candidates.is_empty());
    }
}
