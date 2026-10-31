//! Photoshop 专用 ps/v1 桥；仅环回、Bearer、二进制、会话隔离。
//! asset-reference 是真实素材往返探针，不代表绘画/分割任务已接通。
#![allow(unexpected_cfgs)]
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::PathBuf,
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc, Arc, Mutex, OnceLock,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
const MAX_ASSET: usize = 64 * 1024 * 1024;
const MAX_JSON: usize = 64 * 1024;
const SESSION_MS: u64 = 3_600_000;
static CONNECTIONS: AtomicUsize = AtomicUsize::new(0);
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn opaque(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}
fn hash(s: &[u8]) -> String {
    Sha256::digest(s)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn model_task(kind: &str) -> bool {
    matches!(kind, "image-edit" | "subject-mask" | "reference-style" | "texture")
}
fn valid_digest(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
fn token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    #[cfg(windows)]
    {
        #[link(name = "bcrypt")]
        unsafe extern "system" {
            fn BCryptGenRandom(
                algorithm: *mut std::ffi::c_void,
                buffer: *mut u8,
                length: u32,
                flags: u32,
            ) -> i32;
        }
        if unsafe { BCryptGenRandom(std::ptr::null_mut(), bytes.as_mut_ptr(), 32, 2) } < 0 {
            return Err("系统随机源失败".into());
        }
    }
    #[cfg(not(windows))]
    fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut bytes))
        .map_err(|_| "系统随机源失败")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
// 系统自动端口可能落到 Fetch 禁止的服务端口（实测 2049）；仅在动态高端口绑定。
// 每次尝试使用独立随机数，不从配对令牌派生端口；有限冲突重试不扩大监听地址。
fn bind_loopback() -> Result<TcpListener, String> {
    for _ in 0..64 {
        let entropy = token()?;
        let sample = u16::from_str_radix(&entropy[..4], 16).map_err(|_| "端口随机数无效")?;
        let port = 49152 + sample % 16384;
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) { return Ok(listener); }
    }
    Err("动态高端口分配失败".into())
}
fn constant_eq(a: &str, b: &str) -> bool {
    let mut diff = a.len() ^ b.len();
    for i in 0..a.len().max(b.len()) {
        diff |= (a.as_bytes().get(i).copied().unwrap_or(0)
            ^ b.as_bytes().get(i).copied().unwrap_or(0)) as usize;
    }
    diff == 0
}

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Origin {
    x: f64,
    y: f64,
}
#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Source {
    session_id: String,
    document_id: u64,
    layer_ids: Vec<u64>,
    document_epoch: u64,
    content_digest: String,
    width: u32,
    height: u32,
    origin_px: Origin,
    profile: String,
    bit_depth: u8,
}
impl Source {
    fn valid(&self) -> bool {
        opaque(&self.session_id)
            && self.document_id > 0
            && self.layer_ids.len() <= 4096
            && self.layer_ids.iter().all(|i| *i > 0)
            && valid_digest(&self.content_digest)
            && self.width > 0
            && self.height > 0
            && self.origin_px.x.is_finite()
            && self.origin_px.y.is_finite()
            && self.profile.len() <= 128
            && [8, 16].contains(&self.bit_depth)
    }
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AssetMeta {
    mime: String,
    width: u32,
    height: u32,
    bit_depth: u8,
    channels: String,
    profile: String,
    icc_digest: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Asset {
    #[serde(flatten)]
    meta: AssetMeta,
    asset_id: String,
    sha256: String,
    byte_length: usize,
}
#[derive(Clone, Serialize, Deserialize)]
struct OwnedAsset {
    owner: String,
    asset: Asset,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Input {
    image_asset_id: String,
    mask_asset_id: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MomoLink {
    board_id: String,
    node_id: String,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct JobRequest {
    protocol_version: String,
    idempotency_key: String,
    #[serde(rename = "type")]
    task_type: String,
    input: Input,
    source: Source,
    input_revision: u64,
    parameters: HashMap<String, Value>,
    momo: Option<MomoLink>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Job {
    protocol_version: String,
    job_id: String,
    input_revision: u64,
    status: String,
    #[serde(rename = "type")]
    task_type: String,
    source: Source,
    result_ids: Vec<String>,
    cancellable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    execution: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
struct OwnedJob {
    owner: String,
    request: Value,
    job: Job,
    #[serde(default)]
    review_requested: bool,
    #[serde(default)]
    confirmed_review: Option<String>,
}
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResultItem {
    protocol_version: String,
    result_id: String,
    job_id: String,
    input_revision: u64,
    source: Source,
    asset: Asset,
    kind: String,
    origin_px: Origin,
    warnings: Vec<String>,
}
#[derive(Clone, Serialize, Deserialize)]
struct OwnedResult {
    owner: String,
    result: ResultItem,
}
#[derive(Default, Serialize, Deserialize)]
struct Registry {
    assets: HashMap<String, OwnedAsset>,
    jobs: HashMap<String, OwnedJob>,
    results: HashMap<String, OwnedResult>,
    adoptions: HashMap<String, Value>,
}
struct Session {
    owner: String,
    expires: u64,
}
struct State {
    root: PathBuf,
    pairing: String,
    instance: String,
    port: u16,
    sessions: HashMap<String, Session>,
    registry: Registry,
    worker_until: u64,
    worker_capabilities: Vec<String>,
}
impl State {
    fn persist(&self) -> Result<(), String> {
        let bytes = serde_json::to_vec(&self.registry).map_err(|_| "登记编码失败")?;
        fs::write(self.root.join("registry.tmp"), bytes).map_err(|_| "登记写入失败")?;
        fs::rename(
            self.root.join("registry.tmp"),
            self.root.join("registry.json"),
        )
        .map_err(|_| "登记提交失败".to_string())
    }
    fn owner(&self, headers: &HashMap<String, String>) -> Option<String> {
        let value = headers.get("authorization")?.strip_prefix("Bearer ")?;
        self.sessions
            .iter()
            .find(|(t, s)| constant_eq(t, value) && s.expires > now())
            .map(|(_, s)| s.owner.clone())
    }
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeInfo {
    pub protocol_version: String,
    pub base_url: String,
    pub descriptor_path: String,
    pub capabilities: Vec<String>,
}
struct Running {
    info: BridgeInfo,
    stop: mpsc::Sender<()>,
    state: Arc<Mutex<State>>,
}
static RUNNING: OnceLock<Mutex<Option<Running>>> = OnceLock::new();
#[cfg(not(feature = "standalone"))]
pub static APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();
fn running() -> &'static Mutex<Option<Running>> {
    RUNNING.get_or_init(|| Mutex::new(None))
}

pub fn start(root: PathBuf) -> Result<BridgeInfo, String> {
    let mut guard = running().lock().map_err(|_| "桥锁定失败")?;
    if let Some(r) = guard.as_ref() {
        return Ok(r.info.clone());
    }
    fs::create_dir_all(root.join("assets")).map_err(|_| "桥目录创建失败")?;
    // 读取失败必须停止，不能把损坏登记覆盖成首次使用。
    let mut registry: Registry = if root.join("registry.json").exists() {
        serde_json::from_slice(&fs::read(root.join("registry.json")).map_err(|_| "桥登记读取失败")?)
            .map_err(|_| "桥登记损坏")?
    } else {
        Registry::default()
    };
    // 进程重启后没有在途执行器，已确认/提交任务须先核对，不能重发收费请求。
    for j in registry.jobs.values_mut().filter(|j| model_task(&j.job.task_type)) {
        if matches!(j.job.status.as_str(), "queued" | "running") {
            j.job.status = "unknown".into(); j.job.cancellable = false;
            j.job.error = Some("MODEL_RESTART_RESULT_UNKNOWN".into());
        }
        j.review_requested = false; j.confirmed_review = None;
        if let Some(e) = j.job.execution.as_mut() { e.as_object_mut().map(|o| o.remove("review")); }
    }
    let listener = bind_loopback()?;
    let port = listener.local_addr().map_err(|_| "端口读取失败")?.port();
    let base_url = format!("http://localhost:{port}");
    listener.set_nonblocking(true).map_err(|_| "端口配置失败")?;
    let pairing = token()?;
    let instance = format!("momo_{}", &token()?[..24]);
    let descriptor = root.join("connection.json");
    fs::write(&descriptor,serde_json::to_vec(&json!({"protocolVersion":"ps/v1","baseUrl":base_url,"pairingToken":pairing,"instanceId":instance})).map_err(|_|"连接编码失败")?).map_err(|_|"连接描述写入失败")?;
    let info = BridgeInfo {
        protocol_version: "ps/v1".into(),
        base_url,
        descriptor_path: descriptor.to_string_lossy().into_owned(),
        capabilities: vec!["asset-reference".into()],
    };
    let state = Arc::new(Mutex::new(State {
        root,
        pairing,
        instance,
        port,
        sessions: HashMap::new(),
        registry,
        worker_until: 0,worker_capabilities:vec![],
    }));
    let cloned = state.clone();
    let (tx, rx) = mpsc::channel();
    std::thread::Builder::new()
        .name("photoshop-bridge".into())
        .spawn(move || loop {
            if rx.try_recv().is_ok() {
                break;
            }
            match listener.accept() {
                Ok((stream, peer)) => {
                    if !peer.ip().is_loopback() {
                        continue;
                    }
                    if CONNECTIONS.fetch_add(1, Ordering::SeqCst) >= 8 {
                        CONNECTIONS.fetch_sub(1, Ordering::SeqCst);
                        continue;
                    }
                    let state = cloned.clone();
                    std::thread::spawn(move || {
                        handle(stream, state);
                        CONNECTIONS.fetch_sub(1, Ordering::SeqCst);
                    });
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(25))
                }
                Err(_) => break,
            }
        })
        .map_err(|_| "桥服务启动失败")?;
    *guard = Some(Running {
        info: info.clone(),
        stop: tx,
        state,
    });
    Ok(info)
}
pub fn stop() {
    if let Ok(mut guard) = running().lock() {
        if let Some(r) = guard.take() {
            let _ = r.stop.send(());
            if let Ok(mut s) = r.state.lock() {
                s.sessions.clear();
                let _ = fs::remove_file(s.root.join("connection.json"));
            }
        }
    }
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_start(app: tauri::AppHandle) -> Result<BridgeInfo, String> {
    use tauri::Manager;
    start(
        app.path()
            .app_data_dir()
            .map_err(|_| "应用目录不可用")?
            .join("photoshop-bridge"),
    )
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_stop() {
    stop();
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_assets() -> Result<Value, String> {
    let guard = running().lock().map_err(|_| "桥锁定失败")?;
    let r = guard.as_ref().ok_or("桥未启动")?;
    let s = r.state.lock().map_err(|_| "桥锁定失败")?;
    Ok(json!(s
        .registry
        .assets
        .values()
        .map(|a| json!({"owner":a.owner,"asset":a.asset}))
        .collect::<Vec<_>>()))
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_read_asset(asset_id: String) -> Result<Vec<u8>, String> {
    if !opaque(&asset_id) {
        return Err("素材 ID 无效".into());
    }
    let guard = running().lock().map_err(|_| "桥锁定失败")?;
    let r = guard.as_ref().ok_or("桥未启动")?;
    let s = r.state.lock().map_err(|_| "桥锁定失败")?;
    if !s.registry.assets.contains_key(&asset_id) {
        return Err("素材不存在".into());
    }
    fs::read(s.root.join("assets").join(asset_id)).map_err(|_| "素材读取失败".into())
}

fn worker_ready(s: &mut State, ready: bool) -> Result<(), String> {
    worker_ready_capabilities(s,ready,if ready{vec!["image-edit".into(),"subject-mask".into(),"reference-style".into(),"texture".into()]}else{vec![]})
}
fn worker_ready_capabilities(s:&mut State,ready:bool,capabilities:Vec<String>)->Result<(),String>{let unique:std::collections::HashSet<_>=capabilities.iter().collect();if capabilities.len()>4||unique.len()!=capabilities.len()||capabilities.iter().any(|c|!model_task(c))||!ready&&!capabilities.is_empty(){return Err("MODEL_CAPABILITIES_INVALID".into());}s.worker_until=if ready&&!capabilities.is_empty(){now()+15_000}else{0};s.worker_capabilities=capabilities;Ok(())}
fn model_ready(s:&State,task:&str)->bool{s.worker_until>now()&&s.worker_capabilities.iter().any(|c|c==task)}
fn live_capabilities(s:&State)->Vec<String>{let mut result=vec!["asset-reference".into()];if s.worker_until>now(){result.extend(s.worker_capabilities.clone());}result}
fn worker_update(s: &mut State, id: &str, update: Value) -> Result<Job, String> {
    let previous = s.registry.jobs.get(id).filter(|j| model_task(&j.job.task_type)).cloned().ok_or("MODEL_JOB_MISSING")?;
    if matches!(update["action"].as_str(),Some("review"|"submitted"))&&!model_ready(s,&previous.job.task_type){return Err("MODEL_TASK_UNAVAILABLE".into());}
    let j = s.registry.jobs.get_mut(id).unwrap();
    match update["action"].as_str() {
        Some("review") => {
            let e = &update["execution"]; let r = &e["review"];
            let asset = s.registry.assets.get(j.request["input"]["imageAssetId"].as_str().unwrap_or("")).ok_or("MODEL_INPUT_MISSING")?;
            if j.job.status != "created" || !j.review_requested || !["boardId", "sourceNodeId", "outputNodeId", "taskId"].iter().all(|k| e["canvas"][*k].as_str().is_some_and(opaque))
                || !r["reviewId"].as_str().is_some_and(opaque) || r["inputRevision"] != j.job.input_revision || r["inputSha256"] != asset.asset.sha256
                || !r["planRevision"].as_u64().is_some_and(|v| v > 0) || !r["model"].as_str().is_some_and(|v| !v.is_empty() && v.len() <= 256)
                || !r["modelKey"].as_str().is_some_and(|v| !v.is_empty() && v.len() <= 256) || !matches!(r["billing"].as_str(), Some("subscription" | "estimated" | "unknown")) || r["currency"] != "CNY"
                || r.get("estimatedCost").is_some_and(|v| !v.as_f64().is_some_and(|n| n.is_finite() && n >= 0.0)) { return Err("MODEL_REVIEW_INVALID".into()); }
            // 新任务明示执行类型；旧编辑审阅保持兼容，绝不冒领参考素材。
            let expected_kind = format!("model-{}", j.job.task_type);
            if (j.job.task_type != "image-edit" || e.get("executionKind").is_some()) && e["executionKind"].as_str() != Some(expected_kind.as_str()) { return Err("MODEL_REVIEW_KIND_INVALID".into()); }
            if j.job.task_type == "reference-style" {
                let reference = s.registry.assets.get(j.request["parameters"]["referenceAssetId"].as_str().unwrap_or("")).filter(|a| a.owner == j.owner).ok_or("MODEL_REFERENCE_MISSING")?;
                if r["referenceAssetSha256"] != reference.asset.sha256 { return Err("MODEL_REFERENCE_DIGEST_CHANGED".into()); }
            } else if r.get("referenceAssetSha256").is_some() { return Err("MODEL_REVIEW_INVALID".into()); }
            j.job.execution = Some(e.clone()); j.review_requested = false; j.job.error = None;
        }
        Some("submitted") => {
            if j.job.status != "queued" || j.confirmed_review.as_deref() != update["reviewId"].as_str() || j.job.execution.as_ref().is_some_and(|e| e["cancellationRequested"] == true) { return Err("MODEL_CONFIRM_STALE".into()); }
            j.job.status = "running".into();
        }
        Some("finish") => {
            let status = update["status"].as_str().ok_or("MODEL_STATUS_INVALID")?;
            if !matches!(status, "failed" | "unknown" | "cancelled") || !matches!(j.job.status.as_str(), "created" | "queued" | "running") || (j.job.status == "running" && status == "cancelled") { return Err("MODEL_STATUS_INVALID".into()); }
            let code = update["error"].as_str().unwrap_or("MODEL_RESULT_UNAVAILABLE");
            if code.len() > 80 || !code.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_') { return Err("MODEL_ERROR_INVALID".into()); }
            j.job.status = status.into(); j.job.error = Some(code.into()); j.job.cancellable = false; j.review_requested = false;
        }
        _ => return Err("MODEL_UPDATE_INVALID".into()),
    }
    let result = j.job.clone();
    if s.persist().is_err() { s.registry.jobs.insert(id.into(), previous); return Err("MODEL_LEDGER_IO".into()); }
    Ok(result)
}
fn worker_publish(s: &mut State, id: &str, bytes: &[u8]) -> Result<Job, String> {
    let previous = s.registry.jobs.get(id).filter(|j| model_task(&j.job.task_type)).cloned().ok_or("MODEL_JOB_MISSING")?;
    if previous.job.status == "succeeded" { return Ok(previous.job); }
    if previous.job.status != "running" || bytes.is_empty() || bytes.len() > MAX_ASSET { return Err("MODEL_PUBLISH_STATE_INVALID".into()); }
    // 输出经前端显式 sRGB Canvas 解码/编码；保留原模型资产，不伸缩像素尺寸。
    let mut off=8;let mut srgb=false;
    while off+12<=bytes.len(){let n=u32::from_be_bytes(bytes[off..off+4].try_into().unwrap()) as usize;if n>bytes.len()-off-12{return Err("MODEL_RESULT_DECODE".into());}let kind=&bytes[off+4..off+8];if kind==b"iCCP"{return Err("MODEL_RESULT_PROFILE_UNVERIFIED".into());}if kind==b"sRGB"{if n!=1||bytes[off+8]>3{return Err("MODEL_RESULT_PROFILE_UNVERIFIED".into());}srgb=true;}off+=n+12;}
    if !srgb{return Err("MODEL_RESULT_PROFILE_UNVERIFIED".into());}
    let mut reader=image::ImageReader::with_format(std::io::Cursor::new(bytes),image::ImageFormat::Png);
    let mut limits=image::Limits::default();limits.max_image_width=Some(32768);limits.max_image_height=Some(32768);limits.max_alloc=Some(512*1024*1024);reader.limits(limits);
    let image = reader.decode().map_err(|_| "MODEL_RESULT_DECODE")?;
    if image.color() != image::ColorType::Rgba8 || image.width() == 0 || image.height() == 0 { return Err("MODEL_RESULT_FORMAT".into()); }
    if previous.job.task_type != "image-edit" && (image.width()!=previous.job.source.width || image.height()!=previous.job.source.height) { return Err("MODEL_OUTPUT_DIMENSIONS_INVALID".into()); }
    let is_mask = previous.job.task_type == "subject-mask";
    let mut mask_bytes = Vec::new();
    if is_mask {
        // 只有真实、非退化的灰阶输出可转Alpha；不把RGB编辑图或棋盘底当蒙版。
        let rgba=image.to_rgba8();let mut low=0usize;let mut high=0usize;let mut alpha=Vec::with_capacity((rgba.width() as usize)*(rgba.height() as usize));
        for pixel in rgba.pixels(){let p=pixel.0;if p[0]!=p[1]||p[1]!=p[2]||p[3]!=255{return Err("MODEL_MASK_NOT_GRAYSCALE".into());}if p[0]<=16{low+=1;}if p[0]>=239{high+=1;}alpha.push(p[0]);}
        if low==0||high==0{return Err("MODEL_MASK_DEGENERATE".into());}
        let gray=image::GrayImage::from_raw(rgba.width(),rgba.height(),alpha).ok_or("MODEL_RESULT_FORMAT")?;
        let mut png=std::io::Cursor::new(Vec::new());image::DynamicImage::ImageLuma8(gray).write_to(&mut png,image::ImageFormat::Png).map_err(|_|"MODEL_RESULT_FORMAT")?;
        let raw=png.into_inner();mask_bytes.extend_from_slice(&raw[..33]);mask_bytes.extend_from_slice(&[0,0,0,1,115,82,71,66,0,174,206,28,233]);mask_bytes.extend_from_slice(&raw[33..]);
    }
    let output_bytes=if is_mask{mask_bytes.as_slice()}else{bytes};
    let meta = json!({"mime":"image/png","width":image.width(),"height":image.height(),"bitDepth":8,"channels":if is_mask{"alpha"}else{"rgba"},"profile":if is_mask{"sRGB IEC61966-2.1"}else{previous.job.source.profile.as_str()},"iccDigest":null});
    let auth = token()?; s.sessions.insert(auth.clone(), Session { owner: previous.owner.clone(), expires: now()+1000 });
    let mut h=HashMap::from([("host".into(),format!("localhost:{}",s.port)),("authorization".into(),format!("Bearer {auth}")),("x-momo-asset-meta".into(),meta.to_string())]);
    let uploaded=route(s,"POST","/ps/v1/assets",&h,output_bytes);s.sessions.remove(&auth);h.clear();
    if uploaded.0 != 200 { return Err("MODEL_RESULT_ASSET_REJECTED".into()); }
    let asset:Asset=serde_json::from_slice(&uploaded.2).map_err(|_| "MODEL_RESULT_ASSET_INVALID")?;
    let result_id=format!("result_{}",&token()?[..24]);
    let source=previous.job.source.clone();
    let mut warnings=vec![if is_mask{"模型灰阶候选已确定性验证并编码单通道8位蒙版；须检查对象与边缘，未认证语义质量".into()}else{"模型候选；原始模型资产由画布保留，交换副本编码为 sRGB 8 位 RGBA".into()}];
    if asset.meta.width != source.width || asset.meta.height != source.height { warnings.push("模型返回尺寸与冻结源不一致；不可直接采用，需要明确映射".into()); }
    let result=ResultItem{protocol_version:"ps/v1".into(),result_id:result_id.clone(),job_id:id.into(),input_revision:previous.job.input_revision,source:source.clone(),asset,kind:if is_mask{"mask"}else{"image"}.into(),origin_px:source.origin_px,warnings};
    s.registry.results.insert(result_id.clone(),OwnedResult{owner:previous.owner.clone(),result});
    let j=s.registry.jobs.get_mut(id).unwrap(); j.job.status="succeeded".into();j.job.result_ids=vec![result_id.clone()];j.job.cancellable=false;j.job.error=None;
    let job=j.job.clone();
    if s.persist().is_err(){s.registry.jobs.insert(id.into(),previous);s.registry.results.remove(&result_id);return Err("MODEL_LEDGER_IO".into());}
    Ok(job)
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_worker(ready: bool,capabilities:Option<Vec<String>>) -> Result<(), String> {
    let g=running().lock().map_err(|_| "桥锁定失败")?;let r=g.as_ref().ok_or("桥未启动")?;let mut s=r.state.lock().map_err(|_| "桥锁定失败")?;worker_ready_capabilities(&mut s,ready,capabilities.unwrap_or_else(||if ready{vec!["image-edit".into()]}else{vec![]}))
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_model_jobs() -> Result<Value, String> {
    let g=running().lock().map_err(|_| "桥锁定失败")?;let r=g.as_ref().ok_or("桥未启动")?;let s=r.state.lock().map_err(|_| "桥锁定失败")?;
    Ok(json!(s.registry.jobs.values().filter(|j|model_task(&j.job.task_type)).map(|j|json!({"request":j.request,"job":j.job,"reviewRequested":j.review_requested,"confirmedReview":j.confirmed_review})).collect::<Vec<_>>()))
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_model_update(job_id:String,update:Value)->Result<Value,String>{
    let g=running().lock().map_err(|_| "桥锁定失败")?;let r=g.as_ref().ok_or("桥未启动")?;let mut s=r.state.lock().map_err(|_| "桥锁定失败")?;worker_update(&mut s,&job_id,update).map(|j|json!(j))
}
#[cfg(not(feature = "standalone"))]
#[tauri::command]
pub fn photoshop_bridge_model_publish(job_id:String,bytes:Vec<u8>)->Result<Value,String>{
    let g=running().lock().map_err(|_| "桥锁定失败")?;let r=g.as_ref().ok_or("桥未启动")?;let mut s=r.state.lock().map_err(|_| "桥锁定失败")?;worker_publish(&mut s,&job_id,&bytes).map(|j|json!(j))
}

fn response(stream: &mut TcpStream, status: u16, mime: &str, bytes: &[u8]) {
    let title = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        409 => "Conflict",
        413 => "Payload Too Large",
        422 => "Unprocessable Entity",
        _ => "Error",
    };
    let header=format!("HTTP/1.1 {status} {title}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Authorization, Content-Type, X-MOMO-Asset-Meta\r\nAccess-Control-Allow-Methods: POST, GET, OPTIONS\r\n\r\n",bytes.len());
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(bytes);
}
fn error(code: u16) -> (u16, String, Vec<u8>) {
    (
        code,
        "application/json".into(),
        serde_json::to_vec(&json!({"error":"MOMO_PS_REQUEST_REJECTED"})).unwrap(),
    )
}
fn ok(v: impl Serialize) -> (u16, String, Vec<u8>) {
    (
        200,
        "application/json".into(),
        serde_json::to_vec(&v).unwrap(),
    )
}
fn percent(s: &str) -> Option<String> {
    let mut out = vec![];
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            if i + 2 >= b.len() {
                return None;
            }
            out.push(u8::from_str_radix(std::str::from_utf8(&b[i + 1..i + 3]).ok()?, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}
fn handle(mut stream: TcpStream, state: Arc<Mutex<State>>) {
    // Windows accepted sockets inherit the listener's nonblocking mode.
    // Restore blocking reads so delayed headers/body use the existing 10s timeout.
    if stream.set_nonblocking(false).is_err() {
        return;
    }
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
    let mut reader = BufReader::new(&mut stream);
    let mut first = String::new();
    if std::io::Read::by_ref(&mut reader)
        .take(2049)
        .read_line(&mut first)
        .is_err()
        || first.len() > 2048
    {
        return;
    }
    let parts = first.split_whitespace().collect::<Vec<_>>();
    if parts.len() != 3 {
        response(reader.get_mut(), 400, "application/json", b"{}");
        return;
    }
    let method = parts[0].to_string();
    let path = parts[1].to_string();
    let mut headers = HashMap::new();
    let mut total = first.len();
    loop {
        let mut line = String::new();
        if std::io::Read::by_ref(&mut reader)
            .take((8193 - total) as u64)
            .read_line(&mut line)
            .is_err()
        {
            return;
        }
        total += line.len();
        if total > 8192 {
            response(reader.get_mut(), 413, "application/json", b"{}");
            return;
        }
        if line == "\r\n" {
            break;
        }
        let Some((k, v)) = line.split_once(':') else {
            response(reader.get_mut(), 400, "application/json", b"{}");
            return;
        };
        let key = k.to_ascii_lowercase();
        if headers.insert(key, v.trim().to_string()).is_some() {
            response(reader.get_mut(), 400, "application/json", b"{}");
            return;
        }
    }
    if headers.contains_key("transfer-encoding") {
        response(reader.get_mut(), 400, "application/json", b"{}");
        return;
    }
    if path.contains('?') {
        response(reader.get_mut(), 400, "application/json", b"{}");
        return;
    }
    // 在分配/读取大二进制请求体前核对 Bearer，未授权连接不能占用素材内存。
    if method != "OPTIONS" {
        let authorized = state
            .lock()
            .ok()
            .map(|s| {
                if path == "/ps/v1/handshake" {
                    headers
                        .get("authorization")
                        .and_then(|h| h.strip_prefix("Bearer "))
                        .map(|v| constant_eq(v, &s.pairing))
                        .unwrap_or(false)
                } else {
                    s.owner(&headers).is_some()
                }
            })
            .unwrap_or(false);
        if !authorized {
            response(reader.get_mut(), 401, "application/json", b"{}");
            return;
        }
    }
    let length = match headers.get("content-length") {
        Some(v) => match v.parse::<usize>() {
            Ok(n) => n,
            Err(_) => {
                response(reader.get_mut(), 400, "application/json", b"{}");
                return;
            }
        },
        None => 0,
    };
    if length
        > if path == "/ps/v1/assets" {
            MAX_ASSET
        } else {
            MAX_JSON
        }
    {
        response(reader.get_mut(), 413, "application/json", b"{}");
        return;
    }
    let mut body = vec![0; length];
    if reader.read_exact(&mut body).is_err() {
        return;
    }
    let result = match state.lock() {
        Ok(mut s) => route(&mut s, &method, &path, &headers, &body),
        Err(_) => error(500),
    };
    response(reader.get_mut(), result.0, &result.1, &result.2);
}
fn route(
    s: &mut State,
    method: &str,
    path: &str,
    headers: &HashMap<String, String>,
    body: &[u8],
) -> (u16, String, Vec<u8>) {
    if path.contains('?')
        || headers.get("host").map(String::as_str) != Some(format!("127.0.0.1:{}", s.port).as_str())
            && headers.get("host").map(String::as_str)
                != Some(format!("localhost:{}", s.port).as_str())
    {
        return error(400);
    }
    if method == "OPTIONS" {
        return ok(json!({}));
    }
    if path == "/ps/v1/handshake" && method == "POST" {
        if !headers
            .get("authorization")
            .and_then(|a| a.strip_prefix("Bearer "))
            .map(|t| constant_eq(t, &s.pairing))
            .unwrap_or(false)
        {
            return error(401);
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct Handshake {
            protocol_version: String,
            plugin_version: String,
            host_version: String,
            session_id: String,
        }
        let v = match serde_json::from_slice::<Handshake>(body) {
            Ok(v) => v,
            Err(_) => return error(400),
        };
        if v.protocol_version != "ps/v1" {
            return error(409);
        }
        if !opaque(&v.session_id)
            || v.plugin_version.is_empty()
            || v.host_version.is_empty()
            || v.plugin_version.len() > 64
            || v.host_version.len() > 64
        {
            return error(400);
        }
        s.sessions.retain(|_, session| session.expires > now());
        if s.sessions.len() >= 32 {
            return error(413);
        }
        let t = match token() {
            Ok(t) => t,
            Err(_) => return error(500),
        };
        let expires = now() + SESSION_MS;
        s.sessions.insert(
            t.clone(),
            Session {
                owner: v.session_id,
                expires,
            },
        );
        return ok(
            json!({"protocolVersion":"ps/v1","instanceId":s.instance,"sessionToken":t,"expiresAt":expires,"capabilities":live_capabilities(s),"maxAssetBytes":MAX_ASSET}),
        );
    }
    let owner = match s.owner(headers) {
        Some(o) => o,
        None => return error(401),
    };
    if path == "/ps/v1/assets" && method == "POST" {
        if s.registry.assets.len() >= 2048 || body.is_empty() {
            return error(413);
        }
        let meta = match headers
            .get("x-momo-asset-meta")
            .and_then(|m| percent(m))
            .and_then(|m| serde_json::from_str::<AssetMeta>(&m).ok())
        {
            Some(v) => v,
            None => return error(400),
        };
        if meta.profile.len() > 128
            || meta.width == 0
            || meta.height == 0
            || meta.width as u64 * meta.height as u64 > 100_000_000
            || !matches!(
                meta.mime.as_str(),
                "image/png" | "image/jpeg" | "image/webp"
            )
        {
            return error(400);
        }
        use image::ImageDecoder;
        let mut reader =
            match image::ImageReader::new(std::io::Cursor::new(body)).with_guessed_format() {
                Ok(r) => r,
                Err(_) => return error(400),
            };
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(32768);
        limits.max_image_height = Some(32768);
        limits.max_alloc = Some(512 * 1024 * 1024);
        reader.limits(limits);
        let mut decoder = match reader.into_decoder() {
            Ok(d) => d,
            Err(_) => return error(400),
        };
        let actual = decoder.dimensions();
        let color = decoder.color_type();
        let bits = color.bits_per_pixel() / color.channel_count() as u16;
        let channels = match color.channel_count() {
            1 => "alpha",
            3 => "rgb",
            4 => "rgba",
            _ => return error(422),
        };
        let mime = match image::guess_format(body) {
            Ok(image::ImageFormat::Png) => "image/png",
            Ok(image::ImageFormat::Jpeg) => "image/jpeg",
            Ok(image::ImageFormat::WebP) => "image/webp",
            _ => return error(422),
        };
        if actual != (meta.width, meta.height)
            || bits != meta.bit_depth as u16
            || channels != meta.channels
            || mime != meta.mime
        {
            return error(409);
        }
        // 首版只有未嵌 ICC 交换；声明 ICC 时必须核验，不能伪造摘要。
        let icc = match decoder.icc_profile() {
            Ok(p) => p,
            Err(_) => return error(400),
        };
        if meta.icc_digest != icc.as_ref().map(|p| hash(p)) {
            return error(409);
        }
        if image::DynamicImage::from_decoder(decoder).is_err() {
            return error(400);
        }
        let digest = hash(body);
        if let Some(old) = s
            .registry
            .assets
            .values()
            .find(|a| a.owner == owner && a.asset.sha256 == digest)
        {
            return if serde_json::to_value(&old.asset.meta).unwrap()
                == serde_json::to_value(&meta).unwrap()
            {
                ok(old.asset.clone())
            } else {
                error(409)
            };
        }
        let id = format!(
            "asset_{}",
            &match token() {
                Ok(v) => v,
                Err(_) => return error(500),
            }[..24]
        );
        let asset = Asset {
            meta,
            asset_id: id.clone(),
            sha256: digest,
            byte_length: body.len(),
        };
        if fs::write(s.root.join("assets").join(&id), body).is_err() {
            return error(500);
        }
        s.registry.assets.insert(
            id.clone(),
            OwnedAsset {
                owner,
                asset: asset.clone(),
            },
        );
        if s.persist().is_err() {
            s.registry.assets.remove(&id);
            return error(500);
        }
        #[cfg(not(feature = "standalone"))]
        {
            use tauri::Emitter;
            if let Some(app) = APP_HANDLE.get() {
                let _ = app.emit("photoshop-bridge-asset", json!({"assetId":id}));
            }
        }
        return ok(asset);
    }
    if let Some(id) = path.strip_prefix("/ps/v1/assets/") {
        if method != "GET" || !opaque(id) {
            return error(404);
        }
        let a = match s.registry.assets.get(id).filter(|a| a.owner == owner) {
            Some(a) => a,
            None => return error(404),
        };
        return match fs::read(s.root.join("assets").join(id)) {
            Ok(bytes) if hash(&bytes) == a.asset.sha256 => (200, a.asset.meta.mime.clone(), bytes),
            _ => error(500),
        };
    }
    if path == "/ps/v1/jobs" && method == "POST" {
        let req = match serde_json::from_slice::<JobRequest>(body) {
            Ok(r) => r,
            Err(_) => return error(400),
        };
        if req.protocol_version != "ps/v1"
            || !opaque(&req.idempotency_key)
            || !req.source.valid()
            || req.source.session_id != owner
            || req.input_revision == 0
            || !opaque(&req.input.image_asset_id)
            || req
                .parameters
                .values()
                .any(|v| !v.is_string() && !v.is_boolean() && !v.is_number())
            || req
                .momo
                .as_ref()
                .is_some_and(|m| !opaque(&m.board_id) || !opaque(&m.node_id))
        {
            return error(400);
        }
        let value = serde_json::to_value(&req).unwrap();
        if let Some(old) = s
            .registry
            .jobs
            .values()
            .find(|j| j.owner == owner && j.request["idempotencyKey"] == req.idempotency_key)
        {
            return if old.request == value {
                ok(old.job.clone())
            } else {
                error(409)
            };
        }
        if req.task_type != "asset-reference" && !(model_task(&req.task_type) && model_ready(s,&req.task_type)) {
            return error(422);
        }
        if req.input.mask_asset_id.is_some() || (req.task_type == "asset-reference" && !req.parameters.is_empty()) || (model_task(&req.task_type) && (req.parameters.len()!=if req.task_type=="reference-style"{2}else{1} || !req.parameters.get("prompt").and_then(Value::as_str).is_some_and(|p| !p.trim().is_empty() && p.chars().count()<=6000 && !(p.contains("data:")&&p.contains(";base64,"))))) {
            return error(422);
        }
        if req.task_type=="reference-style" {
            let reference_id=match req.parameters.get("referenceAssetId").and_then(Value::as_str).filter(|id|opaque(id)&&*id!=req.input.image_asset_id){Some(id)=>id,None=>return error(422)};
            if !s.registry.assets.get(reference_id).is_some_and(|a|a.owner==owner&&a.asset.meta.channels!="alpha"){return error(404);}
        }
        let asset = match s
            .registry
            .assets
            .get(&req.input.image_asset_id)
            .filter(|a| a.owner == owner)
        {
            Some(a) => a.asset.clone(),
            None => return error(404),
        };
        if asset.meta.width != req.source.width
            || asset.meta.height != req.source.height
            || asset.meta.bit_depth != req.source.bit_depth
            || asset.meta.profile != req.source.profile
        {
            return error(409);
        }
        if s.registry.jobs.len() >= 4096 {
            return error(413);
        }
        let job_id = format!(
            "job_{}",
            &match token() {
                Ok(v) => v,
                Err(_) => return error(500),
            }[..24]
        );
        if model_task(&req.task_type) {
            if req.source.bit_depth != 8 || !matches!(req.source.profile.as_str(),"sRGB"|"sRGB IEC61966-2.1") || asset.meta.channels == "alpha" { return error(422); }
            if req.task_type!="image-edit" && req.source.profile!="sRGB IEC61966-2.1" { return error(422); }
            let job=Job{protocol_version:"ps/v1".into(),job_id:job_id.clone(),input_revision:req.input_revision,status:"created".into(),task_type:req.task_type,source:req.source,result_ids:vec![],cancellable:true,execution:None,error:None};
            s.registry.jobs.insert(job_id.clone(),OwnedJob{owner,request:value,job:job.clone(),review_requested:false,confirmed_review:None});
            if s.persist().is_err(){s.registry.jobs.remove(&job_id);return error(500);}
            return ok(job);
        }
        let result_id = format!(
            "result_{}",
            &match token() {
                Ok(v) => v,
                Err(_) => return error(500),
            }[..24]
        );
        let result = ResultItem {
            protocol_version: "ps/v1".into(),
            result_id: result_id.clone(),
            job_id: job_id.clone(),
            input_revision: req.input_revision,
            source: req.source.clone(),
            kind: if asset.meta.channels == "alpha" {
                "mask"
            } else {
                "image"
            }
            .into(),
            origin_px: req.source.origin_px.clone(),
            asset,
            warnings: vec!["素材往返探针；未执行绘画或分割".into()],
        };
        let job = Job {
            protocol_version: "ps/v1".into(),
            job_id: job_id.clone(),
            input_revision: req.input_revision,
            status: "succeeded".into(),
            task_type: req.task_type,
            source: req.source,
            result_ids: vec![result_id.clone()],
            cancellable: false,
            execution: None,
            error: None,
        };
        s.registry.jobs.insert(
            job_id.clone(),
            OwnedJob {
                owner: owner.clone(),
                request: value,
                job: job.clone(),
                review_requested: false,
                confirmed_review: None,
            },
        );
        s.registry
            .results
            .insert(result_id.clone(), OwnedResult { owner, result });
        if s.persist().is_err() {
            s.registry.jobs.remove(&job_id);
            s.registry.results.remove(&result_id);
            return error(500);
        }
        return ok(job);
    }
    if let Some(id) = path.strip_prefix("/ps/v1/jobs/") {
        if let Some((id, action)) = id.rsplit_once('/') {
            if matches!(action,"review"|"execute") {
                if method!="POST" || !opaque(id){return error(404);}
                let value:Value=match serde_json::from_slice(body){Ok(v)=>v,Err(_)=>return error(400)};
                let j=match s.registry.jobs.get(id).filter(|j|j.owner==owner){Some(j)=>j.clone(),None=>return error(404)};
                if !model_task(&j.job.task_type) || value["inputRevision"]!=j.job.input_revision || j.job.status!="created" || !model_ready(s,&j.job.task_type){return error(409);}
                if value.as_object().map(|o|o.len())!=Some(if action=="review"{1}else{2}){return error(400);}
                let current=s.registry.jobs.get_mut(id).unwrap();
                if action=="review"{
                    current.review_requested=true;current.confirmed_review=None;current.job.error=None;
                    if let Some(e)=current.job.execution.as_mut(){e.as_object_mut().map(|o|o.remove("review"));}
                }else{
                    let review=current.job.execution.as_ref().and_then(|e|e["review"]["reviewId"].as_str());
                    if review.is_none()||review!=value["reviewId"].as_str()||current.review_requested{return error(409);}
                    current.confirmed_review=review.map(String::from);current.job.status="queued".into();
                }
                let job=current.job.clone();if s.persist().is_err(){s.registry.jobs.insert(id.into(),j);return error(500);}return ok(job);
            }
        }
        if let Some(id) = id.strip_suffix("/cancel") {
            if method != "POST" || !opaque(id) {
                return error(404);
            }
            let value = match serde_json::from_slice::<Value>(body) {
                Ok(v) => v,
                Err(_) => return error(400),
            };
            let j = match s.registry.jobs.get(id).filter(|j| j.owner == owner) {
                Some(j) => j.clone(),
                None => return error(404),
            };
            if value.as_object().map(|o| o.len()) != Some(1)
                || value["inputRevision"] != j.job.input_revision
            {
                return error(409);
            }
            if model_task(&j.job.task_type) && j.job.cancellable {
                let current=s.registry.jobs.get_mut(id).unwrap();
                if current.job.status=="running"{if let Some(e)=current.job.execution.as_mut(){e["cancellationRequested"]=json!(true);}}
                else if matches!(current.job.status.as_str(),"created"|"queued"){current.job.status="cancelled".into();current.job.cancellable=false;current.review_requested=false;}
                let result=current.job.clone();if s.persist().is_err(){s.registry.jobs.insert(id.into(),j);return error(500);}return ok(result);
            }
            return ok(j.job);
        }
        if method != "GET" || !opaque(id) {
            return error(404);
        }
        return s
            .registry
            .jobs
            .get(id)
            .filter(|j| j.owner == owner)
            .map(|j| ok(j.job.clone()))
            .unwrap_or_else(|| error(404));
    }
    if let Some(id) = path.strip_prefix("/ps/v1/results/") {
        if method != "GET" || !opaque(id) {
            return error(404);
        }
        return s
            .registry
            .results
            .get(id)
            .filter(|r| r.owner == owner)
            .map(|r| ok(r.result.clone()))
            .unwrap_or_else(|| error(404));
    }
    if path == "/ps/v1/adoptions" && method == "POST" {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct Applied {
            operation_id: String,
            document_id: u64,
            result_layer_ids: Vec<u64>,
            effect_instance_ids: Vec<String>,
            warnings: Vec<String>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct Receipt {
            protocol_version: String,
            adoption_id: String,
            result_id: String,
            job_id: String,
            input_revision: u64,
            source: Source,
            applied: Applied,
        }
        let r = match serde_json::from_slice::<Receipt>(body) {
            Ok(r) => r,
            Err(_) => return error(400),
        };
        let value = serde_json::from_slice::<Value>(body).unwrap();
        let key = format!("{owner}:{}", r.adoption_id);
        if r.protocol_version != "ps/v1"
            || !opaque(&r.adoption_id)
            || r.applied.operation_id != r.adoption_id
            || r.applied.document_id != r.source.document_id
            || r.applied.result_layer_ids.is_empty()
            || r.applied.result_layer_ids.iter().any(|id| *id == 0)
            || r.applied.effect_instance_ids.len() > 4096
            || r.applied.warnings.len() > 128
        {
            return error(400);
        }
        let result = match s
            .registry
            .results
            .get(&r.result_id)
            .filter(|a| a.owner == owner)
        {
            Some(v) => &v.result,
            None => return error(404),
        };
        if result.source != r.source
            || result.job_id != r.job_id
            || result.input_revision != r.input_revision
        {
            return error(409);
        }
        if let Some(old) = s.registry.adoptions.get(&key) {
            return if old == &value {
                ok(json!({"adoptionId":r.adoption_id,"acknowledged":true}))
            } else {
                error(409)
            };
        }
        s.registry.adoptions.insert(key.clone(), value);
        if s.persist().is_err() {
            s.registry.adoptions.remove(&key);
            return error(500);
        }
        return ok(json!({"adoptionId":r.adoption_id,"acknowledged":true}));
    }
    error(404)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn generated_descriptor_uses_localhost_and_keeps_ipv4_listener() {
        let temp = std::env::temp_dir();
        let root = temp.join(format!("momo-ps-descriptor-{}", token().unwrap()));
        fs::create_dir(&root).unwrap();
        let info = start(root.clone()).unwrap();
        let descriptor: Value = serde_json::from_slice(&fs::read(root.join("connection.json")).unwrap()).unwrap();
        let base_url = descriptor["baseUrl"].as_str().unwrap().to_string();
        let port = base_url.rsplit(':').next().unwrap().parse::<u16>().unwrap();
        let ipv4_reachable = TcpStream::connect(("127.0.0.1", port)).is_ok();
        stop();
        assert_eq!(root.parent(), Some(temp.as_path()));
        fs::remove_dir_all(&root).unwrap();
        // Keep failure output limited to public addresses, never dump the private descriptor.
        assert!(base_url.starts_with("http://localhost:"));
        assert_eq!(base_url, info.base_url);
        assert!(ipv4_reachable);
        assert!(port >= 49152, "generated loopback port must avoid browser blocked service ports: {port}");
    }
    fn state() -> State {
        let root = std::env::temp_dir().join(format!("momo-ps-test-{}", token().unwrap()));
        fs::create_dir_all(root.join("assets")).unwrap();
        State {
            root,
            pairing: token().unwrap(),
            instance: "momo_test".into(),
            port: 41234,
            sessions: HashMap::new(),
            registry: Registry::default(),
            worker_until: 0,worker_capabilities:vec![],
        }
    }
    #[test]
    fn actual_worker_subset_never_advertises_or_reviews_unsupported_reference_model(){let mut s=state();worker_ready_capabilities(&mut s,true,vec!["image-edit".into(),"subject-mask".into(),"texture".into()]).unwrap();assert!(!model_ready(&s,"reference-style"));assert!(model_ready(&s,"image-edit"));let h=headers(&s,&s.pairing.clone());let reply=route(&mut s,"POST","/ps/v1/handshake",&h,&serde_json::to_vec(&json!({"protocolVersion":"ps/v1","pluginVersion":"0.1","hostVersion":"13.0","sessionId":"ps_subset"})).unwrap());let value:Value=serde_json::from_slice(&reply.2).unwrap();assert_eq!(value["capabilities"],json!(["asset-reference","image-edit","subject-mask","texture"]));let token=value["sessionToken"].as_str().unwrap();let h=headers(&s,token);let req=json!({"protocolVersion":"ps/v1","idempotencyKey":"no_ref","type":"reference-style","input":{"imageAssetId":"asset_own"},"source":{"sessionId":"ps_subset","documentId":1,"layerIds":[2],"documentEpoch":0,"contentDigest":"a".repeat(64),"width":2,"height":2,"originPx":{"x":0,"y":0},"profile":"sRGB IEC61966-2.1","bitDepth":8},"inputRevision":1,"parameters":{"prompt":"明确参考","referenceAssetId":"asset_ref"}});assert_eq!(route(&mut s,"POST","/ps/v1/jobs",&h,&serde_json::to_vec(&req).unwrap()).0,422);assert!(s.registry.jobs.is_empty());s.worker_until=0;assert_eq!(live_capabilities(&s),vec!["asset-reference".to_string()]);assert!(worker_ready_capabilities(&mut s,true,vec!["reference-style".into(),"reference-style".into()]).is_err());}
    fn headers(s: &State, t: &str) -> HashMap<String, String> {
        HashMap::from([
            ("host".into(), format!("127.0.0.1:{}", s.port)),
            ("authorization".into(), format!("Bearer {t}")),
        ])
    }
    fn handshake(s: &mut State, owner: &str) -> String {
        let h = headers(s, &s.pairing.clone());
        let reply=route(s,"POST","/ps/v1/handshake",&h,&serde_json::to_vec(&json!({"protocolVersion":"ps/v1","pluginVersion":"0.1","hostVersion":"27","sessionId":owner})).unwrap());
        assert_eq!(reply.0, 200);
        serde_json::from_slice::<Value>(&reply.2).unwrap()["sessionToken"]
            .as_str()
            .unwrap()
            .into()
    }
    #[test]
    fn random_and_header_only_sessions() {
        let mut s = state();
        assert_eq!(s.pairing.len(), 64);
        assert_ne!(s.pairing, token().unwrap());
        assert_eq!(
            route(&mut s, "GET", "/ps/v1/jobs/a?token=x", &HashMap::new(), b"").0,
            400
        );
        let t = handshake(&mut s, "ps_a");
        let h = headers(&s, &t);
        assert_eq!(route(&mut s, "GET", "/ps/v1/jobs/a", &h, b"").0, 404);
        s.sessions.get_mut(&t).unwrap().expires = 0;
        assert_eq!(route(&mut s, "GET", "/ps/v1/jobs/a", &h, b"").0, 401);
        fs::remove_dir_all(s.root).unwrap();
    }
    #[test]
    fn binary_roundtrip_idempotency_ownership_and_adoption() {
        let mut s = state();
        let t = handshake(&mut s, "ps_a");
        let h = headers(&s, &t);
        let image = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(
            2,
            3,
            image::Rgba([1, 2, 3, 255]),
        ));
        let mut bytes = std::io::Cursor::new(vec![]);
        image.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let bytes = bytes.into_inner();
        let mut upload = h.clone();
        upload.insert("x-momo-asset-meta".into(),json!({"mime":"image/png","width":2,"height":3,"bitDepth":8,"channels":"rgba","profile":"sRGB","iccDigest":null}).to_string());
        let uploaded = route(&mut s, "POST", "/ps/v1/assets", &upload, &bytes);
        assert_eq!(uploaded.0, 200);
        let asset: Value = serde_json::from_slice(&uploaded.2).unwrap();
        let id = asset["assetId"].as_str().unwrap();
        let downloaded = route(&mut s, "GET", &format!("/ps/v1/assets/{id}"), &h, b"");
        assert_eq!(downloaded.2, bytes);
        let source = json!({"sessionId":"ps_a","documentId":12,"layerIds":[37],"documentEpoch":5,"contentDigest":hash(&bytes),"width":2,"height":3,"originPx":{"x":9,"y":7},"profile":"sRGB","bitDepth":8});
        let mut request = json!({"protocolVersion":"ps/v1","idempotencyKey":"intent_1","type":"asset-reference","input":{"imageAssetId":id,"maskAssetId":null},"source":source,"inputRevision":1,"parameters":{}});
        let data = serde_json::to_vec(&request).unwrap();
        let first = route(&mut s, "POST", "/ps/v1/jobs", &h, &data);
        assert_eq!(first.0, 200);
        let duplicate = route(&mut s, "POST", "/ps/v1/jobs", &h, &data);
        assert_eq!(first.2, duplicate.2);
        assert_eq!(s.registry.jobs.len(), 1);
        request["inputRevision"] = 2.into();
        assert_eq!(
            route(
                &mut s,
                "POST",
                "/ps/v1/jobs",
                &h,
                &serde_json::to_vec(&request).unwrap()
            )
            .0,
            409
        );
        request["idempotencyKey"] = "intent_2".into();
        request["type"] = "subject-mask".into();
        assert_eq!(
            route(
                &mut s,
                "POST",
                "/ps/v1/jobs",
                &h,
                &serde_json::to_vec(&request).unwrap()
            )
            .0,
            422
        );
        let other = handshake(&mut s, "ps_b");
        let other_h = headers(&s, &other);
        assert_eq!(
            route(&mut s, "GET", &format!("/ps/v1/assets/{id}"), &other_h, b"").0,
            404
        );
        let job: Value = serde_json::from_slice(&first.2).unwrap();
        let receipt = json!({"protocolVersion":"ps/v1","adoptionId":"adopt_1","resultId":job["resultIds"][0],"jobId":job["jobId"],"inputRevision":1,"source":source,"applied":{"operationId":"adopt_1","documentId":12,"resultLayerIds":[99],"effectInstanceIds":[],"warnings":[]}});
        let data = serde_json::to_vec(&receipt).unwrap();
        assert_eq!(route(&mut s, "POST", "/ps/v1/adoptions", &h, &data).0, 200);
        assert_eq!(route(&mut s, "POST", "/ps/v1/adoptions", &h, &data).0, 200);
        assert_eq!(s.registry.adoptions.len(), 1);
        assert!(s.root.join("registry.json").is_file());
        fs::remove_dir_all(s.root).unwrap();
    }
    #[test]
    fn schema_rejects_unknown_fields_and_paths() {
        let mut s = state();
        let t = handshake(&mut s, "ps_a");
        let h = headers(&s, &t);
        assert_eq!(
            route(
                &mut s,
                "POST",
                "/ps/v1/jobs",
                &h,
                br#"{"path":"C:/secret","command":"x"}"#
            )
            .0,
            400
        );
        assert_eq!(route(&mut s, "GET", "/ps/v1/assets/../x", &h, b"").0, 404);
        fs::remove_dir_all(s.root).unwrap();
    }
    #[test]
    fn model_review_confirm_and_uncertain_cancel_are_truthful() {
        let mut s=state();let t=handshake(&mut s,"ps_a");let h=headers(&s,&t);
        let asset=Asset{asset_id:"asset_test".into(),sha256:"a".repeat(64),byte_length:80,meta:AssetMeta{mime:"image/png".into(),width:2,height:3,bit_depth:8,channels:"rgba".into(),profile:"sRGB".into(),icc_digest:None}};
        s.registry.assets.insert(asset.asset_id.clone(),OwnedAsset{owner:"ps_a".into(),asset});
        let req=json!({"protocolVersion":"ps/v1","idempotencyKey":"edit_1","type":"image-edit","input":{"imageAssetId":"asset_test"},"source":{"sessionId":"ps_a","documentId":12,"layerIds":[37],"documentEpoch":5,"contentDigest":"b".repeat(64),"width":2,"height":3,"originPx":{"x":9,"y":7},"profile":"sRGB","bitDepth":8},"inputRevision":1,"parameters":{"prompt":"仅改变圆形颜色"}});
        let bytes=serde_json::to_vec(&req).unwrap();assert_eq!(route(&mut s,"POST","/ps/v1/jobs",&h,&bytes).0,422);
        worker_ready(&mut s,true).unwrap();
        let r=route(&mut s,"POST","/ps/v1/jobs",&h,&bytes);assert_eq!(r.0,200);let job:Value=serde_json::from_slice(&r.2).unwrap();let id=job["jobId"].as_str().unwrap();assert_eq!(job["status"],"created");assert_eq!(job["resultIds"],json!([]));
        let path=format!("/ps/v1/jobs/{id}");assert_eq!(route(&mut s,"POST",&format!("{path}/execute"),&h,br#"{"inputRevision":1,"reviewId":"review_a"}"#).0,409);
        assert_eq!(route(&mut s,"POST",&format!("{path}/review"),&h,br#"{"inputRevision":1}"#).0,200);
        let execution=json!({"canvas":{"boardId":"board_own","sourceNodeId":"source_own","outputNodeId":"output_own","taskId":"task_own"},"review":{"reviewId":"review_a","inputRevision":1,"inputSha256":"a".repeat(64),"planRevision":1,"model":"Codex","modelKey":"codex::codex-image","billing":"subscription","currency":"CNY"}});
        worker_update(&mut s,id,json!({"action":"review","execution":execution})).unwrap();
        assert_eq!(route(&mut s,"POST",&format!("{path}/execute"),&h,br#"{"inputRevision":2,"reviewId":"review_a"}"#).0,409);
        assert_eq!(route(&mut s,"POST",&format!("{path}/execute"),&h,br#"{"inputRevision":1,"reviewId":"review_a"}"#).0,200);
        assert_eq!(s.registry.jobs[id].job.status,"queued");assert!(worker_update(&mut s,id,json!({"action":"submitted","reviewId":"other"})).is_err());
        worker_update(&mut s,id,json!({"action":"submitted","reviewId":"review_a"})).unwrap();assert_eq!(s.registry.jobs[id].job.status,"running");
        let cancelled=route(&mut s,"POST",&format!("{path}/cancel"),&h,br#"{"inputRevision":1}"#);assert_eq!(cancelled.0,200);assert_eq!(s.registry.jobs[id].job.status,"running");assert_eq!(s.registry.jobs[id].job.execution.as_ref().unwrap()["cancellationRequested"],true);
        worker_update(&mut s,id,json!({"action":"finish","status":"unknown","error":"MODEL_CANCEL_RESULT_UNKNOWN"})).unwrap();
        assert_eq!(s.registry.jobs[id].job.status,"unknown");assert_eq!(route(&mut s,"POST",&format!("{path}/review"),&h,br#"{"inputRevision":1}"#).0,409);
        fs::remove_dir_all(s.root).unwrap();
    }
    #[test]
    fn model_candidate_real_png_profile_and_publication_dedupe() {
        let mut s=state();let owner="ps_candidate".to_string();
        let source=Source{session_id:owner.clone(),document_id:1,layer_ids:vec![2],document_epoch:0,content_digest:"a".repeat(64),width:2,height:3,origin_px:Origin{x:0.0,y:0.0},profile:"sRGB IEC61966-2.1".into(),bit_depth:8};
        let job=Job{protocol_version:"ps/v1".into(),job_id:"job_candidate".into(),input_revision:1,status:"running".into(),task_type:"image-edit".into(),source,result_ids:vec![],cancellable:true,execution:None,error:None};
        s.registry.jobs.insert(job.job_id.clone(),OwnedJob{owner,request:json!({}),job,review_requested:false,confirmed_review:Some("review_candidate".into())});
        let image=image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(2,3,image::Rgba([12,24,36,255])));let mut raw=std::io::Cursor::new(vec![]);image.write_to(&mut raw,image::ImageFormat::Png).unwrap();let raw=raw.into_inner();
        assert!(worker_publish(&mut s,"job_candidate",&raw).is_err(),"没有sRGB标记不能声明已经核验空间");
        let mut bytes=raw[..33].to_vec();bytes.extend([0,0,0,1,115,82,71,66,0,174,206,28,233]);bytes.extend(&raw[33..]);
        let job=worker_publish(&mut s,"job_candidate",&bytes).unwrap();assert_eq!(job.status,"succeeded");let result=&s.registry.results[&job.result_ids[0]].result;
        assert_eq!(result.asset.meta.profile,"sRGB IEC61966-2.1");assert_eq!(result.asset.sha256,hash(&bytes));assert_eq!(fs::read(s.root.join("assets").join(&result.asset.asset_id)).unwrap(),bytes);
        assert_eq!(worker_publish(&mut s,"job_candidate",&bytes).unwrap().result_ids,job.result_ids);assert_eq!(s.registry.results.len(),1);
        fs::remove_dir_all(s.root).unwrap();
    }
    fn tagged_rgba(width:u32,height:u32,pixels:Vec<u8>)->Vec<u8>{
        let image=image::DynamicImage::ImageRgba8(image::RgbaImage::from_raw(width,height,pixels).unwrap());let mut output=std::io::Cursor::new(Vec::new());image.write_to(&mut output,image::ImageFormat::Png).unwrap();let raw=output.into_inner();let mut bytes=raw[..33].to_vec();bytes.extend([0,0,0,1,115,82,71,66,0,174,206,28,233]);bytes.extend_from_slice(&raw[33..]);bytes
    }
    fn running_model(s:&mut State,kind:&str,id:&str){
        let owner="ps_new".to_string();let source=Source{session_id:owner.clone(),document_id:1,layer_ids:vec![2],document_epoch:0,content_digest:"a".repeat(64),width:2,height:2,origin_px:Origin{x:9.0,y:7.0},profile:"sRGB IEC61966-2.1".into(),bit_depth:8};
        let job=Job{protocol_version:"ps/v1".into(),job_id:id.into(),input_revision:1,status:"running".into(),task_type:kind.into(),source,result_ids:vec![],cancellable:true,execution:None,error:None};s.registry.jobs.insert(id.into(),OwnedJob{owner,request:json!({}),job,review_requested:false,confirmed_review:Some("review_own".into())});
    }
    #[test]
    fn subject_mask_rejects_color_empty_and_wrong_dimensions_then_publishes_actual_luma_alpha(){
        let mut s=state();running_model(&mut s,"subject-mask","job_mask");
        let gray=vec![0,0,0,255,64,64,64,255,200,200,200,255,255,255,255,255];
        let mut color=gray.clone();color[1]=1;assert_eq!(worker_publish(&mut s,"job_mask",&tagged_rgba(2,2,color)).err().unwrap(),"MODEL_MASK_NOT_GRAYSCALE");
        assert_eq!(worker_publish(&mut s,"job_mask",&tagged_rgba(2,2,vec![255;16])).err().unwrap(),"MODEL_MASK_DEGENERATE");
        assert_eq!(worker_publish(&mut s,"job_mask",&tagged_rgba(4,1,gray.clone())).err().unwrap(),"MODEL_OUTPUT_DIMENSIONS_INVALID");
        assert_eq!(s.registry.results.len(),0);assert_eq!(s.registry.jobs["job_mask"].job.status,"running");
        let result_job=worker_publish(&mut s,"job_mask",&tagged_rgba(2,2,gray)).unwrap();let result=&s.registry.results[&result_job.result_ids[0]].result;assert_eq!(result.kind,"mask");assert_eq!(result.asset.meta.channels,"alpha");assert_eq!(result.origin_px.x,9.0);assert_eq!(result.origin_px.y,7.0);
        let actual=fs::read(s.root.join("assets").join(&result.asset.asset_id)).unwrap();assert_eq!(result.asset.sha256,hash(&actual));let decoded=image::load_from_memory_with_format(&actual,image::ImageFormat::Png).unwrap();assert_eq!(decoded.color(),image::ColorType::L8);assert_eq!(decoded.to_luma8().into_raw(),vec![0,64,200,255]);
        assert_eq!(worker_publish(&mut s,"job_mask",&actual).unwrap().result_ids,result_job.result_ids);fs::remove_dir_all(s.root).unwrap();
    }
    #[test]
    fn reference_and_texture_output_dimensions_are_guarded_without_resizing(){
        for kind in ["reference-style","texture"]{let mut s=state();running_model(&mut s,kind,"job_style");assert_eq!(worker_publish(&mut s,"job_style",&tagged_rgba(4,1,vec![40;16])).err().unwrap(),"MODEL_OUTPUT_DIMENSIONS_INVALID");assert_eq!(s.registry.results.len(),0);let published=worker_publish(&mut s,"job_style",&tagged_rgba(2,2,vec![40;16])).unwrap();assert_eq!(s.registry.results[&published.result_ids[0]].result.kind,"image");fs::remove_dir_all(s.root).unwrap();}
    }
    #[test]
    fn new_model_requests_require_live_worker_owned_reference_and_bound_review(){
        for kind in ["subject-mask","reference-style","texture"]{
            let mut s=state();let t=handshake(&mut s,"ps_a");let h=headers(&s,&t);
            let asset=Asset{asset_id:"asset_main".into(),sha256:"a".repeat(64),byte_length:80,meta:AssetMeta{mime:"image/png".into(),width:2,height:3,bit_depth:8,channels:"rgba".into(),profile:"sRGB IEC61966-2.1".into(),icc_digest:None}};s.registry.assets.insert("asset_main".into(),OwnedAsset{owner:"ps_a".into(),asset:asset.clone()});let mut reference=asset;reference.asset_id="asset_ref".into();reference.sha256="b".repeat(64);s.registry.assets.insert("asset_ref".into(),OwnedAsset{owner:"ps_b".into(),asset:reference});
            let parameters=if kind=="reference-style"{json!({"prompt":"用户要求","referenceAssetId":"asset_ref"})}else{json!({"prompt":"用户要求"})};let req=json!({"protocolVersion":"ps/v1","idempotencyKey":"new_task","type":kind,"input":{"imageAssetId":"asset_main"},"source":{"sessionId":"ps_a","documentId":12,"layerIds":[37],"documentEpoch":5,"contentDigest":"c".repeat(64),"width":2,"height":3,"originPx":{"x":9,"y":7},"profile":"sRGB IEC61966-2.1","bitDepth":8},"inputRevision":1,"parameters":parameters});let bytes=serde_json::to_vec(&req).unwrap();assert_eq!(route(&mut s,"POST","/ps/v1/jobs",&h,&bytes).0,422);worker_ready(&mut s,true).unwrap();
            if kind=="reference-style"{assert_eq!(route(&mut s,"POST","/ps/v1/jobs",&h,&bytes).0,404);s.registry.assets.get_mut("asset_ref").unwrap().owner="ps_a".into();}
            let response=route(&mut s,"POST","/ps/v1/jobs",&h,&bytes);assert_eq!(response.0,200);let job:Value=serde_json::from_slice(&response.2).unwrap();let id=job["jobId"].as_str().unwrap();assert_eq!(job["status"],"created");assert_eq!(job["resultIds"],json!([]));let review_path=format!("/ps/v1/jobs/{id}/review");assert_eq!(route(&mut s,"POST",&review_path,&h,br#"{"inputRevision":1}"#).0,200);
            let mut execution=json!({"executionKind":"model-image-edit","canvas":{"boardId":"board_own","sourceNodeId":"source_own","outputNodeId":"output_own","taskId":"task_own"},"review":{"reviewId":"review_own","inputRevision":1,"inputSha256":"a".repeat(64),"planRevision":1,"model":"Configured","modelKey":"configured::image","billing":"subscription","currency":"CNY"}});assert!(worker_update(&mut s,id,json!({"action":"review","execution":execution})).is_err());execution["executionKind"]=format!("model-{kind}").into();
            if kind=="reference-style"{assert!(worker_update(&mut s,id,json!({"action":"review","execution":execution})).is_err());execution["review"]["referenceAssetSha256"]="b".repeat(64).into();}
            worker_update(&mut s,id,json!({"action":"review","execution":execution})).unwrap();assert_eq!(s.registry.jobs[id].job.status,"created");let execute_path=format!("/ps/v1/jobs/{id}/execute");assert_eq!(route(&mut s,"POST",&execute_path,&h,br#"{"inputRevision":1,"reviewId":"review_own"}"#).0,200);worker_update(&mut s,id,json!({"action":"submitted","reviewId":"review_own"})).unwrap();assert_eq!(s.registry.jobs[id].job.status,"running");assert_eq!(route(&mut s,"POST",&execute_path,&h,br#"{"inputRevision":1,"reviewId":"review_own"}"#).0,409);fs::remove_dir_all(s.root).unwrap();
        }
    }
}
