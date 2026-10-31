//! 图片编辑 · 矢量重建原生桥（VEC-03~05 首轮真实闭环，根端审查修订版）
//!
//! - `vector_rebuild_image(taskId, inputBytes, config, onEvent)`：不接收前端
//!   程序路径或任意输出路径；任务目录在 `app_data_dir()/vector/tasks/<validated
//!   id>/<attempt>` —— attempt 子目录每次唯一、create_dir 不覆写正在跑的同 ID
//!   任务；取消注册表同 ID 唯一（不覆写），RAII 守卫在注册当时安装，任何路径
//!   失败都清 registry 与本任务 attempt 目录。
//! - Inkvec（外部真实引擎，优先 `resource_dir/vector/inkvec.exe`；仅默认
//!   `target/debug` 中的debug程序可回退编译manifest目录资源）：参数数组、无窗
//!   （CREATE_NO_WINDOW）、受限线程数（RAYON_NUM_THREADS≤4）、有限超时
//!   （600s，与取消明确区分）、只 kill 本任务子进程。版本只读锁定
//!   runtime.json 并核对 exe SHA-256（无 publisher 签名，不冒称；不编造
//!   版本探测）。
//! - VTracer 基线：复用当前 `vec::run_core` 完整配置/行为（poster/color/
//!   stacked/balanced），不故意调差；取消经 vec.rs 最窄辅助
//!   `run_core_with_cancel`（旧默认/评分阈值不变）。
//! - 输入解码前先经 image Reader limits（宽/高/内存）限制，再解码复验像素预算。
//! - 输出 SVG 经 allowlist 结构审计（roxmltree 完整解析：禁 script/events/
//!   foreignObject/DTD/实体/外部 URL/style，不用正则代替），metadata 子树仅
//!   允许 RDF/DC 命名空间元素；**审计返回净化后的序列化 SVG**，调用方保存
//!   的必须是它，杜绝检查一份保存另一份。
//! - 对象列表用 usvg 归一化：全部形状→path，坐标为绝对坐标（usvg 保证），
//!   保留 fillRule/stroke/strokeWidth/opacity；截断时如实标记，不伪称全部可选。
//! - 预览 = resvg 真实全尺寸渲染 PNG；source/render 回比复用 vec_score。
//!   本轮质量状态只产出 NEEDS_REVIEW / FAIL（旧 VTracer 门槛记为旧 profile
//!   供对照，不与严格 profile 混淆）。所有真实引擎失败都报错，禁止假 SVG。
use image::ImageDecoder;
use serde::{Deserialize, Serialize};
use sha2::Digest;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::Manager;

#[path = "vector_worker_process.rs"]
mod worker_process;

type SResult<T> = Result<T, String>;

const SVG_NS: &str = "http://www.w3.org/2000/svg";
const RDF_NS: &str = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const DC_NS: &str = "http://purl.org/dc/elements/1.1/";

/* ---------------- 取消注册表（同 ID 唯一，只终止本任务） ---------------- */

struct CancelEntry {
    flag: Arc<AtomicBool>,
    registered: bool,
    pending_at: Option<Instant>,
}
type CancelMap = Mutex<HashMap<String, CancelEntry>>;
const MAX_PENDING_CANCELS: usize = 256;
const PENDING_CANCEL_TTL: Duration = Duration::from_secs(600);
static CANCELS: OnceLock<CancelMap> = OnceLock::new();
fn cancels() -> &'static CancelMap {
    CANCELS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 注册取消旗标。同 ID 已在运行 → 拒绝（不覆写旧任务，防两窗口互踩）。
fn register_task(id: &str) -> SResult<Arc<AtomicBool>> {
    validate_task_id(id)?;
    let mut map = cancels().lock().unwrap();
    prune_pending_cancels(&mut map, Instant::now());
    if let Some(entry) = map.get_mut(id) {
        if entry.registered {
            return Err(format!("任务 {} 已在运行（同 ID 取消注册冲突）", id));
        }
        // cancel先到、spawn_blocking尚未开始：认领原flag，不能重建为false丢失取消。
        entry.registered = true;
        entry.pending_at = None;
        return Ok(entry.flag.clone());
    }
    let flag = Arc::new(AtomicBool::new(false));
    map.insert(
        id.to_string(),
        CancelEntry {
            flag: flag.clone(),
            registered: true,
            pending_at: None,
        },
    );
    Ok(flag)
}
fn unregister_task(id: &str) {
    cancels().lock().unwrap().remove(id);
}
pub fn request_cancel(task_id: &str) -> SResult<()> {
    validate_task_id(task_id)?;
    cancel_in_map(&mut cancels().lock().unwrap(), task_id, Instant::now())
}

fn prune_pending_cancels(map: &mut HashMap<String, CancelEntry>, now: Instant) {
    map.retain(|_, entry| {
        entry.registered
            || entry
                .pending_at
                .is_some_and(|at| now.saturating_duration_since(at) < PENDING_CANCEL_TTL)
    });
}

fn cancel_in_map(
    map: &mut HashMap<String, CancelEntry>,
    task_id: &str,
    now: Instant,
) -> SResult<()> {
    prune_pending_cancels(map, now);
    if let Some(entry) = map.get(task_id) {
        entry.flag.store(true, Ordering::SeqCst);
        return Ok(());
    }
    if map.values().filter(|entry| !entry.registered).count() >= MAX_PENDING_CANCELS {
        return Err("待注册取消请求超过256条预算；本次未登记，请稍后重试取消".into());
    }
    map.insert(
        task_id.into(),
        CancelEntry {
            flag: Arc::new(AtomicBool::new(true)),
            registered: false,
            pending_at: Some(now),
        },
    );
    Ok(())
}

/// RAII：注册当时即安装；任何路径（含 decode/引擎/审计错误与取消）退出都
/// 清 registry 并删除本任务 attempt 目录。attempt 目录置位后才清理目录。
struct TaskGuard {
    id: String,
    dir: Option<PathBuf>,
}
impl TaskGuard {
    fn arm_dir(&mut self, dir: PathBuf) {
        self.dir = Some(dir);
    }
}
impl Drop for TaskGuard {
    fn drop(&mut self) {
        unregister_task(&self.id);
        if let Some(d) = &self.dir {
            let _ = std::fs::remove_dir_all(d);
        }
    }
}

/* ---------------- 预算（文件/解码内存/像素/输出命令数量与深度） ---------------- */

const INPUT_MAX_BYTES: usize = 96 * 1024 * 1024;
const INPUT_MAX_SIDE: u32 = 16_384;
const INPUT_MAX_PIXELS: u64 = 64_000_000;
/// 解码内存上限（RGBA 64MP≈256MB，含解码中间量给一倍余量）
const INPUT_MAX_ALLOC: u64 = 512 * 1024 * 1024;
const SVG_MAX_BYTES: usize = 64 * 1024 * 1024;
const SVG_MAX_ELEMENTS: usize = 200_000;
const SVG_MAX_DEPTH: usize = 256;
const OBJECTS_MAX: usize = 5_000;
const REQUEST_MAX_BYTES: usize = 64 * 1024 * 1024;
const DOCUMENT_MAX_DEPTH: usize = 64;
/// 单个候选的引擎超时（quality 档大图为分钟级；超即 kill，与取消错误文案区分）
const ENGINE_TIMEOUT: Duration = Duration::from_secs(600);

/* ---------------- IPC 结构 ---------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VectorRebuildConfig {
    /// "inkvec-constrained" | "inkvec-quality" | "vtracer-baseline"
    pub engine: String,
    /// 保护细节仅由独立受限worker消费；原始CLI/基线必须明确拒绝。
    #[serde(default)]
    pub protect_details: bool,
    /// constrained 为源像素误差 0.05..2；raw Inkvec 为 tau 0.5..8，不能混用或静默截断。
    #[serde(default = "default_tolerance")]
    pub tolerance: f64,
    /// trace锁定色盘；refit保持权威文档既有填充，不允许全图换色。
    #[serde(default)]
    pub locked_palette: Vec<String>,
    /// 显式主体色上限（含背景）；缺省保留原图色阶，局部分区以原文档为准。
    #[serde(default)]
    pub flat_colors: Option<usize>,
    #[serde(default = "default_operation")]
    pub operation: String,
    #[serde(default)]
    pub document: Option<serde_json::Value>,
    #[serde(default)]
    pub selected_faces: Vec<String>,
    #[serde(default)]
    pub protected_regions: Vec<VectorProtectedRegion>,
    #[serde(default)]
    pub text_recovery: Option<crate::vector_text::VectorTextPlan>,
}

/// 独立高清参考信封；只供Quality整图提案，不冒充原Source证明。
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreparedReference {
    pub schema_version: u32,
    pub source_hash: String,
    pub source_width: u32,
    pub source_height: u32,
    pub png_bytes: Vec<u8>,
    pub reference_hash: String,
    pub reference_width: u32,
    pub reference_height: u32,
    pub palette_colors: usize,
}

/// 返回实际消费身份而不回传图片字节；无参考旧调用不新增JSON字段。
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PreparedReferenceReceipt {
    pub schema_version: u32,
    pub source_hash: String,
    pub reference_hash: String,
    pub source_width: u32,
    pub source_height: u32,
    pub reference_width: u32,
    pub reference_height: u32,
    pub palette_colors: usize,
    pub reference_to_source: [f64; 9],
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VectorProtectedRegion {
    #[serde(default, skip_serializing)]
    pub id: Option<String>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

fn default_operation() -> String {
    "trace".into()
}

fn default_tolerance() -> f64 {
    2.0
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase", tag = "kind", content = "data")]
pub enum VectorRebuildEvent {
    Stage { stage: String, pct: f32 },
    Progress { pct: f32 },
    Log { msg: String },
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "kebab-case")]
pub enum VectorRebuildStrokeLinecap {
    Butt,
    Round,
    Square,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "kebab-case")]
pub enum VectorRebuildStrokeLinejoin {
    Miter,
    MiterClip,
    Round,
    Bevel,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VectorRebuildObject {
    pub id: String,
    pub tag: String,
    /// usvg归一化的绝对路径命令（局部坐标）；与transform一起表达最终画布几何。
    pub path: Option<String>,
    /// 路径命令处于局部坐标；矩阵含根viewBox及父组/自身变换，目标为最终viewport。
    pub transform: Option<String>,
    pub fill: Option<String>,
    pub fill_rule: Option<String>,
    pub stroke: Option<String>,
    pub stroke_width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_linecap: Option<VectorRebuildStrokeLinecap>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stroke_linejoin: Option<VectorRebuildStrokeLinejoin>,
    pub opacity: Option<f64>,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VectorRebuildBounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VectorRebuildIssue {
    pub code: String,
    pub message: String,
    pub object_id: Option<String>,
    pub bounds: Option<VectorRebuildBounds>,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VectorRebuildQuality {
    /// 本轮只产出 "unchecked" | "NEEDS_REVIEW" | "FAIL"（PASS 留给未来严格 profile）
    pub status: String,
    pub profile: String,
    pub issues: Vec<VectorRebuildIssue>,
    pub rmse: Option<f64>,
    pub edge_iou: Option<f64>,
    pub alpha_iou: Option<f64>,
    pub max_measured_boundary_error: Option<f64>,
    pub sampling_step: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VectorRebuildResult {
    pub engine: String,
    pub engine_version: String,
    pub svg: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outline_svg: Option<String>,
    pub preview_png_base64: String,
    pub width: u32,
    pub height: u32,
    pub elapsed_ms: u64,
    pub objects: Vec<VectorRebuildObject>,
    /// 对象数超预算被截断时如实标记（不伪称全部对象可选/可编辑）
    pub objects_truncated: bool,
    pub quality: VectorRebuildQuality,
    pub document: Option<serde_json::Value>,
    pub log: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub text_fonts: Vec<crate::vector_text::TextFontProof>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prepared_reference: Option<PreparedReferenceReceipt>,
}

/* ---------------- 入口 ---------------- */

pub fn run(
    app: &tauri::AppHandle,
    task_id: &str,
    input_bytes: &[u8],
    cfg: &VectorRebuildConfig,
    on_event: &tauri::ipc::Channel<VectorRebuildEvent>,
) -> SResult<VectorRebuildResult> {
    run_with_reference(app, task_id, input_bytes, cfg, None, on_event)
}

/// 兼容旧run；原图始终独立保留并承担最终回评，参考只用于已审Quality提案。
pub fn run_with_reference(
    app: &tauri::AppHandle,
    task_id: &str,
    input_bytes: &[u8],
    cfg: &VectorRebuildConfig,
    prepared_reference: Option<&PreparedReference>,
    on_event: &tauri::ipc::Channel<VectorRebuildEvent>,
) -> SResult<VectorRebuildResult> {
    let start = Instant::now();
    validate_task_id(task_id)?;
    validate_config(cfg)?;
    if prepared_reference.is_some() {
        validate_reference_route(cfg)?;
    }
    // 注册即安装 RAII：此后任何 ? 路径都会清 registry；目录在创建后置位
    let cancel = register_task(task_id)?;
    let mut guard = TaskGuard {
        id: task_id.to_string(),
        dir: None,
    };

    let emit = |e: VectorRebuildEvent| {
        let _ = on_event.send(e);
    };
    check_cancel(&cancel)?;
    emit(VectorRebuildEvent::Stage {
        stage: "预检输入".into(),
        pct: 0.02,
    });

    if input_bytes.is_empty() || input_bytes.len() > INPUT_MAX_BYTES {
        return Err(format!(
            "输入大小 {} 超出预算（≤{}MB）",
            input_bytes.len(),
            INPUT_MAX_BYTES / 1024 / 1024
        ));
    }
    // 仅读头部先拦总像素；不能等70MP等输入完整展开后才发现64MP预算超限。
    validate_input_header(input_bytes)?;
    if cfg.engine != "inkvec-constrained" || cfg.text_recovery.is_some() {
        validate_raw_metadata(input_bytes)?;
    }
    check_cancel(&cancel)?;
    // 文字的24MP/精度/蒙版前置检查先于旧桥完整解码；不让64MP旧预算掩盖较窄文字预算。
    let text_prepared = if let Some(plan) = &cfg.text_recovery {
        emit(VectorRebuildEvent::Stage {
            stage: "检查独立字形蒙版与纯色背景".into(),
            pct: 0.06,
        });
        let regions: Vec<[f64; 4]> = cfg
            .protected_regions
            .iter()
            .map(|r| [r.x, r.y, r.width, r.height])
            .collect();
        Some(crate::vector_text::prepare_background(
            input_bytes,
            plan,
            &regions,
            &|| check_cancel(&cancel),
        )?)
    } else {
        None
    };
    // 解码前限制：header/尺寸/内存由 image Reader limits 在解码过程中强制执行
    let img = {
        let mut reader = image::ImageReader::new(std::io::Cursor::new(input_bytes))
            .with_guessed_format()
            .map_err(|e| format!("识别输入格式失败：{}", e))?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(INPUT_MAX_SIDE);
        limits.max_image_height = Some(INPUT_MAX_SIDE);
        limits.max_alloc = Some(INPUT_MAX_ALLOC);
        reader.limits(limits);
        reader
            .decode()
            .map_err(|e| format!("解码输入失败（可能超出尺寸/内存预算）：{}", e))?
    };
    check_cancel(&cancel)?;
    let (w, h) = (img.width(), img.height());
    if w > INPUT_MAX_SIDE || h > INPUT_MAX_SIDE || (w as u64 * h as u64) > INPUT_MAX_PIXELS {
        return Err(format!(
            "源图 {}×{} 超出像素预算（≤{}px 边长、≤{}MP）",
            w,
            h,
            INPUT_MAX_SIDE,
            INPUT_MAX_PIXELS / 1_000_000
        ));
    }
    let rgba = img.to_rgba8();
    check_cancel(&cancel)?;
    let reference_rgba = prepared_reference
        .map(|reference| decode_prepared_reference(input_bytes, w, h, reference, &cancel))
        .transpose()?;
    // constrained 的源坐标采用worker解码方向；带EXIF旋转时不能拿未旋转的宽高裁限保护区。
    if cfg.engine != "inkvec-constrained" {
        validate_regions(cfg, w, h)?;
    }

    let worker_input = text_prepared
        .as_ref()
        .map(|p| p.png.as_slice())
        .unwrap_or(input_bytes);
    // —— 任务目录：<validated id>/<attempt 唯一子目录>；create_dir 不覆写正在跑的同 ID ——
    let tasks_root = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("vector")
        .join("tasks");
    let id_dir = create_task_id_dir(&tasks_root, task_id)?;
    let attempt = format!(
        "{}_{}_{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0),
        std::process::id(),
        input_bytes.len()
    );
    let task_dir = id_dir.join(&attempt);
    std::fs::create_dir(&task_dir)
        .map_err(|e| format!("建任务 attempt 目录失败（同 ID 并发冲突？）：{}", e))?;
    guard.arm_dir(task_dir.clone());

    // —— 真实引擎（任何失败都如实报错，无降级无假 SVG） ——
    let mut log: Vec<String> = Vec::new();
    let mut worker_output: Option<WorkerOutput> = None;
    let (svg_raw, engine_version, baseline): (String, String, Option<BaselineReport>) = if cfg
        .engine
        == "vtracer-baseline"
    {
        emit(VectorRebuildEvent::Stage {
            stage: "VTracer 基线（vec::run_core 全量配置）".into(),
            pct: 0.1,
        });
        log.push("VTracer 基线：preset=poster/color/stacked/balanced，保护/容差/色盘参数不消费（与当前智能矢量默认一致）".into());
        let base_cfg = crate::vec::VectorizeConfig {
            flat_colors: None,
            preset: "poster".into(),
            color_mode: "color".into(),
            hierarchical: "stacked".into(),
            color_precision: 0,
            filter_speckle: 0,
            path_precision: 2,
            geometry: false,
            quality: "balanced".into(),
            flat_ratio: None,
            edge_density: None,
            jpeg_score: None,
        };
        let out_svg = task_dir.join("output.svg");
        let vec_emit = |e: crate::vec::VecEvent| {
            let mapped = match e {
                crate::vec::VecEvent::Stage { stage, pct } => {
                    VectorRebuildEvent::Stage { stage, pct }
                }
                crate::vec::VecEvent::Progress { pct } => VectorRebuildEvent::Progress { pct },
                crate::vec::VecEvent::Log { msg } => VectorRebuildEvent::Log { msg },
            };
            emit(mapped);
        };
        let r = crate::vec::run_core_with_cancel(
            input_bytes,
            out_svg.to_string_lossy().as_ref(),
            &base_cfg,
            &vec_emit,
            &cancel,
        )?;
        (
            r.svg,
            "vtracer 0.6.5（vec::run_core balanced，旧门槛对照）".into(),
            Some(BaselineReport {
                passed: r.quality_passed,
                rmse: r.rmse,
                edge_iou: r.edge_iou,
                alpha_iou: r.alpha_iou,
            }),
        )
    } else if cfg.engine == "inkvec-constrained" {
        let exe = find_worker(app)?;
        let provenance = worker_provenance(&exe)?;
        check_cancel(&cancel)?;
        emit(VectorRebuildEvent::Stage {
            stage: format!(
                "受限几何{}（{}）",
                if cfg.operation == "refit" {
                    "局部重算"
                } else {
                    "重建"
                },
                provenance.version
            ),
            pct: 0.15,
        });
        let output = run_worker(&exe, &task_dir, worker_input, cfg, &cancel)?;
        let result = (
            output.svg.clone(),
            format!(
                "{} / helper SHA256 {}",
                output.engine_version, provenance.sha256
            ),
            None,
        );
        log.push(format!(
            "受限worker：{}；原始输入字节不转码；源像素容差 {}；质量保留待复核",
            cfg.operation, cfg.tolerance
        ));
        if text_prepared.is_some() {
            log.push("文字恢复：只按独立字形蒙版替换旧字像素；共享边文档指纹绑定实际补底PNG；原图独立保留".into());
        }
        worker_output = Some(output);
        result
    } else {
        let exe = find_inkvec(app)?;
        let provenance = inkvec_provenance(&exe)?;
        check_cancel(&cancel)?;
        emit(VectorRebuildEvent::Stage {
            stage: format!("Inkvec 质量档（{}）", provenance.version),
            pct: 0.1,
        });
        let svg = if let (Some(reference), Some(reference_rgba)) =
            (prepared_reference, reference_rgba.as_ref())
        {
            log.push(format!(
                "独立参考提案：原图SHA256 {}；参考SHA256 {}；exact2x；只以原图回评，不是Source证明",
                reference.source_hash, reference.reference_hash
            ));
            let native = run_inkvec_reference(
                &exe,
                &task_dir,
                reference_rgba,
                if inkvec_source_band_capability(&exe, &provenance)? {
                    Some(&rgba)
                } else {
                    None
                },
                cfg.tolerance,
                reference.palette_colors,
                &cancel,
                &mut log,
            )?;
            check_cancel(&cancel)?;
            map_reference_svg(
                &native,
                w,
                h,
                reference.reference_width,
                reference.reference_height,
            )?
        } else {
            log.push("Inkvec 参数：--mode quality --max-dim 0 --no-unblock --no-soft-intake --restore off --sr off --native-alpha --no-harmonize --no-detect-strokes --min-area 0 --tau（不传 minify/editability）".into());
            run_inkvec(
                &exe,
                &task_dir,
                &rgba,
                cfg.tolerance,
                &cancel,
                &emit,
                &mut log,
            )?
        };
        (
            svg,
            format!(
                "inkvec {} / binary SHA256 {}{}",
                provenance.version,
                provenance.sha256,
                if prepared_reference.is_some() {
                    " / prepared-reference2x-v1"
                } else {
                    ""
                }
            ),
            None,
        )
    };
    if cancel.load(Ordering::SeqCst) {
        return Err("已取消".into());
    }

    // —— 输出校验：allowlist 结构审计 + 净化序列化（返回的才是被保存的那份） ——
    emit(VectorRebuildEvent::Stage {
        stage: "SVG 安全与结构校验".into(),
        pct: 0.8,
    });
    let mut svg_clean = audit_svg(&svg_raw)?;
    if cancel.load(Ordering::SeqCst) {
        return Err("已取消".into());
    }
    let (objects, objects_truncated) = if let Some(worker) = &worker_output {
        (
            worker.objects.iter().take(OBJECTS_MAX).cloned().collect(),
            worker.objects.len() > OBJECTS_MAX,
        )
    } else {
        extract_objects(&svg_clean)?
    };
    if cancel.load(Ordering::SeqCst) {
        return Err("已取消".into());
    }

    // —— 质量：source/render 回比复用 vec_score（本轮只 NEEDS_REVIEW / FAIL） ——
    let mut quality = if let Some(worker) = &worker_output {
        worker.quality.clone()
    } else {
        build_quality(&cfg.engine, &svg_clean, &rgba, baseline, &mut log)
    };
    if prepared_reference.is_some() {
        quality
            .profile
            .push_str(" + prepared-reference2x-original-score-v1");
        if quality.status != "FAIL" {
            quality.status = "NEEDS_REVIEW".into();
        }
    }
    check_cancel(&cancel)?;
    let (output_w, output_h) = worker_output
        .as_ref()
        .map(|v| (v.width, v.height))
        .unwrap_or((w, h));

    // —— 预览：resvg 真实全尺寸渲染 PNG（保留原输入尺寸） ——
    emit(VectorRebuildEvent::Stage {
        stage: "渲染 PNG 预览（resvg 全尺寸）".into(),
        pct: 0.9,
    });
    let mut text_fonts = Vec::new();
    let mut outline_svg = None;
    let rendered = if let Some(plan) = &cfg.text_recovery {
        let composed =
            crate::vector_text::compose_svg(&svg_clean, output_w, output_h, plan, &|| {
                check_cancel(&cancel)
            })?;
        svg_clean = audit_svg(&composed.svg)?;
        outline_svg = Some(audit_svg(&composed.outline_svg)?);
        text_fonts = composed.fonts;
        quality.profile.push_str(" + live-text-v1");
        if quality.status != "FAIL" {
            quality.status = "NEEDS_REVIEW".into();
        }
        for item in &plan.items {
            let [x, y, width, height] = item.text.source_box;
            quality.issues.push(VectorRebuildIssue {
                code: "live_text_review".into(),
                message: format!(
                    "文字「{}」需对照原图复核字形、基线和字体；字体文件不随SVG分发",
                    item.text.id
                ),
                object_id: None,
                bounds: Some(VectorRebuildBounds {
                    x,
                    y,
                    width,
                    height,
                }),
            });
        }
        image::load_from_memory_with_format(&composed.preview_png, image::ImageFormat::Png)
            .map_err(|e| format!("文字预览PNG无效：{e}"))?
            .to_rgba8()
    } else {
        crate::vec_score::render_svg(&svg_clean, output_w.max(output_h))
            .map_err(|e| format!("渲染预览失败（引擎输出无法渲染，按真实失败处理）：{}", e))?
    };
    check_cancel(&cancel)?;
    if rendered.width() != output_w || rendered.height() != output_h {
        return Err("SVG预览尺寸与权威源坐标不一致，拒绝返回拉伸预览".into());
    }
    apply_alpha_interior_quality_except(
        input_bytes,
        &rgba,
        &rendered,
        &mut quality,
        &cancel,
        &mut log,
        text_prepared.as_ref().map(|p| p.cleared.as_slice()),
    )?;
    let mut png_bytes: Vec<u8> = Vec::new();
    image::DynamicImage::ImageRgba8(rendered)
        .write_to(
            &mut std::io::Cursor::new(&mut png_bytes),
            image::ImageFormat::Png,
        )
        .map_err(|e| format!("编码预览 PNG 失败：{}", e))?;
    check_cancel(&cancel)?;
    let preview_png_base64 =
        base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &png_bytes);
    check_cancel(&cancel)?;

    emit(VectorRebuildEvent::Stage {
        stage: "完成".into(),
        pct: 1.0,
    });
    Ok(VectorRebuildResult {
        engine: cfg.engine.clone(),
        engine_version,
        svg: svg_clean,
        outline_svg,
        preview_png_base64,
        width: output_w,
        height: output_h,
        elapsed_ms: start.elapsed().as_millis() as u64,
        objects,
        objects_truncated,
        quality,
        document: worker_output.map(|v| v.document),
        log,
        text_fonts,
        prepared_reference: prepared_reference.map(reference_receipt),
    })
}

/* ---------------- 任务目录 id 校验（防路径穿越） ---------------- */

fn check_cancel(cancel: &AtomicBool) -> SResult<()> {
    if cancel.load(Ordering::SeqCst) {
        Err("已取消".into())
    } else {
        Ok(())
    }
}

fn validate_reference_route(cfg: &VectorRebuildConfig) -> SResult<()> {
    if cfg.engine != "inkvec-quality"
        || cfg.operation != "trace"
        || cfg.protect_details
        || !cfg.locked_palette.is_empty()
        || !cfg.protected_regions.is_empty()
        || !cfg.selected_faces.is_empty()
        || cfg.document.is_some()
        || cfg.text_recovery.is_some()
        || cfg.flat_colors.is_some()
    {
        return Err(
            "独立参考仅支持无保护/锁色/文字/旧文档的Quality整图；不能用于受约束或局部重算".into(),
        );
    }
    Ok(())
}

fn validate_reference_limits(
    source_len: usize,
    sw: u32,
    sh: u32,
    reference_len: usize,
    rw: u32,
    rh: u32,
    palette_colors: usize,
) -> SResult<()> {
    if source_len == 0
        || reference_len == 0
        || source_len > INPUT_MAX_BYTES
        || reference_len > INPUT_MAX_BYTES
        || sw == 0
        || sh == 0
        || sw.max(sh) > 1536
        || !(2..=16).contains(&palette_colors)
        || u64::from(sw) * u64::from(sh) > INPUT_MAX_PIXELS
        || u64::from(rw) * u64::from(rh) > INPUT_MAX_PIXELS
        || sw.checked_mul(2) != Some(rw)
        || sh.checked_mul(2) != Some(rh)
    {
        return Err("参考须为≤96MiB/64MP、源长边≤1536、exact2x及2～16主体色".into());
    }
    Ok(())
}

fn decode_prepared_reference(
    source: &[u8],
    sw: u32,
    sh: u32,
    reference: &PreparedReference,
    cancel: &AtomicBool,
) -> SResult<image::RgbaImage> {
    check_cancel(cancel)?;
    validate_reference_limits(
        source.len(),
        sw,
        sh,
        reference.png_bytes.len(),
        reference.reference_width,
        reference.reference_height,
        reference.palette_colors,
    )?;
    if reference.schema_version != 1
        || reference.source_width != sw
        || reference.source_height != sh
        || !reference.png_bytes.starts_with(b"\x89PNG\r\n\x1a\n")
    {
        return Err("独立参考schema/源尺寸不符，或参考并非PNG".into());
    }
    let valid_hash = |hash: &str| {
        hash.len() == 64
            && hash
                .bytes()
                .all(|v| v.is_ascii_digit() || (b'a'..=b'f').contains(&v))
    };
    if !valid_hash(&reference.source_hash)
        || !valid_hash(&reference.reference_hash)
        || format!("{:x}", sha2::Sha256::digest(source)) != reference.source_hash
        || format!("{:x}", sha2::Sha256::digest(&reference.png_bytes)) != reference.reference_hash
    {
        return Err("原图或独立参考实际SHA256与冻结身份不符".into());
    }
    check_cancel(cancel)?;
    if validate_input_header(source)? != (sw, sh)
        || validate_input_header(&reference.png_bytes)?
            != (reference.reference_width, reference.reference_height)
    {
        return Err("原图或参考真实头尺寸不符".into());
    }
    validate_raw_metadata(source)?;
    validate_raw_metadata(&reference.png_bytes)?;
    let mut reader = image::ImageReader::with_format(
        std::io::Cursor::new(&reference.png_bytes),
        image::ImageFormat::Png,
    );
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(INPUT_MAX_SIDE);
    limits.max_image_height = Some(INPUT_MAX_SIDE);
    limits.max_alloc = Some(INPUT_MAX_ALLOC);
    reader.limits(limits);
    let rgba = reader
        .decode()
        .map_err(|e| format!("独立参考PNG受限解码失败：{e}"))?
        .to_rgba8();
    check_cancel(cancel)?;
    if rgba.dimensions() != (reference.reference_width, reference.reference_height) {
        return Err("独立参考实际解码尺寸与信封不符".into());
    }
    Ok(rgba)
}

fn reference_receipt(reference: &PreparedReference) -> PreparedReferenceReceipt {
    PreparedReferenceReceipt {
        schema_version: 1,
        source_hash: reference.source_hash.clone(),
        reference_hash: reference.reference_hash.clone(),
        source_width: reference.source_width,
        source_height: reference.source_height,
        reference_width: reference.reference_width,
        reference_height: reference.reference_height,
        palette_colors: reference.palette_colors,
        reference_to_source: [0.5, 0., 0., 0., 0.5, 0., 0., 0., 1.],
    }
}

/// 保留原生内层SVG的完整viewBox/路径；外层显式缩半，而非改宽高或改d。
fn map_reference_svg(native_svg: &str, sw: u32, sh: u32, rw: u32, rh: u32) -> SResult<String> {
    if sw == 0
        || sh == 0
        || sw.max(sh) > 1536
        || sw.checked_mul(2) != Some(rw)
        || sh.checked_mul(2) != Some(rh)
    {
        return Err("参考映射必须是已验证源画布的exact2x".into());
    }
    let clean = audit_svg(native_svg)?;
    let doc = roxmltree::Document::parse(&clean).map_err(|e| e.to_string())?;
    let root = doc.root_element();
    for (name, expected) in [("width", rw), ("height", rh)] {
        let length: svgtypes::Length = root
            .attribute(name)
            .ok_or("参考SVG缺少真实画布尺寸")?
            .parse()
            .map_err(|e| format!("参考SVG尺寸语法无效：{e}"))?;
        if !matches!(
            length.unit,
            svgtypes::LengthUnit::None | svgtypes::LengthUnit::Px
        ) || length.number != f64::from(expected)
        {
            return Err("参考SVG实际画布尺寸不符".into());
        }
    }
    let viewbox: svgtypes::ViewBox = root
        .attribute("viewBox")
        .ok_or("参考SVG缺少原生viewBox")?
        .parse()
        .map_err(|e| format!("参考SVG viewBox无效：{e}"))?;
    if !viewbox.x.is_finite()
        || !viewbox.y.is_finite()
        || viewbox.w != f64::from(rw)
        || viewbox.h != f64::from(rh)
    {
        return Err("参考SVG原生viewBox范围不符".into());
    }
    audit_svg(&format!("<svg xmlns=\"{SVG_NS}\" width=\"{sw}\" height=\"{sh}\" viewBox=\"0 0 {sw} {sh}\"><g transform=\"scale(0.5)\">{clean}</g></svg>"))
}

fn validate_input_header(input: &[u8]) -> SResult<(u32, u32)> {
    if input.is_empty() || input.len() > INPUT_MAX_BYTES {
        return Err("来源图像超过文件预算或为空".into());
    }
    let (width, height) = image::ImageReader::new(std::io::Cursor::new(input))
        .with_guessed_format()
        .map_err(|e| e.to_string())?
        .into_dimensions()
        .map_err(|e| format!("图像头部无法读取：{e}"))?;
    if width == 0
        || height == 0
        || width > INPUT_MAX_SIDE
        || height > INPUT_MAX_SIDE
        || u64::from(width) * u64::from(height) > INPUT_MAX_PIXELS
    {
        return Err("来源图像在解码前超过边长/总像素预算".into());
    }
    Ok((width, height))
}

/// 原版描摹桥没有验证ICC/方向转换，明确拒绝特殊元数据，避免转PNG时静默丢失。
/// 受约束引擎保留原字节，使用已锁定Inkvec解码入口；不更改旧矢量节点行为。
fn validate_raw_metadata(input: &[u8]) -> SResult<()> {
    let mut reader = image::ImageReader::new(std::io::Cursor::new(input))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(INPUT_MAX_ALLOC);
    limits.max_image_width = Some(INPUT_MAX_SIDE);
    limits.max_image_height = Some(INPUT_MAX_SIDE);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|e| e.to_string())?;
    if decoder.orientation().map_err(|e| e.to_string())?
        != image::metadata::Orientation::NoTransforms
    {
        return Err("原版描摹未验证EXIF方向转换，请选择受约束重建以保留原图方向".into());
    }
    if decoder.icc_profile().map_err(|e| e.to_string())?.is_some() {
        return Err("原版描摹未验证ICC转换，请选择受约束重建并复核色彩配置".into());
    }
    Ok(())
}

/// 输入DTO先做白名单及预算预检；真正几何/拓扑仍由已锁定worker验证，不在桥层猜测。
fn validate_config(cfg: &VectorRebuildConfig) -> SResult<Vec<usize>> {
    let constrained = cfg.engine == "inkvec-constrained";
    if cfg.flat_colors.is_some_and(|n| !(2..=16).contains(&n)) {
        return Err("平面主体色数必须为2..16（含背景）".into());
    }
    if cfg.flat_colors.is_some() && !constrained {
        return Err("平面主体色分区仅支持受约束重建".into());
    }
    if cfg.text_recovery.is_some() && !constrained {
        return Err("文字恢复只支持受约束重建".into());
    }
    if !constrained && cfg.engine != "inkvec-quality" && cfg.engine != "vtracer-baseline" {
        return Err(format!("未知矢量重建引擎：{}", cfg.engine));
    }
    let range = if constrained { 0.05..=2.0 } else { 0.5..=8.0 };
    if !cfg.tolerance.is_finite() || !range.contains(&cfg.tolerance) {
        return Err(if constrained {
            "受限引擎容差必须为0.05..2源像素"
        } else {
            "原始引擎tau必须为0.5..8，不能把源像素容差当tau"
        }
        .into());
    }
    if cfg.operation != "trace" && cfg.operation != "refit" {
        return Err("未知矢量任务操作".into());
    }
    if cfg.locked_palette.len() > 256
        || cfg.protected_regions.len() > 256
        || cfg.selected_faces.len() > 20_000
    {
        return Err("色板/保护区域/选择数量超过预算".into());
    }
    for color in &cfg.locked_palette {
        if !color.starts_with('#')
            || !matches!(color.len(), 4 | 5 | 7 | 9)
            || !color[1..].bytes().all(|v| v.is_ascii_hexdigit())
        {
            return Err("锁定色板仅接受3/4/6/8位HEX".into());
        }
    }
    for r in &cfg.protected_regions {
        if [r.x, r.y, r.width, r.height].iter().any(|v| !v.is_finite())
            || r.x < 0.0
            || r.y < 0.0
            || r.width <= 0.0
            || r.height <= 0.0
            || r.id.as_ref().is_some_and(|id| id.len() > 128)
        {
            return Err("保护区域必须为有限源像素、非负位置及正面积".into());
        }
    }
    if !constrained
        && (cfg.operation != "trace"
            || cfg.protect_details
            || !cfg.locked_palette.is_empty()
            || !cfg.protected_regions.is_empty()
            || !cfg.selected_faces.is_empty()
            || cfg.document.is_some())
    {
        return Err("局部重算、细节/区域保护和色板锁定仅受限几何引擎支持".into());
    }
    if cfg.operation == "trace" && (cfg.document.is_some() || !cfg.selected_faces.is_empty()) {
        return Err("整图请求不接收旧文档或局部选择".into());
    }
    if cfg.operation == "refit"
        && (cfg.document.is_none()
            || cfg.selected_faces.is_empty()
            || !cfg.locked_palette.is_empty())
    {
        return Err("局部重算必须有权威文档与目标面，且不能更换全图色板".into());
    }
    if cfg.operation == "refit"
        && cfg.flat_colors.is_some()
        && cfg
            .document
            .as_ref()
            .and_then(|doc| doc["flatProfile"]["colors"].as_u64())
            != cfg.flat_colors.map(|n| n as u64)
    {
        return Err("局部重算主体色数必须与原文档一致；更改分区请整图重建".into());
    }
    if let Some(document) = &cfg.document {
        validate_document_budget(document)?;
        validate_ridge_document(document)?;
    }
    let mut ids = std::collections::HashSet::new();
    cfg.selected_faces
        .iter()
        .map(|value| {
            let digits = value
                .strip_prefix("face-")
                .ok_or("局部选择必须是权威face-N标识，不能使用usvg派生ID")?;
            if digits.is_empty() || digits.len() > 5 || !digits.bytes().all(|b| b.is_ascii_digit())
            {
                return Err("目标面标识不合法".into());
            }
            let id = digits.parse::<usize>().map_err(|_| "目标面标识超出范围")?;
            if id >= 20_000 || value != &format!("face-{id}") || !ids.insert(id) {
                return Err("目标面必须在预算内且不能重复".into());
            }
            Ok(id)
        })
        .collect()
}

fn validate_regions(cfg: &VectorRebuildConfig, width: u32, height: u32) -> SResult<()> {
    if cfg
        .protected_regions
        .iter()
        .any(|r| r.x + r.width > f64::from(width) || r.y + r.height > f64::from(height))
    {
        return Err("保护区域越过原图范围".into());
    }
    Ok(())
}

fn validate_document_budget(document: &serde_json::Value) -> SResult<()> {
    let mut stack = vec![(document, 0usize)];
    let mut nodes = 0usize;
    while let Some((value, depth)) = stack.pop() {
        nodes += 1;
        if depth > DOCUMENT_MAX_DEPTH || nodes > 8_000_000 {
            return Err("权威文档嵌套或节点数超过预算".into());
        }
        match value {
            serde_json::Value::Array(items) => stack.extend(items.iter().map(|v| (v, depth + 1))),
            serde_json::Value::Object(items) => {
                stack.extend(items.values().map(|v| (v, depth + 1)))
            }
            _ => {}
        }
    }
    if serde_json::to_vec(document)
        .map_err(|e| e.to_string())?
        .len()
        > REQUEST_MAX_BYTES
    {
        return Err("权威文档超过64MiB预算".into());
    }
    Ok(())
}

fn read_bounded(path: &Path, max: usize) -> SResult<Vec<u8>> {
    use std::io::Read;
    let file =
        std::fs::File::open(path).map_err(|e| format!("读取{}失败：{}", path.display(), e))?;
    let metadata = file.metadata().map_err(|e| e.to_string())?;
    if !metadata.is_file() || metadata.len() > max as u64 {
        return Err("任务文件超过预算或不是普通文件".into());
    }
    let mut bytes = Vec::new();
    file.take(max as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > max {
        return Err("任务文件读取期间超出预算".into());
    }
    Ok(bytes)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WorkerOutput {
    engine_version: String,
    width: u32,
    height: u32,
    svg: String,
    objects: Vec<VectorRebuildObject>,
    document: serde_json::Value,
    quality: VectorRebuildQuality,
}

fn unchanged_faces(before: &serde_json::Value, after: &serde_json::Value) -> bool {
    let (Some(before), Some(after)) = (before.as_array(), after.as_array()) else {
        return false;
    };
    before.len() == after.len()
        && before.iter().zip(after).all(|(before, after)| {
            let (Some(before), Some(after)) = (before.as_object(), after.as_object()) else {
                return false;
            };
            // face仅有这四个字段；只消除opacity经JS往返后的整数/浮点表示差异。
            let fields = ["id", "fill", "opacity", "rings"];
            if before.len() != fields.len()
                || after.len() != fields.len()
                || !fields
                    .iter()
                    .all(|key| before.contains_key(*key) && after.contains_key(*key))
            {
                return false;
            }
            before["id"].as_u64().is_some()
                && before["fill"].as_str().is_some()
                && before["rings"].as_array().is_some()
                && before["id"] == after["id"]
                && before["fill"] == after["fill"]
                && before["rings"] == after["rings"]
                && match (before["opacity"].as_f64(), after["opacity"].as_f64()) {
                    (Some(before), Some(after)) => {
                        before.is_finite() && after.is_finite() && before == after
                    }
                    _ => false,
                }
        })
}

/// 使用原始输入字节保持document.sourceHash；refit只发送当前文档与face编号，不重新trace。
fn run_worker(
    exe: &Path,
    task_dir: &Path,
    input: &[u8],
    cfg: &VectorRebuildConfig,
    cancel: &AtomicBool,
) -> SResult<WorkerOutput> {
    check_cancel(cancel)?;
    let selected = validate_config(cfg)?;
    let provenance = worker_provenance(exe)?;
    check_cancel(cancel)?;
    if cfg.engine != "inkvec-constrained" || input.is_empty() || input.len() > INPUT_MAX_BYTES {
        return Err("受限worker输入/引擎不合法".into());
    }
    let mut request = serde_json::json!({ "operation": cfg.operation, "options": {"tolerance": cfg.tolerance, "protectDetails": cfg.protect_details, "protectedRegions": cfg.protected_regions}, "lockedPalette": cfg.locked_palette, "selectedFaces": selected, "document": cfg.document });
    if let Some(colors) = cfg.flat_colors {
        request["flatColors"] = serde_json::json!(colors);
    }
    let use_ridge = cfg.operation == "trace"
        && cfg.flat_colors == Some(2)
        && cfg.locked_palette.is_empty()
        && worker_ridge_source_capability(exe, &provenance)?
        && ridge_input_opaque_png(input, cancel)?;
    let use_band = band_profile::request_eligible(
        &cfg.operation,
        cfg.flat_colors,
        cfg.locked_palette.is_empty(),
    ) && worker_band_source_capability(exe, &provenance)?
        && ridge_input_opaque_png(input, cancel)?;
    if use_band {
        request["bandGuidedSource"] = serde_json::json!(true);
    } else if use_ridge {
        request["ridgeGuidedSource"] = serde_json::json!(true);
    } else if cfg.operation == "trace"
        && cfg.flat_colors == Some(2)
        && worker_continuous_source_capability(exe, &provenance)?
    {
        request["continuousMaterialSource"] = serde_json::json!(true);
    }
    let encoded = serde_json::to_vec(&request).map_err(|e| e.to_string())?;
    if encoded.len() > REQUEST_MAX_BYTES {
        return Err("受限worker请求超过64MiB预算".into());
    }
    let source = task_dir.join("source.bin");
    let request_path = task_dir.join("request.json");
    let output_path = task_dir.join("result.json");
    std::fs::write(&source, input).map_err(|e| e.to_string())?;
    std::fs::write(&request_path, encoded).map_err(|e| e.to_string())?;
    check_cancel(cancel)?;
    let args = [&source, &request_path, &output_path]
        .into_iter()
        .map(|path| {
            path.to_str()
                .map(str::to_owned)
                .ok_or_else(|| "原生worker参数路径不是受支持的Unicode".to_string())
        })
        .collect::<SResult<Vec<_>>>()?;
    worker_process::run(exe, &args, task_dir, ENGINE_TIMEOUT, cancel)?;
    check_cancel(cancel)?;
    let mut output: WorkerOutput =
        serde_json::from_slice(&read_bounded(&output_path, REQUEST_MAX_BYTES)?)
            .map_err(|e| format!("受限worker产物结构错误：{e}"))?;
    validate_document_budget(&output.document)?;
    validate_ridge_document(&output.document)?;
    let source_hash = format!("{:x}", sha2::Sha256::digest(input));
    if output.width == 0
        || output.height == 0
        || output.width > INPUT_MAX_SIDE
        || output.height > INPUT_MAX_SIDE
        || u64::from(output.width) * u64::from(output.height) > INPUT_MAX_PIXELS
        || output.document["sourceHash"].as_str() != Some(source_hash.as_str())
        || output.document["width"].as_u64() != Some(u64::from(output.width))
        || output.document["height"].as_u64() != Some(u64::from(output.height))
        || output.document["coordinateVersion"].as_u64() != Some(1)
        || output.objects.len() > 20_000
    {
        return Err("受限worker产物的源身份/坐标/预算不一致".into());
    }
    if !output.engine_version.contains(&provenance.version) {
        return Err("worker返回版本与独立manifest不一致".into());
    }
    validate_regions(cfg, output.width, output.height)?;
    if cfg.operation == "trace"
        && output.document["flatProfile"]["colors"].as_u64() != cfg.flat_colors.map(|n| n as u64)
    {
        return Err("worker返回的主体色分区与本轮显式请求不一致".into());
    }
    if cfg.operation == "refit" {
        let before = cfg.document.as_ref().ok_or("局部文档缺失")?;
        if before["sourceHash"] != output.document["sourceHash"]
            || !unchanged_faces(&before["faces"], &output.document["faces"])
            || before["width"] != output.document["width"]
            || before["height"] != output.document["height"]
            || !unchanged_flat_profile(&before["flatProfile"], &output.document["flatProfile"])
        {
            return Err("局部重算改变源或填充，拒绝产物".into());
        }
    }
    output.svg = audit_svg(&output.svg)?;
    output.quality.status = match output.quality.status.as_str() {
        "FAIL" => "FAIL",
        "NEEDS_REVIEW" | "PASS" | "unchecked" => "NEEDS_REVIEW",
        _ => return Err("worker质量状态无效".into()),
    }
    .into();
    check_cancel(cancel)?;
    Ok(output)
}

#[path = "vector_band_profile.rs"]
mod band_profile;
#[path = "vector_continuity_profile.rs"]
mod continuity_profile;
#[path = "vector_continuous_profile.rs"]
mod continuous_profile;
#[path = "vector_corner_profile.rs"]
mod corner_profile;
#[path = "vector_ridge_profile.rs"]
mod ridge_profile;
fn unchanged_flat_profile(before: &serde_json::Value, after: &serde_json::Value) -> bool {
    // 只规范这个已定义的协议；JS会把0.0/整数坐标写成整数，不能把数值种类当篡改。
    // f64按精确值比较，不用epsilon吞掉实际位置变化；未知字段/坏类型仍拒绝。
    #[derive(Deserialize, PartialEq)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct P {
        x: f64,
        y: f64,
    }
    #[derive(Deserialize, PartialEq)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Repair {
        edge: usize,
        original_points: Vec<P>,
        max_shift: f64,
    }
    #[derive(Deserialize, PartialEq)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Profile {
        version: u8,
        colors: usize,
        pinned_samples: usize,
        max_pin_shift: f64,
        source_repairs: Vec<Repair>,
        #[serde(default)]
        corner_authority: Option<corner_profile::Authority>,
        #[serde(default)]
        continuity_authority: Option<continuity_profile::ContinuityAuthority>,
        #[serde(default)]
        pin_roundoff: Option<PinRoundoff>,
        #[serde(default)]
        source_measurement: Option<SourceMeasurement>,
        #[serde(default)]
        continuous_source: Option<continuous_profile::ContinuousSource>,
        #[serde(default)]
        ridge_guided_source: Option<ridge_profile::RidgeGuidedSource>,
        #[serde(default)]
        band_source: Option<band_profile::BandSource>,
    }
    #[derive(Deserialize, PartialEq)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct PinRoundoff {
        rejected_max: f64,
        accepted_max: f64,
        corrected_points: usize,
        max_correction: f64,
    }
    // worker字段接口镜像；这里只核不可变数值/全局尺寸资源上界。
    // 相对真实PNG尺寸的保护框归属由worker独立重放执行，不能把本函数当来源证书。
    #[derive(Deserialize, PartialEq)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct SourceMeasurement {
        version: u8,
        recipe: String,
        protected_regions: Vec<[f64; 4]>,
    }
    let parse =
        |value: &serde_json::Value| serde_json::from_value::<Option<Profile>>(value.clone()).ok();
    let finite = |p: &Profile| {
        p.version
            == if p.band_source.is_some() {
                7
            } else if p.ridge_guided_source.is_some() {
                6
            } else if p.continuous_source.is_some() {
                5
            } else if p.source_measurement.is_some() {
                4
            } else if p.continuity_authority.is_some() {
                3
            } else if p.corner_authority.is_some() || p.pin_roundoff.is_some() {
                2
            } else {
                1
            }
            && p.max_pin_shift.is_finite()
            && p.band_source.as_ref().is_none_or(|v| {
                v.finite(v.whole_plan.width, v.whole_plan.height)
                    && p.colors == v.colors
                    && p.pinned_samples == 0
                    && p.max_pin_shift == 0.
                    && !p.max_pin_shift.is_sign_negative()
                    && p.source_repairs.is_empty()
                    && p.ridge_guided_source.is_none()
                    && p.continuous_source.is_none()
                    && p.source_measurement.is_none()
                    && p.corner_authority.is_none()
                    && p.continuity_authority.is_none()
                    && p.pin_roundoff.is_none()
            })
            && p.ridge_guided_source.as_ref().is_none_or(|v| {
                v.finite(v.width, v.height)
                    && p.colors == 2
                    && p.pinned_samples == 0
                    && p.max_pin_shift == 0.
                    && p.source_repairs.is_empty()
                    && p.continuous_source.is_none()
                    && p.source_measurement.is_none()
                    && p.corner_authority.is_none()
                    && p.continuity_authority.is_none()
                    && p.pin_roundoff.is_none()
            })
            && p.continuous_source.as_ref().is_none_or(|v| {
                v.finite(v.width, v.height)
                    && p.colors == 2
                    && p.pinned_samples == 0
                    && p.max_pin_shift == 0.
                    && p.source_repairs.is_empty()
                    && p.source_measurement.is_none()
                    && p.corner_authority.is_none()
                    && p.continuity_authority.is_none()
                    && p.pin_roundoff.is_none()
            })
            && p.source_measurement.as_ref().is_none_or(|s| {
                matches!(
                    (s.version, s.recipe.as_str()),
                    (1, "native-alpha-bounded-edge-v1") | (2, "native-alpha-bounded-edge-v2")
                ) && p.continuity_authority.is_some()
                    && s.protected_regions.len() <= 256
                    && s.protected_regions.iter().all(|r| {
                        r.iter().all(|v| v.is_finite())
                            && r[0] >= 0.
                            && r[1] >= 0.
                            && r[2] > 0.
                            && r[3] > 0.
                            && r[0] + r[2] <= 16384.
                            && r[1] + r[3] <= 16384.
                    })
            })
            && p.pin_roundoff.as_ref().is_none_or(|v| {
                [v.rejected_max, v.accepted_max, v.max_correction]
                    .iter()
                    .all(|n| n.is_finite())
            })
            && p.corner_authority.as_ref().is_none_or(|a| a.finite())
            && p.continuity_authority.as_ref().is_none_or(|a| a.finite())
            && p.source_repairs.iter().all(|r| {
                r.max_shift.is_finite()
                    && r.original_points
                        .iter()
                        .all(|v| v.x.is_finite() && v.y.is_finite())
            })
    };
    match (parse(before), parse(after)) {
        (Some(None), Some(None)) => true,
        (Some(Some(a)), Some(Some(b))) => finite(&a) && finite(&b) && a == b,
        _ => false,
    }
}

fn validate_ridge_document(document: &serde_json::Value) -> SResult<()> {
    let profile = &document["flatProfile"];
    if profile["version"].as_u64() == Some(7)
        || profile.get("bandSource").is_some_and(|v| !v.is_null())
    {
        if !unchanged_flat_profile(profile, profile)
            || document
                .get("sourceBoundaryFallback")
                .is_some_and(|v| !v.is_null())
            || profile["bandSource"]["wholePlan"]["width"] != document["width"]
            || profile["bandSource"]["wholePlan"]["height"] != document["height"]
            || profile["bandSource"]["sourceSha256"] != document["sourceHash"]
        {
            return Err("来源7静态类型/源身份或旧像素格标记不一致".into());
        }
    }
    if profile["version"].as_u64() == Some(6)
        || profile
            .get("ridgeGuidedSource")
            .is_some_and(|v| !v.is_null())
    {
        if !unchanged_flat_profile(profile, profile)
            || document
                .get("sourceBoundaryFallback")
                .is_some_and(|v| !v.is_null())
            || profile["ridgeGuidedSource"]["width"] != document["width"]
            || profile["ridgeGuidedSource"]["height"] != document["height"]
            || profile["ridgeGuidedSource"]["sourceSha256"] != document["sourceHash"]
        {
            return Err("来源6静态类型/源身份或旧像素格标记不一致".into());
        }
    }
    Ok(())
}

/// 先验证ID，再解析既有junction的真实根；后续attempt、引擎和清理共享该真实路径。
/// 不忽略AlreadyExists或任何I/O错误，同ID已有普通目录仍按create_dir_all保留。
fn create_task_id_dir(tasks_root: &Path, task_id: &str) -> SResult<PathBuf> {
    let task_id = validate_task_id(task_id)?;
    std::fs::create_dir_all(tasks_root).map_err(|e| format!("建任务根目录失败：{}", e))?;
    let root =
        std::fs::canonicalize(tasks_root).map_err(|e| format!("解析任务根目录失败：{}", e))?;
    let id_dir = root.join(task_id);
    std::fs::create_dir_all(&id_dir).map_err(|e| format!("建任务目录失败：{}", e))?;
    Ok(id_dir)
}
fn validate_task_id(id: &str) -> SResult<&str> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(id)
    } else {
        Err("非法任务 id（仅允许 A-Za-z0-9_-，≤64 字符）".into())
    }
}

/* ---------------- Inkvec 定位与版本（runtime.json 锁定 + SHA256 核对） ---------------- */

struct InkvecProvenance {
    version: String,
    sha256: String,
}

fn find_inkvec(app: &tauri::AppHandle) -> SResult<PathBuf> {
    let resources = app.path().resource_dir().ok();
    let executable = std::env::current_exe().ok();
    locate_engine_path(
        resources.as_deref(),
        executable.as_deref(),
        Path::new(env!("CARGO_MANIFEST_DIR")),
        cfg!(debug_assertions),
        "inkvec.exe",
    )
}

fn find_worker(app: &tauri::AppHandle) -> SResult<PathBuf> {
    let resources = app.path().resource_dir().ok();
    let executable = std::env::current_exe().ok();
    locate_engine_path(
        resources.as_deref(),
        executable.as_deref(),
        Path::new(env!("CARGO_MANIFEST_DIR")),
        cfg!(debug_assertions),
        "momo-vector-worker.exe",
    )
}

// 将路径输入与宿主分离，定位测试仍使用真实文件；版本和SHA校验由原入口继续执行。
fn locate_engine_path(
    resources: Option<&Path>,
    executable: Option<&Path>,
    manifest_dir: &Path,
    debug_build: bool,
    name: &str,
) -> SResult<PathBuf> {
    if let Some(dir) = resources {
        let path = dir.join("vector").join(name);
        if path.is_file() {
            return Ok(path);
        }
    }
    let default_debug = manifest_dir.join("target").join("debug");
    if debug_build && executable.and_then(Path::parent) == Some(default_debug.as_path()) {
        let path = manifest_dir.join("resources").join("vector").join(name);
        if path.is_file() {
            return Ok(path);
        }
        return Err(format!(
            "未找到矢量引擎 vector/{name}，默认debug源码资源也缺失；请恢复resources/vector中的引擎与对应清单"
        ));
    }
    Err(format!(
        "未找到随程序提供的矢量引擎 vector/{name}；正式或便携程序禁止回退源码目录，请恢复程序资源中的引擎与对应清单"
    ))
}

/// worker独立清单；每次执行前核对文件长度与SHA，不借用原始Inkvec的runtime.json。
fn worker_provenance(exe: &Path) -> SResult<InkvecProvenance> {
    let manifest = exe
        .parent()
        .ok_or("worker路径无父目录")?
        .join("worker-runtime.json");
    let value: serde_json::Value = serde_json::from_slice(&read_bounded(&manifest, 256 * 1024)?)
        .map_err(|e| format!("worker-runtime.json不合法：{e}"))?;
    if value["schemaVersion"].as_u64() != Some(1)
        || value["engine"].as_str() != Some("momo-constrained-v1")
    {
        return Err("worker清单版本/引擎不匹配".into());
    }
    let version = value["workerVersion"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("worker清单缺少版本")?
        .to_string();
    let expected = value["sha256"].as_str().ok_or("worker清单缺少SHA256")?;
    if expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("worker清单SHA256不合法".into());
    }
    let bytes = read_bounded(exe, 64 * 1024 * 1024)?;
    if value["bytes"].as_u64() != Some(bytes.len() as u64)
        || format!("{:x}", sha2::Sha256::digest(&bytes)) != expected.to_ascii_lowercase()
    {
        return Err("受限worker文件长度/SHA256与独立清单不符，拒绝运行".into());
    }
    Ok(InkvecProvenance {
        version,
        sha256: expected.to_ascii_lowercase(),
    })
}

// 新能力必须属于已核验的同一worker身份；旧清单缺此字段时不发送新请求参数。
fn continuous_source_capability(
    value: &serde_json::Value,
    provenance: &InkvecProvenance,
) -> SResult<bool> {
    if value["workerVersion"].as_str() != Some(provenance.version.as_str())
        || value["sha256"]
            .as_str()
            .map(str::to_ascii_lowercase)
            .as_deref()
            != Some(provenance.sha256.as_str())
    {
        return Err("矢量worker能力清单与已核验的版本/SHA不一致".into());
    }
    match value["capabilities"].get("continuousMaterialSource") {
        None | Some(serde_json::Value::Bool(false)) => Ok(false),
        Some(serde_json::Value::Bool(true))
            if value["flatProfileVersion"].as_u64() == Some(5)
                && value["capabilities"]["continuousMaterialSourceRecipe"].as_str()
                    == Some("native-two-material-center-ms-v1") =>
        {
            Ok(true)
        }
        _ => Err("矢量worker连续材质来源能力/版本/recipe不合法".into()),
    }
}
fn worker_continuous_source_capability(exe: &Path, provenance: &InkvecProvenance) -> SResult<bool> {
    let manifest = exe
        .parent()
        .ok_or("worker路径无父目录")?
        .join("worker-runtime.json");
    let value: serde_json::Value = serde_json::from_slice(&read_bounded(&manifest, 256 * 1024)?)
        .map_err(|e| format!("worker能力清单不合法：{e}"))?;
    continuous_source_capability(&value, provenance)
}

// 只使用已核验exe身份的显式v2能力；旧manifest缺省不发新flag。
fn ridge_source_capability(
    value: &serde_json::Value,
    provenance: &InkvecProvenance,
) -> SResult<bool> {
    if value["workerVersion"].as_str() != Some(provenance.version.as_str())
        || value["sha256"].as_str() != Some(provenance.sha256.as_str())
    {
        return Err("ridge来源能力与已核验版本/SHA不一致".into());
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase", deny_unknown_fields)]
    struct Capability {
        profile_version: u8,
        marker_version: u8,
        recipe: String,
        root_recipe: String,
    }
    let capabilities = match value.get("capabilities") {
        None if matches!(
            provenance.version.as_str(),
            band_profile::VERIFIED_WORKER_VERSION
                | band_profile::GLOBAL_VERIFIED_WORKER_VERSION
                | band_profile::PROTECTED_REFIT_VERIFIED_WORKER_VERSION
                | band_profile::INITIAL_PROTECTION_VERIFIED_WORKER_VERSION
        ) =>
        {
            return Err("worker缺少已核验的来源6表示能力".into());
        }
        None => return Ok(false),
        Some(serde_json::Value::Object(values)) => values,
        _ => return Err("ridge来源能力容器结构不合法".into()),
    };
    if matches!(
        provenance.version.as_str(),
        band_profile::VERIFIED_WORKER_VERSION
            | band_profile::GLOBAL_VERIFIED_WORKER_VERSION
            | band_profile::PROTECTED_REFIT_VERIFIED_WORKER_VERSION
            | band_profile::INITIAL_PROTECTION_VERIFIED_WORKER_VERSION
    ) {
        band_profile::validate_verified_source6_representation(capabilities)?;
    }
    match capabilities.get("ridgeGuidedSource") {
        None | Some(serde_json::Value::Bool(false)) => Ok(false),
        Some(v) => {
            let c: Capability =
                serde_json::from_value(v.clone()).map_err(|_| "ridge来源能力结构不合法")?;
            if c.profile_version != 6
                || c.marker_version != 2
                || c.recipe != "native-two-material-ridge-guided-ms-v2"
                || c.root_recipe != "native-certified-root-piecewise-unique-v3"
                || !matches!(
                    provenance.version.as_str(),
                    "momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build18-ridge-guided-source-v2"
                        | band_profile::WORKER_VERSION
                        | band_profile::VERIFIED_WORKER_VERSION
                        | band_profile::GLOBAL_VERIFIED_WORKER_VERSION
                        | band_profile::PROTECTED_REFIT_VERIFIED_WORKER_VERSION
                        | band_profile::INITIAL_PROTECTION_VERIFIED_WORKER_VERSION
                )
            {
                return Err("ridge来源能力版本/recipe不一致".into());
            }
            Ok(true)
        }
    }
}
fn worker_ridge_source_capability(exe: &Path, provenance: &InkvecProvenance) -> SResult<bool> {
    let manifest = exe
        .parent()
        .ok_or("worker路径无父目录")?
        .join("worker-runtime.json");
    let value = serde_json::from_slice(&read_bounded(&manifest, 256 * 1024)?)
        .map_err(|e| format!("worker能力清单不合法：{e}"))?;
    ridge_source_capability(&value, provenance)
}
fn band_source_capability(
    value: &serde_json::Value,
    provenance: &InkvecProvenance,
) -> SResult<bool> {
    band_profile::capability(value, &provenance.version, &provenance.sha256)
}
fn worker_band_source_capability(exe: &Path, provenance: &InkvecProvenance) -> SResult<bool> {
    let manifest = exe
        .parent()
        .ok_or("worker路径无父目录")?
        .join("worker-runtime.json");
    let value = serde_json::from_slice(&read_bounded(&manifest, 256 * 1024)?)
        .map_err(|e| format!("worker能力清单不合法：{e}"))?;
    band_source_capability(&value, provenance)
}
fn ridge_input_opaque_png(input: &[u8], cancel: &AtomicBool) -> SResult<bool> {
    check_cancel(cancel)?;
    if input.len() < 26
        || &input[..8] != b"\x89PNG\r\n\x1a\n"
        || input[24] != 8
        || !matches!(input[25], 2 | 6)
    {
        return Ok(false);
    }
    let (width, height) = validate_input_header(input)?;
    if width < 5 || height < 5 || u64::from(width) * u64::from(height) > 8_000_000 {
        return Ok(false);
    }
    let mut reader =
        image::ImageReader::with_format(std::io::Cursor::new(input), image::ImageFormat::Png);
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(INPUT_MAX_ALLOC);
    limits.max_image_width = Some(INPUT_MAX_SIDE);
    limits.max_image_height = Some(INPUT_MAX_SIDE);
    reader.limits(limits);
    let rgba = reader
        .decode()
        .map_err(|e| format!("PNG能力预检解码失败：{e}"))?
        .to_rgba8();
    for pixel in rgba.pixels() {
        check_cancel(cancel)?;
        if pixel[3] != 255 {
            return Ok(false);
        }
    }
    check_cancel(cancel)?;
    Ok(true)
}

/// 版本只读锁定 runtime.json 并核对 exe SHA-256（无 publisher 签名，不冒称）。
fn inkvec_provenance(exe: &Path) -> SResult<InkvecProvenance> {
    // 每次核验：不能按路径缓存成功，否则同路径二进制改变后仍被信任。
    let meta_path = exe
        .parent()
        .ok_or("Inkvec路径无父目录")?
        .join("runtime.json");
    let meta: serde_json::Value = serde_json::from_slice(&read_bounded(&meta_path, 256 * 1024)?)
        .map_err(|e| format!("runtime.json不合法：{e}"))?;
    let version = meta["version"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("缺少引擎版本")?;
    let expected = meta["binarySHA256"].as_str().ok_or("缺少引擎SHA256")?;
    if expected.len() != 64 || !expected.bytes().all(|v| v.is_ascii_hexdigit()) {
        return Err("引擎SHA256格式不合法".into());
    }
    let bytes = read_bounded(exe, 64 * 1024 * 1024)?;
    if format!("{:x}", sha2::Sha256::digest(&bytes)) != expected.to_ascii_lowercase() {
        return Err("Inkvec引擎SHA256与runtime.json不符，拒绝运行".into());
    }
    Ok(InkvecProvenance {
        version: version.into(),
        sha256: expected.to_ascii_lowercase(),
    })
}

fn source_band_capability(
    meta: &serde_json::Value,
    provenance: &InkvecProvenance,
) -> SResult<bool> {
    if meta["version"].as_str() != Some(provenance.version.as_str())
        || meta["binarySHA256"]
            .as_str()
            .map(str::to_ascii_lowercase)
            .as_deref()
            != Some(provenance.sha256.as_str())
    {
        return Err("Inkvec来源拟合能力清单与已核验版本/SHA不一致".into());
    }
    match meta.get("sourceBandSchemaVersion") {
        None => Ok(false),
        Some(value)
            if value.as_u64() == Some(1)
                && meta["sourceBandRecipe"].as_str() == Some("conditional-rgb-rounded-band-v1") =>
        {
            Ok(true)
        }
        _ => Err("Inkvec来源拟合能力版本或recipe不合法".into()),
    }
}

fn inkvec_source_band_capability(exe: &Path, provenance: &InkvecProvenance) -> SResult<bool> {
    let manifest = exe
        .parent()
        .ok_or("Inkvec路径无父目录")?
        .join("runtime.json");
    let meta: serde_json::Value = serde_json::from_slice(&read_bounded(&manifest, 256 * 1024)?)
        .map_err(|e| format!("Inkvec来源拟合能力清单不合法：{e}"))?;
    source_band_capability(&meta, provenance)
}

#[cfg(test)]
mod source_band_capability_tests {
    use super::{source_band_capability, InkvecProvenance};
    use serde_json::json;

    fn identity() -> InkvecProvenance {
        InkvecProvenance {
            version: "0.3.1".into(),
            sha256: "a".repeat(64),
        }
    }

    #[test]
    fn old_engine_manifest_does_not_receive_new_flag() {
        let p = identity();
        assert!(!source_band_capability(
            &json!({"version": p.version, "binarySHA256": p.sha256}),
            &p
        )
        .unwrap());
    }

    #[test]
    fn new_capability_requires_matching_identity_and_recipe() {
        let p = identity();
        let valid = json!({"version": p.version, "binarySHA256": p.sha256.to_uppercase(),
            "sourceBandSchemaVersion": 1, "sourceBandRecipe": "conditional-rgb-rounded-band-v1"});
        assert!(source_band_capability(&valid, &p).unwrap());
        for (field, value) in [
            ("version", json!("other")),
            ("binarySHA256", json!("b".repeat(64))),
            ("sourceBandRecipe", json!("other")),
        ] {
            let mut invalid = valid.clone();
            invalid[field] = value;
            assert!(source_band_capability(&invalid, &p).is_err());
        }
    }

    #[test]
    fn malformed_or_unsupported_capability_is_not_silently_enabled() {
        let p = identity();
        for schema in [json!(null), json!(true), json!("1"), json!(0), json!(2)] {
            let meta = json!({"version": p.version, "binarySHA256": p.sha256,
                "sourceBandSchemaVersion": schema, "sourceBandRecipe": "conditional-rgb-rounded-band-v1"});
            assert!(source_band_capability(&meta, &p).is_err());
        }
    }
}

/* ---------------- 子进程（无窗/受限线程/有限超时/可取消/只杀本任务） ---------------- */

struct ChildOutput {
    stderr: Vec<u8>,
}

/// 双线程排空管道防缓冲死锁；轮询取消旗标与超时，取消/超时只 kill 本 child。
fn run_child_with_budget(
    mut cmd: std::process::Command,
    timeout: Duration,
    cancel: &AtomicBool,
) -> SResult<ChildOutput> {
    check_cancel(cancel)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动引擎进程失败：{}", e))?;
    let h_out = child.stdout.take().map(|mut p| {
        std::thread::spawn(move || {
            use std::io::Read;
            let mut buf = Vec::new();
            let _ = (&mut p).take(1024 * 1024 + 1).read_to_end(&mut buf);
            // 继续排空但不保留无界日志，避免子进程被pipe填满锁住。
            let _ = std::io::copy(&mut p, &mut std::io::sink());
            buf
        })
    });
    let h_err = child.stderr.take().map(|mut p| {
        std::thread::spawn(move || {
            use std::io::Read;
            let mut buf = Vec::new();
            let _ = (&mut p).take(1024 * 1024 + 1).read_to_end(&mut buf);
            let _ = std::io::copy(&mut p, &mut std::io::sink());
            buf
        })
    });
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => {}
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                break Err(format!("轮询引擎进程失败：{error}"));
            }
        }
        if cancel.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            break Err("已取消".into());
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            break Err(format!("引擎超时（>{:?}），已终止本任务进程", timeout));
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let out = h_out
        .map(|h| h.join().unwrap_or_default())
        .unwrap_or_default();
    let err = h_err
        .map(|h| h.join().unwrap_or_default())
        .unwrap_or_default();
    let status = status?;
    check_cancel(cancel)?;
    if out.len() > 1024 * 1024 || err.len() > 1024 * 1024 {
        return Err("引擎日志超过1MiB预算".into());
    }
    if !status.success() {
        let msg: String = String::from_utf8_lossy(&err)
            .trim()
            .chars()
            .take(500)
            .collect();
        return Err(format!(
            "Inkvec 退出码 {}：{}",
            status.code().unwrap_or(-1),
            if msg.is_empty() {
                "无错误输出"
            } else {
                msg.as_str()
            }
        ));
    }
    Ok(ChildOutput { stderr: err })
}

#[path = "vector_reference_command.rs"]
mod reference_command;

/// 独立参考Quality分支；不修改下方无参考旧CLI参数和行为。
fn run_inkvec_reference(
    exe: &Path,
    task_dir: &Path,
    reference: &image::RgbaImage,
    original: Option<&image::RgbaImage>,
    tolerance: f64,
    palette_colors: usize,
    cancel: &AtomicBool,
    log: &mut Vec<String>,
) -> SResult<String> {
    check_cancel(cancel)?;
    if !tolerance.is_finite()
        || !(0.5..=8.0).contains(&tolerance)
        || !(2..=16).contains(&palette_colors)
    {
        return Err("参考Quality tau或主体色数无效".into());
    }
    if let Some(original) = original {
        if original.width() == 0
            || original.height() == 0
            || original.width().checked_mul(2) != Some(reference.width())
            || original.height().checked_mul(2) != Some(reference.height())
        {
            return Err("来源拟合必须使用原图与精确2倍参考，拒绝猜测坐标映射".into());
        }
        image::save_buffer(
            task_dir.join("prepared-original.png"),
            original.as_raw(),
            original.width(),
            original.height(),
            image::ColorType::Rgba8,
        )
        .map_err(|e| format!("写独立来源拟合任务原图失败：{e}"))?;
        check_cancel(cancel)?;
    }
    let input = task_dir.join("prepared-reference.png");
    image::save_buffer(
        &input,
        reference.as_raw(),
        reference.width(),
        reference.height(),
        image::ColorType::Rgba8,
    )
    .map_err(|e| format!("写独立参考任务PNG失败：{e}"))?;
    check_cancel(cancel)?;
    let output = task_dir.join("prepared-reference.svg");
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(4))
        .unwrap_or(2);
    let command = if original.is_some() {
        log.push("来源拟合已请求：独立原图与2倍参考分别测量，仅适用细带可采用；实际采用/跳过数量以引擎输出为准，不代表严格保真验收".into());
        reference_command::reference_source_command(
            exe,
            task_dir,
            tolerance,
            palette_colors,
            threads,
        )?
    } else {
        reference_command::reference_command(exe, task_dir, tolerance, palette_colors, threads)?
    };
    log.push(format!("参考Quality参数：--mode quality --max-dim 0 --restore off --sr off --native-alpha --min-area 0 --tau {:.2} --no-gradients --colors {}；保留标准几何/曲线/笔画，不强制可选editability后处理", tolerance, palette_colors));
    let result = run_child_with_budget(command, ENGINE_TIMEOUT, cancel)?;
    check_cancel(cancel)?;
    let stderr: String = String::from_utf8_lossy(&result.stderr)
        .trim()
        .chars()
        .take(300)
        .collect();
    if !stderr.is_empty() {
        log.push(format!("参考Inkvec：{stderr}"));
    }
    String::from_utf8(read_bounded(&output, SVG_MAX_BYTES)?)
        .map_err(|e| format!("参考Inkvec未产出有效SVG：{e}"))
}

fn run_inkvec(
    exe: &Path,
    task_dir: &Path,
    rgba: &image::RgbaImage,
    tolerance: f64,
    cancel: &AtomicBool,
    emit: &dyn Fn(VectorRebuildEvent),
    log: &mut Vec<String>,
) -> SResult<String> {
    check_cancel(cancel)?;
    if !tolerance.is_finite() || !(0.5..=8.0).contains(&tolerance) {
        return Err("原始Inkvec tau必须为0.5..8".into());
    }
    let input_png = task_dir.join("input.png");
    image::save_buffer(
        &input_png,
        rgba.as_raw(),
        rgba.width(),
        rgba.height(),
        image::ColorType::Rgba8,
    )
    .map_err(|e| format!("写任务输入失败：{}", e))?;
    let out_svg = task_dir.join("output.svg");
    let threads = std::thread::available_parallelism()
        .map(|n| n.get().min(4))
        .unwrap_or(2);
    let mut cmd = std::process::Command::new(exe);
    cmd.arg(&input_png)
        .arg("-o")
        .arg(&out_svg)
        .arg("--mode")
        .arg("quality")
        .arg("--max-dim")
        .arg("0")
        .arg("--no-unblock")
        .arg("--no-soft-intake")
        .arg("--restore")
        .arg("off")
        .arg("--sr")
        .arg("off")
        .arg("--native-alpha")
        .arg("--no-harmonize")
        .arg("--no-detect-strokes")
        .arg("--min-area")
        .arg("0")
        .arg("--tau")
        .arg(format!("{:.2}", tolerance))
        .arg("-q")
        .env("RAYON_NUM_THREADS", threads.to_string())
        .current_dir(task_dir);
    emit(VectorRebuildEvent::Stage {
        stage: "Inkvec 追踪中…".into(),
        pct: 0.45,
    });
    let output = run_child_with_budget(cmd, ENGINE_TIMEOUT, cancel)?;
    let stderr_text: String = String::from_utf8_lossy(&output.stderr)
        .trim()
        .chars()
        .take(300)
        .collect();
    if !stderr_text.is_empty() {
        log.push(format!("Inkvec：{}", stderr_text));
    }
    String::from_utf8(read_bounded(&out_svg, SVG_MAX_BYTES)?).map_err(|e| {
        format!(
            "Inkvec 未产出 SVG（按真实失败处理）：{}；stderr：{}",
            e, stderr_text
        )
    })
}

/* ---------------- SVG allowlist 结构审计（roxmltree 完整解析，返回净化 SVG） ---------------- */

/// roxmltree 0.20 移除了 Node::depth()；祖先链计数（含自身与文档节点，作相对深度预算足够）
fn node_depth(node: roxmltree::Node) -> usize {
    node.ancestors().count()
}

fn svg_unitless_scalar(value: &str) -> bool {
    let bytes = value.as_bytes();
    let mut i = 0usize;
    if bytes.get(i).is_some_and(|b| matches!(b, b'+' | b'-')) { i += 1; }
    let start = i;
    while bytes.get(i).is_some_and(u8::is_ascii_digit) { i += 1; }
    let mut digits = i - start;
    if bytes.get(i) == Some(&b'.') {
        i += 1;
        let start = i;
        while bytes.get(i).is_some_and(u8::is_ascii_digit) { i += 1; }
        digits += i - start;
    }
    if digits == 0 { return false; }
    if bytes.get(i).is_some_and(|b| matches!(b, b'e' | b'E')) {
        i += 1;
        if bytes.get(i).is_some_and(|b| matches!(b, b'+' | b'-')) { i += 1; }
        let start = i;
        while bytes.get(i).is_some_and(u8::is_ascii_digit) { i += 1; }
        if i == start { return false; }
    }
    i == bytes.len()
}

fn check_attr_value(el: &str, name: &str, value: &str) -> SResult<()> {
    if name == "clipPathUnits" && !matches!(value, "userSpaceOnUse" | "objectBoundingBox") {
        return Err("clipPathUnits只允许userSpaceOnUse或objectBoundingBox".into());
    }
    if name == "clip-rule" && !matches!(value, "nonzero" | "evenodd") {
        return Err("clip-rule只允许nonzero或evenodd".into());
    }
    if name == "stroke-miterlimit" {
        // 与前端同一ASCII单标量语法，拒绝单位、列表与非有限值。
        let number = value.parse::<f64>().unwrap_or(f64::NAN);
        if !svg_unitless_scalar(value) || !number.is_finite() || !(1.0..=64.0).contains(&number) {
            return Err("stroke-miterlimit须为1..64单个有限无单位数".into());
        }
    }
    let v = value.trim().to_ascii_lowercase();
    if v.contains("javascript:") {
        return Err(format!("{} 属性 {} 含 javascript: 协议（拒绝）", el, name));
    }
    if v.contains("data:") {
        return Err(format!("{} 属性 {} 含 data: 资源（拒绝）", el, name));
    }
    if v.contains("http://")
        || v.contains("https://")
        || v.contains("ftp://")
        || v.contains("file://")
        || v.starts_with("//")
    {
        return Err(format!("{} 属性 {} 含外部 URL（拒绝）", el, name));
    }
    if v.contains('\\') {
        return Err(format!("{} 属性 {} 含反斜杠引用（拒绝）", el, name));
    }
    for m in v.match_indices("url(") {
        let rest = &v[m.0..];
        let inner_end = rest.find(')').ok_or("url() 未闭合（拒绝）")?;
        let inner = rest[4..inner_end].trim();
        if !inner.starts_with('#') || inner.contains(' ') {
            return Err(format!(
                "{} 属性 {} 的 url() 只允许文档内 # 引用（拒绝）",
                el, name
            ));
        }
    }
    if (name == "href" || name == "xlink:href") && !value.is_empty() && !value.starts_with('#') {
        return Err(format!("{} 属性 {} 只允许文档内 # 引用（拒绝）", el, name));
    }
    if name == "color-interpolation" && !matches!(value.trim(), "auto" | "sRGB" | "linearRGB") {
        return Err(format!(
            "{} 属性 {} 只允许 auto、sRGB 或 linearRGB（拒绝）",
            el, name
        ));
    }
    Ok(())
}

fn allowed_attrs(tag: &str) -> Option<&'static [&'static str]> {
    const P: &[&str] = &[
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const G: &[&str] = &[
        "id",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const PATH: &[&str] = &[
        "id",
        "d",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const CIRCLE: &[&str] = &[
        "id",
        "cx",
        "cy",
        "r",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const ELLIPSE: &[&str] = &[
        "id",
        "cx",
        "cy",
        "rx",
        "ry",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const RECT: &[&str] = &[
        "id",
        "x",
        "y",
        "width",
        "height",
        "rx",
        "ry",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const LINE: &[&str] = &[
        "id",
        "x1",
        "y1",
        "x2",
        "y2",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    const POLY: &[&str] = &[
        "id",
        "points",
        "transform",
        "fill",
        "fill-rule",
        "clip-rule",
        "fill-opacity",
        "stroke",
        "stroke-width",
        "stroke-opacity",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-miterlimit",
        "stroke-dasharray",
        "opacity",
        "clip-path",
    ];
    let _ = P;
    Some(match tag {
        "svg" => &[
            "xmlns",
            "width",
            "height",
            "viewBox",
            "version",
            "id",
            "x",
            "y",
            "preserveAspectRatio",
        ],
        "text" => &[
            "space",
            "font-family",
            "font-weight",
            "font-style",
            "font-size",
            "letter-spacing",
            "text-anchor",
            "fill",
            "transform",
        ],
        "tspan" => &["x", "y"],
        "g" => G,
        "path" => PATH,
        "defs" => &["id"],
        "clipPath" => &["id", "clipPathUnits", "transform"],
        "title" | "desc" => &["id"],
        "linearGradient" => &[
            "id",
            "x1",
            "y1",
            "x2",
            "y2",
            "gradientUnits",
            "gradientTransform",
            "spreadMethod",
            "color-interpolation",
            "href",
        ],
        "radialGradient" => &[
            "id",
            "cx",
            "cy",
            "r",
            "fx",
            "fy",
            "fr",
            "gradientUnits",
            "gradientTransform",
            "spreadMethod",
            "color-interpolation",
            "href",
        ],
        "stop" => &["offset", "stop-color", "stop-opacity"],
        "circle" => CIRCLE,
        "ellipse" => ELLIPSE,
        "rect" => RECT,
        "line" => LINE,
        "polyline" | "polygon" => POLY,
        "metadata" => &["id"],
        _ => return None,
    })
}

/// 校验并序列化单个元素。in_metadata：处于 metadata 子树（只允许 RDF/DC 命名空间元素）。
/// 输出写入 out（根元素已带 xmlns 声明，rdf:/dc: 前缀在根上统一声明）。
fn serialize_element(
    el: roxmltree::Node,
    in_metadata: bool,
    out: &mut String,
    counts: &mut usize,
) -> SResult<()> {
    *counts += 1;
    if *counts > SVG_MAX_ELEMENTS {
        return Err(format!("SVG 元素数量超出预算（>{}）", SVG_MAX_ELEMENTS));
    }
    if node_depth(el) > SVG_MAX_DEPTH {
        return Err(format!("SVG 嵌套深度超出预算（>{}）", SVG_MAX_DEPTH));
    }
    let tag = el.tag_name();
    let local = tag.name();
    let ns = tag.namespace().unwrap_or("");
    if in_metadata {
        // metadata 子树：只允许 RDF/DC 命名空间元素（明确安全处理；<script> 在此被拒）
        if ns != RDF_NS && ns != DC_NS {
            return Err(format!(
                "metadata 内元素 <{}> 不在 RDF/DC 命名空间允许表（拒绝）",
                local
            ));
        }
        let prefix = if ns == RDF_NS { "rdf" } else { "dc" };
        out.push_str(&format!("<{}:{}", prefix, local));
        for attr in el.attributes() {
            if attr.name() == "xmlns" || attr.name().starts_with("xmlns:") {
                continue; // 根上统一声明
            }
            let aname_raw = attr.name();
            if aname_raw.starts_with("on") || aname_raw == "style" {
                return Err(format!("metadata 内禁止属性 {}（拒绝）", aname_raw));
            }
            let ans = attr.namespace().unwrap_or("");
            let aname = if ans.is_empty() {
                attr.name().to_string()
            } else if ans == RDF_NS {
                format!("rdf:{}", attr.name())
            } else if ans == DC_NS {
                format!("dc:{}", attr.name())
            } else {
                return Err(format!(
                    "metadata 内属性 {} 命名空间不允许（拒绝）",
                    attr.name()
                ));
            };
            check_attr_value(local, &aname, attr.value())?;
            out.push_str(&format!(" {}=\"{}\"", aname, escape_attr(attr.value())));
        }
        out.push('>');
        serialize_children(el, true, out, counts)?;
        out.push_str(&format!("</{}:{}>", prefix, local));
        return Ok(());
    }
    let attrs = allowed_attrs(local).ok_or(format!(
        "元素 <{}>（ns={}）不在 SVG allowlist（拒绝）",
        local, ns
    ))?;
    if ns != SVG_NS {
        return Err(format!("元素 <{}> 命名空间不是 SVG（拒绝）", local));
    }
    out.push('<');
    out.push_str(local);
    for attr in el.attributes() {
        let aname = attr.name();
        if aname == "xmlns" || aname.starts_with("xmlns:") {
            continue; // 根上统一声明
        }
        let ans = attr.namespace().unwrap_or("");
        if ans.is_empty() {
            if local.starts_with("on") || aname.starts_with("on") {
                return Err(format!("<{}> 禁止事件属性 {}（拒绝）", local, aname));
            }
            if aname == "style" {
                return Err(format!(
                    "<{}> 禁止 style 属性（拒绝自造 CSS 黑名单）",
                    local
                ));
            }
            if !attrs.contains(&aname) {
                return Err(format!("<{}> 不允许属性 {}（拒绝）", local, aname));
            }
            check_attr_value(local, aname, attr.value())?;
            out.push_str(&format!(" {}=\"{}\"", aname, escape_attr(attr.value())));
        } else if ans == "http://www.w3.org/XML/1998/namespace"
            && aname == "space"
            && local == "text"
            && attr.value() == "preserve"
        {
            out.push_str(" xml:space=\"preserve\"");
        } else {
            // 带前缀属性：只放行 xlink:href（roxmltree 解析后 ns 为 XLink 命名空间）
            if !(ans == "http://www.w3.org/1999/xlink" && aname == "href") {
                return Err(format!("<{}> 禁止带前缀属性 {}（拒绝）", local, aname));
            }
            check_attr_value(local, "xlink:href", attr.value())?;
            out.push_str(&format!(" href=\"{}\"", escape_attr(attr.value())));
        }
    }
    out.push('>');
    serialize_children(el, local == "metadata", out, counts)?;
    out.push_str(&format!("</{}>", local));
    Ok(())
}

fn serialize_children(
    el: roxmltree::Node,
    in_metadata: bool,
    out: &mut String,
    counts: &mut usize,
) -> SResult<()> {
    for child in el.children() {
        match child.node_type() {
            roxmltree::NodeType::Element => serialize_element(child, in_metadata, out, counts)?,
            roxmltree::NodeType::Text => {
                let text = child.text().unwrap_or("");
                if in_metadata {
                    out.push_str(&escape_text(text)); // metadata 内文本（dc:creator 等）惰性，转义后放行
                } else if text.trim().is_empty() {
                    out.push_str(text);
                } else {
                    let parent_tag = el.tag_name().name();
                    if !["title", "desc", "text", "tspan"].contains(&parent_tag) {
                        return Err(format!("<{}> 内不允许文本内容（拒绝）", parent_tag));
                    }
                    out.push_str(&escape_text(text));
                }
            }
            // 注释/PI/CDATA：注释与 PI 丢弃（不进入产物），CDATA 由解析器展开为文本
            _ => {}
        }
    }
    Ok(())
}

fn escape_attr(v: &str) -> String {
    v.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn escape_text(t: &str) -> String {
    t.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// 成熟svgtypes解析路径命令（含隐式重复），在usvg/渲染前限制几何资源。
fn validate_svg_geometry(doc: &roxmltree::Document) -> SResult<()> {
    use svgtypes::PathSegment::*;
    let elements: Vec<_> = doc.descendants().filter(|n| n.is_element()).collect();
    if elements.len() > SVG_MAX_ELEMENTS {
        return Err("SVG元素超过预算".into());
    }
    let index: HashMap<_, _> = elements
        .iter()
        .enumerate()
        .map(|(i, n)| (n.id(), i))
        .collect();
    let mut ids = HashMap::new();
    let mut graph = vec![Vec::new(); elements.len()];
    let mut commands = 0usize;
    let mut numbers = 0usize;
    for (i, node) in elements.iter().enumerate() {
        if let Some(id) = node.attribute("id") {
            if ids.insert(id, i).is_some() {
                return Err("SVG包含重复ID".into());
            }
        }
        graph[i].extend(
            node.children()
                .filter_map(|child| index.get(&child.id()).copied()),
        );
        if let Some(path) = node.attribute("d") {
            for segment in svgtypes::PathParser::from(path) {
                commands += 1;
                if commands > 500_000 {
                    return Err("SVG路径命令超过预算".into());
                }
                let values: Vec<f64> = match segment.map_err(|e| format!("路径语法无效：{e}"))?
                {
                    MoveTo { x, y, .. } | LineTo { x, y, .. } | SmoothQuadratic { x, y, .. } => {
                        vec![x, y]
                    }
                    HorizontalLineTo { x, .. } => vec![x],
                    VerticalLineTo { y, .. } => vec![y],
                    CurveTo {
                        x1,
                        y1,
                        x2,
                        y2,
                        x,
                        y,
                        ..
                    } => vec![x1, y1, x2, y2, x, y],
                    SmoothCurveTo { x2, y2, x, y, .. } => vec![x2, y2, x, y],
                    Quadratic { x1, y1, x, y, .. } => vec![x1, y1, x, y],
                    EllipticalArc {
                        rx,
                        ry,
                        x_axis_rotation,
                        x,
                        y,
                        ..
                    } => vec![rx, ry, x_axis_rotation, x, y],
                    ClosePath { .. } => vec![],
                };
                numbers += values.len();
                if numbers > 2_000_000
                    || values
                        .iter()
                        .any(|n| !n.is_finite() || n.abs() > 10_000_000.)
                {
                    return Err("SVG数值非有限或超过预算".into());
                }
            }
        }
        for attr in node.attributes() {
            if [
                "points",
                "viewBox",
                "x",
                "y",
                "x1",
                "x2",
                "y1",
                "y2",
                "cx",
                "cy",
                "rx",
                "ry",
                "r",
                "fx",
                "fy",
                "fr",
                "width",
                "height",
                "stroke-width",
                "stroke-miterlimit",
                "stroke-dasharray",
                "opacity",
                "fill-opacity",
                "stroke-opacity",
                "offset",
                "stop-opacity",
            ]
            .contains(&attr.name())
            {
                if attr.name() == "stroke-dasharray" && attr.value().trim() == "none" {
                    continue;
                }
                for value in svgtypes::LengthListParser::from(attr.value()) {
                    numbers += 1;
                    let value = value.map_err(|e| format!("SVG数值语法无效：{e}"))?.number;
                    if numbers > 2_000_000 || !value.is_finite() || value.abs() > 10_000_000. {
                        return Err("SVG数值非有限或超过预算".into());
                    }
                }
            }
        }
        for attr in ["transform", "gradientTransform"] {
            if let Some(value) = node.attribute(attr) {
                for token in svgtypes::TransformListParser::from(value) {
                    commands += 1;
                    if commands > 500_000 {
                        return Err("SVG变换命令超过预算".into());
                    }
                    token.map_err(|e| format!("变换语法无效：{e}"))?;
                }
                let t: svgtypes::Transform =
                    value.parse().map_err(|e| format!("变换语法无效：{e}"))?;
                if [t.a, t.b, t.c, t.d, t.e, t.f]
                    .iter()
                    .any(|v| !v.is_finite() || v.abs() > 10_000_000.)
                {
                    return Err("SVG变换超过有限坐标预算".into());
                }
            }
        }
    }
    for (i, node) in elements.iter().enumerate() {
        if node.tag_name().namespace() != Some(SVG_NS) {
            continue;
        }
        for attr in node.attributes() {
            let value = attr.value().trim();
            let reference = if attr.name() == "href" {
                value.strip_prefix('#')
            } else if value.to_ascii_lowercase().starts_with("url(") {
                Some(
                    value[4..]
                        .strip_suffix(')')
                        .ok_or("引用语法无效")?
                        .trim()
                        .strip_prefix('#')
                        .ok_or("仅支持内部引用")?,
                )
            } else {
                None
            };
            if let Some(target) = reference {
                let &j = ids.get(target).ok_or("SVG内部引用缺少目标")?;
                let tag = elements[j].tag_name().name();
                if if attr.name() == "clip-path" {
                    tag != "clipPath"
                } else {
                    tag != "linearGradient" && tag != "radialGradient"
                } {
                    return Err("SVG引用目标类型不符".into());
                }
                graph[i].push(j);
            }
        }
    }
    let mut colors = vec![0u8; elements.len()];
    for i in 0..elements.len() {
        if colors[i] == 2 {
            continue;
        }
        let mut stack = vec![(i, 0usize)];
        while let Some((current, next)) = stack.last_mut() {
            if *next == 0 {
                colors[*current] = 1;
            }
            if let Some(&target) = graph[*current].get(*next) {
                *next += 1;
                if colors[target] == 1 {
                    return Err("SVG存在循环引用".into());
                }
                if colors[target] == 0 {
                    stack.push((target, 0));
                }
            } else {
                colors[*current] = 2;
                stack.pop();
            }
            if stack.len() > SVG_MAX_DEPTH {
                return Err("SVG引用链超过预算".into());
            }
        }
    }
    Ok(())
}

/// 可编辑文字只放行本机生成的简单子集；禁止CSS、引用与不受控嵌套。
fn validate_svg_text(doc: &roxmltree::Document) -> SResult<()> {
    let mut characters = 0usize;
    for node in doc.descendants().filter(|n| n.is_element()) {
        let tag = node.tag_name().name();
        let parent = node
            .parent_element()
            .map(|p| p.tag_name().name())
            .unwrap_or("");
        if (tag == "text" && parent != "svg")
            || (tag == "tspan" && parent != "text")
            || (["text", "tspan"].contains(&parent) && tag != "tspan")
        {
            return Err("SVG文字层级无效".into());
        }
        if !["text", "tspan"].contains(&tag) {
            continue;
        }
        for child in node.children().filter(|n| n.is_text()) {
            characters += child.text().unwrap_or("").chars().count();
        }
        if characters > 16384 {
            return Err("SVG文字超过字符预算".into());
        }
        for a in node.attributes() {
            let (name, v) = (a.name(), a.value());
            if name == "space" && v != "preserve"
                || name == "font-family"
                    && (v.is_empty() || v.len() > 1024 || v.contains(['{', '}', '<', '>']))
                || name == "font-style" && !["normal", "italic", "oblique"].contains(&v)
                || name == "text-anchor" && !["start", "middle", "end"].contains(&v)
                || name == "fill"
                    && !(v.len() == 7
                        && v.starts_with('#')
                        && v[1..].bytes().all(|c| c.is_ascii_hexdigit()))
            {
                return Err("SVG文字属性值无效".into());
            }
            let scalar = |s: &str| {
                s.parse::<f64>()
                    .ok()
                    .filter(|n| n.is_finite() && n.abs() <= 100000.)
            };
            if ["font-size", "font-weight", "letter-spacing", "x", "y"].contains(&name) {
                let n = scalar(v).ok_or("SVG文字数值无效")?;
                if name == "font-size" && n <= 0.
                    || name == "font-weight" && !(1. ..=1000.).contains(&n)
                {
                    return Err("SVG文字数值范围无效".into());
                }
            }
            if name == "transform" {
                let inner = v
                    .strip_prefix("matrix(")
                    .and_then(|v| v.strip_suffix(')'))
                    .ok_or("SVG文字矩阵无效")?;
                let parts: Vec<&str> = inner
                    .split(|c: char| c.is_ascii_whitespace() || c == ',')
                    .filter(|s| !s.is_empty())
                    .collect();
                if parts.len() != 6 || parts.iter().any(|v| scalar(v).is_none()) {
                    return Err("SVG文字矩阵无效".into());
                }
            }
        }
    }
    Ok(())
}

/// 审计并净化：返回的字符串是实际检查过的那份的规范化序列化（调用方必须保存它）。
pub fn audit_svg(svg: &str) -> SResult<String> {
    if svg.len() > SVG_MAX_BYTES {
        return Err(format!(
            "SVG 输出超过体积预算（{}MB）",
            SVG_MAX_BYTES / 1024 / 1024
        ));
    }
    // roxmltree 默认拒绝 DTD（allow_dtd=false）：DOCTYPE/ENTITY 直接解析失败；
    // 重复属性/无引号属性/未闭合/未绑定前缀同样解析层拒绝。
    let doc = roxmltree::Document::parse_with_options(
        svg,
        roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: (SVG_MAX_ELEMENTS * 3) as u32,
        },
    )
    .map_err(|e| format!("SVG 非良构 XML（拒绝）：{}", e))?;
    if doc
        .descendants()
        .any(|n| matches!(n.node_type(), roxmltree::NodeType::PI))
    {
        return Err("禁止SVG处理指令".into());
    }
    validate_svg_text(&doc)?;
    validate_svg_geometry(&doc)?;
    let root = doc.root_element();
    if root.tag_name().name() != "svg" || root.tag_name().namespace().unwrap_or("") != SVG_NS {
        return Err(format!(
            "根元素必须是 SVG 命名空间的 <svg>（拒绝，实际 {} ns={}）",
            root.tag_name().name(),
            root.tag_name().namespace().unwrap_or("")
        ));
    }
    // 文档级：根外只允许空白文本与注释（PI 由解析选项拒绝/丢弃，DOCTYPE 已拒）
    let mut seen_root = false;
    for node in doc.root().children() {
        match node.node_type() {
            roxmltree::NodeType::Element => {
                if seen_root {
                    return Err("文档只允许一个根元素（拒绝）".into());
                }
                seen_root = true;
            }
            roxmltree::NodeType::Text => {
                if !node.text().unwrap_or("").trim().is_empty() {
                    return Err("根元素之外不允许文本（拒绝）".into());
                }
            }
            _ => {}
        }
    }
    let mut out = String::with_capacity(svg.len());
    out.push_str(&format!(
        "<svg xmlns=\"{}\" xmlns:rdf=\"{}\" xmlns:dc=\"{}\"",
        SVG_NS, RDF_NS, DC_NS
    ));
    // 根属性（先输出，除 xmlns 声明外逐个校验）
    let mut counts = 0usize;
    {
        let attrs = allowed_attrs("svg").unwrap();
        for attr in root.attributes() {
            let aname = attr.name();
            if aname == "xmlns" || aname.starts_with("xmlns:") {
                continue;
            }
            if attr.namespace().unwrap_or("") != "" {
                return Err(format!("<svg> 禁止带前缀属性 {}（拒绝）", aname));
            }
            if !attrs.contains(&aname) {
                return Err(format!("<svg> 不允许属性 {}（拒绝）", aname));
            }
            check_attr_value("svg", aname, attr.value())?;
            out.push_str(&format!(" {}=\"{}\"", aname, escape_attr(attr.value())));
        }
    }
    out.push('>');
    serialize_children(root, false, &mut out, &mut counts)?;
    out.push_str("</svg>");
    // 二次解析：保证序列化产物自身良构（防御序列化器缺陷）
    roxmltree::Document::parse(&out)
        .map_err(|e| format!("净化后 SVG 非良构（内部错误）：{}", e))?;
    Ok(out)
}

/* ---------------- 对象列表（usvg 归一化：形状→path，绝对坐标） ---------------- */

fn extract_objects(svg: &str) -> SResult<(Vec<VectorRebuildObject>, bool)> {
    let opt = resvg::usvg::Options::default();
    let tree = resvg::usvg::Tree::from_str(svg, &opt)
        .map_err(|e| format!("usvg 解析失败（对象提取）：{}", e))?;
    let mut out = Vec::new();
    let mut truncated = false;
    let mut seq = 0usize;
    fn walk(
        node: &resvg::usvg::Node,
        out: &mut Vec<VectorRebuildObject>,
        truncated: &mut bool,
        seq: &mut usize,
    ) {
        if out.len() >= OBJECTS_MAX {
            *truncated = true;
            return;
        }
        if let resvg::usvg::Node::Path(p) = node {
            let fill = p.fill().and_then(|f| match f.paint() {
                resvg::usvg::Paint::Color(c) => {
                    Some(format!("#{:02x}{:02x}{:02x}", c.red, c.green, c.blue))
                }
                _ => None, // 渐变等复合填充：不伪称纯色
            });
            let fill_rule = p.fill().map(|f| match f.rule() {
                resvg::usvg::FillRule::EvenOdd => "evenodd".to_string(),
                resvg::usvg::FillRule::NonZero => "nonzero".to_string(),
            });
            let fill_opacity = p.fill().and_then(|f| {
                let o = f.opacity().get();
                if o < 1.0 {
                    Some(o as f64)
                } else {
                    None
                }
            });
            let (stroke, stroke_width) = p
                .stroke()
                .map(|s| {
                    let color = match s.paint() {
                        resvg::usvg::Paint::Color(c) => {
                            format!("#{:02x}{:02x}{:02x}", c.red, c.green, c.blue)
                        }
                        _ => "none".to_string(),
                    };
                    (Some(color), Some(s.width().get() as f64))
                })
                .unwrap_or((None, None));
            out.push(VectorRebuildObject {
                id: if p.id().is_empty() {
                    format!("path#obj_{}", *seq)
                } else {
                    format!("path#{}", p.id())
                },
                tag: "path".into(),
                // 绝对命令仍处于局部坐标；父组/路径自身变换必须经下面matrix保留。
                path: Some(path_data_to_string(p.data())),
                transform: {
                    let t = p.abs_transform();
                    Some(format!(
                        "matrix({} {} {} {} {} {})",
                        t.sx, t.ky, t.kx, t.sy, t.tx, t.ty
                    ))
                },
                fill,
                fill_rule,
                stroke,
                stroke_width,
                stroke_linecap: p.stroke().map(|s| match s.linecap() {
                    resvg::usvg::LineCap::Butt => VectorRebuildStrokeLinecap::Butt,
                    resvg::usvg::LineCap::Round => VectorRebuildStrokeLinecap::Round,
                    resvg::usvg::LineCap::Square => VectorRebuildStrokeLinecap::Square,
                }),
                stroke_linejoin: p.stroke().map(|s| match s.linejoin() {
                    resvg::usvg::LineJoin::Miter => VectorRebuildStrokeLinejoin::Miter,
                    resvg::usvg::LineJoin::MiterClip => VectorRebuildStrokeLinejoin::MiterClip,
                    resvg::usvg::LineJoin::Round => VectorRebuildStrokeLinejoin::Round,
                    resvg::usvg::LineJoin::Bevel => VectorRebuildStrokeLinejoin::Bevel,
                }),
                opacity: fill_opacity,
            });
            *seq += 1;
        }
        if let resvg::usvg::Node::Group(g) = node {
            for child in g.children() {
                walk(child, out, truncated, seq);
            }
        }
    }
    walk(
        &resvg::usvg::Node::Group(Box::new(tree.root().clone())),
        &mut out,
        &mut truncated,
        &mut seq,
    );
    Ok((out, truncated))
}

/// tiny_skia_path::Path → SVG path d 字符串（M/L/Q/C/Z，两位小数对齐 inkvec 输出风格）
fn path_data_to_string(path: &resvg::tiny_skia::Path) -> String {
    use resvg::tiny_skia::PathSegment;
    let mut s = String::new();
    for seg in path.segments() {
        match seg {
            PathSegment::MoveTo(p) => s.push_str(&format!("M{:.2},{:.2}", p.x, p.y)),
            PathSegment::LineTo(p) => s.push_str(&format!("L{:.2},{:.2}", p.x, p.y)),
            PathSegment::QuadTo(c, p) => {
                s.push_str(&format!("Q{:.2},{:.2} {:.2},{:.2}", c.x, c.y, p.x, p.y))
            }
            PathSegment::CubicTo(c1, c2, p) => s.push_str(&format!(
                "C{:.2},{:.2} {:.2},{:.2} {:.2},{:.2}",
                c1.x, c1.y, c2.x, c2.y, p.x, p.y
            )),
            PathSegment::Close => s.push('Z'),
        }
    }
    s
}

/* ---------------- 质量（source/render 回比复用 vec_score） ---------------- */

#[cfg(test)]
fn apply_alpha_interior_quality(
    input: &[u8],
    source: &image::RgbaImage,
    rendered: &image::RgbaImage,
    quality: &mut VectorRebuildQuality,
    cancel: &AtomicBool,
    log: &mut Vec<String>,
) -> SResult<()> {
    apply_alpha_interior_quality_except(input, source, rendered, quality, cancel, log, None)
}
fn apply_alpha_interior_quality_except(
    input: &[u8],
    source: &image::RgbaImage,
    rendered: &image::RgbaImage,
    quality: &mut VectorRebuildQuality,
    cancel: &AtomicBool,
    log: &mut Vec<String>,
    cleared: Option<&[bool]>,
) -> SResult<()> {
    check_cancel(cancel)?;
    if cleared.is_some_and(|v| v.len() != source.width() as usize * source.height() as usize) {
        return Err("文字像素排除图尺寸不符".into());
    }
    const PROFILE: &str = "alpha-interior-loss-v1";
    if !quality.profile.contains(PROFILE) {
        quality.profile.push_str(&format!(" + {PROFILE}"));
    }
    if quality.status != "FAIL" {
        quality.status = "NEEDS_REVIEW".into();
    }
    let (w, h) = source.dimensions();
    let unverified = if source.dimensions() != rendered.dimensions() {
        Some(format!(
            "原图{w}×{h}与实际渲染{}×{}不一致，逐像素映射未验证",
            rendered.width(),
            rendered.height()
        ))
    } else if w <= 2 || h <= 2 {
        Some(format!("原图{w}×{h}没有完整3×3内部区域"))
    } else {
        validate_raw_metadata(input)
            .err()
            .map(|reason| format!("原图方向/ICC像素映射未验证：{reason}"))
    };
    check_cancel(cancel)?;
    if let Some(reason) = unverified {
        let message = format!("内部Alpha丢失未校验：{reason}");
        log.push(message.clone());
        quality.issues.push(VectorRebuildIssue {
            code: "alpha_interior_unverified".into(),
            message,
            object_id: None,
            bounds: None,
        });
        return Ok(());
    }
    // 无3×3确证的弱孤点/AA也要可定位地报告，不能因硬门只查内部而静默漏报。
    let (mut weak_count, mut wx, mut wy, mut wr, mut wb) = (0u64, w, h, 0u32, 0u32);
    for y in 0..h {
        check_cancel(cancel)?;
        for x in 0..w {
            let i = y as usize * w as usize + x as usize;
            if cleared.is_some_and(|v| v[i]) {
                continue;
            }
            let alpha = source.get_pixel(x, y)[3];
            if (1..=5).contains(&alpha) && rendered.get_pixel(x, y)[3] == 0 {
                weak_count += 1;
                wx = wx.min(x);
                wy = wy.min(y);
                wr = wr.max(x);
                wb = wb.max(y);
            }
        }
    }
    if weak_count > 0 {
        quality.issues.push(VectorRebuildIssue{code:"weak_alpha_unverified".into(),message:format!("{weak_count}个源Alpha1–5的像素在渲染中为透明；含孤点/抗锯齿边缘，须逐区复核，不能视为Alpha合格"),object_id:None,bounds:Some(VectorRebuildBounds{x:f64::from(wx),y:f64::from(wy),width:f64::from(wr-wx+1),height:f64::from(wb-wy+1)})});
    }
    // 只检查源图3×3完全同RGBA的内部中心。先筛透明度，无额外掩码/缩放/阈值。
    let (mut count, mut min_x, mut min_y, mut max_x, mut max_y) = (0u64, w, h, 0u32, 0u32);
    for y in 1..h - 1 {
        check_cancel(cancel)?;
        for x in 1..w - 1 {
            if cleared.is_some_and(|v| v[y as usize * w as usize + x as usize]) {
                continue;
            }
            let center = source.get_pixel(x, y);
            if center[3] == 0 || rendered.get_pixel(x, y)[3] != 0 {
                continue;
            }
            if (y - 1..=y + 1)
                .all(|sy| (x - 1..=x + 1).all(|sx| source.get_pixel(sx, sy) == center))
            {
                count += 1;
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
            }
        }
    }
    check_cancel(cancel)?;
    if count > 0 {
        let message =
            format!("确证{count}个原图内部像素（3×3相同RGBA、Alpha>0）在实际SVG渲染中变为全透明");
        log.push(format!(
            "{message}；像素bounds=({min_x},{min_y},{},{})",
            max_x - min_x + 1,
            max_y - min_y + 1
        ));
        quality.status = "FAIL".into();
        quality.issues.push(VectorRebuildIssue {
            code: "alpha_interior_loss".into(),
            message,
            object_id: None,
            // 合并已证实的像素单元，不膨胀为未测量的整个对象范围。
            bounds: Some(VectorRebuildBounds {
                x: f64::from(min_x),
                y: f64::from(min_y),
                width: f64::from(max_x - min_x + 1),
                height: f64::from(max_y - min_y + 1),
            }),
        });
    } else {
        log.push("内部Alpha检查：未发现符合3×3条件的非零像素变全透明；不代表完整质量通过".into());
    }
    Ok(())
}

struct BaselineReport {
    passed: Option<bool>,
    rmse: Option<f64>,
    edge_iou: Option<f64>,
    alpha_iou: Option<f64>,
}

fn build_quality(
    engine: &str,
    svg: &str,
    rgba: &image::RgbaImage,
    baseline: Option<BaselineReport>,
    log: &mut Vec<String>,
) -> VectorRebuildQuality {
    // 回比指标（双方共用 vec_score，给 RMSE/边缘/透明轮廓数值）
    let scored = crate::vec_score::score_candidate(svg, rgba, 100_000, 0.1).ok();
    if let Some(sc) = scored {
        log.push(format!(
            "回比：RMSE {:.3} / 边缘 IoU {:.1}% / 透明轮廓 {:.1}%",
            sc.rmse,
            sc.edge_iou * 100.0,
            sc.alpha_iou * 100.0
        ));
    }
    if engine == "vtracer-baseline" {
        // 基线：旧 vec::run_core 门槛只作对照记录（旧 profile），不与严格 profile 混淆；
        // 本轮状态机只产出 NEEDS_REVIEW / FAIL。
        if let Some(b) = baseline {
            let status = if b.passed == Some(false) {
                "FAIL"
            } else {
                "NEEDS_REVIEW"
            };
            log.push(format!(
                "基线旧门槛对照：qualityPassed={:?}（RMSE {:?} / 边缘 {:?} / 透明 {:?}）→ {}",
                b.passed, b.rmse, b.edge_iou, b.alpha_iou, status
            ));
            return VectorRebuildQuality {
                status: status.into(),
                profile: "旧 VTracer 门槛（vec::run_core balanced rmse≤0.14/边缘≥0.52/透明≥0.92，仅对照非严格验收）".into(),
                issues: Vec::new(),
                rmse: b.rmse.or(scored.map(|s| s.rmse)),
                edge_iou: b.edge_iou.or(scored.map(|s| s.edge_iou)),
                alpha_iou: b.alpha_iou.or(scored.map(|s| s.alpha_iou)),
                max_measured_boundary_error: None,
                sampling_step: None,
            };
        }
    }
    match scored {
        Some(sc) => VectorRebuildQuality {
            status: "NEEDS_REVIEW".into(),
            profile: "vec_score-v1·resvg-1024 白底回比（Inkvec 严格几何/色差/拓扑阈值未验证，仅 source/render 回比指标，不可映射 PASS）".into(),
            issues: Vec::new(),
            rmse: Some(sc.rmse),
            edge_iou: Some(sc.edge_iou),
            alpha_iou: Some(sc.alpha_iou),
            max_measured_boundary_error: None,
            sampling_step: None,
        },
        None => VectorRebuildQuality {
            status: "NEEDS_REVIEW".into(),
            profile: "vec_score 回比失败（按未验证处理）".into(),
            issues: vec![VectorRebuildIssue { code: "score_failed".into(), message: "回比渲染失败".into(), object_id: None, bounds: None }],
            rmse: None,
            edge_iou: None,
            alpha_iou: None,
            max_measured_boundary_error: None,
            sampling_step: None,
        },
    }
}

/* ---------------- 单测 ---------------- */
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projective_presentation_attributes_keep_strict_values() {
        for tag in ["g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"] {
            let attrs = allowed_attrs(tag).unwrap();
            assert!(attrs.contains(&"clip-rule"));
            assert!(attrs.contains(&"stroke-miterlimit"));
            for rule in ["nonzero", "evenodd"] { assert!(check_attr_value(tag,"clip-rule",rule).is_ok()); }
            for value in ["1", "4", "64", "+4.0", "4e0"] { assert!(check_attr_value(tag,"stroke-miterlimit",value).is_ok()); }
            for rule in ["EvenOdd", "inherit", "nonzero evenodd", "url(#x)", ""] { assert!(check_attr_value(tag,"clip-rule",rule).is_err()); }
            for value in ["NaN", "Infinity", "inf", "0", ".99", "65", "4px", "4 5", "4,5", " 4", "4 ", "4e999", "４", ""] { assert!(check_attr_value(tag,"stroke-miterlimit",value).is_err()); }
        }
    }

    #[test]
    fn projective_clip_path_roundtrip_and_reference_gates() {
        let svg = format!(r##"<svg xmlns="{SVG_NS}" width="20" height="15" viewBox="0 0 20 15"><defs><clipPath id="c" clipPathUnits="userSpaceOnUse"><path d="M0 0H20V15H0ZM8 0H20V15H8Z" clip-rule="evenodd"/></clipPath></defs><g clip-path="url(#c)"><path d="M1 1H11V11H1ZM4 4H8V8H4Z" fill-rule="evenodd" fill="#f02010" stroke="none" stroke-miterlimit="4"/></g></svg>"##);
        let clean = audit_svg(&svg).expect("完整冻结裁切SVG须通过原生审计");
        assert!(clean.contains("clipPathUnits=\"userSpaceOnUse\""));
        assert!(clean.contains("clip-rule=\"evenodd\""));
        assert_eq!(audit_svg(&clean).unwrap(), clean);
        crate::vec_score::render_svg(&clean,20).expect("完整裁切输出须能由resvg实际渲染");
        for value in ["unknown", "userspaceonuse", "inherit", "userSpaceOnUse objectBoundingBox", "url(#c)", ""] {
            assert!(audit_svg(&svg.replace("clipPathUnits=\"userSpaceOnUse\"",&format!("clipPathUnits=\"{value}\""))).is_err());
        }
        assert!(audit_svg(&svg.replace("clipPathUnits=\"userSpaceOnUse\"", "clipPathUnits=\"objectBoundingBox\"")).is_ok());
        let cycle=format!(r##"<svg xmlns="{SVG_NS}"><defs><clipPath id="c"><path clip-path="url(#c)" d="M0 0H1V1Z"/></clipPath></defs><path clip-path="url(#c)" d="M0 0H1V1Z"/></svg>"##);
        assert!(audit_svg(&cycle).is_err(),"裁切引用循环继续拒绝");
    }

    struct EngineLocationFixture {
        root: PathBuf,
        manifest: PathBuf,
        resources: PathBuf,
        debug_exe: PathBuf,
        portable_exe: PathBuf,
    }

    impl EngineLocationFixture {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!(
                "momo-vr-engine-location-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            std::fs::create_dir(&root).unwrap();
            let manifest = root.join("compiled-project").join("src-tauri");
            let resources = root.join("portable");
            let debug_exe = manifest.join("target").join("debug").join("momo.exe");
            let portable_exe = resources.join("momo.exe");
            std::fs::create_dir_all(manifest.join("resources").join("vector")).unwrap();
            std::fs::create_dir_all(resources.join("vector")).unwrap();
            std::fs::create_dir_all(debug_exe.parent().unwrap()).unwrap();
            // 仅作定位与SHA测试的占位字节，绝不执行这些文件。
            std::fs::write(&debug_exe, b"synthetic executable path only").unwrap();
            std::fs::write(&portable_exe, b"synthetic portable path only").unwrap();
            Self {
                root,
                manifest,
                resources,
                debug_exe,
                portable_exe,
            }
        }

        fn source(&self, name: &str) -> PathBuf {
            self.manifest.join("resources").join("vector").join(name)
        }

        fn write_engine(path: &Path, bytes: &[u8]) {
            std::fs::write(path, bytes).unwrap();
            let hash = format!("{:x}", sha2::Sha256::digest(bytes));
            let (filename, metadata) = if path.file_name().unwrap() == "inkvec.exe" {
                (
                    "runtime.json",
                    serde_json::json!({"version":"test-location", "binarySHA256":hash}),
                )
            } else {
                (
                    "worker-runtime.json",
                    serde_json::json!({"schemaVersion":1,"engine":"momo-constrained-v1","workerVersion":"test-location","bytes":bytes.len(),"sha256":hash}),
                )
            };
            std::fs::write(
                path.parent().unwrap().join(filename),
                serde_json::to_vec(&metadata).unwrap(),
            )
            .unwrap();
        }
    }

    impl Drop for EngineLocationFixture {
        fn drop(&mut self) {
            // 递归清理前解析绝对路径，只能删除本测试在系统临时目录下新建的直接子目录。
            let resolved = self.root.canonicalize().unwrap();
            let temporary = std::env::temp_dir().canonicalize().unwrap();
            assert_eq!(resolved.parent(), Some(temporary.as_path()));
            assert!(resolved
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("momo-vr-engine-location-"));
            std::fs::remove_dir_all(resolved).unwrap();
        }
    }

    #[test]
    fn engine_location_resource_priority_keeps_corrupt_resource_for_hash_rejection() {
        let fixture = EngineLocationFixture::new();
        for name in ["inkvec.exe", "momo-vector-worker.exe"] {
            let source = fixture.source(name);
            EngineLocationFixture::write_engine(&source, b"valid source engine bytes");
            let resource = fixture.resources.join("vector").join(name);
            EngineLocationFixture::write_engine(&resource, b"expected resource engine bytes");
            std::fs::write(&resource, b"corrupt resource bytes").unwrap();
            for debug in [true, false] {
                let selected = locate_engine_path(
                    Some(&fixture.resources),
                    Some(&fixture.debug_exe),
                    &fixture.manifest,
                    debug,
                    name,
                )
                .unwrap();
                assert_eq!(selected, resource);
                let (valid_source, rejected_resource) = if name == "inkvec.exe" {
                    (inkvec_provenance(&source), inkvec_provenance(&selected))
                } else {
                    (worker_provenance(&source), worker_provenance(&selected))
                };
                assert!(valid_source.is_ok());
                assert!(matches!(rejected_resource, Err(message) if message.contains("SHA256")));
            }
        }
        let path = fixture.root.clone();
        drop(fixture);
        assert!(!path.exists());
    }

    #[test]
    fn engine_location_portable_missing_resource_never_falls_back_to_source() {
        let fixture = EngineLocationFixture::new();
        for name in ["inkvec.exe", "momo-vector-worker.exe"] {
            EngineLocationFixture::write_engine(
                &fixture.source(name),
                b"valid source engine bytes",
            );
            assert!(locate_engine_path(
                Some(&fixture.resources),
                Some(&fixture.portable_exe),
                &fixture.manifest,
                true,
                name
            )
            .is_err());
            assert!(locate_engine_path(
                None,
                Some(&fixture.portable_exe),
                &fixture.manifest,
                true,
                name
            )
            .is_err());
        }
        let path = fixture.root.clone();
        drop(fixture);
        assert!(!path.exists());
    }

    #[test]
    fn engine_location_only_exact_default_debug_parent_can_use_existing_source() {
        let fixture = EngineLocationFixture::new();
        for name in ["inkvec.exe", "momo-vector-worker.exe"] {
            let source = fixture.source(name);
            EngineLocationFixture::write_engine(&source, b"valid source engine bytes");
            assert_eq!(
                locate_engine_path(
                    Some(&fixture.resources),
                    Some(&fixture.debug_exe),
                    &fixture.manifest,
                    true,
                    name
                )
                .unwrap(),
                source
            );
            for parent in [
                fixture.manifest.join("target").join("debug").join("deps"),
                fixture.manifest.join("target").join("debug-child"),
                fixture.manifest.join("target").join("release"),
                fixture.manifest.join("custom-target").join("debug"),
                fixture.resources.join("debug"),
            ] {
                std::fs::create_dir_all(&parent).unwrap();
                let executable = parent.join("momo.exe");
                std::fs::write(&executable, b"synthetic executable path only").unwrap();
                assert!(
                    locate_engine_path(
                        Some(&fixture.resources),
                        Some(&executable),
                        &fixture.manifest,
                        true,
                        name
                    )
                    .is_err(),
                    "错误允许源码fallback：{}",
                    executable.display()
                );
            }
            assert!(locate_engine_path(None, None, &fixture.manifest, true, name).is_err());
            std::fs::remove_file(source).unwrap();
            assert!(locate_engine_path(
                None,
                Some(&fixture.debug_exe),
                &fixture.manifest,
                true,
                name
            )
            .is_err());
        }
        let path = fixture.root.clone();
        drop(fixture);
        assert!(!path.exists());
    }

    #[test]
    fn engine_location_release_never_uses_source_even_from_default_debug_parent() {
        let fixture = EngineLocationFixture::new();
        for name in ["inkvec.exe", "momo-vector-worker.exe"] {
            EngineLocationFixture::write_engine(
                &fixture.source(name),
                b"valid source engine bytes",
            );
            assert!(locate_engine_path(
                Some(&fixture.resources),
                Some(&fixture.debug_exe),
                &fixture.manifest,
                false,
                name
            )
            .is_err());
        }
        let path = fixture.root.clone();
        drop(fixture);
        assert!(!path.exists());
    }

    fn alpha_guard_source(alpha: u8) -> image::RgbaImage {
        let mut img = image::RgbaImage::from_pixel(32, 24, image::Rgba([0, 0, 0, 0]));
        for y in 3..21 {
            for x in 3..14 {
                img.put_pixel(x, y, image::Rgba([255, 255, 255, 255]));
            }
        }
        for y in 8..18 {
            for x in 18..29 {
                img.put_pixel(x, y, image::Rgba([180, 35, 45, alpha]));
            }
        }
        img
    }

    fn alpha_guard_png(source: &image::RgbaImage) -> Vec<u8> {
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(source.clone())
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        bytes.into_inner()
    }

    fn alpha_guard_quality() -> VectorRebuildQuality {
        VectorRebuildQuality {
            status: "NEEDS_REVIEW".into(),
            profile: "test-base".into(),
            issues: vec![],
            rmse: None,
            edge_iou: None,
            alpha_iou: None,
            max_measured_boundary_error: None,
            sampling_step: None,
        }
    }

    #[test]
    #[ignore = "显式提供MOMO_VECTOR_LEGACY_WORKER_EXE保留旧版真实低Alpha丢失负例"]
    fn alpha_guard_real_worker_loss_is_fail_with_exact_interior_bounds() {
        let exe = PathBuf::from(
            std::env::var("MOMO_VECTOR_LEGACY_WORKER_EXE").expect("指定冻结旧版真实worker"),
        );
        let base = Path::new(env!("OUT_DIR")).join(format!(
            "alpha_guard_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&base).unwrap();
        for alpha in [1, 2, 5] {
            let dir = base.join(format!("alpha-{alpha}"));
            std::fs::create_dir(&dir).unwrap();
            let source = alpha_guard_source(alpha);
            let bytes = alpha_guard_png(&source);
            let mut cfg = constrained_config();
            cfg.protected_regions.clear();
            let cancel = AtomicBool::new(false);
            let worker = run_worker(&exe, &dir, &bytes, &cfg, &cancel).unwrap();
            let rendered = crate::vec_score::render_svg(&worker.svg, 32).unwrap();
            rendered.save(dir.join("actual-resvg.png")).unwrap();
            let mut quality = worker.quality;
            apply_alpha_interior_quality(
                &bytes,
                &source,
                &rendered,
                &mut quality,
                &cancel,
                &mut vec![],
            )
            .unwrap();
            assert_eq!(
                quality.status, "FAIL",
                "真实alpha={alpha}内部像素丢失不能仅待复核"
            );
            assert!(quality.profile.contains("alpha-interior-loss-v1"));
            let issue = quality
                .issues
                .iter()
                .find(|issue| issue.code == "alpha_interior_loss")
                .unwrap();
            assert!(issue.message.contains("72"));
            let bounds = issue.bounds.as_ref().unwrap();
            assert_eq!(
                (bounds.x, bounds.y, bounds.width, bounds.height),
                (19., 9., 9., 8.)
            );
            eprintln!(
                "真实低Alpha负例 alpha={alpha}: {}；bounds=(19,9,9,8)，质量FAIL；证据{}",
                issue.message,
                dir.display()
            );
        }
    }

    #[test]
    #[ignore = "显式提供MOMO_VECTOR_WORKER_EXE运行修复后真实Alpha逐像素验收"]
    fn real_worker_preserves_confirmed_weak_regions_without_upgrading_quality() {
        let exe = PathBuf::from(std::env::var("MOMO_VECTOR_WORKER_EXE").expect("指定真实worker"));
        for alpha in [1, 2, 5] {
            let id = format!(
                "alpha_fixed_{}_{}_{}",
                std::process::id(),
                alpha,
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            );
            let dir = Path::new(env!("OUT_DIR")).join(id);
            std::fs::create_dir(&dir).unwrap();
            let source = alpha_guard_source(alpha);
            let bytes = alpha_guard_png(&source);
            let mut cfg = constrained_config();
            cfg.protected_regions.clear();
            let worker = run_worker(&exe, &dir, &bytes, &cfg, &AtomicBool::new(false)).unwrap();
            let rendered = crate::vec_score::render_svg(&worker.svg, 32).unwrap();
            for y in 8..18 {
                for x in 18..29 {
                    assert_eq!(
                        rendered.get_pixel(x, y)[3],
                        alpha,
                        "实际α{alpha}像素({x},{y})"
                    );
                }
            }
            let mut quality = worker.quality;
            apply_alpha_interior_quality(
                &bytes,
                &source,
                &rendered,
                &mut quality,
                &AtomicBool::new(false),
                &mut vec![],
            )
            .unwrap();
            assert_eq!(quality.status, "NEEDS_REVIEW");
            assert!(!quality
                .issues
                .iter()
                .any(|i| i.code == "alpha_interior_loss" || i.code == "weak_alpha_unverified"));
            rendered.save(dir.join("actual-resvg.png")).unwrap();
        }
    }

    #[test]
    fn weak_isolated_loss_is_explicitly_reviewed_instead_of_silent_success() {
        let mut source = image::RgbaImage::new(32, 24);
        source.put_pixel(24, 12, image::Rgba([180, 35, 45, 1]));
        let mut quality = alpha_guard_quality();
        apply_alpha_interior_quality(
            &alpha_guard_png(&source),
            &source,
            &image::RgbaImage::new(32, 24),
            &mut quality,
            &AtomicBool::new(false),
            &mut vec![],
        )
        .unwrap();
        assert_eq!(quality.status, "NEEDS_REVIEW");
        let issue = quality
            .issues
            .iter()
            .find(|i| i.code == "weak_alpha_unverified")
            .expect("无3×3证据的弱孤点也要明确记录");
        assert!(issue.message.contains("1个"));
        let b = issue.bounds.as_ref().unwrap();
        assert_eq!((b.x, b.y, b.width, b.height), (24., 12., 1., 1.));
    }
    #[test]
    fn text_alpha_exclusion_omits_only_exact_mask_centers() {
        let source = alpha_guard_source(5);
        let mut rendered = source.clone();
        for y in 9..17 {
            for x in 19..28 {
                rendered.put_pixel(x, y, image::Rgba([0, 0, 0, 0]));
            }
        }
        let mut cleared = vec![false; 32 * 24];
        cleared[12 * 32 + 24] = true;
        let mut quality = alpha_guard_quality();
        apply_alpha_interior_quality_except(
            &alpha_guard_png(&source),
            &source,
            &rendered,
            &mut quality,
            &AtomicBool::new(false),
            &mut vec![],
            Some(&cleared),
        )
        .unwrap();
        assert_eq!(quality.status, "FAIL");
        assert!(quality
            .issues
            .iter()
            .any(|i| i.code == "alpha_interior_loss" && i.message.contains("71个")));
        assert!(apply_alpha_interior_quality_except(
            &alpha_guard_png(&source),
            &source,
            &rendered,
            &mut quality,
            &AtomicBool::new(false),
            &mut vec![],
            Some(&cleared[..30])
        )
        .is_err());
    }
    #[test]
    fn text_recovery_never_runs_on_original_unmasked_baselines() {
        let plan = crate::vector_text::VectorTextPlan {
            schema_version: 1,
            source_hash: "a".repeat(64),
            items: vec![],
        };
        for engine in ["vtracer-baseline", "inkvec-quality"] {
            let mut c = constrained_config();
            c.engine = engine.into();
            c.protect_details = false;
            c.protected_regions.clear();
            c.tolerance = 2.;
            c.text_recovery = Some(plan.clone());
            assert!(validate_config(&c).unwrap_err().contains("文字恢复只支持"));
        }
    }

    #[test]
    fn alpha_guard_preserved_alpha_and_aa_without_interior_are_not_fail() {
        for alpha in [1, 2, 5, 128, 255] {
            let source = alpha_guard_source(alpha);
            let bytes = alpha_guard_png(&source);
            let svg = format!(
                r##"<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect x="3" y="3" width="11" height="18" fill="#fff"/><rect x="18" y="8" width="11" height="10" fill="#b4232d" fill-opacity="{}"/></svg>"##,
                f64::from(alpha) / 255.
            );
            let rendered = crate::vec_score::render_svg(&svg, 32).unwrap();
            assert!(rendered.get_pixel(24, 12)[3] > 0);
            let mut quality = alpha_guard_quality();
            apply_alpha_interior_quality(
                &bytes,
                &source,
                &rendered,
                &mut quality,
                &AtomicBool::new(false),
                &mut vec![],
            )
            .unwrap();
            assert_eq!(quality.status, "NEEDS_REVIEW");
            assert!(!quality
                .issues
                .iter()
                .any(|issue| issue.code == "alpha_interior_loss"));
            assert!(quality.profile.contains("alpha-interior-loss-v1"));
        }
        let mut source = image::RgbaImage::new(32, 24);
        for x in 2..30 {
            source.put_pixel(x, 10, image::Rgba([180, 35, 45, (x % 5 + 1) as u8]));
        }
        let mut quality = alpha_guard_quality();
        apply_alpha_interior_quality(
            &alpha_guard_png(&source),
            &source,
            &image::RgbaImage::new(32, 24),
            &mut quality,
            &AtomicBool::new(false),
            &mut vec![],
        )
        .unwrap();
        assert_eq!(quality.status, "NEEDS_REVIEW");
        assert!(!quality
            .issues
            .iter()
            .any(|issue| issue.code == "alpha_interior_loss"));
    }

    #[test]
    fn alpha_guard_unmapped_or_small_source_is_unverified_and_keeps_prior_fail() {
        let source = alpha_guard_source(5);
        let bytes = alpha_guard_png(&source);
        let mut quality = alpha_guard_quality();
        quality.status = "FAIL".into();
        apply_alpha_interior_quality(
            &bytes,
            &source,
            &image::RgbaImage::new(31, 24),
            &mut quality,
            &AtomicBool::new(false),
            &mut vec![],
        )
        .unwrap();
        assert_eq!(quality.status, "FAIL");
        let issue = quality
            .issues
            .iter()
            .find(|issue| issue.code == "alpha_interior_unverified")
            .unwrap();
        assert!(issue.message.contains("32×24") && issue.message.contains("31×24"));
        assert!(issue.bounds.is_none());
        for (w, h) in [(2, 5), (5, 2), (1, 1)] {
            let source = image::RgbaImage::from_pixel(w, h, image::Rgba([180, 35, 45, 5]));
            let mut quality = alpha_guard_quality();
            quality.status = "PASS".into();
            apply_alpha_interior_quality(
                &alpha_guard_png(&source),
                &source,
                &image::RgbaImage::new(w, h),
                &mut quality,
                &AtomicBool::new(false),
                &mut vec![],
            )
            .unwrap();
            assert_eq!(quality.status, "NEEDS_REVIEW");
            assert!(quality
                .issues
                .iter()
                .any(|issue| issue.code == "alpha_interior_unverified"
                    && issue.message.contains("3×3")));
        }
    }

    #[test]
    fn alpha_guard_icc_metadata_is_unverified_and_precanceled_check_returns_no_quality() {
        use image::ImageEncoder;
        let source = alpha_guard_source(5);
        let mut bytes = vec![];
        let mut encoder = image::codecs::png::PngEncoder::new(&mut bytes);
        encoder.set_icc_profile(vec![1, 2, 3]).unwrap();
        encoder
            .write_image(source.as_raw(), 32, 24, image::ExtendedColorType::Rgba8)
            .unwrap();
        let mut quality = alpha_guard_quality();
        apply_alpha_interior_quality(
            &bytes,
            &source,
            &image::RgbaImage::new(32, 24),
            &mut quality,
            &AtomicBool::new(false),
            &mut vec![],
        )
        .unwrap();
        assert_eq!(quality.status, "NEEDS_REVIEW");
        assert!(quality.issues.iter().any(
            |issue| issue.code == "alpha_interior_unverified" && issue.message.contains("ICC")
        ));
        let mut quality = alpha_guard_quality();
        assert!(
            matches!(apply_alpha_interior_quality(&alpha_guard_png(&source), &source, &image::RgbaImage::new(32,24), &mut quality, &AtomicBool::new(true), &mut vec![]),Err(e) if e=="已取消")
        );
        assert_eq!(quality.profile, "test-base");
    }

    #[test]
    #[ignore = "显式提供MOMO_VECTOR_GOLDEN_DIR只读取本专项八张合成黄金图"]
    fn alpha_guard_current_eight_golden_candidates_have_no_new_interior_loss() {
        let root =
            PathBuf::from(std::env::var("MOMO_VECTOR_GOLDEN_DIR").expect("指定合成golden目录"));
        for sample in [
            "primitives",
            "holes",
            "junction",
            "small-features",
            "asymmetric",
            "ribbon",
            "wide-windows",
            "alpha",
        ] {
            let bytes = std::fs::read(root.join(format!("{sample}.png"))).unwrap();
            let source = image::load_from_memory(&bytes).unwrap().to_rgba8();
            let output: serde_json::Value = serde_json::from_slice(
                &std::fs::read(root.join(format!("{sample}-momo-constrained.json"))).unwrap(),
            )
            .unwrap();
            let mut quality: VectorRebuildQuality =
                serde_json::from_value(output["quality"].clone()).unwrap();
            let rendered = crate::vec_score::render_svg(
                output["svg"].as_str().unwrap(),
                source.width().max(source.height()),
            )
            .unwrap();
            apply_alpha_interior_quality(
                &bytes,
                &source,
                &rendered,
                &mut quality,
                &AtomicBool::new(false),
                &mut vec![],
            )
            .unwrap();
            let lost = quality
                .issues
                .iter()
                .find(|issue| issue.code == "alpha_interior_loss");
            eprintln!(
                "黄金Alpha守卫 {sample}: status={}，新增内部丢失={}",
                quality.status,
                lost.map_or("无", |issue| issue.message.as_str())
            );
            assert!(
                lost.is_none(),
                "{sample}出现新增确证丢失，必须审查而非删测试/放宽规则"
            );
        }
    }

    #[test]
    fn local_faces_accept_only_equal_finite_opacity_values_across_json_number_kinds() {
        let before: serde_json::Value = serde_json::from_str(
            r##"[{"id":0,"fill":"#b4232d","opacity":1,"rings":[[{"edge":0,"reverse":false}]]}]"##,
        )
        .unwrap();
        let after: serde_json::Value = serde_json::from_str(
            r##"[{"id":0,"fill":"#b4232d","opacity":1.0,"rings":[[{"edge":0,"reverse":false}]]}]"##,
        )
        .unwrap();
        assert_ne!(before, after, "fixture必须重现JSON整数/浮点表示差异");
        assert!(
            unchanged_faces(&before, &after),
            "JS的1与worker的1.0是同一透明度"
        );
        assert!(unchanged_faces(&after, &before));
        for (field, value) in [
            ("opacity", serde_json::json!(1.0 - 1e-15)),
            ("opacity", serde_json::Value::Null),
            ("opacity", serde_json::json!("1")),
            ("id", serde_json::json!(0.0)),
            ("id", serde_json::json!(1)),
            ("fill", serde_json::json!("#b4232e")),
            ("rings", serde_json::json!([[{"edge":1,"reverse":false}]])),
            ("rings", serde_json::json!([[{"edge":0,"reverse":true}]])),
            ("rings", serde_json::json!([[{"edge":0.0,"reverse":false}]])),
        ] {
            let mut changed = after.clone();
            changed[0][field] = value;
            assert!(
                !unchanged_faces(&before, &changed),
                "必须拒绝{field}的实际变化"
            );
        }
        let mut extra = after.clone();
        extra[0]["extra"] = serde_json::json!(true);
        assert!(!unchanged_faces(&before, &extra));
        assert!(
            !unchanged_faces(&extra, &extra),
            "不能把扩展schema当作同一face结构"
        );
        let mut missing = after.clone();
        missing[0].as_object_mut().unwrap().remove("fill");
        assert!(!unchanged_faces(&missing, &missing));
        assert!(!unchanged_faces(
            &serde_json::Value::Null,
            &serde_json::Value::Null
        ));
    }

    fn audit_ok(svg: &str) -> String {
        audit_svg(svg).expect("应通过审计")
    }

    #[test]
    fn task_id_validation_rejects_traversal() {
        assert!(validate_task_id("vr_abc123").is_ok());
        assert!(validate_task_id("..").is_err());
        assert!(validate_task_id("a/b").is_err());
        assert!(validate_task_id("a\\b").is_err());
        assert!(validate_task_id(&"x".repeat(65)).is_err());
        assert!(validate_task_id("").is_err());
        assert!(validate_task_id("vr_-ok_9").is_ok());
    }

    #[test]
    fn audit_rejects_malicious_svg() {
        let wrap = |body: &str| {
            format!(
                "<svg xmlns=\"{}\" width=\"20\" height=\"20\">{}</svg>",
                SVG_NS, body
            )
        };
        let cases = [
            wrap("<metadata><script>alert(1)</script></metadata>"),
            wrap("<path fill=\"url(&#104;ttps://example.invalid/a.svg#p)\" d=\"M0 0L1 1\"/>"),
            wrap("<path style=\"fill:url(ftp://example.invalid/a.svg#p)\" d=\"M0 0L1 1\"/>"),
            format!("<svg xmlns=\"https://example.invalid/fake\"><path d=\"M0 0L1 1\"/></svg>"),
            wrap("<path d=\"M0 0L1 1\" fill=\"red\" fill=\"blue\"/>"),
            wrap("<path d=\"M0 0L1 1\" fill=red/>"),
            format!("injected{}", wrap("<path d=\"M0 0L1 1\"/>")),
            format!(
                "<?xml-stylesheet href=\"https://example.invalid/a.css\"?>{}",
                wrap("<path d=\"M0 0L1 1\"/>")
            ),
            wrap("<path d=\"M0 0L1 1\" arbitrary=\"value\"/>"),
            wrap("<image href=\"data:image/png;base64,AA==\"/>"),
            format!("<!DOCTYPE svg SYSTEM \"file:///secret\">{}", wrap("")),
        ];
        for (i, svg) in cases.iter().enumerate() {
            assert!(audit_svg(svg).is_err(), "case {} 应被拒绝：{}", i, svg);
        }
    }

    #[test]
    fn audit_accepts_engine_output_and_local_gradient_refs() {
        // 与 Inkvec 0.3.1 真实输出一致（metadata/rdf、defs/linearGradient、fill-opacity、url(#g)）
        let real = audit_ok(
            r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.5 -0.5 160 160" width="160" height="160">
<!-- generator: inkvec -->
<metadata><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"><rdf:Description rdf:about=""><dc:creator>Inkvec (https://logolabs.org)</dc:creator><dc:source>https://github.com/logolabs/inkvec</dc:source></rdf:Description></rdf:RDF></metadata><defs><linearGradient id="g1" gradientUnits="userSpaceOnUse" x1="1.000" y1="80.801" x2="158.000" y2="80.800"><stop offset="0" stop-color="#1550ef"/><stop offset="1" stop-color="#da502b"/></linearGradient></defs><g id="purple-1-group"><path id="purple-1" d="M-0.50,159.50Z" fill="url(#g1)"/><path id="green-1" d="M90.50,99.50Z" fill="#1eb43c" fill-opacity="0.549"/></g></svg>"##,
        );
        assert!(
            real.contains("rdf:RDF"),
            "metadata 应保留（命名空间允许表内）"
        );
        assert!(real.contains("fill=\"url(#g1)\""), "本地渐变引用应保留");
        // 净化产物必须可再解析
        audit_ok(&real);
    }

    #[test]
    fn audit_sanitized_output_is_what_caller_gets() {
        let messy = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"20\" height=\"20\"><path d=\"M0 0L1 1\"/><!-- c --></svg>";
        let clean = audit_ok(messy);
        assert!(!clean.contains("<!--"), "注释不应进入净化产物");
        assert!(clean.starts_with("<svg xmlns=\"http://www.w3.org/2000/svg\""));
    }

    #[test]
    fn audit_gradient_color_interpolation_accepts_standard_enums() {
        for tag in ["linearGradient", "radialGradient"] {
            for value in ["auto", "sRGB", "linearRGB"] {
                let svg = format!(
                    r##"<svg xmlns="{SVG_NS}" width="20" height="20"><defs><{tag} id="g" gradientUnits="userSpaceOnUse" color-interpolation="{value}"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></{tag}></defs><path d="M0 0H20V20H0Z" fill="url(#g)"/></svg>"##
                );
                let clean = audit_svg(&svg).unwrap_or_else(|e| panic!("{tag}/{value}: {e}"));
                assert!(clean.contains(&format!("color-interpolation=\"{value}\"")));
                assert_eq!(audit_ok(&clean), clean, "净化后枚举和本地引用须可重复审计");
                crate::vec_score::render_svg(&clean, 20)
                    .unwrap_or_else(|e| panic!("{tag}/{value} 应可由真实resvg渲染: {e}"));
            }
        }
    }

    #[test]
    fn audit_gradient_color_interpolation_rejects_non_enums_and_other_tags() {
        for tag in ["linearGradient", "radialGradient"] {
            for value in [
                "",
                "unknown",
                "linearrgb",
                "sRGB linearRGB",
                "url(#g)",
                "url(https://example.invalid/g.svg#g)",
                "javascript:alert(1)",
                "linearRGB;fill:red",
            ] {
                let svg = format!(
                    r##"<svg xmlns="{SVG_NS}" width="20" height="20"><defs><{tag} id="g" color-interpolation="{value}"/></defs><path d="M0 0H20V20H0Z" fill="url(#g)"/></svg>"##
                );
                assert!(audit_svg(&svg).is_err(), "必须拒绝 {tag}/{value:?}");
            }
        }
        let svg = format!(
            r##"<svg xmlns="{SVG_NS}" width="20" height="20"><path color-interpolation="linearRGB" d="M0 0H20V20H0Z"/></svg>"##
        );
        assert!(audit_svg(&svg).is_err(), "本轮不扩展图形元素属性范围");
    }

    #[test]
    fn audit_rejects_unbalanced_and_deep_nesting() {
        assert!(audit_svg("<svg xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M0 0\">").is_err());
        let deep = format!(
            "<svg xmlns=\"http://www.w3.org/2000/svg\">{}<path d=\"M0 0\"/></g>{}</svg>",
            "<g>".repeat(300),
            "</g>".repeat(300)
        );
        assert!(audit_svg(&deep).is_err());
    }

    #[test]
    fn audit_rejects_nonfinite_dense_paths_and_reference_cycles() {
        let wrap =
            |body: &str| format!("<svg xmlns=\"{SVG_NS}\" width=\"20\" height=\"20\">{body}</svg>");
        assert!(audit_svg(&wrap("<path d=\"M0 0L1e999 1\"/>")).is_err());
        let dense = format!("<path d=\"M0 0{}\"/>", "L1 1".repeat(500_001));
        assert!(audit_svg(&wrap(&dense)).is_err());
        assert!(audit_svg(&wrap("<defs><linearGradient id=\"g\" href=\"#g\"/></defs><path fill=\"url(#g)\" d=\"M0 0L1 1\"/>" )).is_err());
        assert!(audit_svg(&wrap("<defs><linearGradient id=\"g\" href=\"#h\"/><linearGradient id=\"h\" href=\"#g\"/></defs>" )).is_err());
        assert!(audit_svg(&wrap("<path d=\"M0 0L1 1\" fill=\"url(#missing)\"/>")).is_err());
        assert!(audit_svg(&wrap("<defs><linearGradient id=\"g\"/><linearGradient id=\"h\" href=\"#g\"/></defs><path fill=\"url(#h)\" d=\"M0 0L1 1\"/>" )).is_ok());
    }

    #[test]
    fn raw_metadata_rejects_exif_and_icc_before_transcoding() {
        use image::ImageEncoder;
        let img = image::RgbImage::from_pixel(32, 20, image::Rgb([184, 56, 73]));
        let mut jpeg = Vec::new();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new(&mut jpeg);
        let exif = vec![
            0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0,
            0,
        ];
        encoder.set_exif_metadata(exif).unwrap();
        encoder
            .encode_image(&image::DynamicImage::ImageRgb8(img.clone()))
            .unwrap();
        assert!(matches!(validate_raw_metadata(&jpeg), Err(e) if e.contains("EXIF")));
        let mut png = Vec::new();
        let mut encoder = image::codecs::png::PngEncoder::new(&mut png);
        encoder.set_icc_profile(vec![1, 2, 3]).unwrap();
        encoder
            .write_image(img.as_raw(), 32, 20, image::ExtendedColorType::Rgb8)
            .unwrap();
        assert!(matches!(validate_raw_metadata(&png), Err(e) if e.contains("ICC")));
        let mut plain = Vec::new();
        image::codecs::png::PngEncoder::new(&mut plain)
            .write_image(img.as_raw(), 32, 20, image::ExtendedColorType::Rgb8)
            .unwrap();
        assert!(validate_raw_metadata(&plain).is_ok());
        for body in [
            "<circle cx=\"1e999\" cy=\"0\" r=\"1\"/>",
            "<polygon points=\"0,0 1e999,0 1,1\"/>",
        ] {
            assert!(audit_svg(&format!(
                "<svg xmlns=\"{SVG_NS}\" width=\"20\" height=\"20\">{body}</svg>"
            ))
            .is_err());
        }
    }

    #[test]
    fn raw_engine_identity_is_checked_again_after_file_changes() {
        let dir =
            std::env::temp_dir().join(format!("momo-vector-provenance-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("inkvec.exe");
        std::fs::write(&exe, b"known-binary").unwrap();
        let manifest = serde_json::json!({"version":"test", "binarySHA256":format!("{:x}",sha2::Sha256::digest(b"known-binary"))});
        std::fs::write(
            dir.join("runtime.json"),
            serde_json::to_vec(&manifest).unwrap(),
        )
        .unwrap();
        assert!(inkvec_provenance(&exe).is_ok());
        std::fs::write(&exe, b"changed-binary").unwrap();
        assert!(inkvec_provenance(&exe).is_err());
        // 本测试仅删除刚创建的两个文件，保留父目录避免误触其它任务。
        std::fs::remove_file(exe).unwrap();
        std::fs::remove_file(dir.join("runtime.json")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn config_deserializes_camel_case() {
        let cfg: VectorRebuildConfig = serde_json::from_str(
            r#"{"engine":"inkvec-quality","protectDetails":false,"tolerance":1.5,"lockedPalette":[]}"#,
        )
        .unwrap();
        assert_eq!(cfg.engine, "inkvec-quality");
        assert!((cfg.tolerance - 1.5).abs() < 1e-9);
    }

    #[test]
    fn cancel_registry_rejects_duplicate_id() {
        let flag = register_task("dup_test").unwrap();
        assert!(register_task("dup_test").is_err(), "同 ID 注册必须拒绝");
        flag.store(true, Ordering::SeqCst);
        drop_flag("dup_test");
    }
    fn drop_flag(id: &str) {
        unregister_task(id);
    }

    #[test]
    fn baseline_cancel_reaches_vec_run_core() {
        let mut img = image::RgbaImage::from_pixel(64, 64, image::Rgba([255, 255, 255, 255]));
        for y in 20..44 {
            for x in 20..44 {
                img.put_pixel(x, y, image::Rgba([0, 0, 0, 255]));
            }
        }
        let mut bytes = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(img)
            .write_to(&mut bytes, image::ImageFormat::Png)
            .unwrap();
        let base_cfg = crate::vec::VectorizeConfig {
            flat_colors: None,
            preset: "poster".into(),
            color_mode: "color".into(),
            hierarchical: "stacked".into(),
            color_precision: 0,
            filter_speckle: 0,
            path_precision: 2,
            geometry: false,
            quality: "fast".into(),
            flat_ratio: None,
            edge_density: None,
            jpeg_score: None,
        };
        let cancel = AtomicBool::new(true);
        let out = std::env::temp_dir().join("momo_vr_base_cancel.svg");
        let r = crate::vec::run_core_with_cancel(
            &bytes.into_inner(),
            out.to_string_lossy().as_ref(),
            &base_cfg,
            &|_| {},
            &cancel,
        );
        match r {
            Err(e) => assert!(e.contains("已取消"), "应为取消错误：{}", e),
            Ok(_) => panic!("预置取消应立即拒绝，不应产出结果"),
        }
    }

    #[test]
    fn objects_via_usvg_normalize_shapes_to_absolute_paths() {
        let svg = audit_ok(
            "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"100\"><g transform=\"translate(10,5)\"><rect x=\"1\" y=\"1\" width=\"5\" height=\"5\" fill=\"#ff0000\"/><circle cx=\"50\" cy=\"50\" r=\"8\" fill=\"#00ff00\" fill-rule=\"evenodd\"/></g></svg>",
        );
        let (objects, truncated) = extract_objects(&svg).unwrap();
        assert!(!truncated);
        assert_eq!(objects.len(), 2, "矩形/圆应归一化为 path");
        assert_eq!(objects[0].fill.as_deref(), Some("#ff0000"));
        assert!(
            objects[0].path.as_ref().unwrap().starts_with('M'),
            "应输出绝对坐标 path 数据"
        );
        assert_eq!(objects[1].fill_rule.as_deref(), Some("evenodd"));
    }

    #[test]
    fn objects_keep_absolute_transform_matrix_and_fill_rules() {
        let svg = audit_ok(
            r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><g transform="translate(10 5) scale(2 3)"><path id="shape" d="M1 1H5V5H1Z" fill="#ff0000" fill-rule="evenodd" fill-opacity="0.5" stroke="#0000ff" stroke-width="2"/></g></svg>"##,
        );
        let (objects, _) = extract_objects(&svg).unwrap();
        let value = serde_json::to_value(&objects[0]).unwrap();
        assert_eq!(value["transform"], "matrix(2 0 0 3 10 5)");
        assert_eq!(value["fillRule"], "evenodd");
        assert_eq!(value["strokeWidth"], 2.0);
        assert_eq!(value["opacity"], 0.5);
    }

    #[test]
    fn pre_canceled_child_never_spawns_and_invalid_id_never_registers() {
        let canceled = AtomicBool::new(true);
        let result = run_child_with_budget(
            std::process::Command::new("nonexistent-vector-test-exe"),
            Duration::from_secs(1),
            &canceled,
        );
        assert!(matches!(result, Err(message) if message == "已取消"));
        assert!(register_task("../unsafe").is_err());
    }

    #[test]
    fn live_text_svg_is_safe_and_preserved() {
        let good = r##"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><text xml:space="preserve" font-family="ArialMT" font-size="20" font-weight="400" font-style="normal" letter-spacing="0" text-anchor="start" fill="#181818" transform="matrix(1 0 0 1 3 3)"><tspan x="0" y="20">AB &amp; 中文</tspan></text></svg>"##;
        let clean = audit_svg(good).unwrap();
        assert!(clean.contains("xml:space=\"preserve\""));
        assert!(clean.contains("AB &amp; 中文"));
        for bad in [
            good.replace("font-size=\"20\"", "font-size=\"NaN\""),
            good.replace("1 3 3)", "1 3 3 injected)"),
            good.replace("xml:space=\"preserve\"", "xml:lang=\"zh\""),
            good.replace("<tspan", "<image")
                .replace("</tspan>", "</image>"),
            good.replace("AB &amp; 中文", &"字".repeat(16385)),
        ] {
            assert!(audit_svg(&bad).is_err());
        }
    }

    #[test]
    fn config_rejects_unknown_fields_instead_of_ignoring_constraints() {
        let result = serde_json::from_str::<VectorRebuildConfig>(
            r#"{"engine":"inkvec-quality","unknownConstraint":true}"#,
        );
        assert!(result.is_err());
    }

    fn constrained_config() -> VectorRebuildConfig {
        serde_json::from_value(serde_json::json!({"engine":"inkvec-constrained","operation":"trace","tolerance":0.5,"protectDetails":true,"protectedRegions":[{"id":"region-1","x":3.0,"y":3.0,"width":8.0,"height":8.0}]})).unwrap()
    }

    #[test]
    fn flat_design_inks_are_explicit_bounded_and_constrained_only() {
        let mut cfg = constrained_config();
        assert!(cfg.flat_colors.is_none(), "旧稿不得自动注入两色分区");
        for n in [0, 1, 17, usize::MAX] {
            cfg.flat_colors = Some(n);
            assert!(validate_config(&cfg).is_err());
        }
        for n in [2, 16] {
            cfg.flat_colors = Some(n);
            assert!(validate_config(&cfg).is_ok());
        }
        cfg.protect_details = false;
        cfg.protected_regions.clear();
        cfg.tolerance = 2.;
        for engine in ["inkvec-quality", "vtracer-baseline"] {
            cfg.engine = engine.into();
            assert!(validate_config(&cfg).is_err(), "不得静默忽略主体色约束");
            cfg.flat_colors = None;
            assert!(validate_config(&cfg).is_ok());
            cfg.flat_colors = Some(2);
        }
        let fractional = serde_json::from_value::<VectorRebuildConfig>(
            serde_json::json!({"engine":"inkvec-constrained","flatColors":2.5}),
        );
        assert!(fractional.is_err());
    }

    #[test]
    fn flat_profile_numeric_roundtrip_is_exact_without_json_number_kind_noise() {
        let browser = serde_json::json!({"version":1,"colors":2,"pinnedSamples":4,"maxPinShift":0,"sourceRepairs":[{"edge":1,"originalPoints":[{"x":1,"y":2},{"x":3,"y":4}],"maxShift":0}]});
        let worker:serde_json::Value=serde_json::from_str(r#"{"version":1,"colors":2,"pinnedSamples":4,"maxPinShift":0.0,"sourceRepairs":[{"edge":1,"originalPoints":[{"x":1.0,"y":2.0},{"x":3.0,"y":4.0}],"maxShift":0.0}]}"#).unwrap();
        assert_ne!(browser, worker, "独立证明确有JSON数值种类差异");
        assert!(
            unchanged_flat_profile(&browser, &worker),
            "JS整数化后数学数值未变，不应拒绝真实局部重算"
        );
        for field in ["colors", "pinnedSamples", "maxPinShift"] {
            let mut changed = worker.clone();
            changed[field] = serde_json::json!(3);
            assert!(!unchanged_flat_profile(&browser, &changed));
        }
        let mut changed = worker.clone();
        changed["sourceRepairs"][0]["originalPoints"][0]["x"] = serde_json::json!(1.0000000001);
        assert!(
            !unchanged_flat_profile(&browser, &changed),
            "不得用epsilon吞掉真实测量改变"
        );
        assert!(unchanged_flat_profile(
            &serde_json::Value::Null,
            &serde_json::Value::Null
        ));
        assert!(!unchanged_flat_profile(&browser, &serde_json::Value::Null));
        let mut unknown = worker.clone();
        unknown["extra"] = serde_json::json!(true);
        assert!(!unchanged_flat_profile(&unknown, &unknown));
        let mut invalid = worker.clone();
        invalid["maxPinShift"] = serde_json::Value::Null;
        assert!(!unchanged_flat_profile(&invalid, &invalid));
    }

    #[test]
    fn measured_corner_profile_roundtrip_is_exact_and_unknown_evidence_is_rejected() {
        let actual: serde_json::Value = serde_json::from_str(include_str!(
            "../tests/fixtures/vector/coverage-profile-v2.json"
        ))
        .unwrap();
        assert!(
            unchanged_flat_profile(&actual, &actual),
            "真实worker v2尖角证据应可局部重算回传"
        );
        let mut changed = actual.clone();
        changed["cornerAuthority"]["reports"][0]["candidates"][0]["tip"]["x"] =
            serde_json::json!(12.25);
        assert!(!unchanged_flat_profile(&actual, &changed));
        let mut unknown = actual.clone();
        unknown["cornerAuthority"]["reports"][0]["candidates"][0]["silentAuthority"] =
            serde_json::json!(true);
        assert!(
            !unchanged_flat_profile(&unknown, &unknown),
            "未知深层证据不能被比较器静默丢弃"
        );
        let mut empty = actual.clone();
        empty["cornerAuthority"]["edges"] = serde_json::json!([]);
        assert!(!unchanged_flat_profile(&empty, &empty));
        let mut pin = serde_json::json!({"version":2,"colors":4,"pinnedSamples":28,"maxPinShift":1.,"sourceRepairs":[],"pinRoundoff":{"rejectedMax":1.000000000000093,"acceptedMax":1.,"correctedPoints":28,"maxCorrection":2.2737367544323206e-13}});
        assert!(unchanged_flat_profile(&pin, &pin));
        let before = pin.clone();
        pin["pinRoundoff"]["maxCorrection"] = serde_json::json!(2.2737367544323207e-12);
        assert!(
            !unchanged_flat_profile(&before, &pin),
            "原超限及实际数值修正不能被局部重算改写"
        );
    }

    #[test]
    fn local_continuity_profile_keeps_exact_values_and_versioned_domains() {
        let authority = serde_json::json!({
            "version": 2,
            "condition": continuity_profile::CONDITION_V2,
            "sourceSha256": "0".repeat(64), "width": 5, "height": 5,
            "palette": [[0.0,0.0,0.0],[1.0,1.0,1.0]], "faceToInk": [],
            "labelsSha256": "0".repeat(64), "sigmaNoise": 0.01, "tau": 0.03,
            "protectedRegions": [], "calibrations": [], "patches": [],
            "candidateCount": 0, "oldFaceToNew": [], "newFaceToInk": [],
            "rawGraphSha256": "0".repeat(64), "finalSourceSha256": "0".repeat(64),
            "sourceSpans": [], "anchors": []
        });
        let profile = serde_json::json!({
            "version":3, "colors":2, "pinnedSamples":0,
            "maxPinShift":0.0, "sourceRepairs":[], "continuityAuthority":authority
        });
        assert!(unchanged_flat_profile(&profile, &profile));
        let mut numeric = profile.clone();
        numeric["maxPinShift"] = serde_json::json!(0);
        numeric["continuityAuthority"]["palette"][0][0] = serde_json::json!(0);
        assert!(unchanged_flat_profile(&profile, &numeric));
        numeric["continuityAuthority"]["palette"][0][0] = serde_json::json!(1e-10);
        assert!(!unchanged_flat_profile(&profile, &numeric));
        let mut legacy = profile.clone();
        legacy["continuityAuthority"]["version"] = serde_json::json!(1);
        legacy["continuityAuthority"]["condition"] =
            serde_json::json!(continuity_profile::CONDITION);
        legacy["continuityAuthority"]
            .as_object_mut()
            .unwrap()
            .remove("candidateCount");
        assert!(unchanged_flat_profile(&legacy, &legacy));
        assert!(!unchanged_flat_profile(&profile, &legacy));
        for key in ["candidateCount", "condition", "version"] {
            let mut invalid = profile.clone();
            invalid["continuityAuthority"]
                .as_object_mut()
                .unwrap()
                .remove(key);
            assert!(!unchanged_flat_profile(&invalid, &invalid));
        }
        let mut unknown = profile.clone();
        unknown["continuityAuthority"]["unverified"] = serde_json::json!(true);
        assert!(!unchanged_flat_profile(&unknown, &unknown));
    }

    #[test]
    fn continuity_profile_requires_v3_wrapper_and_refuses_unknown_authority_version() {
        let mut profile = serde_json::json!({
            "version":3, "colors":2, "pinnedSamples":0,
            "maxPinShift":0, "sourceRepairs":[]
        });
        assert!(!unchanged_flat_profile(&profile, &profile));
        profile["version"] = serde_json::json!(1);
        assert!(unchanged_flat_profile(&profile, &profile));
        profile["continuityAuthority"] = serde_json::json!({"version":3});
        assert!(!unchanged_flat_profile(&profile, &profile));
    }

    #[test]
    fn local_partition_parameters_cannot_disagree_with_authoritative_document() {
        let mut cfg = constrained_config();
        cfg.operation = "refit".into();
        cfg.selected_faces = vec!["face-0".into()];
        cfg.document = Some(serde_json::json!({"flatProfile":{"colors":2}}));
        cfg.flat_colors = Some(2);
        assert!(validate_config(&cfg).is_ok());
        cfg.flat_colors = Some(8);
        assert!(validate_config(&cfg).is_err());
        cfg.flat_colors = None;
        assert!(
            validate_config(&cfg).is_ok(),
            "缺省可以继承文档，不代表重新分区"
        );
        cfg.document = Some(serde_json::json!({}));
        cfg.flat_colors = Some(2);
        assert!(validate_config(&cfg).is_err());
    }

    #[test]
    fn request_ranges_face_ids_and_region_schema_are_exact() {
        let mut cfg = constrained_config();
        assert!(validate_config(&cfg).is_ok());
        // UI保护框id必须剥掉，worker Region不接收UI身份字段。
        assert!(serde_json::to_value(&cfg.protected_regions).unwrap()[0]
            .get("id")
            .is_none());
        for tolerance in [0.0, 0.049, 2.001, f64::INFINITY, f64::NAN] {
            cfg.tolerance = tolerance;
            assert!(validate_config(&cfg).is_err());
        }
        cfg.tolerance = 0.05;
        assert!(validate_config(&cfg).is_ok());
        cfg.engine = "inkvec-quality".into();
        cfg.protect_details = false;
        cfg.protected_regions.clear();
        assert!(
            validate_config(&cfg).is_err(),
            "0.05源像素不能静默当raw tau"
        );
        cfg.tolerance = 8.0;
        assert!(validate_config(&cfg).is_ok());
        cfg.engine = "inkvec-constrained".into();
        cfg.tolerance = 0.5;
        cfg.operation = "refit".into();
        cfg.document = Some(serde_json::json!({}));
        for id in ["path#face-1", "1", "face-01", "face-20000", "face--1"] {
            cfg.selected_faces = vec![id.into()];
            assert!(validate_config(&cfg).is_err(), "必须拒绝{id}");
        }
        cfg.selected_faces = vec!["face-1".into()];
        assert_eq!(validate_config(&cfg).unwrap(), vec![1]);
        cfg.selected_faces.push("face-1".into());
        assert!(validate_config(&cfg).is_err());
        let mut deep = serde_json::json!(null);
        for _ in 0..70 {
            deep = serde_json::json!([deep]);
        }
        assert!(validate_document_budget(&deep).is_err());
    }

    #[test]
    fn late_cancel_guard_and_task_directory_cleanup_are_owned() {
        let flag = register_task("native_guard_test").unwrap();
        let dir = Path::new(env!("OUT_DIR")).join(format!("guard_{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        let mut guard = TaskGuard {
            id: "native_guard_test".into(),
            dir: None,
        };
        guard.arm_dir(dir.clone());
        assert!(check_cancel(&flag).is_ok());
        request_cancel("native_guard_test").unwrap();
        assert_eq!(check_cancel(&flag).unwrap_err(), "已取消");
        drop(guard);
        assert!(!dir.exists());
        let reopened = register_task("native_guard_test");
        assert!(reopened.is_ok());
        unregister_task("native_guard_test");
    }

    #[test]
    #[cfg(windows)]
    fn actual_child_cancel_and_timeout_do_not_wait_for_completion() {
        fn sleeping_child() -> std::process::Command {
            let mut command = std::process::Command::new("powershell.exe");
            command.args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Start-Sleep -Milliseconds 3000",
            ]);
            command
        }
        let cancel = Arc::new(AtomicBool::new(false));
        let flag = cancel.clone();
        let trigger = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            flag.store(true, Ordering::SeqCst);
        });
        let started = Instant::now();
        let result = run_child_with_budget(sleeping_child(), Duration::from_secs(5), &cancel);
        trigger.join().unwrap();
        assert!(matches!(result, Err(message) if message == "已取消"));
        assert!(started.elapsed() < Duration::from_secs(2));
        let started = Instant::now();
        let result = run_child_with_budget(
            sleeping_child(),
            Duration::from_millis(100),
            &AtomicBool::new(false),
        );
        assert!(matches!(result, Err(message) if message.contains("引擎超时")));
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn cancel_before_register_is_claimed_without_starting_child() {
        let id = "native_cancel_before_register_test";
        request_cancel(id).unwrap();
        let flag = register_task(id).unwrap();
        assert!(flag.load(Ordering::SeqCst));
        let result = run_child_with_budget(
            std::process::Command::new("must-not-start-vector-exe"),
            Duration::from_secs(1),
            &flag,
        );
        assert!(matches!(result, Err(message) if message == "已取消"));
        assert!(
            register_task(id).is_err(),
            "认领pending后仍需拒绝重复active注册"
        );
        unregister_task(id);
        assert!(request_cancel("../invalid").is_err());
    }

    #[test]
    fn pending_cancel_budget_and_expiry_never_remove_active_tasks() {
        let now = Instant::now();
        let mut map = HashMap::new();
        map.insert(
            "active".into(),
            CancelEntry {
                flag: Arc::new(AtomicBool::new(false)),
                registered: true,
                pending_at: Some(now - PENDING_CANCEL_TTL),
            },
        );
        for index in 0..MAX_PENDING_CANCELS {
            cancel_in_map(&mut map, &format!("pending-{index}"), now).unwrap();
        }
        assert!(cancel_in_map(&mut map, "overflow", now).is_err());
        assert_eq!(map.len(), MAX_PENDING_CANCELS + 1);
        cancel_in_map(&mut map, "active", now).unwrap();
        assert!(map["active"].flag.load(Ordering::SeqCst));
        prune_pending_cancels(&mut map, now + PENDING_CANCEL_TTL);
        assert_eq!(map.len(), 1);
        assert!(map["active"].registered);
        assert!(cancel_in_map(&mut map, "new-pending", now + PENDING_CANCEL_TTL).is_ok());
    }

    #[test]
    fn oversized_header_is_rejected_before_pixel_decode() {
        // BMP头声明8000×9000(72MP)，没有像素负载；必须先按MP拒绝，不能等decode报截断。
        let mut bmp = vec![0u8; 54];
        bmp[0..2].copy_from_slice(b"BM");
        bmp[2..6].copy_from_slice(&54u32.to_le_bytes());
        bmp[10..14].copy_from_slice(&54u32.to_le_bytes());
        bmp[14..18].copy_from_slice(&40u32.to_le_bytes());
        bmp[18..22].copy_from_slice(&8000i32.to_le_bytes());
        bmp[22..26].copy_from_slice(&9000i32.to_le_bytes());
        bmp[26..28].copy_from_slice(&1u16.to_le_bytes());
        bmp[28..30].copy_from_slice(&24u16.to_le_bytes());
        assert!(matches!(validate_input_header(&bmp), Err(message) if message.contains("解码前")));
    }

    #[test]
    #[ignore = "显式提供来源5能力的MOMO_VECTOR_WORKER_EXE运行原生协商与真实局部闭环"]
    fn source5_real_capability_trace_and_local_refit_preserve_holes_and_source() {
        let exe =
            PathBuf::from(std::env::var("MOMO_VECTOR_WORKER_EXE").expect("指定真实来源5worker"));
        let provenance = worker_provenance(&exe).unwrap();
        assert!(
            worker_continuous_source_capability(&exe, &provenance).unwrap(),
            "必须真实协商到来源5，不能用旧worker证明新链通过"
        );
        let mut image = image::RgbaImage::from_pixel(41, 41, image::Rgba([230, 220, 190, 255]));
        for y in 4..37 {
            for x in 4..37 {
                if (x as f64 - 20.1).hypot(y as f64 - 20.3) < 13.7 {
                    image.put_pixel(x, y, image::Rgba([182, 60, 45, 255]));
                }
            }
        }
        image.put_pixel(20, 20, image::Rgba([230, 220, 190, 255]));
        image.put_pixel(2, 2, image::Rgba([182, 60, 45, 255]));
        let mut encoded = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut encoded, image::ImageFormat::Png)
            .unwrap();
        let bytes = encoded.into_inner();
        let base = Path::new(env!("OUT_DIR")).join(format!(
            "source5_real_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let trace_dir = base.join("trace");
        let refit_dir = base.join("refit");
        std::fs::create_dir_all(&trace_dir).unwrap();
        std::fs::create_dir(&refit_dir).unwrap();
        let mut cfg = constrained_config();
        cfg.flat_colors = Some(2);
        // 共用配置夹具含显式保护框；本例验证无框的新来源能力。
        cfg.protected_regions.clear();
        let cancel = AtomicBool::new(false);
        let traced = run_worker(&exe, &trace_dir, &bytes, &cfg, &cancel).unwrap();
        let request: serde_json::Value =
            serde_json::from_slice(&std::fs::read(trace_dir.join("request.json")).unwrap())
                .unwrap();
        assert_eq!(request["continuousMaterialSource"], true);
        let profile = &traced.document["flatProfile"];
        assert_eq!(profile["version"], 5);
        assert_eq!(
            profile["continuousSource"]["ringCount"], 3,
            "真实点、主体和细孔必须都存在"
        );
        assert_eq!(traced.document["faces"].as_array().unwrap().len(), 4);
        assert_eq!(traced.quality.status, "NEEDS_REVIEW");
        let face = traced
            .objects
            .iter()
            .filter(|o| o.fill.as_deref() == Some("#b63c2d"))
            .max_by_key(|o| o.path.as_ref().map_or(0, String::len))
            .expect("主色对象");
        cfg.operation = "refit".into();
        cfg.selected_faces = vec![face.id.clone()];
        cfg.document = Some(traced.document.clone());
        cfg.tolerance = 0.25;
        let refitted = run_worker(&exe, &refit_dir, &bytes, &cfg, &cancel).unwrap();
        let request: serde_json::Value =
            serde_json::from_slice(&std::fs::read(refit_dir.join("request.json")).unwrap())
                .unwrap();
        assert!(
            request.get("continuousMaterialSource").is_none(),
            "局部操作凭原图重放当前来源，不新描摹"
        );
        assert!(unchanged_flat_profile(
            profile,
            &refitted.document["flatProfile"]
        ));
        assert!(unchanged_faces(
            &traced.document["faces"],
            &refitted.document["faces"]
        ));
        assert_eq!(
            traced.document["edges"].as_array().unwrap().len(),
            refitted.document["edges"].as_array().unwrap().len()
        );
        for (before, after) in traced.document["edges"]
            .as_array()
            .unwrap()
            .iter()
            .zip(refitted.document["edges"].as_array().unwrap())
        {
            assert_eq!(before["sourcePoints"], after["sourcePoints"]);
            assert_eq!(before["startNode"], after["startNode"]);
            assert_eq!(before["endNode"], after["endNode"]);
        }
        assert_eq!(
            refitted.document["generation"].as_u64(),
            traced.document["generation"].as_u64().map(|n| n + 1)
        );
        assert_eq!(refitted.quality.status, "NEEDS_REVIEW");
        assert!(audit_svg(&refitted.svg).is_ok());
        eprintln!(
            "来源5真实原生trace/refit完成：{}，证据{}",
            provenance.sha256,
            base.display()
        );
    }

    #[test]
    #[ignore = "显式提供MOMO_VECTOR_WORKER_EXE运行真实合成fixture trace/refit"]
    fn constrained_worker_real_trace_refit_preserves_source_and_unrelated_edges() {
        let exe = PathBuf::from(std::env::var("MOMO_VECTOR_WORKER_EXE").expect("指定真实worker"));
        let mut image = image::RgbaImage::from_pixel(32, 24, image::Rgba([255, 255, 255, 255]));
        for y in 3..13 {
            for x in 3..13 {
                image.put_pixel(x, y, image::Rgba([204, 34, 17, 255]));
            }
        }
        for y in 13..21 {
            for x in 21..29 {
                image.put_pixel(x, y, image::Rgba([34, 68, 204, 255]));
            }
        }
        let mut encoded = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut encoded, image::ImageFormat::Png)
            .unwrap();
        let bytes = encoded.into_inner();
        let base = Path::new(env!("OUT_DIR")).join(format!(
            "real_worker_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let trace_dir = base.join("trace");
        let refit_dir = base.join("refit");
        std::fs::create_dir_all(&trace_dir).unwrap();
        std::fs::create_dir(&refit_dir).unwrap();
        let mut cfg = constrained_config();
        cfg.locked_palette = vec!["#ffffff".into(), "#cc2211".into(), "#2244cc".into()];
        let cancel = AtomicBool::new(false);
        let traced = run_worker(&exe, &trace_dir, &bytes, &cfg, &cancel).unwrap();
        assert_eq!((traced.width, traced.height), (32, 24));
        assert_eq!(std::fs::read(trace_dir.join("source.bin")).unwrap(), bytes);
        assert_eq!(traced.quality.status, "NEEDS_REVIEW");
        assert!(traced.quality.max_measured_boundary_error.is_some());
        let selected = traced
            .objects
            .iter()
            .find(|o| o.fill.as_deref() == Some("#cc2211"))
            .expect("红色面必须存在");
        let face: u64 = selected.id.strip_prefix("face-").unwrap().parse().unwrap();
        cfg.operation = "refit".into();
        cfg.selected_faces = vec![selected.id.clone()];
        cfg.document = Some(traced.document.clone());
        // 浏览器JSON.stringify会把1.0写成1；仅改变透明度的JSON表示，不改变数值。
        for face in cfg.document.as_mut().unwrap()["faces"]
            .as_array_mut()
            .unwrap()
        {
            if face["opacity"].as_f64() == Some(1.) {
                face["opacity"] = serde_json::json!(1);
            }
        }
        cfg.locked_palette.clear();
        cfg.tolerance = 0.25;
        let refitted = run_worker(&exe, &refit_dir, &bytes, &cfg, &cancel).unwrap();
        assert_eq!(
            refitted.document["sourceHash"],
            traced.document["sourceHash"]
        );
        assert!(unchanged_faces(
            &refitted.document["faces"],
            &traced.document["faces"]
        ));
        assert_eq!(
            refitted.document["generation"].as_u64(),
            traced.document["generation"].as_u64().map(|n| n + 1)
        );
        let mut untouched = 0;
        for edge in traced.document["edges"].as_array().unwrap() {
            if edge["left"].as_u64() != Some(face) && edge["right"].as_u64() != Some(face) {
                let id = edge["id"].as_u64().unwrap() as usize;
                assert_eq!(
                    &refitted.document["edges"][id], edge,
                    "局部重算不能改变无关边"
                );
                untouched += 1;
            }
        }
        assert!(untouched > 0, "fixture必须实际包含无关边");
        assert_eq!(refitted.quality.status, "NEEDS_REVIEW");
        assert!(audit_svg(&refitted.svg).is_ok());
        let wrong_source_dir = base.join("wrong-source");
        std::fs::create_dir(&wrong_source_dir).unwrap();
        let mut changed_bytes = bytes.clone();
        changed_bytes.extend_from_slice(b"source-identity-changed");
        assert!(
            run_worker(&exe, &wrong_source_dir, &changed_bytes, &cfg, &cancel).is_err(),
            "即使像素相同，原始字节哈希改变也必须拒绝局部文档复用"
        );
        eprintln!(
            "真实worker trace/refit：{}，{}个对象，{}条无关边字节值保持，sourceHash保持；证据{}",
            traced.engine_version,
            traced.objects.len(),
            untouched,
            base.display()
        );
    }

    /// 真实 Inkvec 生命周期（显式指定二进制才运行，不读用户作品）：
    /// 合成图 → 任务目录 → 真实 SVG + usvg 对象 + 回比质量 + resvg 预览。
    #[test]
    #[ignore = "显式提供 MOMO_INKVEC_EXE 才运行（真实引擎生命周期）"]
    fn inkvec_real_lifecycle_with_validated_output() {
        let exe =
            std::path::PathBuf::from(std::env::var("MOMO_INKVEC_EXE").expect("指定 inkvec.exe"));
        assert!(exe.is_file());
        let mut img = image::RgbaImage::from_pixel(96, 96, image::Rgba([255, 255, 255, 255]));
        for y in 0..96 {
            for x in 0..96 {
                if (x as i32 - 48).pow(2) + (y as i32 - 48).pow(2) < 32i32.pow(2) {
                    img.put_pixel(x, y, image::Rgba([220, 30, 30, 255]));
                } else if x < 48 {
                    img.put_pixel(x, y, image::Rgba([30, 120, 220, 255]));
                }
            }
        }
        let dir = std::env::temp_dir().join("momo_vr_inkvec_test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let mut log = Vec::new();
        let cancel = AtomicBool::new(false);
        let emit = |_| {};
        let svg_raw = run_inkvec(&exe, &dir, &img, 2.0, &cancel, &emit, &mut log).unwrap();
        assert!(svg_raw.starts_with("<svg"), "应产出真实 SVG");
        let svg = audit_svg(&svg_raw).unwrap();
        audit_svg(&svg).unwrap();
        let (objects, truncated) = extract_objects(&svg).unwrap();
        assert!(!truncated);
        assert!(!objects.is_empty(), "应有可选择的对象列表");
        let q = build_quality("inkvec-quality", &svg, &img, None, &mut log);
        assert_eq!(q.status, "NEEDS_REVIEW");
        assert!(q.rmse.is_some());
        let rendered = crate::vec_score::render_svg(&svg, 96).unwrap();
        assert!(rendered.width() > 0 && rendered.height() > 0);
        let _ = std::fs::remove_dir_all(&dir);
        eprintln!(
            "Inkvec 真实生命周期：{} 对象，RMSE {:.3}，日志 {} 条",
            objects.len(),
            q.rmse.unwrap(),
            log.len()
        );
    }
}

#[cfg(test)]
mod source4_protocol_tests {
    use super::*;
    fn actual_profile() -> serde_json::Value {
        // 真实合成worker的profile，仅检验不可变协议；本单测不授原PNG来源或视觉通过。
        serde_json::from_str(include_str!(
            "../tests/fixtures/vector/flat-profile-v4-local-v2.json"
        ))
        .unwrap()
    }
    #[test]
    fn actual_source4_local2_profile_preserves_values_and_deep_unknown_rejection() {
        let a = actual_profile();
        assert!(unchanged_flat_profile(&a, &a));
        assert_eq!(a["cornerAuthority"]["version"], serde_json::json!(2));
        let mut b = a.clone();
        let angle = b["cornerAuthority"]["localReports"][0]["window"]["angles"][0]
            .as_f64()
            .unwrap();
        b["cornerAuthority"]["localReports"][0]["window"]["angles"][0] =
            serde_json::json!(angle + 1e-10);
        assert!(!unchanged_flat_profile(&a, &b));
        let mut bad = a.clone();
        bad["cornerAuthority"]["localReports"][0]["calibration"][0]["unknown"] =
            serde_json::json!(true);
        assert!(!unchanged_flat_profile(&bad, &bad));
        let mut bad = a.clone();
        bad["cornerAuthority"]["localReports"][0]["window"]["rect"] =
            serde_json::json!([0, 0, 48, 159]);
        assert!(!unchanged_flat_profile(&bad, &bad));
    }
    #[test]
    fn source_recipe_pairs_are_distinct_immutable_protocols() {
        let a = actual_profile();
        let mut b = a.clone();
        b["sourceMeasurement"]["version"] = serde_json::json!(2);
        b["sourceMeasurement"]["recipe"] = serde_json::json!("native-alpha-bounded-edge-v2");
        // 新pair只证明协议可传递，不把改marker后的对象冒称原PNG已重放。
        assert!(unchanged_flat_profile(&b, &b));
        assert!(!unchanged_flat_profile(&a, &b));
        assert!(!unchanged_flat_profile(&b, &a));
        for (v, r) in [
            (1, "native-alpha-bounded-edge-v2"),
            (2, "native-alpha-bounded-edge-v1"),
            (3, "native-alpha-bounded-edge-v2"),
        ] {
            let mut bad = a.clone();
            bad["sourceMeasurement"]["version"] = serde_json::json!(v);
            bad["sourceMeasurement"]["recipe"] = serde_json::json!(r);
            assert!(!unchanged_flat_profile(&bad, &bad));
        }
        let mut bad = b.clone();
        bad["version"] = serde_json::json!(3);
        assert!(!unchanged_flat_profile(&bad, &bad));
        bad = b;
        bad.as_object_mut().unwrap().remove("continuityAuthority");
        assert!(!unchanged_flat_profile(&bad, &bad));
    }
    #[test]
    fn source_recipe_protection_numbers_remain_exact_and_bounded() {
        let mut a = actual_profile();
        a["sourceMeasurement"]["protectedRegions"] = serde_json::json!([[0, 0, 1, 1]]);
        // 仅不可变数值协议；与原PNG保护快照的关系仍须由worker完整重放核验。
        assert!(unchanged_flat_profile(&a, &a));
        let mut b = a.clone();
        b["sourceMeasurement"]["protectedRegions"][0][0] = serde_json::json!(0.0);
        assert!(unchanged_flat_profile(&a, &b));
        b["sourceMeasurement"]["protectedRegions"][0][0] = serde_json::json!(1e-10);
        assert!(!unchanged_flat_profile(&a, &b));
        for r in [
            serde_json::json!([[0, 0, 0, 1]]),
            serde_json::json!([[-1, 0, 1, 1]]),
            serde_json::json!([[16384, 0, 1, 1]]),
            serde_json::json!(vec![[0, 0, 1, 1]; 257]),
        ] {
            let mut bad = a.clone();
            bad["sourceMeasurement"]["protectedRegions"] = r;
            assert!(!unchanged_flat_profile(&bad, &bad));
        }
        let mut bad = a;
        bad["sourceMeasurement"]["newAuthority"] = serde_json::json!(1);
        assert!(!unchanged_flat_profile(&bad, &bad));
    }
}

#[cfg(test)]
mod source5_protocol_tests {
    use super::*;
    fn sample() -> serde_json::Value {
        serde_json::json!({"version":5,"colors":2,"pinnedSamples":0,"maxPinShift":0,"sourceRepairs":[],"continuousSource":{"version":1,"recipe":"native-two-material-center-ms-v1","threshold":0.5,"width":64,"height":64,"backgroundInk":0,"foregroundInk":1,"materialRgb":[[0,0,0],[1,0.8,0.3]],"sourceSha256":"a".repeat(64),"geometrySha256":"b".repeat(64),"pixelClassSha256":"c".repeat(64),"ringCount":2,"boundarySegments":120}})
    }
    #[test]
    fn complete_source5_and_js_numeric_roundtrip() {
        let a = sample();
        let mut b = a.clone();
        b["maxPinShift"] = serde_json::json!(0.0);
        b["continuousSource"]["materialRgb"][0][0] = serde_json::json!(0.0);
        assert!(unchanged_flat_profile(&a, &b));
    }
    #[test]
    fn exact_values_are_immutable() {
        let a = sample();
        for (k, v) in [
            ("threshold", serde_json::json!(0.5000000000000001)),
            ("width", serde_json::json!(65)),
            ("geometrySha256", serde_json::json!("d".repeat(64))),
        ] {
            let mut b = a.clone();
            b["continuousSource"][k] = v;
            assert!(!unchanged_flat_profile(&a, &b));
        }
        let mut b = a.clone();
        b["continuousSource"]["materialRgb"][0][0] = serde_json::json!(f64::from_bits(1));
        assert!(!unchanged_flat_profile(&a, &b));
    }
    #[test]
    fn unknown_missing_or_nonfinite_fields_reject() {
        for k in ["recipe", "geometrySha256", "pixelClassSha256"] {
            let mut a = sample();
            a["continuousSource"].as_object_mut().unwrap().remove(k);
            assert!(!unchanged_flat_profile(&a, &a));
        }
        let mut a = sample();
        a["continuousSource"]["unknown"] = serde_json::json!(true);
        assert!(!unchanged_flat_profile(&a, &a));
        let mut a = sample();
        a["continuousSource"]["materialRgb"][0][0] = serde_json::Value::Null;
        assert!(!unchanged_flat_profile(&a, &a));
    }
    #[test]
    fn version_role_hash_and_size_bounds_reject() {
        for (k, v) in [
            ("version", serde_json::json!(2)),
            ("recipe", serde_json::json!("native-alpha-bounded-edge-v2")),
            ("foregroundInk", serde_json::json!(0)),
            ("backgroundInk", serde_json::json!(2)),
            ("sourceSha256", serde_json::json!("A".repeat(64))),
            ("width", serde_json::json!(16385)),
            ("height", serde_json::json!(4)),
            ("ringCount", serde_json::json!(20000)),
            ("boundarySegments", serde_json::json!(250001)),
        ] {
            let mut a = sample();
            a["continuousSource"][k] = v;
            assert!(!unchanged_flat_profile(&a, &a), "{k}");
        }
        let mut a = sample();
        a["continuousSource"]["width"] = serde_json::json!(16384);
        a["continuousSource"]["height"] = serde_json::json!(16384);
        assert!(!unchanged_flat_profile(&a, &a));
    }
    #[test]
    fn source5_cannot_mix_old_authorities_or_nonzero_pins() {
        for (k, v) in [
            ("version", serde_json::json!(4)),
            ("colors", serde_json::json!(3)),
            ("pinnedSamples", serde_json::json!(1)),
            ("maxPinShift", serde_json::json!(0.1)),
            (
                "sourceRepairs",
                serde_json::json!([{"edge":0,"originalPoints":[],"maxShift":0}]),
            ),
        ] {
            let mut a = sample();
            a[k] = v;
            assert!(!unchanged_flat_profile(&a, &a), "{k}");
        }
        let mut a = sample();
        a["sourceMeasurement"] = serde_json::json!({"version":2,"recipe":"native-alpha-bounded-edge-v2","protectedRegions":[]});
        assert!(!unchanged_flat_profile(&a, &a));
    }
    #[test]
    fn old_minimal_v1_and_null_are_preserved() {
        let a = serde_json::json!({"version":1,"colors":2,"pinnedSamples":0,"maxPinShift":0,"sourceRepairs":[]});
        assert!(unchanged_flat_profile(&a, &a));
        assert!(unchanged_flat_profile(
            &serde_json::Value::Null,
            &serde_json::Value::Null
        ));
        let mut a = a.clone();
        a["continuousSource"] = serde_json::Value::Null;
        assert!(unchanged_flat_profile(&a, &a));
    }
}

#[cfg(test)]
mod source5_capability_tests {
    use super::*;
    fn provenance() -> InkvecProvenance {
        InkvecProvenance {
            version: "fixed-source5-test".into(),
            sha256: "a".repeat(64),
        }
    }
    fn manifest() -> serde_json::Value {
        serde_json::json!({"workerVersion":"fixed-source5-test","sha256":"a".repeat(64),"flatProfileVersion":5,"capabilities":{"continuousMaterialSource":true,"continuousMaterialSourceRecipe":"native-two-material-center-ms-v1"}})
    }
    #[test]
    fn new_capability_is_explicit_and_old_manifest_does_not_request_new_flag() {
        let p = provenance();
        let mut v = manifest();
        assert!(continuous_source_capability(&v, &p).unwrap());
        v.as_object_mut().unwrap().remove("capabilities");
        assert!(!continuous_source_capability(&v, &p).unwrap());
        let mut v = manifest();
        v["capabilities"]["continuousMaterialSource"] = serde_json::json!(false);
        assert!(!continuous_source_capability(&v, &p).unwrap());
    }
    #[test]
    fn wrong_identity_or_capability_shape_is_rejected() {
        let p = provenance();
        for (k, v) in [
            ("workerVersion", serde_json::json!("other")),
            ("sha256", serde_json::json!("b".repeat(64))),
            ("flatProfileVersion", serde_json::json!(4)),
        ] {
            let mut a = manifest();
            a[k] = v;
            assert!(continuous_source_capability(&a, &p).is_err());
        }
        for (k, v) in [
            ("continuousMaterialSource", serde_json::json!("true")),
            (
                "continuousMaterialSourceRecipe",
                serde_json::json!("native-alpha-bounded-edge-v2"),
            ),
        ] {
            let mut a = manifest();
            a["capabilities"][k] = v;
            assert!(continuous_source_capability(&a, &p).is_err());
        }
    }
    #[test]
    fn capability_never_normalizes_actual_hash_or_recipe_changes() {
        let p = provenance();
        let mut a = manifest();
        a["sha256"] = serde_json::json!("A".repeat(64));
        assert!(continuous_source_capability(&a, &p).unwrap());
        a["sha256"] = serde_json::json!("0".repeat(64));
        assert!(continuous_source_capability(&a, &p).is_err());
        let mut a = manifest();
        a["capabilities"]["continuousMaterialSourceRecipe"] = serde_json::Value::Null;
        assert!(continuous_source_capability(&a, &p).is_err());
    }
}

#[cfg(test)]
#[path = "vector_ridge_tests.rs"]
mod ridge_source6_tests;

#[cfg(test)]
#[path = "vector_band_tests.rs"]
mod band_tests;

#[cfg(test)]
mod prepared_reference_tests {
    use super::*;

    fn png(width: u32, height: u32, color: [u8; 4]) -> Vec<u8> {
        let rgba = image::RgbaImage::from_pixel(width, height, image::Rgba(color));
        let mut bytes = Vec::new();
        image::DynamicImage::ImageRgba8(rgba)
            .write_to(
                &mut std::io::Cursor::new(&mut bytes),
                image::ImageFormat::Png,
            )
            .unwrap();
        bytes
    }
    fn fixture() -> (Vec<u8>, PreparedReference) {
        let source = png(8, 6, [190, 20, 30, 255]);
        let reference = png(16, 12, [191, 20, 30, 255]);
        let envelope = PreparedReference {
            schema_version: 1,
            source_hash: format!("{:x}", sha2::Sha256::digest(&source)),
            source_width: 8,
            source_height: 6,
            reference_hash: format!("{:x}", sha2::Sha256::digest(&reference)),
            png_bytes: reference,
            reference_width: 16,
            reference_height: 12,
            palette_colors: 2,
        };
        (source, envelope)
    }
    fn jpeg(width: u32, height: u32) -> Vec<u8> {
        let rgb = image::RgbImage::from_pixel(width, height, image::Rgb([190, 20, 30]));
        let mut bytes = Vec::new();
        image::DynamicImage::ImageRgb8(rgb)
            .write_to(
                &mut std::io::Cursor::new(&mut bytes),
                image::ImageFormat::Jpeg,
            )
            .unwrap();
        bytes
    }
    fn quality_config() -> VectorRebuildConfig {
        serde_json::from_value(
            serde_json::json!({"engine":"inkvec-quality","tolerance":2.0,"operation":"trace"}),
        )
        .unwrap()
    }
    #[test]
    fn reference_png_is_decoded_only_after_actual_source_and_reference_binding() {
        let (source, reference) = fixture();
        let decoded =
            decode_prepared_reference(&source, 8, 6, &reference, &AtomicBool::new(false)).unwrap();
        assert_eq!(decoded.dimensions(), (16, 12));
        assert_eq!(decoded.get_pixel(0, 0).0, [191, 20, 30, 255]);
        let receipt = reference_receipt(&reference);
        assert_eq!(
            receipt.source_hash,
            format!("{:x}", sha2::Sha256::digest(&source))
        );
        assert_eq!(
            receipt.reference_to_source,
            [0.5, 0., 0., 0., 0.5, 0., 0., 0., 1.]
        );
    }
    #[test]
    fn original_jpeg_bytes_remain_the_source_when_only_reference_is_png() {
        let (_, mut reference) = fixture();
        let source = jpeg(8, 6);
        reference.source_hash = format!("{:x}", sha2::Sha256::digest(&source));
        assert!(validate_raw_metadata(&source).is_ok());
        assert_eq!(
            decode_prepared_reference(&source, 8, 6, &reference, &AtomicBool::new(false))
                .unwrap()
                .dimensions(),
            (16, 12)
        );
        assert_eq!(
            reference_receipt(&reference).source_hash,
            format!("{:x}", sha2::Sha256::digest(&source))
        );
        reference.png_bytes = jpeg(16, 12);
        reference.reference_hash = format!("{:x}", sha2::Sha256::digest(&reference.png_bytes));
        assert!(
            decode_prepared_reference(&source, 8, 6, &reference, &AtomicBool::new(false)).is_err(),
            "真实JPEG参考也须拒绝"
        );
    }
    #[test]
    fn wrong_hashes_dimensions_schema_or_invalid_reference_png_are_rejected() {
        let (source, reference) = fixture();
        let mut bad = reference.clone();
        bad.source_hash = "0".repeat(64);
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        bad = reference.clone();
        bad.reference_hash = "0".repeat(64);
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        bad = reference.clone();
        bad.source_width = 7;
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        bad = reference.clone();
        bad.reference_width = 15;
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        bad = reference.clone();
        bad.png_bytes = png(18, 12, [191, 20, 30, 255]);
        bad.reference_hash = format!("{:x}", sha2::Sha256::digest(&bad.png_bytes));
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        bad = reference.clone();
        bad.schema_version = 2;
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        bad = reference.clone();
        bad.png_bytes = b"not a PNG".to_vec();
        bad.reference_hash = format!("{:x}", sha2::Sha256::digest(&bad.png_bytes));
        assert!(decode_prepared_reference(&source, 8, 6, &bad, &AtomicBool::new(false)).is_err());
        assert!(
            decode_prepared_reference(b"not a PNG", 8, 6, &reference, &AtomicBool::new(false))
                .is_err()
        );
        assert_eq!(
            decode_prepared_reference(&source, 8, 6, &reference, &AtomicBool::new(true))
                .unwrap_err(),
            "已取消"
        );
    }
    #[test]
    fn reference_budgets_reject_without_allocating_a_huge_png() {
        assert!(validate_reference_limits(1, 8, 6, 1, 16, 12, 2).is_ok());
        for colors in [0, 1, 17, usize::MAX] {
            assert!(validate_reference_limits(1, 8, 6, 1, 16, 12, colors).is_err());
        }
        assert!(validate_reference_limits(INPUT_MAX_BYTES + 1, 8, 6, 1, 16, 12, 2).is_err());
        assert!(validate_reference_limits(1, 8, 6, INPUT_MAX_BYTES + 1, 16, 12, 2).is_err());
        assert!(validate_reference_limits(1, 1537, 1, 1, 3074, 2, 2).is_err());
        assert!(validate_reference_limits(1, 8, 6, 1, 16000, 12000, 2).is_err());
        assert!(validate_reference_limits(0, 8, 6, 1, 16, 12, 2).is_err());
    }
    #[test]
    fn unsupported_reference_routes_do_not_fall_back_to_another_engine() {
        assert!(validate_reference_route(&quality_config()).is_ok());
        for engine in ["inkvec-constrained", "vtracer-baseline", "unknown"] {
            let mut config = quality_config();
            config.engine = engine.into();
            assert!(validate_reference_route(&config).is_err());
        }
        for mutation in 0..8 {
            let mut config = quality_config();
            match mutation {
                0 => config.operation = "refit".into(),
                1 => config.protect_details = true,
                2 => config.locked_palette.push("#ffff00".into()),
                3 => config.protected_regions.push(VectorProtectedRegion {
                    id: None,
                    x: 0.,
                    y: 0.,
                    width: 1.,
                    height: 1.,
                }),
                4 => config.selected_faces.push("face-0".into()),
                5 => config.document = Some(serde_json::json!({})),
                6 => {
                    config.text_recovery = Some(crate::vector_text::VectorTextPlan {
                        schema_version: 1,
                        source_hash: "0".repeat(64),
                        items: Vec::new(),
                    })
                }
                _ => config.flat_colors = Some(2),
            }
            assert!(validate_reference_route(&config).is_err());
        }
    }
    #[test]
    fn reference_envelope_denies_unknown_fields() {
        let (_, reference) = fixture();
        let value = serde_json::json!({"schemaVersion":1,"sourceHash":reference.source_hash,"sourceWidth":8,"sourceHeight":6,
            "pngBytes":reference.png_bytes,"referenceHash":reference.reference_hash,"referenceWidth":16,"referenceHeight":12,"paletteColors":2,"unexpected":true});
        assert!(serde_json::from_value::<PreparedReference>(value).is_err());
    }
    #[test]
    fn half_pixel_native_viewbox_is_preserved_and_rendering_matches_native_downscale() {
        let source = r##"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48" viewBox="-0.5 -0.5 64 48"><defs><linearGradient id="paint"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#ffff00"/></linearGradient></defs><path d="M0 1L60 1L60 45L0 45Z" fill="url(#paint)"/><path d="M1 2C7 10 8 20 16 25A5 3 0 0 1 24 30" fill="none" stroke="#ffffff" stroke-width="1"/><circle cx="40" cy="20" r="7" fill="#ffffff"/><ellipse cx="48" cy="36" rx="5" ry="3" fill="#000000"/></svg>"##;
        let mapped = map_reference_svg(source, 32, 24, 64, 48).unwrap();
        let before = roxmltree::Document::parse(source).unwrap();
        let after = roxmltree::Document::parse(&mapped).unwrap();
        let paths = |doc: &roxmltree::Document| {
            doc.descendants()
                .filter_map(|node| node.attribute("d").map(str::to_owned))
                .collect::<Vec<_>>()
        };
        assert_eq!(paths(&before), paths(&after));
        let native = after
            .descendants()
            .filter(|node| node.has_tag_name((SVG_NS, "svg")))
            .nth(1)
            .unwrap();
        assert_eq!(native.attribute("viewBox"), Some("-0.5 -0.5 64 48"));
        assert!(after
            .descendants()
            .any(|node| node.attribute("transform") == Some("scale(0.5)")));
        let expected = crate::vec_score::render_svg(source, 32).unwrap();
        let actual = crate::vec_score::render_svg(&mapped, 32).unwrap();
        assert_eq!(expected.dimensions(), (32, 24));
        assert_eq!(actual, expected, "真实resvg渲染必须等于成熟原图SVG直接缩半");
        let lost_half_pixel =
            mapped.replace("viewBox=\"-0.5 -0.5 64 48\"", "viewBox=\"0 0 64 48\"");
        assert_ne!(
            crate::vec_score::render_svg(&lost_half_pixel, 32).unwrap(),
            expected,
            "负控须识别丢半像素viewBox的错误"
        );
        assert!(map_reference_svg(source, 31, 24, 64, 48).is_err());
        let wrong_canvas = source.replace("width=\"64\"", "width=\"65\"");
        assert!(map_reference_svg(&wrong_canvas, 32, 24, 64, 48).is_err());
    }
}

#[cfg(test)]
mod task_directory_controls {
    use super::create_task_id_dir;
    use std::path::PathBuf;

    fn fixture() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "momo-taskdir-control-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir(&path).unwrap();
        path
    }

    #[test]
    fn ordinary_root_returns_canonical_child() {
        let root = fixture().join("tasks");
        let child = create_task_id_dir(&root, "vr_control_1").unwrap();
        assert_eq!(child, root.canonicalize().unwrap().join("vr_control_1"));
        assert!(child.is_dir());
        assert_eq!(std::fs::read_dir(&child).unwrap().count(), 0);
    }

    #[test]
    fn same_id_keeps_existing_contents() {
        let root = fixture().join("tasks");
        let first = create_task_id_dir(&root, "vr_control_2").unwrap();
        std::fs::write(first.join("keep.txt"), b"owned fixture").unwrap();
        let again = create_task_id_dir(&root, "vr_control_2").unwrap();
        assert_eq!(first, again);
        assert_eq!(
            std::fs::read(again.join("keep.txt")).unwrap(),
            b"owned fixture"
        );
    }

    #[test]
    fn invalid_ids_do_not_create_root_or_child() {
        let parent = fixture();
        for (i, id) in [
            "",
            "..",
            "../escape",
            "a/b",
            "a\\b",
            "tail.",
            "tail ",
            &"x".repeat(65),
        ]
        .into_iter()
        .enumerate()
        {
            let root = parent.join(format!("must-not-exist-{i}"));
            assert!(create_task_id_dir(&root, id).is_err());
            assert!(
                matches!(std::fs::symlink_metadata(&root), Err(e) if e.kind() == std::io::ErrorKind::NotFound)
            );
        }
        assert_eq!(std::fs::read_dir(parent).unwrap().count(), 0);
    }

    #[test]
    fn file_conflicts_remain_errors_and_keep_bytes() {
        let parent = fixture();
        let root_file = parent.join("root-file");
        std::fs::write(&root_file, b"root marker").unwrap();
        assert!(create_task_id_dir(&root_file, "vr_control_3")
            .unwrap_err()
            .starts_with("建任务根目录失败："));
        assert_eq!(std::fs::read(&root_file).unwrap(), b"root marker");
        let root = parent.join("tasks");
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("vr_control_4"), b"child marker").unwrap();
        assert!(create_task_id_dir(&root, "vr_control_4")
            .unwrap_err()
            .starts_with("建任务目录失败："));
        assert_eq!(
            std::fs::read(root.join("vr_control_4")).unwrap(),
            b"child marker"
        );
    }
}
