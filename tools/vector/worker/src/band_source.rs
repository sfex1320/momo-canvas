//! 来源7：原PNG→确定父来源→自动完整孤岛Union；不接收外部带。
use crate::document::{Document, Options};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use source7_ridge::gaussian::{self, Work};

pub const RECIPE: &str = "native-bright-island-band-source-v3-whole-lossless-wire";
pub(crate) use crate::flat_logo::BandSource;
fn digest(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
pub(crate) fn hash_source(doc: &Document, parent: bool) -> Result<String, String> {
    let mut v = serde_json::to_value(doc).map_err(|e| e.to_string())?;
    v.as_object_mut().ok_or("doc object")?.remove("generation");
    v.as_object_mut().unwrap().remove("fallbackEdges");
    if !parent {
        v.as_object_mut().unwrap().remove("flatProfile");
    }
    for e in v["edges"].as_array_mut().ok_or("edges")? {
        e.as_object_mut().ok_or("edge")?.remove("fit");
    }
    Ok(digest(&serde_json::to_vec(&v).map_err(|e| e.to_string())?))
}
impl Parent {
    fn tick(&mut self) -> Result<(), String> {
        self.charge(1).map_err(|e| format!("{e:?}"))
    }
}
struct Parent {
    used: u64,
    deadline: std::time::Instant,
}
impl Parent {
    fn new() -> Self {
        Self {
            used: 0,
            deadline: std::time::Instant::now() + std::time::Duration::from_secs(600),
        }
    }
}
impl Work for Parent {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        crate::optional_budget::check()
            .map_err(|_| gaussian::Error::Resource("source7 cancel/deadline"))?;
        self.used = self
            .used
            .checked_add(n)
            .ok_or(gaussian::Error::Resource("source7 parent overflow"))?;
        if self.used > bright_island_generator::whole::HARD_MAX
            || std::time::Instant::now() >= self.deadline
        {
            Err(gaussian::Error::Resource(
                "source7 whole parent capacity/deadline",
            ))
        } else {
            Ok(())
        }
    }
}
// 只对解码保留旧64M局部门；每次先进入同一个整图父账。
struct DecodeWork<'a> {
    parent: &'a mut Parent,
    local: &'a mut gaussian::Budget,
}
impl Work for DecodeWork<'_> {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.parent.charge(n)?;
        self.local.charge(n)
    }
}
struct Canonical<'a> {
    hash: Sha256,
    work: &'a mut Parent,
}
impl Canonical<'_> {
    fn u(&mut self, v: usize) -> Result<(), String> {
        self.work.tick()?;
        self.hash.update((v as u64).to_le_bytes());
        Ok(())
    }
    fn b(&mut self, v: bool) -> Result<(), String> {
        self.work.tick()?;
        self.hash.update([u8::from(v)]);
        Ok(())
    }
    fn f(&mut self, v: f64) -> Result<(), String> {
        if !v.is_finite() {
            return Err("来源6 guide非有限".into());
        }
        self.work.tick()?;
        self.hash.update(v.to_bits().to_le_bytes());
        Ok(())
    }
    fn text(&mut self, v: &str) -> Result<(), String> {
        if v.len() > 4096 {
            return Err("来源6 proof字符串超限".into());
        }
        self.u(v.len())?;
        for chunk in v.as_bytes().chunks(64) {
            self.work.tick()?;
            self.hash.update(chunk);
        }
        Ok(())
    }
    fn ids(&mut self, v: &[usize]) -> Result<(), String> {
        if v.len() > 400_000 {
            return Err("来源6 guide引用超限".into());
        }
        self.u(v.len())?;
        for &id in v {
            self.u(id)?;
        }
        Ok(())
    }
    fn edges(&mut self, v: &[[usize; 2]]) -> Result<(), String> {
        self.u(v.len())?;
        for e in v {
            self.u(e[0])?;
            self.u(e[1])?;
        }
        Ok(())
    }
    fn paths(&mut self, v: &[Vec<usize>]) -> Result<(), String> {
        self.u(v.len())?;
        for p in v {
            self.ids(p)?;
        }
        Ok(())
    }
}
fn guide_hash(batch: &source7_ridge::Batch, work: &mut Parent) -> Result<String, String> {
    if batch.raw.len() > 100_000 || batch.windows.len() > 4096 || batch.guide_edges.len() > 400_000
    {
        return Err("来源6 native batch header".into());
    }
    let mut c = Canonical {
        hash: Sha256::new(),
        work,
    };
    c.text(batch.version)?;
    c.u(batch.raw.len())?;
    for r in &batch.raw {
        c.u(r.id)?;
        for v in r.cell {
            c.u(v)?;
        }
        c.b(r.point.is_some())?;
        if let Some(p) = r.point {
            for v in p {
                c.f(v)?;
            }
        }
        for v in r.normal {
            c.f(v)?;
        }
        c.f(r.strength)?;
        for v in r.taylor {
            c.f(v)?;
        }
        c.b(r.root.is_some())?;
        if let Some(p) = &r.root {
            c.u(p.version as usize)?;
            c.text(p.recipe)?;
            c.b(p.unique_piecewise.is_some())?;
            if let Some(u) = &p.unique_piecewise {
                for sign in [u.root_bearing_half, u.root_free_half] {
                    c.work.tick()?;
                    c.hash.update(sign.to_le_bytes());
                }
                c.text(&u.junction_value)?;
                for sign in u.root_free.interval {
                    c.work.tick()?;
                    c.hash.update(sign.to_le_bytes());
                }
                c.work.tick()?;
                c.hash.update(u.root_free.expected_sign.to_le_bytes());
                for value in &u.root_free.endpoint_values {
                    c.text(value)?;
                }
                c.b(u.root_free.vertex.is_some())?;
                if let Some(vertex) = &u.root_free.vertex {
                    c.text(&vertex.position)?;
                    c.text(&vertex.value)?;
                    c.text(vertex.kind)?;
                }
                for slope in &u.bearing_slope_endpoints {
                    c.text(slope)?;
                }
            }
            c.b(p.supported)?;
            c.text(p.status)?;
            for row in &p.coefficients {
                for s in row {
                    c.text(s)?;
                }
            }
            c.b(p.strict_monotone)?;
            for v in p.signs {
                c.u((i16::from(v) + 1) as usize)?;
            }
            c.b(p.interval.is_some())?;
            if let Some(v) = &p.interval {
                for s in v {
                    c.text(s)?;
                }
            }
            c.b(p.world_box.is_some())?;
            if let Some(v) = &p.world_box {
                for row in v {
                    for s in row {
                        c.text(s)?;
                    }
                }
            }
            c.b(p.owner.is_some())?;
            if let Some(v) = p.owner {
                for x in v {
                    c.work.tick()?;
                    c.hash.update(x.to_le_bytes());
                }
            }
            for v in [p.offset, p.error_upper] {
                c.b(v.is_some())?;
                if let Some(v) = v {
                    for x in v {
                        c.f(x)?;
                    }
                }
            }
            c.b(p.directed.is_some())?;
            if let Some(v) = p.directed {
                for b in v {
                    c.b(b)?;
                }
            }
            c.u(p.iterations)?;
            c.u(p.maxbits as usize)?;
            c.u(p.operations as usize)?;
        }
    }
    c.u(batch.windows.len())?;
    for w in &batch.windows {
        for r in [w.core, w.window] {
            for x in r {
                c.u(x)?;
            }
        }
        c.ids(&w.raw_ids)?;
        for p in [
            &w.paths,
            &w.short_pieces,
            &w.unknown_original_paths,
            &w.prior_paths,
        ] {
            c.paths(p)?;
        }
        for e in [&w.edges, &w.guide_edges, &w.boundary_edges, &w.prior_edges] {
            c.edges(e)?;
        }
        c.u(w.consumption.len())?;
        for v in &w.consumption {
            c.u(v.at)?;
            c.ids(&v.eligible)?;
            c.u(v.chosen)?;
        }
        c.u(w.unknown_contacts.len())?;
        for v in &w.unknown_contacts {
            for x in v.points {
                c.u(x)?;
            }
            for x in v.paths {
                c.u(x)?;
            }
            for x in v.positions {
                c.u(x)?;
            }
            for b in v.endpoint_roles {
                c.b(b)?;
            }
            c.f(v.absolute_normal_dot)?;
        }
    }
    c.edges(&batch.guide_edges)?;
    for v in [
        batch.stats.scanned_cells,
        batch.stats.taylor_points,
        batch.stats.certified_points,
        batch.stats.unsupported_roots,
        batch.stats.unknown_successor_sides,
    ] {
        c.u(v)?;
    }
    c.text(batch.stats.closed_inference)?;
    c.work.tick()?;
    Ok(format!("{:x}", c.hash.finalize()))
}

pub(crate) fn validate_bound(doc: &Document, m: &BandSource) -> Result<(), String> {
    if m.version != 3
        || m.recipe != RECIPE
        || m.parent_recipe != "source4-verified-source-line-parent-v1"
        || m.generator_version != bright_island_generator::whole::VERSION
        || m.generator_lib_sha256
            != "955352af8cf0717803aa8fd3e288552008afb6ca5b853b8edcc70e8d03b65051"
        || !(3..=16).contains(&m.colors)
        || m.proposal_count == 0
        || m.proposal_count > 512
        || m.patches.len() != m.proposal_count
        || m.unknown_count > 100_000
        || m.old_face_to_new.len() > 20_000
        || m.old_edge_to_new.len() > 250_000
        || doc.width.saturating_mul(doc.height) > 8_000_000
    {
        return Err("来源7marker头/预算".into());
    }
    for h in [
        &m.source_sha256,
        &m.parent_source_sha256,
        &m.parent_bytes_sha256,
        &m.generator_sha256,
        &m.geometry_sha256,
    ] {
        if h.len() != 64 || !h.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("来源7hash头".into());
        }
    }
    if doc.source_hash.as_deref() != Some(&m.source_sha256)
        || hash_source(doc, false)? != m.geometry_sha256
    {
        return Err("来源7源图绑定".into());
    }
    valid_options(&m.options, doc.width, doc.height)?;
    validate_whole_metadata(doc, m)?;
    for patch in &m.patches {
        patch.finite(doc.width, doc.height)?;
    }
    if doc
        .flat_profile
        .as_ref()
        .is_none_or(|p| p.colors != m.colors)
    {
        return Err("来源7主体色身份".into());
    }
    Ok(())
}
// 无提案也返回已完成的严格父稿，让整图入口补完原后处理而不再描摹一次。
pub(crate) enum Attempt {
    Adopted(Document),
    NoProposal(Document),
}
// 保留既有重放/调用方的Option合同；无提案不授来源7身份。
pub(crate) fn create(
    bytes: &[u8],
    options: &Options,
    colors: usize,
) -> Result<Option<Document>, String> {
    match create_with_parent(bytes, options, colors)? {
        Attempt::Adopted(doc) => Ok(Some(doc)),
        Attempt::NoProposal(_) => Ok(None),
    }
}
pub(crate) fn create_with_parent(
    bytes: &[u8],
    options: &Options,
    colors: usize,
) -> Result<Attempt, String> {
    if bytes.len() < 29
        || bytes.len() > 96 * 1024 * 1024
        || &bytes[..8] != b"\x89PNG\r\n\x1a\n"
        || bytes[24] != 8
        || ![2, 6].contains(&bytes[25])
        || !(3..=16).contains(&colors)
    {
        return Err("来源7仅多色未锁定8bit opaque PNG".into());
    }
    let scope = crate::optional_budget::Scope::new(std::time::Duration::from_secs(600));
    let mut work = Parent::new();
    work.charge(1).map_err(|e| format!("{e:?}"))?;
    let w = u32::from_be_bytes(bytes[16..20].try_into().map_err(|_| "PNG宽头")?) as usize;
    let h = u32::from_be_bytes(bytes[20..24].try_into().map_err(|_| "PNG高头")?) as usize;
    if w == 0 || h == 0 || w > 16384 || h > 16384 || w.saturating_mul(h) > 8_000_000 {
        return Err("来源7尺寸预算".into());
    }
    valid_options(options, w, h)?;
    let rgba = {
        let mut local = gaussian::Budget::new(64_000_000, None).map_err(|e| format!("{e:?}"))?;
        let mut decode_work = DecodeWork {
            parent: &mut work,
            local: &mut local,
        };
        decode_rgba_with(bytes, w, h, &mut decode_work, |input| {
            image::load_from_memory(input)
                .map_err(|e| e.to_string())
                .map(|im| im.into_rgba8().into_raw())
        })?
    };
    // 原trace/Topo保持独立旧质量账；同父账预付整个输入和确定父结构准备。
    work.charge(
        (bytes.len() as u64)
            .checked_mul(8)
            .and_then(|n| n.checked_add((w * h) as u64 * 16))
            .ok_or("来源7父准备溢出")?,
    )
    .map_err(|e| format!("{e:?}"))?;
    let parent = crate::trace::band_parent(bytes, options, colors)?;
    crate::document::validate(&parent)?;
    if parent.flat_profile.as_ref().is_none_or(|p| p.version != 4) {
        return Ok(Attempt::NoProposal(parent));
    }
    let parent_source_sha256 = hash_source(&parent, true)?;
    let parent_bytes =
        serde_json::to_vec(&canonical_parent(parent.clone())?).map_err(|e| e.to_string())?;
    let regions = options
        .protected_regions
        .iter()
        .map(|r| bright_island_generator::Rect {
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
        })
        .collect::<Vec<_>>();
    let parent_work_before_whole = work.used;
    let whole = bright_island_generator::whole::generate_whole(
        &rgba,
        w,
        h,
        &parent_bytes,
        &bright_island_generator::Options {
            protected: &regions,
            protect_details: options.protect_details,
        },
        &mut work,
    )
    .map_err(|e| format!("来源7自动生成整事务拒绝：{e:?}"))?;
    let whole_plan: crate::flat_logo::BandWholePlan =
        serde_json::from_slice(&serde_json::to_vec(&whole.plan).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let observations: crate::flat_logo::BandWholeObservations = serde_json::from_slice(
        &serde_json::to_vec(&whole.observations).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let generated = whole.generated;
    if generated.proposals.is_empty() {
        return Ok(Attempt::NoProposal(parent));
    }
    let generator_sha256 = generated_hash(&generated, &mut work)?;
    let mut current = parent.clone();
    let mut face_map = (0..parent.faces.len()).collect::<Vec<_>>();
    let mut edge_map = (0..parent.edges.len()).map(Some).collect::<Vec<_>>();
    let mut patches = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    // 全部原ID按生成器确定顺序处理；冲突不静默选取其一。
    for g in &generated.proposals {
        for &id in &g.white_faces {
            if !seen.insert(id) {
                return Err("来源7重叠提案白岛身份冲突".into());
            }
        }
    }
    for g in &generated.proposals {
        work.charge(1).map_err(|e| format!("{e:?}"))?;
        let bytes = serde_json::to_vec(&partition_parent(&current)?).map_err(|e| e.to_string())?;
        let mut hook = |n: usize| {
            work.charge(n as u64)
                .map_err(|e| format!("来源7共享父账：{e:?}"))
        };
        let mut bwork = band_partition::Work::default();
        bwork.parent = Some(&mut hook);
        let frozen = band_partition::FrozenParentDoc::parse(&bytes, &mut bwork)?;
        let white = g
            .white_faces
            .iter()
            .map(|&id| face_map.get(id).copied().ok_or("来源7旧面映射"))
            .collect::<Result<Vec<_>, _>>()?;
        let gold = *face_map.get(g.parent_face).ok_or("来源7旧父面映射")?;
        let protected = options
            .protected_regions
            .iter()
            .map(|r| band_partition::Rect {
                x: r.x,
                y: r.y,
                width: r.width,
                height: r.height,
            })
            .collect::<Vec<_>>();
        let p =
            band_partition::propose(&frozen, gold, &white, &g.band_svg, &protected, &mut bwork)?;
        drop(bwork);
        drop(hook);
        let mut v = serde_json::to_value(&current).map_err(|e| e.to_string())?;
        v["edges"] = p.graph["edges"].clone();
        v["faces"] = p.graph["faces"].clone();
        let mut fresh = Vec::new();
        for (id, e) in v["edges"]
            .as_array_mut()
            .ok_or("来源7edges")?
            .iter_mut()
            .enumerate()
        {
            if e["fit"].is_null() {
                let pts: Vec<crate::Point> =
                    serde_json::from_value(e["sourcePoints"].clone()).map_err(|e| e.to_string())?;
                let fit = crate::preserve_polyline(&pts, options.tolerance.clamp(0.05, 2.))?;
                e["fit"] = serde_json::to_value(fit).map_err(|e| e.to_string())?;
                fresh.push(id);
            }
        }
        let fallback = current
            .fallback_edges
            .iter()
            .filter_map(|&id| p.old_edge_to_new.get(id).copied().flatten())
            .collect::<Vec<_>>();
        v["fallbackEdges"] = json!(fallback);
        let previous = current;
        current = serde_json::from_value(v).map_err(|e| format!("来源7新图类型：{e}"))?;
        // B2只量化退休源；确定Line输入不允许替换所有未退休的原Fit。
        for (old, mapped) in p.old_edge_to_new.iter().enumerate() {
            if let Some(new) = mapped {
                current.edges.get_mut(*new).ok_or("来源7Fit remap")?.fit =
                    previous.edges.get(old).ok_or("来源7old Fit")?.fit.clone();
            }
        }

        for id in &mut face_map {
            *id = *p.old_face_to_new.get(*id).ok_or("来源7复合面映射")?;
        }
        for id in &mut edge_map {
            if let Some(old) = *id {
                *id = p.old_edge_to_new.get(old).copied().flatten();
            }
        }
        patches.push(patch_dto(&p, &g.band_svg, &g.chain_raw_ids, &mut work)?);
        // 所有新Fit须实际拟合；失败不伪造零误差指标。
        let baseline = current.clone();
        let micro =
            crate::micro_ring_guard::protected_micro_edges(&baseline, options.protect_details)?;
        for id in fresh {
            if !micro.contains(&id) {
                current.edges[id].fit = crate::document::edge_fit_with_hard(
                    &current.edges[id].source_points,
                    options,
                    &[],
                )?;
            }
        }
        // 面/源ID在此新基线已经重建；只比较同一新图的Fit，不错配旧父环。
        for witness in crate::ring_area_rollback::changed_ring_witnesses(&baseline, &current)? {
            for id in witness.changed_edges {
                current.edges[id].fit = baseline.edges[id].fit.clone();
            }
        }
    }
    work.charge(1).map_err(|e| format!("{e:?}"))?;
    let marker = BandSource {
        version: 3,
        recipe: RECIPE.into(),
        parent_recipe: "source4-verified-source-line-parent-v1".into(),
        generator_version: generated.version.into(),
        generator_lib_sha256: "955352af8cf0717803aa8fd3e288552008afb6ca5b853b8edcc70e8d03b65051"
            .into(),
        whole_plan,
        whole_plan_sha256: whole.plan_sha256,
        generator_work_used: whole.work_used,
        parent_work_before_whole,
        parent_work_used: work.used,
        observations,
        source_sha256: digest(bytes),
        parent_source_sha256,
        parent_bytes_sha256: digest(&parent_bytes),
        generator_sha256,
        geometry_sha256: hash_source(&current, false)?,
        options: options.clone(),
        colors,
        proposal_count: patches.len(),
        unknown_count: generated.unknown.len() + generated.skipped.len(),
        patches,
        old_face_to_new: face_map,
        old_edge_to_new: edge_map,
    };
    let mut profile = crate::flat_logo::FlatProfile::new(colors)?;
    profile.version = 7;
    profile.band_source = Some(marker);
    current.flat_profile = Some(profile);
    current.source_boundary_fallback = None;
    crate::document::validate(&current)?;
    crate::topology::source_problem(&current).map_err(|e| e.message)?;
    // 所有Doc/Topo验收后再最后付费/取消；仅更新已界定的真实最终计数。
    work.charge(1).map_err(|e| format!("{e:?}"))?;
    current
        .flat_profile
        .as_mut()
        .and_then(|p| p.band_source.as_mut())
        .ok_or("来源7末提交marker")?
        .parent_work_used = work.used;
    drop(scope);
    Ok(Attempt::Adopted(current))
}
pub(crate) fn verify_source(doc: &Document, bytes: &[u8]) -> Result<(), String> {
    let m = doc
        .flat_profile
        .as_ref()
        .and_then(|p| p.band_source.as_ref())
        .ok_or("来源7缺marker")?;
    validate_bound(doc, m)?;
    if digest(bytes) != m.source_sha256 {
        return Err("来源7PNG身份".into());
    }
    let replay = create(bytes, &m.options, m.colors)?.ok_or("来源7已存提案不能重放")?;
    let other = replay
        .flat_profile
        .as_ref()
        .and_then(|p| p.band_source.as_ref())
        .ok_or("来源7重放marker")?;
    if serde_json::to_vec(m).map_err(|e| e.to_string())?
        != serde_json::to_vec(other).map_err(|e| e.to_string())?
        || hash_source(doc, false)? != hash_source(&replay, false)?
    {
        return Err("来源7原PNG自动重放不一致".into());
    }
    Ok(())
}
pub(crate) fn finish_local(
    base: &Document,
    mut next: Document,
    options: &Options,
) -> Result<Document, String> {
    let generation = next.generation;
    next.generation = base.generation;
    let witnesses = crate::ring_area_rollback::changed_ring_witnesses(base, &next)?;
    next.generation = generation;
    if !witnesses.is_empty() {
        for (e, b) in next.edges.iter_mut().zip(&base.edges) {
            crate::optional_budget::check()?;
            e.fit = b.fit.clone()
        }
        next.fallback_edges.clone_from(&base.fallback_edges);
    }
    crate::continuous_source::local_detail_guard(base, &next, options)?;
    crate::document::validate(&next)?;
    crate::optional_budget::check()?;
    Ok(next)
}

// 与固定原source同一几何，不携带可选Fit的运行时选择；Line指标仍真实measure。
pub(crate) fn canonical_parent(mut doc: Document) -> Result<Document, String> {
    crate::document::validate(&doc)?;
    for edge in &mut doc.edges {
        crate::optional_budget::check()?;
        edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
    }
    doc.generation = 0;
    doc.fallback_edges.clear();
    crate::document::validate(&doc)?;
    crate::optional_budget::check()?;
    Ok(doc)
}
// 头已在caller受限检查；这道独立接口仍先核长度/计费，再调用真实decoder。
pub(crate) fn decode_rgba_with<W: Work, F: FnOnce(&[u8]) -> Result<Vec<u8>, String>>(
    bytes: &[u8],
    w: usize,
    h: usize,
    work: &mut W,
    decoder: F,
) -> Result<Vec<u8>, String> {
    if bytes.len() > 96 * 1024 * 1024
        || w == 0
        || h == 0
        || w > 16384
        || h > 16384
        || w.checked_mul(h).is_none_or(|n| n > 8_000_000)
    {
        return Err("来源7解码头预算".into());
    }
    let pixels = w.checked_mul(h).ok_or("decode dimensions")?;
    let units = (pixels as u64)
        .checked_mul(5)
        .and_then(|n| n.checked_add(bytes.len() as u64))
        .and_then(|n| n.checked_add(1))
        .ok_or("decode work overflow")?;
    work.charge(units)
        .map_err(|e| format!("来源7解码预付拒绝：{e:?}"))?;
    let rgba = decoder(bytes)?;
    if rgba.len() != pixels.checked_mul(4).ok_or("decode allocation")?
        || rgba.chunks_exact(4).any(|p| p[3] != 255)
    {
        return Err("来源7解码尺寸或Alpha".into());
    }
    work.charge(1)
        .map_err(|e| format!("来源7解码末tick拒绝：{e:?}"))?;
    Ok(rgba)
}
impl Canonical<'_> {
    fn i64(&mut self, v: i64) -> Result<(), String> {
        self.work.tick()?;
        self.hash.update(v.to_le_bytes());
        Ok(())
    }
    fn u64(&mut self, v: u64) -> Result<(), String> {
        self.work.tick()?;
        self.hash.update(v.to_le_bytes());
        Ok(())
    }
    fn point(&mut self, p: [f64; 2]) -> Result<(), String> {
        self.f(p[0])?;
        self.f(p[1])
    }
    fn points(&mut self, p: &[[f64; 2]]) -> Result<(), String> {
        self.u(p.len())?;
        for &p in p {
            self.point(p)?;
        }
        Ok(())
    }
    fn json(&mut self, v: &Value) -> Result<(), String> {
        self.work.tick()?;
        match v {
            Value::Null => self.text("null"),
            Value::Bool(b) => {
                self.text("bool")?;
                self.b(*b)
            }
            Value::String(s) => {
                self.text("string")?;
                self.text(s)
            }
            Value::Number(n) => {
                if let Some(u) = n.as_u64() {
                    self.text("uint")?;
                    self.u64(u)
                } else if let Some(i) = n.as_i64() {
                    self.text("int")?;
                    self.i64(i)
                } else {
                    self.text("float")?;
                    self.f(n.as_f64().ok_or("JSON float")?)
                }
            }
            Value::Array(a) => {
                self.text("array")?;
                self.u(a.len())?;
                for v in a {
                    self.json(v)?;
                }
                Ok(())
            }
            Value::Object(m) => {
                self.text("object")?;
                self.u(m.len())?;
                for (k, v) in m {
                    self.text(k)?;
                    self.json(v)?;
                }
                Ok(())
            }
        }
    }
    fn input(&mut self, i: &bright_island_generator::WidthInput) -> Result<(), String> {
        self.u(i.raw_id)?;
        for v in i.gray25 {
            self.f(v)?;
        }
        for v in i.pixel_ids {
            self.u64(v)?;
        }
        for p in [i.origin, i.axis, i.normal] {
            self.point(p)?;
        }
        for v in i.background {
            self.f(v)?;
        }
        Ok(())
    }
    fn inputs(&mut self, v: &[bright_island_generator::WidthInput]) -> Result<(), String> {
        self.u(v.len())?;
        for i in v {
            self.input(i)?;
        }
        Ok(())
    }
    fn observations(
        &mut self,
        v: &[source7_width::Outcome<source7_width::Observation>],
    ) -> Result<(), String> {
        self.u(v.len())?;
        for o in v {
            match o {
                source7_width::Outcome::Unknown(u) => {
                    self.text("unknown")?;
                    self.u(u.reasons.len())?;
                    for s in &u.reasons {
                        self.text(s)?;
                    }
                    self.b(u.target_mass.is_some())?;
                    if let Some(v) = u.target_mass {
                        self.f(v)?;
                    }
                }
                source7_width::Outcome::Conditional(o) => {
                    self.text("conditional")?;
                    self.u64(o.point_id)?;
                    for v in o.pixel_ids {
                        self.u64(v)?;
                    }
                    for p in [o.origin, o.normal, o.axis] {
                        self.point(p)?;
                    }
                    for v in o.background {
                        self.f(v)?;
                    }
                    self.point(o.width_bracket)?;
                    for v in [o.width, o.target_mass, o.prediction.mass] {
                        self.f(v)?;
                    }
                    for v in o.prediction.values {
                        self.f(v)?;
                    }
                    for p in o.prediction.moments {
                        for v in p {
                            self.f(v)?;
                        }
                    }
                    for v in o.residuals {
                        self.f(v)?;
                    }
                    self.f(o.max_abs_residual)?;
                    self.u(o.bisection_steps as usize)?;
                }
            }
        }
        Ok(())
    }
    fn band(&mut self, b: &source7_width::Band) -> Result<(), String> {
        self.u(b.point_ids.len())?;
        for v in &b.point_ids {
            self.u64(*v)?;
        }
        self.points(&b.original_normals)?;
        self.points(&b.oriented_normals)?;
        self.u(b.flips.len())?;
        for v in &b.flips {
            self.b(*v)?;
        }
        self.points(&b.float_polygon)?;
        self.u(b.integer_polygon.len())?;
        for p in &b.integer_polygon {
            self.i64(p[0])?;
            self.i64(p[1])?;
        }
        self.f(b.max_coordinate_quantization_error)?;
        for v in b.artificial_caps {
            self.b(v)?;
        }
        self.b(b.quantized_model_only)
    }
}
fn generated_hash(
    g: &bright_island_generator::Generated,
    parent: &mut Parent,
) -> Result<String, String> {
    if g.islands.len() > 20_000
        || g.skipped.len() > 20_000
        || g.targets.len() > 4096
        || g.native_batches.len() > 128
        || g.native_group_targets.len() > 128
        || g.native_local_to_global.len() > 128
        || g.unknown.len() > 100_000
        || g.proposals.len() > 512
    {
        return Err("来源7完整canonical头预算".into());
    }
    // 首先完整编码所有原batch（含每个unsupported Proof）；不以merged替代原记录。
    let native_hashes = g
        .native_batches
        .iter()
        .map(|b| guide_hash(b, parent))
        .collect::<Result<Vec<_>, _>>()?;
    let merged = if let Some(b) = &g.batch {
        Some(guide_hash(b, parent)?)
    } else {
        None
    };
    let mut c = Canonical {
        hash: Sha256::new(),
        work: parent,
    };
    c.text("source7-complete-generated-whole-canonical-bits-v2")?;
    for s in [
        g.version,
        g.parent_bytes_sha256.as_str(),
        g.rgba_sha256.as_str(),
        g.declared_parent_source_hash.as_str(),
        g.style_sha256.as_str(),
    ] {
        c.text(s)?;
    }
    c.json(&g.style)?;
    c.b(g.protect_details)?;
    c.u(g.islands.len())?;
    for i in &g.islands {
        for n in [i.face, i.parent] {
            c.u(n)?;
        }
        c.points(&i.ring)?;
        c.ids(&i.source_edges)?;
        c.u(i.source_segments)?;
        for v in i.bbox {
            c.f(v)?;
        }
        for v in i.fill.into_iter().chain(i.parent_fill) {
            c.u(v as usize)?;
        }
        c.u(i.parent_hole)?;
    }
    c.u(g.skipped.len())?;
    for s in &g.skipped {
        c.u(s.face)?;
        c.text(s.reason)?;
    }
    c.u(g.targets.len())?;
    for p in &g.targets {
        c.u(p[0])?;
        c.u(p[1])?;
    }
    c.b(merged.is_some())?;
    if let Some(h) = merged {
        c.text(&h)?;
    }
    c.u(native_hashes.len())?;
    for h in native_hashes {
        c.text(&h)?;
    }
    c.u(g.native_group_targets.len())?;
    for group in &g.native_group_targets {
        c.u(group.len())?;
        for p in group {
            c.u(p[0])?;
            c.u(p[1])?;
        }
    }
    c.u(g.exact_duplicate_records)?;
    c.paths(&g.native_local_to_global)?;
    c.u(g.unknown.len())?;
    for u in &g.unknown {
        c.ids(&u.raw_ids)?;
        c.ids(&u.associated_white_faces)?;
        c.text(u.reason)?;
        c.inputs(&u.width_inputs)?;
        c.observations(&u.observations)?;
    }
    c.u(g.proposals.len())?;
    for p in &g.proposals {
        c.u(p.parent_face)?;
        c.ids(&p.white_faces)?;
        c.ids(&p.chain_raw_ids)?;
        c.inputs(&p.width_inputs)?;
        c.observations(&p.observations)?;
        c.band(&p.band_raw)?;
        c.points(&p.band_svg)?;
        c.u(p.conditional_assumptions.len())?;
        for s in &p.conditional_assumptions {
            c.text(s)?;
        }
    }
    c.b(g.source_approved)?;
    c.b(g.physical_width_approved)?;
    c.b(g.quality_accepted)?;
    c.work.tick()?;
    Ok(format!("{:x}", c.hash.finalize()))
}

// 私有未授来源结构输入；只有最终统一7 marker后才宣称Doc已验。
fn partition_parent(current: &Document) -> Result<Document, String> {
    let mut doc = current.clone();
    doc.flat_profile = None;
    doc.generation = 0;
    doc.fallback_edges.clear();
    for edge in &mut doc.edges {
        crate::optional_budget::check()?;
        edge.fit = crate::preserve_polyline(&edge.source_points, edge.fit.tolerance)?;
    }
    crate::topology::source_problem(&doc).map_err(|e| e.message)?;
    let conflicts = crate::topology::fitted_conflicts_and_rings(&doc).map_err(|e| e.message)?;
    if !conflicts.is_empty() {
        return Err("来源7未授来源结构Line图未过原拓扑".into());
    }
    Ok(doc)
}

// 仅DTO转换边界处理旧kernel的精确u64 Value；不能让其先经过JS Number。
fn patch_dto(
    p: &band_partition::Proposal,
    band: &[[f64; 2]],
    ids: &[usize],
    work: &mut Parent,
) -> Result<crate::flat_logo::BandPatch, String> {
    let segments = p
        .lineage
        .get("newSegments")
        .and_then(Value::as_array)
        .ok_or("来源7kernel lineage newSegments")?;
    if segments.len() > 250_000 {
        return Err("来源7DTO片段头预算".into());
    }
    work.charge(
        (segments.len() as u64)
            .checked_mul(8)
            .and_then(|n| n.checked_add(1))
            .ok_or("来源7DTO work overflow")?,
    )
    .map_err(|e| format!("{e:?}"))?;
    let mut lineage = p.lineage.clone();
    for segment in lineage["newSegments"]
        .as_array_mut()
        .ok_or("来源7DTO数组")?
    {
        let words = segment
            .get_mut("sourceBitset")
            .and_then(Value::as_array_mut)
            .ok_or("来源7DTO位集")?;
        if words.len() != 8 {
            return Err("来源7位集必须8个字".into());
        }
        for word in words {
            let value = word.as_u64().ok_or("来源7kernel位集必须精确u64")?;
            *word = json!(format!("{:016x}", value));
        }
    }
    serde_json::from_value(json!({"parentBytesSha256":p.parent_sha256,"retiredEdges":p.retired_edges,"retiredFaces":p.retired_faces,"lineage":lineage,"quantization":p.quantization,"bandSvg":band,"chainRawIds":ids,"oldFaceToNew":p.old_face_to_new,"oldEdgeToNew":p.old_edge_to_new})).map_err(|e|format!("来源7严格DTO：{e}"))
}

fn validate_whole_metadata(doc: &Document, m: &BandSource) -> Result<(), String> {
    use bright_island_generator::whole as w;
    let p = &m.whole_plan;
    let c = &p.counts;
    let counts = w::Counts {
        pixels: c.pixels,
        rgba_bytes: c.rgba_bytes,
        parent_bytes: c.parent_bytes,
        edges: c.edges,
        faces: c.faces,
        source_and_fit_points: c.source_and_fit_points,
        targets: c.targets,
        groups: c.groups,
    };
    if p.version != 1
        || p.resource_recipe != w::RESOURCE_RECIPE
        || p.generator_version != w::VERSION
        || p.native_version != source7_ridge::VERSION
        || p.width != doc.width
        || p.height != doc.height
        || c.pixels != (doc.width as u64) * (doc.height as u64)
        || p.parent_bytes_sha256 != m.parent_bytes_sha256
        || p.declared_parent_source_hash != m.source_sha256
        || p.capacity != w::capacity(&counts).map_err(|e| format!("{e:?}"))?
        || p.hard_max != w::HARD_MAX
        || p.max_seconds != 600
        || p.native_local_work != 64_000_000
        || p.native_local_seconds != 90
        || p.max_native_records != w::MAX_NATIVE_RECORDS
        || p.max_nested_units != w::MAX_OBSERVATION_UNITS
        || p.max_observation_bytes != w::MAX_OBSERVATION_BYTES
        || p.global_raw_cap != 100_000
        || p.global_guide_cap != 400_000
        || p.global_width_sample_cap != 100_000
        || p.preparation_work_before_plan > 64_000_000
        || m.generator_work_used > p.capacity
        || m.parent_work_before_whole
            .checked_add(m.generator_work_used)
            .is_none_or(|n| n > m.parent_work_used)
        || m.parent_work_used > w::HARD_MAX
        || m.observations.raw_records > w::MAX_NATIVE_RECORDS
        || m.observations.nested_units > w::MAX_OBSERVATION_UNITS
        || m.observations.estimated_bytes > w::MAX_OBSERVATION_BYTES
        || c.targets != p.targets.len() as u64
        || c.groups != p.groups.len() as u64
        || p.targets.len() > 4096
        || p.groups.len() > 128
    {
        return Err("来源7完整资源计划合同".into());
    }
    for h in [
        &p.rgba_sha256,
        &p.parent_bytes_sha256,
        &p.declared_parent_source_hash,
        &p.style_sha256,
        &p.options_sha256,
        &m.whole_plan_sha256,
    ] {
        if h.len() != 64
            || !h
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("来源7完整计划hash".into());
        }
    }
    if p.groups.iter().any(|g| g.is_empty() || g.len() > 32)
        || p.groups.concat() != p.targets
        || p.groups
            .iter()
            .take(p.groups.len().saturating_sub(1))
            .any(|g| g.len() != 32)
        || p.targets
            .windows(2)
            .any(|v| (v[0][1], v[0][0]) >= (v[1][1], v[1][0]))
        || p.targets
            .iter()
            .any(|t| t[0] >= p.width || t[1] >= p.height || t[0] % 16 != 0 || t[1] % 16 != 0)
    {
        return Err("来源7完整计划分组".into());
    }
    let bytes = serde_json::to_vec(p).map_err(|e| e.to_string())?;
    if bytes.len() > 262144 || digest(&bytes) != m.whole_plan_sha256 {
        return Err("来源7完整计划逐字段SHA".into());
    }
    Ok(())
}

// Source7 wire域单独收紧；原全局Options和其他来源行为保持。
pub(crate) fn valid_options(options: &Options, width: usize, height: usize) -> Result<(), String> {
    crate::document::band_valid_options(options, width, height)?;
    for r in &options.protected_regions {
        if [r.x, r.y, r.width, r.height]
            .into_iter()
            .any(|v| v == 0. && v.is_sign_negative())
        {
            return Err("来源7保护区域负零不能无损跨JS".into());
        }
    }
    Ok(())
}
