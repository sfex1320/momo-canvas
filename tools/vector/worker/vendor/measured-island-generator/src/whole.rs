//! 显式整图工程合同，不改变legacy或物理/质量门。
use crate::{Error, Generated, Options, Policy, Prepared, R, Shared, arr, complete, prepare};
use ridge::gaussian::{self, Work};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
pub const VERSION: &str = "native-bright-island-band-generator-whole-v1-core32";
pub const RESOURCE_RECIPE: &str = "whole-fixed32-h8192m-600s-record256m-v1";
pub const MERGED_VERSION: &str = "native-ridge-existing-edge-union-whole-core32-v1";
pub const HARD_MAX: u64 = 8_192_000_000;
pub const GROUP_CORES: usize = 32;
pub const MAX_GROUPS: usize = 128;
pub const MAX_NATIVE_RECORDS: u64 = 1_000_000;
pub const MAX_OBSERVATION_UNITS: u64 = 8_000_000;
pub const MAX_OBSERVATION_BYTES: u64 = 256 * 1024 * 1024;
#[derive(Debug, Default, Clone, Serialize)]
pub struct ObservationTotals {
    pub raw_records: u64,
    pub nested_units: u64,
    pub estimated_bytes: u64,
}
impl ObservationTotals {
    pub fn add(&mut self, r: u64, u: u64, b: u64) -> R<()> {
        let next = Self {
            raw_records: self
                .raw_records
                .checked_add(r)
                .ok_or(Error::Header("records overflow"))?,
            nested_units: self
                .nested_units
                .checked_add(u)
                .ok_or(Error::Header("units overflow"))?,
            estimated_bytes: self
                .estimated_bytes
                .checked_add(b)
                .ok_or(Error::Header("bytes overflow"))?,
        };
        if next.raw_records > MAX_NATIVE_RECORDS
            || next.nested_units > MAX_OBSERVATION_UNITS
            || next.estimated_bytes > MAX_OBSERVATION_BYTES
        {
            return Err(Error::Header("whole observations total cap"));
        }
        *self = next;
        Ok(())
    }
}
pub struct WholeWork<'a, W: Work> {
    parent: &'a mut W,
    used: u64,
    limit: u64,
    deadline: Instant,
    cancel: Option<fn() -> bool>,
}
impl<'a, W: Work> WholeWork<'a, W> {
    pub fn new(parent: &'a mut W, cancel: Option<fn() -> bool>) -> Self {
        Self {
            parent,
            used: 0,
            limit: HARD_MAX,
            deadline: Instant::now() + Duration::from_secs(600),
            cancel,
        }
    }
    pub(crate) fn borrowed(
        parent: &'a mut W,
        deadline: Instant,
        cancel: Option<fn() -> bool>,
    ) -> R<Self> {
        if deadline > Instant::now() + Duration::from_secs(600) {
            return Err(Error::Header("borrowed absolute deadline"));
        }
        Ok(Self {
            parent,
            used: 0,
            limit: HARD_MAX,
            deadline,
            cancel,
        })
    }
    pub fn used(&self) -> u64 {
        self.used
    }
    pub fn capacity(&self) -> u64 {
        self.limit
    }
    pub(crate) fn freeze_capacity(&mut self, n: u64) -> R<()> {
        if n > HARD_MAX || n < self.used {
            return Err(Error::Header("whole fixed capacity"));
        }
        self.limit = n;
        Ok(())
    }
}
impl<W: Work> Work for WholeWork<'_, W> {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.parent.charge(n)?;
        self.used = self
            .used
            .checked_add(n)
            .ok_or(gaussian::Error::Resource("whole overflow"))?;
        if self.used > self.limit
            || Instant::now() >= self.deadline
            || self.cancel.is_some_and(|f| f())
        {
            Err(gaussian::Error::Resource("whole capacity/deadline/cancel"))
        } else {
            Ok(())
        }
    }
}
#[derive(Debug, Clone, Serialize)]
pub struct Counts {
    pub pixels: u64,
    pub rgba_bytes: u64,
    pub parent_bytes: u64,
    pub edges: u64,
    pub faces: u64,
    pub source_and_fit_points: u64,
    pub targets: u64,
    pub groups: u64,
}
/// 有限消费容量，不是成功成本上界或CPU指令证明；不能按结果提高。
pub fn capacity(c: &Counts) -> R<u64> {
    if c.pixels == 0
        || c.pixels > 8_000_000
        || c.rgba_bytes
            != c.pixels
                .checked_mul(4)
                .ok_or(Error::Header("RGBA capacity"))?
        || c.parent_bytes > 64_000_000
        || c.edges > 40_000
        || c.faces > 20_000
        || c.source_and_fit_points > 2_000_000
        || c.targets > 4096
        || c.groups != (c.targets + 31) / 32
    {
        return Err(Error::Header("capacity headers"));
    }
    let mul = |a: u64, b: u64| a.checked_mul(b).ok_or(Error::Header("capacity multiply"));
    let mut sum = 0u64;
    let mut add = |n: u64| -> R<()> {
        sum = sum.checked_add(n).ok_or(Error::Header("capacity sum"))?;
        Ok(())
    };
    add(mul(
        c.rgba_bytes
            .checked_add(c.parent_bytes)
            .ok_or(Error::Header("input bytes"))?,
        8,
    )?)?;
    add(mul(c.pixels, 16)?)?;
    add(mul(c.source_and_fit_points, 128)?)?;
    add(mul(
        c.edges
            .checked_add(c.faces)
            .ok_or(Error::Header("structure counts"))?,
        512,
    )?)?;
    add(mul(c.groups, 64_000_000)?)?;
    add(64_000_000)?;
    let raw_bound = 100_000u64.min(mul(c.targets, 1024)?);
    add(mul(raw_bound, 336_896)?)?;
    add(mul(mul(raw_bound, c.source_and_fit_points)?, 32)?)?;
    Ok(sum.min(HARD_MAX))
}
pub fn canonical_groups<W: Work>(
    width: usize,
    height: usize,
    targets: &[[usize; 2]],
    w: &mut W,
) -> R<Vec<Vec<[usize; 2]>>> {
    w.charge(1)?;
    if width == 0
        || height == 0
        || width > 16384
        || height > 16384
        || width.checked_mul(height).is_none_or(|n| n > 8_000_000)
        || targets.len() > 4096
    {
        return Err(Error::Header("whole group header"));
    }
    let mut prev = None;
    for &[x, y] in targets {
        w.charge(1)?;
        let key = (y, x);
        if x >= width || y >= height || x % 16 != 0 || y % 16 != 0 || prev.is_some_and(|p| p >= key)
        {
            return Err(Error::Header("whole targets row-major canonical"));
        }
        prev = Some(key);
    }
    w.charge(targets.len() as u64 * 4 + 1)?;
    Ok(targets.chunks(GROUP_CORES).map(|x| x.to_vec()).collect())
}
#[derive(Debug, Clone, Serialize)]
pub struct WholePlan {
    pub version: u32,
    pub resource_recipe: &'static str,
    pub generator_version: &'static str,
    pub native_version: &'static str,
    pub rgba_sha256: String,
    pub parent_bytes_sha256: String,
    pub declared_parent_source_hash: String,
    pub style_sha256: String,
    pub options_sha256: String,
    pub width: usize,
    pub height: usize,
    pub counts: Counts,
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
#[derive(Debug)]
pub struct WholeGenerated {
    pub generated: Generated,
    pub plan: WholePlan,
    pub plan_sha256: String,
    pub work_used: u64,
    pub observations: ObservationTotals,
}
pub(crate) fn plan<W: Work>(
    p: &Prepared,
    width: usize,
    height: usize,
    parent_len: usize,
    options: &Options,
    prep_used: u64,
    w: &mut W,
) -> R<(WholePlan, String)> {
    let es = arr(&p.document["edges"])?;
    let fs = arr(&p.document["faces"])?;
    let mut points = 0u64;
    for e in es {
        w.charge(1)?;
        points = points
            .checked_add(arr(&e["sourcePoints"])?.len() as u64)
            .and_then(|n| n.checked_add(e["fit"]["segments"].as_array().map_or(0, Vec::len) as u64))
            .ok_or(Error::Header("plan point counts"))?;
    }
    let groups = canonical_groups(width, height, &p.out.targets, w)?;
    let counts = Counts {
        pixels: (width * height) as u64,
        rgba_bytes: (width * height * 4) as u64,
        parent_bytes: parent_len as u64,
        edges: es.len() as u64,
        faces: fs.len() as u64,
        source_and_fit_points: points,
        targets: p.out.targets.len() as u64,
        groups: groups.len() as u64,
    };
    let l = capacity(&counts)?;
    w.charge(options.protected.len() as u64 * 32 + 1024)?;
    let bits: Vec<[u64; 4]> = options
        .protected
        .iter()
        .map(|r| {
            [
                r.x.to_bits(),
                r.y.to_bits(),
                r.width.to_bits(),
                r.height.to_bits(),
            ]
        })
        .collect();
    let option_bytes = serde_json::to_vec(&(options.protect_details, bits))
        .map_err(|_| Error::Header("plan options"))?;
    w.charge(option_bytes.len() as u64 + 1)?;
    let plan = WholePlan {
        version: 1,
        resource_recipe: RESOURCE_RECIPE,
        generator_version: VERSION,
        native_version: ridge::VERSION,
        rgba_sha256: p.out.rgba_sha256.clone(),
        parent_bytes_sha256: p.out.parent_bytes_sha256.clone(),
        declared_parent_source_hash: p.out.declared_parent_source_hash.clone(),
        style_sha256: p.out.style_sha256.clone(),
        options_sha256: format!("{:x}", Sha256::digest(option_bytes)),
        width,
        height,
        counts,
        targets: p.out.targets.clone(),
        groups,
        capacity: l,
        hard_max: HARD_MAX,
        preparation_work_before_plan: prep_used,
        max_seconds: 600,
        native_local_work: 64_000_000,
        native_local_seconds: 90,
        max_native_records: MAX_NATIVE_RECORDS,
        max_nested_units: MAX_OBSERVATION_UNITS,
        max_observation_bytes: MAX_OBSERVATION_BYTES,
        global_raw_cap: ridge::MAX_POINTS,
        global_guide_cap: ridge::MAX_EDGES,
        global_width_sample_cap: ridge::MAX_POINTS,
    };
    // plan字节上限在序列化分配前预付，完整身份不混wall time。
    w.charge(262144)?;
    let bytes = serde_json::to_vec(&plan).map_err(|_| Error::Header("plan serialization"))?;
    if bytes.len() > 262144 {
        return Err(Error::Header("plan byte cap"));
    }
    w.charge(bytes.len() as u64 + 1)?;
    Ok((plan, format!("{:x}", Sha256::digest(bytes))))
}
pub fn generate_whole<W: Work>(
    rgba: &[u8],
    width: usize,
    height: usize,
    parent_json: &[u8],
    options: &Options,
    parent: &mut W,
) -> R<WholeGenerated> {
    let mut work = WholeWork::new(parent, None);
    let (prepared, plan, hash) = {
        let mut prep = Shared {
            parent: &mut work,
            local: gaussian::Budget::new(64_000_000, None)?,
        };
        let prepared = prepare(rgba, width, height, parent_json, options, &mut prep)?;
        let preparation_used = prep.parent.used();
        let (plan, hash) = plan(
            &prepared,
            width,
            height,
            parent_json.len(),
            options,
            preparation_used,
            &mut prep,
        )?;
        (prepared, plan, hash)
    };
    work.freeze_capacity(plan.capacity)?;
    let mut generated = complete(prepared, width, height, options, &mut work, Policy::Whole)?;
    generated.version = VERSION;
    let mut observations = ObservationTotals::default();
    for b in &generated.native_batches {
        crate::merge::observe_batch(b, &mut observations, &mut work)?;
    }
    work.charge(1)?;
    let used = work.used();
    Ok(WholeGenerated {
        generated,
        plan,
        plan_sha256: hash,
        work_used: used,
        observations,
    })
}
