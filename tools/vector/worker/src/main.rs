//! 由现有Tauri任务管理的有限子进程；不联网，不拥有图库或任务队列。
use momo_vector_worker::document::{Document, Options, export_svg, face_path, refit_local};
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::Path};

const VERSION: &str = "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review";
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request {
    operation: String,
    options: Options,
    #[serde(default)]
    locked_palette: Vec<String>,
    #[serde(default)]
    flat_colors: Option<usize>,
    #[serde(default)]
    continuous_material_source: bool,
    #[serde(default)]
    ridge_guided_source: bool,
    #[serde(default)]
    band_guided_source: bool,
    #[serde(default)]
    selected_faces: Vec<usize>,
    #[serde(default)]
    document: Option<Document>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Object {
    id: String,
    tag: &'static str,
    path: String,
    fill: String,
    fill_rule: &'static str,
    opacity: f64,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Output {
    engine_version: &'static str,
    width: usize,
    height: usize,
    svg: String,
    objects: Vec<Object>,
    document: Document,
    quality: Quality,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Quality {
    status: &'static str,
    profile: &'static str,
    max_measured_boundary_error: f64,
    sampling_step: f64,
    issues: Vec<Issue>,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Issue {
    code: &'static str,
    message: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    object_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bounds: Option<Bounds>,
}
#[derive(Serialize)]
struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}
fn source_repair_issue(
    document: &Document,
    edge_id: usize,
    original_points: &[momo_vector_worker::Point],
) -> Issue {
    let edge = &document.edges[edge_id];
    let mut bounds = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    for p in edge.source_points.iter().chain(original_points) {
        bounds[0] = bounds[0].min(p.x);
        bounds[1] = bounds[1].min(p.y);
        bounds[2] = bounds[2].max(p.x);
        bounds[3] = bounds[3].max(p.y);
    }
    Issue {
        code: "flat-logo-local-measurement-backoff",
        message: "此范围内的冲突边在0.5源像素以内回退测量（保护范围至多0.25）；原测量及位移记录在flatProfile.sourceRepairs，仍需对照原图检查",
        object_id: edge.left.or(edge.right).map(|id| format!("face-{id}")),
        bounds: Some(Bounds {
            x: bounds[0],
            y: bounds[1],
            width: (bounds[2] - bounds[0]).max(1.),
            height: (bounds[3] - bounds[1]).max(1.),
        }),
    }
}
fn read_bounded(path: &Path, max: u64) -> Result<Vec<u8>, String> {
    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > max {
        return Err("任务文件超过预算或不是普通文件".into());
    }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > max {
        return Err("任务文件读取期间超过预算".into());
    }
    Ok(bytes)
}
// CLI旧trace所有者在后置Scope存活，按真实capacity计入保守账；无来源授权。
fn plus(a: u64, b: u64) -> Result<u64, String> {
    a.checked_add(b).ok_or("标准CLI容量账溢出".into())
}
fn vec_bytes<T>(capacity: usize) -> Result<u64, String> {
    (capacity as u64)
        .checked_mul(std::mem::size_of::<T>() as u64)
        .and_then(|n| n.checked_add(64))
        .ok_or("标准CLI容量账溢出".into())
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BorrowedOutput<'a> {
    engine_version: &'static str,
    width: usize,
    height: usize,
    svg: &'a str,
    objects: &'a [Object],
    document: &'a Document,
    quality: &'a Quality,
}
fn run() -> Result<(), String> {
    // 从任务入口继承绝对期限；trace耗时不能在formatter入口重置。
    let task_deadline = std::time::Instant::now() + std::time::Duration::from_secs(590);
    let args: Vec<_> = std::env::args_os().collect();
    if args.len() == 2 && args[1] == "--capabilities" {
        println!(
            "{}",
            serde_json::json!({"verifiedSource6Representation":{"enabled":cfg!(feature="verified-source6-cli"),"recipe":"strict-source6-two-material-overlay-v2","postTraceBudgetTakeover":cfg!(feature="verified-source6-cli"),"source8Approved":false,"qualityStatus":"NEEDS_REVIEW"},"continuousMaterialSource":true,"flatProfileVersion":5,"ridgeGuidedSource":{"profileVersion":6,"markerVersion":2,"rootRecipe":"native-certified-root-piecewise-unique-v3","recipe":"native-two-material-ridge-guided-ms-v2"},"bandGuidedSource":{"profileVersion":7,"markerVersion":3,"recipe":"native-bright-island-band-source-v3-whole-lossless-wire"}})
        );
        return Ok(());
    }
    if args.len() == 2 && args[1] == "--version" {
        println!("{VERSION}");
        return Ok(());
    }
    if args.len() != 4 {
        return Err("用法：momo-vector-worker <原图> <任务JSON> <产物JSON>".into());
    }
    let bytes = read_bounded(Path::new(&args[1]), 96 * 1024 * 1024)?;
    let request: Request =
        serde_json::from_slice(&read_bounded(Path::new(&args[2]), 64 * 1024 * 1024)?)
            .map_err(|e| format!("任务JSON不合法：{e}"))?;
    if request.flat_colors.is_some_and(|n| !(2..=16).contains(&n)) {
        return Err("平面主体色数必须为2..16（含背景）".into());
    }
    if request.continuous_material_source
        && (request.operation != "trace" || request.flat_colors.is_none())
    {
        return Err("连续材质来源能力仅用于显式平面整图请求".into());
    }
    if request.ridge_guided_source
        && (request.operation != "trace"
            || request.flat_colors != Some(2)
            || !request.locked_palette.is_empty()
            || request.continuous_material_source)
    {
        return Err("来源6仅trace/flat2/未锁色且与旧source5开关互斥".into());
    }
    if request.band_guided_source
        && (request.operation != "trace"
            || request.flat_colors.is_none_or(|n| !(3..=16).contains(&n))
            || !request.locked_palette.is_empty()
            || request.ridge_guided_source
            || request.continuous_material_source)
    {
        return Err("来源7仅多色未锁PNG整图且来源互斥".into());
    }
    let mut request_existing = std::mem::size_of::<Request>() as u64;
    request_existing = plus(request_existing, request.operation.capacity() as u64 + 64)?;
    request_existing = plus(
        request_existing,
        vec_bytes::<String>(request.locked_palette.capacity())?,
    )?;
    for a in &request.locked_palette {
        request_existing = plus(request_existing, a.capacity() as u64 + 64)?;
    }
    request_existing = plus(
        request_existing,
        vec_bytes::<usize>(request.selected_faces.capacity())?,
    )?;
    request_existing = plus(
        request_existing,
        vec_bytes::<momo_vector_worker::Region>(request.options.protected_regions.capacity())?,
    )?;
    request_existing = plus(
        request_existing,
        vec_bytes::<std::ffi::OsString>(args.capacity())?,
    )?;
    for a in &args {
        request_existing = plus(request_existing, a.capacity() as u64 + 64)?;
    }
    let mut ridge_rejection = None;
    let mut continuous_rejection = None;
    let mut local_candidate_not_adopted = false;
    let document = match request.operation.as_str() {
        "trace" => {
            if request.document.is_some() || !request.selected_faces.is_empty() {
                return Err("整图请求不接收旧文档/局部选择".into());
            }
            if let Some(colors) = request.flat_colors {
                if request.band_guided_source {
                    momo_vector_worker::trace::trace_band_logo(&bytes, &request.options, colors)?
                } else if request.ridge_guided_source {
                    let (doc, reason) = momo_vector_worker::trace::trace_ridge_guided_logo(
                        &bytes,
                        &request.options,
                        &request.locked_palette,
                        colors,
                    )?;
                    ridge_rejection = reason;
                    doc
                } else if request.continuous_material_source {
                    let (doc, reason) = momo_vector_worker::trace::trace_continuous_logo(
                        &bytes,
                        &request.options,
                        &request.locked_palette,
                        colors,
                    )?;
                    continuous_rejection = reason;
                    doc
                } else {
                    momo_vector_worker::trace::trace_flat_logo(
                        &bytes,
                        &request.options,
                        &request.locked_palette,
                        colors,
                    )?
                }
            } else {
                momo_vector_worker::trace::trace(&bytes, &request.options, &request.locked_palette)?
            }
        }
        "refit" => {
            if !request.locked_palette.is_empty() {
                return Err("局部重算锁定已有填充，不允许全图色板变更".into());
            }
            let document = request.document.ok_or("局部重算缺少权威文档")?;
            if request.flat_colors.is_some()
                && request.flat_colors != document.flat_profile.as_ref().map(|p| p.colors)
            {
                return Err("局部重算主体色数必须与原文档一致；更改分区请整图重建".into());
            }
            momo_vector_worker::trace::verify_source(&document, &bytes)?;
            let next = refit_local(&document, &request.selected_faces, &request.options)?;
            local_candidate_not_adopted =
                document
                    .flat_profile
                    .as_ref()
                    .is_some_and(|p| p.version == 6)
                    && document.edges.len() == next.edges.len()
                    && document.edges.iter().zip(&next.edges).all(|(a, b)| {
                        a.fit.start == b.fit.start && a.fit.segments == b.fit.segments
                    });
            next
        }
        _ => return Err("未知矢量任务操作".into()),
    };
    let verified_source6 = cfg!(feature = "verified-source6-cli")
        && document
            .flat_profile
            .as_ref()
            .is_some_and(|p| p.version == 6);
    let svg = if verified_source6 {
        String::new()
    } else {
        export_svg(&document)?
    };
    let objects = document
        .faces
        .iter()
        .filter(|face| face.opacity > 0.)
        .map(|face| {
            Ok(Object {
                id: format!("face-{}", face.id),
                tag: "path",
                path: face_path(&document, face)?,
                fill: face.fill.clone(),
                fill_rule: "evenodd",
                opacity: face.opacity,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    let max_error = document
        .edges
        .iter()
        .map(|e| e.fit.max_error)
        .fold(0., f64::max);
    let step = document
        .edges
        .iter()
        .map(|e| e.fit.sampling_step)
        .fold(0., f64::max);
    let fallback_count = document.fallback_edges.len();
    let mut issues = vec![
        Issue {
            code: "source-structure-unverified",
            message: "拟合误差相对测量边界；原图分区、小结构、黄金关键点和目标设计软件仍须复核，不能视作flat_strict_v1通过",
            ..Issue::default()
        },
        Issue {
            code: "icc-conversion-unverified",
            message: "上游解码器在支持范围内转换ICC；本次ICC来源/转换支持范围尚未独立核验，带色彩配置的输入需复核",
            ..Issue::default()
        },
    ];
    if local_candidate_not_adopted {
        issues.push(Issue {
            code: "ridge-local-candidate-not-adopted",
            message: "局部候选未采用，保留已有路径；本轮未证明路径改善",
            ..Issue::default()
        });
    }
    if ridge_rejection.is_some() {
        issues.push(Issue {
            code: "ridge-guided-source-rejected",
            message: "原生ridge来源6不支持，已保留原路径候选；不能视为细线/设计结构恢复通过",
            ..Issue::default()
        });
    }
    if request.band_guided_source
        && document
            .flat_profile
            .as_ref()
            .is_none_or(|p| p.version != 7)
    {
        issues.push(Issue {
            code: "conditional-band-source-unsupported",
            message: "自动完整白岛带未形成可用提案，本次保留原来源；没有补接未知细线",
            ..Issue::default()
        });
    }
    if continuous_rejection.is_some() {
        issues.push(Issue{code:"continuous-material-source-rejected",message:"本次连续材质新来源未采用，已保留原来源；具体拒绝记录随本任务stderr保留，不能视为新源或细节修复通过",..Issue::default()});
    }
    if fallback_count > 0 {
        issues.push(Issue{code:"original-polyline-fallback",message:"部分边曾保留测量折线，随后已尝试保形减点；未通过完整复核的优化会撤回，请检查标记范围的路径",..Issue::default()});
    }
    if document.source_boundary_fallback.is_some() {
        issues.push(Issue {
            code: "source-pixel-grid-fallback",
            message: "细化边界未通过拓扑复核，已保留原始像素标签边界；原尺寸、颜色和区域保留，但可能有像素台阶，需检查关键轮廓，不代表亚像素优化通过",
            ..Issue::default()
        });
    }
    if let Some(profile) = &document.flat_profile {
        if profile.version == 7 {
            issues.push(Issue{code:"conditional-island-band-source",message:"原PNG自动检测与条件宽度观察后的完整白岛Union共享源；原白岛鼓包及窗口人工端帽保留，不是物理线宽、真实端点或整图质量证明",..Issue::default()});
        }
        if profile.version == 6 {
            issues.push(Issue{code:"native-ridge-guided-source",message:"原生灰度ridge只为原四交点单元提供条件配对；像素中心类别/原交点与保护快照已重放，非物理线宽/真实孔或设计意图证明，仍需对照原图",..Issue::default()});
        }
        if profile.continuous_source.is_some() {
            issues.push(Issue{code:"continuous-material-center-ms-source",message:"使用用户显式flat2两主色量化候选的固定0.5连续分界，已独立重放像素中心/节点/孔洞；第三种设计色可能被合并，不证明原图仅两种真实材质或物理Alpha，微环保护相对本新源，仍须独立原图与目标软件验收",..Issue::default()});
        }
        if profile.pin_roundoff.is_some() {
            issues.push(Issue{code:"flat-logo-pin-numeric-projection",message:"部分接点候选有极小数值过冲，另作有限数值投影后通过原严格门；原最大值、采用位移及修正量保留在文档中",..Issue::default()});
        }
        if let Some(authority) = &profile.corner_authority {
            for recovery in &authority.edges {
                let c = if authority.version == 2 {
                    momo_vector_worker::corner_coverage::view(
                        &authority.local_reports[recovery.report],
                        recovery.candidate,
                    )?
                } else {
                    authority.reports[recovery.report].candidates[recovery.candidate].clone()
                };
                issues.push(Issue{code:"coverage-corner-recovery",message:"此尖角按原像素覆盖率、两组边臂和圆角反例复核恢复；仍为实验测量，需放大对照原图",object_id:document.edges[recovery.edge].left.map(|id|format!("face-{id}")),bounds:Some(Bounds{x:(c.tip.x-8.).max(0.),y:(c.tip.y-8.).max(0.),width:16.,height:16.})});
            }
        }
        if profile.source_measurement.is_some() {
            issues.push(Issue{code:"protected-png-source-measurement",message:"细线连续性组图后、尖角恢复前的基础测量源相对该组图raw最多移动0.5源像素（保护边0.25）；细线连接及后续局部尖角由各自独立证据约束，不属于此累计界。最终Fit相对修订测量边界按原容差验收，仍须对照原图",..Issue::default()});
        }
        issues.push(Issue{code:"flat-logo-source-profile",message:"主体色分区使用原尺寸混合像素测量，不保留纹理为设计色块；不代表语义重绘或原设计真值恢复，仍须检查细线和尖角",..Issue::default()});
        if let Some(a) = &profile.continuity_authority {
            if a.candidate_count.is_some_and(|n| n > a.patches.len()) {
                issues.push(Issue{code:"conditional-material-coverage-incomplete",message:"局部连续性候选超过本轮512窗口预算；未覆盖范围保留原连接，不能视为全部细线已检查",..Issue::default()});
            }
            issues.push(Issue{code:"conditional-material-continuity",message:"局部连接仅为原RGB与隔离纯材质范围内的两材质条件假设；合并的同墨色面用原色板统一平色并移除材质微差，未知未连接；替换范围触及原接点或新锚点时保守拒绝，不证明语义唯一或细节全恢复，请放大对照原图",..Issue::default()});
            if a.patches
                .iter()
                .flat_map(|p| &p.hypotheses)
                .any(|h| h.certificate == "bounded-feasible-unproven-optimality")
            {
                issues.push(Issue{code:"bounded-feasible-unproven-optimality",message:"部分条件连接使用有限训练搜索后的可行参数；原收敛或内部预算失败状态保留，完整RGB和独立留出已复核，但未证明最优",..Issue::default()});
            }
        }
        if profile.pinned_samples > 0 {
            issues.push(Issue{code:"flat-logo-contact-pins",message:"保留了原标签既有接点及端点；数量和最大测量位移记录在flatProfile，原像素接触不等于原设计关键点已验证",..Issue::default()});
        }
        for repair in &profile.source_repairs {
            issues.push(source_repair_issue(
                &document,
                repair.edge,
                &repair.original_points,
            ));
        }
    }
    let quality_profile = if document
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 7)
    {
        "native-bright-island-band-source-v3-whole-lossless-wire"
    } else if document
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 6)
    {
        "native-two-material-ridge-guided-ms-v2"
    } else if document
        .flat_profile
        .as_ref()
        .is_some_and(|p| p.version == 5)
    {
        "continuous-material-center-ms-v1"
    } else if document.flat_profile.is_some() {
        "flat-logo-measured-v2"
    } else {
        "measured-shared-boundary-v1"
    };
    if verified_source6 {
        eprintln!("来源6内部诊断：输出Scope于trace之后接管；未授Source8或画质批准");
        issues.push(Issue {
            code: "source6-verified-render-representation-unapproved",
            message: "已保留主体原路径，请对照原图检查细线、小孔和尖端。",
            ..Issue::default()
        });
        issues.push(Issue {
            code: "source6-background-domain-expanded",
            message: "背景作为整图底层绘制；原背景对象和路径仍保留，可分别选择和局部重算。",
            object_id: Some("face-0".into()),
            ..Issue::default()
        });
        issues.push(Issue {
            code: "source6-output-budget-post-trace",
            message: "全部原对象均可选择；发现细节不符时，可按原对象局部重算。",
            ..Issue::default()
        });
    }
    let quality = Quality {
        status: "NEEDS_REVIEW",
        profile: quality_profile,
        max_measured_boundary_error: max_error,
        sampling_step: step,
        issues,
    };
    #[cfg(feature = "verified-source6-cli")]
    if verified_source6 {
        let mut extra = plus(request_existing, vec_bytes::<Object>(objects.capacity())?)?;
        for o in &objects {
            for a in [&o.id, &o.path, &o.fill] {
                extra = plus(extra, a.capacity() as u64 + 64)?;
            }
        }
        extra = plus(extra, std::mem::size_of::<Quality>() as u64)?;
        extra = plus(extra, vec_bytes::<Issue>(quality.issues.capacity())?)?;
        for i in &quality.issues {
            if let Some(a) = &i.object_id {
                extra = plus(extra, a.capacity() as u64 + 64)?;
            }
        }
        for a in [&ridge_rejection, &continuous_rejection] {
            if let Some(v) = a {
                extra = plus(extra, v.capacity() as u64 + 64)?;
            }
        }
        let output = Path::new(&args[3]);
        momo_vector_worker::source6_output_cli::publish(
            &bytes,
            &document,
            extra,
            task_deadline,
            output,
            |verified_svg, scope, part, staged| {
                let borrowed = BorrowedOutput {
                    engine_version: VERSION,
                    width: document.width,
                    height: document.height,
                    svg: verified_svg,
                    objects: &objects,
                    document: &document,
                    quality: &quality,
                };
                momo_vector_worker::measured_pipeline_io::write_evidence(
                    part,
                    staged,
                    scope,
                    64 * 1024 * 1024,
                    |e| e.json(&borrowed),
                )
                .map(|_| ())
            },
        )
        .map_err(|e| format!("来源6严格输出表示被拒绝，原文档/原候选未覆盖：{e:?}"))?;
        return Ok(());
    }
    let out = Output {
        engine_version: VERSION,
        width: document.width,
        height: document.height,
        svg,
        objects,
        document,
        quality,
    };
    let encoded = serde_json::to_vec(&out).map_err(|e| e.to_string())?;
    if encoded.len() > 64 * 1024 * 1024 {
        return Err("完整矢量文档超过输出预算".into());
    }
    let output = Path::new(&args[3]);
    let temporary = output.with_extension("json.partial");
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temporary)
        .map_err(|e| e.to_string())?;
    file.write_all(&encoded)
        .and_then(|_| file.sync_all())
        .map_err(|e| e.to_string())?;
    drop(file);
    fs::rename(&temporary, output).map_err(|e| e.to_string())?;
    Ok(())
}
fn main() {
    if let Err(error) = run() {
        eprintln!("矢量任务失败：{error}");
        std::process::exit(1);
    }
}
